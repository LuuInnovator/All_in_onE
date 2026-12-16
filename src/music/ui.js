const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { AUDIO_FILTERS } = require('./constants');
const {
    formatDuration,
    getElapsedSeconds,
    buildTimelineBar,
    detectSourceType
} = require('./helpers');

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
    const speedTag = `${Number(queue.speedRate || 1.0).toFixed(2).replace(/\.00$/, '.0')}x`;
    const timeline = buildTimelineBar(displayElapsed, song.durationSeconds);

    const durationText = song.durationSeconds > 0
        ? `\`${formatDuration(displayElapsed)} / ${song.duration}\`\n⏳ Còn: \`${formatDuration(remainingSec)}\``
        : `\`LIVE\` • Đã phát \`${formatDuration(displayElapsed)}\``;

    const songsList = Array.isArray(queue.songs) ? queue.songs : [];
    const nextSong = songsList.length > 1 ? songsList[1] : null;
    const totalQueueSec = songsList.reduce((acc, item) => acc + (Number(item.durationSeconds) || 0), 0);

    const descLines = [timeline];
    if (nextSong) {
        const readyBadge = nextSong.streamUrl ? ' ⚡' : '';
        descLines.push(`⏭️ **Tiếp theo:** [${nextSong.title.slice(0, 70)}](${nextSong.url}) (\`${nextSong.duration}\`)${readyBadge}`);
    }

    const queueSummary = songsList.length > 1
        ? ` • Hàng đợi: ${songsList.length} bài (${formatDuration(totalQueueSec)})`
        : '';

    const embed = new EmbedBuilder()
        .setColor('#FF007F')
        .setAuthor({ name: `🎶 TRÌNH PHÁT NHẠC PRO v7.1 (${sourceTag} • Opus 128k) • ${statusText}` })
        .setTitle((song.title || 'Bài hát').slice(0, 250))
        .setURL(song.url)
        .setDescription(descLines.join('\n'))
        .addFields(
            { name: '⏱️ Thời lượng', value: durationText, inline: true },
            { name: '👤 Yêu cầu bởi', value: `<@${song.requesterId}>`, inline: true },
            { name: '🔊 Âm lượng / EQ / Tốc độ', value: `\`${Math.round(queue.volume * 100)}%\` | \`${queue.filter.toUpperCase()}\` | \`${speedTag}\``, inline: true }
        )
        .setFooter({ text: `🎧 Nguồn: ${sourceTag} • Autoplay: ${queue.autoplay ? 'BẬT' : 'TẮT'}${queueSummary} • Tiền tố: sc: / yt: / bc:` })
        .setTimestamp();

    if (song.thumbnail) embed.setThumbnail(song.thumbnail);
    return embed;
}

module.exports = {
    createMusicControlButtons,
    createNowPlayingEmbed
};