# Twitch Emote Combos Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Chrome extension where a Twitch viewer saves emote combos, sees them as real emote images in a toolbar popup, and sends or copies one in a click.

**Architecture:** Manifest V3 extension with two parts. A background service worker owns Twitch login, tokens and every Twitch API call; a Preact popup holds all the interface and talks to the worker by message. Combos live in `chrome.storage.sync`; tokens and the emote cache live in `chrome.storage.local`. No content scripts.

**Tech Stack:** TypeScript, Vite (plain multi-entry build, static manifest), Preact, Vitest with jsdom and `@testing-library/preact`.

**Spec:** `docs/superpowers/specs/2026-12-13-emote-combos-design.md`

## Global Constraints

- Twitch scopes are exactly `user:write:chat` and `user:read:emotes`. Never add another.
- Chrome permissions are exactly `identity`, `storage`, `activeTab`, `alarms`; host permissions exactly `https://api.twitch.tv/*` and `https://id.twitch.tv/*`. No content scripts, no host access to `twitch.tv`.
- Tokens are stored only in `chrome.storage.local`. Combos are stored in `chrome.storage.sync`.
- Only the service worker reads tokens or calls Twitch. The popup never does.
- A chat message is sent only from a click on that combo's Send button.
- One message is at most 500 characters.
- Emote name matching is exact and case-sensitive.
- The service worker can be stopped at any moment: keep no state only in memory that a later request needs. Read it from storage.
- Work on branch `feat/emote-combos`, created from `docs/design-spec`. If a worktree is used it goes in `.worktrees/emote-combos` inside this repo, never beside it.
- Commits use the repo's configured git identity. No Claude or Anthropic attribution in commits, PR titles or PR bodies.

## Review Focus

1. Two requests arrive while the access token is expired: exactly one refresh request goes to Twitch and both requests succeed (refresh tokens are single-use). Test in Task 3.
2. The service worker restarts between login and the next request: the session is still logged in and the hourly check is still scheduled. Tests in Tasks 3 and 7.
3. Combo text with newlines, tabs, repeated spaces or surrounding whitespace: saved as one line, and the preview never drops or reorders words. Tests in Tasks 2 and 6.
4. Tab addresses that look like channels but aren't: `https://twitch.tv.evil.com/x`, `https://clips.twitch.tv/x`, `https://www.twitch.tv/directory`, `chrome://extensions`, an undefined address. None may enable Send. Test in Task 2.
5. Send clicked twice quickly: one message goes out. Test in Task 8.

## File Structure

```
public/manifest.json          extension manifest (static)
popup.html                    popup entry page
vite.config.ts                build + Vitest config
src/config.ts                 client ID, scopes, Twitch URLs, limits
src/shared/types.ts           all shared types
src/shared/tokenize.ts        text -> preview segments, emote snapshots, text normalising
src/shared/channel.ts         tab address -> channel login
src/shared/dropReasons.ts     Twitch refusal code -> friendly text
src/shared/emoteUrl.ts        emote image address
src/shared/comboStore.ts      combos in chrome.storage.sync
src/shared/messages.ts        popup <-> worker request/response types and call()
src/background/pkce.ts        PKCE verifier and challenge
src/background/tokenStore.ts  tokens in chrome.storage.local
src/background/auth.ts        login, logout, refresh, validate
src/background/helix.ts       Twitch API calls with refresh-and-retry
src/background/emoteCache.ts  emote list fetch, cache, owner names
src/background/channels.ts    login -> broadcaster id, cached
src/background/index.ts       message router, alarms, startup
src/popup/main.tsx            mounts App
src/popup/App.tsx             screens and state
src/popup/hooks.ts            useSession, useChannel, useCombos, useEmotes
src/popup/ComboPreview.tsx    renders segments
src/popup/ComboRow.tsx        one row: name, preview, Send, Copy, menu
src/popup/ComboList.tsx       search, list, reorder
src/popup/Builder.tsx         create/edit screen
src/popup/EmoteGrid.tsx       searchable grouped emote grid
src/popup/Settings.tsx        account, log out, refresh emotes
src/popup/styles.css
test/chromeFake.ts            fake chrome.* for tests
test/*.test.ts(x)             one test file per source file
```

---

### Task 1: Scaffold and proof build

Proves the two things the spec's "First proofs" section says the docs don't settle. The scaffold, `config.ts` and `pkce.ts` are kept. The proof popup is thrown away in Task 8.

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `.gitignore`, `public/manifest.json`, `popup.html`, `src/config.ts`, `src/background/pkce.ts`, `src/background/index.ts`, `src/popup/main.tsx`, `README.md`
- Test: `test/pkce.test.ts`

**Interfaces:**
- Produces: `config.ts` exports `TWITCH_CLIENT_ID: string`, `SCOPES = ['user:write:chat', 'user:read:emotes']`, `AUTHORIZE_URL = 'https://id.twitch.tv/oauth2/authorize'`, `TOKEN_URL = 'https://id.twitch.tv/oauth2/token'`, `VALIDATE_URL = 'https://id.twitch.tv/oauth2/validate'`, `REVOKE_URL = 'https://id.twitch.tv/oauth2/revoke'`, `HELIX_URL = 'https://api.twitch.tv/helix'`, `MAX_MESSAGE_LENGTH = 500`.
- Produces: `pkce.ts` exports `createVerifier(): string` and `challengeFor(verifier: string): Promise<string>`.

- [ ] **Step 1: Scaffold.** `npm init -y`; install `preact`; dev-install `typescript vite @preact/preset-vite vitest jsdom @testing-library/preact @types/chrome`. Scripts: `"build": "vite build"`, `"test": "vitest run"`, `"typecheck": "tsc --noEmit"`. `vite.config.ts`: preact preset; `build.rollupOptions.input = { popup: 'popup.html', background: 'src/background/index.ts' }`; `output.entryFileNames = '[name].js'`; `test.environment = 'jsdom'`. `.gitignore`: `node_modules`, `dist`, `key.pem`, `.worktrees/`.

- [ ] **Step 2: Pin the extension ID.** Run these and keep `key.pem` out of git:

```bash
openssl genrsa 2048 | openssl pkcs8 -topk8 -nocrypt -out key.pem
openssl rsa -in key.pem -pubout -outform DER | openssl base64 -A
openssl rsa -in key.pem -pubout -outform DER | shasum -a 256 | head -c32 | tr 0-9a-f a-p
```

The second command's output is the manifest `key`; the third is the extension ID. Record the ID and the redirect address `https://<id>.chromiumapp.org/` in `README.md`.

- [ ] **Step 3: Write `public/manifest.json`.** `manifest_version: 3`, name `Emote Combos for Twitch`, version `0.1.0`, the `key`, `action.default_popup: "popup.html"`, `background: { "service_worker": "background.js", "type": "module" }`, and the permissions from Global Constraints.

- [ ] **Step 4: Write the failing PKCE test** in `test/pkce.test.ts`:

```ts
it('verifier is 43-128 URL-safe characters and differs each call', () => {
  const a = createVerifier(), b = createVerifier();
  expect(a).toMatch(/^[A-Za-z0-9\-._~]{43,128}$/);
  expect(a).not.toBe(b);
});
it('challenge matches the RFC 7636 appendix B vector', async () => {
  expect(await challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'))
    .toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
});
```

- [ ] **Step 5:** Run `npx vitest run test/pkce.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 6:** Implement `src/background/pkce.ts` with `crypto.getRandomValues` and `crypto.subtle.digest('SHA-256')`, base64url without padding.
- [ ] **Step 7:** Run the test again. Expected: PASS.

- [ ] **Step 8: Proof worker and popup.** `src/config.ts` with the client ID Ben supplies. In `src/background/index.ts`, handle two messages. `proof/login`: build the authorize URL (`response_type=code`, `client_id`, `redirect_uri = chrome.identity.getRedirectURL()`, `scope` space-joined, random `state`, `code_challenge`, `code_challenge_method=S256`), run `chrome.identity.launchWebAuthFlow({ url, interactive: true })`, check `state`, POST form-encoded `client_id`, `code`, `code_verifier`, `grant_type=authorization_code`, `redirect_uri` to `TOKEN_URL`, then GET `VALIDATE_URL` with `Authorization: OAuth <token>`; return every raw response body. `proof/send { login, text }`: `GET /users?login=`, then `POST /chat/messages`, return the raw response. `src/popup/main.tsx`: a Log in button, a channel-login field, a text field, a Send button, and a `<pre>` showing the raw JSON of the last response.

- [ ] **Step 9:** Run `npm run build && npm run typecheck`. Expected: both succeed, `dist/` holds `manifest.json`, `popup.html`, `background.js`.

- [ ] **Step 10: Commit.**

```bash
git add -A && git commit -m "Scaffold extension and add login/send proof build"
```

- [ ] **Step 11: STOP. Ben runs the proofs.** Ben registers the redirect address on the Twitch app, loads `dist/` unpacked at `chrome://extensions`, and reports the raw JSON for:
  1. Log in. Does the token response contain `access_token` and `refresh_token`?
  2. Send to a channel whose chat he can use.
  3. Send to a channel whose chat rules he has not accepted.
  4. Optional: send to a channel where he is banned.

  Do not start Task 2 until these results are in. Then:
  - Login worked: skip Task 4.
  - Login failed: do Task 4, and in Task 3 skip the `login()` steps that Task 4 replaces.
  - Add the codes seen in 3 and 4 to the table in Task 2 Step 5, and to the spec's reason table.

---

### Task 2: Shared pure helpers

**Files:**
- Create: `src/shared/types.ts`, `src/shared/tokenize.ts`, `src/shared/channel.ts`, `src/shared/dropReasons.ts`, `src/shared/emoteUrl.ts`
- Test: `test/tokenize.test.ts`, `test/channel.test.ts`, `test/dropReasons.test.ts`, `test/emoteUrl.test.ts`

**Interfaces:**
- Produces, in `types.ts`:

```ts
export interface Emote { id: string; name: string; type: string; ownerId: string;
  formats: string[]; themes: string[]; scales: string[]; }
export interface EmoteList { emotes: Emote[]; owners: Record<string, string>;
  template: string; fetchedAt: number; }
export interface EmoteRef { name: string; id: string; animated: boolean; }
export interface Combo { id: string; name?: string; text: string; emotes: EmoteRef[];
  createdAt: number; updatedAt: number; }
export type Segment =
  | { kind: 'emote'; name: string; id: string; animated: boolean; missing: boolean }
  | { kind: 'text'; text: string };
export type Session = { status: 'loggedOut' }
  | { status: 'loggedIn'; userId: string; login: string };
export interface Channel { login: string; id: string; displayName: string; }
export type SendResult = { ok: true } | { ok: false; reason: string };
```

- Produces: `normalizeText(raw: string): string`; `tokenize(text: string, current: Map<string, Emote> | null, snapshot: EmoteRef[]): Segment[]`; `snapshotFor(text: string, current: Map<string, Emote>): EmoteRef[]`; `channelLoginFromUrl(url: string | undefined): string | null`; `describeDropReason(code: string, message: string): string`; `emoteImageUrl(id: string, animated: boolean, theme: 'light' | 'dark'): string`.

- [ ] **Step 1: Write failing tokenize tests.**

```ts
const emote = (name: string, id: string, formats = ['static']): Emote =>
  ({ id, name, type: 'globals', ownerId: '0', formats, themes: ['light','dark'], scales: ['1.0','2.0','3.0'] });
const current = new Map([['LUL', emote('LUL','425618')], ['Kappa', emote('Kappa','25')]]);

it('normalizeText makes one trimmed line', () => {
  expect(normalizeText('  LUL\n\tLUL   Kappa \r\n')).toBe('LUL LUL Kappa');
});
it('mixes emotes and words in order', () => {
  expect(tokenize('LUL GG Kappa', current, [])).toEqual([
    { kind: 'emote', name: 'LUL', id: '425618', animated: false, missing: false },
    { kind: 'text', text: 'GG' },
    { kind: 'emote', name: 'Kappa', id: '25', animated: false, missing: false },
  ]);
});
it('is case-sensitive', () => {
  expect(tokenize('lul', current, [])).toEqual([{ kind: 'text', text: 'lul' }]);
});
it('uses the snapshot when the list is not loaded', () => {
  expect(tokenize('subHype', null, [{ name: 'subHype', id: '9', animated: true }]))
    .toEqual([{ kind: 'emote', name: 'subHype', id: '9', animated: true, missing: false }]);
});
it('marks a snapshotted emote missing when the loaded list lacks it', () => {
  expect(tokenize('subHype', current, [{ name: 'subHype', id: '9', animated: true }])[0])
    .toMatchObject({ kind: 'emote', missing: true });
});
it('joined back, segments reproduce the text', () => {
  const text = 'LUL :) <b> Kappa';
  const words = tokenize(text, current, []).map(s => s.kind === 'emote' ? s.name : s.text);
  expect(words.join(' ')).toBe(text);
});
it('snapshotFor lists each used emote once, animated when available', () => {
  const m = new Map([['Wave', emote('Wave','7',['static','animated'])]]);
  expect(snapshotFor('Wave hi Wave', m)).toEqual([{ name: 'Wave', id: '7', animated: true }]);
});
```

- [ ] **Step 2:** Run `npx vitest run test/tokenize.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `tokenize.ts`. `normalizeText` replaces every run of whitespace with one space and trims. `tokenize` splits on single spaces; a word is an emote if `current` has it, else if `snapshot` has it (`missing` is true only when `current` is non-null and lacks it).
- [ ] **Step 4:** Run again. Expected: PASS.

- [ ] **Step 5: Write failing channel and drop-reason tests.**

```ts
it.each([
  ['https://www.twitch.tv/SomeChannel', 'somechannel'],
  ['https://twitch.tv/somechannel/', 'somechannel'],
  ['https://m.twitch.tv/somechannel?x=1#y', 'somechannel'],
  ['https://www.twitch.tv/somechannel/videos', 'somechannel'],
  ['https://www.twitch.tv/popout/somechannel/chat', 'somechannel'],
  ['https://www.twitch.tv/moderator/somechannel', 'somechannel'],
  ['https://www.twitch.tv/embed/somechannel/chat', 'somechannel'],
])('%s -> %s', (url, login) => expect(channelLoginFromUrl(url)).toBe(login));

it.each([
  undefined, '', 'chrome://extensions', 'https://www.twitch.tv/',
  'https://www.twitch.tv/directory', 'https://www.twitch.tv/directory/all',
  'https://www.twitch.tv/settings/profile', 'https://www.twitch.tv/videos/123',
  'https://www.twitch.tv/popout', 'https://twitch.tv.evil.com/somechannel',
  'https://clips.twitch.tv/abc', 'https://dashboard.twitch.tv/u/somechannel',
  'https://www.twitch.tv/bad-name!', 'http://www.twitch.tv/somechannel',
])('%s -> null', (url) => expect(channelLoginFromUrl(url)).toBeNull());
```

```ts
it('maps known codes', () => {
  expect(describeDropReason('followers_only_mode', 'x')).toBe('This chat is followers-only');
  expect(describeDropReason('msg_duplicate', 'x'))
    .toBe('Twitch blocked this as a repeat of your last message');
});
it('falls back to Twitch message, then to a generic line', () => {
  expect(describeDropReason('new_code', 'Twitch says no')).toBe('Twitch says no');
  expect(describeDropReason('new_code', '')).toBe("Twitch didn't accept this message");
});
```

- [ ] **Step 6:** Run both. Expected: FAIL.
- [ ] **Step 7:** Implement `channel.ts`: host must be exactly `twitch.tv`, `www.twitch.tv` or `m.twitch.tv` over `https:`; a login matches `/^[a-z0-9_]{1,25}$/` after lowercasing. Reserved first segments: `directory videos settings subscriptions inventory drops wallet search downloads turbo jobs p friends following store prime payments privacy legal team teams user annual-recap`. For `popout`, `moderator` and `embed` the login is the second segment.
  Implement `dropReasons.ts` with the nine code-to-text rows copied verbatim from the spec's Sending table, plus any codes Ben reported in Task 1.
- [ ] **Step 8:** Run both. Expected: PASS.

- [ ] **Step 9: Emote address.** Test, then implement:

```ts
expect(emoteImageUrl('25', false, 'dark'))
  .toBe('https://static-cdn.jtvnw.net/emoticons/v2/25/static/dark/2.0');
expect(emoteImageUrl('7', true, 'light'))
  .toBe('https://static-cdn.jtvnw.net/emoticons/v2/7/animated/light/2.0');
```

- [ ] **Step 10:** Run `npm test && npm run typecheck`. Expected: PASS. Commit:

```bash
git add src/shared test && git commit -m "Add shared helpers for previews, channels and refusal reasons"
```

---

### Task 3: Token store and login

**Files:**
- Create: `test/chromeFake.ts`, `src/background/tokenStore.ts`, `src/background/auth.ts`
- Test: `test/auth.test.ts`

**Interfaces:**
- Consumes: `createVerifier`, `challengeFor`, `config.ts`, `Session`.
- Produces: `chromeFake.ts` exports `installChromeFake(): ChromeFake`, which sets `globalThis.chrome` with in-memory `storage.local` and `storage.sync` (`get`, `set`, `remove`, `onChanged`), `alarms` (`create`, `get`, `onAlarm`), `identity` (`getRedirectURL`, `launchWebAuthFlow` as `vi.fn`), `tabs.query` as `vi.fn`, `runtime` (`sendMessage`, `onMessage`, `onStartup`, `onInstalled`), and a helper `failNextSyncSet(message: string)`.
- Produces: `tokenStore.ts` exports `interface Tokens { accessToken: string; refreshToken: string; expiresAt: number; userId: string; login: string }`, `loadTokens(): Promise<Tokens | null>`, `saveTokens(t: Tokens): Promise<void>`, `clearTokens(): Promise<void>`. Storage key `tokens` in `chrome.storage.local`.
- Produces: `auth.ts` exports `login(): Promise<Session>`, `logout(): Promise<Session>`, `getSession(): Promise<Session>`, `getAccessToken(): Promise<string | null>`, `forceRefresh(): Promise<string | null>`, `validate(): Promise<Session>`.

- [ ] **Step 1: Write failing tests** with `fetch` stubbed by `vi.fn`:

```ts
it('login stores tokens locally and returns the session');
  // launchWebAuthFlow resolves to redirect?code=abc&state=<sent state>
  // token POST body has client_id, code=abc, code_verifier, grant_type=authorization_code,
  //   redirect_uri, and NO client_secret
  // -> { status: 'loggedIn', userId: '42', login: 'ben' }; storage.local.tokens set;
  //    storage.sync untouched
it('login rejects when the returned state differs');
it('login returns loggedOut when the viewer closes the window');
it('two login() calls while the Twitch window is open call launchWebAuthFlow once and both get the session');
  // launchWebAuthFlow rejects -> { status: 'loggedOut' }, nothing stored
it('getAccessToken returns the stored token when more than 5 minutes remain');
it('getAccessToken refreshes when under 5 minutes remain and stores the NEW refresh token');
it('two getAccessToken calls during one expiry make exactly one refresh request', async () => {
  const [a, b] = await Promise.all([getAccessToken(), getAccessToken()]);
  expect(a).toBe('new-access'); expect(b).toBe('new-access');
  expect(tokenRequests()).toHaveLength(1);
});
it('a refresh answered 400 clears tokens and returns null');
it('getSession reads storage, so it survives a module reload');
  // saveTokens(...); vi.resetModules(); re-import auth -> loggedIn
it('validate keeps the session on 200 and clears it on 401');
it('logout revokes, clears tokens and the emote cache, keeps combos');
  // storage.local keys 'tokens' and 'emoteCache' gone; storage.sync unchanged
```

- [ ] **Step 2:** Run `npx vitest run test/auth.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `chromeFake.ts`, `tokenStore.ts` and `auth.ts`. `login()` is the Task 1 flow moved here, storing `expiresAt = now + expires_in * 1000` and the `user_id` and `login` from validate. Refresh is `POST TOKEN_URL` with `grant_type=refresh_token`, `refresh_token`, `client_id`. Hold the in-flight refresh in one module-level promise so concurrent callers share it. `logout()` posts `client_id` and `token` to `REVOKE_URL` and ignores its failure.
- [ ] **Step 4:** Run again. Expected: PASS. Run `npm run typecheck`.
- [ ] **Step 5: Commit.**

```bash
git add src/background test && git commit -m "Add Twitch login, token storage and refresh"
```

---

### Task 4: Device code login (only if Task 1's login proof failed)

**Files:**
- Create: `src/background/deviceCode.ts`
- Modify: `src/background/auth.ts`, `src/shared/types.ts`
- Test: `test/deviceCode.test.ts`

**Interfaces:**
- Produces: `type LoginProgress = { status: 'idle' } | { status: 'waiting'; userCode: string; verificationUri: string; expiresAt: number } | { status: 'expired' }`; `startDeviceLogin(): Promise<LoginProgress>`; `getLoginProgress(): Promise<LoginProgress>`; `pollDeviceLogin(): Promise<Session>`.
- Changes: `login()` in `auth.ts` is removed. Task 7 routes `auth/login` to `startDeviceLogin` (reply type `LoginProgress`) and adds `{ type: 'auth/progress' }` replying `LoginProgress`.
- Changes for the popup: wherever Tasks 8 and 10 show a "Log in with Twitch" button, the popup first calls `auth/progress`. While `waiting` it shows the code, an "Open Twitch to approve" button that opens `verificationUri` in a new tab, and re-checks `session/get` each time the popup opens. On `expired` it shows "That code expired" and a "Try again" button. Add a test for each of those three states to `test/Settings.test.tsx`.

- [ ] **Step 1: Write failing tests:** start posts `client_id` and `scopes` to `https://id.twitch.tv/oauth2/device` and stores the pending login in `chrome.storage.local` under `pendingLogin`; a poll answered `authorization_pending` keeps waiting; a poll answered with tokens stores them and clears `pendingLogin`; after `expiresAt` progress is `expired`; progress survives `vi.resetModules()`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Poll with `grant_type=urn:ietf:params:oauth:grant-type:device_code`, `device_code`, `client_id`, `scopes`. Polling is driven by a `chrome.alarms` alarm named `device-poll` so it continues while the popup is closed; the alarm is cleared on success or expiry.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Remove `"key"` from the manifest and the redirect notes from `README.md`. Commit:

```bash
git add -A && git commit -m "Use device code login"
```

---

### Task 5: Twitch API client, emote cache and channel lookup

**Files:**
- Create: `src/background/helix.ts`, `src/background/emoteCache.ts`, `src/background/channels.ts`
- Test: `test/helix.test.ts`, `test/emoteCache.test.ts`, `test/channels.test.ts`

**Interfaces:**
- Consumes: `getAccessToken`, `forceRefresh`, `getSession`, `describeDropReason`, types.
- Produces: `helix.ts` exports `class NotLoggedInError extends Error`, `helixFetch(path: string, init?: RequestInit): Promise<Response>`, `sendChatMessage(broadcasterId: string, text: string): Promise<SendResult>`.
- Produces: `emoteCache.ts` exports `getEmotes(opts: { broadcasterId?: string; force?: boolean }): Promise<EmoteList>`. Storage key `emoteCache` in `chrome.storage.local`.
- Produces: `channels.ts` exports `resolveChannel(url: string | undefined): Promise<Channel | null>`. Storage key `channels` in `chrome.storage.local`.

- [ ] **Step 1: Write failing helix tests.**

```ts
it('sends Authorization: Bearer and Client-Id');
it('on 401 refreshes once, retries once, and returns the second response');
it('throws NotLoggedInError when there is no token, without calling fetch');
it('sendChatMessage posts broadcaster_id, sender_id and message as JSON');
it.each([
  [{ data: [{ is_sent: true, drop_reason: null }] }, 200, { ok: true }],
  [{ data: [{ is_sent: false, drop_reason: { code: 'followers_only_mode', message: 'm' } }] }, 200,
    { ok: false, reason: 'This chat is followers-only' }],
  [{ message: 'The message is too large.' }, 422,
    { ok: false, reason: 'This combo is over 500 characters' }],
  [{}, 429, { ok: false, reason: "You're sending too fast, wait a moment" }],
  [{ message: 'forbidden thing' }, 403, { ok: false, reason: 'forbidden thing' }],
])('maps %j / %i', ...);
it('a network failure gives { ok: false, reason: "Couldn\'t reach Twitch" }');
it('not logged in gives { ok: false, reason: "Log in to send" }');
```

- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement `helix.ts`. **Step 4:** Run. Expected: PASS.

- [ ] **Step 5: Write failing emote cache and channel tests.**

```ts
it('follows pagination.cursor until it is absent and merges every page');
it('maps API fields to Emote (emote_type -> type, owner_id -> ownerId, format -> formats, ...)');
it('returns the cache without fetching when it is under 1 hour old');
it('refetches when the cache is over 1 hour old, and when force is true');
it('with broadcasterId, adds that channel\'s follower emotes without duplicating ids');
it('fills owners with display names via /users?id=, 100 ids per request, skipping ids "" and "0"');
it('if a refetch fails and a cache exists, returns the stale cache');
```

```ts
it('returns null without fetching when the address is not a channel');
it('looks up /users?login= and returns { login, id, displayName }');
it('returns null when Twitch returns no user');
it('second lookup of the same login is served from storage');
```

- [ ] **Step 6:** Run. Expected: FAIL.
- [ ] **Step 7:** Implement. `GET /chat/emotes/user?user_id=<session userId>` with `&after=` for paging and `&broadcaster_id=` when given. The follower-emote request is a separate one-page call whose result is merged into the returned list but not written to the cache, so the cache stays channel-independent.
- [ ] **Step 8:** Run `npm test && npm run typecheck`. Expected: PASS. Commit:

```bash
git add src/background test && git commit -m "Add Twitch API client, emote cache and channel lookup"
```

---

### Task 6: Combo storage

**Files:**
- Create: `src/shared/comboStore.ts`
- Test: `test/comboStore.test.ts`

**Interfaces:**
- Consumes: `Combo`, `EmoteRef`, `normalizeText`, `MAX_MESSAGE_LENGTH`.
- Produces: `listCombos(): Promise<Combo[]>` (in saved order); `saveCombo(input: { id?: string; name?: string; text: string; emotes: EmoteRef[] }): Promise<Combo>`; `deleteCombo(id: string): Promise<void>`; `reorderCombos(ids: string[]): Promise<void>`; `onCombosChanged(cb: () => void): () => void`; `class ComboError extends Error { kind: 'empty' | 'tooLong' | 'quota' }`.
- Storage: one `chrome.storage.sync` item per combo under `combo:<id>`, and `comboOrder: string[]`.

- [ ] **Step 1: Write failing tests.**

```ts
it('saves a new combo at the end of the order with an id and both timestamps');
it('normalises text on save: "  LUL\\n LUL " is stored as "LUL LUL"');
it('rejects empty or whitespace-only text with kind "empty"');
it('accepts 500 characters and rejects 501 with kind "tooLong"');
it('saving with an existing id keeps createdAt and position, updates updatedAt');
it('an empty name is stored as no name');
it('delete removes the item and its id from comboOrder');
it('reorder stores the new order; listCombos returns it');
it('combos missing from comboOrder are listed last by createdAt; order ids with no item are skipped');
it('a quota failure rejects with kind "quota" and leaves stored combos unchanged', async () => {
  chromeFake.failNextSyncSet('QUOTA_BYTES_PER_ITEM quota exceeded');
  await expect(saveCombo({ text: 'LUL', emotes: [] })).rejects.toMatchObject({ kind: 'quota' });
  expect(await listCombos()).toEqual([]);
});
it('onCombosChanged fires for a sync change to a combo key and not for a local change');
```

- [ ] **Step 2:** Run `npx vitest run test/comboStore.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Ids from `crypto.randomUUID()`. Write the combo item and `comboOrder` in a single `chrome.storage.sync.set` call so a failure leaves neither.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5: Commit.**

```bash
git add src/shared/comboStore.ts test/comboStore.test.ts && git commit -m "Add synced combo storage"
```

---

### Task 7: Worker message router and hourly token check

**Files:**
- Create: `src/shared/messages.ts`
- Modify: `src/background/index.ts` (replace the proof handlers)
- Test: `test/router.test.ts`

**Interfaces:**
- Consumes: everything exported by Tasks 3 and 5.
- Produces, in `messages.ts`:

```ts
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
export function call<R extends Request>(req: R): Promise<Reply<R>>;
```

- Produces: `index.ts` exports `handle(req: Request): Promise<unknown>` and `ensureValidateAlarm(): Promise<void>` for tests, and registers listeners at module top level.

- [ ] **Step 1: Write failing tests.**

```ts
it('routes each request type to its function and returns the result');
it('emotes/get returns null when logged out instead of throwing');
it('chat/send normalises nothing: the text sent is exactly the text received');
it('an unknown type rejects with "Unknown request"');
it('a thrown error reaches the popup as a rejected call(), not a hung promise');
it('ensureValidateAlarm creates "validate-token" every 60 minutes, once');
  // call twice -> alarms.create called once
it('worker start validates the token and re-creates the alarm');
  // simulate: tokens in storage, no alarm; import index -> validate fetch made, alarm exists
it('the "validate-token" alarm runs validate; a 401 logs the session out');
```

- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. `chrome.runtime.onMessage` listener returns `true` and replies `{ ok: true, value }` or `{ ok: false, error }`; `call()` unwraps that. Listeners for `onMessage`, `alarms.onAlarm`, `runtime.onStartup` and `runtime.onInstalled` are registered synchronously at the top of the module.
- [ ] **Step 4:** Run `npm test && npm run typecheck && npm run build`. Expected: PASS.
- [ ] **Step 5: Commit.**

```bash
git add -A && git commit -m "Add worker message router and hourly token check"
```

---

### Task 8: Popup list with Send and Copy

Replaces the proof popup.

**Files:**
- Create: `src/popup/App.tsx`, `src/popup/hooks.ts`, `src/popup/ComboPreview.tsx`, `src/popup/ComboRow.tsx`, `src/popup/ComboList.tsx`, `src/popup/styles.css`
- Modify: `src/popup/main.tsx`, `popup.html`
- Test: `test/ComboPreview.test.tsx`, `test/ComboRow.test.tsx`, `test/App.test.tsx`

**Interfaces:**
- Consumes: `call`, `listCombos`, `onCombosChanged`, `tokenize`, `emoteImageUrl`, types.
- Produces: `hooks.ts` exports `useSession(): { session: Session | null; login(): Promise<void>; logout(): Promise<void> }`, `useChannel(session: Session | null): Channel | null`, `useCombos(): { combos: Combo[]; reload(): void }`, `useEmotes(session: Session | null, channel: Channel | null): { list: EmoteList | null; byName: Map<string, Emote> | null; refresh(): void }`.
- Produces: `<ComboPreview text snapshot byName theme />`, `<ComboRow combo byName sendDisabledReason onSend onEdit onDelete />` where `sendDisabledReason: string | null` and `onSend: () => Promise<SendResult>`, `<ComboList combos ... />`, `<App />` with a `screen` state of `'list' | 'builder' | 'settings'`.

- [ ] **Step 1: Write failing component tests.**

```tsx
// ComboPreview
it('draws an emote as <img alt="LUL" title="LUL"> with the 2.0 address, and words as text');
it('a missing emote has title "You may no longer have this emote: subHype"');
it('with byName null and a snapshot, still draws images');

// ComboRow
it('shows the name when there is one');
it('Copy writes the exact combo text to the clipboard and shows "Copied"');
it('Send is disabled with the reason as its title when sendDisabledReason is set');
it('Send shows "Sent" on { ok: true } and the reason text on { ok: false }');
it('two fast clicks on Send call onSend once', async () => {
  const onSend = vi.fn(() => new Promise<SendResult>(() => {}));
  // click twice before it resolves
  expect(onSend).toHaveBeenCalledTimes(1);
});

// App
it('logged out: renders a "Log in with Twitch" button and nothing else');
  // no header, no search, no list rows, no +, no gear, even when combos exist in storage
it('clicking "Log in with Twitch" sends auth/login once; a second click while pending sends nothing');
it('on open, shows the list when session/get says loggedIn (login finished while the popup was closed)');
it('before session/get answers, renders nothing (no flash of the login button)');
it('logged in, tab not a channel: status line "Open a Twitch channel to send"');
it('logged in on a channel: status line "Sending to: <displayName>", Send enabled');
it('Send calls chat/send with that channel id and the combo text');
it('no combos and logged in: shows the prompt pointing at +');
it('the list re-renders when onCombosChanged fires');
```

- [ ] **Step 2:** Run `npx vitest run test/ComboPreview.test.tsx test/ComboRow.test.tsx test/App.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Implement. `useChannel` reads `chrome.tabs.query({ active: true, currentWindow: true })` and calls `channel/resolve` with the tab's address. Theme comes from `matchMedia('(prefers-color-scheme: dark)')`. Popup body is 380px wide, 560px tall, list scrolls. "Sent" and "Copied" clear after 1.5 seconds; a refusal reason stays until the next action on that row. Header layout follows the spec's sketch: title, search, `+`, gear; status line beneath.
- [ ] **Step 4:** Run `npm test && npm run typecheck && npm run build`. Expected: PASS.
- [ ] **Step 5: Commit.**

```bash
git add -A && git commit -m "Add popup list with send and copy"
```

---

### Task 9: Combo builder

**Files:**
- Create: `src/popup/Builder.tsx`, `src/popup/EmoteGrid.tsx`
- Modify: `src/popup/App.tsx`
- Test: `test/Builder.test.tsx`, `test/EmoteGrid.test.tsx`

**Interfaces:**
- Consumes: `saveCombo`, `ComboError`, `snapshotFor`, `normalizeText`, `ComboPreview`, `useEmotes`, `MAX_MESSAGE_LENGTH`.
- Produces: `<Builder combo? list byName onDone />` (`combo` present means edit), `<EmoteGrid list theme onPick />` where `onPick: (name: string) => void`.

- [ ] **Step 1: Write failing tests.**

```tsx
// EmoteGrid
it('groups: "Global" first, then one group per owner by display name A-Z, then "Other"');
  // "Other" holds emotes whose owner has no display name
it('follower emotes for the current channel appear under that channel name');
it('search filters by case-insensitive substring of the emote name across groups');
it('clicking an emote calls onPick with its exact name');
it('renders at most 200 emotes until "Show more" is clicked');

// Builder
it('clicking a grid emote appends its name with a single separating space');
it('typing "Kap" offers Kappa; choosing it replaces the partial word with "Kappa "');
it('the preview updates as the text changes');
it('shows a "n / 500" counter');
it('Save is blocked with "Add at least one emote or word" when the text is empty');
it('Save is blocked with "This combo is over 500 characters" at 501');
it('Save stores normalised text, the name, and snapshotFor(text)');
it('a quota failure shows "Chrome sync storage is full. Delete a combo and try again." and keeps the form');
it('edit mode is pre-filled and saves with the same id');
it('Cancel calls onDone without saving');
```

- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Autocomplete matches the word under the caret by case-insensitive prefix, shows up to 8 results, and needs at least 2 typed characters. The 200-emote cap is how the grid stays fast with thousands of emotes.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit.**

```bash
git add -A && git commit -m "Add combo builder with emote grid and autocomplete"
```

---

### Task 10: Search, reorder, delete and settings

**Files:**
- Create: `src/popup/Settings.tsx`
- Modify: `src/popup/ComboList.tsx`, `src/popup/ComboRow.tsx`, `src/popup/App.tsx`
- Test: `test/ComboList.test.tsx`, `test/Settings.test.tsx`

**Interfaces:**
- Consumes: `deleteCombo`, `reorderCombos`, `useSession`, `useEmotes`.
- Produces: `<Settings session onLogout onRefreshEmotes fetchedAt onBack />`.

- [ ] **Step 1: Write failing tests.**

```tsx
// ComboList
it('search filters by case-insensitive substring of name or text');
it('search with no matches shows "No combos match"');
it('the row menu has Edit and Delete');
it('Delete asks "Delete this combo?" and deletes only after Confirm');
it('dropping row 3 above row 1 calls reorderCombos with the new id order');
it('reordering is unavailable while a search is active');
it('"Move up" and "Move down" in the row menu reorder by one place');

// Settings
it('logged in: shows "Logged in as <login>", "Log out" and "Refresh my emotes"');
it('Refresh my emotes calls emotes/get with force: true and shows "Updated just now"');
it('Log out returns to the login-only screen; combos in storage are unchanged');
```

- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Reorder uses native HTML drag and drop on a row handle; the menu's Move up and Move down give the same result from the keyboard.
- [ ] **Step 4:** Run `npm test && npm run typecheck && npm run build`. Expected: PASS.
- [ ] **Step 5: Commit.**

```bash
git add -A && git commit -m "Add search, reorder, delete and settings"
```

---

### Task 11: README and release checklist

**Files:**
- Modify: `README.md`

- [ ] **Step 1:** Write `README.md`: what the extension does; setup (`npm install`, `npm run build`, load `dist/` unpacked); the Twitch app settings (public client, the redirect address, the two scopes); how the extension ID is pinned and that `key.pem` is never committed; the publish-time step from the spec (add the store ID's redirect address to the Twitch app, replace the manifest key with the store's).
- [ ] **Step 2:** Add a "Before release" checklist for Ben, copied from the spec's by-hand tests: log in; log out; send in an open chat; send in a followers-only chat; send in an emote-only chat with a text-and-emote combo; send the same combo twice quickly; send from popout chat; copy on a non-Twitch tab; log out and back in and confirm combos are still there; build a combo with a subscription emote and confirm its preview; leave the browser idle over 4 hours then send (exercises refresh).
- [ ] **Step 3:** Run `npm test && npm run typecheck && npm run build`. Expected: PASS.
- [ ] **Step 4: Commit.**

```bash
git add README.md && git commit -m "Document setup and release checklist"
```
- [ ] **Step 5: STOP.** Ben runs the "Before release" checklist on live Twitch.
