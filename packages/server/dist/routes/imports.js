import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Hono } from 'hono';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { parseTabular } from '@ccna/shared';
import { databasePath } from "../db/client.js";
import { cards, imports, topics } from "../db/schema.js";
import { parseApkg } from "../import/apkg.js";
import { createBodyLimit, isRecord, readJsonBody } from "./body.js";
import { formatZodIssues, slugify } from "./shared.js";
/** Caps raw upload size to prevent OOM on low-RAM hosts like Raspberry Pi. */
export const IMPORT_MAX_BYTES = 32 * 1024 * 1024;
const importRequestSchema = z.object({
    name: z
        .string()
        .trim()
        .min(1, 'name must be non-empty and at most 200 characters')
        .max(200, 'name must be non-empty and at most 200 characters')
        .optional(),
    format: z.enum(['csv', 'tsv', 'apkg'], {
        error: 'format must be csv, tsv or apkg',
    }),
    targetTopicId: z.string().nullable().optional(),
    contentBase64: z.string().min(1, 'contentBase64 is required'),
});
function dataDir() {
    if (process.env.CCNA_DATA_DIR !== undefined && process.env.CCNA_DATA_DIR.length > 0) {
        return resolve(process.env.CCNA_DATA_DIR);
    }
    return dirname(databasePath());
}
function slug(value) {
    return slugify(value, { maxLength: 48, fallback: 'import' });
}
function importFilename(importId, name, format) {
    const ext = format === 'apkg' ? 'apkg' : format === 'tsv' ? 'tsv' : 'csv';
    const safeId = slugify(importId, { maxLength: 80, fallback: 'import' });
    return `${safeId}-${slug(name)}.${ext}`;
}
function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
function decodeBase64(encoded) {
    return Buffer.from(encoded, 'base64');
}
export function importRoutes(db) {
    const app = new Hono();
    app.post('/imports', createBodyLimit(IMPORT_MAX_BYTES), async (c) => {
        const body = await readJsonBody(c);
        if (!isRecord(body))
            return c.json({ error: 'invalid body' }, 400);
        const parsedRequest = importRequestSchema.safeParse(body);
        if (!parsedRequest.success) {
            return c.json({ error: formatZodIssues(parsedRequest.error, 1)[0] ?? 'invalid import request' }, 400);
        }
        const { format, contentBase64 } = parsedRequest.data;
        const rawBytes = decodeBase64(contentBase64);
        if (rawBytes.byteLength > IMPORT_MAX_BYTES) {
            return c.json({ error: 'import file too large' }, 413);
        }
        const targetTopicId = parsedRequest.data.targetTopicId ?? null;
        const name = parsedRequest.data.name ?? `import-${Date.now()}`;
        let parsed;
        let apkgInfo = null;
        try {
            if (format === 'apkg') {
                apkgInfo = parseApkg(rawBytes);
                parsed = apkgInfo.cards;
            }
            else {
                const text = rawBytes.toString('utf-8');
                parsed = parseTabular(text, format).cards;
            }
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'unknown parse error';
            return c.json({ error: `import failed: ${message}` }, 400);
        }
        if (parsed.length === 0)
            return c.json({ error: 'no cards found in the file' }, 400);
        const resolved = parsed.map((card) => ({
            front: card.front,
            back: card.back,
            hint: card.hint,
            topicId: card.topicId ?? targetTopicId,
        }));
        const knownTopics = new Set(db
            .select()
            .from(topics)
            .all()
            .map((t) => t.id));
        const invalidTopicIds = [...new Set(resolved.map((card) => card.topicId))].filter((topicId) => topicId !== null && !knownTopics.has(topicId));
        if (invalidTopicIds.length > 0) {
            return c.json({ error: `unknown topic(s): ${invalidTopicIds.join(', ')}` }, 400);
        }
        if (!resolved.every((card) => card.topicId !== null)) {
            return c.json({ error: 'targetTopicId is required when rows have no topic column' }, 400);
        }
        const importId = `import-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
        const importedAt = new Date().toISOString();
        db.transaction((tx) => {
            resolved.forEach((card, index) => {
                tx.insert(cards)
                    .values({
                    id: `imp-${importId}-${index + 1}`,
                    topicId: card.topicId,
                    front: card.front,
                    back: card.back,
                    hint: card.hint || null,
                    source: 'imported',
                })
                    .onConflictDoNothing()
                    .run();
            });
            tx.insert(imports)
                .values({ id: importId, name, format, importedAt, itemCount: resolved.length })
                .run();
        });
        const dir = join(dataDir(), 'imports');
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, importFilename(importId, name, format)), rawBytes);
        return c.json({
            id: importId,
            name,
            format,
            importedAt,
            itemCount: resolved.length,
            ...(apkgInfo === null
                ? {}
                : {
                    layout: apkgInfo.layout,
                    noteCount: apkgInfo.noteCount,
                    skipped: apkgInfo.skipped,
                    notetypes: apkgInfo.notetypeNames,
                }),
        });
    });
    app.get('/imports', (c) => {
        const rows = db.select().from(imports).orderBy(desc(imports.importedAt)).all();
        return c.json({
            imports: rows.map((row) => ({
                id: row.id,
                name: row.name,
                format: row.format,
                importedAt: row.importedAt,
                itemCount: row.itemCount,
            })),
        });
    });
    app.delete('/imports/:id', (c) => {
        const id = c.req.param('id');
        const row = db.select().from(imports).where(eq(imports.id, id)).get();
        if (row === undefined)
            return c.json({ error: 'import not found' }, 404);
        const escapedPrefix = `imp-${id.replace(/[\\%_]/g, '\\$&')}-%`;
        const exactCardIdPattern = new RegExp(`^imp-${escapeRegExp(id)}-\\d+$`);
        const matchingIds = db
            .select({ id: cards.id })
            .from(cards)
            .where(and(eq(cards.source, 'imported'), sql `${cards.id} like ${escapedPrefix} escape '\\'`))
            .all()
            .map((card) => card.id)
            .filter((cardId) => exactCardIdPattern.test(cardId));
        db.transaction((tx) => {
            if (matchingIds.length > 0) {
                tx.delete(cards).where(inArray(cards.id, matchingIds)).run();
            }
            tx.delete(imports).where(eq(imports.id, id)).run();
        });
        rmSync(join(dataDir(), 'imports', importFilename(row.id, row.name, row.format)), {
            force: true,
        });
        return c.json({ ok: true });
    });
    return app;
}
//# sourceMappingURL=imports.js.map