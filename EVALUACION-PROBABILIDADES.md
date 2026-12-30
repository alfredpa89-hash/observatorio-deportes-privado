# Evaluación de probabilidades

Desde **Resumen del día**, abre **Comparar ventanas de historial**. Elige competición, temporada y una ventana de 5, 10, 15, 20, 25 o 30 partidos. Para comparar las seis, mantén la misma condición y el mismo tramo. La comparación usa datos guardados y ejecuta cada cálculo en un proceso de trabajo separado, con un límite de 75 segundos por ventana.

## Interpretación

- El primer tramo abarca del 40 al 70 % del calendario ordenado y el segundo del 70 al 100 %. Las fechas simultáneas se mantienen juntas. En tenis hay un límite de 200 encuentros por tramo. Solo se puntúa la temporada elegida en el comparador. Se pueden usar temporadas anteriores como antecedentes disponibles antes del encuentro.
- Compara el número de casos evaluables y los faltantes. Una ventana con pocos datos puede tener una muestra distinta. Usa el primer tramo para explorar y reserva el segundo para comprobar la elección.
- Brier y pérdida logarítmica menores indican mejores probabilidades en la misma muestra. El acierto mide decisiones discretas. La calibración compara la probabilidad media con la frecuencia observada por intervalo. El error absoluto medio se expresa en puntos o juegos.
- Cada referencia se calcula con información previa. Las comparaciones son retrospectivas. La selección de ventana es manual y la evaluación no modifica los parámetros.

## Cambios por deporte

- **Fútbol**. El cálculo de goles al descanso combina Poisson y frecuencias de marcar y encajar, con ajuste por liga y localía. Los mercados relacionados usan la misma distribución de marcadores. Se incluyen tiros, fechas de muestra por equipo y las cinco liquidaciones del hándicap asiático. La evaluación distingue liquidaciones parciales y devoluciones.
- **Baloncesto**. Se amplían líneas de hándicap y totales por periodo. El ajuste de ritmo requiere registros completos de ambos equipos con tiros de campo, libres, rebotes ofensivos y pérdidas. Se excluyen prórrogas para ese ajuste. Las proyecciones individuales consideran minutos y producción por minuto. Se señalan las restricciones de disponibilidad documentadas. La evaluación cubre NBA y Euroliga. Endesa sigue en modo descriptivo.
- **Tenis ATP**. La simulación reproducible de saque y devolución requiere al menos cinco partidos por jugador y treinta de contexto en la superficie. Calcula marcadores de sets, juegos y hándicaps al mejor de tres o cinco sets. Usa 4096 repeticiones en la ficha y 1024 en la evaluación. Se presenta como modelo experimental junto a la estimación histórica.

## Registro automático de los tres deportes

Se revisan hoy y mañana en horario de Guayaquil al entrar en la aplicación y después de una actualización. El registro privado conserva una sola captura por evento y participante, con versión, ventana, muestras, fecha y probabilidades. Se exige una hora conocida, al menos cinco minutos de margen hasta el inicio y evidencia suficiente. Se omiten las bajas confirmadas en las proyecciones individuales.

El panel agrupa por competición, temporada, modelo, ventana y condición. Los resultados ambiguos o incompletos permanecen pendientes. Las fechas de semana de torneo por sí solas son insuficientes para liquidar un partido de tenis. El registro es independiente de los pronósticos manuales.

## Verificación

El servidor web entrega la interfaz y sus módulos después de validar la sesión, incluso mientras el proceso de análisis trabaja. Si falla la consulta de competiciones, el botón **Volver a cargar competiciones** permite repetir esa lectura sin recargar toda la página.

Los respaldos se comprimen por bloques con el mismo formato JSON y la misma verificación de integridad. La prueba de respaldo grande compara el contenido exacto y el número de bytes.

En el alojamiento gratuito se comparte una referencia de fuente por partido y proveedor. El registro reutiliza los datos de hoy y mañana durante cada captura. El comparador copia solo los campos deportivos necesarios de la competición elegida. Al restaurar el historial cifrado, solo se mantienen en caché los fragmentos repetidos. Estos cambios reducen la memoria temporal sin modificar los datos almacenados.

Ejecuta `node --test --test-concurrency=3 "*.test.mjs" "cloud/*.test.mjs" "research/*.test.mjs"` desde la raíz. Las pruebas de `forecast-register.test.mjs` cubren la persistencia y la integridad, la exclusión de eventos tardíos, la separación temporal, el aislamiento por temporada, la simulación y la cobertura de posesiones. Los casos de prueba son sintéticos.
