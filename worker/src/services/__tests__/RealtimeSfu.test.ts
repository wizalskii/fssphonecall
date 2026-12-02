import { describe, expect, it } from 'vitest';
import { RealtimeSfu, SfuError } from '../RealtimeSfu';

interface Sent {
  url: string;
  method?: string;
  headers: Record<string, string>;
  body: unknown;
}

function fakeApi(...responses: Array<{ status?: number; body?: unknown }>) {
  const sent: Sent[] = [];
  const fetcher = (async (url: string, init?: RequestInit) => {
    sent.push({
      url,
      method: init?.method,
      headers: init?.headers as Record<string, string>,
      body: init?.body ? JSON.parse(init.body as string) : undefined,
    });
    const next = responses.shift() ?? {};
    return new Response(next.body === undefined ? null : JSON.stringify(next.body), { status: next.status ?? 200 });
  }) as unknown as typeof fetch;
  return { sfu: new RealtimeSfu('app-id', 'app-secret', fetcher), sent };
}

const offer = { type: 'offer', sdp: 'offer-sdp' };
const answer = { type: 'answer', sdp: 'answer-sdp' };

describe('RealtimeSfu', () => {
  it('creates a session with the app secret', async () => {
    const { sfu, sent } = fakeApi({ status: 201, body: { sessionId: 'session-1' } });
    expect(await sfu.createSession()).toBe('session-1');
    expect(sent[0]).toMatchObject({
      url: 'https://rtc.live.cloudflare.com/v1/apps/app-id/sessions/new',
      method: 'POST',
      headers: { Authorization: 'Bearer app-secret' },
    });
  });

  it('publishes a microphone and returns the answer', async () => {
    const { sfu, sent } = fakeApi({ body: { sessionDescription: answer, tracks: [{ mid: '0' }] } });
    expect(await sfu.publish('session-1', offer, '0', 'pilot-mic')).toEqual(answer);
    expect(sent[0].url).toBe('https://rtc.live.cloudflare.com/v1/apps/app-id/sessions/session-1/tracks/new');
    expect(sent[0].body).toEqual({
      sessionDescription: offer,
      tracks: [{ location: 'local', mid: '0', trackName: 'pilot-mic' }],
    });
  });

  it('subscribes to the other session and returns the offer', async () => {
    const { sfu, sent } = fakeApi({ body: { sessionDescription: offer, requiresImmediateRenegotiation: true } });
    expect(await sfu.subscribe('mine', 'theirs', 'controller-mic')).toEqual(offer);
    expect(sent[0].body).toEqual({ tracks: [{ location: 'remote', sessionId: 'theirs', trackName: 'controller-mic' }] });
  });

  it('completes a subscription with the answer', async () => {
    const { sfu, sent } = fakeApi({ body: {} });
    await sfu.complete('mine', answer);
    expect(sent[0]).toMatchObject({
      url: 'https://rtc.live.cloudflare.com/v1/apps/app-id/sessions/mine/renegotiate',
      method: 'PUT',
      body: { sessionDescription: answer },
    });
  });

  it('treats a failed track in a 200 response as an error that can be retried', async () => {
    const { sfu } = fakeApi({ body: { tracks: [{ errorCode: 'empty_track_error' }] } });
    const error = await sfu.subscribe('mine', 'theirs', 'pilot-mic').catch(err => err);
    expect(error).toBeInstanceOf(SfuError);
    expect(error).toMatchObject({ code: 'empty_track_error', retryable: true });
  });

  it('does not retry a rejected request', async () => {
    const { sfu } = fakeApi({ status: 401, body: { errorCode: 'unauthorized' } });
    const error = await sfu.createSession().catch(err => err);
    expect(error).toMatchObject({ code: 'unauthorized', status: 401, retryable: false });
  });

  it('never puts the response body in the error message', async () => {
    const { sfu } = fakeApi({ status: 500, body: { errorCode: 'internal_error', errorDescription: 'secret detail' } });
    const error = await sfu.createSession().catch(err => err) as Error;
    expect(error.message).not.toContain('secret detail');
  });

  it('rejects a response with the wrong kind of description', async () => {
    const { sfu } = fakeApi({ body: { sessionDescription: offer } });
    await expect(sfu.publish('session-1', offer, '0', 'pilot-mic')).rejects.toBeInstanceOf(SfuError);
  });

  it('copes with an empty error body', async () => {
    const { sfu } = fakeApi({ status: 503 });
    const error = await sfu.createSession().catch(err => err);
    expect(error).toMatchObject({ code: 'http_error', status: 503, retryable: true });
  });
});
