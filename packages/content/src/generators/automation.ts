import { createStaticCaseGenerator, type StaticCase } from './static-case.ts'

const JSON_CASES = [
  {
    doc: '{"interface":"GigabitEthernet0/1","ip":{"address":"172.16.1.10","mask":"255.255.255.0"},"enabled":true}',
    key: 'the IP address',
    correct: '172.16.1.10',
    wrong: ['172.16.1.11', '255.255.255.0', 'GigabitEthernet0/1', 'true'],
    explanation: 'The nested "ip" object holds "address":"172.16.1.10" and "mask".',
  },
  {
    doc: '{"name":"R1","interfaces":2,"osi":{"model":["physical","data-link","network","transport","session","presentation","application"]}}',
    key: 'the number of interfaces',
    correct: '2',
    wrong: ['3', '"2"', 'R1', 'true'],
    explanation: 'The field "interfaces" has value 2 in the root object.',
  },
  {
    doc: '{"vlan":400,"ports":["Gi0/1","Gi0/2"],"voice":true,"untagged":40}',
    key: 'the first port in the list',
    correct: 'Gi0/1',
    wrong: ['Gi0/2', '400', '40', '"Gi0/1"'],
    explanation: 'The array "ports" lists its entries in order, and the first is Gi0/1.',
  },
  {
    doc: '{"device":"R1","vlan":400,"ports":["Gi0/1","Gi0/2"],"voice":true,"untagged":40}',
    key: 'the VLAN id',
    correct: '400',
    wrong: ['40', 'true', 'branch-1', '"400"'],
    explanation: 'The field "vlan" holds the numeric id 400 in the root object.',
  },
  {
    doc: '{"ospf":{"areas":[0,1],"routerId":"10.0.0.1","referenceBandwidth":100}}',
    key: 'the OSPF reference bandwidth',
    correct: '100',
    wrong: ['1000', '10.0.0.1', '0', '"100"'],
    explanation:
      'Inside the nested "ospf" object, "referenceBandwidth" is 100, which is the default in Mbps.',
  },
  {
    doc: '{"policy":{"match":{"protocol":"tcp","port":443},"action":{"set":"permit"}}}',
    key: 'the TCP port in the match section',
    correct: '443',
    wrong: ['80', '22', 'permit', '"443"'],
    explanation: 'The match object has "protocol":"tcp" and "port":443, so HTTPS.',
  },
  {
    doc: '{"interfaces":[{"id":"Gi0/1","up":true},{"id":"Gi0/2","up":false}]}',
    key: 'whether the second interface is up',
    correct: 'false',
    wrong: ['true', '"false"', 'Gi0/2', 'null'],
    explanation:
      'The second array entry has "up":false, which is a JSON boolean, not a string.',
  },
  {
    doc: '{"site":"branch-1","vlans":[10,20,30],"ntp":{"servers":["10.0.0.5"],"stratum":3}}',
    key: 'the NTP stratum',
    correct: '3',
    wrong: ['0', '1', '10.0.0.5', '"3"'],
    explanation: 'Inside "ntp", the field "stratum" is 3.',
  },
]

const JSON_STATIC_CASES: readonly StaticCase[] = JSON_CASES.map((scenario) => ({
  stem: `Given this JSON document, what is ${scenario.key}?\n${scenario.doc}`,
  correct: scenario.correct,
  wrong: scenario.wrong.filter((w) => w !== scenario.correct),
  explanation: scenario.explanation,
}))

export const jsonParseGenerator = createStaticCaseGenerator({
  id: 'gen-json-parse',
  minDifficulty: 1,
  maxDifficulty: 3,
  tags: ['json', 'automation', 'd6'],
  cases: JSON_STATIC_CASES,
})

const REST_METHODS = [
  {
    semantic: 'create a new resource in a collection',
    correct: 'POST',
    explanation: 'POST creates a resource (or triggers an action) on the server.',
  },
  {
    semantic: 'read an existing resource without modifying state',
    correct: 'GET',
    explanation: 'GET retrieves a representation of the resource without changing state.',
  },
  {
    semantic: 'replace an existing resource completely with a new payload',
    correct: 'PUT',
    explanation: 'PUT replaces the resource with the payload sent.',
  },
  {
    semantic: 'remove a resource permanently from the server',
    correct: 'DELETE',
    explanation: 'DELETE removes the named resource.',
  },
  {
    semantic: 'modify part of an existing resource without sending the whole object',
    correct: 'PATCH',
    explanation:
      'PATCH applies a partial change. PUT replaces the entire resource, so a partial edit should use PATCH.',
  },
  {
    semantic: 'retrieve only the response headers of a resource without the body',
    correct: 'HEAD',
    explanation:
      'HEAD is identical to GET except that the server does not return a message body in the response.',
  },
  {
    semantic: 'fetch a list of all interfaces from a RESTCONF endpoint',
    correct: 'GET',
    explanation:
      'Reading operational or configuration state in RESTCONF uses the idempotent GET method.',
  },
  {
    semantic: 'delete an ACL entry exposed at its own RESTCONF URI',
    correct: 'DELETE',
    explanation: 'Removing a specific resource by URI in RESTCONF maps to HTTP DELETE.',
  },
]

const DISTINCT_REST_METHODS = [...new Set(REST_METHODS.map((m) => m.correct))]

const REST_STATIC_CASES: readonly StaticCase[] = REST_METHODS.map((scenario) => {
  const wrongPool = DISTINCT_REST_METHODS.filter((m) => m !== scenario.correct)
  return {
    stem: `Which HTTP method should a REST client use to ${scenario.semantic}?`,
    correct: scenario.correct,
    wrong: (ctx) => ctx.rng.sample(wrongPool, 3),
    explanation: scenario.explanation,
  }
})

export const restMethodGenerator = createStaticCaseGenerator({
  id: 'gen-rest-method',
  minDifficulty: 1,
  maxDifficulty: 2,
  tags: ['rest', 'http', 'automation', 'd6'],
  cases: REST_STATIC_CASES,
})

const AUTOMATION_FACTS: readonly StaticCase[] = [
  {
    stem: 'Which configuration management tool is agentless, uses YAML playbooks and pushes changes over SSH?',
    correct: 'Ansible',
    wrong: ['Puppet', 'Chef', 'Cisco DNA Center'],
    explanation:
      'Ansible uses a push-based, agentless architecture over SSH/NETCONF and authors tasks in YAML playbooks.',
  },
  {
    stem: 'Which tool uses an agent on managed nodes that pulls declarative manifests from a central master on TCP port 8140?',
    correct: 'Puppet',
    wrong: ['Ansible', 'Chef', 'NETCONF'],
    explanation:
      'Puppet uses a pull-based master/agent model (usually over port 8140) with declarative manifests.',
  },
  {
    stem: 'Which configuration management tool organises procedural Ruby configuration files into "cookbooks" and "recipes"?',
    correct: 'Chef',
    wrong: ['Ansible', 'Puppet', 'RESTCONF'],
    explanation:
      'Chef uses a pull-based client/server architecture where desired configuration is written in Ruby recipes grouped into cookbooks.',
  },
  {
    stem: 'In Ansible, which file lists the target network devices and groups that a playbook will run against?',
    correct: 'The inventory file (hosts)',
    wrong: ['The manifest file', 'The cookbook', 'The pillar file'],
    explanation:
      'Ansible stores target hosts, groups and connection variables in its inventory file.',
  },
  {
    stem: 'How do Puppet and Chef typically apply configuration updates to managed nodes by default?',
    correct: 'Pull model - an agent on the node periodically polls the central server',
    wrong: [
      'Push model - the server opens an SSH session without any agent installed',
      'Multicast model - the controller broadcasts JSON over UDP',
      'SNMP trap model - nodes only update when an SNMPv1 trap arrives',
    ],
    explanation:
      'Both Puppet and Chef default to a pull model with an installed agent, whereas Ansible defaults to an agentless push model.',
  },
  {
    stem: 'In a controller-based SDN architecture (such as Cisco DNA Center), which interface sits between the controller and the network devices?',
    correct:
      'Southbound interface (SBI), using protocols such as NETCONF, OpenFlow or OpFlex',
    wrong: [
      'Northbound interface (NBI), using REST APIs',
      'East-west interface, using BGP EVPN only',
      'Console serial interface, using RS-232',
    ],
    explanation:
      'The southbound interface connects the SDN controller down to the data-plane switches and routers; the northbound interface exposes REST APIs upward to applications.',
  },
  {
    stem: 'Which SDN controller interface allows external orchestration scripts and applications to query and program the controller via REST APIs?',
    correct: 'Northbound interface (NBI)',
    wrong: [
      'Southbound interface (SBI)',
      'Data-plane forwarding table (FIB)',
      'Spanning Tree BPDU channel',
    ],
    explanation:
      'Northbound APIs (NBIs) face upward toward automation tools and applications, almost always as RESTful HTTP/JSON endpoints.',
  },
]

export const automationRolesGenerator = createStaticCaseGenerator({
  id: 'gen-automation-roles',
  minDifficulty: 1,
  maxDifficulty: 2,
  tags: ['automation', 'config-management', 'd6'],
  cases: AUTOMATION_FACTS,
})
