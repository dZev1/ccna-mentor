import type { Topic } from '@ccna/shared'

export const domain2Topics: readonly Topic[] = [
  {
    id: 'd2-vlans',
    domainId: '2.0',
    name: 'VLANs and Trunking',
    objectives: [
      'Create VLANs and assign switchports',
      'Configure 802.1Q trunking and native VLAN',
    ],
    note: `# VLANs y trunking

Una VLAN es un dominio de broadcast. Un switch crea una tabla MAC separada por VLAN,
asi que un host en la VLAN 10 no puede resolver la MAC de uno en la VLAN 20 aunque
esten en el mismo switch.

## Por que segmentar

- Seguridad: un broadcast storm no cruza VLANs
- Rendimiento: menos trafico compartido en cada segmento
- Organizacion: separar por departamento, por piso, por tipo de trafico

## Acceso vs trunk

- **Access port**: pertenece a **una** sola VLAN. Es lo que usa un PC.
- **Trunk**: transporta **varias** VLANs. Es lo que hay entre switches, o entre switch
  y router para router-on-a-stick.

## 802.1Q

El tag 802.1Q son **4 bytes** agregados a la trama Ethernet:

| Campo | Bits |
|---|---|
| TPID (0x8100) | 16 |
| Priority ( PCP ) | 3 |
| DEI | 1 |
| VLAN ID ( VID ) | 12 |

El VID tiene 12 bits (0–4095): el 0 y el 4095 estan reservados, asi que las VLANs
utilizables van de 1 a 4094.

## Native VLAN

La VLAN nativa es la que viaja **sin tag** por el trunk. Por defecto es la VLAN 1.
Si los dos extremos del trunk tienen native VLAN distintas, el trafico sin tag termina
en la VLAN equivocada; **PVST+** detecta la inconsistencia (PVID inconsistent) y
bloquea las VLANs afectadas hasta que ambos lados coincidan.

## show commands

- \`show vlan brief\` — lista VLANs y puertos asignados
- \`show interfaces trunk\` — que VLANs pasan por el trunk
- \`show vlan id 20\` — detalle de una VLAN
`,
    generatorIds: ['gen-vlan-length'],
  },
  {
    id: 'd2-stp',
    domainId: '2.0',
    name: 'Spanning Tree Protocol',
    objectives: [
      'Describe how STP prevents Layer 2 loops',
      'Identify root bridge, port roles and blocked ports',
    ],
    note: `# STP

## El problema que resuelve

Un switch reenvia tramas de broadcast o unknown unicast por todos los puertos excepto
el de entrada (flooding). Si hay un camino redundante, la misma trama vuelve al switch
por otro puerto y se multiplica sin fin: es un **broadcast storm**. STP evita estos
bucles eligiendo un **root bridge** como referencia y bloqueando enlaces redundantes.

## Como lo evita

STP bloquea puertos redundantes. Entre dos switches hay **exactamente un camino
activo**.

## El algoritmo, resumido

1. Todos los bridges manda BPDU con su **Bridge ID**: prioridad (base 32768, en
   pasos de 4096) + MAC address.
2. El de **menor Bridge ID** se convierte en **root bridge**.
3. En cada switch no-root, el puerto que recibe el mejor BPDU es el **root port**.
4. Cada segmento elige un puerto **designated** (el de menor Bridge ID en el
   segmento).
5. Los puertos que pierden los dos papeles van a **blocking** o **alternate**.

## Los estados

Blocking, Learning, Forwarding. Esos son los que importan. Cuando converge, queda en
**forwarding** el camino principal y en **blocking** la redundancia.

Los otros nombres son deSTP **extendido**: RSTP (802.1w) tiene discarding en vez de
blocking, y estados intermedios de propuesta y acuerdo que hacen la convergencia en
segundos en vez de ~30-50.

## Eleccion manual del root

El root por defecto es el switch con el menor MAC, que es arbitrario. En un entorno
real se elige a mano:

\`\`\`text
spanning-tree mode rapid-pvst
spanning-tree vlan 1 priority 24576
\`\`\`

## BPDU Guard

Se aplica en un **portfast** de borde. Si llega un BPDU, el puerto se bloquea. Es
defensa contra un switch no autorizado conectado a un puerto de usuario.
`,
    generatorIds: ['gen-stp-cost'],
  },
  {
    id: 'd2-etherchannel',
    domainId: '2.0',
    name: 'EtherChannel and Layer 2 Switching',
    objectives: [
      'Configure EtherChannel with LACP or PAgP',
      'Describe how a switch learns MAC addresses and floods unknown unicast',
    ],
    note: `# EtherChannel

## Por que agrupar enlaces

Si tenes 4 enlaces de 1 Gbps entre dos switches, STP bloquea 3 y te queda 1 Gbps.
EtherChannel los agrupa en **un enlace logico de 4 Gbps**, y STP ve un solo puerto.

## Los dos protocolos de negociacion

| | PAgP | LACP |
|---|---|---|
| Protocolo | Cisco | IEEE 802.3ad |
| Identificador | SNAP PID 0x0104 (\`01:00:0C:CC:CC:CC\`) | EtherType 0x8809 (\`01:80:C2:00:00:02\`) |
| Puertos por grupo | hasta 8 activos | hasta 16 (max 8 activos + 8 standby) |
| Canonico | \`channel-group 1 mode desirable\` | \`channel-group 1 mode active\` |

Modo **on** no negocia nada: funciona pero es peligroso, porque si el otro lado no lo
tiene se produce un loop de capa 2.

## Reparto de carga

EtherChannel balancea **por flujo**, no paquete a paquete, usando un hash XOR sobre los
campos elegidos con \`port-channel load-balance <metodo>\` (en muchos Catalyst clasicos el
default es \`src-mac\`, y en otras plataformas \`src-dst-ip\` o \`src-dst-mac\`):

- \`src-mac\` / \`dst-mac\` / \`src-dst-mac\` (Capa 2)
- \`src-ip\` / \`dst-ip\` / \`src-dst-ip\` (Capa 3)
- Con puertos de Capa 4 (\`src-dst-port\`, segun plataforma)

El hash toma bits de esos campos y aplica XOR para indexar un bucket del Port-channel.
Si el metodo configurado es \`src-mac\` y todo el trafico sale de un unico router o
servidor, todas las tramas caen en el mismo enlace fisico; conviene elegir un metodo acorde
al patron de trafico (como \`src-dst-ip\`).

## Como aprende un switch

1. Recibe una trama en un puerto
2. Lee la MAC origen
3. Busca en la tabla MAC
4. Si no esta, **flood**a todos los puertos del mismo VLAN menos el de entrada
5. Si esta, unicast solo a ese puerto
6. Las tramas de broadcast, multicast y el unknown unicast siempre se floodan
7. Las entradas expiran por aging (default 300 s)
`,
    generatorIds: [
      'gen-etherchannel-protocol',
      'gen-etherchannel-hash',
      'gen-switch-mac-learning',
    ],
  },
]
