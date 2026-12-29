/**
 * fp3-audio.js — 音频图与可插拔 rack
 *
 * 图结构（v2）：
 *   MediaElementSource ──▶ eqBus(head, Gain) ──▶ [slot…按 priority 升序] ──▶ analyser ──▶ destination
 *
 * 与 0.1.x 的差别：
 *   - 0.1.x 在 attachGraph 里固定连 `eqBus → analyser`，EQ 再自己把这条边撕掉重连，
 *     导致切歌瞬间存在「干路 + 湿路」叠加与毛刺。v2 把这条边交给 rack 统一管理：
 *     `clearRack()` 之后按当前 slot 列表重建整条链，永远只有一条通路。
 *   - 增加 ObjectURL 生命周期管理（旧版从不 revoke）。
 *   - 增加 FPAudioBus host 注册，让第三方 DSP 以 slot 形式插入，无需改 FP3。
 *
 * License: GPL-3.0-or-later
 */
(function (g) {
    "use strict";

    if (g.FP3Audio && g.FP3Audio.version) return;

    var C = g.FP3Core;
    if (!C) throw new Error("fp3-audio.js requires fp3-core.js");

    var VERSION = "1.1.0";
    var bus = null; // 延迟获取：fp-audio-bus.js 可能后注入

    function getBus() {
        if (bus) return bus;
        try { bus = g.FPAudioBus || null; } catch (e) { bus = null; }
        return bus;
    }

    var S = {
        ctx: null,
        analyser: null,
        eqBus: null,
        source: null,
        element: null,
        destination: null,
        attached: false,
        isDolbyAtm: false,
        contextState: null,
        suspendRecoveries: 0,
        lastStateChangeAt: 0,
        guardsInstalled: false,
        rack: [],         // 诊断用：当前链描述
        rewireCount: 0,
        lastRewireError: null
    };

    // ---------------------------------------------------------------
    // AudioContext 生命周期守卫（3.0.0 新增）
    //
    // 为什么需要：2.0.0 只在 ensureContext() 里被动调一次 ctx.resume()。
    // CEF 在窗口最小化、显示器休眠/唤醒、输出设备切换（蓝牙耳机断连）之后，
    // 会把 AudioContext 置为 suspended（或 Chromium 私有状态 interrupted），
    // 而 MediaElementSource 的图**不会自己恢复** —— 表现就是「还在播但没声音 /
    // 进度条动但 EQ 无响应」，严重时元素也跟着停住。
    // 这里装 statechange 监听做自愈，并把状态变化广播出去，让看门狗有据可依。
    // ---------------------------------------------------------------
    function onContextStateChange() {
        var ctx = S.ctx;
        if (!ctx) return;
        var state = ctx.state;
        S.contextState = state;
        S.lastStateChangeAt = Date.now();
        C.log(state === "running" ? "debug" : "warn", "AudioContext state → " + state);
        emitContextEvent(state);

        if (state === "running" || state === "closed") cancelResume();
        if (state === "running") return;
        if (state === "closed") {
            // 只能等下一次 attachGraph 重建（createMediaElementSource 不能复用旧元素）
            C.log("error", "AudioContext closed —— 需要重建音频图");
            return;
        }
        // suspended / interrupted：只要播放器认为在播，就周期性尝试恢复
        scheduleResume(state);
    }

    var resumeTimer = 0;
    function cancelResume() {
        if (resumeTimer) clearTimeout(resumeTimer);
        resumeTimer = 0;
    }

    function scheduleResume(state) {
        var ctx = S.ctx, tries = 0;
        function needed() {
            var s = g.FP3Bridge && g.FP3Bridge.state;
            return ctx && ctx === S.ctx && ctx.state !== "closed" && ctx.state !== "running" &&
                S.attached && s && s.enabled && !s.temporaryDisabled && s.currentAudioPlayer === S.element &&
                s.playIntent && s.info && s.info.playState === 1;
        }
        function attempt() {
            resumeTimer = 0;
            if (!needed()) return;
            if (tries >= 6) {
                C.log("error", "AudioContext 连续 6 次恢复失败，等待看门狗升级处理");
                return;
            }
            tries++;
            // resume() 返回 Promise，发起调用不代表上下文已经恢复。
            resumeContext("statechange:" + state);
            if (needed() && !resumeTimer) queue(250 * tries);
        }
        function queue(ms) {
            resumeTimer = setTimeout(attempt, ms);
            if (resumeTimer && resumeTimer.unref) resumeTimer.unref();
        }
        if (!resumeTimer && needed()) queue(60);
    }

    /** 主动恢复上下文（看门狗第 1 级动作 / 用户点播放时调用） */
    function resumeContext(reason) {
        var ctx = S.ctx;
        if (!ctx) return false;
        if (ctx.state === "running") return true;
        try {
            var p = ctx.resume();
            if (p && typeof p.then === "function") {
                p.then(function () {
                    if (S.ctx !== ctx || ctx.state !== "running") return;
                    S.suspendRecoveries++;
                    C.log("info", "AudioContext 已恢复（" + (reason || "manual") + "）");
                    emitContextEvent(S.ctx ? S.ctx.state : "running");
                }).catch(function (e) {
                    C.log("warn", "AudioContext resume 被拒绝：" + C.safeErr(e));
                });
            } else {
                S.suspendRecoveries++;
            }
            return true;
        } catch (e) {
            C.log("warn", "AudioContext resume 抛错：" + C.safeErr(e));
            return false;
        }
    }

    function emitContextEvent(state) {
        try { C.emit("audioContextState", { state: state, at: Date.now() }); } catch (e) { /* ignore */ }
        var b = getBus();
        if (b && b.EVENTS && b.EVENTS.ERROR) {
            // 只广播状态，不当作错误处理；第三方插件可自行监听 C.emit 的同名事件
            try { b.emit("fpbus:contextState", { state: state }); } catch (e) { /* ignore */ }
        }
    }

    function installContextGuards(ctx) {
        if (!ctx || S.guardsInstalled) return;
        try {
            if (typeof ctx.addEventListener === "function") {
                ctx.addEventListener("statechange", onContextStateChange);
            } else {
                ctx.onstatechange = onContextStateChange;
            }
            S.guardsInstalled = true;
            S.contextState = ctx.state;
            C.log("debug", "AudioContext guards installed");
        } catch (e) {
            C.log("warn", "install context guards failed: " + C.safeErr(e));
        }
    }

    function ensureContext() {
        var ctx = S.ctx;
        if (ctx && ctx.state === "closed") {
            S.ctx = null;
            S.analyser = null;
            S.eqBus = null;
            S.guardsInstalled = false;
            ctx = null;
        }
        if (!ctx) {
            var AC = g.AudioContext || g.webkitAudioContext;
            if (!AC) throw new Error("AudioContext unavailable");
            ctx = new AC();
            S.ctx = ctx;
            S.analyser = ctx.createAnalyser();
            S.destination = ctx.destination;
        }
        installContextGuards(ctx);
        if (S.ctx.state !== "running") resumeContext("ensureContext");
        if (!S.analyser) S.analyser = S.ctx.createAnalyser();
        if (!S.eqBus) {
            S.eqBus = S.ctx.createGain();
            S.eqBus.gain.value = 1;
        }
        return S.ctx;
    }

    function teardownSource() {
        cancelResume();
        if (S.source) {
            if (S.transition) { try { S.transition.disconnect(); } catch (e) {} S.transition = null; }
            try { S.source.disconnect(); } catch (e) { /* ignore */ }
            S.source = null;
        }
        S.attached = false;
    }

    // Use a private input for each slot. Disconnecting an old chain must never
    // disconnect analysers or meters owned by another plugin.
    var edges = [], adapters = [], output = null;
    function clearRack() {
        edges.forEach(function (pair) {
            try { pair[0].disconnect(pair[1]); } catch (e) { /* already detached */ }
        });
        adapters.forEach(function (n) { try { n.disconnect(); } catch (e) {} });
        edges = [];
        adapters = [];
    }
    function link(from, to) {
        from.connect(to);
        edges.push([from, to]);
    }
    function rewire() {
        var ctx = S.ctx;
        if (!ctx || !S.eqBus || ctx.state === "closed") return false;
        S.rewireCount++;
        clearRack();
        var chain = ["eqBus"], tail = S.eqBus;
        S.lastRewireError = null;
        var b = getBus(), slots = b && b.getSlots ? b.getSlots() : [];
        for (var i = 0; i < slots.length; i++) {
            var slot = slots[i], input = ctx.createGain();
            try {
                var out = slot.wire(input, ctx);
                if (!out || typeof out.connect !== "function" || (out.context && out.context !== ctx) ||
                    out === S.destination || out === S.eqBus || out === S.analyser || out === tail) {
                    throw new Error("invalid slot output");
                }
                link(tail, input);
                adapters.push(input);
                tail = out;
                chain.push(slot.id);
            } catch (e) {
                try { input.disconnect(); } catch (ignore) {}
                S.lastRewireError = slot.id + ": " + C.safeErr(e);
                C.log("warn", "已跳过异常音频插槽 " + S.lastRewireError);
            }
        }
        try {
            link(tail, S.analyser);
            if (output !== S.analyser) {
                S.analyser.connect(S.destination);
                output = S.analyser;
            }
        } catch (e) {
            clearRack();
            S.lastRewireError = C.safeErr(e);
            C.log("error", "rack fallback: " + S.lastRewireError);
            link(S.eqBus, S.destination);
            S.rack = ["eqBus", "destination"];
            return false;
        }
        chain.push("analyser→destination");
        S.rack = chain;
        return true;
    }

    // A fade follows the media clock. Never request another track, advance the
    // queue, alter the user's volume, or treat buffering as a fresh start.
    function updateFade(audio, reset) {
        if (!S.transition || S.element !== audio) return;
        var p = S.transition.gain, now = S.ctx.currentTime;
        var length = C.cfgGet("trackFade", false) ? 1.5 : 0;
        var duration = audio.duration, pos = audio.currentTime || 0;
        if (!isFinite(duration) || duration < 5) length = 0;
        var edge = length && (pos < length ? 1 : duration - pos < length + 0.5 ? -1 : 0);
        if (!reset && S.fadeEdge === edge) return;
        S.fadeEdge = edge;
        if (!p.linearRampToValueAtTime) return;
        p.cancelScheduledValues(now);
        var rate = audio.playbackRate || 1;
        var initial = edge === 1 ? pos / length : edge === -1 ? Math.min(1, Math.max(0, (duration - pos) / length)) : 1;
        p.setValueAtTime(initial, now);
        if (audio.paused) return;
        if (edge === 1) p.linearRampToValueAtTime(1, now + (length - pos) / rate);
        if (edge === -1) {
            p.setValueAtTime(initial, now + Math.max(0, duration - pos - length) / rate);
            p.linearRampToValueAtTime(0, now + Math.max(0, duration - pos) / rate);
        }
    }

    /**
     * 给一个 <audio> 元素建图。
     * @param {HTMLAudioElement} el
     * @param {{isDolbyAtm?: boolean}} opts
     */
    function attachGraph(el, opts) {
        opts = opts || {};
        S.isDolbyAtm = !!opts.isDolbyAtm;
        S.element = el || S.element;

        if (S.isDolbyAtm) {
            // 杜比/MP4 透传给原生，不建 Web Audio 图（保持旧行为）
            C.log("debug", "attachGraph skipped (dolby/mp4 passthrough)");
            emitGraphEvent("graphDetached", { reason: "dolby" });
            return null;
        }
        if (!el) {
            C.log("warn", "attachGraph without element");
            return null;
        }

        var ctx;
        try { ctx = ensureContext(); } catch (e) {
            C.log("error", "ensureContext failed: " + C.safeErr(e));
            return null;
        }

        teardownSource();

        try {
            S.source = ctx.createMediaElementSource(el);
        } catch (e) {
            // 同一元素重复 createMediaElementSource 会抛错；此时继续用已有 source 不可行，
            // 只能记录并放弃前端处理（调用方回退原生）。
            C.log("error", "createMediaElementSource failed: " + C.safeErr(e));
            return null;
        }

        try {
            S.transition = ctx.createGain();
            S.fadeEdge = null;
            S.source.connect(S.transition);
            S.transition.connect(S.eqBus);
        } catch (e) {
            C.log("error", "source.connect(eqBus) failed: " + C.safeErr(e));
        }
        S.attached = true;
        rewire();

        C.emit("graphAttached", detail());
        emitGraphEvent("graphAttached", detail());

        var b = getBus();
        if (b && typeof b.setHost === "function" && !b.getHost()) {
            try { b.setHost(hostDescriptor()); } catch (e) { /* ignore */ }
        }
        return ctx;
    }

    function emitGraphEvent(name, payload) {
        var b = getBus();
        if (!b || !b.EVENTS) return;
        var key = name === "graphAttached" ? b.EVENTS.GRAPH_ATTACHED : b.EVENTS.GRAPH_DETACHED;
        try { b.emit(key, payload); } catch (e) { /* ignore */ }
        // 兼容 0.1.x 消费者的 DOM 事件约定（NCMParametricEQ 0.1.2 监听此事件）
        try {
            var mp = g.__FP3_MAIN_PLUGIN__;
            if (mp && typeof mp.dispatchEvent === "function" && typeof CustomEvent === "function") {
                mp.dispatchEvent(new CustomEvent("audioSourceUpdated", { detail: payload }));
            }
        } catch (e) { /* ignore */ }
    }

    /** 旧契约 detail（audioSourceUpdated / FPAudioBus graphAttached 共用） */
    function detail() {
        return {
            audioContext: S.ctx,
            source: S.source,
            eqBus: S.eqBus,
            analyser: S.analyser,
            destination: S.destination,
            element: S.element,
            isDolbyAtm: S.isDolbyAtm
        };
    }

    var descriptor = null;
    function hostDescriptor() {
        if (descriptor) return descriptor;
        return descriptor = {
            id: "frontendplay3",
            version: VERSION,
            getContext: function () { return S.ctx; },
            getElement: function () { return S.element; },
            getPlayback: function () {
                var bridge = g.FP3Bridge;
                return bridge && bridge.getPlayback ? bridge.getPlayback() : null;
            },
            getHead: function () { return S.eqBus; },
            getAnalyser: function () { return S.analyser; },
            getDestination: function () { return S.destination; },
            rewire: function () { rewire(); },
            isEnabled: function () { return !S.isDolbyAtm && !!S.attached; }
        };
    }

    function registerBusHost() {
        var b = getBus();
        if (!b || typeof b.setHost !== "function") return false;
        return b.setHost(hostDescriptor());
    }

    function detach() {
        var active = S.attached || S.source;
        teardownSource();
        if (!active) return;
        S.element = null;
        emitGraphEvent("graphDetached", { reason: "detach" });
        C.emit("graphDetached", detail());
    }

    function getFFTData() {
        if (!S.analyser) return new Uint8Array(0);
        var data = new Uint8Array(S.analyser.frequencyBinCount);
        try { S.analyser.getByteFrequencyData(data); } catch (e) { return new Uint8Array(0); }
        return data;
    }

    function getFFTDataInto(target) {
        if (!S.analyser || !target) return 0;
        try {
            S.analyser.getByteFrequencyData(target);
            return target.length;
        } catch (e) { return 0; }
    }

    function status() {
        var b = getBus();
        return {
            contextState: S.ctx ? S.ctx.state : null,
            contextStateSeen: S.contextState,
            suspendRecoveries: S.suspendRecoveries,
            guardsInstalled: S.guardsInstalled,
            sampleRate: S.ctx ? S.ctx.sampleRate : null,
            baseLatency: S.ctx && S.ctx.baseLatency != null ? S.ctx.baseLatency : null,
            hasSource: !!S.source,
            hasElement: !!S.element,
            attached: S.attached,
            isDolbyAtm: S.isDolbyAtm,
            analyserBins: S.analyser ? S.analyser.frequencyBinCount : 0,
            rack: S.rack.slice(),
            rewireCount: S.rewireCount,
            lastRewireError: S.lastRewireError,
            bus: b && b.status ? b.status() : null,
            urls: C.urlStatus()
        };
    }

    g.FP3Audio = {
        version: VERSION,
        state: S,
        ensureContext: ensureContext,
        resumeContext: resumeContext,
        installContextGuards: installContextGuards,
        attachGraph: attachGraph,
        detach: detach,
        teardownSource: teardownSource,
        updateFade: updateFade,
        rewire: rewire,
        registerBusHost: registerBusHost,
        unregisterBusHost: function () {
            var b = getBus();
            if (b && descriptor && b.clearHost) b.clearHost(descriptor);
            clearRack();
            cancelResume();
        },
        hostDescriptor: hostDescriptor,
        detail: detail,
        getFFTData: getFFTData,
        getFFTDataInto: getFFTDataInto,
        status: status
    };
})(typeof window !== "undefined" ? window : globalThis);
