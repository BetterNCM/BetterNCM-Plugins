/**
 * fp3-lyrics.js — 桌面歌词兼容桥（FrontendPlay3 3.0.0 引入，3.3.0 改为按需镜像）
 *
 * 问题
 * ----
 * 启用前端播放后，网易云的桌面歌词不工作。原因不是歌词功能坏了，而是**它没有数据源**：
 * 桌面歌词跟的是原生播放器的进度/状态，而 FrontendPlay3 拦截了 `audioplayer.load`，
 * 原生播放器从未真正加载过这首歌 → 原生进度恒为 0 → 歌词停在第 0 句（或干脆空白）。
 *
 * 歌词同步方式
 * --------
 * 1) probe（零副作用）：记录所有经过 bridge 的 `channel.call` / `registerCall` 名字，
 *    用来确认桌面歌词到底吃的是「原生播放器状态」还是「JS 侧事件」。
 *    证据写到 `fp3-lyrics-probe.json`。
 * 2) direct：观察原生窗口、歌词与校准值，用前端媒体时间临时调整原生歌词偏移。
 *    仅在窗口明确开启时同步。无需加载第二份音源，退出时尝试恢复原校准值。
 * 3) mirror：用静音时钟或静音音源给原生播放器提供进度，可按窗口状态启停。
 *
 * 按需镜像怎么判断「歌词窗口开着」
 * --------------------------------
 * 主窗口的钩子看不到歌词窗口（它是独立渲染进程），所以只能靠"证据推断"：
 *
 *   正向证据（出现即认为窗口在用）：
 *     · `player.setDesktopLyricTopMost`，翻译、罗马音、横排开关不代表窗口可见性
 *     · 任何名字里带 desktop + lyric 且带 show/visible/display 语意的调用
 *     · 反向回调实际触发（歌词窗口 → 主窗口）：`player.ondesktoplyricaction` / `player.ondesktopmousewheel`
 *       —— 用户点了歌词窗口（锁定/拖动/滚轮）才可能出现，等于"窗口活着"的心跳
 *     · `winhelper.setNativeWindowShow(name, visible)` 且 name 里带 lyric
 *   反向证据（出现即认为窗口已关）：
 *     · 上述调用里布尔参数为 false，或名字里带 close/hide/exit/quit/destroy
 *
 * 三种状态：open / closed / **unknown**。
 * `unknown`（本次会话从没见过任何证据）时**保守镜像**——宁可多花一点内存，也不能让
 * 用户的歌词突然不动。一旦见过证据，就按证据走；`idleTtlMs` 内无刷新则回到 closed。
 *
 * 降本措施（不依赖上面的判断，始终生效）
 * --------------------------------------
 * - 低码率：镜像前把 `audioInfo` 的 `soundQuality` / `bitrate` / `playbrt` 降到 standard
 *   （客户端已把 URL 解析好时降不动，会如实报告 `lowQualityApplied:false`）
 * - 长暂停自动停镜像（`pauseStopMs`），恢复播放时按需重建
 * - seek 转发节流（`seekThrottleMs`），完成拖动后再按前端实际位置校正
 * - `stopMirror()` 立刻释放引用（不持有音频对象）
 *
 * 安全边界
 * --------
 * - mirror 期间原生音量为 0；停止镜像 / 禁用插件 / 原生回退时立刻恢复原音量并暂停原生。
 * - 任何一步失败只记日志，绝不影响前端播放（宁可歌词不显示，也不能把声音搞没）。
 *
 * License: GPL-3.0-or-later
 */
(function (g) {
    "use strict";

    if (g.FP3Lyrics && g.FP3Lyrics.version) return;

    var VERSION = "2.1.0";
    var MODES = ["off", "probe", "direct", "mirror"];
    var POLICIES = ["always", "on-demand"];
    var CLOCK_RATE = 8000;            // 静音时钟 WAV：8kHz / 单声道 / 8bit PCM
    var MAX_CLOCK_SEC = 1800;         // 超过 30 分钟的歌回退原音频镜像（文件最大约 14.4MB）
    var CLOCK_FILE_KEY = "fp3.lastClockFile";
    var CLOCK_REMOVE_DELAYS = [120, 250, 500, 1000, 2000];
    var NATIVE_GUARD_MS = 1500;

    function noop() { }

    // Only the desktop renderer gets the copy. Preserve line text, metadata,
    // unpaired/ambiguous timestamps and all original word-level timing.
    function desktopRows(payload) {
        if (!payload || typeof payload.lrc !== "string" || payload.lrc.length > 1048576) return payload;
        var copy = null, anchors = [];
        var tag = /^([ \t]*)\[(\d{1,3}):([0-5]\d)(?:\.(\d{1,3}))?\]/gm;
        function stamp(min, sec, digits) {
            return (Number(min) * 60 + Number(sec)) * 1000 + Number((digits || "").padEnd(3, "0"));
        }
        function format(ms) {
            return "[" + String(Math.floor(ms / 60000)).padStart(2, "0") + ":" +
                String(Math.floor(ms / 1000) % 60).padStart(2, "0") + "." + String(ms % 1000).padStart(3, "0") + "]";
        }
        function nearest(ms) {
            var lo = 0, hi = anchors.length;
            while (lo < hi) {
                var m = (lo + hi) >> 1;
                if (anchors[m] < ms) lo = m + 1;
                else hi = m;
            }
            var before = anchors[lo - 1], after = anchors[lo];
            if (after === ms) return ms;
            var left = ms - before <= 250, right = after - ms <= 250;
            if (left === right) return ms;
            return left ? before : after;
        }
        ["lrc", "tlrc", "romalrc"].forEach(function (key) {
            var source = payload[key];
            if (typeof source !== "string" || source.length > 1048576 || !source ||
                (key !== "lrc" && anchors && !anchors.length)) return;
            var times = [];
            source.replace(tag, function (_, prefix, min, sec, digits) {
                times.push(stamp(min, sec, digits));
                return _;
            });
            if (!times.length) return;
            var sorted = times.every(function (ms, i) { return !i || ms > times[i - 1]; });
            if (/\[offset:|\][ \t]*\[\d+:/i.test(source)) return;
            // Repeated timestamps (e.g. credits or empty lines) can still use a
            // common precision, but are not candidates for fuzzy alignment.
            if (key === "lrc") anchors = sorted ? times : null;
            var aligned = key !== "lrc" && anchors && sorted ? times.map(nearest) : times;
            // Never merge two lines, even when the translation has an extra verse.
            if (aligned.some(function (ms, i) { return i && ms <= aligned[i - 1]; })) aligned = times;
            var i = 0;
            var next = source.replace(tag, function (_, prefix) { return prefix + format(aligned[i++]); });
            if (next !== source) {
                if (!copy) copy = Object.assign({}, payload);
                copy[key] = next;
            }
        });
        return copy || payload;
    }

    /** 会话内唯一的镜像状态机（同一页面只有一个实例） */
    function create(host) {
        var H = host || {};
        var log = H.log || noop;
        var emit = H.emit || noop;
        var now = H.now || function () { return Date.now(); };
        var cfg = H.cfg || function () { return {}; };
        var call = H.originCall || null;          // channel.call 原件（绕过我们自己的钩子）
        var direct = g.FP3DirectLyrics && call && H.getPosition ? g.FP3DirectLyrics.create({
            position: H.getPosition, originCall: call, now: now, sameTrack: idFamily
        }) : null;
        var currentRows = null, landingTimer = null;
        function cancelLanding() {
            if (landingTimer !== null) clearTimer(landingTimer);
            landingTimer = null;
        }
        function clearRows() {
            cancelLanding();
            currentRows = null;
        }
        function syncDirect(landed) {
            if (direct && !st.mirroring && c().mode === "direct") direct.update(landed);
        }
        function landed() {
            cancelLanding();
            var mode = c().mode;
            if (mode !== "mirror" && mode !== "direct") return;
            var pos = H.getPosition && H.getPosition();
            if (!Number.isFinite(pos) || pos < 0) return;
            if (mode === "direct") syncDirect(true);
            if (mode === "mirror" && st.mirroring && st.mirrorPair) {
                var ck = st.clock;
                if (ck.enabled && ck.phase !== "playing") ck.pendingSeek = pos;
                else if (st.seekPending || st.lastTarget == null || now() - st.lastSeekAt >= 160 ||
                    Math.abs(st.lastTarget - pos) > 0.08) {
                    forwardSeek([st.mirrorPair[0], "fp3clock-" + (++st.clockSeq), pos], 0);
                }
            }
            refreshRows(mode);
        }
        function refreshRows(mode) {
            // Reload both rows in one call only after a drag settles. Otherwise
            // a paused desktop window can keep the translation from before the jump.
            if (!currentRows || !st.window.open) return;
            cancelLanding();
            landingTimer = setTimer(function () {
                landingTimer = null;
                if (!currentRows || !st.window.open || mode !== c().mode ||
                    !Number.isFinite(H.getPosition())) return;
                if (mode === "mirror" && !st.mirroring) return;
                if (mode === "direct" && (!direct || !direct.status().calibrated || direct.status().failures >= 3)) return;
                if (!safeCall("player.setLyrics", currentRows)) return;
                if (mode === "direct") syncDirect(true);
                else if (direct) direct.reapplyCalibration();
            }, 90);
        }
        var setTimer = H.setTimeout || function (fn, ms) { return setTimeout(fn, ms); };
        var clearTimer = H.clearTimeout || function (t) { clearTimeout(t); };

        var st = {
            mode: "probe",
            mirroring: false,
            mirroredId: null,
            mirrorPair: null,
            mutedNative: false,
            nativeGuardUntil: 0,
            removeJobs: Object.create(null),
            startedAt: 0,
            requestedAt: 0,
            native: { load: 0, progress: 0, playState: 0, seek: 0, lastProgressAt: 0, lastEventAt: 0 },
            lastError: null,
            calls: Object.create(null),           // name -> 次数
            registers: Object.create(null),       // name -> 次数
            shapes: Object.create(null),          // name -> 客户端真实用过的参数形状（id0/id1/types）
            lyricNames: [],                       // 名字里带 lyric 的条目
            forwards: 0,
            // ---- 3.3.0：按需镜像 ----
            window: {
                seen: false,        // 本次会话是否见过任何歌词窗口证据
                open: false,        // 推断的窗口状态（仅 seen=true 时有意义）
                lastAt: 0,          // 最近一次证据时间
                reason: "init",     // 最近一次状态变化的来源，便于诊断
                pinned: null,       // 手动钉住：true=强制镜像 / false=强制停 / null=跟随证据
                assumedClosed: false, // 无证据宽限期用完了 → 当作窗口没开，不再自动重建
                events: []          // 最近 20 条证据（诊断用）
            },
            lastLoad: null,       // { audioId, info, args, at } —— 长暂停后重建镜像要用
            lowQualityApplied: false,
            seekPending: null,
            seekTimer: 0,
            pauseTimer: 0,
            pausedAt: 0,
            buffering: false,
            drift: { ms: null, since: null, corrections: 0, next: 0 },
            mirrorRestarts: 0,
            lastStopReason: null,
            // ---- 2.1.0：静音时钟镜像 ----
            clockSeq: 0,
            clockTicket: 0,
            prevClockPath: null,
            clock: {
                enabled: false,
                phase: "idle",        // idle | preparing | loading | ready | playing | legacy
                ticket: 0,
                audioId: null,
                info: null,
                args: null,
                pair: null,
                path: null,
                bytes: 0,
                seconds: 0,
                durationMs: 0,
                playArgs: null,
                pendingSeek: null,
                playing: false,
                paused: false,
                startedAt: 0,
                loadAt: 0,
                playAt: 0,
                fallback: null,
                reason: null
            }
        };

        function c() {
            var v = cfg() || {};
            var m = String(v.mode || "probe");
            if (MODES.indexOf(m) < 0) m = "probe";
            var p = String(v.mirrorPolicy || "on-demand");
            if (POLICIES.indexOf(p) < 0) p = "on-demand";
            var lq = v.lowQuality !== false;
            var ttl = Number(v.idleTtlMs);
            if (!isFinite(ttl) || ttl <= 0) ttl = 30 * 60 * 1000;
            var ps = Number(v.pauseStopMs);
            if (!isFinite(ps) || ps < 0) ps = 90 * 1000;
            var sk = Number(v.seekThrottleMs);
            if (!isFinite(sk) || sk < 0) sk = 200;
            // 从未见过任何窗口证据时，保守镜像只维持这么久；过期就释放第二遍解码。
            // 0 = 关闭这条保护（一直保守镜像），负值同样视为关闭。
            var ut = Number(v.unknownTtlMs);
            if (!isFinite(ut)) ut = 60 * 1000;
            return {
                mode: m,
                policy: p,
                muteNative: v.muteNative !== false,
                lowQuality: lq,
                silentClock: v.silentClock !== false,
                idleTtlMs: ttl,
                pauseStopMs: ps,
                seekThrottleMs: sk,
                unknownTtlMs: ut
            };
        }

        function safeCall(name, args) {
            if (!call) return false;
            try {
                return call(name, noop, args || []) !== false;
            } catch (e) {
                st.lastError = String((e && e.message) || e);
                log("warn", "lyrics mirror: " + name + " 失败：" + st.lastError);
                return false;
            }
        }

        // ==================================================================
        // 一、观测（probe）+ 窗口证据识别
        // ==================================================================
        var OPEN_HINT = /(desktop)?lyric.*(show|visible|display|open|topmost)|show.*lyric|setDesktopLyricTopMost/i;
        var CLOSE_HINT = /(close|hide|exit|quit|destroy|dismiss)/i;
        var LYRIC_WINDOW_ACTION = /ondesktoplyric|ondesktopmousewheel/i;

        function pushEvent(kind, name, detail) {
            var ev = { at: now(), kind: kind, name: name, detail: detail || null };
            st.window.events.push(ev);
            if (st.window.events.length > 20) st.window.events.shift();
            return ev;
        }

        /**
         * 设置窗口状态。只做"证据 → 状态"的映射，不触发镜像启停（由 bridge 的 tick 收敛）。
         * @param {boolean} open
         * @param {string} reason
         */
        function setWindowState(open, reason) {
            var w = st.window;
            var changed = (w.seen === false) || (w.open !== open);
            w.seen = true;
            w.assumedClosed = false;
            w.open = open === true;
            w.lastAt = now();
            w.reason = String(reason || "evidence");
            // Presentation toggles such as showTranslateLyric(false) do not close the window.
            if (direct && /^(action:|action-close:|setNativeWindowShow:desktop_lyrics$)/i.test(w.reason)) {
                direct.windowState(w.open);
            }
            if (changed) {
                log("info", "lyrics window: " + (w.open ? "open" : "closed") + "（" + w.reason + "）");
                emit("lyricWindowState", { open: w.open, reason: w.reason });
            }
            return changed;
        }

        /** 从一次调用/注册的"名字 + 参数"里抽出窗口可见性证据 */
        function inspectWindowEvidence(name, args) {
            if (typeof name !== "string") return;
            if (/^player\.(showTranslateLyric|showHorizontalLyric|showRomaLyric)$/i.test(name)) return;
            var lowered = name.toLowerCase();
            var isLyric = /lyric/.test(lowered);
            var isWindowAction = LYRIC_WINDOW_ACTION.test(name);

            // 歌词窗口 → 主窗口的动作/滚轮：说明窗口活着（用户正在用）
            if (isWindowAction) {
                setWindowState(true, "action:" + name);
                pushEvent("open", name);
                // 动作负载若明显是关闭/退出，则判为关闭
                try {
                    var blob = JSON.stringify(args && args.length ? args : []);
                    if (CLOSE_HINT.test(blob) && !/unlock|lock/i.test(blob)) {
                        setWindowState(false, "action-close:" + name);
                        pushEvent("close", name, blob.slice(0, 80));
                    }
                } catch (e) { /* ignore */ }
                return;
            }

            if (!isLyric) {
                // winhelper.setNativeWindowShow("某窗口", true/false)
                if (/setnativewindowshow/i.test(lowered) && args && args.length >= 2) {
                    var winName = String(args[0] == null ? "" : args[0]);
                    if (/lyric|desktop/i.test(winName)) {
                        var vis = !!args[1];
                        setWindowState(vis, "setNativeWindowShow:" + winName);
                        pushEvent(vis ? "open" : "close", name, winName);
                    }
                }
                return;
            }

            // 名字里带 lyric 的普通调用
            if (OPEN_HINT.test(name)) {
                // 可能带显式可见性布尔（少数版本）：args 里最后一个 boolean 说了算
                var explicit = lastBoolean(args);
                if (explicit === false) {
                    setWindowState(false, "explicit-false:" + name);
                    pushEvent("close", name);
                } else {
                    setWindowState(true, "call:" + name);
                    pushEvent("open", name);
                }
                return;
            }
            if (/lyric/.test(lowered) && CLOSE_HINT.test(name)) {
                setWindowState(false, "call-close:" + name);
                pushEvent("close", name);
                return;
            }
            // 其它 lyric 名字（setLyrics / showTranslateLyric ...）也说明"歌词体系在用"，
            // 但不足以证明窗口开着；只记录不判定，避免每首歌都误判成 open。
            pushEvent("seen", name);
        }

        function lastBoolean(args) {
            if (!args || !args.length) return null;
            for (var i = args.length - 1; i >= 0; i--) {
                if (typeof args[i] === "boolean") return args[i];
            }
            return null;
        }

        function noteCall(name, args) {
            if (typeof name !== "string") return;
            var forward;
            if (name === "player.setLyrics") {
                clearRows();
                var data = args && args[0], mode = c().mode;
                if (data && st.lastLoad && (mode === "direct" || mode === "mirror") &&
                    (!data.playid || idFamily(data.playid, st.lastLoad.audioId)) &&
                    (data.lrc || data.yrc || data.krc)) {
                    var rows = desktopRows(data);
                    if (rows !== data) {
                        forward = Array.prototype.slice.call(args);
                        forward[0] = rows;
                    }
                    if (rows.tlrc || rows.romalrc) {
                        currentRows = Array.prototype.slice.call(args);
                        currentRows[0] = Object.assign({}, rows);
                    }
                }
            } else if (/^player\.(setLRCEmpty|setMusicOnly|setLRCDJ|setLRCSlogan)$/.test(name)) clearRows();
            if (direct && name.indexOf("player.") === 0) direct.note(name, args);
            st.calls[name] = (st.calls[name] || 0) + 1;
            // 记下客户端真实用过的参数形状：原生播放器的 id 是主窗口给的串，
            // 光靠 audioId 猜不出来 —— 见过一次就不用猜了。
            if (args && args.length && /^audioplayer\.(load|setVolume|play|seek|pause|stop)$/.test(name)) {
                try {
                    var shape = [];
                    for (var i = 0; i < Math.min(args.length, 4); i++) {
                        shape.push(typeof args[i]);   // 只留类型，不存音频对象本体
                    }
                    st.shapes[name] = { types: shape, id0: args[0], id1: (typeof args[1] === "string" ? args[1] : null) };
                } catch (e) { /* ignore */ }
            }
            if (/lyric/i.test(name) && st.lyricNames.indexOf(name) < 0) {
                st.lyricNames.push(name);
                log("info", "lyrics probe: 发现歌词相关命令 " + name);
                emit("lyricCommandSeen", { name: name });
            }
            try { inspectWindowEvidence(name, args); } catch (e) { /* ignore */ }
            return forward;
        }

        function noteRegister(name) {
            if (typeof name !== "string") return;
            st.registers[name] = (st.registers[name] || 0) + 1;
            if (/lyric/i.test(name) && st.lyricNames.indexOf(name) < 0) {
                st.lyricNames.push(name);
                log("info", "lyrics probe: 发现歌词相关注册 " + name);
                emit("lyricCommandSeen", { name: name });
            }
            // 注册只表示主窗口订阅了事件；实际回调才是窗口活动证据。
        }

        /** 给用户/诊断用：把观测结果写盘（由调用方提供 writer，避免耦合 core） */
        function clockSnapshot() {
            var k = st.clock || {};
            return {
                enabled: !!k.enabled,
                phase: k.phase || "idle",
                seconds: k.seconds || 0,
                durationMs: k.durationMs || 0,
                playing: !!k.playing,
                paused: !!k.paused,
                fallback: k.fallback || null,
                path: k.path || null
            };
        }

        function probeSnapshot() {
            var callList = Object.keys(st.calls).sort();
            var regList = Object.keys(st.registers).sort();
            return {
                time: new Date().toISOString(),
                version: VERSION,
                mode: c().mode,
                policy: c().policy,
                mirroring: st.mirroring,
                mirroredId: st.mirroredId,
                mutedNative: st.mutedNative,
                lowQualityApplied: st.lowQualityApplied,
                clock: clockSnapshot(),
                mirrorRestarts: st.mirrorRestarts,
                lastStopReason: st.lastStopReason,
                window: windowSnapshot(),
                lyricNames: st.lyricNames.slice(),
                callNames: callList,
                registerNames: regList,
                callCounts: st.calls,
                registerCounts: st.registers,
                sync: { errorMs: st.drift.ms, corrections: st.drift.corrections },
                mirrorHealth: mirrorHealth(),
                direct: direct ? direct.status() : null,
                hint: c().mode === "direct" ? mirrorReason() :
                    "直驱随前端进度更新歌词偏移，兼容镜像依赖原生播放器状态。"
            };
        }

        function windowSnapshot() {
            var w = st.window;
            return {
                seen: w.seen,
                open: w.open,
                pinned: w.pinned,
                assumedClosed: w.assumedClosed,
                reason: w.reason,
                lastAt: w.lastAt,
                idleMs: w.lastAt ? (now() - w.lastAt) : -1,
                events: w.events.slice(-8)
            };
        }

        // ==================================================================
        // 二、按需镜像决策
        // ==================================================================
        /** 窗口状态是否"过期"（曾见过证据，但太久没刷新） */
        function windowStale() {
            var w = st.window;
            if (!w.seen) return false;
            if (!w.lastAt) return false;
            return (now() - w.lastAt) > c().idleTtlMs;
        }

        /**
         * 现在该不该镜像？
         * unknown（从未见过证据）→ 保守放行（true），宁可多花内存也别让歌词坏掉。
         */
        function shouldMirror() {
            var o = c();
            if (o.mode !== "mirror") return false;
            if (st.window.pinned === true) return true;
            if (st.window.pinned === false) return false;
            if (o.policy === "always") return true;
            var w = st.window;
            if (!w.seen) return !w.assumedClosed;  // 从没见过证据：先保守放行，宽限期过后不再镜像
            if (windowStale()) return false;       // 证据过期 → 认为窗口已关
            return w.open === true;
        }

        /** 一句话解释当前为什么镜像/不镜像（UI 与自检都用） */
        function mirrorReason() {
            var o = c();
            if (o.mode === "direct") return direct ? direct.status().reason : "同步模块不可用";
            if (o.mode !== "mirror") return "模式为 " + o.mode + "，不镜像";
            if (st.window.pinned === true) return "已手动钉住为开启";
            if (st.window.pinned === false) return "已手动钉住为关闭";
            if (o.policy === "always") return "策略为 always，始终镜像";
            var w = st.window;
            if (!w.seen) {
                if (w.assumedClosed) {
                    return "一直没有歌词窗口的证据，已停止镜像省内存（要恢复请点『强制镜像』或把策略改成 always）";
                }
                return "未检测到歌词窗口证据，保守镜像（" + Math.round(o.unknownTtlMs / 1000)
                    + " 秒内没有证据就会自动停掉以省内存）";
            }
            if (windowStale()) return "歌词窗口证据已过期（>" + Math.round(o.idleTtlMs / 60000) + " 分钟），已停镜像";
            return w.open ? "歌词窗口在用（" + w.reason + "），镜像中" : "歌词窗口已关（" + w.reason + "），不镜像";
        }

        // ==================================================================
        // 三、mirror
        // ==================================================================
        // 原生 setVolume / play 的第二个参数不是"再传一次 id"，
        // 而是主窗口给的那个 id 串（形如 "12345|url|mp3|..."）。乱造就可能被原生忽略，
        // 所以这里直接复用 audioplayer.load 的原始 args。
        function pairFrom(loadArgs, audioId) {
            var shaped = st.shapes && st.shapes["audioplayer.setVolume"];
            if (shaped && shaped.id0 != null) {
                return [shaped.id0, shaped.id1 != null ? shaped.id1 : String(shaped.id0)];
            }
            var a = loadArgs || [];
            var id0 = a.length > 0 && a[0] != null ? a[0] : audioId;
            var id1 = a.length > 1 && a[1] != null ? a[1] : null;
            if (id1 && typeof id1 === "object") id1 = null;
            return [id0, id1 == null ? String(id0) : id1];
        }

        /**
         * 3.3.0：镜像用"最低码率"。
         * 真实 audioInfo 形状（实测）：{ type, path, bitrate, songId, playbrt, soundQuality, destLevel, ... }
         * 降档只在"客户端还没把 URL 解析好"时有效：若已经带了 musicurl / url，
         * 流已经是那个码率了，这里改字段不会改变实际码率 —— 会如实返回 applied:false。
         */
        function lowQualityInfo(info) {
            // 客户端已经把 URL 解析好 = 码率已经定死在那个流上，改字段只会让两边不一致，
            // 所以这种情况**一个字段都不动**（也不谎报"已降码率"）。
            if (info && (info.musicurl || info.url || info.playUrl)) {
                return { info: info, applied: false, reason: "url-resolved" };
            }
            var out;
            try { out = JSON.parse(JSON.stringify(info)); } catch (e) { return { info: info, applied: false }; }
            var changed = false;
            var downgrade = function (v) {
                return typeof v === "string" && /hires|lossless|exhigh|higher|sky|jymaster|master|dolby|atmos/i.test(v);
            };
            if (downgrade(out.soundQuality)) { out.soundQuality = "standard"; changed = true; }
            if (downgrade(out.bitrate)) { out.bitrate = "standard"; changed = true; }
            if (typeof out.playbrt === "number" && out.playbrt > 128) { out.playbrt = 128; changed = true; }
            if (typeof out.playbrt === "string" && downgrade(out.playbrt)) { out.playbrt = "128000"; changed = true; }
            if (out.destLevel && downgrade(out.destLevel)) { out.destLevel = ""; changed = true; }
            return { info: out, applied: changed, reason: changed ? "downgraded" : "no-quality-field" };
        }

        // ==================================================================
        // 三·二、静音时钟镜像（2.1.0）
        // 原生播放器只播放运行时生成的静音 WAV，用自己的时钟驱动桌面歌词；
        // 真实歌曲只由前端解码一次，不再重复解码原曲。
        // ==================================================================
        function clockSeconds(info) {
            if (!info) return 0;
            var ms = Number(info.songDuration);
            if (!isFinite(ms) || ms <= 0) ms = Number(info.duration);
            if (!isFinite(ms) || ms <= 0) return 0;
            var sec = Math.ceil(ms / 1000) + 5;   // 多留 5 秒，避免结尾提前停住
            if (sec > MAX_CLOCK_SEC) return 0;
            return sec;
        }

        function clockWriter() {
            var fs = g.betterncm && g.betterncm.fs;
            if (!fs || typeof fs.writeFile !== "function") return null;
            return function (path, buf) {
                return fs.writeFile(path, new g.Blob([buf]));
            };
        }

        function clockDir() {
            try {
                if (g.FP3Core && typeof g.FP3Core.dataDir === "function") {
                    var d = g.FP3Core.dataDir();
                    if (typeof d === "string" && d) return d;
                }
            } catch (e) { /* ignore */ }
            try {
                if (g.betterncm_native && g.betterncm_native.app && typeof g.betterncm_native.app.datapath === "function") {
                    var p = g.betterncm_native.app.datapath();
                    if (typeof p === "string" && p) return p;
                }
            } catch (e) { /* ignore */ }
            try {
                if (g.betterncm && g.betterncm.app && typeof g.betterncm.app.getDataPath === "function") {
                    var q = g.betterncm.app.getDataPath();
                    if (typeof q === "string" && q) return q;
                }
            } catch (e) { /* ignore */ }
            return "";
        }

        function putAscii(u8, off, s) {
            for (var i = 0; i < s.length; i++) u8[off + i] = s.charCodeAt(i) & 0xff;
        }

        function buildSilentWav(sec) {
            var samples = Math.max(1, Math.ceil(sec * CLOCK_RATE));
            var buf = new ArrayBuffer(44 + samples);
            var dv = new DataView(buf);
            var u8 = new Uint8Array(buf);
            putAscii(u8, 0, "RIFF");
            dv.setUint32(4, 36 + samples, true);
            putAscii(u8, 8, "WAVE");
            putAscii(u8, 12, "fmt ");
            dv.setUint32(16, 16, true);
            dv.setUint16(20, 1, true);          // PCM
            dv.setUint16(22, 1, true);          // mono
            dv.setUint32(24, CLOCK_RATE, true);
            dv.setUint32(28, CLOCK_RATE, true); // byteRate = sampleRate * blockAlign
            dv.setUint16(32, 1, true);          // blockAlign
            dv.setUint16(34, 8, true);          // bitsPerSample
            putAscii(u8, 36, "data");
            dv.setUint32(40, samples, true);
            if (u8.fill) u8.fill(128, 44);
            else { for (var j = 44; j < u8.length; j++) u8[j] = 128; }
            return buf;
        }

        function clockInfo(orig, path, bytes, durationMs) {
            var info = {};
            try { info = JSON.parse(JSON.stringify(orig || {})); } catch (e) { info = {}; }
            delete info.musicurl;
            delete info.url;
            delete info.playUrl;
            delete info.playInfoStr;
            delete info.extHeader;
            delete info.playbrt;
            delete info.expireTime;
            delete info.dfsId;
            info.type = 0;
            info.path = path;
            info.fileSize = bytes;
            info.md5 = "silence";
            info.audioFormat = "wav";
            info.songDuration = String(durationMs);
            info.soundQuality = "standard";
            info.level = "standard";
            info.br = "128000";
            info.bitrate = 128;
            return info;
        }

        function rememberClockFile(path) {
            try {
                if (g.localStorage && path) g.localStorage.setItem(CLOCK_FILE_KEY, String(path));
            } catch (e) { /* ignore */ }
        }

        function forgetClockFile(path) {
            try {
                if (!g.localStorage) return;
                if (!path || g.localStorage.getItem(CLOCK_FILE_KEY) === String(path)) {
                    g.localStorage.removeItem(CLOCK_FILE_KEY);
                }
            } catch (e) { /* ignore */ }
        }

        /**
         * 删除静音时钟 WAV。Windows 上原生播放器刚收到 stop 时文件句柄可能还没释放，
         * 所以失败后按退避节奏重试；最终成功才清掉 localStorage 里的待清理记录。
         */
        function removeClockFile(path) {
            if (!path) return;
            var fs = g.betterncm && g.betterncm.fs;
            if (!fs || typeof fs.remove !== "function") return;
            path = String(path);
            if (st.removeJobs[path]) return;
            var job = { path: path, attempt: 0, timer: 0 };
            st.removeJobs[path] = job;

            function finish(ok, err) {
                if (ok) {
                    delete st.removeJobs[path];
                    forgetClockFile(path);
                    return;
                }
                if (job.attempt < CLOCK_REMOVE_DELAYS.length) {
                    var delay = CLOCK_REMOVE_DELAYS[job.attempt++];
                    job.timer = setTimer(function () {
                        job.timer = 0;
                        attempt();
                    }, delay);
                    return;
                }
                delete st.removeJobs[path];
                log("warn", "lyrics mirror: 删除静音时钟文件失败（" + path + "）："
                    + String((err && err.message) || err || "unknown"));
            }

            function attempt() {
                var r;
                try {
                    r = fs.remove(path);
                } catch (e) {
                    finish(false, e);
                    return;
                }
                if (r && typeof r.then === "function") {
                    r.then(function (out) {
                        if (out === false) finish(false, new Error("remove returned false"));
                        else finish(true);
                    }, function (err) { finish(false, err); });
                } else if (r === false) {
                    finish(false, new Error("remove returned false"));
                } else {
                    finish(true);
                }
            }
            attempt();
        }

        /** 启动时清理上次进程退出/崩溃遗留的时钟文件（记录在 localStorage） */
        function cleanupStaleClock() {
            var stored = null;
            try {
                if (g.localStorage) stored = g.localStorage.getItem(CLOCK_FILE_KEY);
            } catch (e) { stored = null; }
            if (stored && (!st.clock || st.clock.path !== stored)) removeClockFile(stored);

            // localStorage 只记得最近一个路径；旧版本或异常退出留下的文件按文件名一并扫掉。
            var fs = g.betterncm && g.betterncm.fs;
            var dir = clockDir();
            if (!dir || !fs || typeof fs.readDir !== "function") return;
            try {
                function processListing(entries) {
                    if (!entries || typeof entries.length !== "number") return;
                    for (var i = 0; i < entries.length; i++) {
                        var p = entries[i];
                        if (typeof p !== "string") continue;
                        var name = p.replace(/\\/g, "/");
                        name = name.substring(name.lastIndexOf("/") + 1);
                        if (!/^fp3-clock-[\d.]+-\d+\.wav$/i.test(name)) continue;
                        if (st.clock && st.clock.path && String(st.clock.path).toLowerCase() === p.toLowerCase()) continue;
                        removeClockFile(p);
                    }
                }
                var listing = fs.readDir(dir);
                if (listing && typeof listing.then === "function") listing.then(processListing, noop);
                else processListing(listing);
            } catch (e) { /* ignore */ }
        }

        function idFamily(a, b) {
            if (a == null || b == null) return false;
            var x = String(a), y = String(b);
            if (x === y) return true;
            var xb = x.split("|")[0], yb = y.split("|")[0];
            return !!(xb && yb && (xb === yb || xb.indexOf(yb + "_") === 0 || yb.indexOf(xb + "_") === 0));
        }

        /** 静音时钟需要的 play id 串来自客户端最近一次 audioplayer.play；没有则退回 load 参数 */
        function validPlayPairFrom(audioId, loadArgs) {
            var shaped = st.shapes && st.shapes["audioplayer.play"];
            if (shaped && shaped.id0 != null && shaped.id0 !== "" && idFamily(shaped.id0, audioId)) {
                return [shaped.id0, shaped.id1 != null && shaped.id1 !== "" ? shaped.id1 : String(shaped.id0)];
            }
            var a = loadArgs || [];
            if (a.length >= 2 && typeof a[1] === "string" && a[1] !== "") {
                var id0 = (a[0] != null && a[0] !== "") ? a[0] : audioId;
                return [id0, a[1]];
            }
            return null;
        }

        function playPairFrom(audioId, loadArgs) {
            return validPlayPairFrom(audioId, loadArgs) || [audioId, String(audioId)];
        }

        function resetClock(reason) {
            st.clockTicket = (st.clockTicket | 0) + 1;
            if (st.clock && st.clock.path && st.clock.path !== st.prevClockPath) {
                st.prevClockPath = st.clock.path;
            }
            st.clock = {
                enabled: false, phase: "idle", ticket: st.clockTicket,
                audioId: null, info: null, args: null, pair: null,
                path: null, bytes: 0, seconds: 0, durationMs: 0,
                playArgs: null, pendingSeek: null, playing: false, paused: false,
                startedAt: 0, loadAt: 0, playAt: 0, fallback: null, reason: reason || null
            };
        }

        function startClockPlayback() {
            var ck = st.clock;
            if (!ck || !ck.enabled || !st.mirroring || ck.phase !== "ready") return false;
            if (st.pausedAt || st.buffering) return false;
            var pa = (ck.playArgs && ck.playArgs.length >= 2)
                ? [ck.playArgs[0], ck.playArgs[1]]
                : validPlayPairFrom(ck.audioId, ck.args);
            if (!pa || pa[0] == null || pa[0] === "") {
                log("info", "lyrics mirror: 静音时钟已加载，等待客户端 play 参数");
                return false;
            }
            ck.playArgs = pa;
            ck.pair = [pa[0], pa[1]];
            ck.playing = true;
            ck.paused = false;
            ck.phase = "playing";
            ck.playAt = now();
            st.mirrorPair = [pa[0], pa[1]];
            st.mirroredId = pa[0];
            var o = c();
            if (o.muteNative) {
                st.mutedNative = safeCall("audioplayer.setVolume", [pa[0], pa[1], 0]);
                if (st.mutedNative) st.nativeVolume = 0;
            }
            var ok = safeCall("audioplayer.play", [pa[0], pa[1]]);
            if (!ok) {
                st.lastError = "clock play failed";
                log("warn", "lyrics mirror: 静音时钟 play 失败");
            }
            log("info", "lyrics mirror: 静音时钟开始播放（id=" + pa[0] + "）");
            emit("lyricsClock", { phase: "playing" });
            var pos = H.getPosition ? H.getPosition() : null;
            if (!Number.isFinite(pos) || pos < 0) pos = ck.pendingSeek;
            ck.pendingSeek = null;
            if (isFinite(pos) && pos > 0) {
                var seekId = "fp3clock-" + (++st.clockSeq);
                safeCall("audioplayer.seek", [pa[0], seekId, pos]);
                st.lastSeekAt = now();
                log("info", "lyrics mirror: 静音时钟 seek 到 " + pos.toFixed(2) + "s");
            }
            return true;
        }

        /** 桥接层在镜像期间收到原生 onLoad 时调用（args 是原生回调参数） */
        function handleClockNativeLoad(args) {
            var ck = st.clock;
            if (!ck || !ck.enabled || ck.phase !== "loading") return;
            var a = args && typeof args.length === "number" ? args : [];
            var payload = null;
            for (var i = 0; i < a.length; i++) {
                if (a[i] && typeof a[i] === "object") { payload = a[i]; break; }
            }
            if (!payload) return;   // 没有结果负载就不擅自播放，等下一次 onLoad
            var code = payload.code != null ? payload.code : payload.errorCode;
            if (code != null && Number(code) !== 0) {
                log("warn", "lyrics mirror: 静音时钟 onLoad 失败（code=" + code + "），回退原音频镜像");
                fallbackClockToLegacy(ck.ticket, "load-code-" + code);
                return;
            }
            ck.phase = "ready";
            ck.loadAt = now();
            log("info", "lyrics mirror: 静音时钟 onLoad 成功（duration="
                + (payload.duration != null ? payload.duration : "?") + "s）");
            startClockPlayback();
        }

        function fallbackClockToLegacy(ticket, reason) {
            if (ticket !== st.clockTicket || !st.mirroring) return false;
            var ck = st.clock;
            if (!ck || !ck.enabled) return false;
            var o = c();
            var pack = o.lowQuality ? lowQualityInfo(ck.info) : { info: ck.info, applied: false };
            st.lowQualityApplied = pack.applied;
            ck.enabled = false;
            ck.phase = "legacy";
            ck.fallback = String(reason || "silent-failed");
            var okLoad = safeCall("audioplayer.load", [ck.audioId, pack.info]);
            if (!okLoad) {
                st.lastError = "legacy fallback load failed";
                st.mirroring = false;
                st.lastStopReason = "mirror-load-failed";
                log("warn", "lyrics mirror: 回退原音频镜像也失败（load）");
                return false;
            }
            var pa = (ck.playArgs && ck.playArgs.length >= 2)
                ? [ck.playArgs[0], ck.playArgs[1]]
                : (validPlayPairFrom(ck.audioId, ck.args) || pairFrom(ck.args, ck.audioId));
            if (o.muteNative && !st.mutedNative) {
                st.mutedNative = safeCall("audioplayer.setVolume", [pa[0], pa[1], 0]);
                if (st.mutedNative) st.nativeVolume = 0;
            }
            st.mirrorPair = [pa[0], pa[1]];
            st.mirroredId = pa[0];
            ck.playing = !st.pausedAt && !st.buffering;
            if (ck.playing) safeCall("audioplayer.play", [pa[0], pa[1]]);
            var pos = H.getPosition && H.getPosition();
            if (!Number.isFinite(pos)) pos = ck.pendingSeek;
            if (Number.isFinite(pos) && pos >= 0) {
                forwardSeek([pa[0], "fp3clock-" + (++st.clockSeq), pos], 0);
            }
            ck.pendingSeek = null;
            if (ck.path) st.prevClockPath = ck.path;
            log("info", "lyrics mirror: 已回退原音频镜像（" + ck.fallback + "）");
            emit("lyricsClock", { phase: "legacy", fallback: ck.fallback });
            return true;
        }

        // 同步的旧式镜像：原生加载真实音频并立即 play（兼容无 writeFile 的宿主/测试与静音失败回退）
        function beginLegacyMirror(audioId, audioInfo, loadArgs, reason) {
            var o = c();
            var pair = pairFrom(loadArgs, audioId);
            var pack = o.lowQuality ? lowQualityInfo(audioInfo) : { info: audioInfo, applied: false };
            st.lowQualityApplied = pack.applied;
            var okLoad = safeCall("audioplayer.load", [audioId, pack.info]);
            if (!okLoad) return false;
            if (o.muteNative) {
                st.mutedNative = safeCall("audioplayer.setVolume", [pair[0], pair[1], 0]);
                if (st.mutedNative) st.nativeVolume = 0;
            }
            safeCall("audioplayer.play", [pair[0], pair[1]]);
            st.mirroring = true;
            st.mirroredId = pair[0];
            st.mirrorPair = pair;
            st.startedAt = now();
            st.requestedAt = st.startedAt;
            st.native = { load: 0, progress: 0, playState: 0, seek: 0, lastProgressAt: 0, lastEventAt: 0 };
            st.lastLoad = { audioId: audioId, info: audioInfo, args: loadArgs || [], at: st.startedAt };
            st.clock = {
                enabled: false, phase: "legacy", ticket: st.clockTicket | 0,
                audioId: audioId, info: audioInfo, args: loadArgs || [], pair: pair,
                path: null, bytes: 0, seconds: 0, durationMs: Number(audioInfo && audioInfo.songDuration) || 0,
                playArgs: null, pendingSeek: null, playing: true, paused: false,
                startedAt: st.startedAt, loadAt: 0, playAt: 0, fallback: reason || null, reason: reason || null
            };
            log("info", "lyrics mirror: 已镜像到原生播放器（静音=" + st.mutedNative
                + "，低码率=" + st.lowQualityApplied + "，id=" + pair[0] + "）");
            emit("lyricsMirror", { on: true, audioId: pair[0], lowQuality: st.lowQualityApplied });
            return true;
        }

        function beginClockMirror(audioId, audioInfo, loadArgs, sec) {
            var writer = clockWriter();
            var dir = clockDir();
            if (!dir || !writer) return beginLegacyMirror(audioId, audioInfo, loadArgs, !dir ? "no-data-dir" : "no-writer");
            var ticket = (st.clockTicket | 0) + 1;
            st.clockTicket = ticket;
            var pair = playPairFrom(audioId, loadArgs);
            var fname = "fp3-clock-" + now() + "-" + ticket + ".wav";
            var path = (g.FP3Core && typeof g.FP3Core.joinPath === "function")
                ? g.FP3Core.joinPath(dir, fname)
                : dir.replace(/[\\/]+$/, "") + (dir.indexOf("\\") >= 0 ? "\\" : "/") + fname;
            rememberClockFile(path);
            var bytes = 44 + Math.max(1, Math.ceil(sec * CLOCK_RATE));
            var dur = Number(audioInfo && audioInfo.songDuration);
            if (!isFinite(dur) || dur <= 0) dur = Number(audioInfo && audioInfo.duration) || 0;
            st.mirroring = true;
            st.mirroredId = pair[0] != null ? pair[0] : audioId;
            st.mirrorPair = pair;
            st.mutedNative = false;
            st.startedAt = now();
            st.requestedAt = st.startedAt;
            st.native = { load: 0, progress: 0, playState: 0, seek: 0, lastProgressAt: 0, lastEventAt: 0 };
            st.lowQualityApplied = false;
            st.lastLoad = { audioId: audioId, info: audioInfo, args: loadArgs || [], at: st.startedAt };
            st.clock = {
                enabled: true, phase: "preparing", ticket: ticket,
                audioId: audioId, info: audioInfo, args: loadArgs || [], pair: pair,
                path: path, bytes: bytes, seconds: sec, durationMs: dur,
                playArgs: null, pendingSeek: null, playing: false, paused: !!st.pausedAt,
                startedAt: st.startedAt, loadAt: 0, playAt: 0, fallback: null, reason: null
            };
            log("info", "lyrics mirror: 准备静音时钟（时长=" + sec + "s，bytes=" + bytes + "）");
            emit("lyricsClock", { phase: "preparing", seconds: sec, bytes: bytes });
            var buf;
            try { buf = buildSilentWav(sec); } catch (e) {
                return fallbackClockToLegacy(ticket, "wav-build-failed");
            }
            var p;
            try { p = writer(path, buf); } catch (e) { p = Promise.reject(e); }
            Promise.resolve(p).then(function (ok) {
                if (ticket !== st.clockTicket || !st.mirroring) { removeClockFile(path); return; }
                if (ok === false) throw new Error("writeFile returned false");
                var C0 = st.clock;
                if (!C0 || !C0.enabled || C0.ticket !== ticket) { removeClockFile(path); return; }
                C0.phase = "loading";
                C0.loadAt = now();
                var info = clockInfo(C0.info, path, C0.bytes, C0.durationMs);
                if (!safeCall("audioplayer.load", [C0.audioId, info])) throw new Error("audioplayer.load rejected");
                if (st.prevClockPath && st.prevClockPath !== path) {
                    removeClockFile(st.prevClockPath);
                    st.prevClockPath = null;
                }
                log("info", "lyrics mirror: 静音时钟已下发 load（path=" + path + "）");
            }, function (err) {
                if (ticket !== st.clockTicket) return;
                var msg = String((err && err.message) || err);
                log("warn", "lyrics mirror: 静音时钟准备失败，回退原音频镜像：" + msg);
                fallbackClockToLegacy(ticket, msg);
            }).catch(function (err) {
                if (ticket !== st.clockTicket) return;
                var msg = String((err && err.message) || err);
                log("warn", "lyrics mirror: 静音时钟准备失败，回退原音频镜像：" + msg);
                fallbackClockToLegacy(ticket, msg);
            });
            return true;
        }

        // 每次前端接管新曲都先更新候选曲目，包括歌词窗口关闭期间。
        function onFrontendLoad(audioId, info, args) {
            clearRows();
            if (direct) direct.reset(audioId);
            stopMirror({ silent: true, dropLoad: true, reason: "track-change" });
            st.pausedAt = 0;
            st.buffering = false;
            st.lastLoad = { audioId: audioId, info: info, args: args };
            if (shouldMirror()) startMirror(audioId, info, args);
        }

        function startMirror(audioId, audioInfo, loadArgs) {
            var o = c();
            if (o.mode !== "mirror") return false;
            if (!call || !audioInfo) return false;
            if (st.mirroring && idFamily(st.mirroredId, audioId)) return true;

            stopMirror({ silent: true, reason: "restart" });
            resetClock("restart");

            var sec = o.silentClock ? clockSeconds(audioInfo) : 0;
            if (sec > 0 && clockWriter() && clockDir()) {
                return beginClockMirror(audioId, audioInfo, loadArgs, sec);
            }
            return beginLegacyMirror(audioId, audioInfo, loadArgs,
                !o.silentClock ? "silent-disabled" : (sec > 0 ? (!clockDir() ? "no-data-dir" : "no-writer") : "no-duration"));
        }

        // Compare the two clocks at the same instant. Never integrate timer ticks or
        // apply an error to the user's lyric calibration. Ignore transient jitter.
        function checkMirrorClock(seconds, t) {
            var d = st.drift, ck = st.clock;
            if (!st.mirroring || !st.mirrorPair || !H.getPosition || !Number.isFinite(seconds) ||
                seconds < 0 || st.buffering || st.pausedAt || st.seekPending ||
                (ck.enabled && (!ck.playing || ck.phase !== "playing")) ||
                t < st.startedAt + 800 || t < d.next || (st.lastSeekAt && t < st.lastSeekAt + 800)) {
                d.since = null;
                return;
            }
            var front = H.getPosition();
            if (!Number.isFinite(front) || front < 0 || (H.isAdvancing && !H.isAdvancing())) {
                d.since = null;
                return;
            }
            var error = Math.round((seconds - front) * 1000);
            if (d.ms * error <= 0 || t - st.native.lastProgressAt > 1000) d.since = null;
            d.ms = error;
            if (Math.abs(error) < 160) { d.since = null; return; }
            if (d.since === null) { d.since = t; return; }
            if (t - d.since < 220) return;
            d.since = null;
            d.next = t + 2200;
            st.lastSeekAt = t;
            if (safeCall("audioplayer.seek", [st.mirrorPair[0], "fp3clock-" + (++st.clockSeq), front])) {
                st.lastTarget = front;
                d.corrections++;
                refreshRows("mirror");
            }
        }

        function noteNativeEvent(name, args) {
            if (!st.native) return;
            if (st.mirroring && args && args[0] && !idFamily(args[0], st.mirroredId) &&
                (!st.lastLoad || !idFamily(args[0], st.lastLoad.audioId))) return;
            if (direct && (st.mirroring || !(st.nativeGuardUntil && now() < st.nativeGuardUntil))) {
                if (name === "audioplayer.onPlayProgress" && args) direct.baseline(args[1]);
                if (name === "audioplayer.onEnd" || name === "audioplayer.onLoad") direct.baseline(0);
            }
            var n = String(name || "");
            var t = now();
            st.native.lastEventAt = t;
            if (n.indexOf("onPlayProgress") >= 0) {
                if (args && args[0] && t >= st.nativeGuardUntil) checkMirrorClock(args[1], t);
                st.native.progress++;
                st.native.lastProgressAt = t;
            } else if (n.indexOf("onLoad") >= 0) {
                st.native.load++;
                try { handleClockNativeLoad(args); } catch (e) {
                    log("warn", "lyrics mirror: 处理原生 onLoad 失败：" + String((e && e.message) || e));
                }
            } else if (n.indexOf("onPlayState") >= 0) {
                st.native.playState++;
            } else if (n.indexOf("onSeek") >= 0) {
                st.native.seek++;
            }
        }

        /**
         * 镜像健康度：mirror 模式下列表还不滚，就是因为原生其实没在播。
         * @returns {{ok:boolean,verdict:string,nativeEvents:object,elapsed:number}}
         */
        function mirrorHealth() {
            var t = now();
            var n = st.native || { load: 0, progress: 0, playState: 0, seek: 0, lastProgressAt: 0, lastEventAt: 0 };
            var elapsed = st.requestedAt ? t - st.requestedAt : 0;
            var advanced = !!(n.lastProgressAt && n.lastProgressAt >= st.requestedAt);
            var verdict;
            if (!st.mirroring) verdict = "not-mirroring";
            else if (advanced) verdict = "native-playing";
            else if (!elapsed) verdict = "just-started";
            else if (elapsed < 3000) verdict = "waiting";
            else if (n.load === 0) verdict = "native-load-failed";
            else verdict = "native-loaded-but-stalled";
            return {
                ok: verdict === "native-playing",
                verdict: verdict,
                nativeEvents: {
                    load: n.load, progress: n.progress, playState: n.playState, seek: n.seek
                },
                lastProgressAgoMs: n.lastProgressAt ? (t - n.lastProgressAt) : -1,
                elapsedMs: elapsed
            };
        }

        /** 一键自检：把"为什么歌词不动"直接写成一句人话 */
        function selfTest(writer) {
            var h = mirrorHealth();
            var o = c();
            if (o.mode === "direct") {
                var result = probeSnapshot();
                if (typeof writer === "function") {
                    try { writer(result); } catch (e) { /* ignore */ }
                }
                return result;
            }
            var tips = {
                "not-mirroring": "当前没有镜像。按需镜像下这是正常的（歌词窗口没在用）；若歌词窗口开着请点『强制镜像』。",
                "just-started": "镜像刚启动，等待原生第一个进度回调（约 1-3 秒）。",
                waiting: "已镜像，正在等原生进度；若一直停在这里说明原生没开始播。",
                "native-playing": "原生已在推进进度，桌面歌词应能跟上。若仍不动，说明歌词窗口不看原生进度。",
                "native-load-failed": "原生没有回报 onLoad：audioplayer.load 被拒绝（可能是 VIP / 无版权 / 需要登录态）。",
                "native-loaded-but-stalled": "原生加载成功但进度不走：多数是原生 audio 被静音策略或解码失败卡住。"
            };
            var out = {
                time: new Date().toISOString(),
                version: VERSION,
                mode: o.mode,
                policy: o.policy,
                muteNative: o.muteNative,
                lowQuality: o.lowQuality,
                lowQualityApplied: st.lowQualityApplied,
                clock: clockSnapshot(),
                window: windowSnapshot(),
                mirrorReason: mirrorReason(),
                health: h,
                lyricNames: st.lyricNames.slice(),
                forwards: st.forwards,
                mirrorRestarts: st.mirrorRestarts,
                lastStopReason: st.lastStopReason,
                lastError: st.lastError,
                hint: (h.verdict === "not-mirroring" ? mirrorReason() + "　" : "") + (tips[h.verdict] || "")
            };
            if (typeof writer === "function") {
                try { writer(out); } catch (e) { /* ignore */ }
            }
            return out;
        }

        function stopMirror(opts) {
            var o = opts || {};
            if (st.mirroring) cancelLanding();
            st.drift = { ms: null, since: null, corrections: 0, next: 0 };
            if (st.seekTimer) clearTimer(st.seekTimer);
            st.seekTimer = 0;
            st.seekPending = null;
            st.lastSeekAt = 0;
            st.lastTarget = null;
            st.buffering = false;
            if (o.dropLoad) st.lastLoad = null;
            if (!st.mirroring && !st.mutedNative) return false;
            var id = st.mirroredId;
            var oldClockPath = (st.clock && st.clock.path) || null;
            var stalePrevPath = st.prevClockPath && st.prevClockPath !== oldClockPath ? st.prevClockPath : null;
            var pair = st.mirrorPair || [id, id];
            // 影子播放器停止后，它排队中的 onPlayState/onLoad 等回调可能晚一点才到；
            // 这段时间继续屏蔽，否则停在镜像后 UI 会误以为前端播放被暂停（播放按钮图标错位）。
            st.nativeGuardUntil = now() + NATIVE_GUARD_MS;
            try {
                if (oldClockPath) {
                    if (safeCall("audioplayer.stop", [pair[0], pair[1]]) && direct) direct.baseline(0);
                }
                else safeCall("audioplayer.pause", [pair[0], pair[1]]);
                if (st.mutedNative) {
                    // 恢复原生音量（用我们当前音量，避免把用户的音量设置留成 0）
                    var v = H.getVolume ? H.getVolume() : 0.5;
                    safeCall("audioplayer.setVolume", [pair[0], pair[1], v]);
                    st.nativeVolume = v;
                }
            } catch (e) { /* ignore */ }
            st.mirroring = false;
            st.mirroredId = null;
            st.mirrorPair = null;
            st.mutedNative = false;
            st.lastStopReason = o.reason || (o.silent ? "silent" : "manual");
            resetClock(st.lastStopReason);
            st.prevClockPath = null;
            if (oldClockPath) removeClockFile(oldClockPath);
            if (stalePrevPath) removeClockFile(stalePrevPath);
            if (!o.silent) {
                log("info", "lyrics mirror: 已停止镜像并恢复原生音量（" + st.lastStopReason + "）");
                emit("lyricsMirror", { on: false, audioId: id, reason: st.lastStopReason });
            }
            return true;
        }

        /**
         * 把一次前端命令同步给原生（仅在 mirror 开启时）。
         * @returns {boolean} 是否真的转发了
         */
        function mirrorCommand(name, args) {
            if (!st.mirroring) return false;
            var o = c();
            if (o.mode !== "mirror") return false;
            var a = args || [];
            var ck = (st.clock && st.clock.enabled) ? st.clock : null;
            try {
                if (name === "audioplayer.play") {
                    if (st.buffering) return true;
                    if (ck) {
                        ck.playArgs = [a[0], a[1]];
                        st.mirrorPair = [a[0], a[1]];
                        st.mirroredId = a[0];
                        if (ck.phase === "ready") return startClockPlayback();
                        if (ck.phase === "playing") {
                            if (ck.paused) {
                                ck.paused = false;
                                ck.playing = true;
                                st.forwards++;
                                return safeCall("audioplayer.play", [a[0], a[1]]);
                            }
                            return true;   // 已在播放，只更新 id，不重发 play 重启时钟
                        }
                        // preparing / loading：等静音时钟 onLoad 后再真正 play
                        return true;
                    }
                    st.forwards++;
                    return safeCall("audioplayer.play", [a[0], a[1]]);
                }
                if (name === "audioplayer.pause") {
                    if (ck) {
                        if (ck.phase === "playing") {
                            ck.playing = false;
                            ck.paused = true;
                            st.forwards++;
                            return safeCall("audioplayer.pause", [a[0], a[1]]);
                        }
                        ck.playing = false;
                        ck.paused = true;
                        return true;
                    }
                    st.forwards++;
                    return safeCall("audioplayer.pause", [a[0], a[1]]);
                }
                if (name === "audioplayer.seek") {
                    if (ck) {
                        if (ck.phase !== "playing") {
                            var pv = Number(a[2]);
                            if (isFinite(pv) && pv >= 0) ck.pendingSeek = pv;
                            return true;
                        }
                        st.forwards++;
                        return forwardSeek(a, o.seekThrottleMs);
                    }
                    // 合并高频拖动，用媒体最终落点校正。
                    st.forwards++;
                    return forwardSeek(a, o.seekThrottleMs);
                }
                if (name === "audioplayer.stop") {
                    st.forwards++;
                    var wasMirroring = st.mirroring || st.mutedNative;
                    var hadClock = !!(st.clock && st.clock.enabled && st.clock.path);
                    stopMirror({ silent: true, reason: "front-stop" });
                    if (!wasMirroring || !hadClock) return safeCall("audioplayer.stop", [a[0], a[1]]);
                    // 静音时钟的 stop 已由 stopMirror 发送（用于释放 WAV 句柄）
                    return true;
                }
                if (name === "audioplayer.setVolume") {
                    // 原生必须保持 0：音量由前端元素承担。
                    // UI 拖音量条会连发上百次 setVolume，只在"原生当前不是 0"时才真的转发。
                    if (o.muteNative) {
                        if (st.nativeVolume === 0) return false;
                        st.nativeVolume = 0;
                        return safeCall("audioplayer.setVolume", [a[0], a[1], 0]);
                    }
                    return false;
                }
            } catch (e) {
                st.lastError = String((e && e.message) || e);
            }
            return false;
        }

        function forwardSeek(a, throttleMs) {
            st.drift.since = null;
            var send = function (argv) {
                st.lastTarget = argv[2];
                return safeCall("audioplayer.seek", [argv[0], argv[1], argv[2]]);
            };
            var last = st.lastSeekAt || 0;
            if (!throttleMs || !last || now() - last >= throttleMs) {
                if (st.seekTimer) clearTimer(st.seekTimer);
                st.seekPending = null;
                st.seekTimer = 0;
                st.lastSeekAt = now();
                return send(a);
            }
            st.seekPending = a;
            if (!st.seekTimer) {
                st.seekTimer = setTimer(function () {
                    st.seekTimer = 0;
                    var p = st.seekPending;
                    st.seekPending = null;
                    if (p) { st.lastSeekAt = now(); send(p); }
                }, throttleMs - (now() - last));
            }
            return false;
        }

        /** 原生回退时：原生自己就是播放器了，必须解除镜像，否则音量仍是 0 */
        function onNativeFallback() {
            clearRows();
            if (direct) {
                direct.reset(null);
                direct.baseline(0);
            }
            stopMirror({ dropLoad: true, reason: "native-fallback" });
        }

        // ==================================================================
        // 四、生命周期（bridge 的 1s 心跳调用）
        // ==================================================================
        /**
         * 每次心跳收敛一次状态：
         * ① 窗口证据过期 / 被手动关闭 → 立刻 stopMirror
         * ② 该镜像却没镜像（窗口刚打开 / 从暂停恢复）→ 重建
         * ③ 长暂停 → 停镜像省内存
         */
        function tick() {
            var o = c();
            if (o.mode !== "mirror") {
                if (st.mirroring) stopMirror({ reason: "mode-not-mirror" });
                return false;
            }
            var want = shouldMirror();

            if (!want && st.mirroring) {
                stopMirror({ reason: st.window.pinned === false ? "pinned-off" : "window-closed" });
                return true;
            }
            if (want && !st.mirroring && st.lastLoad && !st.pausedAt) {
                // 窗口刚被打开、或从暂停恢复：用上次的 load 参数重建镜像
                var L = st.lastLoad;
                if (!startMirror(L.audioId, L.info, L.args)) return false;
                st.mirrorRestarts++;
                var position = H.getPosition && H.getPosition(true);
                if (st.clock && st.clock.enabled) {
                    if (isFinite(position) && position > 0) st.clock.pendingSeek = position;
                } else if (isFinite(position) && position > 0) {
                    safeCall("audioplayer.seek", [st.mirrorPair[0], st.mirrorPair[1], position]);
                }
                return true;
            }
            // 保守放行只给一个宽限期：整整一段时间都没有任何"歌词窗口在用"的证据，
            // 就认为用户没开桌面歌词 —— 这就是用户要的"别为了看不见的歌词多解码一遍"。
            if (st.mirroring && !st.window.seen && st.window.pinned === null &&
                !st.window.assumedClosed && o.policy !== "always" && o.unknownTtlMs > 0 &&
                st.startedAt && (now() - st.startedAt) > o.unknownTtlMs) {
                st.window.assumedClosed = true;
                st.window.reason = "no-evidence-timeout";
                stopMirror({ reason: "no-evidence-timeout" });
                return true;
            }
            // 长暂停：原生被 pause 后解码器仍在占内存，超过阈值就彻底停掉
            if (st.mirroring && st.pausedAt && o.pauseStopMs > 0 && (now() - st.pausedAt) > o.pauseStopMs) {
                stopMirror({ reason: "pause-idle" });
                return true;
            }
            return false;
        }

        /** 前端传输状态变化：pause 记时间戳（供长暂停降本），play 清掉 */
        function noteTransport(kind) {
            var k = String(kind || "");
            if (k === "waiting") {
                st.drift.since = null;
                if (!st.buffering && !st.pausedAt && st.mirroring && st.mirrorPair &&
                    (!st.clock.enabled || st.clock.playing)) {
                    st.buffering = true;
                    mirrorCommand("audioplayer.pause", st.mirrorPair);
                }
                return;
            }
            if (k === "playing" && st.buffering) {
                st.buffering = false;
                if (st.mirroring && st.mirrorPair && !st.pausedAt) {
                    var at = H.getPosition && H.getPosition();
                    mirrorCommand("audioplayer.play", st.mirrorPair);
                    if (Number.isFinite(at) && at >= 0) {
                        forwardSeek([st.mirrorPair[0], "fp3clock-" + (++st.clockSeq), at], 0);
                    }
                }
            }
            if (k === "pause" || k === "paused") {
                st.buffering = false;
                st.drift.since = null;
                if (!st.pausedAt) st.pausedAt = now();
                return;
            }
            if (k === "play" || k === "playing") {
                st.pausedAt = 0;
                return;
            }
            if (k === "stop" || k === "end" || k === "ended") {
                clearRows();
                st.buffering = false;
                if (direct) direct.reset(null);
                st.pausedAt = 0;
                stopMirror({ silent: true, reason: "front-" + k, dropLoad: true });
            }
        }

        /** 手动钉住：true=强制镜像 / false=强制停 / null=回到自动 */
        function pin(state) {
            st.window.pinned = (state === true || state === false) ? state : null;
            st.window.reason = "pinned:" + String(st.window.pinned);
            log("info", "lyrics window: 手动钉住 = " + String(st.window.pinned));
            tick();
            return st.window.pinned;
        }

        function status() {
            var o = c();
            return {
                version: VERSION,
                mode: o.mode,
                policy: o.policy,
                mirroring: st.mirroring,
                shouldMirror: shouldMirror(),
                mirrorReason: mirrorReason(),
                direct: direct ? direct.status() : null,
                mirroredId: st.mirroredId,
                sync: { errorMs: st.drift.ms, corrections: st.drift.corrections },
                mutedNative: st.mutedNative,
                lowQuality: o.lowQuality,
                lowQualityApplied: st.lowQualityApplied,
                clock: clockSnapshot(),
                mirrorRestarts: st.mirrorRestarts,
                lastStopReason: st.lastStopReason,
                window: windowSnapshot(),
                forwards: st.forwards,
                lyricNames: st.lyricNames.slice(),
                seenCalls: Object.keys(st.calls).length,
                seenRegisters: Object.keys(st.registers).length,
                lastError: st.lastError,
                health: mirrorHealth()
            };
        }

        function setMode(mode) {
            var m = String(mode || "probe");
            if (MODES.indexOf(m) < 0) m = "probe";
            var prev = c().mode;
            if (prev !== m) cancelLanding();
            if (m !== "direct" && m !== "mirror") clearRows();
            if (direct && prev === "direct" && m !== "direct") direct.release();
            if (H.setConfig) H.setConfig({ mode: m, upgrade31: 0 });
            if (m !== "mirror") stopMirror({ reason: "mode-changed" });
            log("info", "lyrics 模式：" + prev + " → " + m);
            return m;
        }

        function setPolicy(policy) {
            var p = String(policy || "on-demand");
            if (POLICIES.indexOf(p) < 0) p = "on-demand";
            if (H.setConfig) H.setConfig({ mirrorPolicy: p });
            log("info", "lyrics 镜像策略：" + p);
            tick();
            return p;
        }

        function setEnabled(on) {
            return setMode(on ? "mirror" : "off");
        }

        // 初始化时读一次配置
        try { st.mode = c().mode; } catch (e) { /* ignore */ }

        return {
            version: VERSION,
            noteCall: noteCall,
            syncDirect: syncDirect,
            landed: landed,
            seeking: cancelLanding,
            disableDirect: function () { clearRows(); if (direct) { direct.reset(null); direct.windowState(false); } },
            noteRegister: noteRegister,
            noteWindowAction: inspectWindowEvidence,
            noteNativeEvent: noteNativeEvent,
            noteTransport: noteTransport,
            probeSnapshot: probeSnapshot,
            clockSnapshot: clockSnapshot,
            windowSnapshot: windowSnapshot,
            mirrorHealth: mirrorHealth,
            mirrorReason: mirrorReason,
            shouldMirror: shouldMirror,
            selfTest: selfTest,
            onFrontendLoad: onFrontendLoad,
            startMirror: startMirror,
            stopMirror: stopMirror,
            mirrorCommand: mirrorCommand,
            onNativeFallback: onNativeFallback,
            cleanupStaleClock: cleanupStaleClock,
            tick: tick,
            pin: pin,
            setMode: setMode,
            setPolicy: setPolicy,
            setEnabled: setEnabled,
            getMode: function () { return c().mode; },
            getPolicy: function () { return c().policy; },
            // 镜像期间原生播放器只是"影子"，它的状态不许回灌给 UI
            isMirroring: function () { return st.mirroring === true; },
            shouldShieldNative: function () {
                return st.mirroring === true || (st.nativeGuardUntil && now() < st.nativeGuardUntil);
            },
            status: status,
            state: st
        };
    }

    g.FP3Lyrics = {
        version: VERSION,
        create: create,
        MODES: MODES,
        POLICIES: POLICIES
    };
})(typeof window !== "undefined" ? window : globalThis);
