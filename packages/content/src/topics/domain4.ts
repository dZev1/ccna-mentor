import type { Topic } from '@ccna/shared'

export const domain4Topics: readonly Topic[] = [
  {
    id: 'd4-nat',
    domainId: '4.0',
    name: 'NAT',
    objectives: [
      'Distinguish static, dynamic and overload NAT',
      'Read a NAT translation table',
    ],
    note: `# NAT

NAT traduce direcciones. Es la razon por la que un router de casa puede dar 192.168.0.x
a la LAN y aun asi "salir" a internet, que no tiene idea de que existe 192.168.0.0.

## Los tres modos

| Modo | Traduccion | Cantidad de publicas | Uso |
|---|---|---|---|
| Static | una privada fija a una publica fija | 1 por host | servidores publicados |
| Dynamic | un pool, asignado segun disponibilidad | pool |ISP chico |
| Overload (PAT) | many-to-one (o many-to-few con pool overload), multiplexando por puerto | 1 (o un pool chico) para todos | el caso tipico de casa |

**Overload** es el que todos llaman "PAT" y es el que hace posible que 300 dispositivos
salgan con una sola IP publica: cada conexion saliente usa un **puerto de origen
distinto** como identificador.

## Traduccion real de un ejemplo

Host 192.168.1.10:50000 hacia 8.8.8.8:80, traducido a la publica 203.0.113.5:50001:

\`\`\`text
inside  192.168.1.10:50000  ->  outside  203.0.113.5:50001   8.8.8.8:80
\`\`\`

El router intenta conservar el puerto origen si esta libre y, si otro host de la LAN
ya lo usa, asigna otro puerto efimero disponible (\`>= 1024\`, por ejemplo \`50001\`) para
distinguir ambos flujos al volver el trafico.

## inside vs outside

- **inside**: la interfaz que mira hacia la LAN, red privada
- **outside**: la que mira hacia internet

Definir mal cual es cual es la causa mas comun de NAT que "no funciona": las ACLs de
la configuracion se evaluan en la direccion de salida de la interfaz.

## Verificar

\`show ip nat translations\` muestra la tabla viva. Si no hay entradas, el problema
esta antes: ACL, ruta de regreso, o la interfaz no es la correcta.
`,
    generatorIds: ['gen-nat-pat'],
  },
  {
    id: 'd4-dhcp-dns',
    domainId: '4.0',
    name: 'DHCP, DNS, NTP and SNMP',
    objectives: [
      'Describe the DORA sequence of DHCP',
      'Describe how DNS, NTP and SNMP work',
    ],
    note: `# DHCP, DNS, NTP y SNMP

## DORA

El DHCP reparte IPs en 4 mensajes, y el acronimo es el orden exacto:

1. **Discover** — el cliente grita en broadcast: hay algun servidor?
2. **Offer** — el servidor ofrece una direccion
3. **Request** — el cliente pide formalmente esa direccion
4. **Ack** — el servidor la confirma

El Discover y el Request inicial tras el Offer van en broadcast a **255.255.255.255**
(UDP 68 como origen y 67 como destino) para avisar a todos los servidores cual oferta se
acepto. En cambio, al renovar la concesion en T1 (50% del lease), el cliente envia el
Request por **unicast** directo al servidor, sin Discover ni Offer previos.

Si no hay respuesta, el cliente se autoasigna una direccion **169.254.x.x**, que es
link local. Es la senal clasica de que el DHCP fallo. El paso siguiente seria
\`ipconfig /release\` y \`/renew\`.

## DHCP relay

El DHCP usa broadcast, y los routers no reenvianan broadcast. Un servidor en otra
subred no va a escuchar. Por eso se configura un **ip helper-address** en la interfaz
del router que da al segmento, y el router reenvía el Discover como unicast.

## DNS

Puerto 53, UDP (y TCP para respuestas grandes o transferencias de zona). Resuelve
nombre a direccion. En Cisco IOS, la tabla local de hosts resueltos se limpia con
\`clear host *\`. El TTL es el tiempo que el registro se considera valido en cache, y de
ahi sale "TTL bajo = cambia mucho".

## NTP

Puerto 123, UDP. Sincroniza el reloj. El **stratum** es la distancia a la fuente: un
servidor stratum 0 es un reloj atomico o GPS, y un stratum 1 se sincroniza contra un
0. Un cliente en stratum 16 no puede sincronizarse. Si un router no muestra fecha
correcta en los logs, casi siempre es NTP.

## SNMP

Puerto 161 para polling, 162 para traps. **SNMPv3** es el que hay que elegir: usa
autenticacion y cifrado. SNMPv1 y v2c manda la community string en texto plano, que
es solo "seguridad de adorno".
`,
    generatorIds: ['gen-dhcp-dora'],
  },
]
