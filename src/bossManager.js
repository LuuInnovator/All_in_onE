const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getUser, addExp, getCombatStats, saveDB } = require('./database');

const activeBosses = new Map();
const BOSS_TTL_MS = 30 * 60 * 1000;

const BOSS_POOL = [
    { name: '👹 Ma Vương Hỗn Âm', maxHp: 3500, goldPool: 3000, exp: 300 },
    { name: '🐉 Cổ Long Trầm Luân', maxHp: 5000, goldPool: 4500, exp: 420 },
    { name: '👁️ Chúa Tể Vực Sâu', maxHp: 6500, goldPool: 6000, exp: 550 }
];

function spawnBoss(guildId) {
    const existing = activeBosses.get(guildId);
    if (existing && existing.hp > 0 && Date.now() - existing.spawnedAt < BOSS_TTL_MS) {
        return existing;
    }

    const template = BOSS_POOL[Math.floor(Math.random() * BOSS_POOL.length)];
    const boss = {
        name: template.name,
        maxHp: template.maxHp,
        hp: template.maxHp,
        goldPool: template.goldPool,
        exp: template.exp,
        spawnedAt: Date.now(),
        damageMap: {}
    };
    activeBosses.set(guildId, boss);
    return boss;
}

function clearBoss(guildId) {
    activeBosses.delete(guildId);
}

function buildBossEmbed(boss) {
    const ratio = Math.max(0, Math.min(1, boss.hp / boss.maxHp));
    const filled = Math.round(ratio * 12);
    const bar = '🟥'.repeat(filled) + '⬛'.repeat(12 - filled);

    const hitters = Object.entries(boss.damageMap || {})
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([uid, dmg], i) => `${i + 1}. <@${uid}>: \`${dmg.toLocaleString()} DMG\``);

    return new EmbedBuilder()
        .setColor('#C0392B')
        .setTitle(`🔥 WORLD BOSS: ${boss.name}`)
        .setDescription(
            `${bar}\n` +
            `❤️ **Sinh lực:** \`${boss.hp.toLocaleString()} / ${boss.maxHp.toLocaleString()} HP\`\n` +
            `💰 **Quỹ thưởng:** \`${boss.goldPool.toLocaleString()} 🪙\` + \`${boss.exp} EXP\`\n\n` +
            `**Top Sát Thương:**\n${hitters.length ? hitters.join('\n') : '_Chưa có ai tấn công_'}`
        );
}

function buildBossButton(disabled = false) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('boss_attack')
            .setLabel(disabled ? '💀 Boss Đã Bị Tiêu Diệt' : '⚔️ Tấn Công Boss')
            .setStyle(ButtonStyle.Danger)
            .setDisabled(disabled)
    );
}

function attackBoss(guildId, member) {
    const boss = activeBosses.get(guildId);
    if (!boss || boss.hp <= 0 || Date.now() - boss.spawnedAt >= BOSS_TTL_MS) {
        activeBosses.delete(guildId);
        return { error: '❌ Hiện không có World Boss nào đang xuất hiện! Hãy gõ `/boss` hoặc `!boss` để triệu hồi.' };
    }

    const u = getUser(guildId, member.id, member.user.username);
    const now = Date.now();
    if (now - (u.lastBossHit || 0) < 4000) {
        return { error: `⏳ Chờ **${Math.ceil((4000 - (now - u.lastBossHit)) / 1000)}s** để tung đòn tiếp theo!` };
    }
    u.lastBossHit = now;

    const stats = getCombatStats(u, guildId);
    const isCrit = Math.random() < stats.critChance;
    const dmg = Math.round(stats.totalAtk * (isCrit ? 1.8 : 1.0));
    boss.hp = Math.max(0, boss.hp - dmg);
    boss.damageMap[member.id] = (boss.damageMap[member.id] || 0) + dmg;

    const logMsg = `⚔️ <@${member.id}> tung đòn gây **${dmg.toLocaleString()} sát thương**${isCrit ? ' 💥 **(CHÍ MẠNG!)**' : ''} lên **${boss.name}**!`;

    if (boss.hp <= 0) {
        activeBosses.delete(guildId);
        const entries = Object.entries(boss.damageMap).sort((a, b) => b[1] - a[1]);
        const totalDmg = entries.reduce((sum, [, d]) => sum + d, 0) || 1;
        const rewardLines = entries.map(([uid, d]) => {
            const share = Math.max(0.1, d / totalDmg);
            const targetUser = getUser(guildId, uid);
            const { totalResourceMult } = getCombatStats(targetUser, guildId);
            const goldGain = Math.round(boss.goldPool * share * totalResourceMult);
            targetUser.gold += goldGain;
            targetUser.bag.chest += 1;
            addExp(guildId, uid, targetUser.name, Math.round(boss.exp * share));
            return `• <@${uid}>: **+${goldGain.toLocaleString()} 🪙** + **1 📦 Rương**`;
        });
        saveDB();

        const displayedRewards = rewardLines.slice(0, 15);
        if (rewardLines.length > 15) {
            displayedRewards.push(`*...và ${rewardLines.length - 15} người chơi khác đã nhận quà!*`);
        }

        const winEmbed = new EmbedBuilder()
            .setColor('#2ECC71')
            .setTitle(`🎉 ${boss.name.toUpperCase()} ĐÃ BỊ HẠ GỤC!`)
            .setDescription(`**Phân chia chiến lợi phẩm:**\n${displayedRewards.join('\n')}`);

        return { boss, logMsg, winEmbed };
    }

    saveDB();
    return { boss, logMsg, winEmbed: null };
}

module.exports = {
    spawnBoss,
    attackBoss,
    clearBoss,
    buildBossEmbed,
    buildBossButton
};