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

function buildFfmpegArgs(inputTarget, seekSec, filterChain, isDirectHttp, fastSeek = true) {
    const isHls = String(inputTarget).includes('.m3u8');
    const usePreInputSeek = seekSec > 0 && fastSeek && !isHls;
    const usePostInputSeek = seekSec > 0 && !usePreInputSeek;

    return [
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

function startDirectFfmpegStream(streamUrl, seekSec, filterChain, fastSeek = true) {
    return new Promise((resolve, reject) => {
        const ffmpegArgs = buildFfmpegArgs(streamUrl, seekSec, filterChain, true, fastSeek);
        const ffmpegProcess = spawn('ffmpeg', ffmpegArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
        const bufferedOut = new PassThrough({ highWaterMark: 1024 * 64 });

        bufferedOut.on('error', () => {});
        ffmpegProcess.stdout.on('error', () => {});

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
            ffmpegProcess.removeListener('error', onErrorEarly);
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

        const onErrorEarly = err => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            ffmpegProcess.stdout.removeListener('data', onFirstChunk);
            reject(err);
        };

        ffmpegProcess.stderr.on('data', chunk => {
            if (ffStderr.length < 300) ffStderr += chunk.toString();
        });
        ffmpegProcess.stdout.once('data', onFirstChunk);
        ffmpegProcess.once('close', onCloseEarly);
        ffmpegProcess.once('error', onErrorEarly);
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
            ytProcess.removeListener('error', onErrorEarly);

            const ffmpegArgs = buildFfmpegArgs('pipe:0', seekSec, filterChain, false, false);
            const ffmpegProcess = spawn('ffmpeg', ffmpegArgs, { stdio: ['pipe', 'pipe', 'pipe'] });
            const bufferedOut = new PassThrough({ highWaterMark: 1024 * 64 });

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

        const onErrorEarly = err => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            ytProcess.stdout.removeListener('data', onFirstYtChunk);
            reject(err);
        };

        ytProcess.stderr.on('data', chunk => {
            if (ytStderr.length < 400) ytStderr += chunk.toString();
        });
        ytProcess.stdout.once('data', onFirstYtChunk);
        ytProcess.once('close', onCloseEarly);
        ytProcess.once('error', onErrorEarly);
    });
}

module.exports = {
    killPair,
    buildFfmpegArgs,
    startDirectFfmpegStream,
    startPipedYtDlpStream
};