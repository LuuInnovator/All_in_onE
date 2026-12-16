const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require('discord.js');
const { getPlayerProfile } = require('./minigames/dbBridge');
const { startGuessSongGame, handleGuessSongButton } = require('./minigames/guessSong');
const { startBlackjackGame, handleBlackjackButton } = require('./minigames/blackjack');
const { startBossRaid, handleBossRaidButton } = require('./minigames/bossRaid');
const { openFortuneGame, handleFortuneButton } = require('./minigames/wheel');

const minigameCommandData = new SlashCommandBuilder()
    .setName('minigame')
    .setDescription('🕹️ Mở khu vui chơi Mini-Game kiếm Vàng & EXP!')
    .addStringOption(opt =>
        opt.setName('tro_choi')
            .setDescription('Chọn nhanh trò chơi muốn mở')
            .setRequired(false)
            .addChoices(
                { name: '🎵 Đoán Tên Bài Hát / Ca Sĩ', value: 'quiz' },
                { name: '🃏 Xì Dách Hoàng Gia', value: 'blackjack' },
                { name: '🐉 Săn Boss Âm Nhạc (Co-op)', value: 'raid' },
                { name: '🎰 Tài Xỉu & Vòng Quay', value: 'fortune' }
            )
    )
    .addIntegerOption(opt =>
        opt.setName('cuoc')
            .setDescription('Số Vàng đặt cược (mặc định 200 Vàng)')
            .setMinValue(50)
            .setMaxValue(50000)
            .setRequired(false)
    );

function createArcadeHubPayload(guildId, userId, username, bet = 200) {
    const user = getPlayerProfile(guildId, userId, username);
    const cleanBet = Math.max(50, Math.min(50000, Math.floor(Number(bet) || 200)));

    const embed = new EmbedBuilder()
        .setColor('#00E5FF')
        .setTitle('🕹️ TRUNG TÂM MINI-GAME & GIẢI TRÍ ALL-IN-ONE')
        .setDescription(
            `Chào mừng <@${userId}> đến với khu giải trí kiếm Vàng & EXP!\n` +
            `💰 Số dư hiện tại: **${user.gold.toLocaleString()} Vàng** • Cấp độ: **Lv.${user.level}**\n\n` +
            `1️⃣ **🎵 Đoán Bài Hát:** Miễn phí vé vào — đoán đúng nhận tới **350 Vàng**.\n` +
            `2️⃣ **🃏 Xì Dách Hoàng Gia:** Cược **${cleanBet.toLocaleString()} Vàng** — Xì Bàng ăn **x2.5**.\n` +
            `3️⃣ **🐉 Săn Boss Ma Âm:** Miễn phí — cả server hợp lực đánh Boss chia kho báu.\n` +
            `4️⃣ **🎰 Tài Xỉu & Vòng Quay:** Cược **${cleanBet.toLocaleString()} Vàng** — nổ hũ tới **x4.0**.`
        )
        .setFooter({ text: 'Bấm một nút bên dưới để bắt đầu ngay!' });

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('mg_hub_quiz')
            .setLabel('🎵 Đoán Bài Hát')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(`mg_hub_bj_${cleanBet}`)
            .setLabel('🃏 Xì Dách')
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId('mg_hub_raid')
            .setLabel('🐉 Săn Boss')
            .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
            .setCustomId(`mg_hub_fortune_${cleanBet}`)
            .setLabel('🎰 Tài Xỉu / Quay')
            .setStyle(ButtonStyle.Secondary)
    );

    return { embeds: [embed], components: [row] };
}

async function handleMinigameCommand(interaction) {
    const choice = interaction.options?.getString('tro_choi') || '';
    const bet = interaction.options?.getInteger('cuoc') || 200;

    let payload;
    if (choice === 'quiz') {
        payload = startGuessSongGame(interaction);
    } else if (choice === 'blackjack') {
        payload = startBlackjackGame(interaction, bet);
    } else if (choice === 'raid') {
        payload = startBossRaid(interaction);
    } else if (choice === 'fortune') {
        payload = openFortuneGame(interaction, bet);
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
    const match = content.match(/^!(?:minigame|game|mg)(?:\s+(\S+))?(?:\s+(\d+))?$/i);
    if (!match) return false;

    const sub = (match[1] || '').toLowerCase();
    const bet = Number(match[2]) || 200;

    const pseudoInteraction = {
        guildId: message.guild.id,
        channelId: message.channel.id,
        user: message.author,
        _sentMsg: null,
        async editReply(data) {
            if (this._sentMsg) return this._sentMsg.edit(data);
        }
    };

    let payload;
    if (sub === 'quiz' || sub === 'nhac') {
        payload = startGuessSongGame(pseudoInteraction);
    } else if (sub === 'bj' || sub === 'xidach') {
        payload = startBlackjackGame(pseudoInteraction, bet);
    } else if (sub === 'boss' || sub === 'raid') {
        payload = startBossRaid(pseudoInteraction);
    } else if (sub === 'taixiu' || sub === 'quay') {
        payload = openFortuneGame(pseudoInteraction, bet);
    } else {
        payload = createArcadeHubPayload(message.guild.id, message.author.id, message.author.username, bet);
    }

    if (payload.error) {
        await message.reply(payload.error).catch(() => {});
        return true;
    }

    pseudoInteraction._sentMsg = await message.channel.send(payload).catch(() => null);
    return true;
}

async function handleMinigameInteraction(interaction) {
    const id = interaction.customId || '';
    if (!id.startsWith('mg_')) return false;

    if (id === 'mg_hub_home') {
        const payload = createArcadeHubPayload(interaction.guildId, interaction.user.id, interaction.user.username, 200);
        await interaction.update(payload).catch(() => {});
        return true;
    }

    if (id === 'mg_hub_quiz') {
        const payload = startGuessSongGame(interaction);
        if (payload.error) {
            await interaction.reply({ content: payload.error, ephemeral: true }).catch(() => {});
        } else {
            await interaction.update(payload).catch(() => {});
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

    if (id === 'mg_hub_raid') {
        const payload = startBossRaid(interaction);
        if (payload.error) {
            await interaction.reply({ content: payload.error, ephemeral: true }).catch(() => {});
        } else {
            await interaction.update(payload).catch(() => {});
        }
        return true;
    }

    if (id.startsWith('mg_hub_fortune_')) {
        const bet = Number(id.replace('mg_hub_fortune_', '')) || 200;
        const payload = openFortuneGame(interaction, bet);
        await interaction.update(payload).catch(() => {});
        return true;
    }

    if (await handleGuessSongButton(interaction)) return true;
    if (await handleBlackjackButton(interaction)) return true;
    if (await handleBossRaidButton(interaction)) return true;
    if (await handleFortuneButton(interaction)) return true;

    return false;
}

module.exports = {
    minigameCommandData,
    createArcadeHubPayload,
    handleMinigameCommand,
    handleMinigameMessage,
    handleMinigameInteraction
};