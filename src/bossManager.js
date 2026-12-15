const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getUser, addExp, getCombatStats, getMusicTierInfo, saveDB } = require('./database');

const activeBosses = new Map();

const BOSS_POOL = [
    { name: 'Hỏa Ngục Cự Long', maxHp: 3500, atk: 35, rewardGold: 4000, rewardGem: 15, rewardExp: 600, icon: '🐉' },
    { name: 'Ma Vương Tạp Âm', maxHp: 2800, atk: 28, rewardGold: 3200, rewardGem: 12, rewardExp: 500, icon: '🎸' },
    { name: 'Thủy Quái Sóng Siêu Thanh', maxHp: 5200, atk: 45, rewardGold: 6200, rewardGem: 25, rewardExp: 950, icon: '🌊' },
    { name: 'Cổ Thần Hỗn Mang Giao Hưởng', maxHp: 8000, atk: 60, rewardGold: 10000, rewardGem: 40, rewardExp: 1500, icon: '👹' }
];

function createHpBar(hp, maxHp) {
    const ratio = Math.max(0, Math.min(1, hp / maxHp));
    const filled = Math.round(ratio * 12);
    return '🟥'.repeat(filled) + '⬛'.repeat(12 - filled);
}

function buildBossEmbed(boss) {
    const sorted = Object.entries(boss.contributors)
        .sort((a, b) => b[1].dmg - a[1].dmg)
        .slice(0, 5);

    const topText = sorted.length
        ? sorted.map(([id, info], idx) => `${idx + 1}. <@${id}>: **${info.dmg.toLocaleString()}** sát thương`).join('\n')
        : '_Chưa có ai ra đòn! Hãy là người đầu tiên tấn công!_';

    return new EmbedBuilder()
        .setColor(boss.isDead ? '#2ECC71' : '#8E44AD')
        .setTitle(`${boss.icon} BOSS THẾ GIỚI: ${boss.name.toUpperCase()} ${boss.isDead ? '[ĐÃ BỊ TIÊU DIỆT]' : ''}`)
        .setDescription(
            `**Sinh lực Boss:** \`${boss.hp.toLocaleString()} / ${boss.maxHp.toLocaleString()} HP\`\n` +
            `${createHpBar(boss.hp, boss.maxHp)}\n\n` +
            `💰 **Quỹ thưởng chia theo sát thương:** **${boss.rewardGold.toLocaleString()} 🪙** + **${boss.rewardGem} 💎** + **${boss.rewardExp} EXP**\n\n` +
            `⚔️ **Top Sát Thương Hiện Tại:**\n${topText}`
        )
        .setFooter({ text: 'Danh hiệu nghe nhạc càng cao, Công Kích & Chí Mạng đánh Boss càng khủng!' })
        .setTimestamp();
}

function buildBossButton(disabled = false) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('boss_attack')
            .setLabel('⚔️ Tấn Công Boss')
            .setStyle(ButtonStyle.Danger)
            .setDisabled(disabled)
    );
}

function spawnBoss(guildId) {
    const existing = activeBosses.get(guildId);
    if (existing && !existing.isDead) return existing;

    const template = BOSS_POOL[Math.floor(Math.random() * BOSS_POOL.length)];
    const boss = {
        ...template,
        hp: template.maxHp,
        isDead: false,
        contributors: {},
        cooldowns: {}
    };
    activeBosses.set(guildId, boss);
    return boss;
}

function attackBoss(guildId, member) {
    const boss = activeBosses.get(guildId);
    if (!boss || boss.isDead) {
        return { error: '⚠️ Hiện không có Boss nào đang xuất hiện! Hãy dùng `/boss` hoặc `!boss` để triệu hồi.' };
    }

    const now = Date.now();
    const lastHit = boss.cooldowns[member.id] || 0;
    if (now - lastHit < 4000) {
        const wait = Math.ceil((4000 - (now - lastHit)) / 1000);
        return { error: `⏳ Chiêu thức đang hồi! Chờ **${wait} giây** nữa.` };
    }

    const u = getUser(guildId, member.id, member.user.username);
    if (u.hp <= 15) {
        return { error: '🩸 Bạn đang trọng thương! Vào `/rpg` hồi máu trước khi đánh Boss.' };
    }

    boss.cooldowns[member.id] = now;
    const { totalAtk, totalDef, critChance } = getCombatStats(u);
    const tierTitle = getMusicTierInfo(u.musicSeconds).current.title;

    const isCrit = Math.random() < critChance;
    const dmgDealt = Math.floor(totalAtk * (isCrit ? 1.85 : 1.0) * (0.9 + Math.random() * 0.25));
    const dmgTaken = Math.max(3, boss.atk - Math.floor(totalDef * 0.5));

    boss.hp = Math.max(0, boss.hp - dmgDealt);
    u.hp = Math.max(1, u.hp - dmgTaken);

    if (!boss.contributors[member.id]) {
        boss.contributors[member.id] = { name: member.user.username, dmg: 0 };
    }
    boss.contributors[member.id].dmg += dmgDealt;

    let logMsg = `${isCrit ? '💥 **CHÍ MẠNG!**' : '⚔️'} **[${tierTitle}] ${member.user.username}** gây **${dmgDealt.toLocaleString()}** sát thương (chịu \`-${dmgTaken} HP\`).`;

    if (boss.hp === 0 && !boss.isDead) {
        boss.isDead = true;
        const totalDmg = Object.values(boss.contributors).reduce((sum, c) => sum + c.dmg, 0) || 1;
        const rewardLines = [];

        for (const [uid, info] of Object.entries(boss.contributors)) {
            const share = info.dmg / totalDmg;
            const participant = getUser(guildId, uid, info.name);
            const { totalResourceMult } = getCombatStats(participant);

            const goldWon = Math.max(100, Math.round(boss.rewardGold * share * totalResourceMult));
            const gemWon = Math.max(1, Math.round(boss.rewardGem * share));
            const { actualExp } = addExp(guildId, uid, info.name, Math.max(50, Math.round(boss.rewardExp * share)));

            participant.gold += goldWon;
            participant.gem += gemWon;
            rewardLines.push(`• <@${uid}>: **+${goldWon.toLocaleString()} 🪙**, **+${gemWon} 💎**, **+${actualExp} EXP**`);
        }

        saveDB();
        activeBosses.delete(guildId);

        const winEmbed = new EmbedBuilder()
            .setColor('#F1C40F')
            .setTitle(`🎉 BOSS ${boss.name.toUpperCase()} ĐÃ BỊ HẠ GỤC!`)
            .setDescription(`Đòn kết liễu thuộc về **${member.user.username}**!\n\n**Phần thưởng chia theo sát thương & Boost Nhạc Đạo:**\n${rewardLines.join('\n')}`);

        return { boss, logMsg, winEmbed };
    }

    saveDB();
    return { boss, logMsg };
}

module.exports = { spawnBoss, attackBoss, buildBossEmbed, buildBossButton, activeBosses };