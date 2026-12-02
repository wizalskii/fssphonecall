/** The update manifest the release workflow writes. The desktop app's updater reads it. */
export const MANIFEST_FILE = 'latest.json';

const RELEASE_FILE = /^vFSS-Phone(-Setup)?-\d{1,4}(\.\d{1,4}){1,2}\.(exe|dmg|app\.tar\.gz)$/;
const VERSION = /^\d{1,4}(\.\d{1,4}){1,2}$/;

/** Only the manifest and numbered release files are served. Trial builds are not. */
export function isReleaseFile(name: string): boolean {
  return name === MANIFEST_FILE || RELEASE_FILE.test(name);
}

export function isVersion(value: unknown): value is string {
  return typeof value === 'string' && VERSION.test(value);
}

/** Negative if a is older than b. A missing third part counts as 0, so 1.67 equals 1.67.0. */
export function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

export interface DesktopRelease {
  /** Newest published version, or null if nothing is published. */
  latest: string | null;
  /** Oldest version still allowed to run, or null if every version is. */
  minimum: string | null;
  /** The copy that asked is older than the minimum and must update. */
  required: boolean;
  /** Installers for people whose copy can't update itself. */
  downloads: { windows: string; mac: string } | null;
}

/**
 * What a running copy needs to know. `manifest` is the published update manifest, `minimum`
 * is the DESKTOP_MIN_VERSION setting, and `base` is where the release files are served.
 */
export function describeRelease(manifest: unknown, minimum: unknown, current: unknown, base: string): DesktopRelease {
  const published = (manifest as { version?: unknown } | null)?.version;
  const latest = isVersion(published) ? published : null;
  const floor = isVersion(minimum) ? minimum : null;
  // Installer names use the version as tagged, which may have two parts (1.67) or three
  const tagged = (manifest as { tag?: unknown } | null)?.tag;
  const name = isVersion(tagged) ? tagged : latest;
  return {
    latest,
    minimum: floor,
    required: Boolean(floor && isVersion(current) && compareVersions(current, floor) < 0),
    downloads: name
      ? { windows: `${base}/vFSS-Phone-Setup-${name}.exe`, mac: `${base}/vFSS-Phone-${name}.dmg` }
      : null,
  };
}
