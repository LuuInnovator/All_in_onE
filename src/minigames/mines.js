const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { spendGold, rewardPlayer, getPlayerProfile } = require('./dbBridge');

const activeMines = new Map();
const TOTAL_TILES = 12;
const BOMB_COUNT = 3;
const GAME_TTL_MS = 5 * 60 * 1000;

function cleanupExpiredMines() {
    const now = Date.now();
    for (const [uid, g] of activeMines.entries()) {
        if (now - g.createdAt > GAME_TTL_MS) {
            activeMines.delete(uid);
        }
    }
}

function calcMinesMultiplier(safeOpened) {
    if (safeOpened <= 0) return 1.0;
    let mult = 1.0;
    for (let i = 0; i < safeOpened; i++) {
        const remTiles = TOTAL_TILES - i;
        const remSafe = TOTAL_TILES - BOMB_COUNT - i;
        mult *= (remTiles / remSafe) * 0.97;
    }
    return Number(mult.toFixed(2));
}

function generateBombSet() {
    const indices = Array.from({ length: TOTAL_TILES }, (_, i) => i);
    for (let i = indices.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    return new Set(indices.slice(0, BOMB_COUNT));
}

function renderMinesPayload(game, status = 'playing', boomTile = -1, resultSummary = '') {
    const isFinished = status !== 'playing';
    const currentMult = calcMinesMultiplier(game.revealed.size);
    const currentPayout = Math.floor(game.bet * currentMult);
    const nextMult = calcMinesMultiplier(game.revealed.size + 1);

    const color = status === 'won' ? '#00E676' : status === 'lost' ? '#FF5252' : '#00E5FF';

    const embed = new EmbedBuilder()
        .setColor(color)
        .setTitle(`💣 DÒ MÌN KHO BÁU • Cược: ${game.bet.toLocaleString()} Vàng`)
        .setDescription(
            isFinished
                ? resultSummary
                : `• Bàn cờ **12 ô** có giấu **${BOMB_COUNT} quả bom** 💣 và **${TOTAL_TILES - BOMB_COUNT} viên Kim Cương** 💎.\n` +
                  `• Đã mở: **${game.revealed.size}/${TOTAL_TILES - BOMB_COUNT}** ô an toàn\n` +
                  `• Hệ số hiện tại: **x${currentMult}** (**${currentPayout.toLocaleString()} Vàng**) • Ô tiếp theo: **x${nextMult}**`
        );

    const rows = [];
    for (let r = 0; r < 3; r++) {
        const row = new ActionRowBuilder();
        for (let c = 0; c < 4; c++) {
            const idx = r * 4 + c;
            const isRevealed = game.revealed.has(idx);
            const isBomb = game.bombs.has(idx);

            let label = '❓';
            let style = ButtonStyle.Secondary;
            let disabled = isFinished;

            if (isRevealed) {
                label = '💎';
                style = ButtonStyle.Success;
                disabled = true;
            } else if (isFinished && isBomb) {
                label = idx === boomTile ? '💥' : '💣';
                style = ButtonStyle.Danger;
            } else if (isFinished) {
                label = '💎';
                style = ButtonStyle.Secondary;
            }

            row.addComponents(
                new ButtonBuilder()
                    .setCustomId(`mg_mine_tile_${idx}`)
                    .setLabel(label)
                    .setStyle(style)
                    .setDisabled(disabled)
            );
        }
        rows.push(row);
    }

    if (isFinished) {
        rows.push(
            new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`mg_mine_again_${game.bet}`)
                    .setLabel(`🔄 Chơi lại (${game.bet.toLocaleString()} Vàng)`)
                    .setStyle(ButtonStyle.Success),
                new ButtonBuilder()
                    .setCustomId(`mg_hub_home_${game.bet}`)
                    .setLabel('🕹️ Menu Mini-Game')
                    .setStyle(ButtonStyle.Secondary)
            )
        );
    } else {
        rows.push(
            new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId('mg_mine_cashout')
                    .setLabel(`💰 Thu Tiền (${currentPayout.toLocaleString()} Vàng)`)
                    .setStyle(ButtonStyle.Primary)
                    .setDisabled(game.revealed.size === 0),
                new ButtonBuilder()
                    .setCustomId('mg_mine_abort')
                    .setLabel('🏳️ Hủy bàn (Hoàn Vàng)')
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(game.revealed.size > 0)
            )
        );
    }

    return { embeds: [embed], components: rows };
}

function startMinesGame(interaction, betAmount = 200) {
    cleanupExpiredMines();
    if (activeMines.has(interaction.user.id)) {
        return { error: '⚠️ Bạn đang có một bàn Dò Mìn chưa kết thúc! Hãy mở tiếp hoặc bấm Thu Tiền trước.' };
    }

    const cleanBet = Math.max(50, Math.min(50000, Math.floor(Number(betAmount) || 200)));
    const spend = spendGold(interaction.guildId, interaction.user.id, interaction.user.username, cleanBet);
    if (!spend.ok) {
        return {
            error: `❌ Bạn không đủ Vàng để cược **${cleanBet.toLocaleString()} Vàng** (Hiện có: **${spend.balance.toLocaleString()} Vàng**).`
        };
    }

    const game = {
        guildId: interaction.guildId,
        userId: interaction.user.id,
        username: interaction.user.username,
        bet: cleanBet,
        bombs: generateBombSet(),
        revealed: new Set(),
        createdAt: Date.now()
    };

    activeMines.set(interaction.user.id, game);
    return renderMinesPayload(game);
}

async function handleMinesButton(interaction) {
    const id = interaction.customId || '';
    if (!id.startsWith('mg_mine_')) return false;

    if (id.startsWith('mg_mine_again_')) {
        const bet = Number(id.replace('mg_mine_again_', '')) || 200;
        const payload = startMinesGame(interaction, bet);
        if (payload.error) {
            await interaction.reply({ content: payload.error, ephemeral: true }).catch(() => {});
        } else {
            await interaction.update(payload).catch(() => {});
        }
        return true;
    }

    const game = activeMines.get(interaction.user.id);
    if (!game) {
        await interaction.reply({ content: '⚠️ Bàn dò mìn này không phải của bạn hoặc đã kết thúc!', ephemeral: true }).catch(() => {});
        return true;
    }

    if (id === 'mg_mine_abort') {
        if (game.revealed.size > 0) {
            await interaction.reply({ content: '⚠️ Bạn đã mở ô rồi, hãy bấm Thu Tiền!', ephemeral: true }).catch(() => {});
            return true;
        }
        activeMines.delete(interaction.user.id);
        const { user } = rewardPlayer(game.guildId, game.userId, game.username, { gold: game.bet, exp: 0 });
        await interaction.update({
            content: `🏳️ Đã hủy bàn Dò Mìn và hoàn lại **${game.bet.toLocaleString()} Vàng** (Số dư: **${user.gold.toLocaleString()} Vàng**).`,
            embeds: [],
            components: []
        }).catch(() => {});
        return true;
    }

    if (id === 'mg_mine_cashout') {
        activeMines.delete(interaction.user.id);
        const mult = calcMinesMultiplier(game.revealed.size);
        const payout = Math.floor(game.bet * mult);
        const expGain = 15 + game.revealed.size * 5;
        const { user } = rewardPlayer(game.guildId, game.userId, game.username, { gold: payout, exp: expGain });

        const msg = `💰 **CHỐT LỜI THÀNH CÔNG (x${mult})!**\n` +
            `• Nhận về: **+${payout.toLocaleString()} Vàng** & **+${expGain} EXP**\n` +
            `• Số dư: **${user.gold.toLocaleString()} Vàng**`;

        await interaction.update(renderMinesPayload(game, 'won', -1, msg)).catch(() => {});
        return true;
    }

    if (id.startsWith('mg_mine_tile_')) {
        const tileIdx = Number(id.replace('mg_mine_tile_', ''));
        if (isNaN(tileIdx) || tileIdx < 0 || tileIdx >= TOTAL_TILES || game.revealed.has(tileIdx)) {
            await interaction.deferUpdate().catch(() => {});
            return true;
        }

        if (game.bombs.has(tileIdx)) {
            activeMines.delete(interaction.user.id);
            const user = getPlayerProfile(game.guildId, game.userId, game.username);
            const msg = `💥 **BÙM! BẠN ĐÃ DẪM PHẢI BOM!**\n` +
                `• Mất **${game.bet.toLocaleString()} Vàng** tiền cược.\n` +
                `• Số dư: **${user.gold.toLocaleString()} Vàng**`;
            await interaction.update(renderMinesPayload(game, 'lost', tileIdx, msg)).catch(() => {});
            return true;
        }

        game.revealed.add(tileIdx);
        const maxSafe = TOTAL_TILES - BOMB_COUNT;

        if (game.revealed.size >= maxSafe) {
            activeMines.delete(interaction.user.id);
            const mult = calcMinesMultiplier(maxSafe);
            const payout = Math.floor(game.bet * mult);
            const { user } = rewardPlayer(game.guildId, game.userId, game.username, { gold: payout, exp: 80 });
            const msg = `👑 **PHÁ ĐẢO TOÀN BỘ BÀN CỜ (x${mult})!**\n` +
                `• Nhận thưởng tối đa: **+${payout.toLocaleString()} Vàng** & **+80 EXP**\n` +
                `• Số dư: **${user.gold.toLocaleString()} Vàng**`;
            await interaction.update(renderMinesPayload(game, 'won', -1, msg)).catch(() => {});
            return true;
        }

        await interaction.update(renderMinesPayload(game)).catch(() => {});
        return true;
    }

    return false;
}

module.exports = {
    startMinesGame,
    handleMinesButton
};