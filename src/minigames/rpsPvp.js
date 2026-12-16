const {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    UserSelectMenuBuilder
} = require('discord.js');
const { spendGold, rewardPlayer, getPlayerProfile } = require('./dbBridge');

const activeMatches = new Map();

const CHOICES = {
    bua: { label: '✊ Búa', beats: 'keo' },
    keo: { label: '✌️ Kéo', beats: 'bao' },
    bao: { label: '✋ Bao', beats: 'bua' }
};

function openPvpOpponentPicker(guildId, userId, username, betAmount = 200) {
    const cleanBet = Math.max(20, Math.min(50000, Math.floor(Number(betAmount) || 200)));
    const user = getPlayerProfile(guildId, userId, username);

    const embed = new EmbedBuilder()
        .setColor('#E040FB')
        .setTitle(`✂️ THÁCH ĐẤU OẲN TÙ TÌ PVP • Cược: ${cleanBet.toLocaleString()} Vàng`)
        .setDescription(
            `👤 Người thách đấu: <@${userId}> • Số dư: **${user.gold.toLocaleString()} Vàng**\n` +
            `🏆 Người thắng nhận trọn **${(cleanBet * 2).toLocaleString()} Vàng** & **+35 EXP**!\n\n` +
            `👇 Chọn đối thủ trong danh sách bên dưới (hoặc gõ \`/pvp @đối_thủ ${cleanBet}\`):`
        );

    const selectRow = new ActionRowBuilder().addComponents(
        new UserSelectMenuBuilder()
            .setCustomId(`mg_pvp_pick_${cleanBet}`)
            .setPlaceholder('Chọn người chơi muốn thách đấu...')
            .setMinValues(1)
            .setMaxValues(1)
    );

    const backRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`mg_hub_home_${cleanBet}`)
            .setLabel('🕹️ Menu Mini-Game')
            .setStyle(ButtonStyle.Secondary)
    );

    return { embeds: [embed], components: [selectRow, backRow] };
}

function renderChallengeInvite(match) {
    const embed = new EmbedBuilder()
        .setColor('#E040FB')
        .setTitle(`⚔️ LỜI THÁCH ĐẤU OẲN TÙ TÌ PVP • ${match.bet.toLocaleString()} Vàng`)
        .setDescription(
            `<@${match.p1.id}> đang thách đấu <@${match.p2.id}> một ván **Oẳn Tù Tì**!\n\n` +
            `• Tiền cược mỗi bên: **${match.bet.toLocaleString()} Vàng**\n` +
            `• Tổng giải thưởng: **${(match.bet * 2).toLocaleString()} Vàng**\n` +
            `⏳ <@${match.p2.id}> có **60 giây** để bấm **Chấp Nhận**!`
        );

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`mg_pvp_accept_${match.id}`)
            .setLabel(`⚔️ Chấp Nhận (${match.bet.toLocaleString()} Vàng)`)
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(`mg_pvp_decline_${match.id}`)
            .setLabel('🏳️ Từ Chối / Hủy Kèo')
            .setStyle(ButtonStyle.Danger)
    );

    return { embeds: [embed], components: [row] };
}

function renderChoiceBoard(match) {
    const p1Status = match.p1.choice ? '✅ Đã khóa lựa chọn' : '⏳ Đang suy nghĩ...';
    const p2Status = match.p2.choice ? '✅ Đã khóa lựa chọn' : '⏳ Đang suy nghĩ...';

    const embed = new EmbedBuilder()
        .setColor('#00E5FF')
        .setTitle(`✂️ OẲN TÙ TÌ PVP • Quỹ thưởng: ${(match.bet * 2).toLocaleString()} Vàng`)
        .setDescription(
            `Cả hai tuyển thủ hãy bí mật bấm chọn **Búa**, **Kéo** hoặc **Bao**!\n\n` +
            `• <@${match.p1.id}>: **${p1Status}**\n` +
            `• <@${match.p2.id}>: **${p2Status}**`
        );

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`mg_pvp_move_${match.id}_bua`)
            .setLabel('✊ Búa')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(`mg_pvp_move_${match.id}_keo`)
            .setLabel('✌️ Kéo')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(`mg_pvp_move_${match.id}_bao`)
            .setLabel('✋ Bao')
            .setStyle(ButtonStyle.Primary)
    );

    return { embeds: [embed], components: [row] };
}

function createPvpChallenge(guildId, challenger, opponent, betAmount = 50) {
    if (!opponent || opponent.bot) {
        return { error: '❌ Không thể thách đấu PvP với Bot!' };
    }
    if (challenger.id === opponent.id) {
        return { error: '❌ Bạn không thể tự thách đấu chính mình!' };
    }

    const cleanBet = Math.max(20, Math.min(50000, Math.floor(Number(betAmount) || 50)));
    const p2Profile = getPlayerProfile(guildId, opponent.id, opponent.username);
    if (p2Profile.gold < cleanBet) {
        return {
            error: `❌ Đối thủ **${opponent.username}** chỉ có **${p2Profile.gold.toLocaleString()} Vàng**, không đủ mức cược **${cleanBet.toLocaleString()} Vàng**!`
        };
    }

    const spend = spendGold(guildId, challenger.id, challenger.username, cleanBet);
    if (!spend.ok) {
        return {
            error: `❌ Bạn không đủ **${cleanBet.toLocaleString()} Vàng** để mở kèo PvP (Hiện có: **${spend.balance.toLocaleString()} Vàng**).`
        };
    }

    const matchId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const match = {
        id: matchId,
        guildId,
        bet: cleanBet,
        state: 'pending',
        p1: { id: challenger.id, username: challenger.username, choice: null },
        p2: { id: opponent.id, username: opponent.username, choice: null },
        timer: null
    };

    const payload = renderChallengeInvite(match);
    const commit = editFn => {
        match.timer = setTimeout(async () => {
            const m = activeMatches.get(matchId);
            if (!m) return;
            activeMatches.delete(matchId);

            rewardPlayer(m.guildId, m.p1.id, m.p1.username, { gold: m.bet, exp: 0 });
            if (m.state === 'playing') {
                rewardPlayer(m.guildId, m.p2.id, m.p2.username, { gold: m.bet, exp: 0 });
            }

            try {
                await editFn({
                    content: '⌛ Trận Oẳn Tù Tì PvP hết thời gian chờ nên đã hủy và hoàn lại Vàng!',
                    embeds: [],
                    components: []
                });
            } catch (_) {}
        }, 60000);

        activeMatches.set(matchId, match);
    };

    return { payload, commit };
}

async function handlePvpInteraction(interaction) {
    const id = interaction.customId || '';
    if (!id.startsWith('mg_pvp_')) return false;

    if (id.startsWith('mg_pvp_pick_') && interaction.isUserSelectMenu()) {
        const bet = Number(id.replace('mg_pvp_pick_', '')) || 200;
        const targetUser = interaction.users?.first();
        const res = createPvpChallenge(interaction.guildId, interaction.user, targetUser, bet);
        if (res.error) {
            await interaction.reply({ content: res.error, ephemeral: true }).catch(() => {});
        } else {
            const msg = await interaction.update({ ...res.payload, fetchReply: true }).catch(() => null);
            res.commit(data => (msg ? msg.edit(data) : interaction.editReply(data)));
        }
        return true;
    }

    if (id.startsWith('mg_pvp_accept_')) {
        const matchId = id.replace('mg_pvp_accept_', '');
        const match = activeMatches.get(matchId);
        if (!match || match.state !== 'pending') {
            await interaction.reply({ content: '⌛ Lời thách đấu này đã hết hạn!', ephemeral: true }).catch(() => {});
            return true;
        }
        if (interaction.user.id !== match.p2.id) {
            await interaction.reply({ content: '⚠️ Chỉ người được thách đấu mới có thể bấm Chấp Nhận!', ephemeral: true }).catch(() => {});
            return true;
        }

        const spend = spendGold(match.guildId, match.p2.id, match.p2.username, match.bet);
        if (!spend.ok) {
            await interaction.reply({
                content: `❌ Bạn cần **${match.bet.toLocaleString()} Vàng** để nhận kèo (Hiện có: **${spend.balance.toLocaleString()} Vàng**)!`,
                ephemeral: true
            }).catch(() => {});
            return true;
        }

        match.state = 'playing';
        await interaction.update(renderChoiceBoard(match)).catch(() => {});
        return true;
    }

    if (id.startsWith('mg_pvp_decline_')) {
        const matchId = id.replace('mg_pvp_decline_', '');
        const match = activeMatches.get(matchId);
        if (!match || match.state !== 'pending') {
            await interaction.reply({ content: '⌛ Lời thách đấu này đã hết hạn!', ephemeral: true }).catch(() => {});
            return true;
        }
        if (interaction.user.id !== match.p2.id && interaction.user.id !== match.p1.id) {
            await interaction.reply({ content: '⚠️ Bạn không ở trong kèo đấu này!', ephemeral: true }).catch(() => {});
            return true;
        }

        clearTimeout(match.timer);
        activeMatches.delete(matchId);
        rewardPlayer(match.guildId, match.p1.id, match.p1.username, { gold: match.bet, exp: 0 });

        await interaction.update({
            content: `🏳️ <@${interaction.user.id}> đã hủy kèo Oẳn Tù Tì. Hoàn lại **${match.bet.toLocaleString()} Vàng** cho <@${match.p1.id}>.`,
            embeds: [],
            components: []
        }).catch(() => {});
        return true;
    }

    if (id.startsWith('mg_pvp_move_')) {
        const parts = id.split('_');
        const matchId = parts[3];
        const move = parts[4];
        const match = activeMatches.get(matchId);

        if (!match || match.state !== 'playing') {
            await interaction.reply({ content: '⌛ Trận đấu này đã kết thúc!', ephemeral: true }).catch(() => {});
            return true;
        }

        const isP1 = interaction.user.id === match.p1.id;
        const isP2 = interaction.user.id === match.p2.id;
        if (!isP1 && !isP2) {
            await interaction.reply({ content: '⚠️ Bạn không phải tuyển thủ của trận này!', ephemeral: true }).catch(() => {});
            return true;
        }

        const player = isP1 ? match.p1 : match.p2;
        if (player.choice) {
            await interaction.reply({
                content: `✅ Bạn đã khóa **${CHOICES[player.choice].label}** rồi, hãy chờ đối thủ!`,
                ephemeral: true
            }).catch(() => {});
            return true;
        }

        player.choice = move;

        if (!match.p1.choice || !match.p2.choice) {
            await interaction.update(renderChoiceBoard(match)).catch(() => {});
            return true;
        }

        clearTimeout(match.timer);
        activeMatches.delete(matchId);

        const c1 = CHOICES[match.p1.choice];
        const c2 = CHOICES[match.p2.choice];
        const pot = match.bet * 2;

        let resultTitle = '';
        let resultDesc = '';
        let color = '#FFD54F';

        if (match.p1.choice === match.p2.choice) {
            rewardPlayer(match.guildId, match.p1.id, match.p1.username, { gold: match.bet, exp: 10 });
            rewardPlayer(match.guildId, match.p2.id, match.p2.username, { gold: match.bet, exp: 10 });
            color = '#40C4FF';
            resultTitle = '🤝 HÒA NHAU! HOÀN LẠI TIỀN CƯỢC';
            resultDesc =
                `• <@${match.p1.id}> ra **${c1.label}** vs <@${match.p2.id}> ra **${c2.label}**\n` +
                `• Hoàn lại **${match.bet.toLocaleString()} Vàng** & tặng **+10 EXP** cho cả hai!`;
        } else {
            const p1Wins = c1.beats === match.p2.choice;
            const winner = p1Wins ? match.p1 : match.p2;
            const loser = p1Wins ? match.p2 : match.p1;
            const { user } = rewardPlayer(match.guildId, winner.id, winner.username, { gold: pot, exp: 35 });
            rewardPlayer(match.guildId, loser.id, loser.username, { gold: 0, exp: 10 });

            color = '#00E676';
            resultTitle = `🏆 CHIẾN THẮNG: ${winner.username.toUpperCase()}!`;
            resultDesc =
                `• <@${match.p1.id}> ra **${c1.label}** vs <@${match.p2.id}> ra **${c2.label}**\n` +
                `🎉 <@${winner.id}> giành chiến thắng và ẵm trọn **+${pot.toLocaleString()} Vàng** & **+35 EXP**!\n` +
                `💰 Số dư mới của <@${winner.id}>: **${user.gold.toLocaleString()} Vàng**`;
        }

        const finalEmbed = new EmbedBuilder()
            .setColor(color)
            .setTitle(resultTitle)
            .setDescription(resultDesc);

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`mg_hub_pvp_${match.bet}`)
                .setLabel('⚔️ Thách đấu tiếp')
                .setStyle(ButtonStyle.Success),
            new ButtonBuilder()
                .setCustomId(`mg_hub_home_${match.bet}`)
                .setLabel('🕹️ Menu Mini-Game')
                .setStyle(ButtonStyle.Secondary)
        );

        await interaction.update({ embeds: [finalEmbed], components: [row] }).catch(() => {});
        return true;
    }

    return false;
}

module.exports = {
    openPvpOpponentPicker,
    createPvpChallenge,
    handlePvpInteraction
};