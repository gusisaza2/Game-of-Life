# Sistema de XP v2 — Game of Life

> Especificación de implementación para Claude Code.
> Reemplaza por completo el sistema de XP v1 ("Sistema de XP — Game of Life", 26 nov 2026).
> **Alcance: niveles 0 a 16.** Nada después del nivel 16 está en esta versión.
> Fecha: 27 nov 2026 · Autor: Gus
>
> **Actualizado el 29 nov 2026** con las decisiones de la sección 15. Los puntos marcados **(D#)** las incorporan; si algo se contradice, manda la sección 15.

---

## 0. Cómo usar este documento

- Cada regla aquí es una **decisión cerrada**. Si algo no está definido, **pregunta antes de inventarlo**.
- Las secciones marcadas **ELIMINAR** describen código de v1 que debe desaparecer, no adaptarse.
- La sección 13 tiene **casos de prueba con valores exactos**. Implementa tests unitarios para todos.
- Zona horaria del juego: **America/Bogota (UTC−5, sin horario de verano)**. Un "día" va de 00:00 a 23:59:59 en esa zona. Una "semana" va de lunes a domingo.

---

## 1. Principios (guían cualquier decisión no cubierta)

1. **El XP nunca se frena.** Toda acción da su XP completo. No hay topes diarios, ni pesos por área, ni +0.
2. **Una sola moneda.** Todo XP que se muestra cuenta para la barra de nivel.
3. **Solo enteros.** Ningún valor de XP tiene decimales.
4. **Una barra, niveles y ya.** No hay Capítulos como puerta, ni Good Days, ni Capacidad.
5. **Lo ganado no se pierde.** El XP ganado no se pierde y el nivel nunca baja. Las rachas sí bajan si fallas seguido, incluso hasta cero. **(D1)**
6. **Se confía en el jugador.** Es un juego de un solo jugador: no se agregan reglas antitrampa.

---

## 2. ELIMINAR de v1

Borrar (no adaptar) estas piezas y todo el código que dependa de ellas:

| Pieza de v1 | Dónde vivía (aprox.) |
|---|---|
| Distinción Growth XP / Bonus XP (columna `tipo`) | `src/lib/xp-service.ts` |
| Retraso de activación y sus excepciones (`path_template`, `system`) | `src/lib/xp-service.ts`, `src/app/actions.ts` |
| Tope diario por área, pesos por área, curva smootherstep `C(L)`, `w_base`, `w_otras` | `src/lib/leveling.ts` |
| Bono de regreso tras pausa | `src/lib/capacity-service.ts` |
| Capacidad y su decaimiento | `src/lib/capacity.ts`, `src/lib/capacity-service.ts` |
| Good Days y puertas de Capítulo | `src/lib/good-day-service.ts`, `src/lib/level-gates.ts` |
| Rachas con multiplicador (×1.00 … ×14.93) | `src/lib/habit-streak.ts` |
| Niveles por Capítulo (`G`, `N`, `U(n)`) | `src/lib/nivel.ts` |
| Valores 4.0 / 2.5 / 1.0 / 4.0 | `src/lib/leveling.ts` |

Los Capítulos pasan a ser **solo etiquetas narrativas** derivadas del nivel (sección 5.3). No bloquean nada.

---

## 3. Constantes

```ts
// src/lib/xp/constants.ts
export const TZ = 'America/Bogota';

export const XP_BASE = {
  mission: 50,   // Difficulty Normal
  habit: 25,     // por cumplimiento
  chore: 10,
  event: 25,     // evento marcado como sucedido
} as const;

export const DIFFICULTY_MULTIPLIER = {
  easy: 0.5,     // 25 XP
  normal: 1.0,   // 50 XP (default)
  hard: 1.5,     // 75 XP
} as const;

export const PLANNED_MULTIPLIER = 1.2;  // solo misiones y chores

export const MAX_LEVEL = 16;

export const STREAK_MILESTONES = [3, 5, 7, 10, 14, 21, 30, 45, 66, 100, 150] as const;
export const STREAK_BONUS_RATE = 0.30;
export const STREAK_BONUS_ROUND = 5;

export const HITO_CLOSE_RATE = 0.10;
export const GOAL_CLOSE_RATE = 0.15;
export const CLOSE_BONUS_ROUND = 5;

export const OVERLOAD_PLAN_WARNING = 1.30;   // × E del nivel actual
export const OVERLOAD_DAY_STATE = 1.50;      // × E del nivel actual
export const OVERLOAD_PATTERN_DAYS = 3;      // días >150% en una semana
export const STORM_PROMPT_COUNT = 4;         // tormentas en 14 días
export const STORM_PROMPT_WINDOW_DAYS = 14;
```

### Redondeo

```ts
// Redondeo al múltiplo más cercano; .5 redondea hacia arriba.
export const roundTo = (x: number, m: number) => Math.floor(x / m + 0.5) * m;
```

---

## 4. XP por acción

```ts
function actionXp(task): number {
  switch (task.type) {
    case 'mission': {
      const base = XP_BASE.mission * DIFFICULTY_MULTIPLIER[task.difficulty]; // 25 | 50 | 75
      return isPlanned(task) ? Math.round(base * PLANNED_MULTIPLIER) : base;  // 30 | 60 | 90
    }
    case 'chore':
      return isPlanned(task) ? 12 : 10;
    case 'habit':
      return 25;   // nunca lleva bono de planificación
    case 'event':
      return 25;   // nunca lleva bono de planificación
  }
}
```

### Tabla de referencia

| Acción | XP | Planeada (×1,2) |
|---|---|---|
| Misión Easy | 25 | 30 |
| Misión Normal | 50 | 60 |
| Misión Hard | 75 | 90 |
| Hábito | 25 | — |
| Chore | 10 | 12 |
| Evento sucedido | 25 | — |

### Reglas

- **`isPlanned(task)`** = la tarea se **creó o reactivó en un día anterior** (en hora de Bogotá) al día en que se completa.
  - Manda la fecha más reciente: una tarea apagada que se activa y se completa hoy **no** es planeada. **(D9)**
  - Con **"Activate tomorrow"** cuenta el día en que se programó, así que al completarla sí es planeada. **(D9)**
- **Difficulty**: campo nuevo en misiones, `'easy' | 'normal' | 'hard'`, default `'normal'`. Solo existe en misiones. Texto de ayuda en el selector:
  - Easy: menos de 30 min
  - Normal: una sesión de trabajo
  - Hard: varias horas o algo que cuesta mucho
- **Una misión es una acción del día**: debe poder terminarse hoy. (Regla de producto; no requiere validación en código en esta versión.)
- **Sin retraso de activación**: una tarea creada y completada el mismo día da XP completo.
- **Evento**: solo puede marcarse como sucedido cuando su hora de inicio ya pasó (se mantiene de v1). Cancelado o no sucedido = 0 XP, sin penalización.
- **Work blocks y estrellas de prioridad**: no dan XP (se mantiene de v1).
- El XP se otorga **en el momento de completar**, calculado en el servidor.

---

## 5. Niveles

### 5.1 Fórmulas

El jugador empieza en **nivel 0** con 0 XP. `n` = el nivel al que se quiere llegar (1…16).

```
E(n)  = 75 + 15 × (n − 1)                       // día esperado de esa etapa, en XP
XP(n) = max(50, roundTo(0.7 × E(n) × n, 25))    // XP para pasar del nivel n−1 al nivel n
T(n)  = XP(1) + XP(2) + … + XP(n)               // XP total acumulado para alcanzar el nivel n
```

- `E(n)` va de 75 (1 misión + 1 hábito) a 300 (aprox. un día perfecto: 5 hábitos + 3 misiones + 2 chores). Manda la fórmula.
- `0.7` = calibración con un día realista (70% del día esperado, incluye días flojos).
- `× n` = días que toma el nivel: cada nivel toma un día más que el anterior.

### 5.2 Tabla resultante (usar como constante y verificar contra la fórmula en tests)

| Nivel | E(n) | XP(n) para llegar | T(n) acumulado | Día aprox. |
|---|---|---|---|---|
| 1 | 75 | 50 | 50 | 1 |
| 2 | 90 | 125 | 175 | 3 |
| 3 | 105 | 225 | 400 | 6 |
| 4 | 120 | 325 | 725 | 10 |
| 5 | 135 | 475 | 1.200 | 15 |
| 6 | 150 | 625 | 1.825 | 21 |
| 7 | 165 | 800 | 2.625 | 28 |
| 8 | 180 | 1.000 | 3.625 | 36 |
| 9 | 195 | 1.225 | 4.850 | 45 |
| 10 | 210 | 1.475 | 6.325 | 55 |
| 11 | 225 | 1.725 | 8.050 | 66 |
| 12 | 240 | 2.025 | 10.075 | 78 |
| 13 | 255 | 2.325 | 12.400 | 91 |
| 14 | 270 | 2.650 | 15.050 | 105 |
| 15 | 285 | 3.000 | 18.050 | 120 |
| 16 | 300 | 3.350 | 21.400 | 136 |

### 5.3 Etapas narrativas (solo etiqueta, sin efecto en reglas)

| Etapa | Niveles |
|---|---|
| Stability | 0–3 |
| Momentum | 4–6 |
| Growth | 7–9 |
| Balance | 10–12 |
| Healthy Life | 13–16 |

**Voyage Map (D6):** un hexágono por nivel (0–16) agrupados en las cinco etapas, con el XP que falta para el siguiente nivel. En pantalla se dice "Level", no "Chapter". El camino de hitos de cada Goal no cambia.

### 5.4 Reglas

- `totalXp` = suma de todas las entradas del ledger (sección 9).
- `computedLevel` = mayor `n` tal que `totalXp ≥ T(n)` (0 si `totalXp < 50`), con máximo 16.
- **El nivel nunca baja**: `player.level = max(player.level, computedLevel)`. Guardar `player.level` persistido.
- Si `totalXp < T(player.level)` (por un deshacer), la barra muestra lo que falta para recuperar el umbral, pero el nivel no baja ni se vuelve a celebrar al recuperarlo.
- **Día esperado actual** para un jugador en nivel `L`: `E_current = E(min(L + 1, 16))`. (Nivel 0 → 75; nivel 16 → 300.)
- **En nivel 16**: el XP se sigue ganando y sumando al ledger, pero no hay más niveles. La barra se muestra llena con la etiqueta de nivel máximo de esta versión.
- Subir de nivel **no da XP**. (Las recompensas por nivel son parte del diseño estético, fuera de este documento.)

---

## 6. Días de puerto y días de tormenta

### 6.1 Días de puerto (descanso planeado)

- Configuración del jugador: **1 o 2 días de la semana fijos** (ej. `['monday', 'tuesday']`). Se pide en el onboarding.
- **La primera elección vale desde el mismo día**; lo ya completado ese día se queda. **(D18)**
- **Cambiarlos aplica desde el lunes siguiente** (guardar `effective_from`).
- Efecto: en todas las rachas, ese día **se salta** (no suma ni cuenta como fallo).
- Lo que se complete un día de puerto da su XP normal.
- Los hábitos de ese día no se muestran como pendientes.
- El XP de un día de puerto **no** suma al próximo bono de racha. **(D2)**
- En un hábito de N veces por semana, una sesión en día de puerto **cumple la meta semanal**, pero no sube el contador ni suma al bono. **(D2b)**

### 6.2 Días de tormenta (imprevisto)

- Se marca **solo para el día actual**, en cualquier momento del día. **Sin límite de cantidad.**
- Se puede desmarcar el mismo día (revierte todos sus efectos). Las fechas y bloques vuelven **solo si siguen donde los dejó la tormenta**: un cambio hecho a mano se respeta. Lo completado durante la tormenta pasa a contar como en un día normal. **(D16)**
- Efectos:
  1. Todas las rachas se **congelan** ese día (no suma ni cuenta como fallo).
  2. Las fechas límite de **misiones y chores activos sin terminar** que vencen **entre hoy y 6 días después** se **corren +1 día**. Las fechas posteriores no se tocan. **(D14)**
     - Una preparación de evento que quedaría el día del evento o después **no se mueve sola**: la app pregunta, una por una. Sin respuesta, se queda. **(D15)**
     - Los **bloques de trabajo de hoy** aparecen en la misma ventana: para cada uno, moverlo (a un horario libre que no sea día de puerto) o dejarlo. Sin respuesta, se queda. **(D19)**
     - Lo creado después de marcar la tormenta conserva su fecha. **(D17)**
  3. Los hábitos de ese día dejan de estar pendientes.
  4. **No da ni quita XP.** El XP ya ganado ese día se conserva.
- Lo que se complete en un día de tormenta no sube el contador, pero su XP **sí** suma al próximo bono. **(D2)**
- Lo completado **antes** de marcar la tormenta se queda: contador y bono incluidos. **(D7)**
- Si el día es de puerto y además se marca tormenta, para las rachas cuenta como puerto; las fechas límite sí se corren.
- Si hay **≥4 tormentas en los últimos 14 días**: mostrar un mensaje suave (no bloqueante) sugiriendo ajustar la carga o los días de puerto.

---

## 7. Rachas

Hay dos tipos: **una racha por cada hábito** y **una racha de misiones** (global). Ambas comparten la misma mecánica de escalones.

### 7.1 Mecánica común

- **Escalones**: `3, 5, 7, 10, 14, 21, 30, 45, 66, 100, 150`.
- **Suma**: cada unidad cumplida (ver 7.2 y 7.3) hace `count += 1`.
- **Bono de escalón**: al llegar a un escalón `m` que **nunca se había pagado** para esa racha:
  ```
  bonus = roundTo(STREAK_BONUS_RATE × xpSinceLastPaid, 5)
  ```
  donde `xpSinceLastPaid` = XP de acción ganado por esa fuente desde el último escalón pagado (incluye Difficulty y planificación; **excluye** bonos de racha y de cierre). Después de pagar: `xpSinceLastPaid = 0`, `maxMilestonePaid = m`.
- **Se paga al instante**, en la misma completación que alcanza el escalón.
- **Cada escalón se paga una sola vez por racha.** Si la racha baja y vuelve a subir, solo se pagan escalones mayores que `maxMilestonePaid`. `xpSinceLastPaid` **no** se reinicia al bajar.
- **Gracia**: el primer fallo deja la racha intacta (`missesInRow = 1`) y activa un aviso.
- **Caída**: el segundo fallo seguido (`missesInRow = 2`) baja la racha al **escalón anterior**:
  ```
  count = mayor escalón estrictamente menor que count (0 si count ≤ 3)
  missesInRow = 0
  ```
  Ejemplos: 12 → 10 · 10 → 7 · 3 → 0 · 2 → 0.
- Una unidad cumplida pone `missesInRow = 0`. **Excepto en hábitos de N veces por semana:** ahí solo lo borra una **semana cumplida**. **(D8)**
- **Días que se saltan** (no suman ni fallan): días de puerto, días de tormenta y los específicos de cada tipo.
- La evaluación de fallos se hace **de forma diferida** para cada día ya cerrado que no se haya evaluado (al abrir la app o con un job diario), igual que en v1. Nunca se evalúa el día en curso.
- **Tope por construcción**: el bono de cada racha es como máximo el 30% del XP de su propia fuente.

### 7.2 Racha de hábito (una por hábito)

Cada hábito tiene una **frecuencia**, definida al crearlo:

```ts
type HabitFrequency =
  | { mode: 'fixed_days'; days: Weekday[] }        // diario = los 7 días
  | { mode: 'times_per_week'; times: number };     // ej. gimnasio 3 veces/semana
```

| | `fixed_days` | `times_per_week` |
|---|---|---|
| Unidad que suma | Cada día programado cumplido | Cada cumplimiento |
| Se salta | Días no programados, puerto, tormenta | — |
| Fallo | Un día programado (no puerto, no tormenta) sin cumplir | Una semana terminada con menos de `times` cumplimientos |
| Semana con tormenta | — | No cuenta como fallo si tuvo ≥1 día de tormenta |
| Aviso de gracia | Al día siguiente del fallo | A mitad de semana (jueves) si faltan cumplimientos: "Te faltan N sesiones" |

- Un hábito cumplido varias veces el mismo día cuenta **una sola vez** (XP y racha).
- **Hábito creado hoy**: solo se evalúa desde su fecha de creación; nunca genera pendientes ni fallos en fechas anteriores.
- **Cambiar la frecuencia**: aplica desde el lunes siguiente; la racha (`count`, `maxMilestonePaid`, `xpSinceLastPaid`) se conserva.
- Un hábito de días fijos cumplido en un día **no programado** no sube el contador; su XP sí suma al próximo bono.
- Una semana sin cumplir la meta pero con tormenta no suma ni borra fallos. **(D8)**

#### Semana de creación **(D3)**

La primera semana incompleta de un hábito de N veces por semana tiene una meta proporcional: `floor(times × días que quedan, contando el de creación / 7)`. No llegar es un fallo normal (con gracia). Una meta de 0 no puede fallar. Toda sesión cuenta.

#### Días elegidos **(D5d)**

- Al crear un hábito de N veces por semana, la app pregunta **qué días** quieres ir. Se repiten cada semana.
- Un día planeado se puede **mover** a otro de la misma semana. Si pasa sin cumplirse, la app pregunta a qué día moverlo.
- Mover o cambiar días **no cambia** la meta semanal, el XP, el contador ni el bono.
- Los días del hábito se pueden cambiar en Manage y valen **de inmediato**; si los que quedan no alcanzan para la meta, la app pide los que faltan. Cambiar el **número** de veces aplica desde el lunes siguiente.
- Sesión en un día no elegido: cuenta como parte del plan de ese día. Si había un día fallado, lo reemplaza sin preguntar; si no, la app pregunta cuál día pendiente reemplaza. Con la meta ya cumplida, es extra.
- Hito narrativo: el escalón **66 = "Hábito forjado"** (solo etiqueta en esta versión).

### 7.3 Racha de misiones (global, una por jugador)

- **Unidad**: un **día de avance** = un día con **al menos 1 misión completada**. Solo suma una vez por día.
- **Se saltan**: días de puerto, días de tormenta y **días sin goals activos** (ningún goal abierto, ni cerrado ni archivado).
- **Fallo**: un día no saltado sin ninguna misión completada.
- `xpSinceLastPaid` acumula el XP de acción de **todas** las misiones (no solo la primera del día).
- Aviso de gracia (al día siguiente del fallo): "Tu racha de avance de N días te espera: una misión pequeña basta."
- Al deshacer una misión, el día se recalcula con las demás misiones de ese día.

### 7.4 Bonos de escalón con un hábito diario (referencia)

| Escalón | 3 | 5 | 7 | 10 | 14 | 21 | 30 | 45 | 66 | 100 | 150 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Bono | 25 | 15 | 15 | 25 | 30 | 55 | 70 | 115 | 160 | 255 | 375 |

---

## 8. Cierre de hitos y goals

- **Cerrar un hito**: `bonus = roundTo(0.10 × XP de acción de las misiones completadas de ese hito, 5)`.
- **Cerrar un goal**: `bonus = roundTo(0.15 × XP de acción de todas las misiones completadas del goal, 5)`.
- "XP de acción" incluye Difficulty y planificación; excluye bonos de racha y de cierre.
- Se paga al instante al marcar el hito o el goal como cerrado.
- **Sin bono ni penalización por fecha.**
- **Goal archivado o abandonado**: no paga bono y no quita nada.
- Goal o hito sin misiones completadas: bono 0 (no crear entrada en el ledger).

---

## 9. Ledger de XP (fuente única de verdad)

Todo XP otorgado es una fila en un ledger. El total, el "XP de hoy" y la barra se calculan **solo** desde aquí.

```ts
type XpSource =
  | 'mission' | 'habit' | 'chore' | 'event'   // XP de acción
  | 'habit_streak' | 'mission_streak'         // bonos de escalón
  | 'hito_close' | 'goal_close';              // bonos de cierre

interface XpLedgerEntry {
  id: string;
  player_id: string;
  source: XpSource;
  amount: number;              // entero > 0
  day: string;                 // 'YYYY-MM-DD' en America/Bogota
  task_id?: string;            // para XP de acción
  habit_id?: string;           // para habit_streak
  hito_id?: string;
  goal_id?: string;
  milestone?: number;          // para bonos de racha
  parent_entry_id?: string;    // el bono de racha apunta a la completación que lo disparó
  created_at: string;
}
```

- **"XP de hoy"** = suma de las entradas del ledger con `day = hoy`. Es el mismo número que suma la barra. (Corrige el hallazgo 4 de v1.)
- El aviso al completar muestra el desglose: ej. "+60 XP (misión planeada) · ¡Racha de avance 10 días! +25".
- El esquema exacto de tablas queda a criterio de la implementación; los campos de arriba son los necesarios.

---

## 10. Anti-agotamiento (no toca el XP)

| Mecanismo | Regla |
|---|---|
| Aviso al planear | Si el XP de lo planeado para mañana > `1.30 × E_current`: aviso suave ("Tu barco va sobrecargado para mañana"). No bloquea. |
| Anillo diario | Se llena con `XP de acción de hoy / E_current`. Al 100% se celebra. |
| Estado de sobrecarga | Si `XP de acción de hoy > 1.50 × E_current`: el anillo cambia de estado visual. El XP sigue contando completo. Sin celebración extra. |
| Detección de patrón | ≥3 días con estado de sobrecarga en la misma semana (lun–dom): sugerir respetar el próximo día de puerto o marcar un día de tormenta. |

- "XP de lo planeado para mañana" = suma de `actionXp` de: misiones y chores con fecha de mañana, hábitos programados para mañana y eventos de mañana.
- Para el anillo y la sobrecarga se usa **solo XP de acción** (sin bonos de racha ni de cierre).
- "Planeado" para un día = misiones y chores que **vencen ese día o tienen un bloque de trabajo ese día**, más sus hábitos y eventos. Una tarea atrasada no entra por sí sola. **(D5a)**

### 10.1 Los cinco anillos por área **(D5)**

Se conservan, alrededor del avatar, junto al anillo diario.

- Llenado = XP logrado de lo planeado ÷ XP planeado hoy en esa área. Solo informan: no dan ni quitan XP.
- Lo no planeado no llena el anillo; se muestra como "+X extra".
- El plan es **en vivo**: agregar algo a hoy sube el esperado; sacarlo lo baja.
- Área sin nada planeado: anillo gris y punteado, "Sin plan".
- La celebración grande es la del anillo diario.
- Un evento cancelado y lo que se mueve de día salen del plan. Un evento "Didn't happen" y un bloque saltado **siguen en el plan, sin cumplir** (una tarea que vence hoy sigue en el plan de todas formas). **(D12)**

---

## 11. Reglas de borde

| Caso | Regla |
|---|---|
| Deshacer una tarea **el mismo día** | Borrar su entrada de XP de acción y todas sus hijas (`parent_entry_id`): bono de racha disparado. Restaurar el estado de la racha (`count`, `missesInRow`, `xpSinceLastPaid`, `maxMilestonePaid`) a como estaba. Si la tarea pertenecía a un hito o goal ya cerrado, ver "Reabrir". |
| Deshacer **un día después o más** | No permitido. La tarea queda completada. |
| Borrar una tarea completada | El XP ganado se conserva en el ledger. |
| Cambiar la Difficulty después de completar | No cambia el XP ya ganado. La Difficulty se fija al completar. |
| Reabrir un hito o goal cerrado | Borrar su entrada de bono de cierre. Al volver a cerrarlo, se recalcula y se paga según el XP de ese momento. |
| Marcar tormenta después de ganar XP ese día | El XP del día se conserva. La tormenta solo congela rachas y corre fechas. |
| Bajar de nivel | Nunca (ver 5.4). |
| Hábito creado hoy | Cuenta desde hoy; no genera pendientes ni fallos anteriores. |
| Cambiar la frecuencia de un hábito | Aplica desde el lunes siguiente; la racha se conserva. |
| Cambiar los días de puerto | Aplica desde el lunes siguiente. |
| Completar una tarea con fecha límite | Marcarla terminada en el día de completación (se mantiene de v1). |
| Deshacer un evento "It happened" **(D13)** | Solo el día en que se marcó. Borrar un evento ya marcado conserva su XP. El XP cuenta en el día en que se marca. |
| Reabrir un evento "Didn't happen" o "Cancelled" **(D13)** | Cualquier día. |

---

## 12. Migración desde v1

> **(D10) No se convierte el XP anterior.** El sistema nuevo empieza en 0 XP, nivel 0: no aplican los puntos 1 y 2 ni la fuente `migration`. Tareas, goals, agenda e historial de completados se quedan.

1. Para cada jugador: `nuevoXp = Math.round(xpAcumuladoV1 × 10)`. Insertar **una sola entrada** de ledger con `source: 'migration'` (agregar ese valor a `XpSource` solo para esto) y `day` = fecha de migración.
2. Calcular `player.level = computedLevel(nuevoXp)`. Ejemplo real: 148,36 XP v1 → 1.484 XP → **nivel 5** (T(5) = 1.200 ≤ 1.484 < T(6) = 1.825).
3. Rachas: iniciar todas en `count = 0`, `maxMilestonePaid = 0`, `xpSinceLastPaid = 0`.
4. Hábitos existentes: frecuencia `fixed_days` con los 7 días (diarios), salvo que ya tengan otra definida.
5. Misiones existentes: `difficulty = 'normal'`.
6. Pedir al jugador sus días de puerto en el próximo inicio de sesión.
7. Borrar datos de v1 que ya no se usan (Good Days, Capacidad, topes, Bonus XP) **al final**, con un respaldo reciente y la aprobación de Gus. El historial de completados no se borra. **(D4)**

---

## 13. Casos de prueba (valores exactos)

### Niveles
- `XP(1..16)` = `[50, 125, 225, 325, 475, 625, 800, 1000, 1225, 1475, 1725, 2025, 2325, 2650, 3000, 3350]`
- `T(1..16)` = `[50, 175, 400, 725, 1200, 1825, 2625, 3625, 4850, 6325, 8050, 10075, 12400, 15050, 18050, 21400]`
- `computedLevel(0)` = 0 · `computedLevel(49)` = 0 · `computedLevel(50)` = 1 · `computedLevel(1484)` = 5 · `computedLevel(21400)` = 16 · `computedLevel(99999)` = 16
- `E_current` en nivel 0 = 75 · nivel 5 = 150 · nivel 15 = 300 · nivel 16 = 300

### XP por acción
- Misión Hard creada y completada hoy → 75
- Misión Hard creada ayer, completada hoy → 90
- Misión Easy planeada → 30
- Chore planeado → 12
- Hábito (cualquiera) → 25
- Evento sucedido → 25

### Racha de hábito diario
- 3 días seguidos cumplidos → al tercero: ledger `habit_streak` +25
- Días 1–5 cumplidos → bonos +25 (día 3) y +15 (día 5); total del hábito = 125 + 40 = 165
- `count = 5`, falla 1 día → `count = 5`, `missesInRow = 1`, aviso activo
- `count = 5`, falla 2 días seguidos → `count = 3`
- `count = 12`, falla 2 días seguidos → `count = 10`
- `count = 2`, falla 2 días seguidos → `count = 0`
- `count = 5` con `maxMilestonePaid = 5`, cae a 3 y vuelve a 5 → **no** paga el 5 otra vez; paga en 7
- Día de puerto sin cumplir → `count` y `missesInRow` sin cambios
- Hábito `fixed_days` lun-mié-vie: martes sin cumplir → sin cambios

### Racha de hábito `times_per_week` (times = 3)
- Semana con 3 cumplimientos → `count += 3`, sin fallo
- Semana con 2 cumplimientos y sin tormentas → fallo (`missesInRow += 1`)
- Semana con 2 cumplimientos y 1 día de tormenta → sin fallo

### Racha de misiones
- 2 misiones Normal el mismo día → `count += 1` (una vez); `xpSinceLastPaid += 100`
- Día sin misiones, sin goals activos → saltado
- 3 días con 1 misión Normal cada uno → al tercero: `mission_streak` +45 (0,3 × 150)

### Cierres
- Hito con 8 misiones Normal sin planear (400 XP) → `hito_close` +40
- Goal con 20 misiones Normal sin planear (1.000 XP) → `goal_close` +150
- Goal archivado → sin entrada
- Reabrir el goal → se borra la entrada de +150

### Tormenta
- Misión con fecha límite hoy, se marca tormenta → fecha límite = mañana
- Se ganaron 60 XP hoy y luego se marca tormenta → los 60 XP se conservan

### Deshacer
- Completar el hábito que alcanza el escalón 3 (+25 +25) y deshacer el mismo día → se borran ambas entradas; `count` vuelve a 2
- Intentar deshacer una tarea completada ayer → rechazado

---

## 14. Fuera de alcance (no implementar)

- Cualquier cosa después del nivel 16.
- Logros, insignias, cofres, recompensas por nivel y metáfora visual del barco.
- Incentivos de equilibrio entre áreas.
- Validación automática de que una misión "quepa en un día".

---

## 15. Decisiones (29 nov 2026)

Resueltas por Gus antes de programar.

| # | Tema | Decisión |
|---|---|---|
| D1 | Rachas a cero | La sección 7.1 queda tal cual: una racha puede llegar a 0. |
| D2 | XP en días saltados | Tormenta: suma al próximo bono. Puerto: no suma. El contador no sube en ninguno. |
| D2b | Sesión semanal en puerto | Cumple la meta de la semana; no sube contador ni bono. |
| D3 | Semana de creación | Meta proporcional. |
| D4 | Datos de v1 | Se borran al final, con respaldo y aprobación. |
| D5 | Anillos | Se conservan el diario y los cinco por área (logrado ÷ planeado). |
| D5a–c | Plan del día | Vence hoy o tiene bloque hoy; lo no planeado es "extra"; plan en vivo; sin plan = anillo apagado. |
| D5d | Días elegidos | Los hábitos de N veces por semana tienen días elegidos, movibles y editables. |
| D6 | Voyage Map | Niveles 0–16 en cinco etapas. |
| D7 | Tormenta después de cumplir | Lo hecho se queda. |
| D8 | Fallos semanales | Solo una semana cumplida borra el fallo. |
| D9 | Tarea reactivada | Activarla hoy no da el extra por planear; "Activate tomorrow" sí. |
| D10 | XP anterior | Se empieza en 0, sin conversión. |
| D11 | Rachas | Las de hábitos diarios y la de misiones arrancan con la pieza 2. |
| D12 | Anillos | "Didn't happen" y "Skip" quedan sin cumplir; cancelar y mover salen del plan. |
| D13 | Eventos | Siguen las reglas de deshacer y borrar de las tareas. |
| D14 | Tormenta: alcance | Solo se corren las fechas de hoy y los 6 días siguientes (30 nov 2026). |
| D15 | Tormenta y preparaciones | En el tope (día del evento) la app pregunta, tarea por tarea. |
| D16 | Desmarcar | Se respetan las fechas cambiadas a mano. |
| D17 | Creadas en tormenta | Conservan su fecha. |
| D18 | Primeros días de puerto | Valen desde el mismo día. |
| D19 | Bloques en tormenta | La app pregunta: mover o dejar. |

### Pendiente de decidir, en su pieza

- Hábito de N veces por semana puesto en un día de puerto: si entra en los anillos (el motor hoy lo deja fuera, como dice la 6.1).
- Deshacer dentro de un hito o goal cerrado.
- Cierre de hitos: hoy la app no tiene botón para cerrar uno.

