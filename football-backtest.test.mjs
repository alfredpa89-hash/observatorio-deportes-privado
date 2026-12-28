import test from 'node:test';
import assert from 'node:assert/strict';
import { footballBacktest } from './football-backtest.mjs';

// Synthetic input for testing time and scoring rules only.
function sample() {
  return Array.from({ length: 40 }, (_, i) => ({
    id: String(i), leagueKey: 'test', season: '2025/2026',
    date: new Date(Date.UTC(2026, 0, i + 1, 18)).toISOString(),
    home: 'A', away: 'B', homeGoals: 1, awayGoals: 1,
    halfTime: { homeGoals: 0, awayGoals: 0 },
  }));
}
const run = matches => footballBacktest({ leagueKey: 'test', season: '2025/2026', matches });

test('evaluates the terminal block without changing data or charging missing condition results', () => {
  const matches = sample();
  const before = structuredClone(matches);
  const report = run(matches);
  assert.deepEqual(matches, before);
  assert.equal(report.candidates, 12);
  assert.equal(report.result.model.n, 12);
  assert.equal(report.byCondition['corners-over-9.5'].missing, 12);
  assert.equal(report.byCondition['corners-over-9.5'].model.brier, null);
  assert.equal(report.byCondition['handicap-asian-ft--0.25-home'].settlements.halfLoss, 12);
  assert.equal(report.byCondition['handicap-asian-ft-0.25-away'].settlements.halfWin, 12);
  assert.equal(report.byCondition['handicap-asian-ft-0-home'].settlements.push, 12);
  assert.equal(report.byCondition['btts-yes'].model.n, 12);
  assert.equal(report.byCondition['half-time-result-draw'].model.n, 12);
});

test('same-time matches cannot inform each other, and late results cannot train the reference', () => {
  const matches = sample();
  matches[27].date = matches[28].date;
  matches[27].home = 'C';
  matches[27].away = 'D';
  matches[26].availableAfter = matches.at(-1).date;
  const report = run(matches);
  assert.equal(report.candidates, 13);
  assert.equal(report.excluded, 1);
  const previous = report.byCondition['result-draw'].reference;
  assert.equal(previous.n, 12);
  assert.equal(previous.bins.find(b => b.n).observed, 100);
  matches[26].homeGoals = 9;
  assert.deepEqual(run(matches), report);
});

test('excludes unknown kickoffs as evaluation targets and refuses duplicate identities', () => {
  const matches = sample();
  matches[0].timeKnown = false;
  assert.equal(run(matches).eligible, 39);
  assert.throws(() => run([...matches, { ...matches[1] }]), /duplicada/);
  assert.throws(() => run(matches.slice(0, 29)), /30 resultados/);
});
