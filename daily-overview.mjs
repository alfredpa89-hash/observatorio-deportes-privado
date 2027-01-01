import { SportsError } from './sports.mjs';
import { localDay, regularNba } from './basketball-data.mjs';
import { buildBasketballScenarios } from './basketball-scenarios.mjs';
import { buildReport, footballAvailableTime, isFinished, metricPair, footballCountMarkets } from './model.mjs';
import { combineFootballHistory } from './football-history.mjs';
import { forecastPlayer, availableTime } from './basketball-model.mjs';
import { PLAYER_LINES } from './basketball-daily.mjs';
import { basketballEvidence, basketballTeamEvidence } from './public/basketball-evidence.js';

const finite = Number.isFinite;
const NAMES = { nba: 'NBA', euroleague: 'Euroliga', endesa: 'Liga Endesa' };
const fresh = (row, cutoff) => Date.parse(row.date) < cutoff && (!row.availableAfter || Date.parse(row.availableAfter) < cutoff);
const publicMarket = row => ({ id: row.id, label: row.label, group: row.group, probability: row.probability,
  ...(row.handicapKind && { settlement: row.settlement, handicapKind: row.handicapKind, period: row.period, side: row.side, line: row.line }), calibrated: row.calibrated === true,
  reference: row.reference, calibrationN: row.calibrationN || 0, observed: row.observed || null, spec: row.spec || null, simulationVersion: row.simulationVersion });
const newest = rows => rows.map(row => row.date).filter(Boolean).sort().at(-1) || null;
const fieldFor = new Map(footballCountMarkets().map(row => [row.group, row.metric]));
function footballEvidence(report, market) {
  const metric = fieldFor.get(market.group) || (market.group?.endsWith('-1t') ? 'halfTimeGoals' : 'goals');
  const valid = row => metricPair(row, metric).every(finite);
  const samples = ['home', 'away'].map(side => ({ side, ...basketballEvidence({ ...report.meta,
    history: report.history[side], validHistory: report.history[side].filter(valid) }) }));
  const weakest = [...samples].sort((a, b) => b.level - a.level)[0];
  return { ...weakest, samples, n: Math.min(...samples.map(row => row.n)), reasons: [...new Set(samples.flatMap(row => row.reasons))] };
}

// Read-only previews: no provider calls, no forecasts written after a start,
// and no changes to parameters, sealed inputs or calibration.
function playerPreviews(data, fixture, scope, cutoff) {
  const { key: league, season, lookback } = scope;
  const lines = PLAYER_LINES[league];
  if (!lines) return [];
  const teams = [fixture.home, fixture.away], time = Date.parse(cutoff);
  const candidates = new Map();
  const finished = new Map(data.games.filter(game => game.league === league && game.finished && !game.integrityWarning && availableTime(game) < time)
    .map(game => [String(game.id), game]));
  for (const row of data.players) {
    if (row.league !== league || row.season > season || !row.playerKey || !finite(row.minutes) || row.minutes <= 0 || row.referenceOnly ||
        row.preseason || availableTime(row) >= time || row.fetchedAt && Date.parse(row.fetchedAt) > time) continue;
    const game = finished.get(String(row.matchId ?? row.eventId));
    if (!game || game.season !== row.season || Date.parse(game.date) !== Date.parse(row.date) ||
        ![game.home, game.away].includes(row.team) || row.opponent && row.opponent !== (row.team === game.home ? game.away : game.home)) continue;
    if (!candidates.has(row.playerKey)) candidates.set(row.playerKey, new Map());
    candidates.get(row.playerKey).set(game.id, row);
  }
  const rows = [];
  for (const [playerKey, events] of candidates) {
    const history = [...events.values()].sort((a, b) => b.date.localeCompare(a.date));
    const { name, team } = history[0];
    if (!teams.includes(team) || history[0].season !== season || time - Date.parse(history[0].date) > 45 * 86400000) continue;
    const latest = (data.availability || []).filter(item => item.league === league && item.playerKey === playerKey && item.team === team &&
      (!item.season || item.season === season) && (!item.fixtureId || item.fixtureId === fixture.id) &&
      Date.parse(item.recordedAt) <= time && Date.parse(item.publishedAt) <= time)
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || b.recordedAt.localeCompare(a.recordedAt))[0];
    const status = latest && Date.parse(latest.expiresAt) > time ? latest.status : 'unknown';
    if (status === 'out' || status === 'minutes_limit' && !(latest.minutesLimit > 0)) continue;
    const records = history.filter(item => item.team === team).slice(0, lookback).map(row => ({ ...row, name }));
    if (records.length < 5) continue;
    const markets = [];
    for (const [metric, line] of Object.entries(lines)) {
      const options = { records, player: name, team, league, season, cutoff, lookback, metric, line,
        status: ['questionable', 'active'].includes(status) ? status : 'unknown' };
      let projection;
      try {
        projection = forecastPlayer(options);
      } catch (error) {
        if (error.message !== 'Minutos proyectados no validos.') throw error;
        continue;
      }
      if (status === 'minutes_limit' && latest.minutesLimit < 1) continue;
      if (status === 'minutes_limit' && latest.minutesLimit < projection.projectedMinutes) {
        projection = forecastPlayer({ ...options, projectedMinutes: latest.minutesLimit });
      }
      if (projection.over === null) continue;
      const validHistory = projection.history.filter(item => finite(item.values?.[metric]));
      const evidence = basketballEvidence({ ...scope, kind: 'player', availability: status, history: projection.history, validHistory });
      const hits = validHistory.filter(item => item.values[metric] > line).length;
      for (const direction of ['over', 'under']) {
        markets.push({ id: `player-${metric}-${direction}-${line}`, group: 'player-' + metric,
          label: `${name} · ${direction === 'over' ? 'Más' : 'Menos'} de ${line} ${metric}`,
          probability: projection[direction], evidence, projectedMinutes: projection.projectedMinutes, expected: projection.expected,
          observed: { player: { hits: direction === 'over' ? hits : validHistory.length - hits, n: validHistory.length } },
          spec: { type: 'player', period: 'ft', team, playerKey, player: name, line, metric, direction } });
      }
    }
    if (markets.length) rows.push({ id: `${league}:${fixture.id}:${playerKey}`, mode: 'preview', version: 'player-minutes-v2',
      scope: { ...scope, kind: 'player', team, playerKey, fixtureId: fixture.id }, cutoff, fixture, markets,
      sources: [...new Set(records.map(row => row.source).filter(Boolean))],
      availability: { status, note: `Condicionado a jugar · ${status === 'unknown' ? 'disponibilidad sin confirmar' : status === 'minutes_limit' ? 'límite de minutos comunicado' : status === 'active' ? 'disponible según el último parte' : 'en duda'}.` } });
  }
  return rows;
}

function compareWindow(select, lookback, markets, evidence) {
  const market = markets.find(select);
  if (!finite(market?.probability)) return [];
  const sample = evidence(market);
  if (sample.level >= 3 || sample.n < Math.min(lookback, 20)) return [];
  return [{ id: market.id, lookback, probability: market.probability }];
}

export function createDailyOverview({ getStore, basketballResearch, basketballDaily, tennisLab, football, now = () => new Date() }) {
  let cached;
  function state(body = {}, record = false, sources = {}) {
    const store = getStore(), cutoff = now().toISOString(), time = Date.parse(cutoff), today = localDay(cutoff);
    const tomorrow = new Date(Date.parse(`${today}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);
    const day = body.day || today, sport = body.sport || 'basketball';
    if ((!body.fixture && ![today, tomorrow].includes(day)) || !['all', 'basketball', 'football', 'tennis'].includes(sport))
      throw new SportsError(400, 'Selecciona hoy o manana, en Guayaquil, y un deporte disponible.');
    const target = body.fixture;
    const cacheKey = `${day}:${sport}:${body.period || 'ft'}:${body.line || ''}:${record}`;
    if (!target && cached?.store === store && cached.key === cacheKey && time - cached.at < 30000) return cached.value;
    const rows = [], coverage = [], issues = [];
    const upcoming = row => (!target || String(row.id) === String(target)) && !row.integrityWarning && !/T04:59:59\.999Z$/.test(row.date) && Number.isFinite(Date.parse(row.date)) && localDay(row.date) === day && Date.parse(row.date) >= time + 5 * 60000 &&
      row.timeKnown !== false && (!row.fetchedAt || Date.parse(row.fetchedAt) <= time) && !row.finished && !row.preseason && !row.referenceOnly &&
      (!row.status || ['NS', 'Scheduled', 'STATUS_SCHEDULED'].includes(row.status));
    const add = (fixture, report, markets, support, scope, compare) => {
      const usable = markets.filter(row => finite(row.probability));
      const contextScope = { ...scope, fixtureId: fixture.id, ...(scope.sport === 'tennis'
        ? { playerKeys: [fixture.player1Key, fixture.player2Key] } : { names: [fixture.home, fixture.away] }) };
      const evidenceCache = new Map();
      const supported = usable.map(market => {
        const key = market.group;
        if (!evidenceCache.has(key)) evidenceCache.set(key, support(market));
        return { ...publicMarket(market), evidence: evidenceCache.get(key) };
      });
      rows.push({ id: `${scope.sport}:${scope.key}:${fixture.id}`, fixture, scope: contextScope, markets: supported, ...(record && compare && { compare }),
        expectedTotal: report.meta?.expectedTotalPoints ?? null, periods: report.meta?.periods, version: report.meta?.version || 'tennis-research-v1',
        mode: 'preview', cutoff,
        sources: [...new Set([...(report.history?.home || report.a?.history || []), ...(report.history?.away || report.b?.history || [])].map(row => row.source).filter(Boolean))] });
    };
    if ((sport === 'all' || sport === 'basketball') && (!record || store.dataControl?.automatic?.basketball !== false)) {
      const data = sources.basketball ??= basketballResearch.dailyData?.() || basketballResearch.prematchData();
      for (const [league, name] of Object.entries(NAMES)) {
        if (target && body.league !== league) continue;
        const history = data.games.filter(row => row.league === league && row.finished && fresh(row, time));
        const fixtures = data.games.filter(row => row.league === league && upcoming(row) &&
          !/pre.?season|friendly/i.test(row.phase || '') && (league !== 'nba' || regularNba(row.date, row.season, row.phase || '')));
        coverage.push({ sport: 'basketball', key: league, name, fixtures: fixtures.length, latest: newest(history),
          note: league === 'endesa' ? 'Datos descriptivos disponibles; modelo independiente pendiente.' : !fixtures.length ? 'Sin calendario admisible guardado para este dia; no equivale a que no haya partidos.' : 'Vista calculada con datos guardados; bajas no ajustadas.' });
        if (league === 'endesa') continue;
        for (const fixture of record ? fixtures : fixtures.slice(0, 16)) {
          try {
            const options = { matches: data.games, league, season: fixture.season, home: fixture.home, away: fixture.away,
              date: fixture.date, cutoff, lookback: 20, neutralSite: fixture.neutralSite };
            const report = buildBasketballScenarios(options, body);
            const candidate = league === 'nba' ? ['spread-home', 15] : ['ht-total-over', 10];
            add({ ...fixture, competition: name }, report, report.markets,
              market => basketballTeamEvidence(report.history, market.spec, report.meta),
              { sport: 'basketball', key: league, season: fixture.season, home: fixture.home, away: fixture.away, kind: 'team', lookback: 20, cutoff },
              () => {
                const alternate = buildBasketballScenarios({ ...options, lookback: candidate[1] }, body);
                return compareWindow(market => market.id === candidate[0], candidate[1], alternate.markets,
                  market => basketballTeamEvidence(alternate.history, market.spec, alternate.meta));
              });
            rows.push(...playerPreviews(data, rows.at(-1).fixture, rows.at(-1).scope, cutoff));
          } catch (error) { issues.push(`${name}: ${error.message}`); }
        }
      }
      const saved = record || target && (day < today || Date.parse(day) - Date.parse(today) > 7 * 86400000)
        ? { rows: [] } : basketballDaily?.state({ day, kind: 'player' }) || { rows: [] };
      for (const item of saved.rows.filter(item => !target || item.league === body.league && String(item.fixture.id) === String(target))) rows.push({ id: item.id, fixture: { ...item.fixture, competition: item.competition }, mode: 'sealed', cutoff: item.createdAt, createdAt: item.createdAt, version: item.modelVersion,
        scope: { sport: 'basketball', key: item.league, season: item.fixture.season, team: item.spec.team, playerKey: item.spec.playerKey, fixtureId: item.fixture.id, kind: 'player', lookback: item.lookback, cutoff },
        sources: item.sources, markets: [{ ...item, group: `player-${item.spec.metric}`, evidence: item.evidence }], availability: item.availability });
    }
    if ((sport === 'all' || sport === 'football') && (!record || store.dataControl?.automatic?.football !== false)) {
      const view = sources.football ??= football?.() || combineFootballHistory(store, cutoff);
      for (const league of Object.values(view.leagues)) {
        if (target && body.league !== league.key) continue;
        const fixtures = Object.values(league.fixturesBySeason || {}).flat().filter(upcoming);
        const history = view.matches.filter(row => row.leagueKey === league.key && isFinished(row) && footballAvailableTime(row) < time);
        coverage.push({ sport: 'football', key: league.key, name: league.name, fixtures: fixtures.length, latest: newest(history),
          note: fixtures.length ? 'Solo datos guardados; cada condicion conserva sus faltantes.' : 'Sin calendario admisible guardado para este dia.' });
        for (const fixture of record ? fixtures : fixtures.slice(0, 8)) {
          if (!record && rows.filter(row => row.scope.sport === 'football').length >= 24) { issues.push('Futbol: se muestran hasta 24 encuentros por lectura.'); break; }
          const options = { matches: history, leagueKey: league.key, leagueName: league.name, season: fixture.season,
            home: fixture.home, away: fixture.away, cutoff, lookback: 20 };
          const report = buildReport(options);
          add({ ...fixture, competition: league.name }, report, report.markets, market => footballEvidence(report, market),
            { sport: 'football', key: league.key, season: fixture.season, home: fixture.home, away: fixture.away, kind: 'team', lookback: 20, cutoff },
            league.name === 'Liga Profesional Argentina' ? () => [10, 30].flatMap(lookback => {
              const id = lookback === 10 ? 'goals-over-1.5' : 'result-away';
              const alternate = buildReport({ ...options, lookback });
              return compareWindow(market => market.id === id, lookback, alternate.markets, market => footballEvidence(alternate, market));
            }) : null);
        }
      }
    }
    if ((sport === 'all' || sport === 'tennis') && (!record || store.dataControl?.automatic?.tennis !== false)) {
      const fixtures = (store.tennisLab?.fixtures || []).filter(row => upcoming(row) && row.sourceUrl && Date.parse(row.registeredAt) <= time);
      const results = Object.values(store.sports?.tennis?.datasets || {}).flatMap(row => row.matches || []).filter(row => fresh(row, time));
      coverage.push({ sport: 'tennis', key: 'atp', name: 'Tenis ATP', fixtures: fixtures.length, latest: newest(results), note: 'Requiere cruces con hora y fuente registradas. Las fechas historicas pueden ser aproximadas por semana.' });
      for (const fixture of record ? fixtures : fixtures.slice(0, 16)) {
        try {
          const out = [fixture.player1Key, fixture.player2Key].some(key => {
            const latest = (store.tennisLab?.reports || []).filter(row => row.playerKey === key && Date.parse(row.publishedAt) <= time && Date.parse(row.recordedAt) <= time)
              .sort((a, b) => a.publishedAt.localeCompare(b.publishedAt) || a.recordedAt.localeCompare(b.recordedAt)).at(-1);
            return latest?.status === 'out' && Date.parse(latest.expiresAt) > time;
          });
          if (out) { issues.push(`${fixture.player1}–${fixture.player2}: baja reportada; sin estimacion.`); continue; }
          const options = { ...fixture, fixtureCategory: fixture.category, category: 'all', tournament: '', lookback: 20, cutoff };
          const report = tennisLab.comparison(options);
          const markets = [...report.estimates];
          for (const row of report.setScores.rows) {
            const side = Number(row.playerKey === fixture.player2Key);
            const score = (side ? [row.setsLost, row.setsWon] : [row.setsWon, row.setsLost]).join('-');
            markets.push({ ...row, group: 'marcador-sets', spec: { score },
              observed: side ? { home: row.historical.opponent, away: row.historical.winner }
                : { home: row.historical.winner, away: row.historical.opponent } });
          }
          for (const row of report.handicaps) {
            const side = Number(row.playerKey === fixture.player2Key);
            markets.push({ ...row, group: 'handicap-juegos', probability: row.simulated,
              simulationVersion: report.simulation.version, spec: { kind: 'games-handicap', side, line: row.line }, observed: { [side ? 'away' : 'home']: { hits: row.hits, n: row.n } } });
          }
          for (const row of report.scenarios.filter(item => item.group === 'handicap' && item.label.endsWith(' sets'))) {
            markets.push({ ...row, id: `sets-handicap-${row.side}-${row.line}`, group: 'handicap-sets', probability: row.simulated,
              simulationVersion: report.simulation.version, spec: { kind: 'sets-handicap', side: row.side, line: row.line }, observed: { [row.side ? 'away' : 'home']: { hits: row.hits, n: row.n } } });
          }
          add({ ...fixture, home: fixture.player1, away: fixture.player2, competition: fixture.tournament }, report, markets, market => {
            const samples = [report.a, report.b].map((player, index) => {
              const validHistory = player.history.filter(row => {
                if (market.group === 'juegos') return finite(row.totalGames);
                if (market.group === 'sets') return finite(row.totalSets);
                if (market.group === 'marcador-sets') return finite(row.values.setsWon);
                if (market.spec?.kind) return [row.stats?.player1, row.stats?.player2].every(stats =>
                  stats?.servePoints > 0 && [stats.firstWon, stats.secondWon, stats.firstIn].every(finite));
                return true;
              });
              return { side: index ? 'away' : 'home', ...basketballEvidence({ history: player.history, validHistory, cutoff, season: fixture.season, lookback: 20, kind: 'player' }) };
            });
            const weakest = [...samples].sort((a, b) => b.level - a.level)[0];
            return { ...weakest, samples, n: Math.min(...samples.map(item => item.n)),
              reasons: [...new Set([...samples.flatMap(item => item.reasons), 'Fechas históricas por semana del torneo cuando falta el día exacto.'])] };
          },
            { sport: 'tennis', key: 'atp', season: fixture.season, player1Key: fixture.player1Key, player2Key: fixture.player2Key, kind: 'player', lookback: 20, cutoff },
            fixture.bestOf === 3 ? () => {
              const alternate = tennisLab.comparison({ ...options, lookback: 5 });
              const first = [fixture.player1Key, fixture.player2Key].sort()[0];
              const row = alternate.setScores.rows.find(item => item.playerKey === first && item.setsLost === 1);
              if (!finite(row?.probability) || [alternate.a, alternate.b].some(player =>
                player.history.filter(item => finite(item.values.setsWon)).length < 5)) return [];
              return [{ id: row.id, lookback: 5, probability: row.probability }];
            } : null);
        } catch (error) { issues.push(`${fixture.tournament}: ${error.message}`); }
      }
    }
    const value = { day, today, tomorrow, sport, generatedAt: cutoff, timeZone: 'America/Guayaquil', rows, coverage, issues: [...new Set(issues)],
      notice: 'Vista exploratoria, no pronosticos nuevos sellados. No consulta proveedores ni modifica modelos. Mayor porcentaje no garantiza acierto. Lineas internas, no cuotas actuales. Disponibilidad y minutos por verificar.' };
    if (!record && !target) cached = { store, key: cacheKey, at: time, value };
    return value;
  }
  return { state, forFixture: (fixture, sport, league, sources, selection = {}) =>
    state({ day: localDay(fixture.date), fixture: fixture.id, sport, league, ...selection }, false, sources),
    forRegister: (day, sources) => state({ sport: 'all', day }, true, sources), invalidate: () => { cached = null; } };
}
