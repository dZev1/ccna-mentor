import type { Topic } from '@ccna/shared'

export const domain5Topics: readonly Topic[] = [
  {
    id: 'd5-acls',
    domainId: '5.0',
    name: 'Access Control Lists',
    objectives: [
      'Distinguish standard and extended ACLs',
      'Read ACL evaluation order and wildcards',
    ],
    note: `# ACLs

## Estandar vs extendida

| | Estandar | Extendida |
|---|---|---|
| Filtra por | IP origen | origen, destino, puerto, protocolo |
| Prefijo del comando | access-list | access-list / ip access-list |
| Velocidad | mas rapida | mas lenta |
| Sintaxis | \`access-list 10 permit 10.0.0.0 0.255.255.255\` | \`permit tcp 10.0.0.0 0.255.255.255 any eq 80\` |

## Wildcard mask, no subnet mask

Esta es la trampa mas importante del tema. En una subnet mask, un **1 es red** y un
**0 es host**. En un wildcard, un **0 es lo que tiene que coincidir** y un **1 es
"me da igual"**.

| Tipo | 255.255.255.0 | Wildcard equivalente |
|---|---|---|
| /24 completo | 255.255.255.0 | 0.0.0.255 |
| un solo host | 255.255.255.255 | 0.0.0.0 |

O sea: para un host unico el wildcard es **0.0.0.0**, y para una red /24 es
**0.0.0.255**. Esta confusion cuesta puntos.

## Orden de evaluacion

Se evalua **de arriba hacia abajo**, y **gana la primera coincidencia**. Al final hay
un deny implicito.

Por eso el orden importa: si pones un \`permit ip any any\` al principio, las lineas de
detras nunca se evaluan.

## Wildcard no tiene que ser contiguo

\`0.0.0.5\` matchea las direcciones que difieren en bits cuya mascara vale 5 = 101.
No es un prefijo: matchea 1, 4, 5, 0... Es lo que se llama "noncontiguous wildcard
mask" y Cisco lo acepta a proposito.

## Donde aplicarla

- \`ip access-group <id> {in | out}\` en una interfaz, filtra trafico **entrante o saliente**
- \`access-class\` en una linea VTY, filtra quien se conecta
- Un ACL sin ningun \`permit\` **niega todo** en esa interfaz

## Comandos de verificacion

- \`show access-lists\` — el ACL y los contadores de match
- \`show ip interface\` — que ACL esta aplicado en cada interfaz

Un contador de match en 0 sobre una regla deny significa que el paquete no llego a
esa linea, no que la regla este bien.
`,
    generatorIds: ['gen-acl-evaluation', 'gen-port-security', 'gen-vlan-hopping'],
  },
]
