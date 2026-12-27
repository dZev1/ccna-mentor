import type { Topic } from '@ccna/shared'

export const domain6Topics: readonly Topic[] = [
  {
    id: 'd6-sdn-automation',
    domainId: '6.0',
    name: 'SDN and Automation',
    objectives: [
      'Compare traditional and software defined networking',
      'Describe REST APIs, JSON and configuration management tools',
    ],
    note: `# SDN y automatizacion

## Tradicional vs SDN

| | Tradicional | SDN |
|---|---|---|
| Donde corre la logica | cada equipo | plano de control centralizado |
| Configuracion | por equipo | desde el controller |
| Cambio de politica | tocar N equipos | tocar 1 controller |
| Consistencia | manual | garantizada por el controller |

La idea de SDN no es "usar un BOX nuevo" sino **separar el plano de control del plano
de datos**. El controller calcula la tabla y la empuja a los equipos.

## Cisco DNA Center

Es un **controller** de red. Son las piezas del dominio 6:

- **Controller**: calcula y decide
- **DNA Center**: el controller de Cisco, con Assurance, Inventory y Automation
- **WLC**: el controller de la LAN inalambrica
- **WAE/WAN**: el de la WAN
- **AP**: solo ejecutan, no deciden

## REST API

Una API es una interfaz programable. En REST:

- El **recurso** es la URL: \`/api/v1/network-device\`
- El **metodo** es la intencion: GET leer, POST crear, PUT/PATCH actualizar, DELETE borrar
- El cuerpo suele ser JSON
- Las respuestas usan **codigos HTTP**: 200 ok, 201 creado, 400 peticion invalida,
  401 no autenticado, 403 sin permiso, 404 no encontrado, 500 error del servidor

Un PUT **reemplaza** el recurso entero; un PATCH lo modifica parcialmente. Esa
diferencia es pregunta de examen.

## JSON

Claves con comillas dobles, sin comentarios, sin coma al final. Un objeto empieza con
\`{\` y termina con \`}\`. Es case sensitive: \`DeviceId\` y \`deviceid\` son cosas
distintas.

## Herramientas de gestion de configuracion

Todas siguen **configuracion como codigo**: el estado deseado esta escrito en un
archivo, y la herramienta lo aplica.

| | Ansible | Puppet | Chef |
|---|---|---|---|
| Lenguaje | YAML, Python | su propio DSL | Ruby |
| Modelo | agentless (SSH) | agente instalado | agente instalado |
| Modelo mental | playbooks y tasks | manifests y classes | recipes y cookbooks |
| Nodo gestionado | se ejecuta en el nodo | el agente corre en el nodo | el agente corre en el nodo |

Ansible es agentless: no instala nada en el equipo destino, usa SSH. Puppet y Chef
instalan agente.
`,
    generatorIds: ['gen-json-parse', 'gen-rest-method', 'gen-automation-roles'],
  },
]
