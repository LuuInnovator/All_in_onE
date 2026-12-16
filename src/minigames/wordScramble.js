const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { rewardPlayer } = require('./dbBridge');

const activeWords = new Map();

const WORD_BANK = [
    { hint: 'Ca sĩ nổi tiếng với bản hit “Lạc Trôi”', options: ['SƠN TÙNG M-TP', 'SOOBIN HOÀNG SƠN', 'NOO PHƯỚC THỊNH', 'TRÚC NHÂN'], answer: 0 },
    { hint: 'Chế độ tăng tốc độ & cao độ bài hát', options: ['NIGHTCORE', 'BASSBOOST', 'SLOWED', 'VOCAL CLEAR'], answer: 0 },
    { hint: 'Bản hit tỷ view của Tăng Duy Tân', options: ['CẮT ĐÔI NỖI SẦU', 'BÊN TRÊN TẦNG LẦU', 'NGÂY THƠ', 'DẠ VŨ'], answer: 0 },
    { hint: 'Nền tảng phát nhạc trực tuyến biểu tượng đám mây cam', options: ['SOUNDCLOUD', 'SPOTIFY', 'APPLE MUSIC', 'BANDCAMP'], answer: 0 },
    { hint: 'Hiệu ứng âm thanh xoay vòng quanh tai nghe', options: ['8D AUDIO', 'SUPER BASS', 'LO-FI CHILL', 'MONO'], answer: 0 },
    { hint: 'Tăng cấp cảnh giới khi nghe nhạc trong bot', options: ['NHẠC ĐẠO', 'KIẾM ĐẠO', 'ĐAN ĐẠO', 'MA ĐẠO'], answer: 0 },
    { hint: 'Bản hit của Hoàng Thùy Linh gây sốt khắp châu Á', options: ['SEE TÌNH', 'ĐỂ MỊ NÓI CHO MÀ NGHE', 'KẺ CẮP GẶP BÀ GIÀ', 'BO XÌ BO'], answer: 0 },
    { hint: 'Bộ bài 5 lá tổng điểm không quá 21 trong Xì Dách', options: ['NGŨ LINH', 'XÌ BÀNG', 'XÌ DÁCH', 'QUẮC BÀI'], answer: 0 },
    { hint: 'Ca khúc nổi tiếng của Phan Mạnh Quỳnh về tuổi học trò', options: ['CÓ CHÀNG TRAI VIẾT LÊN CÂY', 'VỢ NGƯỜI TA', 'TỪ ĐÓ', 'NHẠT'], answer: 0 },
    { hint: 'Bản nhạc của Đen Vâu kết hợp cùng JustaTee dịp Tết', options: ['ĐI VỀ NHÀ', 'MANG TIỀN VỀ CHO MẸ', 'LỐI NHỎ', 'BÀI NÀY CHILL PHẾT'], answer: 0 },
    { hint: 'Dòng nhạc nhẹ nhàng, thư giãn thường nghe khi học bài', options: ['LO-FI CHILL', 'VINAHOUSE', 'HARDSTYLE', 'HEAVY METAL'], answer: 0 },
    { hint: 'Tính năng tự nối bài hát liên quan khi hết hàng đợi', options: ['AUTOPLAY', 'SHUFFLE', 'LOOP QUEUE', 'SEEK'], answer: 0 },
    { hint: 'Hiệu ứng làm chậm tốc độ và trầm ấm giai điệu', options: ['VAPORWAVE', 'NIGHTCORE', 'BASSBOOST', 'VOCAL'], answer: 0 },
    { hint: 'Hai lá Át đầu tiên trong Xì Dách gọi là gì?', options: ['XÌ BÀNG', 'XÌ DÁCH', 'NGŨ LINH', 'BÙ ĐIỂM'], answer: 0 },
    { hint: 'Tổ chức bang hội của các nhạc công trong bot', options: ['BAN NHẠC', 'TÔNG MÔN', 'GIA TỘC', 'LIÊN MINH'], answer: 0 },
    { hint: 'Bản hit gắn liền với tên tuổi Hà Anh Tuấn vào tháng 4', options: ['THÁNG TƯ LÀ LỜI NÓI DỐI CỦA EM', 'XUÂN THÌ', 'TÁI BÚT ANH YÊU EM', 'CẢ MỘT TRỜI THƯƠNG NHỚ'], answer: 0 },
    { hint: 'Ca khúc “Nàng Thơ” do nam ca sĩ nào thể hiện?', options: ['HOÀNG DŨNG', 'ANH TÚ', 'TRUNG QUÂN', 'BÙI ANH TUẤN'], answer: 0 },
    { hint: 'Dòng nhạc điện tử sôi động đặc trưng của Việt Nam', options: ['VINAHOUSE', 'ACOUSTIC', 'JAZZ', 'CLASSICAL'], answer: 0 },
    { hint: 'Bản hit debut đình đám của MONO năm 2022', options: ['WAITING FOR YOU', 'EM LÀ', 'CHĂM HOA', 'ĐI TÌM TÌNH YÊU'], answer: 0 },
    { hint: 'Con quái vật khổng lồ cả server cùng hợp sức đánh bại', options: ['WORLD BOSS', 'TIỂU YÊU', 'HỘ VỆ', 'LINH THÚ'], answer: 0 },
    { hint: '3 viên xúc xắc ra cùng một mặt trong Tài Xỉu gọi là gì?', options: ['TAM HOA', 'TỨ QUÝ', 'ĐÔI THÔNG', 'SẢNH RỒNG'], answer: 0 },
    { hint: 'Chế độ giữ bot đứng yên trong kênh thoại không thoát', options: ['TREO 24/7', 'AUTOPLAY', 'SHUFFLE', 'SLEEP TIMER'], answer: 0 },
    { hint: 'Bản hit “Bùa Yêu” của nữ ca sĩ nào?', options: ['BÍCH PHƯƠNG', 'MỸ TÂM', 'TÓC TIÊN', 'HƯƠNG TRÀM'], answer: 0 },
    { hint: 'Bộ lọc tăng cường dải âm trầm cực mạnh', options: ['SUPER BASS', 'VOCAL CLEAR', 'LO-FI', 'SLOWED'], answer: 0 }
];

function scrambleText(text) {
    const chars = text.replace(/\s+/g, '').split('');
    for (let i = chars.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join(' • ');
}

function prepareWordScrambleGame(channelId) {
    if (activeWords.has(channelId)) {
        return { error: '⏳ Kênh này đang có câu đố Giải Mã Từ Khóa chưa kết thúc!' };
    }

    const item = WORD_BANK[Math.floor(Math.random() * WORD_BANK.length)];
    const correctText = item.options[item.answer];
    const scrambled = scrambleText(correctText);

    const indexed = item.options.map((text, idx) => ({ text, isCorrect: idx === item.answer }));
    for (let i = indexed.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [indexed[i], indexed[j]] = [indexed[j], indexed[i]];
    }
    const correctIdx = indexed.findIndex(x => x.isCorrect);
    const labels = ['🇦', '🇧', '🇨', '🇩'];

    const embed = new EmbedBuilder()
        .setColor('#00BFA5')
        .setTitle('🔤 MINI-GAME: GIẢI MÃ TỪ KHÓA (20 GIÂY)')
        .setDescription(
            `💡 **Gợi ý:** ${item.hint}\n\n` +
            `🧩 **Các chữ cái bị đảo:**\n> **\`${scrambled}\`**\n\n` +
            `⚡ *Chọn đáp án đúng nhanh nhất để nhận thưởng!*`
        );

    const row = new ActionRowBuilder().addComponents(
        indexed.map((opt, idx) =>
            new ButtonBuilder()
                .setCustomId(`mg_word_${idx}`)
                .setLabel(`${labels[idx]} ${opt.text}`)
                .setStyle(ButtonStyle.Primary)
        )
    );

    const payload = { embeds: [embed], components: [row] };

    const commit = editFn => {
        if (activeWords.has(channelId)) return;
        const session = {
            correctText,
            correctIdx,
            startedAt: Date.now(),
            answeredUsers: new Set(),
            timer: setTimeout(async () => {
                const s = activeWords.get(channelId);
                if (!s) return;
                activeWords.delete(channelId);
                try {
                    const timeoutEmbed = EmbedBuilder.from(embed)
                        .setColor('#757575')
                        .setDescription(`⏰ **Hết giờ!** Từ khóa đúng là: **${correctText}**`);
                    await editFn({ embeds: [timeoutEmbed], components: [] });
                } catch (_) {}
            }, 20000)
        };
        activeWords.set(channelId, session);
    };

    return { payload, commit };
}

async function handleWordScrambleButton(interaction) {
    const id = interaction.customId || '';
    if (!id.startsWith('mg_word_')) return false;

    const session = activeWords.get(interaction.channelId);
    if (!session) {
        await interaction.reply({ content: '⌛ Câu đố này đã kết thúc rồi!', ephemeral: true }).catch(() => {});
        return true;
    }

    const picked = Number(id.replace('mg_word_', ''));
    if (session.answeredUsers.has(interaction.user.id)) {
        await interaction.reply({ content: '⚠️ Bạn đã chọn đáp án cho câu này rồi!', ephemeral: true }).catch(() => {});
        return true;
    }

    if (picked !== session.correctIdx) {
        session.answeredUsers.add(interaction.user.id);
        await interaction.reply({
            content: `❌ Chưa chính xác <@${interaction.user.id}>! Nhường lượt cho người khác nhé!`,
            ephemeral: true
        }).catch(() => {});
        return true;
    }

    clearTimeout(session.timer);
    activeWords.delete(interaction.channelId);

    const elapsedSec = Math.max(1, Math.round((Date.now() - session.startedAt) / 1000));
    const goldReward = 140 + Math.max(0, (20 - elapsedSec) * 7);
    const expReward = 30;

    const { user } = rewardPlayer(
        interaction.guildId,
        interaction.user.id,
        interaction.user.username,
        { gold: goldReward, exp: expReward }
    );

    const winEmbed = new EmbedBuilder()
        .setColor('#00E676')
        .setTitle('🎉 GIẢI MÃ THÀNH CÔNG!')
        .setDescription(
            `🏆 <@${interaction.user.id}> đã giải mã đúng từ khóa **${session.correctText}** sau **${elapsedSec} giây**!\n` +
            `• Phần thưởng: **+${goldReward.toLocaleString()} Vàng** & **+${expReward} EXP**\n` +
            `• Số dư hiện tại: **${user.gold.toLocaleString()} Vàng**`
        );

    const againRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('mg_hub_word')
            .setLabel('🔤 Câu tiếp theo')
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId('mg_hub_home_200')
            .setLabel('🕹️ Menu Mini-Game')
            .setStyle(ButtonStyle.Secondary)
    );

    await interaction.update({ embeds: [winEmbed], components: [againRow] }).catch(() => {});
    return true;
}

module.exports = {
    prepareWordScrambleGame,
    handleWordScrambleButton
};