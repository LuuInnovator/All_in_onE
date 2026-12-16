const fs = require('fs');
const path = require('path');
const { PassThrough } = require('stream');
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
    off: {
        label: '🎛️ EQ: Tắt',
        speed: 1.0,
        af: 'alimiter=limit=0.95',
        args: ['-af', 'alimiter=limit=0.95']
    },
    bassboost: {
        label: '🔊 Bassboost',
        speed: 1.0,
        af: 'equalizer=f=60:width_type=o:w=1.2:g=6,equalizer=f=125:width_type=o:w=1.0:g=3,alimiter=limit=0.92',
        args: ['-af', 'equalizer=f=60:width_type=o:w=1.2:g=6,equalizer=f=125:width_type=o:w=1.0:g=3,alimiter=limit=0.92']
    },
    superbass: {
        label: '💥 Super Bass',
        speed: 1.0,
        af: 'equalizer=f=55:width_type=o:w=1.3:g=10,equalizer=f=110:width_type=o:w=1.1:g=5,acompressor=threshold=-14dB:ratio=3:attack=10:release=120,alimiter=limit=0.92',
        args: ['-af', 'equalizer=f=55:width_type=o:w=1.3:g=10,equalizer=f=110:width_type=o:w=1.1:g=5,acompressor=threshold=-14dB:ratio=3:attack=10:release=120,alimiter=limit=0.92']
    },
    vocal: {
        label: '🎤 Vocal Clear',
        speed: 1.0,
        af: 'highpass=f=90,equalizer=f=2800:width_type=o:w=1.2:g=4,equalizer=f=5000:width_type=o:w=1.0:g=2,alimiter=limit=0.94',
        args: ['-af', 'highpass=f=90,equalizer=f=2800:width_type=o:w=1.2:g=4,equalizer=f=5000:width_type=o:w=1.0:g=2,alimiter=limit=0.94']
    },
    nightcore: {
        label: '⚡ Nightcore',
        speed: 1.2,
        af: 'asetrate=48000*1.15,aresample=48000,atempo=1.04,treble=g=2,alimiter=limit=0.93',
        args: ['-af', 'asetrate=48000*1.15,aresample=48000,atempo=1.04,treble=g=2,alimiter=limit=0.93']
    },
    vaporwave: {
        label: '🌊 Slowed',
        speed: 0.88,
        af: 'asetrate=48000*0.88,aresample=48000,lowpass=f=15000,alimiter=limit=0.94',
        args: ['-af', 'asetrate=48000*0.88,aresample=48000,lowpass=f=15000,alimiter=limit=0.94']
    },
    audio8d: {
        label: '🌀 8D Audio',
        speed: 1.0,
        af: 'apulsator=hz=0.1:amount=0.45,alimiter=limit=0.94',
        args: ['-af', 'apulsator=hz=0.1:amount=0.45,alimiter=limit=0.94']
    }
};

function hasYoutubeCookies() {
    return fs.existsSync(COOKIES_PATH);
}

function getCookieArgs() {
    return hasYoutubeCookies() ? ['--cookies', COOKIES_PATH] : [];
}

function detectSourceType(url = '', query = '') {
    const target = String(url || query || '').toLowerCase();
    if (target.includes('soundcloud.com') || target.startsWith('scsearch')) return 'SoundCloud';
    if (target.includes('bandcamp.com')) return 'Bandcamp';
    if (target.includes('youtube.com') || target.includes('youtu.be') || target.startsWith('ytsearch')) return 'YouTube';
    return /^https?:\/\//i.test(target) ? 'Direct' : 'SoundCloud';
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

function killPair(ytProc, ffProc) {
    if (ytProc && !ytProc.killed) {
        try { ytProc.kill('SIGKILL'); } catch (_) {}
    }
    if (ffProc && !ffProc.killed) {
        try { ffProc.kill('SIGKILL'); } catch (_) {}
    }
}

function killProcesses(queue) {
    if (!queue) return;
    if (queue.reloadDebounceTimer) {
        clearTimeout(queue.reloadDebounceTimer);
        queue.reloadDebounceTimer = null;
    }
    if (queue.prefetchTimer) {
        clearTimeout(queue.prefetchTimer);
        queue.prefetchTimer = null;
    }
    killPair(queue.ytProcess, queue.ffmpegProcess);
    queue.ytProcess = null;
    queue.ffmpegProcess = null;
}

function cleanupQueue(guildId) {
    const queue = queues.get(guildId);
    if (!queue) return;
    if (queue.rewardInterval) clearInterval(queue.rewardInterval);
    if (queue.progressInterval) clearInterval(queue.progressInterval);
    if (queue.emptyTimeout) clearTimeout(queue.emptyTimeout);
    if (queue.reloadDebounceTimer) clearTimeout(queue.reloadDebounceTimer);
    if (queue.prefetchTimer) clearTimeout(queue.prefetchTimer);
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
    const baseOffset = Math.max(0, Number(queue.seekOffsetSeconds) || 0);
    const playedMs = queue.currentResource && typeof queue.currentResource.playbackDuration === 'number'
        ? Math.max(0, queue.currentResource.playbackDuration)
        : 0;

    let rawElapsed = baseOffset;
    if (playedMs > 0) {
        rawElapsed = baseOffset + Math.floor((playedMs / 1000) * (queue.speedRate || 1.0));
    } else if (queue.startedAt) {
        const now = queue.isPaused && queue.pausedAt ? queue.pausedAt : Date.now();
        const wallElapsed = Math.max(0, (now - queue.startedAt - (queue.pausedDuration || 0)) / 1000);
        rawElapsed = baseOffset + Math.floor(wallElapsed * (queue.speedRate || 1.0));
    }

    const totalSec = queue.songs?.[0]?.durationSeconds || 0;
    return totalSec > 0 ? Math.min(rawElapsed, totalSec) : rawElapsed;
}

function buildTimelineBar(elapsedSec, totalSec) {
    if (!totalSec || isNaN(totalSec) || totalSec <= 0) {
        return `🔘━━━━━━━━━━━ \`LIVE\` (\`${formatDuration(elapsedSec)}\`)`;
    }
    const clamped = Math.max(0, Math.min(elapsedSec, totalSec));
    const remaining = Math.max(0, totalSec - clamped);
    const ratio = Math.max(0, Math.min(1, clamped / totalSec));
    const pos = Math.round(ratio * 11);
    const bar = '━'.repeat(pos) + '🔘' + '━'.repeat(11 - pos);
    return `${bar} \`${formatDuration(clamped)} / ${formatDuration(totalSec)}\` (\`-${formatDuration(remaining)}\`)`;
}

function parseSearchInput(rawQuery) {
    const trimmed = String(rawQuery || '').trim();
    if (/^sc:/i.test(trimmed)) {
        return { cleanQuery: trimmed.replace(/^sc:\s*/i, ''), forcedPrefix: 'scsearch1' };
    }
    if (/^yt:/i.test(trimmed)) {
        return { cleanQuery: trimmed.replace(/^yt:\s*/i, ''), forcedPrefix: 'ytsearch1' };
    }
    return { cleanQuery: trimmed, forcedPrefix: null };
}

function extractDirectStreamUrl(parsed) {
    if (!parsed || typeof parsed !== 'object') return '';
    if (typeof parsed.url === 'string' && /^https?:\/\//i.test(parsed.url) && !/youtube\.com\/watch|soundcloud\.com\/[^/]+\/[^/]+$/i.test(parsed.url)) {
        return parsed.url;
    }
    if (Array.isArray(parsed.requested_formats)) {
        const audioFmt = parsed.requested_formats.find(f => f && f.acodec && f.acodec !== 'none' && f.url);
        if (audioFmt?.url) return audioFmt.url;
    }
    return '';
}

function runFetchTracksOnce(query, customSearchPrefix = 'scsearch1', useFallbackClient = false) {
    return new Promise((resolve, reject) => {
        const isUrl = /^https?:\/\//i.test(query);
        const isYoutubeUrl = isUrl && /youtube\.com|youtu\.be/i.test(query);
        const isPlaylistUrl = isUrl && /[?&]list=/i.test(query) && !/[?&]v=/i.test(query);
        const isMultiSearch = Boolean(customSearchPrefix && !String(customSearchPrefix).endsWith('1'));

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

        if (!isPlaylistUrl && !isMultiSearch) {
            args.push('--format', PREFERRED_AUDIO_FORMAT, '--no-playlist');
        } else {
            args.push('--flat-playlist', '--playlist-end', '15');
        }

        if (isYoutubeUrl || (!isUrl && String(customSearchPrefix).startsWith('ytsearch'))) {
            args.splice(1, 0, ...getCookieArgs());
            args.push('--extractor-args', useFallbackClient ? YOUTUBE_FALLBACK_ARGS : YOUTUBE_PRIMARY_ARGS);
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
        }, 18000);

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
                const defaultSource = detectSourceType(parsed.webpage_url || parsed.url, searchArg);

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
                                streamUrl: extractDirectStreamUrl(v),
                                streamFetchedAt: extractDirectStreamUrl(v) ? Date.now() : 0,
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

                const singleUrl = parsed.webpage_url || parsed.original_url || query;
                const directStream = extractDirectStreamUrl(parsed);
                resolve([{
                    title: parsed.title || 'Không rõ tên bài hát',
                    url: singleUrl,
                    streamUrl: directStream,
                    streamFetchedAt: directStream ? Date.now() : 0,
                    source: defaultSource,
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

async function fetchTracks(rawQuery, customSearchPrefix = null) {
    const { cleanQuery, forcedPrefix } = parseSearchInput(rawQuery);
    const isUrl = /^https?:\/\//i.test(cleanQuery);
    const activePrefix = customSearchPrefix || forcedPrefix;

    if (isUrl) {
        try {
            return await runFetchTracksOnce(cleanQuery, null, false);
        } catch (err) {
            if (/youtube\.com|youtu\.be/i.test(cleanQuery)) {
                return runFetchTracksOnce(cleanQuery, null, true);
            }
            throw err;
        }
    }

    if (activePrefix) {
        try {
            return await runFetchTracksOnce(cleanQuery, activePrefix, false);
        } catch (_) {
            const altPrefix = String(activePrefix).startsWith('scsearch')
                ? activePrefix.replace('scsearch', 'ytsearch')
                : activePrefix.replace('ytsearch', 'scsearch');
            return runFetchTracksOnce(cleanQuery, altPrefix, false);
        }
    }

    const primarySearch = hasYoutubeCookies() ? 'ytsearch1' : 'scsearch1';
    const secondarySearch = hasYoutubeCookies() ? 'scsearch1' : 'ytsearch1';

    try {
        return await runFetchTracksOnce(cleanQuery, primarySearch, false);
    } catch (_) {
        return runFetchTracksOnce(cleanQuery, secondarySearch, false);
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
    const remainingSec = song.durationSeconds > 0 ? Math.max(0, song.durationSeconds - displayElapsed) : 0;
    const statusText = queue.isPaused ? '⏸️ Tạm dừng' : '▶️ Đang phát';
    const sourceTag = song.source || detectSourceType(song.url);
    const timeline = buildTimelineBar(displayElapsed, song.durationSeconds);

    const durationText = song.durationSeconds > 0
        ? `\`${formatDuration(displayElapsed)} / ${song.duration}\`\n⏳ Còn: \`${formatDuration(remainingSec)}\``
        : `\`LIVE\` • Đã phát \`${formatDuration(displayElapsed)}\``;

    const nextSong = Array.isArray(queue.songs) && queue.songs.length > 1 ? queue.songs[1] : null;
    const descLines = [timeline];
    if (nextSong) {
        descLines.push(`⏭️ **Tiếp theo:** [${nextSong.title.slice(0, 75)}](${nextSong.url}) (\`${nextSong.duration}\`)`);
    }

    const embed = new EmbedBuilder()
        .setColor('#FF007F')
        .setAuthor({ name: `🎶 TRÌNH PHÁT NHẠC PRO v6.9 (${sourceTag} • Opus 128k) • ${statusText}` })
        .setTitle((song.title || 'Bài hát').slice(0, 250))
        .setURL(song.url)
        .setDescription(descLines.join('\n'))
        .addFields(
            { name: '⏱️ Thời lượng', value: durationText, inline: true },
            { name: '👤 Yêu cầu bởi', value: `<@${song.requesterId}>`, inline: true },
            { name: '🔊 Âm lượng / EQ / Auto', value: `\`${Math.round(queue.volume * 100)}%\` | \`${queue.filter.toUpperCase()}\` | \`${queue.autoplay ? 'AUTO ON' : 'AUTO OFF'}\``, inline: true }
        )
        .setFooter({ text: `🎧 Nguồn: ${sourceTag} • Tự động đếm ngược • Gõ sc: hoặc yt: để chọn nguồn` })
        .setTimestamp();

    if (song.thumbnail) embed.setThumbnail(song.thumbnail);
    return embed;
}

function scheduleAudioReload(guildId) {
    const queue = queues.get(guildId);
    if (!queue) return;
    if (queue.reloadDebounceTimer) clearTimeout(queue.reloadDebounceTimer);
    queue.reloadDebounceTimer = setTimeout(() => {
        const q = queues.get(guildId);
        if (!q || !q.songs.length) return;
        q.reloadDebounceTimer = null;
        const currentPos = getElapsedSeconds(q);
        processQueue(guildId, currentPos).catch(() => {});
    }, 250);
}

function schedulePrefetchNextTrack(guildId, generation) {
    const queue = queues.get(guildId);
    if (!queue) return;
    if (queue.prefetchTimer) clearTimeout(queue.prefetchTimer);
    queue.prefetchTimer = setTimeout(async () => {
        const q = queues.get(guildId);
        if (!q || q.activeGeneration !== generation) return;
        const nextSong = Array.isArray(q.songs) && q.songs.length > 1 ? q.songs[1] : null;
        if (!nextSong || nextSong.streamUrl || nextSong.isPrefetching) return;

        nextSong.isPrefetching = true;
        try {
            const fetched = await runFetchTracksOnce(nextSong.url, null, false);
            if (fetched[0]?.streamUrl) {
                nextSong.streamUrl = fetched[0].streamUrl;
                nextSong.streamFetchedAt = Date.now();
            }
        } catch (_) {
        } finally {
            nextSong.isPrefetching = false;
        }
    }, 8000);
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
        isEditingEmbed: false,
        reloadDebounceTimer: null,
        prefetchTimer: null,
        filterLockUntil: 0,
        playGeneration: 0,
        activeGeneration: 0,
        skipping: false,
        ytProcess: null,
        ffmpegProcess: null,
        controlMessage: null,
        rewardInterval: null,
        progressInterval: null,
        emptyTimeout: null
    };

    // Tự động cập nhật thanh thời gian & đếm ngược trên bảng điều khiển mỗi 5 giây
    queue.progressInterval = setInterval(async () => {
        const q = queues.get(guild.id);
        if (!q || !q.controlMessage || q.isPaused || q.isProcessing || q.isReloading || q.isEditingEmbed) return;
        const currentSong = Array.isArray(q.songs) ? q.songs[0] : null;
        if (!currentSong) return;

        q.isEditingEmbed = true;
        try {
            const embed = createNowPlayingEmbed(currentSong, q);
            const rows = createMusicControlButtons(q);
            await q.controlMessage.edit({ embeds: [embed], components: rows });
        } catch (err) {
            if (err?.code === 10008) {
                q.controlMessage = null;
            }
        } finally {
            q.isEditingEmbed = false;
        }
    }, 5000);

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
                const candidates = await fetchTracks(`${finishedSong.title}`, autoPrefix);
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
        return textChannel.send('❌ Không tìm thấy bài hát trên các nguồn nhạc. Hãy thử từ khóa khác hoặc dán link SoundCloud!');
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

function buildFfmpegArgs(inputTarget, seekSec, filterChain, isDirectHttp) {
    const isHls = String(inputTarget).includes('.m3u8');
    return [
        ...(isDirectHttp && !isHls ? [
            '-reconnect', '1',
            '-reconnect_streamed', '1',
            '-reconnect_delay_max', '5'
        ] : []),
        ...(seekSec > 0 ? ['-ss', String(seekSec)] : []),
        '-probesize', '32768',
        '-analyzeduration', '0',
        '-i', inputTarget,
        '-vn',
        '-ac', '2',
        '-ar', '48000',
        ...(filterChain.length > 0 ? ['-af', filterChain.join(',')] : []),
        '-c:a', 'libopus',
        '-b:a', '128k',
        '-vbr', 'on',
        '-compression_level', '5',
        '-application', 'audio',
        '-frame_duration', '20',
        '-f', 'ogg',
        '-loglevel', 'error',
        'pipe:1'
    ];
}

function startDirectFfmpegStream(streamUrl, seekSec, filterChain) {
    return new Promise((resolve, reject) => {
        const ffmpegArgs = buildFfmpegArgs(streamUrl, seekSec, filterChain, true);
        const ffmpegProcess = spawn('ffmpeg', ffmpegArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
        const bufferedOut = new PassThrough({ highWaterMark: 1024 * 64 });

        let ffStderr = '';
        let settled = false;

        const timer = setTimeout(() => {
            if (!settled) {
                settled = true;
                try { ffmpegProcess.kill('SIGKILL'); } catch (_) {}
                reject(new Error('ffmpeg direct stream timeout'));
            }
        }, 10000);

        const onFirstChunk = chunk => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            ffmpegProcess.removeListener('close', onCloseEarly);
            ffmpegProcess.removeListener('error', onErrorEarly);
            bufferedOut.write(chunk);
            ffmpegProcess.stdout.pipe(bufferedOut);
            resolve({ ytProcess: null, ffmpegProcess, audioStream: bufferedOut });
        };

        const onCloseEarly = code => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            ffmpegProcess.stdout.removeListener('data', onFirstChunk);
            reject(new Error(ffStderr.trim() || `ffmpeg direct thoát mã ${code}`));
        };

        const onErrorEarly = err => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            ffmpegProcess.stdout.removeListener('data', onFirstChunk);
            reject(err);
        };

        ffmpegProcess.stderr.on('data', chunk => {
            if (ffStderr.length < 300) ffStderr += chunk.toString();
        });
        ffmpegProcess.stdout.once('data', onFirstChunk);
        ffmpegProcess.once('close', onCloseEarly);
        ffmpegProcess.once('error', onErrorEarly);
    });
}

function startPipedYtDlpStream(song, seekSec, filterChain, useFallbackClient = false) {
    return new Promise((resolve, reject) => {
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
            ytdlpArgs.push('--extractor-args', useFallbackClient ? YOUTUBE_FALLBACK_ARGS : YOUTUBE_PRIMARY_ARGS);
        }

        const ytProcess = spawn('yt-dlp', ytdlpArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
        let ytStderr = '';
        let settled = false;

        const timer = setTimeout(() => {
            if (!settled) {
                settled = true;
                try { ytProcess.kill('SIGKILL'); } catch (_) {}
                reject(new Error('yt-dlp timeout trước khi có dữ liệu'));
            }
        }, 16000);

        const onFirstYtChunk = chunk => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            ytProcess.removeListener('close', onCloseEarly);
            ytProcess.removeListener('error', onErrorEarly);

            const ffmpegArgs = buildFfmpegArgs('pipe:0', seekSec, filterChain, false);
            const ffmpegProcess = spawn('ffmpeg', ffmpegArgs, { stdio: ['pipe', 'pipe', 'pipe'] });
            const bufferedOut = new PassThrough({ highWaterMark: 1024 * 64 });

            ytProcess.stdout.on('error', () => {});
            ffmpegProcess.stdin.on('error', () => {});
            ffmpegProcess.stdin.write(chunk);
            ytProcess.stdout.pipe(ffmpegProcess.stdin);
            ffmpegProcess.stdout.pipe(bufferedOut);

            resolve({ ytProcess, ffmpegProcess, audioStream: bufferedOut });
        };

        const onCloseEarly = code => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            ytProcess.stdout.removeListener('data', onFirstYtChunk);
            reject(new Error(ytStderr.trim() || `yt-dlp thoát mã ${code}`));
        };

        const onErrorEarly = err => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            ytProcess.stdout.removeListener('data', onFirstYtChunk);
            reject(err);
        };

        ytProcess.stderr.on('data', chunk => {
            if (ytStderr.length < 400) ytStderr += chunk.toString();
        });
        ytProcess.stdout.once('data', onFirstYtChunk);
        ytProcess.once('close', onCloseEarly);
        ytProcess.once('error', onErrorEarly);
    });
}

async function processQueue(guildId, reloadSeekSeconds = null) {
    const queue = queues.get(guildId);
    if (!queue || !Array.isArray(queue.songs) || queue.songs.length === 0 || queue.isProcessing) return;

    let song = queue.songs[0];
    const isReload = reloadSeekSeconds !== null;
    const seekSec = isReload ? Math.max(0, Math.floor(reloadSeekSeconds)) : 0;
    const canSeek = seekSec > 0 && (!song.durationSeconds || seekSec < song.durationSeconds - 2);
    const effectiveSeek = canSeek ? seekSec : 0;

    queue.isProcessing = true;
    queue.playGeneration += 1;
    const thisGeneration = queue.playGeneration;

    const oldYtProcess = isReload ? queue.ytProcess : null;
    const oldFfmpegProcess = isReload ? queue.ffmpegProcess : null;

    if (!isReload) {
        killProcesses(queue);
    }

    try {
        const selectedFilter = AUDIO_FILTERS[queue.filter] || AUDIO_FILTERS.off;
        const volumeVal = Math.max(0.05, Math.min(2.5, Number(queue.volume) || 1.0));
        const filterChain = [];
        if (selectedFilter.af) filterChain.push(selectedFilter.af);
        if (Math.abs(volumeVal - 1.0) > 0.01) filterChain.push(`volume=${volumeVal.toFixed(2)}`);

        let streamHandle = null;

        const isStreamFresh = song.streamUrl && (!song.streamFetchedAt || Date.now() - song.streamFetchedAt < 4 * 3600 * 1000);
        if (isStreamFresh) {
            try {
                streamHandle = await startDirectFfmpegStream(song.streamUrl, effectiveSeek, filterChain);
            } catch (_) {
                song.streamUrl = '';
            }
        }

        if (!streamHandle) {
            try {
                const refreshed = await runFetchTracksOnce(song.url, null, false);
                if (refreshed[0]?.streamUrl) {
                    song.streamUrl = refreshed[0].streamUrl;
                    song.streamFetchedAt = Date.now();
                    streamHandle = await startDirectFfmpegStream(song.streamUrl, effectiveSeek, filterChain);
                }
            } catch (_) {}
        }

        if (!streamHandle) {
            try {
                streamHandle = await startPipedYtDlpStream(song, effectiveSeek, filterChain, false);
            } catch (primaryErr) {
                const sourceName = song.source || detectSourceType(song.url);
                if (sourceName === 'YouTube') {
                    try {
                        streamHandle = await startPipedYtDlpStream(song, effectiveSeek, filterChain, true);
                    } catch (_) {
                        const scTracks = await runFetchTracksOnce(song.title, 'scsearch1', false);
                        if (!scTracks.length || !scTracks[0].url) throw primaryErr;
                        song = {
                            ...scTracks[0],
                            source: 'SoundCloud',
                            requesterId: song.requesterId,
                            retryCount: 1
                        };
                        queue.songs[0] = song;
                        if (song.streamUrl) {
                            streamHandle = await startDirectFfmpegStream(song.streamUrl, effectiveSeek, filterChain);
                        } else {
                            streamHandle = await startPipedYtDlpStream(song, effectiveSeek, filterChain, false);
                        }
                    }
                } else {
                    throw primaryErr;
                }
            }
        }

        if (!queues.has(guildId) || queue.playGeneration !== thisGeneration) {
            killPair(streamHandle.ytProcess, streamHandle.ffmpegProcess);
            return;
        }

        streamHandle.ffmpegProcess.stderr.on('data', chunk => {
            const msg = chunk.toString().trim();
            if (msg) console.error('Lỗi ffmpeg:', msg);
        });

        const resource = createAudioResource(streamHandle.audioStream, {
            inputType: StreamType.OggOpus
        });

        resource.volume = {
            setVolume(newVol) {
                queue.volume = newVol;
                scheduleAudioReload(guildId);
            }
        };

        queue.isReloading = isReload;
        queue.ytProcess = streamHandle.ytProcess;
        queue.ffmpegProcess = streamHandle.ffmpegProcess;
        queue.currentResource = resource;
        queue.speedRate = selectedFilter.speed || 1.0;
        queue.seekOffsetSeconds = effectiveSeek;
        queue.startedAt = Date.now();
        queue.pausedAt = 0;
        queue.pausedDuration = 0;
        queue.isPaused = false;
        queue.activeGeneration = thisGeneration;

        queue.player.play(resource);
        queue.isProcessing = false;

        if (isReload) {
            killPair(oldYtProcess, oldFfmpegProcess);
        }

        schedulePrefetchNextTrack(guildId, thisGeneration);

        setTimeout(() => {
            const q = queues.get(guildId);
            if (q && q.activeGeneration === thisGeneration) {
                q.isReloading = false;
            }
        }, 400);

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
        console.error('Lỗi stream bài hát:', err.message || err);
        if (isReload) {
            killPair(oldYtProcess, oldFfmpegProcess);
        }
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