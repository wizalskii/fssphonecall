import { describe, it, expect } from 'vitest';
import { installerFor, parseRelease, updateStep } from '../desktopUpdate';

const facts = { required: false, available: false, atLaunch: false, alreadyTried: false };

describe('updateStep', () => {
  it('does nothing when the app is current', () => {
    expect(updateStep(facts)).toBe('none');
    expect(updateStep({ ...facts, atLaunch: true })).toBe('none');
  });

  it('installs by itself only as the app opens', () => {
    expect(updateStep({ ...facts, available: true, atLaunch: true })).toBe('install');
    expect(updateStep({ ...facts, available: true, required: true, atLaunch: true })).toBe('install');
  });

  it('never installs by itself while the app is in use', () => {
    expect(updateStep({ ...facts, available: true })).toBe('offer');
    expect(updateStep({ ...facts, available: true, required: true })).toBe('require');
  });

  it('tries a version once, then leaves it to the user', () => {
    expect(updateStep({ ...facts, available: true, atLaunch: true, alreadyTried: true })).toBe('offer');
    expect(updateStep({ ...facts, available: true, required: true, atLaunch: true, alreadyTried: true })).toBe('require');
  });

  it('still requires an update when this copy cannot install one itself', () => {
    expect(updateStep({ ...facts, required: true, atLaunch: true })).toBe('require');
    expect(updateStep({ ...facts, required: true })).toBe('require');
  });
});

describe('parseRelease', () => {
  const downloads = { windows: 'https://example.test/a.exe', mac: 'https://example.test/a.dmg' };

  it('reads a full reply', () => {
    expect(parseRelease({ latest: '1.68.0', minimum: '1.68', required: true, downloads }))
      .toEqual({ latest: '1.68.0', minimum: '1.68', required: true, downloads });
  });

  it('treats anything unexpected as not required', () => {
    expect(parseRelease(null)).toBeNull();
    expect(parseRelease('nope')).toBeNull();
    expect(parseRelease({ required: 'yes', latest: 5 })).toEqual({ latest: null, minimum: null, required: false, downloads: null });
  });

  it('drops links that are not https', () => {
    expect(parseRelease({ required: true, downloads: { windows: 'javascript:alert(1)', mac: downloads.mac } })?.downloads).toBeNull();
  });
});

describe('installerFor', () => {
  const release = { latest: '1.68.0', minimum: null, required: false, downloads: { windows: 'https://example.test/a.exe', mac: 'https://example.test/a.dmg' } };

  it('picks the installer for this computer', () => {
    expect(installerFor(release, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe(release.downloads.mac);
    expect(installerFor(release, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe(release.downloads.windows);
  });

  it('has nothing to offer without a published release', () => {
    expect(installerFor(null, 'Windows')).toBeNull();
    expect(installerFor({ ...release, downloads: null }, 'Windows')).toBeNull();
  });
});
