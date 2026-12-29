# Environment variables

All environment variables used by this project, their default value, and what they do.

## Save folder

| Variable | Default | Used by | Description |
| --- | --- | --- | --- |
| `SAVE_DIR` | `data` (CORS) / project root (game server) / `wiki` folder (wiki) | `cors.js`, `server.js`, `backup-server.js`, `config.js`, `world.js`, `wiki/app.py`, `wiki/server.js` | Folder for saved data: accounts, secrets, skins, capes, worlds, settings and mods. Use a folder name such as `saves`, a relative path such as `saves/world1`, or a full path such as `/var/game-data`. Relative paths start at the project root. |
| `DATA_DIR` | none | Same files as `SAVE_DIR` | Old name for `SAVE_DIR`. It still works when `SAVE_DIR` is not set. |
| `DB_NAME` | `auth.db` (auth server) / `wiki.db` (wiki) | `cors.js`, `wiki/app.py`, `wiki/server.js` | Database file name in the save folder. Use a name such as `game.db` or just `game`. The `.db` ending is added when it is missing. Set it to keep the wiki and auth data in separate databases. |

## Auth, site and tunnel (`cors.js`, `tunnel.js`)

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `6006` | HTTP port for the auth, skin and OAuth API. |
| `TUNNEL_PORT` | `6007` | WebSocket port for the game traffic relay. |
| `SITE_DIR` | folder of `cors.js` | Folder with the built web client files. |
| `SITE_HOSTNAMES` | `breakmine.com` | Comma-separated host names that get the web client. |
| `SITE_PORT` | `8000` | Port for the static file server. Used in the container start script. |
| `CORS_ORIGINS` | empty | Comma-separated list of allowed origins. Empty allows all origins. |
| `TRUST_PROXY` | `1` | Proxy hops to trust for client IP. Accepts a number, `true`, `false` or a string. |
| `ADMIN_PASSWORD` | random value in `secrets.json` | Admin panel password. It overrides the stored value. |
| `OAUTH_ISSUER` | request origin | Issuer URL for OAuth tokens. |
| `OAUTH_CLIENTS` | none | JSON array of trusted OAuth clients. Each item has `client_id`, `name` and `redirect_uris`. |

## Game server (`server.js` and server modules)

| Variable | Default | Description |
| --- | --- | --- |
| `SERVER_PORT` | `6008` | Game server port. |
| `ADMIN_PASSCODE` | none | Password for the game server admin panel at `/admin`. The panel is off when empty. |
| `SUPER_OPS` | none | Comma-separated player names that are always super operators. |
| `SERVER_DISABLE_TNT` | off | Set to `1`, `true`, `yes` or `on` to disable TNT. |
| `SERVER_DISABLE_LIQUID_FLOW` | off | Set to `1`, `true`, `yes` or `on` to disable liquid flow. |
| `SERVER_DISABLE_MOB_GRIEFING` | off | Set to `1`, `true`, `yes` or `on` to stop mobs from breaking or changing blocks. |
| `SERVER_ICON` | none | Server icon. Accepts a data URL, an http(s) URL or a file path. |
| `SERVER_MOD_URLS` | none | Comma- or space-separated mod URLs. The server downloads and installs them at start. |
| `MULTISERVER_CHILD` | none | Set to `1` by the multiserver parent. It locks the child to one server. Do not set it yourself. |
| `MULTISERVER_PORTS` | none | Set by the multiserver parent as `name:port,name:port`. Do not set it yourself. |
| `NODE_ENV` | none | Standard Node value. `production` turns off Electron dev mode. |

## Build and publish

| Variable | Default | Description |
| --- | --- | --- |
| `SINGLEFILE_BUILD` | none | Set to `true` by the single-file build. The client then uses single-file mode. |
| `DATA_STORE_REPO` | `git@github.com:Breakmine-Team/data-store.git` | Data store git repository for `scripts/publish-single.js`. |
| `DATA_STORE_BRANCH` | `main` | Branch for `scripts/publish-single.js`. |

## Quick JSON server (`quickjson-server.js`)

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `25565` | Listen port. A command-line argument overrides it. |

## Wiki, mods and bug tracker (`wiki/`)

| Variable | Default | Description |
| --- | --- | --- |
| `WIKI_DATA_DIR` | `wiki` folder | Folder for the wiki database, mod files, temp mods and images. It overrides `SAVE_DIR` and `DATA_DIR` for the wiki. A relative path starts at the project root. |
| `WIKI_ADMIN_PASSWORD` | none | Password for the `kai` admin account. Editing is locked when empty. |
| `WIKI_SECRET_KEY` | built-in value | Secret that signs login cookies. Change it in production. |
| `WIKI_DEBUG` | off | Set to `1`, `true`, `yes` or `on` to turn on debug mode. |
| `DISCORD_CLIENT_ID` | none | Discord OAuth client ID. Needed for the Discord login button. |
| `DISCORD_CLIENT_SECRET` | none | Discord OAuth client secret. Needed for the Discord login button. |
| `DISCORD_REDIRECT_BASE` | none | Base URL for Discord OAuth redirects. |
| `WIKI_PORT` | `8001` | Wiki port. Falls back to `PORT`. |
| `MODS_PORT` | `8004` | Mods app port. |
| `BUGS_PORT` | `8002` | Bug tracker port. |
| `PORT` | `8001` (Flask) / `8001` (Node) | Port for `wiki/server.js`, and fallback for `WIKI_PORT`. |
| `SSL_PORT` | `8443` | HTTPS port for `wiki/server.js`. |
