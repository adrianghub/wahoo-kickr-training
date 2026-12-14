import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getWorkoutTemplates } from '../src/utils/workoutTemplates.ts';

function duration(t) { return t.steps.reduce((n, s) => n + s.minutes, 0); }

test('templates fill the available time with fixed warm-up/cool-down', () => {
  for (const minutes of [30, 45, 60, 90]) {
    const templates = getWorkoutTemplates(200, minutes);
    for (const template of templates) {
      assert.equal(duration(template), template.durationMinutes);
      // Session fills most of the slot (allow a couple minutes of slack).
      assert.ok(template.durationMinutes <= minutes + 1, `${template.id} at ${minutes}m overflows`);
      assert.ok(template.durationMinutes >= minutes - 8, `${template.id} at ${minutes}m too short`);
    }
  }
});

test('longer slots produce more work intervals for Over/Under and Sweet Spot', () => {
  const short = getWorkoutTemplates(200, 30);
  const long = getWorkoutTemplates(200, 90);
  for (const id of ['over-under', 'sweet-spot']) {
    const workSteps = (t) => t.steps.filter(s => /under|over|sweet/i.test(s.label)).length;
    assert.ok(workSteps(long.find(t => t.id === id)) > workSteps(short.find(t => t.id === id)),
      `${id} should scale work with time`);
  }
});

test('Z2 fills the slot with endurance work', () => {
  const z2 = getWorkoutTemplates(200, 60).find(t => t.id === 'z2-long');
  const endurance = z2.steps.find(s => s.label.includes('Endurance'));
  assert.equal(endurance.minutes, 42); // 60 - 12 warmup - 6 cooldown
});

test('warm-up and cool-down scale with the slot, not fixed', () => {
  const short = getWorkoutTemplates(200, 30).find(t => t.id === 'over-under');
  const long = getWorkoutTemplates(200, 90).find(t => t.id === 'over-under');
  assert.ok(short.steps[0].minutes < long.steps[0].minutes, 'warm-up should scale with time');
  assert.ok(short.steps.at(-1).minutes < long.steps.at(-1).minutes, 'cool-down should scale with time');
  // Warm-up shouldn't dominate a 30-min slot.
  assert.ok(short.steps[0].minutes <= 10, '30-min warm-up must stay short');
});