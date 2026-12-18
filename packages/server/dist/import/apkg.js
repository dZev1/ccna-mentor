import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zstdDecompressSync } from 'node:zlib';
import Database from 'better-sqlite3';
import { unzipSync } from 'fflate';
const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const SQLITE_MAGIC = Buffer.from('SQLite format 3\0', 'latin1');
const UNIT_SEPARATOR = '\x1f';
const MODERN_COLLECTION = 'collection.anki21b';
const LEGACY_COLLECTIONS = ['collection.anki21', 'collection.anki2'];
const COLLECTION_ENTRY_NAMES = new Set([MODERN_COLLECTION, ...LEGACY_COLLECTIONS]);
const PLACEHOLDER_PATTERN = /newer version of Anki/i;
/** Bounds decompressed Anki SQLite collections to guard against zip/zstd bombs. */
export const APKG_MAX_DECOMPRESSED_BYTES = 64 * 1024 * 1024;
function hasMagic(bytes, magic) {
    return (bytes.length >= magic.length &&
        Buffer.from(bytes.subarray(0, magic.length)).equals(magic));
}
function isZip(bytes) {
    return hasMagic(bytes, ZIP_MAGIC);
}
function isZstd(bytes) {
    return hasMagic(bytes, ZSTD_MAGIC);
}
function decompressZstd(bytes) {
    try {
        const out = zstdDecompressSync(Buffer.from(bytes), {
            maxOutputLength: APKG_MAX_DECOMPRESSED_BYTES,
        });
        if (out.byteLength > APKG_MAX_DECOMPRESSED_BYTES) {
            throw new Error('Anki collection exceeds maximum uncompressed size');
        }
        return out;
    }
    catch (error) {
        if (error instanceof Error &&
            'code' in error &&
            error.code === 'ERR_BUFFER_TOO_LARGE') {
            throw new Error('Anki collection exceeds maximum uncompressed size', {
                cause: error,
            });
        }
        throw error;
    }
}
/**
 * Anki 2.1.50+ exports a ZIP holding `collection.anki21b` (schema 18, SQLite
 * wrapped in a zstd frame) plus a placeholder `collection.anki2` for old
 * clients. The real collection always wins; the placeholder is rejected.
 */
function collectionFromZip(entries) {
    const modern = entries[MODERN_COLLECTION];
    if (modern !== undefined) {
        return {
            layout: 'modern',
            bytes: isZstd(modern) ? decompressZstd(modern) : Buffer.from(modern),
        };
    }
    for (const name of LEGACY_COLLECTIONS) {
        const entry = entries[name];
        if (entry === undefined)
            continue;
        if (isZstd(entry)) {
            return {
                layout: 'legacy',
                bytes: decompressZstd(entry),
            };
        }
        return { layout: 'legacy', bytes: Buffer.from(entry) };
    }
    throw new Error(`no Anki collection in package (expected ${MODERN_COLLECTION}, ${LEGACY_COLLECTIONS.join(' or ')})`);
}
function isPlaceholder(note) {
    return PLACEHOLDER_PATTERN.test(note.flds);
}
function readVarint(bytes, start) {
    let value = 0;
    let shift = 0;
    let pos = start;
    while (pos < bytes.length) {
        const byte = bytes[pos];
        value += (byte & 0x7f) * 2 ** shift;
        pos += 1;
        if ((byte & 0x80) === 0)
            return { value, next: pos };
        shift += 7;
        if (shift > 63)
            break;
    }
    throw new Error('malformed varint in protobuf payload');
}
export function readProtoFields(bytes) {
    const fields = [];
    let pos = 0;
    while (pos < bytes.length) {
        const key = readVarint(bytes, pos);
        pos = key.next;
        const number = Math.floor(key.value / 8);
        const wireType = key.value % 8;
        if (wireType === 0) {
            const varint = readVarint(bytes, pos);
            fields.push({ number, wireType, bytes: Buffer.alloc(0), value: varint.value });
            pos = varint.next;
            continue;
        }
        if (wireType === 2) {
            const len = readVarint(bytes, pos);
            const from = len.next;
            const to = from + len.value;
            if (to > bytes.length)
                throw new Error('truncated protobuf payload');
            fields.push({ number, wireType, bytes: bytes.subarray(from, to), value: 0 });
            pos = to;
            continue;
        }
        if (wireType === 5) {
            if (pos + 4 > bytes.length)
                throw new Error('truncated protobuf payload');
            fields.push({ number, wireType, bytes: bytes.subarray(pos, pos + 4), value: 0 });
            pos += 4;
            continue;
        }
        if (wireType === 1) {
            if (pos + 8 > bytes.length)
                throw new Error('truncated protobuf payload');
            fields.push({ number, wireType, bytes: bytes.subarray(pos, pos + 8), value: 0 });
            pos += 8;
            continue;
        }
        throw new Error(`unsupported protobuf wire type ${wireType}`);
    }
    return fields;
}
function decodeUInt32Value(bytes) {
    let value = 0;
    for (const inner of readProtoFields(bytes)) {
        if (inner.number === 1 && inner.wireType === 0) {
            value = inner.value;
        }
    }
    return value;
}
/**
 * Field names of an Anki notetype config (protobuf). `Notetype.Field` carries
 * the name in field 2 and its `google.protobuf.UInt32Value` ordinal in field 1.
 */
function decodeNotetypeFieldNames(config) {
    const named = [];
    for (const entry of readProtoFields(config)) {
        if (entry.number !== 8 || entry.wireType !== 2)
            continue;
        let ord = named.length;
        let name = null;
        for (const field of readProtoFields(entry.bytes)) {
            if (field.number === 1 && field.wireType === 2) {
                ord = decodeUInt32Value(field.bytes);
            }
            else if (field.number === 2 && field.wireType === 2) {
                name = field.bytes.toString('utf-8');
            }
        }
        if (name !== null)
            named.push({ ord, name });
    }
    return named.sort((a, b) => a.ord - b.ord).map((field) => field.name);
}
function tableExists(db, table) {
    const row = db
        .prepare("select 1 as present from sqlite_master where type = 'table' and name = ?")
        .get(table);
    return row !== undefined;
}
function columnNames(db, table) {
    return db.pragma(`table_info(${table})`).map((row) => row.name);
}
function readNotetypes(db) {
    const rows = db.prepare('select id, name, config from notetypes').all();
    return rows.map((row) => ({ id: row.id, name: row.name, config: row.config ?? null }));
}
function readNamesFromFieldsTable(db) {
    const names = new Map();
    const rows = db.prepare('select ntid, name from fields order by ntid, ord').all();
    for (const row of rows) {
        const list = names.get(row.ntid) ?? [];
        list.push(row.name);
        names.set(row.ntid, list);
    }
    return names;
}
function readNamesFromProtobuf(notetypes) {
    const names = new Map();
    for (const notetype of notetypes) {
        if (notetype.config === null || notetype.config.length === 0)
            continue;
        try {
            names.set(notetype.id, decodeNotetypeFieldNames(notetype.config));
        }
        catch {
            continue;
        }
    }
    return names;
}
function readNamesFromModels(db) {
    const names = new Map();
    if (!tableExists(db, 'col'))
        return names;
    const row = db.prepare('select models from col limit 1').get();
    if (row === undefined || row.models === null)
        return names;
    let models;
    try {
        models = JSON.parse(row.models);
    }
    catch {
        return names;
    }
    for (const [id, value] of Object.entries(models)) {
        const model = value;
        if (Array.isArray(model.flds)) {
            names.set(Number(id), model.flds.map((field) => field.name ?? ''));
        }
        else if (model.fields !== undefined) {
            names.set(Number(id), Object.entries(model.fields).map(([, field]) => field.name ?? ''));
        }
    }
    return names;
}
/**
 * Schema 18 keeps notetypes in their own tables; older decks keep a JSON blob
 * in `col.models`. Field order drives how front/back/hint are located.
 */
function readFieldNames(db) {
    if (tableExists(db, 'notetypes')) {
        const notetypes = readNotetypes(db);
        if (tableExists(db, 'fields') && columnNames(db, 'fields').includes('ord')) {
            const names = readNamesFromFieldsTable(db);
            if (names.size > 0)
                return names;
        }
        const fromProto = readNamesFromProtobuf(notetypes);
        if (fromProto.size > 0)
            return fromProto;
    }
    const fromModels = readNamesFromModels(db);
    if (fromModels.size > 0)
        return fromModels;
    return new Map();
}
function readNotes(db) {
    const columns = columnNames(db, 'notes');
    if (columns.length === 0)
        throw new Error('not an Anki collection: missing notes table');
    const notetypeColumn = ['ntid', 'mid', 'model_id'].find((name) => columns.includes(name));
    if (notetypeColumn === undefined) {
        throw new Error('not an Anki collection: notes table has no notetype column');
    }
    const rows = db
        .prepare(`select ${notetypeColumn} as ntid, flds, tags from notes`)
        .all();
    const notes = rows.map((row) => ({
        ntid: row.ntid ?? -1,
        flds: row.flds ?? '',
        tags: row.tags ?? '',
    }));
    return { notes, placeholder: notes.length > 0 && notes.every(isPlaceholder) };
}
function cleanField(value) {
    const text = (value ?? '')
        .replace(/<[^>]*>/g, '')
        .replace(/\[\/?(sound|anki:)[^\]]*\]/g, '')
        .trim();
    return text.length > 0 ? text : null;
}
function noteToCard(names, note) {
    const values = note.flds.split(UNIT_SEPARATOR);
    const find = (kind) => {
        const index = names.findIndex((name) => name.toLowerCase() === kind);
        if (index === -1)
            return null;
        return cleanField(values[index]);
    };
    const front = find('front') ?? cleanField(values[0]) ?? '';
    const back = find('back') ?? cleanField(values[1]) ?? '';
    if (front === null || back === null || front === '' || back === '')
        return null;
    return { front, back, hint: find('hint'), topicId: null };
}
function isSqlite(bytes) {
    return (bytes.length >= SQLITE_MAGIC.length &&
        bytes.subarray(0, SQLITE_MAGIC.length).equals(SQLITE_MAGIC));
}
/**
 * Anki registers a custom `unicase` collation that better-sqlite3 cannot see,
 * so any query touching a `COLLATE unicase` column aborts with "no query
 * solution". The collection we read is a throwaway temp copy, so we strip the
 * collation from its schema before querying it.
 */
function stripUnicaseCollation(file) {
    let db;
    try {
        db = new Database(file);
        db.unsafeMode(true);
        db.exec('PRAGMA writable_schema = ON');
        const changed = db
            .prepare("update sqlite_master set sql = replace(sql, 'COLLATE unicase', '') where sql like '%COLLATE unicase%'")
            .run();
        if (changed.changes > 0)
            db.exec('PRAGMA schema_version = 9999');
        db.exec('PRAGMA writable_schema = OFF');
    }
    catch {
        // Decks without the custom collation (or legacy schema) need no patch.
    }
    finally {
        db?.close();
    }
}
function readCollection(source) {
    if (source.bytes.byteLength > APKG_MAX_DECOMPRESSED_BYTES) {
        throw new Error('Anki collection exceeds maximum uncompressed size');
    }
    if (!isSqlite(source.bytes)) {
        throw new Error('not an Anki collection: not a SQLite database');
    }
    const dir = mkdtempSync(join(tmpdir(), 'ccna-apkg-'));
    const file = join(dir, 'collection.anki21');
    writeFileSync(file, source.bytes);
    stripUnicaseCollation(file);
    let db;
    try {
        db = new Database(file, { readonly: true });
        const { notes, placeholder } = readNotes(db);
        if (placeholder) {
            throw new Error('the package only contains Anki placeholder data, no cards; re-export the deck from Anki or import it as csv/tsv');
        }
        const fieldNames = readFieldNames(db);
        const notetypeNames = tableExists(db, 'notetypes')
            ? readNotetypes(db).map((notetype) => notetype.name)
            : [];
        const cards = [];
        for (const note of notes) {
            const card = noteToCard(fieldNames.get(note.ntid) ?? [], note);
            if (card === null)
                continue;
            cards.push(card);
        }
        return {
            cards,
            layout: source.layout,
            notetypeNames: notetypeNames.filter((name) => name !== null),
            noteCount: notes.length,
            skipped: notes.length - cards.length,
        };
    }
    finally {
        db?.close();
        rmSync(dir, { recursive: true, force: true });
    }
}
/**
 * Decodes Anki packages: the modern `.apkg` ZIP (`collection.anki21b`, zstd
 * framed) and legacy ZIP or bare SQLite collections. Field order comes from
 * the notetype metadata, so `front`/`back`/`hint` keep their meaning.
 */
export function parseApkg(bytes) {
    if (isZip(bytes)) {
        const entries = unzipSync(bytes, {
            filter(file) {
                if (!COLLECTION_ENTRY_NAMES.has(file.name))
                    return false;
                if (file.originalSize > APKG_MAX_DECOMPRESSED_BYTES ||
                    file.size > APKG_MAX_DECOMPRESSED_BYTES) {
                    throw new Error('Anki collection exceeds maximum uncompressed size');
                }
                return true;
            },
        });
        return readCollection(collectionFromZip(entries));
    }
    if (isZstd(bytes)) {
        return readCollection({
            layout: 'modern',
            bytes: decompressZstd(bytes),
        });
    }
    return readCollection({ layout: 'sqlite', bytes: Buffer.from(bytes) });
}
//# sourceMappingURL=apkg.js.map