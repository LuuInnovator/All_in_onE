const fs = require('fs');
const path = require('path');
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

const COOKIES_PATH = path.resolve(process.cwd(), 'cookies.txt');
const YOUTUBE_PRIMARY_ARGS = 'youtube:player_client=default,web_safari,mweb';
const YOUTUBE_FALLBACK_ARGS = 'youtube:player_client=mweb,ios';
const PREFERRED_AUDIO_FORMAT = 'bestaudio[ext=opus]/bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best';

const AUDIO_FILTERS = {
    off: { label: '🎛️ EQ: Tắt', speed: 1.0, args: [] },
    bassboost: { label: '🔊 Bassboost', speed: 1.0, args: ['-af', 'equalizer=f=65:width_type=o:w=1.2:g=6,equalizer=f=130:width_type=o:w=1.0:g=3,alimiter=limit=0.92'] },
    nightcore: { label: '⚡ Nightcore', speed: 1.2, args: ['-af', 'asetrate=48000*1.15,aresample=48000,atempo=1.04,treble=g=2'] },
    vaporwave: { label: '🌊 Slowed', speed: 0.88, args: ['-af', 'asetrate=48000*0.88,aresample=48000,lowpass=f=14000'] },
    audio8d: { label: '🌀 8D Audio', speed: 1.0, args: ['-af', 'apulsator=hz=0.1:amount=0.45'] }
};

function getCookieArgs() {
    if (fs.existsSync(COOKIES_PATH)) {
        return ['--cookies', COOKIES_PATH];
    }
    return [];
}

function detectSourceType(url = '', query = '') {
    const target = String(url || query || '').toLowerCase();
    if (target.includes('soundcloud.com') || target.startsWith('scsearch')) return 'SoundCloud';
    if (target.includes('youtube.com') || target.includes('youtu.be') || target.startsWith('ytsearch')) return 'YouTube';
    return /^https?:\/\//i.test(target) ? 'Direct' : 'YouTube';
}

function isYoutubeBotBlockedError(err) {
    const msg = String(err?.message || err || '');
    return (
        msg.includes("Sign in to confirm you're not a bot") ||
        msg.includes('No player URL available') ||
        msg.includes('Requested format is not available') ||
        msg.includes('HTTP Error 403') ||
        msg.includes('403') ||
        msg.includes('Timeout')
    );
}

function getQueue(guildId) {
    return queues.get(guildId);
}

function toggleAutoplay(guildId) {
    const queue = queues.get(guildId);
    if (!queue) return { error: '❌ Hiện không có bài hát nào đang phát!' };
    queue.autoplay = !queue.autoplay;
    return { ok: true, autoplay: queue.autoplay };
}

function shuffleQueue(guildId) {
    const queue = queues.get(guildId);
    if (!queue || !Array.isArray(queue.songs) || queue.songs.length <= 2) {
        return { error: '⚠️ Cần ít nhất 3 bài trong hàng đợi để xáo trộn!' };
    }
    const current = queue.songs[0];
    const rest = queue.songs.slice(1);
    for (let i = rest.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    queue.songs = [current, ...rest];
    return { ok: true, count: rest.length };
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
    queue.playGeneration += 1;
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
    queue.isReloading = false;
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
    if (!queue) return 0;
    const baseOffset = queue.seekOffsetSeconds || 0;
    if (!queue.startedAt) return baseOffset;
    const now = queue.isPaused && queue.pausedAt ? queue.pausedAt : Date.now();
    const wallElapsed = Math.max(0, (now - queue.startedAt - (queue.pausedDuration || 0)) / 1000);
    return baseOffset + Math.floor(wallElapsed * (queue.speedRate || 1.0));
}

function buildTimelineBar(elapsedSec, totalSec) {
    if (!totalSec || isNaN(totalSec) || totalSec <= 0) return '🔘━━━━━━━━━━━ `LIVE`';
    const clamped = Math.min(elapsedSec, totalSec);
    const ratio = Math.max(0, Math.min(1, clamped / totalSec));
    const pos = Math.round(ratio * 11);
    const bar = '━'.repeat(pos) + '🔘' + '━'.repeat(11 - pos);
    return `${bar} \`${formatDuration(clamped)} / ${formatDuration(totalSec)}\``;
}

function runFetchTracksOnce(query, customSearchPrefix = 'ytsearch1', useFallbackClient = false) {
    return new Promise((resolve, reject) => {
        const isUrl = /^https?:\/\//i.test(query);
        const isSoundCloudUrl = isUrl && /soundcloud\.com/i.test(query);
        const isYoutubeUrl = isUrl && /youtube\.com|youtu\.be/i.test(query);
        const isPlaylistUrl = isUrl && /[?&]list=/i.test(query) && !/[?&]v=/i.test(query);

        const searchArg = isUrl
            ? query
            : (customSearchPrefix ? `${customSearchPrefix}:${query}` : query);

        const args = [
            searchArg,
            '--skip-download',
            '--force-ipv4',
            '--geo-bypass',
            '--no-check-certificates',
            '--no-warnings',
            '--quiet',
            '--dump-single-json'
        ];

        if (isYoutubeUrl || (!isUrl && String(customSearchPrefix).startsWith('ytsearch'))) {
            args.splice(1, 0, ...getCookieArgs());
            args.push('--extractor-args', useFallbackClient ? YOUTUBE_FALLBACK_ARGS : YOUTUBE_PRIMARY_ARGS);
        }

        if (isPlaylistUrl || (customSearchPrefix && !String(customSearchPrefix).endsWith('1'))) {
            args.push('--flat-playlist', '--playlist-end', '15');
        } else {
            args.push('--no-playlist');
        }

        const ytdlp = spawn('yt-dlp', args);
        let stdout = '';
        let stderr = '';
        let settled = false;

        const timer = setTimeout(() => {
            if (!settled) {
                settled = true;
                try { ytdlp.kill('SIGKILL'); } catch (_) {}
                reject(new Error('Quá thời gian tìm kiếm nhạc (Timeout)'));
            }
        }, 20000);

        ytdlp.stdout.on('data', chunk => (stdout += chunk));
        ytdlp.stderr.on('data', chunk => (stderr += chunk));

        ytdlp.on('error', err => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            reject(err);
        });

        ytdlp.on('close', code => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (code !== 0 || !stdout.trim()) return reject(new Error(stderr || 'Không tìm thấy bài hát'));
            try {
                const parsed = JSON.parse(stdout);
                const sourceName = isSoundCloudUrl
                    ? 'SoundCloud'
                    : (isYoutubeUrl ? 'YouTube' : detectSourceType(parsed.webpage_url || parsed.url, searchArg));

                if (Array.isArray(parsed.entries)) {
                    const tracks = parsed.entries
                        .filter(Boolean)
                        .slice(0, 15)
                        .map(v => {
                            const trackUrl = v.webpage_url || v.url || (v.id && String(customSearchPrefix).startsWith('ytsearch')
                                ? `https://www.youtube.com/watch?v=${v.id}`
                                : '');
                            return {
                                title: v.title || 'Không rõ tên bài hát',
                                url: trackUrl,
                                source: detectSourceType(trackUrl, searchArg),
                                durationSeconds: Number(v.duration) || 0,
                                duration: formatDuration(v.duration),
                                thumbnail: v.thumbnail || (Array.isArray(v.thumbnails) && v.thumbnails[0]?.url ? v.thumbnails[0].url : '')
                            };
                        })
                        .filter(t => Boolean(t.url));
                    if (!tracks.length) return reject(new Error('Danh sách trống'));
                    return resolve(tracks);
                }

                const singleUrl = parsed.webpage_url || parsed.url || query;
                resolve([{
                    title: parsed.title || 'Không rõ tên bài hát',
                    url: singleUrl,
                    source: sourceName,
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

async function fetchTracks(query, customSearchPrefix = null) {
    const isUrl = /^https?:\/\//i.test(query);

    if (!isUrl && !customSearchPrefix) {
        try {
            return await runFetchTracksOnce(query, 'ytsearch1', false);
        } catch (err) {
            if (isYoutubeBotBlockedError(err)) {
                return runFetchTracksOnce(query, 'scsearch1', false);
            }
            throw err;
        }
    }

    const prefix = customSearchPrefix || 'ytsearch1';
    try {
        return await runFetchTracksOnce(query, prefix, false);
    } catch (err) {
        if (isYoutubeBotBlockedError(err)) {
            try {
                return await runFetchTracksOnce(query, prefix, true);
            } catch (_) {
                if (!isUrl) {
                    const scPrefix = String(prefix).startsWith('ytsearch8') ? 'scsearch8' : 'scsearch1';
                    return runFetchTracksOnce(query, scPrefix, false);
                }
            }
        }
        throw err;
    }
}

function createMusicControlButtons(queue) {
    const loopLabel = queue.loop === 'off' ? '🔁 Lặp: Tắt' : queue.loop === 'song' ? '🔂 Lặp: 1 Bài' : '🔁 Lặp: Toàn bộ';
    const filterInfo = AUDIO_FILTERS[queue.filter] || AUDIO_FILTERS.off;
    const songCount = Array.isArray(queue.songs) ? queue.songs.length : 0;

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
            .setLabel('❤️ Lưu')
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId('music_refresh')
            .setLabel(`🔄 (${songCount})`)
            .setStyle(ButtonStyle.Secondary)
    );

    return [row1, row2];
}

function createNowPlayingEmbed(song, queue) {
    if (!song) {
        return new EmbedBuilder().setColor('#FF007F').setDescription('🎵 Không có bài hát nào đang phát.');
    }

    const elapsedSec = getElapsedSeconds(queue);
    const displayElapsed = song.durationSeconds > 0 ? Math.min(elapsedSec, song.durationSeconds) : elapsedSec;
    const statusText = queue.isPaused ? '⏸️ Tạm dừng' : '▶️ Đang phát';
    const sourceTag = song.source || detectSourceType(song.url);
    const timeline = buildTimelineBar(displayElapsed, song.durationSeconds);

    const embed = new EmbedBuilder()
        .setColor('#FF007F')
        .setAuthor({ name: `🎶 TRÌNH PHÁT NHẠC PRO v6.6 (${sourceTag}) • ${statusText}` })
        .setTitle((song.title || 'Bài hát').slice(0, 250))
        .setURL(song.url)
        .setDescription(`${timeline}`)
        .addFields(
            { name: '⏱️ Thời lượng', value: `\`${formatDuration(displayElapsed)} / ${song.duration}\``, inline: true },
            { name: '👤 Yêu cầu bởi', value: `<@${song.requesterId}>`, inline: true },
            { name: '🔊 Âm lượng / EQ / Auto', value: `\`${Math.round(queue.volume * 100)}%\` | \`${queue.filter.toUpperCase()}\` | \`${queue.autoplay ? 'AUTO ON' : 'AUTO OFF'}\``, inline: true }
        )
        .setFooter({ text: `🎧 Nguồn: ${sourceTag} • /seek để tua • /filter chỉnh EQ` })
        .setTimestamp();

    if (song.thumbnail) embed.setThumbnail(song.thumbnail);
    return embed;
}

async function seekSong(guildId, targetSeconds) {
    const queue = queues.get(guildId);
    if (!queue || !Array.isArray(queue.songs) || !queue.songs.length) {
        return { error: '❌ Hiện không có bài hát nào đang phát!' };
    }
    const song = queue.songs[0];
    if (!song.durationSeconds || song.durationSeconds <= 0) {
        return { error: '⚠️ Không thể tua bài phát trực tiếp (Live)!' };
    }
    if (isNaN(targetSeconds) || targetSeconds < 0 || targetSeconds >= song.durationSeconds - 2) {
        return { error: `⚠️ Thời gian tua phải từ **0** đến **${song.durationSeconds - 3} giây** (\`${song.duration}\`)!` };
    }
    if (queue.isProcessing) {
        return { error: '⏳ Bot đang xử lý luồng âm thanh, vui lòng chờ giây lát!' };
    }

    await processQueue(guildId, Math.floor(targetSeconds));
    return { ok: true, formatted: formatDuration(Math.floor(targetSeconds)) };
}

async function enqueuePrebuiltSongs(guild, textChannel, voiceChannel, songList, member) {
    if (!Array.isArray(songList) || !songList.length) return;
    const formatted = songList.map(s => ({
        ...s,
        source: s.source || detectSourceType(s.url),
        requesterId: member.id,
        retryCount: 0
    }));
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
        playedHistory: [],
        loop: 'off',
        autoplay: false,
        filter: 'off',
        speedRate: 1.0,
        volume: 1.0,
        currentResource: null,
        isPaused: false,
        pausedAt: 0,
        pausedDuration: 0,
        startedAt: 0,
        seekOffsetSeconds: 0,
        isProcessing: false,
        isReloading: false,
        filterLockUntil: 0,
        playGeneration: 0,
        activeGeneration: 0,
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

    player.on(AudioPlayerStatus.Idle, async () => {
        const currentQueue = queues.get(guild.id);
        if (!currentQueue || currentQueue.isProcessing || currentQueue.isReloading) return;
        if (currentQueue.activeGeneration !== currentQueue.playGeneration) return;

        const finishedSong = currentQueue.songs[0];
        const playedDuration = getElapsedSeconds(currentQueue);

        // Nếu YouTube bị 403/chặn khi phát sớm, tự đổi sang SoundCloud ngay
        if (
            finishedSong &&
            !currentQueue.skipping &&
            (finishedSong.retryCount || 0) < 1 &&
            finishedSong.durationSeconds > 15 &&
            playedDuration < 4
        ) {
            finishedSong.retryCount = 1;
            if (finishedSong.source === 'YouTube') {
                try {
                    const scAlt = await runFetchTracksOnce(finishedSong.title, 'scsearch1', false);
                    if (scAlt[0]?.url) {
                        currentQueue.songs[0] = {
                            ...scAlt[0],
                            source: 'SoundCloud',
                            requesterId: finishedSong.requesterId,
                            retryCount: 1
                        };
                        return processQueue(guild.id, 0);
                    }
                } catch (_) {}
            }
            finishedSong.useFallbackClient = true;
            return processQueue(guild.id, 0);
        }

        if (finishedSong?.url) {
            currentQueue.playedHistory.push(finishedSong.url);
            if (currentQueue.playedHistory.length > 20) currentQueue.playedHistory.shift();
        }

        if (currentQueue.skipping) {
            currentQueue.skipping = false;
            currentQueue.songs.shift();
        } else if (currentQueue.loop === 'song' && finishedSong) {
            finishedSong.retryCount = 0;
        } else if (currentQueue.loop === 'queue' && finishedSong) {
            finishedSong.retryCount = 0;
            currentQueue.songs.shift();
            currentQueue.songs.push(finishedSong);
        } else {
            currentQueue.songs.shift();
        }

        if (currentQueue.songs.length === 0 && currentQueue.autoplay && finishedSong) {
            try {
                const autoPrefix = finishedSong.source === 'SoundCloud' ? 'scsearch8' : 'ytsearch8';
                const candidates = await fetchTracks(`${finishedSong.title} audio`, autoPrefix);
                const unseen = candidates.filter(c => !currentQueue.playedHistory.includes(c.url));
                const pool = unseen.length ? unseen : candidates.filter(c => c.url !== finishedSong.url);
                const nextAuto = pool.length ? pool[Math.floor(Math.random() * Math.min(3, pool.length))] : null;
                if (nextAuto) {
                    nextAuto.requesterId = finishedSong.requesterId;
                    currentQueue.songs.push(nextAuto);
                    textChannel.send(`📻 **Autoplay (${nextAuto.source || 'Nhạc'}):** Tự động nối bài **[${nextAuto.title}](${nextAuto.url})**`).catch(() => {});
                }
            } catch (_) {}
        }

        if (currentQueue.songs.length > 0) {
            processQueue(guild.id, null);
        } else {
            textChannel.send('🎵 Đã phát hết danh sách nhạc. Bot rời kênh thoại đây!');
            cleanupQueue(guild.id);
        }
    });

    player.on('error', error => {
        console.error('Lỗi AudioPlayer:', error.message);
        const currentQueue = queues.get(guild.id);
        if (!currentQueue || currentQueue.isProcessing || currentQueue.isReloading) return;
        currentQueue.skipping = false;
        currentQueue.songs.shift();
        if (currentQueue.songs.length > 0) processQueue(guild.id, null);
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

    await processQueue(guild.id, null);
}

async function playSong(guild, textChannel, voiceChannel, query, member) {
    let tracks;
    try {
        const rawTracks = await fetchTracks(query);
        tracks = rawTracks.map(t => ({ ...t, requesterId: member.id, retryCount: 0 }));
    } catch (err) {
        console.error('Lỗi tìm nhạc:', err.message);
        return textChannel.send('❌ Không tìm thấy bài hát trên YouTube/SoundCloud. Hãy thử từ khóa khác hoặc dán link SoundCloud!');
    }

    let queue = queues.get(guild.id);

    if (!queue) {
        if (tracks.length > 1) {
            textChannel.send(`📑 Đã nạp **${tracks.length} bài hát** vào hàng đợi!`);
        }
        await startNewQueue(guild, textChannel, voiceChannel, tracks);
    } else {
        queue.songs.push(...tracks);
        if (tracks.length === 1) {
            const songInfo = tracks[0];
            const addedEmbed = new EmbedBuilder()
                .setColor('#00E5FF')
                .setDescription(`✅ Đã thêm **[${songInfo.title}](${songInfo.url})** (\`${songInfo.duration}\` • \`${songInfo.source || 'Nhạc'}\`) vào hàng đợi vị trí **#${queue.songs.length}**!`);
            textChannel.send({ embeds: [addedEmbed] });
        } else {
            const addedEmbed = new EmbedBuilder()
                .setColor('#00E5FF')
                .setDescription(`📑 Đã thêm **${tracks.length} bài hát** vào hàng đợi (Tổng: **${queue.songs.length} bài**)!`);
            textChannel.send({ embeds: [addedEmbed] });
        }
    }
}

async function processQueue(guildId, reloadSeekSeconds = null) {
    const queue = queues.get(guildId);
    if (!queue || !Array.isArray(queue.songs) || queue.songs.length === 0 || queue.isProcessing) return;

    const song = queue.songs[0];
    const isReload = reloadSeekSeconds !== null;
    const seekSec = isReload ? Math.max(0, Math.floor(reloadSeekSeconds)) : 0;
    const canSeek = seekSec > 1 && (!song.durationSeconds || seekSec < song.durationSeconds - 2);

    queue.isProcessing = true;
    queue.isReloading = isReload;
    queue.skipping = false;
    queue.playGeneration += 1;
    const thisGeneration = queue.playGeneration;

    try {
        killProcesses(queue);

        const selectedFilter = AUDIO_FILTERS[queue.filter] || AUDIO_FILTERS.off;
        const sourceName = song.source || detectSourceType(song.url);
        const ytdlpArgs = [
            song.url,
            '--format', PREFERRED_AUDIO_FORMAT,
            '--buffer-size', '16K',
            '-o', '-',
            '--no-part',
            '--force-ipv4',
            '--geo-bypass',
            '--no-check-certificates',
            '--no-playlist',
            '--quiet',
            '--no-warnings'
        ];

        if (sourceName === 'YouTube') {
            ytdlpArgs.splice(1, 0, ...getCookieArgs());
            ytdlpArgs.push('--extractor-args', song.useFallbackClient ? YOUTUBE_FALLBACK_ARGS : YOUTUBE_PRIMARY_ARGS);
        }

        const ytProcess = spawn('yt-dlp', ytdlpArgs, { stdio: ['ignore', 'pipe', 'pipe'] });

        const ffmpegArgs = [
            ...(canSeek ? ['-ss', String(seekSec)] : []),
            '-i', 'pipe:0',
            '-vn',
            '-ac', '2',
            ...selectedFilter.args,
            '-f', 's16le',
            '-ar', '48000',
            '-ac', '2',
            '-loglevel', 'error',
            'pipe:1'
        ];

        const ffmpegProcess = spawn('ffmpeg', ffmpegArgs, { stdio: ['pipe', 'pipe', 'pipe'] });

        let ytStderr = '';
        ytProcess.stderr.on('data', chunk => {
            if (ytStderr.length < 300) ytStderr += chunk.toString();
        });
        ytProcess.on('error', err => console.error('Lỗi yt-dlp:', err.message));
        ytProcess.on('close', code => {
            if (code !== 0 && code !== null && ytStderr.trim()) {
                console.error(`yt-dlp thoát mã ${code}:`, ytStderr.trim());
            }
        });

        let ffStderr = '';
        ffmpegProcess.stderr.on('data', chunk => {
            if (ffStderr.length < 300) ffStderr += chunk.toString();
        });
        ffmpegProcess.on('error', err => console.error('Lỗi ffmpeg:', err.message));
        ffmpegProcess.on('close', code => {
            const q = queues.get(guildId);
            if (!q || q.activeGeneration !== thisGeneration) return;
            if (code !== 0 && code !== null && ffStderr.trim()) {
                console.error(`ffmpeg thoát mã ${code}:`, ffStderr.trim());
            }
        });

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
        queue.pausedDuration = 0;
        queue.speedRate = selectedFilter.speed || 1.0;
        queue.seekOffsetSeconds = canSeek ? seekSec : 0;
        queue.startedAt = Date.now();
        queue.activeGeneration = thisGeneration;
        queue.isProcessing = false;

        setTimeout(() => {
            const q = queues.get(guildId);
            if (q && q.activeGeneration === thisGeneration) {
                q.isReloading = false;
            }
        }, 450);

        const embed = createNowPlayingEmbed(song, queue);
        const rows = createMusicControlButtons(queue);

        if (!isReload) {
            if (queue.controlMessage) {
                await queue.controlMessage.delete().catch(() => {});
            }
            queue.controlMessage = await queue.textChannel.send({ embeds: [embed], components: rows }).catch(() => null);
        } else if (queue.controlMessage) {
            await queue.controlMessage.edit({ embeds: [embed], components: rows }).catch(() => {});
        }
    } catch (err) {
        console.error('Lỗi stream bài hát:', err);
        queue.isProcessing = false;
        queue.isReloading = false;
        queue.activeGeneration = thisGeneration;
        queue.textChannel.send(`❌ Không thể phát bài **${song.title}**, đang chuyển bài tiếp theo...`).catch(() => {});
        queue.songs.shift();
        if (queue.songs.length > 0) processQueue(guildId, null);
        else cleanupQueue(guildId);
    }
}

module.exports = {
    playSong,
    enqueuePrebuiltSongs,
    getQueue,
    getElapsedSeconds,
    skipSong,
    seekSong,
    toggleAutoplay,
    shuffleQueue,
    killProcesses,
    cleanupQueue,
    cleanupAllQueues,
    processQueue,
    createMusicControlButtons,
    createNowPlayingEmbed,
    AUDIO_FILTERS
};