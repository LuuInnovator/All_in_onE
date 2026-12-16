require('dotenv').config();
const {
    Client,
    GatewayIntentBits,
    REST,
    Routes,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require('discord.js');

const { cleanupAllQueues } = require('./musicManager');
const { isGuildApproved, getApprovedGuilds, getAllGuilds, getUser, saveDB } = require('./database');
const { calculateDailyRewards } = require('./gameManager');
const { slashCommands } = require('./commands/slashCommands');
const { handleInteraction } = require('./handlers/interactionHandler');
const { handleMessage } = require('./handlers/messageHandler');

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

const OWNER_ID = (process.env.OWNER_ID || '').trim();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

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
        console.log('🚀 Đã đồng bộ Slash Commands v4.7 toàn cầu thành công!');
    } catch (err) {
        console.error('Lỗi đăng ký Slash Commands:', err);
    }

    setTimeout(checkAndSendDailyReminders, 30000);
    setInterval(checkAndSendDailyReminders, 15 * 60 * 1000);
});

client.on('interactionCreate', interaction => handleInteraction(interaction, client));
client.on('messageCreate', message => handleMessage(message, client));

process.on('unhandledRejection', err => {
    console.error('Unhandled Promise Rejection:', err?.message || err);
});

function gracefulShutdown() {
    saveDB();
    cleanupAllQueues();
    process.exit(0);
}

process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);

client.login(process.env.DISCORD_TOKEN);