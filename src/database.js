const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'database.json');
const TEMP_FILE = path.join(DATA_DIR, 'database.json.tmp');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

let db = { guilds: {} };
if (fs.existsSync(DB_FILE)) {
    try {
        const raw = fs.readFileSync(DB_FILE, 'utf8');
        if (raw.trim()) db = JSON.parse(raw);
    } catch (e) {
        console.error('Lỗi đọc database, sao lưu file lỗi và khởi tạo mới:', e);
        fs.copyFileSync(DB_FILE, `${DB_FILE}.bak_${Date.now()}`);
    }
}

function saveDB() {
    try {
        fs.writeFileSync(TEMP_FILE, JSON.stringify(db, null, 2), 'utf8');
        fs.renameSync(TEMP_FILE, DB_FILE);
    } catch (err) {
        console.error('Lỗi lưu database:', err);
    }
}

setInterval(saveDB, 30000);

// Các mốc Cảnh Giới Âm Nhạc theo tổng số phút nghe nhạc
const MUSIC_TIERS = [
    { minMinutes: 0, title: '🎧 Tân Binh Nhạc Số', color: '#FFD700', resourceBonus: 0, atkBonus: 0, critBonus: 0 },
    { minMinutes: 15, title: '🎵 Người Yêu Giai Điệu', color: '#1ABC9C', resourceBonus: 0.10, atkBonus: 0.05, critBonus: 0.03 },
    { minMinutes: 60, title: '🎸 Nghệ Sĩ Đường Phố', color: '#3498DB', resourceBonus: 0.20, atkBonus: 0.12, critBonus: 0.08 },
    { minMinutes: 180, title: '🎹 Nhạc Công Bậc Thầy', color: '#9B59B6', resourceBonus: 0.35, atkBonus: 0.25, critBonus: 0.15 },
    { minMinutes: 480, title: '🎼 Nhạc Trưởng Giao Hưởng', color: '#E67E22', resourceBonus: 0.50, atkBonus: 0.40, critBonus: 0.22 },
    { minMinutes: 1200, title: '👑 Chí Tôn Nhạc Thần', color: '#FF0055', resourceBonus: 0.80, atkBonus: 0.65, critBonus: 0.30 },
    { minMinutes: 3000, title: '🌌 Huyền Thoại Bất Diệt', color: '#D500F9', resourceBonus: 1.20, atkBonus: 1.00, critBonus: 0.40 }
];

function getMusicTierInfo(musicSeconds = 0) {
    const minutes = Math.floor(musicSeconds / 60);
    let currentIdx = 0;
    for (let i = 0; i < MUSIC_TIERS.length; i++) {
        if (minutes >= MUSIC_TIERS[i].minMinutes) {
            currentIdx = i;
        } else {
            break;
        }
    }
    const current = MUSIC_TIERS[currentIdx];
    const next = MUSIC_TIERS[currentIdx + 1] || null;
    return { minutes, current, next, tierIndex: currentIdx };
}

function getCombatStats(u) {
    const { current } = getMusicTierInfo(u.musicSeconds);
    const baseAtk = u.atk + u.weaponLevel * 8;
    const totalAtk = Math.round(baseAtk * (1 + current.atkBonus));
    const totalDef = u.def + u.armorLevel * 5;
    const critChance = Math.min(0.85, 0.10 + current.critBonus); // Mặc định 10% + bonus cảnh giới
    const charmMult = Date.now() < u.boostUntil ? 2 : 1;
    const totalResourceMult = Number(((1 + current.resourceBonus) * charmMult).toFixed(2));

    return {
        totalAtk,
        totalDef,
        critChance,
        totalResourceMult,
        tier: current
    };
}

function migrateUser(u, username) {
    u.name = username;
    if (typeof u.level !== 'number') u.level = 1;
    if (typeof u.exp !== 'number') u.exp = 0;
    if (typeof u.gold !== 'number') u.gold = 500;
    if (typeof u.gem !== 'number') u.gem = 10;
    if (typeof u.hp !== 'number') u.hp = 100;
    if (typeof u.maxHp !== 'number') u.maxHp = 100;
    if (typeof u.atk !== 'number') u.atk = 15;
    if (typeof u.def !== 'number') u.def = 5;
    if (typeof u.weaponLevel !== 'number') u.weaponLevel = 1;
    if (typeof u.armorLevel !== 'number') u.armorLevel = 1;
    if (typeof u.rodLevel !== 'number') u.rodLevel = 1;
    if (typeof u.lastDaily !== 'number') u.lastDaily = 0;
    if (typeof u.lastHunt !== 'number') u.lastHunt = 0;
    if (typeof u.lastMine !== 'number') u.lastMine = 0;
    if (typeof u.lastFish !== 'number') u.lastFish = 0;
    if (typeof u.musicSeconds !== 'number') u.musicSeconds = 0;
    if (typeof u.boostUntil !== 'number') u.boostUntil = 0;
    if (typeof u.customTitle !== 'string') u.customTitle = '';
    if (!u.bag || typeof u.bag !== 'object') {
        u.bag = { potion: 2, chest: 0, charm: 0 };
    }
    return u;
}

function getUser(guildId, userId, username = 'Người chơi') {
    if (!db.guilds[guildId]) {
        db.guilds[guildId] = { users: {}, settings: { prefix: '!' } };
    }
    if (!db.guilds[guildId].users[userId]) {
        db.guilds[guildId].users[userId] = migrateUser({}, username);
        saveDB();
    } else {
        migrateUser(db.guilds[guildId].users[userId], username);
    }
    return db.guilds[guildId].users[userId];
}

function addExp(guildId, userId, username, baseAmount) {
    const user = getUser(guildId, userId, username);
    const { totalResourceMult } = getCombatStats(user);
    const amount = Math.round(baseAmount * totalResourceMult);

    user.exp += amount;
    let leveledUp = false;
    let nextLevelExp = user.level * 150;

    while (user.exp >= nextLevelExp) {
        user.exp -= nextLevelExp;
        user.level += 1;
        user.maxHp += 25;
        user.hp = user.maxHp;
        user.atk += 5;
        user.def += 3;
        user.gold += user.level * 200;
        leveledUp = true;
        nextLevelExp = user.level * 150;
    }
    return { user, leveledUp, actualExp: amount };
}

function getTopUsers(guildId, sortBy = 'level', limit = 10) {
    if (!db.guilds[guildId]) return [];
    const users = Object.entries(db.guilds[guildId].users).map(([id, data]) => ({ id, ...data }));
    return users.sort((a, b) => {
        if (sortBy === 'music') {
            return (b.musicSeconds || 0) - (a.musicSeconds || 0);
        }
        if (b[sortBy] !== a[sortBy]) return b[sortBy] - a[sortBy];
        return (b.musicSeconds || 0) - (a.musicSeconds || 0);
    }).slice(0, limit);
}

module.exports = {
    getUser,
    addExp,
    getTopUsers,
    saveDB,
    MUSIC_TIERS,
    getMusicTierInfo,
    getCombatStats
};