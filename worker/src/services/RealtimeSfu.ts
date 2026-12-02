import type { SessionDescription } from '@fssphone/shared';

const API_BASE = 'https://rtc.live.cloudflare.com/v1';

/** Codes that mean "the other side's audio isn't flowing yet". Asking again shortly can work. */
const NOT_READY_CODES = new Set([
  'not_found_track_error',
  'empty_track_error',
  'retryable_transient_error',
  'temporarily_unavailable_error',
  'transport_unavailable_error',
]);

export class SfuError extends Error {
  constructor(readonly code: string, readonly status: number) {
    // Never include the response body: it can hold session descriptions
    super(`Realtime request failed (${status} ${code})`);
  }

  get retryable(): boolean {
    return NOT_READY_CODES.has(this.code) || this.status === 425 || this.status === 503;
  }
}

interface TrackResult {
  mid?: string;
  errorCode?: string;
}

interface SfuResponse {
  sessionId?: string;
  sessionDescription?: SessionDescription;
  tracks?: TrackResult[];
  errorCode?: string;
}

/** What the lobby needs from the media server. Tests replace this with a fake. */
export interface MediaServer {
  /** Starts a media-server session for one caller. */
  createSession(): Promise<string>;
  /** Sends one caller's microphone to the media server. Returns the answer for their browser. */
  publish(sessionId: string, offer: SessionDescription, mid: string, trackName: string): Promise<SessionDescription>;
  /** Asks for the other caller's microphone. Returns an offer their browser must answer. */
  subscribe(sessionId: string, fromSessionId: string, trackName: string): Promise<SessionDescription>;
  /** Completes a subscription with the browser's answer. */
  complete(sessionId: string, answer: SessionDescription): Promise<void>;
}

/** Cloudflare Realtime SFU over its HTTPS API. The app secret never leaves the Worker. */
export class RealtimeSfu implements MediaServer {
  constructor(
    private readonly appId: string,
    private readonly appSecret: string,
    private readonly fetcher: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  async createSession(): Promise<string> {
    const res = await this.request('POST', '/sessions/new');
    if (!res.sessionId) throw new SfuError('missing_session', 502);
    return res.sessionId;
  }

  async publish(sessionId: string, offer: SessionDescription, mid: string, trackName: string): Promise<SessionDescription> {
    const res = await this.request('POST', `/sessions/${sessionId}/tracks/new`, {
      sessionDescription: offer,
      tracks: [{ location: 'local', mid, trackName }],
    });
    return this.description(res, 'answer');
  }

  async subscribe(sessionId: string, fromSessionId: string, trackName: string): Promise<SessionDescription> {
    const res = await this.request('POST', `/sessions/${sessionId}/tracks/new`, {
      tracks: [{ location: 'remote', sessionId: fromSessionId, trackName }],
    });
    return this.description(res, 'offer');
  }

  async complete(sessionId: string, answer: SessionDescription): Promise<void> {
    await this.request('PUT', `/sessions/${sessionId}/renegotiate`, { sessionDescription: answer });
  }

  private description(res: SfuResponse, type: 'offer' | 'answer'): SessionDescription {
    const description = res.sessionDescription;
    if (!description?.sdp || description.type !== type) throw new SfuError('missing_description', 502);
    return { type: description.type, sdp: description.sdp };
  }

  private async request(method: 'POST' | 'PUT', path: string, body?: unknown): Promise<SfuResponse> {
    const res = await this.fetcher(`${API_BASE}/apps/${this.appId}${path}`, {
      method,
      headers: { Authorization: `Bearer ${this.appSecret}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let data: SfuResponse = {};
    try {
      data = await res.json() as SfuResponse;
    } catch {
      // An empty or non-JSON body is only a problem if the status says so
    }
    // A 200 response can still carry a failed track
    const code = data.errorCode ?? data.tracks?.find(track => track.errorCode)?.errorCode;
    if (!res.ok || code) throw new SfuError(code ?? 'http_error', res.status);
    return data;
  }
}
