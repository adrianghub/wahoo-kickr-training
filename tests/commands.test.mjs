import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { create, act } from 'react-test-renderer';
import { TrainerCommandsContext, useTrainerCommands } from '../src/commands.ts';

test('useTrainerCommands returns null outside an active workout provider', async () => {
  let captured;
  function Probe() { captured = useTrainerCommands(); return React.createElement('span'); }
  let renderer;
  await act(async () => { renderer = create(React.createElement(Probe)); });
  assert.equal(captured, null);
  await act(() => renderer.unmount());
});

test('TrainerCommandsContext exposes the active command bus to any consumer', async () => {
  const bus = {
    pause() {}, resume() {}, skip() {}, stop() {},
    target() {}, resistance() {},
  };
  let captured;
  function Probe() {
    const commands = useTrainerCommands();
    captured = commands;
    // A controller-style consumer drives trainer control through the bus.
    if (commands) commands.pause();
    return React.createElement('span');
  }
  let renderer;
  await act(async () => {
    renderer = create(React.createElement(TrainerCommandsContext.Provider, { value: bus },
      React.createElement(Probe)));
  });
  assert.equal(captured, bus);
  await act(() => renderer.unmount());
});