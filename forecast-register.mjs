import { createHash } from 'node:crypto';
import { evaluate } from './probability-evaluation.mjs';
import { settleFootball } from './football-backtest.mjs';
import { footballAvailableTime, isFinished } from './model.mjs';
import { availableTime, marketOutcome } from './basketball-model.mjs';
import { resultResolver } from './basketball-evaluation.mjs';
import { tennisAvailableTime } from './tennis.mjs';
import { tennisSettlement } from './tennis-simulation.mjs';
import { playerKey } from './tennis-stats.mjs';
import { localDay } from './basketball-data.mjs';
import { SETTLEMENTS } from './public/football-handicap.js';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const key = (scope, fixture) => JSON.stringify([scope.sport, scope.key, scope.season, fixture.date,
  scope.sport === 'tennis' ? [scope.player1Key, scope.player2Key].sort() : [fixture.home, fixture.away],
  scope.playerKey || null]);
const unique = rows => rows.length === 1 ? rows[0] : null;
const participantKey = (entry, market) => {
  if (entry.sport !== 'tennis') return market.id;
  const first = entry.fixture.player1Key < entry.fixture.player2Key;
  const side = first ? market.spec?.side : 1 - market.spec?.side;
  if (market.spec?.kind) return `${market.spec.kind === 'games-handicap' ? 'Juegos' : 'Sets'} · Jugador ${side ? 'B' : 'A'} · ${market.spec.line}`;
  if (market.spec?.score) return 'Marcador A–B · ' + (first ? market.spec.score : market.spec.score.split('-').reverse().join('-'));
  if (market.id.startsWith('player')) return 'Ganador · jugador ' + (first === (market.id === 'player2-win') ? 'B' : 'A');
  return market.id;
};

function snapshot(row, createdAt) {
  const { scope, fixture } = row;
  const markets = row.markets.filter(market => market.evidence?.level < 3 && Number.isFinite(market.probability) &&
    market.probability >= 0 && market.probability <= 100 && market.evidence.n >= 5).map(market => ({
    id: market.id, label: market.label, group: market.group, probability: market.probability,
    observed: market.observed, spec: market.spec,
    ...(market.alternative && { alternative: market.alternative }),
    ...(market.simulationVersion && { simulationVersion: market.simulationVersion }),
    samples: (market.evidence.samples || [market.evidence])
      .map(({ n, latest, missing, sample }) => ({ n, latest, missing, sample })),
    ...(market.handicapKind && { handicapKind: market.handicapKind, line: market.line, side: market.side,
      period: market.period, settlement: market.settlement }),
    ...(market.projectedMinutes != null && { projectedMinutes: market.projectedMinutes, expected: market.expected })
  }));
  if (!markets.length || fixture.timeKnown === false || !fixture.id || !scope.season || !row.version ||
      !Number.isFinite(Date.parse(fixture.date)) || Date.parse(fixture.date) - Date.parse(createdAt) < 300000) return null;
  if (row.compare) {
    try {
      for (const { id, lookback, probability } of row.compare()) {
        const market = markets.find(item => item.id === id);
        if (market && probability >= 0 && probability <= 100 && Number.isFinite(probability)) {
          market.alternative = { lookback, probability };
        }
      }
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      // A short or incomplete alternative history must not prevent the primary seal.
    }
  }
  const record = { key: key(scope, fixture), createdAt, cutoff: row.cutoff, version: row.version,
    sport: scope.sport, league: scope.key, lookback: scope.lookback, sources: row.sources,
    fixture: { id: fixture.id, home: fixture.home, away: fixture.away, date: fixture.date,
      season: scope.season, competition: fixture.competition, tournament: fixture.tournament,
      surface: fixture.surface, bestOf: fixture.bestOf, player1Key: scope.player1Key, player2Key: scope.player2Key },
    availability: row.availability, markets };
  return { ...record, integrity: hash(record) };
}

function valid({ integrity, ...record }) {
  return Boolean(record.fixture && Array.isArray(record.markets)) && integrity === hash(record) && Date.parse(record.cutoff) <= Date.parse(record.createdAt) &&
    Date.parse(record.createdAt) <= Date.parse(record.fixture.date) - 300000;
}

function tennisResult(fixture, matches, now) {
  return unique(matches.filter(game => game.datePrecision === 'match-date' && game.tournament === fixture.tournament &&
    game.bestOf === fixture.bestOf && game.surface === fixture.surface && localDay(game.date) === localDay(fixture.date) &&
    (!game.timeKnown || Date.parse(game.date) === Date.parse(fixture.date)) &&
    [fixture.player1Key, fixture.player2Key].every(key => [playerKey(game, 'player1'), playerKey(game, 'player2')].includes(key)) &&
    tennisAvailableTime(game) < now));
}

function conditionId(entry, market) {
  const { sport, league, version, fixture } = entry;
  const context = sport === 'tennis' ? [fixture.surface, fixture.bestOf] : [];
  const id = market.spec?.type === 'player' ? [market.spec.metric, market.spec.direction, market.spec.line] :
    sport === 'basketball' ? [market.spec?.type, market.spec?.period, market.spec?.side, market.spec?.direction, market.spec?.line] :
      participantKey(entry, market);
  return JSON.stringify([sport, league, fixture.season, version, entry.lookback, context, id, market.simulationVersion || null]);
}

export function createForecastRegister({ getStore, persist, overview, football, basketball, now = () => new Date() }) {
  let saving = null, checkedAt = 0, previousStore = null;
  const saved = () => getStore().forecastRegister?.entries || [];

  async function capture({ force = false } = {}) {
    if (saving) return saving;
    if (!force && previousStore === getStore() && checkedAt && now().getTime() - checkedAt < 15 * 60000) return { cached: true };
    const store = getStore(), entries = saved(), keys = new Set(entries.map(row => row.key));
    const added = [], issues = [];
    const sources = {};
    const first = overview.forRegister(undefined, sources);
    for (const day of [first, overview.forRegister(first.tomorrow, sources)]) {
      issues.push(...day.issues);
      for (const row of day.rows) {
        if (row.mode !== 'preview' || store.dataControl?.automatic?.[row.scope.sport] === false ||
            keys.has(key(row.scope, row.fixture))) continue;
        const entry = snapshot(row, now().toISOString());
        if (entry && Date.parse(entry.fixture.date) - now().getTime() < 300000) continue;
        if (!entry) continue;
        keys.add(entry.key);
        added.push(entry);
      }
    }
    if (added.length) {
      store.forecastRegister = { schema: 1, entries: [...entries, ...added] };
      saving = persist().catch(error => {
        if (store.forecastRegister?.entries.length === entries.length + added.length) store.forecastRegister.entries = entries;
        throw error;
      }).finally(() => { saving = null; });
      await saving;
    }
    previousStore = store;
    checkedAt = now().getTime();
    return { registered: added.length, issues };
  }

  function collect(sources = {}) {
    const entries = saved(), groups = new Map(), results = [];
    const records = [];
    const counts = { registered: entries.length, invalid: 0, pending: 0, resolved: 0, excluded: 0 };
    const time = now().getTime();
    const games = entries.some(row => row.sport === 'basketball') ? sources.basketball || basketball() : { games: [], players: [] };
    const resolve = resultResolver(games.games);
    const players = new Map();
    for (const log of games.players) {
      const id = String(log.matchId ?? log.eventId);
      if (!players.has(id)) players.set(id, []);
      players.get(id).push(log);
    }
    const matches = entries.some(row => row.sport === 'football') ? (sources.football || football()).matches : [];
    const tennis = entries.some(row => row.sport === 'tennis')
      ? Object.values(getStore().sports?.tennis?.datasets || {}).flatMap(dataset => dataset.matches || []) : [];
    for (const entry of entries) {
      if (!entry || !valid(entry)) { counts.invalid++; continue; }
      const { fixture, league, sport } = entry;
      let game;
      if (sport === 'basketball') {
        const resolution = resolve(entry);
        if (['rescheduled', 'ambiguous'].includes(resolution.status)) { counts.excluded++; continue; }
        if (resolution.game && availableTime(resolution.game) < time && !resolution.game.integrityWarning) game = resolution.game;
      } else if (sport === 'football') {
        const candidates = matches.filter(row => row.leagueKey === league && String(row.season) === String(fixture.season) &&
          row.home === fixture.home && row.away === fixture.away && isFinished(row) && footballAvailableTime(row) < time);
        const exact = candidates.filter(row => Date.parse(row.date) === Date.parse(fixture.date));
        if (exact.length > 1 || exact.some(row => row.integrityWarning || ['AET', 'PEN'].includes(row.status)) ||
            candidates.some(row => row.id === fixture.id && Date.parse(row.date) !== Date.parse(fixture.date))) {
          counts.excluded++;
          continue;
        }
        game = unique(exact);
      } else {
        game = tennisResult(fixture, tennis, time);
        if (game?.retired || game?.completed === false) { counts.excluded++; continue; }
      }
      results.push({ sport, league, date: fixture.date, createdAt: entry.createdAt, cutoff: entry.cutoff,
        title: fixture.home + ' – ' + fixture.away, version: entry.version, markets: entry.markets.length,
        player: entry.markets[0].spec?.player, sources: entry.sources,
        status: game ? 'resuelto' : 'pendiente' });
      const record = { entry, game, outcomes: new Map() };
      records.push(record);
      if (!game) { counts.pending++; continue; }
      const availableAt = Math.max(Date.parse(game.fetchedAt) || 0,
        sport === 'football' ? footballAvailableTime(game) : sport === 'tennis' ? tennisAvailableTime(game) : availableTime(game));
      counts.resolved++;
      for (const market of entry.markets) {
        const id = conditionId(entry, market);
        const label = market.spec?.type === 'player' ? [market.spec.metric, market.spec.direction, market.spec.line].join(' ')
          : sport === 'tennis' ? participantKey(entry, market)
          : sport === 'football' && (market.handicapKind || market.id.startsWith('result-')) ? market.id : market.label;
        if (!groups.has(id)) groups.set(id, { sport, league, season: fixture.season, version: entry.version, label,
          surface: fixture.surface, bestOf: fixture.bestOf, rows: [], settlements: {} });
        const group = groups.get(id);
        let outcome = sport === 'football' ? settleFootball(game, market) : sport === 'basketball'
          ? marketOutcome(market, game, players.get(String(game.id))) : tennisSettlement(game, fixture.player1Key, { ...market, ...market.spec });
        record.outcomes.set(market, outcome);
        if (market.handicapKind === 'asian' && outcome !== null) {
          const name = SETTLEMENTS[outcome];
          group.settlements[name] = (group.settlements[name] || 0) + 1;
          outcome = Number(outcome === 'fullWin');
        }
        const player = market.spec?.type === 'player' && players.get(String(game.id))?.find(row =>
          row.playerKey === market.spec.playerKey && row.team === market.spec.team && row.date === game.date);
        const observedAt = Math.max(availableAt, Date.parse(player?.fetchedAt) || 0);
        group.rows.push({ probability: market.probability / 100, outcome, availableAt: observedAt, alternative: market.alternative });
      }
    }
    return { counts, results, groups, records };
  }

  function evaluation() {
    const { counts, results, groups } = collect();
    const byCondition = [...groups.values()].map(({ rows, ...meta }) => {
      const paired = rows.filter(row => [0, 1].includes(row.outcome) && Number.isFinite(row.alternative?.probability));
      const comparisons = [];
      for (const lookback of new Set(paired.map(row => row.alternative.lookback))) {
        const cohort = paired.filter(row => row.alternative.lookback === lookback);
        const primary = evaluate(cohort);
        const alternative = evaluate(cohort.map(row => ({ ...row, probability: row.alternative.probability / 100 })));
        comparisons.push({ lookback, primary, alternative });
      }
      return { ...meta, ...evaluate(rows), comparisons };
    });
    return { ...counts, recent: results.slice(-30).reverse(), byCondition };
  }

  function inspect(sources) {
    const { records, groups } = collect(sources);
    const cache = new Map();
    function reliability(entry, market) {
      const id = conditionId(entry, market);
      const index = Math.min(9, Math.floor(market.probability / 10));
      const cacheKey = JSON.stringify([id, index, entry.cutoff]);
      if (!cache.has(cacheKey)) {
        const prior = (groups.get(id)?.rows || []).filter(row => row.availableAt < Date.parse(entry.cutoff));
        const { bins } = evaluate(prior);
        const bin = bins[index];
        cache.set(cacheKey, { ...bin, hits: Math.round(bin.observed * bin.n / 100), limited: bin.n < 100 });
      }
      return cache.get(cacheKey);
    }
    function history(record) {
      const { entry, game, outcomes } = record;
      return { ...entry, result: !game ? null : entry.sport === 'tennis' ? game.score :
        entry.sport === 'football' ? game.homeGoals + '–' + game.awayGoals : game.homePoints + '–' + game.awayPoints,
        markets: entry.markets.map(market => ({
        ...market, outcome: outcomes.get(market) ?? null, reliability: reliability(entry, market)
      })), resolved: Boolean(game) };
    }
    function decorate(row) {
      const entry = { sport: row.scope.sport, league: row.scope.key, version: row.version,
        lookback: row.scope.lookback, fixture: row.fixture, cutoff: row.cutoff };
      const saved = records.find(({ entry: item }) => item.sport === entry.sport && item.league === entry.league &&
        item.fixture.date === row.fixture.date && item.fixture.home === row.fixture.home && item.fixture.away === row.fixture.away &&
        item.fixture.season === row.fixture.season && item.markets[0].spec?.playerKey === row.scope.playerKey);
      return { ...row, markets: row.markets.map(market => {
        const original = saved?.entry.markets.find(item => item.id === market.id && item.probability === market.probability);
        return { ...market, reliability: row.mode === 'preview' ? reliability(entry, market) :
          original ? reliability(saved.entry, original) : null };
      }) };
    }
    return { records, history, decorate };
  }
  function decorateOverview(value) {
    const { decorate } = inspect();
    return { ...value, rows: value.rows.map(decorate) };
  }
  return { capture, evaluation, inspect, decorateOverview };
}
