import type { Domain, Topic } from "../../content/schema.ts";
import type { ValidationIssue } from "../../content/issues.ts";
import type { NetSimLabSpec } from "../types.ts";
import { CTF_LABS } from "./ctf.ts";
import { DOMAIN1_LABS } from "./domain1.ts";
import { DOMAIN2_LABS } from "./domain2.ts";
import { DOMAIN3_LABS } from "./domain3.ts";
import { DOMAIN4_LABS } from "./domain4.ts";
import { DOMAIN5_LABS } from "./domain5.ts";
import { SANDBOX_LABS } from "./sandboxes.ts";

const CTF_FLAG_PATTERN = /^CTF\{[a-z0-9_]+\}$/;
const CTF_REDUNDANT_COPY_PATTERNS: readonly RegExp[] = [
  /\b(?:no|zero|without)\s+(?:hints?|clues?|addressing\s+(?:table|docs?|documentation|notes?))\b/i,
  /\b(?:diagnose|investigate|troubleshoot|solve|triage)\b[^.?!]*\bblind(?:ly)?\b/i,
  /\bblind\s+(?:incident|mode|troubleshooting)\b/i,
  /\bcapture\s+the\s+flag\b/i,
];

export const LAB_CATALOG: readonly NetSimLabSpec[] = [
  ...DOMAIN1_LABS,
  ...DOMAIN2_LABS,
  ...DOMAIN3_LABS,
  ...DOMAIN4_LABS,
  ...DOMAIN5_LABS,
  ...CTF_LABS,
  ...SANDBOX_LABS,
];

export function findLab(id: string): NetSimLabSpec | undefined {
  return LAB_CATALOG.find((lab) => lab.id === id);
}

export function checkLabsCatalog(
  labs: readonly NetSimLabSpec[],
  refs: {
    readonly domains: readonly Domain[];
    readonly topics: readonly Topic[];
  },
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const knownDomains = new Set(refs.domains.map((d) => d.id));
  const knownTopics = new Set(refs.topics.map((t) => t.id));
  const seenIds = new Set<string>();

  for (const lab of labs) {
    if (seenIds.has(lab.id)) {
      issues.push({ path: `labs.${lab.id}`, message: "duplicate lab id" });
    }
    seenIds.add(lab.id);
    for (const d of lab.domains) {
      if (!knownDomains.has(d)) {
        issues.push({
          path: `labs.${lab.id}.domains`,
          message: `unknown domain "${d}"`,
        });
      }
    }
    for (const t of lab.topics) {
      if (!knownTopics.has(t)) {
        issues.push({
          path: `labs.${lab.id}.topics`,
          message: `unknown topic "${t}"`,
        });
      }
    }
    if (lab.devices.length === 0) {
      issues.push({
        path: `labs.${lab.id}.devices`,
        message: "lab must have at least one device",
      });
    }
    const deviceIds = new Set(lab.devices.map((d) => d.id));
    for (const link of lab.links) {
      if (!deviceIds.has(link.a.device)) {
        issues.push({
          path: `labs.${lab.id}.links.${link.id}.a.device`,
          message: `unknown device "${link.a.device}"`,
        });
      }
      if (!deviceIds.has(link.b.device)) {
        issues.push({
          path: `labs.${lab.id}.links.${link.id}.b.device`,
          message: `unknown device "${link.b.device}"`,
        });
      }
    }
    for (const deviceId of Object.keys(lab.solution)) {
      if (!deviceIds.has(deviceId)) {
        issues.push({
          path: `labs.${lab.id}.solution.${deviceId}`,
          message: `solution references unknown device "${deviceId}"`,
        });
      }
    }
    if (lab.kind === "ctf") {
      if (lab.ctf === undefined) {
        issues.push({
          path: `labs.${lab.id}.ctf`,
          message: "CTF lab must define ctf metadata",
        });
      } else {
        if (lab.ctf.incidentCode.trim().length === 0) {
          issues.push({
            path: `labs.${lab.id}.ctf.incidentCode`,
            message: "CTF lab incidentCode must be non-empty",
          });
        }
        if (!CTF_FLAG_PATTERN.test(lab.ctf.flag)) {
          issues.push({
            path: `labs.${lab.id}.ctf.flag`,
            message: `CTF lab flag "${lab.ctf.flag}" must match /^CTF\\{[a-z0-9_]+\\}$/`,
          });
        }
      }
      if (lab.hints.length > 0) {
        issues.push({
          path: `labs.${lab.id}.hints`,
          message: "CTF lab must not include hints",
        });
      }
      if (lab.addressingTable !== undefined) {
        issues.push({
          path: `labs.${lab.id}.addressingTable`,
          message: "CTF lab must not include an addressingTable",
        });
      }
      if (lab.checks.length === 0) {
        issues.push({
          path: `labs.${lab.id}.checks`,
          message: "CTF lab must define at least one functional check",
        });
      }
      for (const [field, text] of [
        ["summary", lab.summary],
        ["scenario", lab.scenario],
      ] as const) {
        for (const pattern of CTF_REDUNDANT_COPY_PATTERNS) {
          const match = text.match(pattern);
          if (match !== null) {
            issues.push({
              path: `labs.${lab.id}.${field}`,
              message: `CTF lab ${field} repeats blind-mode boilerplate ("${match[0]}"); the CTF badge already conveys no hints or addressing table, so describe only the incident symptom and goal`,
            });
            break;
          }
        }
      }
    }
  }
  return issues;
}
