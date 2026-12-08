#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { HELP, parseArgs, readVersion } from './src/args.js';
import { UserError } from './src/errors.js';
import { run } from './src/run.js';

/**
 * Prefer $PWD (as the shell reports it) when it names the same directory as the process cwd.
 * @returns {string}
 */
function projectDir() {
  const pwd = process.env.PWD;
  if (pwd) {
    try {
      if (realpathSync(pwd) === realpathSync(process.cwd())) return pwd;
    } catch {
      // fall through to cwd
    }
  }
  return process.cwd();
}

async function main() {
  const args = parseArgs(process.argv.slice(2), { isTTY: process.stdin.isTTY === true });
  if ('help' in args) {
    process.stdout.write(HELP);
    return;
  }
  if ('version' in args) {
    process.stdout.write(`${readVersion()}\n`);
    return;
  }
  const { paths } = await run({
    mode: args.mode,
    projectDir: projectDir(),
    includeTools: args.includeTools,
    includeThinking: args.includeThinking,
  });
  for (const path of paths) process.stdout.write(`${path}\n`);
}

main().catch((err) => {
  if (err instanceof UserError) {
    process.stderr.write(`${err.message}\n`);
    process.exitCode = err.exitCode;
  } else {
    process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
    if (process.env.DEBUG) process.stderr.write(`${err?.stack ?? ''}\n`);
    process.exitCode = 1;
  }
});
