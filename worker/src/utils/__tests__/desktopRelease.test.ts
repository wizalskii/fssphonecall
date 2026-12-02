import { describe, it, expect } from 'vitest';
import { compareVersions, describeRelease, isReleaseFile, isVersion } from '../desktopRelease';

const BASE = 'https://example.test/desktop';

describe('release files', () => {
  it('serves the manifest and numbered release files', () => {
    for (const name of ['latest.json', 'vFSS-Phone-Setup-1.67.exe', 'vFSS-Phone-1.68.2.dmg', 'vFSS-Phone-1.68.app.tar.gz']) {
      expect(isReleaseFile(name)).toBe(true);
    }
  });

  it('refuses trial builds, signatures and anything else', () => {
    for (const name of ['vFSS-Phone-Setup-dev.exe', 'vFSS-Phone-Setup-1.67.exe.sig', '../latest.json', 'secrets.txt', '', 'vFSS-Phone-1.dmg', 'vFSS-Phone-Setup-1.67.exe/x']) {
      expect(isReleaseFile(name)).toBe(false);
    }
  });
});

describe('versions', () => {
  it('accepts two or three numeric parts', () => {
    expect(isVersion('1.67')).toBe(true);
    expect(isVersion('1.67.3')).toBe(true);
    for (const value of ['1', 'v1.67', '1.67.0-beta', '', null, 1.67]) expect(isVersion(value)).toBe(false);
  });

  it('compares by number, not text', () => {
    expect(compareVersions('1.9.0', '1.10.0')).toBeLessThan(0);
    expect(compareVersions('2.0.0', '1.99.9')).toBeGreaterThan(0);
    expect(compareVersions('1.67', '1.67.0')).toBe(0);
    expect(compareVersions('1.67.0', '1.67.1')).toBeLessThan(0);
  });
});

describe('describeRelease', () => {
  const manifest = { version: '1.68.0', tag: '1.68' };

  it('requires an update for copies older than the minimum', () => {
    expect(describeRelease(manifest, '1.68', '1.67.0', BASE)).toEqual({
      latest: '1.68.0',
      minimum: '1.68',
      required: true,
      downloads: { windows: `${BASE}/vFSS-Phone-Setup-1.68.exe`, mac: `${BASE}/vFSS-Phone-1.68.dmg` },
    });
  });

  it('does not require one at or above the minimum', () => {
    expect(describeRelease(manifest, '1.68', '1.68.0', BASE).required).toBe(false);
    expect(describeRelease(manifest, '1.68', '1.70.0', BASE).required).toBe(false);
  });

  it('requires nothing without a valid minimum or a valid current version', () => {
    expect(describeRelease(manifest, '', '1.0.0', BASE).required).toBe(false);
    expect(describeRelease(manifest, undefined, '1.0.0', BASE).minimum).toBeNull();
    expect(describeRelease(manifest, 'soon', '1.0.0', BASE).required).toBe(false);
    expect(describeRelease(manifest, '1.68', null, BASE).required).toBe(false);
    expect(describeRelease(manifest, '1.68', '<script>', BASE).required).toBe(false);
  });

  it('copes with nothing published', () => {
    expect(describeRelease(null, '1.68', '1.67.0', BASE)).toEqual({ latest: null, minimum: '1.68', required: true, downloads: null });
    expect(describeRelease({ version: 'nope' }, '', '1.67.0', BASE).latest).toBeNull();
  });

  it('names the installers by the manifest version when there is no tag', () => {
    expect(describeRelease({ version: '1.69.1' }, '', '1.69.1', BASE).downloads?.windows).toBe(`${BASE}/vFSS-Phone-Setup-1.69.1.exe`);
  });
});
