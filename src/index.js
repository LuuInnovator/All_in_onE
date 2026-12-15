require('dotenv').config();
const {
    Client,
    GatewayIntentBits,
    REST,
    Routes,
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require('discord.js');

const { playSong, getQueue, cleanupQueue, createMusicControlButtons } = require('./musicManager');
const { getUser, saveDB } = require('./database');
const {
    buildProfileEmbed,
    handleHunt,
    handleMine,
    handleUpgrade,
    handleGacha,
    buildLeaderboardEmbed
} = require('./gameManager');

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildVoiceStates
    ]
});

const PREFIX = '!';

// Gắn userId vào customId để tránh người khác bấm nhầm bảng RPG của chủ sở hữu
function buildUserGameRows(userId) {
    const row1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`game_hunt:${userId}`).setLabel('⚔️ Săn Quái').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(`game_mine:${userId}`).setLabel('⛏️ Đào Khoáng').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`game_heal:${userId}`).setLabel('🧪 Hồi Máu (50🪙)').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`game_daily:${userId}`).setLabel('🎁 Điểm Danh').setStyle(ButtonStyle.Secondary)
    );

    const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`game_upgrade_wp:${userId}`).setLabel('🔨 Rèn Vũ Khí').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`game_upgrade_ar:${userId}`).setLabel('🛡️ Rèn Giáp').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`game_gacha:${userId}`).setLabel('🎰 Vòng Quay (100🪙)').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`game_top:${userId}`).setLabel('🏆 BXH Server').setStyle(ButtonStyle.Success)
    );

    return [row1, row2];
}

const slashCommands = [
    new SlashCommandBuilder()
        .setName('play')
        .setDescription('🎶 Phát nhạc từ YouTube (tên bài hát hoặc link)')
        .addStringOption(opt => opt.setName('bai_hat').setDescription('Tên bài hát hoặc URL').setRequired(true)),
    new SlashCommandBuilder()
        .setName('rpg')
        .setDescription('⚔️ Mở bảng điều khiển cày cuốc RPG, săn quái, rèn đồ & mini-game'),
    new SlashCommandBuilder()
        .setName('taixiu')
        .setDescription('🎲 Chơi Tài Xỉu đặt cược bằng Vàng')
        .addStringOption(opt =>
            opt.setName('cua')
                .setDescription('Chọn Tài hoặc Xỉu')
                .setRequired(true)
                .addChoices({ name: 'Tài (11-18)', value: 'tai' }, { name: 'Xỉu (3-10)', value: 'xiu' })
        )
        .addIntegerOption(opt => opt.setName('tien_cuoc').setDescription('Số vàng muốn cược').setRequired(true).setMinValue(10)),
    new SlashCommandBuilder()
        .setName('top')
        .setDescription('🏆 Xem bảng xếp hạng cày cuốc của máy chủ'),
    new SlashCommandBuilder()
        .setName('help')
        .setDescription('📖 Xem hướng dẫn toàn bộ tính năng Âm nhạc & Cày cuốc')
].map(cmd => cmd.toJSON());

client.once('clientReady', async () => {
    console.log(`✅ Bot đã đăng nhập với tên: ${client.user.tag}`);
    console.log(`🌍 Đang hoạt động trên ${client.guilds.cache.size} máy chủ!`);

    const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
    try {
        await rest.put(Routes.applicationCommands(process.env.CLIENT_ID), { body: slashCommands });
        console.log('🚀 Đã đồng bộ Slash Commands toàn cầu thành công!');
    } catch (err) {
        console.error('Lỗi đăng ký Slash Commands:', err);
    }
});

function playTaiXiu(guildId, member, choice, bet) {
    const u = getUser(guildId, member.id, member.user.username);
    if (isNaN(bet) || bet < 10) return { content: '❌ Số vàng cược tối thiểu là **10 🪙**!' };
    if (u.gold < bet) return { content: `❌ Bạn không đủ vàng! Hiện có: **${u.gold.toLocaleString()} 🪙**.` };

    const d1 = Math.floor(Math.random() * 6) + 1;
    const d2 = Math.floor(Math.random() * 6) + 1;
    const d3 = Math.floor(Math.random() * 6) + 1;
    const total = d1 + d2 + d3;
    const result = total >= 11 ? 'tai' : 'xiu';
    const resultText = result === 'tai' ? 'TÀI' : 'XỈU';
    const won = choice === result;

    if (won) u.gold += bet;
    else u.gold -= bet;
    saveDB();

    return {
        embeds: [
            new EmbedBuilder()
                .setColor(won ? '#2ECC71' : '#E74C3C')
                .setTitle(`🎲 SÒNG BẠC TÀI XỈU • KẾT QUẢ: ${resultText} (${total} ĐIỂM)`)
                .setDescription(
                    `Xúc xắc: **[ ${d1} ] - [ ${d2} ] - [ ${d3} ]**\n` +
                    `Bạn chọn: **${choice === 'tai' ? 'TÀI' : 'XỈU'}** | Cược: **${bet.toLocaleString()} 🪙**\n\n` +
                    (won
                        ? `🎉 **THẮNG LỚN!** Bạn nhận được **+${bet.toLocaleString()} 🪙** (Tổng: **${u.gold.toLocaleString()} 🪙**)`
                        : `💸 **THUA CUỘC!** Bạn mất **-${bet.toLocaleString()} 🪙** (Còn lại: **${u.gold.toLocaleString()} 🪙**)`)
                )
        ]
    };
}

function buildHelpEmbed() {
    return new EmbedBuilder()
        .setColor('#5865F2')
        .setTitle('✨ HƯỚNG DẪN SỬ DỤNG BOT ÂM NHẠC & CÀY CUỐC ĐA NĂNG')
        .setDescription('Bot hỗ trợ đầy đủ **Slash Command (`/`)** và **Lệnh nhanh (`!`)**, hoạt động độc lập trên mọi máy chủ!')
        .addFields(
            {
                name: '🎶 Hệ Thống Âm Nhạc Chất Lượng Cao',
                value:
                    '• `/play <tên bài/link>` hoặc `!p <tên bài/link>`: Phát nhạc YouTube.\n' +
                    '• **Bảng điều khiển nút bấm trực quan**: Tạm dừng, Bỏ qua, Lặp 1 bài / Toàn bộ, Xem hàng đợi, Dừng nhạc.\n' +
                    '• **Đặc quyền nghe nhạc**: Treo kênh thoại nghe nhạc tự động nhận **+15 EXP & +25 Vàng mỗi phút**!'
            },
            {
                name: '⚔️ Hệ Thống Cày Cuốc RPG & Mini-Game',
                value:
                    '• `/rpg` hoặc `!rpg`: Mở giao diện hồ sơ & nút bấm cày cuốc (Săn quái, Đào khoáng, Rèn vũ khí/giáp, Vòng quay may mắn, Hồi máu, Điểm danh).\n' +
                    '• `/taixiu <tai/xiu> <tiền>` hoặc `!tx <tai/xiu> <tiền>`: Thử vận may Tài Xỉu.\n' +
                    '• `/top` hoặc `!top`: Bảng xếp hạng cao thủ tại máy chủ.'
            }
        )
        .setFooter({ text: 'Mời bot vào bất kỳ server nào đều dùng được ngay lập tức!' });
}

client.on('interactionCreate', async interaction => {
    if (!interaction.guild) return;

    if (interaction.isChatInputCommand()) {
        const { commandName } = interaction;

        if (commandName === 'play') {
            const voiceChannel = interaction.member.voice.channel;
            if (!voiceChannel) return interaction.reply({ content: '🔊 Bạn cần vào một kênh thoại trước khi mở nhạc!', ephemeral: true });
            const query = interaction.options.getString('bai_hat');
            await interaction.reply(`🔍 Đang tìm kiếm: **${query}**...`);
            await playSong(interaction.guild, interaction.channel, voiceChannel, query, interaction.member);
        } else if (commandName === 'rpg') {
            const embed = buildProfileEmbed(interaction.guild.id, interaction.member);
            const rows = buildUserGameRows(interaction.member.id);
            await interaction.reply({ embeds: [embed], components: rows });
        } else if (commandName === 'taixiu') {
            const choice = interaction.options.getString('cua');
            const bet = interaction.options.getInteger('tien_cuoc');
            await interaction.reply(playTaiXiu(interaction.guild.id, interaction.member, choice, bet));
        } else if (commandName === 'top') {
            await interaction.reply({ embeds: [buildLeaderboardEmbed(interaction.guild)] });
        } else if (commandName === 'help') {
            await interaction.reply({ embeds: [buildHelpEmbed()] });
        }
    }

    if (interaction.isButton()) {
        const id = interaction.customId;

        // --- Nút điều khiển nhạc ---
        if (id.startsWith('music_')) {
            const queue = getQueue(interaction.guild.id);
            if (!queue) return interaction.reply({ content: '❌ Hiện không có bài hát nào đang phát!', ephemeral: true });

            if (!interaction.member.voice.channel || interaction.member.voice.channel.id !== queue.voiceChannel.id) {
                return interaction.reply({ content: '🔊 Bạn phải ở cùng kênh thoại với bot mới dùng được nút điều khiển!', ephemeral: true });
            }

            if (id === 'music_pause_resume') {
                if (queue.isPaused) {
                    queue.player.unpause();
                    queue.isPaused = false;
                } else {
                    queue.player.pause();
                    queue.isPaused = true;
                }
                const row = createMusicControlButtons(queue.isPaused, queue.loop);
                await interaction.update({ components: [row] });
            } else if (id === 'music_skip') {
                queue.player.stop();
                await interaction.reply({ content: '⏭️ Đã bỏ qua bài hát hiện tại!', ephemeral: true });
            } else if (id === 'music_loop') {
                queue.loop = queue.loop === 'off' ? 'song' : queue.loop === 'song' ? 'queue' : 'off';
                const row = createMusicControlButtons(queue.isPaused, queue.loop);
                await interaction.update({ components: [row] });
            } else if (id === 'music_queue') {
                const list = queue.songs
                    .slice(0, 10)
                    .map((s, i) => `${i === 0 ? '▶️ **Đang phát:**' : `\`#${i}\``} ${s.title} (\`${s.duration}\`)`)
                    .join('\n');
                const qEmbed = new EmbedBuilder()
                    .setColor('#00E5FF')
                    .setTitle(`📜 Danh sách chờ (${queue.songs.length} bài)`)
                    .setDescription(list || 'Trống');
                await interaction.reply({ embeds: [qEmbed], ephemeral: true });
            } else if (id === 'music_stop') {
                cleanupQueue(interaction.guild.id);
                await interaction.update({ content: '⏹️ Đã dừng nhạc và ngắt kết nối!', embeds: [], components: [] });
            }
        }

        // --- Nút cày cuốc RPG (Chỉ chủ sở hữu bảng được bấm) ---
        if (id.startsWith('game_')) {
            const [action, ownerId] = id.split(':');
            if (ownerId && interaction.user.id !== ownerId) {
                return interaction.reply({
                    content: '⚠️ Đây là bảng điều khiển của người khác! Hãy gõ `/rpg` hoặc `!rpg` để mở bảng của riêng bạn.',
                    ephemeral: true
                });
            }

            const guildId = interaction.guild.id;
            const member = interaction.member;
            const rows = buildUserGameRows(member.id);

            if (action === 'game_hunt') {
                const res = handleHunt(guildId, member);
                if (res.content) return interaction.reply({ content: res.content, ephemeral: true });
                await interaction.update({ embeds: [buildProfileEmbed(guildId, member), res.embed], components: rows });
            } else if (action === 'game_mine') {
                const res = handleMine(guildId, member);
                if (res.content) return interaction.reply({ content: res.content, ephemeral: true });
                await interaction.update({ embeds: [buildProfileEmbed(guildId, member), res.embed], components: rows });
            } else if (action === 'game_heal') {
                const u = getUser(guildId, member.id, member.user.username);
                if (u.hp >= u.maxHp) return interaction.reply({ content: '❤️ Máu của bạn đã đầy rồi!', ephemeral: true });
                if (u.gold < 50) return interaction.reply({ content: '❌ Cần **50 🪙** để mua bình máu!', ephemeral: true });
                u.gold -= 50;
                u.hp = u.maxHp;
                saveDB();
                await interaction.update({ embeds: [buildProfileEmbed(guildId, member)], components: rows });
            } else if (action === 'game_daily') {
                const u = getUser(guildId, member.id, member.user.username);
                const now = Date.now();
                if (now - u.lastDaily < 86400000) {
                    const hours = Math.ceil((86400000 - (now - u.lastDaily)) / 3600000);
                    return interaction.reply({ content: `⏳ Bạn đã điểm danh hôm nay rồi! Quay lại sau **${hours} giờ**.`, ephemeral: true });
                }
                u.lastDaily = now;
                u.gold += 500;
                u.gem += 3;
                saveDB();
                const dailyEmbed = new EmbedBuilder()
                    .setColor('#2ECC71')
                    .setTitle('🎁 ĐIỂM DANH THÀNH CÔNG!')
                    .setDescription('Bạn nhận được quà hằng ngày: **+500 🪙 Vàng** và **+3 💎 Đá Quý**!');
                await interaction.update({ embeds: [buildProfileEmbed(guildId, member), dailyEmbed], components: rows });
            } else if (action === 'game_upgrade_wp' || action === 'game_upgrade_ar') {
                const res = handleUpgrade(guildId, member, action === 'game_upgrade_wp' ? 'wp' : 'ar');
                if (res.content) return interaction.reply({ content: res.content, ephemeral: true });
                await interaction.update({ embeds: [buildProfileEmbed(guildId, member), res.embed], components: rows });
            } else if (action === 'game_gacha') {
                const res = handleGacha(guildId, member);
                if (res.content) return interaction.reply({ content: res.content, ephemeral: true });
                await interaction.update({ embeds: [buildProfileEmbed(guildId, member), res.embed], components: rows });
            } else if (action === 'game_top') {
                await interaction.reply({ embeds: [buildLeaderboardEmbed(interaction.guild)], ephemeral: true });
            }
        }
    }
});

client.on('messageCreate', async message => {
    if (message.author.bot || !message.guild || !message.content.startsWith(PREFIX)) return;

    const args = message.content.slice(PREFIX.length).trim().split(/ +/);
    const cmd = args.shift().toLowerCase();

    if (cmd === 'p' || cmd === 'play') {
        const voiceChannel = message.member.voice.channel;
        if (!voiceChannel) return message.reply('🔊 Bạn cần vào một kênh thoại trước!');
        const query = args.join(' ');
        if (!query) return message.reply('⚠️ Hãy nhập tên bài hát hoặc link YouTube! Ví dụ: `!p Sơn Tùng MTP`');
        await playSong(message.guild, message.channel, voiceChannel, query, message.member);
    } else if (cmd === 'rpg' || cmd === 'game') {
        await message.reply({
            embeds: [buildProfileEmbed(message.guild.id, message.member)],
            components: buildUserGameRows(message.member.id)
        });
    } else if (cmd === 'tx' || cmd === 'taixiu') {
        const choice = args[0]?.toLowerCase();
        const bet = parseInt(args[1], 10);
        if (!['tai', 'xiu'].includes(choice) || isNaN(bet)) {
            return message.reply('⚠️ Cú pháp: `!tx <tai/xiu> <số_vàng>` (Ví dụ: `!tx tai 100`)');
        }
        await message.reply(playTaiXiu(message.guild.id, message.member, choice, bet));
    } else if (cmd === 'top' || cmd === 'bxh') {
        await message.reply({ embeds: [buildLeaderboardEmbed(message.guild)] });
    } else if (cmd === 'help') {
        await message.reply({ embeds: [buildHelpEmbed()] });
    }
});

client.login(process.env.DISCORD_TOKEN);