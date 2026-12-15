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
const { addExp } = require('./database');

const queues = new Map();

function getQueue(guildId) {
    return queues.get(guildId);
}

function cleanupQueue(guildId) {
    const queue = queues.get(guildId);
    if (!queue) return;
    if (queue.rewardInterval) clearInterval(queue.rewardInterval);
    if (queue.ytProcess && !queue.ytProcess.killed) {
        queue.ytProcess.kill('SIGKILL');
    }
    try {
        if (queue.connection.state.status !== VoiceConnectionStatus.Destroyed) {
            queue.connection.destroy();
        }
    } catch (_) {}
    queues.delete(guildId);
}

function formatDuration(seconds) {
    if (!seconds || isNaN(seconds)) return 'Live / N/A';
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    if (hrs > 0) return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    return `${mins}:${String(secs).padStart(2, '0')}`;
}

function fetchVideoInfo(query) {
    return new Promise((resolve, reject) => {
        const searchArg = /^https?:\/\//i.test(query) ? query : `ytsearch1:${query}`;
        const ytdlp = spawn('yt-dlp', [
            searchArg,
            '--dump-single-json',
            '--no-playlist',
            '--no-warnings',
            '--quiet'
        ]);

        let stdout = '';
        let stderr = '';
        ytdlp.stdout.on('data', chunk => (stdout += chunk));
        ytdlp.stderr.on('data', chunk => (stderr += chunk));

        ytdlp.on('error', err => reject(err));
        ytdlp.on('close', code => {
            if (code !== 0 || !stdout.trim()) return reject(new Error(stderr || 'Không tìm thấy bài hát'));
            try {
                const parsed = JSON.parse(stdout);
                const video = parsed.entries ? parsed.entries[0] : parsed;
                if (!video) return reject(new Error('Không có kết quả'));
                resolve({
                    title: video.title || 'Không rõ tên bài hát',
                    url: video.webpage_url || video.url,
                    duration: formatDuration(video.duration),
                    thumbnail: video.thumbnail || '',
                });
            } catch (e) {
                reject(e);
            }
        });
    });
}

function createMusicControlButtons(isPaused = false, loopMode = 'off') {
    const loopLabel = loopMode === 'off' ? '🔁 Lặp: Tắt' : loopMode === 'song' ? '🔂 Lặp: 1 Bài' : '🔁 Lặp: Toàn bộ';
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('music_pause_resume')
            .setLabel(isPaused ? '▶️ Tiếp tục' : '⏸️ Tạm dừng')
            .setStyle(isPaused ? ButtonStyle.Success : ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId('music_skip')
            .setLabel('⏭️ Bỏ qua')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId('music_loop')
            .setLabel(loopLabel)
            .setStyle(loopMode === 'off' ? ButtonStyle.Secondary : ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId('music_queue')
            .setLabel('📜 Hàng đợi')
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId('music_stop')
            .setLabel('⏹️ Dừng & Thoát')
            .setStyle(ButtonStyle.Danger)
    );
}

function createNowPlayingEmbed(song, queue) {
    const embed = new EmbedBuilder()
        .setColor('#FF007F')
        .setAuthor({ name: '🎶 TRÌNH PHÁT NHẠC ĐA NĂNG • ĐANG PHÁT' })
        .setTitle(song.title)
        .setURL(song.url)
        .addFields(
            { name: '⏱️ Thời lượng', value: `\`${song.duration}\``, inline: true },
            { name: '👤 Yêu cầu bởi', value: `<@${song.requesterId}>`, inline: true },
            { name: '📋 Trong hàng đợi', value: `\`${queue.songs.length} bài\``, inline: true }
        )
        .setFooter({ text: '💡 Nghe nhạc trong kênh thoại sẽ tự động nhận +15 EXP & +25 Vàng mỗi phút!' })
        .setTimestamp();

    if (song.thumbnail) embed.setThumbnail(song.thumbnail);
    return embed;
}

async function playSong(guild, textChannel, voiceChannel, query, member) {
    let songInfo;
    try {
        const info = await fetchVideoInfo(query);
        songInfo = { ...info, requesterId: member.id };
    } catch (err) {
        console.error('Lỗi tìm nhạc:', err.message);
        return textChannel.send('❌ Không tìm thấy bài hát hoặc lỗi `yt-dlp`. Hãy thử từ khóa khác!');
    }

    let queue = queues.get(guild.id);

    if (!queue) {
        const connection = joinVoiceChannel({
            channelId: voiceChannel.id,
            guildId: guild.id,
            adapterCreator: guild.voiceAdapterCreator,
            selfDeaf: true
        });

        const player = createAudioPlayer();
        connection.subscribe(player);

        queue = {
            guildId: guild.id,
            textChannel,
            voiceChannel,
            connection,
            player,
            songs: [songInfo],
            loop: 'off',
            isPaused: false,
            isProcessing: false,
            ytProcess: null,
            controlMessage: null,
            rewardInterval: null
        };

        // Cộng EXP & Vàng mỗi phút cho người đang nghe nhạc
        queue.rewardInterval = setInterval(() => {
            const currentChannel = guild.channels.cache.get(queue.voiceChannel.id);
            if (!currentChannel) return;
            const members = currentChannel.members.filter(m => !m.user.bot);
            if (members.size === 0) return;

            members.forEach(m => {
                const { user } = addExp(guild.id, m.id, m.user.username, 15);
                user.gold += 25;
                user.musicSeconds += 60;
            });
        }, 60000);

        queues.set(guild.id, queue);

        player.on(AudioPlayerStatus.Idle, () => {
            const currentQueue = queues.get(guild.id);
            if (!currentQueue || currentQueue.isProcessing) return;

            const finishedSong = currentQueue.songs[0];
            if (currentQueue.loop === 'song' && finishedSong) {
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
    } else {
        queue.songs.push(songInfo);
        const addedEmbed = new EmbedBuilder()
            .setColor('#00E5FF')
            .setDescription(`✅ Đã thêm **[${songInfo.title}](${songInfo.url})** (\`${songInfo.duration}\`) vào hàng đợi vị trí **#${queue.songs.length}**!`);
        textChannel.send({ embeds: [addedEmbed] });
    }
}

async function processQueue(guildId) {
    const queue = queues.get(guildId);
    if (!queue || queue.songs.length === 0 || queue.isProcessing) return;

    queue.isProcessing = true;
    const song = queue.songs[0];

    try {
        if (queue.ytProcess && !queue.ytProcess.killed) {
            queue.ytProcess.kill('SIGKILL');
        }

        const ytProcess = spawn('yt-dlp', [
            song.url,
            '-f', 'bestaudio/best',
            '-o', '-',
            '--no-playlist',
            '--quiet',
            '--no-warnings'
        ], { stdio: ['ignore', 'pipe', 'ignore'] });

        queue.ytProcess = ytProcess;

        const resource = createAudioResource(ytProcess.stdout, {
            inputType: StreamType.Arbitrary
        });

        queue.player.play(resource);
        queue.isPaused = false;
        queue.isProcessing = false;

        const embed = createNowPlayingEmbed(song, queue);
        const row = createMusicControlButtons(false, queue.loop);

        if (queue.controlMessage) {
            await queue.controlMessage.delete().catch(() => {});
        }
        queue.controlMessage = await queue.textChannel.send({ embeds: [embed], components: [row] });
    } catch (err) {
        console.error('Lỗi stream bài hát:', err);
        queue.isProcessing = false;
        queue.textChannel.send(`❌ Không thể phát bài **${song.title}**, đang chuyển bài tiếp theo...`);
        queue.songs.shift();
        if (queue.songs.length > 0) processQueue(guildId);
        else cleanupQueue(guildId);
    }
}

module.exports = { playSong, getQueue, cleanupQueue, createMusicControlButtons, createNowPlayingEmbed };