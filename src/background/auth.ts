import {
  AUTHORIZE_URL, REVOKE_URL, SCOPES, TOKEN_URL, TWITCH_CLIENT_ID, VALIDATE_URL,
} from '../config';
import type { Session } from '../shared/types';
import { challengeFor, createVerifier, randomString } from './pkce';
import { clearTokens, loadTokens, saveTokens, type Tokens } from './tokenStore';

const REFRESH_MARGIN_MS = 5 * 60 * 1000;
const REVOKE_TIMEOUT_MS = 5_000;
// The popup waits on a due refresh before it draws, so a stalled connection must not hold it.
const REFRESH_TIMEOUT_MS = 10_000;
const LOGGED_OUT: Session = { status: 'loggedOut' };

// The only module-level state: shared in-flight work. Everything else is in storage.
let loginInFlight: Promise<Session> | null = null;
let refreshInFlight: Promise<string | null> | null = null;

interface TokenResponse { access_token: string; refresh_token: string; expires_in: number; }

function sessionOf(t: Tokens): Session {
  return { status: 'loggedIn', userId: t.userId, login: t.login };
}

export async function getSession(): Promise<Session> {
  const tokens = await loadTokens();
  return tokens ? sessionOf(tokens) : LOGGED_OUT;
}

async function runLogin(): Promise<Session> {
  const verifier = createVerifier();
  const state = randomString();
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

  let redirected: string | undefined;
  try {
    redirected = await chrome.identity.launchWebAuthFlow({ url: url.toString(), interactive: true });
  } catch {
    return LOGGED_OUT; // the viewer closed the window or declined
  }
  if (!redirected) return LOGGED_OUT;

  const params = new URL(redirected).searchParams;
  if (params.get('state') !== state) throw new Error('Login state mismatch');
  if (params.has('error')) return LOGGED_OUT; // e.g. access_denied: the viewer cancelled on Twitch
  const code = params.get('code');
  if (!code) throw new Error('Twitch returned no authorization code');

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
  if (!tokenResponse.ok) throw new Error(`Token exchange failed (${tokenResponse.status})`);
  const token = (await tokenResponse.json()) as TokenResponse;

  const validateResponse = await fetch(VALIDATE_URL, {
    headers: { Authorization: `OAuth ${token.access_token}` },
  });
  if (!validateResponse.ok) throw new Error(`Token validation failed (${validateResponse.status})`);
  const identity = (await validateResponse.json()) as { user_id: string; login: string };

  const tokens: Tokens = {
    accessToken: token.access_token,
    refreshToken: token.refresh_token,
    expiresAt: Date.now() + token.expires_in * 1000,
    userId: identity.user_id,
    login: identity.login,
  };
  await saveTokens(tokens);
  return sessionOf(tokens);
}

// Chrome allows one web auth flow at a time: share the one in flight.
export function login(): Promise<Session> {
  loginInFlight ??= runLogin().finally(() => { loginInFlight = null; });
  return loginInFlight;
}

async function runRefresh(): Promise<string | null> {
  const tokens = await loadTokens();
  if (!tokens) return null;
  let response: Response;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REFRESH_TIMEOUT_MS);
  try {
    response = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: tokens.refreshToken,
        client_id: TWITCH_CLIENT_ID,
      }),
      signal: controller.signal,
    });
  } catch {
    return null; // offline or stalled: keep the tokens and try again later
  } finally {
    clearTimeout(timer);
  }
  if (response.status === 400 || response.status === 401) {
    await clearTokens(); // the refresh token is no longer valid
    return null;
  }
  if (!response.ok) return null;
  const token = (await response.json()) as TokenResponse;
  // A logout or a new login may have happened while the request was out.
  const current = await loadTokens();
  if (!current) {
    await revokeToken(token.access_token); // logging out must be final
    return null;
  }
  if (current.refreshToken !== tokens.refreshToken) return current.accessToken;
  await saveTokens({
    ...tokens,
    accessToken: token.access_token,
    refreshToken: token.refresh_token, // Twitch rotates refresh tokens
    expiresAt: Date.now() + token.expires_in * 1000,
  });
  return token.access_token;
}

export function forceRefresh(): Promise<string | null> {
  refreshInFlight ??= runRefresh().finally(() => { refreshInFlight = null; });
  return refreshInFlight;
}

export async function getAccessToken(): Promise<string | null> {
  const tokens = await loadTokens();
  if (!tokens) return null;
  if (tokens.expiresAt - Date.now() > REFRESH_MARGIN_MS) return tokens.accessToken;
  return forceRefresh();
}

export async function validate(): Promise<Session> {
  if (!(await loadTokens())) return LOGGED_OUT;
  const accessToken = await getAccessToken();
  if (!accessToken) return getSession(); // refresh failed: loggedOut if cleared, else offline
  let response: Response;
  try {
    response = await fetch(VALIDATE_URL, { headers: { Authorization: `OAuth ${accessToken}` } });
  } catch {
    return getSession(); // a network failure must not log the viewer out
  }
  if (response.status === 401) {
    await clearTokens();
    return LOGGED_OUT;
  }
  return getSession();
}

/** Best effort: never rejects, and gives up after REVOKE_TIMEOUT_MS. */
async function revokeToken(token: string): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REVOKE_TIMEOUT_MS);
  try {
    await fetch(REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: TWITCH_CLIENT_ID, token }),
      signal: controller.signal,
    });
  } catch { /* revoking is best effort */ } finally {
    clearTimeout(timer);
  }
}

export async function logout(): Promise<Session> {
  const tokens = await loadTokens();
  // Local state goes first, so a slow or failed revoke can't leave the viewer logged in here.
  await clearTokens();
  await chrome.storage.local.remove(['emoteCache', 'channels']);
  if (tokens) {
    // Started, not awaited. Twitch documents revoking access tokens; a refresh token may get a harmless 400.
    void revokeToken(tokens.accessToken);
    void revokeToken(tokens.refreshToken);
  }
  return LOGGED_OUT;
}
