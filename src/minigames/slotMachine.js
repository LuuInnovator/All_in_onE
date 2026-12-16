const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { spendGold, rewardPlayer } = require('./dbBridge');

const SYMBOLS = [
    { icon: '🍒', weight: 30, mult3: 3.0, name: 'Anh Đào' },
    { icon: '🍋', weight: 26, mult3: 3.5, name: 'Chanh Vàng' },
    { icon: '🍇', weight: 20, mult3: 4.5, name: 'Nho Tím' },
    { icon: '🔔', weight: 12, mult3: 6.0, name: 'Chuông Vàng' },
    { icon: '💎', weight: 8, mult3: 10.0, name: 'Kim Cương' },
    { icon: '7️⃣', weight: 4, mult3: 15.0, name: 'JACKPOT 777' }
];

const TOTAL_WEIGHT = SYMBOLS.reduce((sum, s) => sum + s.weight, 0);

function spinReel() {
    let r = Math.random() * TOTAL_WEIGHT;
    for (const sym of SYMBOLS) {
        if (r < sym.weight) return sym;
        r -= sym.weight;
    }
    return SYMBOLS[0];
}

function playSlotSpin(guildId, userId, username, betAmount = 200) {
    const cleanBet = Math.max(20, Math.min(50000, Math.floor(Number(betAmount) || 200)));
    const spend = spendGold(guildId, userId, username, cleanBet);
    if (!spend.ok) {
        return {
            error: `❌ Bạn không đủ **${cleanBet.toLocaleString()} Vàng** để quay Máy Xèng (Hiện có: **${spend.balance.toLocaleString()} Vàng**).`
        };
    }

    const reels = [spinReel(), spinReel(), spinReel()];
    const icons = reels.map(r => r.icon);

    let mult = 0;
    let outcomeTitle = '😢 CHƯA TRÚNG THƯỞNG';
    let expGain = 8;
    let color = '#FF5252';

    if (icons[0] === icons[1] && icons[1] === icons[2]) {
        mult = reels[0].mult3;
        outcomeTitle = `🎉 NỔ HŨ ${reels[0].name.toUpperCase()} (x${mult})!`;
        expGain = reels[0].icon === '7️⃣' ? 80 : 35;
        color = '#00E676';
    } else {
        const sevenCount = icons.filter(i => i === '7️⃣').length;
        const diamondCount = icons.filter(i => i === '💎').length;
        if (sevenCount === 2 || diamondCount === 2) {
            mult = 1.5;
            outcomeTitle = '✨ CẶP ĐÔI MAY MẮN (x1.5)!';
            expGain = 15;
            color = '#FFD54F';
        }
    }

    const payout = Math.floor(cleanBet * mult);
    const { user } = rewardPlayer(guildId, userId, username, { gold: payout, exp: expGain });
    const doubleBet = Math.min(50000, cleanBet * 2);

    const slotBox =
        '```text\n' +
        '╔═════╦═════╦═════╗\n' +
        `║  ${icons[0]}  ║  ${icons[1]}  ║  ${icons[2]}  ║\n` +
        '╚═════╩═════╩═════╝\n' +
        '```';

    const embed = new EmbedBuilder()
        .setColor(color)
        .setTitle(`🎰 MÁY XÈNG HOÀNG KIM 777 • Cược: ${cleanBet.toLocaleString()} Vàng`)
        .setDescription(
            `👤 Người chơi: <@${userId}>\n` +
            slotBox +
            `**${outcomeTitle}**\n` +
            (payout > 0
                ? `🏆 Nhận về: **+${payout.toLocaleString()} Vàng** & **+${expGain} EXP**`
                : `💸 Mất **${cleanBet.toLocaleString()} Vàng** (+${expGain} EXP)`) +
            `\n💰 Số dư hiện tại: **${user.gold.toLocaleString()} Vàng**`
        )
        .setFooter({ text: '7️⃣7️⃣7️⃣ x15 • 💎💎💎 x10 • 🔔🔔🔔 x6 • 🍇🍇🍇 x4.5 • 🍋🍋🍋 x3.5 • 🍒🍒🍒 x3' });

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`mg_slot_spin_${cleanBet}`)
            .setLabel(`🎰 Quay tiếp (${cleanBet.toLocaleString()})`)
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(`mg_slot_spin_${doubleBet}`)
            .setLabel(`⚡ Cược x2 (${doubleBet.toLocaleString()})`)
            .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
            .setCustomId(`mg_hub_home_${cleanBet}`)
            .setLabel('🕹️ Menu Mini-Game')
            .setStyle(ButtonStyle.Secondary)
    );

    return { embeds: [embed], components: [row] };
}

async function handleSlotButton(interaction) {
    const id = interaction.customId || '';
    if (!id.startsWith('mg_slot_spin_')) return false;

    const bet = Number(id.replace('mg_slot_spin_', '')) || 200;
    const payload = playSlotSpin(
        interaction.guildId,
        interaction.user.id,
        interaction.user.username,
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
    playSlotSpin,
    handleSlotButton
};