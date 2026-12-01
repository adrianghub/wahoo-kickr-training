import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { startDevelopment } from '../scripts/dev-strava.mjs';

function launch() {
  const runtime = Object.assign(new EventEmitter(), { execPath: process.execPath });
  const calls = [];
  startDevelopment((command, args, options) => {
    const child = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null, signals: [] });
    child.kill = signal => child.signals.push(signal);
    calls.push({ command, args, options, child });
    return child;
  }, runtime);
  return { runtime, calls };
}

test('optional launcher loads private config only for backend and fixes frontend origin', () => {
  const { calls } = launch();
  assert.equal(calls.length, 2);
  assert.ok(calls[0].args.includes('--env-file=.env.local'));
  assert.ok(!calls[1].args.includes('--env-file=.env.local'));
  assert.deepEqual(calls[1].args.slice(1), ['--host', '127.0.0.1', '--port', '5173', '--strictPort']);
  assert.equal(calls[0].options.cwd, calls[1].options.cwd);
});

test('Ctrl+C shuts down both owned processes once', () => {
  const { calls, runtime } = launch();
  runtime.emit('SIGINT');
  runtime.emit('SIGTERM');
  for (const { child } of calls) assert.deepEqual(child.signals, ['SIGTERM']);
  assert.equal(runtime.exitCode, 0);
});

test('a failed service stops its sibling and propagates failure', () => {
  const { calls, runtime } = launch();
  calls[0].child.exitCode = 1;
  calls[0].child.emit('exit', 1);
  assert.deepEqual(calls[0].child.signals, []);
  assert.deepEqual(calls[1].child.signals, ['SIGTERM']);
  assert.equal(runtime.exitCode, 1);
});
