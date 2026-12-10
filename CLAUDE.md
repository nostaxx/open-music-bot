# open-music-bot

Self-hosted Discord music bot: discord.js v14 + @discordjs/voice, yt-dlp and FFmpeg. Plain ES modules, no build step, no TypeScript. Node 22.12+ locally; the Docker image uses Node 24.

## Layout

- `src/index.js` — slash commands, Discord client, voice connections, one `Session` per guild (`sessions` map). Leaves 1 minute after the channel empties (`EMPTY_CHANNEL_MS`).
- `src/session.js` — `Session`: one guild's queue and audio player. Waits `idleMs` (5 minutes) after the queue ends, then calls `onEnd` once.
- `src/ytdlp.js` — every yt-dlp call: `toTarget` (query → search or link), `toTracks`, `findTracks`, `openAudio`, `errorLine`. Playlists capped at `MAX_PLAYLIST` (100). `YTDLP_PATH` overrides the binary.
- `test/bot.test.js` — `node:test` tests. They use a fake `open` and short `idleMs`, so no network or Discord is needed.

## Commands

```
npm test                          # node --test
docker compose up -d --build      # run the bot (needs DISCORD_TOKEN in .env)
docker compose logs bot           # invite link and errors
```

## Rules

- Keep it small: only `discord.js` and `@discordjs/voice` as dependencies. Prefer the Node standard library over new packages.
- Keep all yt-dlp knowledge in `src/ytdlp.js`; YouTube only, no login, cookies or API keys.
- Add or update a test in `test/bot.test.js` for any logic change, and run `npm test` before committing.
- When behaviour, commands or limits change, update `README.md` too (commands table, Limits, Troubleshooting).
- Never commit `.env` or a token.
- Commit messages follow [Conventional Commits v1.0.0](https://www.conventionalcommits.org/en/v1.0.0/): `type(scope): description`, e.g. `fix(session): stop after skip on empty queue`.
