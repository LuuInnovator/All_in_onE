const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'database.json');
const TEMP_FILE = path.join(DATA_DIR, 'database.json.tmp');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

let db = { guilds: {}, approvedGuilds: [] };
if (fs.existsSync(DB_FILE)) {
    try {
        const raw = fs.readFileSync(DB_FILE, 'utf8');
        if (raw.trim()) db = JSON.parse(raw);
    } catch (e) {
        console.error('Lỗi đọc database, sao lưu file lỗi và khởi tạo mới:', e);
        fs.copyFileSync(DB_FILE, `${DB_FILE}.bak_${Date.now()}`);
    }
}

if (!db.guilds || typeof db.guilds !== 'object') db.guilds = {};
if (!Array.isArray(db.approvedGuilds)) db.approvedGuilds = [];

function saveDB() {
    try {
        fs.writeFileSync(TEMP_FILE, JSON.stringify(db, null, 2), 'utf8');
        fs.renameSync(TEMP_FILE, DB_FILE);
    } catch (err) {
        console.error('Lỗi lưu database:', err);
    }
}

setInterval(saveDB, 30000);

function getTodayKey() {
    return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

function isGuildApproved(guildId) {
    return db.approvedGuilds.includes(guildId);
}

function approveGuild(guildId) {
    if (!db.approvedGuilds.includes(guildId)) {
        db.approvedGuilds.push(guildId);
        saveDB();
        return true;
    }
    return false;
}

function revokeGuild(guildId) {
    const idx = db.approvedGuilds.indexOf(guildId);
    if (idx !== -1) {
        db.approvedGuilds.splice(idx, 1);
        saveDB();
        return true;
    }
    return false;
}

function getApprovedGuilds() {
    return [...db.approvedGuilds];
}

const MUSIC_TIERS = [
    { minMinutes: 0, title: '🎧 Tân Binh Nhạc Số', color: '#FFD700', resourceBonus: 0, atkBonus: 0, critBonus: 0 },
    { minMinutes: 15, title: '🎵 Người Yêu Giai Điệu', color: '#1ABC9C', resourceBonus: 0.10, atkBonus: 0.05, critBonus: 0.03 },
    { minMinutes: 60, title: '🎸 Nghệ Sĩ Đường Phố', color: '#3498DB', resourceBonus: 0.20, atkBonus: 0.12, critBonus: 0.08 },
    { minMinutes: 180, title: '🎹 Nhạc Công Bậc Thầy', color: '#9B59B6', resourceBonus: 0.35, atkBonus: 0.25, critBonus: 0.15 },
    { minMinutes: 480, title: '🎼 Nhạc Trưởng Giao Hưởng', color: '#E67E22', resourceBonus: 0.50, atkBonus: 0.40, critBonus: 0.22 },
    { minMinutes: 1200, title: '👑 Chí Tôn Nhạc Thần', color: '#FF0055', resourceBonus: 0.80, atkBonus: 0.65, critBonus: 0.30 },
    { minMinutes: 3000, title: '🌌 Huyền Thoại Bất Diệt', color: '#D500F9', resourceBonus: 1.20, atkBonus: 1.00, critBonus: 0.40 }
];

function ensureGuild(guildId) {
    if (!db.guilds[guildId]) {
        db.guilds[guildId] = { users: {}, bands: {}, settings: { prefix: '!' } };
    }
    if (!db.guilds[guildId].users) db.guilds[guildId].users = {};
    if (!db.guilds[guildId].bands) db.guilds[guildId].bands = {};
    return db.guilds[guildId];
}

function getAllGuilds() {
    return db.guilds;
}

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

function getBandBonus(guildId, bandId) {
    if (!bandId) return { bandName: null, bandLevel: 0, totalMinutes: 0, resourceBonus: 0, atkBonus: 0 };
    const guildData = ensureGuild(guildId);
    const band = guildData.bands[bandId];
    if (!band) return { bandName: null, bandLevel: 0, totalMinutes: 0, resourceBonus: 0, atkBonus: 0 };

    let totalMinutes = typeof band.bonusMinutes === 'number' ? band.bonusMinutes : 0;
    for (const memberId of band.members) {
        const m = guildData.users[memberId];
        if (m) totalMinutes += Math.floor((m.musicSeconds || 0) / 60);
    }

    const bandLevel = Math.min(10, Math.floor(totalMinutes / 120) + 1);
    return {
        bandName: band.name,
        bandLevel,
        totalMinutes,
        resourceBonus: Number(((bandLevel - 1) * 0.05).toFixed(2)),
        atkBonus: Number(((bandLevel - 1) * 0.03).toFixed(2))
    };
}

function getCombatStats(u, guildId = null) {
    const { current } = getMusicTierInfo(u.musicSeconds);
    const bandInfo = guildId ? getBandBonus(guildId, u.bandId) : { resourceBonus: 0, atkBonus: 0, bandName: null, bandLevel: 0 };

    const baseAtk = u.atk + u.weaponLevel * 8;
    const totalAtk = Math.round(baseAtk * (1 + current.atkBonus + bandInfo.atkBonus));
    const totalDef = u.def + u.armorLevel * 5;
    const critChance = Math.min(0.85, 0.10 + current.critBonus);
    const charmMult = Date.now() < u.boostUntil ? 2 : 1;
    const totalResourceMult = Number(((1 + current.resourceBonus + bandInfo.resourceBonus) * charmMult).toFixed(2));

    return {
        totalAtk,
        totalDef,
        critChance,
        totalResourceMult,
        tier: current,
        bandInfo
    };
}

function ensureDailyQuests(u) {
    const today = getTodayKey();
    if (!u.quests || u.quests.date !== today) {
        u.quests = {
            date: today,
            listenMinutes: 0,
            hunts: 0,
            gather: 0,
            claimed: { listen: false, hunt: false, gather: false }
        };
    }
    if (!u.quests.claimed || typeof u.quests.claimed !== 'object') {
        u.quests.claimed = { listen: false, hunt: false, gather: false };
    }
    return u.quests;
}

function trackQuestProgress(u, type, amount = 1) {
    const q = ensureDailyQuests(u);
    if (type === 'listen') q.listenMinutes += amount;
    else if (type === 'hunt') q.hunts += amount;
    else if (type === 'gather') q.gather += amount;
}

const GENERIC_NAMES = new Set(['Người chơi', 'Chiến binh']);

function migrateUser(u, username, guildId) {
    if (username && (!u.name || !GENERIC_NAMES.has(username))) {
        u.name = username;
    } else if (!u.name) {
        u.name = 'Người chơi';
    }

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
    if (typeof u.lastDailyRemind !== 'number') u.lastDailyRemind = 0;
    if (typeof u.dmRemind !== 'boolean') u.dmRemind = true;
    if (typeof u.lastHunt !== 'number') u.lastHunt = 0;
    if (typeof u.lastMine !== 'number') u.lastMine = 0;
    if (typeof u.lastFish !== 'number') u.lastFish = 0;
    if (typeof u.musicSeconds !== 'number') u.musicSeconds = 0;
    if (typeof u.boostUntil !== 'number') u.boostUntil = 0;
    if (typeof u.customTitle !== 'string') u.customTitle = '';
    if (!Array.isArray(u.playlist)) u.playlist = [];

    if (!u.bag || typeof u.bag !== 'object') {
        u.bag = { potion: 2, chest: 0, charm: 0, ticket: 0 };
    } else {
        if (typeof u.bag.potion !== 'number') u.bag.potion = 0;
        if (typeof u.bag.chest !== 'number') u.bag.chest = 0;
        if (typeof u.bag.charm !== 'number') u.bag.charm = 0;
        if (typeof u.bag.ticket !== 'number') u.bag.ticket = 0;
    }

    ensureDailyQuests(u);

    if (u.bandId) {
        const g = ensureGuild(guildId);
        if (!g.bands[u.bandId] || !g.bands[u.bandId].members.includes(u.id)) {
            u.bandId = null;
        }
    } else {
        u.bandId = null;
    }
    return u;
}

function getUser(guildId, userId, username = null) {
    const guildData = ensureGuild(guildId);
    if (!guildData.users[userId]) {
        guildData.users[userId] = migrateUser({ id: userId }, username || 'Người chơi', guildId);
        saveDB();
    } else {
        guildData.users[userId].id = userId;
        migrateUser(guildData.users[userId], username, guildId);
    }
    return guildData.users[userId];
}

function addExp(guildId, userId, username, baseAmount) {
    const user = getUser(guildId, userId, username);
    const { totalResourceMult } = getCombatStats(user, guildId);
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
    const guildData = ensureGuild(guildId);
    const users = Object.entries(guildData.users).map(([id, data]) => ({ id, ...data }));
    return users.sort((a, b) => {
        if (sortBy === 'music') return (b.musicSeconds || 0) - (a.musicSeconds || 0);
        if (b[sortBy] !== a[sortBy]) return b[sortBy] - a[sortBy];
        return (b.musicSeconds || 0) - (a.musicSeconds || 0);
    }).slice(0, limit);
}

module.exports = {
    getTodayKey,
    isGuildApproved,
    approveGuild,
    revokeGuild,
    getApprovedGuilds,
    ensureGuild,
    getAllGuilds,
    getUser,
    addExp,
    getTopUsers,
    saveDB,
    MUSIC_TIERS,
    getMusicTierInfo,
    getBandBonus,
    getCombatStats,
    ensureDailyQuests,
    trackQuestProgress
};