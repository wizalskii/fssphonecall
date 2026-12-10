import { isSupportedPosition } from '@fssphone/shared';
import { sectorAt } from '../utils/sectors';

export interface Feed {
  pilots: { cid: number; callsign: string; latitude?: number; longitude?: number; altitude?: number }[];
  controllers: { cid: number; callsign: string; facility?: number }[];
}

const FEED_URL = 'https://data.vatsim.net/v3/vatsim-data.json';
/** VATSIM updates the feed about every 15 seconds. */
const FRESH_MS = 15_000;
/** If VATSIM can't be reached, the last copy is still used for this long. */
const USABLE_MS = 120_000;

let saved: { at: number; feed: Feed } | null = null;

/** The VATSIM data feed, or null if it can't be loaded and there is no recent copy. */
export async function loadFeed(now = Date.now(), fetcher: typeof fetch = fetch): Promise<Feed | null> {
  if (saved && now - saved.at < FRESH_MS) return saved.feed;
  try {
    const res = await fetcher(FEED_URL);
    if (!res.ok) throw new Error(`Feed request failed (${res.status})`);
    const data = await res.json() as Partial<Feed> | null;
    if (!Array.isArray(data?.pilots) || !Array.isArray(data?.controllers)) throw new Error('Unexpected feed');
    saved = { at: now, feed: { pilots: data.pilots, controllers: data.controllers } };
    return saved.feed;
  } catch {
    return saved && now - saved.at < USABLE_MS ? saved.feed : null;
  }
}

/** For tests. */
export function forgetFeed(): void {
  saved = null;
}

export type PilotCheck = 'ok' | 'offline' | 'outside';

/** Whether this CID is connected to VATSIM as a pilot and is inside ZLC, Nassau or Miami Oceanic airspace. */
export function checkPilot(feed: Feed, cid: string): PilotCheck {
  const pilot = feed.pilots.find(each => String(each.cid) === cid);
  if (!pilot) return 'offline';
  return sectorAt(pilot.latitude, pilot.longitude, pilot.altitude) === null ? 'outside' : 'ok';
}

/** The supported position this CID is connected to VATSIM as, or null. */
export function positionOf(feed: Feed, cid: string): string | null {
  const controller = feed.controllers.find(each => String(each.cid) === cid && isSupportedPosition(each.callsign));
  return controller?.callsign ?? null;
}
