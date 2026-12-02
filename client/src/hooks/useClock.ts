import { useEffect, useState } from 'react';

/** The current time, updated every second. */
export function useClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Zulu (UTC) time, such as 01:09Z. Every time in the app is shown this way. */
export function formatTime(date: Date, seconds = false): string {
  const time = `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
  return `${time}${seconds ? `:${pad(date.getUTCSeconds())}` : ''}Z`;
}

/** The Zulu date, so it matches the time beside it. */
export function formatDate(date: Date, options: Intl.DateTimeFormatOptions): string {
  return date.toLocaleDateString([], { ...options, timeZone: 'UTC' });
}
