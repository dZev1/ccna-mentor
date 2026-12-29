/**
 * Deterministic golden fixture exporter for TypeScript -> Rust parity testing.
 *
 * Exports:
 * - tools/parity/golden/content-bundle.json (static CC0 domains/topics/questions/cards)
 * - tools/parity/golden/labs-catalog.json   (static 38 NetSim lab specs)
 * - tools/parity/golden/foundation.json     (PRNG, IPv4, IPv6, contentHash, tabular import)
 * - tools/parity/golden/drills.json         (subnet, show, 28 generators, exam, plan, FSRS-6)
 * - tools/parity/golden/netsim.json         (boot, solution, recompute, and grade results for all 38 labs)
 *
 * Run:
 *   pnpm exec tsx tools/parity/export-golden.ts           # write golden files
 *   pnpm exec tsx tools/parity/export-golden.ts --check   # verify committed golden files match TS output
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  bundle,
  generators,
  validatedBundle,
} from "../../packages/content/src/index.ts";
import {
  LAB_CATALOG,
  SUBNET_EXERCISE_TYPES,
  SHOW_EXERCISE_TYPES,
  bootLabNetwork,
  buildAttempt,
  buildExpectedNetwork,
  checkLabsCatalog,
  computePlan,
  computeReadiness,
  createRng,
  createScheduler,
  generateExercise,
  generateShowExercise,
  gradeLab,
  hashContent,
  ipv4,
  ipv6,
  parseTabular,
  persistableCard,
  recomputeTopology,
  scoreAttempt,
  solve,
  solveShowExercise,
  type Difficulty,
  type PoolQuestion,
  type UiGrade,
} from "../../packages/shared/src/index.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(HERE, "golden");
const CHECK_MODE = process.argv.includes("--check");

function stableJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function buildFoundationGolden() {
  const rng = createRng("ccna-golden-seed-1");
  const rngNext = Array.from({ length: 10 }, () => rng.next());
  const rngInts = Array.from({ length: 10 }, () => rng.int(1, 100));
  const rngShuffle = rng.shuffle(["a", "b", "c", "d", "e", "f", "g"]);
  const rngSample = rng.sample(["r1", "r2", "sw1", "sw2", "pc1", "pc2"], 3);
  const rngNonAscii = createRng("es-ñ-ccna-🚀");
  const rngNonAsciiNext = Array.from({ length: 5 }, () => rngNonAscii.next());

  const parsedIpv4 = [
    "10.0.1.1",
    "192.168.10.254",
    "0.0.0.0",
    "255.255.255.255",
  ].map((s) => ({
    input: s,
    value: ipv4.parseIpv4(s),
    formatted: ipv4.formatIpv4(ipv4.parseIpv4(s)),
  }));

  const vlsmRes = ipv4.vlsm(ipv4.parseCidr("172.16.0.0/22"), [
    { id: "hq", hosts: 200 },
    { id: "branch-a", hosts: 50 },
    { id: "branch-b", hosts: 25 },
    { id: "wan", hosts: 2 },
  ]);

  const summary = ipv4.summarize([
    ipv4.parseCidr("10.20.0.0/24"),
    ipv4.parseCidr("10.20.1.0/24"),
    ipv4.parseCidr("10.20.2.0/24"),
    ipv4.parseCidr("10.20.3.0/24"),
  ]);

  const ipv6Samples = [
    "2001:0db8:0000:0000:0000:ff00:0042:8329",
    "fe80::1",
    "::1",
    "::",
    "::ffff:192.0.2.128",
  ].map((s) => {
    const val = ipv6.parseIpv6(s);
    return {
      input: s,
      hex: val.toString(16).padStart(32, "0"),
      formatted: ipv6.formatIpv6(val),
    };
  });

  const eui64Iid = ipv6.eui64FromMac("00:50:79:66:68:0b");
  const eui64 = eui64Iid.toString(16).padStart(16, "0");
  const linkLocal = ipv6.linkLocalFromMac("00:50:79:66:68:0b");

  const csvSample = parseTabular(
    'front,back,hint,topic\n"OSPF AD","110","Internal","d3-ospf"\n"Static ""default""","0.0.0.0/0",,d3-static-routing\n',
    "csv",
  );

  return {
    contentHash: hashContent(bundle),
    rng: {
      seed: "ccna-golden-seed-1",
      next: rngNext,
      ints: rngInts,
      shuffle: rngShuffle,
      sample: rngSample,
      nonAsciiSeed: "es-ñ-ccna-🚀",
      nonAsciiNext: rngNonAsciiNext,
    },
    ipv4: {
      parsed: parsedIpv4,
      vlsm: {
        allocations: vlsmRes.allocations.map((a) => ({
          id: a.id,
          cidr: ipv4.formatCidr(a.cidr),
          usableHosts: ipv4.usableAddresses(a.cidr),
        })),
      },
      summary: summary.map((c) => ipv4.formatCidr(c)),
    },
    ipv6: {
      parsed: ipv6Samples,
      eui64,
      linkLocal,
    },
    csvSample,
  };
}

function buildDrillsGolden() {
  const subnetCases = SUBNET_EXERCISE_TYPES.map((type) => {
    const ex = generateExercise({
      type,
      difficulty: 3,
      seed: `golden-sub-${type}`,
    });
    const solved = solve(ex);
    return { exercise: ex, solved };
  });

  const showCases = SHOW_EXERCISE_TYPES.map((type) => {
    const solved = solveShowExercise({
      type,
      difficulty: 3,
      seed: `golden-show-${type}`,
    });
    const generated = generateShowExercise({
      type,
      difficulty: 3,
      seed: `golden-show-${type}`,
    });
    return { type, solved, generated };
  });

  const generatorCases = generators.map((gen) => {
    const topic = bundle.topics.find((t) => t.generatorIds.includes(gen.id));
    if (!topic) throw new Error(`No topic for generator ${gen.id}`);
    const draws = ([1, 3, 5] as Difficulty[]).map((difficulty) => {
      const rng = createRng(`golden-gen:${gen.id}:${difficulty}`);
      return {
        difficulty,
        question: gen.generate({
          rng,
          difficulty,
          topicId: topic.id,
          domainId: topic.domainId,
        }),
      };
    });
    return { id: gen.id, topicId: topic.id, domainId: topic.domainId, draws };
  });

  // Build deterministic 100-question exam attempt and score it
  const weightByDomain = Object.fromEntries(
    bundle.domains.map((d) => [d.id, d.weight]),
  );
  const pool: PoolQuestion[] = [];
  for (const q of bundle.questions) {
    const topic = bundle.topics.find((t) => t.id === q.topicId);
    if (!topic) continue;
    pool.push({
      source: "authored",
      id: `authored:${q.id}`,
      type: q.type,
      stem: q.stem,
      options: q.options,
      correct: q.correct,
      explanation: q.explanation,
      difficulty: q.difficulty,
      domainId: topic.domainId,
      topicId: q.topicId,
      tags: q.tags,
    });
  }
  for (const gen of generators) {
    const topic = bundle.topics.find((t) => t.generatorIds.includes(gen.id));
    if (!topic) continue;
    const rng = createRng(`golden-exam:pool:${gen.id}`);
    for (let i = 0; i < 12; i++) {
      const difficulty = ((i % 5) + 1) as Difficulty;
      const gq = gen.generate({
        rng,
        difficulty,
        topicId: topic.id,
        domainId: topic.domainId,
      });
      pool.push({
        source: "generated",
        id: `${gen.id}#${i}`,
        type: gq.type,
        stem: gq.stem,
        options: gq.options,
        correct: gq.correct,
        explanation: gq.explanation,
        difficulty,
        domainId: topic.domainId,
        topicId: topic.id,
        tags: gq.tags,
      });
    }
  }
  const attempt = buildAttempt({
    id: "att-golden-1",
    startedAt: 1767225600000,
    pool,
    config: { kind: "exam", count: 100, cutoff: 825, weightByDomain },
    seed: "golden-exam",
  });
  // Answer first 80 correctly, last 20 with first option
  const answeredItems = attempt.items.map((item, idx) => {
    const chosen =
      idx < 80 ? [...item.question.correct] : [item.question.options[0].id];
    const copy = {
      ...item,
      chosen,
      correct: null as boolean | null,
      timeMs: 1000,
    };
    copy.correct =
      idx < 80
        ? true
        : item.question.correct.length === 1 &&
          item.question.correct[0] === item.question.options[0].id;
    return copy;
  });
  const scored = scoreAttempt(answeredItems, { weightByDomain, cutoff: 825 });

  const plan = computePlan(
    { today: "2026-01-01", examDate: "2026-03-02", minutesPerDay: 60 },
    bundle.domains.map((d, idx) => ({
      domainId: d.id,
      weight: d.weight,
      accuracy: 0.45 + idx * 0.08,
    })),
  );
  const readiness = computeReadiness({
    domains: bundle.domains.map((d, idx) => ({
      domainId: d.id,
      weight: d.weight,
      accuracy: 0.55 + idx * 0.06,
    })),
    coveredTopics: 9,
    totalTopics: 12,
    daysSinceStudy: 2,
    recentMockScores: [760, 810, 845],
  });

  // FSRS-6 deterministic review sequence
  const scheduler = createScheduler({ desiredRetention: 0.9 });
  let card = scheduler.emptyCard(new Date("2026-01-01T00:00:00.000Z"));
  const grades: readonly { grade: UiGrade; at: string }[] = [
    { grade: 2, at: "2026-01-01T00:00:00.000Z" },
    { grade: 2, at: "2026-01-01T00:15:00.000Z" },
    { grade: 3, at: "2026-01-04T00:00:00.000Z" },
    { grade: 0, at: "2026-01-20T00:00:00.000Z" },
    { grade: 1, at: "2026-01-20T00:20:00.000Z" },
    { grade: 2, at: "2026-01-22T00:00:00.000Z" },
  ];
  const fsrsSteps = grades.map((step) => {
    const res = scheduler.grade(card, step.grade, new Date(step.at));
    card = res.card;
    return {
      grade: step.grade,
      at: step.at,
      scheduledDays: res.scheduledDays,
      persisted: persistableCard(card),
    };
  });

  return {
    subnetCases,
    showCases,
    generatorCases,
    exam: {
      poolSize: pool.length,
      itemIds: attempt.items.map((i) => ({
        id: i.question.id,
        domainId: i.question.domainId,
        type: i.question.type,
        difficulty: i.question.difficulty,
      })),
      scored,
    },
    plan,
    readiness,
    fsrsSteps,
  };
}

function buildNetsimGolden() {
  const issues = checkLabsCatalog(LAB_CATALOG, {
    domains: bundle.domains,
    topics: bundle.topics,
  });
  if (issues.length > 0) {
    throw new Error(`Invalid lab catalog: ${JSON.stringify(issues)}`);
  }
  const labs = LAB_CATALOG.map((lab) => {
    const initial = bootLabNetwork(lab);
    recomputeTopology(initial);
    const initialGrade = gradeLab(lab, initial);

    const expected = buildExpectedNetwork(lab);
    recomputeTopology(expected);
    const expectedGrade = gradeLab(lab, expected);

    return {
      id: lab.id,
      kind: lab.kind,
      initialPassed: initialGrade.passed,
      initialScore: initialGrade.score,
      initialChecks: initialGrade.checks,
      expectedPassed: expectedGrade.passed,
      expectedScore: expectedGrade.score,
      expectedChecks: expectedGrade.checks,
      capturedFlag: expectedGrade.capturedFlag ?? null,
    };
  });
  return { count: labs.length, labs };
}

function main() {
  validatedBundle();
  const files: Record<string, string> = {
    "content-bundle.json": stableJson(bundle),
    "labs-catalog.json": stableJson(LAB_CATALOG),
    "foundation.json": stableJson(buildFoundationGolden()),
    "drills.json": stableJson(buildDrillsGolden()),
    "netsim.json": stableJson(buildNetsimGolden()),
  };

  if (CHECK_MODE) {
    let mismatches = 0;
    for (const [name, expected] of Object.entries(files)) {
      const target = resolve(OUT_DIR, name);
      let actual: string;
      try {
        actual = readFileSync(target, "utf8");
      } catch {
        console.error(`MISSING: ${name}`);
        mismatches++;
        continue;
      }
      if (actual !== expected) {
        console.error(
          `DRIFT: ${name} (${actual.length} bytes vs expected ${expected.length} bytes)`,
        );
        mismatches++;
      }
    }
    if (mismatches > 0) {
      process.exit(1);
    }
    console.log(
      `OK: ${Object.keys(files).length} golden files match TS trunk (contentHash=${hashContent(bundle)})`,
    );
    return;
  }

  mkdirSync(OUT_DIR, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(resolve(OUT_DIR, name), content, "utf8");
  }
  console.log(
    `Wrote ${Object.keys(files).length} golden files to ${OUT_DIR} (contentHash=${hashContent(bundle)}, labs=${LAB_CATALOG.length})`,
  );
}

main();
