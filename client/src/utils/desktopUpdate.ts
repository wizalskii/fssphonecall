/** What the server says about desktop app versions. Mirrors the Worker's `/desktop/version` reply. */
export interface DesktopRelease {
  latest: string | null;
  minimum: string | null;
  required: boolean;
  downloads: { windows: string; mac: string } | null;
}

export type UpdateStep =
  /** Nothing to do. */
  | 'none'
  /** Install now without asking. Only happens as the app opens, so it can't cut off a call. */
  | 'install'
  /** A newer version is ready, and the user chooses when to restart. */
  | 'offer'
  /** This copy is too old to use. */
  | 'require';

export interface UpdateFacts {
  /** The server says this copy is older than the minimum version. */
  required: boolean;
  /** The app found a newer version it can install itself. */
  available: boolean;
  /** The check is the one made as the app opens. */
  atLaunch: boolean;
  /** This copy already tried to install that version once and is still here. */
  alreadyTried: boolean;
}

/** Decides what to do about an update. */
export function updateStep({ required, available, atLaunch, alreadyTried }: UpdateFacts): UpdateStep {
  if (!required && !available) return 'none';
  // One automatic try per version. If it didn't take, the user gets a button instead of a loop.
  if (available && atLaunch && !alreadyTried) return 'install';
  return required ? 'require' : 'offer';
}

/** The installer for this computer. */
export function installerFor(release: DesktopRelease | null, userAgent: string): string | null {
  if (!release?.downloads) return null;
  return /Mac/i.test(userAgent) ? release.downloads.mac : release.downloads.windows;
}

/** Reads the server's reply, ignoring anything that isn't the expected shape. */
export function parseRelease(data: unknown): DesktopRelease | null {
  if (!data || typeof data !== 'object') return null;
  const { latest, minimum, required, downloads } = data as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === 'string' ? value : null);
  const links = downloads as { windows?: unknown; mac?: unknown } | null | undefined;
  const isLink = (value: unknown): value is string => typeof value === 'string' && value.startsWith('https://');
  return {
    latest: text(latest),
    minimum: text(minimum),
    required: required === true,
    downloads: links && isLink(links.windows) && isLink(links.mac) ? { windows: links.windows, mac: links.mac } : null,
  };
}
