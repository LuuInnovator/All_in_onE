const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { ensureGuild, getUser, getBandBonus, saveDB } = require('./database');

function createBand(guildId, member, bandName) {
    const cleanName = bandName.trim().slice(0, 30);
    if (cleanName.length < 3) {
        return { error: '❌ Tên Ban Nhạc phải có từ **3 đến 30 ký tự**!' };
    }

    const guildData = ensureGuild(guildId);
    const u = getUser(guildId, member.id, member.user.username);

    if (u.bandId) {
        return { error: '⚠️ Bạn đã thuộc về một Ban Nhạc rồi! Hãy rời bang cũ trước khi lập bang mới.' };
    }
    if (u.gold < 1000) {
        return { error: '❌ Cần **1,000 🪙 Vàng** để thành lập Ban Nhạc!' };
    }

    const duplicate = Object.values(guildData.bands).some(
        b => b.name.toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicate) {
        return { error: '❌ Tên Ban Nhạc này đã tồn tại trong máy chủ!' };
    }

    u.gold -= 1000;
    const bandId = `band_${Date.now()}`;
    guildData.bands[bandId] = {
        id: bandId,
        name: cleanName,
        leaderId: member.id,
        members: [member.id],
        bonusMinutes: 0,
        createdAt: Date.now()
    };
    u.bandId = bandId;
    saveDB();

    return { band: guildData.bands[bandId] };
}

function joinBand(guildId, member, query) {
    const cleanQuery = query.trim();
    if (!cleanQuery) return { error: '⚠️ Hãy nhập **Tên Ban Nhạc** hoặc **ID Ban Nhạc** muốn gia nhập!' };

    const guildData = ensureGuild(guildId);
    const u = getUser(guildId, member.id, member.user.username);
    if (u.bandId) return { error: '⚠️ Bạn đã có Ban Nhạc rồi!' };

    const band = guildData.bands[cleanQuery] ||
        Object.values(guildData.bands).find(b => b.name.toLowerCase() === cleanQuery.toLowerCase());

    if (!band) return { error: '❌ Không tìm thấy Ban Nhạc nào khớp với tên hoặc ID bạn nhập!' };
    if (band.members.length >= 15) return { error: '⚠️ Ban Nhạc này đã đạt tối đa **15 thành viên**!' };

    band.members.push(member.id);
    u.bandId = band.id;
    saveDB();
    return { band };
}

function donateBand(guildId, member, amount) {
    if (isNaN(amount) || amount < 100) {
        return { error: '❌ Mức cống hiến Ban Nhạc tối thiểu là **100 🪙 Vàng** (100 🪙 = +10 phút cộng hưởng)!' };
    }
    const guildData = ensureGuild(guildId);
    const u = getUser(guildId, member.id, member.user.username);
    if (!u.bandId || !guildData.bands[u.bandId]) {
        return { error: '⚠️ Bạn chưa gia nhập Ban Nhạc nào để cống hiến!' };
    }
    if (u.gold < amount) {
        return { error: `❌ Bạn không đủ **${amount.toLocaleString()} 🪙** (Hiện có: **${u.gold.toLocaleString()} 🪙**)!` };
    }

    const band = guildData.bands[u.bandId];
    const gainedMinutes = Math.floor(amount / 10);
    u.gold -= amount;
    band.bonusMinutes = (band.bonusMinutes || 0) + gainedMinutes;
    saveDB();

    const bonus = getBandBonus(guildId, band.id);
    return {
        band,
        gainedMinutes,
        bonus
    };
}

function kickBandMember(guildId, leaderMember, targetUserId) {
    const guildData = ensureGuild(guildId);
    const leader = getUser(guildId, leaderMember.id, leaderMember.user.username);
    if (!leader.bandId || !guildData.bands[leader.bandId]) {
        return { error: '⚠️ Bạn hiện chưa có Ban Nhạc nào!' };
    }

    const band = guildData.bands[leader.bandId];
    if (band.leaderId !== leaderMember.id) {
        return { error: '⛔ Chỉ **Trưởng Ban Nhạc** mới có quyền mời thành viên rời bang!' };
    }
    if (!targetUserId || targetUserId === leaderMember.id) {
        return { error: '⚠️ Hãy chọn một thành viên hợp lệ trong Ban Nhạc của bạn!' };
    }
    if (!band.members.includes(targetUserId)) {
        return { error: '❌ Người này không nằm trong Ban Nhạc của bạn!' };
    }

    band.members = band.members.filter(id => id !== targetUserId);
    if (guildData.users[targetUserId]) {
        guildData.users[targetUserId].bandId = null;
    }
    saveDB();
    return { band, kickedUserId: targetUserId };
}

function leaveBand(guildId, member) {
    const guildData = ensureGuild(guildId);
    const u = getUser(guildId, member.id, member.user.username);
    if (!u.bandId || !guildData.bands[u.bandId]) {
        return { error: '⚠️ Bạn hiện chưa gia nhập Ban Nhạc nào!' };
    }

    const band = guildData.bands[u.bandId];
    band.members = band.members.filter(id => id !== member.id);
    u.bandId = null;

    if (band.members.length === 0) {
        delete guildData.bands[band.id];
        saveDB();
        return { message: `🏚️ Bạn là thành viên cuối cùng nên Ban Nhạc **${band.name}** đã giải tán.` };
    }

    if (band.leaderId === member.id) {
        band.leaderId = band.members[0];
    }
    saveDB();
    return { message: `🚪 Bạn đã rời khỏi Ban Nhạc **${band.name}**.` };
}

function buildBandEmbed(guildId, member) {
    const guildData = ensureGuild(guildId);
    const u = getUser(guildId, member.id, member.user.username);

    if (u.bandId && guildData.bands[u.bandId]) {
        const band = guildData.bands[u.bandId];
        const bonus = getBandBonus(guildId, band.id);

        const memberLines = band.members.map((mid, idx) => {
            const mData = guildData.users[mid];
            const mins = mData ? Math.floor((mData.musicSeconds || 0) / 60) : 0;
            const roleIcon = mid === band.leaderId ? '👑' : '🎵';
            return `${idx + 1}. ${roleIcon} <@${mid}> — \`${mins} phút\` nghe nhạc`;
        });

        return new EmbedBuilder()
            .setColor('#00E676')
            .setTitle(`🎸 BAN NHẠC: ${band.name.toUpperCase()} (CẤP ${bonus.bandLevel}/10)`)
            .setDescription(
                `• **Trưởng Ban:** <@${band.leaderId}>\n` +
                `• **Tổng điểm cộng hưởng toàn bang:** \`${bonus.totalMinutes} phút\` *(Quỹ cống hiến: +${band.bonusMinutes || 0}p)*\n` +
                `• **Buff Cộng Hưởng Toàn Bang:** **+${Math.round(bonus.resourceBonus * 100)}% Vàng/EXP** | **+${Math.round(bonus.atkBonus * 100)}% Công Kích**\n\n` +
                `**Danh sách thành viên (${band.members.length}/15):**\n${memberLines.join('\n')}`
            )
            .setFooter({ text: 'Dùng /bang conghien <vàng> để góp vàng | Trưởng ban dùng !bang kick @user để quản lý.' });
    }

    const allBands = Object.values(guildData.bands);
    const listText = allBands.length
        ? allBands.slice(0, 10).map((b, idx) => {
            const bonus = getBandBonus(guildId, b.id);
            return `**#${idx + 1} ${b.name}** (Lv.${bonus.bandLevel}) — 👥 \`${b.members.length}/15\` | 🎧 \`${bonus.totalMinutes}p\``;
        }).join('\n')
        : '_Chưa có Ban Nhạc nào trong máy chủ. Hãy dùng `/bang tao <tên>` hoặc `!bang tao <tên>` (1,000 🪙) để lập bang đầu tiên!_';

    return new EmbedBuilder()
        .setColor('#3498DB')
        .setTitle('🎶 DANH SÁCH BAN NHẠC TRONG MÁY CHỦ')
        .setDescription(
            `Bạn chưa gia nhập Ban Nhạc nào.\n` +
            `• Lập bang mới: \`/bang tao <tên>\` hoặc \`!bang tao <tên>\` (Phí: **1,000 🪙**)\n` +
            `• Xin vào bang: \`/bang vao <tên_bang>\` hoặc \`!bang vao <tên_bang>\`\n\n` +
            `**Các Ban Nhạc đang hoạt động:**\n${listText}`
        );
}

function buildBandButtons(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    if (u.bandId) {
        return [
            new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId(`band_leave:${member.id}`).setLabel('🚪 Rời Ban Nhạc').setStyle(ButtonStyle.Danger),
                new ButtonBuilder().setCustomId(`band_top:${member.id}`).setLabel('🏆 BXH Ban Nhạc').setStyle(ButtonStyle.Primary)
            )
        ];
    }
    return [
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`band_top:${member.id}`).setLabel('🏆 BXH Ban Nhạc').setStyle(ButtonStyle.Primary)
        )
    ];
}

function buildBandLeaderboardEmbed(guild) {
    const guildData = ensureGuild(guild.id);
    const bands = Object.values(guildData.bands)
        .map(b => ({ ...b, bonus: getBandBonus(guild.id, b.id) }))
        .sort((a, b) => b.bonus.totalMinutes - a.bonus.totalMinutes)
        .slice(0, 10);

    const lines = bands.map((b, idx) => {
        const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `**#${idx + 1}**`;
        return `${medal} **${b.name}** (Lv.${b.bonus.bandLevel}) — 🎧 \`${b.bonus.totalMinutes} phút\` | 👥 \`${b.members.length}/15\``;
    });

    return new EmbedBuilder()
        .setColor('#F1C40F')
        .setTitle(`🏆 BẢNG XẾP HẠNG BAN NHẠC • ${guild.name.toUpperCase()}`)
        .setDescription(lines.length ? lines.join('\n') : 'Chưa có Ban Nhạc nào trong máy chủ này!');
}

module.exports = {
    createBand,
    joinBand,
    donateBand,
    kickBandMember,
    leaveBand,
    buildBandEmbed,
    buildBandButtons,
    buildBandLeaderboardEmbed
};