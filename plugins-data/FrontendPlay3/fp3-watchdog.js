/**
 * fp3-watchdog.js — 播放卡死检测与自愈阶梯（FrontendPlay3 3.0.0 新增）
 *
 * 为什么需要这个模块
 * ------------------
 * 2.0.0 的链路里，「声音停了但 UI 认为在播」可以由四条路径造成，而且四条都**没有出口**：
 *   1. `canplay` 里 `audio.play()` 返回的 rejected promise 只写了 debug 日志；
 *      CEF 在无手势 / AudioContext 挂起时会拒绝，于是元素一直 paused，
 *      进度条不动、拖动只改 currentTime 也不会重启播放。
 *   2. 监听器没有 `waiting` / `stalled` / `playing`，网络卡顿对插件完全不可见。
 *   3. 进度泵只在 `currentTime` 变化时才发事件 → 卡顿期间一个事件都不发，UI 冻在最后一帧。
 *   4. `temporaryDisabled`（原生回退标记）只在下一次 `audioplayer.load` 才复位；
 *      如果原生回退那条 load 也失败，就进入永久静默 —— 只能重启客户端。
 *
 * 本模块只做一件事：**盯着「应该在播」与「实际在走」的差**，并按阶梯自愈：
 *   ① resume  → 恢复 AudioContext + 重试 `play()`
 *   ② reload  → 原元素 `load()` 后在原位置恢复
 *   ③ rebuild → 用同一个 URL 重建 `<audio>`（元素内部坏掉时唯一的路）
 *   ④ native  → 交回原生播放器（宁可丢 EQ，也不能没声音）
 *
 * 设计约束
 * --------
 * - 纯策略层：不直接碰 DOM / AudioContext，全部通过注入的 `host.actions` 执行，
 *   因此可以在 tests/fake-host.js 里用假时钟完整验证阶梯。
 * - 冷却期内不重复升级；健康播放超过 `healthyMs` 后退回第 0 级。
 * - 每一步都 `emit` 事件 + 写诊断，出问题时能拿出证据（而不是"偶尔就是会卡"）。
 *
 * License: GPL-3.0-or-later
 */
(function (g) {
    "use strict";

    if (g.FP3Watchdog && g.FP3Watchdog.version) return;

    var VERSION = "1.0.0";

    // 阶梯：顺序即升级顺序
    var STEPS = ["resume", "reload", "rebuild", "native"];

    function noop() { }

    /**
     * @param {Object} host
     *   host.log(level, msg, data)
     *   host.emit(evt, payload)
     *   host.now() -> ms
     *   host.cfg() -> { enabled, stallMs, intervalMs, cooldownMs, healthyMs, maxSteps, nativeFallback }
     *   host.snapshot() -> {
     *      enabled, isDolbyAtm, temporaryDisabled, hasPlayer,
     *      playing, paused, currentTime, readyState, sinceLoad, nativeProgressAt
     *   }
     *   host.actions = {
     *      resume(), retryPlay(), softReload(pos), rebuild(pos), fallbackNative(reason)
     *   }
     */
    function create(host) {
        var H = host || {};
        var log = H.log || noop;
        var emit = H.emit || noop;
        var now = H.now || function () { return Date.now(); };
        var cfg = H.cfg || function () { return {}; };
        var snap = H.snapshot || function () { return {}; };
        var act = H.actions || {};

        var st = {
            timer: 0,
            lastTime: -1,
            lastAdvanceAt: 0,
            stalledSince: 0,
            step: -1,             // -1 = 健康
            lastActionAt: 0,
            healthySince: 0,
            buffering: false,
            state: "idle",        // idle | playing | buffering | stalled | recovering | fallback
            escalations: 0,       // 本曲累计升级次数
            history: [],          // 最近 60 条，诊断用
            nativeDeadSince: 0
        };

        function push(ev) {
            st.history.push(ev);
            if (st.history.length > 60) st.history.shift();
        }

        function c() {
            var v = cfg() || {};
            return {
                enabled: v.enabled !== false,
                stallMs: Math.max(600, Number(v.stallMs) || 2600),
                intervalMs: Math.max(150, Number(v.intervalMs) || 500),
                cooldownMs: Math.max(500, Number(v.cooldownMs) || 7000),
                healthyMs: Math.max(1000, Number(v.healthyMs) || 6000),
                maxSteps: Math.max(1, Math.min(STEPS.length, Number(v.maxSteps) || STEPS.length)),
                nativeFallback: v.nativeFallback !== false
            };
        }

        function setState(next, detail) {
            if (st.state === next) return;
            var prev = st.state;
            st.state = next;
            emit("watchdogState", { from: prev, to: next, at: now(), detail: detail || null });
        }

        function resetHealthy(at) {
            st.stalledSince = 0;
            st.step = -1;
            st.healthySince = at;
        }

        function escalate(reason, s) {
            var o = c();
            var t = now();
            if (t - st.lastActionAt < o.cooldownMs) {
                log("debug", "watchdog: 冷却中，跳过升级 (" + reason + ")");
                return false;
            }
            st.lastActionAt = t;
            st.step++;
            st.escalations++;

            if (st.step >= o.maxSteps) {
                if (o.nativeFallback) {
                    setState("fallback", { reason: reason });
                    log("warn", "watchdog: 前端自愈用尽 → 回退原生播放");
                    if (typeof act.fallbackNative === "function") act.fallbackNative("watchdog-exhausted");
                    push({ at: t, kind: "exhausted", reason: reason });
                    return true;
                }
                resetHealthy(t);
                return false;
            }

            var step = STEPS[st.step];
            var pos = (s && isFinite(s.currentTime)) ? s.currentTime : 0;
            // 走到 "native" 这一步本身就是「交回原生」，状态直接记 fallback，
            // 不要停在 recovering —— 否则 UI/诊断会以为还在自愈中。
            if (step === "native") setState("fallback", { step: step, reason: reason });
            else setState("recovering", { step: step, reason: reason });
            push({ at: t, kind: "escalate", step: step, reason: reason, pos: pos });
            log("warn", "watchdog: 卡死自愈 → " + step + "（pos=" + pos.toFixed(2) + "s, reason=" + reason + "）");

            try {
                if (step === "resume") {
                    if (act.resume) act.resume();
                    if (act.retryPlay) act.retryPlay();
                } else if (step === "reload") {
                    if (act.softReload) act.softReload(pos);
                } else if (step === "rebuild") {
                    if (act.rebuild) act.rebuild(pos);
                } else if (step === "native") {
                    if (act.fallbackNative) act.fallbackNative("watchdog");
                }
            } catch (e) {
                log("error", "watchdog action " + step + " failed: " + (e && e.message));
            }
            return true;
        }

        /**
         * 一次心跳。测试里可以直接调用（配合注入的假时钟），生产环境由 start() 的定时器驱动。
         */
        function tick() {
            var o = c();
            var s = snap() || {};
            var t = now();

            if (!o.enabled || s.enabled === false || s.isDolbyAtm) {
                resetHealthy(t);
                st.lastTime = -1;
                setState("idle");
                return st.state;
            }

            // 播放桥正在进行内部恢复（刷新地址 / 原地重载）时不要叠加升级：
            // 这时的停住是恢复流程本身的一部分，重复 reload 只会放大循环。
            if (s.recovering) {
                st.lastTime = -1;
                st.stalledSince = 0;
                st.nativeDeadSince = 0;
                setState("recovering");
                return st.state;
            }

            // ---- 原生回退态：只监视原生是否真的在走 ----
            if (s.temporaryDisabled) {
                st.lastTime = -1;
                // 原生「应该在播」但进度戳（onPlayProgress）已经 8 秒没动 → 原生也哑了。
                // 重置间隔同样用 8 秒，避免每 500ms 抖一次 load。
                var silentFor = (s.playing && s.nativeProgressAt && s.hasLoad !== false) ? (t - s.nativeProgressAt) : 0;
                if (silentFor > 8000 && t - st.nativeDeadSince > 8000) {
                    st.nativeDeadSince = t;
                    log("warn", "watchdog: 原生回退后仍无进度 → 重新下发原生 load");
                    push({ at: t, kind: "native-reload", silentFor: silentFor });
                    try {
                        if (act.nativeReload) act.nativeReload();
                    } catch (e2) {
                        log("error", "watchdog nativeReload failed: " + (e2 && e2.message));
                    }
                }
                setState("fallback");
                return st.state;
            }
            st.nativeDeadSince = 0;

            if (!s.hasPlayer) {
                st.lastTime = -1;
                // 认为在播却没有播放器 → 这是一条独立故障；
                // 但必须是插件确实接管/尝试播放（有 playIntent 且可重放 load），
                // 否则只是原生在播或插件刚重新启用，不能自愈轰炸原生。
                if (s.playing && s.playIntent && s.hasLoad !== false && s.sinceLoad > o.stallMs * 2) {
                    if (!st.stalledSince) st.stalledSince = t;
                    if (t - st.stalledSince >= o.stallMs) escalate("no-player", s);
                } else {
                    st.stalledSince = 0;
                }
                return st.state;
            }

            var ct = isFinite(s.currentTime) ? s.currentTime : 0;
            var advanced = st.lastTime >= 0 && ct > st.lastTime + 0.03;

            if (advanced) {
                st.lastTime = ct;
                st.lastAdvanceAt = t;
                st.stalledSince = 0;
                if (st.step >= 0 && t - st.healthySince > c().healthyMs) resetHealthy(t);
                setState(st.buffering ? "buffering" : "playing");
                return st.state;
            }
            st.lastTime = ct;

            // 没有前进：只有「应该在播」才算卡死
            var shouldPlay = !!s.playing;
            if (!shouldPlay) {
                st.stalledSince = 0;
                if (st.step >= 0) resetHealthy(t);
                setState("idle");
                return st.state;
            }

            // paused 但状态是播放（play() 被拒绝 / 被外部 pause）也要救
            var reason = s.paused ? "paused-but-playing" : (st.buffering ? "buffering" : "frozen");
            if (!st.stalledSince) st.stalledSince = t;
            setState("stalled", { reason: reason, at: ct });
            if (t - st.stalledSince >= c().stallMs) {
                escalate(reason, s);
                // 升级后重新计时，避免同一故障连续刷满阶梯
                st.stalledSince = t;
            }
            return st.state;
        }

        function start() {
            stop();
            var o = c();
            st.timer = setInterval(tick, o.intervalMs);
            if (st.timer && typeof st.timer === "object" && st.timer.unref) st.timer.unref();
            return st.timer;
        }

        function stop() {
            if (st.timer) {
                try { clearInterval(st.timer); } catch (e) { /* ignore */ }
                st.timer = 0;
            }
        }

        function note(type) {
            // 播放器事件喂给看门狗：buffering 时用更短的判定
            if (type === "waiting" || type === "stalled" || type === "suspend") {
                st.buffering = true;
                if (!st.lastAdvanceAt) st.lastAdvanceAt = now();
                return;
            }
            if (type === "playing" || type === "canplay" || type === "seeked" || type === "timeupdate") {
                st.buffering = false;
            }
        }

        function onNewTrack() {
            st.lastTime = -1;
            st.stalledSince = 0;
            st.step = -1;
            st.escalations = 0;
            st.buffering = false;
            st.lastActionAt = 0;
            resetHealthy(now());
            setState("idle");
        }

        function status() {
            var s = snap() || {};
            return {
                version: VERSION,
                state: st.state,
                step: st.step >= 0 ? STEPS[st.step] : null,
                escalations: st.escalations,
                buffering: st.buffering,
                stalledForMs: st.stalledSince ? now() - st.stalledSince : 0,
                lastAdvanceAt: st.lastAdvanceAt,
                currentTime: isFinite(s.currentTime) ? s.currentTime : null,
                config: c(),
                history: st.history.slice(-20)
            };
        }

        return {
            version: VERSION,
            tick: tick,
            start: start,
            stop: stop,
            note: note,
            onNewTrack: onNewTrack,
            status: status,
            state: st,
            STEPS: STEPS
        };
    }

    g.FP3Watchdog = {
        version: VERSION,
        create: create,
        STEPS: STEPS
    };
})(typeof window !== "undefined" ? window : globalThis);
