import { playerKey, serviceStats, completeScore } from './tennis-stats.mjs';

export const SIMULATION_VERSION = 'serve-return-v2';

function servicePoints(match, side) {
  const row = serviceStats(match.stats?.[side]);
  const { firstWon, secondWon, firstIn, servePoints } = row;
  if (![firstWon, secondWon, firstIn, servePoints].every(Number.isInteger) ||
      !servePoints || firstIn > servePoints || firstWon > firstIn || secondWon > servePoints - firstIn) return null;
  return { won: firstWon + secondWon, total: servePoints };
}

function accumulate(rows, player, surface) {
  const sums = [{ won: 0, total: 0 }, { won: 0, total: 0 }];
  let n = 0;
  for (const match of rows) {
    if (match.surface !== surface) continue;
    const side = playerKey(match, 'player1') === player ? 'player1' : 'player2';
    const own = servicePoints(match, side), rival = servicePoints(match, side === 'player1' ? 'player2' : 'player1');
    if (!own || !rival) continue;
    n++;
    for (const [index, points] of [own, rival].entries()) {
      sums[index].won += points.won;
      sums[index].total += points.total;
    }
  }
  return { n, sums };
}

function hold(p) {
  const q = 1 - p;
  return p ** 4 * (1 + 4 * q + 10 * q ** 2) + 20 * p ** 3 * q ** 3 * p ** 2 / (p ** 2 + q ** 2);
}

// Reproducible draws, independent of player names, result and selected line.
function draws() {
  let seed = 1729;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function tieBreak(points, server, target, random) {
  const score = [0, 0];
  for (let i = 0; i < 100; i++) {
    const serving = Math.floor((i + 1) / 2) % 2 ? 1 - server : server;
    score[random() < points[serving] ? serving : 1 - serving]++;
    if (Math.max(...score) >= target && Math.abs(score[0] - score[1]) >= 2) return Number(score[1] > score[0]);
  }
  return Number(random() > .5);
}

export function simulateTennis({ history, context, keys, surface, bestOf, category, gamesLine, iterations = 4096 }) {
  if (!['Hard', 'Clay', 'Grass', 'Carpet'].includes(surface)) return { reason: 'Selecciona una superficie para simular el duelo.' };
  const players = keys.map((key, i) => accumulate(history[i], key, surface));
  const samples = { home: players[0].n, away: players[1].n, league: 0 };
  const pool = { won: 0, total: 0 };
  for (const match of context) {
    if (match.surface !== surface) continue;
    const a = servicePoints(match, 'player1'), b = servicePoints(match, 'player2');
    if (!a || !b) continue;
    samples.league++;
    pool.won += a.won + b.won;
    pool.total += a.total + b.total;
  }
  if (samples.home < 5 || samples.away < 5 || samples.league < 30) {
    return { samples, reason: 'Se necesitan 5 partidos con saque y devolución por jugador y 30 de contexto en la superficie.' };
  }
  const baseline = pool.won / pool.total;
  const shrink = row => (row.won + 300 * baseline) / (row.total + 300);
  const points = players.map(({ sums }, i) => Math.max(.35, Math.min(.85,
    shrink(sums[0]) + shrink(players[1 - i].sums[1]) - baseline)));
  const holds = points.map(hold), random = draws(), target = (bestOf + 1) / 2;
  const margins = new Map(), scores = {}, sets = {};
  let total = 0, overs = 0, wins = 0;
  for (let i = 0; i < iterations; i++) {
    let server = Number(random() > .5), games = 0, margin = 0;
    const won = [0, 0];
    while (Math.max(...won) < target) {
      const set = [0, 0];
      while (Math.max(...set) < 6 || Math.abs(set[0] - set[1]) < 2) {
        const deciding = won[0] === target - 1 && won[1] === target - 1;
        const winner = set[0] === 6 && set[1] === 6
          ? tieBreak(points, server, deciding && category === 'grand-slam' ? 10 : 7, random)
          : random() < holds[server] ? server : 1 - server;
        set[winner]++;
        server = 1 - server;
        if (Math.max(...set) === 7) break;
      }
      won[Number(set[1] > set[0])]++;
      games += set[0] + set[1];
      margin += set[0] - set[1];
    }
    wins += Number(won[0] > won[1]);
    total += games;
    overs += Number(games > gamesLine);
    scores[won.join('-')] = (scores[won.join('-')] || 0) + 1;
    sets[won[0] - won[1]] = (sets[won[0] - won[1]] || 0) + 1;
    margins.set(margin, (margins.get(margin) || 0) + 1);
  }
  const pct = value => Math.round(value * 10000 / iterations) / 100;
  const distribution = histogram => Object.fromEntries(Object.entries(histogram).map(([key, n]) => [key, pct(n)]));
  const handicap = (histogram, side, line) => {
    let hits = 0;
    for (const [key, n] of histogram) {
      // Object.entries returns string keys for set margins, unlike the games Map.
      const margin = Number(key);
      if ((side === 0 ? margin : -margin) + line > 0) hits += n;
    }
    return pct(hits);
  };
  return { version: SIMULATION_VERSION, samples, surface, iterations, gamesLine, expectedGames: total / iterations,
    winner: pct(wins), over: pct(overs), scores: distribution(scores), setMargins: distribution(sets),
    gameHandicap: (side, line) => handicap(margins, side, line),
    setHandicap: (side, line) => handicap(Object.entries(sets), side, line) };
}

export function tennisSettlement(match, key, market) {
  const score = completeScore(match.score, match.bestOf);
  if (!score || match.retired || match.completed === false || (score.wins1 > score.wins2 ? 1 : 2) !== match.winner) return null;
  const first = playerKey(match, 'player1') === key;
  if (!first && playerKey(match, 'player2') !== key) return null;
  const won = first ? score.wins1 : score.wins2, lost = first ? score.wins2 : score.wins1;
  const games = score.sets.reduce((sum, set) => sum + set.player1 + set.player2, 0);
  const margin = score.sets.reduce((sum, set) => sum + (set.player1 - set.player2) * (first ? 1 : -1), 0);
  if (match.totalGames != null && match.totalGames !== games || match.totalSets != null && match.totalSets !== won + lost) return null;
  if (market.id === 'player1-win' || market.id === 'player2-win') return Number((won > lost) === (market.id === 'player1-win'));
  if (market.score) return Number(market.score === [won, lost].join('-'));
  const side = market.side === 1 ? -1 : 1;
  if (market.kind === 'games-handicap') return Number(side * margin + market.line > 0);
  if (market.kind === 'sets-handicap') return Number(side * (won - lost) + market.line > 0);
  const total = market.id.match(/^(games|sets)-(over|under)-([\d.]+)$/);
  if (!total) return null;
  const value = total[1] === 'games' ? games : won + lost;
  return Number(total[2] === 'over' ? value > Number(total[3]) : value < Number(total[3]));
}
