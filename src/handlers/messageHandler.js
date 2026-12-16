const {
    playSong,
    getQueue,
    skipSong,
    seekSong,
    cleanupQueue,
    createMusicControlButtons,
    createNowPlayingEmbed
} = require('../musicManager');
const {
    isGuildApproved,
    approveGuild,
    revokeGuild,
    getApprovedGuilds,
    getUser,
    saveDB
} = require('../database');
const {
    buildProfileEmbed,
    buildMusicTiersEmbed,
    buildAchievementsEmbed,
    buildAchievementsButtons,
    buildUserGameRows,
    buildQuestsEmbed,
    buildQuestsButtons,
    buildBagEmbed,
    buildBagButtons,
    transferGold,
    buildLeaderboardEmbed
} = require('../gameManager');
const {
    createBand,
    joinBand,
    donateBand,
    kickBandMember,
    leaveBand,
    buildBandEmbed,
    buildBandButtons
} = require('../bandManager');
const { spawnBoss, clearBoss, buildBossEmbed, buildBossButton } = require('../bossManager');
const {
    BAUCUA_ITEMS,
    fetchLyricsEmbed,
    buildQueueEmbed,
    buildPlaylistPayload,
    playTaiXiu,
    playBauCua,
    buildHelpEmbed
} = require('../utils/lyricsHelper');
const { createArenaChallenge, createPvpChallenge, isOwner } = require('./interactionHandler');

const PREFIX = '!';

function parseSeekInput(raw) {
    if (!raw) return NaN;
    if (raw.includes(':')) {
        const parts = raw.split(':').map(n => parseInt(n, 10));
        if (parts.some(isNaN)) return NaN;
        if (parts.length === 2) return parts[0] * 60 + parts[1];
        if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
        return NaN;
    }
    return parseInt(raw, 10);
}

async function handleMessage(message, client) {
    try {
        if (message.author.bot || !message.content.startsWith(PREFIX)) return;

        const args = message.content.slice(PREFIX.length).trim().split(/ +/);
        const cmd = args.shift().toLowerCase();

        if (cmd === 'duyet' || cmd === 'duyetserver') {
            if (!isOwner(message.author.id)) return;
            const targetId = (args[0] || message.guild?.id || '').trim();
            if (!targetId) return message.reply('⚠️ Hãy nhập ID server! Ví dụ: `!duyet 123456789012345678`');
            approveGuild(targetId);
            return message.reply(`✅ Đã **CẤP PHÉP** cho bot hoạt động tại server \`${targetId}\`!`);
        }
        if (cmd === 'huyduyet') {
            if (!isOwner(message.author.id)) return;
            const targetId = (args[0] || message.guild?.id || '').trim();
            if (!targetId) return message.reply('⚠️ Hãy nhập ID server! Ví dụ: `!huyduyet 123456789012345678`');
            revokeGuild(targetId);
            cleanupQueue(targetId);
            clearBoss(targetId);
            return message.reply(`⛔ Đã **THU HỒI QUYỀN** hoạt động của bot tại server \`${targetId}\`!`);
        }
        if (cmd === 'dsserver') {
            if (!isOwner(message.author.id)) return;
            const list = getApprovedGuilds();
            const formatted = list.length
                ? list.map((id, i) => {
                    const g = client.guilds.cache.get(id);
                    return `${i + 1}. **${g ? g.name : 'Server ngoài cache'}** (\`${id}\`)`;
                }).join('\n')
                : '_Chưa có server nào được cấp phép._';
            return message.reply(`📋 **Danh sách server được cấp phép (${list.length}):**\n${formatted}`);
        }

        if (!message.guild || !isGuildApproved(message.guild.id)) return;

        if (cmd === 'give') {
            if (!isOwner(message.author.id)) return;
            const target = message.mentions.users.first();
            const type = args.find(a => ['gold', 'gem', 'ticket'].includes(a.toLowerCase()))?.toLowerCase();
            const amtArg = args.find(a => /^\d+$/.test(a));
            const amount = amtArg ? parseInt(amtArg, 10) : NaN;
            if (!target || !type || isNaN(amount) || amount < 1) {
                return message.reply('⚠️ Cú pháp: `!give @user <gold|gem|ticket> <số_lượng>`');
            }
            const u = getUser(message.guild.id, target.id, target.username);
            if (type === 'gold') u.gold += amount;
            else if (type === 'gem') u.gem += amount;
            else if (type === 'ticket') u.bag.ticket += amount;
            saveDB();
            const label = type === 'gold' ? '🪙 Vàng' : type === 'gem' ? '💎 Đá Quý' : '🎟️ Vé Quay';
            return message.reply(`🎁 Đã trao tặng **+${amount.toLocaleString()} ${label}** cho <@${target.id}>!`);
        }

        if (cmd === 'p' || cmd === 'play') {
            const voiceChannel = message.member.voice.channel;
            if (!voiceChannel) return message.reply('🔊 Bạn cần vào kênh thoại trước!');
            const query = args.join(' ');
            if (!query) return message.reply('⚠️ Hãy nhập tên bài hát hoặc link YouTube! Ví dụ: `!p Lạc Trôi`');
            await playSong(message.guild, message.channel, voiceChannel, query, message.member);
        } else if (cmd === 'seek' || cmd === 'tua') {
            const queue = getQueue(message.guild.id);
            if (!queue) return message.reply('❌ Hiện không có bài hát nào đang phát!');
            if (!message.member.voice.channel || message.member.voice.channel.id !== queue.voiceChannel.id) {
                return message.reply('🔊 Bạn phải ở cùng kênh thoại với bot!');
            }
            const targetSec = parseSeekInput(args[0]);
            const res = await seekSong(message.guild.id, targetSec);
            if (res.error) return message.reply(res.error);
            await message.reply(`⏩ Đã tua bài hát tới mốc **${res.formatted}**!`);
        } else if (cmd === 'np' || cmd === 'nowplaying') {
            const queue = getQueue(message.guild.id);
            if (!queue || !queue.songs.length) return message.reply('❌ Hiện không có bài hát nào đang phát!');
            await message.reply({
                embeds: [createNowPlayingEmbed(queue.songs[0], queue)],
                components: createMusicControlButtons(queue)
            });
        } else if (cmd === 'lyrics' || cmd === 'loi') {
            const queue = getQueue(message.guild.id);
            const query = args.join(' ') || queue?.songs?.[0]?.title || '';
            const embed = await fetchLyricsEmbed(query);
            await message.reply({ embeds: [embed] });
        } else if (cmd === 'vol' || cmd === 'volume') {
            const queue = getQueue(message.guild.id);
            if (!queue) return message.reply('❌ Hiện không có bài hát nào đang phát!');
            if (!message.member.voice.channel || message.member.voice.channel.id !== queue.voiceChannel.id) {
                return message.reply('🔊 Bạn phải ở cùng kênh thoại với bot!');
            }
            const pct = parseInt(args[0], 10);
            if (isNaN(pct) || pct < 10 || pct > 200) {
                return message.reply('⚠️ Nhập mức âm lượng từ `10` đến `200`! Ví dụ: `!vol 120`');
            }
            queue.volume = Number((pct / 100).toFixed(2));
            if (queue.currentResource?.volume) queue.currentResource.volume.setVolume(queue.volume);
            await message.reply(`🔊 Đã chỉnh âm lượng thành **${pct}%**!`);
        } else if (cmd === 'loop') {
            const queue = getQueue(message.guild.id);
            if (!queue) return message.reply('❌ Hiện không có bài hát nào đang phát!');
            if (!message.member.voice.channel || message.member.voice.channel.id !== queue.voiceChannel.id) {
                return message.reply('🔊 Bạn phải ở cùng kênh thoại với bot!');
            }
            const mode = args[0]?.toLowerCase();
            if (!['off', 'song', 'queue'].includes(mode)) {
                return message.reply('⚠️ Chọn chế độ lặp: `!loop off`, `!loop song` hoặc `!loop queue`');
            }
            queue.loop = mode;
            const labelMap = { off: 'Tắt lặp', song: 'Lặp 1 bài hiện tại', queue: 'Lặp toàn bộ hàng đợi' };
            await message.reply(`🔁 Đã chuyển chế độ lặp sang: **${labelMap[mode]}**!`);
        } else if (cmd === 'skip' || cmd === 'next') {
            const queue = getQueue(message.guild.id);
            if (!queue) return message.reply('❌ Hiện không có bài hát nào đang phát!');
            if (!message.member.voice.channel || message.member.voice.channel.id !== queue.voiceChannel.id) {
                return message.reply('🔊 Bạn phải ở cùng kênh thoại với bot!');
            }
            const res = skipSong(message.guild.id);
            if (res.error) return message.reply(res.error);
            await message.reply('⏭️ Đã bỏ qua bài hát hiện tại!');
        } else if (cmd === 'stop' || cmd === 'leave') {
            const queue = getQueue(message.guild.id);
            if (!queue) return message.reply('❌ Bot hiện không phát nhạc!');
            if (!message.member.voice.channel || message.member.voice.channel.id !== queue.voiceChannel.id) {
                return message.reply('🔊 Bạn phải ở cùng kênh thoại với bot!');
            }
            cleanupQueue(message.guild.id);
            await message.reply('⏹️ Đã dừng nhạc và rời khỏi kênh thoại!');
        } else if (cmd === 'q' || cmd === 'queue') {
            const queue = getQueue(message.guild.id);
            if (!queue || !queue.songs.length) return message.reply('📜 Hàng đợi hiện đang trống!');
            await message.reply({ embeds: [buildQueueEmbed(queue)] });
        } else if (cmd === 'xoa') {
            const queue = getQueue(message.guild.id);
            const idx = parseInt(args[0], 10);
            if (!queue || isNaN(idx) || idx < 1 || idx >= queue.songs.length) {
                return message.reply('⚠️ Nhập số thứ tự bài chờ hợp lệ (từ `1` trở lên)! Ví dụ: `!xoa 2`');
            }
            const [removed] = queue.songs.splice(idx, 1);
            await message.reply(`🗑️ Đã xóa **${removed.title}** khỏi hàng đợi!`);
        } else if (cmd === 'pl' || cmd === 'playlist') {
            await message.reply(buildPlaylistPayload(message.guild.id, message.member));
        } else if (cmd === 'rpg' || cmd === 'game') {
            await message.reply({
                embeds: [buildProfileEmbed(message.guild.id, message.member)],
                components: buildUserGameRows(message.member.id)
            });
        } else if (cmd === 'nv' || cmd === 'nhiemvu') {
            await message.reply({
                embeds: [buildQuestsEmbed(message.guild.id, message.member)],
                components: buildQuestsButtons(message.guild.id, message.member)
            });
        } else if (cmd === 'tt' || cmd === 'thanhtuu') {
            await message.reply({
                embeds: [buildAchievementsEmbed(message.guild.id, message.member)],
                components: buildAchievementsButtons(message.guild.id, message.member)
            });
        } else if (cmd === 'tui' || cmd === 'bag') {
            await message.reply({
                embeds: [buildBagEmbed(message.guild.id, message.member)],
                components: buildBagButtons(message.guild.id, message.member)
            });
        } else if (cmd === 'nhacdao' || cmd === 'moc') {
            await message.reply({
                embeds: [buildMusicTiersEmbed(message.guild.id, message.member)]
            });
        } else if (cmd === 'nhacnho') {
            const u = getUser(message.guild.id, message.member.id, message.member.user.username);
            u.dmRemind = !u.dmRemind;
            saveDB();
            await message.reply(
                u.dmRemind
                    ? '🔔 **Đã BẬT** tự động nhắn tin riêng (DM) nhắc nhở điểm danh kèm phần quà!'
                    : '🔕 **Đã TẮT** thông báo nhắc nhở điểm danh qua tin nhắn riêng.'
            );
        } else if (cmd === 'bang' || cmd === 'band') {
            const sub = args[0]?.toLowerCase();
            const param = args.slice(1).join(' ');
            if (sub === 'tao') {
                const res = createBand(message.guild.id, message.member, param);
                if (res.error) return message.reply(res.error);
                return message.reply({
                    content: `🎉 Thành lập Ban Nhạc **${res.band.name}** thành công!`,
                    embeds: [buildBandEmbed(message.guild.id, message.member)],
                    components: buildBandButtons(message.guild.id, message.member)
                });
            }
            if (sub === 'vao') {
                const res = joinBand(message.guild.id, message.member, param);
                if (res.error) return message.reply(res.error);
                return message.reply({
                    content: `✅ Gia nhập Ban Nhạc **${res.band.name}** thành công!`,
                    embeds: [buildBandEmbed(message.guild.id, message.member)],
                    components: buildBandButtons(message.guild.id, message.member)
                });
            }
            if (sub === 'conghien') {
                const amount = parseInt(param, 10);
                const res = donateBand(message.guild.id, message.member, amount);
                if (res.error) return message.reply(res.error);
                return message.reply({
                    content: `💎 <@${message.member.id}> đã cống hiến **${amount.toLocaleString()} 🪙** giúp Ban Nhạc **${res.band.name}** tăng thêm **+${res.gainedMinutes} phút cộng hưởng** (Hiện đạt **Lv.${res.bonus.bandLevel}**)!`,
                    embeds: [buildBandEmbed(message.guild.id, message.member)],
                    components: buildBandButtons(message.guild.id, message.member)
                });
            }
            if (sub === 'kick') {
                const target = message.mentions.members.first();
                if (!target) return message.reply('⚠️ Cú pháp: `!bang kick @thanh_vien`');
                const res = kickBandMember(message.guild.id, message.member, target.id);
                if (res.error) return message.reply(res.error);
                return message.reply({
                    content: `👢 Trưởng bang đã mời <@${res.kickedUserId}> rời khỏi Ban Nhạc **${res.band.name}**.`,
                    embeds: [buildBandEmbed(message.guild.id, message.member)],
                    components: buildBandButtons(message.guild.id, message.member)
                });
            }
            if (sub === 'roi') {
                const res = leaveBand(message.guild.id, message.member);
                if (res.error) return message.reply(res.error);
                return message.reply(res.message);
            }
            await message.reply({
                embeds: [buildBandEmbed(message.guild.id, message.member)],
                components: buildBandButtons(message.guild.id, message.member)
            });
        } else if (cmd === 'dt' || cmd === 'dautruong') {
            const opponent = message.mentions.members.first();
            const betArg = args.find(a => /^\d+$/.test(a));
            const bet = betArg ? parseInt(betArg, 10) : NaN;
            if (!opponent || isNaN(bet)) {
                return message.reply('⚠️ Cú pháp: `!dt @nguoi_choi <số_vàng>` (Ví dụ: `!dt @BanBe 200`)');
            }
            await message.reply(createArenaChallenge(message.guild.id, message.member, opponent, bet));
        } else if (cmd === 'chuyenvang' || cmd === 'pay') {
            const receiver = message.mentions.members.first();
            const amountArg = args.find(a => /^\d+$/.test(a));
            const amount = amountArg ? parseInt(amountArg, 10) : NaN;
            if (!receiver || isNaN(amount)) {
                return message.reply('⚠️ Cú pháp: `!chuyenvang @nguoi_nhan <số_vàng>` (Ví dụ: `!chuyenvang @BanBe 500`)');
            }
            const res = transferGold(message.guild.id, message.member, receiver, amount);
            if (res.error) return message.reply(res.error);
            await message.reply({ embeds: [res.embed] });
        } else if (cmd === 'boss') {
            const boss = spawnBoss(message.guild.id);
            await message.reply({
                embeds: [buildBossEmbed(boss)],
                components: [buildBossButton(false)]
            });
        } else if (cmd === 'tx' || cmd === 'taixiu') {
            const choice = args.find(a => ['tai', 'xiu'].includes(a.toLowerCase()))?.toLowerCase();
            const betArg = args.find(a => /^\d+$/.test(a));
            const bet = betArg ? parseInt(betArg, 10) : NaN;
            if (!choice || isNaN(bet)) {
                return message.reply('⚠️ Cú pháp: `!tx <tai/xiu> <số_vàng>` (Ví dụ: `!tx tai 100`)');
            }
            await message.reply(playTaiXiu(message.guild.id, message.member, choice, bet));
        } else if (cmd === 'bc' || cmd === 'baucua') {
            const pick = args.find(a => Object.keys(BAUCUA_ITEMS).includes(a.toLowerCase()))?.toLowerCase();
            const betArg = args.find(a => /^\d+$/.test(a));
            const bet = betArg ? parseInt(betArg, 10) : NaN;
            if (!pick || isNaN(bet)) {
                return message.reply('⚠️ Cú pháp: `!bc <bau/cua/tom/ca/ga/nai> <số_vàng>` (Ví dụ: `!bc cua 100`)');
            }
            await message.reply(playBauCua(message.guild.id, message.member, pick, bet));
        } else if (cmd === 'pvp') {
            const opponent = message.mentions.members.first();
            const betArg = args.find(a => /^\d+$/.test(a));
            const bet = betArg ? parseInt(betArg, 10) : NaN;
            if (!opponent || isNaN(bet)) {
                return message.reply('⚠️ Cú pháp: `!pvp @nguoi_choi <số_vàng>` (Ví dụ: `!pvp @BanBe 100`)');
            }
            await message.reply(createPvpChallenge(message.guild.id, message.member, opponent, bet));
        } else if (cmd === 'top' || cmd === 'bxh') {
            const sortArg = args[0]?.toLowerCase();
            const sortBy = ['music', 'nhac'].includes(sortArg) ? 'music' : ['gold', 'vang'].includes(sortArg) ? 'gold' : 'level';
            await message.reply({ embeds: [buildLeaderboardEmbed(message.guild, sortBy)] });
        } else if (cmd === 'help') {
            await message.reply({ embeds: [buildHelpEmbed()] });
        }
    } catch (err) {
        console.error('Lỗi xử lý messageCreate:', err.message);
    }
}

module.exports = { handleMessage };