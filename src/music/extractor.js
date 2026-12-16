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

function extractDirectStreamInfo(parsed) {
    if (!parsed || typeof parsed !== 'object') {
        return { streamUrl: '', httpHeaders: null };
    }

    const baseHeaders = parsed.http_headers && typeof parsed.http_headers === 'object'
        ? parsed.http_headers
        : null;

    if (
        typeof parsed.url === 'string' &&
        /^https?:\/\//i.test(parsed.url) &&
        !/youtube\.com\/watch|soundcloud\.com\/[^/]+\/[^/]+$|bandcamp\.com\/track\//i.test(parsed.url)
    ) {
        return { streamUrl: parsed.url, httpHeaders: baseHeaders };
    }

    if (Array.isArray(parsed.requested_formats)) {
        const audioFmt = parsed.requested_formats.find(f => f && f.acodec && f.acodec !== 'none' && f.url);
        if (audioFmt?.url) {
            return {
                streamUrl: audioFmt.url,
                httpHeaders: audioFmt.http_headers || baseHeaders
            };
        }
    }

    return { streamUrl: '', httpHeaders: baseHeaders };
}

function selectBestTrackFromEntries(tracks, wantSingle) {
    if (!Array.isArray(tracks) || !tracks.length) return [];
    if (!wantSingle) return tracks;

    // Chỉ bỏ qua đúng khoảng 28-33s (bản nghe thử 30s của SoundCloud Go+) nếu có bản đầy đủ
    const first = tracks[0];
    if (first.source === 'SoundCloud' && first.durationSeconds >= 28 && first.durationSeconds <= 33) {
        const fullTrack = tracks.find(t => t.durationSeconds > 35);
        if (fullTrack) return [fullTrack];
    }
    return [first];
}

function runFetchTracksOnce(query, customSearchPrefix = 'scsearch5', useFallbackClient = false, wantSingle = false) {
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
            const limit = wantSingle ? '5' : '15';
            args.push('--flat-playlist', '--playlist-end', limit);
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
                            const { streamUrl, httpHeaders } = extractDirectStreamInfo(v);
                            return {
                                title: v.title || 'Không rõ tên bài hát',
                                url: trackUrl,
                                streamUrl,
                                httpHeaders,
                                streamFetchedAt: streamUrl ? Date.now() : 0,
                                source: detectSourceType(trackUrl, searchArg),
                                durationSeconds: Number(v.duration) || 0,
                                duration: formatDuration(v.duration),
                                thumbnail: v.thumbnail || (Array.isArray(v.thumbnails) && v.thumbnails[0]?.url ? v.thumbnails[0].url : '')
                            };
                        })
                        .filter(t => Boolean(t.url));
                    if (!tracks.length) return reject(new Error('Danh sách trống'));
                    return resolve(selectBestTrackFromEntries(tracks, wantSingle));
                }

                const singleUrl = parsed.webpage_url || parsed.original_url || query;
                const { streamUrl, httpHeaders } = extractDirectStreamInfo(parsed);
                resolve([{
                    title: parsed.title || 'Không rõ tên bài hát',
                    url: singleUrl,
                    streamUrl,
                    httpHeaders,
                    streamFetchedAt: streamUrl ? Date.now() : 0,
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
    const { cleanQuery, forcedPrefix, singleResult } = parseSearchInput(rawQuery);
    const isUrl = /^https?:\/\//i.test(cleanQuery);
    const activePrefix = customSearchPrefix || forcedPrefix;
    const isMultiExplicit = Boolean(customSearchPrefix && !String(customSearchPrefix).endsWith('1'));

    if (isUrl) {
        try {
            return await runFetchTracksOnce(cleanQuery, null, false, false);
        } catch (err) {
            if (/youtube\.com|youtu\.be/i.test(cleanQuery)) {
                return runFetchTracksOnce(cleanQuery, null, true, false);
            }
            throw err;
        }
    }

    if (activePrefix) {
        const wantOne = !isMultiExplicit && singleResult;
        try {
            return await runFetchTracksOnce(cleanQuery, activePrefix, false, wantOne);
        } catch (_) {
            const altPrefix = String(activePrefix).startsWith('scsearch')
                ? 'ytsearch1'
                : 'scsearch5';
            return runFetchTracksOnce(cleanQuery, altPrefix, false, wantOne);
        }
    }

    const primarySearch = hasYoutubeCookies() ? 'ytsearch1' : 'scsearch5';
    const secondarySearch = hasYoutubeCookies() ? 'scsearch5' : 'ytsearch1';

    try {
        return await runFetchTracksOnce(cleanQuery, primarySearch, false, true);
    } catch (_) {
        return runFetchTracksOnce(cleanQuery, secondarySearch, false, true);
    }
}

module.exports = {
    extractDirectStreamInfo,
    runFetchTracksOnce,
    fetchTracks
};