/**
 * fp3-core.js — FrontendPlay3 共享底座：版本、配置、日志环、诊断落盘、URL 注册表
 *
 * 设计原则：
 *   - 不依赖任何其它 FP3 文件（可单独注入、可单测）。
 *   - 配置从旧键 `libfrontendplay3.*` 一次性迁移到 `fp3.config.v2`，
 *     迁移后旧键保持原样不动（旧插件若回滚仍可读）。
 *   - 诊断落盘有节流与总开关，避免写盘本身成为性能问题。
 *
 * License: GPL-3.0-or-later
 */
(function (g) {
    "use strict";

    if (g.FP3Core && g.FP3Core.version) return; // 幂等注入

    var VERSION = "1.1.0";

    // =====================================================================
    // 存储
    // =====================================================================
    function lsGet(key, fallback) {
        try {
            var v = localStorage.getItem(key);
            return v === null ? fallback : JSON.parse(v);
        } catch (e) {
            return fallback;
        }
    }

    function lsSet(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
            return true;
        } catch (e) {
            return false;
        }
    }

    function nowMs() {
        try {
            if (typeof performance !== "undefined" && performance.now) return performance.now();
        } catch (e) { /* ignore */ }
        return Date.now();
    }

    function iso() {
        try { return new Date().toISOString(); } catch (e) { return ""; }
    }

    // =====================================================================
    // 配置（v2，含从 v1 的一次性迁移）
    // =====================================================================
    var CONFIG_KEY = "fp3.config.v2";

    var DEFAULTS = {
        enabled: true,
        // 旧键名保留语义：禁用网易云自身对 .ncm 的缓存
        disableNcmCache: false,
        trackFade: false,
        progressIntervalMs: 100,
        debug: false,
        // 诊断落盘（fp3-loaded/错误/NCM/首曲等）默认关闭；只写宿主给出的数据目录。
        diagnostics: false,
        // .ncm 解密策略
        ncm: {
            worker: true,          // 优先 Worker 解密（不阻塞 UI）
            chunkedFallback: true, // Worker 不可用时主线程分片
            chunkBytes: 4 * 1024 * 1024,
            revokeObjectUrls: true // 切歌回收 Blob URL，修复旧版内存泄漏
        },
        // seek 竞态防护
        seekGuard: {
            enabled: true,
            freshPlayerMs: 800
        },
        // 首曲信息采样（旧版写盘一次，用于字段契约核对）
        probe: {
            firstLoadDump: false
        },
        // 原生回退：.ncm 解密失败时交回原生播放器，避免完全无声
        allowNativeFallback: true,
        // ---- 3.0.0 ----
        // 卡死自愈看门狗（fp3-watchdog.js）。stallMs 越小越激进，
        // 2600ms 是"正常缓冲抖动"与"真的卡住"的分界，实测低于 1500 会误判弱网。
        watchdog: {
            enabled: true,
            stallMs: 2600,       // 判定卡死所需的"应该在播却不前进"时长
            intervalMs: 500,     // 心跳间隔
            cooldownMs: 7000,    // 两级自愈动作之间的最小间隔
            healthyMs: 6000,     // 健康播放多久后退回第 0 级
            maxSteps: 4,         // resume → reload → rebuild → native
            nativeFallback: true // 阶梯用尽后宁可丢 EQ 也要有声音
        },
        // 桌面歌词兼容桥（fp3-lyrics.js）
        // off    = 关闭
        // probe  = 只统计 channel 命令名（零副作用，默认）
        // direct = 前端时钟同步原生桌面歌词，不启动镜像
        // mirror = 让原生同步加载同一首并静音，从而恢复桌面歌词/任务栏缩略图等原生特性
        // 3.3.0：mirror 从"常驻"改成"按需"，因为同时解码两遍（CPU/带宽/内存翻倍）太贵。
        //   mirrorPolicy "on-demand" = 只有在桌面歌词窗口"被证据证明在使用"时才镜像，其余时刻立刻停；
        //                            "always"  = 旧行为（始终镜像，最省心也最贵）。
        //   证据来源见 fp3-lyrics.js 顶部注释；本次会话一份证据都没收到时**保守镜像**
        //   （宁可多花点内存，也不能让歌词突然不动）。
        //   lowQuality  = 镜像时尽量把音质降到 standard（客户端已解析好 URL 时降不动，会如实上报）
        //   unknownTtlMs = 从未收到任何证据时，保守镜像只维持这么久（到点释放第二遍解码）
        //   idleTtlMs   = 多久没有新证据就认为歌词窗口已关
        //   pauseStopMs = 长暂停多久后彻底停掉镜像（原生解码器很占内存）
        //   seekThrottleMs = 镜像期间 seek 转发的最小间隔（歌词只要大致位置）
        lyrics: {
            mode: "probe",
            muteNative: true,
            mirrorPolicy: "on-demand",
            lowQuality: true,
            unknownTtlMs: 60000,
            idleTtlMs: 1800000,
            pauseStopMs: 90000,
            seekThrottleMs: 200
        },
        // 失败重试节奏（3.0.0）。抽成配置有两个理由：
        //   ① 弱网用户可以把退避调大，避免短时间内狂重试；
        //   ② 测试里调到几毫秒就能确定性地验证「重试 / 回退」路径，不必真等 400ms。
        recovery: {
            maxPlayRetries: 2,         // play() 被拒后最多再试几次（之后交给看门狗）
            playRetryDelayMs: 130,     // 每次重试的基准退避（×第几次）
            errorRetryDelayMs: 400     // 媒体 error 后第一次内部重载的延迟
        }
    };

    function deepClone(v) {
        try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
    }

    function mergeDefaults(target, defaults) {
        for (var k in defaults) {
            if (!Object.prototype.hasOwnProperty.call(defaults, k)) continue;
            if (target[k] === undefined) {
                target[k] = deepClone(defaults[k]);
            } else if (defaults[k] && typeof defaults[k] === "object" && !Array.isArray(defaults[k])
                && target[k] && typeof target[k] === "object") {
                mergeDefaults(target[k], defaults[k]);
            }
        }
        return target;
    }

    function migrateFromV1() {
        // 旧键：libfrontendplay3.{enabled,disableNCMCache,progressCallbackInterval,debug}
        var out = deepClone(DEFAULTS);
        var found = false;
        var map = [
            ["libfrontendplay3.enabled", "enabled"],
            ["libfrontendplay3.disableNCMCache", "disableNcmCache"],
            ["libfrontendplay3.progressCallbackInterval", "progressIntervalMs"],
            ["libfrontendplay3.debug", "debug"]
        ];
        for (var i = 0; i < map.length; i++) {
            var raw = null;
            try { raw = localStorage.getItem(map[i][0]); } catch (e) { raw = null; }
            if (raw === null) continue;
            var val;
            try { val = JSON.parse(raw); } catch (e2) { val = raw; }
            if (val === undefined || val === null) continue;
            out[map[i][1]] = val;
            found = true;
        }
        return { config: out, migrated: found };
    }

    var configState = null;
    var configMeta = { migrated: false, loadedAt: 0 };

    function loadConfig() {
        var raw = lsGet(CONFIG_KEY, null);
        if (raw && typeof raw === "object") {
            configState = mergeDefaults(raw, DEFAULTS);
        } else {
            var m = migrateFromV1();
            configState = m.config;
            configMeta.migrated = m.migrated;
            lsSet(CONFIG_KEY, configState);
        }
        // 撤销旧版 3.1.0 的自动 probe → mirror 迁移：
        // 从未显式选择过歌词模式的用户回到 probe（不写静音 WAV、不驱动原生播放器）。
        // 用户之后显式选择 mirror（upgrade31 清为 0）不再被覆盖。
        try {
            var ly = configState.lyrics;
            if (ly && ly.upgrade31 === 1 && String(ly.mode || "probe") === "mirror") {
                ly.mode = "probe";
                ly.upgrade31 = 0;
                lsSet(CONFIG_KEY, configState);
                configMeta.migrated = true;
            }
        } catch (e) { /* ignore */ }
        configMeta.loadedAt = Date.now();
        return configState;
    }

    function getConfig() {
        if (!configState) loadConfig();
        return configState;
    }

    /** 支持 "ncm.worker" 路径写法 */
    function cfgGet(path, fallback) {
        var c = getConfig();
        if (path == null) return c;
        var parts = String(path).split(".");
        var cur = c;
        for (var i = 0; i < parts.length; i++) {
            if (cur == null) return fallback;
            cur = cur[parts[i]];
        }
        return cur === undefined ? fallback : cur;
    }

    function cfgSet(path, value) {
        var c = getConfig();
        var parts = String(path).split(".");
        var cur = c;
        for (var i = 0; i < parts.length - 1; i++) {
            if (cur[parts[i]] == null || typeof cur[parts[i]] !== "object") cur[parts[i]] = {};
            cur = cur[parts[i]];
        }
        cur[parts[parts.length - 1]] = value;
        var ok = lsSet(CONFIG_KEY, c);
        emit("configChanged", { path: path, value: value, persisted: ok });
        return ok;
    }

    function resetConfig() {
        configState = deepClone(DEFAULTS);
        lsSet(CONFIG_KEY, configState);
        emit("configChanged", { path: "*", value: configState, persisted: true });
        return configState;
    }

    // =====================================================================
    // 迷你事件发射器（模块间通信，不依赖 FPAudioBus）
    // =====================================================================
    var listeners = Object.create(null);

    function on(evt, fn) {
        if (typeof fn !== "function") return function () { };
        (listeners[evt] || (listeners[evt] = [])).push(fn);
        return function () { off(evt, fn); };
    }

    function off(evt, fn) {
        var l = listeners[evt];
        if (!l) return;
        for (var i = l.length - 1; i >= 0; i--) if (l[i] === fn) l.splice(i, 1);
    }

    function emit(evt, payload) {
        var l = listeners[evt];
        if (!l || !l.length) return;
        var snap = l.slice();
        for (var i = 0; i < snap.length; i++) {
            try { snap[i](payload, evt); } catch (e) { hardLog("error", "listener " + evt + ": " + safeErr(e)); }
        }
    }

    // =====================================================================
    // 日志环
    // =====================================================================
    var LOG_CAP = 400;
    var logRing = [];

    function safeErr(e) {
        try { return String((e && e.stack) || (e && e.message) || e); } catch (e2) { return "unknown"; }
    }

    function hardLog(level, msg) {
        try {
            var fn = level === "error" ? console.error : (level === "warn" ? console.warn : console.log);
            fn.call(console, "[FP3]", msg);
        } catch (e) { /* ignore */ }
    }

    function log(level, msg, data) {
        var entry = { t: Date.now(), level: level, msg: String(msg) };
        if (data !== undefined) {
            try {
                entry.data = JSON.parse(JSON.stringify(data, function (k, v) {
                    return typeof v === "function" ? "[fn]" : v;
                }));
            } catch (e) {
                entry.data = String(data);
            }
        }
        logRing.push(entry);
        if (logRing.length > LOG_CAP) logRing.shift();
        if (cfgGet("debug", false) || level === "error") hardLog(level, msg);
        return entry;
    }

    function debugLog() {
        var args = [].slice.call(arguments);
        log("debug", args.map(function (a) {
            try { return typeof a === "string" ? a : JSON.stringify(a); } catch (e) { return String(a); }
        }).join(" "));
    }

    // Keep raw playback details inside the bridge. Strip identifiers and paths
    // before writing a diagnostic file or handing data to the clipboard.
    function diagnosticJson(obj) {
        return JSON.stringify(obj, function (key, value) {
            if (/^(?:audioId|songId|trackId|playId|musicurl|url|path|filePath|clockFile|token|cookie|authorization|src|dir)$/i.test(key)) return "[已隐藏]";
            if (typeof value === "function") return "[fn]";
            if (typeof value !== "string") return value;
            return value.replace(/(?:blob:)?(?:https?|orpheus|file):\/\/[^\s"'<>]+/gi, "[链接]")
                .replace(/(?:[a-z]:[\\/]|\\\\)[^\r\n]*/gi, "[路径]")
                .replace(/\b(?:token|cookie|authorization)[:=]\s*\S+/gi, "[已隐藏]");
        }, 2);
    }

    function dumpLog() { return logRing.slice(); }

    // =====================================================================
    // 诊断落盘（节流 + 默认关闭 + 只写宿主数据目录）
    // =====================================================================
    var diagWrites = Object.create(null);
    var DIAG_MIN_INTERVAL = 1500;
    var diagLast = { name: "", path: "", ok: null, error: "", at: 0 };

    function normalizeDir(v) {
        if (typeof v !== "string") return "";
        v = v.trim();
        while (v.length > 1 && /[\\/]$/.test(v)) v = v.slice(0, -1);
        return v;
    }

    function dataDirCandidates() {
        var out = [];
        try {
            if (g.betterncm && g.betterncm.app && typeof g.betterncm.app.getDataPath === "function") {
                out.push(function () { return g.betterncm.app.getDataPath(); });
            }
        } catch (e) { /* ignore */ }
        try {
            if (g.betterncm_native && g.betterncm_native.app && typeof g.betterncm_native.app.datapath === "function") {
                out.push(function () { return g.betterncm_native.app.datapath(); });
            }
        } catch (e) { /* ignore */ }
        return out;
    }

    /** 同步取宿主数据目录；取不到返回 ""（绝不回退到固定路径）。 */
    function dataDir() {
        var fns = dataDirCandidates();
        for (var i = 0; i < fns.length; i++) {
            try {
                var dir = normalizeDir(fns[i]());
                if (dir) return dir;
            } catch (e) { /* ignore */ }
        }
        return "";
    }

    /** 异步取宿主数据目录（兼容返回 Promise 的宿主 API）；取不到返回 ""。 */
    function resolveDataDir() {
        var fns = dataDirCandidates();
        function next(i) {
            if (i >= fns.length) return Promise.resolve("");
            var v;
            try { v = fns[i](); } catch (e) { return next(i + 1); }
            if (v && typeof v.then === "function") {
                return Promise.resolve(v).then(function (x) {
                    var dir = normalizeDir(x);
                    return dir || next(i + 1);
                }, function () {
                    return next(i + 1);
                });
            }
            var dir2 = normalizeDir(v);
            return dir2 ? Promise.resolve(dir2) : next(i + 1);
        }
        return next(0);
    }

    function joinPath(dir, name) {
        var sep = dir.indexOf("\\") >= 0 ? "\\" : "/";
        return dir.replace(/[\\/]+$/, "") + sep + String(name);
    }

    function diagStatus() {
        return {
            enabled: getConfig().diagnostics === true,
            dir: dataDir(),
            last: { name: diagLast.name, path: diagLast.path, ok: diagLast.ok, error: diagLast.error, at: diagLast.at }
        };
    }

    /**
     * opts.manual=true 表示用户手动导出：不受 diagnostics 开关限制，但仍校验目录与写入结果。
     * 返回 Promise<boolean>；false = 未写（关闭/节流/无数据目录/写入失败）。
     */
    function writeDiag(name, obj, force, opts) {
        opts = opts || {};
        var manual = opts.manual === true;
        var key = String(name).replace(/[\\/:*?"<>|]/g, "_");
        if (!manual && getConfig().diagnostics !== true) {
            diagLast = { name: key, path: "", ok: null, error: "disabled", at: Date.now() };
            return Promise.resolve(false);
        }
        var t = Date.now();
        if (!force && diagWrites[key] && (t - diagWrites[key]) < DIAG_MIN_INTERVAL) return Promise.resolve(false);
        diagWrites[key] = t;
        var text;
        try {
            text = diagnosticJson(obj);
        } catch (e) {
            return Promise.resolve(false);
        }
        if (text === undefined) return Promise.resolve(false);
        return resolveDataDir().then(function (dir) {
            if (!dir) {
                diagLast = { name: key, path: "", ok: false, error: "data-dir-unavailable", at: Date.now() };
                return false;
            }
            var path = joinPath(dir, key);
            return writeText(path, text).then(function (ok) {
                diagLast = { name: key, path: path, ok: !!ok, error: ok ? "" : "write-failed", at: Date.now() };
                return !!ok;
            });
        });
    }

    function writeText(path, text) {
        return new Promise(function (resolve) {
            var writers = [];
            try {
                if (g.betterncm_native && g.betterncm_native.fs && typeof g.betterncm_native.fs.writeFileText === "function") {
                    writers.push(function () { return g.betterncm_native.fs.writeFileText(path, text); });
                }
            } catch (e) { /* ignore */ }
            try {
                if (g.betterncm && g.betterncm.fs && typeof g.betterncm.fs.writeFileText === "function") {
                    writers.push(function () { return g.betterncm.fs.writeFileText(path, text); });
                }
            } catch (e) { /* ignore */ }

            function attempt(i) {
                if (i >= writers.length) { resolve(false); return; }
                var r;
                try { r = writers[i](); } catch (e) { attempt(i + 1); return; }
                if (r && typeof r.then === "function") {
                    Promise.resolve(r).then(function (ok) {
                        if (ok === false) { attempt(i + 1); return; }
                        resolve(true);
                    }, function () {
                        attempt(i + 1);
                    });
                    return;
                }
                if (r === false) { attempt(i + 1); return; }
                resolve(true);
            }
            attempt(0);
        });
    }

    // =====================================================================
    // Blob/ObjectURL 注册表（修复旧版只创建不回收的泄漏）
    // =====================================================================
    var urls = Object.create(null);
    var urlSeq = 0;
    var urlStats = { created: 0, revoked: 0, live: 0, bytes: 0 };

    function trackUrl(url, meta) {
        if (!url) return url;
        urlSeq++;
        var size = (meta && typeof meta.bytes === "number") ? meta.bytes : 0;
        urls[url] = { id: urlSeq, kind: (meta && meta.kind) || "blob", bytes: size, at: Date.now(), track: meta && meta.track };
        urlStats.created++;
        urlStats.live++;
        urlStats.bytes += size;
        return url;
    }

    function createTrackedObjectUrl(blob, meta) {
        var url = null;
        try { url = URL.createObjectURL(blob); } catch (e) { log("error", "createObjectURL failed: " + safeErr(e)); return null; }
        return trackUrl(url, Object.assign({ bytes: blob && blob.size }, meta || {}));
    }

    function revokeUrl(url) {
        if (!url || !urls[url]) return false;
        var rec = urls[url];
        delete urls[url];
        try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ }
        urlStats.revoked++;
        urlStats.live = Math.max(0, urlStats.live - 1);
        urlStats.bytes = Math.max(0, urlStats.bytes - (rec.bytes || 0));
        return true;
    }

    function revokeAllUrls() {
        var out = 0;
        for (var k in urls) {
            if (Object.prototype.hasOwnProperty.call(urls, k)) { if (revokeUrl(k)) out++; }
        }
        return out;
    }

    function urlStatus() {
        var list = [];
        for (var k in urls) {
            if (Object.prototype.hasOwnProperty.call(urls, k)) {
                list.push({ kind: urls[k].kind, bytes: urls[k].bytes, ageMs: Date.now() - urls[k].at });
            }
        }
        return { stats: { created: urlStats.created, revoked: urlStats.revoked, live: urlStats.live, bytes: urlStats.bytes }, live: list };
    }

    // =====================================================================
    // 杂项
    // =====================================================================
    function clamp(v, lo, hi) {
        return v < lo ? lo : (v > hi ? hi : v);
    }

    function readPlayerVolumeSetting(fallback) {
        try {
            var s = JSON.parse(localStorage.getItem("NM_SETTING_PLAYER") || "{}");
            if (s && typeof s.volume === "number" && isFinite(s.volume)) return clamp(s.volume, 0, 1);
        } catch (e) { /* ignore */ }
        return fallback;
    }

    g.FP3Core = {
        version: VERSION,
        lsGet: lsGet,
        lsSet: lsSet,
        nowMs: nowMs,
        iso: iso,
        DEFAULTS: DEFAULTS,
        loadConfig: loadConfig,
        getConfig: getConfig,
        cfgGet: cfgGet,
        cfgSet: cfgSet,
        resetConfig: resetConfig,
        configMeta: configMeta,
        on: on,
        off: off,
        emit: emit,
        log: log,
        debugLog: debugLog,
        diagnosticJson: diagnosticJson,
        dumpLog: dumpLog,
        clearLog: function () { logRing.length = 0; },
        safeErr: safeErr,
        dataDir: dataDir,
        resolveDataDir: resolveDataDir,
        joinPath: joinPath,
        diagStatus: diagStatus,
        writeDiag: writeDiag,
        writeText: writeText,
        trackUrl: trackUrl,
        createTrackedObjectUrl: createTrackedObjectUrl,
        revokeUrl: revokeUrl,
        revokeAllUrls: revokeAllUrls,
        urlStatus: urlStatus,
        clamp: clamp,
        readPlayerVolumeSetting: readPlayerVolumeSetting
    };
})(typeof window !== "undefined" ? window : globalThis);
