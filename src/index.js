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

const {
    playSong,
    enqueuePrebuiltSongs,
    getQueue,
    skipSong,
    cleanupQueue,
    cleanupAllQueues,
    processQueue,
    createMusicControlButtons,
    createNowPlayingEmbed,
    AUDIO_FILTERS
} = require('./musicManager');

const {
    isGuildApproved,
    approveGuild,
    revokeGuild,
    getApprovedGuilds,
    getAllGuilds,
    getUser,
    saveDB
} = require('./database');

const {
    calculateDailyRewards,
    claimDailyReward,
    buildProfileEmbed,
    buildMusicTiersEmbed,
    buildUserGameRows,
    buildQuestsEmbed,
    buildQuestsButtons,
    claimQuestReward,
    buildBagEmbed,
    buildBagButtons,
    handleUseBagItem,
    handleHeal,
    buildShopEmbed,
    buildShopButtons,
    handleHunt,
    handleMine,
    handleFish,
    handleUpgrade,
    handleGacha,
    simulateRpgArena,
    transferGold,
    buildLeaderboardEmbed
} = require('./gameManager');

const {
    createBand,
    joinBand,
    donateBand,
    kickBandMember,
    leaveBand,
    buildBandEmbed,
    buildBandButtons,
    buildBandLeaderboardEmbed
} = require('./bandManager');

const { spawnBoss, attackBoss, clearBoss, buildBossEmbed, buildBossButton } = require('./bossManager');

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildVoiceStates
    ]
});

const PREFIX = '!';
const OWNER_ID = (process.env.OWNER_ID || '').trim();
const pvpGames = new Map();
const arenaChallenges = new Map();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function isOwner(userId) {
    return Boolean(OWNER_ID) && userId === OWNER_ID;
}

const slashCommands = [
    new SlashCommandBuilder()
        .setName('duyetserver')
        .setDescription('🔐 [Chủ Bot] Cấp phép hoặc thu hồi quyền hoạt động của bot tại server')
        .addStringOption(opt =>
            opt.setName('hanh_dong')
                .setDescription('Chọn hành động quản trị')
                .setRequired(true)
                .addChoices(
                    { name: '✅ Duyệt server hiện tại', value: 'duyet' },
                    { name: '⛔ Hủy duyệt server hiện tại', value: 'huy' },
                    { name: '📋 Xem danh sách server đã duyệt', value: 'danhsach' },
                    { name: '🚪 Rời khỏi server chưa duyệt này', value: 'roi' }
                )
        )
        .addStringOption(opt => opt.setName('server_id').setDescription('Nhập ID server cụ thể (tùy chọn)').setRequired(false)),
    new SlashCommandBuilder()
        .setName('play')
        .setDescription('🎶 Phát nhạc hoặc Playlist từ YouTube (tên bài hát hoặc link)')
        .addStringOption(opt => opt.setName('bai_hat').setDescription('Tên bài hát hoặc URL').setRequired(true)),
    new SlashCommandBuilder()
        .setName('nowplaying')
        .setDescription('💿 Xem thông tin bài hát đang phát kèm thanh tiến trình'),
    new SlashCommandBuilder()
        .setName('volume')
        .setDescription('🔊 Điều chỉnh âm lượng phát nhạc (10% - 200%)')
        .addIntegerOption(opt => opt.setName('muc').setDescription('Mức âm lượng %').setRequired(true).setMinValue(10).setMaxValue(200)),
    new SlashCommandBuilder()
        .setName('loop')
        .setDescription('🔁 Chuyển chế độ lặp lại bài hát hoặc toàn bộ hàng đợi')
        .addStringOption(opt =>
            opt.setName('che_do')
                .setDescription('Chọn chế độ lặp')
                .setRequired(true)
                .addChoices(
                    { name: 'Tắt lặp', value: 'off' },
                    { name: 'Lặp 1 bài hiện tại', value: 'song' },
                    { name: 'Lặp toàn bộ hàng đợi', value: 'queue' }
                )
        ),
    new SlashCommandBuilder()
        .setName('skip')
        .setDescription('⏭️ Bỏ qua bài hát đang phát hiện tại'),
    new SlashCommandBuilder()
        .setName('stop')
        .setDescription('⏹️ Dừng phát nhạc và rời khỏi kênh thoại'),
    new SlashCommandBuilder()
        .setName('queue')
        .setDescription('📜 Xem danh sách bài hát đang chờ trong hàng đợi'),
    new SlashCommandBuilder()
        .setName('xoa')
        .setDescription('🗑️ Xóa một bài hát khỏi hàng đợi theo số thứ tự')
        .addIntegerOption(opt => opt.setName('vi_tri').setDescription('Số thứ tự bài chờ (từ 1 trở lên)').setRequired(true).setMinValue(1)),
    new SlashCommandBuilder()
        .setName('playlist')
        .setDescription('💿 Xem và phát lại danh sách bài hát yêu thích đã lưu của bạn'),
    new SlashCommandBuilder()
        .setName('rpg')
        .setDescription('⚔️ Mở hồ sơ Tu Luyện Âm Luật, săn quái, câu cá & cửa hàng'),
    new SlashCommandBuilder()
        .setName('nhiemvu')
        .setDescription('📋 Xem tiến độ và nhận thưởng Nhiệm Vụ Hằng Ngày'),
    new SlashCommandBuilder()
        .setName('tui')
        .setDescription('🎒 Mở Túi Đồ & Kho Báu để sử dụng vật phẩm'),
    new SlashCommandBuilder()
        .setName('nhacdao')
        .setDescription('🎵 Xem bảng Cảnh Giới Âm Nhạc & Boost theo mốc thời gian nghe nhạc'),
    new SlashCommandBuilder()
        .setName('nhacnho')
        .setDescription('🔔 Bật hoặc tắt thông báo nhắc điểm danh qua tin nhắn riêng (DM)'),
    new SlashCommandBuilder()
        .setName('bang')
        .setDescription('🎸 Quản lý Ban Nhạc / Bang Hội cộng hưởng thời gian nghe nhạc')
        .addStringOption(opt =>
            opt.setName('hanh_dong')
                .setDescription('Chọn hành động Ban Nhạc')
                .setRequired(false)
                .addChoices(
                    { name: 'Xem thông tin / Danh sách', value: 'xem' },
                    { name: 'Tạo Ban Nhạc mới (1,000 Vàng)', value: 'tao' },
                    { name: 'Gia nhập Ban Nhạc theo Tên hoặc ID', value: 'vao' },
                    { name: 'Cống hiến Vàng tăng cấp Bang', value: 'conghien' },
                    { name: 'Mời thành viên rời bang (Trưởng Ban)', value: 'kick' },
                    { name: 'Rời Ban Nhạc hiện tại', value: 'roi' }
                )
        )
        .addStringOption(opt => opt.setName('tham_so').setDescription('Tên Ban Nhạc, ID hoặc số Vàng cống hiến').setRequired(false))
        .addUserOption(opt => opt.setName('thanh_vien').setDescription('Chọn thành viên (dùng khi kick)').setRequired(false)),
    new SlashCommandBuilder()
        .setName('dautruong')
        .setDescription('🏟️ Gửi thư khiêu chiến RPG 1v1 cược vàng với người chơi khác')
        .addUserOption(opt => opt.setName('doi_thu').setDescription('Người chơi bạn muốn giao đấu').setRequired(true))
        .addIntegerOption(opt => opt.setName('tien_cuoc').setDescription('Số vàng cược (tối thiểu 50)').setRequired(true).setMinValue(50)),
    new SlashCommandBuilder()
        .setName('chuyenvang')
        .setDescription('💸 Chuyển Vàng cho người chơi khác trong máy chủ')
        .addUserOption(opt => opt.setName('nguoi_nhan').setDescription('Người nhận vàng').setRequired(true))
        .addIntegerOption(opt => opt.setName('so_vang').setDescription('Số lượng vàng muốn chuyển (tối thiểu 10)').setRequired(true).setMinValue(10)),
    new SlashCommandBuilder()
        .setName('boss')
        .setDescription('🐉 Triệu hồi Boss Thế Giới để cả server cùng đánh'),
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
        .setName('baucua')
        .setDescription('🦀 Chơi Bầu Cua Tôm Cá đặt cược bằng Vàng')
        .addStringOption(opt =>
            opt.setName('linh_vat')
                .setDescription('Chọn linh vật muốn đặt')
                .setRequired(true)
                .addChoices(
                    { name: '🍐 Bầu', value: 'bau' },
                    { name: '🦀 Cua', value: 'cua' },
                    { name: '🦐 Tôm', value: 'tom' },
                    { name: '🐟 Cá', value: 'ca' },
                    { name: '🐓 Gà', value: 'ga' },
                    { name: '🦌 Nai', value: 'nai' }
                )
        )
        .addIntegerOption(opt => opt.setName('tien_cuoc').setDescription('Số vàng muốn cược').setRequired(true).setMinValue(10)),
    new SlashCommandBuilder()
        .setName('pvp')
        .setDescription('✊ Thách đấu Oẳn Tù Tì cược vàng với người chơi khác')
        .addUserOption(opt => opt.setName('doi_thu').setDescription('Người bạn muốn thách đấu').setRequired(true))
        .addIntegerOption(opt => opt.setName('tien_cuoc').setDescription('Số vàng cược').setRequired(true).setMinValue(20)),
    new SlashCommandBuilder()
        .setName('top')
        .setDescription('🏆 Xem bảng xếp hạng cao thủ của máy chủ'),
    new SlashCommandBuilder()
        .setName('help')
        .setDescription('📖 Xem hướng dẫn toàn bộ tính năng Âm nhạc & Cày cuốc v4.5')
].map(cmd => cmd.toJSON());

// --- Hệ thống tự động nhắn tin riêng nhắc điểm danh (Chỉ gửi cho thành viên còn trong server) ---
async function checkAndSendDailyReminders() {
    if (!client.isReady()) return;
    const guilds = getAllGuilds();
    const now = Date.now();
    const DAY_MS = 86400000;

    for (const [guildId, guildData] of Object.entries(guilds)) {
        if (!isGuildApproved(guildId)) continue;
        const guild = client.guilds.cache.get(guildId);
        if (!guild || !guildData.users) continue;

        for (const [userId] of Object.entries(guildData.users)) {
            const u = getUser(guildId, userId);
            if (!u.dmRemind) continue;

            const canClaim = now - u.lastDaily >= DAY_MS;
            const notRemindedRecently = now - u.lastDailyRemind >= DAY_MS;

            if (canClaim && notRemindedRecently) {
                const member = guild.members.cache.get(userId) || await guild.members.fetch(userId).catch(() => null);
                if (!member) continue;

                u.lastDailyRemind = now;
                saveDB();

                try {
                    const rewards = calculateDailyRewards(guildId, u);
                    const dmEmbed = new EmbedBuilder()
                        .setColor('#FFD700')
                        .setAuthor({ name: `🔔 NHẮC NHỞ ĐIỂM DANH • ${guild.name.toUpperCase()}`, iconURL: guild.iconURL() || undefined })
                        .setTitle('🎁 ĐÃ ĐẾN GIỜ NHẬN QUÀ HẰNG NGÀY!')
                        .setDescription(
                            `Chào **${u.name}**, bạn chưa điểm danh hôm nay tại máy chủ **${guild.name}**!\n` +
                            `Với danh hiệu **${rewards.tierTitle}** *(Boost x${rewards.totalResourceMult})*, phần quà đang chờ bạn gồm:\n\n` +
                            `• **+${rewards.totalGold.toLocaleString()} 🪙 Vàng**\n` +
                            `• **+${rewards.totalGem} 💎 Đá Quý**\n` +
                            `• **+${rewards.totalExp} EXP**\n` +
                            `• **+${rewards.totalPotion} 🧪 Bình Máu Đại** & **+${rewards.totalTicket} 🎟️ Vé Quay**\n\n` +
                            `👉 Bấm ngay nút **🎁 Điểm Danh Nhận Quà Ngay** bên dưới để nhận lập tức!`
                        )
                        .setFooter({ text: 'Gõ /nhacnho trong server nếu bạn muốn tắt thông báo tin nhắn riêng này.' })
                        .setTimestamp();

                    const dmRow = new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId(`dm_daily:${guildId}:${userId}`)
                            .setLabel('🎁 Điểm Danh Nhận Quà Ngay')
                            .setStyle(ButtonStyle.Success)
                    );

                    await member.user.send({ embeds: [dmEmbed], components: [dmRow] });
                    await sleep(1200);
                } catch (_) {}
            }
        }
    }
}

client.on('guildCreate', async guild => {
    if (isGuildApproved(guild.id)) return;
    console.log(`⚠️ Bot vừa được thêm vào server chưa duyệt: ${guild.name} (${guild.id})`);

    if (OWNER_ID) {
        try {
            const owner = await client.users.fetch(OWNER_ID);
            const alertEmbed = new EmbedBuilder()
                .setColor('#FFA500')
                .setTitle('🛡️ YÊU CẦU CẤP PHÉP SERVER MỚI')
                .setDescription(
                    `Bot vừa được thêm vào máy chủ: **${guild.name}**\n` +
                    `• **Server ID:** \`${guild.id}\`\n` +
                    `• **Số thành viên:** \`${guild.memberCount}\`\n\n` +
                    `Hiện tại bot đang **KHÓA** mọi tính năng tại server này.\n` +
                    `Bạn có thể trả lời ngay tại đây lệnh \`!duyet ${guild.id}\` hoặc gõ \`/duyetserver duyet\` trong server đó.`
                )
                .setTimestamp();
            await owner.send({ embeds: [alertEmbed] });
        } catch (_) {}
    }
});

client.once('clientReady', async () => {
    console.log(`✅ Bot đã đăng nhập với tên: ${client.user.tag}`);
    console.log(`🌍 Đang ở trong ${client.guilds.cache.size} máy chủ (Đã duyệt: ${getApprovedGuilds().length} server).`);

    const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
    try {
        await rest.put(Routes.applicationCommands(process.env.CLIENT_ID), { body: slashCommands });
        console.log('🚀 Đã đồng bộ Slash Commands v4.5 toàn cầu thành công!');
    } catch (err) {
        console.error('Lỗi đăng ký Slash Commands:', err);
    }

    setTimeout(checkAndSendDailyReminders, 30000);
    setInterval(checkAndSendDailyReminders, 15 * 60 * 1000);
});

// --- Hiển thị Hàng Đợi ---
function buildQueueEmbed(queue) {
    const list = queue.songs
        .slice(0, 12)
        .map((s, i) => `${i === 0 ? '▶️ **Đang phát:**' : `\`#${i}\``} [${s.title}](${s.url}) (\`${s.duration}\`)`)
        .join('\n');

    return new EmbedBuilder()
        .setColor('#00E5FF')
        .setTitle(`📜 Danh sách chờ (${queue.songs.length} bài)`)
        .setDescription(list || 'Trống');
}

// --- Playlist cá nhân ---
function buildPlaylistPayload(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const listText = u.playlist.length
        ? u.playlist.map((s, i) => `**#${i + 1}** [${s.title}](${s.url}) (\`${s.duration}\`)`).join('\n')
        : '_Playlist của bạn đang trống! Bấm nút **❤️ Lưu Playlist** trên trình phát nhạc để thêm bài._';

    const embed = new EmbedBuilder()
        .setColor('#E91E63')
        .setTitle(`💿 PLAYLIST CÁ NHÂN • ${member.user.username.toUpperCase()} (${u.playlist.length}/20)`)
        .setDescription(listText);

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`pl_play_all:${member.id}`)
            .setLabel('▶️ Phát Toàn Bộ Playlist')
            .setStyle(ButtonStyle.Success)
            .setDisabled(u.playlist.length === 0),
        new ButtonBuilder()
            .setCustomId(`pl_clear:${member.id}`)
            .setLabel('🗑️ Xóa Sạch Playlist')
            .setStyle(ButtonStyle.Danger)
            .setDisabled(u.playlist.length === 0)
    );

    return { embeds: [embed], components: [row] };
}

// --- Mini-game Tài Xỉu ---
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
                .setTitle(`🎲 TÀI XỈU • KẾT QUẢ: ${resultText} (${total} ĐIỂM)`)
                .setDescription(
                    `Xúc xắc: **[ ${d1} ] - [ ${d2} ] - [ ${d3} ]**\n` +
                    `Bạn chọn: **${choice === 'tai' ? 'TÀI' : 'XỈU'}** | Cược: **${bet.toLocaleString()} 🪙**\n\n` +
                    (won
                        ? `🎉 **THẮNG LỚN!** Nhận **+${bet.toLocaleString()} 🪙** (Tổng: **${u.gold.toLocaleString()} 🪙**)`
                        : `💸 **THUA CUỘC!** Mất **-${bet.toLocaleString()} 🪙** (Còn: **${u.gold.toLocaleString()} 🪙**)`)
                )
        ]
    };
}

// --- Mini-game Bầu Cua ---
const BAUCUA_ITEMS = {
    bau: { name: 'Bầu', icon: '🍐' },
    cua: { name: 'Cua', icon: '🦀' },
    tom: { name: 'Tôm', icon: '🦐' },
    ca: { name: 'Cá', icon: '🐟' },
    ga: { name: 'Gà', icon: '🐓' },
    nai: { name: 'Nai', icon: '🦌' }
};

function playBauCua(guildId, member, pick, bet) {
    if (!BAUCUA_ITEMS[pick]) {
        return { content: '⚠️ Chọn 1 trong 6 linh vật: `bau`, `cua`, `tom`, `ca`, `ga`, `nai`!' };
    }
    const u = getUser(guildId, member.id, member.user.username);
    if (isNaN(bet) || bet < 10) return { content: '❌ Số vàng cược tối thiểu là **10 🪙**!' };
    if (u.gold < bet) return { content: `❌ Không đủ vàng! Hiện có: **${u.gold.toLocaleString()} 🪙**.` };

    const keys = Object.keys(BAUCUA_ITEMS);
    const rolled = [
        keys[Math.floor(Math.random() * 6)],
        keys[Math.floor(Math.random() * 6)],
        keys[Math.floor(Math.random() * 6)]
    ];

    const matches = rolled.filter(k => k === pick).length;
    const rolledDisplay = rolled.map(k => `${BAUCUA_ITEMS[k].icon} ${BAUCUA_ITEMS[k].name}`).join('  |  ');

    let summary = '';
    if (matches > 0) {
        const winAmount = bet * matches;
        u.gold += winAmount;
        summary = `🎉 **TRÚNG ${matches} NHÁY!** Bạn thắng **+${winAmount.toLocaleString()} 🪙** (Tổng: **${u.gold.toLocaleString()} 🪙**)`;
    } else {
        u.gold -= bet;
        summary = `💸 **TRẬT LẤT!** Bạn mất **-${bet.toLocaleString()} 🪙** (Còn: **${u.gold.toLocaleString()} 🪙**)`;
    }
    saveDB();

    return {
        embeds: [
            new EmbedBuilder()
                .setColor(matches > 0 ? '#2ECC71' : '#E74C3C')
                .setTitle('🦀 SÒNG BẦU CUA TÔM CÁ')
                .setDescription(
                    `**Kết quả lắc bát:**\n${rolledDisplay}\n\n` +
                    `Bạn đặt: **${BAUCUA_ITEMS[pick].icon} ${BAUCUA_ITEMS[pick].name}** (**${bet.toLocaleString()} 🪙**)\n\n${summary}`
                )
        ]
    };
}

// --- Khởi tạo Thư Khiêu Chiến Đấu Trường RPG 1v1 ---
function createArenaChallenge(guildId, challengerMember, opponentMember, bet) {
    if (opponentMember.user.bot || opponentMember.id === challengerMember.id) {
        return { content: '❌ Không thể khiêu chiến chính mình hoặc Bot!' };
    }
    if (isNaN(bet) || bet < 50) return { content: '❌ Tiền cược Đấu Trường tối thiểu là **50 🪙**!' };

    const u1 = getUser(guildId, challengerMember.id, challengerMember.user.username);
    const u2 = getUser(guildId, opponentMember.id, opponentMember.user.username);
    if (u1.gold < bet) return { content: `❌ Bạn không đủ **${bet.toLocaleString()} 🪙** để mở kèo!` };
    if (u2.gold < bet) return { content: `❌ Đối thủ **${opponentMember.user.username}** không đủ **${bet.toLocaleString()} 🪙**!` };

    const duelId = `${Date.now()}_${challengerMember.id}`;
    arenaChallenges.set(duelId, {
        guildId,
        p1: challengerMember.id,
        p2: opponentMember.id,
        bet
    });

    setTimeout(() => arenaChallenges.delete(duelId), 60000);

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`arena_accept:${duelId}`).setLabel('⚔️ Chấp Nhận Giao Đấu').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(`arena_decline:${duelId}`).setLabel('🏳️ Từ Chối').setStyle(ButtonStyle.Secondary)
    );

    const embed = new EmbedBuilder()
        .setColor('#FF5722')
        .setTitle('🏟️ THƯ KHIÊU CHIẾN ĐẤU TRƯỜNG NHẠC ĐẠO!')
        .setDescription(
            `<@${challengerMember.id}> gửi lời khiêu chiến RPG 1v1 tới <@${opponentMember.id}>!\n` +
            `💰 **Tiền cược:** **${bet.toLocaleString()} 🪙** mỗi người.\n\n` +
            `<@${opponentMember.id}> hãy bấm **⚔️ Chấp Nhận Giao Đấu** bên dưới trong vòng 60 giây!`
        );

    return { content: `<@${opponentMember.id}>`, embeds: [embed], components: [row] };
}

// --- Khởi tạo PvP Oẳn Tù Tì ---
function createPvpChallenge(guildId, challenger, opponent, bet) {
    if (opponent.bot || opponent.id === challenger.id) {
        return { content: '❌ Bạn không thể thách đấu chính mình hoặc Bot!' };
    }
    if (isNaN(bet) || bet < 20) return { content: '❌ Mức cược PvP tối thiểu là **20 🪙**!' };

    const u1 = getUser(guildId, challenger.id, challenger.user.username);
    const u2 = getUser(guildId, opponent.id, opponent.user.username);
    if (u1.gold < bet) return { content: `❌ Bạn không đủ **${bet.toLocaleString()} 🪙** để mở kèo!` };
    if (u2.gold < bet) return { content: `❌ Đối thủ **${opponent.user.username}** không đủ **${bet.toLocaleString()} 🪙** để theo kèo!` };

    const matchId = `${Date.now()}_${challenger.id}`;
    pvpGames.set(matchId, {
        guildId,
        p1: challenger.id,
        p1Name: challenger.user.username,
        p2: opponent.id,
        p2Name: opponent.user.username,
        bet,
        moves: {}
    });

    setTimeout(() => pvpGames.delete(matchId), 60000);

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`pvp:${matchId}:keo`).setLabel('✌️ Kéo').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`pvp:${matchId}:bua`).setLabel('✊ Búa').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`pvp:${matchId}:bao`).setLabel('🖐️ Bao').setStyle(ButtonStyle.Primary)
    );

    const embed = new EmbedBuilder()
        .setColor('#E67E22')
        .setTitle('⚔️ THÁCH ĐẤU OẲN TÙ TÌ PVP!')
        .setDescription(
            `<@${challenger.id}> thách đấu <@${opponent.id}>!\n` +
            `💰 **Tiền cược:** **${bet.toLocaleString()} 🪙** mỗi người.\n\n` +
            `Cả 2 hãy bí mật bấm chọn **Kéo / Búa / Bao** bên dưới (Hết hạn sau 60 giây)!`
        );

    return { content: `<@${opponent.id}>`, embeds: [embed], components: [row] };
}

function buildHelpEmbed() {
    return new EmbedBuilder()
        .setColor('#5865F2')
        .setTitle('✨ HƯỚNG DẪN BOT ÂM NHẠC & TU LUYỆN ÂM LUẬT v4.5')
        .setDescription('Hỗ trợ đầy đủ **Slash Command (`/`)** và **Lệnh nhanh (`!`)** trên các máy chủ được cấp phép!')
        .addFields(
            {
                name: '🎶 Âm Nhạc Pro & Playlist Cá Nhân',
                value:
                    '• `/play <tên/link/playlist>` (`!p`): Phát nhạc hoặc Playlist YouTube, chỉnh EQ (**Bassboost / Nightcore / Slowed / 8D**).\n' +
                    '• `/nowplaying` (`!np`) | `/volume <10-200>` (`!vol`) | `/loop` (`!loop`).\n' +
                    '• `/skip` (`!skip`) | `/stop` (`!stop`) | `/queue` (`!q`) | `/xoa <số>` (`!xoa`) | `/playlist` (`!pl`).'
            },
            {
                name: '⚔️ Tu Luyện Âm Luật, Nhiệm Vụ & Ban Nhạc',
                value:
                    '• `/rpg` (`!rpg`): Săn quái, Đào mỏ, Câu cá, Rèn Nhạc Khí/Giáp, Cửa hàng.\n' +
                    '• `/nhiemvu` (`!nv`): Xem và nhận thưởng 3 Nhiệm Vụ Hằng Ngày.\n' +
                    '• `/tui` (`!tui`): Mở Túi Đồ dùng Bình Máu, Rương Kho Báu, Bùa x2 & Vé Quay.\n' +
                    '• `/nhacdao` (`!nhacdao`): Xem 7 Cảnh Giới Âm Nhạc & Boost chỉ số.\n' +
                    '• `/bang` (`!bang`): Tạo, gia nhập, cống hiến vàng (`!bang conghien <vàng>`), kick thành viên (`!bang kick @user`) hoặc rời bang.\n' +
                    '• `/boss` (`!boss`): Triệu hồi Boss Thế Giới (HP tự cân chỉnh theo server).'
            },
            {
                name: '🏟️ Đấu Trường PvP, Chuyển Vàng & Mini-Game',
                value:
                    '• `/dautruong @user <vàng>` (`!dt @user <vàng>`): Gửi thư khiêu chiến RPG 1v1.\n' +
                    '• `/chuyenvang @user <vàng>` (`!chuyenvang`): Chuyển vàng cho người chơi khác.\n' +
                    '• `/taixiu` (`!tx`) | `/baucua` (`!bc`) | `/pvp` (`!pvp` Oẳn Tù Tì) | `/top` (`!top`).'
            }
        );
}

client.on('interactionCreate', async interaction => {
    // 1. Nút Điểm Danh từ DM
    if (interaction.isButton() && interaction.customId.startsWith('dm_daily:')) {
        const [, guildId, ownerId] = interaction.customId.split(':');
        if (!isGuildApproved(guildId)) {
            return interaction.reply({ content: '⛔ Máy chủ này hiện không còn được cấp phép sử dụng bot.', ephemeral: true });
        }
        if (interaction.user.id !== ownerId) {
            return interaction.reply({ content: '⚠️ Nút điểm danh này không dành cho bạn!', ephemeral: true });
        }

        const res = claimDailyReward(guildId, interaction.user.id, interaction.user.username);
        if (res.error) {
            return interaction.update({ content: res.error, embeds: [], components: [] });
        }

        const disabledRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId('dm_daily_done')
                .setLabel('✅ Đã Nhận Quà Điểm Danh')
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(true)
        );

        return interaction.update({ embeds: [res.embed], components: [disabledRow] });
    }

    if (!interaction.guild) return;

    // 2. Lệnh quản trị /duyetserver (Chỉ OWNER_ID mới dùng được)
    if (interaction.isChatInputCommand() && interaction.commandName === 'duyetserver') {
        if (!isOwner(interaction.user.id)) {
            return interaction.reply({ content: '⛔ Chỉ chủ sở hữu bot (`OWNER_ID`) mới có quyền sử dụng lệnh này!', ephemeral: true });
        }

        const action = interaction.options.getString('hanh_dong');
        const targetGuildId = (interaction.options.getString('server_id') || interaction.guild.id).trim();

        if (action === 'duyet') {
            approveGuild(targetGuildId);
            return interaction.reply({ content: `✅ Đã **CẤP PHÉP** cho bot hoạt động tại máy chủ ID: \`${targetGuildId}\`!`, ephemeral: true });
        }
        if (action === 'huy') {
            revokeGuild(targetGuildId);
            cleanupQueue(targetGuildId);
            clearBoss(targetGuildId);
            return interaction.reply({ content: `⛔ Đã **THU HỒI QUYỀN** hoạt động của bot tại máy chủ ID: \`${targetGuildId}\`!`, ephemeral: true });
        }
        if (action === 'danhsach') {
            const list = getApprovedGuilds();
            const formatted = list.length
                ? list.map((id, i) => {
                    const g = client.guilds.cache.get(id);
                    return `${i + 1}. **${g ? g.name : 'Server ngoài cache'}** (\`${id}\`)`;
                }).join('\n')
                : '_Chưa có server nào được cấp phép._';
            return interaction.reply({ content: `📋 **Danh sách máy chủ được cấp phép (${list.length}):**\n${formatted}`, ephemeral: true });
        }
        if (action === 'roi') {
            revokeGuild(interaction.guild.id);
            cleanupQueue(interaction.guild.id);
            clearBoss(interaction.guild.id);
            await interaction.reply({ content: '👋 Bot đang rời khỏi máy chủ này theo lệnh chủ sở hữu...', ephemeral: true });
            return interaction.guild.leave();
        }
    }

    // 3. CỔNG KIỂM SOÁT WHITELIST
    if (!isGuildApproved(interaction.guild.id)) {
        if (interaction.isRepliable()) {
            return interaction.reply({
                content: '🔒 **Bot chưa được chủ sở hữu cấp phép hoạt động tại máy chủ này.**\n*(Chủ bot dùng lệnh `/duyetserver` hoặc `!duyet` để mở khóa)*',
                ephemeral: true
            });
        }
        return;
    }

    // 4. Slash Commands trong Server đã duyệt
    if (interaction.isChatInputCommand()) {
        const { commandName } = interaction;

        if (commandName === 'play') {
            const voiceChannel = interaction.member.voice.channel;
            if (!voiceChannel) return interaction.reply({ content: '🔊 Bạn cần vào kênh thoại trước!', ephemeral: true });
            const query = interaction.options.getString('bai_hat');
            await interaction.reply(`🔍 Đang tìm kiếm: **${query}**...`);
            await playSong(interaction.guild, interaction.channel, voiceChannel, query, interaction.member);
        } else if (commandName === 'nowplaying') {
            const queue = getQueue(interaction.guild.id);
            if (!queue || !queue.songs.length) {
                return interaction.reply({ content: '❌ Hiện không có bài hát nào đang phát!', ephemeral: true });
            }
            await interaction.reply({
                embeds: [createNowPlayingEmbed(queue.songs[0], queue)],
                components: createMusicControlButtons(queue)
            });
        } else if (commandName === 'volume') {
            const queue = getQueue(interaction.guild.id);
            if (!queue) return interaction.reply({ content: '❌ Hiện không có bài hát nào đang phát!', ephemeral: true });
            if (!interaction.member.voice.channel || interaction.member.voice.channel.id !== queue.voiceChannel.id) {
                return interaction.reply({ content: '🔊 Bạn phải ở cùng kênh thoại với bot!', ephemeral: true });
            }
            const pct = interaction.options.getInteger('muc');
            queue.volume = Number((pct / 100).toFixed(2));
            if (queue.currentResource?.volume) queue.currentResource.volume.setVolume(queue.volume);
            await interaction.reply(`🔊 Đã chỉnh âm lượng thành **${pct}%**!`);
        } else if (commandName === 'loop') {
            const queue = getQueue(interaction.guild.id);
            if (!queue) return interaction.reply({ content: '❌ Hiện không có bài hát nào đang phát!', ephemeral: true });
            if (!interaction.member.voice.channel || interaction.member.voice.channel.id !== queue.voiceChannel.id) {
                return interaction.reply({ content: '🔊 Bạn phải ở cùng kênh thoại với bot!', ephemeral: true });
            }
            queue.loop = interaction.options.getString('che_do');
            const labelMap = { off: 'Tắt lặp', song: 'Lặp 1 bài hiện tại', queue: 'Lặp toàn bộ hàng đợi' };
            await interaction.reply(`🔁 Đã chuyển chế độ lặp sang: **${labelMap[queue.loop]}**!`);
        } else if (commandName === 'skip') {
            const queue = getQueue(interaction.guild.id);
            if (!queue) return interaction.reply({ content: '❌ Hiện không có bài hát nào đang phát!', ephemeral: true });
            if (!interaction.member.voice.channel || interaction.member.voice.channel.id !== queue.voiceChannel.id) {
                return interaction.reply({ content: '🔊 Bạn phải ở cùng kênh thoại với bot!', ephemeral: true });
            }
            const res = skipSong(interaction.guild.id);
            if (res.error) return interaction.reply({ content: res.error, ephemeral: true });
            await interaction.reply('⏭️ Đã bỏ qua bài hát hiện tại!');
        } else if (commandName === 'stop') {
            const queue = getQueue(interaction.guild.id);
            if (!queue) return interaction.reply({ content: '❌ Bot hiện không phát nhạc!', ephemeral: true });
            if (!interaction.member.voice.channel || interaction.member.voice.channel.id !== queue.voiceChannel.id) {
                return interaction.reply({ content: '🔊 Bạn phải ở cùng kênh thoại với bot!', ephemeral: true });
            }
            cleanupQueue(interaction.guild.id);
            await interaction.reply('⏹️ Đã dừng nhạc và rời khỏi kênh thoại!');
        } else if (commandName === 'queue') {
            const queue = getQueue(interaction.guild.id);
            if (!queue || !queue.songs.length) {
                return interaction.reply({ content: '📜 Hàng đợi hiện đang trống!', ephemeral: true });
            }
            await interaction.reply({ embeds: [buildQueueEmbed(queue)] });
        } else if (commandName === 'xoa') {
            const queue = getQueue(interaction.guild.id);
            const idx = interaction.options.getInteger('vi_tri');
            if (!queue || idx >= queue.songs.length) {
                return interaction.reply({ content: '⚠️ Không tìm thấy bài hát ở vị trí này trong danh sách chờ!', ephemeral: true });
            }
            const [removed] = queue.songs.splice(idx, 1);
            await interaction.reply(`🗑️ Đã xóa **${removed.title}** khỏi hàng đợi!`);
        } else if (commandName === 'playlist') {
            await interaction.reply(buildPlaylistPayload(interaction.guild.id, interaction.member));
        } else if (commandName === 'rpg') {
            await interaction.reply({
                embeds: [buildProfileEmbed(interaction.guild.id, interaction.member)],
                components: buildUserGameRows(interaction.member.id)
            });
        } else if (commandName === 'nhiemvu') {
            await interaction.reply({
                embeds: [buildQuestsEmbed(interaction.guild.id, interaction.member)],
                components: buildQuestsButtons(interaction.guild.id, interaction.member)
            });
        } else if (commandName === 'tui') {
            await interaction.reply({
                embeds: [buildBagEmbed(interaction.guild.id, interaction.member)],
                components: buildBagButtons(interaction.guild.id, interaction.member)
            });
        } else if (commandName === 'nhacdao') {
            await interaction.reply({
                embeds: [buildMusicTiersEmbed(interaction.guild.id, interaction.member)]
            });
        } else if (commandName === 'nhacnho') {
            const u = getUser(interaction.guild.id, interaction.member.id, interaction.member.user.username);
            u.dmRemind = !u.dmRemind;
            saveDB();
            await interaction.reply({
                content: u.dmRemind
                    ? '🔔 **Đã BẬT** tự động nhắn tin riêng (DM) nhắc nhở điểm danh & thông báo phần quà hằng ngày!'
                    : '🔕 **Đã TẮT** thông báo nhắc nhở điểm danh qua tin nhắn riêng.',
                ephemeral: true
            });
        } else if (commandName === 'bang') {
            const action = interaction.options.getString('hanh_dong') || 'xem';
            const param = interaction.options.getString('tham_so') || '';
            const targetUser = interaction.options.getUser('thanh_vien');

            if (action === 'tao') {
                const res = createBand(interaction.guild.id, interaction.member, param);
                if (res.error) return interaction.reply({ content: res.error, ephemeral: true });
                return interaction.reply({
                    content: `🎉 Chúc mừng! Bạn đã thành lập Ban Nhạc **${res.band.name}**!`,
                    embeds: [buildBandEmbed(interaction.guild.id, interaction.member)],
                    components: buildBandButtons(interaction.guild.id, interaction.member)
                });
            }
            if (action === 'vao') {
                const res = joinBand(interaction.guild.id, interaction.member, param);
                if (res.error) return interaction.reply({ content: res.error, ephemeral: true });
                return interaction.reply({
                    content: `✅ Bạn đã gia nhập Ban Nhạc **${res.band.name}**!`,
                    embeds: [buildBandEmbed(interaction.guild.id, interaction.member)],
                    components: buildBandButtons(interaction.guild.id, interaction.member)
                });
            }
            if (action === 'conghien') {
                const amount = parseInt(param, 10);
                const res = donateBand(interaction.guild.id, interaction.member, amount);
                if (res.error) return interaction.reply({ content: res.error, ephemeral: true });
                return interaction.reply({
                    content: `💎 <@${interaction.member.id}> đã cống hiến **${amount.toLocaleString()} 🪙** giúp Ban Nhạc **${res.band.name}** tăng thêm **+${res.gainedMinutes} phút cộng hưởng** (Hiện đạt **Lv.${res.bonus.bandLevel}**)!`,
                    embeds: [buildBandEmbed(interaction.guild.id, interaction.member)],
                    components: buildBandButtons(interaction.guild.id, interaction.member)
                });
            }
            if (action === 'kick') {
                if (!targetUser) return interaction.reply({ content: '⚠️ Hãy chọn thành viên muốn mời rời bang ở mục `thanh_vien`!', ephemeral: true });
                const res = kickBandMember(interaction.guild.id, interaction.member, targetUser.id);
                if (res.error) return interaction.reply({ content: res.error, ephemeral: true });
                return interaction.reply({
                    content: `👢 Trưởng bang đã mời <@${res.kickedUserId}> rời khỏi Ban Nhạc **${res.band.name}**.`,
                    embeds: [buildBandEmbed(interaction.guild.id, interaction.member)],
                    components: buildBandButtons(interaction.guild.id, interaction.member)
                });
            }
            if (action === 'roi') {
                const res = leaveBand(interaction.guild.id, interaction.member);
                if (res.error) return interaction.reply({ content: res.error, ephemeral: true });
                return interaction.reply({ content: res.message });
            }

            await interaction.reply({
                embeds: [buildBandEmbed(interaction.guild.id, interaction.member)],
                components: buildBandButtons(interaction.guild.id, interaction.member)
            });
        } else if (commandName === 'dautruong') {
            const opponent = interaction.options.getMember('doi_thu');
            const bet = interaction.options.getInteger('tien_cuoc');
            if (!opponent) return interaction.reply({ content: '❌ Không tìm thấy đối thủ trong server!', ephemeral: true });
            await interaction.reply(createArenaChallenge(interaction.guild.id, interaction.member, opponent, bet));
        } else if (commandName === 'chuyenvang') {
            const receiver = interaction.options.getMember('nguoi_nhan');
            const amount = interaction.options.getInteger('so_vang');
            if (!receiver) return interaction.reply({ content: '❌ Không tìm thấy người nhận trong server!', ephemeral: true });
            const res = transferGold(interaction.guild.id, interaction.member, receiver, amount);
            if (res.error) return interaction.reply({ content: res.error, ephemeral: true });
            await interaction.reply({ embeds: [res.embed] });
        } else if (commandName === 'boss') {
            const boss = spawnBoss(interaction.guild.id);
            await interaction.reply({
                embeds: [buildBossEmbed(boss)],
                components: [buildBossButton(false)]
            });
        } else if (commandName === 'taixiu') {
            const choice = interaction.options.getString('cua');
            const bet = interaction.options.getInteger('tien_cuoc');
            await interaction.reply(playTaiXiu(interaction.guild.id, interaction.member, choice, bet));
        } else if (commandName === 'baucua') {
            const pick = interaction.options.getString('linh_vat');
            const bet = interaction.options.getInteger('tien_cuoc');
            await interaction.reply(playBauCua(interaction.guild.id, interaction.member, pick, bet));
        } else if (commandName === 'pvp') {
            const opponent = interaction.options.getMember('doi_thu');
            const bet = interaction.options.getInteger('tien_cuoc');
            if (!opponent) return interaction.reply({ content: '❌ Không tìm thấy đối thủ trong server!', ephemeral: true });
            await interaction.reply(createPvpChallenge(interaction.guild.id, interaction.member, opponent, bet));
        } else if (commandName === 'top') {
            await interaction.reply({ embeds: [buildLeaderboardEmbed(interaction.guild)] });
        } else if (commandName === 'help') {
            await interaction.reply({ embeds: [buildHelpEmbed()] });
        }
    }

    // 5. Xử lý Nút bấm trong Server đã duyệt
    if (interaction.isButton()) {
        const id = interaction.customId;

        if (id.startsWith('music_')) {
            const queue = getQueue(interaction.guild.id);
            if (!queue) return interaction.reply({ content: '❌ Hiện không có bài hát nào đang phát!', ephemeral: true });
            queue.controlMessage = interaction.message;

            if (id === 'music_save_pl') {
                const currentSong = queue.songs[0];
                if (!currentSong) return interaction.reply({ content: '❌ Không có bài nào đang phát!', ephemeral: true });
                const u = getUser(interaction.guild.id, interaction.user.id, interaction.user.username);
                if (u.playlist.length >= 20) {
                    return interaction.reply({ content: '⚠️ Playlist của bạn đã đầy (tối đa 20 bài)!', ephemeral: true });
                }
                if (u.playlist.some(s => s.url === currentSong.url)) {
                    return interaction.reply({ content: '✅ Bài hát này đã có sẵn trong Playlist của bạn!', ephemeral: true });
                }
                u.playlist.push({
                    title: currentSong.title,
                    url: currentSong.url,
                    durationSeconds: currentSong.durationSeconds || 0,
                    duration: currentSong.duration,
                    thumbnail: currentSong.thumbnail || ''
                });
                saveDB();
                return interaction.reply({ content: `❤️ Đã lưu **${currentSong.title}** vào Playlist cá nhân của bạn!`, ephemeral: true });
            }

            if (!interaction.member.voice.channel || interaction.member.voice.channel.id !== queue.voiceChannel.id) {
                return interaction.reply({ content: '🔊 Bạn phải ở cùng kênh thoại với bot mới dùng được nút này!', ephemeral: true });
            }

            if (id === 'music_pause_resume') {
                if (queue.isPaused) {
                    queue.player.unpause();
                    queue.isPaused = false;
                    if (queue.pausedAt) {
                        queue.pausedDuration += Date.now() - queue.pausedAt;
                        queue.pausedAt = 0;
                    }
                } else {
                    queue.player.pause();
                    queue.isPaused = true;
                    queue.pausedAt = Date.now();
                }
                await interaction.update({
                    embeds: [createNowPlayingEmbed(queue.songs[0], queue)],
                    components: createMusicControlButtons(queue)
                });
            } else if (id === 'music_skip') {
                const res = skipSong(interaction.guild.id);
                if (res.error) return interaction.reply({ content: res.error, ephemeral: true });
                await interaction.reply({ content: '⏭️ Đã bỏ qua bài hát hiện tại!', ephemeral: true });
            } else if (id === 'music_loop') {
                queue.loop = queue.loop === 'off' ? 'song' : queue.loop === 'song' ? 'queue' : 'off';
                await interaction.update({ components: createMusicControlButtons(queue) });
            } else if (id === 'music_shuffle') {
                if (queue.songs.length <= 2) {
                    return interaction.reply({ content: '⚠️ Cần ít nhất 3 bài trong hàng đợi để trộn!', ephemeral: true });
                }
                const current = queue.songs[0];
                const rest = queue.songs.slice(1);
                for (let i = rest.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [rest[i], rest[j]] = [rest[j], rest[i]];
                }
                queue.songs = [current, ...rest];
                await interaction.reply({ content: '🔀 Đã xáo trộn ngẫu nhiên danh sách bài chờ!', ephemeral: true });
            } else if (id === 'music_vol_down' || id === 'music_vol_up') {
                const delta = id === 'music_vol_up' ? 0.2 : -0.2;
                queue.volume = Math.max(0.2, Math.min(2.0, Number((queue.volume + delta).toFixed(1))));
                if (queue.currentResource?.volume) {
                    queue.currentResource.volume.setVolume(queue.volume);
                }
                await interaction.update({
                    embeds: [createNowPlayingEmbed(queue.songs[0], queue)],
                    components: createMusicControlButtons(queue)
                });
            } else if (id === 'music_filter') {
                const keys = Object.keys(AUDIO_FILTERS);
                const nextIdx = (keys.indexOf(queue.filter) + 1) % keys.length;
                queue.filter = keys[nextIdx];
                await interaction.deferUpdate();
                await processQueue(interaction.guild.id, true);
            } else if (id === 'music_queue') {
                await interaction.reply({ embeds: [buildQueueEmbed(queue)], ephemeral: true });
            } else if (id === 'music_stop') {
                cleanupQueue(interaction.guild.id);
                await interaction.update({ content: '⏹️ Đã dừng nhạc và ngắt kết nối!', embeds: [], components: [] });
            }
        }

        if (id.startsWith('pl_')) {
            const [action, ownerId] = id.split(':');
            if (ownerId && interaction.user.id !== ownerId) {
                return interaction.reply({ content: '⚠️ Đây là Playlist của người khác!', ephemeral: true });
            }
            const u = getUser(interaction.guild.id, interaction.user.id, interaction.user.username);
            if (action === 'pl_play_all') {
                const voiceChannel = interaction.member.voice.channel;
                if (!voiceChannel) return interaction.reply({ content: '🔊 Bạn cần vào kênh thoại trước!', ephemeral: true });
                if (!u.playlist.length) return interaction.reply({ content: '⚠️ Playlist trống!', ephemeral: true });
                await interaction.reply(`▶️ Đang nạp **${u.playlist.length} bài hát** từ Playlist cá nhân...`);
                await enqueuePrebuiltSongs(interaction.guild, interaction.channel, voiceChannel, u.playlist, interaction.member);
            } else if (action === 'pl_clear') {
                u.playlist = [];
                saveDB();
                await interaction.update(buildPlaylistPayload(interaction.guild.id, interaction.member));
            }
        }

        if (id.startsWith('band_')) {
            const [action, ownerId] = id.split(':');
            if (ownerId && interaction.user.id !== ownerId) {
                return interaction.reply({ content: '⚠️ Hãy gõ `/bang` hoặc `!bang` để mở bảng Ban Nhạc của bạn!', ephemeral: true });
            }
            if (action === 'band_leave') {
                const res = leaveBand(interaction.guild.id, interaction.member);
                if (res.error) return interaction.reply({ content: res.error, ephemeral: true });
                await interaction.update({
                    content: res.message,
                    embeds: [buildBandEmbed(interaction.guild.id, interaction.member)],
                    components: buildBandButtons(interaction.guild.id, interaction.member)
                });
            } else if (action === 'band_top') {
                await interaction.reply({
                    embeds: [buildBandLeaderboardEmbed(interaction.guild)],
                    ephemeral: true
                });
            }
        }

        if (id === 'boss_attack') {
            const res = attackBoss(interaction.guild.id, interaction.member);
            if (res.error) return interaction.reply({ content: res.error, ephemeral: true });

            if (res.winEmbed) {
                await interaction.update({
                    content: res.logMsg,
                    embeds: [buildBossEmbed(res.boss), res.winEmbed],
                    components: [buildBossButton(true)]
                });
            } else {
                await interaction.update({
                    content: res.logMsg,
                    embeds: [buildBossEmbed(res.boss)],
                    components: [buildBossButton(false)]
                });
            }
        }

        if (id.startsWith('arena_')) {
            const [action, duelId] = id.split(':');
            const duel = arenaChallenges.get(duelId);
            if (!duel) {
                return interaction.reply({ content: '⌛ Lời khiêu chiến Đấu Trường đã hết hạn!', ephemeral: true });
            }
            if (interaction.user.id !== duel.p2) {
                return interaction.reply({ content: '⚠️ Chỉ người bị khiêu chiến mới có thể bấm nút này!', ephemeral: true });
            }

            arenaChallenges.delete(duelId);
            if (action === 'arena_decline') {
                return interaction.update({
                    content: `🏳️ <@${duel.p2}> đã từ chối lời khiêu chiến Đấu Trường của <@${duel.p1}>.`,
                    embeds: [],
                    components: []
                });
            }

            const m1 = await interaction.guild.members.fetch(duel.p1).catch(() => null);
            const m2 = interaction.member;
            if (!m1) {
                return interaction.update({ content: '❌ Không tìm thấy người khiêu chiến trong máy chủ!', embeds: [], components: [] });
            }

            const res = simulateRpgArena(interaction.guild.id, m1, m2, duel.bet);
            if (res.error) {
                return interaction.update({ content: res.error, embeds: [], components: [] });
            }
            await interaction.update({ content: null, embeds: [res.embed], components: [] });
        }

        if (id.startsWith('pvp:')) {
            const [, matchId, move] = id.split(':');
            const match = pvpGames.get(matchId);
            if (!match) return interaction.reply({ content: '⌛ Trận đấu đã kết thúc hoặc hết hạn!', ephemeral: true });

            const uid = interaction.user.id;
            if (uid !== match.p1 && uid !== match.p2) {
                return interaction.reply({ content: '⚠️ Bạn không phải người tham gia trận đấu này!', ephemeral: true });
            }
            if (match.moves[uid]) {
                return interaction.reply({ content: '✅ Bạn đã chọn nước đi rồi, đang chờ đối thủ!', ephemeral: true });
            }

            match.moves[uid] = move;

            if (!match.moves[match.p1] || !match.moves[match.p2]) {
                return interaction.reply({ content: '🔒 Bạn đã khóa lựa chọn! Đang chờ đối thủ chọn...', ephemeral: true });
            }

            pvpGames.delete(matchId);

            const u1 = getUser(match.guildId, match.p1, match.p1Name);
            const u2 = getUser(match.guildId, match.p2, match.p2Name);

            if (u1.gold < match.bet || u2.gold < match.bet) {
                return interaction.update({
                    content: '⚠️ Trận đấu bị hủy vì một trong hai người chơi không còn đủ số vàng cược!',
                    embeds: [],
                    components: []
                });
            }

            const m1 = match.moves[match.p1];
            const m2 = match.moves[match.p2];
            const labels = { keo: '✌️ Kéo', bua: '✊ Búa', bao: '🖐️ Bao' };

            let resultText = '';
            if (m1 === m2) {
                resultText = '🤝 **HÒA NHAU!** Hoàn lại tiền cược cho cả hai bên.';
            } else if (
                (m1 === 'keo' && m2 === 'bao') ||
                (m1 === 'bua' && m2 === 'keo') ||
                (m1 === 'bao' && m2 === 'bua')
            ) {
                u1.gold += match.bet;
                u2.gold = Math.max(0, u2.gold - match.bet);
                resultText = `🏆 **<@${match.p1}> CHIẾN THẮNG** và giành được **+${match.bet.toLocaleString()} 🪙**!`;
            } else {
                u2.gold += match.bet;
                u1.gold = Math.max(0, u1.gold - match.bet);
                resultText = `🏆 **<@${match.p2}> CHIẾN THẮNG** và giành được **+${match.bet.toLocaleString()} 🪙**!`;
            }
            saveDB();

            const resEmbed = new EmbedBuilder()
                .setColor('#2ECC71')
                .setTitle('⚔️ KẾT QUẢ OẲN TÙ TÌ PVP')
                .setDescription(
                    `• <@${match.p1}> ra: **${labels[m1]}**\n` +
                    `• <@${match.p2}> ra: **${labels[m2]}**\n\n${resultText}`
                );

            await interaction.update({ embeds: [resEmbed], components: [] });
        }

        if (id.startsWith('game_') || id.startsWith('shop_') || id.startsWith('bag_') || id.startsWith('quest_')) {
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
            } else if (action === 'game_fish') {
                const res = handleFish(guildId, member);
                if (res.content) return interaction.reply({ content: res.content, ephemeral: true });
                await interaction.update({ embeds: [buildProfileEmbed(guildId, member), res.embed], components: rows });
            } else if (action === 'game_heal') {
                const res = handleHeal(guildId, member);
                if (res.content) return interaction.reply({ content: res.content, ephemeral: true });
                await interaction.update({ embeds: [buildProfileEmbed(guildId, member), res.embed], components: rows });
            } else if (action === 'game_daily') {
                const res = claimDailyReward(guildId, member.id, member.user.username);
                if (res.error) return interaction.reply({ content: res.error, ephemeral: true });
                await interaction.update({ embeds: [buildProfileEmbed(guildId, member), res.embed], components: rows });
            } else if (action === 'game_upgrade_wp' || action === 'game_upgrade_ar') {
                const res = handleUpgrade(guildId, member, action === 'game_upgrade_wp' ? 'wp' : 'ar');
                if (res.content) return interaction.reply({ content: res.content, ephemeral: true });
                await interaction.update({ embeds: [buildProfileEmbed(guildId, member), res.embed], components: rows });
            } else if (action === 'game_gacha') {
                const res = handleGacha(guildId, member);
                if (res.content) return interaction.reply({ content: res.content, ephemeral: true });
                await interaction.update({ embeds: [buildProfileEmbed(guildId, member), res.embed], components: rows });
            } else if (action === 'game_quests') {
                await interaction.update({
                    embeds: [buildQuestsEmbed(guildId, member)],
                    components: buildQuestsButtons(guildId, member)
                });
            } else if (action.startsWith('quest_claim_')) {
                const questKey = action.replace('quest_claim_', '');
                const res = claimQuestReward(guildId, member, questKey);
                if (res.error) return interaction.reply({ content: res.error, ephemeral: true });
                const notice = new EmbedBuilder().setColor('#2ECC71').setDescription(res.message);
                await interaction.update({
                    embeds: [buildQuestsEmbed(guildId, member), notice],
                    components: buildQuestsButtons(guildId, member)
                });
            } else if (action === 'game_tiers') {
                await interaction.reply({
                    embeds: [buildMusicTiersEmbed(guildId, member)],
                    ephemeral: true
                });
            } else if (action === 'game_bag') {
                await interaction.update({
                    embeds: [buildBagEmbed(guildId, member)],
                    components: buildBagButtons(guildId, member)
                });
            } else if (action.startsWith('bag_use_')) {
                const itemType = action.replace('bag_use_', '');
                const res = handleUseBagItem(guildId, member, itemType);
                if (res.error) return interaction.reply({ content: res.error, ephemeral: true });
                const notice = new EmbedBuilder().setColor('#2ECC71').setDescription(res.message);
                await interaction.update({
                    embeds: [buildBagEmbed(guildId, member), notice],
                    components: buildBagButtons(guildId, member)
                });
            } else if (action === 'game_shop') {
                await interaction.update({
                    embeds: [buildShopEmbed(guildId, member)],
                    components: buildShopButtons(member.id)
                });
            } else if (action === 'game_back') {
                await interaction.update({
                    embeds: [buildProfileEmbed(guildId, member)],
                    components: rows
                });
            } else if (action.startsWith('shop_buy_')) {
                const u = getUser(guildId, member.id, member.user.username);
                let msg = '';
                if (action === 'shop_buy_potion') {
                    if (u.gold < 150) return interaction.reply({ content: '❌ Cần **150 🪙**!', ephemeral: true });
                    u.gold -= 150;
                    u.bag.potion += 1;
                    msg = '✅ Đã mua **+1 🧪 Bình Máu Đại** vào túi đồ!';
                } else if (action === 'shop_buy_charm') {
                    if (u.gem < 3) return interaction.reply({ content: '❌ Cần **3 💎 Đá Quý**!', ephemeral: true });
                    u.gem -= 3;
                    u.boostUntil = Math.max(Date.now(), u.boostUntil) + 15 * 60 * 1000;
                    msg = '🔥 Đã kích hoạt **Bùa May Mắn x2 Vàng & EXP** trong 15 phút (Cộng dồn với Boost Nhạc Đạo & Ban Nhạc)!';
                } else if (action === 'shop_buy_chest') {
                    if (u.gold < 400) return interaction.reply({ content: '❌ Cần **400 🪙**!', ephemeral: true });
                    u.gold -= 400;
                    const winGold = 250 + Math.floor(Math.random() * 600);
                    const winGem = Math.floor(Math.random() * 4);
                    u.gold += winGold;
                    u.gem += winGem;
                    const { addExp } = require('./database');
                    addExp(guildId, member.id, member.user.username, 120);
                    msg = `🧰 Mở Rương Kho Báu nhận được: **+${winGold.toLocaleString()} 🪙**, **+${winGem} 💎** và **+120 EXP**!`;
                } else if (action === 'shop_buy_rod') {
                    const cost = u.rodLevel * 300;
                    if (u.gold < cost) return interaction.reply({ content: `❌ Cần **${cost.toLocaleString()} 🪙**!`, ephemeral: true });
                    u.gold -= cost;
                    u.rodLevel += 1;
                    msg = `🎣 Nâng cấp thành công **Cần Câu +${u.rodLevel}**!`;
                } else if (action === 'shop_buy_title') {
                    if (u.customTitle === 'Trùm Phòng Trà') {
                        return interaction.reply({ content: '✅ Bạn đã sở hữu danh hiệu **[Trùm Phòng Trà]** rồi!', ephemeral: true });
                    }
                    if (u.gem < 20) return interaction.reply({ content: '❌ Cần **20 💎 Đá Quý**!', ephemeral: true });
                    u.gem -= 20;
                    u.customTitle = 'Trùm Phòng Trà';
                    msg = '👑 Chúc mừng! Bạn đã sở hữu danh hiệu phụ **[Trùm Phòng Trà]**!';
                }
                saveDB();
                const notice = new EmbedBuilder().setColor('#2ECC71').setDescription(msg);
                await interaction.update({
                    embeds: [buildShopEmbed(guildId, member), notice],
                    components: buildShopButtons(member.id)
                });
            }
        }
    }
});

// Lệnh gõ tắt bằng Prefix (!) — hỗ trợ cả trong Server và DM cho OWNER_ID
client.on('messageCreate', async message => {
    if (message.author.bot || !message.content.startsWith(PREFIX)) return;

    const args = message.content.slice(PREFIX.length).trim().split(/ +/);
    const cmd = args.shift().toLowerCase();

    // Lệnh quản trị của Chủ Bot (dùng được cả trong Server lẫn DM)
    if (cmd === 'duyet' || cmd === 'duyetserver') {
        if (!isOwner(message.author.id)) return;
        const targetId = (args[0] || message.guild?.id || '').trim();
        if (!targetId) return message.reply('⚠️ Hãy nhập ID server! Ví dụ: `!duyet 123456789012345678`');
        approveGuild(targetId);
        return message.reply(`✅ Đã **CẤP PHÉP** cho bot hoạt động tại server \`${targetId}\`!`);
    }
    if (cmd === 'huyduyet') {
        if (!isOwner(message.author.id)) return;
        const targetId = (args[0] || message.guild?.id || '').trim();
        if (!targetId) return message.reply('⚠️ Hãy nhập ID server! Ví dụ: `!huyduyet 123456789012345678`');
        revokeGuild(targetId);
        cleanupQueue(targetId);
        clearBoss(targetId);
        return message.reply(`⛔ Đã **THU HỒI QUYỀN** hoạt động của bot tại server \`${targetId}\`!`);
    }
    if (cmd === 'dsserver') {
        if (!isOwner(message.author.id)) return;
        const list = getApprovedGuilds();
        const formatted = list.length
            ? list.map((id, i) => {
                const g = client.guilds.cache.get(id);
                return `${i + 1}. **${g ? g.name : 'Server ngoài cache'}** (\`${id}\`)`;
            }).join('\n')
            : '_Chưa có server nào được cấp phép._';
        return message.reply(`📋 **Danh sách server được cấp phép (${list.length}):**\n${formatted}`);
    }

    if (!message.guild) return;

    // Chặn toàn bộ lệnh nếu server chưa được duyệt
    if (!isGuildApproved(message.guild.id)) {
        return;
    }

    if (cmd === 'p' || cmd === 'play') {
        const voiceChannel = message.member.voice.channel;
        if (!voiceChannel) return message.reply('🔊 Bạn cần vào kênh thoại trước!');
        const query = args.join(' ');
        if (!query) return message.reply('⚠️ Hãy nhập tên bài hát hoặc link YouTube! Ví dụ: `!p Lạc Trôi`');
        await playSong(message.guild, message.channel, voiceChannel, query, message.member);
    } else if (cmd === 'np' || cmd === 'nowplaying') {
        const queue = getQueue(message.guild.id);
        if (!queue || !queue.songs.length) return message.reply('❌ Hiện không có bài hát nào đang phát!');
        await message.reply({
            embeds: [createNowPlayingEmbed(queue.songs[0], queue)],
            components: createMusicControlButtons(queue)
        });
    } else if (cmd === 'vol' || cmd === 'volume') {
        const queue = getQueue(message.guild.id);
        if (!queue) return message.reply('❌ Hiện không có bài hát nào đang phát!');
        if (!message.member.voice.channel || message.member.voice.channel.id !== queue.voiceChannel.id) {
            return message.reply('🔊 Bạn phải ở cùng kênh thoại với bot!');
        }
        const pct = parseInt(args[0], 10);
        if (isNaN(pct) || pct < 10 || pct > 200) {
            return message.reply('⚠️ Nhập mức âm lượng từ `10` đến `200`! Ví dụ: `!vol 120`');
        }
        queue.volume = Number((pct / 100).toFixed(2));
        if (queue.currentResource?.volume) queue.currentResource.volume.setVolume(queue.volume);
        await message.reply(`🔊 Đã chỉnh âm lượng thành **${pct}%**!`);
    } else if (cmd === 'loop') {
        const queue = getQueue(message.guild.id);
        if (!queue) return message.reply('❌ Hiện không có bài hát nào đang phát!');
        if (!message.member.voice.channel || message.member.voice.channel.id !== queue.voiceChannel.id) {
            return message.reply('🔊 Bạn phải ở cùng kênh thoại với bot!');
        }
        const mode = args[0]?.toLowerCase();
        if (!['off', 'song', 'queue'].includes(mode)) {
            return message.reply('⚠️ Chọn chế độ lặp: `!loop off`, `!loop song` hoặc `!loop queue`');
        }
        queue.loop = mode;
        const labelMap = { off: 'Tắt lặp', song: 'Lặp 1 bài hiện tại', queue: 'Lặp toàn bộ hàng đợi' };
        await message.reply(`🔁 Đã chuyển chế độ lặp sang: **${labelMap[mode]}**!`);
    } else if (cmd === 'skip' || cmd === 'next') {
        const queue = getQueue(message.guild.id);
        if (!queue) return message.reply('❌ Hiện không có bài hát nào đang phát!');
        if (!message.member.voice.channel || message.member.voice.channel.id !== queue.voiceChannel.id) {
            return message.reply('🔊 Bạn phải ở cùng kênh thoại với bot!');
        }
        const res = skipSong(message.guild.id);
        if (res.error) return message.reply(res.error);
        await message.reply('⏭️ Đã bỏ qua bài hát hiện tại!');
    } else if (cmd === 'stop' || cmd === 'leave') {
        const queue = getQueue(message.guild.id);
        if (!queue) return message.reply('❌ Bot hiện không phát nhạc!');
        if (!message.member.voice.channel || message.member.voice.channel.id !== queue.voiceChannel.id) {
            return message.reply('🔊 Bạn phải ở cùng kênh thoại với bot!');
        }
        cleanupQueue(message.guild.id);
        await message.reply('⏹️ Đã dừng nhạc và rời khỏi kênh thoại!');
    } else if (cmd === 'q' || cmd === 'queue') {
        const queue = getQueue(message.guild.id);
        if (!queue || !queue.songs.length) return message.reply('📜 Hàng đợi hiện đang trống!');
        await message.reply({ embeds: [buildQueueEmbed(queue)] });
    } else if (cmd === 'xoa') {
        const queue = getQueue(message.guild.id);
        const idx = parseInt(args[0], 10);
        if (!queue || isNaN(idx) || idx < 1 || idx >= queue.songs.length) {
            return message.reply('⚠️ Nhập số thứ tự bài chờ hợp lệ (từ `1` trở lên)! Ví dụ: `!xoa 2`');
        }
        const [removed] = queue.songs.splice(idx, 1);
        await message.reply(`🗑️ Đã xóa **${removed.title}** khỏi hàng đợi!`);
    } else if (cmd === 'pl' || cmd === 'playlist') {
        await message.reply(buildPlaylistPayload(message.guild.id, message.member));
    } else if (cmd === 'rpg' || cmd === 'game') {
        await message.reply({
            embeds: [buildProfileEmbed(message.guild.id, message.member)],
            components: buildUserGameRows(message.member.id)
        });
    } else if (cmd === 'nv' || cmd === 'nhiemvu') {
        await message.reply({
            embeds: [buildQuestsEmbed(message.guild.id, message.member)],
            components: buildQuestsButtons(message.guild.id, message.member)
        });
    } else if (cmd === 'tui' || cmd === 'bag') {
        await message.reply({
            embeds: [buildBagEmbed(message.guild.id, message.member)],
            components: buildBagButtons(message.guild.id, message.member)
        });
    } else if (cmd === 'nhacdao' || cmd === 'moc') {
        await message.reply({
            embeds: [buildMusicTiersEmbed(message.guild.id, message.member)]
        });
    } else if (cmd === 'nhacnho') {
        const u = getUser(message.guild.id, message.member.id, message.member.user.username);
        u.dmRemind = !u.dmRemind;
        saveDB();
        await message.reply(
            u.dmRemind
                ? '🔔 **Đã BẬT** tự động nhắn tin riêng (DM) nhắc nhở điểm danh kèm phần quà!'
                : '🔕 **Đã TẮT** thông báo nhắc nhở điểm danh qua tin nhắn riêng.'
        );
    } else if (cmd === 'bang' || cmd === 'band') {
        const sub = args[0]?.toLowerCase();
        const param = args.slice(1).join(' ');
        if (sub === 'tao') {
            const res = createBand(message.guild.id, message.member, param);
            if (res.error) return message.reply(res.error);
            return message.reply({
                content: `🎉 Thành lập Ban Nhạc **${res.band.name}** thành công!`,
                embeds: [buildBandEmbed(message.guild.id, message.member)],
                components: buildBandButtons(message.guild.id, message.member)
            });
        }
        if (sub === 'vao') {
            const res = joinBand(message.guild.id, message.member, param);
            if (res.error) return message.reply(res.error);
            return message.reply({
                content: `✅ Gia nhập Ban Nhạc **${res.band.name}** thành công!`,
                embeds: [buildBandEmbed(message.guild.id, message.member)],
                components: buildBandButtons(message.guild.id, message.member)
            });
        }
        if (sub === 'conghien') {
            const amount = parseInt(param, 10);
            const res = donateBand(message.guild.id, message.member, amount);
            if (res.error) return message.reply(res.error);
            return message.reply({
                content: `💎 <@${message.member.id}> đã cống hiến **${amount.toLocaleString()} 🪙** giúp Ban Nhạc **${res.band.name}** tăng thêm **+${res.gainedMinutes} phút cộng hưởng** (Hiện đạt **Lv.${res.bonus.bandLevel}**)!`,
                embeds: [buildBandEmbed(message.guild.id, message.member)],
                components: buildBandButtons(message.guild.id, message.member)
            });
        }
        if (sub === 'kick') {
            const target = message.mentions.members.first();
            if (!target) return message.reply('⚠️ Cú pháp: `!bang kick @thanh_vien`');
            const res = kickBandMember(message.guild.id, message.member, target.id);
            if (res.error) return message.reply(res.error);
            return message.reply({
                content: `👢 Trưởng bang đã mời <@${res.kickedUserId}> rời khỏi Ban Nhạc **${res.band.name}**.`,
                embeds: [buildBandEmbed(message.guild.id, message.member)],
                components: buildBandButtons(message.guild.id, message.member)
            });
        }
        if (sub === 'roi') {
            const res = leaveBand(message.guild.id, message.member);
            if (res.error) return message.reply(res.error);
            return message.reply(res.message);
        }
        await message.reply({
            embeds: [buildBandEmbed(message.guild.id, message.member)],
            components: buildBandButtons(message.guild.id, message.member)
        });
    } else if (cmd === 'dt' || cmd === 'dautruong') {
        const opponent = message.mentions.members.first();
        const betArg = args.find(a => /^\d+$/.test(a));
        const bet = betArg ? parseInt(betArg, 10) : NaN;
        if (!opponent || isNaN(bet)) {
            return message.reply('⚠️ Cú pháp: `!dt @nguoi_choi <số_vàng>` (Ví dụ: `!dt @BanBe 200`)');
        }
        await message.reply(createArenaChallenge(message.guild.id, message.member, opponent, bet));
    } else if (cmd === 'chuyenvang' || cmd === 'pay') {
        const receiver = message.mentions.members.first();
        const amountArg = args.find(a => /^\d+$/.test(a));
        const amount = amountArg ? parseInt(amountArg, 10) : NaN;
        if (!receiver || isNaN(amount)) {
            return message.reply('⚠️ Cú pháp: `!chuyenvang @nguoi_nhan <số_vàng>` (Ví dụ: `!chuyenvang @BanBe 500`)');
        }
        const res = transferGold(message.guild.id, message.member, receiver, amount);
        if (res.error) return message.reply(res.error);
        await message.reply({ embeds: [res.embed] });
    } else if (cmd === 'boss') {
        const boss = spawnBoss(message.guild.id);
        await message.reply({
            embeds: [buildBossEmbed(boss)],
            components: [buildBossButton(false)]
        });
    } else if (cmd === 'tx' || cmd === 'taixiu') {
        const choice = args.find(a => ['tai', 'xiu'].includes(a.toLowerCase()))?.toLowerCase();
        const betArg = args.find(a => /^\d+$/.test(a));
        const bet = betArg ? parseInt(betArg, 10) : NaN;
        if (!choice || isNaN(bet)) {
            return message.reply('⚠️ Cú pháp: `!tx <tai/xiu> <số_vàng>` (Ví dụ: `!tx tai 100`)');
        }
        await message.reply(playTaiXiu(message.guild.id, message.member, choice, bet));
    } else if (cmd === 'bc' || cmd === 'baucua') {
        const pick = args.find(a => Object.keys(BAUCUA_ITEMS).includes(a.toLowerCase()))?.toLowerCase();
        const betArg = args.find(a => /^\d+$/.test(a));
        const bet = betArg ? parseInt(betArg, 10) : NaN;
        if (!pick || isNaN(bet)) {
            return message.reply('⚠️ Cú pháp: `!bc <bau/cua/tom/ca/ga/nai> <số_vàng>` (Ví dụ: `!bc cua 100`)');
        }
        await message.reply(playBauCua(message.guild.id, message.member, pick, bet));
    } else if (cmd === 'pvp') {
        const opponent = message.mentions.members.first();
        const betArg = args.find(a => /^\d+$/.test(a));
        const bet = betArg ? parseInt(betArg, 10) : NaN;
        if (!opponent || isNaN(bet)) {
            return message.reply('⚠️ Cú pháp: `!pvp @nguoi_choi <số_vàng>` (Ví dụ: `!pvp @BanBe 100`)');
        }
        await message.reply(createPvpChallenge(message.guild.id, message.member, opponent, bet));
    } else if (cmd === 'top' || cmd === 'bxh') {
        await message.reply({ embeds: [buildLeaderboardEmbed(message.guild)] });
    } else if (cmd === 'help') {
        await message.reply({ embeds: [buildHelpEmbed()] });
    }
});

function gracefulShutdown() {
    saveDB();
    cleanupAllQueues();
    process.exit(0);
}

process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);

client.login(process.env.DISCORD_TOKEN);