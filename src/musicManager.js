const {
    joinVoiceChannel,
    createAudioPlayer,
    createAudioResource,
    AudioPlayerStatus,
    VoiceConnectionStatus,
    entersState,
    StreamType
} = require('@discordjs/voice');
const { EmbedBuilder } = require('discord.js');
const {
    isGuildApproved,
    addExp,
    getMusicTierInfo,
    getCombatStats,
    trackQuestProgress,
    saveDB
} = require('./database');

const { AUDIO_FILTERS } = require('./music/constants');
const {
    detectSourceType,
    formatDuration,
    getElapsedSeconds
} = require('./music/helpers');
const {
    runFetchTracksOnce,
    fetchTracks
} = require('./music/extractor');
const {
    killPair,
    startDirectFfmpegStream,
    startPipedYtDlpStream
} = require('./music/streamer');
const {
    createMusicControlButtons,
    createNowPlayingEmbed,
    createQueueBrowserPayload
} = require('./music/ui');

const queues = new Map();

function getQueue(guildId) {
    return queues.get(guildId);
}

function getQueueStats(guildId) {
    const queue = queues.get(guildId);
    if (!queue || !Array.isArray(queue.songs)) {
        return { count: 0, totalSeconds: 0, formattedTotal: '0:00' };
    }
    const totalSeconds = queue.songs.reduce((sum, s) => sum + (Number(s.durationSeconds) || 0), 0);
    return {
        count: queue.songs.length,
        totalSeconds,
        formattedTotal: formatDuration(totalSeconds)
    };
}

function removeSongAt(guildId, indexOneBased) {
    const queue = queues.get(guildId);
    if (!queue || !Array.isArray(queue.songs) || queue.songs.length <= 1) {
        return { error: '⚠️ Không có bài chờ nào để xóa!' };
    }
    const idx = Math.floor(Number(indexOneBased)) - 1;
    if (isNaN(idx) || idx < 1 || idx >= queue.songs.length) {
        return { error: `⚠️ Vị trí xóa phải từ **2** đến **${queue.songs.length}**!` };
    }
    const [removed] = queue.songs.splice(idx, 1);
    return { ok: true, removed };
}

async function jumpToSong(guildId, indexOneBased) {
    const queue = queues.get(guildId);
    if (!queue || !Array.isArray(queue.songs) || queue.songs.length <= 1) {
        return { error: '⚠️ Không có bài chờ nào để nhảy tới!' };
    }
    const idx = Math.floor(Number(indexOneBased)) - 1;
    if (isNaN(idx) || idx < 1 || idx >= queue.songs.length) {
        return { error: `⚠️ Vị trí bài hát phải từ **2** đến **${queue.songs.length}**!` };
    }
    if (queue.isProcessing) {
        return { error: '⏳ Bot đang xử lý luồng âm thanh, vui lòng chờ giây lát!' };
    }

    const previousSong = queue.songs[0];
    const [targetSong] = queue.songs.splice(idx, 1);
    queue.songs[0] = targetSong;

    if (queue.loop === 'queue' && previousSong) {
        queue.songs.push(previousSong);
    }

    await processQueue(guildId, null);
    return { ok: true, song: targetSong };
}

function clearUpcomingQueue(guildId) {
    const queue = queues.get(guildId);
    if (!queue || !Array.isArray(queue.songs) || queue.songs.length <= 1) {
        return { error: '⚠️ Hàng đợi phía sau hiện đã trống!' };
    }
    const count = queue.songs.length - 1;
    queue.songs = [queue.songs[0]];
    return { ok: true, count };
}

function toggleAutoplay(guildId) {
    const queue = queues.get(guildId);
    if (!queue) return { error: '❌ Hiện không có bài hát nào đang phát!' };
    queue.autoplay = !queue.autoplay;
    return { ok: true, autoplay: queue.autoplay };
}

function toggle247(guildId) {
    const queue = queues.get(guildId);
    if (!queue) return { error: '❌ Bot chưa ở trong kênh thoại nào!' };
    queue.stay247 = !queue.stay247;
    if (queue.stay247 && queue.emptyTimeout) {
        clearTimeout(queue.emptyTimeout);
        queue.emptyTimeout = null;
    }
    return { ok: true, stay247: queue.stay247 };
}

function setSleepTimer(guildId, minutes) {
    const queue = queues.get(guildId);
    if (!queue) return { error: '❌ Hiện không có bài hát nào đang phát!' };

    if (queue.sleepTimer) {
        clearTimeout(queue.sleepTimer);
        queue.sleepTimer = null;
        queue.sleepEndsAt = 0;
    }

    const mins = Math.floor(Number(minutes) || 0);
    if (mins <= 0) {
        return { ok: true, cleared: true };
    }

    queue.sleepEndsAt = Date.now() + mins * 60000;
    queue.sleepTimer = setTimeout(() => {
        const q = queues.get(guildId);
        if (!q) return;
        q.textChannel.send(`💤 Hết **${mins} phút** hẹn giờ — bot tự động tắt nhạc và rời kênh thoại. Chúc ngủ ngon!`).catch(() => {});
        cleanupQueue(guildId);
    }, mins * 60000);

    return { ok: true, minutes: mins };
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
    if (queue.sleepTimer) clearTimeout(queue.sleepTimer);
    if (queue.reloadDebounceTimer) clearTimeout(queue.reloadDebounceTimer);
    if (queue.prefetchTimer) clearTimeout(queue.prefetchTimer);

    queue.playGeneration += 1;
    queue.activeGeneration = -1;
    killProcesses(queue);
    queue.currentResource = null;

    try {
        queue.player.removeAllListeners();
        queue.player.stop(true);
    } catch (_) {}

    try {
        queue.connection.removeAllListeners();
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

    killProcesses(queue);

    if (queue.player.state.status === AudioPlayerStatus.Idle) {
        queue.songs.shift();
        if (queue.songs.length > 0) {
            processQueue(guildId, null).catch(() => {});
        } else if (!queue.stay247) {
            cleanupQueue(guildId);
        }
        return { ok: true };
    }

    queue.skipping = true;
    queue.player.stop();
    return { ok: true };
}

function scheduleAudioReload(guildId, retryAttempt = 0) {
    const queue = queues.get(guildId);
    if (!queue) return;
    if (queue.reloadDebounceTimer) clearTimeout(queue.reloadDebounceTimer);

    queue.reloadDebounceTimer = setTimeout(() => {
        const q = queues.get(guildId);
        if (!q || !q.songs.length) return;
        q.reloadDebounceTimer = null;

        if (q.isProcessing) {
            if (retryAttempt < 8) {
                scheduleAudioReload(guildId, retryAttempt + 1);
            }
            return;
        }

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
            const fetched = await runFetchTracksOnce(nextSong.url, null, false, true);
            if (fetched[0]?.streamUrl) {
                nextSong.streamUrl = fetched[0].streamUrl;
                nextSong.httpHeaders = fetched[0].httpHeaders || null;
                nextSong.streamFetchedAt = Date.now();
            }
        } catch (_) {
        } finally {
            nextSong.isPrefetching = false;
        }
    }, 6000);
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
        requesterId: member.id
    }));
    let queue = queues.get(guild.id);

    if (!queue) {
        await startNewQueue(guild, textChannel, voiceChannel, formatted);
    } else {
        const wasIdle = queue.songs.length === 0;
        queue.songs.push(...formatted);
        textChannel.send(`✅ Đã nạp **${formatted.length} bài hát** từ Playlist cá nhân vào hàng đợi!`);
        if (wasIdle) await processQueue(guild.id, null);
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
        stay247: false,
        sleepTimer: null,
        sleepEndsAt: 0,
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
        isEditingEmbed: false,
        lastEmbedEditAt: 0,
        reloadDebounceTimer: null,
        prefetchTimer: null,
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

    queue.progressInterval = setInterval(async () => {
        const q = queues.get(guild.id);
        if (!q || !q.controlMessage || q.isPaused || q.isProcessing || q.isEditingEmbed) return;
        if (Date.now() - (q.lastEmbedEditAt || 0) < 3800) return;

        const currentSong = Array.isArray(q.songs) ? q.songs[0] : null;
        if (!currentSong) return;

        q.isEditingEmbed = true;
        try {
            const embed = createNowPlayingEmbed(currentSong, q);
            const rows = createMusicControlButtons(q);
            await q.controlMessage.edit({ embeds: [embed], components: rows });
            q.lastEmbedEditAt = Date.now();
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
            if (!queue.stay247 && !queue.emptyTimeout) {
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

        if (!queue.songs.length || queue.isPaused) return;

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

    player.on(AudioPlayerStatus.Idle, async oldState => {
        const currentQueue = queues.get(guild.id);
        if (!currentQueue) return;

        const endedGen = oldState?.resource?.generation;
        if (typeof endedGen === 'number' && endedGen !== currentQueue.activeGeneration) {
            return;
        }

        if (currentQueue.isProcessing) return;

        const finishedSong = currentQueue.songs[0];

        if (finishedSong?.url) {
            currentQueue.playedHistory.push(finishedSong.url);
            if (currentQueue.playedHistory.length > 20) currentQueue.playedHistory.shift();
        }

        if (currentQueue.skipping) {
            currentQueue.skipping = false;
            currentQueue.songs.shift();
        } else if (currentQueue.loop === 'song' && finishedSong) {
            // Giữ nguyên bài đầu hàng đợi
        } else if (currentQueue.loop === 'queue' && finishedSong) {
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
        } else if (currentQueue.stay247) {
            killProcesses(currentQueue);
            currentQueue.currentResource = null;
            textChannel.send('📻 Đã phát hết danh sách nhạc. Chế độ **24/7** đang bật — bot vẫn giữ phòng chờ bài mới!').catch(() => {});
        } else {
            textChannel.send('🎵 Đã phát hết danh sách nhạc. Bot rời kênh thoại đây!');
            cleanupQueue(guild.id);
        }
    });

    player.on('error', error => {
        console.error('Lỗi AudioPlayer:', error.message);
        const currentQueue = queues.get(guild.id);
        if (!currentQueue || currentQueue.isProcessing) return;
        currentQueue.skipping = false;
        currentQueue.songs.shift();
        if (currentQueue.songs.length > 0) processQueue(guild.id, null);
        else if (!currentQueue.stay247) cleanupQueue(guild.id);
    });

    connection.on(VoiceConnectionStatus.Disconnected, async () => {
        try {
            await Promise.race([
                entersState(connection, VoiceConnectionStatus.Signalling, 5000),
                entersState(connection, VoiceConnectionStatus.Connecting, 5000)
            ]);
        } catch {
            try {
                connection.rejoin();
                await entersState(connection, VoiceConnectionStatus.Ready, 5000);
            } catch {
                cleanupQueue(guild.id);
            }
        }
    });

    await processQueue(guild.id, null);
}

async function playSong(guild, textChannel, voiceChannel, query, member) {
    let tracks;
    try {
        const rawTracks = await fetchTracks(query);
        tracks = rawTracks.map(t => ({ ...t, requesterId: member.id }));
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
        const wasIdle = queue.songs.length === 0;
        queue.songs.push(...tracks);
        if (wasIdle) {
            await processQueue(guild.id, null);
            return;
        }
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

    let song = queue.songs[0];
    const isReload = reloadSeekSeconds !== null;
    const seekSec = isReload ? Math.max(0, Math.floor(reloadSeekSeconds)) : 0;
    const canSeek = seekSec > 0 && (!song.durationSeconds || seekSec < song.durationSeconds - 2);
    const effectiveSeek = canSeek ? seekSec : 0;
    const keepPaused = isReload && queue.isPaused;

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
                streamHandle = await startDirectFfmpegStream(song.streamUrl, effectiveSeek, filterChain, true, song.httpHeaders);
            } catch (_) {
                if (effectiveSeek > 0) {
                    try {
                        streamHandle = await startDirectFfmpegStream(song.streamUrl, effectiveSeek, filterChain, false, song.httpHeaders);
                    } catch (_) {
                        song.streamUrl = '';
                    }
                } else {
                    song.streamUrl = '';
                }
            }
        }

        if (!streamHandle) {
            try {
                const refreshed = await runFetchTracksOnce(song.url, null, false, true);
                if (refreshed[0]?.streamUrl) {
                    song.streamUrl = refreshed[0].streamUrl;
                    song.httpHeaders = refreshed[0].httpHeaders || null;
                    song.streamFetchedAt = Date.now();
                    streamHandle = await startDirectFfmpegStream(song.streamUrl, effectiveSeek, filterChain, true, song.httpHeaders);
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
                        const scTracks = await runFetchTracksOnce(song.title, 'scsearch5', false, true);
                        if (!scTracks.length || !scTracks[0].url) throw primaryErr;
                        song = {
                            ...scTracks[0],
                            source: 'SoundCloud',
                            requesterId: song.requesterId
                        };
                        queue.songs[0] = song;
                        if (song.streamUrl) {
                            streamHandle = await startDirectFfmpegStream(song.streamUrl, effectiveSeek, filterChain, true, song.httpHeaders);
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
        resource.generation = thisGeneration;

        queue.ytProcess = streamHandle.ytProcess;
        queue.ffmpegProcess = streamHandle.ffmpegProcess;
        queue.currentResource = resource;
        queue.speedRate = selectedFilter.speed || 1.0;
        queue.seekOffsetSeconds = effectiveSeek;
        queue.startedAt = Date.now();
        queue.pausedAt = keepPaused ? Date.now() : 0;
        queue.pausedDuration = 0;
        queue.isPaused = keepPaused;
        queue.activeGeneration = thisGeneration;

        queue.player.play(resource);
        if (keepPaused) {
            queue.player.pause();
        }
        queue.isProcessing = false;

        if (isReload) {
            killPair(oldYtProcess, oldFfmpegProcess);
        }

        schedulePrefetchNextTrack(guildId, thisGeneration);

        const embed = createNowPlayingEmbed(song, queue);
        const rows = createMusicControlButtons(queue);

        if (!isReload) {
            if (queue.controlMessage) {
                await queue.controlMessage.delete().catch(() => {});
            }
            queue.controlMessage = await queue.textChannel.send({ embeds: [embed], components: rows }).catch(() => null);
            queue.lastEmbedEditAt = Date.now();
        } else if (queue.controlMessage) {
            await queue.controlMessage.edit({ embeds: [embed], components: rows }).catch(() => {});
            queue.lastEmbedEditAt = Date.now();
        }
    } catch (err) {
        console.error('Lỗi stream bài hát:', err.message || err);
        if (isReload) {
            killPair(oldYtProcess, oldFfmpegProcess);
        }
        queue.isProcessing = false;
        queue.activeGeneration = thisGeneration;
        queue.textChannel.send(`❌ Không thể phát bài **${song.title}**, đang chuyển bài tiếp theo...`).catch(() => {});
        queue.songs.shift();
        if (queue.songs.length > 0) processQueue(guildId, null);
        else if (!queue.stay247) cleanupQueue(guildId);
    }
}

async function handleMusicExtraInteraction(interaction) {
    const id = interaction.customId || '';
    if (
        id !== 'music_queue_view' &&
        id !== 'music_jump_select' &&
        id !== 'music_toggle_247' &&
        id !== 'music_sleep_30' &&
        id !== 'music_clear_queue' &&
        !id.startsWith('music_queue_page_')
    ) {
        return false;
    }

    const queue = queues.get(interaction.guildId);
    if (!queue) {
        await interaction.reply({ content: '❌ Hiện không có hàng đợi nhạc nào đang hoạt động!', ephemeral: true }).catch(() => {});
        return true;
    }

    if (id === 'music_queue_view') {
        const payload = createQueueBrowserPayload(queue, 0);
        await interaction.reply({ ...payload, ephemeral: true }).catch(() => {});
        return true;
    }

    if (id.startsWith('music_queue_page_')) {
        const page = Number(id.replace('music_queue_page_', '')) || 0;
        const payload = createQueueBrowserPayload(queue, page);
        await interaction.update(payload).catch(() => {});
        return true;
    }

    const memberVoiceId = interaction.member?.voice?.channelId;
    if (!memberVoiceId || memberVoiceId !== queue.voiceChannel.id) {
        await interaction.reply({
            content: '🎧 Bạn phải vào chung kênh thoại với bot mới có thể điều khiển tính năng này!',
            ephemeral: true
        }).catch(() => {});
        return true;
    }

    if (id === 'music_jump_select') {
        const targetIndex = Number(interaction.values?.[0]);
        const res = await jumpToSong(interaction.guildId, targetIndex);
        if (res.error) {
            await interaction.reply({ content: res.error, ephemeral: true }).catch(() => {});
        } else {
            await interaction.update({
                content: `⏭️ Đã nhảy tới phát ngay bài **[${res.song.title}](${res.song.url})**!`,
                embeds: [],
                components: []
            }).catch(() => {});
        }
        return true;
    }

    if (id === 'music_toggle_247') {
        const res = toggle247(interaction.guildId);
        const payload = createQueueBrowserPayload(queue, 0);
        await interaction.update({
            content: res.stay247 ? '♾️ Đã **BẬT** chế độ treo phòng thoại 24/7!' : '⏹️ Đã **TẮT** chế độ 24/7.',
            ...payload
        }).catch(() => {});
        return true;
    }

    if (id === 'music_sleep_30') {
        const isActive = Boolean(queue.sleepEndsAt && queue.sleepEndsAt > Date.now());
        const res = setSleepTimer(interaction.guildId, isActive ? 0 : 30);
        const payload = createQueueBrowserPayload(queue, 0);
        await interaction.update({
            content: res.cleared ? '⏰ Đã hủy hẹn giờ tắt nhạc.' : '💤 Đã đặt hẹn giờ tắt nhạc sau **30 phút**!',
            ...payload
        }).catch(() => {});
        return true;
    }

    if (id === 'music_clear_queue') {
        const res = clearUpcomingQueue(interaction.guildId);
        const payload = createQueueBrowserPayload(queue, 0);
        await interaction.update({
            content: res.error || `🗑️ Đã xóa **${res.count} bài hát** đang chờ phía sau!`,
            ...payload
        }).catch(() => {});
        return true;
    }

    return false;
}

module.exports = {
    playSong,
    enqueuePrebuiltSongs,
    getQueue,
    getQueueStats,
    removeSongAt,
    jumpToSong,
    clearUpcomingQueue,
    getElapsedSeconds,
    formatDuration,
    skipSong,
    seekSong,
    toggleAutoplay,
    toggle247,
    setSleepTimer,
    shuffleQueue,
    scheduleAudioReload,
    killProcesses,
    cleanupQueue,
    cleanupAllQueues,
    processQueue,
    createMusicControlButtons,
    createNowPlayingEmbed,
    createQueueBrowserPayload,
    handleMusicExtraInteraction,
    AUDIO_FILTERS
};