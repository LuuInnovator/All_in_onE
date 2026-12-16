const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require('discord.js');
const { getPlayerProfile } = require('./minigames/dbBridge');
const { openTaiXiuBoard, playTaiXiuRound, handleTaiXiuButton } = require('./minigames/taixiu');
const { normalizeMascotKey, openBauCuaBoard, playBauCuaRound, handleBauCuaButton } = require('./minigames/baucua');
const { openPvpOpponentPicker, createPvpChallenge, handlePvpInteraction } = require('./minigames/rpsPvp');
const { prepareGuessSongGame, handleGuessSongButton } = require('./minigames/guessSong');
const { startBlackjackGame, handleBlackjackButton } = require('./minigames/blackjack');
const { startMinesGame, handleMinesButton } = require('./minigames/mines');
const { startHigherLowerGame, handleHigherLowerButton } = require('./minigames/higherLower');
const { prepareRouletteLobby, handleRouletteButton } = require('./minigames/russianRoulette');
const { prepareWordScrambleGame, handleWordScrambleButton } = require('./minigames/wordScramble');
const { prepareCrashGame, handleCrashButton } = require('./minigames/crash');
const { playSlotSpin, handleSlotButton } = require('./minigames/slotMachine');
const { startPokerDiceGame, handlePokerDiceButton } = require('./minigames/pokerDice');
const { prepareGoldRain } = require('./socialMusicFeatures');

const minigameCommandData = new SlashCommandBuilder()
    .setName('minigame')
    .setDescription('🕹️ Mở khu vui chơi 12 Mini-Game kiếm Vàng & EXP!')
    .addStringOption(opt =>
        opt.setName('tro_choi')
            .setDescription('Chọn nhanh trò chơi muốn mở')
            .setRequired(false)
            .addChoices(
                { name: '🎲 Tài Xỉu', value: 'taixiu' },
                { name: '🍐 Bầu Cua', value: 'baucua' },
                { name: '✂️ Oẳn Tù Tì PvP', value: 'pvp' },
                { name: '🚀 Phi Thuyền Nhân Hệ Số (Crash)', value: 'crash' },
                { name: '🎰 Máy Xèng Hoàng Kim 777', value: 'slot' },
                { name: '🎲 Xí Ngầu Poker 5 Viên', value: 'pokerdice' },
                { name: '🎵 Đoán Tên Bài Hát / Ca Sĩ', value: 'quiz' },
                { name: '🔤 Giải Mã Từ Khóa', value: 'word' },
                { name: '🃏 Xì Dách Hoàng Gia', value: 'blackjack' },
                { name: '💣 Dò Mìn Kho Báu', value: 'mines' },
                { name: '📈 Cao Hay Thấp (Hi-Lo)', value: 'hilo' },
                { name: '🔫 Cò Quay Sinh Tử', value: 'roulette' }
            )
    )
    .addIntegerOption(opt =>
        opt.setName('cuoc')
            .setDescription('Số Vàng đặt cược (mặc định 200 Vàng)')
            .setMinValue(20)
            .setMaxValue(50000)
            .setRequired(false)
    );

function createArcadeHubPayload(guildId, userId, username, bet = 200) {
    const user = getPlayerProfile(guildId, userId, username);
    const cleanBet = Math.max(20, Math.min(50000, Math.floor(Number(bet) || 200)));

    const embed = new EmbedBuilder()
        .setColor('#00E5FF')
        .setTitle('🕹️ TRUNG TÂM 12 MINI-GAME ALL-IN-ONE')
        .setDescription(
            `Chào mừng <@${userId}> • Số dư: **${user.gold.toLocaleString()} Vàng** • Cấp độ: **Lv.${user.level}**\n` +
            `💵 Mức cược đang chọn: **${cleanBet.toLocaleString()} Vàng**\n\n` +
            `**🎲 Dân gian, PvP & Phi Thuyền:**\n` +
            `• **🎲 Tài Xỉu** (\`/taixiu\`) • **🍐 Bầu Cua** (\`/baucua\`) • **✂️ PvP Oẳn Tù Tì** (\`/pvp\`) • **🚀 Phi Thuyền** (tới x25).\n\n` +
            `**🎰 Máy Xèng & Đấu Trí:**\n` +
            `• **🎰 Máy Xèng 777** (x15) • **🎲 Xí Ngầu Poker** (x6) • **🎵 Đoán Nhạc** (Miễn phí) • **🔤 Giải Mã Từ** (Miễn phí).\n\n` +
            `**💰 Sòng bài & Sinh tồn:**\n` +
            `• **🃏 Xì Dách** (x2.5) • **💣 Dò Mìn** (tới x38) • **📈 Cao Thấp** • **🔫 Cò Quay (Solo/Phòng)**.`
        )
        .setFooter({ text: 'Bấm chọn trò chơi bên dưới hoặc đổi mức cược ở hàng nút cuối!' });

    const row1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`mg_hub_tx_${cleanBet}`)
            .setLabel('🎲 Tài Xỉu')
            .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
            .setCustomId(`mg_hub_bc_${cleanBet}`)
            .setLabel('🍐 Bầu Cua')
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(`mg_hub_pvp_${cleanBet}`)
            .setLabel('✂️ PvP Oẳn Tù Tì')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(`mg_hub_crash_${cleanBet}`)
            .setLabel('🚀 Phi Thuyền')
            .setStyle(ButtonStyle.Danger)
    );

    const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`mg_hub_slot_${cleanBet}`)
            .setLabel('🎰 Máy Xèng 777')
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(`mg_hub_pdice_${cleanBet}`)
            .setLabel('🎲 Xí Ngầu Poker')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId('mg_hub_quiz')
            .setLabel('🎵 Đoán Nhạc')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId('mg_hub_word')
            .setLabel('🔤 Giải Mã Từ')
            .setStyle(ButtonStyle.Primary)
    );

    const row3 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`mg_hub_bj_${cleanBet}`)
            .setLabel('🃏 Xì Dách')
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(`mg_hub_mine_${cleanBet}`)
            .setLabel('💣 Dò Mìn')
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(`mg_hub_hilo_${cleanBet}`)
            .setLabel('📈 Cao Thấp')
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(`mg_hub_rr_${cleanBet}`)
            .setLabel('🔫 Cò Quay')
            .setStyle(ButtonStyle.Danger)
    );

    const row4 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('mg_hub_bet_200')
            .setLabel('🪙 Cược 200')
            .setStyle(cleanBet === 200 ? ButtonStyle.Primary : ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId('mg_hub_bet_1000')
            .setLabel('🪙 Cược 1,000')
            .setStyle(cleanBet === 1000 ? ButtonStyle.Primary : ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId('mg_hub_bet_5000')
            .setLabel('💎 Cược 5,000')
            .setStyle(cleanBet === 5000 ? ButtonStyle.Primary : ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId(`mg_hub_rain_${Math.max(200, cleanBet)}`)
            .setLabel('🌧️ Thả Mưa Vàng')
            .setStyle(ButtonStyle.Secondary)
    );

    return { embeds: [embed], components: [row1, row2, row3, row4] };
}

async function handleMinigameCommand(interaction) {
    if (!interaction.guildId) {
        return interaction.reply({ content: '❌ Lệnh mini-game chỉ sử dụng được trong máy chủ!', ephemeral: true });
    }

    const cmd = interaction.commandName;

    if (cmd === 'taixiu') {
        const cua = interaction.options.getString('cua');
        const tien = interaction.options.getInteger('tien_cuoc');
        const payload = playTaiXiuRound(interaction.guildId, interaction.user.id, interaction.user.username, cua, tien);
        if (payload.error) return interaction.reply({ content: payload.error, ephemeral: true });
        return interaction.reply(payload);
    }

    if (cmd === 'baucua') {
        const linhVat = interaction.options.getString('linh_vat');
        const tien = interaction.options.getInteger('tien_cuoc');
        const payload = playBauCuaRound(interaction.guildId, interaction.user.id, interaction.user.username, linhVat, tien);
        if (payload.error) return interaction.reply({ content: payload.error, ephemeral: true });
        return interaction.reply(payload);
    }

    if (cmd === 'pvp') {
        const doiThu = interaction.options.getUser('doi_thu');
        const tien = interaction.options.getInteger('tien_cuoc');
        const res = createPvpChallenge(interaction.guildId, interaction.user, doiThu, tien);
        if (res.error) return interaction.reply({ content: res.error, ephemeral: true });
        const msg = await interaction.reply({ ...res.payload, fetchReply: true });
        res.commit(data => msg.edit(data));
        return;
    }

    const choice = interaction.options?.getString('tro_choi') || '';
    const bet = interaction.options?.getInteger('cuoc') || 200;

    if (choice === 'crash') {
        const res = prepareCrashGame(interaction.guildId, interaction.user.id, interaction.user.username, bet);
        if (res.error) return interaction.reply({ content: res.error, ephemeral: true });
        const msg = await interaction.reply({ ...res.payload, fetchReply: true });
        res.commit(data => msg.edit(data));
        return;
    }

    if (choice === 'quiz') {
        const res = prepareGuessSongGame(interaction.channelId);
        if (res.error) return interaction.reply({ content: res.error, ephemeral: true });
        const msg = await interaction.reply({ ...res.payload, fetchReply: true });
        res.commit(data => msg.edit(data));
        return;
    }

    if (choice === 'word') {
        const res = prepareWordScrambleGame(interaction.channelId);
        if (res.error) return interaction.reply({ content: res.error, ephemeral: true });
        const msg = await interaction.reply({ ...res.payload, fetchReply: true });
        res.commit(data => msg.edit(data));
        return;
    }

    if (choice === 'roulette') {
        const res = prepareRouletteLobby(interaction, bet);
        if (res.error) return interaction.reply({ content: res.error, ephemeral: true });
        const msg = await interaction.reply({ ...res.payload, fetchReply: true });
        res.commit(data => msg.edit(data));
        return;
    }

    let payload;
    if (choice === 'taixiu') {
        payload = openTaiXiuBoard(interaction.guildId, interaction.user.id, interaction.user.username, bet);
    } else if (choice === 'baucua') {
        payload = openBauCuaBoard(interaction.guildId, interaction.user.id, interaction.user.username, bet);
    } else if (choice === 'pvp') {
        payload = openPvpOpponentPicker(interaction.guildId, interaction.user.id, interaction.user.username, bet);
    } else if (choice === 'slot') {
        payload = playSlotSpin(interaction.guildId, interaction.user.id, interaction.user.username, bet);
    } else if (choice === 'pokerdice') {
        payload = startPokerDiceGame(interaction.guildId, interaction.user.id, interaction.user.username, bet);
    } else if (choice === 'blackjack') {
        payload = startBlackjackGame(interaction, bet);
    } else if (choice === 'mines') {
        payload = startMinesGame(interaction, bet);
    } else if (choice === 'hilo') {
        payload = startHigherLowerGame(interaction, bet);
    } else {
        payload = createArcadeHubPayload(interaction.guildId, interaction.user.id, interaction.user.username, bet);
    }

    if (payload.error) {
        return interaction.reply({ content: payload.error, ephemeral: true });
    }
    return interaction.reply(payload);
}

async function handleMinigameMessage(message) {
    if (!message || message.author?.bot || !message.guild) return false;
    const content = String(message.content || '').trim();

    const txMatch = content.match(/^!(?:taixiu|tx)(?:\s+(tai|xiu|tài|xỉu))?(?:\s+(\d+))?$/i);
    if (txMatch) {
        const rawSide = (txMatch[1] || '').toLowerCase();
        const bet = Number(txMatch[2]) || 200;
        if (!rawSide) {
            await message.channel.send(openTaiXiuBoard(message.guild.id, message.author.id, message.author.username, bet)).catch(() => {});
            return true;
        }
        const side = rawSide.startsWith('t') ? 'tai' : 'xiu';
        const payload = playTaiXiuRound(message.guild.id, message.author.id, message.author.username, side, bet);
        if (payload.error) await message.reply(payload.error).catch(() => {});
        else await message.channel.send(payload).catch(() => {});
        return true;
    }

    const bcMatch = content.match(/^!(?:baucua|bc)(?:\s+(\S+))?(?:\s+(\d+))?$/i);
    if (bcMatch) {
        const rawMascot = bcMatch[1] || '';
        const bet = Number(bcMatch[2]) || 200;
        if (!rawMascot) {
            await message.channel.send(openBauCuaBoard(message.guild.id, message.author.id, message.author.username, bet)).catch(() => {});
            return true;
        }
        const mascot = normalizeMascotKey(rawMascot);
        const payload = playBauCuaRound(message.guild.id, message.author.id, message.author.username, mascot || rawMascot, bet);
        if (payload.error) await message.reply(payload.error).catch(() => {});
        else await message.channel.send(payload).catch(() => {});
        return true;
    }

    const pvpMatch = content.match(/^!(?:pvp|ott)(?:\s+<@!?(\d+)>)?(?:\s+(\d+))?$/i);
    if (pvpMatch) {
        const targetUser = message.mentions?.users?.first();
        const bet = Number(pvpMatch[2]) || 50;
        if (!targetUser) {
            await message.channel.send(openPvpOpponentPicker(message.guild.id, message.author.id, message.author.username, bet)).catch(() => {});
            return true;
        }
        const res = createPvpChallenge(message.guild.id, message.author, targetUser, bet);
        if (res.error) {
            await message.reply(res.error).catch(() => {});
            return true;
        }
        const sent = await message.channel.send(res.payload).catch(() => null);
        if (sent) res.commit(data => sent.edit(data));
        return true;
    }

    const match = content.match(/^!(?:minigame|game|mg)(?:\s+(\S+))?(?:\s+(\d+))?$/i);
    if (!match) return false;

    const sub = (match[1] || '').toLowerCase();
    const bet = Number(match[2]) || 200;

    const pseudoInteraction = {
        guildId: message.guild.id,
        channelId: message.channel.id,
        user: message.author
    };

    if (sub === 'crash' || sub === 'phithuyen') {
        const res = prepareCrashGame(message.guild.id, message.author.id, message.author.username, bet);
        if (res.error) {
            await message.reply(res.error).catch(() => {});
            return true;
        }
        const sent = await message.channel.send(res.payload).catch(() => null);
        if (sent) res.commit(data => sent.edit(data));
        return true;
    }

    if (sub === 'quiz' || sub === 'nhac') {
        const res = prepareGuessSongGame(message.channel.id);
        if (res.error) {
            await message.reply(res.error).catch(() => {});
            return true;
        }
        const sent = await message.channel.send(res.payload).catch(() => null);
        if (sent) res.commit(data => sent.edit(data));
        return true;
    }

    if (sub === 'word' || sub === 'tu' || sub === 'giaima') {
        const res = prepareWordScrambleGame(message.channel.id);
        if (res.error) {
            await message.reply(res.error).catch(() => {});
            return true;
        }
        const sent = await message.channel.send(res.payload).catch(() => null);
        if (sent) res.commit(data => sent.edit(data));
        return true;
    }

    if (sub === 'rr' || sub === 'coquay') {
        const res = prepareRouletteLobby(pseudoInteraction, bet);
        if (res.error) {
            await message.reply(res.error).catch(() => {});
            return true;
        }
        const sent = await message.channel.send(res.payload).catch(() => null);
        if (sent) res.commit(data => sent.edit(data));
        return true;
    }

    let payload;
    if (sub === 'tx' || sub === 'taixiu') {
        payload = openTaiXiuBoard(message.guild.id, message.author.id, message.author.username, bet);
    } else if (sub === 'bc' || sub === 'baucua') {
        payload = openBauCuaBoard(message.guild.id, message.author.id, message.author.username, bet);
    } else if (sub === 'pvp' || sub === 'ott') {
        payload = openPvpOpponentPicker(message.guild.id, message.author.id, message.author.username, bet);
    } else if (sub === 'slot' || sub === 'xeng') {
        payload = playSlotSpin(message.guild.id, message.author.id, message.author.username, bet);
    } else if (sub === 'poker' || sub === 'pokerdice' || sub === 'xingau') {
        payload = startPokerDiceGame(message.guild.id, message.author.id, message.author.username, bet);
    } else if (sub === 'bj' || sub === 'xidach') {
        payload = startBlackjackGame(pseudoInteraction, bet);
    } else if (sub === 'mine' || sub === 'domin') {
        payload = startMinesGame(pseudoInteraction, bet);
    } else if (sub === 'hilo' || sub === 'caothap') {
        payload = startHigherLowerGame(pseudoInteraction, bet);
    } else {
        payload = createArcadeHubPayload(message.guild.id, message.author.id, message.author.username, bet);
    }

    if (payload.error) {
        await message.reply(payload.error).catch(() => {});
        return true;
    }

    await message.channel.send(payload).catch(() => {});
    return true;
}

async function handleMinigameInteraction(interaction) {
    const id = interaction.customId || '';
    if (!id.startsWith('mg_')) return false;

    if (!interaction.guildId) {
        await interaction.reply({ content: '❌ Chỉ thao tác được trong máy chủ!', ephemeral: true }).catch(() => {});
        return true;
    }

    if (id === 'mg_hub_home' || id.startsWith('mg_hub_home_')) {
        const bet = Number(id.replace('mg_hub_home_', '')) || 200;
        const payload = createArcadeHubPayload(interaction.guildId, interaction.user.id, interaction.user.username, bet);
        await interaction.update(payload).catch(() => {});
        return true;
    }

    if (id.startsWith('mg_hub_bet_')) {
        const bet = Number(id.replace('mg_hub_bet_', '')) || 200;
        const payload = createArcadeHubPayload(interaction.guildId, interaction.user.id, interaction.user.username, bet);
        await interaction.update(payload).catch(() => {});
        return true;
    }

    if (id.startsWith('mg_hub_rain_')) {
        const bet = Math.max(200, Number(id.replace('mg_hub_rain_', '')) || 200);
        const res = prepareGoldRain(interaction.guildId, interaction.channelId, interaction.user, bet);
        if (res.error) {
            await interaction.reply({ content: res.error, ephemeral: true }).catch(() => {});
        } else {
            const msg = await interaction.reply({ ...res.payload, fetchReply: true }).catch(() => null);
            res.commit(data => (msg ? msg.edit(data) : interaction.editReply(data)));
        }
        return true;
    }

    if (id.startsWith('mg_hub_tx_')) {
        const bet = Number(id.replace('mg_hub_tx_', '')) || 200;
        const payload = openTaiXiuBoard(interaction.guildId, interaction.user.id, interaction.user.username, bet);
        await interaction.update(payload).catch(() => {});
        return true;
    }

    if (id.startsWith('mg_hub_bc_')) {
        const bet = Number(id.replace('mg_hub_bc_', '')) || 200;
        const payload = openBauCuaBoard(interaction.guildId, interaction.user.id, interaction.user.username, bet);
        await interaction.update(payload).catch(() => {});
        return true;
    }

    if (id.startsWith('mg_hub_pvp_')) {
        const bet = Number(id.replace('mg_hub_pvp_', '')) || 200;
        const payload = openPvpOpponentPicker(interaction.guildId, interaction.user.id, interaction.user.username, bet);
        await interaction.update(payload).catch(() => {});
        return true;
    }

    if (id.startsWith('mg_hub_crash_')) {
        const bet = Number(id.replace('mg_hub_crash_', '')) || 200;
        const res = prepareCrashGame(interaction.guildId, interaction.user.id, interaction.user.username, bet);
        if (res.error) {
            await interaction.reply({ content: res.error, ephemeral: true }).catch(() => {});
        } else {
            const msg = await interaction.update({ ...res.payload, fetchReply: true }).catch(() => null);
            res.commit(data => (msg ? msg.edit(data) : interaction.editReply(data)));
        }
        return true;
    }

    if (id.startsWith('mg_hub_slot_')) {
        const bet = Number(id.replace('mg_hub_slot_', '')) || 200;
        const payload = playSlotSpin(interaction.guildId, interaction.user.id, interaction.user.username, bet);
        if (payload.error) {
            await interaction.reply({ content: payload.error, ephemeral: true }).catch(() => {});
        } else {
            await interaction.update(payload).catch(() => {});
        }
        return true;
    }

    if (id.startsWith('mg_hub_pdice_')) {
        const bet = Number(id.replace('mg_hub_pdice_', '')) || 200;
        const payload = startPokerDiceGame(interaction.guildId, interaction.user.id, interaction.user.username, bet);
        if (payload.error) {
            await interaction.reply({ content: payload.error, ephemeral: true }).catch(() => {});
        } else {
            await interaction.update(payload).catch(() => {});
        }
        return true;
    }

    if (id === 'mg_hub_quiz') {
        const res = prepareGuessSongGame(interaction.channelId);
        if (res.error) {
            await interaction.reply({ content: res.error, ephemeral: true }).catch(() => {});
        } else {
            const msg = await interaction.update({ ...res.payload, fetchReply: true }).catch(() => null);
            res.commit(data => (msg ? msg.edit(data) : interaction.editReply(data)));
        }
        return true;
    }

    if (id === 'mg_hub_word') {
        const res = prepareWordScrambleGame(interaction.channelId);
        if (res.error) {
            await interaction.reply({ content: res.error, ephemeral: true }).catch(() => {});
        } else {
            const msg = await interaction.update({ ...res.payload, fetchReply: true }).catch(() => null);
            res.commit(data => (msg ? msg.edit(data) : interaction.editReply(data)));
        }
        return true;
    }

    if (id.startsWith('mg_hub_bj_')) {
        const bet = Number(id.replace('mg_hub_bj_', '')) || 200;
        const payload = startBlackjackGame(interaction, bet);
        if (payload.error) {
            await interaction.reply({ content: payload.error, ephemeral: true }).catch(() => {});
        } else {
            await interaction.update(payload).catch(() => {});
        }
        return true;
    }

    if (id.startsWith('mg_hub_mine_')) {
        const bet = Number(id.replace('mg_hub_mine_', '')) || 200;
        const payload = startMinesGame(interaction, bet);
        if (payload.error) {
            await interaction.reply({ content: payload.error, ephemeral: true }).catch(() => {});
        } else {
            await interaction.update(payload).catch(() => {});
        }
        return true;
    }

    if (id.startsWith('mg_hub_hilo_')) {
        const bet = Number(id.replace('mg_hub_hilo_', '')) || 200;
        const payload = startHigherLowerGame(interaction, bet);
        if (payload.error) {
            await interaction.reply({ content: payload.error, ephemeral: true }).catch(() => {});
        } else {
            await interaction.update(payload).catch(() => {});
        }
        return true;
    }

    if (id.startsWith('mg_hub_rr_')) {
        const bet = Number(id.replace('mg_hub_rr_', '')) || 200;
        const res = prepareRouletteLobby(interaction, bet);
        if (res.error) {
            await interaction.reply({ content: res.error, ephemeral: true }).catch(() => {});
        } else {
            const msg = await interaction.update({ ...res.payload, fetchReply: true }).catch(() => null);
            res.commit(data => (msg ? msg.edit(data) : interaction.editReply(data)));
        }
        return true;
    }

    if (await handleTaiXiuButton(interaction)) return true;
    if (await handleBauCuaButton(interaction)) return true;
    if (await handlePvpInteraction(interaction)) return true;
    if (await handleCrashButton(interaction)) return true;
    if (await handleSlotButton(interaction)) return true;
    if (await handlePokerDiceButton(interaction)) return true;
    if (await handleGuessSongButton(interaction)) return true;
    if (await handleWordScrambleButton(interaction)) return true;
    if (await handleBlackjackButton(interaction)) return true;
    if (await handleMinesButton(interaction)) return true;
    if (await handleHigherLowerButton(interaction)) return true;
    if (await handleRouletteButton(interaction)) return true;

    return false;
}

module.exports = {
    minigameCommandData,
    createArcadeHubPayload,
    handleMinigameCommand,
    handleMinigameMessage,
    handleMinigameInteraction
};