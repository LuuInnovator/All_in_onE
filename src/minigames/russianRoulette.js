const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { spendGold, rewardPlayer } = require('./dbBridge');

const activeRooms = new Map();

function renderLobbyPayload(room) {
    const playerList = room.players.map((p, i) => `${i + 1}. <@${p.userId}>`).join('\n');
    const totalPot = room.bet * room.players.length;

    const embed = new EmbedBuilder()
        .setColor('#FF6D00')
        .setTitle(`🔫 CÒ QUAY SINH TỬ • Vé vào: ${room.bet.toLocaleString()} Vàng`)
        .setDescription(
            `Ổ đạn **6 viên** chỉ có **1 viên đạn thật**!\n` +
            `• Người sống sót cuối cùng ẵm trọn quỹ thưởng **${totalPot.toLocaleString()} Vàng**.\n` +
            `• Có thể bấm **🤖 Đấu Với Bot** ngay nếu muốn chơi solo (Thắng ăn **x1.9**).\n\n` +
            `👥 **Danh sách đã vào bàn (${room.players.length}/5):**\n${playerList}`
        )
        .setFooter({ text: 'Chờ thêm người hoặc chủ phòng bấm Bắt đầu / Đấu với Bot!' });

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('mg_rr_join')
            .setLabel(`🎟️ Tham Gia (${room.bet.toLocaleString()})`)
            .setStyle(ButtonStyle.Primary)
            .setDisabled(room.players.length >= 5),
        new ButtonBuilder()
            .setCustomId('mg_rr_start')
            .setLabel('▶️ Bắt Đầu (2+)')
            .setStyle(ButtonStyle.Success)
            .setDisabled(room.players.length < 2),
        new ButtonBuilder()
            .setCustomId('mg_rr_bot')
            .setLabel('🤖 Đấu Bot (1v1)')
            .setStyle(ButtonStyle.Danger)
            .setDisabled(room.players.length !== 1),
        new ButtonBuilder()
            .setCustomId('mg_rr_cancel')
            .setLabel('🏳️ Hủy Bàn')
            .setStyle(ButtonStyle.Secondary)
    );

    return { embeds: [embed], components: [row] };
}

function renderGamePayload(room, finishedText = null) {
    const alive = room.players.filter(p => p.alive);
    const current = alive[room.turnIndex % alive.length];
    const chambersLeft = 6 - room.chamberIndex;

    const statusLines = room.players.map(p => {
        const tag = p.isBot ? '🤖 **Nhà Cái Bot**' : `<@${p.userId}>`;
        return `${p.alive ? '🟢' : '💀'} ${tag}${p.alive && current?.userId === p.userId && !finishedText ? ' ⬅️ **Đang cầm súng**' : ''}`;
    });

    const embed = new EmbedBuilder()
        .setColor(finishedText ? '#00E676' : '#D50000')
        .setTitle(`🔫 CÒ QUAY SINH TỬ • Quỹ Thưởng: ${room.pot.toLocaleString()} Vàng`)
        .setDescription(
            `${statusLines.join('\n')}\n\n` +
            `📜 **Diễn biến:**\n${room.logs.slice(-4).join('\n')}\n\n` +
            (finishedText || `🎯 Tỉ lệ trúng đạn lượt này: **1/${chambersLeft}** • Đến lượt ${current.isBot ? '🤖 Nhà Cái Bot' : `<@${current.userId}>`}!`)
        );

    if (finishedText) {
        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`mg_hub_rr_${room.bet}`)
                .setLabel(`🔄 Mở bàn mới (${room.bet.toLocaleString()} Vàng)`)
                .setStyle(ButtonStyle.Success),
            new ButtonBuilder()
                .setCustomId(`mg_hub_home_${room.bet}`)
                .setLabel('🕹️ Menu Mini-Game')
                .setStyle(ButtonStyle.Secondary)
        );
        return { embeds: [embed], components: [row] };
    }

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('mg_rr_fire')
            .setLabel('🔫 Bóp Cò!')
            .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
            .setCustomId('mg_rr_spin')
            .setLabel('🔄 Xoay Ổ Đạn (1 lần/người)')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(Boolean(current?.spunOnce))
    );

    return { embeds: [embed], components: [row] };
}

function advanceTurnOrFinish(room) {
    const alive = room.players.filter(p => p.alive);
    if (alive.length <= 1) {
        if (room.timer) clearTimeout(room.timer);
        activeRooms.delete(room.channelId);

        const winner = alive[0];
        if (!winner || winner.isBot) {
            return renderGamePayload(room, '🤖 **Nhà Cái Bot sống sót!** Toàn bộ tiền cược thuộc về nhà cái.');
        }

        const { user } = rewardPlayer(room.guildId, winner.userId, winner.username, {
            gold: room.pot,
            exp: 40
        });

        return renderGamePayload(
            room,
            `🏆 **NGƯỜI SỐNG SÓT DUY NHẤT: <@${winner.userId}>!**\n` +
            `• Nhận trọn quỹ thưởng: **+${room.pot.toLocaleString()} Vàng** & **+40 EXP**\n` +
            `• Số dư hiện tại: **${user.gold.toLocaleString()} Vàng**`
        );
    }

    room.turnIndex = (room.turnIndex + 1) % alive.length;
    const nextPlayer = alive[room.turnIndex];

    if (nextPlayer && nextPlayer.isBot) {
        const hit = room.chamberIndex === room.bulletPos;
        room.chamberIndex += 1;
        if (hit) {
            nextPlayer.alive = false;
            room.logs.push('💥 **PẰNG!!** 🤖 Nhà Cái Bot đã bóp cò trúng viên đạn thật!');
            return advanceTurnOrFinish(room);
        } else {
            room.logs.push('😮‍💨 *Cạch!* 🤖 Nhà Cái Bot thoát chết trong gang tấc!');
            room.turnIndex = (room.turnIndex + 1) % room.players.filter(p => p.alive).length;
        }
    }

    return renderGamePayload(room);
}

function prepareRouletteLobby(interaction, betAmount = 200) {
    const channelId = interaction.channelId;
    if (activeRooms.has(channelId)) {
        return { error: '🔫 Kênh này đang có một bàn Cò Quay hoạt động, hãy tham gia bàn hiện tại!' };
    }

    const cleanBet = Math.max(50, Math.min(50000, Math.floor(Number(betAmount) || 200)));
    const spend = spendGold(interaction.guildId, interaction.user.id, interaction.user.username, cleanBet);
    if (!spend.ok) {
        return {
            error: `❌ Bạn không đủ **${cleanBet.toLocaleString()} Vàng** để mở bàn Cò Quay (Hiện có: **${spend.balance.toLocaleString()} Vàng**).`
        };
    }

    const room = {
        guildId: interaction.guildId,
        channelId,
        hostId: interaction.user.id,
        bet: cleanBet,
        pot: cleanBet,
        state: 'lobby',
        players: [
            { userId: interaction.user.id, username: interaction.user.username, alive: true, spunOnce: false, isBot: false }
        ],
        bulletPos: Math.floor(Math.random() * 6),
        chamberIndex: 0,
        turnIndex: 0,
        logs: [],
        timer: null
    };

    const payload = renderLobbyPayload(room);
    const commit = editFn => {
        if (activeRooms.has(channelId)) return;
        room.timer = setTimeout(async () => {
            const r = activeRooms.get(channelId);
            if (!r) return;
            activeRooms.delete(channelId);
            if (r.state === 'lobby') {
                for (const p of r.players) {
                    if (!p.isBot) rewardPlayer(r.guildId, p.userId, p.username, { gold: r.bet, exp: 0 });
                }
            }
            try {
                await editFn({
                    content: '⌛ Bàn Cò Quay quá thời gian chờ nên đã tự động đóng và hoàn lại Vàng!',
                    embeds: [],
                    components: []
                });
            } catch (_) {}
        }, 60000);
        activeRooms.set(channelId, room);
    };

    return { payload, commit };
}

async function handleRouletteButton(interaction) {
    const id = interaction.customId || '';
    if (!id.startsWith('mg_rr_')) return false;

    const room = activeRooms.get(interaction.channelId);
    if (!room) {
        await interaction.reply({ content: '⌛ Bàn Cò Quay này đã kết thúc!', ephemeral: true }).catch(() => {});
        return true;
    }

    if (id === 'mg_rr_cancel') {
        if (room.state !== 'lobby' || interaction.user.id !== room.hostId) {
            await interaction.reply({ content: '⚠️ Chỉ chủ bàn mới có thể hủy phòng chờ!', ephemeral: true }).catch(() => {});
            return true;
        }
        if (room.timer) clearTimeout(room.timer);
        activeRooms.delete(interaction.channelId);
        for (const p of room.players) {
            if (!p.isBot) rewardPlayer(room.guildId, p.userId, p.username, { gold: room.bet, exp: 0 });
        }
        await interaction.update({
            content: `🏳️ Chủ bàn <@${room.hostId}> đã đóng bàn Cò Quay và hoàn lại **${room.bet.toLocaleString()} Vàng** cho người tham gia.`,
            embeds: [],
            components: []
        }).catch(() => {});
        return true;
    }

    if (id === 'mg_rr_join') {
        if (room.state !== 'lobby') {
            await interaction.reply({ content: '⚠️ Ván đấu đã bắt đầu rồi!', ephemeral: true }).catch(() => {});
            return true;
        }
        if (room.players.some(p => p.userId === interaction.user.id)) {
            await interaction.reply({ content: '✅ Bạn đã ở trong bàn này rồi!', ephemeral: true }).catch(() => {});
            return true;
        }
        if (room.players.length >= 5) {
            await interaction.reply({ content: '⚠️ Bàn đã đủ tối đa 5 người!', ephemeral: true }).catch(() => {});
            return true;
        }

        const spend = spendGold(room.guildId, interaction.user.id, interaction.user.username, room.bet);
        if (!spend.ok) {
            await interaction.reply({
                content: `❌ Bạn cần **${room.bet.toLocaleString()} Vàng** để tham gia (Hiện có: **${spend.balance.toLocaleString()} Vàng**)!`,
                ephemeral: true
            }).catch(() => {});
            return true;
        }

        room.players.push({
            userId: interaction.user.id,
            username: interaction.user.username,
            alive: true,
            spunOnce: false,
            isBot: false
        });
        room.pot = room.bet * room.players.length;
        await interaction.update(renderLobbyPayload(room)).catch(() => {});
        return true;
    }

    if (id === 'mg_rr_bot') {
        if (room.state !== 'lobby' || interaction.user.id !== room.hostId) {
            await interaction.reply({ content: '⚠️ Chỉ chủ bàn mới có thể bắt đầu đấu với Bot!', ephemeral: true }).catch(() => {});
            return true;
        }
        room.players.push({ userId: 'bot', username: 'Nhà Cái Bot', alive: true, spunOnce: true, isBot: true });
        room.pot = Math.floor(room.bet * 1.9);
        room.state = 'playing';
        room.logs.push('🤖 **Nhà Cái Bot** đã bước vào bàn đấu 1v1!');
        await interaction.update(renderGamePayload(room)).catch(() => {});
        return true;
    }

    if (id === 'mg_rr_start') {
        if (room.state !== 'lobby' || interaction.user.id !== room.hostId) {
            await interaction.reply({ content: '⚠️ Chỉ chủ bàn mới có thể bấm Bắt Đầu!', ephemeral: true }).catch(() => {});
            return true;
        }
        if (room.players.length < 2) {
            await interaction.reply({ content: '⚠️ Cần ít nhất 2 người chơi để bắt đầu!', ephemeral: true }).catch(() => {});
            return true;
        }
        room.state = 'playing';
        room.logs.push('🔫 Ổ đạn đã được nạp 1 viên đạn thật. Trò chơi bắt đầu!');
        await interaction.update(renderGamePayload(room)).catch(() => {});
        return true;
    }

    if (room.state !== 'playing') {
        await interaction.deferUpdate().catch(() => {});
        return true;
    }

    const alive = room.players.filter(p => p.alive);
    const current = alive[room.turnIndex % alive.length];
    if (!current || current.userId !== interaction.user.id) {
        await interaction.reply({ content: '⏳ Chưa tới lượt của bạn!', ephemeral: true }).catch(() => {});
        return true;
    }

    if (id === 'mg_rr_spin') {
        if (current.spunOnce) {
            await interaction.reply({ content: '⚠️ Bạn đã dùng lượt xoay ổ đạn rồi!', ephemeral: true }).catch(() => {});
            return true;
        }
        current.spunOnce = true;
        const remaining = Math.max(1, 6 - room.chamberIndex);
        room.bulletPos = room.chamberIndex + Math.floor(Math.random() * remaining);
        room.logs.push(`🔄 **${current.username}** đã xoay lại ổ đạn!`);
        await interaction.update(renderGamePayload(room)).catch(() => {});
        return true;
    }

    if (id === 'mg_rr_fire') {
        const hit = room.chamberIndex === room.bulletPos;
        room.chamberIndex += 1;

        if (hit) {
            current.alive = false;
            room.logs.push(`💥 **PẰNG!!** **${current.username}** đã trúng viên đạn thật và bị loại!`);
            const aliveAfter = room.players.filter(p => p.alive);
            if (aliveAfter.length <= 1) {
                await interaction.update(advanceTurnOrFinish(room)).catch(() => {});
            } else {
                room.turnIndex = room.turnIndex % aliveAfter.length;
                const nextP = aliveAfter[room.turnIndex];
                if (nextP?.isBot) {
                    await interaction.update(advanceTurnOrFinish(room)).catch(() => {});
                } else {
                    await interaction.update(renderGamePayload(room)).catch(() => {});
                }
            }
        } else {
            room.logs.push(`😮‍💨 *Cạch!* **${current.username}** may mắn thoát nạn!`);
            await interaction.update(advanceTurnOrFinish(room)).catch(() => {});
        }
        return true;
    }

    return false;
}

module.exports = {
    prepareRouletteLobby,
    handleRouletteButton
};