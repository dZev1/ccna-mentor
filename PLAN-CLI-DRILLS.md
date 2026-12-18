# Plan de implementación: CLI Drills (entrenamiento rápido de comandos IOS)

Plan independiente para agregar un entrenador determinista de comandos Cisco IOS en CCNA Mentor. Sin IA, sin cuentas, 100% local y reutilizando el motor NetSim existente en `@ccna/shared/labs`.

## Objetivo

Construir memoria muscular de configuración y verificación en Cisco IOS mediante micro-consignas de 1 a 4 comandos (30 a 60 segundos cada una), con evaluación semántica automática en lugar de comparación rígida de strings.

Un usuario que escribe `int gi0/1`, `sw m a`, `sw acc vl 20` recibe el mismo aprobado que quien escribe la sintaxis completa `interface GigabitEthernet0/1`, `switchport mode access`, `switchport access vlan 20`, porque ambos producen el mismo estado semántico en el dispositivo.

## Integración con la arquitectura actual

El repositorio ya cuenta con las piezas centrales para evitar duplicar un parser IOS:

| Pieza existente                      | Ubicación                           | Uso en CLI Drills                                                                                                                   |
| ------------------------------------ | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Parser y ejecución IOS + `?` y `Tab` | `packages/shared/src/labs/cli.ts`   | Ejecutar los comandos del usuario con abreviaturas reales y modo contextual (`getPrompt`, `executeCommand`, `autocompleteCommand`). |
| Estado semántico del dispositivo     | `packages/shared/src/labs/state.ts` | Comparar estado actual contra estado esperado mediante `extractSemanticConfig` sin depender del orden textual de líneas.            |
| PRNG determinista                    | `packages/shared/src/rng/index.ts`  | Variar VLANs, interfaces, IPs, máscaras, áreas OSPF, números de ACL y puertos por semilla.                                          |
| Motor FSRS-6                         | `packages/shared/src/srs/`          | Opcional en Fase 3 para espaciar drills según desempeño real (acierto sin pista, acierto con pista, fallo).                         |

## Diseño de datos (`@ccna/shared/drills`)

Cada drill tiene dos modos de validación modelados como unión discriminada:

```ts
export type CliDrillCategory =
  | 'vlan-access'
  | 'trunk-8021q'
  | 'stp-portfast-bpduguard'
  | 'port-security'
  | 'etherchannel'
  | 'static-route'
  | 'ospf-single-area'
  | 'acl-standard-extended'
  | 'dhcp-nat'
  | 'ssh-hardening'
  | 'show-verify'

export type CliDrillCheck =
  | { readonly kind: 'semantic-state'; readonly targetDeviceId: string }
  | { readonly kind: 'command-match'; readonly acceptedCanonical: readonly string[] }

export interface CliDrillExercise {
  readonly id: string
  readonly category: CliDrillCategory
  readonly difficulty: Difficulty
  readonly seed: string
  readonly domainId: '1.0' | '2.0' | '3.0' | '4.0' | '5.0'
  readonly deviceRole: 'router' | 'switch'
  readonly hostname: string
  readonly initialMode: CliMode
  readonly initialConfig: readonly string[]
  readonly prompt: string
  readonly hint: string
}
```

- **Drills de configuración (`semantic-state`)**: arrancan un `NetworkState` de un solo dispositivo con `initialConfig` y modo inicial (`priv-exec` o `global-config` según dificultad). Al validar, se aplica la secuencia del usuario con `applyScript` y se compara `extractSemanticConfig` contra la solución de referencia.
- **Drills de verificación (`command-match`)**: para consignas del tipo _"Verificá las tablas de trunk activos"_ donde el comando `show` no muta el estado del dispositivo. El parser normaliza las abreviaturas (`sh int tr` -> `show interfaces trunk`) y compara contra `acceptedCanonical`.

## Fases de implementación

Cada fase termina en un estado verificable con tests propios y build verde.

### Fase 1: Motor determinista en `@ccna/shared/drills`

1. Crear `packages/shared/src/drills/` con `types.ts`, `schema.ts` (Zod), `generators/` (11 categorías CCNA 200-301), `grade.ts`, `registry.ts`, `index.ts` y `drills.test.ts`.
2. Exportar `./drills` en `packages/shared/package.json` y `packages/shared/src/index.ts`.
3. Regla de construcción: cada generador debe verificar que aplicar `solution` sobre `initialConfig` pasa `gradeCliDrill` y que el estado inicial sin comandos falla `gradeCliDrill` (evita drills trivialmente aprobados).
4. Cubrir abreviaturas IOS, orden alternativo de subcomandos (por ejemplo `switchport mode access` antes o después de `switchport access vlan`), y comandos `no ...` cuando la consigna pide corregir una config existente (dificultad 4 y 5).

**Criterio de verificación:** `pnpm --filter @ccna/shared test -- src/drills/drills.test.ts` valida 20 semillas por categoría en dificultades 1 a 5.

### Fase 2: API y persistencia en `@ccna/server`

1. Agregar tabla `cli_drill_sessions` en `packages/server/src/db/schema.ts` (`id`, `ts`, `category`, `difficulty`, `seed`, `score`, `commands_used`, `hint_used`, `duration_ms`) y su migración Drizzle.
2. Crear `packages/server/src/routes/drills.ts` montado en `/api/drills`:
   - `POST /api/drills/exercise` devuelve `CliDrillExercise` sin la solución.
   - `POST /api/drills/validate` recibe `{ category, difficulty, seed, commands, hintUsed, durationMs }`, regenera el drill por semilla, ejecuta `gradeCliDrill`, persiste en `cli_drill_sessions` y devuelve `{ passed, missingDiff, canonicalSolution, explanation }`.
   - `GET /api/drills/stats` devuelve totales globales y precisión por categoría.
3. Agregar `packages/server/test/drills.test.ts` probando aprobación por abreviaturas, rechazo con diff claro, no filtración de la solución y persistencia en SQLite.

**Criterio de verificación:** `pnpm --filter @ccna/server test` en verde.

### Fase 3: Interfaz en `@ccna/web` (`/cli-drills`)

1. Agregar entrada de navegación `CLI Drills` (`/cli-drills`) en `packages/web/src/layout/AppShell.tsx` y ruta en `packages/web/src/App.tsx`.
2. Crear `packages/web/src/pages/CliDrills.tsx` con:
   - Selector de categoría (`Mixto` + 11 categorías) y slider de dificultad (1 a 5).
   - Consigna destacada + botón opcional `Ver pista` (registra `hintUsed = true`).
   - Mini-consola IOS interactiva reutilizando `executeCommand`, `autocompleteCommand` y `getPrompt` de `@ccna/shared/labs` (con `?`, `Tab`, historial con flechas, `Ctrl+Z`, botón `Reiniciar consola`).
   - Botón `Comprobar` (o `Ctrl+Enter`) que envía el historial de comandos ejecutados al backend y muestra:
     - Estado (`Aprobado` / `Incompleto`),
     - Diferencias semánticas faltantes o sobrantes,
     - Solución canónica de referencia para comparar.
   - Chips de `Racha`, `Mejor`, `Sesión`, `Tiempo` y desglose por categoría.
3. Sumar un acceso rápido o métrica en `Dashboard.tsx` (sin saturar la grilla superior).

**Criterio de verificación:** build completo y verificación end-to-end en instancia aislada (`.agents/skills/verify/`), comprobando resolución con abreviaturas IOS, fallo controlado con diff visible y persistencia tras recarga en `GET /api/drills/stats`.

### Fase 4 (opcional): Repaso espaciado automático sobre categorías débiles

Conectar los resultados de `cli_drill_sessions` (y `show_sessions`) con una cola de repaso adaptativo: en lugar de autoevaluación manual (`Otra vez` a `Fácil`), mapear el resultado objetivo a FSRS:

- Fallo -> `Again (0)`
- Aprobado con pista o tiempo > 90s -> `Hard (1)`
- Aprobado sin pista -> `Good (2)`
- Aprobado sin pista en < 25s y sin errores de sintaxis -> `Easy (3)`

## Riesgos y decisiones abiertas

- **Comandos faltantes en NetSim:** algunas áreas de CCNA 200-301 (como `ipv6 route`, `ip dhcp snooping`, `standby` HSRP) pueden no existir todavía en `packages/shared/src/labs/cli.ts`. Conviene arrancar Fase 1 cubriendo exactamente los comandos que `cli.ts` ya soporta hoy y extender el parser solo cuando se agreguen categorías nuevas.
- **Nivel de ayuda (`?` y `Tab`):** en dificultad 1 a 3 conviene mantener `Tab` y `?` activos como en IOS real; en dificultad 5 se puede ofrecer un toggle opcional "Modo examen estricto" que oculte sugerencias automáticas.
