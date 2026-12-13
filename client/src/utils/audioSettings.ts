export function getSavedInput(): string {
  return localStorage.getItem('audioInput') || '';
}

export function getSavedOutput(): string {
  return localStorage.getItem('audioOutput') || '';
}

/** Opens the saved microphone, or the default one if the saved one is gone. */
export async function openMicrophone(): Promise<MediaStream> {
  const processing = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  const deviceId = getSavedInput();
  if (deviceId) {
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: { ...processing, deviceId: { exact: deviceId } } });
    } catch (err) {
      const name = (err as DOMException).name;
      if (name !== 'OverconstrainedError' && name !== 'NotFoundError') throw err;
    }
  }
  return navigator.mediaDevices.getUserMedia({ audio: processing });
}

/** Sends sound to the saved speaker. Browsers that can't choose one keep their default. */
export async function routeToSavedSpeaker(target: HTMLMediaElement | AudioContext, id = getSavedOutput()): Promise<void> {
  const sink = target as unknown as { setSinkId?: (id: string) => Promise<void> };
  try {
    await sink.setSinkId?.(id);
  } catch {
    if (id) await sink.setSinkId?.('').catch(() => {});
  }
}

export function describeMicError(err: unknown): string {
  switch ((err as DOMException | undefined)?.name) {
    case 'NotAllowedError':
      return 'Microphone blocked. Allow it in your browser to make calls.';
    case 'NotFoundError':
      return 'No microphone found.';
    case 'NotReadableError':
      return 'Your microphone is being used by another app.';
    default:
      return 'Could not open your microphone.';
  }
}
