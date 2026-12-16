require('dotenv').config();
const fs = require('fs');
const path = require('path');
const {
    Client,
    GatewayIntentBits,
    REST,
    Routes,
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    PermissionsBitField
} = require('discord.js');
const { handleInteraction } = require('./handlers/interactionHandler');
const { handleMessage } = require('./handlers/messageHandler');
const {
    cleanupQueue,
    cleanupAllQueues,
    toggle247,
    setSleepTimer,
    handleMusicExtraInteraction
} = require('./musicManager');
const {
    minigameCommandData,
    wrapDeferredInteraction,
    handleMinigameCommand,
    handleMinigameMessage,
    handleMinigameInteraction
} = require('./minigameManager');
const {
    rainCommandData,
    voteMusicCommandData,
    songInfoCommandData,
    tempRoomCommandData,
    handleSocialMusicCommand,
    handleSocialMusicMessage,
    handleSocialMusicInteraction,
    handleTempVoiceStateUpdate
} = require('./socialMusicFeatures');
const { isGuildApproved, getApprovedGuilds, getAllGuilds, saveDB, flushDB } = require('./database');

const TOKEN = (process.env.DISCORD_TOKEN || '').trim();
if (!TOKEN) {
    console.error('❌ Thiếu DISCORD_TOKEN trong file .env!');
    process.exit(1);
}

// ==========================================
// BỘ LỌC PHÂN LUỒNG LỆNH THEO KÊNH (/kenhlenh)
// ==========================================
const RULES_FILE = path.join(__dirname, '..', 'data', 'channel_rules.json');
let channelRules = {};

function loadChannelRules() {
    try {
        if (fs.existsSync(RULES_FILE)) {
            channelRules = JSON.parse(fs.readFileSync(RULES_FILE, 'utf8')) || {};
        }
    } catch (_) {
        channelRules = {};
    }
}

function saveChannelRules() {
    try {
        const dir = path.dirname(RULES_FILE);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(RULES_FILE, JSON.stringify(channelRules, null, 2), 'utf8');
    } catch (err) {
        console.error('⚠️ Lỗi lưu channel_rules.json:', err.message);
    }
}

loadChannelRules();

const GROUP_LABELS = {
    nhac: '🎵 Âm Nhạc & Phòng Thoại',
    rpg: '⚔️ RPG & Tu Luyện',
    minigame: '🕹️ Mini-Game & Mưa Vàng',
    rpg_game: '⚔️🕹️ RPG + Mini-Game',
    tatca: '🌐 Tất Cả Lệnh Bot'
};

const SLASH_GROUPS = {
    play: 'nhac',
    autoplay: 'nhac',
    '247': 'nhac',
    hengio: 'nhac',
    filter: 'nhac',
    shuffle: 'nhac',
    seek: 'nhac',
    nowplaying: 'nhac',
    lyrics: 'nhac',
    volume: 'nhac',
    loop: 'nhac',
    skip: 'nhac',
    stop: 'nhac',
    queue: 'nhac',
    xoa: 'nhac',
    playlist: 'nhac',
    nhacinfo: 'nhac',
    binhchonnhac: 'nhac',
    phongnhac: 'nhac',

    rpg: 'rpg',
    danhhieu: 'rpg',
    nhiemvu: 'rpg',
    thanhtuu: 'rpg',
    tui: 'rpg',
    nhacdao: 'rpg',
    nhacnho: 'rpg',
    bang: 'rpg',
    dautruong: 'rpg',
    chuyenvang: 'rpg',
    boss: 'rpg',
    top: 'rpg',

    minigame: 'minigame',
    muavang: 'minigame',

    help: 'admin',
    duyetserver: 'admin',
    give: 'admin',
    kenhlenh: 'admin'
};

const PREFIX_GROUPS = {
    play: 'nhac',
    p: 'nhac',
    skip: 'nhac',
    stop: 'nhac',
    queue: 'nhac',
    q: 'nhac',
    np: 'nhac',
    nowplaying: 'nhac',
    lyrics: 'nhac',
    volume: 'nhac',
    vol: 'nhac',
    loop: 'nhac',
    seek: 'nhac',
    shuffle: 'nhac',
    filter: 'nhac',
    eq: 'nhac',
    autoplay: 'nhac',
    '247': 'nhac',
    hengio: 'nhac',
    xoa: 'nhac',
    playlist: 'nhac',
    pl: 'nhac',
    songinfo: 'nhac',
    nhacinfo: 'nhac',
    vote: 'nhac',
    binhchon: 'nhac',
    room: 'nhac',
    phongnhac: 'nhac',

    rpg: 'rpg',
    daily: 'rpg',
    diemdanh: 'rpg',
    hunt: 'rpg',
    san: 'rpg',
    mine: 'rpg',
    dao: 'rpg',
    fish: 'rpg',
    cau: 'rpg',
    heal: 'rpg',
    hoimau: 'rpg',
    danhhieu: 'rpg',
    nhiemvu: 'rpg',
    thanhtuu: 'rpg',
    tui: 'rpg',
    nhacdao: 'rpg',
    nhacnho: 'rpg',
    bang: 'rpg',
    dautruong: 'rpg',
    chuyenvang: 'rpg',
    boss: 'rpg',
    top: 'rpg',

    taixiu: 'minigame',
    tx: 'minigame',
    baucua: 'minigame',
    bc: 'minigame',
    pvp: 'minigame',
    ott: 'minigame',
    minigame: 'minigame',
    game: 'minigame',
    mg: 'minigame',
    muavang: 'minigame',
    rain: 'minigame'
};

function checkChannelPermission(guildId, channel, group) {
    if (!guildId || !channel || !group || group === 'admin') {
        return { allowed: true };
    }

    const gRules = channelRules[guildId];
    if (!gRules || !gRules.channels || Object.keys(gRules.channels).length === 0) {
        return { allowed: true };
    }

    const targetId = channel.isThread?.() && channel.parentId ? channel.parentId : channel.id;
    const assigned = gRules.channels[targetId];

    if (!assigned) {
        const allowedList = Object.entries(gRules.channels)
            .map(([chId, grp]) => `• <#${chId}> → **${GROUP_LABELS[grp] || grp}**`)
            .join('\n');
        return {
            allowed: false,
            reason: `⛔ Kênh này đã bị khóa lệnh bot! Vui lòng dùng đúng kênh đã phân chia:\n${allowedList}`
        };
    }

    if (assigned === 'tatca') return { allowed: true };
    if (assigned === 'rpg_game' && (group === 'rpg' || group === 'minigame')) return { allowed: true };
    if (assigned === group) return { allowed: true };

    const matchingChannels = Object.entries(gRules.channels)
        .filter(([, grp]) =>
            grp === 'tatca' ||
            grp === group ||
            (grp === 'rpg_game' && (group === 'rpg' || group === 'minigame'))
        )
        .map(([chId]) => `<#${chId}>`);

    const redirectNote = matchingChannels.length
        ? `\n👉 Hãy chuyển sang: ${matchingChannels.join(', ')}`
        : '';

    return {
        allowed: false,
        reason: `⛔ Kênh <#${targetId}> chỉ cho phép nhóm **${GROUP_LABELS[assigned] || assigned}**!${redirectNote}`
    };
}

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildVoiceStates
    ],
    rest: {
        timeout: 30000,
        retries: 3
    }
});

const commands = [
    new SlashCommandBuilder()
        .setName('kenhlenh')
        .setDescription('[Quản trị] Khóa & phân chia nhóm lệnh bot theo từng kênh chat')
        .addStringOption(o =>
            o.setName('hanh_dong')
                .setDescription('Thao tác cấu hình')
                .setRequired(true)
                .addChoices(
                    { name: '📌 Gán nhóm lệnh cho kênh', value: 'gan' },
                    { name: '🗑️ Gỡ bỏ kênh khỏi danh sách', value: 'xoa' },
                    { name: '📋 Xem danh sách kênh đang cấu hình', value: 'xem' },
                    { name: '🔄 Mở khóa toàn bộ (dùng mọi kênh)', value: 'reset' }
                )
        )
        .addStringOption(o =>
            o.setName('nhom_lenh')
                .setDescription('Nhóm lệnh được phép hoạt động tại kênh này')
                .setRequired(false)
                .addChoices(
                    { name: '⚔️🕹️ RPG + Mini-Game (Hợp cho #rpg)', value: 'rpg_game' },
                    { name: '🎵 Chỉ Âm Nhạc & Phòng Thoại (Hợp cho #âm-nhạc)', value: 'nhac' },
                    { name: '⚔️ Chỉ RPG & Tu Luyện', value: 'rpg' },
                    { name: '🕹️ Chỉ Mini-Game & Mưa Vàng', value: 'minigame' },
                    { name: '🌐 Tất cả lệnh bot', value: 'tatca' }
                )
        )
        .addChannelOption(o =>
            o.setName('kenh')
                .setDescription('Chọn kênh áp dụng (bỏ trống = kênh hiện tại)')
                .setRequired(false)
        ),
    new SlashCommandBuilder()
        .setName('play')
        .setDescription('Phát nhạc đa nguồn (tên bài, link SoundCloud/YouTube hoặc playlist)')
        .addStringOption(o => o.setName('bai_hat').setDescription('Tên bài hát hoặc URL (hỗ trợ tiền tố sc: / yt: / bc:)').setRequired(true)),
    new SlashCommandBuilder()
        .setName('autoplay')
        .setDescription('Bật/Tắt chế độ tự động phát bài liên quan khi hết hàng đợi'),
    new SlashCommandBuilder()
        .setName('247')
        .setDescription('Bật/Tắt chế độ treo phòng thoại 24/7 không tự rời phòng'),
    new SlashCommandBuilder()
        .setName('hengio')
        .setDescription('Hẹn giờ tự động tắt nhạc và rời phòng thoại')
        .addIntegerOption(o =>
            o.setName('phut')
                .setDescription('Số phút hẹn tắt (nhập 0 để hủy hẹn giờ)')
                .setRequired(true)
                .setMinValue(0)
                .setMaxValue(240)
        ),
    new SlashCommandBuilder()
        .setName('filter')
        .setDescription('Chọn hiệu ứng âm thanh EQ cho bài hát đang phát')
        .addStringOption(o =>
            o.setName('hieu_ung')
                .setDescription('Chế độ EQ')
                .setRequired(true)
                .addChoices(
                    { name: '🎛️ Tắt hiệu ứng (Cân bằng âm)', value: 'off' },
                    { name: '🔊 Bassboost', value: 'bassboost' },
                    { name: '💥 Super Bass', value: 'superbass' },
                    { name: '🎤 Vocal Clear (Rõ lời)', value: 'vocal' },
                    { name: '📻 Lo-Fi', value: 'lofi' },
                    { name: '⚡ Nightcore', value: 'nightcore' },
                    { name: '🌊 Slowed / Vaporwave', value: 'vaporwave' },
                    { name: '🌀 8D Audio', value: 'audio8d' }
                )
        ),
    new SlashCommandBuilder()
        .setName('shuffle')
        .setDescription('Xáo trộn ngẫu nhiên danh sách bài hát đang chờ'),
    new SlashCommandBuilder()
        .setName('seek')
        .setDescription('Tua bài hát hiện tại tới số giây mong muốn')
        .addIntegerOption(o => o.setName('giay').setDescription('Vị trí giây muốn tua tới').setRequired(true).setMinValue(0)),
    new SlashCommandBuilder()
        .setName('nowplaying')
        .setDescription('Hiển thị bảng điều khiển bài hát đang phát'),
    new SlashCommandBuilder()
        .setName('lyrics')
        .setDescription('Tìm lời bài hát đang phát hoặc theo tên')
        .addStringOption(o => o.setName('ten_bai').setDescription('Tên bài hát cần tìm lời').setRequired(false)),
    new SlashCommandBuilder()
        .setName('volume')
        .setDescription('Điều chỉnh âm lượng trình phát nhạc (10% - 200%)')
        .addIntegerOption(o => o.setName('muc').setDescription('Mức âm lượng (%)').setRequired(true).setMinValue(10).setMaxValue(200)),
    new SlashCommandBuilder()
        .setName('loop')
        .setDescription('Chọn chế độ lặp nhạc')
        .addStringOption(o =>
            o.setName('che_do')
                .setDescription('Chế độ lặp')
                .setRequired(true)
                .addChoices(
                    { name: 'Tắt lặp', value: 'off' },
                    { name: 'Lặp 1 bài hiện tại', value: 'song' },
                    { name: 'Lặp toàn bộ hàng đợi', value: 'queue' }
                )
        ),
    new SlashCommandBuilder().setName('skip').setDescription('Bỏ qua bài hát hiện tại'),
    new SlashCommandBuilder().setName('stop').setDescription('Dừng nhạc và rời khỏi kênh thoại'),
    new SlashCommandBuilder().setName('queue').setDescription('Xem danh sách bài hát đang chờ'),
    new SlashCommandBuilder()
        .setName('xoa')
        .setDescription('Xóa một bài hát khỏi hàng đợi theo số thứ tự')
        .addIntegerOption(o => o.setName('vi_tri').setDescription('Số thứ tự bài trong hàng đợi').setRequired(true).setMinValue(1)),
    new SlashCommandBuilder().setName('playlist').setDescription('Xem và phát Playlist cá nhân đã lưu'),
    songInfoCommandData,
    voteMusicCommandData,
    tempRoomCommandData,
    rainCommandData,
    minigameCommandData,
    new SlashCommandBuilder().setName('rpg').setDescription('Mở bảng nhân vật RPG & Nhạc Đạo'),
    new SlashCommandBuilder().setName('danhhieu').setDescription('Mở kho Danh Hiệu Nhạc Đạo để trang bị'),
    new SlashCommandBuilder().setName('nhiemvu').setDescription('Xem và nhận thưởng Nhiệm Vụ Hằng Ngày'),
    new SlashCommandBuilder().setName('thanhtuu').setDescription('Xem và nhận thưởng Thành Tựu'),
    new SlashCommandBuilder().setName('tui').setDescription('Mở túi đồ vật phẩm của bạn'),
    new SlashCommandBuilder().setName('nhacdao').setDescription('Xem bảng Cảnh Giới Âm Nhạc và chỉ số cộng thêm'),
    new SlashCommandBuilder().setName('nhacnho').setDescription('Bật/Tắt tự động nhắn DM nhắc điểm danh hằng ngày'),
    new SlashCommandBuilder()
        .setName('bang')
        .setDescription('Quản lý Ban Nhạc (Guild)')
        .addStringOption(o =>
            o.setName('hanh_dong')
                .setDescription('Thao tác Ban Nhạc')
                .setRequired(false)
                .addChoices(
                    { name: 'Xem thông tin bang', value: 'xem' },
                    { name: 'Tạo bang mới (2,000 Vàng)', value: 'tao' },
                    { name: 'Gia nhập bang', value: 'vao' },
                    { name: 'Cống hiến Vàng cho bang', value: 'conghien' },
                    { name: 'Mời thành viên rời bang', value: 'kick' },
                    { name: 'Rời khỏi bang', value: 'roi' }
                )
        )
        .addStringOption(o => o.setName('tham_so').setDescription('Tên bang hoặc số vàng cống hiến').setRequired(false))
        .addUserOption(o => o.setName('thanh_vien').setDescription('Thành viên muốn kick (nếu chọn kick)').setRequired(false)),
    new SlashCommandBuilder()
        .setName('dautruong')
        .setDescription('Khiêu chiến RPG 1v1 đặt cược Vàng')
        .addUserOption(o => o.setName('doi_thu').setDescription('Người chơi muốn khiêu chiến').setRequired(true))
        .addIntegerOption(o => o.setName('tien_cuoc').setDescription('Số vàng cược (tối thiểu 50)').setRequired(true).setMinValue(50)),
    new SlashCommandBuilder()
        .setName('chuyenvang')
        .setDescription('Chuyển Vàng cho người chơi khác (Phí 5%)')
        .addUserOption(o => o.setName('nguoi_nhan').setDescription('Người nhận vàng').setRequired(true))
        .addIntegerOption(o => o.setName('so_vang').setDescription('Số vàng muốn chuyển').setRequired(true).setMinValue(10)),
    new SlashCommandBuilder().setName('boss').setDescription('Triệu hồi hoặc xem World Boss máy chủ'),
    new SlashCommandBuilder()
        .setName('top')
        .setDescription('Xem Bảng Xếp Hạng máy chủ')
        .addStringOption(o =>
            o.setName('loai')
                .setDescription('Tiêu chí xếp hạng')
                .setRequired(false)
                .addChoices(
                    { name: 'Cấp độ RPG', value: 'level' },
                    { name: 'Tài sản Vàng', value: 'gold' },
                    { name: 'Thời gian nghe nhạc', value: 'music' }
                )
        ),
    new SlashCommandBuilder().setName('help').setDescription('Xem danh sách hướng dẫn toàn bộ lệnh'),
    new SlashCommandBuilder()
        .setName('duyetserver')
        .setDescription('[Owner] Cấp phép hoặc thu hồi quyền hoạt động của bot tại server')
        .addStringOption(o =>
            o.setName('hanh_dong')
                .setDescription('Hành động quản trị')
                .setRequired(true)
                .addChoices(
                    { name: 'Duyệt cấp phép server', value: 'duyet' },
                    { name: 'Hủy cấp phép server', value: 'huy' },
                    { name: 'Xem danh sách server đã duyệt', value: 'danhsach' },
                    { name: 'Cho bot rời server hiện tại', value: 'roi' }
                )
        )
        .addStringOption(o => o.setName('server_id').setDescription('ID máy chủ (bỏ trống = server hiện tại)').setRequired(false)),
    new SlashCommandBuilder()
        .setName('give')
        .setDescription('[Owner] Tặng tài nguyên cho người chơi')
        .addUserOption(o => o.setName('nguoi_nhan').setDescription('Người nhận').setRequired(true))
        .addStringOption(o =>
            o.setName('loai')
                .setDescription('Loại tài nguyên')
                .setRequired(true)
                .addChoices(
                    { name: '🪙 Vàng', value: 'gold' },
                    { name: '💎 Đá Quý', value: 'gem' },
                    { name: '🎟️ Vé Quay', value: 'ticket' }
                )
        )
        .addIntegerOption(o => o.setName('so_luong').setDescription('Số lượng').setRequired(true).setMinValue(1))
].map(c => c.toJSON());

async function registerSlashCommands(applicationId) {
    const rest = new REST({ version: '10', timeout: 30000, retries: 3 }).setToken(TOKEN);
    for (let attempt = 1; attempt <= 2; attempt++) {
        try {
            await rest.put(Routes.applicationCommands(applicationId), { body: commands });
            for (const guild of client.guilds.cache.values()) {
                await rest.put(Routes.applicationGuildCommands(applicationId, guild.id), { body: [] }).catch(() => {});
            }
            console.log('🚀 Đã đồng bộ Slash Commands v8.4 (tích hợp /kenhlenh) thành công!');
            return;
        } catch (err) {
            console.error(`⚠️ Lần ${attempt} đồng bộ Slash Commands thất bại:`, err.message);
            if (attempt < 2) await new Promise(r => setTimeout(r, 3000));
        }
    }
}

let isCheckingReminders = false;

function startDailyReminderLoop() {
    setInterval(async () => {
        if (isCheckingReminders) return;
        isCheckingReminders = true;

        try {
            const approved = getApprovedGuilds();
            const guildsData = getAllGuilds();
            const now = Date.now();
            const dayMs = 24 * 3600 * 1000;
            let hasUpdates = false;

            for (const guildId of approved) {
                const gData = guildsData[guildId];
                if (!gData || !gData.users) continue;
                const guild = client.guilds.cache.get(guildId);
                if (!guild) continue;

                for (const [userId, u] of Object.entries(gData.users)) {
                    if (u.dmRemind === false) continue;
                    if (now - (u.lastDaily || 0) < dayMs) continue;
                    if (now - (u.lastDailyRemind || 0) < dayMs) continue;

                    const member = guild.members.cache.get(userId) || await guild.members.fetch(userId).catch(() => null);
                    if (!member) continue;

                    u.lastDailyRemind = now;
                    hasUpdates = true;

                    const embed = new EmbedBuilder()
                        .setColor('#F1C40F')
                        .setTitle('🎁 NHẮC NHỞ ĐIỂM DANH HẰNG NGÀY!')
                        .setDescription(`Quà điểm danh tại máy chủ **${guild.name}** đã sẵn sàng!\nBấm nút bên dưới để nhận ngay **Vàng, Đá Quý và Vé Quay**.`);

                    const row = new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId(`dm_daily:${guildId}:${userId}`)
                            .setLabel('🎁 Điểm Danh Ngay')
                            .setStyle(ButtonStyle.Success)
                    );

                    await member.user.send({ embeds: [embed], components: [row] }).catch(() => {});
                }
            }

            if (hasUpdates) saveDB();
        } finally {
            isCheckingReminders = false;
        }
    }, 30 * 60 * 1000);
}

client.once('clientReady', async () => {
    console.log(`✅ Bot đã đăng nhập với tên: ${client.user.tag}`);
    console.log(`🌐 Đang ở trong ${client.guilds.cache.size} máy chủ (Đã duyệt: ${getApprovedGuilds().length} server).`);
    await registerSlashCommands(client.user.id);
    startDailyReminderLoop();
});

client.on('voiceStateUpdate', async (oldState, newState) => {
    if (oldState.id === client.user?.id && oldState.channelId && !newState.channelId) {
        cleanupQueue(oldState.guild.id);
    }
    await handleTempVoiceStateUpdate(oldState, newState).catch(() => {});
});

async function handleChannelRuleCommand(interaction) {
    if (!interaction.guildId) {
        return interaction.reply({ content: '❌ Lệnh này chỉ dùng trong máy chủ!', flags: 64 });
    }

    const isOwner = interaction.guild.ownerId === interaction.user.id;
    const isAdmin = interaction.member?.permissions?.has(PermissionsBitField.Flags.ManageGuild) ||
                    interaction.member?.permissions?.has(PermissionsBitField.Flags.Administrator);

    if (!isOwner && !isAdmin) {
        return interaction.reply({ content: '⛔ Chỉ **Chủ Máy Chủ** hoặc **Quản Trị Viên** mới có thể cấu hình kênh lệnh!', flags: 64 });
    }

    const action = interaction.options.getString('hanh_dong');
    const group = interaction.options.getString('nhom_lenh') || 'rpg_game';
    const pickedChannel = interaction.options.getChannel('kenh') || interaction.channel;
    const guildId = interaction.guildId;

    if (!channelRules[guildId]) {
        channelRules[guildId] = { channels: {} };
    }

    if (action === 'gan') {
        channelRules[guildId].channels[pickedChannel.id] = group;
        saveChannelRules();

        const summary = Object.entries(channelRules[guildId].channels)
            .map(([chId, grp]) => `• <#${chId}> → **${GROUP_LABELS[grp] || grp}**`)
            .join('\n');

        return interaction.reply({
            content:
                `✅ Đã gán kênh <#${pickedChannel.id}> chỉ chạy nhóm **${GROUP_LABELS[group]}**!\n` +
                `🔒 *Tất cả các kênh khác không nằm trong danh sách dưới đây sẽ tự động chặn lệnh bot:*\n\n` +
                summary,
            flags: 64
        });
    }

    if (action === 'xoa') {
        delete channelRules[guildId].channels[pickedChannel.id];
        saveChannelRules();
        return interaction.reply({
            content: `🗑️ Đã gỡ kênh <#${pickedChannel.id}> khỏi danh sách kênh hoạt động của bot.`,
            flags: 64
        });
    }

    if (action === 'reset') {
        delete channelRules[guildId];
        saveChannelRules();
        return interaction.reply({
            content: '🔄 Đã mở khóa toàn bộ! Hiện tại mọi kênh trong máy chủ đều có thể dùng tất cả lệnh bot.',
            flags: 64
        });
    }

    const entries = Object.entries(channelRules[guildId]?.channels || {});
    if (!entries.length) {
        return interaction.reply({
            content: '📋 Máy chủ này chưa khóa kênh nào — tất cả lệnh đang hoạt động tự do ở mọi kênh.',
            flags: 64
        });
    }

    const list = entries.map(([chId, grp]) => `• <#${chId}> → **${GROUP_LABELS[grp] || grp}**`).join('\n');
    return interaction.reply({
        content: `📋 **DANH SÁCH KÊNH ĐANG PHÂN LUỒNG LỆNH:**\n${list}\n\n*Mọi kênh khác ngoài danh sách trên đều đang bị chặn lệnh bot.*`,
        flags: 64
    });
}

client.on('interactionCreate', async interaction => {
    try {
        if (interaction.isChatInputCommand()) {
            const cmd = interaction.commandName;

            if (cmd === 'kenhlenh') {
                return await handleChannelRuleCommand(interaction);
            }

            if (interaction.guildId) {
                const cmdGroup = SLASH_GROUPS[cmd] || 'rpg';
                const check = checkChannelPermission(interaction.guildId, interaction.channel, cmdGroup);
                if (!check.allowed) {
                    return await interaction.reply({ content: check.reason, flags: 64 });
                }
            }

            if (
                cmd === 'minigame' ||
                cmd === '247' ||
                cmd === 'hengio' ||
                cmd === 'muavang' ||
                cmd === 'binhchonnhac' ||
                cmd === 'nhacinfo' ||
                cmd === 'phongnhac'
            ) {
                if (!interaction.guildId) {
                    return await interaction.reply({ content: '❌ Lệnh này chỉ dùng trong máy chủ!', flags: 64 });
                }
                if (!isGuildApproved(interaction.guildId)) {
                    return await interaction.reply({
                        content: '⛔ Máy chủ này chưa được cấp phép sử dụng bot! Liên hệ Owner dùng `/duyetserver`.',
                        flags: 64
                    });
                }
                if (cmd === 'muavang' || cmd === 'binhchonnhac' || cmd === 'nhacinfo' || cmd === 'phongnhac') {
                    return await handleSocialMusicCommand(interaction);
                }
                if (cmd === 'minigame') {
                    return await handleMinigameCommand(interaction);
                }
                if (cmd === '247') {
                    const res = toggle247(interaction.guildId);
                    if (res.error) return await interaction.reply({ content: res.error, flags: 64 });
                    return await interaction.reply(
                        res.stay247
                            ? '♾️ Đã **BẬT** chế độ treo phòng thoại **24/7**!'
                            : '⏹️ Đã **TẮT** chế độ treo phòng thoại **24/7**.'
                    );
                }
                if (cmd === 'hengio') {
                    const phut = interaction.options.getInteger('phut') ?? 30;
                    const res = setSleepTimer(interaction.guildId, phut);
                    if (res.error) return await interaction.reply({ content: res.error, flags: 64 });
                    return await interaction.reply(
                        res.cleared
                            ? '⏰ Đã **hủy** hẹn giờ tắt nhạc.'
                            : `💤 Đã đặt hẹn giờ tự động tắt nhạc sau **${res.minutes} phút**!`
                    );
                }
            }
        }

        if (interaction.isButton() || interaction.isStringSelectMenu() || interaction.isUserSelectMenu()) {
            if (await handleMusicExtraInteraction(interaction)) return;

            const cid = interaction.customId || '';
            if (cid.startsWith('soc_')) {
                if (!interaction.deferred && !interaction.replied) {
                    await interaction.deferUpdate().catch(() => {});
                }
                const wrappedSoc = wrapDeferredInteraction(interaction);
                if (await handleSocialMusicInteraction(wrappedSoc)) return;
            }

            if (await handleMinigameInteraction(interaction)) return;
        }

        await handleInteraction(interaction, client);
    } catch (err) {
        const actionName = interaction.isChatInputCommand()
            ? `/${interaction.commandName}`
            : (interaction.customId || 'unknown');
        console.error(`⚠️ Lỗi xử lý interaction [${actionName}]:`, err?.message || err);

        const errMsg = err?.code === 50013
            ? '⛔ Bot đang thiếu quyền (**Gửi tin nhắn / Nhúng liên kết / Quản lý kênh**) tại kênh này! Hãy cấp quyền cho bot rồi thử lại.'
            : '❌ Có lỗi xảy ra khi xử lý thao tác này, vui lòng thử lại!';

        if (interaction.deferred || interaction.replied) {
            await interaction.followUp({ content: errMsg, flags: 64 }).catch(() => {});
        } else {
            await interaction.reply({ content: errMsg, flags: 64 }).catch(() => {});
        }
    }
});

client.on('messageCreate', async message => {
    try {
        if (!message.author?.bot && message.guild && isGuildApproved(message.guild.id)) {
            const raw = String(message.content || '').trim();
            if (raw.startsWith('!')) {
                const keyword = raw.slice(1).split(/\s+/)[0]?.toLowerCase() || '';
                const prefixGroup = PREFIX_GROUPS[keyword];
                if (prefixGroup) {
                    const check = checkChannelPermission(message.guild.id, message.channel, prefixGroup);
                    if (!check.allowed) {
                        const warn = await message.reply(check.reason).catch(() => null);
                        if (warn) setTimeout(() => warn.delete().catch(() => {}), 7000);
                        return;
                    }
                }
            }

            if (await handleSocialMusicMessage(message)) return;
            if (await handleMinigameMessage(message)) return;
        }
        await handleMessage(message, client);
    } catch (err) {
        console.error('⚠️ Lỗi xử lý tin nhắn:', err?.message || err);
    }
});

process.on('unhandledRejection', err => {
    console.error('⚠️ Unhandled Rejection:', err?.message || err);
});

process.on('uncaughtException', err => {
    console.error('🔥 Uncaught Exception:', err?.message || err);
    flushDB();
});

async function gracefulShutdown() {
    cleanupAllQueues();
    await Promise.resolve(flushDB());
    process.exit(0);
}

process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);

client.login(TOKEN);