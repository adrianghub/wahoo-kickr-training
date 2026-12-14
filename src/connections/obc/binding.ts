import { TrainerCommands } from '../../commands';
import { ObcInput, OBC_SHIFT_UP, OBC_SHIFT_DOWN, OBC_DIFF_UP, OBC_DIFF_DOWN, OBC_SKIP, OBC_PAUSE, OBC_RESUME, OBC_SELECT } from './obc';

export const OBC_STEP_WATTS = 5;
export const OBC_STEP_RESISTANCE = 5;

function pressed(input: ObcInput) {
  return input.state !== 0x00;
}

/** Dispatch an OBC button event onto the trainer command bus.
 *  `freeRide` decides whether shift/difficulty keys move resistance (free ride)
 *  or ERG target power. Only reacts to presses (state != 0). */
export function applyObcInput(input: ObcInput, commands: TrainerCommands, freeRide: boolean) {
  if (!pressed(input)) return;
  switch (input.buttonId) {
    case OBC_SHIFT_UP:
    case OBC_DIFF_UP:
      if (freeRide) commands.resistance(OBC_STEP_RESISTANCE);
      else commands.target(OBC_STEP_WATTS);
      break;
    case OBC_SHIFT_DOWN:
    case OBC_DIFF_DOWN:
      if (freeRide) commands.resistance(-OBC_STEP_RESISTANCE);
      else commands.target(-OBC_STEP_WATTS);
      break;
    case OBC_SKIP:
      commands.skip();
      break;
    case OBC_PAUSE:
      commands.pause();
      break;
    case OBC_RESUME:
      commands.resume();
      break;
    case OBC_SELECT:
      // Select double-acts: on a running workout this is ambiguous, so we map
      // it to a pause/resume toggle by convention (pause() no-ops when not
      // running, resume() no-ops when not paused).
      commands.pause(); commands.resume();
      break;
  }
}