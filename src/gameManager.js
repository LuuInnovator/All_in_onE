const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const {
    getUser,
    addExp,
    getTopUsers,
    saveDB,
    MUSIC_TIERS,
    ACHIEVEMENTS,
    getMusicTierInfo,
    getCombatStats,
    ensureDailyQuests,
    trackQuestProgress
} = require('./database');

const MONSTERS = [
    { name: 'Slime Nhịp Điệu', minLv: 1, hp: 40, atk: 6, exp: 35, gold: 80, icon: '🟢' },
    { name: 'Sói Hoang Bassline', minLv: 2, hp: 85, atk: 14, exp: 75, gold: 160, icon: '🐺' },
    { name: 'Yêu Tinh Tạp Âm', minLv: 4, hp: 150, atk: 24, exp: 140, gold: 300, icon: '👺' },
    { name: 'Kỵ Sĩ Sóng Âm', minLv: 7, hp: 280, atk: 42, exp: 280, gold: 600, icon: '⚔️' },
    { name: 'Cổ Long Giao Hưởng', minLv: 10, hp: 500, atk: 70, exp: 550, gold: 1200, icon: '🐉' }
];

const FISH_POOL = [
    { name: 'Cá Chép Đồng', gold: 60, exp: 20, icon: '🐟' },
    { name: 'Cá Thu Đại Dương', gold: 130, exp: 40, icon: '🐠' },
    { name: 'Tôm Hùm Hoàng Kim', gold: 260, exp: 75, icon: '🦞' },
    { name: 'Cá Mập Sóng Âm', gold: 520, exp: 140, icon: '🦈' },
    { name: 'Thủy Long Huyền Thoại', gold: 1200, exp: 300, icon: '🐲' }
];

const QUEST_CONFIG = {
    listen: { title: '🎧 Thính Giả Chăm Chỉ', desc: 'Nghe nhạc trong kênh thoại 10 phút', target: 10, baseGold: 400, gem: 2, item: null },
    hunt: { title: '⚔️ Thợ Săn Âm Quái', desc: 'Tiêu diệt quái vật 3 lần', target: 3, baseGold: 500, gem: 0, item: 'ticket' },
    gather: { title: '⛏️ Lao Động Hăng Say', desc: 'Đào mỏ hoặc Câu cá 3 lần', target: 3, baseGold: 450, gem: 0, item: 'chest' }
};

function createProgressBar(current, max, length = 10) {
    const ratio = max > 0 ? Math.max(0, Math.min(1, current / max)) : 1;
    const filled = Math.round(ratio * length);
    return '🟩'.repeat(filled) + '⬛'.repeat(length - filled);
}

function formatPlayTime(totalSeconds) {
    const mins = Math.floor(totalSeconds / 60);
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    if (hrs > 0) return `${hrs} giờ ${remMins} phút (${mins}p)`;
    return `${mins} phút`;
}

function calculateDailyRewards(guildId, u) {
    const { totalResourceMult, tier, bandInfo } = getCombatStats(u, guildId);
    const baseGold = 600;
    const baseExp = 120;
    const totalGold = Math.round(baseGold * totalResourceMult);
    const totalExp = Math.round(baseExp * totalResourceMult);
    const totalGem = 3 + (bandInfo.bandLevel >= 5 ? 1 : 0);
    const totalPotion = 1;
    const totalTicket = 1;

    return {
        totalGold,
        totalGem,
        totalExp,
        totalPotion,
        totalTicket,
        totalResourceMult,
        tierTitle: tier.title,
        bandName: bandInfo.bandName
    };
}

function claimDailyReward(guildId, userId, username) {
    const u = getUser(guildId, userId, username);
    const now = Date.now();
    if (now - u.lastDaily < 86400000) {
        const hours = Math.ceil((86400000 - (now - u.lastDaily)) / 3600000);
        return { error: `⏳ Bạn đã điểm danh hôm nay rồi! Quay lại sau **${hours} giờ**.` };
    }

    const rewards = calculateDailyRewards(guildId, u);
    u.lastDaily = now;
    u.gold += rewards.totalGold;
    u.gem += rewards.totalGem;
    u.bag.potion += rewards.totalPotion;
    u.bag.ticket += rewards.totalTicket;
    const { leveledUp } = addExp(guildId, userId, username, 120);
    saveDB();

    let desc =
        `Danh hiệu áp dụng: **${rewards.tierTitle}** *(Boost x${rewards.totalResourceMult})*\n\n` +
        `🎁 **Phần quà nhận được:**\n` +
        `• **+${rewards.totalGold.toLocaleString()} 🪙 Vàng**\n` +
        `• **+${rewards.totalGem} 💎 Đá Quý**\n` +
        `• **+${rewards.totalExp} EXP**\n` +
        `• **+${rewards.totalPotion} 🧪 Bình Máu Đại** & **+${rewards.totalTicket} 🎟️ Vé Quay**`;

    if (leveledUp) {
        desc += `\n\n🎉 **THĂNG CẤP! Bạn đã đạt Lv.${u.level} và được hồi đầy HP!**`;
    }

    const embed = new EmbedBuilder()
        .setColor('#2ECC71')
        .setTitle('🎁 ĐIỂM DANH HẰNG NGÀY THÀNH CÔNG!')
        .setDescription(desc)
        .setTimestamp();

    return { embed, rewards };
}

function buildProfileEmbed(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const nextExp = u.level * 150;
    const { minutes, current, next } = getMusicTierInfo(u.musicSeconds);
    const { totalAtk, totalDef, critChance, totalResourceMult, bandInfo } = getCombatStats(u, guildId);
    const isBoosted = Date.now() < u.boostUntil;

    let tierProgressText = '';
    if (next) {
        const prevMin = current.minMinutes;
        const bar = createProgressBar(minutes - prevMin, next.minMinutes - prevMin, 10);
        tierProgressText = `${bar} (\`${minutes}/${next.minMinutes}p\` → **${next.title}**)`;
    } else {
        tierProgressText = `${createProgressBar(1, 1, 10)} (**ĐẠT CẢNH GIỚI TỐI THƯỢNG**)`;
    }

    const displayTitle = u.customTitle ? `${current.title} • ${u.customTitle}` : current.title;
    const bandLine = bandInfo.bandName
        ? `🎸 **Ban Nhạc:** \`${bandInfo.bandName}\` (Lv.${bandInfo.bandLevel} • +${Math.round(bandInfo.resourceBonus * 100)}% Vàng/EXP)`
        : `🎸 **Ban Nhạc:** _Chưa gia nhập (/bang)_`;

    return new EmbedBuilder()
        .setColor(current.color)
        .setAuthor({
            name: `HỒ SƠ TU LUYỆN ÂM LUẬT • ${member.user.username.toUpperCase()}`,
            iconURL: member.user.displayAvatarURL()
        })
        .setTitle(displayTitle)
        .setThumbnail(member.user.displayAvatarURL())
        .setDescription(
            `${bandLine}\n` +
            `🎧 **Thời gian nghe nhạc:** \`${formatPlayTime(u.musicSeconds)}\`\n` +
            `📈 **Tiến độ danh hiệu:** ${tierProgressText}`
        )
        .addFields(
            {
                name: `🏅 Cấp Độ Lv.${u.level}`,
                value: `${createProgressBar(u.exp, nextExp, 8)} (\`${u.exp}/${nextExp}\`)`,
                inline: false
            },
            {
                name: '⚡ Tổng Boost Đang Kích Hoạt',
                value:
                    `• Vàng & EXP: **x${totalResourceMult}** ${isBoosted ? '🔥*(Bùa x2)*' : ''}\n` +
                    `• Công Kích Cộng Hưởng: **+${Math.round((current.atkBonus + bandInfo.atkBonus) * 100)}%**\n` +
                    `• Tỉ Lệ Chí Mạng: **${Math.round(critChance * 100)}%**`,
                inline: false
            },
            { name: '❤️ Sinh Lực', value: `\`${u.hp}/${u.maxHp}\``, inline: true },
            { name: '⚔️ Công / 🛡️ Thủ', value: `\`${totalAtk}\` / \`${totalDef}\``, inline: true },
            { name: '🎸 Trang Bị', value: `🎸+${u.weaponLevel} | 🛡️+${u.armorLevel} | 🎣+${u.rodLevel}`, inline: true },
            { name: '💰 Tài Sản', value: `🪙 **${u.gold.toLocaleString()}** | 💎 **${u.gem}**`, inline: true },
            { name: '🎒 Túi Đồ', value: `🧪\`${u.bag.potion}\` | 🧰\`${u.bag.chest}\` | 🎟️\`${u.bag.ticket}\``, inline: true },
            { name: '🏆 Thành Tựu', value: `\`${u.claimedAchievements.length}/${ACHIEVEMENTS.length}\` (/thanhtuu)`, inline: true }
        )
        .setFooter({ text: 'Bấm 📋 Nhiệm Vụ để nhận thưởng ngày, hoặc /thanhtuu xem 6 cột mốc!' });
}

function buildMusicTiersEmbed(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const { minutes, tierIndex } = getMusicTierInfo(u.musicSeconds);

    const lines = MUSIC_TIERS.map((t, idx) => {
        const status = idx < tierIndex ? '✅' : idx === tierIndex ? '🔥 **[HIỆN TẠI]**' : '🔒';
        return (
            `${status} **${t.title}** (Mốc: \`${t.minMinutes} phút\`)\n` +
            `   └ Boost: **+${Math.round(t.resourceBonus * 100)}%** Vàng/EXP | **+${Math.round(t.atkBonus * 100)}%** Công | **+${Math.round(t.critBonus * 100)}%** Chí Mạng`
        );
    });

    return new EmbedBuilder()
        .setColor('#E91E63')
        .setTitle('🎶 LỘ TRÌNH CẢNH GIỚI ÂM NHẠC & BOOST VĨNH VIỄN')
        .setDescription(
            `Tổng thời gian nghe nhạc của bạn: **${formatPlayTime(u.musicSeconds)}** (\`${minutes} phút\`)\n` +
            `*Treo kênh thoại có bot phát nhạc sẽ tự động tích lũy mỗi phút!*\n\n` +
            lines.join('\n\n')
        );
}

function buildAchievementsEmbed(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);

    const lines = ACHIEVEMENTS.map(a => {
        const isClaimed = u.claimedAchievements.includes(a.key);
        const isDone = a.check(u);
        const icon = isClaimed ? '✅' : isDone ? '🎁' : '🔒';
        const ticketPart = a.ticket > 0 ? ` | **+${a.ticket} 🎟️**` : '';
        return (
            `${icon} **${a.title}** (\`${a.progress(u)}\`)\n` +
            `   └ ${a.desc} • Thưởng: **+${a.gold.toLocaleString()} 🪙** | **+${a.gem} 💎**${ticketPart}`
        );
    });

    return new EmbedBuilder()
        .setColor('#FFD700')
        .setTitle(`🏆 BẢNG THÀNH TỰU VĨNH VIỄN • ${member.user.username.toUpperCase()}`)
        .setDescription(
            `Đã hoàn thành: **${u.claimedAchievements.length}/${ACHIEVEMENTS.length}** cột mốc\n\n` +
            lines.join('\n\n')
        );
}

function buildAchievementsButtons(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const row1 = new ActionRowBuilder();
    const row2 = new ActionRowBuilder();

    ACHIEVEMENTS.forEach((a, idx) => {
        const isClaimed = u.claimedAchievements.includes(a.key);
        const canClaim = a.check(u) && !isClaimed;
        const btn = new ButtonBuilder()
            .setCustomId(`ach_claim:${a.key}:${member.id}`)
            .setLabel(isClaimed ? `✅ ${a.title.slice(0, 14)}` : `🎁 ${a.title.slice(0, 14)}`)
            .setStyle(canClaim ? ButtonStyle.Success : ButtonStyle.Secondary)
            .setDisabled(!canClaim);

        if (idx < 3) row1.addComponents(btn);
        else row2.addComponents(btn);
    });

    const row3 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`game_back:${member.id}`)
            .setLabel('⬅️ Quay Lại Hồ Sơ')
            .setStyle(ButtonStyle.Danger)
    );

    return [row1, row2, row3];
}

function claimAchievementReward(guildId, member, achKey) {
    const ach = ACHIEVEMENTS.find(a => a.key === achKey);
    if (!ach) return { error: '❌ Thành tựu không hợp lệ!' };

    const u = getUser(guildId, member.id, member.user.username);
    if (u.claimedAchievements.includes(ach.key)) {
        return { error: '✅ Bạn đã nhận thưởng thành tựu này rồi!' };
    }
    if (!ach.check(u)) {
        return { error: `⏳ Bạn chưa đạt điều kiện mở khóa (${ach.progress(u)})!` };
    }

    u.claimedAchievements.push(ach.key);
    u.gold += ach.gold;
    u.gem += ach.gem;
    if (ach.ticket > 0) u.bag.ticket += ach.ticket;
    saveDB();

    const ticketText = ach.ticket > 0 ? ` & **+${ach.ticket} 🎟️ Vé Quay**` : '';
    return {
        message: `🏆 Mở khóa **${ach.title}**! Nhận **+${ach.gold.toLocaleString()} 🪙**, **+${ach.gem} 💎**${ticketText}!`
    };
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
        new ButtonBuilder().setCustomId(`game_upgrade_wp:${userId}`).setLabel('🎸 Rèn Nhạc Khí').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`game_upgrade_ar:${userId}`).setLabel('🛡️ Rèn Giáp').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`game_gacha:${userId}`).setLabel('🎰 Vòng Quay').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`game_quests:${userId}`).setLabel('📋 Nhiệm Vụ').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`game_bag:${userId}`).setLabel('🎒 Túi Đồ').setStyle(ButtonStyle.Primary)
    );

    return [row1, row2];
}

function buildQuestsEmbed(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const q = ensureDailyQuests(u);
    const { totalResourceMult } = getCombatStats(u, guildId);

    const progressMap = {
        listen: q.listenMinutes,
        hunt: q.hunts,
        gather: q.gather
    };

    const lines = Object.entries(QUEST_CONFIG).map(([key, cfg]) => {
        const cur = Math.min(cfg.target, progressMap[key] || 0);
        const isDone = cur >= cfg.target;
        const isClaimed = Boolean(q.claimed[key]);
        const statusIcon = isClaimed ? '✅' : isDone ? '🎁' : '⏳';
        const goldReward = Math.round(cfg.baseGold * totalResourceMult);
        const extraReward = cfg.gem
            ? `**+${cfg.gem} 💎**`
            : cfg.item === 'ticket'
                ? '**+1 🎟️ Vé Quay**'
                : '**+1 🧰 Rương Kho Báu**';

        return (
            `${statusIcon} **${cfg.title}** (\`${cur}/${cfg.target}\`)\n` +
            `   └ ${cfg.desc} • Thưởng: **+${goldReward.toLocaleString()} 🪙** & ${extraReward}`
        );
    });

    return new EmbedBuilder()
        .setColor('#F39C12')
        .setTitle(`📋 NHIỆM VỤ HẰNG NGÀY • ${q.date}`)
        .setDescription(
            `Hệ số thưởng hiện tại của bạn: **x${totalResourceMult}** *(Làm mới lúc 00:00 mỗi ngày)*\n\n` +
            lines.join('\n\n')
        );
}

function buildQuestsButtons(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const q = ensureDailyQuests(u);

    const canClaimListen = q.listenMinutes >= QUEST_CONFIG.listen.target && !q.claimed.listen;
    const canClaimHunt = q.hunts >= QUEST_CONFIG.hunt.target && !q.claimed.hunt;
    const canClaimGather = q.gather >= QUEST_CONFIG.gather.target && !q.claimed.gather;

    const row1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`quest_claim_listen:${member.id}`)
            .setLabel(q.claimed.listen ? '✅ Đã Nhận Nghe Nhạc' : '🎧 Nhận Nghe Nhạc')
            .setStyle(canClaimListen ? ButtonStyle.Success : ButtonStyle.Secondary)
            .setDisabled(!canClaimListen),
        new ButtonBuilder()
            .setCustomId(`quest_claim_hunt:${member.id}`)
            .setLabel(q.claimed.hunt ? '✅ Đã Nhận Săn Quái' : '⚔️ Nhận Săn Quái')
            .setStyle(canClaimHunt ? ButtonStyle.Success : ButtonStyle.Secondary)
            .setDisabled(!canClaimHunt),
        new ButtonBuilder()
            .setCustomId(`quest_claim_gather:${member.id}`)
            .setLabel(q.claimed.gather ? '✅ Đã Nhận Lao Động' : '⛏️ Nhận Lao Động')
            .setStyle(canClaimGather ? ButtonStyle.Success : ButtonStyle.Secondary)
            .setDisabled(!canClaimGather)
    );

    const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`game_achievements:${member.id}`)
            .setLabel('🏆 Thành Tựu')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(`game_shop:${member.id}`)
            .setLabel('🏪 Cửa Hàng')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(`game_back:${member.id}`)
            .setLabel('⬅️ Quay Lại Hồ Sơ')
            .setStyle(ButtonStyle.Danger)
    );

    return [row1, row2];
}

function claimQuestReward(guildId, member, questKey) {
    const cfg = QUEST_CONFIG[questKey];
    if (!cfg) return { error: '❌ Nhiệm vụ không hợp lệ!' };

    const u = getUser(guildId, member.id, member.user.username);
    const q = ensureDailyQuests(u);
    const currentVal = questKey === 'listen' ? q.listenMinutes : questKey === 'hunt' ? q.hunts : q.gather;

    if (q.claimed[questKey]) return { error: '✅ Bạn đã nhận thưởng nhiệm vụ này hôm nay rồi!' };
    if (currentVal < cfg.target) return { error: `⏳ Chưa hoàn thành tiến độ (\`${currentVal}/${cfg.target}\`)!` };

    const { totalResourceMult } = getCombatStats(u, guildId);
    const goldGain = Math.round(cfg.baseGold * totalResourceMult);

    q.claimed[questKey] = true;
    u.gold += goldGain;
    if (cfg.gem) u.gem += cfg.gem;
    if (cfg.item === 'ticket') u.bag.ticket += 1;
    if (cfg.item === 'chest') u.bag.chest += 1;
    addExp(guildId, member.id, member.user.username, 80);
    saveDB();

    const extraText = cfg.gem
        ? `**+${cfg.gem} 💎 Đá Quý**`
        : cfg.item === 'ticket'
            ? '**+1 🎟️ Vé Quay May Mắn**'
            : '**+1 🧰 Rương Kho Báu**';

    return {
        message: `🎉 Hoàn thành **${cfg.title}**! Nhận **+${goldGain.toLocaleString()} 🪙**, ${extraText} và **+80 EXP**!`
    };
}

function buildBagEmbed(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const boostMinsLeft = u.boostUntil > Date.now() ? Math.ceil((u.boostUntil - Date.now()) / 60000) : 0;

    return new EmbedBuilder()
        .setColor('#9B59B6')
        .setTitle(`🎒 TÚI ĐỒ & KHO BÁU • ${member.user.username.toUpperCase()}`)
        .setDescription(
            (boostMinsLeft > 0 ? `🔥 **Hiệu ứng Bùa May Mắn x2 đang bật:** còn \`${boostMinsLeft} phút\`\n\n` : '') +
            `• **🧪 Bình Máu Đại:** \`${u.bag.potion}\` — Hồi đầy 100% HP ngay lập tức.\n` +
            `• **🧰 Rương Kho Báu:** \`${u.bag.chest}\` — Mở nhận ngẫu nhiên Vàng, Đá Quý & EXP.\n` +
            `• **🧿 Bùa May Mắn x2:** \`${u.bag.charm}\` — Kích hoạt nhân đôi Vàng & EXP trong 15 phút.\n` +
            `• **🎟️ Vé Quay May Mắn:** \`${u.bag.ticket}\` — Quay Vòng Quay miễn phí không tốn 100 🪙.`
        );
}

function buildBagButtons(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const row1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`bag_use_potion:${member.id}`)
            .setLabel(`🧪 Dùng Bình Máu (${u.bag.potion})`)
            .setStyle(ButtonStyle.Success)
            .setDisabled(u.bag.potion <= 0),
        new ButtonBuilder()
            .setCustomId(`bag_use_chest:${member.id}`)
            .setLabel(`🧰 Mở Rương (${u.bag.chest})`)
            .setStyle(ButtonStyle.Primary)
            .setDisabled(u.bag.chest <= 0),
        new ButtonBuilder()
            .setCustomId(`bag_use_charm:${member.id}`)
            .setLabel(`🧿 Dùng Bùa x2 (${u.bag.charm})`)
            .setStyle(ButtonStyle.Primary)
            .setDisabled(u.bag.charm <= 0)
    );
    const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`game_shop:${member.id}`)
            .setLabel('🏪 Cửa Hàng')
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(`game_tiers:${member.id}`)
            .setLabel('🎵 Mốc Nhạc Đạo')
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId(`game_back:${member.id}`)
            .setLabel('⬅️ Quay Lại Hồ Sơ')
            .setStyle(ButtonStyle.Danger)
    );
    return [row1, row2];
}

function handleUseBagItem(guildId, member, itemType) {
    const u = getUser(guildId, member.id, member.user.username);

    if (itemType === 'potion') {
        if (u.bag.potion <= 0) return { error: '❌ Bạn không có Bình Máu nào trong túi!' };
        if (u.hp >= u.maxHp) return { error: '❤️ Máu của bạn đã đầy rồi!' };
        u.bag.potion -= 1;
        u.hp = u.maxHp;
        saveDB();
        return { message: '🧪 Đã sử dụng **Bình Máu Đại** — Hồi đầy 100% Sinh Lực!' };
    }

    if (itemType === 'chest') {
        if (u.bag.chest <= 0) return { error: '❌ Bạn không có Rương Kho Báu nào!' };
        u.bag.chest -= 1;
        const winGold = 300 + Math.floor(Math.random() * 650);
        const winGem = 1 + Math.floor(Math.random() * 4);
        u.gold += winGold;
        u.gem += winGem;
        addExp(guildId, member.id, member.user.username, 150);
        saveDB();
        return { message: `🧰 Mở Rương Kho Báu nhận được: **+${winGold.toLocaleString()} 🪙**, **+${winGem} 💎** và **+150 EXP**!` };
    }

    if (itemType === 'charm') {
        if (u.bag.charm <= 0) return { error: '❌ Bạn không có Bùa May Mắn nào trong túi!' };
        u.bag.charm -= 1;
        u.boostUntil = Math.max(Date.now(), u.boostUntil) + 15 * 60 * 1000;
        saveDB();
        return { message: '🔥 Đã kích hoạt **Bùa May Mắn x2 Vàng & EXP** trong 15 phút!' };
    }

    return { error: '❌ Vật phẩm không hợp lệ!' };
}

function handleHeal(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    if (u.hp >= u.maxHp) return { content: '❤️ Máu của bạn đã đầy rồi!' };

    if (u.bag.potion > 0) {
        u.bag.potion -= 1;
        u.hp = u.maxHp;
        saveDB();
        return {
            embed: new EmbedBuilder()
                .setColor('#2ECC71')
                .setDescription(`🧪 Đã dùng **1 Bình Máu Đại** (Còn \`${u.bag.potion}\` bình) — Hồi đầy **${u.maxHp}/${u.maxHp} HP**!`)
        };
    }

    if (u.gold < 50) return { content: '❌ Cần **50 🪙** hoặc **1 🧪 Bình Máu** để hồi máu!' };
    u.gold -= 50;
    u.hp = u.maxHp;
    saveDB();
    return {
        embed: new EmbedBuilder()
            .setColor('#2ECC71')
            .setDescription(`💊 Đã chi **50 🪙** trị thương — Hồi đầy **${u.maxHp}/${u.maxHp} HP**!`)
    };
}

function buildShopEmbed(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    return new EmbedBuilder()
        .setColor('#1ABC9C')
        .setTitle('🏪 CỬA HÀNG VẬT PHẨM & NÂNG CẤP')
        .setDescription(`Tài sản của bạn: **${u.gold.toLocaleString()} 🪙 Vàng** | **${u.gem} 💎 Đá Quý**`)
        .addFields(
            { name: '🧪 Bình Máu Đại (150 🪙)', value: 'Cất vào túi, hồi phục lập tức 100% Sinh Lực.', inline: true },
            { name: '🧿 Bùa May Mắn x2 (3 💎)', value: 'Nhân đôi Vàng & EXP trong 15 phút (Cộng dồn với Boost Nhạc Đạo & Ban Nhạc!).', inline: true },
            { name: '🧰 Rương Kho Báu (400 🪙)', value: 'Mở nhận ngẫu nhiên Vàng lớn, Đá Quý hoặc EXP.', inline: true },
            { name: `🎣 Nâng Cần Câu (+${u.rodLevel} → +${u.rodLevel + 1})`, value: `Giá: **${u.rodLevel * 300} 🪙** — Tăng tỉ lệ câu cá hiếm.`, inline: true },
            { name: '👑 Danh Hiệu Phụ "Trùm Phòng Trà" (20 💎)', value: 'Hiển thị song song cùng Danh Hiệu Nhạc Đạo!', inline: true }
        );
}

function buildShopButtons(userId) {
    const row1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`shop_buy_potion:${userId}`).setLabel('🧪 Mua Bình Máu (150🪙)').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`shop_buy_charm:${userId}`).setLabel('🧿 Dùng Bùa x2 (3💎)').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`shop_buy_chest:${userId}`).setLabel('🧰 Mở Rương (400🪙)').setStyle(ButtonStyle.Primary)
    );
    const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`shop_buy_rod:${userId}`).setLabel('🎣 Nâng Cần Câu').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`shop_buy_title:${userId}`).setLabel('👑 Mua Danh Hiệu (20💎)').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`game_back:${userId}`).setLabel('⬅️ Quay Lại Hồ Sơ').setStyle(ButtonStyle.Danger)
    );
    return [row1, row2];
}

function handleShopBuy(guildId, member, action) {
    const u = getUser(guildId, member.id, member.user.username);
    let msg = '';

    if (action === 'shop_buy_potion') {
        if (u.gold < 150) return { error: '❌ Cần **150 🪙**!' };
        u.gold -= 150;
        u.bag.potion += 1;
        msg = '✅ Đã mua **+1 🧪 Bình Máu Đại** vào túi đồ!';
    } else if (action === 'shop_buy_charm') {
        if (u.gem < 3) return { error: '❌ Cần **3 💎 Đá Quý**!' };
        u.gem -= 3;
        u.boostUntil = Math.max(Date.now(), u.boostUntil) + 15 * 60 * 1000;
        msg = '🔥 Đã kích hoạt **Bùa May Mắn x2 Vàng & EXP** trong 15 phút (Cộng dồn với Boost Nhạc Đạo & Ban Nhạc)!';
    } else if (action === 'shop_buy_chest') {
        if (u.gold < 400) return { error: '❌ Cần **400 🪙**!' };
        u.gold -= 400;
        const winGold = 250 + Math.floor(Math.random() * 600);
        const winGem = Math.floor(Math.random() * 4);
        u.gold += winGold;
        u.gem += winGem;
        addExp(guildId, member.id, member.user.username, 120);
        msg = `🧰 Mở Rương Kho Báu nhận được: **+${winGold.toLocaleString()} 🪙**, **+${winGem} 💎** và **+120 EXP**!`;
    } else if (action === 'shop_buy_rod') {
        const cost = u.rodLevel * 300;
        if (u.gold < cost) return { error: `❌ Cần **${cost.toLocaleString()} 🪙**!` };
        u.gold -= cost;
        u.rodLevel += 1;
        msg = `🎣 Nâng cấp thành công **Cần Câu +${u.rodLevel}**!`;
    } else if (action === 'shop_buy_title') {
        if (u.customTitle === 'Trùm Phòng Trà') {
            return { error: '✅ Bạn đã sở hữu danh hiệu **[Trùm Phòng Trà]** rồi!' };
        }
        if (u.gem < 20) return { error: '❌ Cần **20 💎 Đá Quý**!' };
        u.gem -= 20;
        u.customTitle = 'Trùm Phòng Trà';
        msg = '👑 Chúc mừng! Bạn đã sở hữu danh hiệu phụ **[Trùm Phòng Trà]**!';
    } else {
        return { error: '❌ Vật phẩm không hợp lệ!' };
    }

    saveDB();
    return { message: msg };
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

    const { totalAtk, totalDef, critChance, totalResourceMult, tier } = getCombatStats(u, guildId);
    const isCrit = Math.random() < critChance;
    const effectiveAtk = Math.round(totalAtk * (isCrit ? 1.5 : 1.0));

    const turnsToKill = Math.ceil(monster.hp / Math.max(5, effectiveAtk));
    const dmgTaken = Math.max(4, (monster.atk - Math.floor(totalDef * 0.6)) * Math.max(1, turnsToKill - 1));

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
                .setDescription(`Bạn mất **${lostGold} Vàng** tiền viện phí và hồi lại 30% HP. Hãy nghe thêm nhạc hoặc rèn Nhạc Khí mạnh hơn!`)
        };
    }

    const goldEarned = Math.round((monster.gold + Math.floor(Math.random() * 40)) * totalResourceMult);
    u.gold += goldEarned;
    const gemDrop = Math.random() < 0.25 ? 1 : 0;
    const chestDrop = Math.random() < 0.12 ? 1 : 0;
    u.gem += gemDrop;
    u.bag.chest += chestDrop;
    trackQuestProgress(u, 'hunt', 1);

    const { leveledUp, actualExp } = addExp(guildId, member.id, member.user.username, monster.exp);
    saveDB();

    let desc = `${isCrit ? '💥 **CHÍ MẠNG ÂM SÓNG!** ' : ''}Tiêu diệt **${monster.icon} ${monster.name}** trong **${turnsToKill} hiệp**!\n` +
               `• Sát thương phải chịu: \`-${dmgTaken} HP\` (Còn \`${u.hp}/${u.maxHp} HP\`)\n` +
               `• Chiến lợi phẩm *(Boost x${totalResourceMult} từ ${tier.title})*: **+${goldEarned.toLocaleString()} 🪙** | **+${actualExp} EXP**` +
               (gemDrop ? ` | **+${gemDrop} 💎**` : '') +
               (chestDrop ? ` | **+${chestDrop} 🧰 Rương Kho Báu**` : '');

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
        { name: 'Đá Cộng Hưởng Cổ Đại', gold: 550, gem: 3, exp: 130, icon: '💎' }
    ];
    const roll = Math.random();
    const found = roll < 0.45 ? ores[0] : roll < 0.75 ? ores[1] : roll < 0.93 ? ores[2] : ores[3];

    const { totalResourceMult } = getCombatStats(u, guildId);
    const goldGain = Math.round(found.gold * totalResourceMult);
    u.gold += goldGain;
    u.gem += found.gem;
    trackQuestProgress(u, 'gather', 1);
    const { actualExp } = addExp(guildId, member.id, member.user.username, found.exp);
    saveDB();

    return {
        embed: new EmbedBuilder()
            .setColor('#3498DB')
            .setTitle('⛏️ THU HOẠCH HẦM MỎ')
            .setDescription(`Bạn đào trúng **${found.icon} ${found.name}**!\nNhận *(x${totalResourceMult})*: **+${goldGain.toLocaleString()} 🪙** | **+${found.gem} 💎** | **+${actualExp} EXP**`)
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

    const luckBonus = Math.min(30, u.rodLevel * 3);
    const roll = Math.random() * 100 + luckBonus;
    let caught = FISH_POOL[0];
    if (roll > 115) caught = FISH_POOL[4];
    else if (roll > 100) caught = FISH_POOL[3];
    else if (roll > 80) caught = FISH_POOL[2];
    else if (roll > 50) caught = FISH_POOL[1];

    const { totalResourceMult } = getCombatStats(u, guildId);
    const goldGain = Math.round(caught.gold * totalResourceMult);
    u.gold += goldGain;
    trackQuestProgress(u, 'gather', 1);
    const { actualExp } = addExp(guildId, member.id, member.user.username, caught.exp);
    saveDB();

    return {
        embed: new EmbedBuilder()
            .setColor('#00BCD4')
            .setTitle('🎣 CÂU CÁ THÀNH CÔNG!')
            .setDescription(`Với **Cần Câu +${u.rodLevel}**, bạn giật được **${caught.icon} ${caught.name}**!\nBán được *(x${totalResourceMult})*: **+${goldGain.toLocaleString()} 🪙** & **+${actualExp} EXP**`)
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

    const itemName = type === 'wp' ? `🎸 Nhạc Khí (+${u.weaponLevel})` : `🛡️ Giáp Thanh Âm (+${u.armorLevel})`;
    return {
        embed: new EmbedBuilder()
            .setColor('#9B59B6')
            .setTitle('🔨 RÈN ĐÚC THÀNH CÔNG!')
            .setDescription(`Tiêu hao **${cost.toLocaleString()} 🪙**.\nTrang bị **${itemName}** đã cộng hưởng rực rỡ!`)
    };
}

function handleGacha(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    let costText = '';
    if (u.bag.ticket > 0) {
        u.bag.ticket -= 1;
        costText = `*(Dùng **1 🎟️ Vé Quay**, còn \`${u.bag.ticket}\` vé)*\n`;
    } else {
        if (u.gold < 100) return { content: '❌ Bạn cần **1 🎟️ Vé Quay** hoặc **100 🪙** để quay Vòng Quay May Mắn!' };
        u.gold -= 100;
        costText = '*(Tiêu hao **100 🪙**)*\n';
    }

    const r = Math.random();
    let msg = '';
    if (r < 0.30) {
        msg = '💨 Chúc bạn may mắn lần sau! Trúng ô **Hụt mất tiêu**.';
    } else if (r < 0.65) {
        u.gold += 180;
        msg = '🪙 Trúng túi vàng nhỏ! Nhận **+180 Vàng**.';
    } else if (r < 0.85) {
        u.gem += 3;
        addExp(guildId, member.id, member.user.username, 100);
        msg = '💎 Trúng rương ngọc! Nhận **+3 Đá Quý** và **+100 EXP**.';
    } else if (r < 0.95) {
        u.bag.charm += 1;
        u.bag.chest += 1;
        msg = '🎁 Trúng bộ vật phẩm! Nhận **+1 🧿 Bùa May Mắn x2** và **+1 🧰 Rương Kho Báu** vào túi!';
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
            .setDescription(costText + msg)
    };
}

function simulateRpgArena(guildId, m1, m2, bet) {
    if (m2.user.bot || m1.id === m2.id) {
        return { error: '❌ Không thể khiêu chiến chính mình hoặc Bot!' };
    }
    if (isNaN(bet) || bet < 50) return { error: '❌ Tiền cược Đấu Trường tối thiểu là **50 🪙**!' };

    const u1 = getUser(guildId, m1.id, m1.user.username);
    const u2 = getUser(guildId, m2.id, m2.user.username);
    if (u1.gold < bet) return { error: `❌ **${m1.user.username}** không đủ **${bet.toLocaleString()} 🪙**!` };
    if (u2.gold < bet) return { error: `❌ **${m2.user.username}** không đủ **${bet.toLocaleString()} 🪙**!` };

    const s1 = getCombatStats(u1, guildId);
    const s2 = getCombatStats(u2, guildId);

    let hp1 = u1.maxHp;
    let hp2 = u2.maxHp;
    const combatLogs = [];

    for (let turn = 1; turn <= 15; turn++) {
        const crit1 = Math.random() < s1.critChance;
        const minDmg1 = Math.max(5, Math.floor(s1.totalAtk * 0.15));
        const dmg1 = Math.max(minDmg1, Math.round((s1.totalAtk - s2.totalDef * 0.45) * (crit1 ? 1.6 : 1.0)));
        hp2 = Math.max(0, hp2 - dmg1);

        if (hp2 === 0) {
            combatLogs.push(`• Hiệp ${turn}: **${m1.user.username}** ${crit1 ? '💥 **CHÍ MẠNG**' : 'tung sóng âm'} gây **${dmg1}** sát thương — hạ gục đối thủ!`);
            break;
        }

        const crit2 = Math.random() < s2.critChance;
        const minDmg2 = Math.max(5, Math.floor(s2.totalAtk * 0.15));
        const dmg2 = Math.max(minDmg2, Math.round((s2.totalAtk - s1.totalDef * 0.45) * (crit2 ? 1.6 : 1.0)));
        hp1 = Math.max(0, hp1 - dmg2);

        if (turn <= 4 || hp1 === 0) {
            combatLogs.push(
                `• Hiệp ${turn}: **${m1.user.username}** gây **${dmg1}**${crit1 ? '💥' : ''} | **${m2.user.username}** đáp trả **${dmg2}**${crit2 ? '💥' : ''}`
            );
        }
        if (hp1 === 0) break;
    }

    const p1Wins = hp1 >= hp2;
    const winner = p1Wins ? m1 : m2;
    const loser = p1Wins ? m2 : m1;
    const winnerUser = p1Wins ? u1 : u2;
    const loserUser = p1Wins ? u2 : u1;

    winnerUser.gold += bet;
    loserUser.gold = Math.max(0, loserUser.gold - bet);
    addExp(guildId, winner.id, winner.user.username, 80);
    saveDB();

    const embed = new EmbedBuilder()
        .setColor('#FF5722')
        .setTitle('🏟️ ĐẤU TRƯỜNG NHẠC ĐẠO • KẾT QUẢ GIAO ĐẤU')
        .setDescription(
            `**${s1.tier.title} ${m1.user.username}** (⚔️${s1.totalAtk} | 🛡️${s1.totalDef})\n` +
            `🆚\n` +
            `**${s2.tier.title} ${m2.user.username}** (⚔️${s2.totalAtk} | 🛡️${s2.totalDef})\n\n` +
            `**Diễn biến chính:**\n${combatLogs.join('\n')}\n\n` +
            `🏆 **CHIẾN THẮNG:** <@${winner.id}> đánh bại <@${loser.id}> và giành được **+${bet.toLocaleString()} 🪙** + **+80 EXP**!`
        );

    return { embed };
}

function transferGold(guildId, senderMember, receiverMember, amount) {
    if (receiverMember.user.bot || senderMember.id === receiverMember.id) {
        return { error: '❌ Không thể chuyển vàng cho chính mình hoặc Bot!' };
    }
    if (isNaN(amount) || amount < 10) {
        return { error: '❌ Số vàng chuyển tối thiểu là **10 🪙**!' };
    }
    const sender = getUser(guildId, senderMember.id, senderMember.user.username);
    const receiver = getUser(guildId, receiverMember.id, receiverMember.user.username);
    if (sender.gold < amount) {
        return { error: `❌ Bạn không đủ **${amount.toLocaleString()} 🪙** (Hiện có: **${sender.gold.toLocaleString()} 🪙**)!` };
    }

    sender.gold -= amount;
    receiver.gold += amount;
    saveDB();

    const embed = new EmbedBuilder()
        .setColor('#F1C40F')
        .setTitle('💸 CHUYỂN KHOẢN VÀNG THÀNH CÔNG')
        .setDescription(
            `• **Người gửi:** <@${senderMember.id}> *(Còn: ${sender.gold.toLocaleString()} 🪙)*\n` +
            `• **Người nhận:** <@${receiverMember.id}> *(Hiện có: ${receiver.gold.toLocaleString()} 🪙)*\n` +
            `• **Số tiền chuyển:** **+${amount.toLocaleString()} 🪙**`
        );

    return { embed };
}

function buildLeaderboardEmbed(guild, sortBy = 'level') {
    const validSort = ['level', 'music', 'gold'].includes(sortBy) ? sortBy : 'level';
    const titleMap = {
        level: 'CẤP ĐỘ CAO THỦ',
        music: 'THỜI GIAN NGHE NHẠC',
        gold: 'ĐẠI GIA TÀI PHÚ'
    };

    const top = getTopUsers(guild.id, validSort, 10);
    const lines = top.map((u, idx) => {
        const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `**#${idx + 1}**`;
        const { minutes, current } = getMusicTierInfo(u.musicSeconds);
        return `${medal} **${current.title} • ${u.name}**\n   └ Lv.**${u.level}** | 🎧 \`${minutes}p\` | 🪙 \`${u.gold.toLocaleString()}\` | 💎 \`${u.gem}\``;
    });

    return new EmbedBuilder()
        .setColor('#F1C40F')
        .setTitle(`🏆 BXH ${titleMap[validSort]} • ${guild.name.toUpperCase()}`)
        .setDescription(lines.length ? lines.join('\n') : 'Chưa có ai cày cuốc trong máy chủ này!')
        .setTimestamp();
}

module.exports = {
    calculateDailyRewards,
    claimDailyReward,
    buildProfileEmbed,
    buildMusicTiersEmbed,
    buildAchievementsEmbed,
    buildAchievementsButtons,
    claimAchievementReward,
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
    handleShopBuy,
    handleHunt,
    handleMine,
    handleFish,
    handleUpgrade,
    handleGacha,
    simulateRpgArena,
    transferGold,
    buildLeaderboardEmbed
};