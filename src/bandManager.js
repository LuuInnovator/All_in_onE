const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { ensureGuild, getUser, getBandBonus, saveDB } = require('./database');

function createBand(guildId, member, rawName) {
    const name = (rawName || '').trim();
    if (name.length < 3 || name.length > 24) {
        return { error: '❌ Tên Ban Nhạc phải dài từ **3 đến 24 ký tự**!' };
    }
    const g = ensureGuild(guildId);
    const u = getUser(guildId, member.id, member.user.username);
    if (u.bandId && g.bands[u.bandId]) {
        return { error: '⚠️ Bạn đang ở trong một Ban Nhạc rồi! Hãy rời bang trước khi lập bang mới.' };
    }
    if (u.gold < 2000) {
        return { error: '❌ Cần **2,000 🪙** làm quỹ thành lập Ban Nhạc!' };
    }

    const exists = Object.values(g.bands).some(b => (b.name || '').toLowerCase() === name.toLowerCase());
    if (exists) return { error: '❌ Tên Ban Nhạc này đã tồn tại trong máy chủ!' };

    u.gold -= 2000;
    const bandId = `band_${Date.now()}`;
    g.bands[bandId] = {
        id: bandId,
        name,
        leaderId: member.id,
        members: [member.id],
        bonusMinutes: 0,
        createdAt: Date.now()
    };
    u.bandId = bandId;
    saveDB();
    return { band: g.bands[bandId] };
}

function joinBand(guildId, member, query) {
    const key = (query || '').trim().toLowerCase();
    if (!key) return { error: '⚠️ Hãy nhập tên Ban Nhạc muốn gia nhập!' };

    const g = ensureGuild(guildId);
    const u = getUser(guildId, member.id, member.user.username);
    if (u.bandId && g.bands[u.bandId]) {
        return { error: '⚠️ Bạn đã có Ban Nhạc rồi!' };
    }

    const band = Object.values(g.bands).find(b => (b.name || '').toLowerCase().includes(key));
    if (!band) return { error: '❌ Không tìm thấy Ban Nhạc nào khớp với tên này!' };

    if (!Array.isArray(band.members)) band.members = [];
    if (band.members.length >= 15) return { error: '⚠️ Ban Nhạc này đã đủ 15 thành viên tối đa!' };

    band.members.push(member.id);
    u.bandId = band.id;
    saveDB();
    return { band };
}

function donateBand(guildId, member, amount) {
    if (isNaN(amount) || amount < 100) {
        return { error: '❌ Số vàng cống hiến tối thiểu là **100 🪙**!' };
    }
    const g = ensureGuild(guildId);
    const u = getUser(guildId, member.id, member.user.username);
    if (!u.bandId || !g.bands[u.bandId]) {
        return { error: '⚠️ Bạn chưa gia nhập Ban Nhạc nào!' };
    }
    if (u.gold < amount) {
        return { error: `❌ Bạn không đủ **${amount.toLocaleString()} 🪙** để cống hiến!` };
    }

    const band = g.bands[u.bandId];
    const gainedMinutes = Math.floor(amount / 50);
    u.gold -= amount;
    band.bonusMinutes = (band.bonusMinutes || 0) + gainedMinutes;
    saveDB();

    const bonus = getBandBonus(guildId, band.id);
    return { band, gainedMinutes, bonus };
}

function kickBandMember(guildId, member, targetUserId) {
    const g = ensureGuild(guildId);
    const u = getUser(guildId, member.id, member.user.username);
    if (!u.bandId || !g.bands[u.bandId]) return { error: '⚠️ Bạn chưa có Ban Nhạc!' };

    const band = g.bands[u.bandId];
    if (band.leaderId !== member.id) return { error: '⛔ Chỉ Trưởng Ban Nhạc mới có quyền mời thành viên rời bang!' };
    if (targetUserId === member.id) return { error: '⚠️ Không thể tự kick chính mình!' };

    if (!Array.isArray(band.members) || !band.members.includes(targetUserId)) {
        return { error: '❌ Người này không nằm trong Ban Nhạc của bạn!' };
    }

    band.members = band.members.filter(id => id !== targetUserId);
    if (g.users[targetUserId]) g.users[targetUserId].bandId = null;
    saveDB();
    return { band, kickedUserId: targetUserId };
}

function leaveBand(guildId, member) {
    const g = ensureGuild(guildId);
    const u = getUser(guildId, member.id, member.user.username);
    if (!u.bandId || !g.bands[u.bandId]) return { error: '⚠️ Bạn hiện không ở trong Ban Nhạc nào!' };

    const band = g.bands[u.bandId];
    const bandName = band.name;
    band.members = (Array.isArray(band.members) ? band.members : []).filter(id => id !== member.id);
    u.bandId = null;

    if (band.members.length === 0) {
        delete g.bands[band.id];
        saveDB();
        return { message: `👋 Bạn đã rời đi và giải tán Ban Nhạc **${bandName}** vì không còn thành viên nào.` };
    }

    if (band.leaderId === member.id) {
        band.leaderId = band.members[0];
    }
    saveDB();
    return { message: `👋 Bạn đã rời khỏi Ban Nhạc **${bandName}**!` };
}

function buildBandEmbed(guildId, member) {
    const g = ensureGuild(guildId);
    const u = getUser(guildId, member.id, member.user.username);

    if (!u.bandId || !g.bands[u.bandId]) {
        const allBands = Object.values(g.bands);
        const listText = allBands.length
            ? allBands.slice(0, 10).map((b, i) => {
                const bonus = getBandBonus(guildId, b.id);
                const count = Array.isArray(b.members) ? b.members.length : 0;
                return `${i + 1}. **${b.name}** — Lv.${bonus.bandLevel} (${count}/15 TV)`;
            }).join('\n')
            : '_Chưa có Ban Nhạc nào được thành lập trong máy chủ._';

        return new EmbedBuilder()
            .setColor('#3498DB')
            .setTitle('🎸 HỆ THỐNG BAN NHẠC (GUILD)')
            .setDescription(
                `Bạn chưa gia nhập Ban Nhạc nào.\n` +
                `• Lập bang mới (2,000 🪙): \`/bang hanh_dong:Tạo\` hoặc \`!bang tao <tên>\`\n` +
                `• Gia nhập bang: \`/bang hanh_dong:Vào\` hoặc \`!bang vao <tên>\`\n\n` +
                `**Danh sách Ban Nhạc hiện có:**\n${listText}`
            );
    }

    const band = g.bands[u.bandId];
    const bonus = getBandBonus(guildId, band.id);
    const members = Array.isArray(band.members) ? band.members : [];
    const memberMentions = members.map(id => (id === band.leaderId ? `👑 <@${id}>` : `• <@${id}>`)).join('\n');

    return new EmbedBuilder()
        .setColor('#9B59B6')
        .setTitle(`🎸 BAN NHẠC: ${band.name.toUpperCase()} (LV.${bonus.bandLevel})`)
        .setDescription(
            `• **Tổng cộng hưởng:** \`${bonus.totalMinutes} phút\`\n` +
            `• **Buff toàn bang:** Tài nguyên **+${Math.round(bonus.resourceBonus * 100)}%** | Công kích **+${Math.round(bonus.atkBonus * 100)}%**\n\n` +
            `**Thành viên (${members.length}/15):**\n${memberMentions || '_Trống_'}`
        )
        .setFooter({ text: 'Dùng /bang hoặc !bang conghien <số vàng> để tăng cấp Ban Nhạc!' });
}

function buildBandButtons(guildId, member) {
    const g = ensureGuild(guildId);
    const u = getUser(guildId, member.id, member.user.username);
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`band_top:${member.id}`).setLabel('🏆 BXH Ban Nhạc').setStyle(ButtonStyle.Primary)
    );
    if (u.bandId && g.bands[u.bandId]) {
        row.addComponents(
            new ButtonBuilder().setCustomId(`band_leave:${member.id}`).setLabel('🚪 Rời Ban Nhạc').setStyle(ButtonStyle.Danger)
        );
    }
    return [row];
}

function buildBandLeaderboardEmbed(guild) {
    const g = ensureGuild(guild.id);
    const ranked = Object.values(g.bands)
        .map(b => ({ band: b, bonus: getBandBonus(guild.id, b.id) }))
        .sort((a, b) => b.bonus.totalMinutes - a.bonus.totalMinutes)
        .slice(0, 10);

    const lines = ranked.map((item, idx) => {
        const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `**#${idx + 1}**`;
        const count = Array.isArray(item.band.members) ? item.band.members.length : 0;
        return `${medal} **${item.band.name}** — **Lv.${item.bonus.bandLevel}** (\`${item.bonus.totalMinutes}p\` | ${count} TV)`;
    });

    return new EmbedBuilder()
        .setColor('#F1C40F')
        .setTitle('🏆 BẢNG XẾP HẠNG BAN NHẠC')
        .setDescription(lines.length ? lines.join('\n') : '_Chưa có Ban Nhạc nào trong máy chủ._');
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