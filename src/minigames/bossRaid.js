const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getPlayerProfile, rewardPlayer } = require('./dbBridge');

const activeRaids = new Map();

const BOSS_ROSTER = [
    { name: '🎸 Ma Vương Rock Cổ Đại', hp: 2800, goldPool: 1600, expPool: 180 },
    { name: '🎧 DJ Bóng Đêm Hư Không', hp: 3200, goldPool: 1900, expPool: 210 },
    { name: '🎻 Huyết Cầm Sư Đoạt Mệnh', hp: 2500, goldPool: 1450, expPool: 160 },
    { name: '🥁 Cự Thần Trống Sấm Sét', hp: 3600, goldPool: 2200, expPool: 250 }
];

function buildHpBar(current, max) {
    const ratio = Math.max(0, Math.min(1, current / max));
    const filled = Math.round(ratio * 12);
    return `${'🟥'.repeat(filled)}${'⬛'.repeat(12 - filled)} \`${Math.max(0, current).toLocaleString()} / ${max.toLocaleString()} HP\``;
}

function renderRaidPayload(raid, finishedSummary = null) {
    const participants = Array.from(raid.players.values()).sort((a, b) => b.damage - a.damage);
    const topLines = participants.slice(0, 6).map((p, i) =>
        `${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '⚔️'} <@${p.userId}>: **${p.damage.toLocaleString()}** sát thương`
    );

    const timeLeft = Math.max(0, Math.ceil((raid.endsAt - Date.now()) / 1000));
    const embed = new EmbedBuilder()
        .setColor(finishedSummary ? '#00E676' : '#FF1744')
        .setTitle(`🐉 SĂN BOSS ÂM NHẠC: ${raid.boss.name}`)
        .setDescription(
            `${buildHpBar(raid.hp, raid.maxHp)}\n\n` +
            `📜 **Nhật ký chiến đấu:**\n${raid.logs.slice(-4).join('\n') || '• Boss vừa xuất hiện, cả server cùng xông lên!'}\n\n` +
            `🏆 **Bảng sát thương (${participants.length} chiến binh):**\n${topLines.length ? topLines.join('\n') : '*Chưa có ai ra đòn*'}`
        )
        .setFooter({
            text: finishedSummary
                ? 'Trận chiến đã kết thúc!'
                : `⏳ Thời gian còn lại: ${timeLeft}s • Cả server đều có thể bấm nút tham gia!`
        });

    if (finishedSummary) {
        embed.addFields({ name: '🎁 Tổng kết phần thưởng', value: finishedSummary });
        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId('mg_hub_raid')
                .setLabel('🐉 Triệu hồi Boss mới')
                .setStyle(ButtonStyle.Danger),
            new ButtonBuilder()
                .setCustomId('mg_hub_home')
                .setLabel('🕹️ Menu Mini-Game')
                .setStyle(ButtonStyle.Secondary)
        );
        return { embeds: [embed], components: [row] };
    }

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('mg_raid_atk')
            .setLabel('⚔️ Chém Thường')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId('mg_raid_skill')
            .setLabel('🔥 Tuyệt Kỹ (x2.5)')
            .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
            .setCustomId('mg_raid_buff')
            .setLabel('⚡ Cổ Vũ (+50% Dmg)')
            .setStyle(ButtonStyle.Success)
    );

    return { embeds: [embed], components: [row] };
}

function finishRaid(guildId, isVictory) {
    const raid = activeRaids.get(guildId);
    if (!raid) return null;
    if (raid.timer) clearTimeout(raid.timer);
    activeRaids.delete(guildId);

    const participants = Array.from(raid.players.values());
    if (!participants.length) {
        return renderRaidPayload(raid, '💨 Không có chiến binh nào tham gia, Boss đã bỏ đi!');
    }

    const totalDamage = Math.max(1, participants.reduce((s, p) => s + p.damage, 0));
    const rewardMult = isVictory ? 1.0 : 0.35;
    const rewardLines = [];

    for (const p of participants) {
        const share = Math.max(0.1, p.damage / totalDamage);
        const goldGain = Math.max(50, Math.round(raid.boss.goldPool * share * rewardMult));
        const expGain = Math.max(15, Math.round(raid.boss.expPool * share * rewardMult));
        rewardPlayer(guildId, p.userId, p.username, { gold: goldGain, exp: expGain });
        rewardLines.push(`• <@${p.userId}>: **+${goldGain.toLocaleString()} Vàng** & **+${expGain} EXP**`);
    }

    const header = isVictory
        ? `🎉 **TIÊU DIỆT BOSS THÀNH CÔNG!**\n${rewardLines.slice(0, 8).join('\n')}`
        : `⏰ **HẾT GIỜ!** Boss trốn thoát, nhận thưởng an ủi (35%):\n${rewardLines.slice(0, 8).join('\n')}`;

    return renderRaidPayload(raid, header);
}

function startBossRaid(interaction) {
    const guildId = interaction.guildId;
    if (activeRaids.has(guildId)) {
        return { error: '🐉 Server đang có một con Boss chưa bị hạ gục! Hãy kéo lên bấm nút tấn công!' };
    }

    const boss = BOSS_ROSTER[Math.floor(Math.random() * BOSS_ROSTER.length)];
    const raid = {
        guildId,
        boss,
        hp: boss.hp,
        maxHp: boss.hp,
        buffStacks: 0,
        players: new Map(),
        logs: [],
        endsAt: Date.now() + 45000,
        timer: setTimeout(async () => {
            const payload = finishRaid(guildId, false);
            if (payload) {
                await interaction.editReply(payload).catch(() => {});
            }
        }, 45000)
    };

    activeRaids.set(guildId, raid);
    return renderRaidPayload(raid);
}

async function handleBossRaidButton(interaction) {
    const id = interaction.customId || '';
    if (!id.startsWith('mg_raid_')) return false;

    const raid = activeRaids.get(interaction.guildId);
    if (!raid) {
        await interaction.reply({ content: '⌛ Trận săn Boss này đã kết thúc rồi!', ephemeral: true }).catch(() => {});
        return true;
    }

    const userId = interaction.user.id;
    const now = Date.now();
    const profile = getPlayerProfile(interaction.guildId, userId, interaction.user.username);

    let pData = raid.players.get(userId);
    if (!pData) {
        pData = { userId, username: interaction.user.username, damage: 0, lastActAt: 0, lastSkillAt: 0 };
        raid.players.set(userId, pData);
    }

    if (now - pData.lastActAt < 1800) {
        await interaction.reply({ content: '⏳ Đang hồi nhịp đánh (chờ 2 giây giữa mỗi lượt)!', ephemeral: true }).catch(() => {});
        return true;
    }
    pData.lastActAt = now;

    const levelScale = 1 + (profile.level - 1) * 0.08;
    const buffMult = raid.buffStacks > 0 ? 1.5 : 1.0;
    if (raid.buffStacks > 0) raid.buffStacks -= 1;

    if (id === 'mg_raid_buff') {
        raid.buffStacks = Math.min(3, raid.buffStacks + 2);
        const supportScore = Math.round(90 * levelScale);
        pData.damage += supportScore;
        raid.logs.push(`⚡ **${interaction.user.username}** thổi kèn cổ vũ (+50% sát thương cho 2 đòn tiếp theo)!`);
        await interaction.update(renderRaidPayload(raid)).catch(() => {});
        return true;
    }

    let dmg = 0;
    if (id === 'mg_raid_skill') {
        if (now - pData.lastSkillAt < 10000) {
            const waitSec = Math.ceil((10000 - (now - pData.lastSkillAt)) / 1000);
            await interaction.reply({ content: `🔥 Tuyệt Kỹ đang hồi chiêu, chờ **${waitSec}s** nữa!`, ephemeral: true }).catch(() => {});
            return true;
        }
        pData.lastSkillAt = now;
        const base = 240 + Math.floor(Math.random() * 140);
        dmg = Math.round(base * levelScale * buffMult);
        raid.logs.push(`🔥 **${interaction.user.username}** tung **TUYỆT KỸ** gây **${dmg.toLocaleString()}** sát thương!`);
    } else {
        const base = 110 + Math.floor(Math.random() * 80);
        const isCrit = Math.random() < 0.25;
        dmg = Math.round(base * levelScale * buffMult * (isCrit ? 1.6 : 1.0));
        raid.logs.push(`${isCrit ? '💥' : '⚔️'} **${interaction.user.username}** tấn công gây **${dmg.toLocaleString()}** sát thương${isCrit ? ' (CHÍ MẠNG!)' : ''}!`);
    }

    pData.damage += dmg;
    raid.hp = Math.max(0, raid.hp - dmg);

    if (raid.hp <= 0) {
        const winPayload = finishRaid(interaction.guildId, true);
        if (winPayload) {
            await interaction.update(winPayload).catch(() => {});
        }
        return true;
    }

    await interaction.update(renderRaidPayload(raid)).catch(() => {});
    return true;
}

module.exports = {
    startBossRaid,
    handleBossRaidButton
};