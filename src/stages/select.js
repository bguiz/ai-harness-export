/**
 * Chooses sessions to export: 'all', 'latest', or 'interactive' (the clack picker).
 */

import { pick as realPick } from '../ui/picker.js';

/**
 * @typedef {(sessions: import('../types.js').SessionInfo[]) => Promise<import('../types.js').SessionInfo[] | null>} PickFn
 */

/**
 * @param {import('../types.js').SessionInfo[]} sessions newest first
 * @param {import('../types.js').SelectOptions} options
 * @param {{ pick?: PickFn }} [deps] injectable picker for tests; defaults to the clack picker
 * @returns {Promise<import('../types.js').SessionInfo[]>} chosen sessions; `[]` when cancelled or nothing chosen
 */
export async function select(sessions, options, deps = {}) {
  if (options.mode === 'all') return sessions.slice();
  if (options.mode === 'latest') return sessions.slice(0, 1);
  if (options.mode === 'interactive') {
    const pick = deps.pick ?? ((list) => realPick(list));
    const chosen = await pick(sessions);
    // A cancel has already been announced by the picker, so only the empty choice is reported here.
    if (chosen === null) return [];
    if (chosen.length === 0) {
      process.stderr.write('Nothing selected.\n');
      return [];
    }
    return chosen;
  }
  throw new Error(`Selection mode "${options.mode}" is not implemented yet`);
}
