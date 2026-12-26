import { eq } from "drizzle-orm";
import { Hono } from "hono";
import {
  LAB_CATALOG,
  findLab,
  type LabCatalogEntry,
  type LabCatalogEntryWithSession,
  type LabSessionStatus,
  type LabSessionSummary,
  type NetSimLabSpec,
} from "@ccna/shared";
import type { Database_ } from "../db/client.ts";
import { cards, labSessions } from "../db/schema.ts";
import { readJsonBody } from "./body.ts";

const STATUSES: readonly LabSessionStatus[] = [
  "in-progress",
  "downloaded",
  "deployed",
  "solved",
  "gave-up",
];

function catalogEntry(lab: NetSimLabSpec): LabCatalogEntry {
  return {
    id: lab.id,
    title: lab.title,
    kind: lab.kind,
    difficulty: lab.difficulty,
    domains: [...lab.domains],
    topics: [...lab.topics],
    summary: lab.summary,
    deviceCount: lab.devices.length,
    ...(lab.ctf !== undefined ? { incidentCode: lab.ctf.incidentCode } : {}),
  };
}

function sessionSummary(row: {
  id: string;
  status: string;
  updatedAt: string;
}): LabSessionSummary {
  return {
    id: row.id,
    status: row.status as LabSessionStatus,
    updatedAt: row.updatedAt,
  };
}

function formatSolutionSummary(lab: NetSimLabSpec): string {
  const parts: string[] = [];
  for (const [devId, cmds] of Object.entries(lab.solution)) {
    if (cmds.length === 0) continue;
    const dev = lab.devices.find((d) => d.id === devId);
    parts.push(`${dev?.hostname ?? devId}: ${cmds.join(" ; ")}`);
  }
  return parts.join("\n") || lab.summary;
}

export function labRoutes(db: Database_) {
  const app = new Hono();

  app.get("/", (c) => {
    const byLab = new Map<string, LabSessionSummary>();
    for (const row of db.select().from(labSessions).all()) {
      byLab.set(row.labId, sessionSummary(row));
    }

    const labs: LabCatalogEntryWithSession[] = LAB_CATALOG.map((lab) => ({
      ...catalogEntry(lab),
      session: byLab.get(lab.id) ?? null,
    }));

    return c.json({ labs });
  });

  app.get("/:id", (c) => {
    const id = c.req.param("id");
    const lab = findLab(id);
    if (lab === undefined) {
      return c.json({ error: `lab "${id}" not found` }, 404);
    }
    const existing = db
      .select()
      .from(labSessions)
      .where(eq(labSessions.labId, id))
      .all()[0];

    return c.json({
      lab,
      session: existing === undefined ? null : sessionSummary(existing),
    });
  });

  app.post("/:id/sessions", (c) => {
    const id = c.req.param("id");
    if (findLab(id) === undefined) {
      return c.json({ error: `lab "${id}" not found` }, 404);
    }

    const existing = db
      .select()
      .from(labSessions)
      .where(eq(labSessions.labId, id))
      .all()[0];
    if (existing !== undefined) {
      return c.json({ session: sessionSummary(existing) });
    }

    const now = new Date().toISOString();
    const session = {
      id: `lab-session-${Date.now().toString(36)}-${Math.floor(Math.random() * 0x100000000).toString(36)}`,
      labId: id,
      status: "in-progress" as const,
      startedAt: now,
      updatedAt: now,
    };
    db.insert(labSessions).values(session).run();
    return c.json({ session: sessionSummary(session) });
  });

  app.post("/sessions/:id/status", async (c) => {
    const sessionId = c.req.param("id");
    const body = await readJsonBody(c);
    const status = (body as { status?: unknown } | null)?.status;
    if (
      typeof status !== "string" ||
      !STATUSES.includes(status as LabSessionStatus)
    ) {
      return c.json(
        { error: `status must be one of ${STATUSES.join(", ")}` },
        400,
      );
    }

    const now = new Date().toISOString();
    const result = db
      .update(labSessions)
      .set({ status: status as LabSessionStatus, updatedAt: now })
      .where(eq(labSessions.id, sessionId))
      .run();

    if (result.changes === 0) {
      return c.json({ error: `session "${sessionId}" not found` }, 404);
    }

    const row = db
      .select()
      .from(labSessions)
      .where(eq(labSessions.id, sessionId))
      .get();
    if (row !== undefined && (status === "solved" || status === "gave-up")) {
      const lab = findLab(row.labId);
      const topicId = lab?.topics[0];
      if (
        lab !== undefined &&
        lab.kind !== "sandbox" &&
        topicId !== undefined
      ) {
        db.insert(cards)
          .values({
            id: `lab-card-${row.labId}`,
            topicId,
            front: `[Lab ${lab.id}] ${lab.title}: ${lab.summary}`,
            back: formatSolutionSummary(lab),
            hint: lab.hints[0] ?? null,
            source: "custom",
          })
          .onConflictDoUpdate({
            target: cards.id,
            set: {
              topicId,
              front: `[Lab ${lab.id}] ${lab.title}: ${lab.summary}`,
              back: formatSolutionSummary(lab),
              hint: lab.hints[0] ?? null,
            },
          })
          .run();
      }
    }
    return c.json({ session: row === undefined ? null : sessionSummary(row) });
  });

  return app;
}
