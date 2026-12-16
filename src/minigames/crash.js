const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { spendGold, rewardPlayer, getPlayerProfile } = require('./dbBridge');

const activeCrash = new Map();

function generateCrashPoint() {
    const r = Math.random();
    if (r < 0.04) return 1.00;
    const raw = 0.96 / (1 - r);
    return Number(Math.min(25.0, Math.max(1.01, raw)).toFixed(2));
}

function buildRocketBar(mult) {
    const steps = Math.min(10, Math.max(1, Math.floor(Math.log2(mult + 0.5) * 2.5)));
    return `${'▬'.repeat(steps)}🚀${'▫'.repeat(Math.max(0, 10 - steps))}`;
}

function renderCrashPayload(game, status = 'flying', resultNote = '') {
    const currentWin = Math.floor(game.bet * game.multiplier);
    const color = status === 'cashed' ? '#00E676' : status === 'crashed' ? '#FF5252' : '#FF9100';

    const embed = new EmbedBuilder()
        .setColor(color)
        .setTitle(`🚀 PHI THUYỀN NHÂN HỆ SỐ • Cược: ${game.bet.toLocaleString()} Vàng`)
        .setDescription(
            `👤 Phi công: <@${game.userId}>\n` +
            `### ${buildRocketBar(game.multiplier)} **x${game.multiplier.toFixed(2)}**\n` +
            (status === 'flying'
                ? `💰 Tiền thưởng hiện tại: **${currentWin.toLocaleString()} Vàng**\n⚡ *Bấm **Nhảy Dù Chốt Lời** trước khi phi thuyền phát nổ!*`
                : resultNote)
        );

    if (status !== 'flying') {
        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`mg_crash_again_${game.bet}`)
                .setLabel(`🔄 Bay tiếp (${game.bet.toLocaleString()} Vàng)`)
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
            .setCustomId('mg_crash_cashout')
            .setLabel(`💰 Nhảy Dù Chốt Lời (${currentWin.toLocaleString()} Vàng)`)
            .setStyle(ButtonStyle.Success)
    );

    return { embeds: [embed], components: [row] };
}

function prepareCrashGame(guildId, userId, username, betAmount = 200) {
    if (activeCrash.has(userId)) {
        return { error: '⚠️ Bạn đang có một chuyến bay chưa kết thúc! Hãy bấm Nhảy Dù Chốt Lời trước.' };
    }

    const cleanBet = Math.max(50, Math.min(50000, Math.floor(Number(betAmount) || 200)));
    const spend = spendGold(guildId, userId, username, cleanBet);
    if (!spend.ok) {
        return {
            error: `❌ Bạn không đủ **${cleanBet.toLocaleString()} Vàng** để phóng phi thuyền (Hiện có: **${spend.balance.toLocaleString()} Vàng**).`
        };
    }

    const game = {
        guildId,
        userId,
        username,
        bet: cleanBet,
        multiplier: 1.00,
        crashPoint: generateCrashPoint(),
        interval: null
    };

    const payload = renderCrashPayload(game, 'flying');

    const commit = editFn => {
        if (activeCrash.has(userId)) return;

        game.interval = setInterval(async () => {
            const g = activeCrash.get(userId);
            if (!g) return;

            const step = 0.14 + g.multiplier * 0.09;
            g.multiplier = Number((g.multiplier + step).toFixed(2));

            if (g.multiplier >= g.crashPoint) {
                clearInterval(g.interval);
                activeCrash.delete(userId);

                const user = getPlayerProfile(g.guildId, g.userId, g.username);
                const note =
                    `💥 **BÙM!! PHI THUYỀN NỔ TUNG TẠI x${g.crashPoint.toFixed(2)}!**\n` +
                    `• Bạn chưa kịp nhảy dù nên mất **${g.bet.toLocaleString()} Vàng**.\n` +
                    `• Số dư hiện tại: **${user.gold.toLocaleString()} Vàng**`;

                try {
                    await editFn(renderCrashPayload({ ...g, multiplier: g.crashPoint }, 'crashed', note));
                } catch (_) {}
                return;
            }

            try {
                await editFn(renderCrashPayload(g, 'flying'));
            } catch (_) {
                clearInterval(g.interval);
                activeCrash.delete(userId);
            }
        }, 1600);

        activeCrash.set(userId, game);
    };

    return { payload, commit };
}

async function handleCrashButton(interaction) {
    const id = interaction.customId || '';
    if (!id.startsWith('mg_crash_')) return false;

    if (id.startsWith('mg_crash_again_')) {
        const bet = Number(id.replace('mg_crash_again_', '')) || 200;
        const res = prepareCrashGame(interaction.guildId, interaction.user.id, interaction.user.username, bet);
        if (res.error) {
            await interaction.reply({ content: res.error, ephemeral: true }).catch(() => {});
        } else {
            const msg = await interaction.update({ ...res.payload, fetchReply: true }).catch(() => null);
            res.commit(data => (msg ? msg.edit(data) : interaction.editReply(data)));
        }
        return true;
    }

    if (id === 'mg_crash_cashout') {
        const game = activeCrash.get(interaction.user.id);
        if (!game) {
            await interaction.reply({ content: '💥 Chuyến bay này đã phát nổ hoặc không phải của bạn!', ephemeral: true }).catch(() => {});
            return true;
        }

        clearInterval(game.interval);
        activeCrash.delete(interaction.user.id);

        const payout = Math.floor(game.bet * game.multiplier);
        const expGain = Math.min(80, 15 + Math.floor(game.multiplier * 8));
        const { user } = rewardPlayer(game.guildId, game.userId, game.username, {
            gold: payout,
            exp: expGain
        });

        const note =
            `🪂 **NHẢY DÙ AN TOÀN TẠI x${game.multiplier.toFixed(2)}!** *(Điểm nổ thực tế: x${game.crashPoint.toFixed(2)})*\n` +
            `• Nhận về: **+${payout.toLocaleString()} Vàng** & **+${expGain} EXP**\n` +
            `• Số dư hiện tại: **${user.gold.toLocaleString()} Vàng**`;

        await interaction.update(renderCrashPayload(game, 'cashed', note)).catch(() => {});
        return true;
    }

    return false;
}

module.exports = {
    prepareCrashGame,
    handleCrashButton
};