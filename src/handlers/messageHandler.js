const {
    playSong,
    getQueue,
    getElapsedSeconds,
    skipSong,
    seekSong,
    toggleAutoplay,
    shuffleQueue,
    cleanupQueue,
    processQueue,
    createMusicControlButtons,
    createNowPlayingEmbed,
    AUDIO_FILTERS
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
    claimDailyReward,
    buildProfileEmbed,
    buildMusicTiersEmbed,
    buildAchievementsEmbed,
    buildAchievementsButtons,
    buildTitlesEmbed,
    buildTitlesButtons,
    buildUserGameRows,
    buildQuestsEmbed,
    buildQuestsButtons,
    buildBagEmbed,
    buildBagButtons,
    handleHeal,
    buildShopEmbed,
    buildShopButtons,
    handleHunt,
    handleMine,
    handleFish,
    handleUpgrade,
    handleGacha,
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
    fetchLyricsEmbed,
    buildQueueEmbed,
    buildPlaylistPayload,
    playTaiXiu,
    playBauCua,
    buildHelpEmbed
} = require('../utils/lyricsHelper');
const { createArenaChallenge, createPvpChallenge, isOwner } = require('./interactionHandler');

const PREFIX = '!';

function extractNumberArg(parts) {
    const token = parts.find(p => /^\d+$/.test(p));
    return token ? parseInt(token, 10) : NaN;
}

async function handleMessage(message, client) {
    try {
        if (!message.guild || message.author.bot) return;
        const raw = (message.content || '').trim();
        if (!raw.startsWith(PREFIX)) return;

        const parts = raw.slice(PREFIX.length).trim().split(/\s+/);
        const cmd = (parts.shift() || '').toLowerCase();
        const argStr = parts.join(' ').trim();
        if (!cmd) return;

        if (cmd === 'duyet') {
            if (!isOwner(message.author.id)) {
                return message.reply('⛔ Chỉ chủ sở hữu bot (`OWNER_ID`) mới có quyền dùng lệnh này!');
            }
            const sub = (parts[0] || 'duyet').toLowerCase();
            const targetId = (parts[1] || message.guild.id).trim();

            if (sub === 'duyet') {
                approveGuild(targetId);
                return message.reply(`✅ Đã **CẤP PHÉP** cho bot tại máy chủ ID: \`${targetId}\`!`);
            }
            if (sub === 'huy') {
                revokeGuild(targetId);
                cleanupQueue(targetId);
                clearBoss(targetId);
                return message.reply(`⛔ Đã **THU HỒI QUYỀN** bot tại máy chủ ID: \`${targetId}\`!`);
            }
            if (sub === 'danhsach') {
                const list = getApprovedGuilds();
                const text = list.length
                    ? list.map((id, i) => {
                        const g = client.guilds.cache.get(id);
                        return `${i + 1}. **${g ? g.name : 'Server ngoài cache'}** (\`${id}\`)`;
                    }).join('\n')
                    : '_Chưa có server nào được cấp phép._';
                return message.reply(`📋 **Danh sách server được cấp phép (${list.length}):**\n${text}`);
            }
            return;
        }

        if (cmd === 'give') {
            if (!isOwner(message.author.id)) {
                return message.reply('⛔ Chỉ chủ sở hữu bot (`OWNER_ID`) mới có quyền dùng lệnh này!');
            }
            const target = message.mentions.users.first();
            const type = parts.find(p => ['gold', 'gem', 'ticket'].includes(p.toLowerCase()))?.toLowerCase();
            const amount = extractNumberArg(parts);
            if (!target || !type || isNaN(amount) || amount <= 0) {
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

        if (!isGuildApproved(message.guild.id)) {
            return message.reply('🔒 **Bot chưa được chủ sở hữu cấp phép hoạt động tại máy chủ này.**');
        }

        if (cmd === 'play' || cmd === 'p') {
            const voiceChannel = message.member.voice.channel;
            if (!voiceChannel) return message.reply('🔊 Bạn cần vào kênh thoại trước!');
            if (!argStr) return message.reply('⚠️ Hãy nhập tên bài hát hoặc link YouTube! Ví dụ: `!p Lạc Trôi`');
            await message.reply(`🔍 Đang tìm kiếm: **${argStr}**...`);
            return playSong(message.guild, message.channel, voiceChannel, argStr, message.member);
        }

        if (cmd === 'autoplay' || cmd === 'ap') {
            const queue = getQueue(message.guild.id);
            if (!queue) return message.reply('❌ Hiện không có bài hát nào đang phát!');
            const res = toggleAutoplay(message.guild.id);
            return message.reply(res.autoplay ? '📻 **Đã BẬT Autoplay!**' : '⏹️ **Đã TẮT Autoplay!**');
        }

        if (cmd === 'filter' || cmd === 'eq') {
            const queue = getQueue(message.guild.id);
            if (!queue || !queue.songs.length) return message.reply('❌ Hiện không có bài hát nào đang phát!');
            const mode = (parts[0] || '').toLowerCase();
            if (!AUDIO_FILTERS[mode]) {
                return message.reply(`⚠️ Hiệu ứng hợp lệ: \`${Object.keys(AUDIO_FILTERS).join('`, `')}\``);
            }
            const resumeAt = getElapsedSeconds(queue);
            queue.filter = mode;
            await processQueue(message.guild.id, resumeAt);
            return message.reply(`🎛️ Đã chuyển EQ sang: **${AUDIO_FILTERS[mode].label}**!`);
        }

        if (cmd === 'shuffle' || cmd === 'tron') {
            const res = shuffleQueue(message.guild.id);
            if (res.error) return message.reply(res.error);
            return message.reply(`🔀 Đã xáo trộn ngẫu nhiên **${res.count} bài hát** trong hàng đợi!`);
        }

        if (cmd === 'skip' || cmd === 's') {
            const queue = getQueue(message.guild.id);
            if (!queue) return message.reply('❌ Hiện không có bài hát nào đang phát!');
            const res = skipSong(message.guild.id);
            if (res.error) return message.reply(res.error);
            return message.reply('⏭️ Đã bỏ qua bài hát hiện tại!');
        }

        if (cmd === 'stop' || cmd === 'leave') {
            const queue = getQueue(message.guild.id);
            if (!queue) return message.reply('❌ Bot hiện không phát nhạc!');
            cleanupQueue(message.guild.id);
            return message.reply('⏹️ Đã dừng nhạc và rời khỏi kênh thoại!');
        }

        if (cmd === 'queue' || cmd === 'q') {
            const queue = getQueue(message.guild.id);
            if (!queue || !Array.isArray(queue.songs) || !queue.songs.length) {
                return message.reply('📜 Hàng đợi hiện đang trống!');
            }
            return message.reply({ embeds: [buildQueueEmbed(queue)] });
        }

        if (cmd === 'nowplaying' || cmd === 'np') {
            const queue = getQueue(message.guild.id);
            if (!queue || !Array.isArray(queue.songs) || !queue.songs.length) {
                return message.reply('❌ Hiện không có bài hát nào đang phát!');
            }
            return message.reply({
                embeds: [createNowPlayingEmbed(queue.songs[0], queue)],
                components: createMusicControlButtons(queue)
            });
        }

        if (cmd === 'seek') {
            const sec = extractNumberArg(parts);
            const res = await seekSong(message.guild.id, sec);
            if (res.error) return message.reply(res.error);
            return message.reply(`⏩ Đã tua bài hát tới mốc **${res.formatted}**!`);
        }

        if (cmd === 'vol' || cmd === 'volume') {
            const queue = getQueue(message.guild.id);
            if (!queue) return message.reply('❌ Hiện không có bài hát nào đang phát!');
            const pct = extractNumberArg(parts);
            if (isNaN(pct) || pct < 10 || pct > 200) {
                return message.reply('⚠️ Nhập mức âm lượng từ **10** đến **200**!');
            }
            queue.volume = Number((pct / 100).toFixed(2));
            if (queue.currentResource?.volume) queue.currentResource.volume.setVolume(queue.volume);
            return message.reply(`🔊 Đã chỉnh âm lượng thành **${pct}%**!`);
        }

        if (cmd === 'loop') {
            const queue = getQueue(message.guild.id);
            if (!queue) return message.reply('❌ Hiện không có bài hát nào đang phát!');
            const mode = (parts[0] || '').toLowerCase();
            if (!['off', 'song', 'queue'].includes(mode)) {
                return message.reply('⚠️ Chế độ lặp hợp lệ: `off`, `song`, `queue`');
            }
            queue.loop = mode;
            return message.reply(`🔁 Đã chuyển chế độ lặp sang: **${mode.toUpperCase()}**!`);
        }

        if (cmd === 'lyrics') {
            const queue = getQueue(message.guild.id);
            const query = argStr || queue?.songs?.[0]?.title || '';
            const embed = await fetchLyricsEmbed(query);
            return message.reply({ embeds: [embed] });
        }

        if (cmd === 'xoa') {
            const queue = getQueue(message.guild.id);
            const idx = extractNumberArg(parts);
            if (!queue || !Array.isArray(queue.songs) || isNaN(idx) || idx < 1 || idx >= queue.songs.length) {
                return message.reply('⚠️ Vị trí xóa không hợp lệ!');
            }
            const [removed] = queue.songs.splice(idx, 1);
            return message.reply(`🗑️ Đã xóa **${removed.title}** khỏi hàng đợi!`);
        }

        if (cmd === 'playlist' || cmd === 'pl') {
            return message.reply(buildPlaylistPayload(message.guild.id, message.member));
        }

        if (cmd === 'rpg' || cmd === 'profile') {
            return message.reply({
                embeds: [buildProfileEmbed(message.guild.id, message.member)],
                components: buildUserGameRows(message.member.id)
            });
        }

        if (cmd === 'danhhieu' || cmd === 'title') {
            return message.reply({
                embeds: [buildTitlesEmbed(message.guild.id, message.member)],
                components: buildTitlesButtons(message.guild.id, message.member)
            });
        }

        if (cmd === 'hunt' || cmd === 'san') {
            const res = handleHunt(message.guild.id, message.member);
            if (res.content) return message.reply(res.content);
            return message.reply({ embeds: [res.embed] });
        }

        if (cmd === 'mine' || cmd === 'dao') {
            const res = handleMine(message.guild.id, message.member);
            if (res.content) return message.reply(res.content);
            return message.reply({ embeds: [res.embed] });
        }

        if (cmd === 'fish' || cmd === 'cau') {
            const res = handleFish(message.guild.id, message.member);
            if (res.content) return message.reply(res.content);
            return message.reply({ embeds: [res.embed] });
        }

        if (cmd === 'heal' || cmd === 'hoimau') {
            const res = handleHeal(message.guild.id, message.member);
            if (res.content) return message.reply(res.content);
            return message.reply({ embeds: [res.embed] });
        }

        if (cmd === 'daily' || cmd === 'diemdanh') {
            const res = claimDailyReward(message.guild.id, message.author.id, message.author.username);
            if (res.error) return message.reply(res.error);
            return message.reply({ embeds: [res.embed] });
        }

        if (cmd === 'upgrade' || cmd === 'nangcap') {
            const sub = (parts[0] || 'wp').toLowerCase();
            const type = sub === 'ar' || sub === 'giap' ? 'ar' : 'wp';
            const res = handleUpgrade(message.guild.id, message.member, type);
            if (res.content) return message.reply(res.content);
            return message.reply({ embeds: [res.embed] });
        }

        if (cmd === 'gacha' || cmd === 'quay') {
            const res = handleGacha(message.guild.id, message.member);
            if (res.content) return message.reply(res.content);
            return message.reply({ embeds: [res.embed] });
        }

        if (cmd === 'shop' || cmd === 'cuahang') {
            return message.reply({
                embeds: [buildShopEmbed(message.guild.id, message.member)],
                components: buildShopButtons(message.member.id)
            });
        }

        if (cmd === 'tui' || cmd === 'bag') {
            return message.reply({
                embeds: [buildBagEmbed(message.guild.id, message.member)],
                components: buildBagButtons(message.guild.id, message.member)
            });
        }

        if (cmd === 'nhiemvu' || cmd === 'nv') {
            return message.reply({
                embeds: [buildQuestsEmbed(message.guild.id, message.member)],
                components: buildQuestsButtons(message.guild.id, message.member)
            });
        }

        if (cmd === 'thanhtuu' || cmd === 'tt') {
            return message.reply({
                embeds: [buildAchievementsEmbed(message.guild.id, message.member)],
                components: buildAchievementsButtons(message.guild.id, message.member)
            });
        }

        if (cmd === 'nhacdao') {
            return message.reply({ embeds: [buildMusicTiersEmbed(message.guild.id, message.member)] });
        }

        if (cmd === 'nhacnho') {
            const u = getUser(message.guild.id, message.author.id, message.author.username);
            u.dmRemind = !u.dmRemind;
            saveDB();
            return message.reply(u.dmRemind ? '🔔 **Đã BẬT** nhắc điểm danh qua DM!' : '🔕 **Đã TẮT** nhắc điểm danh qua DM!');
        }

        if (cmd === 'bang') {
            const sub = (parts[0] || 'xem').toLowerCase();
            const param = parts.slice(1).join(' ').trim();

            if (sub === 'tao') {
                const res = createBand(message.guild.id, message.member, param);
                if (res.error) return message.reply(res.error);
                return message.reply({
                    content: `🎉 Đã thành lập Ban Nhạc **${res.band.name}**!`,
                    embeds: [buildBandEmbed(message.guild.id, message.member)],
                    components: buildBandButtons(message.guild.id, message.member)
                });
            }
            if (sub === 'vao') {
                const res = joinBand(message.guild.id, message.member, param);
                if (res.error) return message.reply(res.error);
                return message.reply({
                    content: `✅ Đã gia nhập Ban Nhạc **${res.band.name}**!`,
                    embeds: [buildBandEmbed(message.guild.id, message.member)],
                    components: buildBandButtons(message.guild.id, message.member)
                });
            }
            if (sub === 'conghien') {
                const amount = parseInt(param, 10);
                const res = donateBand(message.guild.id, message.member, amount);
                if (res.error) return message.reply(res.error);
                return message.reply({
                    content: `💎 Cống hiến thành công **${amount.toLocaleString()} 🪙** (+${res.gainedMinutes}p cộng hưởng)!`,
                    embeds: [buildBandEmbed(message.guild.id, message.member)],
                    components: buildBandButtons(message.guild.id, message.member)
                });
            }
            if (sub === 'kick') {
                const target = message.mentions.users.first();
                if (!target) return message.reply('⚠️ Cú pháp: `!bang kick @thanh_vien`');
                const res = kickBandMember(message.guild.id, message.member, target.id);
                if (res.error) return message.reply(res.error);
                return message.reply(`👢 Đã mời <@${res.kickedUserId}> rời khỏi Ban Nhạc **${res.band.name}**.`);
            }
            if (sub === 'roi') {
                const res = leaveBand(message.guild.id, message.member);
                if (res.error) return message.reply(res.error);
                return message.reply(res.message);
            }

            return message.reply({
                embeds: [buildBandEmbed(message.guild.id, message.member)],
                components: buildBandButtons(message.guild.id, message.member)
            });
        }

        if (cmd === 'boss') {
            const boss = spawnBoss(message.guild.id);
            return message.reply({
                embeds: [buildBossEmbed(boss)],
                components: [buildBossButton(false)]
            });
        }

        if (cmd === 'dautruong') {
            const opponent = message.mentions.members.first();
            const bet = extractNumberArg(parts);
            if (!opponent || isNaN(bet)) return message.reply('⚠️ Cú pháp: `!dautruong @doi_thu <tiền_cược>`');
            return message.reply(createArenaChallenge(message.guild.id, message.member, opponent, bet));
        }

        if (cmd === 'pvp') {
            const opponent = message.mentions.members.first();
            const bet = extractNumberArg(parts);
            if (!opponent || isNaN(bet)) return message.reply('⚠️ Cú pháp: `!pvp @doi_thu <tiền_cược>`');
            return message.reply(createPvpChallenge(message.guild.id, message.member, opponent, bet));
        }

        if (cmd === 'chuyenvang') {
            const receiver = message.mentions.members.first();
            const amount = extractNumberArg(parts);
            if (!receiver || isNaN(amount)) return message.reply('⚠️ Cú pháp: `!chuyenvang @nguoi_nhan <số_vàng>`');
            const res = transferGold(message.guild.id, message.member, receiver, amount);
            if (res.error) return message.reply(res.error);
            return message.reply({ embeds: [res.embed] });
        }

        if (cmd === 'taixiu' || cmd === 'tx') {
            const choice = parts[0];
            const bet = extractNumberArg(parts);
            if (!choice || isNaN(bet)) return message.reply('⚠️ Cú pháp: `!tx <tai|xiu> <tiền_cược>`');
            return message.reply(playTaiXiu(message.guild.id, message.member, choice, bet));
        }

        if (cmd === 'baucua' || cmd === 'bc') {
            const pick = parts[0];
            const bet = extractNumberArg(parts);
            if (!pick || isNaN(bet)) return message.reply('⚠️ Cú pháp: `!bc <bau|cua|tom|ca|ga|nai> <tiền_cược>`');
            return message.reply(playBauCua(message.guild.id, message.member, pick, bet));
        }

        if (cmd === 'top') {
            const sortBy = ['gold', 'music'].includes((parts[0] || '').toLowerCase()) ? parts[0].toLowerCase() : 'level';
            return message.reply({ embeds: [buildLeaderboardEmbed(message.guild, sortBy)] });
        }

        if (cmd === 'help' || cmd === 'trogiup') {
            return message.reply({ embeds: [buildHelpEmbed()] });
        }
    } catch (err) {
        console.error('Lỗi xử lý messageCreate:', err);
    }
}

module.exports = { handleMessage };