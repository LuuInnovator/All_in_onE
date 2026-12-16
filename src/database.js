const fs = require('fs');
const path = require('path');
const { MUSIC_TIERS, ACHIEVEMENTS, TITLE_CATALOG } = require('./config/gameConfig');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'database.json');
const BACKUP_PATH = path.join(DATA_DIR, 'database.backup.json');

if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}

let db = { approvedGuilds: [], guilds: {} };

function loadDatabaseFile(filePath) {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return {
        approvedGuilds: Array.isArray(parsed.approvedGuilds) ? parsed.approvedGuilds : [],
        guilds: parsed.guilds && typeof parsed.guilds === 'object' ? parsed.guilds : {}
    };
}

try {
    const loaded = loadDatabaseFile(DB_PATH);
    if (loaded) {
        db = loaded;
        fs.copyFileSync(DB_PATH, BACKUP_PATH);
    }
} catch (err) {
    console.error('⚠️ database.json lỗi định dạng, thử khôi phục từ bản sao lưu:', err.message);
    try {
        const recovered = loadDatabaseFile(BACKUP_PATH);
        if (recovered) {
            db = recovered;
            fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf8');
            console.log('✅ Đã khôi phục thành công từ database.backup.json!');
        }
    } catch (backupErr) {
        console.error('❌ Không thể đọc bản sao lưu, khởi tạo dữ liệu mới:', backupErr.message);
    }
}

let saveTimer = null;
function writeDBAtomic() {
    try {
        const tmpPath = `${DB_PATH}.tmp`;
        fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
        fs.renameSync(tmpPath, DB_PATH);
    } catch (err) {
        console.error('Lỗi lưu database.json:', err.message);
    }
}

function saveDB() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
        saveTimer = null;
        writeDBAtomic();
    }, 250);
}

function flushDB() {
    if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
    }
    writeDBAtomic();
}

function getTodayKey() {
    const now = new Date(Date.now() + 7 * 3600 * 1000);
    return now.toISOString().slice(0, 10);
}

function isGuildApproved(guildId) {
    return db.approvedGuilds.includes(guildId);
}

function approveGuild(guildId) {
    if (!db.approvedGuilds.includes(guildId)) {
        db.approvedGuilds.push(guildId);
        saveDB();
    }
}

function revokeGuild(guildId) {
    db.approvedGuilds = db.approvedGuilds.filter(id => id !== guildId);
    saveDB();
}

function getApprovedGuilds() {
    return [...db.approvedGuilds];
}

function ensureGuild(guildId) {
    if (!db.guilds[guildId]) {
        db.guilds[guildId] = { users: {}, bands: {} };
    }
    if (!db.guilds[guildId].users || typeof db.guilds[guildId].users !== 'object') {
        db.guilds[guildId].users = {};
    }
    if (!db.guilds[guildId].bands || typeof db.guilds[guildId].bands !== 'object') {
        db.guilds[guildId].bands = {};
    }
    return db.guilds[guildId];
}

function getAllGuilds() {
    return db.guilds;
}

function getMusicTierInfo(musicSeconds = 0) {
    const minutes = Math.floor((Number(musicSeconds) || 0) / 60);
    let tierIndex = 0;
    for (let i = 0; i < MUSIC_TIERS.length; i++) {
        if (minutes >= MUSIC_TIERS[i].minMinutes) tierIndex = i;
    }
    return {
        minutes,
        tierIndex,
        current: MUSIC_TIERS[tierIndex],
        next: MUSIC_TIERS[tierIndex + 1] || null
    };
}

function getBandBonus(guildId, bandId) {
    const empty = { bandId: null, bandName: null, bandLevel: 0, totalMinutes: 0, resourceBonus: 0, atkBonus: 0 };
    if (!bandId) return empty;
    const g = ensureGuild(guildId);
    const band = g.bands[bandId];
    if (!band) return empty;

    const members = Array.isArray(band.members) ? band.members : [];
    const memberMinutes = members.reduce((sum, mid) => {
        const m = g.users[mid];
        return sum + (m ? Math.floor((m.musicSeconds || 0) / 60) : 0);
    }, 0);
    const totalMinutes = memberMinutes + (band.bonusMinutes || 0);
    const bandLevel = Math.min(10, 1 + Math.floor(totalMinutes / 120));

    return {
        bandId: band.id,
        bandName: band.name,
        bandLevel,
        totalMinutes,
        resourceBonus: Number(((bandLevel - 1) * 0.05).toFixed(2)),
        atkBonus: Number(((bandLevel - 1) * 0.04).toFixed(2))
    };
}

function getCombatStats(user, guildId) {
    const { current } = getMusicTierInfo(user.musicSeconds);
    const bandInfo = getBandBonus(guildId, user.bandId);
    const baseAtk = (user.atk || 10) + ((user.weaponLevel || 1) - 1) * 6;
    const baseDef = (user.def || 5) + ((user.armorLevel || 1) - 1) * 4;
    const totalAtk = Math.round(baseAtk * (1 + current.atkBonus + bandInfo.atkBonus));
    const critChance = Math.min(0.75, current.critBonus);
    const charmMult = Date.now() < (user.boostUntil || 0) ? 2 : 1;
    const totalResourceMult = Number(((1 + current.resourceBonus + bandInfo.resourceBonus) * charmMult).toFixed(2));
    return { totalAtk, totalDef: baseDef, critChance, totalResourceMult, tier: current, bandInfo };
}

function ensureDailyQuests(u) {
    const today = getTodayKey();
    if (!u.dailyQuests || u.dailyQuests.date !== today) {
        u.dailyQuests = {
            date: today,
            listenMinutes: 0,
            hunts: 0,
            gather: 0,
            claimed: { listen: false, hunt: false, gather: false }
        };
    }
    if (!u.dailyQuests.claimed || typeof u.dailyQuests.claimed !== 'object') {
        u.dailyQuests.claimed = { listen: false, hunt: false, gather: false };
    }
    return u.dailyQuests;
}

function trackQuestProgress(u, type, amount = 1) {
    const q = ensureDailyQuests(u);
    if (type === 'listen') q.listenMinutes = (q.listenMinutes || 0) + amount;
    else if (type === 'hunt') q.hunts = (q.hunts || 0) + amount;
    else if (type === 'gather') q.gather = (q.gather || 0) + amount;
}

function migrateUser(u, username, guildId) {
    if (username) u.name = username;
    if (!u.name) u.name = 'Người chơi';
    if (typeof u.level !== 'number' || isNaN(u.level)) u.level = 1;
    if (typeof u.exp !== 'number' || isNaN(u.exp)) u.exp = 0;
    if (typeof u.maxHp !== 'number' || isNaN(u.maxHp)) u.maxHp = 100;
    if (typeof u.hp !== 'number' || isNaN(u.hp)) u.hp = u.maxHp;
    if (typeof u.atk !== 'number' || isNaN(u.atk)) u.atk = 10;
    if (typeof u.def !== 'number' || isNaN(u.def)) u.def = 5;
    if (typeof u.gold !== 'number' || isNaN(u.gold)) u.gold = 300;
    if (typeof u.gem !== 'number' || isNaN(u.gem)) u.gem = 0;
    if (typeof u.weaponLevel !== 'number' || isNaN(u.weaponLevel)) u.weaponLevel = 1;
    if (typeof u.armorLevel !== 'number' || isNaN(u.armorLevel)) u.armorLevel = 1;
    if (typeof u.rodLevel !== 'number' || isNaN(u.rodLevel)) u.rodLevel = 1;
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
    if (!Array.isArray(u.claimedAchievements)) u.claimedAchievements = [];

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
        const band = g.bands[u.bandId];
        if (!band || !Array.isArray(band.members) || !band.members.includes(u.id)) {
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
        if ((b[sortBy] || 0) !== (a[sortBy] || 0)) return (b[sortBy] || 0) - (a[sortBy] || 0);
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
    flushDB,
    MUSIC_TIERS,
    ACHIEVEMENTS,
    TITLE_CATALOG,
    getMusicTierInfo,
    getBandBonus,
    getCombatStats,
    ensureDailyQuests,
    trackQuestProgress
};