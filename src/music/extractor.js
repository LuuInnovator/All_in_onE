const { spawn } = require('child_process');
const {
    YOUTUBE_PRIMARY_ARGS,
    YOUTUBE_FALLBACK_ARGS,
    PREFERRED_AUDIO_FORMAT
} = require('./constants');
const {
    hasYoutubeCookies,
    getCookieArgs,
    detectSourceType,
    parseSearchInput,
    formatDuration
} = require('./helpers');

function extractDirectStreamUrl(parsed) {
    if (!parsed || typeof parsed !== 'object') return '';
    if (
        typeof parsed.url === 'string' &&
        /^https?:\/\//i.test(parsed.url) &&
        !/youtube\.com\/watch|soundcloud\.com\/[^/]+\/[^/]+$|bandcamp\.com\/track\//i.test(parsed.url)
    ) {
        return parsed.url;
    }
    if (Array.isArray(parsed.requested_formats)) {
        const audioFmt = parsed.requested_formats.find(f => f && f.acodec && f.acodec !== 'none' && f.url);
        if (audioFmt?.url) return audioFmt.url;
    }
    return '';
}

function runFetchTracksOnce(query, customSearchPrefix = 'scsearch1', useFallbackClient = false) {
    return new Promise((resolve, reject) => {
        const isUrl = /^https?:\/\//i.test(query);
        const isYoutubeUrl = isUrl && /youtube\.com|youtu\.be/i.test(query);
        const isYoutubePlaylist = isUrl && /[?&]list=/i.test(query) && !/[?&]v=/i.test(query);
        const isSoundCloudPlaylist = isUrl && /soundcloud\.com\/[^/]+\/sets\//i.test(query);
        const isPlaylistUrl = isYoutubePlaylist || isSoundCloudPlaylist;
        const isMultiSearch = Boolean(customSearchPrefix && !String(customSearchPrefix).endsWith('1'));

        const searchArg = isUrl
            ? query
            : (customSearchPrefix ? `${customSearchPrefix}:${query}` : query);

        const args = [
            searchArg,
            '--skip-download',
            '--force-ipv4',
            '--geo-bypass',
            '--no-check-certificates',
            '--no-warnings',
            '--quiet',
            '--dump-single-json'
        ];

        if (!isPlaylistUrl && !isMultiSearch) {
            args.push('--format', PREFERRED_AUDIO_FORMAT, '--no-playlist');
        } else {
            args.push('--flat-playlist', '--playlist-end', '15');
        }

        if (isYoutubeUrl || (!isUrl && String(customSearchPrefix).startsWith('ytsearch'))) {
            args.splice(1, 0, ...getCookieArgs());
            args.push('--extractor-args', useFallbackClient ? YOUTUBE_FALLBACK_ARGS : YOUTUBE_PRIMARY_ARGS);
        }

        const ytdlp = spawn('yt-dlp', args);
        let stdout = '';
        let stderr = '';
        let settled = false;

        const timer = setTimeout(() => {
            if (!settled) {
                settled = true;
                try { ytdlp.kill('SIGKILL'); } catch (_) {}
                reject(new Error('Quá thời gian tìm kiếm nhạc (Timeout)'));
            }
        }, 18000);

        ytdlp.stdout.on('data', chunk => (stdout += chunk));
        ytdlp.stderr.on('data', chunk => (stderr += chunk));

        ytdlp.on('error', err => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            reject(err);
        });

        ytdlp.on('close', code => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (code !== 0 || !stdout.trim()) return reject(new Error(stderr || 'Không tìm thấy bài hát'));
            try {
                const parsed = JSON.parse(stdout);
                const defaultSource = detectSourceType(parsed.webpage_url || parsed.url, searchArg);

                if (Array.isArray(parsed.entries)) {
                    const tracks = parsed.entries
                        .filter(Boolean)
                        .slice(0, 15)
                        .map(v => {
                            const trackUrl = v.webpage_url || v.url || (v.id && String(customSearchPrefix).startsWith('ytsearch')
                                ? `https://www.youtube.com/watch?v=${v.id}`
                                : '');
                            const direct = extractDirectStreamUrl(v);
                            return {
                                title: v.title || 'Không rõ tên bài hát',
                                url: trackUrl,
                                streamUrl: direct,
                                streamFetchedAt: direct ? Date.now() : 0,
                                source: detectSourceType(trackUrl, searchArg),
                                durationSeconds: Number(v.duration) || 0,
                                duration: formatDuration(v.duration),
                                thumbnail: v.thumbnail || (Array.isArray(v.thumbnails) && v.thumbnails[0]?.url ? v.thumbnails[0].url : '')
                            };
                        })
                        .filter(t => Boolean(t.url));
                    if (!tracks.length) return reject(new Error('Danh sách trống'));
                    return resolve(tracks);
                }

                const singleUrl = parsed.webpage_url || parsed.original_url || query;
                const directStream = extractDirectStreamUrl(parsed);
                resolve([{
                    title: parsed.title || 'Không rõ tên bài hát',
                    url: singleUrl,
                    streamUrl: directStream,
                    streamFetchedAt: directStream ? Date.now() : 0,
                    source: defaultSource,
                    durationSeconds: Number(parsed.duration) || 0,
                    duration: formatDuration(parsed.duration),
                    thumbnail: parsed.thumbnail || ''
                }]);
            } catch (e) {
                reject(e);
            }
        });
    });
}

async function fetchTracks(rawQuery, customSearchPrefix = null) {
    const { cleanQuery, forcedPrefix } = parseSearchInput(rawQuery);
    const isUrl = /^https?:\/\//i.test(cleanQuery);
    const activePrefix = customSearchPrefix || forcedPrefix;

    if (isUrl) {
        try {
            return await runFetchTracksOnce(cleanQuery, null, false);
        } catch (err) {
            if (/youtube\.com|youtu\.be/i.test(cleanQuery)) {
                return runFetchTracksOnce(cleanQuery, null, true);
            }
            throw err;
        }
    }

    if (activePrefix) {
        try {
            return await runFetchTracksOnce(cleanQuery, activePrefix, false);
        } catch (_) {
            const altPrefix = String(activePrefix).startsWith('scsearch')
                ? activePrefix.replace('scsearch', 'ytsearch')
                : activePrefix.replace(/^bcsearch|^ytsearch/, 'scsearch');
            return runFetchTracksOnce(cleanQuery, altPrefix, false);
        }
    }

    const primarySearch = hasYoutubeCookies() ? 'ytsearch1' : 'scsearch1';
    const secondarySearch = hasYoutubeCookies() ? 'scsearch1' : 'ytsearch1';

    try {
        return await runFetchTracksOnce(cleanQuery, primarySearch, false);
    } catch (_) {
        return runFetchTracksOnce(cleanQuery, secondarySearch, false);
    }
}

module.exports = {
    extractDirectStreamUrl,
    runFetchTracksOnce,
    fetchTracks
};