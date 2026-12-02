import { readState, signDesktopCode, signState, signToken, verifyDesktopCode, verifyToken } from './utils/jwt';
import { desktopReturnUrl, matchesChallenge, parseDesktopLogin, wantsDesktopLogin } from './utils/desktopLogin';
import { corsHeaders } from './utils/cors';
import { isAdmin } from './utils/admin';
import { parseVatsimResponse } from './utils/user';
import type { Env } from './index';

export async function handleAuthVatsim(request: Request, env: Env): Promise<Response> {
  const query = new URL(request.url).searchParams;
  let desktop;
  if (wantsDesktopLogin(query)) {
    desktop = parseDesktopLogin({
      port: query.get('desktop_port'), challenge: query.get('challenge'), nonce: query.get('nonce'),
    });
    if (!desktop) return new Response('Invalid desktop sign-in request', { status: 400 });
  }
  const state = await signState(env.JWT_SECRET, desktop ?? undefined);
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: env.VATSIM_CLIENT_ID,
    redirect_uri: env.VATSIM_REDIRECT_URI,
    scope: 'full_name vatsim_details',
    state,
  });
  return Response.redirect(`${env.VATSIM_AUTH_URL}/oauth/authorize?${params}`, 302);
}

export async function handleAuthCallback(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');

  if (!code) {
    return Response.redirect(`${env.CLIENT_URL}?error=missing_code`, 302);
  }

  // Verify CSRF state
  const started = state ? await readState(state, env.JWT_SECRET) : null;
  if (!started) {
    return Response.redirect(`${env.CLIENT_URL}?error=invalid_state`, 302);
  }
  const { desktop } = started;

  try {
    const tokenRes = await fetch(`${env.VATSIM_AUTH_URL}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: env.VATSIM_CLIENT_ID,
        client_secret: env.VATSIM_CLIENT_SECRET,
        code,
        redirect_uri: env.VATSIM_REDIRECT_URI,
      }).toString(),
    });

    if (!tokenRes.ok) throw new Error(`Token request failed (${tokenRes.status})`);
    const { access_token: accessToken } = await tokenRes.json() as { access_token?: string };
    if (!accessToken) throw new Error('No access token');

    const userRes = await fetch(`${env.VATSIM_AUTH_URL}/api/user`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!userRes.ok) throw new Error(`User request failed (${userRes.status})`);

    const user = parseVatsimResponse(await userRes.json());
    if (!user) throw new Error('VATSIM sent missing or invalid user details');

    if (desktop) {
      // Back to the app that started this, with a code only it can use
      const desktopCode = await signDesktopCode(user, desktop.challenge, env.JWT_SECRET);
      return Response.redirect(desktopReturnUrl(desktop, { code: desktopCode }), 302);
    }

    const token = await signToken(user, env.JWT_SECRET);
    return Response.redirect(`${env.CLIENT_URL}/auth/callback?token=${token}`, 302);
  } catch (err) {
    console.error('VATSIM OAuth error:', err);
    if (desktop) return Response.redirect(desktopReturnUrl(desktop, { error: 'auth_failed' }), 302);
    return Response.redirect(`${env.CLIENT_URL}?error=auth_failed`, 302);
  }
}

/** The desktop app swaps its code and verifier for a session. Each code works once. */
export async function handleDesktopExchange(request: Request, env: Env): Promise<Response> {
  const headers = { ...corsHeaders(env.CLIENT_URL), 'Content-Type': 'application/json' };
  const refuse = () => new Response(JSON.stringify({ error: 'Sign-in failed' }), { status: 401, headers });
  if (request.method !== 'POST') return new Response(JSON.stringify({ error: 'Use POST' }), { status: 405, headers });

  const { code, verifier } = (await request.json().catch(() => null) ?? {}) as { code?: unknown; verifier?: unknown };
  if (typeof code !== 'string') return refuse();
  let login;
  try {
    login = await verifyDesktopCode(code, env.JWT_SECRET);
  } catch {
    return refuse();
  }
  if (!(await matchesChallenge(verifier, login.challenge))) return refuse();

  const lobby = env.LOBBY.get(env.LOBBY.idFromName('lobby'));
  const firstUse = await lobby.fetch(`https://lobby/internal/use-once?id=${encodeURIComponent(login.jti)}`);
  if (firstUse.status !== 204) return refuse();

  return new Response(JSON.stringify({ token: await signToken(login.user, env.JWT_SECRET) }), { headers });
}

export async function handleAuthMe(request: Request, env: Env): Promise<Response> {
  const headers = corsHeaders(env.CLIENT_URL);
  const authHeader = request.headers.get('Authorization');

  if (!authHeader?.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...headers, 'Content-Type': 'application/json' },
    });
  }

  try {
    const user = await verifyToken(authHeader.slice(7), env.JWT_SECRET);
    const admin = isAdmin(user.cid, env.ADMIN_CIDS);
    // Admins can always be controllers. Everyone else must be on the list, which the lobby keeps.
    let controller = admin;
    if (!controller) {
      const lobby = env.LOBBY.get(env.LOBBY.idFromName('lobby'));
      const listed = await lobby.fetch(`https://lobby/internal/allowed?cid=${encodeURIComponent(user.cid)}`);
      controller = listed.status === 204;
    }
    return new Response(JSON.stringify({ user, admin, controller }), {
      headers: { ...headers, 'Content-Type': 'application/json' },
    });
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid token' }), {
      status: 401,
      headers: { ...headers, 'Content-Type': 'application/json' },
    });
  }
}
