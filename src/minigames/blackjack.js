const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { spendGold, rewardPlayer, getPlayerProfile } = require('./dbBridge');

const activeGames = new Map();
const GAME_TTL_MS = 5 * 60 * 1000;

const SUITS = ['♠️', '♥️', '♦️', '♣️'];
const RANKS = [
    { name: 'A', value: 11 },
    { name: '2', value: 2 },
    { name: '3', value: 3 },
    { name: '4', value: 4 },
    { name: '5', value: 5 },
    { name: '6', value: 6 },
    { name: '7', value: 7 },
    { name: '8', value: 8 },
    { name: '9', value: 9 },
    { name: '10', value: 10 },
    { name: 'J', value: 10 },
    { name: 'Q', value: 10 },
    { name: 'K', value: 10 }
];

function cleanupExpiredGames() {
    const now = Date.now();
    for (const [uid, g] of activeGames.entries()) {
        if (now - g.createdAt > GAME_TTL_MS) {
            activeGames.delete(uid);
        }
    }
}

function buildDeck() {
    const deck = [];
    for (const suit of SUITS) {
        for (const r of RANKS) {
            deck.push({ label: `${r.name}${suit}`, rank: r.name, value: r.value });
        }
    }
    for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
}

function calcHand(cards) {
    let total = 0;
    let aces = 0;
    for (const c of cards) {
        total += c.value;
        if (c.rank === 'A') aces += 1;
    }
    while (total > 21 && aces > 0) {
        total -= 10;
        aces -= 1;
    }
    const isXiBang = cards.length === 2 && cards[0].rank === 'A' && cards[1].rank === 'A';
    const isXiDach = cards.length === 2 && total === 21;
    const isNguLinh = cards.length >= 5 && total <= 21;
    return { total, isXiBang, isXiDach, isNguLinh };
}

function formatCards(cards, hideSecond = false) {
    if (hideSecond && cards.length >= 2) {
        return `\`[${cards[0].label}]\` \`[🂠 ?]\``;
    }
    return cards.map(c => `\`[${c.label}]\``).join(' ');
}

function renderBlackjackPayload(game, finishedText = null, color = '#FFD54F') {
    const playerEval = calcHand(game.playerHand);
    const dealerEval = calcHand(game.dealerHand);
    const isDone = Boolean(finishedText);

    const dealerScoreText = isDone
        ? (dealerEval.isXiBang ? 'XÌ BÀNG' : dealerEval.isXiDach ? 'XÌ DÁCH' : dealerEval.isNguLinh ? `NGŨ LINH (${dealerEval.total}đ)` : `${dealerEval.total} điểm`)
        : '? điểm';

    const playerScoreText = playerEval.isXiBang
        ? '🔥 XÌ BÀNG'
        : playerEval.isXiDach
            ? '⚡ XÌ DÁCH'
            : playerEval.isNguLinh
                ? `🌟 NGŨ LINH (${playerEval.total}đ)`
                : `${playerEval.total} điểm`;

    const embed = new EmbedBuilder()
        .setColor(color)
        .setTitle(`🃏 XÌ DÁCH HOÀNG GIA • Cược: ${game.bet.toLocaleString()} Vàng`)
        .addFields(
            {
                name: `🎩 Bài Nhà Cái (${dealerScoreText})`,
                value: formatCards(game.dealerHand, !isDone),
                inline: false
            },
            {
                name: `👤 Bài của ${game.username} (${playerScoreText})`,
                value: formatCards(game.playerHand, false),
                inline: false
            }
        );

    if (finishedText) {
        embed.setDescription(finishedText);
        const againRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`mg_bj_again_${game.baseBet}`)
                .setLabel(`🔄 Chơi tiếp (${game.baseBet.toLocaleString()} Vàng)`)
                .setStyle(ButtonStyle.Success),
            new ButtonBuilder()
                .setCustomId(`mg_hub_home_${game.baseBet}`)
                .setLabel('🕹️ Menu Mini-Game')
                .setStyle(ButtonStyle.Secondary)
        );
        return { embeds: [embed], components: [againRow] };
    }

    embed.setFooter({ text: 'Chọn Rút bài, Dừng hoặc Cược gấp đôi (nếu đủ Vàng)' });

    const actionRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('mg_bj_hit')
            .setLabel('🃏 Rút bài')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId('mg_bj_stand')
            .setLabel('✋ Dừng bài')
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId('mg_bj_double')
            .setLabel('⚡ Cược x2')
            .setStyle(ButtonStyle.Danger)
            .setDisabled(game.playerHand.length !== 2)
    );

    return { embeds: [embed], components: [actionRow] };
}

function settleGame(game) {
    activeGames.delete(game.userId);
    const p = calcHand(game.playerHand);
    let d = calcHand(game.dealerHand);

    if (p.total > 21) {
        const user = getPlayerProfile(game.guildId, game.userId, game.username);
        return renderBlackjackPayload(
            game,
            `💥 **QUẮC (${p.total} điểm)!** Bạn mất **${game.bet.toLocaleString()} Vàng**.\n💰 Số dư: **${user.gold.toLocaleString()} Vàng**`,
            '#FF5252'
        );
    }

    while (!p.isXiBang && !p.isXiDach && d.total < 17 && game.dealerHand.length < 5) {
        game.dealerHand.push(game.deck.pop());
        d = calcHand(game.dealerHand);
    }

    let multiplier = 0;
    let statusMsg = '';
    let color = '#FFD54F';

    if (p.isXiBang && d.isXiBang) {
        multiplier = 1.0;
        statusMsg = '🤝 **CÙNG XÌ BÀNG!** Hoàn lại tiền cược.';
        color = '#40C4FF';
    } else if (p.isXiBang) {
        multiplier = 2.5;
        statusMsg = '🔥 **XÌ BÀNG!** Thắng lớn x2.5 tiền cược!';
        color = '#00E676';
    } else if (d.isXiBang) {
        multiplier = 0;
        statusMsg = `😢 **Nhà Cái XÌ BÀNG!** Mất **${game.bet.toLocaleString()} Vàng**.`;
        color = '#FF5252';
    } else if (p.isXiDach && d.isXiDach) {
        multiplier = 1.0;
        statusMsg = '🤝 **CÙNG XÌ DÁCH!** Hoàn lại tiền cược.';
        color = '#40C4FF';
    } else if (p.isXiDach) {
        multiplier = 2.2;
        statusMsg = '⚡ **XÌ DÁCH!** Thắng thưởng x2.2 tiền cược!';
        color = '#00E676';
    } else if (d.isXiDach) {
        multiplier = 0;
        statusMsg = `😢 **Nhà Cái XÌ DÁCH!** Mất **${game.bet.toLocaleString()} Vàng**.`;
        color = '#FF5252';
    } else if (p.isNguLinh && d.isNguLinh) {
        if (p.total < d.total) {
            multiplier = 2.2;
            statusMsg = `🌟 **NGŨ LINH (${p.total}đ vs ${d.total}đ)!** Ít điểm hơn nên bạn thắng x2.2!`;
            color = '#00E676';
        } else if (p.total === d.total) {
            multiplier = 1.0;
            statusMsg = `🤝 **HÒA NGŨ LINH (${p.total}đ)!** Hoàn lại tiền cược.`;
            color = '#40C4FF';
        } else {
            multiplier = 0;
            statusMsg = `😢 **THUA NGŨ LINH (${p.total}đ vs ${d.total}đ)!** Nhà cái ít điểm hơn.`;
            color = '#FF5252';
        }
    } else if (p.isNguLinh) {
        multiplier = 2.2;
        statusMsg = '🌟 **NGŨ LINH!** 5 lá không quắc, thắng x2.2!';
        color = '#00E676';
    } else if (d.isNguLinh) {
        multiplier = 0;
        statusMsg = `😢 **Nhà Cái NGŨ LINH (${d.total}đ)!** Mất **${game.bet.toLocaleString()} Vàng**.`;
        color = '#FF5252';
    } else if (d.total > 21) {
        multiplier = 2.0;
        statusMsg = `🎉 **Nhà Cái QUẮC (${d.total}đ)!** Bạn thắng trọn!`;
        color = '#00E676';
    } else if (p.total > d.total) {
        multiplier = 2.0;
        statusMsg = `🎉 **BẠN THẮNG (${p.total}đ vs ${d.total}đ)!**`;
        color = '#00E676';
    } else if (p.total === d.total) {
        multiplier = 1.0;
        statusMsg = `🤝 **HÒA ĐIỂM (${p.total}đ)!** Hoàn lại tiền cược.`;
        color = '#40C4FF';
    } else {
        multiplier = 0;
        statusMsg = `😢 **THUA (${p.total}đ vs ${d.total}đ)!** Mất **${game.bet.toLocaleString()} Vàng**.`;
        color = '#FF5252';
    }

    const payout = Math.floor(game.bet * multiplier);
    const expGain = multiplier > 1 ? 25 : 10;
    const { user } = rewardPlayer(game.guildId, game.userId, game.username, { gold: payout, exp: expGain });

    const profitText = payout > game.bet
        ? `\n🏆 Nhận về: **+${payout.toLocaleString()} Vàng** & **+${expGain} EXP**`
        : payout === game.bet
            ? `\n🔄 Hoàn cược: **+${payout.toLocaleString()} Vàng**`
            : '';

    return renderBlackjackPayload(
        game,
        `${statusMsg}${profitText}\n💰 Số dư: **${user.gold.toLocaleString()} Vàng**`,
        color
    );
}

function startBlackjackGame(interaction, betAmount = 200) {
    cleanupExpiredGames();
    if (activeGames.has(interaction.user.id)) {
        return { error: '⚠️ Bạn đang có một ván Xì Dách chưa kết thúc! Hãy bấm Dừng hoặc Rút nốt ván đó trước.' };
    }

    const cleanBet = Math.max(50, Math.min(50000, Math.floor(Number(betAmount) || 200)));
    const spend = spendGold(interaction.guildId, interaction.user.id, interaction.user.username, cleanBet);
    if (!spend.ok) {
        return {
            error: `❌ Bạn không đủ Vàng để cược **${cleanBet.toLocaleString()} Vàng** (Hiện có: **${spend.balance.toLocaleString()} Vàng**).`
        };
    }

    const deck = buildDeck();
    const game = {
        guildId: interaction.guildId,
        userId: interaction.user.id,
        username: interaction.user.username,
        baseBet: cleanBet,
        bet: cleanBet,
        deck,
        playerHand: [deck.pop(), deck.pop()],
        dealerHand: [deck.pop(), deck.pop()],
        createdAt: Date.now()
    };

    activeGames.set(interaction.user.id, game);
    const pEval = calcHand(game.playerHand);
    const dEval = calcHand(game.dealerHand);

    if (pEval.isXiBang || pEval.isXiDach || dEval.isXiBang || dEval.isXiDach) {
        return settleGame(game);
    }

    return renderBlackjackPayload(game);
}

async function handleBlackjackButton(interaction) {
    const id = interaction.customId || '';
    if (!id.startsWith('mg_bj_')) return false;

    if (id.startsWith('mg_bj_again_')) {
        const bet = Number(id.replace('mg_bj_again_', '')) || 200;
        const payload = startBlackjackGame(interaction, bet);
        if (payload.error) {
            await interaction.reply({ content: payload.error, ephemeral: true }).catch(() => {});
        } else {
            await interaction.update(payload).catch(() => {});
        }
        return true;
    }

    const game = activeGames.get(interaction.user.id);
    if (!game) {
        await interaction.reply({ content: '⚠️ Ván bài này không phải của bạn hoặc đã hết hạn!', ephemeral: true }).catch(() => {});
        return true;
    }

    if (id === 'mg_bj_hit') {
        game.playerHand.push(game.deck.pop());
        const evalHand = calcHand(game.playerHand);
        if (evalHand.total >= 21 || evalHand.isNguLinh) {
            await interaction.update(settleGame(game)).catch(() => {});
        } else {
            await interaction.update(renderBlackjackPayload(game)).catch(() => {});
        }
        return true;
    }

    if (id === 'mg_bj_stand') {
        await interaction.update(settleGame(game)).catch(() => {});
        return true;
    }

    if (id === 'mg_bj_double') {
        const extra = spendGold(game.guildId, game.userId, game.username, game.bet);
        if (!extra.ok) {
            await interaction.reply({
                content: `❌ Bạn cần thêm **${game.bet.toLocaleString()} Vàng** nữa để cược gấp đôi!`,
                ephemeral: true
            }).catch(() => {});
            return true;
        }
        game.bet *= 2;
        game.playerHand.push(game.deck.pop());
        await interaction.update(settleGame(game)).catch(() => {});
        return true;
    }

    return false;
}

module.exports = {
    startBlackjackGame,
    handleBlackjackButton
};