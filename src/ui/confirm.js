/**
 * Yes/no question for the interactive run (clack confirm). Written to stderr, like the picker.
 */

import { confirm, isCancel } from '@clack/prompts';

/**
 * Asks a yes/no question with Yes as the default (Enter accepts it).
 * Cancelling (ctrl+c or escape) counts as No and prints nothing further.
 * @param {string} message
 * @returns {Promise<boolean>} true only for an explicit Yes
 */
export async function confirmYes(message) {
  const answer = await confirm({
    message,
    initialValue: true,
    output: process.stderr,
    input: process.stdin,
  });
  if (isCancel(answer)) return false;
  return answer === true;
}
