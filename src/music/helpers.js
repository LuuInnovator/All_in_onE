const fs = require('fs');
const { COOKIES_PATH } = require('./constants');

function hasYoutubeCookies() {
    return fs.existsSync(COOKIES_PATH);
}

function getCookieArgs() {
    return hasYoutubeCookies() ? ['--cookies', COOKIES_PATH] : [];
}

function detectSourceType(url = '', query = '') {
    const target = String(url || query || '').toLowerCase();
    if (target.includes('soundcloud.com') || target.startsWith('scsearch')) return 'SoundCloud';
    if (target.includes('bandcamp.com') || target.startsWith('bcsearch')) return 'Bandcamp';
    if (target.includes('youtube.com') || target.includes('youtu.be') || target.startsWith('ytsearch')) return 'YouTube';
    return /^https?:\/\//i.test(target) ? 'Direct' : 'SoundCloud';
}

function parseSearchInput(rawQuery) {
    const trimmed = String(rawQuery || '').trim();
    if (/^sc:/i.test(trimmed)) {
        return { cleanQuery: trimmed.replace(/^sc:\s*/i, ''), forcedPrefix: 'scsearch5', singleResult: true };
    }
    if (/^yt:/i.test(trimmed)) {
        return { cleanQuery: trimmed.replace(/^yt:\s*/i, ''), forcedPrefix: 'ytsearch1', singleResult: true };
    }
    if (/^bc:/i.test(trimmed)) {
        return { cleanQuery: trimmed.replace(/^bc:\s*/i, ''), forcedPrefix: 'bcsearch1', singleResult: true };
    }
    return { cleanQuery: trimmed, forcedPrefix: null, singleResult: true };
}

function formatDuration(seconds) {
    if (!seconds || isNaN(seconds)) return 'Live / N/A';
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    if (hrs > 0) return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    return `${mins}:${String(secs).padStart(2, '0')}`;
}

function getElapsedSeconds(queue) {
    if (!queue) return 0;
    const baseOffset = Math.max(0, Number(queue.seekOffsetSeconds) || 0);
    const playedMs = queue.currentResource && typeof queue.currentResource.playbackDuration === 'number'
        ? Math.max(0, queue.currentResource.playbackDuration)
        : 0;

    let rawElapsed = baseOffset;
    if (playedMs > 0) {
        rawElapsed = baseOffset + Math.floor((playedMs / 1000) * (queue.speedRate || 1.0));
    } else if (queue.startedAt) {
        const now = queue.isPaused && queue.pausedAt ? queue.pausedAt : Date.now();
        const wallElapsed = Math.max(0, (now - queue.startedAt - (queue.pausedDuration || 0)) / 1000);
        rawElapsed = baseOffset + Math.floor(wallElapsed * (queue.speedRate || 1.0));
    }

    const totalSec = queue.songs?.[0]?.durationSeconds || 0;
    return totalSec > 0 ? Math.min(rawElapsed, totalSec) : rawElapsed;
}

function buildTimelineBar(elapsedSec, totalSec) {
    if (!totalSec || isNaN(totalSec) || totalSec <= 0) {
        return `🔘━━━━━━━━━━━ \`LIVE\` (\`${formatDuration(elapsedSec)}\`)`;
    }
    const clamped = Math.max(0, Math.min(elapsedSec, totalSec));
    const remaining = Math.max(0, totalSec - clamped);
    const ratio = Math.max(0, Math.min(1, clamped / totalSec));
    const pos = Math.round(ratio * 11);
    const bar = '━'.repeat(pos) + '🔘' + '━'.repeat(11 - pos);
    return `${bar} \`${formatDuration(clamped)} / ${formatDuration(totalSec)}\` (\`-${formatDuration(remaining)}\`)`;
}

module.exports = {
    hasYoutubeCookies,
    getCookieArgs,
    detectSourceType,
    parseSearchInput,
    formatDuration,
    getElapsedSeconds,
    buildTimelineBar
};