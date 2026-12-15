const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getUser, addExp, getTopUsers, saveDB } = require('./database');

const MONSTERS = [
    { name: 'Slime Rừng Xanh', minLv: 1, hp: 40, atk: 6, exp: 35, gold: 80, icon: '🟢' },
    { name: 'Sói Hoang Bóng Đêm', minLv: 2, hp: 85, atk: 14, exp: 75, gold: 160, icon: '🐺' },
    { name: 'Yêu Tinh Hầm Mỏ', minLv: 4, hp: 150, atk: 24, exp: 140, gold: 300, icon: '👺' },
    { name: 'Hiệp Sĩ Hắc Ám', minLv: 7, hp: 280, atk: 42, exp: 280, gold: 600, icon: '⚔️' },
    { name: 'Cổ Long Dung Nham', minLv: 10, hp: 500, atk: 70, exp: 550, gold: 1200, icon: '🐉' }
];

function createProgressBar(current, max, length = 10) {
    const filled = Math.max(0, Math.min(length, Math.round((current / max) * length)));
    return '🟩'.repeat(filled) + '⬛'.repeat(length - filled);
}

function buildProfileEmbed(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const nextExp = u.level * 150;
    const totalAtk = u.atk + u.weaponLevel * 8;
    const totalDef = u.def + u.armorLevel * 5;

    return new EmbedBuilder()
        .setColor('#FFD700')
        .setAuthor({ name: `HỒ SƠ TU LUYỆN • ${member.user.username.toUpperCase()}`, iconURL: member.user.displayAvatarURL() })
        .setThumbnail(member.user.displayAvatarURL())
        .addFields(
            { name: '🏅 Cấp Độ', value: `**Lv.${u.level}**\n${createProgressBar(u.exp, nextExp, 8)} (\`${u.exp}/${nextExp}\`)`, inline: false },
            { name: '❤️ Sinh Lực', value: `\`${u.hp}/${u.maxHp}\``, inline: true },
            { name: '⚔️ Công Kích', value: `\`${totalAtk}\` (Vũ khí +${u.weaponLevel})`, inline: true },
            { name: '🛡️ Phòng Thủ', value: `\`${totalDef}\` (Giáp +${u.armorLevel})`, inline: true },
            { name: '💰 Tài Sản', value: `🪙 **${u.gold.toLocaleString()}** Vàng\n💎 **${u.gem}** Đá Quý`, inline: true },
            { name: '🎧 Thời gian nghe nhạc', value: `\`${Math.floor(u.musicSeconds / 60)} phút\``, inline: true }
        )
        .setFooter({ text: 'Bấm các nút bên dưới để cày cuốc, rèn đồ hoặc chơi mini-game!' });
}

function buildGameActionRows() {
    const row1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('game_hunt').setLabel('⚔️ Săn Quái').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('game_mine').setLabel('⛏️ Đào Khoáng').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('game_heal').setLabel('🧪 Hồi Máu (50🪙)').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('game_daily').setLabel('🎁 Điểm Danh').setStyle(ButtonStyle.Secondary)
    );

    const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('game_upgrade_wp').setLabel('🔨 Rèn Vũ Khí').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('game_upgrade_ar').setLabel('🛡️ Rèn Giáp').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('game_gacha').setLabel('🎰 Vòng Quay (100🪙)').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('game_top').setLabel('🏆 BXH Server').setStyle(ButtonStyle.Success)
    );

    return [row1, row2];
}

function handleHunt(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const now = Date.now();
    if (now - u.lastHunt < 8000) {
        const wait = Math.ceil((8000 - (now - u.lastHunt)) / 1000);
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
    const dmgTaken = Math.max(5, (monster.atk - Math.floor(playerDef * 0.6)) * Math.max(1, turnsToKill - 1));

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
                .setDescription(`Bạn bị mất **${lostGold} Vàng** tiền viện phí và được hồi lại 30% HP. Hãy nâng cấp trang bị mạnh hơn!`)
        };
    }

    const goldEarned = monster.gold + Math.floor(Math.random() * 40);
    u.gold += goldEarned;
    const gemDrop = Math.random() < 0.25 ? 1 : 0;
    u.gem += gemDrop;

    const { leveledUp } = addExp(guildId, member.id, member.user.username, monster.exp);
    saveDB();

    let desc = `Bạn tiêu diệt **${monster.icon} ${monster.name}** trong **${turnsToKill} hiệp**!\n` +
               `• Sát thương phải chịu: \`-${dmgTaken} HP\` (Còn \`${u.hp}/${u.maxHp} HP\`)\n` +
               `• Chiến lợi phẩm: **+${goldEarned} 🪙** | **+${monster.exp} EXP**` +
               (gemDrop ? ` | **+${gemDrop} 💎 Đá Quý**` : '');

    if (leveledUp) {
        desc += `\n\n🎉 **CHÚC MỪNG THĂNG CẤP! Bạn đã đạt Cấp ${u.level} và được hồi đầy HP!**`;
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
    if (now - u.lastMine < 12000) {
        const wait = Math.ceil((12000 - (now - u.lastMine)) / 1000);
        return { content: `⛏️ Cuốc chim đang nóng! Nghỉ tay **${wait} giây** nhé.` };
    }
    u.lastMine = now;

    const ores = [
        { name: 'Quặng Đồng', gold: 70, gem: 0, exp: 20, icon: '🟫' },
        { name: 'Quặng Bạc', gold: 140, gem: 0, exp: 35, icon: '⬜' },
        { name: 'Quặng Vàng Ròng', gold: 280, gem: 1, exp: 60, icon: '🟨' },
        { name: 'Mạch Kim Cương Cổ Đại', gold: 500, gem: 3, exp: 120, icon: '💎' }
    ];
    const roll = Math.random();
    const found = roll < 0.45 ? ores[0] : roll < 0.75 ? ores[1] : roll < 0.93 ? ores[2] : ores[3];

    u.gold += found.gold;
    u.gem += found.gem;
    addExp(guildId, member.id, member.user.username, found.exp);
    saveDB();

    return {
        embed: new EmbedBuilder()
            .setColor('#3498DB')
            .setTitle('⛏️ THU HOẠCH HẦM MỎ')
            .setDescription(`Bạn đào trúng **${found.icon} ${found.name}**!\nNhận được: **+${found.gold} 🪙 Vàng** | **+${found.gem} 💎 Đá Quý** | **+${found.exp} EXP**`)
    };
}

function handleUpgrade(guildId, member, type) {
    const u = getUser(guildId, member.id, member.user.username);
    const currentLv = type === 'wp' ? u.weaponLevel : u.armorLevel;
    const cost = currentLv * 250;

    if (u.gold < cost) {
        return { content: `❌ Không đủ vàng! Cần **${cost.toLocaleString()} 🪙** để nâng lên **+${currentLv + 1}** (Bạn đang có **${u.gold.toLocaleString()} 🪙**).` };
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
        return `${medal} **${u.name}** — Lv.**${u.level}** | 🪙 \`${u.gold.toLocaleString()}\` | 💎 \`${u.gem}\``;
    });

    return new EmbedBuilder()
        .setColor('#F1C40F')
        .setTitle(`🏆 BẢNG XẾP HẠNG CAO THỦ • ${guild.name.toUpperCase()}`)
        .setDescription(lines.length ? lines.join('\n') : 'Chưa có ai cày cuốc trong máy chủ này!')
        .setTimestamp();
}

module.exports = {
    buildProfileEmbed,
    buildGameActionRows,
    handleHunt,
    handleMine,
    handleUpgrade,
    handleGacha,
    buildLeaderboardEmbed
};