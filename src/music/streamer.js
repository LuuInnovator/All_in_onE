const { PassThrough } = require('stream');
const { spawn } = require('child_process');
const {
    YOUTUBE_PRIMARY_ARGS,
    YOUTUBE_FALLBACK_ARGS,
    PREFERRED_AUDIO_FORMAT
} = require('./constants');
const { getCookieArgs, detectSourceType } = require('./helpers');

function killPair(ytProc, ffProc) {
    if (ytProc && !ytProc.killed) {
        try { ytProc.kill('SIGKILL'); } catch (_) {}
    }
    if (ffProc && !ffProc.killed) {
        try { ffProc.kill('SIGKILL'); } catch (_) {}
    }
}

function buildHttpHeaderArgs(httpHeaders) {
    if (!httpHeaders || typeof httpHeaders !== 'object') return [];
    const args = [];
    const userAgent = httpHeaders['User-Agent'] || httpHeaders['user-agent'];
    if (userAgent) {
        args.push('-user_agent', String(userAgent));
    }

    const headerLines = [];
    for (const [k, v] of Object.entries(httpHeaders)) {
        if (!v || k.toLowerCase() === 'user-agent') continue;
        headerLines.push(`${k}: ${String(v).replace(/[\r\n]+/g, ' ')}`);
    }
    if (headerLines.length > 0) {
        args.push('-headers', `${headerLines.join('\r\n')}\r\n`);
    }
    return args;
}

function buildFfmpegArgs(inputTarget, seekSec, filterChain, isDirectHttp, fastSeek = true, httpHeaders = null) {
    const isHls = String(inputTarget).includes('.m3u8');
    const usePreInputSeek = seekSec > 0 && fastSeek && !isHls;
    const usePostInputSeek = seekSec > 0 && !usePreInputSeek;

    return [
        ...(isDirectHttp ? buildHttpHeaderArgs(httpHeaders) : []),
        ...(isDirectHttp && !isHls ? [
            '-reconnect', '1',
            '-reconnect_streamed', '1',
            '-reconnect_delay_max', '5'
        ] : []),
        ...(usePreInputSeek ? ['-ss', String(seekSec)] : []),
        '-probesize', '32768',
        '-analyzeduration', '0',
        '-i', inputTarget,
        ...(usePostInputSeek ? ['-ss', String(seekSec)] : []),
        '-vn',
        '-ac', '2',
        '-ar', '48000',
        ...(filterChain.length > 0 ? ['-af', filterChain.join(',')] : []),
        '-c:a', 'libopus',
        '-b:a', '128k',
        '-vbr', 'on',
        '-compression_level', '5',
        '-application', 'audio',
        '-frame_duration', '20',
        '-f', 'ogg',
        '-loglevel', 'error',
        'pipe:1'
    ];
}

function startDirectFfmpegStream(streamUrl, seekSec, filterChain, fastSeek = true, httpHeaders = null) {
    return new Promise((resolve, reject) => {
        const ffmpegArgs = buildFfmpegArgs(streamUrl, seekSec, filterChain, true, fastSeek, httpHeaders);
        const ffmpegProcess = spawn('ffmpeg', ffmpegArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
        const bufferedOut = new PassThrough({ highWaterMark: 1024 * 64 });

        // Gắn trình bắt lỗi cố định để tránh crash khi stream đóng sớm
        ffmpegProcess.on('error', () => {});
        ffmpegProcess.stdout.on('error', () => {});
        bufferedOut.on('error', () => {});

        let ffStderr = '';
        let settled = false;

        const timer = setTimeout(() => {
            if (!settled) {
                settled = true;
                try { ffmpegProcess.kill('SIGKILL'); } catch (_) {}
                reject(new Error('ffmpeg direct stream timeout'));
            }
        }, 10000);

        const onFirstChunk = chunk => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            ffmpegProcess.removeListener('close', onCloseEarly);
            bufferedOut.write(chunk);
            ffmpegProcess.stdout.pipe(bufferedOut);
            resolve({ ytProcess: null, ffmpegProcess, audioStream: bufferedOut });
        };

        const onCloseEarly = code => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            ffmpegProcess.stdout.removeListener('data', onFirstChunk);
            reject(new Error(ffStderr.trim() || `ffmpeg direct thoát mã ${code}`));
        };

        ffmpegProcess.stderr.on('data', chunk => {
            if (ffStderr.length < 300) ffStderr += chunk.toString();
        });
        ffmpegProcess.stdout.once('data', onFirstChunk);
        ffmpegProcess.once('close', onCloseEarly);
    });
}

function startPipedYtDlpStream(song, seekSec, filterChain, useFallbackClient = false) {
    return new Promise((resolve, reject) => {
        const sourceName = song.source || detectSourceType(song.url);
        const ytdlpArgs = [
            song.url,
            '--format', PREFERRED_AUDIO_FORMAT,
            '--buffer-size', '16K',
            '-o', '-',
            '--no-part',
            '--force-ipv4',
            '--geo-bypass',
            '--no-check-certificates',
            '--no-playlist',
            '--quiet',
            '--no-warnings'
        ];

        if (sourceName === 'YouTube') {
            ytdlpArgs.splice(1, 0, ...getCookieArgs());
            ytdlpArgs.push('--extractor-args', useFallbackClient ? YOUTUBE_FALLBACK_ARGS : YOUTUBE_PRIMARY_ARGS);
        }

        const ytProcess = spawn('yt-dlp', ytdlpArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
        ytProcess.on('error', () => {});
        ytProcess.stdout.on('error', () => {});

        let ytStderr = '';
        let settled = false;

        const timer = setTimeout(() => {
            if (!settled) {
                settled = true;
                try { ytProcess.kill('SIGKILL'); } catch (_) {}
                reject(new Error('yt-dlp timeout trước khi có dữ liệu'));
            }
        }, 16000);

        const onFirstYtChunk = chunk => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            ytProcess.removeListener('close', onCloseEarly);

            const ffmpegArgs = buildFfmpegArgs('pipe:0', seekSec, filterChain, false, false, null);
            const ffmpegProcess = spawn('ffmpeg', ffmpegArgs, { stdio: ['pipe', 'pipe', 'pipe'] });
            const bufferedOut = new PassThrough({ highWaterMark: 1024 * 64 });

            ffmpegProcess.on('error', () => {});
            ffmpegProcess.stdin.on('error', () => {});
            ffmpegProcess.stdout.on('error', () => {});
            bufferedOut.on('error', () => {});

            ffmpegProcess.stdin.write(chunk);
            ytProcess.stdout.pipe(ffmpegProcess.stdin);
            ffmpegProcess.stdout.pipe(bufferedOut);

            resolve({ ytProcess, ffmpegProcess, audioStream: bufferedOut });
        };

        const onCloseEarly = code => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            ytProcess.stdout.removeListener('data', onFirstYtChunk);
            reject(new Error(ytStderr.trim() || `yt-dlp thoát mã ${code}`));
        };

        ytProcess.stderr.on('data', chunk => {
            if (ytStderr.length < 400) ytStderr += chunk.toString();
        });
        ytProcess.stdout.once('data', onFirstYtChunk);
        ytProcess.once('close', onCloseEarly);
    });
}

module.exports = {
    killPair,
    buildFfmpegArgs,
    startDirectFfmpegStream,
    startPipedYtDlpStream
};