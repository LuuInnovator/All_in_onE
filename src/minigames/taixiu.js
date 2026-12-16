const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { spendGold, rewardPlayer, getPlayerProfile } = require('./dbBridge');

const DICE_ICONS = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

function openTaiXiuBoard(guildId, userId, username, betAmount = 200) {
    const cleanBet = Math.max(10, Math.min(50000, Math.floor(Number(betAmount) || 200)));
    const user = getPlayerProfile(guildId, userId, username);

    const embed = new EmbedBuilder()
        .setColor('#FF9100')
        .setTitle(`🎲 TÀI XỈU HOÀNG GIA • Mức cược: ${cleanBet.toLocaleString()} Vàng`)
        .setDescription(
            `👤 Người chơi: <@${userId}> • Số dư: **${user.gold.toLocaleString()} Vàng**\n\n` +
            `• **🔴 Cửa TÀI (11 – 18 điểm):** Thắng ăn **x2.0**\n` +
            `• **🔵 Cửa XỈU (3 – 10 điểm):** Thắng ăn **x2.0**\n` +
            `• Ra **Tam Hoa** (3 xúc xắc giống nhau) trúng cửa được thưởng thêm **+20 EXP**!\n\n` +
            `👇 Bấm chọn cửa đặt cược bên dưới:`
        );

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`mg_tx_bet_tai_${cleanBet}`)
            .setLabel(`🔴 Đặt TÀI (${cleanBet.toLocaleString()})`)
            .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
            .setCustomId(`mg_tx_bet_xiu_${cleanBet}`)
            .setLabel(`🔵 Đặt XỈU (${cleanBet.toLocaleString()})`)
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(`mg_hub_home_${cleanBet}`)
            .setLabel('🕹️ Menu Mini-Game')
            .setStyle(ButtonStyle.Secondary)
    );

    return { embeds: [embed], components: [row] };
}

function playTaiXiuRound(guildId, userId, username, sideInput, betAmount = 100) {
    const side = String(sideInput || '').toLowerCase();
    if (side !== 'tai' && side !== 'xiu') {
        return { error: '⚠️ Vui lòng chọn cửa **tai** (11-18) hoặc **xiu** (3-10)!' };
    }

    const cleanBet = Math.max(10, Math.min(50000, Math.floor(Number(betAmount) || 100)));
    const spend = spendGold(guildId, userId, username, cleanBet);
    if (!spend.ok) {
        return {
            error: `❌ Bạn không đủ **${cleanBet.toLocaleString()} Vàng** để cược Tài Xỉu (Hiện có: **${spend.balance.toLocaleString()} Vàng**).`
        };
    }

    const d1 = 1 + Math.floor(Math.random() * 6);
    const d2 = 1 + Math.floor(Math.random() * 6);
    const d3 = 1 + Math.floor(Math.random() * 6);
    const total = d1 + d2 + d3;
    const isTriple = d1 === d2 && d2 === d3;
    const resultSide = total >= 11 ? 'tai' : 'xiu';
    const isWin = side === resultSide;

    const sideLabel = side === 'tai' ? '🔴 TÀI (11-18)' : '🔵 XỈU (3-10)';
    const resultLabel = resultSide === 'tai' ? '🔴 TÀI' : '🔵 XỈU';
    const diceLine = `【 ${DICE_ICONS[d1 - 1]} **${d1}** 】  【 ${DICE_ICONS[d2 - 1]} **${d2}** 】  【 ${DICE_ICONS[d3 - 1]} **${d3}** 】`;

    let payout = 0;
    let expGain = 8;
    if (isWin) {
        payout = cleanBet * 2;
        expGain = isTriple ? 35 : 15;
    }

    const { user } = rewardPlayer(guildId, userId, username, { gold: payout, exp: expGain });

    const embed = new EmbedBuilder()
        .setColor(isWin ? '#00E676' : '#FF5252')
        .setTitle(`🎲 KẾT QUẢ TÀI XỈU • ${resultLabel} (${total} ĐIỂM)`)
        .setDescription(
            `### ${diceLine}\n` +
            (isTriple ? `✨ **TAM HOA ĐỒNG NHẤT (${d1}-${d2}-${d3})!**\n` : '') +
            `• Người chơi: <@${userId}> • Chọn cửa: **${sideLabel}**\n` +
            (isWin
                ? `🎉 **THẮNG LỚN!** Nhận về **+${payout.toLocaleString()} Vàng** & **+${expGain} EXP**`
                : `😢 **THUA CƯỢC!** Mất **${cleanBet.toLocaleString()} Vàng** (+${expGain} EXP)`) +
            `\n💰 Số dư hiện tại: **${user.gold.toLocaleString()} Vàng**`
        );

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`mg_tx_bet_tai_${cleanBet}`)
            .setLabel(`🔴 Cược tiếp TÀI (${cleanBet.toLocaleString()})`)
            .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
            .setCustomId(`mg_tx_bet_xiu_${cleanBet}`)
            .setLabel(`🔵 Cược tiếp XỈU (${cleanBet.toLocaleString()})`)
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(`mg_hub_home_${cleanBet}`)
            .setLabel('🕹️ Menu Mini-Game')
            .setStyle(ButtonStyle.Secondary)
    );

    return { embeds: [embed], components: [row] };
}

async function handleTaiXiuButton(interaction) {
    const id = interaction.customId || '';
    if (!id.startsWith('mg_tx_bet_')) return false;

    const parts = id.split('_');
    const side = parts[3];
    const bet = Number(parts[4]) || 200;

    const payload = playTaiXiuRound(
        interaction.guildId,
        interaction.user.id,
        interaction.user.username,
        side,
        bet
    );

    if (payload.error) {
        await interaction.reply({ content: payload.error, ephemeral: true }).catch(() => {});
    } else {
        await interaction.update(payload).catch(() => {});
    }
    return true;
}

module.exports = {
    openTaiXiuBoard,
    playTaiXiuRound,
    handleTaiXiuButton
};