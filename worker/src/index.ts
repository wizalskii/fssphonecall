import { handleAuthVatsim, handleAuthCallback, handleAuthMe, handleDesktopExchange } from './auth';
import { handleCors, corsHeaders } from './utils/cors';
import { verifyToken, signWsTicket, verifyWsTicket } from './utils/jwt';
import { sectorAt } from './utils/sectors';
import { isAdmin } from './utils/admin';
import { isZlcPosition } from '@fssphone/shared';
import { MANIFEST_FILE, describeRelease, isReleaseFile } from './utils/desktopRelease';
export { LobbyDO } from './lobby';

export interface Env {
  LOBBY: DurableObjectNamespace;
  VATSIM_AUTH_URL: string;
  VATSIM_CLIENT_ID: string;
  VATSIM_CLIENT_SECRET: string;
  VATSIM_REDIRECT_URI: string;
  JWT_SECRET: string;
  CLIENT_URL: string;
  TURN_KEY_ID: string;
  TURN_API_TOKEN: string;
  /** Cloudflare Realtime SFU app. Optional: without both, calls connect browser to browser. */
  REALTIME_APP_ID?: string;
  REALTIME_APP_SECRET?: string;
  REQUIRE_VATSIM_CONNECTION: string;
  /** 'true' lets testers choose the caller ID shown to controllers. Turn off for real operations. */
  ALLOW_TEST_CALLER_ID?: string;
  /** Comma-separated CIDs that can see the activity log and manage bans. */
  ADMIN_CIDS?: string;
  /** Desktop installers and the update manifest, published by the release workflow. */
  RELEASES?: R2Bucket;
  /** Desktop copies older than this must update before they can be used. Empty allows every version. */
  DESKTOP_MIN_VERSION?: string;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // CORS preflight
    const corsResponse = handleCors(request, env.CLIENT_URL);
    if (corsResponse) return corsResponse;

    // Auth routes
    if (url.pathname === '/auth/vatsim') {
      return handleAuthVatsim(request, env);
    }
    if (url.pathname === '/auth/vatsim/callback') {
      return handleAuthCallback(request, env);
    }
    if (url.pathname === '/auth/desktop/exchange') {
      return handleDesktopExchange(request, env);
    }
    if (url.pathname === '/auth/me') {
      return handleAuthMe(request, env);
    }

    // Health check
    // Desktop app updates. Public: the app's updater and the installer links have no login.
    if (url.pathname === '/desktop/version') {
      const manifest = await env.RELEASES?.get(MANIFEST_FILE).then(found => found?.json()).catch(() => null);
      const release = describeRelease(manifest, env.DESKTOP_MIN_VERSION, url.searchParams.get('current'), `${url.origin}/desktop`);
      return new Response(JSON.stringify(release), {
        headers: { ...corsHeaders(env.CLIENT_URL), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }
    if (url.pathname.startsWith('/desktop/')) {
      const name = url.pathname.slice('/desktop/'.length);
      const file = request.method === 'GET' && isReleaseFile(name) ? await env.RELEASES?.get(name) : null;
      if (!file) return new Response('Not found', { status: 404 });
      const manifest = name === MANIFEST_FILE;
      return new Response(file.body, {
        headers: {
          'Content-Type': manifest ? 'application/json' : 'application/octet-stream',
          'Content-Length': String(file.size),
          // A version's files never change. The manifest changes with every release.
          'Cache-Control': manifest ? 'no-store' : 'public, max-age=86400, immutable',
          ...(manifest ? {} : { 'Content-Disposition': `attachment; filename="${name}"` }),
        },
      });
    }

    if (url.pathname === '/health') {
      return new Response(JSON.stringify({ status: 'ok' }), {
        headers: { ...corsHeaders(env.CLIENT_URL), 'Content-Type': 'application/json' },
      });
    }

    // TURN credentials
    if (url.pathname === '/turn-credentials') {
      const authHeader = request.headers.get('Authorization');
      if (!authHeader?.startsWith('Bearer ')) {
        return new Response('Unauthorized', { status: 401, headers: corsHeaders(env.CLIENT_URL) });
      }
      try {
        await verifyToken(authHeader.slice(7), env.JWT_SECRET);
      } catch {
        return new Response('Invalid token', { status: 401, headers: corsHeaders(env.CLIENT_URL) });
      }

      // Generate short-lived TURN credentials via Cloudflare Calls API
      if (env.TURN_KEY_ID && env.TURN_API_TOKEN) {
        try {
          const res = await fetch(
            `https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${env.TURN_API_TOKEN}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ ttl: 300 }),
            }
          );
          const creds = await res.json() as { iceServers: { username: string; credential: string } };
          return new Response(JSON.stringify(creds.iceServers), {
            headers: { ...corsHeaders(env.CLIENT_URL), 'Content-Type': 'application/json' },
          });
        } catch {
          return new Response(JSON.stringify({ error: 'TURN unavailable' }), {
            status: 503,
            headers: { ...corsHeaders(env.CLIENT_URL), 'Content-Type': 'application/json' },
          });
        }
      }
      return new Response(JSON.stringify({ error: 'TURN not configured' }), {
        status: 503,
        headers: { ...corsHeaders(env.CLIENT_URL), 'Content-Type': 'application/json' },
      });
    }

    // Exchange long-lived JWT for a short-lived WebSocket ticket
    if (url.pathname === '/ws-ticket') {
      const authHeader = request.headers.get('Authorization');
      if (!authHeader?.startsWith('Bearer ')) {
        return new Response('Unauthorized', { status: 401, headers: corsHeaders(env.CLIENT_URL) });
      }
      try {
        const user = await verifyToken(authHeader.slice(7), env.JWT_SECRET);
        const lobby = env.LOBBY.get(env.LOBBY.idFromName('lobby'));
        const banned = await lobby.fetch(`https://lobby/internal/banned?cid=${encodeURIComponent(user.cid)}`);
        if (banned.status !== 404) {
          return new Response(JSON.stringify({ error: 'blocked' }), {
            status: 403,
            headers: { ...corsHeaders(env.CLIENT_URL), 'Content-Type': 'application/json' },
          });
        }
        const ticket = await signWsTicket(user, env.JWT_SECRET);
        return new Response(JSON.stringify({ ticket }), {
          headers: { ...corsHeaders(env.CLIENT_URL), 'Content-Type': 'application/json' },
        });
      } catch {
        return new Response('Invalid token', { status: 401, headers: corsHeaders(env.CLIENT_URL) });
      }
    }

    // Activity log and bans. The lobby trusts X-Admin-CID, so it is only ever set here, after both checks.
    if (url.pathname.startsWith('/admin/')) {
      const json = { ...corsHeaders(env.CLIENT_URL), 'Content-Type': 'application/json' };
      const authHeader = request.headers.get('Authorization');
      let cid: string;
      try {
        if (!authHeader?.startsWith('Bearer ')) throw new Error('No token');
        ({ cid } = await verifyToken(authHeader.slice(7), env.JWT_SECRET));
      } catch {
        return new Response(JSON.stringify({ error: 'Not signed in' }), { status: 401, headers: json });
      }
      if (!isAdmin(cid, env.ADMIN_CIDS)) {
        return new Response(JSON.stringify({ error: 'Not allowed' }), { status: 403, headers: json });
      }
      const lobby = env.LOBBY.get(env.LOBBY.idFromName('lobby'));
      const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
      const res = await lobby.fetch(new Request(`https://lobby${url.pathname}${url.search}`, {
        method: request.method,
        headers: { 'X-Admin-CID': cid, 'Content-Type': 'application/json' },
        body: hasBody ? await request.text() : undefined,
      }));
      return new Response(res.body, { status: res.status, headers: json });
    }

    // VATSIM online status lookup
    if (url.pathname === '/vatsim-status') {
      const authHeader = request.headers.get('Authorization');
      if (!authHeader?.startsWith('Bearer ')) {
        return new Response('Unauthorized', { status: 401, headers: corsHeaders(env.CLIENT_URL) });
      }
      try {
        await verifyToken(authHeader.slice(7), env.JWT_SECRET);
      } catch {
        return new Response('Invalid token', { status: 401, headers: corsHeaders(env.CLIENT_URL) });
      }

      const cid = url.searchParams.get('cid');
      if (!cid) {
        return new Response(JSON.stringify({ error: 'Missing cid parameter' }), {
          status: 400,
          headers: { ...corsHeaders(env.CLIENT_URL), 'Content-Type': 'application/json' },
        });
      }

      const cidNumber = Number(cid);
      if (Number.isNaN(cidNumber)) {
        return new Response(JSON.stringify({ error: 'Invalid cid parameter' }), {
          status: 400,
          headers: { ...corsHeaders(env.CLIENT_URL), 'Content-Type': 'application/json' },
        });
      }

      try {
        const cache = caches.default;
        const cacheKey = new Request('https://data.vatsim.net/v3/vatsim-data.json');
        let dataRes = await cache.match(cacheKey);
        if (!dataRes) {
          dataRes = await fetch('https://data.vatsim.net/v3/vatsim-data.json');
          const cached = new Response(dataRes.body, dataRes);
          cached.headers.set('Cache-Control', 'public, max-age=15');
          ctx.waitUntil(cache.put(cacheKey, cached.clone()));
          dataRes = cached;
        }

        const data = await dataRes.json() as {
          pilots: {
            cid: number;
            callsign: string;
            latitude?: number;
            longitude?: number;
            altitude?: number;
            flight_plan?: { aircraft_short?: string; departure?: string; arrival?: string } | null;
          }[];
          controllers: { cid: number; callsign: string; frequency: string; facility: number }[];
          atis: { cid: number; callsign: string; frequency: string }[];
        };

        // Search pilots
        const pilot = data.pilots.find((p) => p.cid === cidNumber);
        if (pilot) {
          return new Response(JSON.stringify({
            online: true,
            type: 'pilot',
            callsign: pilot.callsign,
            frequency: null,
            aircraft: pilot.flight_plan?.aircraft_short || null,
            departure: pilot.flight_plan?.departure || null,
            arrival: pilot.flight_plan?.arrival || null,
            sector: sectorAt(pilot.latitude, pilot.longitude, pilot.altitude),
            zlc: sectorAt(pilot.latitude, pilot.longitude, pilot.altitude) !== null,
            requireConnection: env.REQUIRE_VATSIM_CONNECTION === 'true',
          }), {
            headers: { ...corsHeaders(env.CLIENT_URL), 'Content-Type': 'application/json' },
          });
        }

        // Search controllers
        const controller = data.controllers.find((c) => c.cid === cidNumber);
        if (controller) {
          return new Response(JSON.stringify({
            online: true,
            type: 'controller',
            callsign: controller.callsign,
            frequency: controller.frequency,
            zlc: isZlcPosition(controller.callsign),
            requireConnection: env.REQUIRE_VATSIM_CONNECTION === 'true',
          }), {
            headers: { ...corsHeaders(env.CLIENT_URL), 'Content-Type': 'application/json' },
          });
        }

        // Search ATIS
        const atis = data.atis.find((a) => a.cid === cidNumber);
        if (atis) {
          return new Response(JSON.stringify({
            online: true,
            type: 'atis',
            callsign: atis.callsign,
            frequency: atis.frequency,
            requireConnection: env.REQUIRE_VATSIM_CONNECTION === 'true',
          }), {
            headers: { ...corsHeaders(env.CLIENT_URL), 'Content-Type': 'application/json' },
          });
        }

        // Not found online
        return new Response(JSON.stringify({
          online: false,
          type: null,
          callsign: null,
          frequency: null,
          requireConnection: env.REQUIRE_VATSIM_CONNECTION === 'true',
        }), {
          headers: { ...corsHeaders(env.CLIENT_URL), 'Content-Type': 'application/json' },
        });
      } catch {
        return new Response(JSON.stringify({ error: 'Failed to fetch VATSIM data' }), {
          status: 502,
          headers: { ...corsHeaders(env.CLIENT_URL), 'Content-Type': 'application/json' },
        });
      }
    }

    // WebSocket upgrade -> Durable Object
    if (url.pathname === '/ws') {
      const upgradeHeader = request.headers.get('Upgrade');
      if (upgradeHeader !== 'websocket') {
        return new Response('Expected Upgrade: websocket', { status: 426 });
      }

      // Authenticate short-lived WS ticket from query param
      const ticket = url.searchParams.get('ticket');
      if (!ticket) {
        return new Response('Missing ticket', { status: 401, headers: corsHeaders(env.CLIENT_URL) });
      }

      let result;
      try {
        result = await verifyWsTicket(ticket, env.JWT_SECRET);
      } catch {
        return new Response('Invalid or expired ticket', { status: 401, headers: corsHeaders(env.CLIENT_URL) });
      }

      // Forward to the singleton Lobby DO with user info + ticket JTI in headers
      const id = env.LOBBY.idFromName('lobby');
      const stub = env.LOBBY.get(id);
      const headers = new Headers(request.headers);
      headers.set('X-User-CID', result.user.cid);
      // Never forward a name, including one supplied by the client
      headers.delete('X-User-Name');
      headers.set('X-User-Rating', String(result.user.rating));
      headers.set('X-User-Rating-Short', result.user.ratingShort);
      headers.set('X-User-Rating-Long', result.user.ratingLong);
      headers.set('X-Ticket-JTI', result.jti);
      return stub.fetch(new Request(request.url, { method: request.method, headers }));
    }

    return new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
