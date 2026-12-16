const MUSIC_TIERS = [
    { title: '🎵 Thính Giả Nhập Môn', minMinutes: 0, resourceBonus: 0, atkBonus: 0, critBonus: 0.05, color: '#95A5A6' },
    { title: '🎶 Người Yêu Nhạc', minMinutes: 15, resourceBonus: 0.10, atkBonus: 0.10, critBonus: 0.08, color: '#3498DB' },
    { title: '🎧 Tín Đồ Âm Luật', minMinutes: 60, resourceBonus: 0.25, atkBonus: 0.20, critBonus: 0.12, color: '#9B59B6' },
    { title: '🎼 Nhạc Sĩ Tài Hoa', minMinutes: 180, resourceBonus: 0.45, atkBonus: 0.35, critBonus: 0.16, color: '#E91E63' },
    { title: '🎹 Bậc Thầy Giao Hưởng', minMinutes: 480, resourceBonus: 0.70, atkBonus: 0.55, critBonus: 0.22, color: '#F1C40F' },
    { title: '👑 Chí Tôn Âm Đạo', minMinutes: 1200, resourceBonus: 1.00, atkBonus: 0.80, critBonus: 0.30, color: '#FF5722' }
];

const ACHIEVEMENTS = [
    {
        key: 'first_tune',
        title: 'Giai Điệu Đầu Tiên',
        desc: 'Tích lũy 10 phút nghe nhạc',
        gold: 500,
        gem: 2,
        ticket: 1,
        check: u => Math.floor((u.musicSeconds || 0) / 60) >= 10,
        progress: u => `${Math.min(10, Math.floor((u.musicSeconds || 0) / 60))}/10p`
    },
    {
        key: 'melody_adept',
        title: 'Tri Âm Phòng Trà',
        desc: 'Tích lũy 60 phút nghe nhạc',
        gold: 1500,
        gem: 5,
        ticket: 1,
        check: u => Math.floor((u.musicSeconds || 0) / 60) >= 60,
        progress: u => `${Math.min(60, Math.floor((u.musicSeconds || 0) / 60))}/60p`
    },
    {
        key: 'music_master',
        title: 'Bậc Thầy Thanh Âm',
        desc: 'Tích lũy 300 phút nghe nhạc',
        gold: 5000,
        gem: 15,
        ticket: 3,
        check: u => Math.floor((u.musicSeconds || 0) / 60) >= 300,
        progress: u => `${Math.min(300, Math.floor((u.musicSeconds || 0) / 60))}/300p`
    },
    {
        key: 'rpg_veteran',
        title: 'Chiến Binh Nhạc Đạo',
        desc: 'Đạt Cấp Độ Lv.10',
        gold: 2000,
        gem: 5,
        ticket: 1,
        check: u => (u.level || 1) >= 10,
        progress: u => `Lv.${Math.min(10, u.level || 1)}/10`
    },
    {
        key: 'rich_patron',
        title: 'Đại Gia Phòng Trà',
        desc: 'Sở hữu 10,000 Vàng',
        gold: 2500,
        gem: 8,
        ticket: 2,
        check: u => (u.gold || 0) >= 10000,
        progress: u => `${Math.min(10000, u.gold || 0).toLocaleString()}/10,000`
    },
    {
        key: 'gear_smith',
        title: 'Nghệ Nhân Rèn Đúc',
        desc: 'Nâng cấp Nhạc Khí lên +5',
        gold: 2000,
        gem: 6,
        ticket: 2,
        check: u => (u.weaponLevel || 1) >= 5,
        progress: u => `+${Math.min(5, u.weaponLevel || 1)}/+5`
    }
];

const HUNT_ZONES = [
    {
        minLevel: 1,
        name: '🌲 Rừng Thanh Âm',
        monsters: [
            { name: '🐺 Sói Gió Hoang', baseHp: 45, baseAtk: 8, goldMin: 60, goldMax: 110, exp: 35 },
            { name: '🧚 Tinh Linh Lạc Nhịp', baseHp: 55, baseAtk: 10, goldMin: 80, goldMax: 135, exp: 45 },
            { name: '🐗 Lợn Rừng Thiết Giáp', baseHp: 70, baseAtk: 12, goldMin: 95, goldMax: 160, exp: 55 }
        ]
    },
    {
        minLevel: 5,
        name: '🕳️ Hang Động Cộng Hưởng',
        monsters: [
            { name: '🦇 Dơi Siêu Âm', baseHp: 110, baseAtk: 20, goldMin: 150, goldMax: 240, exp: 85 },
            { name: '🗿 Người Đá Trầm Tích', baseHp: 145, baseAtk: 24, goldMin: 185, goldMax: 290, exp: 105 },
            { name: '🕷️ Nhện Tơ Đàn Cổ', baseHp: 130, baseAtk: 27, goldMin: 200, goldMax: 310, exp: 115 }
        ]
    },
    {
        minLevel: 10,
        name: '🔥 Hẻm Núi Hỏa Nhạc',
        monsters: [
            { name: '🦎 Kỳ Nhông Dung Nham', baseHp: 220, baseAtk: 38, goldMin: 300, goldMax: 460, exp: 170 },
            { name: '🛡️ Hiệp Sĩ Lửa Đen', baseHp: 260, baseAtk: 44, goldMin: 350, goldMax: 520, exp: 200 },
            { name: '🐉 Hỏa Long Nhỏ', baseHp: 300, baseAtk: 50, goldMin: 420, goldMax: 620, exp: 240 }
        ]
    },
    {
        minLevel: 20,
        name: '🌌 Thánh Điện Chí Tôn',
        monsters: [
            { name: '⚔️ Hộ Vệ Thiên Âm', baseHp: 450, baseAtk: 72, goldMin: 650, goldMax: 950, exp: 360 },
            { name: '👁️ Ác Ma Hỗn Mang', baseHp: 520, baseAtk: 85, goldMin: 780, goldMax: 1150, exp: 430 },
            { name: '👑 Bán Thần Hủy Diệt', baseHp: 620, baseAtk: 96, goldMin: 920, goldMax: 1400, exp: 520 }
        ]
    }
];

const TITLE_CATALOG = [
    { key: 'novice_bard', label: '🎵 Lãng Khách Phòng Trà', reqText: 'Mặc định cho mọi người chơi', check: () => true },
    { key: 'night_owl', label: '🌙 Cú Đêm Thưởng Nhạc', reqText: 'Nghe nhạc tích lũy 60 phút', check: u => Math.floor((u.musicSeconds || 0) / 60) >= 60 },
    { key: 'arena_slayer', label: '⚔️ Kiếm Khách Nhạc Đạo', reqText: 'Đạt Cấp Độ Lv.10', check: u => (u.level || 1) >= 10 },
    { key: 'symphony_lord', label: '🎹 Nhạc Trưởng Giao Hưởng', reqText: 'Nghe nhạc tích lũy 480 phút', check: u => Math.floor((u.musicSeconds || 0) / 60) >= 480 },
    { key: 'tycoon', label: '💎 Phú Hào Thiên Âm', reqText: 'Sở hữu 25,000 Vàng', check: u => (u.gold || 0) >= 25000 },
    { key: 'supreme', label: '👑 Độc Cô Cầu Bại', reqText: 'Đạt Cấp Độ Lv.25 & Nhạc Khí +10', check: u => (u.level || 1) >= 25 && (u.weaponLevel || 1) >= 10 }
];

module.exports = { MUSIC_TIERS, ACHIEVEMENTS, HUNT_ZONES, TITLE_CATALOG };