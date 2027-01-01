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

## Buscar y analizar

El botón **Buscar y analizar** abre la NBA por defecto. Elige competición, encuentro, equipo o jugador. En tenis puedes filtrar por superficie y formato. En los demás deportes puedes usar el equipo, el rival y la localía. El filtro de fechas usa Guayaquil. Las semanas de torneo aproximadas se indican en el historial. **Guardar búsqueda** conserva los filtros de la última búsqueda en este navegador.

La ficha del encuentro muestra los resultados anteriores al corte, los enfrentamientos directos, las participaciones registradas, los reportes vigentes y los pronósticos del registro automático. La ficha individual muestra las últimas 30 capturas disponibles. El historial incluye hasta 500 filas exportables. Las medias incluyen todos los partidos filtrados y la ventana elegida. Cada estadística muestra su propio número de observaciones. Los minutos y titularidades requieren datos explícitos. Las tasas de tenis son medias por partido con denominador válido. Los pronósticos de jugadores están condicionados a participar.

El enlace **Historial y fiabilidad** del resumen abre la condición seleccionada. Cuando falta una captura, un encuentro futuro puede mostrar una vista previa con los datos disponibles. Los partidos pasados solo muestran pronósticos archivados. El historial descriptivo se reconstruye con los datos guardados y la fecha de disponibilidad conocida. Una corrección posterior puede afectar la reconstrucción. Los valores guardados en el pronóstico llevan su propia verificación de integridad.

La fiabilidad usa resultados comparables disponibles antes del corte. Se agrupan por competición, temporada, versión, ventana, condición y línea, con superficie y formato en tenis. Se usan intervalos de diez puntos porcentuales, cerrados por la izquierda, con el 100 % incluido en el último. Se muestra la frecuencia observada y el intervalo de Wilson del 95 %. Menos de 100 casos se señala como muestra limitada. En jugadores se agrupan distintos participantes de la misma competición. En hándicap asiático se evalúa la victoria completa. Las devoluciones de baloncesto y los datos ausentes quedan fuera. El intervalo es descriptivo y puede subestimar la incertidumbre si hay observaciones correlacionadas.

## Comparación en paralelo

La ventana principal sigue siendo 20. Las nuevas capturas pueden incluir una segunda estimación en NBA para local −3,5 con 15 partidos, Euroliga para más de 80,5 al descanso con 10, Liga Profesional Argentina para más de 1,5 goles con 10 y victoria visitante con 30, y ATP al mejor de tres para el 2–1 del primer jugador según identificador ordenado con 5. La comparación se muestra en **Resumen del día → Registro automático de los tres deportes → Consultar registro**. El Brier usa los mismos resultados para ambas ventanas. Se conserva el historial original y no se promocionan automáticamente los modelos.

La carga NBA aprovecha los cupos libres de los lotes de cuatro para actas pendientes de ESPN. Se da prioridad a los encuentros recientes y a los equipos con partidos próximos. El buscador es de solo lectura y no consume cuota de proveedores. Se comprueban el corte temporal, las líneas personalizadas, los resultados y la cobertura en las pruebas del registro y del servidor de tenis.
