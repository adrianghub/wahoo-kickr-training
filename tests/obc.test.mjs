import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseObcButtonReports, OBC_SHIFT_UP, OBC_SHIFT_DOWN, OBC_PAUSE, OBC_RESUME, OBC_SKIP, OBC_DIFF_UP } from '../src/connections/obc/obc.ts';
import { applyObcInput } from '../src/connections/obc/binding.ts';
import { buildAppInfo } from '../src/connections/obc/obc.ts';

const view = (bytes) => new DataView(Uint8Array.from(bytes).buffer);

test('parses single and batched OBC button reports', () => {
  assert.deepEqual(parseObcButtonReports(view([0x01, 0x01, 0x01])), [{ buttonId: 0x01, state: 0x01 }]);
  assert.deepEqual(parseObcButtonReports(view([0x01, 0x01, 0x01, 0x02, 0x00])), [
    { buttonId: 0x01, state: 0x01 }, { buttonId: 0x02, state: 0x00 },
  ]);
  // Non-button-state messages are ignored.
  assert.deepEqual(parseObcButtonReports(view([0x03, 0x01, 0x00, 0x00])), []);
  assert.deepEqual(parseObcButtonReports(view([0x01, 0x01])), []);
});

test('mapping shifts power in ERG mode and resistance in free ride; ignores releases', () => {
  const calls = [];
  const commands = {
    pause: () => calls.push('pause'), resume: () => calls.push('resume'),
    skip: () => calls.push('skip'), stop: () => calls.push('stop'),
    target: d => calls.push(['target', d]), resistance: d => calls.push(['resistance', d]),
  };
  applyObcInput({ buttonId: OBC_SHIFT_UP, state: 0x01 }, commands, false);
  applyObcInput({ buttonId: OBC_SHIFT_DOWN, state: 0x01 }, commands, false);
  applyObcInput({ buttonId: OBC_DIFF_UP, state: 0x01 }, commands, true);
  applyObcInput({ buttonId: OBC_SHIFT_UP, state: 0x00 }, commands, false); // release: ignored
  assert.deepEqual(calls, [['target', 5], ['target', -5], ['resistance', 5]]);
});

test('mapping handles pause, resume, skip', () => {
  const calls = [];
  const commands = {
    pause: () => calls.push('pause'), resume: () => calls.push('resume'),
    skip: () => calls.push('skip'), stop: () => calls.push('stop'),
    target: () => {}, resistance: () => {},
  };
  applyObcInput({ buttonId: OBC_PAUSE, state: 0x01 }, commands, false);
  applyObcInput({ buttonId: OBC_RESUME, state: 0x01 }, commands, false);
  applyObcInput({ buttonId: OBC_SKIP, state: 0x01 }, commands, false);
  assert.deepEqual(calls, ['pause', 'resume', 'skip']);
});

test('app info message announces protocol version and supported buttons', () => {
  const bytes = buildAppInfo();
  assert.equal(bytes[0], 0x04); // message type
  assert.equal(bytes[1], 0x01); // format version
  const idLen = bytes[2];
  const versionLenPos = 3 + idLen;
  const versionLen = bytes[versionLenPos];
  const countPos = versionLenPos + 1 + versionLen;
  const count = bytes[countPos];
  assert.ok(count >= 4);
  // Each declared button follows the count byte.
  assert.equal(bytes.length, countPos + 1 + count);
});