import { randomUUID } from 'node:crypto';
import { mkdir, open, rename, rm } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { renderMessage } from '../render.js';

/**
 * Writes each selected session to <projectDir>/.ai-chat/<name>.txt.
 *
 * Each file is written to a hidden temporary name in the same directory and renamed into place only
 * after every message has been written. On any failure the temporary file is removed and the error
 * is rethrown, so a half-written export never appears under its final name, and an existing export
 * of the same chat is left as it was. The rename replaces an existing file, so reruns overwrite.
 *
 * @param {import('../types.js').SessionInfo[]} selected
 * @param {Map<string, string>} names session id -> filename
 * @param {import('../types.js').Adapter} adapter
 * @param {import('../types.js').WriteOptions} options
 * @returns {Promise<string[]>} absolute paths written, in selection order
 */
export async function write(selected, names, adapter, options) {
  const outDir = join(resolve(options.projectDir), '.ai-chat');
  await mkdir(outDir, { recursive: true });

  const readOptions = { includeTools: options.includeTools, includeThinking: options.includeThinking };

  /** @type {string[]} */
  const written = [];
  for (const session of selected) {
    const name = names.get(session.id);
    if (!name) throw new Error(`No filename assigned for session ${session.id}`);
    const target = join(outDir, name);
    await writeAtomically(target, adapter.readMessages(session, readOptions, options.report));
    written.push(target);
  }
  return written;
}

/**
 * Renders a message stream into `target` via a temporary file, renamed on success.
 * @param {string} target absolute path of the final file
 * @param {AsyncIterable<import('../types.js').Message>} messages
 * @returns {Promise<void>}
 */
async function writeAtomically(target, messages) {
  const temp = join(dirname(target), `.${basename(target)}.${randomUUID()}.tmp`);
  const handle = await open(temp, 'wx');
  let closed = false;
  try {
    for await (const message of messages) {
      await handle.write(renderMessage(message));
    }
    await handle.close();
    closed = true;
    await rename(temp, target);
  } catch (err) {
    if (!closed) await handle.close().catch(() => {});
    await rm(temp, { force: true }).catch(() => {});
    throw err;
  }
}
