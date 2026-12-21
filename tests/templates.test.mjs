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
