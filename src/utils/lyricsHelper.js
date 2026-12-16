const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getUser, saveDB } = require('../database');

const BAUCUA_ITEMS = {
    bau: { name: 'Bầu', icon: '🍐' },
    cua: { name: 'Cua', icon: '🦀' },
    tom: { name: 'Tôm', icon: '🦐' },
    ca: { name: 'Cá', icon: '🐟' },
    ga: { name: 'Gà', icon: '🐓' },
    nai: { name: 'Nai', icon: '🦌' }
};

async function fetchLyricsEmbed(rawQuery) {
    const cleaned = rawQuery
        .replace(/\(official.*?\)|\[official.*?\]|\(lyrics.*?\)|\[lyrics.*?\]|\(mv.*?\)|\[mv.*?\]|\|.*/gi, '')
        .trim();

    if (!cleaned) {
        return new EmbedBuilder()
            .setColor('#E74C3C')
            .setDescription('⚠️ Hãy nhập tên bài hát hoặc bật một bài nhạc trước khi tìm lời!');
    }

    try {
        const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(cleaned)}`);
        if (!res.ok) throw new Error('API lỗi');
        const list = await res.json();
        const item = Array.isArray(list) ? list.find(x => x.plainLyrics) : null;

        if (!item) {
            return new EmbedBuilder()
                .setColor('#E67E22')
                .setDescription(`🔍 Không tìm thấy lời bài hát cho từ khóa: **${cleaned}**`);
        }

        const lyricsText = item.plainLyrics.length > 3800
            ? `${item.plainLyrics.slice(0, 3800)}...\n*(Đã rút gọn do vượt quá giới hạn hiển thị Discord)*`
            : item.plainLyrics;

        return new EmbedBuilder()
            .setColor('#00E5FF')
            .setTitle(`🎤 ${item.trackName} — ${item.artistName}`)
            .setDescription(lyricsText)
            .setFooter({ text: 'Nguồn lời bài hát: LRCLIB' });
    } catch (_) {
        return new EmbedBuilder()
            .setColor('#E74C3C')
            .setDescription('❌ Lỗi kết nối máy chủ lời bài hát, vui lòng thử lại sau!');
    }
}

function buildQueueEmbed(queue) {
    const list = queue.songs
        .slice(0, 12)
        .map((s, i) => `${i === 0 ? '▶️ **Đang phát:**' : `\`#${i}\``} [${s.title}](${s.url}) (\`${s.duration}\`)`)
        .join('\n');

    return new EmbedBuilder()
        .setColor('#00E5FF')
        .setTitle(`📜 Danh sách chờ (${queue.songs.length} bài)`)
        .setDescription(list || 'Trống');
}

function buildPlaylistPayload(guildId, member) {
    const u = getUser(guildId, member.id, member.user.username);
    const listText = u.playlist.length
        ? u.playlist.map((s, i) => `**#${i + 1}** [${s.title}](${s.url}) (\`${s.duration}\`)`).join('\n')
        : '_Playlist của bạn đang trống! Bấm nút **❤️ Lưu** trên trình phát nhạc để thêm bài._';

    const embed = new EmbedBuilder()
        .setColor('#E91E63')
        .setTitle(`💿 PLAYLIST CÁ NHÂN • ${member.user.username.toUpperCase()} (${u.playlist.length}/20)`)
        .setDescription(listText);

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`pl_play_all:${member.id}`)
            .setLabel('▶️ Phát Toàn Bộ Playlist')
            .setStyle(ButtonStyle.Success)
            .setDisabled(u.playlist.length === 0),
        new ButtonBuilder()
            .setCustomId(`pl_clear:${member.id}`)
            .setLabel('🗑️ Xóa Sạch Playlist')
            .setStyle(ButtonStyle.Danger)
            .setDisabled(u.playlist.length === 0)
    );

    return { embeds: [embed], components: [row] };
}

function playTaiXiu(guildId, member, choice, bet) {
    const u = getUser(guildId, member.id, member.user.username);
    if (isNaN(bet) || bet < 10) return { content: '❌ Số vàng cược tối thiểu là **10 🪙**!' };
    if (u.gold < bet) return { content: `❌ Bạn không đủ vàng! Hiện có: **${u.gold.toLocaleString()} 🪙**.` };

    const d1 = Math.floor(Math.random() * 6) + 1;
    const d2 = Math.floor(Math.random() * 6) + 1;
    const d3 = Math.floor(Math.random() * 6) + 1;
    const total = d1 + d2 + d3;
    const result = total >= 11 ? 'tai' : 'xiu';
    const resultText = result === 'tai' ? 'TÀI' : 'XỈU';
    const won = choice === result;

    if (won) u.gold += bet;
    else u.gold -= bet;
    saveDB();

    return {
        embeds: [
            new EmbedBuilder()
                .setColor(won ? '#2ECC71' : '#E74C3C')
                .setTitle(`🎲 TÀI XỈU • KẾT QUẢ: ${resultText} (${total} ĐIỂM)`)
                .setDescription(
                    `Xúc xắc: **[ ${d1} ] - [ ${d2} ] - [ ${d3} ]**\n` +
                    `Bạn chọn: **${choice === 'tai' ? 'TÀI' : 'XỈU'}** | Cược: **${bet.toLocaleString()} 🪙**\n\n` +
                    (won
                        ? `🎉 **THẮNG LỚN!** Nhận **+${bet.toLocaleString()} 🪙** (Tổng: **${u.gold.toLocaleString()} 🪙**)`
                        : `💸 **THUA CUỘC!** Mất **-${bet.toLocaleString()} 🪙** (Còn: **${u.gold.toLocaleString()} 🪙**)`)
                )
        ]
    };
}

function playBauCua(guildId, member, pick, bet) {
    if (!BAUCUA_ITEMS[pick]) {
        return { content: '⚠️ Chọn 1 trong 6 linh vật: `bau`, `cua`, `tom`, `ca`, `ga`, `nai`!' };
    }
    const u = getUser(guildId, member.id, member.user.username);
    if (isNaN(bet) || bet < 10) return { content: '❌ Số vàng cược tối thiểu là **10 🪙**!' };
    if (u.gold < bet) return { content: `❌ Không đủ vàng! Hiện có: **${u.gold.toLocaleString()} 🪙**.` };

    const keys = Object.keys(BAUCUA_ITEMS);
    const rolled = [
        keys[Math.floor(Math.random() * 6)],
        keys[Math.floor(Math.random() * 6)],
        keys[Math.floor(Math.random() * 6)]
    ];

    const matches = rolled.filter(k => k === pick).length;
    const rolledDisplay = rolled.map(k => `${BAUCUA_ITEMS[k].icon} ${BAUCUA_ITEMS[k].name}`).join('  |  ');

    let summary = '';
    if (matches > 0) {
        const winAmount = bet * matches;
        u.gold += winAmount;
        summary = `🎉 **TRÚNG ${matches} NHÁY!** Bạn thắng **+${winAmount.toLocaleString()} 🪙** (Tổng: **${u.gold.toLocaleString()} 🪙**)`;
    } else {
        u.gold -= bet;
        summary = `💸 **TRẬT LẤT!** Bạn mất **-${bet.toLocaleString()} 🪙** (Còn: **${u.gold.toLocaleString()} 🪙**)`;
    }
    saveDB();

    return {
        embeds: [
            new EmbedBuilder()
                .setColor(matches > 0 ? '#2ECC71' : '#E74C3C')
                .setTitle('🦀 SÒNG BẦU CUA TÔM CÁ')
                .setDescription(
                    `**Kết quả lắc bát:**\n${rolledDisplay}\n\n` +
                    `Bạn đặt: **${BAUCUA_ITEMS[pick].icon} ${BAUCUA_ITEMS[pick].name}** (**${bet.toLocaleString()} 🪙**)\n\n${summary}`
                )
        ]
    };
}

function buildHelpEmbed() {
    return new EmbedBuilder()
        .setColor('#5865F2')
        .setTitle('✨ HƯỚNG DẪN BOT ÂM NHẠC & TU LUYỆN ÂM LUẬT v4.7')
        .setDescription('Hỗ trợ đầy đủ **Slash Command (`/`)** và **Lệnh nhanh (`!`)** trên các máy chủ được cấp phép!')
        .addFields(
            {
                name: '🎶 Âm Nhạc Pro & Lời Bài Hát',
                value:
                    '• `/play <tên/link/playlist>` (`!p`): Phát nhạc/Playlist YouTube, chỉnh EQ (**Bassboost / Nightcore / Slowed / 8D**) ngay tại giây đang nghe.\n' +
                    '• `/seek <giây>` (`!seek 1:30`): Tua nhanh đến mốc thời gian mong muốn.\n' +
                    '• `/lyrics [tên_bài]` (`!lyrics`) | `/nowplaying` (`!np`) | `/volume <10-200>` (`!vol`) | `/loop` (`!loop`).\n' +
                    '• `/skip` (`!skip`) | `/stop` (`!stop`) | `/queue` (`!q`) | `/xoa <số>` (`!xoa`) | `/playlist` (`!pl`).'
            },
            {
                name: '⚔️ Tu Luyện Âm Luật, Thành Tựu & Ban Nhạc',
                value:
                    '• `/rpg` (`!rpg`): Săn quái, Đào mỏ, Câu cá, Rèn Nhạc Khí/Giáp, Cửa hàng.\n' +
                    '• `/nhiemvu` (`!nv`) | `/thanhtuu` (`!tt`) | `/tui` (`!tui`).\n' +
                    '• `/bang` (`!bang`): Tạo, gia nhập, cống hiến vàng (`!bang conghien <vàng>`), kick thành viên (`!bang kick @user`).\n' +
                    '• `/boss` (`!boss`): Triệu hồi Boss Thế Giới (HP tự cân chỉnh theo server).'
            },
            {
                name: '🏟️ Đấu Trường PvP, Chuyển Vàng & Mini-Game',
                value:
                    '• `/dautruong @user <vàng>` (`!dt @user <vàng>`): Gửi thư khiêu chiến RPG 1v1.\n' +
                    '• `/chuyenvang @user <vàng>` (`!chuyenvang`): Chuyển vàng cho người chơi khác.\n' +
                    '• `/taixiu` (`!tx`) | `/baucua` (`!bc`) | `/pvp` (`!pvp` Oẳn Tù Tì) | `/top` (`!top`).'
            }
        );
}

module.exports = {
    BAUCUA_ITEMS,
    fetchLyricsEmbed,
    buildQueueEmbed,
    buildPlaylistPayload,
    playTaiXiu,
    playBauCua,
    buildHelpEmbed
};