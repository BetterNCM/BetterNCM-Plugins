/**
 * Native desktop lyrics, driven by the frontend media clock.
 * No audio commands or lyric content storage. GPL-3.0-or-later.
 */
(function (g) {
    "use strict";
    if (g.FP3DirectLyrics) return;
    function create(host) {
        const now = host.now || Date.now;
        let track = null, visible = false, hasLyrics = false, calibration = null;
        let last = null, pending = null, failures = 0, sent = 0, restored = 0, restoreFailed = false;
        let lastAt = -Infinity, epoch = 0, nativeMs = 0, refresh = false;
        function baseline(seconds) {
            if (Number.isFinite(seconds) && seconds >= 0) nativeMs = Math.round(seconds * 1000);
        }
        function send(value, cb) {
            try { return host.originCall("player.setOffset", cb, [value]) !== false; }
            catch (_) { return false; }
        }
        function restore() {
            pending = null;
            if (last !== null && calibration !== null && last !== calibration) {
                const ticket = ++epoch;
                restored++;
                restoreFailed = false;
                if (!send(calibration, ok => {
                    if (epoch === ticket && ok === false) restoreFailed = true;
                })) restoreFailed = true;
            }
            last = null;
            lastAt = -Infinity;
            refresh = false;
        }
        function release() {
            restore();
            failures = 0;
        }
        function failed() {
            if (++failures >= 3) restore();
        }
        function reset(id) {
            release();
            track = id == null ? null : String(id);
            calibration = null;
            hasLyrics = false;
        }
        function windowState(open) {
            if (visible === open) return;
            visible = open;
            if (!open) release();
        }
        function note(name, args) {
            if (name === "winhelper.setNativeWindowShow" && args && args[0] === "desktop_lyrics") {
                windowState(!!args[1]);
                return;
            }
            if (track === null || !args) return;
            const v = args[0];
            if (name === "player.setOffset" && Number.isInteger(v)) {
                // The bridge observes host calls before forwarding them. Our own calls
                // go through originCall and never replace the host calibration here.
                calibration = v;
                last = null;
                failures = 0;
                epoch++;
                pending = null;
            } else if (name === "player.setLyrics" && v && typeof v === "object") {
                if (v.playid && String(v.playid) !== track &&
                    !(host.sameTrack && host.sameTrack(v.playid, track))) {
                    hasLyrics = false;
                    release();
                    return;
                }
                hasLyrics = !!(v.lrc || v.yrc || v.krc);
                if (!hasLyrics) release();
                else refresh = true;
            } else if (name === "player.setLRCEmpty" || name === "player.setMusicOnly" ||
                       name === "player.setLRCDJ" || name === "player.setLRCSlogan") {
                hasLyrics = false;
                release();
            }
        }
        function reason() {
            if (track === null) return "等待前端播放";
            if (!visible) return "等待桌面歌词窗口";
            if (!hasLyrics) return "等待客户端歌词";
            if (calibration === null) return "等待歌词校准";
            if (failures >= 3) return "时间同步失败";
            return last === null ? "等待媒体位置" : "前端同步中";
        }
        function update(landed) {
            if (!visible || track === null || !hasLyrics || calibration === null || failures >= 3) return;
            const t = now();
            // A pre-seek reply must not hold the new position for the 800 ms timeout.
            if (landed) { pending = null; refresh = true; lastAt = -Infinity; }
            if (pending) {
                if (t - pending.at < 800) return;
                pending = null;
                failed();
                if (failures >= 3) return;
            }
            if (t - lastAt >= 0 && t - lastAt < 40) return;
            const seconds = host.position();
            if (!Number.isFinite(seconds) || seconds < 0) return;
            // A just-paused native session may still contribute its own position.
            const target = Math.round(seconds * 1000) + calibration - nativeMs;
            if (target > 2147483647 || target < -2147483648 ||
                (target === last && !failures && !refresh)) return;
            const request = pending = { at: t };
            epoch++;
            refresh = false;
            lastAt = t;
            last = target;
            sent++;
            function ack(ok) {
                if (request !== pending) return;
                pending = null;
                if (ok === false) failed();
                else failures = 0;
            }
            if (!send(target, ack)) ack(false);
        }
        function reapplyCalibration() {
            if (visible && hasLyrics && calibration !== null && last === null) send(calibration, function () {});
        }
        return { note, reset, release, update, windowState, baseline, reapplyCalibration,
            status: () => ({ visible, hasLyrics, calibrated:calibration!==null, sent, restored,
                restoreFailed, failures, pending:!!pending, reason:reason() }) };
    }
    g.FP3DirectLyrics = { create };
})(typeof window === "object" ? window : globalThis);
