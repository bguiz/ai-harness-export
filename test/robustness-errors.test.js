import { describe, expect, it } from 'vitest';
import { fsUserError, UserError } from '../src/errors.js';

/** @param {string} code @param {string} [message] */
const errno = (code, message = `${code}: something`) => Object.assign(new Error(message), { code, path: '/x/y' });

describe('fsUserError', () => {
  it.each([
    ['EACCES', 'permission denied'],
    ['EPERM', 'permission denied'],
    ['EROFS', 'the file system is read-only'],
    ['ENOTDIR', 'a part of the path is not a directory'],
    ['EEXIST', 'something else is in the way'],
    ['ENOENT', 'it no longer exists'],
    ['ENOSPC', 'the disk is full'],
  ])('translates %s into a plain reason', (code, reason) => {
    const out = fsUserError(errno(code), { action: 'write to', path: '/x/y' });
    expect(out).toBeInstanceOf(UserError);
    expect(out.message).toBe(`Cannot write to /x/y: ${reason}.`);
  });

  it('exits with code 1', () => {
    const out = /** @type {UserError} */ (fsUserError(errno('EACCES'), { action: 'read', path: '/x' }));
    expect(out.exitCode).toBe(1);
  });

  it('appends the hint after the reason', () => {
    const out = fsUserError(errno('EACCES'), { action: 'read', path: '/x', hint: 'Check permissions.' });
    expect(out.message).toBe('Cannot read /x: permission denied. Check permissions.');
  });

  it('falls back to the original message for an unknown errno code', () => {
    const out = fsUserError(errno('EWEIRD', 'EWEIRD: odd thing'), { action: 'read', path: '/x' });
    expect(out.message).toBe('Cannot read /x: EWEIRD: odd thing.');
  });

  it('returns non-errno errors unchanged so the caller can rethrow them', () => {
    const plain = new TypeError('bug in our code');
    expect(fsUserError(plain, { action: 'read', path: '/x' })).toBe(plain);
  });

  it('wraps non-Error values that carry no code as Errors', () => {
    const out = fsUserError('boom', { action: 'read', path: '/x' });
    expect(out).toBeInstanceOf(Error);
    expect(out).not.toBeInstanceOf(UserError);
    expect(out.message).toBe('boom');
  });
});
