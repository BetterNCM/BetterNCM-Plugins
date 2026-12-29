/**
 * fp3-bridge.js — channel 命令桥（audioplayer.*）与事件合成
 *
 * 这是 FrontendPlay3 的核心契约层，也是整个插件里**唯一**允许拦截
 * `channel.call("audioplayer.*")` 的地方。
 *
 * 相对 0.1.x 的增强：
 *   - .ncm 走 Worker / 分片解密，主线程不再同步啃 60MB（实测 FP3 0.1.x 会卡死 UI）。
 *   - 解密失败、Worker 不可用、mountFile 失败 → 统一回退原生，绝不静默无声。
 *   - ObjectURL 在切歌/禁用时回收（0.1.x 只建不收，60MB/首）。
 *   - seek 竞态防护可配置；快速连续切歌用 generation + loadStamp 双闸。
 *   - `audioplayer.stop` 不再漏给原生（否则前端音频会继续播）。
 *   - 事件仍只走 registeredCalls 单通道合成，避免 3.x 双触发。
 *
 * License: GPL-3.0-or-later
 */
(function (g) {
    "use strict";

    if (g.FP3Bridge && g.FP3Bridge.version) return;

    var C = g.FP3Core;
    var A = g.FP3Audio;
    if (!C) throw new Error("fp3-bridge.js requires fp3-core.js");
    if (!A) throw new Error("fp3-bridge.js requires fp3-audio.js");

    var VERSION = "1.1.0";

    // =====================================================================
    // 状态（与 0.1.x 的 `self` 字段保持同名，便于插件 facade 兼容）
    // =====================================================================
    var S = {
        currentAudioPlayer: null,
        currentAudioId: ["", ""],
        currentAudioContext: null,   // 兼容镜像，真实值在 FP3Audio.state
        currentAudioSource: null,
        currentAudioAnalyser: null,
        volume: 0.5,
        playbackRate: 1,
        enabled: true,
        temporaryDisabled: false,
        isDolbyAtm: false,
        playedTime: 0,
        progressTimer: null,
        getFFTData: null,
        generation: 0,
        loadStamp: 0,
        ncmJob: 0,
        // ---- 3.0.0 自愈相关 ----
        watchdog: null,          // FP3Watchdog 实例
        lyrics: null,            // FP3Lyrics 实例
        progressStamp: 0,        // 上次进度变化时间（原生也走这里，看门狗以此判原生是否活着）
        lastPlayError: null,     // 最近一次 play() 拒绝原因
        playRetries: 0,
        errorRetries: 0,
        playIntent: false,
        _errorRetryTimer: null,
        _errorRecoveryAttempted: false,
        _errorRecoveryExhausted: false,
        _pendingNativeFallback: false,
        _disableHandoff: null,
        _pendingSeek: -1,        // softReload / rebuild 后要在 loadedmetadata 里恢复的位置
        // ---- 1.0.3 媒体错误恢复状态机 ----
        _loadToken: 0,           // 每次客户端 audioplayer.load 递增，用于校验异步刷新结果
        _announcedTrack: -1,
        _loadReported: false,    // 本次 load 是否已向客户端合成过成功 onLoad
        _terminalErrorReported: -1, // 最近一次上报“不可恢复 onLoad 错误”的 loadToken
        _recovering: false,      // 内部重载/刷新地址期间抑制 pause/进度事件
        _pendingMediaRecovery: false, // 媒体错误后等待用户继续播放时再恢复
        _recoveryPos: -1,        // 出错/恢复期间要保住的位置
        _lastKnownPos: 0,        // 最近一次可信的播放位置（防止 error 把位置清 0）
        _urlObtainedAt: 0,       // 当前 musicurl 的获取时间（用于主动刷新过期地址）
        _refresh: null,          // 正在等待客户端回传的 setRefreshSongUrlResult
        _refreshSeq: 0,
        _refreshAttempts: 0,     // 本次 load 已请求刷新地址的次数
        _softReloadCount: 0,     // 本次 load 已原地重载的次数
        _nativeResumePos: -1,    // 原生回退后：等待原生 load 成功后补 seek 的位置
        _nativeResumePlayId: null,
        _nativePlayArgs: null,   // 最近一次客户端 play 命令的 [playId, playToken]
        _nativePendingPlay: null, // 原生回退后：等待原生 load 成功后补发的 play 参数
        _nativeReloadTimer: null, // 原生回退 load 失败后的重试定时器
        _nativeReloadTries: 0,    // 原生回退 load 自动重试次数
        _synDepth: 0,            // >0 表示当前正在派发我们自己合成的事件（用来区分原生回调）
        _nativeBypass: 0,        // >0 表示正在向原生下发命令，必须绕过自己（含被宿主嵌套的旧钩子）
        readIntercepts: 0,       // 3.2.0：被前端回答的读取类命令次数（getPlayedTime 等）
        info: {
            playState: 2,
            lastPlayStartTime: 0,
            playedTime: 0,
            duration: 0,
            playProgress: 0,
            loadProgress: 0,
            url: "",
            currentAudioId: "",
            lastError: undefined
        }
    };

    var registeredCalls = Object.create(null);
    var GLOBAL_REG_KEY = "__FP3_REGISTERED_CALLS__";
    var savedGlobalReg = null;
    try {
        savedGlobalReg = {
            had: Object.prototype.hasOwnProperty.call(g, GLOBAL_REG_KEY),
            value: g[GLOBAL_REG_KEY]
        };
    } catch (e) { savedGlobalReg = null; }

    function installGlobalRegistry() {
        try { g[GLOBAL_REG_KEY] = registeredCalls; } catch (e) { /* ignore */ }
    }

    function restoreGlobalRegistry() {
        try {
            if (savedGlobalReg && savedGlobalReg.had) g[GLOBAL_REG_KEY] = savedGlobalReg.value;
            else { try { delete g[GLOBAL_REG_KEY]; } catch (e) { /* ignore */ } }
        } catch (e) { /* ignore */ }
    }

    var originCall = null;
    var hookedCall = null;
    var originRegisterCall = null;
    var rawCall = null;
    var rawRegisterCall = null;
    var wrappedRegisterCall = null;
    var channelRef = null;
    var loadDumpDone = false;
    var ncmWorker = null;

    /**
     * 向原生下发命令并绕过 FP3 自己的钩子。
     * 网易云启动后可能在我们的钩子外再包一层，补挂后 originCall 内部仍会经过旧 FP3 钩子；
     * 用共享的 _nativeBypass 让所有旧钩子直接透传，既保留宿主包装，又不会二次拦截自己发出的命令。
     */
    function nativeBypassCall(name, callback, args) {
        if (!originCall) return undefined;
        S._nativeBypass = (S._nativeBypass | 0) + 1;
        try {
            return originCall(name, callback, args);
        } finally {
            var n = (S._nativeBypass | 0) - 1;
            S._nativeBypass = n > 0 ? n : 0;
        }
    }
    var ncmWorkerBroken = false;

    function debugLog() { C.debugLog.apply(null, arguments); }

    // =====================================================================
    // 事件通道：只走 registeredCalls（禁止 legacyNativeCmder 双触发）
    // =====================================================================
    function triggerRegisteredCallback(name) {
        var args = [].slice.call(arguments, 1);
        var list = registeredCalls[name];
        if (!list || !list.length) return 0;
        var n = 0;
        // 3.1.0：深度计数器区分「我们自己合成的」与「原生真正回上来的」事件。
        // wrapRegisteredCallback 里靠它决定要不要记一次 native 心跳——
        // 桌面歌词能不能滚，全看原生有没有真的在推进。
        S._synDepth = (S._synDepth | 0) + 1;
        try {
            for (var i = 0; i < list.length; i++) {
                try {
                    list[i].apply(null, args);
                    n++;
                } catch (e) {
                    C.log("error", "callback error " + name + ": " + C.safeErr(e));
                }
            }
        } finally {
            S._synDepth = (S._synDepth | 0) - 1;
            if (S._synDepth < 0) S._synDepth = 0;
        }
        return n;
    }

    // 3.2.0：镜像屏蔽名单。
    // 桌面歌词镜像让原生播放器"影子播一遍"，代价是它也会把**它自己的**状态回灌给 UI：
    // 位置从 0 开始、音量是 0（我们钉住的静音），于是进度条被打回开头、音量图标一直是静音。
    // 这些事件描述的是影子播放器，不能让它们到达应用侧的 callback。
    var MIRROR_SHIELD = [
        "audioplayer.onLoad",
        "audioplayer.onPlayProgress",
        "audioplayer.onPlayState",
        "audioplayer.onVolume",
        "audioplayer.onSeek",
        "audioplayer.onBuffering",
        "audioplayer.onEnd"
    ];

    /** 当前是否该吞掉这个原生回调（只吞"原生的"，我们自己合成的不算） */
    function mirrorShielding(name) {
        if (S._synDepth) return false;
        if (!S.lyrics || typeof S.lyrics.isMirroring !== "function") return false;
        if (S.temporaryDisabled || S.isDolbyAtm) return false;
        if (MIRROR_SHIELD.indexOf(name) < 0) return false;
        if (typeof S.lyrics.shouldShieldNative === "function") {
            return S.lyrics.shouldShieldNative() === true;
        }
        return S.lyrics.isMirroring() === true;
    }

    function wrapRegisteredCallback(name, callback) {
        if (typeof callback !== "function") return callback;
        if (/^player\.on(?:desktoplyricaction|desktopmousewheel)$/i.test(name)) {
            return function () {
                if (!S.enabled) return callback.apply(this, arguments);
                if (S.lyrics) S.lyrics.noteWindowAction(name, Array.prototype.slice.call(arguments));
                return callback.apply(this, arguments);
            };
        }
        if (name === "audioplayer.onPlayProgress") {
            return function () {
                if (!S.enabled) return callback.apply(this, arguments);
                if (mirrorShielding(name)) {
                    try { if (S.lyrics) S.lyrics.noteNativeEvent(name, arguments); } catch (e) { /* ignore */ }
                    return;   // 影子进度不许写 S.info，更不许送回 UI
                }
                try {
                    if (typeof arguments[1] === "number") S.info.playProgress = arguments[1];
                    if (typeof arguments[2] === "number") S.info.loadProgress = arguments[2];
                    // 原生回退期间原生播放器的进度是恢复前端时的唯一可信位置
                    if (!S._synDepth && typeof arguments[1] === "number") notePosition(arguments[1]);
                    // 任何来源（前端泵 / 原生播放器）的进度都记一次时间戳：
                    // 原生回退后看门狗只能靠这个判断原生到底有没有在走。
                    S.progressStamp = C.nowMs();
                    if (!S._synDepth && S.lyrics) S.lyrics.noteNativeEvent(name, arguments);
                } catch (e) { /* ignore */ }
                return callback.apply(this, arguments);
            };
        }
        if (name === "audioplayer.onLoad") {
            return function () {
                if (!S.enabled) {
                    // 运行中禁用交给原生后，等原生真正的 onLoad 成功再补 seek + play。
                    // 只发 load 时原生只加载不出声（实测 playedTime 一直为 0），必须自己启动。
                    try {
                        if (S._disableHandoff) {
                            var handoff = S._disableHandoff;
                            var loadedId = arguments[0] == null ? "" : String(arguments[0]);
                            var loadedOk = arguments[1] && arguments[1].code === 0;
                            if (loadedOk && loadedId === handoff.id0
                                && typeof channel !== "undefined" && channel && typeof channel.call === "function") {
                                S._disableHandoff = null;
                                if (handoff.pos > 0) {
                                    try {
                                        channel.call("audioplayer.seek", function () { },
                                            [handoff.playId, "fp3disable-" + Date.now(), handoff.pos]);
                                    } catch (e) { C.log("warn", "disable handoff seek failed: " + C.safeErr(e)); }
                                }
                                if (handoff.playing) {
                                    try {
                                        channel.call("audioplayer.play", function () { }, [handoff.id0, handoff.id1]);
                                        C.log("info", "disable handoff: 原生恢复播放 @" + (handoff.pos || 0).toFixed(2) + "s");
                                    } catch (e) { C.log("warn", "disable handoff play failed: " + C.safeErr(e)); }
                                } else {
                                    C.log("info", "disable handoff: 原生态暂停 @" + (handoff.pos || 0).toFixed(2) + "s");
                                }
                                S._nativeResumePos = -1;
                                S._nativeResumePlayId = null;
                            } else if (arguments[1] && arguments[1].code !== 0) {
                                S._disableHandoff = null;
                            }
                        }
                    } catch (e) { C.log("warn", "disable handoff event failed: " + C.safeErr(e)); }
                    return callback.apply(this, arguments);
                }
                if (mirrorShielding(name)) {
                    try { if (S.lyrics) S.lyrics.noteNativeEvent(name, arguments); } catch (e) { /* ignore */ }
                    return;
                }
                try {
                    var payload = arguments[1];
                    if (!S._synDepth && payload && payload.code !== 0) {
                        if (S.temporaryDisabled && S.playIntent && S._nativePendingPlay
                            && (S._nativeReloadTries | 0) < 3) {
                            S._nativeReloadTries = (S._nativeReloadTries | 0) + 1;
                            var retryDelay = 150 * S._nativeReloadTries;
                            C.log("warn", "原生回退 load 失败 code=" + payload.code + "，"
                                + retryDelay + "ms 后重试 (" + S._nativeReloadTries + "/3)");
                            if (!S._nativeReloadTimer) {
                                S._nativeReloadTimer = setTimeout(function () {
                                    S._nativeReloadTimer = null;
                                    if (S.temporaryDisabled && S.enabled) nativeReload("retry");
                                }, retryDelay);
                            }
                            return; // 重试期间不把这次失败回传给客户端
                        }
                        C.log("warn", "原生 onLoad 失败 code=" + payload.code + " temp=" + S.temporaryDisabled);
                    } else if (!S._synDepth && payload && payload.code === 0 && S.temporaryDisabled) {
                        cancelNativeRetry();
                        C.log("info", "原生回退 onLoad 成功");
                    }
                    if (payload && typeof payload.duration === "number") S.info.duration = payload.duration;
                    S.info.currentAudioId = String(S.currentAudioId[0] || "");
                    if (!S._synDepth && payload && payload.code === 0) maybeResumeNativePosition(payload);
                    if (!S._synDepth && S.lyrics) S.lyrics.noteNativeEvent(name, arguments);
                } catch (e) { /* ignore */ }
                return callback.apply(this, arguments);
            };
        }
        if (name === "audioplayer.onPlayState") {
            return function () {
                if (!S.enabled) return callback.apply(this, arguments);
                if (mirrorShielding(name)) {
                    try { if (S.lyrics) S.lyrics.noteNativeEvent(name, arguments); } catch (e) { /* ignore */ }
                    return;
                }
                try {
                    if (typeof arguments[2] === "number") S.info.playState = arguments[2];
                    if (!S._synDepth && S.lyrics) S.lyrics.noteNativeEvent(name, arguments);
                } catch (e) { /* ignore */ }
                return callback.apply(this, arguments);
            };
        }
        if (name === "audioplayer.onSeek") {
            return function () {
                if (!S.enabled) return callback.apply(this, arguments);
                if (mirrorShielding(name)) {
                    try { if (S.lyrics) S.lyrics.noteNativeEvent(name, arguments); } catch (e) { /* ignore */ }
                    return;
                }
                try {
                    if (!S._synDepth) {
                        if (typeof arguments[3] === "number") notePosition(arguments[3]);
                        if (S.lyrics) S.lyrics.noteNativeEvent(name, arguments);
                    }
                } catch (e) { /* ignore */ }
                return callback.apply(this, arguments);
            };
        }
        if (MIRROR_SHIELD.indexOf(name) >= 0) {
            // onVolume / onSeek / onBuffering / onEnd：不需要维护内部状态，只需要屏蔽
            return function () {
                if (!S.enabled) return callback.apply(this, arguments);
                if (mirrorShielding(name)) {
                    try { if (S.lyrics) S.lyrics.noteNativeEvent(name, arguments); } catch (e) { /* ignore */ }
                    return;
                }
                return callback.apply(this, arguments);
            };
        }
        return callback;
    }

    function hookRegisterCall() {
        if (typeof channel === "undefined" || !channel || typeof channel.registerCall !== "function") return false;
        if (channel.registerCall.__fp3Hooked) return true;
        channelRef = channel;
        rawRegisterCall = channel.registerCall;
        originRegisterCall = rawRegisterCall.bind(channel);
        var wrapped = function (name, callback) {
            var cb = callback;
            try {
                if (S.lyrics) S.lyrics.noteRegister(name);
                if (typeof name === "string" && typeof callback === "function") {
                    // 去重：同一 callback 重复注册时不叠加（BetterNCM 热重载会重复注册）
                    var list = registeredCalls[name] || (registeredCalls[name] = []);
                    for (var i = 0; i < list.length; i++) {
                        if (list[i].__fp3Original === callback) return originRegisterCall.call(null, name, list[i]);
                    }
                    cb = wrapRegisteredCallback(name, callback);
                    try { cb.__fp3Original = callback; } catch (e) { /* ignore */ }
                    list.push(cb);
                }
            } catch (e) {
                C.log("error", "registerCall wrap failed: " + C.safeErr(e));
            }
            if (cb !== callback) return originRegisterCall(name, cb);
            return originRegisterCall.apply(null, arguments);
        };
        wrapped.__fp3Hooked = true;
        try { wrapped.__fp3Origin = rawRegisterCall; } catch (e) { /* ignore */ }
        wrappedRegisterCall = wrapped;
        try { channel.registerCall = wrapped; } catch (e) {
            C.log("error", "registerCall hook failed: " + C.safeErr(e));
            return false;
        }
        C.log("info", "channel.registerCall hooked");
        return true;
    }

    function restoreChannelHooks() {
        try {
            if (channelRef && rawCall && channelRef.call === hookedCall) channelRef.call = rawCall;
        } catch (e) { /* ignore */ }
        try {
            if (channelRef && rawRegisterCall && channelRef.registerCall === wrappedRegisterCall) {
                channelRef.registerCall = rawRegisterCall;
            }
        } catch (e) { /* ignore */ }
        originCall = null;
        hookedCall = null;
        rawCall = null;
        originRegisterCall = null;
        rawRegisterCall = null;
        wrappedRegisterCall = null;
    }

    // =====================================================================
    // 曲目 ID 匹配
    // =====================================================================
    function idMatchesTrack(args) {
        if (!args || args.length === 0) return true;
        var cur0 = String(S.currentAudioId[0] || "");
        var cur1 = String(S.currentAudioId[1] || "");
        var base0 = trackBase(cur0);
        var base1 = trackBase(cur1);
        for (var i = 0; i < args.length && i < 2; i++) {
            var a = args[i] == null ? "" : String(args[i]);
            if (!a) continue;
            if (a === cur0 || a === cur1) return true;
            var ab = trackBase(a);
            if (ab && base0 && ab === base0) return true;
            if (ab && base1 && ab === base1) return true;
        }
        return false;
    }

    function trackBase(v) {
        var s = v == null ? "" : String(v);
        s = s.split("|")[0];
        return s.split("_")[0];
    }

    // =====================================================================
    // 播放器生命周期
    // =====================================================================
    function disposePlayer(old) {
        if (!old) return;
        var evs = ["canplay", "canplaythrough", "loadedmetadata", "play", "playing", "pause", "ended",
            "error", "timeupdate", "seeking", "seeked", "waiting", "stalled", "progress", "suspend"];
        for (var i = 0; i < evs.length; i++) {
            try { old["on" + evs[i]] = null; } catch (e) { /* ignore */ }
        }
        try {
            if (old.__fp3Detach) old.__fp3Detach();
        } catch (e) { /* ignore */ }
        try {
            old.pause();
            old.removeAttribute("src");
            old.load();
        } catch (e) { /* ignore */ }
        // 回收本播放器占用的 Blob URL（0.1.x 缺失，导致每首 60MB 泄漏）
        try {
            var url = old.__fp3Url;
            if (url && (String(url).indexOf("blob:") === 0)) C.revokeUrl(url);
            old.__fp3Url = null;
        } catch (e) { /* ignore */ }
        try { old.remove(); } catch (e) { /* ignore */ }
    }

    function stopCurrentPlayer() {
        clearErrorRetryTimer();
        var old = S.currentAudioPlayer;
        S.currentAudioPlayer = null;
        disposePlayer(old); // 内部只回收该播放器自己的 __fp3Url
        A.detach();
    }

    // =====================================================================
    // 1.0.3：媒体错误恢复 / 播放地址刷新
    //
    // 为什么必须换 URL：客户端把在线曲的 musicurl 交给插件后，原生播放器
    // 不再消费这个 URL，也就不会触发原生自己的“URL 过期刷新”逻辑。
    // 旧实现只会用同一个过期 URL 反复 load()，并且每次 error 都合成
    // onLoad(code=-1)，客户端等 1 秒后自动切歌 —— 这就是“反复暂停、回开头、切歌”。
    // 现在：错误时先通过客户端注册的 onrequestrefreshsongurl 换新地址，
    // 同一 URL 最多原地重载一次，仍失败才回退原生；整个过程中不重复合成
    // onLoad，也不把内部 reload 的 pause/进度事件送给 UI。
    // =====================================================================
    function notePosition(pos) {
        var n = Number(pos);
        if (isFinite(n) && n >= 0) S._lastKnownPos = n;
    }

    function currentPosition(audio) {
        if ((S._recovering || S._pendingMediaRecovery || S._refresh)
            && isFinite(S._recoveryPos) && S._recoveryPos > 0) {
            return S._recoveryPos;
        }
        var a = audio || S.currentAudioPlayer;
        var t = a ? Number(a.currentTime) : NaN;
        if (isFinite(t) && t > 0) {
            S._lastKnownPos = t;
            return t;
        }
        var last = Number(S._lastKnownPos);
        return isFinite(last) && last > 0 ? last : 0;
    }

    function clearRefresh() {
        var pending = S._refresh;
        if (pending && pending.timer) {
            try { clearTimeout(pending.timer); } catch (e) { /* ignore */ }
            pending.timer = null;
        }
        S._refresh = null;
    }

    function maxUrlRefreshes() {
        return Math.max(1, Number(C.cfgGet("recovery.maxUrlRefreshes", 2)) || 2);
    }

    function canRefreshOnline() {
        var last = S._lastLoad;
        var info = last && last.args && last.args[1];
        if (!info || info.path || !info.musicurl) return false;
        if (info.songId == null || info.songId === "") return false;
        var list = registeredCalls["audioplayer.onrequestrefreshsongurl"];
        return !!(list && list.length);
    }

    function hasRefreshBudget() {
        return (S._refreshAttempts | 0) < maxUrlRefreshes();
    }

    function hasRecoveryLeft() {
        if (canRefreshOnline() && hasRefreshBudget()) return true;
        return (S._softReloadCount | 0) < 1;
    }

    function requestUrlRefresh(reason, pos, proactive) {
        if (!S.enabled || S.isDolbyAtm || S.temporaryDisabled) return false;
        if (!canRefreshOnline() || !hasRefreshBudget()) return false;
        if (S._refresh) return true;
        var last = S._lastLoad;
        var info = last.args[1];
        var id = "fp3r-" + (++S._refreshSeq);
        var at = (isFinite(pos) && pos > 0) ? pos : currentPosition();
        S._recovering = true;
        S._recoveryPos = at;
        S._refreshAttempts = (S._refreshAttempts | 0) + 1;
        var pending = S._refresh = {
            id: id,
            token: S._loadToken,
            songId: info.songId,
            soundQuality: info.soundQuality,
            startedAt: C.nowMs(),
            pos: at,
            reason: reason || "?",
            proactive: !!proactive,
            timer: null
        };
        var timeoutMs = Math.max(0, Number(C.cfgGet("recovery.urlRefreshTimeoutMs", 6000)) || 0);
        pending.timer = setTimeout(function () {
            if (!S._refresh || S._refresh.id !== id) return;
            S._refresh.timer = null;
            onUrlRefreshFailed(id, "timeout");
        }, timeoutMs);
        if (pending.timer && pending.timer.unref) pending.timer.unref();

        var request = {
            songId: info.songId,
            soundQuality: info.soundQuality,
            type: info.type,
            __fp3RefreshId: id
        };
        C.emit("urlRefresh", { phase: "request", reason: pending.reason, songId: info.songId, attempt: S._refreshAttempts });
        var n = triggerRegisteredCallback("audioplayer.onrequestrefreshsongurl", request);
        if (!n) {
            if (S._refresh === pending) {
                try { clearTimeout(pending.timer); } catch (e) { /* ignore */ }
                S._refresh = null;
                S._recovering = false;
            }
            C.log("warn", "请求刷新播放地址：客户端没有注册 onrequestrefreshsongurl");
            return false;
        }
        // 同步返回结果时 S._refresh 已被 onUrlRefreshResult 清空，这里不再覆盖状态
        C.log("info", "请求刷新播放地址（" + pending.reason + "）songId=" + info.songId + " attempt=" + S._refreshAttempts);
        return true;
    }

    function onUrlRefreshResult(res, callback) {
        var pending = S._refresh;
        if (!pending) {
            C.log("debug", "忽略无对应请求的 setRefreshSongUrlResult");
            try { if (typeof callback === "function") callback(true); } catch (e) { /* ignore */ }
            return;
        }
        if (res && typeof res === "object" && res.__fp3RefreshId && res.__fp3RefreshId !== pending.id) {
            C.log("debug", "忽略过期的刷新地址结果");
            try { if (typeof callback === "function") callback(true); } catch (e) { /* ignore */ }
            return;
        }
        if (pending.timer) {
            try { clearTimeout(pending.timer); } catch (e) { /* ignore */ }
            pending.timer = null;
        }
        S._refresh = null;
        var url = res && (res.musicurl || res.url);
        if (!url || typeof url !== "string") {
            C.log("warn", "刷新播放地址返回为空");
            handleUrlRefreshFailure(pending, "empty-url");
            try { if (typeof callback === "function") callback(true); } catch (e) { /* ignore */ }
            return;
        }
        if (pending.token !== S._loadToken || !S.enabled || S.temporaryDisabled || S.isDolbyAtm) {
            C.log("debug", "刷新地址结果已过期（切歌或状态变化）");
            try { if (typeof callback === "function") callback(true); } catch (e) { /* ignore */ }
            return;
        }
        try {
            var last = S._lastLoad;
            var oldArgs = last.args;
            var oldInfo = oldArgs[1] || {};
            var newInfo = {};
            for (var k in oldInfo) {
                if (Object.prototype.hasOwnProperty.call(oldInfo, k)) newInfo[k] = oldInfo[k];
            }
            newInfo.musicurl = url;
            if (res.md5) newInfo.md5 = res.md5;
            last.args = [oldArgs[0], newInfo];
        } catch (e) { /* ignore */ }
        S._urlObtainedAt = C.nowMs();
        C.log("info", "刷新播放地址成功（" + pending.reason + "）");
        C.emit("urlRefresh", { phase: "result", ok: true, reason: pending.reason, songId: pending.songId });
        var at = pending.pos >= 0 ? pending.pos : currentPosition();
        if (S.currentAudioPlayer) restartWithUrl(url, at, "url-refresh");
        else { S._recovering = false; S._pendingMediaRecovery = true; }
        try { if (typeof callback === "function") callback(true); } catch (e) { /* ignore */ }
    }

    function onUrlRefreshFailed(id, reason) {
        var pending = S._refresh;
        if (!pending || pending.id !== id) return;
        if (pending.timer) {
            try { clearTimeout(pending.timer); } catch (e) { /* ignore */ }
            pending.timer = null;
        }
        S._refresh = null;
        handleUrlRefreshFailure(pending, reason);
    }

    function handleUrlRefreshFailure(pending, reason) {
        C.log("warn", "刷新播放地址失败（" + reason + "）");
        C.emit("urlRefresh", { phase: "error", ok: false, reason: reason, songId: pending.songId });
        if (pending.token !== S._loadToken || S.temporaryDisabled) {
            S._recovering = false;
            return;
        }
        if (pending.proactive) {
            // 主动刷新失败：旧 URL 可能仍有效，继续播放，不升级
            S._recovering = false;
            if (S.playIntent && S.currentAudioPlayer) requestPlay(S.currentAudioPlayer, S.generation, "refresh-failed");
            return;
        }
        S._recoveryPos = pending.pos;
        if (!S.playIntent) {
            S._pendingMediaRecovery = true;
            S._recovering = false;
            return;
        }
        if ((S._softReloadCount | 0) < 1) {
            S._softReloadCount = (S._softReloadCount | 0) + 1;
            softReload(S._recoveryPos, "url-refresh-failed");
            return;
        }
        S._recovering = false;
        S._errorRecoveryExhausted = true;
        nativeNcmFallback("url-refresh-failed");
    }

    function restartWithUrl(url, pos, reason) {
        if (!S.enabled || S.isDolbyAtm || S.temporaryDisabled) return false;
        var at = (isFinite(pos) && pos > 0) ? pos : currentPosition();
        S._recovering = true;
        S._recoveryPos = at;
        S._pendingSeek = at > 0 ? at : -1;
        S.info.url = "(online) " + String(url).slice(0, 160);
        C.log("warn", "restartWithUrl（" + (reason || "?") + "）pos=" + at.toFixed(2) + "s");
        C.emit("watchdogAction", { step: "reload", pos: at, reason: reason || "url-refresh" });
        var gen = ++S.generation;
        var audio2;
        try {
            audio2 = new Audio(url);
        } catch (e) {
            C.log("error", "restartWithUrl new Audio 失败：" + C.safeErr(e));
            nativeNcmFallback("url-refresh-rebuild-failed");
            return false;
        }
        var ok = installPlayer(audio2, gen, null);
        if (ok && S.playIntent) requestPlay(audio2, gen, "url-refresh");
        if (ok && S.watchdog && S.watchdog.onNewTrack) S.watchdog.onNewTrack();
        return !!ok;
    }

    function beginMediaRecovery(reason, pos) {
        if (!S.enabled || S.isDolbyAtm || S.temporaryDisabled) return false;
        var at = (isFinite(pos) && pos > 0) ? pos : currentPosition();
        S._recoveryPos = at;
        if (S._recovering && S._refresh) return true;
        S._pendingMediaRecovery = true;
        if (canRefreshOnline() && hasRefreshBudget()) {
            if (requestUrlRefresh(reason, at, false)) return true;
        }
        if ((S._softReloadCount | 0) < 1) {
            S._softReloadCount = (S._softReloadCount | 0) + 1;
            return softReload(at, reason || "audio-error");
        }
        S._pendingMediaRecovery = false;
        S._errorRecoveryExhausted = true;
        S._recovering = false;
        C.log("error", "音频元素连续报错，恢复预算已耗尽，回退原生播放");
        nativeNcmFallback(reason || "audio-error");
        return false;
    }

    function shouldRefreshUrlOnPlay() {
        if (!canRefreshOnline() || !hasRefreshBudget() || S._refresh) return false;
        var maxAge = Number(C.cfgGet("recovery.urlRefreshAgeMs", 900000));
        if (!isFinite(maxAge) || maxAge < 0) return false;
        return (C.nowMs() - (S._urlObtainedAt || 0)) >= maxAge;
    }

    function reportTerminalLoadError(reason) {
        if (!S.enabled) return;
        if (S._terminalErrorReported === S._loadToken) return;
        S._terminalErrorReported = S._loadToken;
        S._loadReported = true;
        triggerRegisteredCallback("audioplayer.onLoad", S.currentAudioId[0], {
            activeCode: 0,
            code: -1,
            duration: 0,
            errorCode: S.info.lastError || -1,
            errorString: reason || "frontend-audio-error"
        });
    }

    // =====================================================================
    // 播放驱动（3.0.0）
    //
    // 2.0.0 的 `canplay` 里只有 `audio.play().catch(err => debugLog(...))`：
    // play() 被 CEF 拒绝（无用户手势 / 上下文挂起 / 元素内部状态异常）时，
    // **除了日志什么都没发生** —— 元素保持 paused，进度条不动，
    // 拖动只改 currentTime 也不会重启播放。这就是用户看到的「突然卡死」。
    // 现在：拒绝即分类处理 + 有限重试 + 交给看门狗升级。
    // =====================================================================
    function watchdog() { return S.watchdog; }

    function clearErrorRetryTimer() {
        if (S._errorRetryTimer == null) return;
        try { clearTimeout(S._errorRetryTimer); } catch (e) { /* ignore */ }
        S._errorRetryTimer = null;
    }

    function noteWatchdog(type) {
        try { if (S.watchdog && S.watchdog.note) S.watchdog.note(type); } catch (e) { /* ignore */ }
    }

    function requestPlay(audio, gen, reason) {
        if (!audio || gen !== S.generation || S.currentAudioPlayer !== audio) return false;
        if (reason === "ui") S.playIntent = true;
        if (!S.playIntent) return false;
        var p = null;
        try {
            p = audio.play();
        } catch (e) {
            onPlayRejected(audio, gen, e, (reason || "?") + ":sync");
            return false;
        }
        if (p && typeof p.then === "function") {
            p.then(function () {
                if (gen !== S.generation || S.currentAudioPlayer !== audio || S.playIntent) return;
                try { audio.pause(); } catch (e) { /* ignore */ }
            }, function (err) {
                onPlayRejected(audio, gen, err, (reason || "?") + ":promise");
            });
        } else if (p && typeof p.catch === "function") {
            p.catch(function (err) { onPlayRejected(audio, gen, err, (reason || "?") + ":promise"); });
        }
        return true;
    }

    function onPlayRejected(audio, gen, err, reason) {
        if (gen !== S.generation || S.currentAudioPlayer !== audio || !S.playIntent) return;
        var name = (err && (err.name || err.message)) || "unknown";
        S.lastPlayError = name;
        C.log("warn", "play() 被拒绝（" + reason + "）：" + name);

        if (name === "AbortError") {
            // 切歌 / seek 打断，正常现象，交给时间线与看门狗，不在这里重试
            return;
        }
        if (name === "NotAllowedError") {
            // 浏览器自动播放策略拒绝（典型场景：开机自启后自动续播，页面还没有用户手势）。
            // 重试不会解除策略，等看门狗逐级升级又会静音十几秒，直接立刻交回原生播放。
            C.log("warn", "play() 被自动播放策略拒绝，立即回退原生播放");
            nativeNcmFallback("autoplay-blocked");
            return;
        }
        if (S.playRetries >= Math.max(0, Number(C.cfgGet("recovery.maxPlayRetries", 2)))) {
            C.log("error", "play() 连续 " + S.playRetries + " 次被拒绝，等待看门狗升级处理");
            return;
        }
        S.playRetries++;
        var attempt = S.playRetries;
        var retry = function () {
            if (gen !== S.generation || S.currentAudioPlayer !== audio || !S.playIntent) return;
            if (!audio.paused) { S.playRetries = 0; return; }
            A.resumeContext("playRetry" + attempt);
            requestPlay(audio, gen, "retry" + attempt);
        };
        // 重试节奏可配置：测试里调到几毫秒就能确定性地验证（生产默认 130ms 退避）
        var base = Math.max(0, Number(C.cfgGet("recovery.playRetryDelayMs", 130)) || 0);
        var timer = setTimeout(retry, base * attempt);
        if (timer && timer.unref) timer.unref();
    }

    /** 返回包含 t 的 buffered 区间末端（旧版取 buffered.end(0)，前跳后读数会失真） */
    function bufferedEndAt(audio, t) {
        try {
            var b = audio.buffered;
            if (!b || !b.length) return 0;
            var at = isFinite(t) ? t : 0;
            for (var i = 0; i < b.length; i++) {
                if (at >= b.start(i) - 0.5 && at <= b.end(i) + 0.5) return b.end(i);
            }
            return b.end(b.length - 1);
        } catch (e) { return 0; }
    }

    function bindPlayerEvents(audio, gen) {
        function live() {
            return gen === S.generation && S.currentAudioPlayer === audio;
        }
        var handlers = [];

        function add(type, fn) {
            try {
                audio.addEventListener(type, fn);
                handlers.push([type, fn]);
            } catch (e) { /* ignore */ }
        }

        add("play", function () {
            if (!live()) return;
            S.info.playState = 1;
            S.info.lastPlayStartTime = C.nowMs();
            triggerRegisteredCallback(
                "audioplayer.onPlayState",
                S.currentAudioId[0],
                String(S.currentAudioId[1]).replace(/\|(\S+)\|/, "|resume|"),
                1
            );
            C.emit("playState", { state: 1, audioId: S.currentAudioId[0] });
            var b = g.FPAudioBus;
            if (b && b.EVENTS) b.emit(b.EVENTS.PLAY_STATE, { state: 1, audioId: S.currentAudioId[0] });
        });

        add("pause", function () {
            if (!live()) return;
            // 内部 reload 期间元素会被 pause/load，这只是实现细节，不是用户的暂停操作
            if (S._recovering && S.playIntent) return;
            if (isFinite(audio.currentTime) && audio.currentTime > 0) notePosition(audio.currentTime);
            if (S.lyrics && S.lyrics.noteTransport) S.lyrics.noteTransport("pause");
            S.info.playState = 2;
            S.playedTime += C.nowMs() - S.info.lastPlayStartTime;
            S.info.playedTime = S.playedTime;
            triggerRegisteredCallback(
                "audioplayer.onPlayState",
                S.currentAudioId[0],
                String(S.currentAudioId[1]).replace(/\|(\S+)\|/, "|pause|"),
                2
            );
            C.emit("playState", { state: 2, audioId: S.currentAudioId[0] });
            var b = g.FPAudioBus;
            if (b && b.EVENTS) b.emit(b.EVENTS.PLAY_STATE, { state: 2, audioId: S.currentAudioId[0] });
        });

        add("ended", function () {
            if (!live()) return;
            if (S._recovering) return;
            S.playIntent = false;
            if (S.lyrics && S.lyrics.noteTransport) S.lyrics.noteTransport("end");
            S.playedTime += C.nowMs() - S.info.lastPlayStartTime;
            triggerRegisteredCallback("audioplayer.onEnd", S.currentAudioId[0], {
                activeCode: 0,
                code: 0,
                errorCode: 0,
                errorString: "",
                playedTime: S.playedTime
            });
            triggerRegisteredCallback("audioplayer.onPlayProgress", S.currentAudioId[0], 0, 0);
            S.playedTime = 0;
            S.info.playedTime = 0;
        });

        add("canplay", function () {
            if (!live()) return;
            S.loadStamp = 0;
            if (S.errorRetries === 1 && !S._errorRecoveryAttempted) {
                clearErrorRetryTimer();
                S._errorRecoveryAttempted = true;
            }
            S.info.lastError = undefined;
            S._pendingMediaRecovery = false;
            S._recovering = false;
            noteWatchdog("canplay");
            triggerRegisteredCallback("audioplayer.onPlayProgress", S.currentAudioId[0], audio.currentTime || 0, S.info.loadProgress || 0);
            S.info.duration = audio.duration;
            S.info.currentAudioId = S.currentAudioId.join(",");
            if (S.playIntent) requestPlay(audio, gen, "canplay");
        });

        // 3.0.0：补齐缓冲/恢复类事件。旧版完全没有这些监听，
        // 于是「网络卡住了」对插件是不可见的 —— 看门狗也就无从下手。
        ["loadedmetadata", "seeking", "seeked", "ratechange", "pause", "waiting", "playing"].forEach(function (ev) {
            add(ev, function () { if (live()) A.updateFade(audio, true); });
        });
        function syncMedia(kind) {
            if (!live() || !S.enabled || S.temporaryDisabled || S.isDolbyAtm || !S.lyrics ||
                S._recovering || S._pendingMediaRecovery) return;
            try {
                if (kind === "seeking") S.lyrics.seeking();
                else if (!audio.seeking && audio.readyState >= 1) {
                    if (kind === "seeked") S.lyrics.landed();
                    else S.lyrics.syncDirect();
                }
            } catch (e) { C.log("warn", "歌词定位未完成：" + C.safeErr(e)); }
        }
        // CEF can throttle window timers while the player is minimized. Use
        // media events as a second wake-up source, never as a second clock.
        ["seeking", "seeked", "timeupdate", "pause"].forEach(function (kind) {
            add(kind, function () {
                syncMedia(kind);
                if (kind === "seeked" && live() && !audio.seeking && audio.readyState >= 1) {
                    notifyPlayback("SEEKED");
                }
            });
        });
        add("timeupdate", function () { if (live()) A.updateFade(audio, false); });
        add("playing", function () {
            if (!live()) return;
            S._pendingMediaRecovery = false;
            S._recovering = false;
            S.playRetries = 0;
            S.info.lastError = undefined;
            if (S.lyrics && S.lyrics.noteTransport) S.lyrics.noteTransport("playing");
            syncMedia("playing");
            noteWatchdog("playing");
            C.emit("buffering", { stalled: false, audioId: S.currentAudioId[0] });
        });

        add("waiting", function () {
            if (!live()) return;
            if (S._recovering) return;
            if (S.lyrics && S.lyrics.noteTransport) S.lyrics.noteTransport("waiting");
            noteWatchdog("waiting");
            C.emit("buffering", { stalled: true, audioId: S.currentAudioId[0] });
        });

        add("stalled", function () {
            if (!live()) return;
            if (S._recovering) return;
            noteWatchdog("stalled");
            C.emit("buffering", { stalled: true, audioId: S.currentAudioId[0] });
        });

        add("suspend", function () {
            if (!live()) return;
            if (S._recovering) return;
            noteWatchdog("suspend");
        });

        add("progress", function () {
            if (!live()) return;
            if (S._recovering) return;
            var t = audio.currentTime || 0;
            var end = bufferedEndAt(audio, t);
            var dur = audio.duration;
            if (isFinite(dur) && dur > 0 && end > 0) {
                S.info.loadProgress = C.clamp(end / dur, 0, 1);
                notePosition(t);
                triggerRegisteredCallback("audioplayer.onPlayProgress", S.currentAudioId[0], t, S.info.loadProgress);
            }
        });

        add("loadedmetadata", function () {
            if (!live()) return;
            S.loadStamp = 0;
            // softReload / rebuild 之后把播放位置补回去
            if (S._pendingSeek >= 0) {
                var pos = S._pendingSeek;
                S._pendingSeek = -1;
                try { audio.currentTime = pos; } catch (e) { /* ignore */ }
                notePosition(pos);
            }
            // 每次客户端 audioplayer.load 只报告一次成功 onLoad。
            // 内部 softReload / rebuild / URL 刷新绝不能再合成一次，否则客户端会重复 play/seek。
            if (!S._loadReported) {
                S._loadReported = true;
                triggerRegisteredCallback("audioplayer.onLoad", S.currentAudioId[0], {
                    activeCode: 0,
                    code: 0,
                    duration: audio.duration,
                    errorCode: 0,
                    errorString: ""
                });
            }
            if (!S.playIntent) {
                S._recovering = false;
                S._pendingMediaRecovery = false;
            }
        });

        add("error", function () {
            if (!live()) return;
            S.info.lastError = audio.error ? audio.error.code : undefined;
            var failPos = currentPosition(audio);
            C.log("warn", "frontend audio error code=" + S.info.lastError + " pos=" + failPos.toFixed(2) + "s");
            if (S._errorRecoveryExhausted) {
                C.log("debug", "忽略本曲已耗尽恢复预算后的重复媒体 error");
                return;
            }
            if (S._recovering && S._refresh) {
                C.log("debug", "媒体 error 发生在地址刷新进行中，等待刷新结果");
                return;
            }
            clearErrorRetryTimer();
            S.errorRetries = (S.errorRetries || 0) + 1;
            S._pendingMediaRecovery = true;
            S._recoveryPos = failPos;
            if (!S.playIntent) {
                C.log("warn", "音频元素报错；用户已暂停，等待手动继续时再恢复");
                return;
            }
            if (!hasRecoveryLeft()) {
                S._pendingMediaRecovery = false;
                S._errorRecoveryExhausted = true;
                C.log("error", "音频元素连续报错，恢复预算已耗尽，回退原生播放");
                nativeNcmFallback("audio-error");
                return;
            }
            C.log("info", "音频元素报错，准备恢复（pos=" + failPos.toFixed(2) + "s）");
            var errDelay = Math.max(0, Number(C.cfgGet("recovery.errorRetryDelayMs", 400)) || 0);
            S._errorRetryTimer = setTimeout(function () {
                S._errorRetryTimer = null;
                if (gen !== S.generation || S.currentAudioPlayer !== audio || !S.playIntent) return;
                S._errorRecoveryAttempted = true;
                beginMediaRecovery("audio-error", failPos);
            }, errDelay);
            if (S._errorRetryTimer && S._errorRetryTimer.unref) S._errorRetryTimer.unref();
        });

        audio.__fp3Detach = function () {
            for (var i = 0; i < handlers.length; i++) {
                try { audio.removeEventListener(handlers[i][0], handlers[i][1]); } catch (e) { /* ignore */ }
            }
            handlers.length = 0;
            audio.__fp3Detach = null;
        };
        return audio.__fp3Detach;
    }

    function installPlayer(audio, gen, url) {
        if (gen !== S.generation) {
            try { audio.pause(); } catch (e) { /* ignore */ }
            // 竞态败者：立刻回收自己刚建的 URL，避免泄漏
            if (url && String(url).indexOf("blob:") === 0) C.revokeUrl(url);
            return false;
        }
        stopCurrentPlayer();
        S.currentAudioPlayer = audio;
        audio.__fp3Generation = gen;
        C.emit("frontendPlayerAttached", { audioId: S.currentAudioId[0], generation: gen });
        audio.__fp3Url = url || null;
        audio.preload = "auto";
        audio.crossOrigin = "anonymous";
        try { audio.playbackRate = S.playbackRate; } catch (e) {}
        audio.volume = S.volume == null ? 0.5 : S.volume;
        try { audio.currentTime = 0; } catch (e) { /* ignore */ }
        bindPlayerEvents(audio, gen);
        A.attachGraph(audio, { isDolbyAtm: false });
        S.loadStamp = C.nowMs();
        if (S._announcedTrack !== S._loadToken) {
            S._announcedTrack = S._loadToken;
            notifyPlayback("TRACK");
        }
        return true;
    }

    // =====================================================================
    // 自愈动作（看门狗调用）
    // =====================================================================

    /** 第 2 级：原元素重新 load，并在 loadedmetadata 里补回播放位置 */
    function softReload(pos, reason) {
        var audio = S.currentAudioPlayer;
        if (!audio) return false;
        if (reason === "audio-error" || reason === "audio-error-resume") S._errorRecoveryAttempted = true;
        var at = (isFinite(pos) && pos > 0) ? pos : 0;
        S._recovering = true;
        S._recoveryPos = at;
        S._pendingMediaRecovery = false;
        S._pendingSeek = at;
        C.log("warn", "softReload（" + (reason || "?") + "）pos=" + at.toFixed(2) + "s");
        C.emit("watchdogAction", { step: "reload", pos: at, reason: reason || "?" });
        try {
            audio.load();
        } catch (e) {
            C.log("error", "softReload load() 失败：" + C.safeErr(e));
            return rebuildPlayer(at, "reload-failed");
        }
        // load() 之后立刻 play()：多数情况下会 AbortError，由 canplay 再拉起；
        // 若元素已经可以播而不响应，这一步能让它立刻动起来。
        if (S.playIntent) requestPlay(audio, S.generation, "softReload");
        return true;
    }

    /** 第 3 级：换一个全新的 <audio> 元素重建整条链路（元素内部坏掉时唯一的路） */
    function rebuildPlayer(pos, reason) {
        var old = S.currentAudioPlayer;
        if (!old) return false;
        var url = old.__fp3Url || old.src;
        if (!url) return false;
        var resumeAt = (isFinite(pos) && pos > 0) ? pos : (old.currentTime || 0);
        S._recovering = true;
        S._recoveryPos = resumeAt;
        S._pendingMediaRecovery = false;
        C.log("warn", "rebuildPlayer（" + (reason || "?") + "）pos=" + resumeAt.toFixed(2) + "s");
        C.emit("watchdogAction", { step: "rebuild", pos: resumeAt, reason: reason || "?" });

        var gen = ++S.generation;
        // 先把 URL 所有权从旧元素上摘下来，避免 stopCurrentPlayer 把它 revoke 掉
        try { old.__fp3Url = null; } catch (e) { /* ignore */ }

        var audio2;
        try {
            audio2 = new Audio(url);
        } catch (e) {
            C.log("error", "rebuildPlayer new Audio 失败：" + C.safeErr(e));
            nativeNcmFallback("rebuild-failed");
            return false;
        }
        S._pendingSeek = resumeAt > 0 ? resumeAt : -1;
        var ok = installPlayer(audio2, gen, url);
        if (ok && S.watchdog && S.watchdog.onNewTrack) S.watchdog.onNewTrack();
        return !!ok;
    }

    /** 原生回退后原生自己也没进展时的最后一招：重新下发一次 load */
    function cancelNativeRetry() {
        if (S._nativeReloadTimer) {
            clearTimeout(S._nativeReloadTimer);
            S._nativeReloadTimer = null;
        }
        S._nativeReloadTries = 0;
    }

    function nativeReload(reason) {
        var last = S._lastLoad;
        if (!originCall || !last || !last.args) return false;
        C.log("warn", (reason ? "原生回退 load 重试：" : "看门狗：") + "重新下发原生 audioplayer.load");
        C.emit("watchdogAction", { step: "nativeReload", reason: reason || "watchdog" });
        try {
            nativeBypassCall("audioplayer.load", last.callback || function () { }, last.args);
            S.progressStamp = C.nowMs();
            return true;
        } catch (e) {
            C.log("error", "nativeReload 失败：" + C.safeErr(e));
            return false;
        }
    }

    // =====================================================================
    // .ncm 解密：Worker → 分片 → 同步，逐级回退
    // =====================================================================
    function getNcmSync() {
        var n = g.__FP3_NCM__ || g.NCMDecrypt;
        return (n && typeof n.decryptNcm === "function") ? n : null;
    }

    function getNcmAsync() {
        return g.__FP3_NCM_ASYNC__ || null;
    }

    function getWorker() {
        if (ncmWorker || ncmWorkerBroken) return ncmWorker;
        var async = getNcmAsync();
        if (!async || typeof async.createWorkerDecryptor !== "function") return null;
        try {
            ncmWorker = async.createWorkerDecryptor();
        } catch (e) {
            ncmWorker = null;
        }
        if (!ncmWorker) {
            ncmWorkerBroken = true;
            C.log("warn", "ncm worker unavailable → 主线程分片解密");
        } else {
            try { S.ncmWorkerRef = ncmWorker; } catch (e) { /* ignore */ }
            C.log("info", "ncm worker ready");
        }
        return ncmWorker;
    }

    function decryptSyncFallback(ab) {
        var ncm = getNcmSync();
        if (!ncm) return Promise.reject(new Error("NCMDecrypt missing"));
        return new Promise(function (resolve, reject) {
            // 让出一帧，避免与 UI 绘制抢同一帧
            setTimeout(function () {
                try { resolve(ncm.decryptNcm(ab)); } catch (e) { reject(e); }
            }, 0);
        });
    }

    function decryptChunkedFallback(ab) {
        var async = getNcmAsync();
        var cfg = C.cfgGet("ncm", {}) || {};
        if (!async || typeof async.decryptNcmChunked !== "function" || cfg.chunkedFallback === false) {
            return decryptSyncFallback(ab);
        }
        return async.decryptNcmChunked(ab, {
            chunkBytes: cfg.chunkBytes || 4 * 1024 * 1024,
            onProgress: function (ratio) { C.emit("ncmProgress", { ratio: ratio }); }
        }).catch(function (err) {
            C.log("warn", "chunked decrypt failed → sync: " + C.safeErr(err));
            return decryptSyncFallback(ab);
        });
    }

    function decryptAsync(ab) {
        var cfg = C.cfgGet("ncm", {}) || {};
        if (cfg.worker === false) return decryptChunkedFallback(ab);
        var w = getWorker();
        if (!w) return decryptChunkedFallback(ab);
        return w.decrypt(ab, { timeoutMs: 25000 }).catch(function (err) {
            C.log("warn", "worker decrypt failed (" + C.safeErr(err) + ") → 分片回退");
            ncmWorkerBroken = true;
            try { w.terminate(); } catch (e) { /* ignore */ }
            ncmWorker = null;
            try { S.ncmWorkerRef = null; } catch (e2) { /* ignore */ }
            return decryptChunkedFallback(ab);
        });
    }

    function terminateNcmWorker() {
        var w = ncmWorker || S.ncmWorkerRef;
        ncmWorker = null;
        ncmWorkerBroken = false;
        try { S.ncmWorkerRef = null; } catch (e) { /* ignore */ }
        try { if (w && typeof w.terminate === "function") w.terminate(); } catch (e) { /* ignore */ }
    }

    function mountDecrypted(result, pstr, nextGen) {
        if (nextGen !== S.generation) return;
        if (!result || !result.audio || !result.audio.length || !result.format) {
            C.log("error", "ncm result invalid: format=" + (result && result.format) + " bytes=" + (result && result.audio && result.audio.length));
            nativeNcmFallback("decrypt-invalid");
            return;
        }
        var blob;
        try {
            blob = new Blob([result.audio], { type: result.mime });
        } catch (e) {
            C.log("error", "blob create failed: " + C.safeErr(e));
            nativeNcmFallback("blob-failed");
            return;
        }
        var url = C.createTrackedObjectUrl(blob, { kind: "ncm", bytes: result.audio.length, track: pstr });
        if (!url) {
            nativeNcmFallback("objecturl-failed");
            return;
        }
        S.info.url = "(ncm-frontend:" + result.format + ") " + pstr;
        C.log("info", "ncm mounted format=" + result.format + " bytes=" + result.audio.length
            + " via=" + (result.viaWorker ? "worker" : (result.chunked ? "chunked" : "sync"))
            + " decryptMs=" + (result.durationMs || "?"));
        C.writeDiag("fp3-ncm-mount.json", {
            time: C.iso(),
            path: pstr,
            format: result.format,
            mime: result.mime,
            audioBytes: result.audio.length,
            head: Array.prototype.slice.call(result.audio.subarray(0, 8)),
            viaWorker: !!result.viaWorker,
            chunked: !!result.chunked,
            decryptMs: result.durationMs || null,
            ok: true
        }, true);
        var audio = new Audio(url);
        installPlayer(audio, nextGen, url);
    }

    function restoreFrontend(reason) {
        var last = S._lastLoad;
        if (!S.enabled || S.isDolbyAtm || !last || !last.args || !originCall) return false;
        if (!S.temporaryDisabled) return !!S.currentAudioPlayer;
        var resumeAt = currentPosition();
        // 重放最近一次由宿主提供的完整 load 参数，让在线流、本地挂载和 .ncm
        // 都重新经过同一条前端装载路径；不要复用已经失效的原生播放器状态。
        S.temporaryDisabled = false;
        S.playIntent = true;
        C.log("info", "尝试从原生回退恢复前端播放（" + (reason || "manual") + "）");
        C.emit("frontendRestoreStarting", { reason: reason || "manual", audioId: S.currentAudioId[0] });
        try {
            var result = onAudioplayerLoad(last.callback || function () { }, last.args);
            if (result && result.passthrough) {
                S.temporaryDisabled = true;
                return false;
            }
            // 重新装载后要从原生当前进度继续，而不是从 0 开始
            S._recoveryPos = resumeAt;
            S._pendingSeek = resumeAt > 0 ? resumeAt : -1;
            notePosition(resumeAt);
            // 手工从原生回退恢复时，若这是在线的旧地址，立即换一次新的
            if (canRefreshOnline()) requestUrlRefresh("restore", resumeAt, true);
            return true;
        } catch (e) {
            S.temporaryDisabled = true;
            C.log("error", "恢复前端播放失败：" + C.safeErr(e));
            return false;
        }
    }

    function nativeNcmFallback(reason) {
        // 统一原生回退：把这次 load 原样交回 native 播放器。
        // 依赖 S._lastLoad（onAudioplayerLoad 入口处写入），因此同步/异步失败路径共用。
        var last = S._lastLoad || {};
        cancelNativeRetry();
        var resumeAt = 0;
        if (S.currentAudioPlayer) {
            var ct = Number(S.currentAudioPlayer.currentTime);
            if (isFinite(ct) && ct > 0) resumeAt = ct;
        }
        if (resumeAt <= 0 && isFinite(S._recoveryPos) && S._recoveryPos > 0) resumeAt = S._recoveryPos;
        if (resumeAt <= 0) resumeAt = Number(S._lastKnownPos) || 0;
        S._nativeResumePos = resumeAt > 0 ? resumeAt : -1;
        S._nativeResumePlayId = last.args ? last.args[0] : null;
        // 自动播放被拒等回退：客户端原本的 play 命令被前端“假成功”吞掉了，
        // 原生只收到 load 不会自己出声（真机实测 playedTime 一直为 0）。
        // 记录原 play 参数，原生 onLoad 成功后补发一次原生 play。
        S._nativePendingPlay = (reason === "disabled")
            ? null
            : ((S.playIntent && S._nativePlayArgs) ? S._nativePlayArgs.slice(0, 2) : null);
        if (resumeAt > 0) notePosition(resumeAt);
        clearErrorRetryTimer();
        clearRefresh();
        S._pendingNativeFallback = false;
        S._pendingMediaRecovery = false;
        S._recovering = false;
        S._errorRecoveryExhausted = true;
        S.info.url = "(native-fallback) " + (last.path || (last.args && last.args[1] && last.args[1].musicurl) || "");
        S.generation++;
        stopCurrentPlayer();
        // 原生要自己出声了：先把歌词镜像解除（否则原生还停在 0 音量 → 依旧无声）
        if (S.lyrics && S.lyrics.onNativeFallback) S.lyrics.onNativeFallback();
        if (S.watchdog) S.watchdog.onNewTrack();
        C.log("warn", "native fallback: " + (reason || "unknown"));
        C.emit("nativeFallback", { reason: reason || "unknown" });
        if (!originCall || !last.args) {
            S.temporaryDisabled = false;
            S.playIntent = false;
            S._nativePendingPlay = null;
            reportTerminalLoadError("native-fallback-unavailable");
            return false;
        }
        S.temporaryDisabled = true;
        try {
            nativeBypassCall("audioplayer.load", function () {
                var p = arguments[0];
                C.log("info", "native fallback load callback: code=" + (p && p.code) + " args=" + arguments.length);
                if (typeof last.callback === "function") return last.callback.apply(this, arguments);
            }, last.args);
            return true;
        } catch (e) {
            S.temporaryDisabled = false;
            S.playIntent = false;
            S._nativePendingPlay = null;
            C.log("error", "native fallback load failed: " + C.safeErr(e));
            reportTerminalLoadError("native-fallback-failed");
            return false;
        }
    }

    /** 原生回退后等原生 load 成功，再把失败位置 seek 回去（避免回退到 0 秒） */
    function maybeResumeNativePosition(payload) {
        if (!S.temporaryDisabled || !originCall) return;
        if (!payload || payload.code !== 0) return;
        var pos = Number(S._nativeResumePos);
        var last = S._lastLoad || {};
        var playId = S._nativeResumePlayId != null
            ? String(S._nativeResumePlayId)
            : String((last.args && last.args[0]) || "");
        if (isFinite(pos) && pos > 0 && playId) {
            S._nativeResumePos = -1;
            S._nativeResumePlayId = null;
            var seekId = "fp3resume-" + (++S._refreshSeq);
            try {
                nativeBypassCall("audioplayer.seek", function () { }, [playId, seekId, pos]);
                notePosition(pos);
                C.log("info", "原生续播：恢复位置 " + pos.toFixed(2) + "s");
                C.emit("nativeResumeSeek", { pos: pos });
            } catch (e) {
                C.log("warn", "原生续播 seek 失败：" + C.safeErr(e));
            }
        } else {
            S._nativeResumePos = -1;
            S._nativeResumePlayId = null;
        }
        if (S._nativePendingPlay && S.playIntent) {
            var pargs = S._nativePendingPlay;
            S._nativePendingPlay = null;
            try {
                nativeBypassCall("audioplayer.play", function () { }, [String(pargs[0]), String(pargs[1])]);
                C.log("info", "原生回退：补发 play 启动原生播放");
                C.emit("nativeResumePlay", { audioId: String(pargs[0]) });
            } catch (e2) {
                C.log("warn", "原生续播 play 失败：" + C.safeErr(e2));
            }
        }
    }

    // =====================================================================
    // audioplayer.load 拦截
    // =====================================================================
    function onAudioplayerLoad(callback, args) {
        var audioId = args && args[0];
        var audioInfo = (args && args[1]) || {};
        var nextGen = ++S.generation;
        var cfg = C.getConfig();

        // 记录本次 load 供任意异步失败路径回退（nativeNcmFallback 使用）
        S._lastLoad = { args: args, callback: callback, path: audioInfo.path };
        S._disableHandoff = null;
        S._nativePlayArgs = null;
        S._nativePendingPlay = null;
        cancelNativeRetry();
        clearErrorRetryTimer();
        clearRefresh();
        S._loadToken = (S._loadToken | 0) + 1;
        S._loadReported = false;
        S._terminalErrorReported = -1;
        S._recovering = false;
        S._pendingMediaRecovery = false;
        S._recoveryPos = -1;
        S._lastKnownPos = 0;
        S._nativeResumePos = -1;
        S._nativeResumePlayId = null;
        S._refreshAttempts = 0;
        S._softReloadCount = 0;
        S._urlObtainedAt = C.nowMs();

        function fallbackToNative(reason) {
            return nativeNcmFallback(reason);
        }

        S.currentAudioId = [audioId, audioId];
        S.playIntent = true;

        var format = audioInfo.format;
        var musicurl = audioInfo.musicurl;
        var path = audioInfo.path;

        S.isDolbyAtm = format === "mp4" || (musicurl && String(musicurl).indexOf(".mp4") >= 0);
        S.temporaryDisabled = false;
        S.playedTime = 0;
        S.info.playProgress = 0;
        S.info.loadProgress = 0;
        S.loadStamp = C.nowMs();
        // 3.0.0：新曲目 → 重置自愈阶梯与播放失败计数
        S.playRetries = 0;
        S.errorRetries = 0;
        S._errorRecoveryAttempted = false;
        S._errorRecoveryExhausted = false;
        S._pendingNativeFallback = false;
        S.info.lastError = undefined;
        clearErrorRetryTimer();
        S._pendingSeek = -1;
        S.progressStamp = C.nowMs();
        if (S.watchdog) S.watchdog.onNewTrack();

        if (cfg.probe && cfg.probe.firstLoadDump && !loadDumpDone) {
            loadDumpDone = true;
            C.writeDiag("fp3-first-load.json", {
                time: C.iso(),
                version: VERSION,
                audioId: audioId,
                audioInfoKeys: Object.keys(audioInfo),
                audioInfo: {
                    format: format,
                    musicurl: musicurl ? String(musicurl).slice(0, 200) : musicurl,
                    path: path
                }
            }, true);
        }

        // 立刻暂停旧前端播放器（事件由 generation 守卫）
        if (S.currentAudioPlayer) {
            try { S.currentAudioPlayer.pause(); } catch (e) { /* ignore */ }
        }

        // 杜比 / MP4：交回原生
        if (S.isDolbyAtm || (!path && !musicurl)) {
            S.temporaryDisabled = !S.isDolbyAtm;
            if (S.lyrics) S.lyrics.onNativeFallback();
            C.log("debug", S.isDolbyAtm ? "dolby/mp4 → native passthrough" : "missing source → native passthrough");
            S.generation++;
            stopCurrentPlayer();
            return { passthrough: true };
        }

        try { if (originCall) nativeBypassCall("audioplayer.pause", function () { }, ["", ""]); } catch (e) { /* ignore */ }

        // 3.0.0：桌面歌词镜像。3.3.0 起改为**按需**：
        // 只有 shouldMirror()（歌词窗口被证据证明在用 / 策略 always / 手动钉住）才镜像，
        // 其余时刻一个 channel 调用都不发 —— 这样"不看歌词时"不会付出双解码的代价。
        if (S.lyrics) {
            try {
                S.lyrics.onFrontendLoad(audioId, audioInfo, args);
            } catch (e) {
                C.log("warn", "lyrics mirror 启动失败：" + C.safeErr(e));
            }
        }

        if (path) {
            var pstr = String(path);
            if (/\.ncm\s*$/i.test(pstr)) {
                S.info.url = "(ncm-pending) " + pstr;
                S.ncmJob++;
                var job = S.ncmJob;
                betterncm.fs.readFile(pstr).then(function (file) {
                    if (file && typeof file.arrayBuffer === "function") return file.arrayBuffer();
                    if (file && file.buffer) return file.buffer;
                    if (file instanceof ArrayBuffer) return file;
                    throw new Error("unexpected readFile result");
                }).then(function (ab) {
                    if (nextGen !== S.generation || job !== S.ncmJob) {
                        C.log("debug", "ncm job superseded, drop");
                        return;
                    }
                    return decryptAsync(ab).then(function (r) {
                        mountDecrypted(r, pstr, nextGen);
                    });
                }).catch(function (err) {
                    C.log("error", "ncm path failed: " + C.safeErr(err));
                    C.writeDiag("fp3-ncm-mount.json", {
                        time: C.iso(),
                        path: pstr,
                        error: String((err && err.message) || err)
                    }, true);
                    if (nextGen === S.generation) fallbackToNative("ncm-failed");
                });
                return { cancel: true };
            }

            S.info.url = "(local) " + pstr;
            betterncm.fs.mountFile(pstr).then(function (url) {
                if (nextGen !== S.generation) return;
                var tracked = (String(url).indexOf("blob:") === 0) ? C.trackUrl(url, { kind: "mount", track: pstr }) : url;
                S.info.url = "(local-mount) " + pstr;
                installPlayer(new Audio(tracked), nextGen, tracked);
            }).catch(function (err) {
                C.log("error", "mountFile failed: " + C.safeErr(err));
                if (nextGen === S.generation) fallbackToNative("mount-failed");
            });
            return { cancel: true };
        }

        S.info.url = "(online) " + String(musicurl).slice(0, 160);
        installPlayer(new Audio(musicurl), nextGen, null);
        // 不调用 callback()：3.x 把空参当失败。完成态由合成 onLoad 上报。
        return { cancel: true };
    }

    // =====================================================================
    // channel.call 钩子
    // =====================================================================
    function buildHookedCall(origin) {
        return function currentHook(name, callback, args) {
            if (currentHook !== hookedCall || S._nativeBypass > 0) return origin.apply(this, arguments);
            try {
                // 桌面歌词探测：统计命令名（顺带记住客户端真实用过的参数形状，
                // mirror 要靠它拿到原生播放器认的那个 id 串）
                if (S.lyrics && S.enabled) {
                    var prepared = S.lyrics.noteCall(name, args);
                    if (name === "player.setLyrics" && prepared) {
                        var forwarded = Array.prototype.slice.call(arguments);
                        forwarded[2] = prepared;
                        return origin.apply(this, forwarded);
                    }
                }
                if (!S.enabled) return origin.apply(this, arguments);
                // 1.0.3：前端持有的在线曲地址刷新结果。原生播放器此时并未消费本次 load，
                // 所以这个回传只可能来自我们发起的刷新请求；吞掉它并按新 URL 重建。
                if (name === "audioplayer.setRefreshSongUrlResult" && !S.isDolbyAtm && !S.temporaryDisabled) {
                    onUrlRefreshResult(args && args[0], callback);
                    return;
                }
                // The startup volume command commonly precedes the first load.
                if (name === "audioplayer.setPlaybackRate" && args && args.length === 1) {
                    var speed = Number(args[0]);
                    if (isFinite(speed) && speed >= 0.25 && speed <= 4) {
                        S.playbackRate = speed;
                        if (!S.isDolbyAtm && !S.temporaryDisabled && S.currentAudioPlayer) {
                            try { S.currentAudioPlayer.playbackRate = speed; } catch (err) { C.log("warn", "不支持此倍速"); }
                        }
                    }
                    // Keep the native clock and client acknowledgement in sync.
                    return origin.apply(this, arguments);
                }
                if (name === "audioplayer.setVolume" && args && args[2] != null && isFinite(Number(args[2]))) {
                    S.volume = C.clamp(Number(args[2]), 0, 1);
                }
                // .ncm 回退 / 杜比透传：跳过语义与原版一致
                // 1.0.3：原生回退后必须保持 sticky，绝不在 play-command 上自动重装前端
                // （旧逻辑会重放同一个过期 URL，再次 error → fallback → play 死循环）。
                if (S.temporaryDisabled && name !== "audioplayer.load" && !S.isDolbyAtm) {
                    if (name === "audioplayer.pause" || name === "audioplayer.stop") {
                        // 等待原生 load 时用户已经按了暂停/停止：不能再补发之前的 play
                        S._nativePendingPlay = null;
                        S.playIntent = false;
                        cancelNativeRetry();
                    }
                    return origin.apply(this, arguments);
                }

                // 刚加载/刚启用、尚未接管过任何 load：这时原生还在自己播放（或已自动续播），
                // 播放控制必须原样透传，不能吞掉命令，也绝不能暂停唯一声源。
                if (!S.currentAudioPlayer && !S._lastLoad && !S.temporaryDisabled && !S.isDolbyAtm
                    && (name === "audioplayer.play" || name === "audioplayer.pause"
                        || name === "audioplayer.stop" || name === "audioplayer.seek"
                        || name === "audioplayer.setVolume")) {
                    return origin.apply(this, arguments);
                }

                if (name === "audioplayer.load") {
                    var r = onAudioplayerLoad(callback, args);
                    if (r && r.cancel) return;
                    if (r && r.passthrough) return origin.apply(this, arguments);
                    return;
                }

                // 3.2.0：读取类命令必须由前端回答。
                // 探针显示客户端会调 audioplayer.getPlayedTime 轮询位置；镜像期间原生是静音的影子，
                // 它的位置可能停住或从 0 开始 → UI 的进度条就被"拖回开头"。
                if ((S.currentAudioPlayer || S._lastLoad) && !S.isDolbyAtm && !S.temporaryDisabled
                    && C.cfgGet("interceptReads", true)) {
                    if (name === "audioplayer.getPlayedTime") {
                        var current = S.currentAudioPlayer;
                        var played = S._pendingSeek >= 0 ? S._pendingSeek :
                            current && current.__fp3Generation === S.generation ? Number(current.currentTime) : 0;
                        if (!isFinite(played) || played < 0) played = Number(S.info.playProgress) || 0;
                        S.readIntercepts = (S.readIntercepts | 0) + 1;
                        try { if (typeof callback === "function") callback(played); } catch (e) { /* ignore */ }
                        return;
                    }
                }

                if (name === "audioplayer.setVolume") {
                    if (S.isDolbyAtm || S.temporaryDisabled) return origin.apply(this, arguments);
                    if (S.currentAudioPlayer && args && args.length >= 3) {
                        var v = Number(args[2]);
                        if (isFinite(v)) {
                            S.currentAudioPlayer.volume = C.clamp(v, 0, 1);
                            S.volume = S.currentAudioPlayer.volume;
                        }
                    }
                    // 桌面歌词镜像期间原生必须保持 0 音量，否则两路声音叠加
                    if (S.lyrics) S.lyrics.mirrorCommand("audioplayer.setVolume", args);
                    try { if (typeof callback === "function") callback(true); } catch (e) { /* ignore */ }
                    triggerRegisteredCallback("audioplayer.onVolume", S.currentAudioId[0], "", 0, args && args[2]);
                    return;
                }

                if (name === "audioplayer.play") {
                    if (S.isDolbyAtm || S.temporaryDisabled) return origin.apply(this, arguments);
                    if (args && args.length >= 2 && idMatchesTrack(args)) {
                        S.currentAudioId = [args[0], args[1]];
                        S._nativePlayArgs = [args[0], args[1]];
                    }
                    // 用户的"想播"意图先落到状态上：即使元素拒绝 play()，
                    // 看门狗也能凭 playState=1 判定"应该在播却没动"并开始自愈。
                    S.playIntent = true;
                    S.info.playState = 1;
                    S.info.lastPlayStartTime = C.nowMs();
                    A.resumeContext("cmdPlay");
                    if (S.currentAudioPlayer && idMatchesTrack(args)) {
                        var player = S.currentAudioPlayer;
                        if (S._recovering && S._refresh) {
                            // 地址刷新进行中：保持 playIntent，等结果回来自动重启
                        } else if (S._pendingMediaRecovery || player.error) {
                            var recPos = currentPosition(player);
                            S._pendingMediaRecovery = false;
                            beginMediaRecovery("play-command", recPos);
                        } else if (shouldRefreshUrlOnPlay()) {
                            requestUrlRefresh("url-age", currentPosition(player), true);
                        } else {
                            requestPlay(player, S.generation, "cmd");
                        }
                    }
                    if (S.lyrics) {
                        S.lyrics.noteTransport("play");
                        S.lyrics.mirrorCommand("audioplayer.play", args);
                    }
                    try { if (typeof callback === "function") callback(); } catch (e) { /* ignore */ }
                    return;
                }

                if (name === "audioplayer.pause") {
                    if (S.isDolbyAtm || S.temporaryDisabled) return origin.apply(this, arguments);
                    S.playIntent = false;
                    S._nativePlayArgs = null;
                    S._nativePendingPlay = null;
                    clearRefresh();
                    clearErrorRetryTimer();
                    if (S.currentAudioPlayer) {
                        try { S.currentAudioPlayer.pause(); } catch (e) { /* ignore */ }
                    }
                    S.info.playState = 2;
                    if (S.lyrics) {
                        S.lyrics.noteTransport("pause");
                        S.lyrics.mirrorCommand("audioplayer.pause", args);
                    }
                    try { if (typeof callback === "function") callback(); } catch (e) { /* ignore */ }
                    return;
                }

                if (name === "audioplayer.stop") {
                    if (S.isDolbyAtm || S.temporaryDisabled) return origin.apply(this, arguments);
                    if (!C.cfgGet("stopIntercept", true)) return origin.apply(this, arguments);
                    // 前端持有音频时原生并无播放源：若透传，前端会继续出声且状态机错位
                    S.generation++;
                    S.playIntent = false;
                    S._nativePlayArgs = null;
                    S._nativePendingPlay = null;
                    clearRefresh();
                    S._recovering = false;
                    S._pendingMediaRecovery = false;
                    clearErrorRetryTimer();
                    if (S.currentAudioPlayer) {
                        try { S.currentAudioPlayer.pause(); } catch (e) { /* ignore */ }
                    }
                    S.info.playState = 2;
                    if (S.lyrics) {
                        S.lyrics.noteTransport("stop");
                        S.lyrics.mirrorCommand("audioplayer.stop", args);
                    }
                    if (S.watchdog && S.watchdog.onNewTrack) S.watchdog.onNewTrack();
                    triggerRegisteredCallback(
                        "audioplayer.onPlayState",
                        S.currentAudioId[0],
                        String(S.currentAudioId[1]).replace(/\|(\S+)\|/, "|pause|"),
                        2
                    );
                    try { if (typeof callback === "function") callback(); } catch (e) { /* ignore */ }
                    return;
                }

                if (name === "audioplayer.seek") {
                    if (S.isDolbyAtm || S.temporaryDisabled) return origin.apply(this, arguments);
                    try { if (typeof callback === "function") callback(); } catch (e) { /* ignore */ }

                    var guard = C.cfgGet("seekGuard", {}) || {};
                    var stale = !idMatchesTrack(args);
                    var sinceLoad = S.loadStamp ? (C.nowMs() - S.loadStamp) : Infinity;
                    var awaitingElement = !S.currentAudioPlayer || S.currentAudioPlayer.__fp3Generation !== S.generation;
                    var freshPlayer = awaitingElement || !!(guard.enabled !== false
                        && S.currentAudioPlayer
                        && S.currentAudioPlayer.readyState < 1
                        && sinceLoad < (guard.freshPlayerMs || 800));
                    if (stale || freshPlayer) {
                        // freshPlayer：刚换歌、元素还没 ready，此时的 seek 不能丢，
                        // 记下来等 loadedmetadata 时再补（旧实现直接丢弃）
                        if (!stale && freshPlayer && args && args.length >= 3) {
                            var pv = Number(args[2]);
                            if (isFinite(pv) && pv >= 0) S._pendingSeek = pv;
                        }
                        debugLog("ignore seek", { stale: stale, freshPlayer: freshPlayer, sinceLoad: sinceLoad });
                        return;
                    }
                    if (S.currentAudioPlayer && args && args.length >= 3) {
                        try {
                            var t = Number(args[2]);
                            if (isFinite(t) && t >= 0) {
                                var dur = S.currentAudioPlayer.duration;
                                if (isFinite(dur) && dur > 0 && t > dur) t = dur;
                                S.currentAudioPlayer.currentTime = t;
                                notePosition(t);
                                S.info.playProgress = t;
                                S.progressStamp = C.nowMs();
                                args = Array.prototype.slice.call(args);
                                args[2] = t;
                                // 3.0.0：「拖不动」的直接原因 —— 元素已经 paused（play() 曾被拒绝）时，
                                // 只改 currentTime 永远不会出声。这里补一次播放；
                                // 元素还没准备好就把位置存起来交给 loadedmetadata。
                                if (S.currentAudioPlayer.readyState < 1) {
                                    S._pendingSeek = t;
                                } else if (S.currentAudioPlayer.paused && S.info.playState === 1) {
                                    requestPlay(S.currentAudioPlayer, S.generation, "seek");
                                }
                            }
                        } catch (e) { /* ignore */ }
                    }
                    if (S.lyrics) S.lyrics.mirrorCommand("audioplayer.seek", args);
                    if (args && args.length >= 3) {
                        triggerRegisteredCallback("audioplayer.onSeek", args[0], args[1], args[2], 0, args[2]);
                    }
                    return;
                }

                return origin.apply(this, arguments);
            } catch (e) {
                C.log("error", "hookedCall threw on " + name + ": " + C.safeErr(e));
                // 抛异常时保持可用性优先：回落原生
                return origin.apply(this, arguments);
            }
        };
    }

    function hookChannelCall() {
        if (typeof channel === "undefined" || !channel || typeof channel.call !== "function") {
            C.log("error", "channel unavailable, hooks disabled");
            return false;
        }
        if (channel.call.__fp3Hooked) {
            originCall = channel.call.__fp3Origin || originCall;
            hookedCall = channel.call;
            channelRef = channel;
            return true;
        }
        channelRef = channel;
        rawCall = channel.call;
        originCall = rawCall.bind(channel);
        hookedCall = buildHookedCall(originCall);
        try { hookedCall.__fp3Hooked = true; } catch (e) { /* ignore */ }
        try { hookedCall.__fp3Origin = originCall; } catch (e) { /* ignore */ }
        channel.call = hookedCall;
        C.log("info", "channel.call hooked");
        return true;
    }

    // =====================================================================
    // NCM 缓存开关（旧版 UI 行为：通过 originCall 调 storage.*）
    // =====================================================================
    function setNcmCacheDisabled(disabled) {
        C.cfgSet("disableNcmCache", !!disabled);
        if (!originCall) return false;
        try {
            if (disabled) {
                nativeBypassCall("storage.init", function () { }, ["", "0", ""]);
                // Preserve existing cache. Only the host manages eviction.
            } else {
                nativeBypassCall("storage.init", function () { }, ["", "1", ""]);
            }
            return true;
        } catch (e) {
            C.log("error", "storage toggle failed: " + C.safeErr(e));
            return false;
        }
    }

    // =====================================================================
    // 启用/禁用
    // =====================================================================
    function applyDisabledStyle(disabled) {
        try {
            var style = document.getElementById("fp3-disabled-style");
            if (!disabled) {
                if (style) style.remove();
                return;
            }
            if (!style) {
                style = document.createElement("style");
                style.id = "fp3-disabled-style";
                style.textContent = ".fp3-root .fp3-route{opacity:.75}";
                document.head.appendChild(style);
            }
        } catch (e) { /* ignore */ }
    }

    function setEnabled(enabled, opts) {
        opts = opts || {};
        S.enabled = !!enabled;
        if (!opts.silent) C.cfgSet("enabled", S.enabled);
        if (S.enabled) {
            hookRegisterCall();
            hookChannelCall();
            installGlobalRegistry();
            if (S.watchdog && C.cfgGet("watchdog.enabled", true) !== false) S.watchdog.start();
            applyDisabledStyle(false);
        } else {
            // 播放中禁用：先把当前曲目与进度交回原生播放器，避免“禁用即静音”和 UI 状态残留。
            if (S.currentAudioPlayer && S._lastLoad && S._lastLoad.args && originCall) {
                var wasPlaying = !S.currentAudioPlayer.paused && !!S.playIntent;
                try {
                    nativeNcmFallback("disabled");
                    var h0 = String(S.currentAudioId[0] || "");
                    var h1 = String(S.currentAudioId[1] || "");
                    if (!h1 && S._lastLoad && S._lastLoad.args) h1 = String(S._lastLoad.args[0] || "");
                    var hPos = Number(S._nativeResumePos);
                    S._disableHandoff = {
                        id0: h0,
                        id1: h1,
                        pos: isFinite(hPos) && hPos > 0 ? hPos : 0,
                        playing: wasPlaying,
                        playId: S._nativeResumePlayId != null
                            ? String(S._nativeResumePlayId)
                            : String((S._lastLoad && S._lastLoad.args && S._lastLoad.args[0]) || h0)
                    };
                } catch (e) {
                    C.log("error", "disable handoff failed: " + C.safeErr(e));
                }
            }
            S.generation++;
            S.playIntent = false;
            S._lastLoad = null;
            cancelNativeRetry();
            if (S.watchdog) S.watchdog.stop();
            // 禁用时必须解除歌词镜像，否则原生音量还停在 0（用户会以为"插件禁用后没声音"）
            if (S.lyrics && S.lyrics.disableDirect) S.lyrics.disableDirect();
            if (S.lyrics) S.lyrics.stopMirror({ dropLoad: true, reason: "disabled" });
            stopCurrentPlayer();
            terminateNcmWorker();
            // 先完成需要原始 channel.call 的收尾（恢复音量/暂停原生），再还原钩子。
            restoreChannelHooks();
            restoreGlobalRegistry();
            applyDisabledStyle(opts.silent ? false : true);
        }
        C.emit("enabledChanged", { enabled: S.enabled });
        var b = g.FPAudioBus;
        if (b && b.EVENTS) b.emit(b.EVENTS.HOST_CHANGED, b.getHost());
        return S.enabled;
    }

    // =====================================================================
    // 进度泵
    // =====================================================================
    function startProgressTimer(intervalMs) {
        if (S.progressTimer) clearInterval(S.progressTimer);
        var iv = Math.max(30, Number(intervalMs) || 100);
        var lastEmitAt = 0;
        var lastLyricTick = 0;
        S.progressTimer = setInterval(function () {
            // 禁用态绝不驱动歌词镜像/进度（冷启动禁用的插件应当完全旁观）。
            if (!S.enabled) return;
            // 网易云自身的启动脚本可能在插件初始化之后重新包装 channel.call，
            // 导致我们的钩子被覆盖、后续 load/play 全部失联。每个 tick 核对一次，
            // 发现被换掉就把新的底层实现重新包进来。
            if (typeof channel !== "undefined" && channel && typeof channel.call === "function" && channel.call !== hookedCall) {
                try { hookChannelCall(); } catch (e) { /* ignore */ }
            }
            // 3.3.0：按需镜像的收敛点。每秒最多一次，且放在所有早退之前 ——
            // 即使当前没有播放器（或已原生回退），"该停镜像"也必须能被执行到。
            var tickNow = C.nowMs();
            if (S.lyrics && typeof S.lyrics.tick === "function" && tickNow - lastLyricTick >= 1000) {
                lastLyricTick = tickNow;
                try { S.lyrics.tick(); } catch (e) { /* ignore */ }
            }
            var audio = S.currentAudioPlayer;
            if (S.isDolbyAtm) return;
            if (!audio || S.temporaryDisabled || audio.__fp3Generation !== S.generation) return;
            if (S._recovering || S._pendingMediaRecovery) return;   // 内部重载/等刷新期间不向外发假进度

            // Local mounting can leave the previous, paused element alive for several ticks.
            if (S.lyrics && S.lyrics.syncDirect && audio.__fp3Generation === S.generation &&
                audio.readyState >= 1 && !audio.seeking) {
                try { S.lyrics.syncDirect(); } catch (e) { /* lyrics never interrupt playback */ }
            }

            try {
                var t = audio.currentTime;
                notePosition(t);
                var dur = audio.duration;
                var end = bufferedEndAt(audio, t);
                var loadProgress = (isFinite(dur) && dur > 0 && end > 0)
                    ? C.clamp(end / dur, 0, 1)
                    : S.info.loadProgress;
                var nowMs = C.nowMs();
                var changed = S.info.playProgress !== t;

                // 旧实现只在 currentTime 变化时才发事件 → 卡顿期间 UI 一个事件都收不到，
                // 进度条与时间文字直接冻死，用户以为整个播放挂了。
                // 现在：变了立刻发；没变也每 500ms 发一次心跳（值不变），
                // 既让 UI 保持"活着"，也让看门狗每拍都能拿到 currentTime。
                if (changed || nowMs - lastEmitAt >= 500) {
                    lastEmitAt = nowMs;
                    if (changed) S.info.playProgress = t;
                    S.info.loadProgress = loadProgress;
                    triggerRegisteredCallback("audioplayer.onPlayProgress", S.currentAudioId[0], t, loadProgress);
                }
                noteWatchdog(changed ? "timeupdate" : "tick");
            } catch (e) { /* ignore */ }
        }, iv);
        return S.progressTimer;
    }

    // =====================================================================
    // 初始化
    // =====================================================================
    // =====================================================================
    // 3.0.0：自愈看门狗装配
    // =====================================================================
    function watchdogSnapshot() {
        var audio = S.currentAudioPlayer;
        return {
            enabled: S.enabled,
            isDolbyAtm: S.isDolbyAtm,
            temporaryDisabled: S.temporaryDisabled,
            hasPlayer: !!audio,
            playing: S.info.playState === 1,
            playIntent: !!S.playIntent,
            hasLoad: !!(S._lastLoad && S._lastLoad.args),
            paused: audio ? !!audio.paused : true,
            currentTime: audio ? audio.currentTime : 0,
            readyState: audio ? audio.readyState : -1,
            sinceLoad: S.loadStamp ? (C.nowMs() - S.loadStamp) : 1e9,
            nativeProgressAt: S.progressStamp || 0,
            recovering: !!S._recovering
        };
    }

    function initWatchdog() {
        var WD = g.FP3Watchdog;
        if (!WD || typeof WD.create !== "function") {
            C.log("warn", "FP3Watchdog 未加载，卡死自愈不可用（不影响播放）");
            return null;
        }
        S.watchdog = WD.create({
            log: function (level, msg) { C.log(level, msg); },
            emit: function (evt, payload) {
                C.emit(evt, payload);
                if (evt === "watchdogState" && payload && payload.to === "recovering") {
                    triggerRegisteredCallback("audioplayer.onPlayState",
                        S.currentAudioId[0],
                        String(S.currentAudioId[1]).replace(/\|(\S+)\|/, "|resume|"),
                        1);
                }
            },
            now: function () { return C.nowMs(); },
            cfg: function () { return C.cfgGet("watchdog", {}) || {}; },
            snapshot: watchdogSnapshot,
            actions: {
                resume: function () { A.resumeContext("watchdog"); },
                retryPlay: function () { requestPlay(S.currentAudioPlayer, S.generation, "watchdog"); },
                softReload: function (pos) { softReload(pos, "watchdog"); },
                rebuild: function (pos) { rebuildPlayer(pos, "watchdog"); },
                fallbackNative: function (reason) { nativeNcmFallback(reason); },
                nativeReload: nativeReload
            }
        });
        if (C.cfgGet("watchdog.enabled", true) !== false) S.watchdog.start();
        C.log("info", "watchdog ready (stallMs=" + C.cfgGet("watchdog.stallMs", 2600) + ")");
        return S.watchdog;
    }

    // =====================================================================
    // 3.0.0：桌面歌词桥装配
    // =====================================================================
    function initLyrics() {
        var LY = g.FP3Lyrics;
        if (!LY || typeof LY.create !== "function") {
            C.log("warn", "FP3Lyrics 未加载，桌面歌词桥不可用");
            return null;
        }
        S.lyrics = LY.create({
            log: function (level, msg) { C.log(level, msg); },
            emit: function (evt, payload) { C.emit(evt, payload); },
            now: function () { return C.nowMs(); },
            cfg: function () { return C.cfgGet("lyrics", {}) || {}; },
            // 绕过我们自己的钩子，直接调用原始 channel.call
            originCall: function (name, cb, args) {
                if (!originCall) return false;
                try {
                    nativeBypassCall(name, cb || function () { }, args || []);
                    return true;
                } catch (e) {
                    C.log("warn", "lyrics originCall " + name + " 失败：" + C.safeErr(e));
                    return false;
                }
            },
            getPosition: function (forRestart) {
                var a = S.currentAudioPlayer;
                if (!a || !S.enabled || S.temporaryDisabled || S.isDolbyAtm ||
                    a.__fp3Generation !== S.generation || a.seeking || S._recovering || S._pendingMediaRecovery) return null;
                // The default playback start position may already be set before metadata.
                // Only reopening a mirror can use it as a hint. Live timing must wait.
                if (forRestart === true && S._pendingSeek >= 0) return S._pendingSeek;
                return a.readyState >= 1 || (forRestart === true && a.currentTime > 0) ? a.currentTime : null;
            },
            isAdvancing: function () {
                var a = S.currentAudioPlayer;
                return !!(a && !a.paused && !a.ended && a.readyState >= 2);
            },
            getVolume: function () { return S.volume == null ? 0.5 : S.volume; },
            setConfig: function (patch) {
                for (var k in patch) {
                    if (Object.prototype.hasOwnProperty.call(patch, k)) C.cfgSet("lyrics." + k, patch[k]);
                }
            }
        });
        if (S.lyrics && typeof S.lyrics.cleanupStaleClock === "function") {
            try { S.lyrics.cleanupStaleClock(); } catch (e) { /* ignore */ }
        }
        C.log("info", "lyrics bridge ready (mode=" + C.cfgGet("lyrics.mode", "probe") + ")");
        return S.lyrics;
    }

    function init() {
        var cfg = C.getConfig();
        S.volume = C.readPlayerVolumeSetting(0.5);

        S.getFFTData = A.getFFTData;
        A.registerBusHost();

        // 3.0.0：先装看门狗与歌词桥，再决定启用与否（两者都自检依赖，缺模块只降级不报错）
        initWatchdog();
        initLyrics();

        var hooked = false;
        if (cfg.enabled) {
            hookRegisterCall();
            hooked = hookChannelCall();
            if (hooked) setEnabled(true, { silent: true });
            else {
                S.enabled = false;
                applyDisabledStyle(true);
            }
        } else {
            S.enabled = false;
            applyDisabledStyle(true);
        }

        startProgressTimer(cfg.progressIntervalMs || 100);

        // 建立兼容镜像：旧消费者读 fp3.currentAudioContext 等字段
        C.on("graphAttached", syncAudioMirror);
        C.on("graphDetached", syncAudioMirror);
        syncAudioMirror();

        C.writeDiag("fp3-loaded.json", {
            time: C.iso(),
            version: VERSION,
            enabled: S.enabled,
            volume: S.volume,
            channelCallHooked: !!hookedCall,
            registerCallHooked: !!originRegisterCall,
            configMigrated: C.configMeta.migrated,
            userAgent: (typeof navigator !== "undefined" ? navigator.userAgent : "")
        }, true);
        C.log("info", "FrontendPlay3 " + VERSION + " loaded (enabled=" + S.enabled + ")");
        return { hooked: hooked, hookedRegister: !!originRegisterCall };
    }

    function teardown() {
        try { setEnabled(false, { silent: true }); } catch (e) { /* ignore */ }
        try { restoreChannelHooks(); } catch (e2) { /* ignore */ }
        try { restoreGlobalRegistry(); } catch (e3) { /* ignore */ }
        try { terminateNcmWorker(); } catch (e4) { /* ignore */ }
        try {
            if (S.progressTimer) {
                clearInterval(S.progressTimer);
                S.progressTimer = null;
            }
        } catch (e5) { /* ignore */ }
        try { C.off("graphAttached", syncAudioMirror); } catch (e6) { /* ignore */ }
        try { C.off("graphDetached", syncAudioMirror); } catch (e7) { /* ignore */ }
        try { applyDisabledStyle(false); } catch (e8) { /* ignore */ }
        C.log("info", "bridge torn down");
    }

    function syncAudioMirror() {
        var a = A.state;
        S.currentAudioContext = a.ctx;
        S.currentAudioSource = a.source;
        S.currentAudioAnalyser = a.analyser;
    }

    // Small, immutable view for extensions. Never return internal state, URLs,
    // media objects or a previous track's position during an asynchronous load.
    function getPlayback() {
        var a = S.currentAudioPlayer;
        var route = !S.enabled ? "disabled" : S.temporaryDisabled || S.isDolbyAtm ? "native" :
            a && a.__fp3Generation === S.generation ? "frontend" : "idle";
        var front = route === "frontend";
        var ready = !!(front && a.readyState >= 1 && !S._recovering && !S._pendingMediaRecovery);
        var seeking = !!(front && (a.seeking || S._pendingSeek >= 0));
        return Object.freeze({
            route: route,
            trackToken: S._loadToken,
            ready: ready,
            seeking: seeking,
            position: ready && !seeking && Number.isFinite(a.currentTime) ? a.currentTime : null,
            duration: ready && Number.isFinite(a.duration) ? a.duration : null,
            paused: front ? !!a.paused : null,
            playbackRate: front && Number.isFinite(a.playbackRate) ? a.playbackRate : null
        });
    }

    function notifyPlayback(kind) {
        var bus = g.FPAudioBus;
        if (!bus || !bus.EVENTS || typeof bus.emit !== "function") return;
        try {
            var view = getPlayback();
            if (view.route === "frontend" && (kind !== "SEEKED" || view.position !== null)) {
                bus.emit(bus.EVENTS[kind] || ("fpbus:" + kind.toLowerCase()), view);
            }
        } catch (e) { C.log("warn", "播放事件未送达 " + kind); }
    }

    function status() {
        return {
            version: VERSION,
            enabled: S.enabled,
            temporaryDisabled: S.temporaryDisabled,
            isDolbyAtm: S.isDolbyAtm,
            generation: S.generation,
            audioId: [S.currentAudioId[0], S.currentAudioId[1]],
            volume: S.volume,
            hasPlayer: !!S.currentAudioPlayer,
            readyState: S.currentAudioPlayer ? S.currentAudioPlayer.readyState : -1,
            audioPaused: S.currentAudioPlayer ? !!S.currentAudioPlayer.paused : null,
            lastPlayError: S.lastPlayError,
            readIntercepts: S.readIntercepts,
            playRetries: S.playRetries,
            errorRetries: S.errorRetries,
            playIntent: S.playIntent,
            pendingNativeFallback: S._pendingNativeFallback,
            pendingSeek: S._pendingSeek,
            recovering: !!S._recovering,
            pendingMediaRecovery: !!S._pendingMediaRecovery,
            refreshPending: !!S._refresh,
            nativeResumePos: S._nativeResumePos,
            urlRefreshAttempts: S._refreshAttempts,
            softReloadCount: S._softReloadCount,
            loadReported: !!S._loadReported,
            urlObtainedAt: S._urlObtainedAt,
            canRestoreFrontend: !!(S.enabled && S.temporaryDisabled && !S.isDolbyAtm && S._lastLoad && S._lastLoad.args),
            info: S.info,
            audio: A.status(),
            watchdog: S.watchdog ? S.watchdog.status() : null,
            lyrics: S.lyrics ? S.lyrics.status() : null,
            ncm: {
                workerAvailable: !!ncmWorker,
                workerBroken: ncmWorkerBroken
            },
            config: C.getConfig()
        };
    }

    g.FP3Bridge = {
        version: VERSION,
        state: S,
        registeredCalls: registeredCalls,
        init: init,
        teardown: teardown,
        setEnabled: setEnabled,
        setNcmCacheDisabled: setNcmCacheDisabled,
        stopCurrentPlayer: stopCurrentPlayer,
        startProgressTimer: startProgressTimer,
        triggerRegisteredCallback: triggerRegisteredCallback,
        wrapRegisteredCallback: wrapRegisteredCallback,
        idMatchesTrack: idMatchesTrack,
        onAudioplayerLoad: onAudioplayerLoad,
        buildHookedCall: buildHookedCall,
        decryptAsync: decryptAsync,
        // 3.0.0 自愈
        requestPlay: requestPlay,
        restoreFrontend: restoreFrontend,
        softReload: softReload,
        rebuildPlayer: rebuildPlayer,
        nativeReload: nativeReload,
        watchdog: function () { return S.watchdog; },
        lyrics: function () { return S.lyrics; },
        getPlayback: getPlayback,
        status: status
    };
})(typeof window !== "undefined" ? window : globalThis);
