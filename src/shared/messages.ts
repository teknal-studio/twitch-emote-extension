import type { Channel, EmoteList, SendResult, Session } from './types';

export type Request =
  | { type: 'session/get' }
  | { type: 'auth/login' }
  | { type: 'auth/logout' }
  | { type: 'emotes/get'; broadcasterId?: string; force?: boolean }
  | { type: 'channel/resolve'; url?: string }
  | { type: 'chat/send'; broadcasterId: string; text: string };

export type Reply<R extends Request> =
  R extends { type: 'session/get' | 'auth/login' | 'auth/logout' } ? Session :
  R extends { type: 'emotes/get' } ? EmoteList | null :
  R extends { type: 'channel/resolve' } ? Channel | null :
  R extends { type: 'chat/send' } ? SendResult : never;

export type Envelope = { ok: true; value: unknown } | { ok: false; error: string };

/** Sends a request to the service worker; rejects with the worker's error message. */
export async function call<R extends Request>(req: R): Promise<Reply<R>> {
  const envelope = (await chrome.runtime.sendMessage(req)) as Envelope | undefined;
  if (envelope === undefined) throw new Error('No response from the extension');
  if (!envelope.ok) throw new Error(envelope.error);
  return envelope.value as Reply<R>;
}
