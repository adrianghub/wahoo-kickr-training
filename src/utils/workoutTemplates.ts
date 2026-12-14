import { Step } from './types';

export type WorkoutTemplateId = 'over-under' | 'sweet-spot' | 'z2-long';

export interface WorkoutTemplate {
  id: WorkoutTemplateId;
  name: string;
  description: string;
  durationMinutes: number;
  steps: Step[];
}

const step = (label: string, minutes: number, watts: number, id: string): Omit<Step, 'index' | 'total'> => ({
  id, label, minutes, watts
});

/**
 * Time-flexible template generation. Warm-up and cool-down scale with the
 * available time (so a 30-min slot isn't dominated by a long warm-up), and the
 * work intervals fill the remaining time. This lets a 45-min slot and a 90-min
 * slot produce a proportionate number of efforts from the same template.
 */

/** Warm-up / cool-down lengths scale with the slot: ~20% warm-up, ~10% cool-down. */
function warmCool(availableMinutes: number) {
  const warmup = Math.max(4, Math.min(15, Math.round(availableMinutes * 0.20)));
  const cooldown = Math.max(3, Math.min(12, Math.round(availableMinutes * 0.10)));
  return { warmup, cooldown };
}

export function getWorkoutTemplates(ftp: number, availableMinutes = 60): WorkoutTemplate[] {
  const watts = (percent: number) => Math.round(ftp * percent / 100);
  const finish = (raw: Omit<Step, 'index' | 'total'>[]) => raw.map((s, index) => ({ ...s, index: index + 1, total: raw.length }));
  const duration = (steps: Step[]) => steps.reduce((total, item) => total + item.minutes, 0);
  const { warmup, cooldown } = warmCool(availableMinutes);

  // ---- Over / Under -------------------------------------------------------
  // Warm-up + cool-down scale with the slot. Work unit = 2 min under + 1 min
  // over (3 min). Fills the work budget exactly: 4 pairs (12 min) + 3 min
  // recovery per block, then any leftover pairs. Never exceeds the slot.
  const ouWarm = step('Warm-up · build', warmup, watts(60), 'ou-warm');
  const ouCool = step('Cool-down', cooldown, watts(45), 'ou-cool');
  const ouWorkMinutes = Math.max(0, availableMinutes - warmup - cooldown);
  const pairMinutes = 3; const blockPairs = 4; const recovery = 3;
  const blockMinutes = blockPairs * pairMinutes + recovery; // 15
  const ouFullBlocks = Math.floor(ouWorkMinutes / blockMinutes);
  const ouRemainderMinutes = ouWorkMinutes - ouFullBlocks * blockMinutes;
  const ouRemainderPairs = Math.floor(ouRemainderMinutes / pairMinutes);
  const ouBlocks = ouFullBlocks + (ouRemainderPairs > 0 ? 1 : 0);
  const ou: Omit<Step, 'index' | 'total'>[] = [ouWarm];
  let rep = 0;
  for (let block = 0; block < ouFullBlocks; block++) {
    for (let p = 0; p < blockPairs; p++, rep++) {
      ou.push(step(`Under · ${rep + 1}`, 2, watts(95), `ou-under-${rep}`));
      ou.push(step(`Over · ${rep + 1}`, 1, watts(105), `ou-over-${rep}`));
    }
    ou.push(step(`Recovery · Block ${block + 1}`, recovery, watts(55), `ou-recovery-${block}`));
  }
  for (let p = 0; p < ouRemainderPairs; p++, rep++) {
    ou.push(step(`Under · ${rep + 1}`, 2, watts(95), `ou-under-${rep}`));
    ou.push(step(`Over · ${rep + 1}`, 1, watts(105), `ou-over-${rep}`));
  }
  ou.push(ouCool);

  // ---- Sweet Spot ---------------------------------------------------------
  // Warm-up + cool-down scale with the slot. Work unit = 10 min at 90% + 5 min
  // recovery; scale blocks to fill remaining time without exceeding it.
  const ssWarm = step('Warm-up', warmup, watts(60), 'ss-warm');
  const ssCool = step('Cool-down', cooldown, watts(45), 'ss-cool');
  const ssWorkMinutes = Math.max(0, availableMinutes - warmup - cooldown);
  const ssUnit = 15; // 10 work + 5 recovery
  const ssFullBlocks = Math.floor(ssWorkMinutes / ssUnit);
  const ssRemainder = ssWorkMinutes - ssFullBlocks * ssUnit;
  const ssBlocks = ssFullBlocks + (ssRemainder >= 10 ? 1 : 0);
  const ss: Omit<Step, 'index' | 'total'>[] = [ssWarm];
  for (let block = 0; block < ssFullBlocks; block++) {
    ss.push(step(`Sweet spot · ${block + 1}/${ssBlocks}`, 10, watts(90), `ss-work-${block}`));
    ss.push(step('Recovery', 5, watts(55), `ss-recovery-${block}`));
  }
  if (ssBlocks > ssFullBlocks) ss.push(step(`Sweet spot · ${ssBlocks}/${ssBlocks}`, 10, watts(90), `ss-work-final`));
  ss.push(ssCool);

  // ---- Z2 Long ------------------------------------------------------------
  // Warm-up + cool-down scale with the slot; endurance fills the rest.
  const z2Warm = step('Warm-up · easy build', warmup, watts(55), 'z2-warm');
  const z2Cool = step('Cool-down', cooldown, watts(50), 'z2-cool');
  const z2: Omit<Step, 'index' | 'total'>[] = [
    z2Warm,
    step('Endurance · Zone 2', Math.max(1, availableMinutes - warmup - cooldown), watts(65), 'z2-main'),
    z2Cool
  ];

  const render = (id: WorkoutTemplateId, name: string, description: string, steps: Omit<Step, 'index' | 'total'>[]) => {
    const finalized = finish(steps);
    return { id, name, description, steps: finalized, durationMinutes: duration(finalized) };
  };

  return [
    render('over-under', 'Over/Under', `${ouBlocks} × 4 min blocks of 2:1 (under/over) at 95/105% FTP. Scales to your time.`, ou),
    render('sweet-spot', 'Sweet Spot', `${ssBlocks} × 10 min at 90% FTP with easy recoveries. Scales to your time.`, ss),
    render('z2-long', 'Z2 Long Ride', 'Steady aerobic endurance. Fills the whole slot with a fixed warm-up and cool-down.', z2)
  ];
}