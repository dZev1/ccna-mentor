import type { Topic } from '@ccna/shared'

export const domain3Topics: readonly Topic[] = [
  {
    id: 'd3-static-routing',
    domainId: '3.0',
    name: 'Static Routing',
    objectives: [
      'Configure and verify static routes and default routes',
      'Describe longest prefix match in the routing table',
    ],
    note: `# Ruteo estatico

## La tabla de ruteo

El router decide con **longest prefix match**: gana la ruta con el prefijo mas largo
que coincida. Un /32 siempre gana sobre un /24, sin importar el orden en la tabla.

Para la misma longitud de prefijo se desempata por **distancia administrativa**:

| Distancia | Origen |
|---|---|
| 0 | connected |
| 1 | static |
| 5 | EIGRP summary |
| 20 | eBGP |
| 90 | EIGRP interno |
| 110 | OSPF |
| 115 | IS-IS |
| 120 | RIP |
| 170 | EIGRP externo |
| 200 | iBGP |
| 255 | no confiable, no se instala |

Ojo: la distancia administrativa compara rutas de **distinto protocolo**, no dos
rutas del mismo protocolo. Dos rutas estaticas con distinta distancia administrativa
si se pueden comparar, porque el valor es parte de la ruta.

## Comandos

\`\`\`text
ip route 192.168.20.0 255.255.255.0 10.0.0.2
ip route 0.0.0.0 0.0.0.0 203.0.113.1
\`\`\`

La forma de **next hop a mano** y la **interfaz de salida** no son equivalentes en
Ethernet. Si configuras solo la **interfaz de salida** en un enlace multiacceso
(Ethernet), el router trata la red destino como directamente conectada y envia un ARP
por **cada IP destino** (dependiendo de que el vecino tenga **Proxy ARP** habilitado).
Con una IP de **next hop**, el router solo resuelve por ARP la MAC de ese siguiente
salto, una sola vez.

## Verificar

- \`show ip route\` — tabla completa
- \`show ip route static\` — solo estaticas
- \`show ip route 192.168.20.5\` — que ruta se usaria para ese destino
- \`show ip arp\` — tabla ARP

## Sumarizacion

Una sola ruta que cubre varias redes adyacentes. 10.1.0.0/24, 10.1.1.0/24, 10.1.2.0/24
y 10.1.3.0/24 se resumen en 10.1.0.0/22. Sirve para reducir la tabla y es tema de
examen.
`,
    generatorIds: [
      'gen-subnet-network',
      'gen-subnet-broadcast',
      'gen-subnet-host-count',
      'gen-subnet-mask-from-prefix',
      'gen-subnet-wildcard',
      'gen-subnet-flsm',
      'gen-routing-summarize',
      'gen-routing-lp-match',
    ],
  },
  {
    id: 'd3-ospf',
    domainId: '3.0',
    name: 'OSPF',
    objectives: [
      'Describe the OSPF neighbor states in a single area',
      'Calculate OSPF cost and describe router ID election',
    ],
    note: `# OSPF

Es un protocolo de **estado de enlace** (link state) dentro de la misma area. Todos
los routers de un area tienen la misma LSDB, y con SPF construyen la misma tabla.
Se destaca en un area: si tenes que calcular SPF tenesArea 0 backbone.

## La maquina de estados

| Estado | Significado |
|---|---|
| Down | no recibe hello |
| Init | recibe un hello, pero no se ha anunciado |
| 2-Way | ambos se ven, el vecino esta en la lista de vecinos del hello |
| ExStart | negotiating master/slave |
| Exchange | exchanging database descriptions |
| Loading | requesting and receiving LSAs |
| Full | LSDB sincronizada |

**Full** es el unico estado estable entre dos routers. En una red broadcast con tres
o mas routers, todos los enlaces punto a punto llegan a Full pero los de la LAN no:
solo el DR y el BDR llegan a Full con los demas, para evitar el truhan de LSA.

## Router ID

Se elige asi, en orden:

1. Router ID manual (lo mejor, para tener control)
2. IP de la loopback mas alta
3. IP de la interfaz fisica mas alta

Es un numero de 32 bits, escrito como direccion IPv4. Los IDs tienen que ser unicos
en el area.

## Costo

\`\`\`text
costo = referencia / ancho de banda en Mbps
\`\`\`

Con la referencia default de 100 Mbps (el costo OSPF es siempre entero con **minimo 1**):

| Enlace | Costo |
|---|---|
| 10 Mbps | 10 |
| 100 Mbps FastEthernet | 1 |
| 1 Gbps GigabitEthernet | 1 |
| 10 Gbps | 1 |

Como cualquier resultado menor a 1 se redondea a **1**, por defecto OSPF no distingue
entre FastEthernet, Gigabit y 10 Gbps: por eso en redes modernas se sube
\`auto-cost reference-bandwidth\`.

## DR y BDR

En una red broadcast, se elige un **Designated Router** y un **Backup Designated
Router** para evitar que todos se conviertan en vecinos full entre si. El criterio es:

1. La interfaz con mayor **prioridad OSPF** (default 1; prioridad 0 no participa)
2. En caso de empate, el de mayor **router ID** gana

Por eso con prioridades por defecto, el DR es el router con router ID mas alto, el BDR
el segundo mas alto, y los DROTHER quedan en 2-Way entre si.
`,
    generatorIds: ['gen-ospf-cost'],
  },
]
