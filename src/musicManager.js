const {
    joinVoiceChannel,
    createAudioPlayer,
    createAudioResource,
    AudioPlayerStatus,
    VoiceConnectionStatus,
    entersState,
    StreamType
} = require('@discordjs/voice');
const { spawn } = require('child_process');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const {
    isGuildApproved,
    addExp,
    getMusicTierInfo,
    getCombatStats,
    trackQuestProgress,
    saveDB
} = require('./database');

const queues = new Map();

const AUDIO_FILTERS = {
    off: { label: '🎛️ EQ: Tắt', args: [] },
    bassboost: { label: '🔊 Bassboost', args: ['-af', 'bass=g=12:f=110:w=0.6'] },
    nightcore: { label: '⚡ Nightcore', args: ['-af', 'asetrate=48000*1.2,aresample=48000,atempo=1.05'] },
    vaporwave: { label: '🌊 Slowed', args: ['-af', 'asetrate=48000*0.85,aresample=48000'] },
    audio8d: { label: '🌀 8D Audio', args: ['-af', 'apulsator=hz=0.125'] }
};

function getQueue(guildId) {
    return queues.get(guildId);
}

function killProcesses(queue) {
    if (!queue) return;
    if (queue.ytProcess && !queue.ytProcess.killed) {
        try { queue.ytProcess.kill('SIGKILL'); } catch (_) {}
    }
    if (queue.ffmpegProcess && !queue.ffmpegProcess.killed) {
        try { queue.ffmpegProcess.kill('SIGKILL'); } catch (_) {}
    }
    queue.ytProcess = null;
    queue.ffmpegProcess = null;
}

function cleanupQueue(guildId) {
    const queue = queues.get(guildId);
    if (!queue) return;
    if (queue.rewardInterval) clearInterval(queue.rewardInterval);
    if (queue.emptyTimeout) clearTimeout(queue.emptyTimeout);
    if (queue.ignoreIdleTimer) clearTimeout(queue.ignoreIdleTimer);
    killProcesses(queue);
    try {
        if (queue.connection.state.status !== VoiceConnectionStatus.Destroyed) {
            queue.connection.destroy();
        }
    } catch (_) {}
    queues.delete(guildId);
}

function cleanupAllQueues() {
    for (const guildId of queues.keys()) {
        cleanupQueue(guildId);
    }
}

function skipSong(guildId) {
    const queue = queues.get(guildId);
    if (!queue) return { error: '❌ Hiện không có bài hát nào đang phát!' };
    if (queue.isProcessing) return { error: '⏳ Bot đang chuyển bài, vui lòng chờ giây lát!' };

    queue.skipping = true;
    killProcesses(queue);
    queue.player.stop();
    return { ok: true };
}

function formatDuration(seconds) {
    if (!seconds || isNaN(seconds)) return 'Live / N/A';
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    if (hrs > 0) return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    return `${mins}:${String(secs).padStart(2, '0')}`;
}

function getElapsedSeconds(queue) {
    if (!queue || !queue.startedAt) return 0;
    const now = queue.isPaused && queue.pausedAt ? queue.pausedAt : Date.now();
    return Math.max(0, Math.floor((now - queue.startedAt - (queue.pausedDuration || 0)) / 1000));
}

function buildTimelineBar(elapsedSec, totalSec) {
    if (!totalSec || isNaN(totalSec) || totalSec <= 0) return '🔘━━━━━━━━━━━ `LIVE`';
    const ratio = Math.max(0, Math.min(1, elapsedSec / totalSec));
    const pos = Math.round(ratio * 11);
    const bar = '━'.repeat(pos) + '🔘' + '━'.repeat(11 - pos);
    return `${bar} \`${formatDuration(elapsedSec)} / ${formatDuration(totalSec)}\``;
}

function fetchTracks(query) {
    return new Promise((resolve, reject) => {
        const isUrl = /^https?:\/\//i.test(query);
        const isPlaylistUrl = isUrl && /[?&]list=/i.test(query) && !/[?&]v=/i.test(query);
        const searchArg = isUrl ? query : `ytsearch1:${query}`;

        const args = [
            searchArg,
            '--dump-single-json',
            '--no-warnings',
            '--quiet'
        ];

        if (isPlaylistUrl) {
            args.push('--flat-playlist', '--playlist-end', '15');
        } else {
            args.push('--no-playlist');
        }

        const ytdlp = spawn('yt-dlp', args);

        let stdout = '';
        let stderr = '';
        ytdlp.stdout.on('data', chunk => (stdout += chunk));
        ytdlp.stderr.on('data', chunk => (stderr += chunk));

        ytdlp.on('error', err => reject(err));
        ytdlp.on('close', code => {
            if (code !== 0 || !stdout.trim()) return reject(new Error(stderr || 'Không tìm thấy bài hát'));
            try {
                const parsed = JSON.parse(stdout);
                if (Array.isArray(parsed.entries)) {
                    const tracks = parsed.entries
                        .filter(Boolean)
                        .slice(0, 15)
                        .map(v => ({
                            title: v.title || 'Không rõ tên bài hát',
                            url: v.webpage_url || (v.id ? `https://www.youtube.com/watch?v=${v.id}` : v.url),
                            durationSeconds: Number(v.duration) || 0,
                            duration: formatDuration(v.duration),
                            thumbnail: v.thumbnail || (v.thumbnails?.[0]?.url || '')
                        }))
                        .filter(t => Boolean(t.url));
                    if (!tracks.length) return reject(new Error('Playlist trống'));
                    return resolve(tracks);
                }

                resolve([{
                    title: parsed.title || 'Không rõ tên bài hát',
                    url: parsed.webpage_url || parsed.url,
                    durationSeconds: Number(parsed.duration) || 0,
                    duration: formatDuration(parsed.duration),
                    thumbnail: parsed.thumbnail || ''
                }]);
            } catch (e) {
                reject(e);
            }
        });
    });
}

function createMusicControlButtons(queue) {
    const loopLabel = queue.loop === 'off' ? '🔁 Lặp: Tắt' : queue.loop === 'song' ? '🔂 Lặp: 1 Bài' : '🔁 Lặp: Toàn bộ';
    const filterInfo = AUDIO_FILTERS[queue.filter] || AUDIO_FILTERS.off;

    const row1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('music_pause_resume')
            .setLabel(queue.isPaused ? '▶️ Tiếp tục' : '⏸️ Tạm dừng')
            .setStyle(queue.isPaused ? ButtonStyle.Success : ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId('music_skip')
            .setLabel('⏭️ Bỏ qua')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId('music_loop')
            .setLabel(loopLabel)
            .setStyle(queue.loop === 'off' ? ButtonStyle.Secondary : ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId('music_shuffle')
            .setLabel('🔀 Trộn bài')
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId('music_stop')
            .setLabel('⏹️ Dừng')
            .setStyle(ButtonStyle.Danger)
    );

    const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('music_vol_down')
            .setLabel('🔉 -20%')
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId('music_vol_up')
            .setLabel('🔊 +20%')
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId('music_filter')
            .setLabel(filterInfo.label)
            .setStyle(queue.filter === 'off' ? ButtonStyle.Secondary : ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId('music_save_pl')
            .setLabel('❤️ Lưu Playlist')
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId('music_queue')
            .setLabel(`📜 Hàng đợi (${queue.songs.length})`)
            .setStyle(ButtonStyle.Secondary)
    );

    return [row1, row2];
}

function createNowPlayingEmbed(song, queue) {
    const elapsedSec = getElapsedSeconds(queue);
    const statusText = queue.isPaused ? '⏸️ Tạm dừng' : '▶️ Đang phát';
    const timeline = buildTimelineBar(elapsedSec, song.durationSeconds);

    const embed = new EmbedBuilder()
        .setColor('#FF007F')
        .setAuthor({ name: `🎶 TRÌNH PHÁT NHẠC PRO v4.5 • ${statusText}` })
        .setTitle(song.title)
        .setURL(song.url)
        .setDescription(`${timeline}`)
        .addFields(
            { name: '⏱️ Thời lượng', value: `\`${formatDuration(elapsedSec)} / ${song.duration}\``, inline: true },
            { name: '👤 Yêu cầu bởi', value: `<@${song.requesterId}>`, inline: true },
            { name: '🔊 Âm lượng / EQ', value: `\`${Math.round(queue.volume * 100)}%\` | \`${queue.filter.toUpperCase()}\``, inline: true }
        )
        .setFooter({ text: '💡 Nghe nhạc tích lũy phút để thăng Cảnh Giới, hoàn thành Nhiệm Vụ & Boost RPG!' })
        .setTimestamp();

    if (song.thumbnail) embed.setThumbnail(song.thumbnail);
    return embed;
}

async function enqueuePrebuiltSongs(guild, textChannel, voiceChannel, songList, member) {
    if (!songList.length) return;
    const formatted = songList.map(s => ({ ...s, requesterId: member.id }));
    let queue = queues.get(guild.id);

    if (!queue) {
        await startNewQueue(guild, textChannel, voiceChannel, formatted);
    } else {
        queue.songs.push(...formatted);
        textChannel.send(`✅ Đã nạp **${formatted.length} bài hát** từ Playlist cá nhân vào hàng đợi!`);
    }
}

async function startNewQueue(guild, textChannel, voiceChannel, initialSongs) {
    const connection = joinVoiceChannel({
        channelId: voiceChannel.id,
        guildId: guild.id,
        adapterCreator: guild.voiceAdapterCreator,
        selfDeaf: true
    });

    const player = createAudioPlayer();
    connection.subscribe(player);

    const queue = {
        guildId: guild.id,
        textChannel,
        voiceChannel,
        connection,
        player,
        songs: [...initialSongs],
        loop: 'off',
        filter: 'off',
        volume: 1.0,
        currentResource: null,
        isPaused: false,
        pausedAt: 0,
        pausedDuration: 0,
        startedAt: 0,
        isProcessing: false,
        ignoreNextIdle: false,
        ignoreIdleTimer: null,
        skipping: false,
        ytProcess: null,
        ffmpegProcess: null,
        controlMessage: null,
        rewardInterval: null,
        emptyTimeout: null
    };

    queue.rewardInterval = setInterval(() => {
        if (!isGuildApproved(guild.id)) return cleanupQueue(guild.id);
        const currentChannel = guild.channels.cache.get(queue.voiceChannel.id);
        if (!currentChannel) return cleanupQueue(guild.id);

        const members = currentChannel.members.filter(m => !m.user.bot);
        if (members.size === 0) {
            if (!queue.emptyTimeout) {
                queue.emptyTimeout = setTimeout(() => {
                    const recheck = guild.channels.cache.get(queue.voiceChannel.id);
                    if (!recheck || recheck.members.filter(m => !m.user.bot).size === 0) {
                        textChannel.send('💤 Kênh thoại trống người quá 2 phút, bot tự động rời phòng để tiết kiệm năng lượng!');
                        cleanupQueue(guild.id);
                    }
                }, 120000);
            }
            return;
        } else if (queue.emptyTimeout) {
            clearTimeout(queue.emptyTimeout);
            queue.emptyTimeout = null;
        }

        members.forEach(m => {
            const { user } = addExp(guild.id, m.id, m.user.username, 15);
            const oldTier = getMusicTierInfo(user.musicSeconds).current.title;
            const { totalResourceMult } = getCombatStats(user, guild.id);

            user.gold += Math.round(25 * totalResourceMult);
            user.musicSeconds += 60;
            trackQuestProgress(user, 'listen', 1);

            const newTierObj = getMusicTierInfo(user.musicSeconds).current;
            if (newTierObj.title !== oldTier) {
                const promoEmbed = new EmbedBuilder()
                    .setColor(newTierObj.color)
                    .setTitle('✨ ĐỘT PHÁ CẢNH GIỚI ÂM NHẠC!')
                    .setDescription(
                        `Chúc mừng <@${m.id}> đã đạt mốc **${Math.floor(user.musicSeconds / 60)} phút** nghe nhạc và thăng lên danh hiệu:\n` +
                        `### ${newTierObj.title}\n` +
                        `• Boost Vàng & EXP: **+${Math.round(newTierObj.resourceBonus * 100)}%**\n` +
                        `• Boost Công Kích: **+${Math.round(newTierObj.atkBonus * 100)}%**\n` +
                        `• Tỉ lệ Chí Mạng: **+${Math.round(newTierObj.critBonus * 100)}%**`
                    );
                textChannel.send({ embeds: [promoEmbed] }).catch(() => {});
            }
        });
        saveDB();
    }, 60000);

    queues.set(guild.id, queue);

    player.on(AudioPlayerStatus.Idle, () => {
        const currentQueue = queues.get(guild.id);
        if (!currentQueue || currentQueue.isProcessing) return;

        if (currentQueue.ignoreNextIdle) {
            currentQueue.ignoreNextIdle = false;
            if (currentQueue.ignoreIdleTimer) {
                clearTimeout(currentQueue.ignoreIdleTimer);
                currentQueue.ignoreIdleTimer = null;
            }
            return;
        }

        const finishedSong = currentQueue.songs[0];
        if (currentQueue.skipping) {
            currentQueue.skipping = false;
            currentQueue.songs.shift();
        } else if (currentQueue.loop === 'song' && finishedSong) {
            // Giữ nguyên bài hiện tại
        } else if (currentQueue.loop === 'queue' && finishedSong) {
            currentQueue.songs.shift();
            currentQueue.songs.push(finishedSong);
        } else {
            currentQueue.songs.shift();
        }

        if (currentQueue.songs.length > 0) {
            processQueue(guild.id);
        } else {
            textChannel.send('🎵 Đã phát hết danh sách nhạc. Bot rời kênh thoại đây!');
            cleanupQueue(guild.id);
        }
    });

    player.on('error', error => {
        console.error('Lỗi AudioPlayer:', error.message);
        const currentQueue = queues.get(guild.id);
        if (!currentQueue) return;
        currentQueue.skipping = false;
        currentQueue.songs.shift();
        if (currentQueue.songs.length > 0) processQueue(guild.id);
        else cleanupQueue(guild.id);
    });

    connection.on(VoiceConnectionStatus.Disconnected, async () => {
        try {
            await Promise.race([
                entersState(connection, VoiceConnectionStatus.Signalling, 5000),
                entersState(connection, VoiceConnectionStatus.Connecting, 5000)
            ]);
        } catch {
            cleanupQueue(guild.id);
        }
    });

    await processQueue(guild.id);
}

async function playSong(guild, textChannel, voiceChannel, query, member) {
    let tracks;
    try {
        const rawTracks = await fetchTracks(query);
        tracks = rawTracks.map(t => ({ ...t, requesterId: member.id }));
    } catch (err) {
        console.error('Lỗi tìm nhạc:', err.message);
        return textChannel.send('❌ Không tìm thấy bài hát hoặc lỗi `yt-dlp`. Hãy thử từ khóa khác!');
    }

    let queue = queues.get(guild.id);

    if (!queue) {
        if (tracks.length > 1) {
            textChannel.send(`📑 Đã nạp **${tracks.length} bài hát** từ Playlist YouTube vào hàng đợi!`);
        }
        await startNewQueue(guild, textChannel, voiceChannel, tracks);
    } else {
        queue.songs.push(...tracks);
        if (tracks.length === 1) {
            const songInfo = tracks[0];
            const addedEmbed = new EmbedBuilder()
                .setColor('#00E5FF')
                .setDescription(`✅ Đã thêm **[${songInfo.title}](${songInfo.url})** (\`${songInfo.duration}\`) vào hàng đợi vị trí **#${queue.songs.length}**!`);
            textChannel.send({ embeds: [addedEmbed] });
        } else {
            const addedEmbed = new EmbedBuilder()
                .setColor('#00E5FF')
                .setDescription(`📑 Đã thêm **${tracks.length} bài hát** từ Playlist vào hàng đợi (Tổng: **${queue.songs.length} bài**)!`);
            textChannel.send({ embeds: [addedEmbed] });
        }
    }
}

async function processQueue(guildId, isFilterReload = false) {
    const queue = queues.get(guildId);
    if (!queue || queue.songs.length === 0 || queue.isProcessing) return;

    queue.isProcessing = true;
    queue.skipping = false;
    if (isFilterReload) {
        queue.ignoreNextIdle = true;
        if (queue.ignoreIdleTimer) clearTimeout(queue.ignoreIdleTimer);
        queue.ignoreIdleTimer = setTimeout(() => {
            queue.ignoreNextIdle = false;
            queue.ignoreIdleTimer = null;
        }, 1500);
    }
    const song = queue.songs[0];

    try {
        killProcesses(queue);

        const ytProcess = spawn('yt-dlp', [
            song.url,
            '-f', 'bestaudio/best',
            '-o', '-',
            '--no-playlist',
            '--quiet',
            '--no-warnings'
        ], { stdio: ['ignore', 'pipe', 'pipe'] });

        let ytStderr = '';
        ytProcess.stderr.on('data', chunk => {
            if (ytStderr.length < 400) ytStderr += chunk.toString();
        });

        const filterArgs = (AUDIO_FILTERS[queue.filter] || AUDIO_FILTERS.off).args;
        const ffmpegProcess = spawn('ffmpeg', [
            '-i', 'pipe:0',
            ...filterArgs,
            '-f', 's16le',
            '-ar', '48000',
            '-ac', '2',
            '-loglevel', 'quiet',
            'pipe:1'
        ], { stdio: ['pipe', 'pipe', 'ignore'] });

        ytProcess.on('error', err => console.error('Lỗi tiến trình yt-dlp:', err.message));
        ytProcess.on('close', code => {
            if (code !== 0 && code !== null && ytStderr.trim()) {
                console.error(`yt-dlp thoát với mã ${code}:`, ytStderr.trim());
            }
        });
        ffmpegProcess.on('error', err => console.error('Lỗi tiến trình ffmpeg:', err.message));

        ytProcess.stdout.pipe(ffmpegProcess.stdin);
        ytProcess.stdout.on('error', () => {});
        ffmpegProcess.stdin.on('error', () => {});

        queue.ytProcess = ytProcess;
        queue.ffmpegProcess = ffmpegProcess;

        const resource = createAudioResource(ffmpegProcess.stdout, {
            inputType: StreamType.Raw,
            inlineVolume: true
        });
        resource.volume.setVolume(queue.volume);
        queue.currentResource = resource;

        queue.player.play(resource);
        queue.isPaused = false;
        queue.pausedAt = 0;
        if (!isFilterReload) {
            queue.startedAt = Date.now();
            queue.pausedDuration = 0;
        }
        queue.isProcessing = false;

        const embed = createNowPlayingEmbed(song, queue);
        const rows = createMusicControlButtons(queue);

        if (!isFilterReload) {
            if (queue.controlMessage) {
                await queue.controlMessage.delete().catch(() => {});
            }
            queue.controlMessage = await queue.textChannel.send({ embeds: [embed], components: rows });
        } else if (queue.controlMessage) {
            await queue.controlMessage.edit({ embeds: [embed], components: rows }).catch(() => {});
        }
    } catch (err) {
        console.error('Lỗi stream bài hát:', err);
        queue.isProcessing = false;
        queue.ignoreNextIdle = false;
        queue.textChannel.send(`❌ Không thể phát bài **${song.title}**, đang chuyển bài tiếp theo...`);
        queue.songs.shift();
        if (queue.songs.length > 0) processQueue(guildId);
        else cleanupQueue(guildId);
    }
}

module.exports = {
    playSong,
    enqueuePrebuiltSongs,
    getQueue,
    skipSong,
    killProcesses,
    cleanupQueue,
    cleanupAllQueues,
    processQueue,
    createMusicControlButtons,
    createNowPlayingEmbed,
    AUDIO_FILTERS
};