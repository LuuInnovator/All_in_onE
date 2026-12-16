const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { spendGold, rewardPlayer, getPlayerProfile } = require('./dbBridge');

const activeHiLo = new Map();
const GAME_TTL_MS = 5 * 60 * 1000;

const SUITS = ['♠️', '♥️', '♦️', '♣️'];
const CARD_LABELS = {
    2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7',
    8: '8', 9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K', 14: 'A'
};

function cleanupExpiredHiLo() {
    const now = Date.now();
    for (const [uid, g] of activeHiLo.entries()) {
        if (now - g.createdAt > GAME_TTL_MS) {
            activeHiLo.delete(uid);
        }
    }
}

function drawCard() {
    const rank = 2 + Math.floor(Math.random() * 13);
    const suit = SUITS[Math.floor(Math.random() * SUITS.length)];
    return { rank, label: `${CARD_LABELS[rank]}${suit}` };
}

function calcOdds(currentRank) {
    const higherCount = Math.max(1, 14 - currentRank);
    const lowerCount = Math.max(1, currentRank - 2);
    const higherMult = Number(Math.max(1.12, (13 / higherCount) * 0.94).toFixed(2));
    const lowerMult = Number(Math.max(1.12, (13 / lowerCount) * 0.94).toFixed(2));
    return { higherMult, lowerMult };
}

function renderHiLoPayload(game, status = 'playing', note = '') {
    const { higherMult, lowerMult } = calcOdds(game.currentCard.rank);
    const currentWin = Math.floor(game.bet * game.multiplier);
    const historyText = game.history.map(c => `\`[${c.label}]\``).join(' ➜ ');

    const color = status === 'won' ? '#00E676' : status === 'lost' ? '#FF5252' : '#40C4FF';

    const embed = new EmbedBuilder()
        .setColor(color)
        .setTitle(`📈 CAO HAY THẤP (HI-LO) • Cược: ${game.bet.toLocaleString()} Vàng`)
        .setDescription(
            (note ? `${note}\n\n` : '') +
            `🃏 **Lá bài hiện tại:** \`[ ${game.currentCard.label} ]\`\n` +
            `📜 **Chuỗi bài:** ${historyText}\n` +
            `🔥 **Chuỗi thắng:** **${game.streak}** • Hệ số hiện tại: **x${game.multiplier.toFixed(2)}** (**${currentWin.toLocaleString()} Vàng**)`
        );

    if (status !== 'playing') {
        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`mg_hilo_again_${game.bet}`)
                .setLabel(`🔄 Chơi tiếp (${game.bet.toLocaleString()} Vàng)`)
                .setStyle(ButtonStyle.Success),
            new ButtonBuilder()
                .setCustomId(`mg_hub_home_${game.bet}`)
                .setLabel('🕹️ Menu Mini-Game')
                .setStyle(ButtonStyle.Secondary)
        );
        return { embeds: [embed], components: [row] };
    }

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('mg_hilo_high')
            .setLabel(`📈 Cao Hơn (x${higherMult})`)
            .setStyle(ButtonStyle.Primary)
            .setDisabled(game.currentCard.rank === 14),
        new ButtonBuilder()
            .setCustomId('mg_hilo_low')
            .setLabel(`📉 Thấp Hơn (x${lowerMult})`)
            .setStyle(ButtonStyle.Danger)
            .setDisabled(game.currentCard.rank === 2),
        new ButtonBuilder()
            .setCustomId('mg_hilo_cashout')
            .setLabel(`💰 Thu Tiền (${currentWin.toLocaleString()})`)
            .setStyle(ButtonStyle.Success)
            .setDisabled(game.streak === 0)
    );

    return { embeds: [embed], components: [row] };
}

function startHigherLowerGame(interaction, betAmount = 200) {
    cleanupExpiredHiLo();
    if (activeHiLo.has(interaction.user.id)) {
        return { error: '⚠️ Bạn đang có một ván Cao Hay Thấp chưa kết thúc! Hãy đoán tiếp hoặc bấm Thu Tiền trước.' };
    }

    const cleanBet = Math.max(50, Math.min(50000, Math.floor(Number(betAmount) || 200)));
    const spend = spendGold(interaction.guildId, interaction.user.id, interaction.user.username, cleanBet);
    if (!spend.ok) {
        return {
            error: `❌ Bạn không đủ Vàng để cược **${cleanBet.toLocaleString()} Vàng** (Hiện có: **${spend.balance.toLocaleString()} Vàng**).`
        };
    }

    const firstCard = drawCard();
    const game = {
        guildId: interaction.guildId,
        userId: interaction.user.id,
        username: interaction.user.username,
        bet: cleanBet,
        multiplier: 1.0,
        streak: 0,
        currentCard: firstCard,
        history: [firstCard],
        createdAt: Date.now()
    };

    activeHiLo.set(interaction.user.id, game);
    return renderHiLoPayload(game, 'playing', 'Đoán lá bài tiếp theo **Cao Hơn** hay **Thấp Hơn** (2 nhỏ nhất, A lớn nhất)!');
}

async function handleHigherLowerButton(interaction) {
    const id = interaction.customId || '';
    if (!id.startsWith('mg_hilo_')) return false;

    if (id.startsWith('mg_hilo_again_')) {
        const bet = Number(id.replace('mg_hilo_again_', '')) || 200;
        const payload = startHigherLowerGame(interaction, bet);
        if (payload.error) {
            await interaction.reply({ content: payload.error, ephemeral: true }).catch(() => {});
        } else {
            await interaction.update(payload).catch(() => {});
        }
        return true;
    }

    const game = activeHiLo.get(interaction.user.id);
    if (!game) {
        await interaction.reply({ content: '⚠️ Ván chơi này không phải của bạn hoặc đã kết thúc!', ephemeral: true }).catch(() => {});
        return true;
    }

    if (id === 'mg_hilo_cashout') {
        activeHiLo.delete(interaction.user.id);
        const payout = Math.floor(game.bet * game.multiplier);
        const expGain = 15 + game.streak * 6;
        const { user } = rewardPlayer(game.guildId, game.userId, game.username, { gold: payout, exp: expGain });

        const note = `💰 **CHỐT LỜI THÀNH CÔNG (x${game.multiplier.toFixed(2)})!**\n` +
            `• Nhận về: **+${payout.toLocaleString()} Vàng** & **+${expGain} EXP**\n` +
            `• Số dư: **${user.gold.toLocaleString()} Vàng**`;

        await interaction.update(renderHiLoPayload(game, 'won', note)).catch(() => {});
        return true;
    }

    const guessHigh = id === 'mg_hilo_high';
    const { higherMult, lowerMult } = calcOdds(game.currentCard.rank);
    const nextCard = drawCard();
    const prevCard = game.currentCard;

    game.currentCard = nextCard;
    game.history.push(nextCard);
    if (game.history.length > 7) game.history.shift();

    if (nextCard.rank === prevCard.rank) {
        game.streak += 1;
        game.multiplier = Number((game.multiplier * 1.08).toFixed(2));
        await interaction.update(
            renderHiLoPayload(game, 'playing', `🤝 **BẰNG ĐIỂM (${nextCard.label})!** Bảo toàn chuỗi thắng và tặng thêm **+8%** hệ số!`)
        ).catch(() => {});
        return true;
    }

    const isCorrect = guessHigh ? nextCard.rank > prevCard.rank : nextCard.rank < prevCard.rank;

    if (!isCorrect) {
        activeHiLo.delete(interaction.user.id);
        const user = getPlayerProfile(game.guildId, game.userId, game.username);
        const note = `💥 **ĐOÁN SAI!** Lá bài mở ra là \`[${nextCard.label}]\`.\n` +
            `• Mất **${game.bet.toLocaleString()} Vàng** • Số dư: **${user.gold.toLocaleString()} Vàng**`;
        await interaction.update(renderHiLoPayload(game, 'lost', note)).catch(() => {});
        return true;
    }

    const stepMult = guessHigh ? higherMult : lowerMult;
    game.streak += 1;
    game.multiplier = Number((game.multiplier * stepMult).toFixed(2));

    await interaction.update(
        renderHiLoPayload(game, 'playing', `🎉 **CHÍNH XÁC!** Lá mở ra là \`[${nextCard.label}]\` (nhân **x${stepMult}**)!`)
    ).catch(() => {});
    return true;
}

module.exports = {
    startHigherLowerGame,
    handleHigherLowerButton
};