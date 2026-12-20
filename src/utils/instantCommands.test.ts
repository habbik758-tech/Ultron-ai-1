import test from 'node:test';
import assert from 'node:assert/strict';
import { matchInstantCommand } from './instantCommands';

test('stop words halt speech instantly', () => {
  const res = matchInstantCommand('ruko');
  assert.equal(res.handled, true);
  if (res.handled) assert.equal(res.type, 'stop');
});

test('look switchers toggle humanoid and orb modes', () => {
  const h = matchInstantCommand('humanoid mode');
  assert.equal(h.handled, true);
  if (h.handled && h.type === 'look') assert.equal(h.look, 'humanoid');

  const o = matchInstantCommand('orb mode');
  assert.equal(o.handled, true);
  if (o.handled && o.type === 'look') assert.equal(o.look, 'orb');
});

test('accent command switches theme palette', () => {
  const res = matchInstantCommand('arc cyan');
  assert.equal(res.handled, true);
  if (res.handled && res.type === 'accent') assert.equal(res.accent, 'arc');
});

test('Hinglish and English timers parse cleanly', () => {
  const hi = matchInstantCommand('5 minute ka timer lagao');
  assert.equal(hi.handled, true);
  if (hi.handled && hi.type === 'timer') assert.equal(hi.seconds, 300);

  const en = matchInstantCommand('set timer for 30s');
  assert.equal(en.handled, true);
  if (en.handled && en.type === 'timer') assert.equal(en.seconds, 30);
});

test('instant math evaluates safely without AI call', () => {
  const res = matchInstantCommand('12 + 30');
  assert.equal(res.handled, true);
  if (res.handled && res.type === 'answer') assert.equal(res.reply, '12 + 30 = 42');
});

test('regular questions fall through to AI', () => {
  const res = matchInstantCommand('Explain photosynthesis briefly');
  assert.equal(res.handled, false);
});
