import { buildReport, footballAvailableTime, footballCountMarkets, isFinished, metricPair, metricTotal } from './model.mjs';
import { settleHandicap, SETTLEMENTS } from './public/football-handicap.js';
import { evaluate } from './probability-evaluation.mjs';

const outcomes = ['home', 'draw', 'away'];
const counts = new Map(footballCountMarkets().map(row => [row.id, row]));
const result = ([home, away]) => home > away ? 'home' : home < away ? 'away' : 'draw';
const average = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;

export function settleFootball(match, market) {
  const count = counts.get(market.id);
  if (count) {
    const total = metricTotal(match, count.metric);
    if (total === null) return null;
    return Number(count.direction === 'over' ? total > count.line : total < count.line);
  }
  const half = market.period === 'ht' || market.group === 'resultado-1t';
  const pair = metricPair(match, half ? 'halfTimeGoals' : 'goals');
  if (pair.includes(null)) return null;
  if (market.handicapKind) {
    const scores = market.handicapKind === 'asian' && market.side === 'away' ? pair.toReversed() : pair;
    const resolved = settleHandicap(...scores, market.line, market.handicapKind);
    return market.handicapKind === 'asian' ? resolved : Number(resolved === market.side);
  }
  if (market.group === 'ambos-marcan') return Number(pair.every(value => value > 0) === (market.id === 'btts-yes'));
  if (market.group === 'doble-oportunidad') {
    const excluded = { 'double-chance-1x': 'away', 'double-chance-x2': 'home', 'double-chance-12': 'draw' };
    return Number(result(pair) !== excluded[market.id]);
  }
  if (['resultado', 'resultado-1t'].includes(market.group)) return Number(market.id.endsWith('-' + result(pair)));
  throw new Error('Condición sin regla de evaluación: ' + market.id);
}

function scoreResults(rows, field) {
  const probabilities = rows.map(row => row[field]);
  return {
    n: rows.length,
    brier: average(probabilities.map((p, i) => p.reduce((s, value, j) => s + (value - Number(j === rows[i].actual)) ** 2, 0))),
    logLoss: average(probabilities.map((p, i) => -Math.log(Math.max(1e-6, p[rows[i].actual])))),
    accuracy: average(probabilities.map((p, i) => Number(p.indexOf(Math.max(...p)) === rows[i].actual))),
  };
}

// Offline replay. Each event is forecast once, from the same model as the app.
// The reference uses only earlier results in the target season, with one
// pseudo-observation per outcome. No API calls, persistence or tuning.
export function footballBacktest({ matches, leagueKey, season, lookback = 20, baselineHalf = false, condition = null, start = .7, end = 1 }) {
  if (!leagueKey || !season || !Array.isArray(matches)) throw new TypeError('Se requieren liga, temporada e historial.');
  const history = matches.filter(row => row.leagueKey === leagueKey && isFinished(row) && Number.isFinite(footballAvailableTime(row)));
  const selected = history.filter(row => String(row.season) === String(season) && row.timeKnown !== false &&
    !/T04:59:59\.999Z$/.test(row.date) && /T\d\d:\d\d.*(?:Z|[+-]\d\d:\d\d)$/.test(row.date))
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  if (selected.length < 30) throw new RangeError('Se necesitan 30 resultados con hora de inicio conocida.');
  const ids = new Set(), fixtures = new Set();
  for (const row of history) {
    const id = String(row.id ?? '');
    const key = JSON.stringify([Date.parse(row.date), row.home, row.away]);
    if (!id || ids.has(id) || fixtures.has(key)) throw new Error('Identidad duplicada o ausente. Revisa la liga antes de evaluar.');
    ids.add(id);
    fixtures.add(key);
  }
  const splitTime = Date.parse(selected[Math.floor(selected.length * start)].date);
  const stopTime = end === 1 ? Infinity : Date.parse(selected[Math.floor(selected.length * end)].date);
  const candidates = selected.filter(row => Date.parse(row.date) >= splitTime && Date.parse(row.date) < stopTime);
  if (!candidates.length) throw new RangeError('Sin partidos en este tramo temporal.');
  const rows = [], conditions = new Map();
  for (const match of candidates) {
    const report = buildReport({ matches: history, leagueKey, season, lookback, home: match.home, away: match.away, cutoff: match.date, baselineHalf });
    const past = history.filter(row => String(row.season) === String(season) && footballAvailableTime(row) < Date.parse(match.date));
    const frequencies = [1, 1, 1];
    for (const row of past) frequencies[outcomes.indexOf(result(metricPair(row, 'goals')))]++;
    const model = outcomes.map(side => report.markets.find(market => market.id === 'result-' + side).probability);
    if (model.every(Number.isFinite)) rows.push({
      model: model.map(p => p / 100), reference: frequencies.map(n => n / (past.length + 3)),
      actual: outcomes.indexOf(result(metricPair(match, 'goals'))),
    });
    for (const market of report.markets) {
      if (condition && market.id !== condition) continue;
      if (!conditions.has(market.id)) conditions.set(market.id, { label: market.label, model: [], reference: [], unavailable: 0, missing: 0, settlements: {} });
      const entry = conditions.get(market.id);
      const actual = settleFootball(match, market);
      if (actual === null) { entry.missing++; continue; }
      if (!Number.isFinite(market.probability)) { entry.unavailable++; continue; }
      // Asian markets display full-win probability. Score the five-way
      // distribution separately so refunds and partial results stay visible.
      const asian = market.handicapKind === 'asian';
      const previous = past.map(row => settleFootball(row, market)).filter(value => value !== null);
      const hits = previous.filter(value => value === (asian ? 'fullWin' : 1)).length;
      entry.model.push({ probability: market.probability / 100, outcome: asian ? Number(actual === 'fullWin') : actual });
      entry.reference.push({ probability: (hits + 1) / (previous.length + (asian ? 5 : 2)), outcome: entry.model.at(-1).outcome });
      if (asian) {
        entry.settlements[actual] = (entry.settlements[actual] || 0) + 1;
        const keys = Object.keys(SETTLEMENTS);
        (entry.distributions ||= []).push({
          model: keys.map(key => market.settlement[key] / 100),
          reference: keys.map(key => (previous.filter(value => value === key).length + 1) / (previous.length + keys.length)),
          actual: keys.indexOf(actual),
        });
      }
    }
  }
  const byCondition = Object.fromEntries([...conditions].map(([id, entry]) => [id, {
    label: entry.label, missing: entry.missing, unavailable: entry.unavailable, model: evaluate(entry.model), reference: evaluate(entry.reference),
    ...(entry.distributions && { settlements: entry.settlements, distribution: {
      model: scoreResults(entry.distributions, 'model'), reference: scoreResults(entry.distributions, 'reference'),
    } }),
  }]));
  return { leagueKey, season, lookback, eligible: selected.length, candidates: candidates.length,
    first: candidates[0].date, last: candidates.at(-1).date, excluded: candidates.length - rows.length,
    result: { model: scoreResults(rows, 'model'), reference: scoreResults(rows, 'reference') }, byCondition };
}
