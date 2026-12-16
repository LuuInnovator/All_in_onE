const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { rewardPlayer } = require('./dbBridge');

const activeQuizzes = new Map();

const SONG_QUESTIONS = [
    { lyric: '“Chúng ta của hiện tại, em dành cả thanh xuân cho anh…”', options: ['Sơn Tùng M-TP', 'Jack', 'Noo Phước Thịnh', 'Đức Phúc'], answer: 0 },
    { lyric: '“Em của ngày hôm qua, ú òa…”', options: ['Soobin Hoàng Sơn', 'Sơn Tùng M-TP', 'Erik', 'Min'], answer: 1 },
    { lyric: '“Bạc phận là do trời định, nhưng duyên do ta…”', options: ['Jack & K-ICM', 'Phan Mạnh Quỳnh', 'Quân A.P', 'Mr. Siro'], answer: 0 },
    { lyric: '“Có chàng trai viết lên cây, lời yêu thương cô gái ấy…”', options: ['Hà Anh Tuấn', 'Bùi Anh Tuấn', 'Phan Mạnh Quỳnh', 'Vũ.'], answer: 2 },
    { lyric: '“Lạ lùng em tới, hãy tới bên anh trong chiều đông…”', options: ['Vũ.', 'Ngọt', 'Chillies', 'Cá Hồi Hoang'], answer: 0 },
    { lyric: '“Nàng thơ — Em, ngày xưa khác rồi…”', options: ['Hoàng Dũng', 'Anh Tú', 'Trịnh Thăng Bình', 'Trung Quân'], answer: 0 },
    { lyric: '“See Tình — Tình tình tình tang tang tính…”', options: ['Bích Phương', 'Hoàng Thùy Linh', 'AMEE', 'Hòa Minzy'], answer: 1 },
    { lyric: '“Bùa Yêu — Yêu hay không yêu nói một lời…”', options: ['Mỹ Tâm', 'Tóc Tiên', 'Bích Phương', 'Đông Nhi'], answer: 2 },
    { lyric: '“Hơn Cả Yêu — Cao hơn cả núi, dài hơn cả sông…”', options: ['Đức Phúc', 'Erik', 'Lou Hoàng', 'Chi Dân'], answer: 0 },
    { lyric: '“Sau Tất Cả — Sau tất cả mình lại trở về với nhau…”', options: ['Min', 'Erik', 'Khắc Việt', 'Issac'], answer: 1 },
    { lyric: '“Tháng Tư Là Lời Nói Dối Của Em…”', options: ['Bằng Kiều', 'Tuấn Hưng', 'Hà Anh Tuấn', 'Lê Hiếu'], answer: 2 },
    { lyric: '“Ghé Qua — Nhâm nhi chút cà phê sáng…”', options: ['Dick x Tofu x PC', 'Đen Vâu', 'Binz', 'Karik'], answer: 0 },
    { lyric: '“Mang Tiền Về Cho Mẹ, đừng mang ưu phiền về cho mẹ…”', options: ['Suboi', 'Đen Vâu', 'B Ray', 'Rhymastic'], answer: 1 },
    { lyric: '“Bigcityboi — Trói em bằng cà vạt…”', options: ['JustaTee', 'Touliver', 'Binz', 'Andree'], answer: 2 },
    { lyric: '“Cắt Đôi Nỗi Sầu — Anh buông tay cắt đôi nỗi sầu…”', options: ['Tăng Duy Tân', 'Mono', 'HIEUTHUHAI', 'Wren Evans'], answer: 0 },
    { lyric: '“Waiting For You — Chiều hoàng hôn buông đang dần phai…”', options: ['Sơn Tùng M-TP', 'MONO', 'Kay Trần', 'Obito'], answer: 1 },
    { lyric: '“Ngủ Một Mình — Tình yêu là những ánh sáng lấp lánh…”', options: ['HIEUTHUHAI', 'Rhyder', 'tlinh', 'Low G'], answer: 0 },
    { lyric: '“Ex’s Hate Me — Em không phải người duy nhất…”', options: ['B Ray x Masew x AMEE', 'Đạt G x DuUyen', 'Osad', 'K-ICM'], answer: 0 },
    { lyric: '“Đom Đóm — Gió nâng cánh hoa bay trên trời…”', options: ['J97 (Jack)', 'Quân A.P', 'Hoài Lâm', 'Chi Dân'], answer: 0 },
    { lyric: '“Hoa Nở Không Màu — Chỉ là nỗi nhớ mãi đứng sau cuộc tình…”', options: ['Trung Quân Idol', 'Hoài Lâm', 'Vương Anh Tú', 'Bùi Anh Tuấn'], answer: 1 },
    { lyric: '“Bông Hoa Đẹp Nhất — Chẳng phải anh đâu…”', options: ['Quân A.P', 'Anh Quân Idol', 'Trịnh Đình Quang', 'Lê Bảo Bình'], answer: 0 },
    { lyric: '“Buồn Của Anh — Hai tay anh ôm xương rồng rất đau…”', options: ['K-ICM x Đạt G x Masew', 'Jack', 'Mr. Siro', 'Trịnh Thăng Bình'], answer: 0 },
    { lyric: '“Đi Về Nhà — Hạnh phúc đi về nhà, cô đơn đi về nhà…”', options: ['Đen x JustaTee', 'Binz x Soobin', 'Karik x GDucky', 'Rhymastic'], answer: 0 },
    { lyric: '“2 Phút Hơn — Một hai ba bốn ngày có chắc nhớ…”', options: ['Pháo & CM1X', 'tlinh', 'Suboi', 'AMEE'], answer: 0 },
    { lyric: '“Bên Trên Tầng Lầu — Em ơi đừng khóc bóng tối trước mắt sẽ bắt em đi…”', options: ['Tăng Duy Tân', 'Mono', 'Grey D', 'Wren Evans'], answer: 0 },
    { lyric: '“Shape of You — I’m in love with the shape of you…”', options: ['Justin Bieber', 'Ed Sheeran', 'Shawn Mendes', 'Charlie Puth'], answer: 1 },
    { lyric: '“Faded — Where are you now, Atlantis…”', options: ['Marshmello', 'Martin Garrix', 'Alan Walker', 'Avicii'], answer: 2 },
    { lyric: '“Despacito — Sí, sabes que ya llevo un rato mirándote…”', options: ['Luis Fonsi', 'Enrique Iglesias', 'Daddy Yankee', 'Maluma'], answer: 0 },
    { lyric: '“See You Again — It’s been a long day without you, my friend…”', options: ['Wiz Khalifa & Charlie Puth', 'Post Malone', 'Drake', 'Bruno Mars'], answer: 0 }
];

function prepareGuessSongGame(channelId) {
    if (activeQuizzes.has(channelId)) {
        return { error: '⏳ Kênh này đang có câu đố nhạc chưa kết thúc, hãy trả lời câu hiện tại trước!' };
    }

    const q = SONG_QUESTIONS[Math.floor(Math.random() * SONG_QUESTIONS.length)];
    const labels = ['🇦', '🇧', '🇨', '🇩'];

    const embed = new EmbedBuilder()
        .setColor('#FF4081')
        .setTitle('🎵 MINI-GAME: ĐOÁN CA SĨ / TÁC GIẢ (25 GIÂY)')
        .setDescription(
            `Ai là chủ nhân của câu hát / giai điệu sau?\n\n` +
            `> **${q.lyric}**\n\n` +
            `⚡ *Trả lời đúng càng nhanh, thưởng Vàng & EXP càng lớn!*`
        )
        .setFooter({ text: 'Bấm vào một trong 4 nút đáp án bên dưới!' });

    const row = new ActionRowBuilder().addComponents(
        q.options.map((opt, idx) =>
            new ButtonBuilder()
                .setCustomId(`mg_quiz_${idx}`)
                .setLabel(`${labels[idx]} ${opt}`)
                .setStyle(ButtonStyle.Primary)
        )
    );

    const payload = { embeds: [embed], components: [row] };

    const commit = editFn => {
        if (activeQuizzes.has(channelId)) return;
        const session = {
            question: q,
            startedAt: Date.now(),
            answeredUsers: new Set(),
            timer: setTimeout(async () => {
                const s = activeQuizzes.get(channelId);
                if (!s) return;
                activeQuizzes.delete(channelId);
                try {
                    const timeoutEmbed = EmbedBuilder.from(embed)
                        .setColor('#757575')
                        .setDescription(
                            `⏰ **Hết giờ!** Không ai đoán trúng.\n` +
                            `✅ Đáp án đúng là: **${q.options[q.answer]}**`
                        );
                    await editFn({ embeds: [timeoutEmbed], components: [] });
                } catch (_) {}
            }, 25000)
        };
        activeQuizzes.set(channelId, session);
    };

    return { payload, commit };
}

async function handleGuessSongButton(interaction) {
    const id = interaction.customId || '';
    if (!id.startsWith('mg_quiz_')) return false;

    const session = activeQuizzes.get(interaction.channelId);
    if (!session) {
        await interaction.reply({ content: '⌛ Câu đố này đã kết thúc rồi!', ephemeral: true }).catch(() => {});
        return true;
    }

    const picked = Number(id.replace('mg_quiz_', ''));
    if (session.answeredUsers.has(interaction.user.id)) {
        await interaction.reply({ content: '⚠️ Bạn đã chọn đáp án cho câu này rồi!', ephemeral: true }).catch(() => {});
        return true;
    }

    if (picked !== session.question.answer) {
        session.answeredUsers.add(interaction.user.id);
        await interaction.reply({
            content: `❌ Sai rồi <@${interaction.user.id}>! Nhường cơ hội cho người khác nhé!`,
            ephemeral: true
        }).catch(() => {});
        return true;
    }

    clearTimeout(session.timer);
    activeQuizzes.delete(interaction.channelId);

    const elapsedSec = Math.max(1, Math.round((Date.now() - session.startedAt) / 1000));
    const speedBonus = Math.max(0, (25 - elapsedSec) * 8);
    const goldReward = 150 + speedBonus;
    const expReward = 35;

    const { user } = rewardPlayer(
        interaction.guildId,
        interaction.user.id,
        interaction.user.username,
        { gold: goldReward, exp: expReward }
    );

    const winEmbed = new EmbedBuilder()
        .setColor('#00E676')
        .setTitle('🎉 CHÍNH XÁC! BẬC THẦY ÂM NHẠC!')
        .setDescription(
            `🏆 <@${interaction.user.id}> đã đoán trúng **${session.question.options[picked]}** chỉ sau **${elapsedSec} giây**!\n` +
            `• Phần thưởng: **+${goldReward.toLocaleString()} Vàng** & **+${expReward} EXP**\n` +
            `• Số dư hiện tại: **${user.gold.toLocaleString()} Vàng**`
        );

    const againRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('mg_hub_quiz')
            .setLabel('🎵 Câu tiếp theo')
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
    prepareGuessSongGame,
    handleGuessSongButton
};