const db = require('../database');

function getPlayerProfile(guildId, userId, username = 'Người chơi') {
    const res = db.addExp(guildId, userId, username, 0);
    const user = res?.user || {};
    user.gold = Math.max(0, Math.floor(Number(user.gold) || 0));
    user.level = Math.max(1, Math.floor(Number(user.level) || 1));
    return user;
}

function rewardPlayer(guildId, userId, username, { gold = 0, exp = 0 } = {}) {
    const safeExp = Math.max(0, Math.floor(Number(exp) || 0));
    const safeGold = Math.floor(Number(gold) || 0);
    const res = db.addExp(guildId, userId, username, safeExp);
    const user = res?.user || {};
    user.gold = Math.max(0, Math.floor((Number(user.gold) || 0) + safeGold));
    if (typeof db.saveDB === 'function') db.saveDB();
    return { user, goldDelta: safeGold, expDelta: safeExp };
}

function spendGold(guildId, userId, username, amount) {
    const cost = Math.max(0, Math.floor(Number(amount) || 0));
    const user = getPlayerProfile(guildId, userId, username);
    if (user.gold < cost) {
        return { ok: false, balance: user.gold, needed: cost };
    }
    user.gold -= cost;
    if (typeof db.saveDB === 'function') db.saveDB();
    return { ok: true, user, balance: user.gold };
}

module.exports = {
    getPlayerProfile,
    rewardPlayer,
    spendGold
};