/**
 * Error with a user-facing message and a process exit code. Anything else is treated as an unexpected failure.
 */
export class UserError extends Error {
  /**
   * @param {string} message
   * @param {number} [exitCode=1] 1 for runtime/user errors, 2 for usage errors
   */
  constructor(message, exitCode = 1) {
    super(message);
    this.name = 'UserError';
    this.exitCode = exitCode;
  }
}

/** Plain-English reasons for the errno codes a user can plausibly hit. */
const REASONS = {
  EACCES: 'permission denied',
  EPERM: 'permission denied',
  EROFS: 'the file system is read-only',
  ENOTDIR: 'a part of the path is not a directory',
  EEXIST: 'something else is in the way',
  ENOENT: 'it no longer exists',
  ENOSPC: 'the disk is full',
};

/**
 * Translates a Node filesystem error into a UserError (exit code 1). The message says what failed,
 * which path, why, and what to do. Errors without an errno `code` are not filesystem errors, so they
 * are returned unchanged for the caller to rethrow.
 *
 * @param {unknown} err
 * @param {{ action: string, path: string, hint?: string }} context e.g. action 'read the chat folder'
 * @returns {Error} a UserError for errno errors, otherwise `err` itself
 */
export function fsUserError(err, { action, path, hint }) {
  const code = /** @type {NodeJS.ErrnoException} */ (err)?.code;
  if (typeof code !== 'string') return err instanceof Error ? err : new Error(String(err));
  const reason = REASONS[code] ?? (err instanceof Error ? err.message : code);
  const tail = hint ? ` ${hint}` : '';
  return new UserError(`Cannot ${action} ${path}: ${reason}.${tail}`, 1);
}
