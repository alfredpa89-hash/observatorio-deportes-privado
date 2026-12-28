# Observatorio Deportes · Revisión técnica y cambios

## Alcance y arquitectura

La revisión cubre el código local de Node.js, la interfaz y los datos de una copia verificada. Los modelos, las rutas de lectura y las pruebas funcionan con módulos JavaScript. Los cálculos históricos se ejecutan fuera de la web y sin consumo de cuota.

- **Entrada y almacenamiento.** `server.mjs` recibe JSON en la interfaz local y sirve `public/`. La aplicación guarda el estado en un archivo temporal y lo renombra. `data-backups.mjs` administra hasta doce copias comprimidas con suma de comprobación y verificación del protocolo histórico. `credentials.mjs` gestiona las claves locales.
- **Alojamiento.** `cloud/gateway.mjs`, `cloud/access.mjs` y `cloud/backend-worker.mjs` separan la sesión del propietario y el cálculo. `cloud/storage.mjs` guarda piezas comprimidas y cifradas en Supabase con control de revisión. `persistence-queue.mjs` agrupa escrituras. El despliegue requiere su propia comprobación.
- **Actualización.** `data-control.mjs` organiza colas por deporte, pausas y reintentos. `request-budget.mjs` comprueba acceso y limita llamadas. La cobertura real depende de los campos devueltos para cada partido. `daily-overview.mjs` consulta datos guardados y separa vistas previas de pronósticos sellados.
- **Fútbol.** `server.mjs` carga CSV, API-Football y archivos abiertos. `footystats.mjs` aporta otra fuente. `football-history.mjs` construye la vista unificada con prioridad, procedencia por campo y advertencias. `model.mjs` usa hasta 500 partidos de referencia, tasas de ataque y defensa ajustadas por localía y suavizado de ocho partidos. Calcula la matriz Poisson de goles y emplea Poisson o binomial negativa para conteos. Los hándicaps comparten reglas con `public/football-handicap.js`.
- **Baloncesto.** `sports.mjs`, `nba.mjs` y `basketball-data.mjs` normalizan ESPN y API-Basketball. `basketball-service.mjs` mantiene el archivo y el protocolo anterior. `basketball-research.mjs`, `basketball-prematch.mjs` y `basketball-analysis.mjs` gestionan consultas, sellos y seguimiento. `basketball-model.mjs` ajusta ataque y defensa por rival en ocho iteraciones, descanso y ritmo cuando hay datos. Estima totales y márgenes por separado en final, primer cuarto y descanso. Las proyecciones individuales combinan minutos y rendimiento por minuto, condicionadas a jugar. Endesa conserva su uso descriptivo.
- **Tenis.** `tennis.mjs` calcula Elo por bloques de disponibilidad con K de 24 y ajuste de forma. `tennis-stats.mjs` procesa identidad, servicio y quiebres. `tennis-lab.mjs` gestiona muestras, calendario y evaluación. `tennis-match-markets.mjs` estima marcadores de sets a partir de una probabilidad de set constante. Los hándicaps de juegos se basan en frecuencias históricas.
- **Contexto.** `profiles.mjs`, `research-context.mjs`, `football-context.mjs`, `context-data.mjs` y `nba-official.mjs` reúnen perfiles y datos con procedencia. Los partes y las bajas requieren vigencia y fuente verificable.

## Diagnóstico y registro de cambios

| Gravedad | Problema y corrección | Archivos |
|---|---|---|
| Crítica | Un historial ilegible impide arrancar. El servidor ahora rechaza JSON inválido o esquemas incompatibles sin sobrescribirlos. Se comprobó una copia aislada. | `server.mjs`, `server.http.test.mjs` |
| Alta | El inicio del partido podía adelantar el resultado. Se exige disponibilidad estrictamente anterior al corte. Fútbol usa finalización explícita, tres horas de margen o final del día de Guayaquil si falta la hora. Baloncesto usa seis horas en ausencia de marca explícita. | `model.mjs`, `profiles.mjs`, `football-players.mjs`, `football-context.mjs`, `daily-overview.mjs`, `model.test.mjs` |
| Alta | Un marcador incompleto podía pasar al calendario. Los detalles API ahora requieren coincidencia de liga, fecha, temporada, equipos y marcador. Se descartan bloques ambiguos y se invalida la caché de lotes incompletos. Los detalles pendientes conservan su estado. | `server.mjs`, `server.test.mjs`, `football-counts.http.test.mjs` |
| Alta | ESPN usa `eventId`. Se recupera esa identidad, se indexan partidos y se comprueba rival, equipo, fecha y temporada. Se evita combinar estadísticas de marcadores incompatibles y se excluyen registros de referencia de los ajustes. | `basketball-service.mjs`, `basketball-readiness.mjs`, `basketball-player-analysis.mjs`, `basketball-research.mjs`, `basketball-model.mjs`, `basketball-player-analysis.test.mjs`, `basketball.test.mjs` |
| Alta | El descanso explícito se perdía si faltaba un cuarto. Se admite el dato coherente y se rechazan contradicciones. La ventana se elige antes de filtrar periodos. Se añaden recuentos de victorias y empates por periodo con orientación de equipo. | `public/basketball-periods-core.js`, `basketball-model.mjs`, `basketball-periods.test.mjs`, `basketball.test.mjs` |
| Alta | La vista previa, el análisis y el sello podían usar contextos distintos. Se comparte la selección de partidos, la sede neutral y la regla de historial. Los encuentros sin hora confirmada o con estado incompatible quedan fuera del sellado. | `basketball-prematch.mjs`, `basketball-analysis.mjs`, `basketball-research.mjs`, `basketball-service.mjs`, `basketball-analysis.test.mjs`, `basketball-research.test.mjs` |
| Alta | La evaluación podía asociar resultados incorrectos. Se exige una coincidencia única, se separan reprogramaciones y se descartan marcadores inválidos. Se desglosan líneas, se condicionan las probabilidades a la ausencia de devolución y se distingue el empate de las victorias. | `basketball-evaluation.mjs`, `basketball-model.mjs`, `basketball-analysis.mjs`, `basketball-research.mjs`, `probability-evaluation.mjs`, `basketball.test.mjs`, `basketball-analysis.test.mjs`, `basketball-research.test.mjs` |
| Media | Los enfrentamientos directos duplicaban totales y varias líneas repetían el error individual. Se cuenta cada partido una vez y cada jugador una vez por métrica. La probabilidad sin margen requiere las cuotas del mercado correcto. Las selecciones cumplidas se distinguen de la calibración por lado canónico. | `basketball-analysis.mjs`, `basketball-research.mjs`, `public/basketball-analysis.js` y sus pruebas |
| Media | La separación temporal podía dividir partidos simultáneos. Se preservan bloques y se cuentan omisiones de validación. Se descartan temperaturas inválidas y ajustes antiguos de periodos sin la nueva regla de historial. La calibración de final sigue admitiendo el formato anterior. | `basketball-evaluation.mjs`, `basketball-model.mjs`, `basketball.test.mjs`, `tennis-lab.mjs` |
| Media | Los homónimos y los cambios de nombre podían mezclar historiales. Se usa la identidad ATP cuando existe y se rechaza una búsqueda ambigua. Se recuperan márgenes temporales de registros antiguos, se limita el sellado al día elegido y se evalúan líneas por superficie y formato. | `tennis.mjs`, `tennis-lab.mjs`, `profiles.mjs`, `context-data.mjs`, `tennis.test.mjs`, `tennis-lab.test.mjs` |
| Media | Las pantallas agrupaban condiciones distintas. Se presentan las líneas, el lado de referencia y los casos ambiguos. Los resúmenes anteriores siguen disponibles para consumidores existentes. | `public/basketball-research.js`, `public/basketball-analysis.js`, `public/daily-overview.js`, `public/market-catalog.js`, `public/tennis-lab.js` |
| Media | Se repetían búsquedas y cálculos. Se indexan registros por competición, día y equipo, se reutilizan rutas de campos y pares de puntos y se calcula la media una sola vez por varianza. | `football-history.mjs`, `basketball-model.mjs`, `basketball-player-analysis.mjs` |
| Media | Faltaba una comparación cronológica de fútbol. Se incorpora un evaluador de solo lectura con referencia por condición y pruebas para líneas, empates, ausencias, devoluciones e identidades. | `football-backtest.mjs`, `football-backtest.test.mjs`, `probability-evaluation.mjs`, `model.mjs` |

La prueba HTTP de fútbol ahora genera su fecha futura relativa al reloj. Se corrigió también un caso de prueba de baloncesto que invertía los equipos. Los registros sellados y el protocolo de octubre se conservan.

## Cómo reproducir la evaluación

Desde la raíz del programa con Node.js 24 o posterior, ejecuta la suite completa.

```powershell
node --test --test-concurrency=2 "*.test.mjs" "cloud/*.test.mjs" "research/*.test.mjs"
```

Para evaluar una liga sin conectar proveedores, usa una copia verificada y la clave de una fuente nativa. El ejemplo se puede ejecutar en PowerShell desde la raíz. Imprime el resultado general y una condición. El campo `byCondition` permite consultar cada identificador del catálogo.

```powershell
@'
import { readFileSync } from 'node:fs';
import { footballBacktest } from './football-backtest.mjs';
const db = JSON.parse(readFileSync('data/state.json', 'utf8'));
const result = footballBacktest({ matches: db.matches, leagueKey: 'football-data:E0', season: '2025/2026', lookback: 20 });
console.log(result.result, result.byCondition['goals-over-2.5']);
'@ | node --input-type=module
```

Se evalúa el bloque final cercano al 30 % de la temporada, completo cuando hay inicios simultáneos. Cada pronóstico utiliza únicamente resultados disponibles antes de su inicio. La referencia usa las frecuencias anteriores de la misma temporada con un caso inicial por categoría. La herramienta distingue resultados ausentes de probabilidad no disponible y rechaza identidades repetidas. En hándicap asiático se evalúa tanto la victoria completa como la distribución de cinco desenlaces.

El Brier binario es el promedio del error cuadrático de las probabilidades. En 1X2 se suman los tres errores por partido. La pérdida logarítmica utiliza logaritmo natural. Ambos indicadores mejoran al bajar. El acierto binario usa 50 % y el de 1X2 elige la categoría más probable. Para interpretar calibración se comparan probabilidad media, frecuencia observada y tamaño de cada intervalo. [Calibración de probabilidades](https://scikit-learn.org/stable/modules/calibration.html)

## Sugerencias para aplicar por etapas

1. **Recuperación y trazabilidad.** Comparar la última copia local válida con una exportación autorizada del servidor por liga, fecha, cantidad y sellos. Recuperar en directorio separado, probar lectura y conservar la versión previa. Registrar en futuras cargas cuándo se conoció cada campo y cuándo se corrigió. Verificar la recuperación periódicamente.
2. **Cobertura y evaluación.** Incorporar el resultado por condición al panel de fútbol con muestra, faltantes, referencia y fiabilidad. Probar primero goles y córners. En tenis, buscar fechas verificables por partido y evaluar marcadores de sets por separado. En baloncesto, distinguir por liga, ventana, versión y jugador. Evitar combinar apuestas correlacionadas como observaciones independientes.
3. **Validación temporal.** Repetir por bloques de jornadas o semanas con ventanas crecientes. Reservar la temporada más reciente para una única prueba final. Comparar contra frecuencias, Elo básico y medias de liga. Estimar incertidumbre con remuestreo de jornadas o torneos completos. Revisar cobertura y error por temporada, localía y calidad de datos. [Separación cronológica](https://scikit-learn.org/stable/modules/generated/sklearn.model_selection.TimeSeriesSplit.html)
4. **Calibración y sesgo.** Probar temperatura o regresión logística de calibración en un bloque anterior a la prueba. Usar una calibración multiclase para 1X2 y validar coherencia entre umbrales. El mínimo actual de 100 casos en baloncesto es un filtro operativo. Revisar los intervalos y la estabilidad antes de adoptar un ajuste. Mantener el histórico original para comparar.
5. **Simulación Monte Carlo.** Probar en paralelo una distribución conjunta de goles con dependencia de marcadores bajos. Para baloncesto, simular posesiones, margen, minutos, prórroga y disponibilidad reportada. En tenis, simular puntos de servicio, juegos, desempates y sets según el formato. Fijar semilla y verificar conservación de probabilidades y marcadores posibles. Con 20.000 simulaciones independientes, el error estándar máximo debido al muestreo es de unos 0,35 puntos porcentuales. La incertidumbre del modelo es adicional.
6. **Aprendizaje automático.** Empezar con regresión regularizada y comparar después con árboles de gradiente. Usar solo variables conocidas antes del inicio. Ajustar transformaciones dentro de cada bloque y separar registros por partido. Evaluar pérdida, calibración, cobertura y estabilidad. Promover un modelo únicamente si mejora en bloques sucesivos y en la reserva final, con versión y reversión documentadas.

El cálculo de goles supone independencia y trunca la matriz en 18 goles por equipo. La normal de baloncesto aproxima variables discretas y la estimación de puntos por equipo omite la covarianza de total y margen. En tenis el Elo y el ajuste de forma reutilizan resultados recientes. Estos supuestos requieren comparación empírica antes de cambiar los modelos. Los datos corregidos retrospectivamente y las ausencias de jugadores pueden sesgar la muestra. Los porcentajes de acierto por sí solos no permiten establecer rentabilidad.
