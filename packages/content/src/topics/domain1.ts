import type { Topic } from '@ccna/shared'

export const domain1Topics: readonly Topic[] = [
  {
    id: 'd1-osi-tcpip',
    domainId: '1.0',
    name: 'OSI and TCP/IP Models',
    objectives: [
      'Identify the layer of a protocol or device',
      'Map OSI layers to TCP/IP layers',
    ],
    note: `# Modelos OSI y TCP/IP

El examen usa los 7 capas OSI, pero el mundo real habla de 4 capas TCP/IP:

| OSI | TCP/IP | Protocolos tipicos | Dispositivo |
|---|---|---|---|
| 7 Aplicacion | 4 Aplicacion | HTTP, HTTPS, DNS, DHCP, SSH | PC, servidor |
| 6 Presentacion | 4 Aplicacion | TLS, JPEG, ASCII | PC, servidor |
| 5 Sesion | 4 Aplicacion | RPC, NetBIOS | PC, servidor |
| 4 Transporte | 3 Transporte | TCP, UDP | Host |
| 3 Red | 2 Internet | IP, ICMP, OSPF, ARP | Router, L3 switch |
| 2 Enlace de datos | 1 Acceso a red | Ethernet, 802.1Q, PPP | Switch |
| 1 Fisica | 1 Acceso a red | Cobre, fibra, radio | Cable, antena |

## Trampas de examen

- **ARP trabaja entre capa 2 y capa 3, pero va encapsulado directo en Ethernet (EtherType 0x0806).** No viaja dentro de un paquete IPv4 y nunca cruza un router: resuelve la MAC de un vecino IPv4 en el mismo segmento local.
- **ICMP no es transporte.** No es TCP ni UDP; va directo sobre IP.
- **DHCP usa UDP 67 y 68.** DNS usa UDP 53. HTTP usa TCP 80. Memorizar los puertos
  incorrectos es la causa mas comun de puntos perdidos en el dominio 4.
- **El switch opera en capa 2, el router en capa 3.** Un switch de capa 3 existe, pero
  la distincion por defecto es esa.

## Truco de encapsulation

Cuando un paquete pasa por cada capa se le agrega una cabecera: PDU, SDU,_segmento_,
_paquete_, _trama_. De abajo hacia arriba los nombres son: bits, trama, paquete,
segmento, datos.
`,
    generatorIds: ['gen-osi-layer'],
  },
  {
    id: 'd1-ipv4-addressing',
    domainId: '1.0',
    name: 'IPv4 Addressing',
    objectives: [
      'Convert between binary, decimal and hexadecimal',
      'Identify the network and host portions of an address',
    ],
    note: `# Direccionamiento IPv4

Una direccion IPv4 son 32 bits, escrita en 4 octetos decimales separados por puntos.
Cada octeto va de 0 a 255 porque son 8 bits.

## Binario, no decimal

El numero decimal que ves **no** es la posicion real del octeto. El bit de mayor peso
es el de la izquierda:

- 128 (2^7) es el bit mas alto de un octeto
- 1 (2^0) es el bit mas bajo

Por eso 192 no es "ciento noventa y dos en binario", es 11000000. Los bits que valen
128, 64, 32, 16, 8, 4, 2, 1 se encienden por separado.

## Mascara de subred

La mascara tambien son 32 bits. Los bits 1 son la parte red, los 0 la parte host.
Una mascara valida es **siempre contigua**: una vez que aparece un 0, todos los
siguientes son 0. Si te aparece algo como 255.0.255.0, es invalido y el examen lo usa
como distractor.

| Mascara | Prefijo | Hosts utiles |
|---|---|---|
| 255.0.0.0 | /8 | 16777214 |
| 255.255.0.0 | /16 | 65534 |
| 255.255.255.0 | /24 | 254 |
| 255.255.255.248 | /29 | 6 |
| 255.255.255.252 | /30 | 2 |

## Casos especiales

- **/31** es RFC 3021: dos direcciones, sin red ni broadcast. Se usa en enlaces
  punto a punto.
- **/32** es una sola direccion: es como una ruta de host, no una subred.
- **/0** es la ruta por defecto: 0.0.0.0/0.
- La **direccion de red** y la de **broadcast** no se asignan a ningun host, por eso
  un /24 tiene 254 hosts utiles y no 256.

## Rangos que hay que reconocer de memoria

| Rango | Nombre |
|---|---|
| 0.0.0.0/0 | cualquiera, incluye "sin ruta" |
| 10.0.0.0/8 | privado clase A |
| 127.0.0.0/8 | loopback |
| 169.254.0.0/16 | link local, aparece cuando el DHCP falla |
| 172.16.0.0/12 | privado clase B |
| 192.168.0.0/16 | privado clase C |
| 100.64.0.0/10 | carrier grade NAT |
`,
    generatorIds: ['gen-private-range', 'gen-private-range-size', 'gen-binary-decimal'],
  },
  {
    id: 'd1-tcp-udp',
    domainId: '1.0',
    name: 'TCP and UDP',
    objectives: [
      'Compare the reliability and overhead of TCP and UDP',
      'Match common protocols to their transport protocol',
    ],
    note: `# TCP vs UDP

| | TCP | UDP |
|---|---|---|
| Conexion | handshake de 3 vias | sin handshake |
| Fiabilidad | ACKs y retransmision | sin ACK, puede perderse |
| Orden | garantizado | puede llegar desordenado |
| Control de flujo | si, con ventana deslizante | no |
| Velocidad | mas lento por el overhead | mas rapido |
| Encabezado | 20 bytes minimo | 8 bytes |
| Uso | web, email, archivos, SSH | streaming, DNS, DHCP, VoIP |

## Handshake de 3 vias

1. SYN: "quiero conectarme"
2. SYN-ACK: "aceptado, te confirmo"
3. ACK: "confirmado"

## Cuando elegir UDP

UDP gana cuando la latencia importa mas que la perdida de un paquete: voz, video
en vivo, streaming. Perder un fotograma de video es mejor que esperar el retransmitido.
DNS y DHCP usan UDP por eso, no por descuido.

## Puertos que hay que saber

| Protocolo | Puerto | Transporte |
|---|---|---|
| FTP control | 21 | TCP |
| SSH | 22 | TCP |
| Telnet | 23 | TCP |
| SMTP | 25 | TCP |
| DNS | 53 | UDP |
| DHCP servidor | 67 | UDP |
| DHCP cliente | 68 | UDP |
| TFTP | 69 | UDP |
| HTTP | 80 | TCP |
| NTP | 123 | UDP |
| SNMP | 161 | UDP |
| HTTPS | 443 | TCP |
| SMB | 445 | TCP |

## 179 es BGP

BGP usa TCP 179. No es opcional: BGP corre sobre TCP porque necesita fiabilidad para
sus rutas. EIGRP usa 88 (protocolo IP) y OSPF usa 89 (IP protocol, no puerto).
`,
    generatorIds: ['gen-protocol-port', 'gen-protocol-transport'],
  },
]
