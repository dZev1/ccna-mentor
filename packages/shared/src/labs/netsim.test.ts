import { describe, expect, it } from "vitest";
import {
  LAB_CATALOG,
  applyScript,
  autocompleteCommand,
  bootLabNetwork,
  checkLabsCatalog,
  computeEui64Address,
  effectiveLinkLocal,
  executeCommand,
  findLab,
  formatVlanList,
  getPrompt,
  gradeLab,
  isValidIpv6,
  isValidSubnetMask,
  normalizeInterfaceName,
  normalizeIpv6,
  parseIpv6Prefix,
  parseVlanList,
  recomputeTopology,
  simulatePacket,
} from "./index.ts";

describe("ios-names helpers", () => {
  it("normalizes Cisco IOS interface abbreviations", () => {
    expect(normalizeInterfaceName("g0/0")).toBe("GigabitEthernet0/0");
    expect(normalizeInterfaceName("gi 0/0.10")).toBe("GigabitEthernet0/0.10");
    expect(normalizeInterfaceName("fa0/1")).toBe("FastEthernet0/1");
    expect(normalizeInterfaceName("lo0")).toBe("Loopback0");
    expect(normalizeInterfaceName("po1")).toBe("Port-channel1");
    expect(normalizeInterfaceName("vl10")).toBe("Vlan10");
    expect(normalizeInterfaceName("invalid")).toBeNull();
  });

  it("rejects non-contiguous subnet masks", () => {
    expect(isValidSubnetMask("255.255.255.0")).toBe(true);
    expect(isValidSubnetMask("255.255.255.252")).toBe(true);
    expect(isValidSubnetMask("0.0.0.0")).toBe(true);
    expect(isValidSubnetMask("255.0.255.0")).toBe(false);
    expect(isValidSubnetMask("255.255.255.1")).toBe(false);
  });

  it("parses and formats VLAN ranges", () => {
    expect(parseVlanList("10,20-22,99")).toEqual([10, 20, 21, 22, 99]);
    expect(formatVlanList([99, 21, 20, 10, 22])).toBe("10,20-22,99");
    expect(parseVlanList("0,5000")).toBeNull();
  });
});

describe("Cisco IOS CLI parser & UX", () => {
  it("supports mode transitions, abbreviations, direct submode jumps, and Ctrl+Z", () => {
    const lab = findLab("d1-basic-router-setup")!;
    const net = bootLabNetwork(lab);

    expect(getPrompt(net.devices.r1!)).toBe("R1>");
    expect(executeCommand(net, "r1", "en").prompt).toBe("R1#");
    expect(executeCommand(net, "r1", "conf t").prompt).toBe("R1(config)#");
    expect(executeCommand(net, "r1", "int g0/0").prompt).toBe("R1(config-if)#");
    // Direct submode jump without typing `exit` first
    expect(executeCommand(net, "r1", "int lo0").prompt).toBe("R1(config-if)#");
    // Ctrl+Z returns straight to privileged EXEC
    expect(executeCommand(net, "r1", "\x1a").prompt).toBe("R1#");
  });

  it("reports ambiguous, incomplete, and invalid commands with caret marker", () => {
    const lab = findLab("d1-basic-router-setup")!;
    const net = bootLabNetwork(lab);
    executeCommand(net, "r1", "enable");

    const amb = executeCommand(net, "r1", "c");
    expect(amb.output[0]).toContain("% Ambiguous command");

    const inc = executeCommand(net, "r1", "configure");
    expect(inc.output[0]).toBe("% Incomplete command.");

    const inv = executeCommand(net, "r1", "boguscmd");
    expect(inv.output.join("\n")).toContain(
      "% Invalid input detected at '^' marker.",
    );
  });

  it("provides context help (?), Tab autocomplete, do commands, and output pipes", () => {
    const lab = findLab("d1-basic-router-setup")!;
    const net = bootLabNetwork(lab);
    executeCommand(net, "r1", "enable");

    const help = executeCommand(net, "r1", "?");
    expect(help.output.some((l) => l.includes("configure"))).toBe(true);

    const auto = autocompleteCommand(net, "r1", "conf");
    expect(auto.completed).toBe("configure ");

    executeCommand(net, "r1", "conf t");
    executeCommand(net, "r1", "hostname CORE-R1");
    const doShow = executeCommand(
      net,
      "r1",
      "do show running-config | include hostname",
    );
    expect(doShow.output).toEqual(["hostname CORE-R1"]);

    // Deep contextual `?` help & multi-word Tab completion
    executeCommand(net, "r1", "int g0/0");
    expect(
      executeCommand(net, "r1", "ip ?").output.some((l) =>
        l.includes("address"),
      ),
    ).toBe(true);
    expect(
      executeCommand(net, "r1", "ip address ?").output.some((l) =>
        l.includes("A.B.C.D"),
      ),
    ).toBe(true);
    expect(
      executeCommand(net, "r1", "ip address 192.168.10.1 ?").output.some((l) =>
        l.includes("IP subnet mask"),
      ),
    ).toBe(true);
    expect(
      executeCommand(net, "r1", "ip address 192.168.10.1 255.255.255.0 ?")
        .output,
    ).toEqual(["  <cr>"]);
    expect(autocompleteCommand(net, "r1", "ip add").completed).toBe(
      "ip address ",
    );
  });

  it("supports PC commands (ipconfig /renew and ping)", () => {
    const lab = findLab("d4-dhcp-server-setup")!;
    const net = bootLabNetwork(lab);

    const before = executeCommand(net, "pc1", "ipconfig /renew");
    expect(before.output.join("\n")).toContain("DHCP request failed");

    applyScript(net, "r1", lab.solution.r1!, { strict: true });
    const after = executeCommand(net, "pc1", "ipconfig /renew");
    expect(after.output.join("\n")).toContain("192.168.10.11");

    const ping = executeCommand(net, "pc1", "ping 1.1.1.1");
    expect(ping.output.join("\n")).toContain("0% loss");
  });
});

describe("protocol simulation engine", () => {
  it("keeps OSPF stuck in EXSTART on MTU mismatch and converges to FULL once fixed", () => {
    const lab = findLab("d1-transit-mtu-mismatch")!;
    const net = bootLabNetwork(lab);

    const initialDerived = recomputeTopology(net);
    expect(initialDerived.ospfNeighbors.r1?.[0]?.state).toBe("EXSTART");
    expect(simulatePacket(net, "pc1", "10.1.1.1").reachable).toBe(false);

    applyScript(net, "r2", lab.solution.r2!, { strict: true });
    const fixedDerived = recomputeTopology(net);
    expect(fixedDerived.ospfNeighbors.r1?.[0]?.state).toBe("FULL");
    expect(simulatePacket(net, "pc1", "10.1.1.1").reachable).toBe(true);
  });

  it("enforces extended ACL port filtering while allowing ICMP", () => {
    const lab = findLab("d5-acl-extended-web")!;
    const net = bootLabNetwork(lab);
    applyScript(net, "r2", lab.solution.r2!, { strict: true });

    const telnet = simulatePacket(net, "pc1", "10.1.1.1", {
      protocol: "tcp",
      dstPort: 23,
    });
    expect(telnet.reachable).toBe(false);
    expect(telnet.reason).toContain("ACL BLOCK_TELNET");

    const icmp = simulatePacket(net, "pc1", "10.1.1.1", { protocol: "icmp" });
    expect(icmp.reachable).toBe(true);
  });
});

describe("Boson-style semantic grader", () => {
  it("ignores abbreviations, command order, and show commands", () => {
    const lab = findLab("d1-basic-router-setup")!;
    const net = bootLabNetwork(lab);

    // Configure in reverse order, with abbreviations, typos, and show commands
    applyScript(
      net,
      "r1",
      [
        "en",
        "sh ip int br",
        "conf t",
        "int lo0",
        "ip add 1.1.1.1 255.255.255.255",
        "int g0/0",
        "no sh",
        "ip add 192.168.10.1 255.255.255.0",
        "end",
        "sh run",
        "wr",
      ],
      { strict: true },
    );

    const report = gradeLab(lab, net);
    expect(report.passed).toBe(true);
    expect(report.score).toBe(100);
    expect(report.devices[0]?.missing).toEqual([]);
    expect(report.devices[0]?.extra).toEqual([]);
  });

  it("flags extra unrequested commands and passes once they are removed", () => {
    const lab = findLab("d1-basic-router-setup")!;
    const net = bootLabNetwork(lab);
    applyScript(net, "r1", lab.solution.r1!, { strict: true });

    // Add an unrequested extra command (and save so `saved` check still holds)
    applyScript(
      net,
      "r1",
      [
        "en",
        "conf t",
        "int lo99",
        "ip add 9.9.9.9 255.255.255.255",
        "end",
        "wr",
      ],
      { strict: true },
    );

    const withExtra = gradeLab(lab, net);
    expect(withExtra.passed).toBe(false);
    expect(withExtra.devices[0]?.missing).toEqual([]);
    expect(withExtra.devices[0]?.extra).toContain(
      "interface Loopback99 > ip address 9.9.9.9 255.255.255.255",
    );

    // Remove the extra loopback and re-save
    applyScript(net, "r1", ["conf t", "no interface Loopback99", "end", "wr"], {
      strict: true,
    });
    const cleaned = gradeLab(lab, net);
    expect(cleaned.passed).toBe(true);
    expect(cleaned.score).toBe(100);
  });

  it('accepts named well-known port "telnet" as semantically equal to "23"', () => {
    const lab = findLab("d5-acl-extended-web")!;
    const net = bootLabNetwork(lab);
    applyScript(
      net,
      "r2",
      [
        "en",
        "conf t",
        "ip access-list extended BLOCK_TELNET",
        "deny tcp 192.168.10.0 0.0.0.255 host 10.1.1.1 eq telnet",
        "permit ip any any",
        "int g0/1",
        "ip access-group BLOCK_TELNET in",
        "end",
      ],
      { strict: true },
    );
    const report = gradeLab(lab, net);
    expect(report.passed).toBe(true);
    expect(report.score).toBe(100);
  });
});

describe("LAB_CATALOG self-verification", () => {
  const gradedLabs = LAB_CATALOG.filter((lab) => lab.kind !== "sandbox");
  const sandboxes = LAB_CATALOG.filter((lab) => lab.kind === "sandbox");

  it("contains 35 graded labs and 3 free sandboxes with unique IDs", () => {
    expect(gradedLabs).toHaveLength(35);
    expect(sandboxes).toHaveLength(3);
    const ids = new Set(LAB_CATALOG.map((l) => l.id));
    expect(ids.size).toBe(LAB_CATALOG.length);
  });

  for (const lab of gradedLabs) {
    it(`lab "${lab.id}" fails initially and passes at 100% with its reference solution`, () => {
      const initial = bootLabNetwork(lab);
      const initialReport = gradeLab(lab, initial);
      expect(initialReport.passed).toBe(false);

      for (const [deviceId, cmds] of Object.entries(lab.solution)) {
        applyScript(initial, deviceId, cmds, { strict: true });
      }

      const solvedReport = gradeLab(lab, initial);
      expect(solvedReport.checks.every((c) => c.passed)).toBe(true);
      for (const dev of solvedReport.devices) {
        expect(dev.missing).toEqual([]);
        expect(dev.extra).toEqual([]);
      }
      expect(solvedReport.passed).toBe(true);
      expect(solvedReport.score).toBe(100);
    });
  }

  for (const sandbox of sandboxes) {
    it(`sandbox "${sandbox.id}" boots cleanly`, () => {
      const net = bootLabNetwork(sandbox);
      const derived = recomputeTopology(net);
      expect(Object.keys(net.devices).length).toBeGreaterThan(0);
      expect(Object.keys(derived.links)).toHaveLength(sandbox.links.length);
    });
  }

  it("checkLabsCatalog flags unknown domains and topics", () => {
    const issues = checkLabsCatalog(LAB_CATALOG, { domains: [], topics: [] });
    expect(issues.length).toBeGreaterThan(0);
  });
});

describe("IPv6 and OSPFv3 simulation & CLI", () => {
  it("validates IPv6 helpers, EUI-64, and effective link-local", () => {
    expect(isValidIpv6("2001:0db8:0001::1")).toBe(true);
    expect(isValidIpv6("not-an-ipv6")).toBe(false);
    expect(normalizeIpv6("2001:0DB8:0000:0000::1")).toBe("2001:db8::1");
    expect(parseIpv6Prefix("2001:db8:1::/64")).toEqual({
      address: "2001:db8:1::",
      prefix: 64,
    });
    expect(parseIpv6Prefix("2001:db8:1::1")).toBeNull();

    const eui = computeEui64Address("2001:db8:20::", 64, "00:50:79:aa:11:02");
    expect(eui).toBe("2001:db8:20:0:250:79ff:feaa:1102");

    const lab = findLab("d1-ipv6-addressing-eui64")!;
    const net = bootLabNetwork(lab);
    expect(
      effectiveLinkLocal(net.devices.r1!.interfaces["GigabitEthernet0/0"]!),
    ).toBeNull();

    applyScript(net, "r1", ["en", "conf t", "int g0/0", "ipv6 enable", "end"], {
      strict: true,
    });
    const autoLl = effectiveLinkLocal(
      net.devices.r1!.interfaces["GigabitEthernet0/0"]!,
    );
    expect(autoLl).toMatch(/^fe80::/);

    applyScript(
      net,
      "r1",
      ["conf t", "int g0/0", "ipv6 address fe80::1 link-local", "end"],
      { strict: true },
    );
    expect(
      effectiveLinkLocal(net.devices.r1!.interfaces["GigabitEthernet0/0"]!),
    ).toBe("fe80::1");
  });

  it("supports IPv6 CLI show commands, router-ospfv3 prompt, PC ipconfig/ping, and help", () => {
    const lab = findLab("d3-ospfv3-single-area")!;
    const net = bootLabNetwork(lab);
    applyScript(net, "r1", lab.solution.r1!, { strict: true });
    applyScript(net, "r2", lab.solution.r2!, { strict: true });

    expect(executeCommand(net, "r1", "conf t").prompt).toBe("R1(config)#");
    expect(executeCommand(net, "r1", "ipv6 router ospf 1").prompt).toBe(
      "R1(config-rtr)#",
    );
    expect(executeCommand(net, "r1", "end").prompt).toBe("R1#");

    expect(autocompleteCommand(net, "r1", "sh ipv6").completed).toBe(
      "sh ipv6 ",
    );
    expect(
      executeCommand(net, "r1", "show ipv6 ?").output.some((l) =>
        l.includes("ospf"),
      ),
    ).toBe(true);

    const brief = executeCommand(
      net,
      "r1",
      "show ipv6 interface brief",
    ).output.join("\n");
    expect(brief).toContain("2001:db8:1::1/128");

    const routeOut = executeCommand(net, "r2", "show ipv6 route").output.join(
      "\n",
    );
    expect(routeOut).toContain("O   2001:db8:1::1/128");

    const nbrOut = executeCommand(
      net,
      "r1",
      "show ipv6 ospf neighbor",
    ).output.join("\n");
    expect(nbrOut).toContain("2.2.2.2");
    expect(nbrOut).toContain("FULL/DR");

    const ifOut = executeCommand(
      net,
      "r1",
      "show ipv6 ospf interface",
    ).output.join("\n");
    expect(ifOut).toContain("Area 0");

    const protoOut = executeCommand(
      net,
      "r1",
      "show ipv6 protocols",
    ).output.join("\n");
    expect(protoOut).toContain("ospfv3 1");

    const pcCfg = executeCommand(net, "pc1", "ipconfig").output.join("\n");
    expect(pcCfg).toContain("2001:db8:30::10/64");

    const pcPing = executeCommand(net, "pc1", "ping 2001:db8:1::1").output.join(
      "\n",
    );
    expect(pcPing).toContain("0% loss");
  });

  it("enforces ipv6 unicast-routing and link-local static next-hop interface requirement", () => {
    const lab = findLab("d3-ipv6-static-and-default-route")!;
    const net = bootLabNetwork(lab);

    // Link-local static route without exit interface is rejected by CLI
    executeCommand(net, "r2", "enable");
    executeCommand(net, "r2", "conf t");
    const badRoute = executeCommand(net, "r2", "ipv6 route ::/0 fe80::1");
    expect(badRoute.output[0]).toContain("% Interface required");

    // Configuring routes without ipv6 unicast-routing still blocks transit forwarding
    applyScript(
      net,
      "r1",
      ["en", "conf t", "ipv6 route 2001:db8:20::/64 2001:db8:12::2", "end"],
      {
        strict: true,
      },
    );
    applyScript(net, "r2", ["ipv6 route ::/0 2001:db8:12::1", "end"], {
      strict: true,
    });
    const noUnicast = simulatePacket(net, "pc1", "2001:db8:1::1");
    expect(noUnicast.reachable).toBe(false);
    expect(noUnicast.reason).toContain("ipv6 unicast-routing");

    // Enabling ipv6 unicast-routing on both routers makes end-to-end ping succeed
    applyScript(net, "r1", ["conf t", "ipv6 unicast-routing", "end"], {
      strict: true,
    });
    applyScript(net, "r2", ["conf t", "ipv6 unicast-routing", "end"], {
      strict: true,
    });
    expect(simulatePacket(net, "pc1", "2001:db8:1::1").reachable).toBe(true);
  });

  it("models OSPFv3 failure modes (router-id, area, passive, hello, MTU EXSTART) and FULL convergence", () => {
    const lab = findLab("d3-ospfv3-single-area")!;
    const net = bootLabNetwork(lab);
    applyScript(net, "r1", lab.solution.r1!, { strict: true });
    applyScript(net, "r2", lab.solution.r2!, { strict: true });
    expect(recomputeTopology(net).ospfv3Neighbors.r1?.[0]?.state).toBe("FULL");

    // Missing router-id on pure IPv6 router prevents adjacency
    applyScript(
      net,
      "r1",
      ["conf t", "ipv6 router ospf 1", "no router-id", "end"],
      {
        strict: true,
      },
    );
    expect(recomputeTopology(net).ospfv3Neighbors.r1).toEqual([]);
    applyScript(
      net,
      "r1",
      ["conf t", "ipv6 router ospf 1", "router-id 1.1.1.1", "end"],
      {
        strict: true,
      },
    );

    // Area mismatch prevents adjacency
    applyScript(
      net,
      "r2",
      ["conf t", "int g0/0", "ipv6 ospf 1 area 1", "end"],
      {
        strict: true,
      },
    );
    expect(recomputeTopology(net).ospfv3Neighbors.r1).toEqual([]);
    applyScript(
      net,
      "r2",
      ["conf t", "int g0/0", "ipv6 ospf 1 area 0", "end"],
      {
        strict: true,
      },
    );

    // Passive interface prevents adjacency
    applyScript(
      net,
      "r1",
      ["conf t", "ipv6 router ospf 1", "passive-interface Gi0/0", "end"],
      { strict: true },
    );
    expect(recomputeTopology(net).ospfv3Neighbors.r1).toEqual([]);
    applyScript(
      net,
      "r1",
      ["conf t", "ipv6 router ospf 1", "no passive-interface Gi0/0", "end"],
      { strict: true },
    );

    // Hello timer mismatch prevents adjacency
    applyScript(
      net,
      "r2",
      ["conf t", "int g0/0", "ipv6 ospf hello-interval 30", "end"],
      {
        strict: true,
      },
    );
    expect(recomputeTopology(net).ospfv3Neighbors.r1).toEqual([]);
    applyScript(
      net,
      "r2",
      ["conf t", "int g0/0", "no ipv6 ospf hello-interval", "end"],
      {
        strict: true,
      },
    );

    // MTU mismatch gets stuck in EXSTART and drops routes, then recovers to FULL
    applyScript(net, "r2", ["conf t", "int g0/0", "ipv6 mtu 1400", "end"], {
      strict: true,
    });
    const exstart = recomputeTopology(net);
    expect(exstart.ospfv3Neighbors.r1?.[0]?.state).toBe("EXSTART");
    expect(simulatePacket(net, "pc1", "2001:db8:1::1").reachable).toBe(false);

    applyScript(net, "r2", ["conf t", "int g0/0", "no ipv6 mtu", "end"], {
      strict: true,
    });
    const converged = recomputeTopology(net);
    expect(converged.ospfv3Neighbors.r1?.[0]?.state).toBe("FULL");
    expect(simulatePacket(net, "pc1", "2001:db8:1::1").reachable).toBe(true);
  });
});

describe("NetSim security and protocol regression fixes", () => {
  it("blocks prototype pollution on CLI maps and supports Object.prototype key names like toString", () => {
    const lab = findLab("d1-basic-router-setup")!;
    const net = bootLabNetwork(lab);
    executeCommand(net, "r1", "enable");
    executeCommand(net, "r1", "conf t");

    const dhcpBad = executeCommand(net, "r1", "ip dhcp pool __proto__");
    expect(dhcpBad.output.join("\n")).toContain("Invalid input");
    executeCommand(net, "r1", "network 10.0.0.0 255.255.255.0");
    expect(({} as Record<string, unknown>).network).toBeUndefined();

    const userBad = executeCommand(
      net,
      "r1",
      "username __proto__ secret hacked",
    );
    expect(userBad.output.join("\n")).toContain("Invalid input");
    expect(({} as Record<string, unknown>).secret).toBeUndefined();

    expect(
      executeCommand(net, "r1", "ip dhcp pool constructor").output.join("\n"),
    ).toContain("Invalid input");
    expect(
      executeCommand(
        net,
        "r1",
        "ip access-list extended prototype",
      ).output.join("\n"),
    ).toContain("Invalid input");

    // Object.prototype method names such as `toString` should work safely without throwing
    expect(() => {
      executeCommand(net, "r1", "ip access-list extended toString");
      executeCommand(net, "r1", "permit ip any any");
      executeCommand(net, "r1", "interface g0/0");
      executeCommand(net, "r1", "ip address 192.168.10.1 255.255.255.0");
      executeCommand(net, "r1", "no shutdown");
      executeCommand(net, "r1", "ip access-group toString in");
      executeCommand(net, "r1", "end");
      simulatePacket(net, "pc1", "1.1.1.1");
    }).not.toThrow();
    expect(net.devices.r1!.acls["toString"]?.entries).toHaveLength(1);
  });

  it("preserves default trunk VLANs on add and seeds 1..4094 on remove", () => {
    const lab = findLab("d2-trunk-and-native-vlan")!;
    const net = bootLabNetwork(lab);

    applyScript(
      net,
      "sw1",
      [
        "en",
        "conf t",
        "int g0/1",
        "sw mode trunk",
        "sw trunk allowed vlan add 10",
        "end",
      ],
      { strict: true },
    );
    expect(
      net.devices.sw1!.interfaces["GigabitEthernet0/1"]!.trunkAllowedVlans,
    ).toBeUndefined();

    applyScript(
      net,
      "sw1",
      ["conf t", "int g0/1", "sw trunk allowed vlan remove 20", "end"],
      { strict: true },
    );
    const allowed =
      net.devices.sw1!.interfaces["GigabitEthernet0/1"]!.trunkAllowedVlans;
    expect(allowed).toBeDefined();
    expect(allowed).toHaveLength(4093);
    expect(allowed).toContain(1);
    expect(allowed).toContain(10);
    expect(allowed).not.toContain(20);
    expect(allowed).toContain(4094);

    // VLAN 10 traffic between PC1 and PC2 must still pass across Gi0/1
    applyScript(
      net,
      "sw2",
      ["en", "conf t", "int g0/1", "sw mode trunk", "end"],
      {
        strict: true,
      },
    );
    expect(simulatePacket(net, "pc1", "192.168.10.12").reachable).toBe(true);
  });

  it("forwards IPv4 exit-interface static routes without ARP failure", () => {
    const lab = findLab("d3-static-and-default-route")!;
    const net = bootLabNetwork(lab);
    applyScript(
      net,
      "r1",
      ["en", "conf t", "ip route 192.168.20.0 255.255.255.0 Gi0/0", "end"],
      { strict: true },
    );
    applyScript(
      net,
      "r2",
      ["en", "conf t", "ip route 0.0.0.0 0.0.0.0 Gi0/0", "end"],
      {
        strict: true,
      },
    );

    const derived = recomputeTopology(net);
    const r1Static = derived.routes.r1!.find(
      (r) => r.code === "S" && r.network === "192.168.20.0",
    );
    expect(r1Static?.nextHop).toBeUndefined();
    expect(r1Static?.outInterface).toBe("GigabitEthernet0/0");
    expect(simulatePacket(net, "pc1", "10.1.1.1").reachable).toBe(true);
  });

  it("fails over to floating static route and withdraws OSPF link routes when peer interface shuts down", () => {
    const floatingLab = findLab("d3-floating-static-route")!;
    const net = bootLabNetwork(floatingLab);
    applyScript(net, "r1", floatingLab.solution.r1!, { strict: true });
    expect(simulatePacket(net, "r1", "172.16.50.1").hops).toContain(
      "10.0.12.2",
    );

    // Shut down peer interface on R2 facing primary R1 link -> primary route withdraws, floating AD 5 wins
    applyScript(net, "r2", ["en", "conf t", "int g0/0", "shutdown", "end"], {
      strict: true,
    });

    const afterFailover = recomputeTopology(net);
    const activeStatic = afterFailover.routes.r1!.filter(
      (r) => r.code === "S" && r.network === "172.16.50.0",
    );
    expect(activeStatic).toHaveLength(1);
    expect(activeStatic[0]?.ad).toBe(5);
    const failoverPing = simulatePacket(net, "r1", "172.16.50.1");
    expect(failoverPing.reachable).toBe(true);
    expect(failoverPing.hops).toContain("10.0.13.2");

    // IPv4 OSPF stops advertising networks on physically down interfaces
    const ospfLab = findLab("d3-ospf-single-area")!;
    const ospfNet = bootLabNetwork(ospfLab);
    applyScript(ospfNet, "r1", ospfLab.solution.r1!, { strict: true });
    applyScript(ospfNet, "r2", ospfLab.solution.r2!, { strict: true });
    expect(
      recomputeTopology(ospfNet).routes.r1!.some(
        (r) => r.code === "O" && r.network === "192.168.30.0",
      ),
    ).toBe(true);

    ospfNet.devices.pc1!.interfaces.eth0!.adminUp = false;
    const afterOspfDown = recomputeTopology(ospfNet);
    expect(
      afterOspfDown.routes.r1!.some(
        (r) => r.code === "O" && r.network === "192.168.30.0",
      ),
    ).toBe(false);
  });

  it("uses Dijkstra cumulative cost in OSPF and OSPFv3 instead of hop-count BFS", () => {
    const base = findLab("d3-ospf-single-area")!;
    const net = bootLabNetwork(base);
    // Build a 3-router triangle R1-R2-R3 plus direct high-cost R1-R3 link
    net.devices.r3 = structuredClone(net.devices.r2!);
    net.devices.r3.id = "r3";
    net.devices.r3.hostname = "R3";
    net.devices.r3.interfaces = {
      "GigabitEthernet0/1": {
        name: "GigabitEthernet0/1",
        adminUp: true,
        ip: "10.0.23.2",
        mask: "255.255.255.252",
        mtu: 1500,
      },
      "GigabitEthernet0/2": {
        name: "GigabitEthernet0/2",
        adminUp: true,
        ip: "10.0.13.2",
        mask: "255.255.255.252",
        mtu: 1500,
        ospfCost: 1000,
      },
    };
    net.devices.r1!.interfaces["GigabitEthernet0/2"] = {
      name: "GigabitEthernet0/2",
      adminUp: true,
      ip: "10.0.13.1",
      mask: "255.255.255.252",
      mtu: 1500,
      ospfCost: 1000,
    };
    net.devices.r2!.interfaces["GigabitEthernet0/2"] = {
      name: "GigabitEthernet0/2",
      adminUp: true,
      ip: "10.0.23.1",
      mask: "255.255.255.252",
      mtu: 1500,
    };
    net.links.push(
      {
        id: "l-r1-r3",
        a: { device: "r1", iface: "GigabitEthernet0/2" },
        b: { device: "r3", iface: "GigabitEthernet0/2" },
      },
      {
        id: "l-r2-r3",
        a: { device: "r2", iface: "GigabitEthernet0/2" },
        b: { device: "r3", iface: "GigabitEthernet0/1" },
      },
    );
    applyScript(net, "r1", base.solution.r1!, { strict: true });
    applyScript(
      net,
      "r1",
      ["conf t", "router ospf 1", "network 10.0.13.0 0.0.0.3 area 0", "end"],
      { strict: true },
    );
    applyScript(net, "r2", base.solution.r2!, { strict: true });
    applyScript(
      net,
      "r2",
      ["conf t", "router ospf 1", "network 10.0.23.0 0.0.0.3 area 0", "end"],
      { strict: true },
    );
    applyScript(
      net,
      "r3",
      [
        "en",
        "conf t",
        "router ospf 1",
        "router-id 3.3.3.3",
        "network 10.0.13.0 0.0.0.3 area 0",
        "network 10.0.23.0 0.0.0.3 area 0",
        "end",
      ],
      { strict: true },
    );

    const derived = recomputeTopology(net);
    const r3ToLoopback = derived.routes.r3!.find(
      (r) => r.code === "O" && r.network === "10.1.1.1",
    );
    // Direct link costs 1000 (+1 = 1001); 2-hop via R2 costs 1 + 1 (+1 = 3)
    expect(r3ToLoopback?.nextHop).toBe("10.0.23.1");
    expect(r3ToLoopback?.metric).toBe(3);

    // Same Dijkstra verification for OSPFv3
    const v6Lab = findLab("d3-ospfv3-single-area")!;
    const v6Net = bootLabNetwork(v6Lab);
    v6Net.devices.r3 = structuredClone(v6Net.devices.r2!);
    v6Net.devices.r3.id = "r3";
    v6Net.devices.r3.hostname = "R3";
    v6Net.devices.r3.interfaces = {
      "GigabitEthernet0/1": {
        name: "GigabitEthernet0/1",
        adminUp: true,
        mtu: 1500,
        ipv6Enabled: true,
        ipv6Addresses: [{ kind: "link-local", address: "fe80::23:3" }],
        ospfv3: { processId: 1, area: 0 },
      },
      "GigabitEthernet0/2": {
        name: "GigabitEthernet0/2",
        adminUp: true,
        mtu: 1500,
        ipv6Enabled: true,
        ipv6Addresses: [{ kind: "link-local", address: "fe80::13:3" }],
        ospfv3: { processId: 1, area: 0 },
        ospfv3Cost: 1000,
      },
    };
    v6Net.devices.r1!.interfaces["GigabitEthernet0/2"] = {
      name: "GigabitEthernet0/2",
      adminUp: true,
      mtu: 1500,
      ipv6Enabled: true,
      ipv6Addresses: [{ kind: "link-local", address: "fe80::13:1" }],
      ospfv3: { processId: 1, area: 0 },
      ospfv3Cost: 1000,
    };
    v6Net.devices.r2!.interfaces["GigabitEthernet0/2"] = {
      name: "GigabitEthernet0/2",
      adminUp: true,
      mtu: 1500,
      ipv6Enabled: true,
      ipv6Addresses: [{ kind: "link-local", address: "fe80::23:2" }],
      ospfv3: { processId: 1, area: 0 },
    };
    v6Net.links.push(
      {
        id: "v6-13",
        a: { device: "r1", iface: "GigabitEthernet0/2" },
        b: { device: "r3", iface: "GigabitEthernet0/2" },
      },
      {
        id: "v6-23",
        a: { device: "r2", iface: "GigabitEthernet0/2" },
        b: { device: "r3", iface: "GigabitEthernet0/1" },
      },
    );
    applyScript(v6Net, "r1", v6Lab.solution.r1!, { strict: true });
    applyScript(v6Net, "r2", v6Lab.solution.r2!, { strict: true });
    applyScript(
      v6Net,
      "r3",
      [
        "en",
        "conf t",
        "ipv6 unicast-routing",
        "ipv6 router ospf 1",
        "router-id 3.3.3.3",
        "end",
      ],
      { strict: true },
    );
    const v6Derived = recomputeTopology(v6Net);
    const r3ToV6Loop = v6Derived.ipv6Routes.r3!.find(
      (r) => r.code === "O" && r.network === "2001:db8:1::1",
    );
    expect(r3ToV6Loop?.nextHop).toBe("fe80::23:2");
    expect(r3ToV6Loop?.metric).toBe(3);
  });

  it("tracks distinct DHCP leases per client and falls back to helper-address when local pools do not match", () => {
    const lab = findLab("d4-dhcp-relay-fix")!;
    const net = bootLabNetwork(lab);

    // Place a switch on R2's LAN interface so two DHCP PCs share the subnet
    net.devices.sw1 = {
      id: "sw1",
      role: "switch",
      hostname: "SW1",
      x: 640,
      y: 170,
      servicePasswordEncryption: false,
      users: {},
      lines: {},
      interfaces: {
        "GigabitEthernet0/1": {
          name: "GigabitEthernet0/1",
          adminUp: true,
          mtu: 1500,
          switchportMode: "access",
          accessVlan: 1,
        },
        "FastEthernet0/1": {
          name: "FastEthernet0/1",
          adminUp: true,
          mtu: 1500,
          switchportMode: "access",
          accessVlan: 1,
        },
        "FastEthernet0/2": {
          name: "FastEthernet0/2",
          adminUp: true,
          mtu: 1500,
          switchportMode: "access",
          accessVlan: 1,
        },
      },
      vlans: { 1: { id: 1, name: "default" } },
      stp: { mode: "rapid-pvst", priorities: {}, mac: "000c.29aa.0099" },
      staticRoutes: [],
      ipv6UnicastRouting: false,
      ipv6StaticRoutes: [],
      acls: {},
      dhcpExcluded: [],
      dhcpPools: {},
      cliMode: "user-exec",
    };
    net.devices.pc2 = {
      ...structuredClone(net.devices.pc1!),
      id: "pc2",
      hostname: "PC2",
    };
    net.links = [
      net.links[0]!,
      {
        id: "l-r2-sw1",
        a: { device: "r2", iface: "GigabitEthernet0/1" },
        b: { device: "sw1", iface: "GigabitEthernet0/1" },
      },
      {
        id: "l-sw1-pc1",
        a: { device: "sw1", iface: "FastEthernet0/1" },
        b: { device: "pc1", iface: "eth0" },
      },
      {
        id: "l-sw1-pc2",
        a: { device: "sw1", iface: "FastEthernet0/2" },
        b: { device: "pc2", iface: "eth0" },
      },
    ];

    // Configure an unrelated local DHCP pool on R2 AND ip helper-address on R2's LAN interface
    applyScript(
      net,
      "r2",
      [
        "en",
        "conf t",
        "ip dhcp pool UNRELATED_LOCAL",
        "network 172.16.99.0 255.255.255.0",
        "default-router 172.16.99.1",
        "exit",
        ...lab.solution.r2!.slice(2),
      ],
      { strict: true },
    );

    const derived = recomputeTopology(net);
    expect(derived.dhcpLeases.pc1?.ok).toBe(true);
    expect(derived.dhcpLeases.pc2?.ok).toBe(true);
    expect(derived.dhcpLeases.pc1?.ip).not.toBe(derived.dhcpLeases.pc2?.ip);
    expect(derived.dhcpLeases.pc1?.serverDeviceId).toBe("r1");
  });

  it("elects multi-hop STP root ports and collapses active EtherChannel bundles", () => {
    const stpLab = findLab("d2-stp-root-bridge")!;
    const stpNet = bootLabNetwork(stpLab);
    // Add SW3 connected only to SW2 (2 hops from SW1 once SW1 is root) with highest MAC
    stpNet.devices.sw3 = {
      ...structuredClone(stpNet.devices.sw2!),
      id: "sw3",
      hostname: "SW3",
      stp: { mode: "rapid-pvst", priorities: {}, mac: "000c.29ff.9999" },
      interfaces: {
        "GigabitEthernet0/1": {
          name: "GigabitEthernet0/1",
          adminUp: true,
          mtu: 1500,
          switchportMode: "access",
          accessVlan: 1,
        },
      },
    };
    stpNet.devices.sw2!.interfaces["GigabitEthernet0/3"] = {
      name: "GigabitEthernet0/3",
      adminUp: true,
      mtu: 1500,
      switchportMode: "access",
      accessVlan: 1,
    };
    stpNet.links.push({
      id: "l-sw2-sw3",
      a: { device: "sw2", iface: "GigabitEthernet0/3" },
      b: { device: "sw3", iface: "GigabitEthernet0/1" },
    });
    applyScript(stpNet, "sw1", stpLab.solution.sw1!, { strict: true });

    const stpDerived = recomputeTopology(stpNet);
    const sw3Vlan1 = stpDerived.stp.sw3?.find((s) => s.vlan === 1);
    expect(sw3Vlan1?.rootDeviceId).toBe("sw1");
    expect(sw3Vlan1?.ports[0]?.role).toBe("Root");
    expect(sw3Vlan1?.ports[0]?.state).toBe("FWD");

    // Active EtherChannel collapses member links into one logical Port-channel port
    const ecLab = findLab("d2-etherchannel-lacp")!;
    const ecNet = bootLabNetwork(ecLab);
    applyScript(ecNet, "sw1", ecLab.solution.sw1!, { strict: true });
    applyScript(ecNet, "sw2", ecLab.solution.sw2!, { strict: true });
    const ecDerived = recomputeTopology(ecNet);
    const sw2Stp = ecDerived.stp.sw2?.find((s) => s.vlan === 1);
    expect(sw2Stp?.ports.map((p) => p.iface)).toEqual(["Port-channel1"]);
    expect(sw2Stp?.ports[0]?.state).toBe("FWD");
    expect(sw2Stp?.ports.some((p) => p.role === "Altn")).toBe(false);
  });

  it("validates return routes and destination PC default gateways in simulatePacket", () => {
    // IPv4 return route & destination PC gateway validation
    const v4Lab = findLab("d3-static-and-default-route")!;
    const v4Net = bootLabNetwork(v4Lab);
    v4Net.devices.r1!.interfaces["GigabitEthernet0/1"] = {
      name: "GigabitEthernet0/1",
      adminUp: true,
      ip: "192.168.10.1",
      mask: "255.255.255.0",
      mtu: 1500,
    };
    v4Net.devices.pc2 = {
      ...structuredClone(v4Net.devices.pc1!),
      id: "pc2",
      hostname: "PC2",
      pc: {
        mode: "static",
        ip: "192.168.10.10",
        mask: "255.255.255.0",
        gateway: "192.168.10.1",
        mac: "00:50:79:66:68:99",
      },
    };
    v4Net.links.push({
      id: "l-r1-pc2",
      a: { device: "r1", iface: "GigabitEthernet0/1" },
      b: { device: "pc2", iface: "eth0" },
    });

    // Only R2 -> R1 default route configured; R1 lacks return route to 192.168.20.0/24
    applyScript(v4Net, "r2", v4Lab.solution.r2!, { strict: true });
    const noReturn = simulatePacket(v4Net, "pc1", "192.168.10.10");
    expect(noReturn.reachable).toBe(false);
    expect(noReturn.reason).toContain("return route");

    // Add R1 return route, then clear destination PC2 gateway -> must fail
    applyScript(v4Net, "r1", v4Lab.solution.r1!, { strict: true });
    expect(simulatePacket(v4Net, "pc1", "192.168.10.10").reachable).toBe(true);

    v4Net.devices.pc2.pc!.gateway = undefined;
    const badDstGw = simulatePacket(v4Net, "pc1", "192.168.10.10");
    expect(badDstGw.reachable).toBe(false);
    expect(badDstGw.reason).toContain("default gateway");

    // IPv6 missing return route & destination PC gateway validation
    const v6Lab = findLab("d3-ipv6-static-and-default-route")!;
    const v6Net = bootLabNetwork(v6Lab);
    applyScript(v6Net, "r1", v6Lab.solution.r1!, { strict: true });
    applyScript(v6Net, "r2", v6Lab.solution.r2!, { strict: true });
    v6Net.devices.pc2 = {
      ...structuredClone(v6Net.devices.pc1!),
      id: "pc2",
      hostname: "PC2",
      pc: {
        mode: "static",
        ipv6: "2001:db8:1::10",
        ipv6Prefix: 64,
        ipv6Gateway: "2001:db8:1::1",
        mac: "00:50:79:66:68:98",
      },
    };
    v6Net.devices.r1!.interfaces["Loopback0"]!.ipv6Addresses = [
      { kind: "global", address: "2001:db8:1::1", prefix: 64 },
    ];
    v6Net.links.push({
      id: "l-r1-pc2",
      a: { device: "r1", iface: "Loopback0" },
      b: { device: "pc2", iface: "eth0" },
    });
    expect(simulatePacket(v6Net, "pc1", "2001:db8:1::10").reachable).toBe(true);

    v6Net.devices.pc2.pc!.ipv6Gateway = undefined;
    const v6BadDstGw = simulatePacket(v6Net, "pc1", "2001:db8:1::10");
    expect(v6BadDstGw.reachable).toBe(false);
    expect(v6BadDstGw.reason).toContain("IPv6 default gateway");

    v6Net.devices.pc2.pc!.ipv6Gateway = "2001:db8:1::1";
    v6Net.devices.r1!.ipv6StaticRoutes = [];
    const v6NoReturn = simulatePacket(v6Net, "pc1", "2001:db8:1::10");
    expect(v6NoReturn.reachable).toBe(false);
    expect(v6NoReturn.reason).toContain("return route");
  });

  it("rejects trailing ACL tokens, malformed VLAN ranges, and ACL kind collisions", () => {
    expect(parseVlanList("1-2-3")).toBeNull();

    const lab = findLab("d5-acl-extended-web")!;
    const net = bootLabNetwork(lab);
    executeCommand(net, "r2", "enable");
    executeCommand(net, "r2", "conf t");

    const stdTrailing = executeCommand(
      net,
      "r2",
      "access-list 10 permit 192.168.10.5 not-a-wildcard",
    );
    expect(stdTrailing.output.join("\n")).toContain("Invalid input");

    executeCommand(net, "r2", "ip access-list extended WEB_TEST");
    const gtUnsupported = executeCommand(
      net,
      "r2",
      "permit tcp any any gt 1024",
    );
    expect(gtUnsupported.output.join("\n")).toContain("Invalid input");

    const extraAfterEq = executeCommand(
      net,
      "r2",
      "permit tcp any any eq 80 extra",
    );
    expect(extraAfterEq.output.join("\n")).toContain("Invalid input");

    executeCommand(net, "r2", "exit");
    const kindCollision = executeCommand(
      net,
      "r2",
      "ip access-list standard WEB_TEST",
    );
    expect(kindCollision.output.join("\n")).toContain(
      "already exists as extended",
    );
  });
});

describe("CTF blind incident labs", () => {
  const ctfLabs = LAB_CATALOG.filter((lab) => lab.kind === "ctf");

  it("includes 5 CTF labs with zero hints and no addressing table", () => {
    expect(ctfLabs).toHaveLength(5);
    for (const lab of ctfLabs) {
      expect(lab.ctf).toBeDefined();
      expect(lab.hints).toEqual([]);
      expect(lab.addressingTable).toBeUndefined();
      expect(lab.checks.length).toBeGreaterThan(0);
    }
  });

  for (const lab of ctfLabs) {
    it(`CTF "${lab.id}" fails blind initially without spoilers and captures flag when solved`, () => {
      const net = bootLabNetwork(lab);
      const initial = gradeLab(lab, net);
      expect(initial.passed).toBe(false);
      expect(initial.devices).toEqual([]);
      expect(initial.capturedFlag).toBeUndefined();

      for (const [deviceId, cmds] of Object.entries(lab.solution)) {
        applyScript(net, deviceId, cmds, { strict: true });
      }

      const solved = gradeLab(lab, net);
      expect(solved.passed).toBe(true);
      expect(solved.score).toBe(100);
      expect(solved.devices).toEqual([]);
      expect(solved.capturedFlag).toBe(lab.ctf?.flag);
    });
  }

  it("accepts an alternative valid fix on a CTF lab without requiring an exact config diff", () => {
    const lab = findLab("ctf-sq01-silent-branch")!;
    const net = bootLabNetwork(lab);

    applyScript(
      net,
      "sw1",
      [
        "en",
        "conf t",
        "int g0/1",
        "description Uplink-to-Branch",
        "sw trunk allowed vlan add 20",
        "end",
      ],
      { strict: true },
    );
    applyScript(
      net,
      "branch",
      [
        "en",
        "conf t",
        "int g0/1.10",
        "encapsulation dot1q 10",
        "description VLAN10-GW",
        "end",
      ],
      { strict: true },
    );
    applyScript(
      net,
      "hq",
      ["en", "conf t", "ip route 192.168.0.0 255.255.0.0 10.10.0.2", "end"],
      { strict: true },
    );

    const report = gradeLab(lab, net);
    expect(report.passed).toBe(true);
    expect(report.score).toBe(100);
    expect(report.devices).toEqual([]);
    expect(report.capturedFlag).toBe(lab.ctf?.flag);
  });

  it("checkLabsCatalog rejects CTF labs with hints, addressingTable, or malformed flags", () => {
    const validCtf = findLab("ctf-sq01-silent-branch")!;
    const refs = {
      domains: [
        {
          id: "2.0",
          name: "Network Access",
          weight: 20,
          order: 2,
          objectives: [],
        },
        {
          id: "3.0",
          name: "IP Connectivity",
          weight: 25,
          order: 3,
          objectives: [],
        },
      ],
      topics: [
        {
          id: "d2-vlans",
          domainId: "2.0",
          name: "VLANs",
          objectives: [],
          note: "",
          generatorIds: [],
        },
        {
          id: "d3-static-routing",
          domainId: "3.0",
          name: "Static Routing",
          objectives: [],
          note: "",
          generatorIds: [],
        },
      ],
    };

    expect(checkLabsCatalog([validCtf], refs)).toEqual([]);

    const withHints = { ...validCtf, hints: ["Do not spoil"] };
    expect(
      checkLabsCatalog([withHints], refs).some((i) =>
        i.path.endsWith(".hints"),
      ),
    ).toBe(true);

    const withTable = {
      ...validCtf,
      addressingTable: [{ device: "HQ-R1", iface: "Lo0", ip: "10.99.0.1/32" }],
    };
    expect(
      checkLabsCatalog([withTable], refs).some((i) =>
        i.path.endsWith(".addressingTable"),
      ),
    ).toBe(true);

    const withBadFlag = {
      ...validCtf,
      ctf: { incidentCode: "SQ-01", flag: "NOT_A_VALID_FLAG" },
    };
    expect(
      checkLabsCatalog([withBadFlag], refs).some((i) =>
        i.path.endsWith(".ctf.flag"),
      ),
    ).toBe(true);

    const withRedundantSummary = {
      ...validCtf,
      summary: "Troubleshoot IPv6 routing and OSPFv3 with zero hints.",
    };
    expect(
      checkLabsCatalog([withRedundantSummary], refs).some((i) =>
        i.path.endsWith(".summary"),
      ),
    ).toBe(true);

    const withRedundantScenario = {
      ...validCtf,
      scenario:
        "PC1 cannot reach HQ. No addressing table or change notes were left behind.",
    };
    expect(
      checkLabsCatalog([withRedundantScenario], refs).some((i) =>
        i.path.endsWith(".scenario"),
      ),
    ).toBe(true);
  });
});
