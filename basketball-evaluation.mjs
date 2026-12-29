import { buildBasketballReport, MODEL_VERSION, HISTORY_RULE, LEAGUES, priorGames, marketOutcome, temperatureProbability, mean, availableTime, periodScores } from './basketball-model.mjs';
import { basketballTotalLines, basketballSpreadLines } from './public/basketball-scenario-options.js';
import { gameKey } from './basketball-data.mjs';
import { evaluate } from './probability-evaluation.mjs';
export { evaluate };

const round = value => Number.isFinite(value) ? Math.round(value * 10000) / 10000 : null;
export function fitCalibration(rows, trainedThrough, lookback = 20) {
  const calibration = {};
  for (const group of ['winner', 'total', 'spread', 'q1-total', 'ht-total']) {
    const selected = rows.filter(row => row.group === group && [0, 1].includes(row.outcome) && Number.isFinite(row.probability) && row.probability >= 0 && row.probability <= 1);
    if (selected.length < 100) continue;
    let best = 1, loss = Infinity;
    for (let t = 0.5; t <= 3.001; t += 0.1) {
      const score = mean(selected.map(row => { const p = temperatureProbability(row.probability, t); return -(row.outcome * Math.log(p) + (1 - row.outcome) * Math.log(1 - p)); }));
      if (score < loss) { best = Math.round(t * 10) / 10; loss = score; }
    }
    calibration[group] = { temperature: best, n: selected.length, trainedThrough, version: MODEL_VERSION, historyRule: HISTORY_RULE, lookback };
  }
  return calibration;
}

const selectedMarkets = report => report.markets.filter(market => ['home-win', 'total-over', 'spread-home', 'q1-total-over', 'ht-total-over'].includes(market.id));
export function historicalEvaluation({ matches, league = 'nba', lookback = 20, season, allLines = false, start = .7, end = 1 }) {
  const config = LEAGUES[league];
  if (!config) throw new Error('Liga no valida.');
  const all = priorGames(matches, '2100-01-01T00:00:00Z', league);
  const selected = all.filter(game => (!season || game.season === season) && game.timeKnown !== false && !game.date.endsWith('T04:59:59.999Z'));
  if (selected.length < 100) throw new Error('Se requieren al menos 100 resultados para separar aprendizaje y comprobacion historica.');
  let boundary = Math.floor(selected.length * start);
  let stop = Math.floor(selected.length * end);
  while (stop < selected.length && selected[stop - 1].date === selected[stop].date) stop--;
  const splitTime = Date.parse(selected[boundary].date);
  while (boundary > 0 && Date.parse(selected[boundary - 1].date) === splitTime) boundary--;
  if (stop <= boundary) throw new Error('Sin partidos en este tramo temporal.');
  const calibrationRows = [], validationRows = [], predictions = [];
  const trainedThrough = new Date(Date.parse(selected[boundary].date) - 1).toISOString();
  let calibration = {}, skipped = 0, skippedValidation = 0;
  const conditions = new Map();
  const options = allLines ? { spreadLines: basketballSpreadLines, totalLines: basketballTotalLines(league), quarterLines: basketballTotalLines(league, 'q1'),
    halfLines: basketballTotalLines(league, 'ht') } : {};
  for (let index = 0; index < stop; index++) {
    const game = selected[index];
    if (index === boundary) {
      calibration = fitCalibration(calibrationRows.filter(row => row.availableAt < Date.parse(trainedThrough)), trainedThrough, lookback);
      for (const fit of Object.values(calibration)) fit.league = league;
    }
    const report = buildBasketballReport({ ...options, matches: all, league, season: game.season, home: game.home, away: game.away,
      cutoff: game.date, date: game.date, lookback, neutralSite: game.neutralSite, calibration: index >= boundary ? calibration : undefined });
    const ft = report.meta.periods.ft;
    if (allLines && index >= boundary) for (const market of report.markets) {
      if (!conditions.has(market.id)) conditions.set(market.id, { label: market.label, rows: [] });
      const probability = market.probability === null ? null : market.probability / 100;
      conditions.get(market.id).rows.push({ probability, outcome: marketOutcome(market, game) });
    }
    if (!ft || !allLines && (ft.homeN < lookback || ft.awayN < lookback)) {
      skipped++;
      if (index >= boundary) skippedValidation++;
      continue;
    }
    const rows = selectedMarkets(report).filter(market => market.probability !== null).map(market => ({ group: market.group,
      probability: market.probability / 100, outcome: marketOutcome(market, game), gameId: game.id,
      availableAt: availableTime(game) }));
    if (index < boundary) calibrationRows.push(...rows);
    else {
      validationRows.push(...rows);
      const prior = priorGames(all.filter(item => !item.season || item.season <= game.season), game.date, league).slice(-800);
      const homeRate = mean(prior.filter(item => !item.neutralSite).map(item => Number(item.homePoints > item.awayPoints))) ?? 0.5;
      predictions.push({ gameId: game.id, date: game.date, predictedTotal: report.meta.expectedTotalPoints,
        total: game.homePoints + game.awayPoints, baselineTotal: mean(prior.map(item => item.homePoints + item.awayPoints)),
        baselineProbability: game.neutralSite ? 0.5 : homeRate, homeWin: Number(game.homePoints > game.awayPoints),
        expectedPeriods: report.meta.periods, actualPeriods: Object.fromEntries(['q1', 'ht'].map(period => {
          const pair = periodScores(game, period);
          return [period, pair ? pair[0] + pair[1] : null];
        })) });
    }
  }
  const summary = Object.fromEntries(['winner', 'total', 'spread', 'q1-total', 'ht-total'].map(group => [group, evaluate(validationRows.filter(row => row.group === group))]));
  const mae = field => { const rows = predictions.filter(row => field === 'ft' || row.actualPeriods[field] !== null && row.expectedPeriods[field]);
    return round(mean(rows.map(row => Math.abs((field === 'ft' ? row.predictedTotal : row.expectedPeriods[field].total) - (field === 'ft' ? row.total : row.actualPeriods[field]))))); };
  const byLine = Object.fromEntries([...conditions].map(([id, entry]) => [id, { label: entry.label,
    unavailable: entry.rows.filter(row => row.probability === null && row.outcome !== null).length, ...evaluate(entry.rows) }]));
  return { league, season, lookback, version: MODEL_VERSION, historyRule: HISTORY_RULE, calibration, summary, byLine, skipped, n: predictions.length,
    validationCandidates: stop - boundary, skippedValidation,
    first: predictions[0]?.date || null, last: predictions.at(-1)?.date || null,
    mae: { ft: mae('ft'), q1: mae('q1'), ht: mae('ht'), baseline: round(mean(predictions.map(row => Math.abs(row.baselineTotal - row.total)))) },
    baseline: evaluate(predictions.map(row => ({ probability: row.baselineProbability, outcome: row.homeWin }))),
    method: 'Comprobacion cronologica: 70% inicial para calibracion y 30% final para validacion. Cada prediccion utiliza solo partidos finalizados antes del inicio. Modelo y ventana fijados antes de la prueba futura.',
    lines: { total: config.total, quarter: config.quarter, half: config.half, spread: -3.5 },
    note: 'Lineas de investigacion, no cuotas historicas de casas. No prueba rentabilidad. Lesiones historicas no reconstruidas. Datos pueden haber sido corregidos por el proveedor.' };
}

// A provider ID may be reused or change during a source switch. Accept an
// exact, unique identity only, and never settle a changed fixture by ID alone.
export function resultResolver(games) {
  const ids = new Map(), identities = new Map();
  function index(map, key, game) {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(game);
  }
  for (const game of games) {
    if (!Number.isFinite(Date.parse(game.date))) continue;
    if (game.id != null) index(ids, String(game.id), game);
    index(identities, gameKey(game), game);
  }
  return snapshot => {
    const fixture = snapshot.fixture;
    const start = Date.parse(fixture?.date);
    if (!Number.isFinite(start) || !(Date.parse(snapshot.createdAt) < start)) return { status: 'pending' };
    const league = snapshot.league || fixture.league;
    const compatible = game => (!league || !game.league || game.league === league) &&
      (!fixture.season || !game.season || game.season === fixture.season);
    const sameId = (ids.get(String(fixture.id)) || []).filter(compatible);
    const exact = (identities.get(gameKey(fixture)) || []).filter(compatible);
    if (sameId.length > 1 || exact.length > 1) return { status: 'ambiguous' };
    if (sameId.length && sameId[0] !== exact[0]) return { status: 'rescheduled' };
    const game = exact[0];
    if (!game || !game.finished || game.referenceOnly || game.preseason || !Number.isInteger(game.homePoints) || !Number.isInteger(game.awayPoints) ||
      game.homePoints <= 0 || game.awayPoints <= 0 || game.homePoints === game.awayPoints) return { status: 'pending' };
    return { status: 'completed', game };
  };
}

// Preserve the original API keys when only one line exists. A mixed set
// always exposes every line, including the first, with its full identifier.
export function conditionSummary(byCondition) {
  const entries = Object.entries(byCondition);
  const counts = new Map();
  for (const [key] of entries) {
    const [group] = key.split(':');
    counts.set(group, (counts.get(group) || 0) + 1);
  }
  return Object.fromEntries(entries.map(([key, value]) => {
    const [group] = key.split(':');
    return [counts.get(group) === 1 ? group : key, value];
  }));
}

export function prospectiveEvaluation(snapshots, games, players = []) {
  const resolve = resultResolver(games);
  const groups = {};
  let completed = 0, pending = 0, missingMarkets = 0, rescheduled = 0, ambiguous = 0;
  const outcomes = [], baselineRows = [], baselineErrors = [], pointErrors = { ft: [], q1: [], ht: [] };
  for (const snapshot of snapshots) {
    const { game, status } = resolve(snapshot);
    if (status === 'rescheduled') { rescheduled++; continue; }
    if (status === 'ambiguous') { ambiguous++; continue; }
    if (!game) { pending++; continue; }
    completed++;
    if (snapshot.baseline?.probability != null) baselineRows.push({ probability: snapshot.baseline.probability, outcome: Number(game.homePoints > game.awayPoints) });
    if (snapshot.baseline?.total != null) baselineErrors.push(Math.abs(snapshot.baseline.total - game.homePoints - game.awayPoints));
    for (const market of snapshot.markets) {
      if (market.probability === null) continue;
      const outcome = marketOutcome(market, game, players), key = market.group;
      const denominator = 100 - (market.pushProbability ?? 0);
      const record = { probability: denominator > 0 ? market.probability / denominator : null, outcome };
      // Complementary sides are the same trial, not two independent observations.
      const canonical = market.spec.type === 'total' || market.spec.type === 'player' ? market.spec.direction === 'over' : market.spec.side === 'home';
      if (canonical) {
        const group = market.spec.type === 'spread' || market.spec.type === 'total' || market.spec.type === 'player'
          ? `${key}:${market.spec.line}` : key;
        (groups[group] ||= []).push(record);
        if (outcome === null) missingMarkets++;
      }
      outcomes.push({ snapshotId: snapshot.id, marketId: market.id, outcome });
    }
    for (const period of ['ft', 'q1', 'ht']) {
      const expected = snapshot.predictions?.[period]?.total;
      const pair = periodScores(game, period);
      if (expected != null && pair) pointErrors[period].push(Math.abs(expected - pair[0] - pair[1]));
    }
  }
  const byCondition = Object.fromEntries(Object.entries(groups).map(([group, rows]) => [group, evaluate(rows)]));
  const summary = conditionSummary(byCondition);
  return { frozen: snapshots.length, completed, pending, missingMarkets, rescheduled, ambiguous, byCondition,
    summary,
    mae: Object.fromEntries(Object.entries(pointErrors).map(([period, rows]) => [period, { n: rows.length, value: round(mean(rows)) }])),
    baseline: { ...evaluate(baselineRows), totalMae: round(mean(baselineErrors)), totalN: baselineErrors.length }, outcomes,
    note: 'Solo pronosticos sellados antes del inicio. Resultados faltantes y DNP no cuentan como fallos ni como ceros. Octubre es una prueba exploratoria, no una garantia de eficacia.' };
}
