const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { spendGold, rewardPlayer, getPlayerProfile } = require('./dbBridge');

const WHEEL_SEGMENTS = [
    { label: '💎 Nổ Hũ x4', mult: 4.0, exp: 50, weight: 6 },
    { label: '🔥 Trúng Lớn x2.5', mult: 2.5, exp: 35, weight: 14 },
    { label: '✨ Thắng Nhẹ x1.5', mult: 1.5, exp: 20, weight: 28 },
    { label: '🔄 Hoàn Vốn x1.0', mult: 1.0, exp: 15, weight: 22 },
    { label: '💨 Trượt Tay x0', mult: 0, exp: 10, weight: 30 }
];

function pickWheelSegment() {
    const totalWeight = WHEEL_SEGMENTS.reduce((s, item) => s + item.weight, 0);
    let r = Math.random() * totalWeight;
    for (const seg of WHEEL_SEGMENTS) {
        if (r < seg.weight) return seg;
        r -= seg.weight;
    }
    return WHEEL_SEGMENTS[WHEEL_SEGMENTS.length - 1];
}

function renderFortuneHub(user, bet = 200, lastResultText = null) {
    const embed = new EmbedBuilder()
        .setColor('#AB47BC')
        .setTitle(`🎰 TÀI XỈU & VÒNG QUAY MAY MẮN • Mức cược: ${bet.toLocaleString()} Vàng`)
        .setDescription(
            (lastResultText ? `${lastResultText}\n\n` : '') +
            `• **🎲 Tài / Xỉu (3 Xúc Xắc):** Đoán đúng nhận **x1.95** tiền cược (4–10: Xỉu, 11–17: Tài).\n` +
            `• **🎡 Vòng Quay Thần Tài:** Cơ hội nổ hũ lên tới **x4.0** tiền cược!\n` +
            `• 💰 Số dư hiện tại của bạn: **${user.gold.toLocaleString()} Vàng**`
        );

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`mg_luck_tai_${bet}`)
            .setLabel('🎲 Cược TÀI (11–17)')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(`mg_luck_xiu_${bet}`)
            .setLabel('🎲 Cược XỈU (4–10)')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(`mg_luck_wheel_${bet}`)
            .setLabel('🎡 Quay Thần Tài')
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId('mg_hub_home')
            .setLabel('🕹️ Menu Mini-Game')
            .setStyle(ButtonStyle.Secondary)
    );

    return { embeds: [embed], components: [row] };
}

function openFortuneGame(interaction, betAmount = 200) {
    const cleanBet = Math.max(50, Math.min(50000, Math.floor(Number(betAmount) || 200)));
    const user = getPlayerProfile(interaction.guildId, interaction.user.id, interaction.user.username);
    return renderFortuneHub(user, cleanBet);
}

async function handleFortuneButton(interaction) {
    const id = interaction.customId || '';
    if (!id.startsWith('mg_luck_')) return false;

    const parts = id.split('_');
    const mode = parts[2];
    const bet = Math.max(50, Math.min(50000, Number(parts[3]) || 200));

    const spend = spendGold(interaction.guildId, interaction.user.id, interaction.user.username, bet);
    if (!spend.ok) {
        await interaction.reply({
            content: `❌ Bạn không đủ **${bet.toLocaleString()} Vàng** (Hiện có: **${spend.balance.toLocaleString()} Vàng**)!`,
            ephemeral: true
        }).catch(() => {});
        return true;
    }

    if (mode === 'wheel') {
        const seg = pickWheelSegment();
        const payout = Math.floor(bet * seg.mult);
        const { user } = rewardPlayer(interaction.guildId, interaction.user.id, interaction.user.username, {
            gold: payout,
            exp: seg.exp
        });

        const msg = payout > 0
            ? `🎡 Kết quả quay: **${seg.label}** -> Nhận **+${payout.toLocaleString()} Vàng** & **+${seg.exp} EXP**!`
            : `🎡 Kết quả quay: **${seg.label}** -> Chúc bạn may mắn lần sau (+${seg.exp} EXP)!`;

        await interaction.update(renderFortuneHub(user, bet, msg)).catch(() => {});
        return true;
    }

    const d1 = 1 + Math.floor(Math.random() * 6);
    const d2 = 1 + Math.floor(Math.random() * 6);
    const d3 = 1 + Math.floor(Math.random() * 6);
    const sum = d1 + d2 + d3;
    const isTriple = d1 === d2 && d2 === d3;
    const outcome = isTriple ? 'triple' : (sum >= 11 ? 'tai' : 'xiu');
    const won = outcome === mode;

    const payout = won ? Math.floor(bet * 1.95) : 0;
    const expGain = won ? 25 : 10;
    const { user } = rewardPlayer(interaction.guildId, interaction.user.id, interaction.user.username, {
        gold: payout,
        exp: expGain
    });

    const outcomeLabel = isTriple ? `BỘ BA ĐỒNG NHẤT (${sum})` : (sum >= 11 ? `TÀI (${sum} điểm)` : `XỈU (${sum} điểm)`);
    const resultText = won
        ? `🎲 Xúc xắc: **[${d1}] [${d2}] [${d3}]** -> **${outcomeLabel}**!\n🎉 Bạn thắng **+${payout.toLocaleString()} Vàng** & **+${expGain} EXP**!`
        : `🎲 Xúc xắc: **[${d1}] [${d2}] [${d3}]** -> **${outcomeLabel}**!\n😢 Bạn trượt cược này (+${expGain} EXP).`;

    await interaction.update(renderFortuneHub(user, bet, resultText)).catch(() => {});
    return true;
}

module.exports = {
    openFortuneGame,
    handleFortuneButton
};