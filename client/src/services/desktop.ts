import { invoke, isTauri } from '@tauri-apps/api/core';
import { getVersion } from '@tauri-apps/api/app';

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
