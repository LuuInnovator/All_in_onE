const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { ensureGuild, getUser, addExp, getCombatStats, saveDB } = require('./database');

const activeBosses = new Map();
const attackCooldowns = new Map();
const BOSS_DURATION_MS = 15 * 60 * 1000;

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
    if (boss && boss.hp > 0 && Date.now() < boss.expiresAt) {
        return boss;
    }

    const guildData = ensureGuild(guildId);
    const activePlayers = Object.values(guildData.users || {}).filter(u => (u.level || 1) >= 2).length;
    const scaleBonus = Math.min(20, Math.max(0, activePlayers - 1));

    const template = BOSS_POOL[Math.floor(Math.random() * BOSS_POOL.length)];
    const scaledHp = template.hp + scaleBonus * 400;
    const scaledGold = template.goldReward + scaleBonus * 250;
    const scaledGem = template.gemReward + Math.floor(scaleBonus / 2);
    const scaledExp = template.expReward + scaleBonus * 60;

    boss = {
        name: template.name,
        icon: template.icon,
        hp: scaledHp,
        maxHp: scaledHp,
        goldReward: scaledGold,
        gemReward: scaledGem,
        expReward: scaledExp,
        contributors: {},
        spawnedAt: Date.now(),
        expiresAt: Date.now() + BOSS_DURATION_MS
    };
    activeBosses.set(guildId, boss);
    return boss;
}

function buildBossEmbed(boss) {
    const ratio = Math.max(0, Math.min(1, boss.hp / boss.maxHp));
    const filled = Math.round(ratio * 12);
    const hpBar = '🟥'.repeat(filled) + '⬛'.repeat(12 - filled);
    const minsLeft = Math.max(0, Math.ceil((boss.expiresAt - Date.now()) / 60000));

    const topHitters = Object.entries(boss.contributors)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([uid, dmg], i) => `${i + 1}. <@${uid}>: \`${dmg.toLocaleString()} sát thương\``)
        .join('\n') || '_Chưa có ai ra đòn!_';

    return new EmbedBuilder()
        .setColor(boss.hp > 0 ? '#E74C3C' : '#2ECC71')
        .setTitle(`${boss.icon} BOSS THẾ GIỚI: ${boss.name.toUpperCase()}`)
        .setDescription(
            `**Sinh lực Boss:** \`${boss.hp.toLocaleString()} / ${boss.maxHp.toLocaleString()} HP\` ${boss.hp > 0 ? `*(Rút lui sau ${minsLeft}p)*` : ''}\n` +
            `${hpBar}\n\n` +
            `**Quỹ thưởng chia theo sát thương:** **${boss.goldReward.toLocaleString()} 🪙** | **${boss.gemReward} 💎** | **${boss.expReward} EXP**\n` +
            `**Thưởng Đòn Kết Liễu:** **+20% Vàng**, **+2 💎** & **+1 🎟️ Vé Quay**\n\n` +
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
    if (!boss || boss.hp <= 0 || Date.now() >= boss.expiresAt) {
        activeBosses.delete(guildId);
        return { error: '⚠️ Boss đã biến mất hoặc chưa xuất hiện! Hãy gõ `/boss` hoặc `!boss` để triệu hồi Boss mới.' };
    }

    const now = Date.now();
    if (attackCooldowns.size > 200) {
        for (const [k, ts] of attackCooldowns.entries()) {
            if (now - ts > 10000) attackCooldowns.delete(k);
        }
    }

    const cdKey = `${guildId}:${member.id}`;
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
            const isKiller = uid === member.id;
            const share = Math.max(0.1, dmg / totalDamage);
            const participant = getUser(guildId, uid);
            const { totalResourceMult } = getCombatStats(participant, guildId);

            let goldGain = Math.round(boss.goldReward * share * totalResourceMult);
            let gemGain = Math.max(1, Math.round(boss.gemReward * share));
            const expGain = Math.round(boss.expReward * share);

            if (isKiller) {
                goldGain = Math.round(goldGain * 1.2);
                gemGain += 2;
                participant.bag.ticket += 1;
            }

            participant.gold += goldGain;
            participant.gem += gemGain;
            addExp(guildId, uid, null, expGain);

            rewardLines.push(
                `• <@${uid}>${isKiller ? ' 👑*(Kết liễu)*' : ''}: **+${goldGain.toLocaleString()} 🪙** | **+${gemGain} 💎** | **+${expGain} EXP**${isKiller ? ' | **+1 🎟️**' : ''}`
            );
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