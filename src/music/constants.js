const path = require('path');

const COOKIES_PATH = path.resolve(process.cwd(), 'cookies.txt');
const YOUTUBE_PRIMARY_ARGS = 'youtube:player_client=default,web_safari,mweb';
const YOUTUBE_FALLBACK_ARGS = 'youtube:player_client=mweb,ios';
const PREFERRED_AUDIO_FORMAT = 'bestaudio[ext=opus]/bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best';

const AUDIO_FILTERS = {
    off: {
        label: '🎛️ EQ: Tắt',
        speed: 1.0,
        af: 'dynaudnorm=f=150:g=13:p=0.92,alimiter=limit=0.95',
        args: ['-af', 'dynaudnorm=f=150:g=13:p=0.92,alimiter=limit=0.95']
    },
    bassboost: {
        label: '🔊 Bassboost',
        speed: 1.0,
        af: 'equalizer=f=60:width_type=o:w=1.2:g=6,equalizer=f=125:width_type=o:w=1.0:g=3,alimiter=limit=0.92',
        args: ['-af', 'equalizer=f=60:width_type=o:w=1.2:g=6,equalizer=f=125:width_type=o:w=1.0:g=3,alimiter=limit=0.92']
    },
    superbass: {
        label: '💥 Super Bass',
        speed: 1.0,
        af: 'equalizer=f=55:width_type=o:w=1.3:g=10,equalizer=f=110:width_type=o:w=1.1:g=5,acompressor=threshold=-14dB:ratio=3:attack=10:release=120,alimiter=limit=0.92',
        args: ['-af', 'equalizer=f=55:width_type=o:w=1.3:g=10,equalizer=f=110:width_type=o:w=1.1:g=5,acompressor=threshold=-14dB:ratio=3:attack=10:release=120,alimiter=limit=0.92']
    },
    vocal: {
        label: '🎤 Vocal Clear',
        speed: 1.0,
        af: 'highpass=f=90,equalizer=f=2800:width_type=o:w=1.2:g=4,equalizer=f=5000:width_type=o:w=1.0:g=2,alimiter=limit=0.94',
        args: ['-af', 'highpass=f=90,equalizer=f=2800:width_type=o:w=1.2:g=4,equalizer=f=5000:width_type=o:w=1.0:g=2,alimiter=limit=0.94']
    },
    lofi: {
        label: '📻 Lo-Fi',
        speed: 0.96,
        af: 'asetrate=48000*0.96,aresample=48000,highpass=f=140,lowpass=f=6500,equalizer=f=300:width_type=o:w=1.2:g=2.5,alimiter=limit=0.93',
        args: ['-af', 'asetrate=48000*0.96,aresample=48000,highpass=f=140,lowpass=f=6500,equalizer=f=300:width_type=o:w=1.2:g=2.5,alimiter=limit=0.93']
    },
    nightcore: {
        label: '⚡ Nightcore',
        speed: 1.2,
        af: 'asetrate=48000*1.15,aresample=48000,atempo=1.04,treble=g=2,alimiter=limit=0.93',
        args: ['-af', 'asetrate=48000*1.15,aresample=48000,atempo=1.04,treble=g=2,alimiter=limit=0.93']
    },
    vaporwave: {
        label: '🌊 Slowed',
        speed: 0.88,
        af: 'asetrate=48000*0.88,aresample=48000,lowpass=f=15000,alimiter=limit=0.94',
        args: ['-af', 'asetrate=48000*0.88,aresample=48000,lowpass=f=15000,alimiter=limit=0.94']
    },
    audio8d: {
        label: '🌀 8D Audio',
        speed: 1.0,
        af: 'apulsator=hz=0.1:amount=0.45,alimiter=limit=0.94',
        args: ['-af', 'apulsator=hz=0.1:amount=0.45,alimiter=limit=0.94']
    }
};

module.exports = {
    COOKIES_PATH,
    YOUTUBE_PRIMARY_ARGS,
    YOUTUBE_FALLBACK_ARGS,
    PREFERRED_AUDIO_FORMAT,
    AUDIO_FILTERS
};