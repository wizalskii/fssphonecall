import type { AuditEntry } from '@fssphone/shared';

/** "2 min 5 s" for a call's length. */
export function formatDuration(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  if (whole < 60) return `${whole} s`;
  const minutes = Math.floor(whole / 60);
  if (minutes < 60) return `${minutes} min ${whole % 60} s`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** What happened, in words. The CIDs involved are shown in their own columns. */
export function describeEntry(entry: AuditEntry): string {
  const at = entry.position ? ` ${entry.position}` : '';
  switch (entry.event) {
    case 'sign-on': return `Signed on as${at || ' a controller'}`;
    case 'sign-off': return `Signed off${at}`;
    case 'call': return `Called${at || ' a controller'}`;
    case 'callback': return 'Called a pilot back';
    case 'answered': return 'Answered';
    case 'declined': return 'Declined the call';
    case 'ended': return entry.seconds === undefined ? 'Call ended' : `Call ended after ${formatDuration(entry.seconds)}`;
    case 'kicked': return 'Disconnected';
    case 'banned': return 'Banned';
    case 'unbanned': return 'Removed the ban on';
    case 'allowed': return 'Added to the controller list';
    case 'disallowed': return 'Removed from the controller list';
  }
}

/** Extra details for the last column. */
export function entryDetails(entry: AuditEntry): string {
  return [entry.shownAs ? `Shown as CID ${entry.shownAs} (test ID)` : '', entry.note ?? ''].filter(Boolean).join('. ');
}
