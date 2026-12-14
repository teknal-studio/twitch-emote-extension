# Emote Combos for Twitch

Chrome extension (Manifest V3, TypeScript, Vite, Preact) for saving emote combos and sending them to Twitch chat.

## Setup

1. Paste the public client ID of your Twitch app into `TWITCH_CLIENT_ID` in `src/config.ts` (it is safe to commit).
2. `npm install`, then `npm run build`.
3. Load `dist/` unpacked at `chrome://extensions`.

## Extension ID and redirect address

The manifest `key` pins the extension ID, so it stays the same on every machine.

- Extension ID: `bklfimjpodoeampnofenibdnbimebjde`
- Redirect address (register on the Twitch app): `https://bklfimjpodoeampnofenibdnbimebjde.chromiumapp.org/`

The private key `key.pem` is git-ignored. Do not commit it.

## Scripts

- `npm run build`: build to `dist/`
- `npm test`: run the tests
- `npm run typecheck`: type-check
