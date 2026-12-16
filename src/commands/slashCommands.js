const { SlashCommandBuilder } = require('discord.js');

const slashCommands = [
    new SlashCommandBuilder()
        .setName('duyetserver')
        .setDescription('🔐 [Chủ Bot] Cấp phép hoặc thu hồi quyền hoạt động của bot tại server')
        .addStringOption(opt =>
            opt.setName('hanh_dong')
                .setDescription('Chọn hành động quản trị')
                .setRequired(true)
                .addChoices(
                    { name: '✅ Duyệt server hiện tại', value: 'duyet' },
                    { name: '⛔ Hủy duyệt server hiện tại', value: 'huy' },
                    { name: '📋 Xem danh sách server đã duyệt', value: 'danhsach' },
                    { name: '🚪 Rời khỏi server chưa duyệt này', value: 'roi' }
                )
        )
        .addStringOption(opt => opt.setName('server_id').setDescription('Nhập ID server cụ thể (tùy chọn)').setRequired(false)),
    new SlashCommandBuilder()
        .setName('give')
        .setDescription('🎁 [Chủ Bot] Tặng Vàng, Đá Quý hoặc Vé Quay cho người chơi')
        .addUserOption(opt => opt.setName('nguoi_nhan').setDescription('Người chơi nhận quà').setRequired(true))
        .addStringOption(opt =>
            opt.setName('loai')
                .setDescription('Loại tài nguyên')
                .setRequired(true)
                .addChoices(
                    { name: '🪙 Vàng', value: 'gold' },
                    { name: '💎 Đá Quý', value: 'gem' },
                    { name: '🎟️ Vé Quay', value: 'ticket' }
                )
        )
        .addIntegerOption(opt => opt.setName('so_luong').setDescription('Số lượng muốn tặng').setRequired(true).setMinValue(1)),
    new SlashCommandBuilder()
        .setName('play')
        .setDescription('🎶 Phát nhạc hoặc Playlist từ YouTube (tên bài hát hoặc link)')
        .addStringOption(opt => opt.setName('bai_hat').setDescription('Tên bài hát hoặc URL').setRequired(true)),
    new SlashCommandBuilder()
        .setName('seek')
        .setDescription('⏩ Tua bài hát đang phát tới mốc giây chỉ định')
        .addIntegerOption(opt => opt.setName('giay').setDescription('Số giây muốn tua tới (VD: 90)').setRequired(true).setMinValue(0)),
    new SlashCommandBuilder()
        .setName('nowplaying')
        .setDescription('💿 Xem thông tin bài hát đang phát kèm thanh tiến trình'),
    new SlashCommandBuilder()
        .setName('lyrics')
        .setDescription('🎤 Tìm lời bài hát đang phát hoặc theo tên bài hát')
        .addStringOption(opt => opt.setName('ten_bai').setDescription('Tên bài hát (bỏ trống để lấy bài đang phát)').setRequired(false)),
    new SlashCommandBuilder()
        .setName('volume')
        .setDescription('🔊 Điều chỉnh âm lượng phát nhạc (10% - 200%)')
        .addIntegerOption(opt => opt.setName('muc').setDescription('Mức âm lượng %').setRequired(true).setMinValue(10).setMaxValue(200)),
    new SlashCommandBuilder()
        .setName('loop')
        .setDescription('🔁 Chuyển chế độ lặp lại bài hát hoặc toàn bộ hàng đợi')
        .addStringOption(opt =>
            opt.setName('che_do')
                .setDescription('Chọn chế độ lặp')
                .setRequired(true)
                .addChoices(
                    { name: 'Tắt lặp', value: 'off' },
                    { name: 'Lặp 1 bài hiện tại', value: 'song' },
                    { name: 'Lặp toàn bộ hàng đợi', value: 'queue' }
                )
        ),
    new SlashCommandBuilder()
        .setName('skip')
        .setDescription('⏭️ Bỏ qua bài hát đang phát hiện tại'),
    new SlashCommandBuilder()
        .setName('stop')
        .setDescription('⏹️ Dừng phát nhạc và rời khỏi kênh thoại'),
    new SlashCommandBuilder()
        .setName('queue')
        .setDescription('📜 Xem danh sách bài hát đang chờ trong hàng đợi'),
    new SlashCommandBuilder()
        .setName('xoa')
        .setDescription('🗑️ Xóa một bài hát khỏi hàng đợi theo số thứ tự')
        .addIntegerOption(opt => opt.setName('vi_tri').setDescription('Số thứ tự bài chờ (từ 1 trở lên)').setRequired(true).setMinValue(1)),
    new SlashCommandBuilder()
        .setName('playlist')
        .setDescription('💿 Xem và phát lại danh sách bài hát yêu thích đã lưu của bạn'),
    new SlashCommandBuilder()
        .setName('rpg')
        .setDescription('⚔️ Mở hồ sơ Tu Luyện Âm Luật, săn quái, câu cá & cửa hàng'),
    new SlashCommandBuilder()
        .setName('nhiemvu')
        .setDescription('📋 Xem tiến độ và nhận thưởng Nhiệm Vụ Hằng Ngày'),
    new SlashCommandBuilder()
        .setName('thanhtuu')
        .setDescription('🏆 Xem và nhận thưởng 6 cột mốc Thành Tựu Vĩnh Viễn'),
    new SlashCommandBuilder()
        .setName('tui')
        .setDescription('🎒 Mở Túi Đồ & Kho Báu để sử dụng vật phẩm'),
    new SlashCommandBuilder()
        .setName('nhacdao')
        .setDescription('🎵 Xem bảng Cảnh Giới Âm Nhạc & Boost theo mốc thời gian nghe nhạc'),
    new SlashCommandBuilder()
        .setName('nhacnho')
        .setDescription('🔔 Bật hoặc tắt thông báo nhắc điểm danh qua tin nhắn riêng (DM)'),
    new SlashCommandBuilder()
        .setName('bang')
        .setDescription('🎸 Quản lý Ban Nhạc / Bang Hội cộng hưởng thời gian nghe nhạc')
        .addStringOption(opt =>
            opt.setName('hanh_dong')
                .setDescription('Chọn hành động Ban Nhạc')
                .setRequired(false)
                .addChoices(
                    { name: 'Xem thông tin / Danh sách', value: 'xem' },
                    { name: 'Tạo Ban Nhạc mới (1,000 Vàng)', value: 'tao' },
                    { name: 'Gia nhập Ban Nhạc theo Tên hoặc ID', value: 'vao' },
                    { name: 'Cống hiến Vàng tăng cấp Bang', value: 'conghien' },
                    { name: 'Mời thành viên rời bang (Trưởng Ban)', value: 'kick' },
                    { name: 'Rời Ban Nhạc hiện tại', value: 'roi' }
                )
        )
        .addStringOption(opt => opt.setName('tham_so').setDescription('Tên Ban Nhạc, ID hoặc số Vàng cống hiến').setRequired(false))
        .addUserOption(opt => opt.setName('thanh_vien').setDescription('Chọn thành viên (dùng khi kick)').setRequired(false)),
    new SlashCommandBuilder()
        .setName('dautruong')
        .setDescription('🏟️ Gửi thư khiêu chiến RPG 1v1 cược vàng với người chơi khác')
        .addUserOption(opt => opt.setName('doi_thu').setDescription('Người chơi bạn muốn giao đấu').setRequired(true))
        .addIntegerOption(opt => opt.setName('tien_cuoc').setDescription('Số vàng cược (tối thiểu 50)').setRequired(true).setMinValue(50)),
    new SlashCommandBuilder()
        .setName('chuyenvang')
        .setDescription('💸 Chuyển Vàng cho người chơi khác trong máy chủ')
        .addUserOption(opt => opt.setName('nguoi_nhan').setDescription('Người nhận vàng').setRequired(true))
        .addIntegerOption(opt => opt.setName('so_vang').setDescription('Số lượng vàng muốn chuyển (tối thiểu 10)').setRequired(true).setMinValue(10)),
    new SlashCommandBuilder()
        .setName('boss')
        .setDescription('🐉 Triệu hồi Boss Thế Giới để cả server cùng đánh'),
    new SlashCommandBuilder()
        .setName('taixiu')
        .setDescription('🎲 Chơi Tài Xỉu đặt cược bằng Vàng')
        .addStringOption(opt =>
            opt.setName('cua')
                .setDescription('Chọn Tài hoặc Xỉu')
                .setRequired(true)
                .addChoices({ name: 'Tài (11-18)', value: 'tai' }, { name: 'Xỉu (3-10)', value: 'xiu' })
        )
        .addIntegerOption(opt => opt.setName('tien_cuoc').setDescription('Số vàng muốn cược').setRequired(true).setMinValue(10)),
    new SlashCommandBuilder()
        .setName('baucua')
        .setDescription('🦀 Chơi Bầu Cua Tôm Cá đặt cược bằng Vàng')
        .addStringOption(opt =>
            opt.setName('linh_vat')
                .setDescription('Chọn linh vật muốn đặt')
                .setRequired(true)
                .addChoices(
                    { name: '🍐 Bầu', value: 'bau' },
                    { name: '🦀 Cua', value: 'cua' },
                    { name: '🦐 Tôm', value: 'tom' },
                    { name: '🐟 Cá', value: 'ca' },
                    { name: '🐓 Gà', value: 'ga' },
                    { name: '🦌 Nai', value: 'nai' }
                )
        )
        .addIntegerOption(opt => opt.setName('tien_cuoc').setDescription('Số vàng muốn cược').setRequired(true).setMinValue(10)),
    new SlashCommandBuilder()
        .setName('pvp')
        .setDescription('✊ Thách đấu Oẳn Tù Tì cược vàng với người chơi khác')
        .addUserOption(opt => opt.setName('doi_thu').setDescription('Người bạn muốn thách đấu').setRequired(true))
        .addIntegerOption(opt => opt.setName('tien_cuoc').setDescription('Số vàng cược').setRequired(true).setMinValue(20)),
    new SlashCommandBuilder()
        .setName('top')
        .setDescription('🏆 Xem bảng xếp hạng cao thủ của máy chủ')
        .addStringOption(opt =>
            opt.setName('loai')
                .setDescription('Tiêu chí xếp hạng')
                .setRequired(false)
                .addChoices(
                    { name: '🏅 Cấp độ RPG', value: 'level' },
                    { name: '🎧 Thời gian nghe nhạc', value: 'music' },
                    { name: '🪙 Phú hộ Vàng', value: 'gold' }
                )
        ),
    new SlashCommandBuilder()
        .setName('help')
        .setDescription('📖 Xem hướng dẫn toàn bộ tính năng Âm nhạc & Cày cuốc v4.7')
].map(cmd => cmd.toJSON());

module.exports = { slashCommands };