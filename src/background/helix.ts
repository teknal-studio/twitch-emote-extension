import { HELIX_URL, TWITCH_CLIENT_ID } from '../config';
import { describeDropReason } from '../shared/dropReasons';
import type { SendResult } from '../shared/types';
import { forceRefresh, getAccessToken, getSession } from './auth';
import { loadTokens } from './tokenStore';

export class NotLoggedInError extends Error {
  constructor() {
    super('Not logged in');
    this.name = 'NotLoggedInError';
  }
}

/** The token needed a refresh that failed on the network or with a 5xx; the tokens are kept. */
export class TwitchUnreachableError extends Error {
  constructor() {
    super("Couldn't reach Twitch");
    this.name = 'TwitchUnreachableError';
  }
}

const REJECTED = "Twitch didn't accept this message";

function send(path: string, init: RequestInit | undefined, token: string): Promise<Response> {
  const headers = new Headers(init?.headers);
  headers.set('Authorization', `Bearer ${token}`);
  headers.set('Client-Id', TWITCH_CLIENT_ID);
  return fetch(`${HELIX_URL}${path}`, { ...init, headers });
}

export async function helixFetch(path: string, init?: RequestInit): Promise<Response> {
  const token = await getAccessToken();
  if (token === null) {
    // Null means logged out only when no tokens are left; otherwise the refresh couldn't reach Twitch.
    throw (await loadTokens()) ? new TwitchUnreachableError() : new NotLoggedInError();
  }
  const response = await send(path, init, token);
  if (response.status !== 401) return response;
  const fresh = await forceRefresh();
  if (fresh === null) return response;
  return send(path, init, fresh);
}

async function readJson(response: Response): Promise<any> {
  try { return await response.json(); } catch { return {}; }
}

export async function sendChatMessage(broadcasterId: string, text: string): Promise<SendResult> {
  const notLoggedIn: SendResult = { ok: false, reason: 'Log in to send' };
  try {
    const session = await getSession();
    if (session.status !== 'loggedIn') return notLoggedIn;
    const response = await helixFetch('/chat/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        broadcaster_id: broadcasterId, sender_id: session.userId, message: text,
      }),
    });
    const body = await readJson(response);
    if (response.status === 401) return notLoggedIn;
    if (response.status === 429) {
      return { ok: false, reason: "You're sending too fast, wait a moment" };
    }
    const message = typeof body?.message === 'string' ? body.message : '';
    if (response.status === 422 && /too large/i.test(message)) {
      return { ok: false, reason: 'This combo is over 500 characters' };
    }
    if (response.status !== 200) return { ok: false, reason: message || REJECTED };
    const entry = Array.isArray(body?.data) ? body.data[0] : undefined;
    if (!entry || typeof entry.is_sent !== 'boolean') return { ok: false, reason: REJECTED };
    if (entry.is_sent) return { ok: true };
    const drop = entry.drop_reason;
    return {
      ok: false,
      reason: drop ? describeDropReason(String(drop.code ?? ''), String(drop.message ?? '')) : REJECTED,
    };
  } catch (error) {
    if (error instanceof NotLoggedInError) return notLoggedIn;
    return { ok: false, reason: "Couldn't reach Twitch" };
  }
}
