# Twitch emote combos: design

Date: 2026-12-13
Status: awaiting approval

Calls marked **(my call)** were made by Claude while writing this up and were
not discussed. Everything else was decided in conversation with Ben.

## Intent

Twitch's emote picker is slow for anything you say often. Emotes are just text
codes, so a string like `LUL LUL Kappa` renders as emotes when sent. Viewers
should be able to save emotes and sequences of emotes once, then get them into
chat in one click without opening the picker.

This is a Chrome extension published under teknal-studio for any Twitch viewer
to install.

## Goals

- Save "combos": a message made of emotes, plain text, or both.
- Open the extension from the Chrome toolbar and scroll a list of saved combos
  that shows the real emote images, not the text codes.
- Send a combo straight to the chat of the channel in the current tab.
- Copy a combo's text to the clipboard, always available.
- Build combos inside the popup from the viewer's own emotes: everything they
  can use, including subscriptions.
- Tell the viewer plainly when sending isn't possible, and why.

## Non-goals (first version)

- Reading or changing the Twitch page. No content scripts.
- Capturing a combo from the Twitch chat box. May come later if people miss it.
- Image previews for BetterTTV, 7TV and FrankerFaceZ emotes. They send fine as
  text and preview as plain text.
- Browsers other than Chrome.
- Sharing combos between people, import and export, analytics, a backend.
- Chrome Web Store listing work (store assets, privacy policy). The build must
  not block it, but it is a separate piece of work.

## Anti-goals

These would make it a failure even if it works:

- A message is ever sent without the viewer clicking Send on that combo.
- The extension asks for more Twitch permissions than the two it needs.
- Login tokens leave the device (for example by going into synced storage).
- Sending depends on Twitch's page markup.

## Approaches considered

**A. Work through the page like a user.** A script on twitch.tv reads the chat
box and types and sends for you. No login, and third-party emotes come for
free, but it breaks when Twitch changes its chat markup.

**B. Hook Twitch's internal code,** as 7TV and FrankerFaceZ do. More dependable
sending than A, far more code, and more breakage on Twitch deploys.

**C. Twitch's official API with OAuth login.** The viewer logs in with Twitch
inside the extension. Sending and the emote list both come from the API.
Stable, gives exact refusal reasons, and gives the viewer's full emote list.
Costs a login step and a registered Twitch app, and third-party emotes aren't
covered.

**Picked: C.** Ben's reasoning: a login is an acceptable ask, the API gives all
of the viewer's subscriptions and available emotes to show in the extension,
and it is better than hacking around Twitch.

A follow-on decision: because C gives the full emote list, combos are built in
the popup only. The extension never touches the Twitch page; it only reads the
current tab's address to know which channel to send to.

## What the viewer sees

Popup, roughly 380 wide by 560 tall **(my call)**:

```
┌──────────────────────────────────────┐
│ Emote Combos        [search…]  [+]  ⚙│
│ Sending to: somechannel              │
├──────────────────────────────────────┤
│ hype                                 │
│ 🟣🟣🟣 LETS GO 🟣🟣🟣     [Send] [Copy] ⋯│
├──────────────────────────────────────┤
│ 😂😂😂                   [Send] [Copy] ⋯│
├──────────────────────────────────────┤
│ gg                                   │
│ 👏 GG 👏                 [Send] [Copy] ⋯│
│                 …scrolls…            │
└──────────────────────────────────────┘
```

- The second line shows where Send will go, or why it can't:
  "Open a Twitch channel to send".
- Each row: optional name, the rendered combo, Send, Copy, and a menu (⋯) with
  Edit and Delete.
- `[+]` opens the builder. ⚙ holds log out, the logged-in account
  name, and "refresh my emotes".

### States

| State | List | Copy | Send | Builder |
|---|---|---|---|---|
| Logged out | not shown | not shown | not shown | not shown |
| Logged in, tab is not a Twitch channel | shown | works | disabled, "Open a Twitch channel to send" | works |
| Logged in, tab is a Twitch channel | shown | works | enabled | works |

Logged out, the popup shows a "Log in with Twitch" button and nothing else
(Ben's decision, 2026-12-13, replacing an earlier design that showed the list
with Copy working). The login window closes the popup, so the popup learns the
outcome by asking for the session each time it opens, and a second click while
a login is already open joins it instead of starting another: Chrome allows
only one at a time. Saved combos are kept while logged out and reappear after
login.

Logged in with no combos: an empty-list prompt pointing at `[+]` **(my call)**.

### Sending

- Clicking Send posts the combo's text to the channel in the current tab.
- On success the row shows "Sent" briefly and the popup stays open, so several
  can be sent in a row **(my call)**.
- If Twitch refuses the message, the row shows the reason in plain words. The
  API returns a reason code and a message; map the known codes to friendly
  text and fall back to Twitch's own message for unknown ones:

  | Code | Shown as |
  |---|---|
  | `followers_only_mode` | This chat is followers-only |
  | `subs_only_mode` | This chat is subscribers-only |
  | `emote_only_mode` | This chat is emote-only, and this combo has other text |
  | `slow_mode` | Slow mode is on, wait a moment |
  | `msg_duplicate` | Twitch blocked this as a repeat of your last message |
  | `user_timed_out` | You're timed out in this chat |
  | `unique_mode` | This chat only allows unique messages |
  | `automod_held` | Held for moderator review |
  | `channel_suspended` | This channel is unavailable |

- No pre-check of chat settings before sending **(my call)**. Send and report
  what Twitch says; it is one fewer request and can't disagree with the result.
- "Haven't accepted the channel's chat rules" is a case Ben called out. The
  API docs don't say how it behaves. It must be tested early (see First
  proofs) and handled with whatever Twitch returns.

### Copying

Copy puts the combo's exact text on the clipboard and shows "Copied" briefly.
It works whenever the list is shown, whether or not the tab is a channel.

### Building and editing a combo

- A text field holding the message, with a live preview of how it renders.
- Typing a few letters of an emote name offers matching emotes; picking one
  inserts its name.
- A searchable grid of the viewer's emotes below the field. Clicking an emote
  appends it. Grouped by where the emote comes from (global, each subscribed
  channel, follower emotes for the current channel, other) with channel names
  shown **(my call)**.
- Optional name.
- Save is blocked with a clear message if the text is empty or over 500
  characters, Twitch's limit for one message.
- Editing uses the same screen, pre-filled.
- Typing a combo by hand without picking from the grid is allowed. Any word
  that isn't one of the viewer's emotes previews as plain text.

### Managing the list

**(my calls)**

- Search filters by name and by text.
- Drag to reorder; the order is saved.
- Delete asks for confirmation.

## How it works

### Shape

A Manifest V3 extension with two parts:

- **Popup**: all of the interface.
- **Background service worker**: owns login, tokens and every Twitch API call.
  The popup asks it to do things by message. One owner for tokens matters
  because Twitch's refresh tokens are single-use: two parts refreshing at once
  would log the viewer out.

Chrome permissions: `identity`, `storage`, `activeTab`, `alarms`, plus host
access to `api.twitch.tv` and `id.twitch.tv`. No host access to `twitch.tv`
itself and no content scripts.

### Login

- Twitch app registered by Ben at dev.twitch.tv as a **public** client. Its
  client ID is not secret and ships in the extension. There is no client
  secret and no server.
- Flow: authorization code with PKCE, opened with
  `chrome.identity.launchWebAuthFlow`, redirecting to
  `https://<extension-id>.chromiumapp.org/`. Twitch's authentication docs, as
  read on 2026-12-13, list PKCE for public clients: the token exchange omits
  the client secret and returns both an access and a refresh token. Older
  write-ups say Twitch has no PKCE support; the docs are the newer source, and
  first proof 1 settles it either way.
- The extension ID must stay fixed so the registered redirect address stays
  valid. Pin it with a `key` in the manifest, generated locally for
  development **(my call)**. The Chrome Web Store assigns its own ID on first
  upload, so at publish time the store ID's redirect address is added to the
  Twitch app as a second address (Twitch apps allow several), and the store's
  key replaces the local one in the manifest.
- Scopes: `user:write:chat` and `user:read:emotes`. Nothing else.
- Tokens are kept in `chrome.storage.local`, never in synced storage.
- Access tokens last about four hours. Refresh when one is near expiry and on
  any 401, then retry the request once. Store the new refresh token each time.
- Refresh tokens expire after 30 days, so a viewer who hasn't opened the
  extension in a month logs in again. Combos are unaffected.
- Twitch requires apps to validate the token on start and hourly. Do it on
  service worker start and with a `chrome.alarms` timer. A failed validation
  logs the viewer out locally.
- Log out clears tokens and the cached emote list, and revokes the token with
  Twitch. Combos stay.
- **Fallback if the PKCE flow fails for any reason** (redirect address
  rejected, or the token exchange demands a secret): the device code flow. It
  needs no redirect, works for public clients, and keeps refresh tokens, so
  the rest of this section stands. The implicit flow is not used: it gives no
  refresh token, so viewers would be logged out every time the token expires.
  Device code login looks like this **(my call)**:
  - The popup shows a short code and an "Open Twitch to approve" button, which
    opens Twitch's activation page in a new tab.
  - The popup closes when that tab opens, so the service worker does the
    waiting: it polls Twitch until the viewer approves or the code expires.
  - Reopening the popup shows the current state: still waiting (with the
    code), logged in, or expired with a "try again" button.
  - With this flow the redirect address and the pinned extension ID are not
    needed.

### Emotes

- After login, fetch all pages of Get User Emotes
  (`GET /helix/chat/emotes/user`) and cache them in `chrome.storage.local`.
- Refresh the cache when the popup opens and the cache is over an hour old,
  and from "refresh my emotes" **(my call)**.
- When the current tab is a channel, also request with that channel's
  `broadcaster_id`, which adds its follower emotes.
- Image addresses come from the template the API returns:
  `https://static-cdn.jtvnw.net/emoticons/v2/{id}/{format}/{theme_mode}/{scale}`.
  Prefer the animated format when the emote has one, match the popup's light
  or dark theme, and use the 2x scale for sharpness **(my call)**.
- Channel names for grouping come from Get Users in batches of up to 100 ids,
  cached.

### Combos

- The saved text is the truth. It is exactly what gets sent or copied.
- Preview: split the text on spaces; a word that exactly matches an emote name
  (case-sensitive, as Twitch requires) is drawn as that emote's image; anything
  else is drawn as text.
- Each combo also keeps a small snapshot of the emotes it used when saved
  (name and emote id) **(my call)**. This lets previews draw
  before the emote list loads. If a snapshotted emote is no longer in the
  viewer's list, for example after a subscription lapses, the preview still
  shows it but marks it as "you may no longer have this emote".
- Stored in `chrome.storage.sync`, one item per combo plus one item for the
  order, so combos follow the viewer across their Chrome browsers. Sync has a
  quota (about 100 KB total and 8 KB per item). If a save fails on quota, say
  so and keep the popup's state intact.

Fields **(my call)**: id, optional name, text, emote snapshot, created time,
updated time.

### Knowing which channel to send to

- Read the active tab's address when the popup opens (`activeTab` covers this).
- Recognise a channel from: `twitch.tv/<login>` and its sub-pages,
  `twitch.tv/popout/<login>/chat`, `twitch.tv/moderator/<login>`,
  `twitch.tv/embed/<login>/chat`, with or without `www.` or `m.`.
- First path segments that are Twitch pages rather than channels (`directory`,
  `videos`, `settings`, `subscriptions`, `inventory`, `drops`, `wallet`,
  `search`, `downloads`, `turbo`, `jobs`, `p`, `friends`, and similar) are not
  channels.
- Turn the login into a `broadcaster_id` with Get Users
  (`GET /helix/users?login=`), cached. If Twitch returns no user, treat the tab
  as not a channel.

### Sending

`POST /helix/chat/messages` with `broadcaster_id`, `sender_id` (the logged-in
viewer) and `message`. Read `is_sent` and `drop_reason` from the response.
Handle 401 (refresh and retry once), 422 (too long), 429 ("You're sending too
fast, wait a moment"), and network failure ("Couldn't reach Twitch").

## First proofs

Results, 2026-12-13: Ben ran the proof build. Login with PKCE through
`launchWebAuthFlow` completed and a message sent through the API appeared in a
live channel's chat. So the PKCE flow stands and the device code fallback is
not built. Proof 2 (unaccepted chat rules) has not been run yet; until it is,
that case shows whatever message Twitch returns.

Two things the docs don't settle. Prove both on live Twitch before building
the rest, because either could change the design:

1. Twitch accepts `https://<extension-id>.chromiumapp.org/` as a redirect
   address and the PKCE flow completes from the extension. If not, switch to
   the device code flow.
2. What the send endpoint returns when the viewer hasn't accepted a channel's
   chat rules. Add what's learned to the reason table. The banned case is
   checked only if a suitable channel is handy; otherwise it falls back to
   showing Twitch's own message.

Who runs them **(my call)**: Ben, with his own Twitch account, because the
proofs need a real Twitch login and send real chat messages. The build starts
with a small throwaway proof build (login, then one send button) and stops
there until Ben has run both proofs and reported what happened. The by-hand
tests under Testing are also Ben's to run, on channels he picks.

## Tools **(my call)**

TypeScript, Vite for the build, Preact for the popup, Vitest for tests. Ben
left the tooling to the builder; these keep the extension small.

## Testing

- Automated: splitting text into emotes and words, recognising channels from
  addresses, the token refresh and retry logic, the reason-code mapping, and
  storage of combos, all with Twitch and Chrome APIs faked.
- By hand on live Twitch: login, log out, sending in an open chat, in
  followers-only and emote-only chats, a duplicate message, sending from
  popout chat, copy on a non-Twitch tab.

## What Ben needs to do

- Register the Twitch app (public client) and provide its client ID.
- Add the extension's redirect address to that app once the extension ID is
  pinned.
- Run the two first proofs with the proof build and report the results.
- Run the by-hand tests on live Twitch before release.
- At publish time: add the store ID's redirect address to the Twitch app.

## Left to the builder

- File and module layout.
- Visual styling of the popup, within the layout above.
- Exact wording of messages.
- How the emote grid stays fast with a few thousand emotes.
