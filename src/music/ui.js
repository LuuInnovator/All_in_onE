const {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder
} = require('discord.js');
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
            .setCustomId('music_queue_view')
            .setLabel(`📜 Hàng đợi (${songCount})`)
            .setStyle(ButtonStyle.Secondary)
    );

    return [row1, row2];
}

function createNowPlayingEmbed(song, queue) {
    if (!song) {
        return new EmbedBuilder()
            .setColor('#FF007F')
            .setDescription('📻 Phòng nhạc đang ở chế độ **24/7** và chờ bài hát mới!');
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
        descLines.push(`⏭️ **Tiếp theo:** [${nextSong.title.slice(0, 68)}](${nextSong.url}) (\`${nextSong.duration}\`)${readyBadge}`);
    }

    const badges = [];
    if (queue.stay247) badges.push('♾️ 24/7');
    if (queue.sleepEndsAt && queue.sleepEndsAt > Date.now()) {
        const minsLeft = Math.max(1, Math.ceil((queue.sleepEndsAt - Date.now()) / 60000));
        badges.push(`💤 Hẹn tắt: ${minsLeft}p`);
    }
    if (songsList.length > 1) {
        badges.push(`Hàng đợi: ${songsList.length} bài (${formatDuration(totalQueueSec)})`);
    }

    const extraFooter = badges.length ? ` • ${badges.join(' • ')}` : '';

    const embed = new EmbedBuilder()
        .setColor('#FF007F')
        .setAuthor({ name: `🎶 TRÌNH PHÁT NHẠC PRO v7.2 (${sourceTag} • Opus 128k) • ${statusText}` })
        .setTitle((song.title || 'Bài hát').slice(0, 250))
        .setURL(song.url)
        .setDescription(descLines.join('\n'))
        .addFields(
            { name: '⏱️ Thời lượng', value: durationText, inline: true },
            { name: '👤 Yêu cầu bởi', value: `<@${song.requesterId}>`, inline: true },
            { name: '🔊 Âm lượng / EQ / Tốc độ', value: `\`${Math.round(queue.volume * 100)}%\` | \`${queue.filter.toUpperCase()}\` | \`${speedTag}\``, inline: true }
        )
        .setFooter({ text: `🎧 Nguồn: ${sourceTag} • Autoplay: ${queue.autoplay ? 'BẬT' : 'TẮT'}${extraFooter}` })
        .setTimestamp();

    if (song.thumbnail) embed.setThumbnail(song.thumbnail);
    return embed;
}

function createQueueBrowserPayload(queue, page = 0) {
    const songs = Array.isArray(queue?.songs) ? queue.songs : [];
    const perPage = 10;
    const totalPages = Math.max(1, Math.ceil(songs.length / perPage));
    const safePage = Math.max(0, Math.min(page, totalPages - 1));
    const start = safePage * perPage;
    const slice = songs.slice(start, start + perPage);
    const totalSec = songs.reduce((sum, s) => sum + (Number(s.durationSeconds) || 0), 0);

    const lines = slice.map((s, idx) => {
        const realIdx = start + idx;
        const prefix = realIdx === 0 ? '▶️ **[Đang phát]**' : `**#${realIdx + 1}.**`;
        const ready = s.streamUrl ? ' ⚡' : '';
        return `${prefix} [${s.title.slice(0, 58)}](${s.url}) (\`${s.duration}\`)${ready}`;
    });

    const sleepStatus = queue.sleepEndsAt && queue.sleepEndsAt > Date.now()
        ? `Bật (${Math.max(1, Math.ceil((queue.sleepEndsAt - Date.now()) / 60000))} phút)`
        : 'Tắt';

    const embed = new EmbedBuilder()
        .setColor('#00E5FF')
        .setTitle(`📜 DANH SÁCH PHÁT (${songs.length} bài • Tổng: ${formatDuration(totalSec)})`)
        .setDescription(lines.length ? lines.join('\n') : 'Hàng đợi hiện đang trống.')
        .addFields(
            { name: '♾️ Chế độ 24/7', value: queue.stay247 ? '`ĐANG BẬT`' : '`TẮT`', inline: true },
            { name: '💤 Hẹn giờ tắt', value: `\`${sleepStatus}\``, inline: true },
            { name: '🔁 Chế độ lặp', value: `\`${queue.loop.toUpperCase()}\``, inline: true }
        )
        .setFooter({ text: `Trang ${safePage + 1}/${totalPages} • Chọn bài bên dưới để nhảy thẳng tới bài đó` });

    const components = [];

    if (songs.length > 1) {
        const jumpOptions = songs.slice(1, 25).map((s, idx) => ({
            label: `#${idx + 2}. ${s.title.slice(0, 85)}`,
            description: `Thời lượng: ${s.duration} • Nguồn: ${s.source || 'Nhạc'}`,
            value: String(idx + 2)
        }));

        const selectMenu = new StringSelectMenuBuilder()
            .setCustomId('music_jump_select')
            .setPlaceholder('⏭️ Chọn bài muốn nhảy tới phát ngay...')
            .addOptions(jumpOptions);

        components.push(new ActionRowBuilder().addComponents(selectMenu));
    }

    const actionRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('music_toggle_247')
            .setLabel(queue.stay247 ? '♾️ 24/7: BẬT' : '♾️ 24/7: TẮT')
            .setStyle(queue.stay247 ? ButtonStyle.Success : ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId('music_sleep_30')
            .setLabel(queue.sleepEndsAt ? '💤 Hủy hẹn giờ' : '💤 Hẹn tắt 30p')
            .setStyle(queue.sleepEndsAt ? ButtonStyle.Primary : ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId('music_clear_queue')
            .setLabel('🗑️ Xóa bài chờ')
            .setStyle(ButtonStyle.Danger)
            .setDisabled(songs.length <= 1),
        new ButtonBuilder()
            .setCustomId(`music_queue_page_${Math.max(0, safePage - 1)}`)
            .setLabel('◀️')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(safePage === 0),
        new ButtonBuilder()
            .setCustomId(`music_queue_page_${Math.min(totalPages - 1, safePage + 1)}`)
            .setLabel('▶️')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(safePage >= totalPages - 1)
    );

    components.push(actionRow);
    return { embeds: [embed], components };
}

module.exports = {
    createMusicControlButtons,
    createNowPlayingEmbed,
    createQueueBrowserPayload
};