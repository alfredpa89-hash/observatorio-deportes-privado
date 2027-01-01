import test from 'node:test';
import { createInvestigation } from './investigation.mjs';
import assert from 'node:assert/strict';
import { createForecastRegister } from './forecast-register.mjs';
import { createDailyOverview } from './daily-overview.mjs';
import { createTennisLab } from './tennis-lab.mjs';
import { combineFootballHistory } from './football-history.mjs';
import { simulateTennis, tennisSettlement } from './tennis-simulation.mjs';
import { runWindow } from './window-evaluation.mjs';
import { nbaBoxTeamStats } from './nba.mjs';

const season = '2026/2027', date = '2026-12-12T20:00:00.000Z';
const day = i => new Date(Date.parse(date) - (i + 1) * 86400000).toISOString();
const serve = { firstIn: 42, firstWon: 30, secondWon: 9, servePoints: 60 };

function setup() {
  let time = new Date('2026-12-12T12:00:00Z'), writes = 0;
  const now = () => time;
  const league = { key: 'f', name: 'Liga', seasons: [season], fixturesBySeason: { [season]: [
    { id: 'next', home: 'A', away: 'B', date, season, status: 'NS' }
  ] } };
  const matches = Array.from({ length: 40 }, (_, i) => ({ id: String(i), date: day(i), season,
    home: 'A', away: 'B', leagueKey: 'f', homeGoals: 1, awayGoals: 0, halfTime: { homeGoals: 1, awayGoals: 0 } }));
  const tennis = matches.map(row => ({ id: row.id, date: row.date, datePrecision: 'match-date',
    player1: 'A', player2: 'B', player1Id: '1', player2Id: '2', season: '2026', tournament: 'Open',
    category: 'atp-500', surface: 'Hard', bestOf: 3, winner: 1, score: '6-4 6-4', totalGames: 20, totalSets: 2,
    stats: { player1: serve, player2: serve } }));
  const fixture = { ...tennis[0], id: 'tennis', date, registeredAt: day(1), sourceUrl: 'https://example.org',
    timeKnown: true, player1Key: 'atp:1', player2Key: 'atp:2' };
  const store = { leagues: { f: league }, matches, tennisLab: { fixtures: [fixture], reports: [] },
    sports: { tennis: { datasets: { 2026: { matches: tennis } } } } };
  const games = matches.map(row => ({ ...row, league: 'nba', finished: true, homePoints: 110, awayPoints: 100 }));
  games.push({ ...league.fixturesBySeason[season][0], league: 'nba', finished: false });
  const players = games.slice(0, 10).map(game => ({ league: 'nba', date: game.date, season, team: 'A',
    playerKey: 'p', name: 'P', minutes: 25, eventId: game.id, values: { points: 22 } }));
  const data = { games, players, availability: [] }, basketball = () => data;
  const getStore = () => store, football = () => combineFootballHistory(store);
  const overview = createDailyOverview({ getStore, now, basketballResearch: { dailyData: basketball }, tennisLab: createTennisLab({ getStore, now }) });
  const register = createForecastRegister({ getStore, now, football, basketball, overview, persist: async () => { writes++; } });
  const investigate = createInvestigation({ getStore, now, football, basketball, register, overview });
  return { register, investigate, store, data, tennis, football, clock: value => { time = new Date(value); }, writes: () => writes };
}

test('tennis comparison scores the selected season and can use earlier matches as history', async () => {
  const { store, tennis } = setup();
  const datasets = store.sports.tennis.datasets;
  datasets[2025] = { matches: tennis.map(row => ({
    ...row, id: 'previous-' + row.id, season: '2025', date: row.date.replace('2026', '2025')
  })) };
  const lab = createTennisLab({ getStore: () => store });
  const report = await lab.backtest({ season: '2026', readOnly: true, earlier: true, lookback: 30 });
  assert.equal(report.candidates, 12);
  assert.equal(report.split, 16);
  assert.equal(report.skipped, 0);
  const simulation = report.byCondition.filter(row => row.model === 'simulación');
  assert.equal(simulation.find(row => row.id === 'sets-handicap--1.5').n, 12);
  assert.equal(simulation.find(row => row.id === 'sets-handicap--0.5').brier,
    simulation.find(row => row.id === 'player1-win').brier);
});

test('automatic records survive serialization, are unique and settle only verified results', async () => {
  const { register, store, data, tennis, clock, writes } = setup();
  await Promise.all([register.capture(), register.capture()]);
  assert.equal(writes(), 1);
  assert.equal(register.evaluation().pending, 4);
  store.forecastRegister = JSON.parse(JSON.stringify(store.forecastRegister));
  assert.equal((await register.capture({ force: true })).registered, 0);
  clock('2026-12-14T12:00:00Z');
  store.matches.push({ ...store.matches[0], date, id: 'next', homeGoals: 2 });
  Object.assign(data.games.at(-1), { finished: true, homePoints: 100, awayPoints: 95 });
  tennis.push({ ...tennis[0], date, id: 'actual', datePrecision: 'tournament-week' });
  assert.equal(register.evaluation().resolved, 3);
  tennis.at(-1).datePrecision = 'match-date';
  const result = register.evaluation();
  assert.equal(result.invalid, 0);
  assert.equal(result.resolved, 4);
  assert.equal(result.byCondition.find(row => row.label === 'points over 20.5').missing, 1);
  assert.ok(result.byCondition.some(row => row.sport === 'tennis' && row.n === 1));
  assert.equal((await register.capture({ force: true })).registered, 0);
  store.forecastRegister.entries[0].markets[0].probability = -1;
  assert.equal(register.evaluation().invalid, 1);
});

test('late fixtures, disabled sports and reported absences stay out of the register', async () => {
  const { register, store, clock, data } = setup();
  store.dataControl = { automatic: { football: false, tennis: false } };
  data.availability.push({ playerKey: 'p', league: 'nba', team: 'A', status: 'out', publishedAt: day(0), recordedAt: day(0), expiresAt: date });
  assert.equal((await register.capture()).registered, 1);
  assert.equal(store.forecastRegister.entries[0].sport, 'basketball');
  const other = setup();
  other.clock('2026-12-12T19:56:00Z');
  assert.equal((await other.register.capture()).registered, 0);
});

test('simulation is reproducible, respects format and excludes absent service components', () => {
  const { tennis } = setup();
  const input = { history: [tennis, tennis], context: tennis, keys: ['atp:1', 'atp:2'], surface: 'Hard', bestOf: 3, gamesLine: 22.5 };
  const sim = simulateTennis(input);
  assert.deepEqual(sim.scores, simulateTennis(input).scores);
  assert.ok(Math.abs(Object.values(sim.scores).reduce((a, b) => a + b) - 100) < .05);
  assert.ok(Math.abs(sim.gameHandicap(0, 2.5) + sim.gameHandicap(1, -2.5) - 100) < .02);
  for (const bestOf of [3, 5]) {
    const result = simulateTennis({ ...input, bestOf });
    assert.equal(result.setHandicap(0, -0.5), result.winner);
    for (const line of [-1.5, -0.5, 0.5, 1.5]) {
      assert.ok(Math.abs(result.setHandicap(0, line) + result.setHandicap(1, -line) - 100) < .02);
    }
  }
  assert.equal(tennisSettlement(tennis[0], 'atp:2', { score: '0-2' }), 1);
  assert.equal(tennisSettlement({ ...tennis[0], retired: true }, 'atp:1', { score: '2-0' }), null);
  assert.equal(simulateTennis({ ...input, surface: 'Clay' }).winner, undefined);
});

test('window calculations run separately without writing the history', async () => {
  const { football } = setup(), view = football();
  const input = { sport: 'football', season: view.matches[0].season, key: 'f', lookback: 15 };
  const a = await runWindow({ ...input, earlier: true }, view, [], {});
  const b = await runWindow({ ...input, earlier: false }, view, [], {});
  assert.ok(a.last < b.first);
  assert.equal(b.rows.find(row => row.id === 'corners-over-9.5').missing, b.candidates);
  assert.equal(b.rows.find(row => row.id === 'half-time-goals-over-0.5').n, b.candidates);
});

test('team box score needs both sides and all four inputs for pace', () => {
  const statistics = [{ abbreviation: 'FGA', displayValue: '40-90' }, { name: 'freeThrowsAttempted', value: 12 },
    { abbreviation: 'OREB', displayValue: '7' }, { abbreviation: 'TO', displayValue: '15' }];
  const payload = { boxscore: { teams: ['A', 'B'].map(displayName => ({ team: { displayName }, statistics })) } };
  assert.equal(nbaBoxTeamStats(payload, { home: 'A', away: 'B' }).home.fieldGoalsAttempted, 90);
  assert.equal(nbaBoxTeamStats(payload, { home: 'A', away: 'C' }), null);
  statistics.pop();
  assert.equal(nbaBoxTeamStats(payload, { home: 'A', away: 'B' }), null);
});

test('search links the match to its original forecasts and separates player minutes from unavailable fields', async () => {
  const { register, investigate, store, data, clock } = setup();
  const nba = { sport: 'basketball', league: 'nba', season };
  const player = { ...nba, kind: 'player', q: 'p', entity: 'p', lookback: '5', metric: 'points', line: '20.5' };
  data.players[0].starter = true;
  data.players[1].starter = false;
  const { profiles: [profile] } = investigate(player);
  assert.equal(profile.total.games, 10);
  assert.equal(profile.recent.knownStarts, 2);
  assert.equal(profile.recent.starts, 1);
  assert.equal(profile.recent.metrics.points.perMinute, 22 / 25);
  assert.equal(profile.recent.metrics.rebounds.n, 0);
  assert.equal(profile.hits.hits, 5);
  assert.equal(investigate({ ...player, venue: 'away', entity: '' }).total, 0);
  const fixture = { ...nba, fixture: 'next' };
  assert.ok(investigate(fixture).previews.length);
  const custom = investigate({ ...fixture, period: 'ft', line: '223.5' }).previews[0].markets;
  assert.ok(custom.some(market => market.id === 'total-223.5-over' && market.spec.line === 223.5));
  await register.capture();
  const before = investigate(fixture);
  assert.equal(before.forecasts.length, 2);
  assert.ok(investigate({ ...fixture, period: 'ft', line: '223.5' }).previews[0].markets.some(row => row.id === 'total-223.5-over'));
  const spread = before.forecasts[0].markets.find(row => row.id === 'spread-home');
  assert.equal(spread.alternative.lookback, 15);
  assert.equal(spread.reliability.n, 0);
  assert.equal(before.forecasts[0].lookback, 20);
  clock('2026-12-14T12:00:00Z');
  Object.assign(data.games.at(-1), { status: 'FT', finished: true, homePoints: 100, awayPoints: 95 });
  const after = investigate(fixture);
  assert.equal(after.forecasts[0].markets.find(row => row.id === 'spread-home').outcome, 1);
  assert.equal(after.forecasts[0].markets.find(row => row.id === 'spread-home').reliability.n, 0);
  assert.equal(after.profiles[0].total.games, 40);
  assert.equal(after.previews.length, 0);
  assert.equal(investigate({ ...nba, fixture: '1' }).forecasts.length, 0);
  assert.equal(register.evaluation().byCondition.find(row => row.comparisons.length).comparisons[0].primary.n, 1);
  const later = { ...data.games.at(-1), status: 'NS', homePoints: null, awayPoints: null, date: '2026-12-14T21:00:00Z', finished: false, id: 'later' };
  data.games.push(later);
  await register.capture({ force: true });
  const laterMarket = investigate({ ...nba, fixture: 'later' }).forecasts[0].markets.find(row => row.id === 'spread-home');
  assert.equal(laterMarket.reliability.n, 1);
  assert.equal(laterMarket.reliability.hits, 1);
  assert.ok(laterMarket.reliability.low < 100);
  assert.equal(store.forecastRegister.entries[0].markets[0].reliability, undefined);
});

test('football, EuroLeague and ATP share the search but preserve their own history and conditions', async () => {
  const { investigate, register, store, data, tennis, clock } = setup();
  const football = { sport: 'football', league: 'f', kind: 'team', q: 'á', entity: 'A', opponent: 'B' };
  assert.equal(investigate(football).profiles[0].total.metrics.halfTimeGoals.average, 1);
  assert.equal(investigate(football).profiles[0].recent.metrics.corners.n, 0);
  const atp = { sport: 'tennis', league: 'atp', kind: 'player', entity: 'atp:1', surface: 'Hard', bestOf: '3' };
  const stats = investigate(atp).profiles[0].recent.metrics;
  assert.equal(stats.serve.average, 65);
  assert.equal(stats.returns.average, 35);
  assert.equal(stats.converted.n, 0);
  data.games.forEach(game => { game.league = 'euroleague'; });
  const euro = { sport: 'basketball', league: 'euroleague', fixture: 'next' };
  assert.equal(investigate(euro).profiles[0].recent.metrics.points.average, 110);
  await register.capture();
  clock('2026-12-14T12:00:00Z');
  tennis.push({ ...tennis[0], date, id: 'actual' });
  const market = investigate({ ...atp, kind: 'match', entity: '', fixture: 'actual' }).forecasts[0].markets
    .find(row => row.spec?.score === '2-1');
  assert.equal(market.alternative.lookback, 5);
  assert.equal(market.outcome, 0);
  assert.equal(store.forecastRegister.entries.find(row => row.sport === 'tennis').markets.find(row => row.spec?.score === '2-0').alternative, undefined);
});
