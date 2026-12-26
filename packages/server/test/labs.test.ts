import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  LAB_CATALOG,
  type LabCatalogEntryWithSession,
  type LabSessionSummary,
  type NetSimLabSpec,
} from "@ccna/shared";
import { openDatabase, type Database_ } from "../src/db/client.ts";
import { ingestContent } from "../src/content/ingest.ts";
import { cards } from "../src/db/schema.ts";
import { createApp } from "../src/index.ts";
import { runMigrations } from "../src/db/migrate.ts";

let url: string;
let db: Database_;
let sqlite: ReturnType<typeof openDatabase>["sqlite"];
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  url = `file:${join(tmpdir(), `ccna-labs-${crypto.randomUUID()}.sqlite`)}`;
  const previous = process.env.CCNA_DB_URL;
  process.env.CCNA_DB_URL = url;
  try {
    runMigrations();
  } finally {
    if (previous === undefined) delete process.env.CCNA_DB_URL;
    else process.env.CCNA_DB_URL = previous;
  }
  const opened = openDatabase(url);
  db = opened.db;
  sqlite = opened.sqlite;
  ingestContent(db);
  app = createApp(db, "test.sqlite", "9.9.9");
});

afterEach(() => {
  sqlite.close();
  rmSync(url.replace(/^file:/, ""), { force: true });
  rmSync(`${url.replace(/^file:/, "")}-shm`, { force: true });
  rmSync(`${url.replace(/^file:/, "")}-wal`, { force: true });
});

describe("GET /api/labs", () => {
  it("lists every NetSim lab in the catalog", async () => {
    const response = await app.request("/api/labs");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      labs: LabCatalogEntryWithSession[];
    };
    expect(body.labs.map((lab) => lab.id)).toEqual(
      LAB_CATALOG.map((lab) => lab.id),
    );
    expect(body.labs.every((lab) => lab.session === null)).toBe(true);
  });

  it("includes CTF blind incident labs with incidentCode and fetches them by id", async () => {
    const response = await app.request("/api/labs");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      labs: LabCatalogEntryWithSession[];
    };
    const ctfLabs = body.labs.filter((lab) => lab.kind === "ctf");
    expect(ctfLabs).toHaveLength(5);
    for (const ctf of ctfLabs) {
      expect(ctf.incidentCode).toMatch(/^SQ-\d{2}$/);
    }

    const detailRes = await app.request("/api/labs/ctf-sq01-silent-branch");
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as {
      lab: NetSimLabSpec;
      session: LabSessionSummary | null;
    };
    expect(detail.lab.kind).toBe("ctf");
    expect(detail.lab.ctf?.incidentCode).toBe("SQ-01");
    expect(detail.lab.hints).toEqual([]);
    expect(detail.lab.addressingTable).toBeUndefined();
  });
});

describe("GET /api/labs/:id", () => {
  it("returns the full lab topology and solution spec", async () => {
    const response = await app.request("/api/labs/d3-ospf-area-mismatch");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      lab: NetSimLabSpec;
      session: LabSessionSummary | null;
    };
    expect(body.lab.id).toBe("d3-ospf-area-mismatch");
    expect(body.lab.devices.length).toBeGreaterThanOrEqual(2);
    expect(body.session).toBeNull();
  });

  it("answers 404 for an unknown lab", async () => {
    expect((await app.request("/api/labs/nope")).status).toBe(404);
  });
});

describe("lab sessions", () => {
  it("creates a session in-progress on first start and reuses it", async () => {
    const first = await app.request(
      "/api/labs/d3-ospf-area-mismatch/sessions",
      {
        method: "POST",
      },
    );
    expect(first.status).toBe(200);
    const bodyA = (await first.json()) as { session: LabSessionSummary };
    expect(bodyA.session.status).toBe("in-progress");

    const second = await app.request(
      "/api/labs/d3-ospf-area-mismatch/sessions",
      {
        method: "POST",
      },
    );
    const bodyB = (await second.json()) as { session: LabSessionSummary };
    expect(bodyB.session.id).toBe(bodyA.session.id);
  });

  it("moves a session to solved and surfaces it in the catalog", async () => {
    const started = (await (
      await app.request("/api/labs/d3-ospf-area-mismatch/sessions", {
        method: "POST",
      })
    ).json()) as { session: LabSessionSummary };

    const res = await app.request(
      `/api/labs/sessions/${started.session.id}/status`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "solved" }),
      },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { session: LabSessionSummary };
    expect(body.session.status).toBe("solved");

    const catalogRes = await app.request("/api/labs");
    const catalog = (await catalogRes.json()) as {
      labs: LabCatalogEntryWithSession[];
    };
    const entry = catalog.labs.find(
      (lab) => lab.id === "d3-ospf-area-mismatch",
    )!;
    expect(entry.session?.status).toBe("solved");
  });

  it("rejects an unknown status and an unknown session", async () => {
    const started = (await (
      await app.request("/api/labs/d3-ospf-area-mismatch/sessions", {
        method: "POST",
      })
    ).json()) as { session: LabSessionSummary };

    expect(
      (
        await app.request(`/api/labs/sessions/${started.session.id}/status`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status: "done" }),
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await app.request("/api/labs/sessions/nope/status", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status: "solved" }),
        })
      ).status,
    ).toBe(404);
  });

  it("integrates gave-up labs with SRS flashcards and the error notebook", async () => {
    const started = (await (
      await app.request("/api/labs/d3-ospf-area-mismatch/sessions", {
        method: "POST",
      })
    ).json()) as { session: LabSessionSummary };

    const statusRes = await app.request(
      `/api/labs/sessions/${started.session.id}/status`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "gave-up" }),
      },
    );
    expect(statusRes.status).toBe(200);

    const customCards = db
      .select()
      .from(cards)
      .all()
      .filter((c) => c.id === "lab-card-d3-ospf-area-mismatch");
    expect(customCards).toHaveLength(1);
    expect(customCards[0]!.topicId).toBe("d3-ospf");

    const errorsRes = await app.request("/api/stats/errors");
    const errorsBody = (await errorsRes.json()) as {
      errors: { topicId: string; stem: string }[];
    };
    expect(errorsBody.errors.some((e) => e.topicId === "d3-ospf")).toBe(true);
  });
});
