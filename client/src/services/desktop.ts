import { invoke, isTauri } from '@tauri-apps/api/core';
import { getVersion } from '@tauri-apps/api/app';
import { parseRelease, type DesktopRelease } from '../utils/desktopUpdate';

export interface DesktopSettings {
  pttKey: string;
  audioInput: string;
  audioOutput: string;
}

/** True when the client is running inside the desktop app. */
export const isDesktop = isTauri();

export function getDesktopSettings(): Promise<DesktopSettings> {
  return invoke<DesktopSettings>('get_settings');
}

export function setDesktopSetting(key: string, value: string): Promise<void> {
  return invoke('set_setting', { key, value });
}

export function getDesktopVersion(): Promise<string> {
  return getVersion();
}

/** Resolves to the newer version when one is available, otherwise null. */
export function checkForDesktopUpdate(): Promise<string | null> {
  return invoke<string | null>('check_for_updates');
}

/**
 * Downloads and installs the newer version, then restarts the app. Resolves only if there
 * was nothing to install. Rejects if the update failed or this copy can't update itself.
 */
export async function installDesktopUpdate(): Promise<void> {
  await invoke<boolean>('install_update');
}

/** Asks the server which versions are published and whether this copy must update. Null if it can't be reached. */
export async function getDesktopRelease(serverUrl: string, current: string): Promise<DesktopRelease | null> {
  try {
    const res = await fetch(`${serverUrl}/desktop/version?current=${encodeURIComponent(current)}`);
    return res.ok ? parseRelease(await res.json()) : null;
  } catch {
    return null;
  }
}

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Older copies of the app don't have browser sign-in. They sign in inside the app window instead. */
export class BrowserLoginUnavailable extends Error {}

/**
 * Signs in through the user's default browser and resolves to a session token.
 * The browser only ever carries a one-time code. It is useless without the verifier,
 * which never leaves this page.
 */
export async function browserLogin(serverUrl: string): Promise<string> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const nonce = base64url(crypto.getRandomValues(new Uint8Array(16)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const query = new URLSearchParams({ challenge: base64url(new Uint8Array(digest)), nonce });

  let code: string;
  try {
    code = await invoke<string>('browser_login', { authUrl: `${serverUrl}/auth/vatsim?${query}`, nonce });
  } catch (problem) {
    if (/not found|not allowed/i.test(String(problem))) throw new BrowserLoginUnavailable();
    throw new Error(typeof problem === 'string' ? problem : 'Sign-in failed');
  }

  const res = await fetch(`${serverUrl}/auth/desktop/exchange`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, verifier }),
  });
  const body = await res.json().catch(() => null) as { token?: string } | null;
  if (!res.ok || !body?.token) throw new Error('Sign-in failed');
  return body.token;
}
