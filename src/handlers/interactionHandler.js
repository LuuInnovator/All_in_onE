const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const {
    playSong,
    enqueuePrebuiltSongs,
    getQueue,
    getElapsedSeconds,
    skipSong,
    seekSong,
    toggleAutoplay,
    shuffleQueue,
    cleanupQueue,
    processQueue,
    createMusicControlButtons,
    createNowPlayingEmbed,
    AUDIO_FILTERS
} = require('../musicManager');
const {
    isGuildApproved,
    approveGuild,
    revokeGuild,
    getApprovedGuilds,
    getUser,
    saveDB
} = require('../database');
const {
    claimDailyReward,
    buildProfileEmbed,
    buildMusicTiersEmbed,
    buildAchievementsEmbed,
    buildAchievementsButtons,
    claimAchievementReward,
    buildTitlesEmbed,
    buildTitlesButtons,
    equipTitle,
    buildUserGameRows,
    buildQuestsEmbed,
    buildQuestsButtons,
    claimQuestReward,
    buildBagEmbed,
    buildBagButtons,
    handleUseBagItem,
    handleHeal,
    buildShopEmbed,
    buildShopButtons,
    handleShopBuy,
    handleHunt,
    handleMine,
    handleFish,
    handleUpgrade,
    handleGacha,
    simulateRpgArena,
    transferGold,
    buildLeaderboardEmbed
} = require('../gameManager');
const {
    createBand,
    joinBand,
    donateBand,
    kickBandMember,
    leaveBand,
    buildBandEmbed,
    buildBandButtons,
    buildBandLeaderboardEmbed
} = require('../bandManager');
const { spawnBoss, attackBoss, clearBoss, buildBossEmbed, buildBossButton } = require('../bossManager');
const {
    fetchLyricsEmbed,
    buildQueueEmbed,
    buildPlaylistPayload,
    playTaiXiu,
    playBauCua,
    buildHelpEmbed
} = require('../utils/lyricsHelper');

const OWNER_ID = (process.env.OWNER_ID || '').trim();
const pvpGames = new Map();
const arenaChallenges = new Map();
const activeChallengers = new Set();
const EPH = MessageFlags.Ephemeral;

function isOwner(userId) {
    return Boolean(OWNER_ID) && userId === OWNER_ID;
}

function createArenaChallenge(guildId, challengerMember, opponentMember, bet) {
    if (opponentMember.user.bot || opponentMember.id === challengerMember.id) {
        return { content: '❌ Không thể khiêu chiến chính mình hoặc Bot!' };
    }
    if (isNaN(bet) || bet < 50) return { content: '❌ Tiền cược Đấu Trường tối thiểu là **50 🪙**!' };
    if (activeChallengers.has(challengerMember.id)) {
        return { content: '⏳ Bạn đang có một lời thách đấu chưa kết thúc, vui lòng chờ hết 60s!' };
    }

    const u1 = getUser(guildId, challengerMember.id, challengerMember.user.username);
    const u2 = getUser(guildId, opponentMember.id, opponentMember.user.username);
    if (u1.gold < bet) return { content: `❌ Bạn không đủ **${bet.toLocaleString()} 🪙** để mở kèo!` };
    if (u2.gold < bet) return { content: `❌ Đối thủ **${opponentMember.user.username}** không đủ **${bet.toLocaleString()} 🪙**!` };

    const duelId = `${Date.now()}_${challengerMember.id}`;
    activeChallengers.add(challengerMember.id);
    arenaChallenges.set(duelId, { guildId, p1: challengerMember.id, p2: opponentMember.id, bet });
    setTimeout(() => {
        if (arenaChallenges.delete(duelId)) {
            activeChallengers.delete(challengerMember.id);
        }
    }, 60000);

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`arena_accept:${duelId}`).setLabel('⚔️ Chấp Nhận Giao Đấu').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(`arena_decline:${duelId}`).setLabel('🏳️ Từ Chối').setStyle(ButtonStyle.Secondary)
    );

    const embed = new EmbedBuilder()
        .setColor('#FF5722')
        .setTitle('🏟️ THƯ KHIÊU CHIẾN ĐẤU TRƯỜNG NHẠC ĐẠO!')
        .setDescription(
            `<@${challengerMember.id}> gửi lời khiêu chiến RPG 1v1 tới <@${opponentMember.id}>!\n` +
            `💰 **Tiền cược:** **${bet.toLocaleString()} 🪙** mỗi người.\n\n` +
            `<@${opponentMember.id}> hãy bấm **⚔️ Chấp Nhận Giao Đấu** bên dưới trong vòng 60 giây!`
        );

    return { content: `<@${opponentMember.id}>`, embeds: [embed], components: [row] };
}

function createPvpChallenge(guildId, challenger, opponent, bet) {
    if (opponent.user.bot || opponent.id === challenger.id) {
        return { content: '❌ Bạn không thể thách đấu chính mình hoặc Bot!' };
    }
    if (isNaN(bet) || bet < 20) return { content: '❌ Mức cược PvP tối thiểu là **20 🪙**!' };
    if (activeChallengers.has(challenger.id)) {
        return { content: '⏳ Bạn đang có một lời thách đấu chưa kết thúc, vui lòng chờ hết 60s!' };
    }

    const u1 = getUser(guildId, challenger.id, challenger.user.username);
    const u2 = getUser(guildId, opponent.id, opponent.user.username);
    if (u1.gold < bet) return { content: `❌ Bạn không đủ **${bet.toLocaleString()} 🪙** để mở kèo!` };
    if (u2.gold < bet) return { content: `❌ Đối thủ **${opponent.user.username}** không đủ **${bet.toLocaleString()} 🪙** để theo kèo!` };

    const matchId = `${Date.now()}_${challenger.id}`;
    activeChallengers.add(challenger.id);
    pvpGames.set(matchId, {
        guildId,
        p1: challenger.id,
        p1Name: challenger.user.username,
        p2: opponent.id,
        p2Name: opponent.user.username,
        bet,
        moves: {}
    });
    setTimeout(() => {
        if (pvpGames.delete(matchId)) {
            activeChallengers.delete(challenger.id);
        }
    }, 60000);

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`pvp:${matchId}:keo`).setLabel('✌️ Kéo').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`pvp:${matchId}:bua`).setLabel('✊ Búa').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`pvp:${matchId}:bao`).setLabel('🖐️ Bao').setStyle(ButtonStyle.Primary)
    );

    const embed = new EmbedBuilder()
        .setColor('#E67E22')
        .setTitle('⚔️ THÁCH ĐẤU OẲN TÙ TÌ PVP!')
        .setDescription(
            `<@${challenger.id}> thách đấu <@${opponent.id}>!\n` +
            `💰 **Tiền cược:** **${bet.toLocaleString()} 🪙** mỗi người.\n\n` +
            `Cả 2 hãy bí mật bấm chọn **Kéo / Búa / Bao** bên dưới (Hết hạn sau 60 giây)!`
        );

    return { content: `<@${opponent.id}>`, embeds: [embed], components: [row] };
}

async function handleInteraction(interaction, client) {
    try {
        if (interaction.isButton() && interaction.customId.startsWith('dm_daily:')) {
            const [, guildId, ownerId] = interaction.customId.split(':');
            if (!isGuildApproved(guildId)) {
                return interaction.reply({ content: '⛔ Máy chủ này hiện không còn được cấp phép sử dụng bot.', flags: EPH });
            }
            if (interaction.user.id !== ownerId) {
                return interaction.reply({ content: '⚠️ Nút điểm danh này không dành cho bạn!', flags: EPH });
            }

            const res = claimDailyReward(guildId, interaction.user.id, interaction.user.username);
            if (res.error) return interaction.update({ content: res.error, embeds: [], components: [] });

            const disabledRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId('dm_daily_done')
                    .setLabel('✅ Đã Nhận Quà Điểm Danh')
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(true)
            );
            return interaction.update({ embeds: [res.embed], components: [disabledRow] });
        }

        if (!interaction.guild) return;

        if (interaction.isChatInputCommand() && interaction.commandName === 'duyetserver') {
            if (!isOwner(interaction.user.id)) {
                return interaction.reply({ content: '⛔ Chỉ chủ sở hữu bot (`OWNER_ID`) mới có quyền sử dụng lệnh này!', flags: EPH });
            }
            const action = interaction.options.getString('hanh_dong');
            const targetGuildId = (interaction.options.getString('server_id') || interaction.guild.id).trim();

            if (action === 'duyet') {
                approveGuild(targetGuildId);
                return interaction.reply({ content: `✅ Đã **CẤP PHÉP** cho bot hoạt động tại máy chủ ID: \`${targetGuildId}\`!`, flags: EPH });
            }
            if (action === 'huy') {
                revokeGuild(targetGuildId);
                cleanupQueue(targetGuildId);
                clearBoss(targetGuildId);
                return interaction.reply({ content: `⛔ Đã **THU HỒI QUYỀN** hoạt động của bot tại máy chủ ID: \`${targetGuildId}\`!`, flags: EPH });
            }
            if (action === 'danhsach') {
                const list = getApprovedGuilds();
                const formatted = list.length
                    ? list.map((id, i) => {
                        const g = client.guilds.cache.get(id);
                        return `${i + 1}. **${g ? g.name : 'Server ngoài cache'}** (\`${id}\`)`;
                    }).join('\n')
                    : '_Chưa có server nào được cấp phép._';
                return interaction.reply({ content: `📋 **Danh sách máy chủ được cấp phép (${list.length}):**\n${formatted}`, flags: EPH });
            }
            if (action === 'roi') {
                revokeGuild(interaction.guild.id);
                cleanupQueue(interaction.guild.id);
                clearBoss(interaction.guild.id);
                await interaction.reply({ content: '👋 Bot đang rời khỏi máy chủ này theo lệnh chủ sở hữu...', flags: EPH });
                return interaction.guild.leave();
            }
        }

        if (interaction.isChatInputCommand() && interaction.commandName === 'give') {
            if (!isOwner(interaction.user.id)) {
                return interaction.reply({ content: '⛔ Chỉ chủ sở hữu bot (`OWNER_ID`) mới có quyền dùng lệnh này!', flags: EPH });
            }
            const target = interaction.options.getUser('nguoi_nhan');
            const type = interaction.options.getString('loai');
            const amount = interaction.options.getInteger('so_luong');
            const u = getUser(interaction.guild.id, target.id, target.username);

            if (type === 'gold') u.gold += amount;
            else if (type === 'gem') u.gem += amount;
            else if (type === 'ticket') u.bag.ticket += amount;
            saveDB();

            const label = type === 'gold' ? '🪙 Vàng' : type === 'gem' ? '💎 Đá Quý' : '🎟️ Vé Quay';
            return interaction.reply({ content: `🎁 Đã trao tặng **+${amount.toLocaleString()} ${label}** cho <@${target.id}>!` });
        }

        if (!isGuildApproved(interaction.guild.id)) {
            if (interaction.isRepliable()) {
                return interaction.reply({
                    content: '🔒 **Bot chưa được chủ sở hữu cấp phép hoạt động tại máy chủ này.**\n*(Chủ bot dùng lệnh `/duyetserver` hoặc `!duyet` để mở khóa)*',
                    flags: EPH
                });
            }
            return;
        }

        if (interaction.isChatInputCommand()) {
            const { commandName } = interaction;

            if (commandName === 'play') {
                const voiceChannel = interaction.member.voice.channel;
                if (!voiceChannel) return interaction.reply({ content: '🔊 Bạn cần vào kênh thoại trước!', flags: EPH });
                const query = interaction.options.getString('bai_hat');
                await interaction.reply(`🔍 Đang tìm kiếm: **${query}**...`);
                await playSong(interaction.guild, interaction.channel, voiceChannel, query, interaction.member);
            } else if (commandName === 'autoplay') {
                const queue = getQueue(interaction.guild.id);
                if (!queue) return interaction.reply({ content: '❌ Hiện không có bài hát nào đang phát!', flags: EPH });
                if (!interaction.member.voice.channel || interaction.member.voice.channel.id !== queue.voiceChannel.id) {
                    return interaction.reply({ content: '🔊 Bạn phải ở cùng kênh thoại với bot!', flags: EPH });
                }
                const res = toggleAutoplay(interaction.guild.id);
                await interaction.reply(
                    res.autoplay
                        ? '📻 **Đã BẬT Autoplay!** Bot sẽ tự tìm và phát tiếp bài hát mới khi hết hàng đợi.'
                        : '⏹️ **Đã TẮT Autoplay!**'
                );
            } else if (commandName === 'filter') {
                const queue = getQueue(interaction.guild.id);
                if (!queue || !queue.songs.length) return interaction.reply({ content: '❌ Hiện không có bài hát nào đang phát!', flags: EPH });
                if (!interaction.member.voice.channel || interaction.member.voice.channel.id !== queue.voiceChannel.id) {
                    return interaction.reply({ content: '🔊 Bạn phải ở cùng kênh thoại với bot!', flags: EPH });
                }
                if (queue.isProcessing) return interaction.reply({ content: '⏳ Bot đang xử lý luồng nhạc, chờ chút nhé!', flags: EPH });
                const mode = interaction.options.getString('hieu_ung');
                const resumeAt = getElapsedSeconds(queue);
                queue.filter = AUDIO_FILTERS[mode] ? mode : 'off';
                await interaction.deferReply();
                await processQueue(interaction.guild.id, resumeAt);
                await interaction.editReply(`🎛️ Đã chuyển hiệu ứng EQ sang: **${AUDIO_FILTERS[queue.filter].label}**!`);
            } else if (commandName === 'shuffle') {
                const queue = getQueue(interaction.guild.id);
                if (!queue) return interaction.reply({ content: '❌ Hiện không có bài hát nào đang phát!', flags: EPH });
                if (!interaction.member.voice.channel || interaction.member.voice.channel.id !== queue.voiceChannel.id) {
                    return interaction.reply({ content: '🔊 Bạn phải ở cùng kênh thoại với bot!', flags: EPH });
                }
                const res = shuffleQueue(interaction.guild.id);
                if (res.error) return interaction.reply({ content: res.error, flags: EPH });
                await interaction.reply(`🔀 Đã xáo trộn ngẫu nhiên **${res.count} bài hát** trong hàng đợi!`);
            } else if (commandName === 'seek') {
                const queue = getQueue(interaction.guild.id);
                if (!queue) return interaction.reply({ content: '❌ Hiện không có bài hát nào đang phát!', flags: EPH });
                if (!interaction.member.voice.channel || interaction.member.voice.channel.id !== queue.voiceChannel.id) {
                    return interaction.reply({ content: '🔊 Bạn phải ở cùng kênh thoại với bot!', flags: EPH });
                }
                const targetSec = interaction.options.getInteger('giay');
                await interaction.deferReply({ flags: EPH });
                const res = await seekSong(interaction.guild.id, targetSec);
                if (res.error) return interaction.editReply({ content: res.error });
                await interaction.editReply({ content: `⏩ Đã tua bài hát tới mốc **${res.formatted}**!` });
            } else if (commandName === 'nowplaying') {
                const queue = getQueue(interaction.guild.id);
                if (!queue || !queue.songs.length) {
                    return interaction.reply({ content: '❌ Hiện không có bài hát nào đang phát!', flags: EPH });
                }
                await interaction.reply({
                    embeds: [createNowPlayingEmbed(queue.songs[0], queue)],
                    components: createMusicControlButtons(queue)
                });
            } else if (commandName === 'lyrics') {
                const queue = getQueue(interaction.guild.id);
                const query = interaction.options.getString('ten_bai') || queue?.songs?.[0]?.title || '';
                await interaction.deferReply();
                const embed = await fetchLyricsEmbed(query);
                await interaction.editReply({ embeds: [embed] });
            } else if (commandName === 'volume') {
                const queue = getQueue(interaction.guild.id);
                if (!queue) return interaction.reply({ content: '❌ Hiện không có bài hát nào đang phát!', flags: EPH });
                if (!interaction.member.voice.channel || interaction.member.voice.channel.id !== queue.voiceChannel.id) {
                    return interaction.reply({ content: '🔊 Bạn phải ở cùng kênh thoại với bot!', flags: EPH });
                }
                const pct = interaction.options.getInteger('muc');
                queue.volume = Number((pct / 100).toFixed(2));
                if (queue.currentResource?.volume) queue.currentResource.volume.setVolume(queue.volume);
                await interaction.reply(`🔊 Đã chỉnh âm lượng thành **${pct}%**!`);
            } else if (commandName === 'loop') {
                const queue = getQueue(interaction.guild.id);
                if (!queue) return interaction.reply({ content: '❌ Hiện không có bài hát nào đang phát!', flags: EPH });
                if (!interaction.member.voice.channel || interaction.member.voice.channel.id !== queue.voiceChannel.id) {
                    return interaction.reply({ content: '🔊 Bạn phải ở cùng kênh thoại với bot!', flags: EPH });
                }
                queue.loop = interaction.options.getString('che_do');
                const labelMap = { off: 'Tắt lặp', song: 'Lặp 1 bài hiện tại', queue: 'Lặp toàn bộ hàng đợi' };
                await interaction.reply(`🔁 Đã chuyển chế độ lặp sang: **${labelMap[queue.loop]}**!`);
            } else if (commandName === 'skip') {
                const queue = getQueue(interaction.guild.id);
                if (!queue) return interaction.reply({ content: '❌ Hiện không có bài hát nào đang phát!', flags: EPH });
                if (!interaction.member.voice.channel || interaction.member.voice.channel.id !== queue.voiceChannel.id) {
                    return interaction.reply({ content: '🔊 Bạn phải ở cùng kênh thoại với bot!', flags: EPH });
                }
                const res = skipSong(interaction.guild.id);
                if (res.error) return interaction.reply({ content: res.error, flags: EPH });
                await interaction.reply('⏭️ Đã bỏ qua bài hát hiện tại!');
            } else if (commandName === 'stop') {
                const queue = getQueue(interaction.guild.id);
                if (!queue) return interaction.reply({ content: '❌ Bot hiện không phát nhạc!', flags: EPH });
                if (!interaction.member.voice.channel || interaction.member.voice.channel.id !== queue.voiceChannel.id) {
                    return interaction.reply({ content: '🔊 Bạn phải ở cùng kênh thoại với bot!', flags: EPH });
                }
                cleanupQueue(interaction.guild.id);
                await interaction.reply('⏹️ Đã dừng nhạc và rời khỏi kênh thoại!');
            } else if (commandName === 'queue') {
                const queue = getQueue(interaction.guild.id);
                if (!queue || !queue.songs.length) {
                    return interaction.reply({ content: '📜 Hàng đợi hiện đang trống!', flags: EPH });
                }
                await interaction.reply({ embeds: [buildQueueEmbed(queue)] });
            } else if (commandName === 'xoa') {
                const queue = getQueue(interaction.guild.id);
                const idx = interaction.options.getInteger('vi_tri');
                if (!queue || idx < 1 || idx >= queue.songs.length) {
                    return interaction.reply({ content: '⚠️ Không tìm thấy bài hát ở vị trí này trong danh sách chờ!', flags: EPH });
                }
                const [removed] = queue.songs.splice(idx, 1);
                await interaction.reply(`🗑️ Đã xóa **${removed.title}** khỏi hàng đợi!`);
            } else if (commandName === 'playlist') {
                await interaction.reply(buildPlaylistPayload(interaction.guild.id, interaction.member));
            } else if (commandName === 'rpg') {
                await interaction.reply({
                    embeds: [buildProfileEmbed(interaction.guild.id, interaction.member)],
                    components: buildUserGameRows(interaction.member.id)
                });
            } else if (commandName === 'danhhieu') {
                await interaction.reply({
                    embeds: [buildTitlesEmbed(interaction.guild.id, interaction.member)],
                    components: buildTitlesButtons(interaction.guild.id, interaction.member)
                });
            } else if (commandName === 'nhiemvu') {
                await interaction.reply({
                    embeds: [buildQuestsEmbed(interaction.guild.id, interaction.member)],
                    components: buildQuestsButtons(interaction.guild.id, interaction.member)
                });
            } else if (commandName === 'thanhtuu') {
                await interaction.reply({
                    embeds: [buildAchievementsEmbed(interaction.guild.id, interaction.member)],
                    components: buildAchievementsButtons(interaction.guild.id, interaction.member)
                });
            } else if (commandName === 'tui') {
                await interaction.reply({
                    embeds: [buildBagEmbed(interaction.guild.id, interaction.member)],
                    components: buildBagButtons(interaction.guild.id, interaction.member)
                });
            } else if (commandName === 'nhacdao') {
                await interaction.reply({
                    embeds: [buildMusicTiersEmbed(interaction.guild.id, interaction.member)]
                });
            } else if (commandName === 'nhacnho') {
                const u = getUser(interaction.guild.id, interaction.member.id, interaction.member.user.username);
                u.dmRemind = !u.dmRemind;
                saveDB();
                await interaction.reply({
                    content: u.dmRemind
                        ? '🔔 **Đã BẬT** tự động nhắn tin riêng (DM) nhắc nhở điểm danh & thông báo phần quà hằng ngày!'
                        : '🔕 **Đã TẮT** thông báo nhắc nhở điểm danh qua tin nhắn riêng.',
                    flags: EPH
                });
            } else if (commandName === 'bang') {
                const action = interaction.options.getString('hanh_dong') || 'xem';
                const param = interaction.options.getString('tham_so') || '';
                const targetUser = interaction.options.getUser('thanh_vien');

                if (action === 'tao') {
                    const res = createBand(interaction.guild.id, interaction.member, param);
                    if (res.error) return interaction.reply({ content: res.error, flags: EPH });
                    return interaction.reply({
                        content: `🎉 Chúc mừng! Bạn đã thành lập Ban Nhạc **${res.band.name}**!`,
                        embeds: [buildBandEmbed(interaction.guild.id, interaction.member)],
                        components: buildBandButtons(interaction.guild.id, interaction.member)
                    });
                }
                if (action === 'vao') {
                    const res = joinBand(interaction.guild.id, interaction.member, param);
                    if (res.error) return interaction.reply({ content: res.error, flags: EPH });
                    return interaction.reply({
                        content: `✅ Bạn đã gia nhập Ban Nhạc **${res.band.name}**!`,
                        embeds: [buildBandEmbed(interaction.guild.id, interaction.member)],
                        components: buildBandButtons(interaction.guild.id, interaction.member)
                    });
                }
                if (action === 'conghien') {
                    const amount = parseInt(param, 10);
                    const res = donateBand(interaction.guild.id, interaction.member, amount);
                    if (res.error) return interaction.reply({ content: res.error, flags: EPH });
                    return interaction.reply({
                        content: `💎 <@${interaction.member.id}> đã cống hiến **${amount.toLocaleString()} 🪙** giúp Ban Nhạc **${res.band.name}** tăng thêm **+${res.gainedMinutes} phút cộng hưởng** (Hiện đạt **Lv.${res.bonus.bandLevel}**)!`,
                        embeds: [buildBandEmbed(interaction.guild.id, interaction.member)],
                        components: buildBandButtons(interaction.guild.id, interaction.member)
                    });
                }
                if (action === 'kick') {
                    if (!targetUser) return interaction.reply({ content: '⚠️ Hãy chọn thành viên muốn mời rời bang ở mục `thanh_vien`!', flags: EPH });
                    const res = kickBandMember(interaction.guild.id, interaction.member, targetUser.id);
                    if (res.error) return interaction.reply({ content: res.error, flags: EPH });
                    return interaction.reply({
                        content: `👢 Trưởng bang đã mời <@${res.kickedUserId}> rời khỏi Ban Nhạc **${res.band.name}**.`,
                        embeds: [buildBandEmbed(interaction.guild.id, interaction.member)],
                        components: buildBandButtons(interaction.guild.id, interaction.member)
                    });
                }
                if (action === 'roi') {
                    const res = leaveBand(interaction.guild.id, interaction.member);
                    if (res.error) return interaction.reply({ content: res.error, flags: EPH });
                    return interaction.reply({ content: res.message });
                }

                await interaction.reply({
                    embeds: [buildBandEmbed(interaction.guild.id, interaction.member)],
                    components: buildBandButtons(interaction.guild.id, interaction.member)
                });
            } else if (commandName === 'dautruong') {
                const opponent = interaction.options.getMember('doi_thu');
                const bet = interaction.options.getInteger('tien_cuoc');
                if (!opponent) return interaction.reply({ content: '❌ Không tìm thấy đối thủ trong server!', flags: EPH });
                await interaction.reply(createArenaChallenge(interaction.guild.id, interaction.member, opponent, bet));
            } else if (commandName === 'chuyenvang') {
                const receiver = interaction.options.getMember('nguoi_nhan');
                const amount = interaction.options.getInteger('so_vang');
                if (!receiver) return interaction.reply({ content: '❌ Không tìm thấy người nhận trong server!', flags: EPH });
                const res = transferGold(interaction.guild.id, interaction.member, receiver, amount);
                if (res.error) return interaction.reply({ content: res.error, flags: EPH });
                await interaction.reply({ embeds: [res.embed] });
            } else if (commandName === 'boss') {
                const boss = spawnBoss(interaction.guild.id);
                await interaction.reply({
                    embeds: [buildBossEmbed(boss)],
                    components: [buildBossButton(false)]
                });
            } else if (commandName === 'taixiu') {
                const choice = interaction.options.getString('cua');
                const bet = interaction.options.getInteger('tien_cuoc');
                await interaction.reply(playTaiXiu(interaction.guild.id, interaction.member, choice, bet));
            } else if (commandName === 'baucua') {
                const pick = interaction.options.getString('linh_vat');
                const bet = interaction.options.getInteger('tien_cuoc');
                await interaction.reply(playBauCua(interaction.guild.id, interaction.member, pick, bet));
            } else if (commandName === 'pvp') {
                const opponent = interaction.options.getMember('doi_thu');
                const bet = interaction.options.getInteger('tien_cuoc');
                if (!opponent) return interaction.reply({ content: '❌ Không tìm thấy đối thủ trong server!', flags: EPH });
                await interaction.reply(createPvpChallenge(interaction.guild.id, interaction.member, opponent, bet));
            } else if (commandName === 'top') {
                const sortBy = interaction.options.getString('loai') || 'level';
                await interaction.reply({ embeds: [buildLeaderboardEmbed(interaction.guild, sortBy)] });
            } else if (commandName === 'help') {
                await interaction.reply({ embeds: [buildHelpEmbed()] });
            }
        }

        if (interaction.isButton()) {
            const id = interaction.customId;

            if (id.startsWith('music_')) {
                const queue = getQueue(interaction.guild.id);
                if (!queue || !queue.songs.length) {
                    return interaction.reply({ content: '❌ Hiện không có bài hát nào đang phát!', flags: EPH });
                }
                queue.controlMessage = interaction.message;

                if (id === 'music_save_pl') {
                    const currentSong = queue.songs[0];
                    const u = getUser(interaction.guild.id, interaction.user.id, interaction.user.username);
                    if (u.playlist.length >= 20) {
                        return interaction.reply({ content: '⚠️ Playlist của bạn đã đầy (tối đa 20 bài)!', flags: EPH });
                    }
                    if (u.playlist.some(s => s.url === currentSong.url)) {
                        return interaction.reply({ content: '✅ Bài hát này đã có sẵn trong Playlist của bạn!', flags: EPH });
                    }
                    u.playlist.push({
                        title: currentSong.title,
                        url: currentSong.url,
                        durationSeconds: currentSong.durationSeconds || 0,
                        duration: currentSong.duration,
                        thumbnail: currentSong.thumbnail || ''
                    });
                    saveDB();
                    return interaction.reply({ content: `❤️ Đã lưu **${currentSong.title}** vào Playlist cá nhân của bạn!`, flags: EPH });
                }

                if (id === 'music_refresh') {
                    return interaction.update({
                        embeds: [createNowPlayingEmbed(queue.songs[0], queue)],
                        components: createMusicControlButtons(queue)
                    });
                }

                if (!interaction.member.voice.channel || interaction.member.voice.channel.id !== queue.voiceChannel.id) {
                    return interaction.reply({ content: '🔊 Bạn phải ở cùng kênh thoại với bot mới dùng được nút này!', flags: EPH });
                }

                if (id === 'music_pause_resume') {
                    if (queue.isPaused) {
                        queue.player.unpause();
                        queue.isPaused = false;
                        if (queue.pausedAt) {
                            queue.pausedDuration += Date.now() - queue.pausedAt;
                            queue.pausedAt = 0;
                        }
                    } else {
                        queue.player.pause();
                        queue.isPaused = true;
                        queue.pausedAt = Date.now();
                    }
                    await interaction.update({
                        embeds: [createNowPlayingEmbed(queue.songs[0], queue)],
                        components: createMusicControlButtons(queue)
                    });
                } else if (id === 'music_skip') {
                    const res = skipSong(interaction.guild.id);
                    if (res.error) return interaction.reply({ content: res.error, flags: EPH });
                    await interaction.reply({ content: '⏭️ Đã bỏ qua bài hát hiện tại!', flags: EPH });
                } else if (id === 'music_loop') {
                    queue.loop = queue.loop === 'off' ? 'song' : queue.loop === 'song' ? 'queue' : 'off';
                    await interaction.update({
                        embeds: [createNowPlayingEmbed(queue.songs[0], queue)],
                        components: createMusicControlButtons(queue)
                    });
                } else if (id === 'music_shuffle') {
                    const res = shuffleQueue(interaction.guild.id);
                    if (res.error) return interaction.reply({ content: res.error, flags: EPH });
                    await interaction.reply({ content: `🔀 Đã xáo trộn ngẫu nhiên **${res.count} bài chờ**!`, flags: EPH });
                } else if (id === 'music_vol_down' || id === 'music_vol_up') {
                    const delta = id === 'music_vol_up' ? 0.2 : -0.2;
                    queue.volume = Math.max(0.2, Math.min(2.0, Number((queue.volume + delta).toFixed(1))));
                    if (queue.currentResource?.volume) {
                        queue.currentResource.volume.setVolume(queue.volume);
                    }
                    await interaction.update({
                        embeds: [createNowPlayingEmbed(queue.songs[0], queue)],
                        components: createMusicControlButtons(queue)
                    });
                } else if (id === 'music_filter') {
                    if (queue.isProcessing || Date.now() < (queue.filterLockUntil || 0)) {
                        return interaction.reply({ content: '⏳ Đang chuyển hiệu ứng âm thanh, chờ 1 giây nhé!', flags: EPH });
                    }
                    queue.filterLockUntil = Date.now() + 1500;
                    const resumeAt = getElapsedSeconds(queue);
                    const keys = Object.keys(AUDIO_FILTERS);
                    const nextIdx = (keys.indexOf(queue.filter) + 1) % keys.length;
                    queue.filter = keys[nextIdx];
                    await interaction.deferUpdate();
                    await processQueue(interaction.guild.id, resumeAt);
                } else if (id === 'music_stop') {
                    cleanupQueue(interaction.guild.id);
                    await interaction.update({ content: '⏹️ Đã dừng nhạc và ngắt kết nối!', embeds: [], components: [] });
                }
            }

            if (id.startsWith('pl_')) {
                const [action, ownerId] = id.split(':');
                if (ownerId && interaction.user.id !== ownerId) {
                    return interaction.reply({ content: '⚠️ Đây là Playlist của người khác!', flags: EPH });
                }
                const u = getUser(interaction.guild.id, interaction.user.id, interaction.user.username);
                if (action === 'pl_play_all') {
                    const voiceChannel = interaction.member.voice.channel;
                    if (!voiceChannel) return interaction.reply({ content: '🔊 Bạn cần vào kênh thoại trước!', flags: EPH });
                    if (!u.playlist.length) return interaction.reply({ content: '⚠️ Playlist trống!', flags: EPH });
                    await interaction.reply(`▶️ Đang nạp **${u.playlist.length} bài hát** từ Playlist cá nhân...`);
                    await enqueuePrebuiltSongs(interaction.guild, interaction.channel, voiceChannel, u.playlist, interaction.member);
                } else if (action === 'pl_clear') {
                    u.playlist = [];
                    saveDB();
                    await interaction.update(buildPlaylistPayload(interaction.guild.id, interaction.member));
                }
            }

            if (id.startsWith('band_')) {
                const [action, ownerId] = id.split(':');
                if (ownerId && interaction.user.id !== ownerId) {
                    return interaction.reply({ content: '⚠️ Hãy gõ `/bang` hoặc `!bang` để mở bảng Ban Nhạc của bạn!', flags: EPH });
                }
                if (action === 'band_leave') {
                    const res = leaveBand(interaction.guild.id, interaction.member);
                    if (res.error) return interaction.reply({ content: res.error, flags: EPH });
                    await interaction.update({
                        content: res.message,
                        embeds: [buildBandEmbed(interaction.guild.id, interaction.member)],
                        components: buildBandButtons(interaction.guild.id, interaction.member)
                    });
                } else if (action === 'band_top') {
                    await interaction.reply({ embeds: [buildBandLeaderboardEmbed(interaction.guild)], flags: EPH });
                }
            }

            if (id === 'boss_attack') {
                const res = attackBoss(interaction.guild.id, interaction.member);
                if (res.error) return interaction.reply({ content: res.error, flags: EPH });

                if (res.winEmbed) {
                    await interaction.update({
                        content: res.logMsg,
                        embeds: [buildBossEmbed(res.boss), res.winEmbed],
                        components: [buildBossButton(true)]
                    });
                } else {
                    await interaction.update({
                        content: res.logMsg,
                        embeds: [buildBossEmbed(res.boss)],
                        components: [buildBossButton(false)]
                    });
                }
            }

            if (id.startsWith('arena_')) {
                const [action, duelId] = id.split(':');
                const duel = arenaChallenges.get(duelId);
                if (!duel) return interaction.reply({ content: '⌛ Lời khiêu chiến Đấu Trường đã hết hạn!', flags: EPH });
                if (interaction.user.id !== duel.p2) {
                    return interaction.reply({ content: '⚠️ Chỉ người bị khiêu chiến mới có thể bấm nút này!', flags: EPH });
                }

                arenaChallenges.delete(duelId);
                activeChallengers.delete(duel.p1);
                if (action === 'arena_decline') {
                    return interaction.update({
                        content: `🏳️ <@${duel.p2}> đã từ chối lời khiêu chiến Đấu Trường của <@${duel.p1}>.`,
                        embeds: [],
                        components: []
                    });
                }

                const m1 = await interaction.guild.members.fetch(duel.p1).catch(() => null);
                const m2 = interaction.member;
                if (!m1) return interaction.update({ content: '❌ Không tìm thấy người khiêu chiến trong máy chủ!', embeds: [], components: [] });

                const res = simulateRpgArena(interaction.guild.id, m1, m2, duel.bet);
                if (res.error) return interaction.update({ content: res.error, embeds: [], components: [] });
                await interaction.update({ content: null, embeds: [res.embed], components: [] });
            }

            if (id.startsWith('pvp:')) {
                const [, matchId, move] = id.split(':');
                const match = pvpGames.get(matchId);
                if (!match) return interaction.reply({ content: '⌛ Trận đấu đã kết thúc hoặc hết hạn!', flags: EPH });

                const uid = interaction.user.id;
                if (uid !== match.p1 && uid !== match.p2) {
                    return interaction.reply({ content: '⚠️ Bạn không phải người tham gia trận đấu này!', flags: EPH });
                }
                if (match.moves[uid]) {
                    return interaction.reply({ content: '✅ Bạn đã chọn nước đi rồi, đang chờ đối thủ!', flags: EPH });
                }

                match.moves[uid] = move;

                if (!match.moves[match.p1] || !match.moves[match.p2]) {
                    return interaction.reply({ content: '🔒 Bạn đã khóa lựa chọn! Đang chờ đối thủ chọn...', flags: EPH });
                }

                pvpGames.delete(matchId);
                activeChallengers.delete(match.p1);

                const u1 = getUser(match.guildId, match.p1, match.p1Name);
                const u2 = getUser(match.guildId, match.p2, match.p2Name);

                if (u1.gold < match.bet || u2.gold < match.bet) {
                    return interaction.update({
                        content: '⚠️ Trận đấu bị hủy vì một trong hai người chơi không còn đủ số vàng cược!',
                        embeds: [],
                        components: []
                    });
                }

                const m1 = match.moves[match.p1];
                const m2 = match.moves[match.p2];
                const labels = { keo: '✌️ Kéo', bua: '✊ Búa', bao: '🖐️ Bao' };

                let resultText = '';
                if (m1 === m2) {
                    resultText = '🤝 **HÒA NHAU!** Hoàn lại tiền cược cho cả hai bên.';
                } else if (
                    (m1 === 'keo' && m2 === 'bao') ||
                    (m1 === 'bua' && m2 === 'keo') ||
                    (m1 === 'bao' && m2 === 'bua')
                ) {
                    u1.gold += match.bet;
                    u2.gold = Math.max(0, u2.gold - match.bet);
                    resultText = `🏆 **<@${match.p1}> CHIẾN THẮNG** và giành được **+${match.bet.toLocaleString()} 🪙**!`;
                } else {
                    u2.gold += match.bet;
                    u1.gold = Math.max(0, u1.gold - match.bet);
                    resultText = `🏆 **<@${match.p2}> CHIẾN THẮNG** và giành được **+${match.bet.toLocaleString()} 🪙**!`;
                }
                saveDB();

                const resEmbed = new EmbedBuilder()
                    .setColor('#2ECC71')
                    .setTitle('⚔️ KẾT QUẢ OẲN TÙ TÌ PVP')
                    .setDescription(
                        `• <@${match.p1}> ra: **${labels[m1]}**\n` +
                        `• <@${match.p2}> ra: **${labels[m2]}**\n\n${resultText}`
                    );

                await interaction.update({ embeds: [resEmbed], components: [] });
            }

            if (id.startsWith('title_equip:')) {
                const [, titleKey, ownerId] = id.split(':');
                if (ownerId && interaction.user.id !== ownerId) {
                    return interaction.reply({ content: '⚠️ Đây là bảng Danh Hiệu của người khác!', flags: EPH });
                }
                const res = equipTitle(interaction.guild.id, interaction.member, titleKey);
                if (res.error) return interaction.reply({ content: res.error, flags: EPH });
                const notice = new EmbedBuilder().setColor('#2ECC71').setDescription(res.message);
                await interaction.update({
                    embeds: [buildTitlesEmbed(interaction.guild.id, interaction.member), notice],
                    components: buildTitlesButtons(interaction.guild.id, interaction.member)
                });
            }

            if (id.startsWith('ach_claim:')) {
                const [, achKey, ownerId] = id.split(':');
                if (ownerId && interaction.user.id !== ownerId) {
                    return interaction.reply({ content: '⚠️ Đây là bảng Thành Tựu của người khác!', flags: EPH });
                }
                const res = claimAchievementReward(interaction.guild.id, interaction.member, achKey);
                if (res.error) return interaction.reply({ content: res.error, flags: EPH });
                const notice = new EmbedBuilder().setColor('#2ECC71').setDescription(res.message);
                await interaction.update({
                    embeds: [buildAchievementsEmbed(interaction.guild.id, interaction.member), notice],
                    components: buildAchievementsButtons(interaction.guild.id, interaction.member)
                });
            }

            if (id.startsWith('game_') || id.startsWith('shop_') || id.startsWith('bag_') || id.startsWith('quest_')) {
                const [action, ownerId] = id.split(':');
                if (ownerId && interaction.user.id !== ownerId) {
                    return interaction.reply({
                        content: '⚠️ Đây là bảng điều khiển của người khác! Hãy gõ `/rpg` hoặc `!rpg` để mở bảng của riêng bạn.',
                        flags: EPH
                    });
                }

                const guildId = interaction.guild.id;
                const member = interaction.member;
                const rows = buildUserGameRows(member.id);

                if (action === 'game_hunt') {
                    const res = handleHunt(guildId, member);
                    if (res.content) return interaction.reply({ content: res.content, flags: EPH });
                    await interaction.update({ embeds: [buildProfileEmbed(guildId, member), res.embed], components: rows });
                } else if (action === 'game_mine') {
                    const res = handleMine(guildId, member);
                    if (res.content) return interaction.reply({ content: res.content, flags: EPH });
                    await interaction.update({ embeds: [buildProfileEmbed(guildId, member), res.embed], components: rows });
                } else if (action === 'game_fish') {
                    const res = handleFish(guildId, member);
                    if (res.content) return interaction.reply({ content: res.content, flags: EPH });
                    await interaction.update({ embeds: [buildProfileEmbed(guildId, member), res.embed], components: rows });
                } else if (action === 'game_heal') {
                    const res = handleHeal(guildId, member);
                    if (res.content) return interaction.reply({ content: res.content, flags: EPH });
                    await interaction.update({ embeds: [buildProfileEmbed(guildId, member), res.embed], components: rows });
                } else if (action === 'game_daily') {
                    const res = claimDailyReward(guildId, member.id, member.user.username);
                    if (res.error) return interaction.reply({ content: res.error, flags: EPH });
                    await interaction.update({ embeds: [buildProfileEmbed(guildId, member), res.embed], components: rows });
                } else if (action === 'game_upgrade_wp' || action === 'game_upgrade_ar') {
                    const res = handleUpgrade(guildId, member, action === 'game_upgrade_wp' ? 'wp' : 'ar');
                    if (res.content) return interaction.reply({ content: res.content, flags: EPH });
                    await interaction.update({ embeds: [buildProfileEmbed(guildId, member), res.embed], components: rows });
                } else if (action === 'game_gacha') {
                    const res = handleGacha(guildId, member);
                    if (res.content) return interaction.reply({ content: res.content, flags: EPH });
                    await interaction.update({ embeds: [buildProfileEmbed(guildId, member), res.embed], components: rows });
                } else if (action === 'game_quests') {
                    await interaction.update({
                        embeds: [buildQuestsEmbed(guildId, member)],
                        components: buildQuestsButtons(guildId, member)
                    });
                } else if (action === 'game_achievements') {
                    await interaction.update({
                        embeds: [buildAchievementsEmbed(guildId, member)],
                        components: buildAchievementsButtons(guildId, member)
                    });
                } else if (action === 'game_titles') {
                    await interaction.update({
                        embeds: [buildTitlesEmbed(guildId, member)],
                        components: buildTitlesButtons(guildId, member)
                    });
                } else if (action.startsWith('quest_claim_')) {
                    const questKey = action.replace('quest_claim_', '');
                    const res = claimQuestReward(guildId, member, questKey);
                    if (res.error) return interaction.reply({ content: res.error, flags: EPH });
                    const notice = new EmbedBuilder().setColor('#2ECC71').setDescription(res.message);
                    await interaction.update({
                        embeds: [buildQuestsEmbed(guildId, member), notice],
                        components: buildQuestsButtons(guildId, member)
                    });
                } else if (action === 'game_tiers') {
                    await interaction.reply({ embeds: [buildMusicTiersEmbed(guildId, member)], flags: EPH });
                } else if (action === 'game_bag') {
                    await interaction.update({
                        embeds: [buildBagEmbed(guildId, member)],
                        components: buildBagButtons(guildId, member)
                    });
                } else if (action.startsWith('bag_use_')) {
                    const itemType = action.replace('bag_use_', '');
                    const res = handleUseBagItem(guildId, member, itemType);
                    if (res.error) return interaction.reply({ content: res.error, flags: EPH });
                    const notice = new EmbedBuilder().setColor('#2ECC71').setDescription(res.message);
                    await interaction.update({
                        embeds: [buildBagEmbed(guildId, member), notice],
                        components: buildBagButtons(guildId, member)
                    });
                } else if (action === 'game_shop') {
                    await interaction.update({
                        embeds: [buildShopEmbed(guildId, member)],
                        components: buildShopButtons(member.id)
                    });
                } else if (action === 'game_back') {
                    await interaction.update({
                        embeds: [buildProfileEmbed(guildId, member)],
                        components: rows
                    });
                } else if (action.startsWith('shop_buy_')) {
                    const res = handleShopBuy(guildId, member, action);
                    if (res.error) return interaction.reply({ content: res.error, flags: EPH });
                    const notice = new EmbedBuilder().setColor('#2ECC71').setDescription(res.message);
                    await interaction.update({
                        embeds: [buildShopEmbed(guildId, member), notice],
                        components: buildShopButtons(member.id)
                    });
                }
            }
        }
    } catch (err) {
        console.error('Lỗi xử lý interaction:', err.message);
        if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
            await interaction.reply({ content: '⚠️ Có lỗi tạm thời khi xử lý thao tác, vui lòng thử lại!', flags: EPH }).catch(() => {});
        }
    }
}

module.exports = {
    handleInteraction,
    createArenaChallenge,
    createPvpChallenge,
    isOwner
};