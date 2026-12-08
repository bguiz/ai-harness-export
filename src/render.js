/**
 * Renders one message as a block: "[label]\n" + text + "\n\n". Pure.
 *
 * Labels:
 * - kind 'text' (default): "[user]" or "[assistant]", exactly as original_script.sh writes them.
 * - kind 'thinking': "[<role>:thinking]", for example "[assistant:thinking]".
 * - kind 'tool': "[<role>:tool]", for example "[assistant:tool]" for a tool call or "[user:tool]"
 *   for a tool result (the role of the entry that carries the block).
 *
 * @param {import('./types.js').Message} message
 * @returns {string}
 */
export function renderMessage(message) {
  const label = message.kind === 'text' || message.kind === undefined ? message.role : `${message.role}:${message.kind}`;
  return `[${label}]\n${message.text}\n\n`;
}
