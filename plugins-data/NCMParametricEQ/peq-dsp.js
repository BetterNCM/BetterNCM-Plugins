/**
 * peq-dsp.js — 引擎装配层（AudioWorklet / 原生 Biquad 双引擎 + 总线插槽）
 *
 * 两个引擎：
 *   engine="worklet" —— AudioWorkletProcessor（peq-worklet-engine.js），支持
 *                        真旁路、系数平滑、电平回报。
 *   engine="native"  —— BiquadFilterNode 链，系数由 peq-dsp-core 推导
 *                        （slope 用 Butterworth 级联、tilt 展开成两个 shelf）。
 *   engine="auto"    —— 优先 worklet，addModule 失败自动降级 native。
 *
 * 接入方式：
 *   1. 首选 FPAudioBus 插槽（registerSlot），由 FrontendPlay3 的 rack 负责重新接线；
 *   2. 回退到 0.1.x 的直连约定（audioSourceUpdated + eqBus 手动 disconnect/connect）。
 *
 * License: GPL-3.0-or-later
 */
(function (g) {
    "use strict";

    if (g.FP3PeqDsp && g.FP3PeqDsp.version) return;

    var D = g.FP3PeqDspCore;
    var C = g.FP3PeqCore;
    if (!D || !C) throw new Error("peq-dsp.js requires peq-dsp-core.js + peq-core.js");

    var VERSION = "1.01";
    var SLOT_ID = "parametriceq";
    var SLOT_PRIORITY = 100;

    var S = {
        ctx: null,
        detail: null,
        mode: "none",        // none | worklet | native
        pendingMode: null,
        inBus: null,
        outBus: null,
        workletNode: null,
        workletReady: false,
        workletLoading: false,
        workletUrl: null,
        filters: [],
        internalTail: null,
        attached: false,
        manualWired: false,
        generation: 0,
        lastError: null,
        lastAppliedSig: "",
        degraded: false,
        meter: { inPeak: 0, outPeak: 0, outRms: 0, limiterGrDb: 0, at: 0 },
        applyQueued: false
    };

    var listeners = {};
    function on(ev, fn) {
        (listeners[ev] || (listeners[ev] = [])).push(fn);
        return function () { off(ev, fn); };
    }
    function off(ev, fn) {
        var l = listeners[ev];
        if (!l) return;
        var i = l.indexOf(fn);
        if (i >= 0) l.splice(i, 1);
    }
    function emit(ev, data) {
        var l = listeners[ev];
        if (!l) return;
        for (var i = 0; i < l.length; i++) {
            try { l[i](data); } catch (e) { /* ignore */ }
        }
    }

    function log(level, msg, data) {
        if (g.FP3Core && g.FP3Core.log) g.FP3Core.log(level, "[peq] " + msg, data);
        else if (level === "error") { try { console.error("[peq] " + msg, data || ""); } catch (e) { /* ignore */ } }
    }

    // =====================================================================
    // 状态签名：只有真正变了才重算
    // =====================================================================
    function stateSignature(st) {
        var lim = st.limiter || {};
        var parts = [st.bypass ? 1 : 0, st.outputGain, st.autoGain ? 1 : 0,
            lim.enabled ? 1 : 0, lim.ceilingDb, lim.releaseMs];
        var bands = st.bands || [];
        for (var i = 0; i < bands.length; i++) {
            var b = bands[i];
            parts.push([b.id, b.type, b.freq, b.gain, b.q, b.slope, b.enabled ? 1 : 0].join(","));
        }
        return parts.join("|");
    }

    function effectiveOutputGain(st) {
        var gain = st.outputGain || 0;
        if (st.autoGain) {
            var freqs = new Float32Array(64);
            for (var i = 0; i < 64; i++) freqs[i] = 20 * Math.pow(1000, i / 63);
            var mag = D.magnitudeDb(st.bands, S.ctx ? S.ctx.sampleRate : 48000, freqs);
            var maxDb = 0;
            for (var k = 0; k < mag.length; k++) if (mag[k] > maxDb) maxDb = mag[k];
            gain -= Math.max(0, maxDb);
        }
        return D.clamp(gain, -24, 24);
    }

    // =====================================================================
    // 总线插槽契约
    // =====================================================================
    function wire(inputNode, ctx) {
        S.ctx = ctx || S.ctx;
        ensureBusNodes(S.ctx);
        try { inputNode.connect(S.inBus); } catch (e) { log("error", "slot input connect failed: " + (e && e.message)); }
        // 内部接线由 rebuildChain() 维护；slot 只需返回链尾
        rebuildChain();
        return S.outBus;
    }

    function unwire() {
        S.meterTapEpoch = (S.meterTapEpoch || 0) + 1;
        try { if (S.inBus) S.inBus.disconnect(); } catch (e) { /* ignore */ }
        try { if (S.outBus) S.outBus.disconnect(); } catch (e) { /* ignore */ }
        S.attached = false;
    }

    function ensureBusNodes(ctx) {
        if (!ctx) return;
        if (!S.inBus) {
            S.inBus = ctx.createGain();
            S.inBus.gain.value = 1;
        }
        if (!S.outBus) {
            S.outBus = ctx.createGain();
            S.outBus.gain.value = 1;
        }
    }

    // =====================================================================
    // 链路构建
    // =====================================================================
    function rebuildChain() {
        if (!S.ctx) return;
        ensureBusNodes(S.ctx);
        var st = C.getState();
        var ctx = S.ctx;

        // 注意：这里**不能** outBus.disconnect()。
        // outBus → analyser（或宿主下一级）这条边是由宿主/手动接入建立的，
        // 一旦被我们全量断开就再也不会有人接回来 —— 0.1.x 的「A/B 之后没声」就是这个坑。
        // 正确做法：只断开我们自己的内部边（inBus 的出边 + 上一版链尾的出边）。
        try { S.inBus.disconnect(); } catch (e) { /* ignore */ }
        if (S.internalTail && S.internalTail !== S.inBus) {
            try { S.internalTail.disconnect(); } catch (e) { /* ignore */ }
        }
        S.internalTail = null;
        // 旁路 / worklet 模式下不应留着上一版 native 滤波器（既省 CPU 也省内存）
        for (var fi = 0; fi < S.filters.length; fi++) {
            try { S.filters[fi].disconnect(); } catch (e) { /* ignore */ }
        }
        S.filters = [];

        if (st.bypass) {
            // 真旁路：完全绕过滤波器（worklet 引擎也同理，由 processor 直通）
            S.inBus.connect(S.outBus);
            S.internalTail = S.inBus;
            S.outBus.gain.value = 1;
            return;
        }

        if (S.mode === "worklet" && S.workletNode) {
            S.inBus.connect(S.workletNode);
            S.workletNode.connect(S.outBus);
            S.internalTail = S.workletNode;
            S.outBus.gain.value = 1;    // 增益在 processor 内部处理（dB 平滑）
            pushWorkletState(st);
            return;
        }

        // native：每个 segment 一个 BiquadFilterNode
        S.filters = [];
        var bands = st.bands || [];
        var prev = S.inBus;
        var fs = ctx.sampleRate || 48000;
        for (var bi = 0; bi < bands.length; bi++) {
            var band = bands[bi];
            if (!band.enabled) continue;
            var segs = D.expandBand(band);
            for (var si = 0; si < segs.length; si++) {
                var seg = segs[si];
                var node = ctx.createBiquadFilter();
                node.type = seg.kind;
                node.frequency.value = D.clamp(seg.freq, 10, fs * 0.49);
                if (seg.kind === "lowshelf" || seg.kind === "highshelf") {
                    node.gain.value = seg.gainDb;
                } else if (seg.kind === "peaking") {
                    node.gain.value = seg.gainDb;
                    node.Q.value = seg.q;
                } else {
                    node.Q.value = seg.q;   // lowpass/highpass/notch/bandpass
                }
                try {
                    prev.connect(node);
                } catch (e) {
                    log("error", "native connect failed: " + (e && e.message));
                }
                S.filters.push(node);
                prev = node;
            }
        }
        // 4.0.0：native 引擎的限幅器用 DynamicsCompressorNode 近似
        // （worklet 里是真正的峰值限幅 + 软削波；native 只求「不削波、不爆音」）
        var lim = st.limiter || {};
        if (lim.enabled) {
            var comp = null;
            try { comp = ctx.createDynamicsCompressor(); } catch (e) { comp = null; }
            if (comp) {
                var ceil = D.clamp(lim.ceilingDb != null && isFinite(lim.ceilingDb) ? Number(lim.ceilingDb) : -1, -12, 0);
                try {
                    comp.threshold.value = ceil;
                    comp.knee.value = 0;
                    comp.ratio.value = 20;
                    comp.attack.value = 0.003;
                    comp.release.value = D.clamp((Number(lim.releaseMs) || 80) / 1000, 0.01, 1);
                } catch (e) { /* 老 CEF 不支持某个参数就直接用默认值 */ }
                try { prev.connect(comp); prev = comp; } catch (e) { /* ignore */ }
                S.filters.push(comp);
                S.limiterNode = comp;
            } else {
                log("warn", "native 引擎无法创建限幅器（createDynamicsCompressor 不可用），已跳过");
            }
        } else {
            S.limiterNode = null;
        }

        prev.connect(S.outBus);
        S.internalTail = prev;
        var outDb = effectiveOutputGain(st);
        S.outBus.gain.value = Math.pow(10, outDb / 20);
    }

    function pushWorkletState(st) {
        if (!S.workletNode) return;
        var bands = st.bands || [];
        try {
            S.workletNode.port.postMessage({
                type: "state",
                bands: bands,
                outputGain: effectiveOutputGain(st),
                limiter: D.normalizeLimiter(st.limiter),
                bypass: !!st.bypass,
                smoothMs: 20
            });
        } catch (e) {
            log("error", "worklet postMessage failed: " + (e && e.message));
        }
    }

    // =====================================================================
    // Worklet 加载
    // =====================================================================
    function loadWorklet(ctx, gen) {
        if (S.workletLoading || S.workletReady) return;
        if (!g.FP3PeqWorklet) {
            log("warn", "worklet module unavailable, using native engine");
            S.mode = "native";
            S.degraded = true;
            rebuildChain();
            return;
        }
        if (!ctx || !ctx.audioWorklet || typeof ctx.audioWorklet.addModule !== "function") {
            log("warn", "AudioWorklet unsupported, using native engine");
            S.mode = "native";
            S.degraded = true;
            rebuildChain();
            return;
        }
        S.workletLoading = true;
        var url = g.FP3PeqWorklet.buildBlobUrl();
        if (!url) {
            S.workletLoading = false;
            S.mode = "native";
            S.degraded = true;
            rebuildChain();
            return;
        }
        S.workletUrl = url;
        var p = ctx.audioWorklet.addModule(url);
        if (!p || typeof p.then !== "function") {
            S.workletLoading = false;
            S.mode = "native";
            S.degraded = true;
            rebuildChain();
            return;
        }
        p.then(function () {
            S.workletLoading = false;
            if (gen !== S.generation) return;           // 期间已切歌/重建
            try {
                var node = new AudioWorkletNode(ctx, g.FP3PeqWorklet.PROCESSOR_NAME, {
                    numberOfInputs: 1,
                    numberOfOutputs: 1,
                    outputChannelCount: [2],
                    channelCount: 2,
                    channelCountMode: "explicit",
                    channelInterpretation: "speakers"
                });
                node.port.onmessage = function (ev) {
                    var d = ev.data || {};
                    if (d.type === "meter" && node === S.workletNode && S.mode === "worklet") {
                        S.meter.inPeak = d.inPeak || 0;
                        S.meter.outPeak = d.outPeak || 0;
                        S.meter.outRms = d.outRms || 0;
                        S.meter.limiterGrDb = d.limiterGrDb || 0;
                        S.meter.at = Date.now();
                        emit("meter", S.meter);
                    }
                };
                if (S.workletNode) { try { S.workletNode.disconnect(); } catch (e) { /* ignore */ } }
                S.meter.at = 0;
                S.workletNode = node;
                S.workletReady = true;
                S.mode = "worklet";
                S.degraded = false;
                log("info", "worklet engine ready");
                rebuildChain();
                emit("engine", { mode: S.mode });
            } catch (e) {
                S.workletReady = false;
                S.mode = "native";
                S.degraded = true;
                log("error", "AudioWorkletNode create failed: " + (e && e.message));
                rebuildChain();
                emit("engine", { mode: S.mode, degraded: true });
            }
        }, function (err) {
            S.workletLoading = false;
            S.workletReady = false;
            S.mode = "native";
            S.degraded = true;
            S.lastError = "addModule: " + (err && err.message ? err.message : String(err));
            log("error", "audioWorklet.addModule failed: " + S.lastError);
            rebuildChain();
            emit("engine", { mode: S.mode, degraded: true });
        });
    }

    // =====================================================================
    // 挂载 / 卸载
    // =====================================================================
    function attach(detail) {
        if (!detail || !detail.audioContext) {
            log("warn", "attach ignored: no audioContext in detail");
            return false;
        }
        var ctx = detail.audioContext;
        var gen = ++S.generation;
        S.detail = detail;
        S.attached = true;

        var st = C.getState();
        var want = st.engine || "auto";
        var modeBefore = S.mode;

        if (ctx !== S.ctx || !S.inBus) {
            // 新 context：所有节点作废
            teardownNodes();
            S.ctx = ctx;
            ensureBusNodes(ctx);
            S.workletReady = false;
            S.mode = "none";
        } else {
            ensureBusNodes(ctx);
        }

        // 1) 总线插槽优先
        var bus = g.FPAudioBus;
        var host = bus && bus.getHost ? bus.getHost() : null;
        if (bus && host && typeof bus.registerSlot === "function") {
            bus.registerSlot({ id: SLOT_ID, priority: SLOT_PRIORITY, version: VERSION, wire: wire, unwire: unwire });
            S.manualWired = false;
            // host 在 registerSlot 之后需要重新接线；多数实现会自动 rewire，这里兜底
            try { bus.rewire(); } catch (e) { /* ignore */ }
        } else {
            // 2) 0.1.x 兼容路径：手动插到 eqBus/source 与 analyser 之间
            manualAttach(detail, ctx, gen);
            S.manualWired = true;
        }

        // 3) 引擎选择
        if (want === "native" || want === "worklet" || want === "auto") {
            if (want === "native") {
                // 用户主动选 native 不算「降级」：degraded 只表示想要的能力拿不到。
                S.mode = "native";
                S.degraded = false;
                rebuildChain();
            } else {
                loadWorklet(ctx, gen);
                // 加载期间先用 native 顶上，保证「有声音且 EQ 生效」
                if (!S.workletReady) {
                    S.mode = "native";
                    rebuildChain();
                }
            }
        }
        if (modeBefore !== S.mode) emit("engine", { mode: S.mode, degraded: S.degraded });
        return true;
    }

    function manualAttach(detail, ctx, gen) {
        var src = detail.eqBus || detail.source;
        var analyser = detail.analyser;
        var destination = detail.destination || ctx.destination;
        try { if (src) src.disconnect(); } catch (e) { /* ignore */ }
        try { if (analyser) analyser.disconnect(); } catch (e) { /* ignore */ }
        ensureBusNodes(ctx);
        try {
            if (src) src.connect(S.inBus);
        } catch (e) {
            log("error", "manual attach connect failed: " + (e && e.message));
        }
        rebuildChain();
        try {
            S.outBus.connect(analyser || destination);
            if (analyser) analyser.connect(destination);
        } catch (e) {
            log("error", "manual attach output failed: " + (e && e.message));
        }
    }

    function teardownNodes() {
        for (var i = 0; i < S.filters.length; i++) {
            try { S.filters[i].disconnect(); } catch (e) { /* ignore */ }
        }
        S.filters = [];
        try { if (S.workletNode) { S.workletNode.port.postMessage({ type: "dispose" }); } } catch (e) { /* ignore */ }
        try { if (S.workletNode) S.workletNode.disconnect(); } catch (e) { /* ignore */ }
        S.workletNode = null;
        try { if (S.inBus) S.inBus.disconnect(); } catch (e) { /* ignore */ }
        try { if (S.outBus) S.outBus.disconnect(); } catch (e) { /* ignore */ }
        S.inBus = null;
        S.outBus = null;
    }

    function detach() {
        S.generation++;
        var bus = g.FPAudioBus;
        if (bus && typeof bus.unregisterSlot === "function") {
            try { bus.unregisterSlot(SLOT_ID); } catch (e) { /* ignore */ }
        }
        teardownNodes();
        S.attached = false;
        S.manualWired = false;
        S.ctx = null;
        S.detail = null;
        S.mode = "none";
        log("info", "detached");
    }

    // =====================================================================
    // 应用状态（rAF 合并）
    // =====================================================================
    function applyNow() {
        var st = C.getState();
        var sig = stateSignature(st);
        var changed = sig !== S.lastAppliedSig;
        S.lastAppliedSig = sig;
        var needRebuild = changed;
        ensureBusNodes(S.ctx);

        if (S.mode === "worklet" && S.workletNode) {
            // The host and meters own the outgoing edges from outBus.
            // Only a bypass transition changes the internal Worklet routing.
            var tail = st.bypass ? S.inBus : S.workletNode;
            if (S.internalTail !== tail) rebuildChain();
            else if (!st.bypass) pushWorkletState(st);
            if (st.bypass) S.workletNode.port.postMessage({ type: "bypass", bypass: true });
            return;
        }

        if (needRebuild || !S.filters.length) {
            rebuildChain();
        }
        if (S.outBus) {
            S.outBus.gain.value = Math.pow(10, effectiveOutputGain(st) / 20);
        }
    }

    function apply() {
        if (S.applyQueued) return;
        S.applyQueued = true;
        var raf = (typeof g.requestAnimationFrame === "function")
            ? g.requestAnimationFrame
            : function (fn) { return setTimeout(fn, 16); };
        raf(function () {
            S.applyQueued = false;
            try {
                applyNow();
            } catch (e) {
                S.lastError = e && e.message ? e.message : String(e);
                log("error", "apply failed: " + S.lastError);
            }
        });
    }

    function setEngine(mode) {
        var st = C.getState();
        st.engine = (mode === "worklet" || mode === "native") ? mode : "auto";
        C.markDirty();
        if (st.engine === "native") {
            S.mode = "native";
            S.degraded = false;   // 用户主动选择，不算降级
            rebuildChain();
            emit("engine", { mode: S.mode });
        } else if (S.ctx) {
            if (S.workletReady && S.workletNode) {
                // 之前已经加载成功过 worklet：直接切回，不必重新 addModule
                S.mode = "worklet";
                S.degraded = false;
                rebuildChain();
                emit("engine", { mode: S.mode });
            } else {
                loadWorklet(S.ctx, S.generation);
                if (!S.workletReady) {
                    S.mode = "native";
                    rebuildChain();
                }
            }
        }
    }

    function status() {
        var st = C.getState();
        return {
            version: VERSION,
            mode: S.mode,
            degraded: S.degraded,
            workletReady: S.workletReady,
            attached: S.attached,
            manualWired: S.manualWired,
            filters: S.filters.length,
            contextState: S.ctx ? S.ctx.state : "none",
            sampleRate: S.ctx ? S.ctx.sampleRate : 0,
            lastError: S.lastError,
            bypass: !!st.bypass,
            outputGain: st.outputGain,
            effectiveGain: effectiveOutputGain(st),
            meter: S.meter
        };
    }

    // =====================================================================
    // 自动接入（不依赖 UI 打开）：bus 事件 + 0.1.x DOM 事件 + 轮询兜底
    // =====================================================================
    var autoHooked = false;

    function resolveFP3Detail() {
        var A = g.FP3Audio;
        if (A && A.state && A.state.source && typeof A.detail === "function") {
            try { return A.detail(); } catch (e) { return null; }
        }
        return null;
    }

    function tryAttach(detail) {
        if (!detail || !detail.audioContext) return false;
        if (S.attached && S.detail && S.detail.audioContext === detail.audioContext
            && S.detail.source === detail.source) {
            return true;    // 同一张图，无需重复 attach
        }
        return attach(detail);
    }

    function autoHook() {
        if (autoHooked) return;
        autoHooked = true;

        var bus = g.FPAudioBus;
        if (bus && bus.on && bus.EVENTS) {
            bus.on(bus.EVENTS.GRAPH_ATTACHED, function (payload) {
                if (payload && payload.audioContext) { tryAttach(payload); return; }
                var d = resolveFP3Detail();
                if (d) tryAttach(d);
            });
            bus.on(bus.EVENTS.HOST_CHANGED, function () {
                var d = resolveFP3Detail();
                if (d) tryAttach(d);
            });
            bus.on(bus.EVENTS.GRAPH_DETACHED, function () {
                // 音源断开：保留节点，等下次 graphAttached 重新接线
                S.attached = false;
            });
        }

        // 0.1.x 兼容：mainPlugin 上的 audioSourceUpdated
        var retries = 0;
        var timer = setInterval(function () {
            retries++;
            var p = null;
            try {
                p = g.__FP3_MAIN_PLUGIN__;
                if (!p) {
                    var lp = g.loadedPlugins || (g.betterncm && g.betterncm.loadedPlugins);
                    if (lp) {
                        var q = lp.FrontendPlay3 || lp.frontendplay3;
                        if (q) p = q.mainPlugin || q;
                    }
                }
            } catch (e) { p = null; }
            if (p && typeof p.addEventListener === "function") {
                clearInterval(timer);
                try {
                    p.addEventListener("audioSourceUpdated", function (ev) {
                        if (ev && ev.detail) tryAttach(ev.detail);
                    });
                } catch (e) { /* ignore */ }
                var d0 = resolveFP3Detail();
                if (d0) tryAttach(d0);
                return;
            }
            if (retries > 40) clearInterval(timer);
        }, 500);

        // 立即尝试一次（FP3 可能已经先加载完毕）
        var d = resolveFP3Detail();
        if (d) tryAttach(d);
    }

    g.FP3PeqDsp = {
        version: VERSION,
        SLOT_ID: SLOT_ID,
        SLOT_PRIORITY: SLOT_PRIORITY,
        state: S,
        on: on,
        off: off,
        wire: wire,
        unwire: unwire,
        attach: attach,
        detach: detach,
        apply: apply,
        applyNow: applyNow,
        rebuildChain: rebuildChain,
        setEngine: setEngine,
        status: status,
        autoHook: autoHook,
        resolveFP3Detail: resolveFP3Detail,
        effectiveOutputGain: effectiveOutputGain
    };
})(typeof window !== "undefined" ? window : globalThis);
