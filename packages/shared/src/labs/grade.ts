import { applyScript } from "./cli.ts";
import { recomputeTopology, simulatePacket } from "./engine.ts";
import { renderRunningConfig } from "./render.ts";
import {
  cloneNetwork,
  createEmptyNetwork,
  extractSemanticConfig,
} from "./state.ts";
import type {
  DeviceGradeReport,
  FunctionalCheck,
  FunctionalCheckResult,
  LabGradeReport,
  NetSimLabSpec,
  NetworkState,
} from "./types.ts";

/** Builds the starting network state for a lab with all initial configs applied. */
export function bootLabNetwork(spec: NetSimLabSpec): NetworkState {
  const network = createEmptyNetwork(spec);
  for (const devTemplate of spec.devices) {
    if (devTemplate.role === "pc") continue;
    if (devTemplate.initialConfig && devTemplate.initialConfig.length > 0) {
      applyScript(network, devTemplate.id, devTemplate.initialConfig, {
        strict: true,
        resetMode: "user-exec",
      });
    }
  }
  return network;
}

/** Applies the reference solution on top of the initial state to obtain the gold state. */
export function buildExpectedNetwork(spec: NetSimLabSpec): NetworkState {
  const expected = bootLabNetwork(spec);
  for (const [deviceId, cmds] of Object.entries(spec.solution)) {
    if (!expected.devices[deviceId] || cmds.length === 0) continue;
    applyScript(expected, deviceId, cmds, {
      strict: true,
      resetMode: "user-exec",
    });
  }
  return expected;
}

function runFunctionalCheck(
  network: NetworkState,
  check: FunctionalCheck,
): FunctionalCheckResult {
  const probeNetwork = cloneNetwork(network);
  const derived = recomputeTopology(probeNetwork);

  switch (check.kind) {
    case "ping": {
      const res = simulatePacket(probeNetwork, check.from, check.to);
      return {
        label: check.label,
        passed: res.reachable,
        detail: res.reachable
          ? `Reachable (${res.hops.join(" -> ")})`
          : (res.reason ?? "No response"),
      };
    }
    case "ping-blocked": {
      const res = simulatePacket(probeNetwork, check.from, check.to, {
        protocol: check.protocol ?? "icmp",
        dstPort: check.dstPort,
      });
      return {
        label: check.label,
        passed: !res.reachable,
        detail: !res.reachable
          ? `Correctly blocked (${res.reason ?? "denied"})`
          : "Traffic was permitted but should be blocked",
      };
    }
    case "ospf-full": {
      const neighbors = derived.ospfNeighbors[check.device] ?? [];
      const match = neighbors.find(
        (n) => n.neighborDeviceId === check.neighbor && n.state === "FULL",
      );
      const other = neighbors.find(
        (n) => n.neighborDeviceId === check.neighbor,
      );
      return {
        label: check.label,
        passed: match !== undefined,
        detail: match
          ? `FULL adjacency with ${match.neighborRouterId} on ${match.localInterface}`
          : other
            ? `Current state: ${other.state}${other.reason ? ` (${other.reason})` : ""}`
            : "No OSPF adjacency formed",
      };
    }
    case "ospfv3-full": {
      const neighbors = derived.ospfv3Neighbors[check.device] ?? [];
      const match = neighbors.find(
        (n) => n.neighborDeviceId === check.neighbor && n.state === "FULL",
      );
      const other = neighbors.find(
        (n) => n.neighborDeviceId === check.neighbor,
      );
      return {
        label: check.label,
        passed: match !== undefined,
        detail: match
          ? `OSPFv3 FULL adjacency with ${match.neighborRouterId} on ${match.localInterface}`
          : other
            ? `Current state: ${other.state}${other.reason ? ` (${other.reason})` : ""}`
            : "No OSPFv3 adjacency formed",
      };
    }
    case "dhcp-lease": {
      const lease = derived.dhcpLeases[check.device];
      return {
        label: check.label,
        passed: lease?.ok === true,
        detail: lease?.ok
          ? `IP ${lease.ip} / ${lease.mask} (gw ${lease.gateway ?? "-"})`
          : (lease?.reason ?? "No DHCP lease (APIPA)"),
      };
    }
    case "etherchannel-up": {
      const channels = derived.etherChannels[check.device] ?? [];
      const ch = channels.find((c) => c.groupId === check.group);
      const allBundled =
        ch !== undefined && ch.up && ch.members.every((m) => m.flag === "P");
      return {
        label: check.label,
        passed: allBundled,
        detail: allBundled
          ? `Po${ch.groupId}(SU) ${ch.protocol} with ${ch.members.length} active ports`
          : (ch?.reason ?? `Port-channel ${check.group} down or incomplete`),
      };
    }
    case "stp-root": {
      const summaries = derived.stp[check.device] ?? [];
      const entry = summaries.find((s) => s.vlan === check.vlan);
      return {
        label: check.label,
        passed: entry?.isRoot === true,
        detail: entry?.isRoot
          ? `Root Bridge for VLAN ${check.vlan} (priority ${entry.priority})`
          : `Current root for VLAN ${check.vlan}: ${entry?.rootBridgeId ?? "unknown"}`,
      };
    }
    case "nat-active": {
      const res = simulatePacket(probeNetwork, check.from, check.to);
      const ok = res.reachable && res.natTranslated === true;
      return {
        label: check.label,
        passed: ok,
        detail: ok
          ? "Traffic translated with PAT (inside -> outside)"
          : !res.reachable
            ? (res.reason ?? "Destination unreachable")
            : "Traffic arrived without NAT overload translation (check inside/outside)",
      };
    }
    case "saved": {
      const dev = probeNetwork.devices[check.device];
      const current = dev ? renderRunningConfig(dev).join("\n") : "";
      const ok =
        dev !== undefined &&
        dev.savedConfig !== undefined &&
        dev.savedConfig === current;
      return {
        label: check.label,
        passed: ok,
        detail: ok
          ? "running-config matches startup-config"
          : "Configuration not saved (copy running-config startup-config)",
      };
    }
  }
}

/**
 * Boson NetSim-style semantic grader:
 * compares each device's canonical running-config against the initial and
 * expected states so abbreviations, command order, and `show` commands are
 * ignored while missing, wrong, and extra configurations are reported clearly.
 */
export function gradeLab(
  spec: NetSimLabSpec,
  actual: NetworkState,
): LabGradeReport {
  const checkResults = spec.checks.map((check) =>
    runFunctionalCheck(actual, check),
  );

  if (spec.kind === "ctf") {
    const passedChecks = checkResults.filter((c) => c.passed).length;
    const totalChecks = checkResults.length;
    const allChecksPassed = checkResults.every((c) => c.passed);
    const score =
      totalChecks === 0 ? 100 : Math.round((passedChecks / totalChecks) * 100);
    return {
      passed: allChecksPassed,
      score,
      checks: checkResults,
      devices: [],
      capturedFlag: allChecksPassed ? spec.ctf?.flag : undefined,
    };
  }

  const initial = bootLabNetwork(spec);
  const expected = buildExpectedNetwork(spec);

  const deviceReports: DeviceGradeReport[] = [];

  let totalRequirements = checkResults.length;
  let totalMet = checkResults.filter((c) => c.passed).length;
  let extraPenalty = 0;

  for (const devTemplate of spec.devices) {
    if (devTemplate.role === "pc") continue;
    const initDev = initial.devices[devTemplate.id]!;
    const expDev = expected.devices[devTemplate.id]!;
    const actDev = actual.devices[devTemplate.id]!;

    const initSet = new Set(extractSemanticConfig(initDev));
    const expSet = new Set(extractSemanticConfig(expDev));
    const actSet = new Set(extractSemanticConfig(actDev));

    const matched: string[] = [];
    const missing: string[] = [];
    const extra: string[] = [];

    // 1. Lines the solution adds or changes relative to initial
    for (const line of expSet) {
      if (!initSet.has(line)) {
        totalRequirements += 1;
        if (actSet.has(line)) {
          matched.push(line);
          totalMet += 1;
        } else {
          missing.push(line);
        }
      }
    }

    // 2. Broken lines in initial that the solution removes
    for (const line of initSet) {
      if (!expSet.has(line)) {
        totalRequirements += 1;
        if (!actSet.has(line)) {
          matched.push(`no ${line}`);
          totalMet += 1;
        } else {
          missing.push(`Remove: ${line}`);
        }
      }
    }

    // 3. Baseline lines that both initial and expected keep, accidentally removed by user
    for (const line of initSet) {
      if (expSet.has(line) && !actSet.has(line)) {
        missing.push(`Restore: ${line}`);
        totalRequirements += 1;
      }
    }

    // 4. Extra lines added by the user that are NOT in expected
    for (const line of actSet) {
      if (!expSet.has(line) && !initSet.has(line)) {
        extra.push(line);
        extraPenalty += 1;
      }
    }

    // Include device in report if it has requirements or user changes
    if (matched.length > 0 || missing.length > 0 || extra.length > 0) {
      deviceReports.push({
        deviceId: devTemplate.id,
        hostname: actDev.hostname,
        matched,
        missing,
        extra,
      });
    }
  }

  const allChecksPassed = checkResults.every((c) => c.passed);
  const noMissing = deviceReports.every((d) => d.missing.length === 0);
  const noExtra = deviceReports.every((d) => d.extra.length === 0);

  const baseScore =
    totalRequirements === 0
      ? 100
      : Math.round((totalMet / totalRequirements) * 100);
  const score = Math.max(0, Math.min(100, baseScore - extraPenalty * 5));
  const passed = allChecksPassed && noMissing && noExtra;

  return {
    passed,
    score: passed ? 100 : Math.min(score, 95),
    checks: checkResults,
    devices: deviceReports,
  };
}
