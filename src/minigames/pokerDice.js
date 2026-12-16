const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { spendGold, rewardPlayer, getPlayerProfile } = require('./dbBridge');

const activePokerDice = new Map();
const DICE_ICONS = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
const GAME_TTL_MS = 5 * 60 * 1000;

function cleanupExpiredPokerDice() {
    const now = Date.now();
    for (const [uid, g] of activePokerDice.entries()) {
        if (now - g.createdAt > GAME_TTL_MS) {
            activePokerDice.delete(uid);
        }
    }
}

function rollDie() {
    return 1 + Math.floor(Math.random() * 6);
}

function evaluateDiceHand(dice) {
    const counts = {};
    let sum = 0;
    for (const d of dice) {
        counts[d] = (counts[d] || 0) + 1;
        sum += d;
    }
    const freq = Object.values(counts).sort((a, b) => b - a);
    const uniqueSorted = [...new Set(dice)].sort((a, b) => a - b);
    const isStraight =
        uniqueSorted.length === 5 &&
        (uniqueSorted.join('') === '12345' || uniqueSorted.join('') === '23456');

    if (freq[0] === 5) return { rank: 7, name: '🔥 NGŨ QUÝ', mult: 6.0, sum };
    if (freq[0] === 4) return { rank: 6, name: '💎 TỨ QUÝ', mult: 3.5, sum };
    if (freq[0] === 3 && freq[1] === 2) return { rank: 5, name: '👑 CÙ LŨ (3 + 2)', mult: 2.5, sum };
    if (isStraight) return { rank: 4, name: '⚡ SẢNH LỚN', mult: 2.2, sum };
    if (freq[0] === 3) return { rank: 3, name: '🎯 SÁM CÔ', mult: 1.8, sum };
    if (freq[0] === 2 && freq[1] === 2) return { rank: 2, name: '✨ HAI ĐÔI', mult: 1.5, sum };
    if (freq[0] === 2) return { rank: 1, name: '🔹 MỘT ĐÔI', mult: 1.3, sum };
    return { rank: 0, name: '▫️ MẬU THẦU', mult: 1.2, sum };
}

function formatDiceRow(dice, held = []) {
    return dice
        .map((d, i) => `${held[i] ? '🔒' : ''}【 ${DICE_ICONS[d - 1]} **${d}** 】`)
        .join('  ');
}

function renderPokerDicePayload(game, finishedData = null) {
    const pEval = evaluateDiceHand(game.dice);
    const isDone = Boolean(finishedData);

    const embed = new EmbedBuilder()
        .setColor(isDone ? finishedData.color : '#7C4DFF')
        .setTitle(`🎲 XÍ NGẦU POKER 5 VIÊN • Cược: ${game.bet.toLocaleString()} Vàng`)
        .setDescription(
            `👤 Tuyển thủ: <@${game.userId}>\n` +
            `### ${formatDiceRow(game.dice, isDone ? [] : game.held)}\n` +
            `• **Bộ bài hiện tại:** **${pEval.name}** (Tổng nút: **${pEval.sum}**)\n` +
            (isDone
                ? `\n🎩 **Nhà Cái đổ ra:** ${formatDiceRow(finishedData.dealerDice)}\n` +
                  `• **Bộ Nhà Cái:** **${finishedData.dealerEval.name}** (Tổng nút: **${finishedData.dealerEval.sum}**)\n\n` +
                  finishedData.summary
                : `\n💡 *Bấm vào các viên xúc xắc muốn **Khóa (🔒)** rồi bấm **Đổ Lại**, hoặc **Chốt Bài** để so ngay!*`)
        );

    if (isDone) {
        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`mg_pdice_again_${game.bet}`)
                .setLabel(`🔄 Ván mới (${game.bet.toLocaleString()} Vàng)`)
                .setStyle(ButtonStyle.Success),
            new ButtonBuilder()
                .setCustomId(`mg_hub_home_${game.bet}`)
                .setLabel('🕹️ Menu Mini-Game')
                .setStyle(ButtonStyle.Secondary)
        );
        return { embeds: [embed], components: [row] };
    }

    const row1 = new ActionRowBuilder().addComponents(
        game.dice.map((d, idx) =>
            new ButtonBuilder()
                .setCustomId(`mg_pdice_hold_${idx}`)
                .setLabel(`${game.held[idx] ? '🔒' : '🎲'} #${idx + 1} (${d})`)
                .setStyle(game.held[idx] ? ButtonStyle.Success : ButtonStyle.Secondary)
                .setDisabled(game.rerolled)
        )
    );

    const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('mg_pdice_reroll')
            .setLabel(game.rerolled ? '✅ Đã dùng lượt đổ lại' : '🔄 Đổ Lại Viên Chưa Khóa')
            .setStyle(ButtonStyle.Primary)
            .setDisabled(game.rerolled),
        new ButtonBuilder()
            .setCustomId('mg_pdice_stand')
            .setLabel('⚔️ Chốt Bài & So Điểm')
            .setStyle(ButtonStyle.Danger)
    );

    return { embeds: [embed], components: [row1, row2] };
}

function settlePokerDice(game) {
    activePokerDice.delete(game.userId);
    const pEval = evaluateDiceHand(game.dice);
    const dealerDice = [rollDie(), rollDie(), rollDie(), rollDie(), rollDie()];
    const dealerEval = evaluateDiceHand(dealerDice);

    let playerWins = false;
    let isTie = false;

    if (pEval.rank > dealerEval.rank) {
        playerWins = true;
    } else if (pEval.rank === dealerEval.rank) {
        if (pEval.sum > dealerEval.sum) playerWins = true;
        else if (pEval.sum === dealerEval.sum) isTie = true;
    }

    if (isTie) {
        const { user } = rewardPlayer(game.guildId, game.userId, game.username, { gold: game.bet, exp: 12 });
        return renderPokerDicePayload(game, {
            dealerDice,
            dealerEval,
            color: '#40C4FF',
            summary: `🤝 **HÒA TUYỆT ĐỐI!** Hoàn lại **${game.bet.toLocaleString()} Vàng** & **+12 EXP**.\n💰 Số dư: **${user.gold.toLocaleString()} Vàng**`
        });
    }

    if (playerWins) {
        const payout = Math.floor(game.bet * pEval.mult);
        const expGain = 15 + pEval.rank * 6;
        const { user } = rewardPlayer(game.guildId, game.userId, game.username, { gold: payout, exp: expGain });
        return renderPokerDicePayload(game, {
            dealerDice,
            dealerEval,
            color: '#00E676',
            summary:
                `🏆 **BẠN THẮNG VỚI ${pEval.name} (x${pEval.mult})!**\n` +
                `• Nhận về: **+${payout.toLocaleString()} Vàng** & **+${expGain} EXP**\n` +
                `• Số dư hiện tại: **${user.gold.toLocaleString()} Vàng**`
        });
    }

    const user = getPlayerProfile(game.guildId, game.userId, game.username);
    return renderPokerDicePayload(game, {
        dealerDice,
        dealerEval,
        color: '#FF5252',
        summary:
            `😢 **NHÀ CÁI THẮNG!** Bạn mất **${game.bet.toLocaleString()} Vàng**.\n` +
            `• Số dư hiện tại: **${user.gold.toLocaleString()} Vàng**`
    });
}

function startPokerDiceGame(guildId, userId, username, betAmount = 200) {
    cleanupExpiredPokerDice();
    if (activePokerDice.has(userId)) {
        return { error: '⚠️ Bạn đang có một ván Xí Ngầu Poker chưa chốt bài! Hãy hoàn tất ván đó trước.' };
    }

    const cleanBet = Math.max(50, Math.min(50000, Math.floor(Number(betAmount) || 200)));
    const spend = spendGold(guildId, userId, username, cleanBet);
    if (!spend.ok) {
        return {
            error: `❌ Bạn không đủ **${cleanBet.toLocaleString()} Vàng** để chơi Xí Ngầu Poker (Hiện có: **${spend.balance.toLocaleString()} Vàng**).`
        };
    }

    const game = {
        guildId,
        userId,
        username,
        bet: cleanBet,
        dice: [rollDie(), rollDie(), rollDie(), rollDie(), rollDie()],
        held: [false, false, false, false, false],
        rerolled: false,
        createdAt: Date.now()
    };

    activePokerDice.set(userId, game);
    return renderPokerDicePayload(game);
}

async function handlePokerDiceButton(interaction) {
    const id = interaction.customId || '';
    if (!id.startsWith('mg_pdice_')) return false;

    if (id.startsWith('mg_pdice_again_')) {
        const bet = Number(id.replace('mg_pdice_again_', '')) || 200;
        const payload = startPokerDiceGame(interaction.guildId, interaction.user.id, interaction.user.username, bet);
        if (payload.error) {
            await interaction.reply({ content: payload.error, ephemeral: true }).catch(() => {});
        } else {
            await interaction.update(payload).catch(() => {});
        }
        return true;
    }

    const game = activePokerDice.get(interaction.user.id);
    if (!game) {
        await interaction.reply({ content: '⚠️ Ván Xí Ngầu Poker này không phải của bạn hoặc đã kết thúc!', ephemeral: true }).catch(() => {});
        return true;
    }

    if (id.startsWith('mg_pdice_hold_')) {
        if (game.rerolled) {
            await interaction.deferUpdate().catch(() => {});
            return true;
        }
        const idx = Number(id.replace('mg_pdice_hold_', ''));
        if (idx >= 0 && idx < 5) {
            game.held[idx] = !game.held[idx];
        }
        await interaction.update(renderPokerDicePayload(game)).catch(() => {});
        return true;
    }

    if (id === 'mg_pdice_reroll') {
        if (game.rerolled) {
            await interaction.reply({ content: '⚠️ Bạn đã dùng lượt đổ lại rồi!', ephemeral: true }).catch(() => {});
            return true;
        }
        game.rerolled = true;
        for (let i = 0; i < 5; i++) {
            if (!game.held[i]) {
                game.dice[i] = rollDie();
            }
        }
        await interaction.update(renderPokerDicePayload(game)).catch(() => {});
        return true;
    }

    if (id === 'mg_pdice_stand') {
        await interaction.update(settlePokerDice(game)).catch(() => {});
        return true;
    }

    return false;
}

module.exports = {
    startPokerDiceGame,
    handlePokerDiceButton
};