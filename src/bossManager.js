const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getUser, addExp, getCombatStats, saveDB } = require('./database');

const activeBosses = new Map();
const attackCooldowns = new Map();

const BOSS_POOL = [
    { name: 'Cự Long Trầm Tích', hp: 2500, goldReward: 2500, gemReward: 8, expReward: 600, icon: '🐉' },
    { name: 'Ma Vương Tạp Âm', hp: 3500, goldReward: 3800, gemReward: 12, expReward: 900, icon: '👹' },
    { name: 'Thần Thú Sóng Siêu Thanh', hp: 5000, goldReward: 6000, gemReward: 18, expReward: 1500, icon: '🦁' }
];

function clearBoss(guildId) {
    activeBosses.delete(guildId);
}

function spawnBoss(guildId) {
    let boss = activeBosses.get(guildId);
    if (boss && boss.hp > 0) return boss;

    const template = BOSS_POOL[Math.floor(Math.random() * BOSS_POOL.length)];
    boss = {
        ...template,
        maxHp: template.hp,
        contributors: {},
        spawnedAt: Date.now()
    };
    activeBosses.set(guildId, boss);
    return boss;
}

function buildBossEmbed(boss) {
    const ratio = Math.max(0, Math.min(1, boss.hp / boss.maxHp));
    const filled = Math.round(ratio * 12);
    const hpBar = '🟥'.repeat(filled) + '⬛'.repeat(12 - filled);

    const topHitters = Object.entries(boss.contributors)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([uid, dmg], i) => `${i + 1}. <@${uid}>: \`${dmg.toLocaleString()} sát thương\``)
        .join('\n') || '_Chưa có ai ra đòn!_';

    return new EmbedBuilder()
        .setColor(boss.hp > 0 ? '#E74C3C' : '#2ECC71')
        .setTitle(`${boss.icon} BOSS THẾ GIỚI: ${boss.name.toUpperCase()}`)
        .setDescription(
            `**Sinh lực Boss:** \`${boss.hp.toLocaleString()} / ${boss.maxHp.toLocaleString()} HP\`\n` +
            `${hpBar}\n\n` +
            `**Phần thưởng chia theo sát thương:** **${boss.goldReward.toLocaleString()} 🪙** | **${boss.gemReward} 💎** | **${boss.expReward} EXP**\n\n` +
            `**Top Sát Thương:**\n${topHitters}`
        )
        .setFooter({ text: 'Sát thương được cộng hưởng từ Nhạc Khí, Cảnh Giới Âm Nhạc & Ban Nhạc!' });
}

function buildBossButton(disabled = false) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('boss_attack')
            .setLabel(disabled ? '💀 Boss Đã Bị Tiêu Diệt' : '⚔️ Tấn Công Boss')
            .setStyle(disabled ? ButtonStyle.Secondary : ButtonStyle.Danger)
            .setDisabled(disabled)
    );
}

function attackBoss(guildId, member) {
    const boss = activeBosses.get(guildId);
    if (!boss || boss.hp <= 0) {
        return { error: '⚠️ Hiện không có Boss nào đang xuất hiện! Hãy gõ `/boss` hoặc `!boss` để triệu hồi.' };
    }

    const cdKey = `${guildId}:${member.id}`;
    const now = Date.now();
    const lastHit = attackCooldowns.get(cdKey) || 0;
    if (now - lastHit < 4000) {
        const wait = Math.ceil((4000 - (now - lastHit)) / 1000);
        return { error: `⏳ Chờ **${wait} giây** nữa để tung đòn tiếp theo!` };
    }
    attackCooldowns.set(cdKey, now);

    const u = getUser(guildId, member.id, member.user.username);
    const { totalAtk, critChance, tier } = getCombatStats(u, guildId);
    const isCrit = Math.random() < critChance;
    const damage = Math.round(totalAtk * (isCrit ? 1.6 : 1.0) * (0.9 + Math.random() * 0.25));

    boss.hp = Math.max(0, boss.hp - damage);
    boss.contributors[member.id] = (boss.contributors[member.id] || 0) + damage;

    const logMsg = `${isCrit ? '💥 **CHÍ MẠNG!** ' : '⚔️ '}<@${member.id}> (${tier.title}) gây **${damage.toLocaleString()} sát thương** lên **${boss.name}**!`;

    if (boss.hp === 0) {
        activeBosses.delete(guildId);
        const totalDamage = Object.values(boss.contributors).reduce((a, b) => a + b, 0) || 1;
        const rewardLines = [];

        for (const [uid, dmg] of Object.entries(boss.contributors)) {
            const share = Math.max(0.1, dmg / totalDamage);
            const participant = getUser(guildId, uid, 'Chiến binh');
            const { totalResourceMult } = getCombatStats(participant, guildId);

            const goldGain = Math.round(boss.goldReward * share * totalResourceMult);
            const gemGain = Math.max(1, Math.round(boss.gemReward * share));
            const expGain = Math.round(boss.expReward * share);

            participant.gold += goldGain;
            participant.gem += gemGain;
            addExp(guildId, uid, participant.name, expGain);
            rewardLines.push(`• <@${uid}>: **+${goldGain.toLocaleString()} 🪙** | **+${gemGain} 💎** | **+${expGain} EXP**`);
        }
        saveDB();

        const winEmbed = new EmbedBuilder()
            .setColor('#F1C40F')
            .setTitle(`🎉 ĐÃ HẠ GỤC BOSS ${boss.name.toUpperCase()}!`)
            .setDescription(`**Chiến lợi phẩm chia cho các anh hùng:**\n${rewardLines.join('\n')}`);

        return { boss, logMsg, winEmbed };
    }

    return { boss, logMsg };
}

module.exports = {
    spawnBoss,
    attackBoss,
    clearBoss,
    buildBossEmbed,
    buildBossButton
};