const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelType,
    PermissionsBitField
} = require('discord.js');
const { spendGold, rewardPlayer } = require('./minigames/dbBridge');
const {
    getQueue,
    getQueueStats,
    getElapsedSeconds,
    skipSong,
    processQueue,
    scheduleAudioReload,
    formatDuration,
    AUDIO_FILTERS
} = require('./musicManager');

const activeRains = new Map();
const activePolls = new Map();
const tempVoiceRooms = new Map();

const rainCommandData = new SlashCommandBuilder()
    .setName('muavang')
    .setDescription('🌧️ Thả cơn mưa lì xì Vàng cho mọi người trong kênh cùng hứng!')
    .addIntegerOption(o =>
        o.setName('so_vang')
            .setDescription('Tổng số Vàng muốn thả (tối thiểu 200)')
            .setRequired(true)
            .setMinValue(200)
            .setMaxValue(200000)
    );

const voteMusicCommandData = new SlashCommandBuilder()
    .setName('binhchonnhac')
    .setDescription('🗳️ Mở biểu quyết nhanh điều khiển trình phát nhạc cho cả phòng')
    .addStringOption(o =>
        o.setName('hanh_dong')
            .setDescription('Nội dung muốn biểu quyết')
            .setRequired(true)
            .addChoices(
                { name: '⏭️ Bỏ qua bài hát hiện tại (Skip)', value: 'skip' },
                { name: '🔁 Phát lại bài hiện tại từ đầu', value: 'replay' },
                { name: '🔊 Bật chế độ Bassboost', value: 'bassboost' },
                { name: '⚡ Bật chế độ Nightcore', value: 'nightcore' },
                { name: '🎛️ Tắt toàn bộ hiệu ứng EQ', value: 'off' }
            )
    );

const songInfoCommandData = new SlashCommandBuilder()
    .setName('nhacinfo')
    .setDescription('📊 Xem thông tin kỹ thuật & thống kê hàng đợi phát nhạc hiện tại');

const tempRoomCommandData = new SlashCommandBuilder()
    .setName('phongnhac')
    .setDescription('🎙️ Tạo phòng thoại riêng tạm thời kèm bảng quản lý')
    .addStringOption(o =>
        o.setName('ten_phong')
            .setDescription('Tên phòng thoại muốn tạo (bỏ trống sẽ lấy tên bạn)')
            .setRequired(false)
    );

function renderRainPayload(rain, finished = false) {
    const participants = [...rain.grabbers.values()];
    const listText = participants.length
        ? participants.map((u, i) => `${i + 1}. <@${u.id}>`).join(', ')
        : '*Chưa có ai bấm hứng lì xì...*';

    const embed = new EmbedBuilder()
        .setColor(finished ? '#00E676' : '#FFD54F')
        .setTitle(`🌧️ CƠN MƯA LÌ XÌ VÀNG • Tổng quỹ: ${rain.amount.toLocaleString()} Vàng`)
        .setDescription(
            `🎁 Nhà tài trợ: <@${rain.hostId}>\n` +
            `👥 Người đã tham gia (**${participants.length}/15**): ${listText}\n\n` +
            (finished
                ? rain.resultSummary
                : `⏳ Bấm nút **Hứng Lì Xì** bên dưới trong vòng **30 giây** để nhận phần chia!`)
        );

    if (finished) {
        return { embeds: [embed], components: [] };
    }

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`soc_rain_grab_${rain.id}`)
            .setLabel(`🧧 Hứng Lì Xì (${participants.length}/15)`)
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(`soc_rain_finish_${rain.id}`)
            .setLabel('⚡ Chia Ngay (Chủ quỹ)')
            .setStyle(ButtonStyle.Primary)
    );

    return { embeds: [embed], components: [row] };
}

function finalizeRain(rain) {
    if (rain.timer) clearTimeout(rain.timer);
    activeRains.delete(rain.channelId);

    const grabbers = [...rain.grabbers.values()];
    if (grabbers.length === 0) {
        rewardPlayer(rain.guildId, rain.hostId, rain.hostName, { gold: rain.amount, exp: 0 });
        rain.resultSummary = `🔄 Không có ai tham gia nên đã hoàn lại toàn bộ **${rain.amount.toLocaleString()} Vàng** cho <@${rain.hostId}>!`;
        return renderRainPayload(rain, true);
    }

    const baseShare = Math.floor(rain.amount / grabbers.length);
    let remainder = rain.amount - baseShare * grabbers.length;
    const lines = [];

    for (const g of grabbers) {
        const extra = remainder > 0 ? 1 : 0;
        if (remainder > 0) remainder -= 1;
        const gain = baseShare + extra;
        rewardPlayer(rain.guildId, g.id, g.username, { gold: gain, exp: 12 });
        lines.push(`• <@${g.id}> nhận **+${gain.toLocaleString()} Vàng**`);
    }

    rain.resultSummary = `🎉 **ĐÃ CHIA LỘC XONG!**\n${lines.join('\n')}`;
    return renderRainPayload(rain, true);
}

function prepareGoldRain(guildId, channelId, hostUser, amount = 1000) {
    if (activeRains.has(channelId)) {
        return { error: '🌧️ Kênh này đang có một cơn Mưa Vàng diễn ra rồi!' };
    }

    const cleanAmount = Math.max(200, Math.min(200000, Math.floor(Number(amount) || 1000)));
    const spend = spendGold(guildId, hostUser.id, hostUser.username, cleanAmount);
    if (!spend.ok) {
        return {
            error: `❌ Bạn không đủ **${cleanAmount.toLocaleString()} Vàng** để thả Mưa Vàng (Hiện có: **${spend.balance.toLocaleString()} Vàng**).`
        };
    }

    const rain = {
        id: `${Date.now().toString(36)}`,
        guildId,
        channelId,
        hostId: hostUser.id,
        hostName: hostUser.username,
        amount: cleanAmount,
        grabbers: new Map(),
        resultSummary: '',
        timer: null
    };

    const payload = renderRainPayload(rain, false);
    const commit = editFn => {
        if (activeRains.has(channelId)) return;
        rain.timer = setTimeout(async () => {
            const r = activeRains.get(channelId);
            if (!r) return;
            const finalPayload = finalizeRain(r);
            try {
                await editFn(finalPayload);
            } catch (_) {}
        }, 30000);
        activeRains.set(channelId, rain);
    };

    return { payload, commit };
}

function getPollActionLabel(action) {
    const map = {
        skip: '⏭️ Bỏ qua bài hát hiện tại',
        replay: '🔁 Phát lại bài hiện tại từ đầu',
        bassboost: '🔊 Chuyển EQ sang Bassboost',
        nightcore: '⚡ Chuyển EQ sang Nightcore',
        off: '🎛️ Tắt toàn bộ hiệu ứng EQ'
    };
    return map[action] || action;
}

function renderPollPayload(poll, finishedText = null) {
    const embed = new EmbedBuilder()
        .setColor(finishedText ? '#00E676' : '#00B0FF')
        .setTitle('🗳️ BIỂU QUYẾT ĐIỀU KHIỂN NHẠC (25 GIÂY)')
        .setDescription(
            `👤 Người đề xuất: <@${poll.starterId}>\n` +
            `📌 Nội dung: **${getPollActionLabel(poll.action)}**\n\n` +
            `👍 Đồng ý: **${poll.yes.size}** phiếu  •  👎 Phản đối: **${poll.no.size}** phiếu\n` +
            (finishedText || '⏳ *Cả phòng hãy bấm bình chọn bên dưới!*')
        );

    if (finishedText) {
        return { embeds: [embed], components: [] };
    }

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`soc_vote_yes_${poll.id}`)
            .setLabel(`👍 Đồng ý (${poll.yes.size})`)
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(`soc_vote_no_${poll.id}`)
            .setLabel(`👎 Phản đối (${poll.no.size})`)
            .setStyle(ButtonStyle.Danger)
    );

    return { embeds: [embed], components: [row] };
}

function executeMusicPollAction(guildId, action) {
    const queue = getQueue(guildId);
    if (!queue) return '❌ Trình phát nhạc đã tắt trước khi biểu quyết kết thúc.';

    if (action === 'skip') {
        const res = skipSong(guildId);
        return res.error || '⏭️ Biểu quyết thông qua: Đã bỏ qua bài hát!';
    }
    if (action === 'replay') {
        processQueue(guildId, 0).catch(() => {});
        return '🔁 Biểu quyết thông qua: Đã phát lại bài hát từ đầu!';
    }
    if (AUDIO_FILTERS[action]) {
        queue.filter = action;
        scheduleAudioReload(guildId);
        return `🎛️ Biểu quyết thông qua: Đã chuyển EQ sang **${AUDIO_FILTERS[action].label}**!`;
    }
    return '✅ Đã thực thi yêu cầu!';
}

function prepareMusicPoll(guildId, channelId, starterId, action) {
    const queue = getQueue(guildId);
    if (!queue || !queue.songs.length) {
        return { error: '❌ Hiện không có bài hát nào đang phát để mở biểu quyết!' };
    }
    if (activePolls.has(channelId)) {
        return { error: '🗳️ Kênh này đang có một cuộc biểu quyết nhạc đang diễn ra!' };
    }

    const poll = {
        id: `${Date.now().toString(36)}`,
        guildId,
        channelId,
        starterId,
        action,
        yes: new Set([starterId]),
        no: new Set(),
        timer: null
    };

    const payload = renderPollPayload(poll, null);
    const commit = editFn => {
        if (activePolls.has(channelId)) return;
        poll.timer = setTimeout(async () => {
            const p = activePolls.get(channelId);
            if (!p) return;
            activePolls.delete(channelId);

            if (p.yes.size > p.no.size) {
                const outcome = executeMusicPollAction(p.guildId, p.action);
                try {
                    await editFn(renderPollPayload(p, `✅ **KẾT QUẢ:** ${outcome}`));
                } catch (_) {}
            } else {
                try {
                    await editFn(renderPollPayload(p, '❌ **KẾT QUẢ:** Không đủ phiếu đồng ý, giữ nguyên trạng thái hiện tại.'));
                } catch (_) {}
            }
        }, 25000);
        activePolls.set(channelId, poll);
    };

    return { payload, commit };
}

function buildSongInfoPayload(guildId) {
    const queue = getQueue(guildId);
    if (!queue || !queue.songs.length) {
        return { error: '❌ Hiện không có bài hát nào đang phát!' };
    }

    const song = queue.songs[0];
    const stats = getQueueStats(guildId);
    const elapsed = getElapsedSeconds(queue);
    const filterInfo = AUDIO_FILTERS[queue.filter] || AUDIO_FILTERS.off;
    const sleepText = queue.sleepEndsAt > Date.now()
        ? `Còn **${Math.max(1, Math.ceil((queue.sleepEndsAt - Date.now()) / 60000))} phút**`
        : 'Tắt';

    const embed = new EmbedBuilder()
        .setColor('#00E5FF')
        .setTitle('📊 THÔNG TIN LUỒNG NHẠC CHI TIẾT')
        .setDescription(`🎵 **[${song.title}](${song.url})**`)
        .addFields(
            { name: '📡 Nguồn phát', value: `\`${song.source || 'Đa nguồn'}\``, inline: true },
            { name: '👤 Người yêu cầu', value: song.requesterId ? `<@${song.requesterId}>` : 'Hệ thống', inline: true },
            { name: '⏱️ Tiến độ', value: `\`${formatDuration(elapsed)} / ${song.duration}\``, inline: true },
            { name: '🎛️ Hiệu ứng EQ', value: `\`${filterInfo.label}\` (x${queue.speedRate || 1})`, inline: true },
            { name: '🔊 Âm lượng', value: `\`${Math.round((queue.volume || 1) * 100)}%\``, inline: true },
            { name: '🔁 Lặp / Autoplay', value: `\`${queue.loop}\` / \`${queue.autoplay ? 'Bật' : 'Tắt'}\``, inline: true },
            { name: '♾️ Treo 24/7', value: queue.stay247 ? 'Đang bật' : 'Tắt', inline: true },
            { name: '💤 Hẹn giờ tắt', value: sleepText, inline: true },
            { name: '📑 Tổng hàng đợi', value: `**${stats.count} bài** (\`${stats.formattedTotal}\`)`, inline: true }
        );

    return { embeds: [embed] };
}

function renderTempRoomPanel(channelId, ownerId, isLocked = false, userLimit = 0) {
    const embed = new EmbedBuilder()
        .setColor('#69F0AE')
        .setTitle('🎙️ BẢNG QUẢN LÝ PHÒNG THOẠI RIÊNG')
        .setDescription(
            `• Kênh thoại: <#${channelId}>\n` +
            `• Chủ phòng: <@${ownerId}>\n` +
            `• Trạng thái: **${isLocked ? '🔒 Đang khóa' : '🔓 Công khai'}** • Giới hạn: **${userLimit === 0 ? 'Không giới hạn' : `${userLimit} người`}**\n\n` +
            `*Phòng sẽ tự động xóa khi tất cả thành viên rời đi.*`
        );

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`soc_room_lock_${channelId}`)
            .setLabel(isLocked ? '🔓 Mở Khóa Phòng' : '🔒 Khóa Phòng')
            .setStyle(isLocked ? ButtonStyle.Success : ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId(`soc_room_limit_${channelId}`)
            .setLabel('👥 Đổi Giới Hạn (0/2/5/10)')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(`soc_room_delete_${channelId}`)
            .setLabel('🗑️ Giải Tán Phòng')
            .setStyle(ButtonStyle.Danger)
    );

    return { embeds: [embed], components: [row] };
}

async function createTempVoiceRoom(guild, member, customName = '') {
    const botMember = guild.members.me;
    if (!botMember?.permissions?.has(PermissionsBitField.Flags.ManageChannels)) {
        return { error: '❌ Bot chưa được bật quyền **Quản lý Kênh (`Manage Channels`)** trong Cài đặt Máy chủ → Vai trò!' };
    }

    const existingId = [...tempVoiceRooms.entries()].find(([, info]) => info.ownerId === member.id && info.guildId === guild.id)?.[0];
    if (existingId && guild.channels.cache.has(existingId)) {
        return { error: `⚠️ Bạn đã có một phòng riêng đang mở tại <#${existingId}> rồi!` };
    }

    const roomName = (customName || `🎧 Phòng của ${member.user.username}`).slice(0, 80);
    const parentId = member.voice?.channel?.parentId || null;

    if (parentId) {
        const parentCat = guild.channels.cache.get(parentId);
        if (parentCat && !parentCat.permissionsFor(botMember)?.has(PermissionsBitField.Flags.ManageChannels)) {
            return { error: `❌ Bot bị chặn quyền **Quản lý Kênh** trong danh mục **${parentCat.name}**!` };
        }
    }

    let voiceChannel;
    try {
        voiceChannel = await guild.channels.create({
            name: roomName,
            type: ChannelType.GuildVoice,
            parent: parentId || undefined,
            permissionOverwrites: [
                {
                    id: botMember.id,
                    allow: [
                        PermissionsBitField.Flags.ViewChannel,
                        PermissionsBitField.Flags.Connect,
                        PermissionsBitField.Flags.ManageChannels
                    ]
                },
                {
                    id: member.id,
                    allow: [
                        PermissionsBitField.Flags.ViewChannel,
                        PermissionsBitField.Flags.Connect,
                        PermissionsBitField.Flags.ManageChannels
                    ]
                }
            ]
        });
    } catch (err) {
        return {
            error: `❌ Không thể tạo phòng thoại (${err?.message || 'Missing Permissions'}). Hãy bật quyền **Quản lý Kênh** cho vai trò của bot trong Cài đặt Máy chủ!`
        };
    }

    tempVoiceRooms.set(voiceChannel.id, {
        guildId: guild.id,
        ownerId: member.id,
        isLocked: false,
        userLimit: 0
    });

    if (member.voice?.channel && botMember.permissions.has(PermissionsBitField.Flags.MoveMembers)) {
        await member.voice.setChannel(voiceChannel).catch(() => {});
    }

    return renderTempRoomPanel(voiceChannel.id, member.id, false, 0);
}

async function handleTempVoiceStateUpdate(oldState, newState) {
    const leftChannel = oldState?.channel;
    if (!leftChannel || !tempVoiceRooms.has(leftChannel.id)) return;
    if (newState?.channelId === leftChannel.id) return;

    const nonBotCount = leftChannel.members.filter(m => !m.user.bot).size;
    if (nonBotCount === 0) {
        tempVoiceRooms.delete(leftChannel.id);
        await leftChannel.delete('Phòng thoại tạm thời trống người').catch(() => {});
    }
}

async function handleSocialMusicCommand(interaction) {
    const cmd = interaction.commandName;

    if (cmd === 'muavang') {
        const amount = interaction.options.getInteger('so_vang') || 1000;
        const res = prepareGoldRain(interaction.guildId, interaction.channelId, interaction.user, amount);
        if (res.error) return interaction.reply({ content: res.error, flags: 64 });
        await interaction.deferReply();
        const msg = await interaction.editReply(res.payload);
        res.commit(data => msg.edit(data));
        return true;
    }

    if (cmd === 'binhchonnhac') {
        const action = interaction.options.getString('hanh_dong');
        const res = prepareMusicPoll(interaction.guildId, interaction.channelId, interaction.user.id, action);
        if (res.error) return interaction.reply({ content: res.error, flags: 64 });
        await interaction.deferReply();
        const msg = await interaction.editReply(res.payload);
        res.commit(data => msg.edit(data));
        return true;
    }

    if (cmd === 'nhacinfo') {
        const payload = buildSongInfoPayload(interaction.guildId);
        if (payload.error) return interaction.reply({ content: payload.error, flags: 64 });
        return interaction.reply(payload);
    }

    if (cmd === 'phongnhac') {
        const name = interaction.options.getString('ten_phong') || '';
        const payload = await createTempVoiceRoom(interaction.guild, interaction.member, name);
        if (payload.error) return interaction.reply({ content: payload.error, flags: 64 });
        return interaction.reply(payload);
    }

    return false;
}

async function handleSocialMusicMessage(message) {
    if (!message || message.author?.bot || !message.guild) return false;
    const content = String(message.content || '').trim();

    const rainMatch = content.match(/^!(?:muavang|rain)(?:\s+(\d+))?$/i);
    if (rainMatch) {
        const amount = Number(rainMatch[1]) || 1000;
        const res = prepareGoldRain(message.guild.id, message.channel.id, message.author, amount);
        if (res.error) {
            await message.reply(res.error).catch(() => {});
            return true;
        }
        const sent = await message.channel.send(res.payload).catch(() => null);
        if (sent) res.commit(data => sent.edit(data));
        return true;
    }

    const voteMatch = content.match(/^!(?:vote|binhchon)(?:\s+(skip|replay|bassboost|nightcore|off))?$/i);
    if (voteMatch) {
        const action = (voteMatch[1] || 'skip').toLowerCase();
        const res = prepareMusicPoll(message.guild.id, message.channel.id, message.author.id, action);
        if (res.error) {
            await message.reply(res.error).catch(() => {});
            return true;
        }
        const sent = await message.channel.send(res.payload).catch(() => null);
        if (sent) res.commit(data => sent.edit(data));
        return true;
    }

    if (/^!(?:songinfo|nhacinfo)$/i.test(content)) {
        const payload = buildSongInfoPayload(message.guild.id);
        if (payload.error) await message.reply(payload.error).catch(() => {});
        else await message.channel.send(payload).catch(() => {});
        return true;
    }

    const roomMatch = content.match(/^!(?:room|phongnhac)(?:\s+(.+))?$/i);
    if (roomMatch) {
        const payload = await createTempVoiceRoom(message.guild, message.member, roomMatch[1] || '');
        if (payload.error) await message.reply(payload.error).catch(() => {});
        else await message.channel.send(payload).catch(() => {});
        return true;
    }

    return false;
}

async function handleSocialMusicInteraction(interaction) {
    const id = interaction.customId || '';
    if (!id.startsWith('soc_')) return false;

    if (id.startsWith('soc_rain_')) {
        const rain = activeRains.get(interaction.channelId);
        if (!rain) {
            await interaction.reply({ content: '⌛ Cơn Mưa Vàng này đã kết thúc rồi!', flags: 64 }).catch(() => {});
            return true;
        }

        if (id.startsWith('soc_rain_finish_')) {
            if (interaction.user.id !== rain.hostId) {
                await interaction.reply({ content: '⚠️ Chỉ người thả Mưa Vàng mới có thể bấm Chia Ngay!', flags: 64 }).catch(() => {});
                return true;
            }
            await interaction.update(finalizeRain(rain)).catch(() => {});
            return true;
        }

        if (id.startsWith('soc_rain_grab_')) {
            if (interaction.user.id === rain.hostId) {
                await interaction.reply({ content: '🎁 Bạn là nhà tài trợ của cơn mưa vàng này!', flags: 64 }).catch(() => {});
                return true;
            }
            if (rain.grabbers.has(interaction.user.id)) {
                await interaction.reply({ content: '✅ Bạn đã ghi danh hứng lì xì rồi, chờ hết giờ để nhận Vàng nhé!', flags: 64 }).catch(() => {});
                return true;
            }
            if (rain.grabbers.size >= 15) {
                await interaction.reply({ content: '⚠️ Đã đủ tối đa 15 người hứng lì xì!', flags: 64 }).catch(() => {});
                return true;
            }

            rain.grabbers.set(interaction.user.id, {
                id: interaction.user.id,
                username: interaction.user.username
            });
            await interaction.update(renderRainPayload(rain, false)).catch(() => {});
            return true;
        }
    }

    if (id.startsWith('soc_vote_')) {
        const poll = activePolls.get(interaction.channelId);
        if (!poll) {
            await interaction.reply({ content: '⌛ Cuộc biểu quyết này đã kết thúc!', flags: 64 }).catch(() => {});
            return true;
        }

        const isYes = id.startsWith('soc_vote_yes_');
        if (isYes) {
            poll.no.delete(interaction.user.id);
            poll.yes.add(interaction.user.id);
        } else {
            poll.yes.delete(interaction.user.id);
            poll.no.add(interaction.user.id);
        }

        await interaction.update(renderPollPayload(poll, null)).catch(() => {});
        return true;
    }

    if (id.startsWith('soc_room_')) {
        const parts = id.split('_');
        const action = parts[2];
        const channelId = parts[3];
        const room = tempVoiceRooms.get(channelId);
        const channel = interaction.guild?.channels?.cache?.get(channelId);

        if (!room || !channel) {
            tempVoiceRooms.delete(channelId);
            await interaction.reply({ content: '⚠️ Phòng thoại này đã đóng!', flags: 64 }).catch(() => {});
            return true;
        }

        if (interaction.user.id !== room.ownerId) {
            await interaction.reply({ content: '⚠️ Chỉ chủ phòng mới có thể điều chỉnh phòng thoại này!', flags: 64 }).catch(() => {});
            return true;
        }

        if (action === 'lock') {
            room.isLocked = !room.isLocked;
            await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, {
                Connect: !room.isLocked
            }).catch(() => {});
            await interaction.update(renderTempRoomPanel(channelId, room.ownerId, room.isLocked, room.userLimit)).catch(() => {});
            return true;
        }

        if (action === 'limit') {
            const cycle = [0, 2, 5, 10];
            const nextIdx = (cycle.indexOf(room.userLimit) + 1) % cycle.length;
            room.userLimit = cycle[nextIdx];
            await channel.setUserLimit(room.userLimit).catch(() => {});
            await interaction.update(renderTempRoomPanel(channelId, room.ownerId, room.isLocked, room.userLimit)).catch(() => {});
            return true;
        }

        if (action === 'delete') {
            tempVoiceRooms.delete(channelId);
            await channel.delete('Chủ phòng giải tán phòng tạm').catch(() => {});
            await interaction.update({
                content: '🗑️ Đã giải tán phòng thoại riêng!',
                embeds: [],
                components: []
            }).catch(() => {});
            return true;
        }
    }

    return false;
}

module.exports = {
    rainCommandData,
    voteMusicCommandData,
    songInfoCommandData,
    tempRoomCommandData,
    prepareGoldRain,
    handleSocialMusicCommand,
    handleSocialMusicMessage,
    handleSocialMusicInteraction,
    handleTempVoiceStateUpdate
};