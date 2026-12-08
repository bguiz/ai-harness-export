import { claudeCode } from './claude-code/index.js';

/**
 * Registered harness adapters, in priority order.
 * @type {import('../types.js').Adapter[]}
 */
export const adapters = [claudeCode];

/**
 * First adapter whose detect() accepts the project dir, or null.
 * @param {string} projectDir
 * @returns {Promise<import('../types.js').Adapter | null>}
 */
export async function pickAdapter(projectDir) {
  for (const adapter of adapters) {
    if (await adapter.detect(projectDir)) return adapter;
  }
  return null;
}
