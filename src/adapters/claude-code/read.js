import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

/**
 * Streams the JSON objects of a jsonl file one line at a time. Malformed lines are counted in
 * `report.skippedLines` and otherwise ignored, so large files never load into memory at once.
 * @param {string} file absolute path
 * @param {import('../../types.js').ParseReport} report
 * @returns {AsyncGenerator<Record<string, unknown>>}
 */
export async function* readEntries(file, report) {
  const lines = createInterface({
    input: createReadStream(file, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });
  for await (const line of lines) {
    if (line.trim() === '') continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      report.skippedLines += 1;
      continue;
    }
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      report.skippedLines += 1;
      continue;
    }
    yield /** @type {Record<string, unknown>} */ (entry);
  }
}
