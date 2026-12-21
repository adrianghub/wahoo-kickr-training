/**
 * OpenBikeControl (OBC) protocol primitives.
 *
 * A controller (or a bridge like Swift Click exposing one) reports button
 * presses as a binary message: byte 0 = message type (0x01 = button state),
 * then (buttonId, state) pairs. We subscribe to the Button State
 * characteristic over Web Bluetooth and map standard button IDs onto the app's
 * trainer commands.
 *
 * Spec: https://openbikecontrol.org/protocol
 */

export const OBC_SERVICE = 'd273f680-d548-419d-b9d1-fa0472345229';
export const OBC_BUTTON_STATE = 'd273f681-d548-419d-b9d1-fa0472345229';
export const OBC_HAPTIC = 'd273f682-d548-419d-b9d1-fa0472345229';
export const OBC_APP_INFO = 'd273f683-d548-419d-b9d1-fa0472345229';

/** A single decoded control report from a button state message. */
export interface ObcInput {
  buttonId: number;
  /** 0x00 released, 0x01 pressed, or an analog value for analog controls. */
  state: number;
}

/** Decode a raw OBC Button State message into its (buttonId, state) pairs. */
export function parseObcButtonReports(data: DataView): ObcInput[] {
  if (!data || data.byteLength < 3) return [];
  if (data.getUint8(0) !== 0x01) return []; // not a button state message
  const reports: ObcInput[] = [];
  for (let i = 1; i + 1 < data.byteLength; i += 2) {
    reports.push({ buttonId: data.getUint8(i), state: data.getUint8(i + 1) });
  }
  return reports;
}

/** Standard OBC button IDs we act on. */
export const OBC_SHIFT_UP = 0x01;
export const OBC_SHIFT_DOWN = 0x02;
export const OBC_DIFF_UP = 0x30;       // increase difficulty / ERG power
export const OBC_DIFF_DOWN = 0x31;     // decrease difficulty / ERG power
export const OBC_SKIP = 0x32;          // skip interval
export const OBC_PAUSE = 0x33;
export const OBC_RESUME = 0x34;
export const OBC_SELECT = 0x14;        // select / confirm

/** Names for the button IDs we handle (for the mapping UI). */
export const OBC_BUTTON_LABELS: Record<number, string> = {
  [OBC_SHIFT_UP]: 'Shift up',
  [OBC_SHIFT_DOWN]: 'Shift down',
  [OBC_DIFF_UP]: 'Increase difficulty',
  [OBC_DIFF_DOWN]: 'Decrease difficulty',
  [OBC_SKIP]: 'Skip interval',
  [OBC_PAUSE]: 'Pause',
  [OBC_RESUME]: 'Resume',
  [OBC_SELECT]: 'Select',
};

export const OBC_HUD_TOGGLE = 0x44;
export const CLICK_ACTIONS: Record<number, string> = {
  [OBC_SHIFT_UP]: 'Shift Up',
  [OBC_SHIFT_DOWN]: 'Shift Down',
  [OBC_SKIP]: 'Skip Interval',
  [OBC_PAUSE]: 'Pause',
  [OBC_RESUME]: 'Resume',
  [OBC_HUD_TOGGLE]: 'HUD Toggle',
};

const APP_ID = 'kickr-interval-coach';
const APP_VERSION = '0.1.0';
/** Button IDs this app acts on (announced to the device). */
const SUPPORTED_BUTTONS = [0x01, 0x02, 0x14, 0x30, 0x31, 0x32, 0x33, 0x34];

/** Build the App Information message: [0x04, version, appIdLen, appId..., versionLen, version..., count, buttons...]. */
export function buildAppInfo(buttons = SUPPORTED_BUTTONS, profile = APP_ID): number[] {
  const appId = [...new TextEncoder().encode(profile)];
  const version = [...new TextEncoder().encode(APP_VERSION)];
  return [0x04, 0x01, appId.length, ...appId, version.length, ...version, buttons.length, ...buttons];
}