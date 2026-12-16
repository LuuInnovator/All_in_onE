const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const {
    getUser,
    addExp,
    getTopUsers,
    saveDB,
    MUSIC_TIERS,
    ACHIEVEMENTS,
    TITLE_CATALOG,
    getMusicTierInfo,
    getCombatStats,
    ensureDailyQuests,
    trackQuestProgress,
    getTodayKey
} = require('./database');
const { HUNT_ZONES } = require('./config/gameConfig');

function randInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

function getZoneForLevel(level = 1) {
    const zones = Array.isArray(HUNT_ZONES) ? HUNT_ZONES : [];
    let selected = zones[0] || {
        minLevel: 1,
        name: '🌲 Rừng Thanh Âm',
        monsters: [{ name: '🐺 Sói Gió', baseHp: 45, baseAtk: 8, goldMin: 60, goldMax: 110, exp: 35 }]
    };
    for (const z of zones) {
        if (level >= z.minLevel) selected = z;
    }
    return selected;
}

function claimDailyReward(guildId, userId, username) {
    const u = getUser(guildId, userId, username);
    const now = Date.now();
    const cooldown = 20 * 3600 * 1000;
    if (now - (u.lastDaily || 0) < cooldown) {
        const remainMin = Math.ceil((cooldown - (now - u.lastDaily)) / 60000);
        const hrs = Math.floor(remainMin / 60);
        const mins = remainMin % 60;
        return { error: `⏳ Bạn đã điểm danh hôm nay rồi! Quay lại sau **${hrs} giờ ${mins} phút**.` };
    }

    u.lastDaily = now;
    const { totalResourceMult } = getCombatStats(u, guildId);
    const goldReward = Math.round(500 * totalResourceMult);
    const gemReward = 2;
    u.gold += goldReward;
    u.gem += gemReward;
    u.bag.ticket += 1;
    const { leveledUp } = addExp(guildId, userId, username, 120);
    saveDB();

    const embed = new EmbedBuilder()
        .setColor('#F1C40F')
        .setTitle('🎁 ĐIỂM DANH HẰNG NGÀY THÀNH CÔNG!')
        .setDescription(
            `• Nhận **+${goldReward.toLocaleString()} 🪙 Vàng** (Hệ số x${totalResourceMult})\n` +
            `• Nhận **+${gemReward} 💎 Đá Quý**\n` +
            `• Nhận **+1 🎟️ Vé Quay May Mắn**\n` +
            `• Nhận **+120 EXP**${leveledUp ? ' 🎉 **(LÊN CẤP!)**' : ''}`
        );
    return { embed };
}

function buildProfileEmbed(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const stats = getCombatStats(u, guildId);
    const tierInfo = getMusicTierInfo(u.musicSeconds);
    const nextExp = u.level * 150;
    const zone = getZoneForLevel(u.level);
    const boostRemain = u.boostUntil > Date.now() ? `${Math.ceil((u.boostUntil - Date.now()) / 60000)} phút` : 'Không có';

    return new EmbedBuilder()
        .setColor(tierInfo.current.color)
        .setAuthor({
            name: `${member.user.username} ${u.customTitle ? `• ${u.customTitle}` : ''}`,
            iconURL: member.user.displayAvatarURL()
        })
        .setTitle(`${tierInfo.current.title} — Cấp ${u.level}`)
        .setDescription(
            `🗺️ **Khu săn hiện tại:** ${zone.name}\n` +
            `🎶 **Cảnh giới tiếp theo:** ${tierInfo.next ? `${tierInfo.next.title} (${tierInfo.minutes}/${tierInfo.next.minMinutes} phút)` : 'Đã đạt đỉnh cao!'}`
        )
        .addFields(
            { name: '❤️ Sinh Lực', value: `\`${u.hp}/${u.maxHp}\``, inline: true },
            { name: '⚔️ Công / Thủ', value: `\`${stats.totalAtk}\` / \`${stats.totalDef}\``, inline: true },
            { name: '💥 Chí Mạng', value: `\`${Math.round(stats.critChance * 100)}%\``, inline: true },
            { name: '🪙 Vàng', value: `\`${u.gold.toLocaleString()}\``, inline: true },
            { name: '💎 Đá Quý', value: `\`${u.gem.toLocaleString()}\``, inline: true },
            { name: '✨ Kinh Nghiệm', value: `\`${u.exp}/${nextExp}\``, inline: true },
            { name: '🗡️ Nhạc Khí / Giáp', value: `\`+${u.weaponLevel}\` / \`+${u.armorLevel}\``, inline: true },
            { name: '🎧 Nghe Nhạc', value: `\`${tierInfo.minutes} phút\``, inline: true },
            { name: '🔥 Hệ Số Tài Nguyên', value: `\`x${stats.totalResourceMult}\` (Bùa: ${boostRemain})`, inline: true }
        )
        .setFooter({ text: `Ban nhạc: ${stats.bandInfo.bandName ? `${stats.bandInfo.bandName} (Lv.${stats.bandInfo.bandLevel})` : 'Chưa gia nhập'} • Dùng /danhhieu để đổi danh hiệu` });
}

function buildUserGameRows(userId) {
    const row1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`game_hunt:${userId}`).setLabel('⚔️ Săn Quái').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(`game_mine:${userId}`).setLabel('⛏️ Đào Khoáng').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`game_fish:${userId}`).setLabel('🎣 Câu Cá').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`game_heal:${userId}`).setLabel('🧪 Hồi Máu').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`game_daily:${userId}`).setLabel('🎁 Điểm Danh').setStyle(ButtonStyle.Primary)
    );

    const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`game_upgrade_wp:${userId}`).setLabel('🗡️ Rèn Vũ Khí').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`game_upgrade_ar:${userId}`).setLabel('🛡️ Rèn Giáp').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`game_gacha:${userId}`).setLabel('🎰 Quay Thưởng').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`game_quests:${userId}`).setLabel('📜 Nhiệm Vụ').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`game_achievements:${userId}`).setLabel('🏅 Thành Tựu').setStyle(ButtonStyle.Secondary)
    );

    const row3 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`game_tiers:${userId}`).setLabel('🎶 Cảnh Giới').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`game_titles:${userId}`).setLabel('🏷️ Danh Hiệu').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`game_bag:${userId}`).setLabel('🎒 Túi Đồ').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`game_shop:${userId}`).setLabel('🏪 Cửa Hàng').setStyle(ButtonStyle.Secondary)
    );

    return [row1, row2, row3];
}

function buildTitlesEmbed(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const catalog = Array.isArray(TITLE_CATALOG) ? TITLE_CATALOG : [];
    const lines = catalog.map(t => {
        const unlocked = t.check(u);
        const equipped = u.customTitle === t.label;
        const status = equipped ? '✅ **[ĐANG ĐEO]**' : unlocked ? '🔓 Đã mở khóa' : '🔒 Chưa mở';
        return `${status} **${t.label}** — *${t.reqText}*`;
    });

    return new EmbedBuilder()
        .setColor('#E91E63')
        .setTitle('🏷️ BỘ SƯU TẬP DANH HIỆU NHẠC ĐẠO')
        .setDescription(
            `Danh hiệu hiện tại: **${u.customTitle || 'Chưa trang bị'}**\n\n` +
            lines.join('\n')
        );
}

function buildTitlesButtons(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const catalog = Array.isArray(TITLE_CATALOG) ? TITLE_CATALOG : [];
    const unlocked = catalog.filter(t => t.check(u)).slice(0, 4);

    const row = new ActionRowBuilder();
    for (const t of unlocked) {
        row.addComponents(
            new ButtonBuilder()
                .setCustomId(`title_equip:${t.key}:${member.id}`)
                .setLabel(t.label.slice(0, 20))
                .setStyle(u.customTitle === t.label ? ButtonStyle.Success : ButtonStyle.Primary)
        );
    }
    row.addComponents(new ButtonBuilder().setCustomId(`game_back:${member.id}`).setLabel('⬅️ Quay Lại').setStyle(ButtonStyle.Secondary));
    return [row];
}

function equipTitle(guildId, member, titleKey) {
    const u = getUser(guildId, member.id, member.user.username);
    const catalog = Array.isArray(TITLE_CATALOG) ? TITLE_CATALOG : [];
    const item = catalog.find(t => t.key === titleKey);
    if (!item) return { error: '❌ Danh hiệu không tồn tại!' };
    if (!item.check(u)) return { error: `🔒 Bạn chưa đạt điều kiện mở khóa danh hiệu **${item.label}**!` };

    u.customTitle = item.label;
    saveDB();
    return { message: `🏷️ Đã trang bị danh hiệu **${item.label}**!` };
}

function handleHunt(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const now = Date.now();
    if (now - (u.lastHunt || 0) < 8000) {
        return { content: `⏳ Nghỉ ngơi chút nào! Chờ **${Math.ceil((8000 - (now - u.lastHunt)) / 1000)}s** nữa để săn tiếp.` };
    }
    if (u.hp <= 15) {
        return { content: '🩸 Sinh lực quá thấp (<= 15 HP)! Hãy bấm **🧪 Hồi Máu** trước khi đi săn.' };
    }

    u.lastHunt = now;
    const zone = getZoneForLevel(u.level);
    const monsterList = Array.isArray(zone.monsters) && zone.monsters.length ? zone.monsters : [{ name: '🐺 Sói Gió', baseHp: 45, baseAtk: 8, goldMin: 60, goldMax: 110, exp: 35 }];
    const mob = monsterList[Math.floor(Math.random() * monsterList.length)];
    const stats = getCombatStats(u, guildId);

    const isCrit = Math.random() < stats.critChance;
    const playerDmg = Math.round(stats.totalAtk * (isCrit ? 1.8 : 1.0));
    const turnsToKill = Math.max(1, Math.ceil(mob.baseHp / Math.max(1, playerDmg)));
    const rawIncoming = Math.max(2, mob.baseAtk - Math.floor(stats.totalDef * 0.6));
    const totalDmgTaken = rawIncoming * Math.max(0, turnsToKill - 1) + Math.floor(rawIncoming * 0.5);

    u.hp = Math.max(0, u.hp - totalDmgTaken);
    if (u.hp === 0) {
        u.hp = 1;
        const lostGold = Math.min(300, Math.floor(u.gold * 0.1));
        u.gold = Math.max(0, u.gold - lostGold);
        saveDB();
        return {
            embed: new EmbedBuilder()
                .setColor('#E74C3C')
                .setTitle(`💀 BẠN ĐÃ BỊ ${mob.name.toUpperCase()} ĐÁNH BẠI!`)
                .setDescription(`Khu vực: **${zone.name}**\nBạn bị thương nặng (còn **1 HP**) và đánh rơi **${lostGold} 🪙**.\nHãy bấm **🧪 Hồi Máu** để hồi phục!`)
        };
    }

    const baseGold = randInt(mob.goldMin, mob.goldMax);
    const goldGain = Math.round(baseGold * stats.totalResourceMult);
    u.gold += goldGain;
    trackQuestProgress(u, 'hunt', 1);

    let dropText = '';
    const roll = Math.random();
    if (roll < 0.10) {
        u.bag.ticket += 1;
        dropText = '\n🎟️ **Rơi vật phẩm hiếm:** +1 Vé Quay May Mắn!';
    } else if (roll < 0.32) {
        u.bag.chest += 1;
        dropText = '\n📦 **Rơi chiến lợi phẩm:** +1 Rương Kho Báu!';
    }

    const { leveledUp, actualExp } = addExp(guildId, member.id, member.user.username, mob.exp);
    saveDB();

    const embed = new EmbedBuilder()
        .setColor('#2ECC71')
        .setTitle(`⚔️ TIÊU DIỆT ${mob.name.toUpperCase()}!`)
        .setDescription(
            `📍 **Khu vực:** ${zone.name}\n` +
            `💥 Gây **${playerDmg}** sát thương${isCrit ? ' **(CHÍ MẠNG!)**' : ''}, chịu **-${totalDmgTaken} HP** (Còn **${u.hp}/${u.maxHp} HP**)\n` +
            `💰 Thu hoạch: **+${goldGain.toLocaleString()} 🪙** | **+${actualExp} EXP**${leveledUp ? ' 🎉 **(LÊN CẤP!)**' : ''}${dropText}`
        );
    return { embed };
}

function handleMine(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const now = Date.now();
    if (now - (u.lastMine || 0) < 10000) {
        return { content: `⏳ Cúp đào cần nguội bớt! Chờ **${Math.ceil((10000 - (now - u.lastMine)) / 1000)}s** nữa.` };
    }

    u.lastMine = now;
    const stats = getCombatStats(u, guildId);
    const goldGain = Math.round(randInt(50, 130) * stats.totalResourceMult);
    u.gold += goldGain;
    trackQuestProgress(u, 'gather', 1);

    let gemText = '';
    if (Math.random() < 0.22) {
        u.gem += 1;
        gemText = ' và **+1 💎 Đá Quý**';
    }
    const { leveledUp, actualExp } = addExp(guildId, member.id, member.user.username, 25);
    saveDB();

    return {
        embed: new EmbedBuilder()
            .setColor('#95A5A6')
            .setTitle('⛏️ KHAI THÁC MỎ KHOÁNG THẠCH')
            .setDescription(`Bạn đào được **+${goldGain.toLocaleString()} 🪙**${gemText} và **+${actualExp} EXP**${leveledUp ? ' 🎉 **(LÊN CẤP!)**' : ''}!`)
    };
}

function handleFish(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const now = Date.now();
    if (now - (u.lastFish || 0) < 10000) {
        return { content: `⏳ Cá chưa cắn câu! Chờ **${Math.ceil((10000 - (now - u.lastFish)) / 1000)}s** nữa.` };
    }

    u.lastFish = now;
    const stats = getCombatStats(u, guildId);
    const catches = [
        { name: '🐟 Cá Chép Bạc', gold: 75, exp: 25 },
        { name: '🐡 Cá Nóc Gai', gold: 105, exp: 30 },
        { name: '🦈 Cá Mập Thanh Âm', gold: 185, exp: 45 },
        { name: '📦 Rương Kho Báu Chìm', gold: 140, exp: 35, chest: 1 }
    ];
    const caught = catches[Math.floor(Math.random() * catches.length)];
    const goldGain = Math.round(caught.gold * stats.totalResourceMult);
    u.gold += goldGain;
    if (caught.chest) u.bag.chest += caught.chest;
    trackQuestProgress(u, 'gather', 1);

    const { leveledUp, actualExp } = addExp(guildId, member.id, member.user.username, caught.exp);
    saveDB();

    return {
        embed: new EmbedBuilder()
            .setColor('#3498DB')
            .setTitle(`🎣 CÂU ĐƯỢC ${caught.name.toUpperCase()}!`)
            .setDescription(`Bán được **+${goldGain.toLocaleString()} 🪙**${caught.chest ? ' + **1 📦 Rương Kho Báu**' : ''} và **+${actualExp} EXP**${leveledUp ? ' 🎉 **(LÊN CẤP!)**' : ''}!`)
    };
}

function handleHeal(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    if (u.hp >= u.maxHp) {
        return { content: '❤️ Sinh lực của bạn đã đầy sẵn rồi!' };
    }
    if ((u.bag.potion || 0) > 0) {
        u.bag.potion -= 1;
        u.hp = u.maxHp;
        saveDB();
        return {
            embed: new EmbedBuilder()
                .setColor('#2ECC71')
                .setDescription(`🧪 Bạn đã uống **1 Bình Máu** trong túi và hồi đầy **${u.maxHp}/${u.maxHp} HP**! (Còn **${u.bag.potion}** bình)`)
        };
    }

    const cost = 60;
    if (u.gold < cost) {
        return { content: `❌ Bạn hết Bình Máu và không đủ **${cost} 🪙** để chữa thương tại trạm y tế!` };
    }
    u.gold -= cost;
    u.hp = u.maxHp;
    saveDB();
    return {
        embed: new EmbedBuilder()
            .setColor('#2ECC71')
            .setDescription(`🏥 Đã chi **${cost} 🪙** tại Trạm Y Tế và hồi phục đầy **${u.maxHp}/${u.maxHp} HP**!`)
    };
}

function handleUpgrade(guildId, member, type) {
    const u = getUser(guildId, member.id, member.user.username);
    const isWeapon = type === 'wp';
    const currentLv = isWeapon ? u.weaponLevel : u.armorLevel;
    const cost = currentLv * 250;

    if (u.gold < cost) {
        return { content: `❌ Cần **${cost.toLocaleString()} 🪙** để rèn ${isWeapon ? 'Nhạc Khí' : 'Giáp'} lên **+${currentLv + 1}**!` };
    }

    u.gold -= cost;
    if (isWeapon) u.weaponLevel += 1;
    else u.armorLevel += 1;
    saveDB();

    return {
        embed: new EmbedBuilder()
            .setColor('#F39C12')
            .setTitle('⚒️ RÈN ĐÚC TRANG BỊ THÀNH CÔNG!')
            .setDescription(
                `Đã nâng cấp **${isWeapon ? '🗡️ Nhạc Khí' : '🛡️ Chiến Giáp'}** lên **+${currentLv + 1}** (Tiêu hao **${cost.toLocaleString()} 🪙**)!`
            )
    };
}

function handleGacha(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    let costText = '';
    if ((u.bag.ticket || 0) > 0) {
        u.bag.ticket -= 1;
        costText = '1 🎟️ Vé Quay';
    } else if ((u.gem || 0) >= 3) {
        u.gem -= 3;
        costText = '3 💎 Đá Quý';
    } else {
        return { content: '❌ Bạn cần **1 🎟️ Vé Quay** hoặc **3 💎 Đá Quý** để quay thưởng!' };
    }

    const roll = Math.random();
    let rewardMsg = '';
    if (roll < 0.08) {
        u.weaponLevel += 1;
        rewardMsg = `🌟 **SIÊU HIẾM!** Nhạc Khí tự động đột phá lên **+${u.weaponLevel}**!`;
    } else if (roll < 0.25) {
        u.gold += 1500;
        rewardMsg = '💰 **TRÚNG LỚN!** Nhận **+1,500 🪙 Vàng**!';
    } else if (roll < 0.50) {
        u.bag.charm += 1;
        rewardMsg = '🔥 Nhận **+1 Bùa Nhân Đôi (30 phút)**!';
    } else if (roll < 0.78) {
        u.bag.chest += 1;
        rewardMsg = '📦 Nhận **+1 Rương Kho Báu**!';
    } else {
        u.bag.potion += 3;
        rewardMsg = '🧪 Nhận **+3 Bình Máu Cao Cấp**!';
    }
    saveDB();

    return {
        embed: new EmbedBuilder()
            .setColor('#9B59B6')
            .setTitle('🎰 VÒNG QUAY NHẠC ĐẠO')
            .setDescription(`Đã dùng **${costText}**...\n\n${rewardMsg}`)
    };
}

function buildMusicTiersEmbed(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const info = getMusicTierInfo(u.musicSeconds);
    const lines = (Array.isArray(MUSIC_TIERS) ? MUSIC_TIERS : []).map((t, idx) => {
        const mark = idx === info.tierIndex ? '👉 ' : '• ';
        return `${mark}**${t.title}** (\`${t.minMinutes}p+\`) — Tài nguyên **+${Math.round(t.resourceBonus * 100)}%** | Công **+${Math.round(t.atkBonus * 100)}%** | Chí mạng **+${Math.round(t.critBonus * 100)}%**`;
    });

    return new EmbedBuilder()
        .setColor(info.current.color)
        .setTitle('🎶 HỆ THỐNG CẢNH GIỚI ÂM NHẠC')
        .setDescription(
            `Thời gian tích lũy của bạn: **${info.minutes} phút** (${info.current.title})\n\n` +
            lines.join('\n')
        );
}

function buildQuestsEmbed(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const q = ensureDailyQuests(u);

    const status = (done, claimed) => (claimed ? '✅ Đã nhận' : done ? '🎁 Có thể nhận!' : '⏳ Đang làm');
    return new EmbedBuilder()
        .setColor('#1ABC9C')
        .setTitle(`📜 NHIỆM VỤ HẰNG NGÀY (${getTodayKey()})`)
        .setDescription(
            `1. **Nghe nhạc 15 phút:** \`${Math.min(15, q.listenMinutes || 0)}/15p\` — ${status((q.listenMinutes || 0) >= 15, q.claimed.listen)}\n` +
            `   *Thưởng:* **+400 🪙** & **+1 💎**\n\n` +
            `2. **Săn quái 5 lần:** \`${Math.min(5, q.hunts || 0)}/5\` — ${status((q.hunts || 0) >= 5, q.claimed.hunt)}\n` +
            `   *Thưởng:* **+500 🪙** & **+1 📦 Rương**\n\n` +
            `3. **Khai thác / Câu cá 5 lần:** \`${Math.min(5, q.gather || 0)}/5\` — ${status((q.gather || 0) >= 5, q.claimed.gather)}\n` +
            `   *Thưởng:* **+450 🪙** & **+1 🎟️ Vé Quay**`
        );
}

function buildQuestsButtons(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const q = ensureDailyQuests(u);
    const row = new ActionRowBuilder();

    if ((q.listenMinutes || 0) >= 15 && !q.claimed.listen) {
        row.addComponents(new ButtonBuilder().setCustomId(`quest_claim_listen:${member.id}`).setLabel('🎁 Nhận NV Nghe Nhạc').setStyle(ButtonStyle.Success));
    }
    if ((q.hunts || 0) >= 5 && !q.claimed.hunt) {
        row.addComponents(new ButtonBuilder().setCustomId(`quest_claim_hunt:${member.id}`).setLabel('🎁 Nhận NV Săn Quái').setStyle(ButtonStyle.Success));
    }
    if ((q.gather || 0) >= 5 && !q.claimed.gather) {
        row.addComponents(new ButtonBuilder().setCustomId(`quest_claim_gather:${member.id}`).setLabel('🎁 Nhận NV Thu Thập').setStyle(ButtonStyle.Success));
    }
    row.addComponents(new ButtonBuilder().setCustomId(`game_back:${member.id}`).setLabel('⬅️ Quay Lại').setStyle(ButtonStyle.Secondary));
    return [row];
}

function claimQuestReward(guildId, member, questKey) {
    const u = getUser(guildId, member.id, member.user.username);
    const q = ensureDailyQuests(u);

    if (questKey === 'listen') {
        if ((q.listenMinutes || 0) < 15 || q.claimed.listen) return { error: '⚠️ Nhiệm vụ chưa hoàn thành hoặc đã nhận thưởng!' };
        q.claimed.listen = true;
        u.gold += 400;
        u.gem += 1;
        saveDB();
        return { message: '🎉 Đã nhận thưởng Nhiệm vụ Nghe Nhạc: **+400 🪙** và **+1 💎**!' };
    }
    if (questKey === 'hunt') {
        if ((q.hunts || 0) < 5 || q.claimed.hunt) return { error: '⚠️ Nhiệm vụ chưa hoàn thành hoặc đã nhận thưởng!' };
        q.claimed.hunt = true;
        u.gold += 500;
        u.bag.chest += 1;
        saveDB();
        return { message: '🎉 Đã nhận thưởng Nhiệm vụ Săn Quái: **+500 🪙** và **+1 📦 Rương Kho Báu**!' };
    }
    if (questKey === 'gather') {
        if ((q.gather || 0) < 5 || q.claimed.gather) return { error: '⚠️ Nhiệm vụ chưa hoàn thành hoặc đã nhận thưởng!' };
        q.claimed.gather = true;
        u.gold += 450;
        u.bag.ticket += 1;
        saveDB();
        return { message: '🎉 Đã nhận thưởng Nhiệm vụ Thu Thập: **+450 🪙** và **+1 🎟️ Vé Quay**!' };
    }
    return { error: '❌ Nhiệm vụ không hợp lệ!' };
}

function buildAchievementsEmbed(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const claimed = Array.isArray(u.claimedAchievements) ? u.claimedAchievements : [];
    const list = Array.isArray(ACHIEVEMENTS) ? ACHIEVEMENTS : [];

    const lines = list.map(a => {
        const isClaimed = claimed.includes(a.key);
        const isDone = a.check(u);
        const icon = isClaimed ? '✅' : isDone ? '🎁' : '🔒';
        return `${icon} **${a.title}** (${a.progress(u)})\n   *${a.desc}* — Thưởng: **+${a.gold.toLocaleString()} 🪙**, **+${a.gem} 💎**, **+${a.ticket} 🎟️**`;
    });

    return new EmbedBuilder()
        .setColor('#F1C40F')
        .setTitle('🏅 BẢNG THÀNH TỰU NHẠC ĐẠO')
        .setDescription(lines.join('\n\n') || '_Chưa có thành tựu._');
}

function buildAchievementsButtons(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const claimed = Array.isArray(u.claimedAchievements) ? u.claimedAchievements : [];
    const list = Array.isArray(ACHIEVEMENTS) ? ACHIEVEMENTS : [];

    const ready = list.filter(a => a.check(u) && !claimed.includes(a.key)).slice(0, 4);
    const row = new ActionRowBuilder();
    for (const a of ready) {
        row.addComponents(
            new ButtonBuilder()
                .setCustomId(`ach_claim:${a.key}:${member.id}`)
                .setLabel(`🎁 ${a.title.slice(0, 18)}`)
                .setStyle(ButtonStyle.Success)
        );
    }
    row.addComponents(new ButtonBuilder().setCustomId(`game_back:${member.id}`).setLabel('⬅️ Quay Lại').setStyle(ButtonStyle.Secondary));
    return [row];
}

function claimAchievementReward(guildId, member, achKey) {
    const u = getUser(guildId, member.id, member.user.username);
    const list = Array.isArray(ACHIEVEMENTS) ? ACHIEVEMENTS : [];
    const ach = list.find(a => a.key === achKey);
    if (!ach) return { error: '❌ Thành tựu không tồn tại!' };
    if (u.claimedAchievements.includes(achKey)) return { error: '✅ Bạn đã nhận thành tựu này rồi!' };
    if (!ach.check(u)) return { error: '🔒 Bạn chưa đạt điều kiện mở khóa thành tựu này!' };

    u.claimedAchievements.push(achKey);
    u.gold += ach.gold;
    u.gem += ach.gem;
    u.bag.ticket += ach.ticket;
    saveDB();

    return {
        message: `🏅 Mở khóa thành tựu **${ach.title}**! Nhận **+${ach.gold.toLocaleString()} 🪙**, **+${ach.gem} 💎**, **+${ach.ticket} 🎟️**!`
    };
}

function buildBagEmbed(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    return new EmbedBuilder()
        .setColor('#8E44AD')
        .setTitle(`🎒 TÚI ĐỒ CỦA ${member.user.username.toUpperCase()}`)
        .setDescription(
            `• 🧪 **Bình Máu Cao Cấp:** \`${u.bag.potion || 0}\` *(Hồi đầy 100% HP)*\n` +
            `• 📦 **Rương Kho Báu:** \`${u.bag.chest || 0}\` *(Mở ra Vàng, Đá Quý hoặc Vé Quay)*\n` +
            `• 🔥 **Bùa Nhân Đôi (x2):** \`${u.bag.charm || 0}\` *(Nhân đôi Vàng & EXP trong 30 phút)*\n` +
            `• 🎟️ **Vé Quay May Mắn:** \`${u.bag.ticket || 0}\` *(Dùng để quay Gacha miễn phí)*`
        );
}

function buildBagButtons(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`bag_use_potion:${member.id}`)
            .setLabel(`🧪 Dùng Bình Máu (${u.bag.potion || 0})`)
            .setStyle(ButtonStyle.Success)
            .setDisabled((u.bag.potion || 0) <= 0),
        new ButtonBuilder()
            .setCustomId(`bag_use_chest:${member.id}`)
            .setLabel(`📦 Mở Rương (${u.bag.chest || 0})`)
            .setStyle(ButtonStyle.Primary)
            .setDisabled((u.bag.chest || 0) <= 0),
        new ButtonBuilder()
            .setCustomId(`bag_use_charm:${member.id}`)
            .setLabel(`🔥 Dùng Bùa x2 (${u.bag.charm || 0})`)
            .setStyle(ButtonStyle.Danger)
            .setDisabled((u.bag.charm || 0) <= 0),
        new ButtonBuilder()
            .setCustomId(`game_back:${member.id}`)
            .setLabel('⬅️ Quay Lại')
            .setStyle(ButtonStyle.Secondary)
    );
    return [row];
}

function handleUseBagItem(guildId, member, itemType) {
    const u = getUser(guildId, member.id, member.user.username);
    if (itemType === 'potion') {
        if ((u.bag.potion || 0) <= 0) return { error: '❌ Bạn không có Bình Máu nào!' };
        if (u.hp >= u.maxHp) return { error: '❤️ Sinh lực của bạn đã đầy sẵn!' };
        u.bag.potion -= 1;
        u.hp = u.maxHp;
        saveDB();
        return { message: `🧪 Đã uống Bình Máu và hồi đầy **${u.maxHp}/${u.maxHp} HP**!` };
    }
    if (itemType === 'chest') {
        if ((u.bag.chest || 0) <= 0) return { error: '❌ Bạn không có Rương Kho Báu nào!' };
        u.bag.chest -= 1;
        const gold = randInt(350, 900);
        const gem = randInt(1, 3);
        u.gold += gold;
        u.gem += gem;
        let extra = '';
        if (Math.random() < 0.25) {
            u.bag.ticket += 1;
            extra = ' và **+1 🎟️ Vé Quay**';
        }
        saveDB();
        return { message: `📦 Mở Rương Kho Báu nhận được **+${gold.toLocaleString()} 🪙**, **+${gem} 💎**${extra}!` };
    }
    if (itemType === 'charm') {
        if ((u.bag.charm || 0) <= 0) return { error: '❌ Bạn không có Bùa Nhân Đôi nào!' };
        u.bag.charm -= 1;
        const base = Math.max(Date.now(), u.boostUntil || 0);
        u.boostUntil = base + 30 * 60 * 1000;
        saveDB();
        return { message: '🔥 Đã kích hoạt **Bùa Nhân Đôi (x2 Vàng & EXP)** trong **30 phút**!' };
    }
    return { error: '❌ Vật phẩm không hợp lệ!' };
}

function buildShopEmbed(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    return new EmbedBuilder()
        .setColor('#E67E22')
        .setTitle('🏪 CỬA HÀNG NHẠC ĐẠO')
        .setDescription(
            `Tài sản hiện có: **${u.gold.toLocaleString()} 🪙** | **${u.gem.toLocaleString()} 💎**\n\n` +
            `• 🧪 **Bình Máu Cao Cấp:** \`150 🪙\`\n` +
            `• 🔥 **Bùa Nhân Đôi (30p):** \`800 🪙\`\n` +
            `• 🎟️ **Vé Quay May Mắn:** \`500 🪙\``
        );
}

function buildShopButtons(userId) {
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`shop_buy_potion:${userId}`).setLabel('🧪 Mua Bình Máu (150🪙)').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`shop_buy_charm:${userId}`).setLabel('🔥 Mua Bùa x2 (800🪙)').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`shop_buy_ticket:${userId}`).setLabel('🎟️ Mua Vé Quay (500🪙)').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`game_back:${userId}`).setLabel('⬅️ Quay Lại').setStyle(ButtonStyle.Secondary)
    );
    return [row];
}

function handleShopBuy(guildId, member, action) {
    const u = getUser(guildId, member.id, member.user.username);
    if (action === 'shop_buy_potion') {
        if (u.gold < 150) return { error: '❌ Không đủ **150 🪙**!' };
        u.gold -= 150;
        u.bag.potion += 1;
        saveDB();
        return { message: '✅ Đã mua **+1 🧪 Bình Máu Cao Cấp**!' };
    }
    if (action === 'shop_buy_charm') {
        if (u.gold < 800) return { error: '❌ Không đủ **800 🪙**!' };
        u.gold -= 800;
        u.bag.charm += 1;
        saveDB();
        return { message: '✅ Đã mua **+1 🔥 Bùa Nhân Đôi**!' };
    }
    if (action === 'shop_buy_ticket') {
        if (u.gold < 500) return { error: '❌ Không đủ **500 🪙**!' };
        u.gold -= 500;
        u.bag.ticket += 1;
        saveDB();
        return { message: '✅ Đã mua **+1 🎟️ Vé Quay May Mắn**!' };
    }
    return { error: '❌ Mặt hàng không hợp lệ!' };
}

function simulateRpgArena(guildId, m1, m2, bet) {
    const u1 = getUser(guildId, m1.id, m1.user.username);
    const u2 = getUser(guildId, m2.id, m2.user.username);
    if (u1.gold < bet || u2.gold < bet) {
        return { error: '⚠️ Một trong hai đấu sĩ không còn đủ tiền cược để thi đấu!' };
    }

    const s1 = getCombatStats(u1, guildId);
    const s2 = getCombatStats(u2, guildId);
    let hp1 = u1.maxHp;
    let hp2 = u2.maxHp;
    const logs = [];

    for (let round = 1; round <= 10; round++) {
        const crit1 = Math.random() < s1.critChance;
        const dmg1 = Math.max(5, Math.round(s1.totalAtk * (crit1 ? 1.7 : 1.0) - s2.totalDef * 0.5));
        hp2 = Math.max(0, hp2 - dmg1);
        logs.push(`Hiệp ${round}: **${m1.user.username}** gây **${dmg1}**${crit1 ? '💥' : ''} sát thương (HP ${m2.user.username}: ${hp2})`);
        if (hp2 <= 0) break;

        const crit2 = Math.random() < s2.critChance;
        const dmg2 = Math.max(5, Math.round(s2.totalAtk * (crit2 ? 1.7 : 1.0) - s1.totalDef * 0.5));
        hp1 = Math.max(0, hp1 - dmg2);
        logs.push(`Hiệp ${round}: **${m2.user.username}** phản công **${dmg2}**${crit2 ? '💥' : ''} sát thương (HP ${m1.user.username}: ${hp1})`);
        if (hp1 <= 0) break;
    }

    const p1Wins = hp1 >= hp2;
    const winner = p1Wins ? m1 : m2;
    const loser = p1Wins ? m2 : m1;
    const uWin = p1Wins ? u1 : u2;
    const uLose = p1Wins ? u2 : u1;

    uWin.gold += bet;
    uLose.gold = Math.max(0, uLose.gold - bet);
    saveDB();

    const embed = new EmbedBuilder()
        .setColor('#FF5722')
        .setTitle('🏟️ KẾT QUẢ ĐẤU TRƯỜNG NHẠC ĐẠO 1V1')
        .setDescription(
            `${logs.slice(-6).join('\n')}\n\n` +
            `🏆 **<@${winner.id}> CHIẾN THẮNG <@${loser.id}>** và đoạt **+${bet.toLocaleString()} 🪙** tiền cược!`
        );
    return { embed };
}

function transferGold(guildId, senderMember, receiverMember, amount) {
    if (receiverMember.user.bot || receiverMember.id === senderMember.id) {
        return { error: '❌ Không thể chuyển vàng cho chính mình hoặc Bot!' };
    }
    if (isNaN(amount) || amount < 10) {
        return { error: '❌ Số vàng chuyển tối thiểu là **10 🪙**!' };
    }
    const sender = getUser(guildId, senderMember.id, senderMember.user.username);
    const receiver = getUser(guildId, receiverMember.id, receiverMember.user.username);
    if (sender.gold < amount) {
        return { error: `❌ Bạn chỉ có **${sender.gold.toLocaleString()} 🪙**, không đủ để chuyển!` };
    }

    const tax = Math.floor(amount * 0.05);
    const net = amount - tax;
    sender.gold -= amount;
    receiver.gold += net;
    saveDB();

    const embed = new EmbedBuilder()
        .setColor('#2ECC71')
        .setTitle('💸 GIAO DỊCH CHUYỂN VÀNG THÀNH CÔNG')
        .setDescription(
            `• Người gửi: <@${senderMember.id}> (**-${amount.toLocaleString()} 🪙**)\n` +
            `• Người nhận: <@${receiverMember.id}> (**+${net.toLocaleString()} 🪙**)\n` +
            `• Phí giao dịch (5%): \`${tax.toLocaleString()} 🪙\``
        );
    return { embed };
}

function buildLeaderboardEmbed(guild, sortBy = 'level') {
    const top = getTopUsers(guild.id, sortBy, 10);
    const titleMap = {
        level: '🏆 BẢNG XẾP HẠNG CAO THỦ CẤP ĐỘ',
        gold: '💰 BẢNG XẾP HẠNG ĐẠI GIA PHÒNG TRÀ',
        music: '🎧 BẢNG XẾP HẠNG TÍN ĐỒ ÂM NHẠC'
    };

    const lines = top.map((u, idx) => {
        const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `**#${idx + 1}**`;
        const titleTag = u.customTitle ? ` *(${u.customTitle})*` : '';
        const val = sortBy === 'gold'
            ? `${(u.gold || 0).toLocaleString()} 🪙`
            : sortBy === 'music'
                ? `${Math.floor((u.musicSeconds || 0) / 60)} phút`
                : `Lv.${u.level || 1} (${Math.floor((u.musicSeconds || 0) / 60)}p nhạc)`;
        return `${medal} <@${u.id}>${titleTag} — **${val}**`;
    });

    return new EmbedBuilder()
        .setColor('#F1C40F')
        .setTitle(titleMap[sortBy] || titleMap.level)
        .setDescription(lines.length ? lines.join('\n') : '_Chưa có dữ liệu người chơi trong máy chủ này._');
}

module.exports = {
    claimDailyReward,
    buildProfileEmbed,
    buildMusicTiersEmbed,
    buildAchievementsEmbed,
    buildAchievementsButtons,
    claimAchievementReward,
    buildTitlesEmbed,
    buildTitlesButtons,
    equipTitle,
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