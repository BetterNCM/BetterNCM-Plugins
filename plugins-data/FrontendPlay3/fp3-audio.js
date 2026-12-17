/**
 * fp3-audio.js — 音频图与可插拔 rack
 *
 * 图结构（v2）：
 *   MediaElementSource ──▶ eqBus(head, Gain) ──▶ [slot…按 priority 升序] ──▶ analyser ──▶ destination
 *
 * 与 0.1.x 的差别：
 *   - 0.1.x 在 attachGraph 里固定连 `eqBus → analyser`，EQ 再自己把这条边撕掉重连，
 *     导致切歌瞬间存在「干路 + 湿路」叠加与毛刺。v2 把这条边交给 rack 统一管理：
 *     `eqBus.disconnect()` 之后按当前 slot 列表重建整条链，永远只有一条通路。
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

    var VERSION = "1.0.0";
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
    var resumeTries = 0;

    function scheduleResume(state) {
        if (resumeTimer) return;
        var bridge = g.FP3Bridge;
        var playing = bridge && bridge.state && bridge.state.info
            ? bridge.state.info.playState === "playing"
            : true;
        if (!playing) return;   // 暂停态不用管，用户点播放时会走 resumeContext()
        resumeTries = 0;
        var attempt = function () {
            resumeTimer = 0;
            if (!S.ctx || S.ctx.state === "running") { resumeTries = 0; return; }
            resumeTries++;
            var ok = resumeContext("statechange:" + state);
            if (resumeTries < 6 && !ok) {
                resumeTimer = setTimeout(attempt, Math.min(4000, 250 * resumeTries));
                if (resumeTimer && resumeTimer.unref) resumeTimer.unref();
            } else if (resumeTries >= 6) {
                C.log("error", "AudioContext 连续 6 次恢复失败，等待看门狗升级处理");
                resumeTries = 0;
            }
        };
        resumeTimer = setTimeout(attempt, 60);
        if (resumeTimer && resumeTimer.unref) resumeTimer.unref();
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
        if (S.source) {
            try { S.source.disconnect(); } catch (e) { /* ignore */ }
            S.source = null;
        }
        S.attached = false;
    }

    /**
     * 重建整条 rack。任何 slot 变化、切歌、EQ 开关都走这里。
     * 保证：eqBus 只有一条出边；analyser 恰好收到链尾；analyser → destination 始终存在。
     */
    function rewire() {
        var ctx = S.ctx;
        if (!ctx) return false;
        S.rewireCount++;
        var chain = [];
        try {
            if (S.eqBus) {
                try { S.eqBus.disconnect(); } catch (e) { /* ignore */ }
                chain.push("eqBus");
            }

            var tail = S.eqBus;
            var b = getBus();
            var slots = b && b.getSlots ? b.getSlots() : [];
            for (var i = 0; i < slots.length; i++) {
                var slot = slots[i];
                var out = null;
                try {
                    out = slot.wire(tail, ctx);
                } catch (e) {
                    C.log("error", "slot.wire failed: " + slot.id + " -> " + C.safeErr(e));
                    continue;
                }
                if (out && typeof out.connect === "function") {
                    tail = out;
                    chain.push(slot.id);
                }
            }

            if (tail && S.analyser) {
                try { tail.connect(S.analyser); } catch (e) {
                    C.log("error", "tail.connect(analyser) failed: " + C.safeErr(e));
                }
            }
            if (S.analyser && S.destination) {
                // 规范保证重复连接是幂等的（同一对节点重复 connect 无副作用）
                try { S.analyser.connect(S.destination); } catch (e) {
                    C.log("error", "analyser.connect(destination) failed: " + C.safeErr(e));
                }
            }
            chain.push("analyser→destination");
            S.rack = chain;
            S.lastRewireError = null;
            return true;
        } catch (e) {
            S.lastRewireError = C.safeErr(e);
            C.log("error", "rewire failed: " + S.lastRewireError);
            return false;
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

        try { S.source.connect(S.eqBus); } catch (e) {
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

    function hostDescriptor() {
        return {
            id: "frontendplay3",
            version: VERSION,
            getContext: function () { return S.ctx; },
            getElement: function () { return S.element; },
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
        teardownSource();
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
        rewire: rewire,
        registerBusHost: registerBusHost,
        hostDescriptor: hostDescriptor,
        detail: detail,
        getFFTData: getFFTData,
        getFFTDataInto: getFFTDataInto,
        status: status
    };
})(typeof window !== "undefined" ? window : globalThis);
