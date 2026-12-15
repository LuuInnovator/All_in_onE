const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getUser, addExp, getTopUsers, saveDB } = require('./database');

const MONSTERS = [
    { name: 'Slime Rừng Xanh', minLv: 1, hp: 40, atk: 6, exp: 35, gold: 80, icon: '🟢' },
    { name: 'Sói Hoang Bóng Đêm', minLv: 2, hp: 85, atk: 14, exp: 75, gold: 160, icon: '🐺' },
    { name: 'Yêu Tinh Hầm Mỏ', minLv: 4, hp: 150, atk: 24, exp: 140, gold: 300, icon: '👺' },
    { name: 'Hiệp Sĩ Hắc Ám', minLv: 7, hp: 280, atk: 42, exp: 280, gold: 600, icon: '⚔️' },
    { name: 'Cổ Long Dung Nham', minLv: 10, hp: 500, atk: 70, exp: 550, gold: 1200, icon: '🐉' }
];

const FISH_POOL = [
    { name: 'Cá Chép Đồng', gold: 60, exp: 20, icon: '🐟', weight: 45 },
    { name: 'Cá Thu Đại Dương', gold: 130, exp: 40, icon: '🐠', weight: 30 },
    { name: 'Tôm Hùm Hoàng Kim', gold: 260, exp: 75, icon: '🦞', weight: 15 },
    { name: 'Cá Mập Trắng Cổ Đại', gold: 520, exp: 140, icon: '🦈', weight: 7 },
    { name: 'Rồng Nước Huyền Thoại', gold: 1200, exp: 300, icon: '🐲', weight: 3 }
];

function createProgressBar(current, max, length = 8) {
    const filled = Math.max(0, Math.min(length, Math.round((current / max) * length)));
    return '🟩'.repeat(filled) + '⬛'.repeat(length - filled);
}

function buildProfileEmbed(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const nextExp = u.level * 150;
    const totalAtk = u.atk + u.weaponLevel * 8;
    const totalDef = u.def + u.armorLevel * 5;
    const isBoosted = Date.now() < u.boostUntil;

    return new EmbedBuilder()
        .setColor(isBoosted ? '#FF6F00' : '#FFD700')
        .setAuthor({
            name: `[${u.title}] • ${member.user.username.toUpperCase()}`,
            iconURL: member.user.displayAvatarURL()
        })
        .setThumbnail(member.user.displayAvatarURL())
        .addFields(
            {
                name: `🏅 Cấp Độ Lv.${u.level} ${isBoosted ? '🔥 (ĐANG X2 EXP/VÀNG)' : ''}`,
                value: `${createProgressBar(u.exp, nextExp)} (\`${u.exp}/${nextExp}\`)`,
                inline: false
            },
            { name: '❤️ Sinh Lực', value: `\`${u.hp}/${u.maxHp}\``, inline: true },
            { name: '⚔️ Công / 🛡️ Thủ', value: `\`${totalAtk}\` / \`${totalDef}\``, inline: true },
            { name: '🎒 Trang Bị', value: `⚔️+${u.weaponLevel} | 🛡️+${u.armorLevel} | 🎣+${u.rodLevel}`, inline: true },
            { name: '💰 Tài Sản', value: `🪙 **${u.gold.toLocaleString()}** | 💎 **${u.gem}**`, inline: true },
            { name: '📦 Túi Đồ', value: `🧪 \`${u.bag.potion}\` | 🧰 \`${u.bag.chest}\` | 🧿 \`${u.bag.charm}\``, inline: true },
            { name: '🎧 Nghe Nhạc', value: `\`${Math.floor(u.musicSeconds / 60)} phút\``, inline: true }
        )
        .setFooter({ text: 'Bấm các nút bên dưới để cày cuốc, câu cá, mở túi đồ hoặc vào cửa hàng!' });
}

function buildUserGameRows(userId) {
    const row1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`game_hunt:${userId}`).setLabel('⚔️ Săn Quái').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(`game_mine:${userId}`).setLabel('⛏️ Đào Mỏ').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`game_fish:${userId}`).setLabel('🎣 Câu Cá').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`game_heal:${userId}`).setLabel('🧪 Hồi Máu').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`game_daily:${userId}`).setLabel('🎁 Điểm Danh').setStyle(ButtonStyle.Secondary)
    );

    const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`game_upgrade_wp:${userId}`).setLabel('🔨 Rèn Vũ Khí').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`game_upgrade_ar:${userId}`).setLabel('🛡️ Rèn Giáp').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`game_gacha:${userId}`).setLabel('🎰 Vòng Quay').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`game_shop:${userId}`).setLabel('🏪 Cửa Hàng').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`game_top:${userId}`).setLabel('🏆 BXH').setStyle(ButtonStyle.Secondary)
    );

    return [row1, row2];
}

function buildShopEmbed(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    return new EmbedBuilder()
        .setColor('#1ABC9C')
        .setTitle('🏪 CỬA HÀNG VẬT PHẨM & NÂNG CẤP')
        .setDescription(`Tài sản hiện tại của bạn: **${u.gold.toLocaleString()} 🪙 Vàng** | **${u.gem} 💎 Đá Quý**`)
        .addFields(
            { name: '🧪 Bình Máu Đại (150 🪙)', value: 'Hồi phục lập tức 100% Sinh Lực tối đa.', inline: true },
            { name: '🧿 Bùa May Mắn x2 (3 💎)', value: 'Nhân đôi toàn bộ Vàng & EXP nhận được trong 15 phút!', inline: true },
            { name: '🧰 Rương Kho Báu (400 🪙)', value: 'Mở ngẫu nhiên nhận Vàng lớn, Đá Quý hoặc EXP.', inline: true },
            { name: `🎣 Nâng Cần Câu (+${u.rodLevel} → +${u.rodLevel + 1})`, value: `Giá: **${u.rodLevel * 300} 🪙** — Tăng tỉ lệ câu được cá hiếm!`, inline: true },
            { name: '👑 Danh Hiệu "Đại Gia Âm Nhạc" (20 💎)', value: 'Danh hiệu độc quyền hiển thị trên hồ sơ cá nhân.', inline: true }
        );
}

function buildShopButtons(userId) {
    const row1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`shop_buy_potion:${userId}`).setLabel('🧪 Mua Bình Máu (150🪙)').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`shop_buy_charm:${userId}`).setLabel('🧿 Mua & Dùng Bùa x2 (3💎)').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`shop_buy_chest:${userId}`).setLabel('🧰 Mở Rương (400🪙)').setStyle(ButtonStyle.Primary)
    );
    const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`shop_buy_rod:${userId}`).setLabel('🎣 Nâng Cần Câu').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`shop_buy_title:${userId}`).setLabel('👑 Mua Danh Hiệu (20💎)').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`game_back:${userId}`).setLabel('⬅️ Quay Lại Hồ Sơ').setStyle(ButtonStyle.Danger)
    );
    return [row1, row2];
}

function handleHunt(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const now = Date.now();
    if (now - u.lastHunt < 7000) {
        const wait = Math.ceil((7000 - (now - u.lastHunt)) / 1000);
        return { content: `⏳ Bạn đang hồi sức! Chờ **${wait} giây** nữa để đi săn tiếp.` };
    }
    if (u.hp <= 15) {
        return { content: '🩸 Máu của bạn quá thấp! Hãy bấm **🧪 Hồi Máu** trước khi ra trận.' };
    }

    u.lastHunt = now;
    const availableMonsters = MONSTERS.filter(m => m.minLv <= u.level + 2);
    const monster = availableMonsters[Math.floor(Math.random() * availableMonsters.length)];

    const playerAtk = u.atk + u.weaponLevel * 8;
    const playerDef = u.def + u.armorLevel * 5;

    const turnsToKill = Math.ceil(monster.hp / Math.max(5, playerAtk));
    const dmgTaken = Math.max(4, (monster.atk - Math.floor(playerDef * 0.6)) * Math.max(1, turnsToKill - 1));

    u.hp = Math.max(0, u.hp - dmgTaken);

    if (u.hp === 0) {
        const lostGold = Math.floor(u.gold * 0.1);
        u.gold -= lostGold;
        u.hp = Math.floor(u.maxHp * 0.3);
        saveDB();
        return {
            embed: new EmbedBuilder()
                .setColor('#FF3333')
                .setTitle(`💀 BẠN ĐÃ BỊ ${monster.icon} ${monster.name.toUpperCase()} ĐÁNH BẠI!`)
                .setDescription(`Bạn mất **${lostGold} Vàng** tiền viện phí và được hồi lại 30% HP.`)
        };
    }

    const mult = Date.now() < u.boostUntil ? 2 : 1;
    const goldEarned = (monster.gold + Math.floor(Math.random() * 40)) * mult;
    u.gold += goldEarned;
    const gemDrop = Math.random() < 0.25 ? 1 : 0;
    u.gem += gemDrop;

    const { leveledUp, actualExp } = addExp(guildId, member.id, member.user.username, monster.exp);
    saveDB();

    let desc = `Bạn tiêu diệt **${monster.icon} ${monster.name}** trong **${turnsToKill} hiệp**!\n` +
               `• Sát thương phải chịu: \`-${dmgTaken} HP\` (Còn \`${u.hp}/${u.maxHp} HP\`)\n` +
               `• Chiến lợi phẩm: **+${goldEarned.toLocaleString()} 🪙** | **+${actualExp} EXP**` +
               (gemDrop ? ` | **+${gemDrop} 💎 Đá Quý**` : '');

    if (leveledUp) {
        desc += `\n\n🎉 **CHÚC MỪNG THĂNG CẤP! Đạt Cấp ${u.level} và hồi đầy HP!**`;
    }

    return {
        embed: new EmbedBuilder()
            .setColor('#2ECC71')
            .setTitle('⚔️ CHIẾN THẮNG VANG DỘI!')
            .setDescription(desc)
    };
}

function handleMine(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const now = Date.now();
    if (now - u.lastMine < 10000) {
        const wait = Math.ceil((10000 - (now - u.lastMine)) / 1000);
        return { content: `⛏️ Cuốc chim đang nóng! Nghỉ tay **${wait} giây** nhé.` };
    }
    u.lastMine = now;

    const ores = [
        { name: 'Quặng Đồng', gold: 75, gem: 0, exp: 20, icon: '🟫' },
        { name: 'Quặng Bạc', gold: 150, gem: 0, exp: 35, icon: '⬜' },
        { name: 'Quặng Vàng Ròng', gold: 300, gem: 1, exp: 65, icon: '🟨' },
        { name: 'Mạch Kim Cương Cổ Đại', gold: 550, gem: 3, exp: 130, icon: '💎' }
    ];
    const roll = Math.random();
    const found = roll < 0.45 ? ores[0] : roll < 0.75 ? ores[1] : roll < 0.93 ? ores[2] : ores[3];

    const mult = Date.now() < u.boostUntil ? 2 : 1;
    const goldGain = found.gold * mult;
    u.gold += goldGain;
    u.gem += found.gem;
    const { actualExp } = addExp(guildId, member.id, member.user.username, found.exp);
    saveDB();

    return {
        embed: new EmbedBuilder()
            .setColor('#3498DB')
            .setTitle('⛏️ THU HOẠCH HẦM MỎ')
            .setDescription(`Bạn đào trúng **${found.icon} ${found.name}**!\nNhận: **+${goldGain.toLocaleString()} 🪙** | **+${found.gem} 💎** | **+${actualExp} EXP**`)
    };
}

function handleFish(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const now = Date.now();
    if (now - u.lastFish < 9000) {
        const wait = Math.ceil((9000 - (now - u.lastFish)) / 1000);
        return { content: `🎣 Cá chưa cắn câu! Chờ **${wait} giây** nữa nhé.` };
    }
    u.lastFish = now;

    // Cần câu cấp cao tăng tỉ lệ gặp cá hiếm
    const luckBonus = Math.min(30, u.rodLevel * 3);
    const roll = Math.random() * 100 + luckBonus;
    let caught = FISH_POOL[0];
    if (roll > 115) caught = FISH_POOL[4];
    else if (roll > 100) caught = FISH_POOL[3];
    else if (roll > 80) caught = FISH_POOL[2];
    else if (roll > 50) caught = FISH_POOL[1];

    const mult = Date.now() < u.boostUntil ? 2 : 1;
    const goldGain = caught.gold * mult;
    u.gold += goldGain;
    const { actualExp } = addExp(guildId, member.id, member.user.username, caught.exp);
    saveDB();

    return {
        embed: new EmbedBuilder()
            .setColor('#00BCD4')
            .setTitle('🎣 CÂU CÁ THÀNH CÔNG!')
            .setDescription(`Với **Cần Câu +${u.rodLevel}**, bạn giật lên được **${caught.icon} ${caught.name}**!\nBán được: **+${goldGain.toLocaleString()} 🪙 Vàng** & **+${actualExp} EXP**`)
    };
}

function handleUpgrade(guildId, member, type) {
    const u = getUser(guildId, member.id, member.user.username);
    const currentLv = type === 'wp' ? u.weaponLevel : u.armorLevel;
    const cost = currentLv * 250;

    if (u.gold < cost) {
        return { content: `❌ Không đủ vàng! Cần **${cost.toLocaleString()} 🪙** để nâng lên **+${currentLv + 1}** (Hiện có **${u.gold.toLocaleString()} 🪙**).` };
    }

    u.gold -= cost;
    if (type === 'wp') u.weaponLevel += 1;
    else u.armorLevel += 1;
    saveDB();

    const itemName = type === 'wp' ? `⚔️ Vũ Khí (+${u.weaponLevel})` : `🛡️ Giáp Trụ (+${u.armorLevel})`;
    return {
        embed: new EmbedBuilder()
            .setColor('#9B59B6')
            .setTitle('🔨 RÈN ĐÚC THÀNH CÔNG!')
            .setDescription(`Tiêu hao **${cost.toLocaleString()} 🪙**.\nTrang bị **${itemName}** đã tỏa sáng rực rỡ!`)
    };
}

function handleGacha(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    if (u.gold < 100) return { content: '❌ Bạn cần ít nhất **100 🪙** để quay Vòng Quay May Mắn!' };
    u.gold -= 100;

    const r = Math.random();
    let msg = '';
    if (r < 0.35) {
        msg = '💨 Chúc bạn may mắn lần sau! Trúng ô **Hụt mất tiêu**.';
    } else if (r < 0.70) {
        u.gold += 180;
        msg = '🪙 Trúng túi vàng nhỏ! Nhận **+180 Vàng**.';
    } else if (r < 0.90) {
        u.gem += 3;
        addExp(guildId, member.id, member.user.username, 100);
        msg = '💎 Trúng rương kho báu! Nhận **+3 Đá Quý** và **+100 EXP**.';
    } else {
        u.gold += 1500;
        u.gem += 10;
        msg = '👑 **NỔ HŨ JACKPOT!** Bạn trúng **+1,500 Vàng** và **+10 Đá Quý**!';
    }
    saveDB();

    return {
        embed: new EmbedBuilder()
            .setColor('#E91E63')
            .setTitle('🎰 VÒNG QUAY MAY MẮN')
            .setDescription(msg)
    };
}

function buildLeaderboardEmbed(guild) {
    const top = getTopUsers(guild.id, 'level', 10);
    const lines = top.map((u, idx) => {
        const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `**#${idx + 1}**`;
        return `${medal} **[${u.title || 'Tân Binh'}] ${u.name}** — Lv.**${u.level}** | 🪙 \`${u.gold.toLocaleString()}\` | 💎 \`${u.gem}\``;
    });

    return new EmbedBuilder()
        .setColor('#F1C40F')
        .setTitle(`🏆 BẢNG XẾP HẠNG CAO THỦ • ${guild.name.toUpperCase()}`)
        .setDescription(lines.length ? lines.join('\n') : 'Chưa có ai cày cuốc trong máy chủ này!')
        .setTimestamp();
}

module.exports = {
    buildProfileEmbed,
    buildUserGameRows,
    buildShopEmbed,
    buildShopButtons,
    handleHunt,
    handleMine,
    handleFish,
    handleUpgrade,
    handleGacha,
    buildLeaderboardEmbed
};