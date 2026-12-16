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

module.exports = { MUSIC_TIERS, ACHIEVEMENTS };