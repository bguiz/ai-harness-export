import { describe, expect, it } from 'vitest';
import { humanTime } from '../src/time.js';

// Tuesday 8 Dec 2026, 10:00 UTC (18:00 in Singapore).
const NOW = new Date('2026-12-08T10:00:00.000Z');
const SG = 'Asia/Singapore';
// 16:30 UTC on 8 Dec, which is 00:30 on 9 Dec in Singapore.
const LATE_NOW = new Date('2026-12-08T16:30:00.000Z');

describe('humanTime, Singapore (GMT+8)', () => {
  it('says Today with a 12-hour clock for the same calendar day', () => {
    // 07:05 UTC is 15:05 in Singapore on 8 Dec.
    expect(humanTime('2026-12-08T07:05:00.000Z', NOW, SG)).toBe('Today 3:05pm GMT+8');
  });

  it('says Yesterday for the previous calendar day', () => {
    // 14:21 UTC on 7 Dec is 22:21 in Singapore.
    expect(humanTime('2026-12-07T14:21:00.000Z', NOW, SG)).toBe('Yesterday 10:21pm GMT+8');
  });

  it('uses the weekday name for 2 to 6 days ago', () => {
    // 02:21 UTC on Fri 4 Dec is 10:21 in Singapore. Four days before Tuesday.
    expect(humanTime('2026-12-04T02:21:00.000Z', NOW, SG)).toBe('Fri 10:21am GMT+8');
  });

  it('switches to a date at 6 days ago and 7 days ago', () => {
    // 6 days ago: Wed 2 Dec, still a weekday.
    expect(humanTime('2026-12-02T02:21:00.000Z', NOW, SG)).toBe('Wed 10:21am GMT+8');
    // 7 days ago: Tue 1 Dec, shown as a date.
    expect(humanTime('2026-12-01T02:21:00.000Z', NOW, SG)).toBe('1 Dec 10:21am GMT+8');
  });

  it('shows a date without the year when it is in the same year', () => {
    expect(humanTime('2026-11-12T14:21:00.000Z', NOW, SG)).toBe('12 Nov 10:21pm GMT+8');
  });

  it('adds the year when it differs from the current year', () => {
    expect(humanTime('2025-11-12T14:21:00.000Z', NOW, SG)).toBe('12 Nov 2025 10:21pm GMT+8');
  });

  it('renders midnight as 12am and noon as 12pm, with no leading zero on the hour', () => {
    // 16:10 UTC on 8 Dec is 00:10 on 9 Dec in Singapore. Against LATE_NOW (00:30 on 9 Dec there) it is Today.
    expect(humanTime('2026-12-08T16:10:00.000Z', LATE_NOW, SG)).toBe('Today 12:10am GMT+8');
    // 04:00 UTC on 8 Dec is 12:00 noon in Singapore.
    expect(humanTime('2026-12-08T04:00:00.000Z', NOW, SG)).toBe('Today 12:00pm GMT+8');
  });
});

describe('humanTime, day boundaries are judged in the target zone', () => {
  it('treats 23:50 Singapore on 8 Dec as Yesterday when it is 00:30 on 9 Dec there', () => {
    // 15:50 UTC on 8 Dec.
    expect(humanTime('2026-12-08T15:50:00.000Z', LATE_NOW, SG)).toBe('Yesterday 11:50pm GMT+8');
  });

  it('treats the same instant as Today in UTC, where the calendar day has not rolled over', () => {
    expect(humanTime('2026-12-08T15:50:00.000Z', LATE_NOW, 'UTC')).toBe('Today 3:50pm UTC');
  });

  it('says Today for an instant just after local midnight in the target zone', () => {
    // 16:10 UTC on 8 Dec is 00:10 on 9 Dec in Singapore, the same local day as LATE_NOW.
    expect(humanTime('2026-12-08T16:10:00.000Z', LATE_NOW, SG)).toBe('Today 12:10am GMT+8');
  });

  it('reads that same instant as Today in UTC, where both times are still 8 Dec', () => {
    expect(humanTime('2026-12-08T16:10:00.000Z', LATE_NOW, 'UTC')).toBe('Today 4:10pm UTC');
  });
});

describe('humanTime, UTC zone', () => {
  it('uses the UTC zone name and day comparison', () => {
    expect(humanTime('2026-12-07T22:21:00.000Z', NOW, 'UTC')).toBe('Yesterday 10:21pm UTC');
  });
});

describe('humanTime, invalid input', () => {
  it('does not throw for an unparseable date string', () => {
    expect(humanTime('not a date', NOW, SG)).toBe('unknown time');
  });

  it('accepts a Date object as well as an ISO string', () => {
    expect(humanTime(new Date('2026-12-08T07:05:00.000Z'), NOW, SG)).toBe('Today 3:05pm GMT+8');
  });
});
