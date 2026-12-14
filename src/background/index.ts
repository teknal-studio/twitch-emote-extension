import { MAX_MESSAGE_LENGTH } from '../config';
import type { Envelope, Request } from '../shared/messages';
import type { SendResult, Session } from '../shared/types';
import { getAccessToken, getSession, login, logout, validate } from './auth';
import { resolveChannel } from './channels';
import { getEmotes } from './emoteCache';
import { NotLoggedInError, sendChatMessage } from './helix';

const VALIDATE_ALARM = 'validate-token';

function sendGuarded(broadcasterId: unknown, text: unknown): Promise<SendResult> | SendResult {
  if (typeof broadcasterId !== 'string' || broadcasterId === '' || typeof text !== 'string' || text === '') {
    return { ok: false, reason: 'Nothing to send' };
  }
  if (text.length > MAX_MESSAGE_LENGTH) {
    return { ok: false, reason: `This combo is over ${MAX_MESSAGE_LENGTH} characters` };
  }
  return sendChatMessage(broadcasterId, text);
}

/**
 * The stored session, after refreshing an access token that is expired or close to it, so a dead
 * refresh token shows as logged out. A refresh that can't reach Twitch keeps the tokens: still loggedIn.
 */
async function currentSession(): Promise<Session> {
  try {
    await getAccessToken(); // returns the stored token without a request unless it is due a refresh
  } catch { /* answer from storage */ }
  return getSession();
}

export async function handle(req: Request): Promise<unknown> {
  switch (req?.type) {
    case 'session/get': return currentSession();
    case 'auth/login': return login();
    case 'auth/logout': return logout();
    case 'emotes/get':
      try {
        return await getEmotes({ broadcasterId: req.broadcasterId, force: req.force });
      } catch (error) {
        if (error instanceof NotLoggedInError) return null;
        throw error;
      }
    case 'channel/resolve': return resolveChannel(req.url);
    case 'chat/send': return sendGuarded(req.broadcasterId, req.text);
    default: throw new Error('Unknown request');
  }
}

export async function ensureValidateAlarm(): Promise<void> {
  if (await chrome.alarms.get(VALIDATE_ALARM)) return;
  await chrome.alarms.create(VALIDATE_ALARM, { periodInMinutes: 60 });
}

function checkToken(): void {
  ensureValidateAlarm().catch(() => { /* retried on the next start */ });
  validate().catch(() => { /* the next hourly check retries */ });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  handle(message as Request).then(
    (value): Envelope => ({ ok: true, value }),
    (error): Envelope => ({ ok: false, error: error instanceof Error ? error.message : String(error) }),
  ).then(sendResponse);
  return true;
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === VALIDATE_ALARM) validate().catch(() => { /* retried next hour */ });
});
chrome.runtime.onStartup.addListener(checkToken);
chrome.runtime.onInstalled.addListener(checkToken);

checkToken();
