// Proof-only worker: replaced in later tasks.
import {
  AUTHORIZE_URL, HELIX_URL, SCOPES, TOKEN_URL, TWITCH_CLIENT_ID, VALIDATE_URL,
} from '../config';
import { challengeFor, createVerifier } from './pkce';

type ProofMessage =
  | { type: 'proof/login' }
  | { type: 'proof/send'; login: string; text: string };

// Token values must never reach the popup or the console.
function redactTokens(body: unknown): unknown {
  if (typeof body !== 'object' || body === null) return body;
  const copy: Record<string, unknown> = { ...(body as Record<string, unknown>) };
  for (const key of ['access_token', 'refresh_token']) {
    if (key in copy) copy[key] = '<present>';
  }
  return copy;
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  try { return JSON.parse(text); } catch { return text; }
}

let accessToken: string | undefined;
let userId: string | undefined;

async function proofLogin() {
  const verifier = createVerifier();
  const state = createVerifier();
  const redirectUri = chrome.identity.getRedirectURL();
  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: TWITCH_CLIENT_ID,
    redirect_uri: redirectUri,
    scope: SCOPES.join(' '),
    state,
    code_challenge: await challengeFor(verifier),
    code_challenge_method: 'S256',
  }).toString();

  const redirected = await chrome.identity.launchWebAuthFlow({ url: url.toString(), interactive: true });
  if (!redirected) throw new Error('No redirect URL returned');
  const params = new URL(redirected).searchParams;
  if (params.get('state') !== state) throw new Error('State mismatch');
  const code = params.get('code');
  if (!code) throw new Error(`No code in redirect: ${redirected}`);

  const tokenResponse = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: TWITCH_CLIENT_ID,
      code,
      code_verifier: verifier,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
    }),
  });
  const tokenBody = await readBody(tokenResponse);
  const token = (tokenBody as { access_token?: string } | null)?.access_token;
  accessToken = token;

  let validateBody: unknown = null;
  if (token) {
    const validateResponse = await fetch(VALIDATE_URL, { headers: { Authorization: `OAuth ${token}` } });
    validateBody = await readBody(validateResponse);
    userId = (validateBody as { user_id?: string } | null)?.user_id;
  }
  return {
    redirectUri,
    token: { status: tokenResponse.status, body: redactTokens(tokenBody) },
    validate: validateBody,
  };
}

async function helix(path: string, init: RequestInit = {}) {
  if (!accessToken) throw new Error('Not logged in');
  return fetch(`${HELIX_URL}${path}`, {
    ...init,
    headers: {
      ...init.headers,
      Authorization: `Bearer ${accessToken}`,
      'Client-Id': TWITCH_CLIENT_ID,
    },
  });
}

async function proofSend(login: string, text: string) {
  if (!userId) throw new Error('Not logged in');
  const userResponse = await helix(`/users?login=${encodeURIComponent(login)}`);
  const userBody = await readBody(userResponse);
  const broadcasterId = (userBody as { data?: { id: string }[] } | null)?.data?.[0]?.id;
  if (!broadcasterId) return { users: { status: userResponse.status, body: userBody } };

  const sendResponse = await helix('/chat/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ broadcaster_id: broadcasterId, sender_id: userId, message: text }),
  });
  return { send: { status: sendResponse.status, body: await readBody(sendResponse) } };
}

chrome.runtime.onMessage.addListener((message: ProofMessage, _sender, sendResponse) => {
  const work = message.type === 'proof/login' ? proofLogin()
    : message.type === 'proof/send' ? proofSend(message.login, message.text)
    : null;
  if (!work) return false;
  work.then(sendResponse, (error: Error) => sendResponse({ error: error.message }));
  return true;
});
