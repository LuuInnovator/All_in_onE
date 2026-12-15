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

// Tự động bổ sung các trường mới của v2.0 cho dữ liệu cũ từ v1.1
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
    if (typeof u.title !== 'string') u.title = 'Tân Binh';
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
    const multiplier = Date.now() < user.boostUntil ? 2 : 1;
    const amount = baseAmount * multiplier;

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
        if (b[sortBy] !== a[sortBy]) return b[sortBy] - a[sortBy];
        return (b.gold || 0) - (a.gold || 0);
    }).slice(0, limit);
}

module.exports = { getUser, addExp, getTopUsers, saveDB };