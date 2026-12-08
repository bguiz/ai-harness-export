/**
 * Interactive chat picker: a thin wrapper over @clack/prompts multiselect.
 * Everything UI goes to stderr; stdout stays free for exported paths.
 */

import { cancel, isCancel, multiselect } from '@clack/prompts';
import { toOptions } from './options.js';

/** Rows kept free above and below the list (message, footer, prompt, margin). */
const ROW_RESERVE = 8;
/** Smallest list window the picker asks for. Clack itself clamps the window to at least 5. */
const MIN_MAX_ITEMS = 3;

/**
 * `value` as a whole number of cells when it is a positive finite number; otherwise `fallback`.
 * A pty with no window size reports 0 columns or rows, and missing sizes are undefined.
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
export function dimension(value, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const whole = Math.floor(value);
  return whole > 0 ? whole : fallback;
}

export const PICKER_MESSAGE = 'Select chats to export (space toggles, enter confirms)';

/**
 * Lets the user choose sessions from `sessions` with the keyboard.
 *
 * The clack UI is written to `process.stderr`, so stdout is left for exported paths.
 * On cancel (ctrl+c or escape) the picker prints `Cancelled.` to stderr and returns `null`.
 * Otherwise it returns the chosen sessions in their listed order. An empty array means nothing
 * was chosen. Nothing is printed for an empty choice; the caller decides what to say.
 *
 * @param {import('../types.js').SessionInfo[]} sessions newest first, as listed
 * @param {{ now?: Date, tz?: string, columns?: number, rows?: number }} [opts]
 *   `columns` and `rows` must be positive numbers to be used. Otherwise they fall back to the stderr
 *   size, and then to 80 and 24. `now` and `tz` are passed to the label builder.
 * @returns {Promise<import('../types.js').SessionInfo[] | null>} chosen sessions, or `null` if cancelled
 */
export async function pick(sessions, opts = {}) {
  const columns = dimension(opts.columns, dimension(process.stderr.columns, 80));
  const rows = dimension(opts.rows, dimension(process.stderr.rows, 24));
  const options = toOptions(sessions, { now: opts.now, tz: opts.tz, columns });
  const maxItems = Math.max(MIN_MAX_ITEMS, rows - ROW_RESERVE);

  const chosen = await multiselect({
    message: PICKER_MESSAGE,
    options,
    required: false,
    maxItems,
    output: process.stderr,
    input: process.stdin,
  });

  if (isCancel(chosen)) {
    // clack's cancel() writes to stdout unless told otherwise; keep it on stderr.
    cancel('Cancelled.', { output: process.stderr });
    return null;
  }

  const picked = new Set(/** @type {string[]} */ (chosen));
  return sessions.filter((s) => picked.has(s.id));
}
