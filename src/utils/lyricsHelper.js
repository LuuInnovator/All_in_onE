const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getUser, saveDB } = require('../database');

function clipTitle(str, max = 65) {
    const s = String(str || 'Không rõ tên bài hát');
    return s.length > max ? `${s.slice(0, max - 3)}...` : s;
}

async function fetchLyricsEmbed(query) {
    const cleanQuery = (query || '').trim();
    if (!cleanQuery) {
        return new EmbedBuilder()
            .setColor('#E74C3C')
            .setDescription('⚠️ Hãy nhập tên bài hát hoặc phát nhạc trước khi tìm lời!');
    }

    try {
        const url = `https://lrclib.net/api/search?q=${encodeURIComponent(cleanQuery)}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const match = Array.isArray(data) ? data.find(item => item.plainLyrics || item.syncedLyrics) : null;

        if (!match) {
            return new EmbedBuilder()
                .setColor('#E67E22')
                .setDescription(`🔍 Không tìm thấy lời bài hát cho từ khóa: **${cleanQuery}**`);
        }

        const rawLyrics = match.plainLyrics || (match.syncedLyrics || '').replace(/\[\d{2}:\d{2}(?:\.\d+)?\]/g, '').trim();
        const clipped = rawLyrics.length > 3800 ? `${rawLyrics.slice(0, 3800)}\n... *(Đã rút gọn)*` : rawLyrics;

        return new EmbedBuilder()
            .setColor('#9B59B6')
            .setTitle(`🎤 LỜI BÀI HÁT: ${clipTitle(match.trackName || cleanQuery, 180)}`)
            .setAuthor({ name: match.artistName || 'Nghệ sĩ' })
            .setDescription(clipped || '_Không có nội dung lời._');
    } catch (_) {
        return new EmbedBuilder()
            .setColor('#E74C3C')
            .setDescription('❌ Dịch vụ lời bài hát tạm thời không phản hồi, vui lòng thử lại sau!');
    }
}

function buildQueueEmbed(queue) {
    const songs = Array.isArray(queue?.songs) ? queue.songs : [];
    const current = songs[0];
    const upcoming = songs.slice(1, 11);

    const listText = upcoming.length
        ? upcoming.map((s, idx) => `**${idx + 1}.** [${clipTitle(s.title)}](${s.url}) (\`${s.duration}\`)`).join('\n')
        : '_Không có bài hát nào đang chờ phía sau._';

    return new EmbedBuilder()
        .setColor('#00E5FF')
        .setTitle(`📜 DANH SÁCH CHỜ (${songs.length} BÀI)`)
        .setDescription(
            `**▶️ Đang phát:** ${current ? `[${clipTitle(current.title)}](${current.url}) (\`${current.duration}\`)` : 'Trống'}\n` +
            `**🔁 Chế độ lặp:** \`${(queue?.loop || 'off').toUpperCase()}\` | **📻 Autoplay:** \`${queue?.autoplay ? 'BẬT' : 'TẮT'}\`\n\n` +
            `**Tiếp theo:**\n${listText}`
        );
}

function buildPlaylistPayload(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const list = Array.isArray(u.playlist) ? u.playlist : [];

    const lines = list.length
        ? list.map((s, i) => `**${i + 1}.** [${clipTitle(s.title, 58)}](${s.url}) (\`${s.duration || 'N/A'}\`)`).join('\n')
        : '_Playlist của bạn đang trống. Hãy bấm nút **❤️ Lưu** trên trình phát nhạc để thêm bài!_';

    const embed = new EmbedBuilder()
        .setColor('#E91E63')
        .setTitle(`❤️ PLAYLIST CÁ NHÂN CỦA ${member.user.username.toUpperCase()} (${list.length}/20)`)
        .setDescription(lines);

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`pl_play_all:${member.id}`)
            .setLabel('▶️ Phát Tất Cả')
            .setStyle(ButtonStyle.Success)
            .setDisabled(list.length === 0),
        new ButtonBuilder()
            .setCustomId(`pl_clear:${member.id}`)
            .setLabel('🗑️ Xóa Hết')
            .setStyle(ButtonStyle.Danger)
            .setDisabled(list.length === 0)
    );

    return { embeds: [embed], components: [row] };
}

function playTaiXiu(guildId, member, choice, bet) {
    const pick = (choice || '').toLowerCase();
    if (pick !== 'tai' && pick !== 'xiu') {
        return { content: '⚠️ Hãy chọn cửa **tai** (Tài) hoặc **xiu** (Xỉu)!' };
    }
    if (isNaN(bet) || bet < 10) {
        return { content: '❌ Mức cược Tài Xỉu tối thiểu là **10 🪙**!' };
    }
    const u = getUser(guildId, member.id, member.user.username);
    if (u.gold < bet) {
        return { content: `❌ Bạn chỉ có **${u.gold.toLocaleString()} 🪙**, không đủ để đặt cược!` };
    }

    const d1 = Math.floor(Math.random() * 6) + 1;
    const d2 = Math.floor(Math.random() * 6) + 1;
    const d3 = Math.floor(Math.random() * 6) + 1;
    const sum = d1 + d2 + d3;
    const result = sum >= 11 ? 'tai' : 'xiu';
    const win = pick === result;

    if (win) u.gold += bet;
    else u.gold = Math.max(0, u.gold - bet);
    saveDB();

    const embed = new EmbedBuilder()
        .setColor(win ? '#2ECC71' : '#E74C3C')
        .setTitle('🎲 KẾT QUẢ TÀI XỈU')
        .setDescription(
            `Xúc xắc: **${d1} - ${d2} - ${d3}** (Tổng: **${sum}** — **${result === 'tai' ? 'TÀI' : 'XỈU'}**)\n` +
            (win
                ? `🎉 Chúc mừng <@${member.id}> thắng **+${bet.toLocaleString()} 🪙**! (Số dư: **${u.gold.toLocaleString()} 🪙**)`
                : `💸 Rất tiếc <@${member.id}> thua **-${bet.toLocaleString()} 🪙**! (Số dư: **${u.gold.toLocaleString()} 🪙**)`)
        );
    return { embeds: [embed] };
}

function playBauCua(guildId, member, pick, bet) {
    const valid = {
        bau: '🍐 Bầu',
        cua: '🦀 Cua',
        tom: '🦐 Tôm',
        ca: '🐟 Cá',
        ga: '🐓 Gà',
        nai: '🦌 Nai'
    };
    const key = (pick || '').toLowerCase();
    if (!valid[key]) {
        return { content: '⚠️ Linh vật hợp lệ: `bau`, `cua`, `tom`, `ca`, `ga`, `nai`!' };
    }
    if (isNaN(bet) || bet < 10) {
        return { content: '❌ Mức cược Bầu Cua tối thiểu là **10 🪙**!' };
    }
    const u = getUser(guildId, member.id, member.user.username);
    if (u.gold < bet) {
        return { content: `❌ Bạn chỉ có **${u.gold.toLocaleString()} 🪙**, không đủ để đặt cược!` };
    }

    const keys = Object.keys(valid);
    const rolls = [
        keys[Math.floor(Math.random() * keys.length)],
        keys[Math.floor(Math.random() * keys.length)],
        keys[Math.floor(Math.random() * keys.length)]
    ];
    const matches = rolls.filter(r => r === key).length;

    if (matches > 0) {
        u.gold += bet * matches;
    } else {
        u.gold = Math.max(0, u.gold - bet);
    }
    saveDB();

    const embed = new EmbedBuilder()
        .setColor(matches > 0 ? '#2ECC71' : '#E74C3C')
        .setTitle('🦀 KẾT QUẢ BẦU CUA')
        .setDescription(
            `Kết quả mở bát: **${rolls.map(r => valid[r]).join(' | ')}**\n` +
            `Bạn đặt: **${valid[key]}** (**${bet.toLocaleString()} 🪙**)\n\n` +
            (matches > 0
                ? `🎉 Trúng **${matches} nháy**, nhận **+${(bet * matches).toLocaleString()} 🪙**! (Số dư: **${u.gold.toLocaleString()} 🪙**)`
                : `💸 Trật rồi! Mất **-${bet.toLocaleString()} 🪙** (Số dư: **${u.gold.toLocaleString()} 🪙**)`)
        );
    return { embeds: [embed] };
}

function buildHelpEmbed() {
    return new EmbedBuilder()
        .setColor('#00E5FF')
        .setTitle('📖 HƯỚNG DẪN BOT NHẠC & RPG v6.0')
        .setDescription('Hỗ trợ đầy đủ cả **Slash Command (`/`)** và **Prefix (`!`)**:')
        .addFields(
            {
                name: '🎶 Trình Phát Nhạc',
                value: '`/play` (`!p`) • `/skip` • `/stop` • `/queue` (`!q`) • `/nowplaying` (`!np`) • `/seek` • `/volume` (`!vol`) • `/loop` • `/filter` • `/shuffle` • `/autoplay` • `/lyrics` • `/playlist` (`!pl`)'
            },
            {
                name: '⚔️ Nhập Vai & Danh Hiệu',
                value: '`/rpg` (`!rpg`) • `!hunt` • `!mine` • `!fish` • `!heal` • `!daily` • `!upgrade wp/ar` • `!gacha` • `/tui` • `/nhiemvu` • `/thanhtuu` • `/danhhieu` • `/nhacdao`'
            },
            {
                name: '🎸 Ban Nhạc & Đấu Trường',
                value: '`/bang` (`!bang tao/vao/conghien/kick/roi`) • `/boss` • `/dautruong` • `/pvp` • `/chuyenvang` • `/top`'
            },
            {
                name: '🎲 Giải Trí & Tiện Ích',
                value: '`/taixiu` (`!tx`) • `/baucua` (`!bc`) • `/nhacnho` • `/duyetserver` • `/give`'
            }
        );
}

module.exports = {
    fetchLyricsEmbed,
    buildQueueEmbed,
    buildPlaylistPayload,
    playTaiXiu,
    playBauCua,
    buildHelpEmbed
};