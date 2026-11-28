# Minecraft recode in JavaScript (Breakmine: Revived)

### IMPORTANT
Before running the game, *make sure* you type: `node scripts/build-assets.js`!!!

*NOT OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG.*

## Documentation

- [Launcher API](LAUNCHER_API.md) : `?launcher=1` mode for the Electron launcher: auto sign-in, accounts, mods and game state.
- [QuickJSON protocol](QUICKJSON_PROTOCOL.md): the JSON-only multiplayer protocol. (I made it for ESP32 servers)

## Hosting

`npm run build:offline` produces the single-file build in `dist-single/` (~37 MiB). That is fine
as a GitHub release asset or in the data-store, but it is over Cloudflare Pages' 25 MiB per-file
limit, so Pages deploys the unbundled site instead:

- Build command: `npm run build:site`
- Build output directory: `public`

`scripts/build-assets.js` embeds the textures into `src/resources.js` (~24 MiB, just under the
Pages cap) and `scripts/build-site.js` assembles the same tree `Dockerfile.web` serves.