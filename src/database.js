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

function getUser(guildId, userId, username = 'Người chơi') {
    if (!db.guilds[guildId]) {
        db.guilds[guildId] = { users: {}, settings: { prefix: '!' } };
    }
    if (!db.guilds[guildId].users[userId]) {
        db.guilds[guildId].users[userId] = {
            name: username,
            level: 1,
            exp: 0,
            gold: 500,
            gem: 10,
            hp: 100,
            maxHp: 100,
            atk: 15,
            def: 5,
            weaponLevel: 1,
            armorLevel: 1,
            lastDaily: 0,
            lastHunt: 0,
            lastMine: 0,
            musicSeconds: 0
        };
        saveDB();
    }
    db.guilds[guildId].users[userId].name = username;
    return db.guilds[guildId].users[userId];
}

function addExp(guildId, userId, username, amount) {
    const user = getUser(guildId, userId, username);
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
    return { user, leveledUp };
}

function getTopUsers(guildId, sortBy = 'level', limit = 10) {
    if (!db.guilds[guildId]) return [];
    const users = Object.entries(db.guilds[guildId].users).map(([id, data]) => ({ id, ...data }));
    return users.sort((a, b) => b[sortBy] - a[sortBy]).slice(0, limit);
}

module.exports = { getUser, addExp, getTopUsers, saveDB };