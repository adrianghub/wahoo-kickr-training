import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FtmsTrainer } from '../src/connections/ftms/FtmsTrainer.ts';
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
function setup(write) {
  const timers = new Map(); let next = 0;
  globalThis.window = { setTimeout: fn => { timers.set(++next, fn); return next; }, clearTimeout: id => timers.delete(id) };
  const trainer = new FtmsTrainer(); const writes = [];
  const characteristic = { removeEventListener() {}, writeValue: bytes => {
    writes.push([...new Uint8Array(bytes)]); return write?.() ?? Promise.resolve();
  }};
  trainer.controlPoint = characteristic;
  const reply = (opcode, result = 1, target = characteristic) => {
    target.value = new DataView(Uint8Array.from([0x80, opcode, result]).buffer);
    trainer.handleControlResponse({ target });
  };
  return { trainer, writes, reply, timers, characteristic };
}
test('matches opcode and waits for both indication and write completion', async () => {
  let release; const x = setup(() => new Promise(resolve => { release = resolve; }));
  let done = false;
  const first = x.trainer.setTargetPower(100).then(() => { done = true; });
  const second = x.trainer.pause();
  x.reply(7); await flush(); assert.equal(done, false);
  x.reply(5); await flush(); assert.equal(done, false); assert.equal(x.writes.length, 1);
  release(); await flush(); assert.equal(done, true); assert.equal(x.writes.length, 2);
  x.reply(8); release(); await Promise.all([first, second]);
});
test('serializes rapid power changes and interval targets', async () => {
  const x = setup();
  const commands = [100, 105, 110, 250].map(w => x.trainer.setTargetPower(w));
  for (let i = 0; i < commands.length; i++) {
    assert.equal(x.writes.length, i + 1); x.reply(5); await flush();
  }
  await Promise.all(commands);
  assert.deepEqual(x.writes.map(b => b[1] | b[2] << 8), [100, 105, 110, 250]);
});
test('Stop cancels queued commands, waits for in-flight procedure, blocks new targets', async () => {
  const x = setup(); const first = x.trainer.setTargetPower(100);
  const cancelled = assert.rejects(x.trainer.setTargetPower(300), /cancelled/);
  const paused = assert.rejects(x.trainer.pause(), /cancelled/);
  const stop = x.trainer.stop();
  await assert.rejects(x.trainer.setTargetPower(400), /stopping/);
  assert.equal(x.writes.length, 1);
  x.reply(5); await flush(); assert.deepEqual(x.writes[1], [8, 1]);
  x.reply(8); await Promise.all([first, cancelled, paused, stop]);
  assert.equal(x.writes.length, 2);
});
test('timeout abandons connection; late same-opcode replies cannot acknowledge queued or future work', async () => {
  const x = setup();
  const first = assert.rejects(x.trainer.setTargetPower(100), /Timed out/);
  const queued = assert.rejects(x.trainer.setTargetPower(200), /disconnected/);
  [...x.timers.values()][0](); await Promise.all([first, queued]);
  x.reply(5);
  await assert.rejects(x.trainer.setTargetPower(300), /not connected/);
  assert.equal(x.writes.length, 1); assert.equal(x.timers.size, 0);
  // Simulate a freshly initialized connection and a stale old notification.
  x.trainer.controlPoint = { ...x.characteristic };
  let done = false; const fresh = x.trainer.setTargetPower(150).then(() => { done = true; });
  x.reply(5); await flush(); assert.equal(done, false);
  x.reply(5, 1, x.trainer.controlPoint); await fresh;
});
test('hung or failed writes cannot leave queued Stop running on an uncertain connection', async () => {
  const x = setup(() => new Promise(() => {}));
  const first = assert.rejects(x.trainer.setTargetPower(100), /Timed out/);
  const stop = assert.rejects(x.trainer.stop(), /disconnected/);
  [...x.timers.values()][0](); await Promise.all([first, stop]);
  const y = setup(() => Promise.reject(new Error('write failed')));
  await assert.rejects(y.trainer.pause(), /write failed/);
  await assert.rejects(y.trainer.stop(), /not connected/);
});
test('explicit rejection settles only its command; disconnect rejects pending and queued work', async () => {
  const x = setup(); const first = assert.rejects(x.trainer.pause(), /result 5/);
  const second = x.trainer.stop(); x.reply(8, 5); await flush();
  assert.deepEqual(x.writes, [[8, 2], [8, 1]]); x.reply(8); await Promise.all([first, second]);
  const pending = assert.rejects(x.trainer.setTargetPower(100), /disconnected/);
  const queued = assert.rejects(x.trainer.pause(), /disconnected/);
  x.trainer.disconnect(); await Promise.all([pending, queued]);
});
test('explicit rejection cancels queued power changes while preserving recovery Stop', async () => {
  const x = setup();
  const rejected = assert.rejects(x.trainer.pause(), /result 5/);
  const powers = [150, 200].map(w => assert.rejects(x.trainer.setTargetPower(w), /cancelled after trainer rejection/));
  x.reply(8, 5); await Promise.all([rejected, ...powers]);
  assert.deepEqual(x.writes, [[8, 2]]);
  const stopped = x.trainer.stop(); x.reply(8); await stopped;
  assert.deepEqual(x.writes, [[8, 2], [8, 1]]);
});
