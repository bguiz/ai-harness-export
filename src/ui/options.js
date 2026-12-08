/**
 * SessionInfo -> @clack/prompts multiselect options (pure).
 *
 * Each option is `{ value: id, label }`. The label is the chat's start time, two spaces, and its
 * first user line, sanitised to one line and truncated to fit the row. clack's multiselect has a fixed
 * footer and no per-option text, so the last assistant line is not shown in the picker.
 * SessionInfo.lastAssistantLine is still produced by the adapter.
 */

import { humanTime } from '../time.js';

/** Shown when a line is empty after sanitising. */
export const NO_TEXT = '(no text)';

/**
 * Columns clack's multiselect subtracts from the terminal width before wrapping an option row.
 * Source: @clack/prompts dist/index.mjs, multiselect render(), default branch:
 *   const i = t ? `${styleText("cyan", S_BAR)}  ` : "";  ...  columnPadding: i.length
 * i.length counts the ANSI colour codes too: a coloured "│  " is 13 characters (\u001b[36m + "│" +
 * \u001b[39m + two spaces). Without colour it is 3. We budget for the coloured case, the wider one.
 * limitOptions() then wraps each option at getColumns(output) - 13. Checked at runtime with FORCE_COLOR=1.
 */
export const CLACK_GUIDE_PADDING = 13;
/** Width of the checkbox marker clack draws before each label ("◻ "). */
const MARKER_WIDTH = 2;

// CSI and OSC sequences, plus two-character ESC sequences. Stripped before control characters.
const ANSI_PATTERN = /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g;
// C0 and C1 controls, plus Unicode line and paragraph separators. Each becomes a space.
const CONTROL_PATTERN = /[\x00-\x1f\x7f-\x9f\u2028\u2029]/g;

/**
 * Display width of one code point: 0 for combining marks, 2 for East Asian wide and emoji, else 1.
 * An approximation of wcwidth. It ignores grapheme clusters such as ZWJ sequences.
 * @param {number} cp
 * @returns {number}
 */
function codePointWidth(cp) {
  if (
    (cp >= 0x0300 && cp <= 0x036f) ||
    (cp >= 0x200b && cp <= 0x200f) ||
    (cp >= 0x20d0 && cp <= 0x20ff) ||
    (cp >= 0xfe00 && cp <= 0xfe0f)
  ) {
    return 0;
  }
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe4f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1f64f) ||
    (cp >= 0x1f900 && cp <= 0x1f9ff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  ) {
    return 2;
  }
  return 1;
}

/**
 * Terminal display width of a string (assumes no control characters).
 * @param {string} text
 * @returns {number}
 */
export function displayWidth(text) {
  let width = 0;
  for (const ch of text) width += codePointWidth(/** @type {number} */ (ch.codePointAt(0)));
  return width;
}

/**
 * Removes ANSI escape sequences, turns control characters and line separators into spaces,
 * collapses whitespace and trims. The result is always a single line with no control characters.
 * @param {string} text
 * @returns {string}
 */
export function sanitizeLine(text) {
  return String(text ?? '')
    .replace(ANSI_PATTERN, '')
    .replace(CONTROL_PATTERN, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Truncates to at most `width` display columns, ending with `…` when it cuts.
 * Never splits a code point, and never returns more than `width` columns.
 * @param {string} text
 * @param {number} width
 * @returns {string}
 */
export function truncate(text, width) {
  if (width <= 0) return '';
  if (displayWidth(text) <= width) return text;
  const budget = width - 1; // room for the ellipsis
  let out = '';
  let used = 0;
  for (const ch of text) {
    const w = codePointWidth(/** @type {number} */ (ch.codePointAt(0)));
    if (used + w > budget) break;
    out += ch;
    used += w;
  }
  return `${out}…`;
}

/**
 * Builds clack multiselect options for the given sessions, in the order given.
 *
 * Width: clack wraps each option at `columns - CLACK_GUIDE_PADDING` (13), and the 2-column marker is
 * part of that, so the label must fit in `columns - 13 - 2` (= `columns - 15`). A longer label is cut
 * with an ellipsis. Columns that are not a positive finite number are treated as 80.
 * Empty or whitespace-only lines become `(no text)`.
 *
 * @param {import('../types.js').SessionInfo[]} sessions
 * @param {{ now?: Date, tz?: string, columns?: number }} [opts]
 * @returns {Array<{ value: string, label: string }>}
 */
export function toOptions(sessions, opts = {}) {
  const now = opts.now ?? new Date();
  const columns = Number.isFinite(opts.columns) && opts.columns > 0 ? Math.floor(opts.columns) : 80;
  const room = Math.max(1, columns - CLACK_GUIDE_PADDING - MARKER_WIDTH);

  return sessions.map((session) => {
    const time = humanTime(session.startedAt, now, opts.tz);
    const first = sanitizeLine(session.firstUserLine) || NO_TEXT;
    return { value: session.id, label: truncate(`${time}  ${first}`, room) };
  });
}
