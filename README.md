<div align="center">

# 🎵 open-music-bot

**A small Discord music bot you host yourself.**<br>
It plays YouTube and YouTube Music in a voice channel, with no Google login or API key.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js 22.12+](https://img.shields.io/badge/node-%3E%3D22.12-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![discord.js v14](https://img.shields.io/badge/discord.js-v14-5865F2?logo=discord&logoColor=white)](https://discord.js.org)
[![Docker](https://img.shields.io/badge/docker-compose-2496ED?logo=docker&logoColor=white)](compose.yml)
[![Buy Me a Coffee](https://img.shields.io/badge/buy%20me%20a%20coffee-support-FFDD00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/nostax)

</div>

## ✨ Features

- 🔍 Plays song names, video links and playlist links from YouTube or YouTube Music
- 🔁 Loop, shuffle and edit the queue, with buttons on every "Now playing" message
- 🔑 No Google login or API key needed
- 🔒 Supports Discord's end-to-end encrypted voice (DAVE)
- 🐳 Starts with one Docker Compose command
- 🛠️ Built with [discord.js](https://discord.js.org), [yt-dlp](https://github.com/yt-dlp/yt-dlp) and FFmpeg

## 🎮 Commands

| Command | What it does |
|---|---|
| `/play query [source] [next]` | Plays a song name, video link or playlist link, or adds it to the queue. `source` picks YouTube (default) or YouTube Music for name searches. `next` puts it at the front of the queue. |
| `/skip`, `/skipto position` | Skips the current song, or skips to a song in the queue |
| `/pause`, `/resume` | Pauses and resumes |
| `/nowplaying` | Shows the current song and how far it has played |
| `/queue` | Shows what is playing, what is next and who added it |
| `/loop mode` | Repeats the current song, the whole queue, or nothing |
| `/shuffle` | Shuffles the queue |
| `/remove position`, `/move from to` | Removes or moves a song in the queue |
| `/clear` | Empties the queue but keeps playing the current song. Turns off queue loop. |
| `/stop` | Clears the queue and leaves |
| `/help` | Lists every command, visible only to you |

The "Now playing" message has ⏯️ ⏭️ ⏹️ buttons. They work only for people in the bot's voice channel, like the commands.

> [!NOTE]
> The bot leaves 5 minutes after the queue ends, or 1 minute after everyone else has left the channel.

## 🚀 Setup

You need [Docker](https://docs.docker.com/get-started/get-docker/) with Compose, and a Discord server where you have the Manage Server permission.

1. **Create the bot.** In the [Discord Developer Portal](https://discord.com/developers/applications), create a new application.
   - On the **Installation** page, tick **Guild Install** and set the install link to **None**.
   - On the **Bot** page, turn off **Public Bot**, then click **Reset Token** and copy the token.
2. **Add your token.** Copy `.env.example` to `.env` and paste the token after `DISCORD_TOKEN=`.
3. **Start it.**
   ```
   docker compose up -d --build
   ```
4. **Invite it.** Open the invite link shown by:
   ```
   docker compose logs bot
   ```

> [!WARNING]
> Anyone with your token can control your bot. Never share or commit `.env`. If the token leaks, click **Reset Token** in the Developer Portal.

## 🩺 Troubleshooting

- **YouTube stopped working:** run `docker compose restart`. Every start updates yt-dlp.
- **"Sign in to confirm you're not a bot":** YouTube often blocks cloud servers. A home connection is more reliable.
- **"Installation type not supported":** tick **Guild Install** on the **Installation** page.
- **No "Now playing" messages, `Missing Access` in the logs:** give the bot View Channel and Send Messages in that text channel.
- **Anything else:** check `docker compose logs bot`.

## ⚠️ Limits

- Playlists are cut to 100 songs.
- Age-restricted, private and members-only videos don't play, because they need a login.
- The queue is kept in memory, so a restart clears it.

## 🧑‍💻 Development

Needs Node.js 22.12 or newer.

```
npm install
npm test
```

## ⚖️ Legal

This project is not affiliated with Discord, YouTube or Google. It includes no music. [YouTube's terms](https://www.youtube.com/t/terms) restrict automated access and streaming music from the service, and copyright law varies by country. You are responsible for how you use it.

## ☕ Support

If this bot is useful to you, you can [buy me a coffee](https://buymeacoffee.com/nostax).

## 📄 License

[MIT](LICENSE): free to use, change and share.
