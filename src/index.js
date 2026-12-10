import {
  ActionRowBuilder, ApplicationIntegrationType, ButtonBuilder, ButtonStyle, Client, Events, GatewayIntentBits,
  InteractionContextType, MessageFlags, SlashCommandBuilder, escapeMarkdown,
} from 'discord.js';
import { VoiceConnectionStatus, entersState, joinVoiceChannel } from '@discordjs/voice';
import { Session } from './session.js';
import { findTracks } from './ytdlp.js';

if (!process.env.DISCORD_TOKEN) {
  console.error('DISCORD_TOKEN is missing. Copy .env.example to .env and paste your bot token.');
  process.exit(1);
}

const command = (name, description) =>
  new SlashCommandBuilder().setName(name).setDescription(description)
    .setContexts(InteractionContextType.Guild)
    .setIntegrationTypes(ApplicationIntegrationType.GuildInstall);

const commands = [
  command('play', 'Play a song or playlist, or add it to the queue')
    .addStringOption((o) =>
      o.setName('query').setDescription('Song name, or a YouTube / YouTube Music link').setRequired(true).setMaxLength(500))
    .addStringOption((o) =>
      o.setName('source').setDescription('Where to search (default: YouTube)').addChoices(
        { name: 'YouTube', value: 'youtube' },
        { name: 'YouTube Music', value: 'ytmusic' },
      ))
    .addBooleanOption((o) => o.setName('next').setDescription('Play it next instead of at the end of the queue')),
  command('skip', 'Skip the current song'),
  command('skipto', 'Skip to a song in the queue')
    .addIntegerOption((o) => o.setName('position').setDescription('Queue position').setRequired(true).setMinValue(1)),
  command('pause', 'Pause the music'),
  command('resume', 'Resume the music'),
  command('queue', 'Show what is playing and what is next'),
  command('nowplaying', 'Show the current song and how far it has played'),
  command('loop', 'Repeat the current song or the whole queue')
    .addStringOption((o) => o.setName('mode').setDescription('What to repeat').setRequired(true).addChoices(
      { name: 'Off', value: 'off' },
      { name: 'Current song', value: 'track' },
      { name: 'Whole queue', value: 'queue' },
    )),
  command('shuffle', 'Shuffle the queue'),
  command('remove', 'Remove a song from the queue')
    .addIntegerOption((o) => o.setName('position').setDescription('Queue position').setRequired(true).setMinValue(1)),
  command('move', 'Move a song to another place in the queue')
    .addIntegerOption((o) => o.setName('from').setDescription('Current position').setRequired(true).setMinValue(1))
    .addIntegerOption((o) => o.setName('to').setDescription('New position').setRequired(true).setMinValue(1)),
  command('clear', 'Remove every song from the queue, but keep playing the current one'),
  command('stop', 'Clear the queue and leave the voice channel'),
  command('help', 'List every command'),
];

// Built from the command list above, so it never goes out of date.
const HELP = [
  '**🎵 Commands**',
  ...commands.map(({ name, description, options }) => {
    const args = options.map((o) => (o.required ? o.name : `[${o.name}]`)).join(' ');
    return `\`/${name}${args ? ` ${args}` : ''}\` — ${description}`;
  }),
  '',
  'The "Now playing" message has ⏯️ ⏭️ ⏹️ buttons. Commands and buttons that control the music work only from the bot\'s voice channel.',
].join('\n');

const EMPTY_CHANNEL_MS = 60_000;
const LOOP_TEXT = { off: '➡️ Loop is off', track: '🔂 Looping the current song', queue: '🔁 Looping the queue' };
const sessions = new Map(); // guild id -> Session

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates],
  allowedMentions: { parse: [] },
});

const clock = (seconds, long = seconds >= 3600) =>
  new Date(seconds * 1000).toISOString().slice(long ? 11 : 14, 19);

function label({ title, duration }) {
  return duration ? `**${escapeMarkdown(title)}** (${clock(duration)})` : `**${escapeMarkdown(title)}**`;
}

const by = (track) => (track.by ? ` · <@${track.by}>` : ''); // allowedMentions is empty, so this never pings

const buttons = new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId('toggle').setEmoji('⏯️').setStyle(ButtonStyle.Secondary),
  new ButtonBuilder().setCustomId('skip').setEmoji('⏭️').setStyle(ButtonStyle.Secondary),
  new ButtonBuilder().setCustomId('stop').setEmoji('⏹️').setStyle(ButtonStyle.Secondary),
);

function startSession(voiceChannel, textChannel, tracks) {
  const { guild } = voiceChannel;
  const say = (msg) => textChannel?.send(msg).catch((err) => console.error('send:', err.message));
  // Only the newest "Now playing" message keeps its buttons.
  let panel;
  let announced; // the track the newest "Now playing" message is about
  const clearPanel = () => panel?.then((m) => m?.edit({ components: [] })).catch(() => {});
  const connection = joinVoiceChannel({
    channelId: voiceChannel.id,
    guildId: guild.id,
    adapterCreator: guild.voiceAdapterCreator,
  });
  const session = new Session({
    onPlay: (track) => {
      if (track === announced) return; // a looped replay: the current message still applies
      announced = track;
      clearPanel();
      panel = say({ content: `▶️ Now playing ${label(track)}${by(track)}`, components: [buttons] });
    },
    onError: (track, err) => say(`⚠️ Couldn't play ${label(track)}: ${err.message}`),
    onEnd: () => {
      clearPanel();
      clearTimeout(session.emptyTimer);
      sessions.delete(guild.id);
      if (connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
    },
  });
  session.add(tracks);
  sessions.set(guild.id, session);

  connection.subscribe(session.player);
  connection.on('error', (err) => console.error('voice:', err.message));
  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    try {
      // Being moved to another channel reconnects by itself; being kicked does not.
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
      ]);
    } catch {
      session.stop();
    }
  });

  entersState(connection, VoiceConnectionStatus.Ready, 20_000).then(
    () => session.run(),
    (err) => {
      console.error('voice connect:', err.message);
      say("⚠️ Couldn't connect to the voice channel.");
      session.onEnd();
    },
  ).catch(console.error);
}

async function play(interaction, voiceChannel) {
  if (!voiceChannel.joinable || !voiceChannel.speakable) {
    return interaction.reply({ content: 'I need the Connect and Speak permissions in your voice channel.', flags: MessageFlags.Ephemeral });
  }
  await interaction.deferReply();
  let tracks;
  try {
    tracks = await findTracks(interaction.options.getString('query'), interaction.options.getString('source'));
  } catch (err) {
    console.error('search:', err.cause?.message ?? err.message);
    return interaction.editReply(`⚠️ ${err.message}`);
  }
  if (!tracks.length) return interaction.editReply('Nothing found.');
  for (const t of tracks) t.by = interaction.user.id;
  const next = interaction.options.getBoolean('next') ?? false;

  // Looked up after the search: the previous session may have ended meanwhile.
  const session = sessions.get(interaction.guildId);
  if (session) session.add(tracks, next);
  else startSession(voiceChannel, interaction.channel, tracks);
  const added = tracks.length === 1 ? `Added ${label(tracks[0])}` : `Added ${tracks.length} songs`;
  return interaction.editReply(next && session ? `${added} to play next` : added);
}

function showQueue({ current, queue, loop }) {
  const lines = queue.slice(0, 10).map((t, i) => `${i + 1}. ${label(t)}${by(t)}`);
  if (queue.length > 10) lines.push(`…and ${queue.length - 10} more`);
  if (loop !== 'off') lines.push(LOOP_TEXT[loop]);
  // Whole lines only, so the 2000-character limit never cuts a mention or bold text in half.
  let text = current ? `▶️ ${label(current)}${by(current)}` : 'Nothing is playing right now.';
  for (const line of lines) {
    if (text.length + 1 + line.length > 2000) break;
    text += `\n${line}`;
  }
  return text;
}

function progressBar(played, duration, width = 16) {
  if (!duration) return clock(played);
  const filled = Math.min(width - 1, Math.floor((played / duration) * width));
  const long = duration >= 3600;
  return `${'▬'.repeat(filled)}🔘${'▬'.repeat(width - 1 - filled)} ${clock(played, long)} / ${clock(duration, long)}`;
}

function showNowPlaying({ current, player }) {
  if (!current) return 'Nothing is playing right now.';
  const played = Math.floor((player.state.resource?.playbackDuration ?? 0) / 1000);
  return `▶️ ${label(current)}${by(current)}\n${progressBar(played, current.duration)}`;
}

client.on(Events.InteractionCreate, async (interaction) => {
  if (!(interaction.isChatInputCommand() || interaction.isButton()) || !interaction.inCachedGuild()) return;
  const refuse = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
  try {
    const { guild, guildId, member, options } = interaction;
    const commandName = interaction.isButton() ? interaction.customId : interaction.commandName;
    if (commandName === 'help') return await interaction.reply({ content: HELP, flags: MessageFlags.Ephemeral });
    const session = sessions.get(guildId);
    if (commandName !== 'play' && !session) return await refuse('Nothing is playing.');
    if (commandName === 'queue') return await interaction.reply(showQueue(session));
    if (commandName === 'nowplaying') return await interaction.reply(showNowPlaying(session));

    const voiceChannel = member.voice.channel;
    if (!voiceChannel) return await refuse('Join a voice channel first.');
    const botChannelId = guild.members.me.voice.channelId;
    if (session && botChannelId && botChannelId !== voiceChannel.id) return await refuse('Join my voice channel first.');

    switch (commandName) {
      case 'play':
        return await play(interaction, voiceChannel);
      case 'skip':
        return await (session.skip() ? interaction.reply(`⏭️ Skipped by ${member}`) : refuse('Nothing to skip.'));
      case 'skipto': {
        const n = options.getInteger('position');
        return await (session.skipTo(n) ? interaction.reply(`⏭️ Skipped to song ${n}`) : refuse(`There is no song ${n} in the queue.`));
      }
      case 'toggle':
        if (session.player.unpause()) return await interaction.reply(`▶️ Resumed by ${member}`);
        if (session.player.pause()) return await interaction.reply(`⏸️ Paused by ${member}`);
        // Neither works while a song is loading or the voice connection is coming back.
        return await refuse(session.current ? 'The song is still loading. Try again in a moment.' : 'Nothing is playing.');
      case 'pause':
        return await (session.player.pause() ? interaction.reply('⏸️ Paused') : refuse('Nothing to pause.'));
      case 'resume':
        return await (session.player.unpause() ? interaction.reply('▶️ Resumed') : refuse('The music is not paused.'));
      case 'stop':
        session.stop();
        return await interaction.reply(`⏹️ Stopped by ${member}`);
      case 'loop':
        session.loop = options.getString('mode');
        return await interaction.reply(LOOP_TEXT[session.loop]);
      case 'shuffle':
        if (session.queue.length < 2) return await refuse('Add more songs to shuffle first.');
        session.shuffle();
        return await interaction.reply(`🔀 Shuffled ${session.queue.length} songs`);
      case 'remove': {
        const track = session.remove(options.getInteger('position'));
        return await (track ? interaction.reply(`🗑️ Removed ${label(track)}`) : refuse('There is no song at that position.'));
      }
      case 'move': {
        const to = Math.min(options.getInteger('to'), session.queue.length);
        const track = session.move(options.getInteger('from'), to);
        return await (track ? interaction.reply(`↕️ Moved ${label(track)} to position ${to}`) : refuse('There is no song at that position.'));
      }
      case 'clear': {
        session.queue.length = 0;
        // Queue loop would put the current song back and repeat it forever.
        const looped = session.loop === 'queue';
        if (looped) session.loop = 'off';
        return await interaction.reply(looped ? '🧹 Cleared the queue and turned off loop' : '🧹 Cleared the queue');
      }
    }
  } catch (err) {
    console.error('command:', err);
  }
});

// Leave an empty channel, but not over someone's brief connection drop.
client.on(Events.VoiceStateUpdate, ({ guild }) => {
  const session = sessions.get(guild.id);
  const channel = guild.members.me?.voice.channel;
  if (!session || !channel) return;
  if (channel.members.some((m) => !m.user.bot)) {
    clearTimeout(session.emptyTimer);
    session.emptyTimer = null;
  } else {
    session.emptyTimer ??= setTimeout(() => session.stop(), EMPTY_CHANNEL_MS);
  }
});

client.on(Events.Error, (err) => console.error('client:', err.message));

client.once(Events.ClientReady, async () => {
  await client.application.commands.set(commands);
  console.log(`Logged in as ${client.user.tag}`);
  // 3148800 = View Channel + Send Messages + Connect + Speak
  console.log(`Invite: https://discord.com/oauth2/authorize?client_id=${client.application.id}&scope=bot+applications.commands&permissions=3148800`);
});

await client.login(process.env.DISCORD_TOKEN);
