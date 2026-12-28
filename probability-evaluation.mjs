const round = value => Number.isFinite(value) ? Math.round(value * 10000) / 10000 : null;
const mean = values => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;

// Probabilities are fractions. Only resolved, valid observations enter scores.
export function evaluate(records) {
  const usable = records.filter(row => [0, 1].includes(row.outcome) && Number.isFinite(row.probability) && row.probability >= 0 && row.probability <= 1);
  const n = usable.length;
  const bins = Array.from({ length: 10 }, (_, index) => {
    const selected = usable.filter(row => Math.min(9, Math.floor(row.probability * 10)) === index);
    const hits = selected.reduce((sum, row) => sum + row.outcome, 0), count = selected.length;
    const p = count ? hits / count : null, z = 1.96, denominator = 1 + z * z / (count || 1);
    const center = p === null ? null : (p + z * z / (2 * count)) / denominator;
    const radius = p === null ? null : z * Math.sqrt(p * (1 - p) / count + z * z / (4 * count * count)) / denominator;
    return { from: index * 10, to: (index + 1) * 10, n: count, predicted: count ? round(mean(selected.map(row => row.probability)) * 100) : null,
      observed: p === null ? null : round(p * 100), low: center === null ? null : round(100 * (center - radius)), high: center === null ? null : round(100 * (center + radius)) };
  });
  return { n, correct: usable.filter(row => Number(row.probability >= 0.5) === row.outcome).length,
    accuracy: n ? round(100 * usable.filter(row => Number(row.probability >= 0.5) === row.outcome).length / n) : null,
    brier: n ? round(mean(usable.map(row => (row.probability - row.outcome) ** 2))) : null,
    logLoss: n ? round(mean(usable.map(row => { const p = Math.max(0.000001, Math.min(0.999999, row.probability)); return -(row.outcome * Math.log(p) + (1 - row.outcome) * Math.log(1 - p)); }))) : null,
    bins, pushes: records.filter(row => row.outcome === 'push').length, missing: records.filter(row => row.outcome === null).length,
    invalid: records.filter(row => [0, 1].includes(row.outcome)).length - n,
    note: n < 100 ? 'Muestra insuficiente para concluir eficacia.' : 'Validar estabilidad en otras fechas y temporadas; no implica rentabilidad.' };
}
