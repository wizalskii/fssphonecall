/**
 * Sign-in for the desktop app. VATSIM login runs in the user's normal browser, which is
 * then sent to a listener the app opened on this computer. It carries a short-lived,
 * single-use code, never the session itself. Only the app that started the login can
 * swap the code for a session, because only it knows the verifier behind `challenge`.
 */
export interface DesktopLogin {
  /** The port the app is listening on, on this computer only. */
  port: number;
  /** SHA-256 of the app's verifier, base64url. */
  challenge: string;
  /** Echoed back so the app can tell its own login from anything else that reaches the port. */
  nonce: string;
}

const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const NONCE = /^[A-Za-z0-9_-]{16,64}$/;
const VERIFIER = /^[A-Za-z0-9_-]{43,128}$/;

/** True when the request is for a desktop login, valid or not. */
export function wantsDesktopLogin(params: URLSearchParams): boolean {
  return params.has('desktop_port') || params.has('challenge') || params.has('nonce');
}

export function parseDesktopLogin(value: unknown): DesktopLogin | null {
  const { port, challenge, nonce } = (value ?? {}) as Record<string, unknown>;
  const number = typeof port === 'string' && /^[0-9]{4,5}$/.test(port) ? Number(port) : port;
  if (typeof number !== 'number' || !Number.isInteger(number) || number < 1024 || number > 65535) return null;
  if (typeof challenge !== 'string' || !CHALLENGE.test(challenge)) return null;
  if (typeof nonce !== 'string' || !NONCE.test(nonce)) return null;
  return { port: number, challenge, nonce };
}

/** Where the browser is sent when login finishes. Always this computer, so it can't be used to redirect elsewhere. */
export function desktopReturnUrl(login: DesktopLogin, result: { code: string } | { error: string }): string {
  const params = new URLSearchParams({ ...result, nonce: login.nonce });
  return `http://127.0.0.1:${login.port}/callback?${params}`;
}

export async function matchesChallenge(verifier: unknown, challenge: string): Promise<boolean> {
  if (typeof verifier !== 'string' || !VERIFIER.test(verifier)) return false;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const encoded = btoa(String.fromCharCode(...digest)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return encoded === challenge;
}
