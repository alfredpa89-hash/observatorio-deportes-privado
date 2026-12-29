import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { footballBacktest } from './football-backtest.mjs';
import { historicalEvaluation } from './basketball-evaluation.mjs';
import { createTennisLab } from './tennis-lab.mjs';
import { TENNIS_WINDOWS } from './tennis-stats.mjs';
import { SportsError } from './sports.mjs';

export function evaluationCatalog(football, games, tennis) {
  const competitions = [];
  const seasonsByLeague = new Map();
  for (const row of football.matches) {
    if (!row.season) continue;
    if (!seasonsByLeague.has(row.leagueKey)) seasonsByLeague.set(row.leagueKey, new Set());
    seasonsByLeague.get(row.leagueKey).add(String(row.season));
  }
  for (const league of Object.values(football.leagues)) {
    const seasons = [...(seasonsByLeague.get(league.key) || [])].sort().reverse();
    if (seasons.length) competitions.push({ sport: 'football', key: league.key, name: league.name, seasons });
  }
  for (const [key, name] of [['nba', 'NBA'], ['euroleague', 'Euroliga']]) {
    const seasons = [...new Set(games.filter(row => row.league === key && row.finished && row.season)
      .map(row => row.season))].sort().reverse();
    if (seasons.length) competitions.push({ sport: 'basketball', key, name, seasons });
  }
  const seasons = Object.keys(tennis || {}).sort().reverse();
  if (seasons.length) competitions.push({ sport: 'tennis', key: 'atp', name: 'Tenis ATP', seasons });
  return competitions;
}

const block = earlier => earlier ? { start: .4, end: .7 } : { start: .7, end: 1 };
const score = (id, label, model, reference = null, missing = 0, unavailable = 0) => ({
  id, label, n: model.n, brier: model.brier, logLoss: model.logLoss,
  accuracy: id === '1x2' ? model.accuracy * 100 : model.accuracy, bins: model.bins?.filter(bin => bin.n) || [],
  missing, unavailable, reference: reference?.brier ?? null
});

export async function evaluateWindow({ sport, key, season, lookback, earlier, matches, datasets, bestOf, surface, category }) {
  if (!TENNIS_WINDOWS.includes(lookback)) throw new SportsError(400, 'Selecciona una ventana de 5 a 30 partidos.');
  const options = { season, lookback, ...block(earlier) };
  let report, rows, error = null;
  if (sport === 'football') {
    report = footballBacktest({ ...options, matches, leagueKey: key });
    rows = Object.entries(report.byCondition).map(([id, row]) => ({
      ...score(id, row.label, row.model, row.reference, row.missing, row.unavailable),
      settlements: row.settlements, distribution: row.distribution
    }));
    rows.unshift(score('1x2', 'Resultado 1X2 · tres opciones', report.result.model, report.result.reference, 0, report.excluded));
  } else if (sport === 'basketball') {
    report = historicalEvaluation({ ...options, matches, league: key, allLines: true });
    rows = Object.entries(report.byLine).map(([id, row]) =>
      score(id, row.label, row, id === 'home-win' ? report.baseline : null, row.missing, row.unavailable));
    error = { total: report.mae.ft, reference: report.mae.baseline, quarter: report.mae.q1, half: report.mae.ht };
  } else if (sport === 'tennis') {
    const lab = createTennisLab({ getStore: () => ({ sports: { tennis: { datasets } } }) });
    report = await lab.backtest({ ...options, bestOf, surface, category, earlier, readOnly: true });
    rows = report.byCondition.map(row => score(row.model + '/' + row.id, row.model + ' · ' + row.id, row,
      row.id === 'player1-win' ? { brier: .25 } : null, row.missing, row.unavailable + report.skipped));
    error = { total: report.simulatedGamesMAE, reference: report.pairedGamesMAE, n: report.simulatedGamesN };
  } else throw new SportsError(400, 'Deporte no válido.');
  return { lookback, earlier, first: report.first, last: report.last,
    candidates: report.candidates ?? report.validationCandidates, skipped: report.skippedValidation ?? report.skipped ?? report.excluded,
    rows, error };
}

// The web server runs on a small instance. Only one selected competition
// and one window are copied to a disposable worker at a time.
let active = false;
export async function runWindow(body, football, games, datasets) {
  if (active) throw new SportsError(409, 'Ya se está calculando otra ventana.');
  const { sport, key, season, lookback, earlier, surface, category, bestOf } = body;
  const selected = evaluationCatalog(football, games, datasets).find(item => item.key === key && item.sport === sport);
  if (!selected?.seasons.includes(season) || !TENNIS_WINDOWS.includes(lookback) || typeof earlier !== 'boolean') {
    throw new SportsError(400, 'Selecciona una competición, temporada y ventana disponibles.');
  }
  const inputs = { sport, key, season, lookback, earlier, surface, category, bestOf };
  if (sport === 'tennis') inputs.datasets = Object.fromEntries(Object.entries(datasets).filter(([year]) => year <= season));
  // Field provenance and player archives belong to the main store, not the scoring worker.
  if (sport === 'football') inputs.matches = football.matches.filter(row => row.leagueKey === key)
    .map(({ id, leagueKey, season, date, home, away, homeGoals, awayGoals, halfTime, stats, status, finished, timeKnown, availableAfter, finishedAt }) =>
      ({ id, leagueKey, season, date, home, away, homeGoals, awayGoals, halfTime, stats, status, finished, timeKnown, availableAfter, finishedAt }));
  if (sport === 'basketball') inputs.matches = games.filter(row => row.league === key && row.finished && (!row.season || row.season <= season));
  active = true;
  try {
    return await new Promise((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: inputs, execArgv: [], resourceLimits: { maxOldGenerationSizeMb: 112 } });
      const timer = setTimeout(() => {
        void worker.terminate();
        reject(new SportsError(503, 'El cálculo excedió el tiempo disponible para esta ventana.'));
      }, 75000);
      worker.once('message', message => typeof message.error === 'string' ? reject(new SportsError(400, message.error)) : resolve(message));
      worker.once('error', () => reject(new SportsError(503, 'No se pudo completar esta ventana.')));
      worker.once('exit', () => {
        clearTimeout(timer);
        reject(new SportsError(503, 'El cálculo se interrumpió.'));
      });
    });
  } finally { active = false; }
}

if (!isMainThread && workerData?.lookback && parentPort) {
  try { parentPort.postMessage(await evaluateWindow(workerData)); }
  catch (error) { parentPort.postMessage({ error: error.message }); }
}
