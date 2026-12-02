import type { VatsimUser } from '@fssphone/shared';

/** True if this is a real VATSIM CID and the rating is a whole number. Doesn't check what the rating allows. */
export function hasValidIdentity(user: { cid?: unknown; rating?: unknown } | null | undefined): boolean {
  return typeof user?.cid === 'string' && /^[1-9]\d{0,9}$/.test(user.cid) && Number.isInteger(user.rating);
}

/** Reads the user from a verified token. Returns null if any details are missing or invalid. */
export function parseUser(data: Record<string, unknown>): VatsimUser | null {
  const { cid, name, rating, ratingShort, ratingLong } = data;
  if (!hasValidIdentity({ cid, rating })) return null;
  if (typeof name !== 'string' || typeof ratingShort !== 'string' || typeof ratingLong !== 'string') return null;
  return { cid: cid as string, name, rating: rating as number, ratingShort, ratingLong };
}

/** Reads the user from VATSIM's /api/user response. Returns null if it can't be trusted. */
export function parseVatsimResponse(body: unknown): VatsimUser | null {
  const data = (body as {
    data?: {
      cid?: unknown;
      personal?: { name_full?: unknown };
      vatsim?: { rating?: { id?: unknown; short?: unknown; long?: unknown } };
    };
  } | null)?.data;
  const rating = data?.vatsim?.rating;
  // VATSIM's docs show the CID as text, but its data feed uses a number
  const cid = typeof data?.cid === 'number' ? String(data.cid) : data?.cid;
  return parseUser({
    cid,
    name: data?.personal?.name_full ?? cid,
    rating: rating?.id,
    ratingShort: rating?.short,
    ratingLong: rating?.long,
  });
}
