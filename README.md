# Emote Combos for Twitch

A Chrome extension (Manifest V3, TypeScript, Vite, Preact, Vitest) for saving emote combos and sending them to Twitch chat from the toolbar popup.

A combo is one chat message made of emotes, plain text, or both. You build it once, then send it to the channel in your current tab, or copy its text, with one click. The popup shows the real emote images, not the text codes.

A viewer can:

- Log in with Twitch.
- Build a combo from their own emotes, using the emote grid or by typing with autocomplete, and give it an optional name.
- Edit, delete (after a confirmation), search and drag-reorder saved combos.
- Send a combo to the chat of the Twitch channel in the active tab.
- Copy a combo's text to the clipboard.
- Refresh their emote list and log out from Settings.

The design and the implementation plan are in `docs/superpowers/`.

## How it works

The extension has two parts.

- The popup is all of the interface.
- The background service worker owns login, tokens and every Twitch API call. The popup asks it to act by message. The popup never reads tokens or calls Twitch's API. It loads emote images directly from Twitch's image CDN (`static-cdn.jtvnw.net`).

Data is stored in two places.

- Login tokens are in `chrome.storage.local`, on the device only.
- Combos are in `chrome.storage.sync`, so they follow you across your Chrome browsers. Saved combos are kept while logged out.

Logging out removes the login from this browser and asks Twitch to revoke it. To cut off access completely, you can also disconnect the app under Twitch Settings > Connections.

The extension uses Twitch's official API with an OAuth login (authorization code with PKCE, through `chrome.identity.launchWebAuthFlow`). It never touches the Twitch page. It has no content scripts. It only reads the active tab's address to find the channel to send to. A message is sent only when you click Send on that combo.

## Permissions

Chrome permissions:

- `identity`: runs the Twitch login window.
- `storage`: keeps tokens, the emote cache, a short-lived cache of channel lookups, and your combos.
- `activeTab`: reads the address of the current tab to find the channel.
- `alarms`: runs the hourly token check that Twitch requires.

Host permissions:

- `https://api.twitch.tv/*`: the emote list, user lookups and sending chat messages.
- `https://id.twitch.tv/*`: login, token refresh, validation and revoking.

There is no host access to `twitch.tv` itself.

Twitch scopes:

- `user:write:chat`: send a chat message as the viewer.
- `user:read:emotes`: read the emotes the viewer can use.

Do not add any other scope.

## Development setup

1. `npm install`
2. `npm run build`
3. Open `chrome://extensions`, turn on Developer mode, choose Load unpacked, and pick the `dist/` folder.

Other scripts:

- `npm test`: run the tests.
- `npm run typecheck`: type-check.

After a rebuild, reload the extension at `chrome://extensions`.

## Twitch app settings

Register the app at dev.twitch.tv.

- Client type: Public. There is no client secret and no server.
- OAuth redirect URL: `https://bklfimjpodoeampnofenibdnbimebjde.chromiumapp.org/`
- The client ID is public. It is committed in `src/config.ts` as `TWITCH_CLIENT_ID`.

## Extension ID and `key.pem`

The `key` field in `public/manifest.json` pins the extension ID, so the redirect address stays valid on every machine.

- Extension ID: `bklfimjpodoeampnofenibdnbimebjde`
- Redirect address: `https://bklfimjpodoeampnofenibdnbimebjde.chromiumapp.org/`

`key.pem` is the private key the manifest `key` was derived from. It is git-ignored and is never committed. You only need it if the manifest `key` has to be regenerated.

## Publishing to the Chrome Web Store

The Chrome Web Store assigns its own extension ID and key on first upload. At publish time:

1. Add the redirect address for the store's ID (`https://<store-id>.chromiumapp.org/`) to the Twitch app as a second redirect URL. Twitch apps allow several.
2. The uploaded package may need the `key` field removed from its manifest. Verify this at the first upload.
3. Keep the store's public key as the `key` in the development manifest (`public/manifest.json`), so the development ID matches the store ID.

Store assets and a privacy policy are separate work and are not covered here.

## Known limits

- BetterTTV, 7TV and FrankerFaceZ emotes send fine as text but preview as plain text.
- Chrome only.
- Login lasts as long as Chrome runs with the extension enabled at least once every 30 days. An hourly background check renews it. After that, log in again. Combos are not affected.
- One message is at most 500 characters.

## Before release

Run these on live Twitch, with your own account, on channels you choose.

- [ ] The logged-out popup shows only the "Log in with Twitch" button.
- [ ] Log in.
- [ ] Click Log in twice while the Twitch window is open. It does not show an error.
- [ ] Log out.
- [ ] Log out and back in. Your combos are still there.
- [ ] Send in an open chat.
- [ ] Send in a followers-only chat.
- [ ] Send in an emote-only chat with a text-and-emote combo.
- [ ] Send the same combo twice quickly.
- [ ] Send from popout chat. Open the popout chat address in a normal browser tab, since a popout window has no toolbar.
- [ ] Send to a channel whose chat rules you have not accepted. Note the message that appears: ______
- [ ] Copy on a non-Twitch tab.
- [ ] Build a combo with a subscription emote and confirm its preview.
- [ ] Drag-reorder a combo in real Chrome. The automated tests cannot exercise real drag and drop.
- [ ] Edit a combo and confirm its emote images survive.
- [ ] Delete a combo. It asks to confirm.
- [ ] Leave the browser idle for over 4 hours, then send. This exercises the token refresh.
- [ ] Cancel on Twitch's consent screen. The popup returns to the login button without an error.
- [ ] Log in from a browser not signed in to Twitch, and wait more than a minute on the Twitch screen before finishing.
- [ ] Disconnect the app in Twitch settings, then open the popup. It returns to the login button.
- [ ] Log out after the browser has been idle for more than 4 hours. The popup then shows only the login button.
- [ ] On an account with many subscriptions, check that follower emotes of the current channel appear in the grid.
