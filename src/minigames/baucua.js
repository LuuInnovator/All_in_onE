const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { spendGold, rewardPlayer, getPlayerProfile } = require('./dbBridge');

const MASCOTS = {
    bau: { key: 'bau', name: 'Bầu', icon: '🍐' },
    cua: { key: 'cua', name: 'Cua', icon: '🦀' },
    tom: { key: 'tom', name: 'Tôm', icon: '🦐' },
    ca: { key: 'ca', name: 'Cá', icon: '🐟' },
    ga: { key: 'ga', name: 'Gà', icon: '🐓' },
    nai: { key: 'nai', name: 'Nai', icon: '🦌' }
};

const MASCOT_KEYS = Object.keys(MASCOTS);

function normalizeMascotKey(raw) {
    const s = String(raw || '')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
    return MASCOTS[s] ? s : '';
}

function buildMascotRows(bet, includeBackBtn = true) {
    const row1 = new ActionRowBuilder().addComponents(
        ['bau', 'cua', 'tom'].map(k =>
            new ButtonBuilder()
                .setCustomId(`mg_bc_bet_${k}_${bet}`)
                .setLabel(`${MASCOTS[k].icon} ${MASCOTS[k].name}`)
                .setStyle(ButtonStyle.Primary)
        )
    );
    const row2 = new ActionRowBuilder().addComponents(
        ['ca', 'ga', 'nai'].map(k =>
            new ButtonBuilder()
                .setCustomId(`mg_bc_bet_${k}_${bet}`)
                .setLabel(`${MASCOTS[k].icon} ${MASCOTS[k].name}`)
                .setStyle(ButtonStyle.Primary)
        )
    );

    if (!includeBackBtn) return [row1, row2];

    const row3 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`mg_hub_home_${bet}`)
            .setLabel('🕹️ Menu Mini-Game')
            .setStyle(ButtonStyle.Secondary)
    );
    return [row1, row2, row3];
}

function openBauCuaBoard(guildId, userId, username, betAmount = 200) {
    const cleanBet = Math.max(10, Math.min(50000, Math.floor(Number(betAmount) || 200)));
    const user = getPlayerProfile(guildId, userId, username);

    const embed = new EmbedBuilder()
        .setColor('#26A69A')
        .setTitle(`🍐 BẦU CUA TÔM CÁ • Mức cược: ${cleanBet.toLocaleString()} Vàng`)
        .setDescription(
            `👤 Người chơi: <@${userId}> • Số dư: **${user.gold.toLocaleString()} Vàng**\n\n` +
            `• Trúng **1 linh vật:** Nhận **x2** tiền cược\n` +
            `• Trúng **2 linh vật:** Nhận **x3** tiền cược\n` +
            `• Trúng **3 linh vật (Nổ Hũ):** Nhận **x4** tiền cược + **+40 EXP**\n\n` +
            `👇 Bấm chọn linh vật muốn đặt cược bên dưới:`
        );

    return { embeds: [embed], components: buildMascotRows(cleanBet, true) };
}

function playBauCuaRound(guildId, userId, username, rawMascot, betAmount = 100) {
    const mascotKey = normalizeMascotKey(rawMascot);
    if (!mascotKey) {
        return { error: '⚠️ Linh vật không hợp lệ! Hãy chọn: **bau, cua, tom, ca, ga, nai**.' };
    }

    const cleanBet = Math.max(10, Math.min(50000, Math.floor(Number(betAmount) || 100)));
    const spend = spendGold(guildId, userId, username, cleanBet);
    if (!spend.ok) {
        return {
            error: `❌ Bạn không đủ **${cleanBet.toLocaleString()} Vàng** để cược Bầu Cua (Hiện có: **${spend.balance.toLocaleString()} Vàng**).`
        };
    }

    const rolled = [
        MASCOT_KEYS[Math.floor(Math.random() * MASCOT_KEYS.length)],
        MASCOT_KEYS[Math.floor(Math.random() * MASCOT_KEYS.length)],
        MASCOT_KEYS[Math.floor(Math.random() * MASCOT_KEYS.length)]
    ];

    const hits = rolled.filter(k => k === mascotKey).length;
    const chosen = MASCOTS[mascotKey];
    const rolledDisplay = rolled.map(k => `【 ${MASCOTS[k].icon} **${MASCOTS[k].name}** 】`).join('  ');

    const payout = hits > 0 ? cleanBet * (hits + 1) : 0;
    const expGain = hits === 3 ? 40 : hits > 0 ? 15 : 8;
    const { user } = rewardPlayer(guildId, userId, username, { gold: payout, exp: expGain });

    const embed = new EmbedBuilder()
        .setColor(hits > 0 ? '#00E676' : '#FF5252')
        .setTitle(`🍐 KẾT QUẢ BẦU CUA • ${hits > 0 ? `TRÚNG ${hits} NHÁY!` : 'TRẬT LẤT!'}`)
        .setDescription(
            `### ${rolledDisplay}\n` +
            `• Người chơi: <@${userId}> • Chọn: **${chosen.icon} ${chosen.name}**\n` +
            (hits > 0
                ? `🎉 **CHÚC MỪNG (x${hits + 1})!** Nhận về **+${payout.toLocaleString()} Vàng** & **+${expGain} EXP**`
                : `😢 **KHÔNG CÓ ${chosen.name.toUpperCase()}!** Mất **${cleanBet.toLocaleString()} Vàng** (+${expGain} EXP)`) +
            `\n💰 Số dư: **${user.gold.toLocaleString()} Vàng** • *Bấm linh vật bên dưới để lắc tiếp!*`
        );

    return { embeds: [embed], components: buildMascotRows(cleanBet, true) };
}

async function handleBauCuaButton(interaction) {
    const id = interaction.customId || '';
    if (!id.startsWith('mg_bc_bet_')) return false;

    const parts = id.split('_');
    const mascot = parts[3];
    const bet = Number(parts[4]) || 200;

    const payload = playBauCuaRound(
        interaction.guildId,
        interaction.user.id,
        interaction.user.username,
        mascot,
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
    normalizeMascotKey,
    openBauCuaBoard,
    playBauCuaRound,
    handleBauCuaButton
};