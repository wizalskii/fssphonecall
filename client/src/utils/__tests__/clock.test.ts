import { describe, expect, it } from 'vitest';
import { formatDate, formatTime } from '../../hooks/useClock';

describe('Zulu time', () => {
  it('shows UTC hours and minutes with a Z', () => {
    expect(formatTime(new Date('2026-12-02T01:09:45Z'))).toBe('01:09Z');
    expect(formatTime(new Date('2026-12-02T23:59:59Z'))).toBe('23:59Z');
    expect(formatTime(new Date('2026-12-02T18:05:00-07:00'))).toBe('01:05Z');
  });

  it('adds seconds when asked', () => {
    expect(formatTime(new Date('2026-12-02T01:09:05Z'), true)).toBe('01:09:05Z');
  });

  it('uses the UTC date', () => {
    expect(formatDate(new Date('2026-12-02T18:05:00-07:00'), { day: 'numeric' })).toBe('3');
  });
});
