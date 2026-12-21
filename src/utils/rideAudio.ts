// One shared context lets the finish chord ring out after the workout unmounts.
const preference = 'kickr.rideSounds';
let context: AudioContext | undefined;
export function soundsEnabled() {
  try { return localStorage.getItem(preference) !== 'off'; }
  catch { return true; }
}
let enabled = soundsEnabled();

export function setSounds(enabledNow: boolean) {
  enabled = enabledNow;
  try { localStorage.setItem(preference, enabled ? 'on' : 'off'); } catch { /* Session only. */ }
  if (enabled) {
    prepareAudio();
    playCue('resume');
  } else {
    void context?.close().catch(() => {});
    context = undefined;
  }
}

// Run within the start button gesture, before awaiting Bluetooth or fullscreen.
export function prepareAudio() {
  if (!enabled || typeof AudioContext === 'undefined') return;
  try {
    context ??= new AudioContext({ latencyHint: 'interactive' });
    preloadEffects(context);
    if (context.state !== 'running') void context.resume().catch(() => {});
  } catch { /* Sound is optional. */ }
}

type Cue = 'up' | 'down' | 'zen' | 'standard' | 'pause' | 'resume' | 'interval' | 'skip' | 'finish';

// Offsets in seconds match scripts/ride-fx.py. A single local sprite keeps
// the sounds available offline and avoids a fetch per button.
const samples = { up: 0, down: 1, zen: 2, standard: 3, pause: 4, resume: 5, skip: 6 };
const previous = new Map<Cue, number>();
let effects: AudioBuffer | undefined;
let loading = false;
function preloadEffects(ctx: AudioContext) {
  if (effects || loading || !ctx.decodeAudioData) return;
  loading = true;
  void fetch('./ride-fx.mp3')
    .then(response => response.arrayBuffer())
    .then(bytes => ctx.decodeAudioData(bytes))
    .then(buffer => { effects = buffer; })
    .catch(() => { /* Keep the synthesized cues available offline or during an update. */ })
    .finally(() => { loading = false; });
}

function playSample(ctx: AudioContext, cue: Cue, volume: number) {
  if (!effects || cue === 'interval') return false;
  const source = ctx.createBufferSource();
  const gain = ctx.createGain();
  source.buffer = effects;
  source.connect(gain).connect(ctx.destination);
  source.onended = () => {
    source.disconnect();
    gain.disconnect();
  };
  if (cue === 'finish') {
    gain.gain.value = .48;
    source.start(0, 10, 2.75);
  } else {
    const last = previous.get(cue);
    const variant = last === undefined ? Math.floor(Math.random()*3) : (last + 1 + Math.floor(Math.random()*2)) % 3;
    previous.set(cue, variant);
    gain.gain.value = .63 * volume;
    source.start(0, (samples[cue]*3 + variant)*.4, .39);
  }
  return true;
}

export function playCue(cue: Cue, volume = 1) {
  const ctx = context;
  if (!enabled || !ctx || ctx.state !== 'running') return;
  try {
    if (playSample(ctx, cue, volume)) return;
    const now = ctx.currentTime;
    function tone(hz: number, offset: number, length: number, volume: number,
                  endHz = hz, wave: OscillatorType = 'sine') {
      const start = now + offset;
      const voice = ctx!.createOscillator();
      const gain = ctx!.createGain();
      voice.type = wave;
      voice.frequency.setValueAtTime(hz, start);
      voice.frequency.exponentialRampToValueAtTime(endHz, start + length);
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(volume, start + Math.min(.012, length / 8));
      gain.gain.exponentialRampToValueAtTime(.0001, start + length);
      voice.connect(gain).connect(ctx!.destination);
      voice.onended = () => { voice.disconnect(); gain.disconnect(); };
      voice.start(start);
      voice.stop(start + length);
    }

    switch (cue) {
      case 'up':
      case 'down': {
        // A short mechanical catch followed by a higher or lower detent.
        const up = cue === 'up';
        tone(1550, 0, .027, .045 * volume, 360, 'triangle');
        tone(up ? 920 : 470, .024, .085, .085 * volume, up ? 760 : 310, 'triangle');
        break;
      }
      case 'zen': tone(392, 0, .38, .07, 784); break;
      case 'standard': tone(784, 0, .3, .06, 392); break;
      case 'pause':
      case 'resume':
        tone(cue === 'pause' ? 587 : 392, 0, .18, .07);
        tone(cue === 'pause' ? 392 : 587, .085, .23, .08);
        break;
      case 'skip':
      case 'interval':
        tone(784, 0, .24, .085);
        tone(1046.5, .13, .42, .08);
        break;
      case 'finish':
        [392, 493.88, 587.33, 783.99, 987.77, 1174.66].forEach((hz, i) => {
          tone(hz, i * .105, .86, .085);
          tone(hz * 2, i * .105, .32, .018);
        });
        tone(196, .315, 1.15, .12);
        break;
    }
  } catch { /* Never interrupt trainer control if the audio device disappears. */ }
}
