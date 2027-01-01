import { SportsError } from './sports.mjs';
import { isFinished, footballAvailableTime } from './model.mjs';
import { validMatch } from './nba.mjs';
import { localDay } from './basketball-data.mjs';
import { availableTime } from './basketball-model.mjs';
import { tennisAvailableTime } from './tennis.mjs';
import { playerKey, tennisValues, TENNIS_WINDOWS, rates, mean } from './tennis-stats.mjs';
import { TENNIS_METRICS } from './tennis-lab.mjs';
import { teamRecord } from './profiles.mjs';
import { FOOTBALL_PLAYER_METRICS } from './football-players.mjs';
import { FOOTBALL_METRICS } from './public/market-catalog.js';
import { BASKETBALL_PLAYER_METRICS, normalizeLegacyShooting, playerValues } from './public/basketball-player-metrics.js';
import { evaluationCatalog } from './window-evaluation.mjs';

const fail = message => { throw new SportsError(400, message); };
const norm = value => String(value || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const unique = rows => rows?.length === 1 ? rows[0] : null;
const time = row => Date.parse(row.date);
const day = row => row.datePrecision === 'tournament-week' || /^\d{4}-\d{2}-\d{2}$/.test(row.date)
  ? row.date.slice(0, 10) : localDay(row.date);
const ratio = (part, whole) => Number.isFinite(part) && whole > 0 ? 100 * part / whole : null;
const tennisLabels = { ...TENNIS_METRICS, gamesAgainst: 'Juegos cedidos', setsAgainst: 'Sets cedidos',
  serve: 'Puntos ganados al saque (%)', returns: 'Puntos ganados al resto (%)', firstServe: 'Primer servicio dentro (%)',
  firstWon: 'Puntos ganados con primer saque (%)', secondWon: 'Puntos ganados con segundo saque (%)',
  converted: 'Quiebres convertidos (%)', saved: 'Quiebres salvados (%)', held: 'Servicios mantenidos (%)' };
const teamLabels = { points: 'Puntos', firstQuarterPoints: 'Puntos 1C', halfTimePoints: 'Puntos al descanso',
  ...Object.fromEntries(Object.entries(FOOTBALL_METRICS).map(([id, field]) => [id, field.label])) };

function labels(sport, individual) {
  if (sport === 'tennis') return tennisLabels;
  if (individual) return sport === 'basketball' ? BASKETBALL_PLAYER_METRICS :
    Object.fromEntries(FOOTBALL_PLAYER_METRICS.map(field => [field.id, field.label]));
  const result = sport === 'basketball' ? { rebounds: 'Rebotes', assists: 'Asistencias', threes: 'Triples' } : {};
  for (const [key, label] of Object.entries(teamLabels)) {
    if ((sport === 'football') !== Object.hasOwn(FOOTBALL_METRICS, key)) continue;
    result[key] = label;
    result[key + 'Against'] = label + ' del rival';
    result[key + 'Total'] = label + ' del encuentro';
  }
  return result;
}

function tennisRecord(game, side) {
  const values = tennisValues(game, game.keys[side]), rival = tennisValues(game, game.keys[1 - side]);
  const served = stats => Number.isFinite(stats.firstWon) && Number.isFinite(stats.secondWon)
    ? ratio(stats.firstWon + stats.secondWon, stats.servePoints) : null;
  const opposingServe = served(rival);
  return { result: values.won ? 'W' : 'L', score: game.score, values: {
    ...values, serve: served(values), returns: opposingServe === null ? null : 100 - opposingServe,
    firstServe: ratio(values.firstIn, values.servePoints), firstWon: ratio(values.firstWon, values.firstIn),
    secondWon: ratio(values.secondWon, values.secondPlayed), converted: ratio(values.breaks, values.breakChances),
    saved: ratio(values.bpSaved, values.bpFaced), held: ratio(values.serviceHeld, values.serviceGames)
  } };
}

function eventsFor(sport, league, sources, store, cutoff) {
  const tennis = sport === 'tennis', football = sport === 'football';
  let games;
  if (tennis) {
    const matches = Object.values(store.sports?.tennis?.datasets || {}).flatMap(set => set.matches || []);
    games = [...matches, ...(store.tennisLab?.fixtures || [])].map(row => ({ ...row, home: row.player1, away: row.player2,
      keys: [row.player1Key || playerKey(row, 'player1'), row.player2Key || playerKey(row, 'player2')] }));
  } else if (football) {
    games = [...sources.football.matches.filter(row => row.leagueKey === league),
      ...Object.values(sources.football.leagues[league].fixturesBySeason || {}).flat()];
  } else games = sources.basketball.games.filter(row => row.league === league);
  const events = [];
  for (const game of games) {
    if (!game.home || !game.away || !game.season || !Number.isFinite(time(game)) || game.integrityWarning ||
        game.preseason || game.referenceOnly || game.retired || game.completed === false || ['AET', 'PEN'].includes(game.status)) continue;
    const final = tennis ? [1, 2].includes(game.winner) : football ? isFinished(game) : validMatch(game);
    const available = final ? Math.max(Date.parse(game.fetchedAt) || 0,
      tennis ? tennisAvailableTime(game) : football ? footballAvailableTime(game) : availableTime(game)) : null;
    if (final ? !(available < cutoff) : game.finished || game.status && !['NS', 'Scheduled', 'STATUS_SCHEDULED'].includes(game.status)) continue;
    if (!final && (time(game) < cutoff || (game.fetchedAt && Date.parse(game.fetchedAt) > cutoff))) continue;
    const keys = game.keys || [game.home, game.away];
    const id = JSON.stringify([game.season, game.id, game.date, keys]);
    const score = !final ? null : tennis ? game.score : football ? game.homeGoals + '–' + game.awayGoals : game.homePoints + '–' + game.awayPoints;
    events.push({ ...game, keys, idKey: id, score, final, available, day: day(game), players: [] });
  }
  const seen = new Set();
  return events.sort((a, b) => time(b) - time(a)).filter(event => {
    if (seen.has(event.idKey)) return false;
    seen.add(event.idKey);
    return true;
  });
}

function linkPlayers(events, logs, football, cutoff) {
  const byId = new Map();
  for (const event of events.filter(row => row.final)) {
    for (const id of new Set([event.id, ...(event.sourceRefs || []).map(ref => ref.id)])) {
      if (!byId.has(String(id))) byId.set(String(id), []);
      byId.get(String(id)).push(event);
    }
  }
  for (const log of football ? logs : normalizeLegacyShooting(logs)) {
    if (!log.name || !(log.minutes > 0) || log.preseason || log.referenceOnly || !(availableTime(log) < cutoff)) continue;
    const id = log.fixtureId ?? log.matchId ?? log.eventId;
    const game = unique(byId.get(String(id))?.filter(row => String(row.season) === String(log.season) &&
      time(row) === time(log) && [row.home, row.away].includes(log.team) &&
      (!log.opponent || log.opponent === (row.home === log.team ? row.away : row.home))));
    if (!game) continue;
    const key = log.playerKey || [log.source, log.name].join(':');
    const values = football ? log.values : playerValues(log);
    game.players.push({ key, name: log.name, team: log.team, minutes: log.minutes, starter: log.starter,
      source: log.source, values, available: Math.max(availableTime(log), Date.parse(log.fetchedAt) || 0) });
  }
}

function profile(events, key, sport, kind, cutoff, filters) {
  const tennis = sport === 'tennis', player = kind === 'player' && !tennis;
  const fields = labels(sport, player);
  const rows = [];
  let name = key;
  for (const game of events) {
    if (!game.final || game.available >= cutoff) continue;
    const log = player ? unique(game.players.filter(item => item.key === key && item.available < cutoff)) : null;
    const side = game.keys.indexOf(player ? log?.team : key);
    if (side < 0) continue;
    const team = side ? game.away : game.home, opponent = side ? game.home : game.away;
    const venue = tennis ? null : side ? 'away' : 'home';
    if (filters.team && !norm(team).includes(norm(filters.team)) || filters.venue && filters.venue !== venue ||
        filters.opponent && !norm(opponent).includes(norm(filters.opponent))) continue;
    const record = tennis ? tennisRecord(game, side) : teamRecord(game, sport === 'football' ? 'football' : 'nba', team);
    if (!rows.length) name = log?.name || team;
    const values = Object.fromEntries(Object.keys(fields).map(id => {
      const value = (log || record).values?.[id];
      return [id, Number.isFinite(value) ? value : null];
    }));
    rows.push({ fixture: game.idKey, season: game.season, date: game.day, approximate: game.datePrecision === 'tournament-week',
      opponent, team, venue, result: record.result, score: record.score, minutes: log?.minutes, starter: log?.starter,
      tournament: game.tournament, surface: game.surface, source: log?.source || game.source || (tennis ? 'Historial ATP' : 'Archivo'),
      values });
  }
  function stats(sample) {
    const summary = { games: sample.length, wins: sample.filter(row => row.result === 'W').length,
      draws: sample.filter(row => row.result === 'D').length, minutes: mean(sample.map(row => row.minutes)),
      starts: sample.filter(row => row.starter === true).length, knownStarts: sample.filter(row => typeof row.starter === 'boolean').length };
    summary.metrics = Object.fromEntries(Object.keys(fields).map(id => {
      const valid = sample.filter(row => Number.isFinite(row.values[id]));
      const numbers = valid.map(row => row.values[id]);
      const minutes = valid.reduce((sum, row) => sum + (row.minutes || 0), 0);
      const perMinute = minutes > 0 ? numbers.reduce((sum, n) => sum + n, 0) / minutes : null;
      return [id, { n: valid.length, average: mean(numbers), perMinute }];
    }));
    return summary;
  }
  const sample = rows.slice(0, filters.lookback);
  const total = stats(rows), recent = stats(sample);
  const line = filters.line;
  const metric = Object.hasOwn(fields, filters.metric) ? filters.metric : Object.keys(fields)[0];
  const hits = rates(sample.map(row => row.values[metric]), value => value > line);
  return { key, name, fields, total, recent, metric, line, hits, rows: rows.slice(0, 500) };
}

function reports(store, sources, sport, league, events, cutoff, key) {
  const teams = new Set(events.flatMap(game => [game.home, game.away]));
  const players = new Set(events.flatMap(game => game.keys));
  const ids = new Set(events.map(game => String(game.id)));
  const items = sport === 'basketball' ? sources.basketball.availability || [] : sport === 'tennis' ?
    store.tennisLab?.reports || [] : (store.contextReports || []).filter(row => row.sport === sport);
  const latest = new Map();
  for (const row of items) {
    if (sport !== 'tennis' && ((row.league || row.key) !== league || !teams.has(row.team)) ||
        sport === 'tennis' && !players.has(row.playerKey) || key && key !== row.playerKey ||
        row.fixtureId && !ids.has(String(row.fixtureId)) ||
        !(Date.parse(row.publishedAt) <= cutoff && Date.parse(row.recordedAt) <= cutoff)) continue;
    const id = JSON.stringify([row.team, row.playerKey, row.fixtureId]);
    if (!latest.has(id) || Date.parse(row.publishedAt) > Date.parse(latest.get(id).publishedAt)) latest.set(id, row);
  }
  const result = [...latest.values()].filter(row => Date.parse(row.expiresAt) > cutoff);
  if (sport === 'football') {
    for (const game of events) for (const ref of game.sourceRefs || []) {
      const report = store.footballContext?.fixtures?.[ref.leagueKey + ':' + ref.season + ':' + ref.id];
      if (Date.parse(report?.checkedAt) <= cutoff && Date.parse(report.validUntil) > cutoff) {
        result.push(...report.rows.filter(row => !key || row.playerKey === key));
      }
    }
  }
  return result.map(({ name, team, status, reason, note, source, sourceUrl, checkedAt, publishedAt, minutesLimit }) =>
    ({ name, team, status, note: reason || note, source, sourceUrl, date: checkedAt || publishedAt, minutesLimit }));
}

export function createInvestigation({ getStore, basketball, football, register, overview, now = () => new Date() }) {
  return function investigate(query = {}) {
    const store = getStore(), instant = now().getTime();
    const sources = { basketball: basketball(), football: football() };
    const catalog = evaluationCatalog(sources.football, sources.basketball.games, store.sports?.tennis?.datasets);
    const logSeasons = new Map();
    for (const row of [...sources.football.playerLogs, ...sources.basketball.players]) {
      const key = row.leagueKey || row.league;
      if (!logSeasons.has(key)) logSeasons.set(key, new Set());
      logSeasons.get(key).add(String(row.season));
    }
    for (const item of catalog) {
      item.playerSeasons = item.sport === 'tennis' ? item.seasons : item.seasons.filter(year => logSeasons.get(item.key)?.has(year));
    }
    const nba = catalog.find(item => item.key === 'nba');
    if (nba) catalog.unshift(...catalog.splice(catalog.indexOf(nba), 1));
    if (!query.league) return { catalog };
    const league = query.league, competition = catalog.find(item => item.key === league && item.sport === query.sport);
    if (!competition) fail('Selecciona una competición disponible.');
    const sport = competition.sport, tennis = sport === 'tennis';
    const kind = query.kind || 'match', season = query.season || '', lookback = Number(query.lookback || 20);
    const line = Number(query.line || .5), offset = Number(query.offset || 0);
    if (!['match', 'team', 'player'].includes(kind) || tennis && kind === 'team' || !TENNIS_WINDOWS.includes(lookback) ||
        !Number.isInteger(offset) || offset < 0 || !Number.isFinite(line) || line < 0 || line > 1000 ||
        season && !competition.seasons.includes(season) || query.venue && !['home', 'away'].includes(query.venue) ||
        query.bestOf && !['3', '5'].includes(query.bestOf) || query.from && query.to && query.from > query.to ||
        [query.from, query.to].some(value => value && !/^\d{4}-\d{2}-\d{2}$/.test(value))) fail('Revisa los filtros de búsqueda.');
    const filter = game => (!season || String(game.season) === season) && (!query.from || game.day >= query.from) &&
      (!query.to || game.day <= query.to) && (!query.surface || game.surface === query.surface) &&
      (!query.bestOf || String(game.bestOf) === query.bestOf);
    const all = eventsFor(sport, league, sources, store, instant);
    const events = all.filter(filter);
    if (!tennis && kind !== 'team') {
      const logs = sport === 'football' ? sources.football.playerLogs.filter(row => row.sport === 'football' && row.leagueKey === league) :
        sources.basketball.players.filter(row => row.league === league);
      linkPlayers(events, logs, sport === 'football', instant);
    }
    const term = norm(query.q), opponent = norm(query.opponent);
    const entities = new Map(), matches = [];
    for (const game of events) {
      const sides = [game.home, game.away];
      if (kind === 'match') {
        if (!sides.some((name, i) => (!query.venue || query.venue === (i ? 'away' : 'home')) &&
          norm(sides[1 - i]).includes(opponent) && (!query.team || norm(name).includes(norm(query.team))))) continue;
        const title = sides.join(' – ');
        if (!norm(title + ' ' + (game.tournament || '')).includes(term)) continue;
        matches.push({ id: game.idKey, title, season: game.season, date: game.day, score: game.score,
          tournament: game.tournament, approximate: game.datePrecision === 'tournament-week' });
        continue;
      }
      const list = kind === 'team' || tennis ? sides.map((name, i) => ({ name, key: game.keys[i], team: name })) : game.players;
      for (const item of list) {
        if (!norm(item.name).includes(term) || query.team && !norm(item.team).includes(norm(query.team)) || entities.has(item.key)) continue;
        const side = sides.indexOf(item.team);
        if (query.venue && query.venue !== (side ? 'away' : 'home') || !norm(sides[1 - side]).includes(opponent)) continue;
        entities.set(item.key, { id: item.key, title: item.name, team: kind === 'player' && !tennis ? item.team : null, date: game.day });
      }
    }
    const list = kind === 'match' ? matches.sort((a, b) => {
      if (!a.score && !b.score) return a.date.localeCompare(b.date);
      return Number(Boolean(a.score)) - Number(Boolean(b.score));
    }) : [...entities.values()];
    const result = { total: list.length, items: list.slice(offset, offset + 40), competition, lookback };
    if (!query.entity && !query.fixture) return result;
    const selected = query.fixture && kind === 'match' ? unique(list.filter(item => {
      const [year, id, date] = JSON.parse(item.id);
      return String(id) === query.fixture && (!query.date || date === query.date) && (!season || season === year);
    })) : list.find(item => item.id === query.entity);
    if (!selected) fail('La selección ya no coincide con los filtros.');
    const { records, history, decorate } = register.inspect(sources);
    const archive = records.filter(({ entry }) => entry.sport === sport && entry.league === league);
    if (kind === 'match') {
      const game = events.find(item => item.idKey === selected.id);
      const forecasts = archive.filter(({ entry, game: resolved }) => {
        if (game.final) return resolved && resolved.id === game.id && time(resolved) === time(game) &&
          resolved.season === game.season && (tennis ? resolved.tournament === game.tournament &&
          [playerKey(resolved, 'player1'), playerKey(resolved, 'player2')].every(key => game.keys.includes(key)) :
          resolved.home === game.home && resolved.away === game.away);
        const fixture = entry.fixture;
        return String(fixture.id) === String(game.id) && time(fixture) === time(game) && fixture.season === game.season &&
          fixture.home === game.home && fixture.away === game.away;
      });
      const cutoff = Math.min(instant, time(game), ...forecasts.map(row => Date.parse(row.entry.cutoff)));
      const previous = all.filter(row => row.season === game.season && (!tennis || row.bestOf === game.bestOf && row.surface === game.surface));
      const profiles = game.keys.map((key, side) => ({
        ...profile(previous, key, sport, tennis ? 'player' : 'team', cutoff, { lookback, line, metric: query.metric }),
        name: side ? game.away : game.home
      }));
      const h2h = all.filter(row => row.final && row.available < cutoff && game.keys.every(key => row.keys.includes(key)))
        .slice(0, lookback).map(row => ({ date: row.day, title: row.home + ' – ' + row.away, score: row.score, season: row.season }));
      const previews = !game.final && time(game) > instant ? overview.forFixture(game, sport, league, sources,
        sport === 'basketball' && query.period ? { period: query.period, line: query.line } : {}).rows
        .filter(row => row.fixture.date === game.date && row.fixture.home === game.home && row.fixture.away === game.away)
        .map(row => ({ ...row, markets: row.markets.filter(market => row.mode === 'sealed' || !forecasts.some(({ entry }) =>
          entry.markets[0].spec?.playerKey === row.scope.playerKey && entry.markets.some(saved => saved.id === market.id))) }))
        .filter(row => row.markets.length).map(decorate) : [];
      const recentPlayers = new Map();
      if (!tennis) for (const past of previous) {
        if (!past.final || past.available >= cutoff) continue;
        for (const log of past.players) {
          if (log.available >= cutoff || recentPlayers.has(log.key)) continue;
          recentPlayers.set(log.key, { ...log, date: past.day });
        }
      }
      const candidates = [...recentPlayers.values()].filter(log => game.keys.includes(log.team));
      return { ...result, selected, cutoff: new Date(cutoff).toISOString(), profiles, h2h,
        candidates: candidates.map(({ key, name, team, date }) => ({ key, name, team, date })),
        reports: reports(store, sources, sport, league, [game], cutoff),
        players: game.players.map(({ key, name, team, minutes, starter }) => ({ key, name, team, minutes, starter })),
        forecasts: forecasts.map(history), previews, event: { date: game.date, source: game.source, surface: game.surface,
          bestOf: game.bestOf, tournament: game.tournament, approximate: selected.approximate, final: game.final } };
    }
    const key = selected.id;
    const individual = profile(events, key, sport, kind, instant, { ...query, lookback, line });
    const related = events.filter(game => game.keys.includes(key) || game.players.some(log => log.key === key));
    if (kind === 'player' && !tennis) {
      const teams = new Set(related.flatMap(game => game.players.filter(log => log.key === key).map(log => log.team)));
      related.push(...events.filter(game => !game.final && (teams.has(game.home) || teams.has(game.away))));
    }
    const forecasts = archive.filter(({ entry }) => {
      const f = entry.fixture;
      if (!filter({ ...f, day: day(f) })) return false;
      const spec = entry.markets[0].spec;
      if (kind === 'player' && !tennis) return spec?.playerKey === key && (!query.team || norm(spec.team).includes(norm(query.team))) &&
        (!query.venue || query.venue === (f.home === spec.team ? 'home' : 'away')) &&
        norm(f.home === spec.team ? f.away : f.home).includes(opponent);
      const sides = tennis ? [f.player1Key, f.player2Key] : [f.home, f.away];
      const side = sides.indexOf(key);
      return side >= 0 && !spec?.playerKey && (!query.venue || query.venue === (side ? 'away' : 'home')) &&
        norm(side ? f.home : f.away).includes(opponent);
    });
    return { ...result, selected, profiles: [individual], reports: reports(store, sources, sport, league, related, instant,
      kind === 'player' ? key : null), forecastCount: forecasts.length, forecasts: forecasts.slice(-30).reverse().map(history) };
  };
}
