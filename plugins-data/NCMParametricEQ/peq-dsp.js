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

    var VERSION = "1.1.0";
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
        recoveries: 0,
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

    var marginKey = "", marginDb = 0;
    function effectiveOutputGain(st) {
        if (st.bypass) return 0;
        var gain = st.outputGain || 0;
        if (st.autoGain) {
            var fs = S.ctx ? S.ctx.sampleRate : 48000;
            var key = fs + "|" + stateSignature(st);
            if (marginKey !== key) {
                marginDb = D.autoHeadroomDb(st.bands, fs, { targetDb: -1 });
                marginKey = key;
            }
            // Respect an imported preamp that already provides enough headroom.
            gain = Math.min(gain, marginDb);
        }
        return D.clamp(gain, -24, 24);
    }

    // =====================================================================
    // 总线插槽契约
    // =====================================================================
    function wire(inputNode, ctx) {
        if (ctx && S.ctx && S.ctx !== ctx) teardownNodes();
        S.ctx = ctx || S.ctx;
        ensureBusNodes(S.ctx);
        inputNode.connect(S.inBus);
        S.attached = true;
        // 内部接线由 rebuildChain() 维护；slot 只需返回链尾
        rebuildChain();
        return S.outBus;
    }

    function unwire() {
        stopCheck();
        S.meterTapEpoch = (S.meterTapEpoch || 0) + 1;
        clearNative();
        clearRoute();
        S.lastAppliedSig = "";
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
    // Native chains own only the edge leaving inBus and their own nodes.
    // Biquad parameters can change in place. An IIR's coefficients are fixed.
    var chain = null, transition = null;
    var targets = new WeakMap();
    function ramp(param, target, immediate) {
        if (targets.get(param) === target) return;
        targets.set(param, target);
        if (immediate || !param.setTargetAtTime) { param.value = target; return; }
        var t = S.ctx.currentTime;
        if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(t);
        else param.cancelScheduledValues(t);
        param.setTargetAtTime(target, t, 0.006);
    }

    function disconnectBranch(c) {
        if (!c) return;
        try { c.input.disconnect(c.entry); } catch (e) { /* already detached */ }
        c.nodes.forEach(function (n) { try { n.disconnect(); } catch (e) { /* ignore */ } });
    }

    function stopTransition() {
        if (!transition) return;
        clearTimeout(transition.timer);
        disconnectBranch(transition.old);
        transition = null;
    }

    function unity(c) {
        var gain = c.mix.gain;
        try { gain.cancelScheduledValues(0); } catch (e) { /* legacy AudioParam */ }
        gain.value = 1;
    }

    // Only the current transition may retire a branch. A busy renderer or
    // suspended context can advance wall time without rendering a single frame.
    function settle(fade) {
        if (transition !== fade || chain !== fade.next) return;
        var ctx = S.ctx, left = fade.end - ctx.currentTime;
        if (left > 0 && ctx.state === "running" && fade.retries++ < 8) {
            fade.timer = setTimeout(function () { settle(fade); }, Math.max(16, left * 1000));
            return;
        }
        unity(fade.next);
        stopTransition();
    }

    function handoff(prev, next, ctx) {
        var gain = next.mix.gain;
        if (!prev) return;
        if (transition) {
            unity(prev);
            stopTransition();
        }
        if (ctx.state !== "running" || !gain.linearRampToValueAtTime) {
            disconnectBranch(prev);
            return;
        }
        var t = ctx.currentTime, end = t + 0.012;
        try {
            // The new output defaults to unity even without automation.
            gain.setValueAtTime(0, t);
            gain.linearRampToValueAtTime(1, end);
            prev.mix.gain.setValueAtTime(1, t);
            prev.mix.gain.linearRampToValueAtTime(0, end);
            var fade = transition = { old: prev, next: next, end: end, retries: 0 };
            fade.timer = setTimeout(function () { settle(fade); }, 24);
        } catch (e) {
            unity(next);
            disconnectBranch(prev);
            transition = null;
        }
    }

    function clearNative() {
        stopTransition();
        disconnectBranch(chain);
        chain = null;
        S.filters = [];
        S.limiterNode = null;
        S.shelfApprox = false;
    }

    function nativePlan(st, ctx) {
        var segments = [], keys = [];
        st.bands.forEach(function (band) {
            if (!band.enabled) return;
            D.expandBand(band).forEach(function (s) {
                s.shelf = s.kind === "lowshelf" || s.kind === "highshelf";
                s.custom = s.shelf && Math.abs(s.q - Math.SQRT1_2) > 0.000001;
                s.iir = s.custom && typeof ctx.createIIRFilter === "function";
                keys.push(s.iir ? [s.kind, s.freq, s.gainDb, s.q].join("/") : s.kind);
                segments.push(s);
            });
        });
        var limited = !!(st.limiter && st.limiter.enabled);
        return { segments: segments, limited: limited, key: keys.join("|") + ":" + limited };
    }

    function tune(c, plan, st, initial) {
        var fs = S.ctx.sampleRate || 48000;
        plan.segments.forEach(function (s, i) {
            var n = c.filters[i];
            if (c.fixed[i]) return;
            // Web Audio specifies dB for pass filters, linear Q for peaks/notches.
            var pass = s.kind === "lowpass" || s.kind === "highpass";
            ramp(n.frequency, D.clamp(s.freq, 20, fs * 0.49), initial);
            if (!s.shelf) ramp(n.Q, pass ? D.linToDb(s.q) : s.q, initial);
            if (s.shelf || s.kind === "peaking") ramp(n.gain, s.gainDb, initial);
        });
        ramp(c.pre.gain, D.dbToLin(effectiveOutputGain(st)), initial);
        if (c.comp) {
            var lim = D.normalizeLimiter(st.limiter);
            ramp(c.comp.threshold, lim.ceilingDb, initial);
            ramp(c.comp.release, lim.releaseMs / 1000, initial);
        }
    }

    function buildNative(st, plan, recover) {
        var ctx = S.ctx, prev = chain, oldTail = S.internalTail;
        var c = { input: S.inBus, key: plan.key, nodes: [], filters: [], fixed: [], approx: false };
        var last = null;
        function append(n) {
            c.nodes.push(n);
            if (last) last.connect(n);
            else c.entry = n;
            last = n;
        }
        try {
            plan.segments.forEach(function (s, i) {
                var n;
                if (s.iir) {
                    var a = D.coeffs({ type: s.kind, freq: s.freq, q: s.q, gain: s.gainDb }, ctx.sampleRate);
                    try {
                        n = ctx.createIIRFilter([a.b0, a.b1, a.b2], [1, a.a1, a.a2]);
                        c.fixed[i] = true;
                    } catch (e) { log("warn", "IIR unavailable, using shelf approximation"); }
                }
                if (!n) {
                    n = ctx.createBiquadFilter();
                    n.type = s.kind;
                    if (s.custom) c.approx = true;
                }
                c.filters.push(n);
                append(n);
            });
            c.pre = ctx.createGain();
            append(c.pre);
            if (plan.limited) {
                try { c.comp = ctx.createDynamicsCompressor(); } catch (e) { c.comp = null; }
                if (c.comp) {
                    c.comp.knee.value = 0;
                    c.comp.ratio.value = 20;
                    c.comp.attack.value = 0.003;
                    c.filters.push(c.comp);
                    append(c.comp);
                }
            }
            c.mix = ctx.createGain();
            append(c.mix);
            tune(c, plan, st, true);
            c.mix.gain.value = 1;
            c.input.connect(c.entry);
            c.mix.connect(S.outBus);
        } catch (err) {
            disconnectBranch(c);
            throw err;
        }
        // Do not tear down a working route until both new edges exist.
        if (!prev) disconnectRoute(oldTail);
        chain = c;
        if (recover) { stopTransition(); disconnectBranch(prev); }
        else handoff(prev, c, ctx);
        S.internalTail = c.mix;
        S.filters = c.filters;
        S.limiterNode = c.comp || null;
        S.shelfApprox = c.approx;
    }

    // Listen briefly after edits. These analysers have no outgoing edges.
    // A paused source, a quiet passage or a deliberately deep cut is not a fault.
    var check = null;
    function stopCheck() {
        if (!check) return;
        clearTimeout(check.timer);
        check.taps.forEach(function (pair) {
            try { pair[0].disconnect(pair[1]); } catch (e) { /* detached */ }
        });
        check = null;
    }

    function checkOutput() {
        stopCheck();
        var ctx = S.ctx, tail = S.internalTail;
        if (!ctx || !tail || tail === S.inBus || ctx.state !== "running" || !ctx.createAnalyser) return;
        var task = check = { taps: [], zeros: 0, tries: 0, at: ctx.currentTime };
        function read(bus) {
            var tap = ctx.createAnalyser();
            tap.fftSize = 1024;
            bus.connect(tap);
            task.taps.push([bus, tap]);
            return tap;
        }
        function peak(tap) {
            tap.getFloatTimeDomainData(task.buffer);
            var p = 0;
            for (var i = 0; i < task.buffer.length; i++) p = Math.max(p, Math.abs(task.buffer[i]));
            return p;
        }
        function probe() {
            if (task !== check) return;
            if (ctx !== S.ctx || tail !== S.internalTail || ctx.state !== "running") return stopCheck();
            try {
                if (!task.buffer) {
                    task.buffer = new Float32Array(1024);
                    task.input = read(S.inBus);
                    task.output = read(S.outBus);
                } else if (ctx.currentTime > task.at + 0.03) {
                    task.at = ctx.currentTime;
                    var active = peak(task.input) > 0.0001;
                    var silent = peak(task.output) === 0;
                    if (active && !silent) return stopCheck();
                    task.zeros = active && silent ? task.zeros + 1 : 0;
                    if (task.zeros === 3) {
                        stopCheck();
                        var st = C.getState();
                        if (st.bypass || stateSignature(st) !== S.lastAppliedSig) return;
                        // One attempt per edit, retaining the user's filters and level.
                        buildNative(st, nativePlan(st, ctx), true);
                        if (tail === S.workletNode) {
                            S.mode = "native";
                            S.degraded = true;
                            S.workletReady = false;
                            unavailable.add(ctx);
                            emit("engine", { mode: S.mode, degraded: true });
                        }
                        S.recoveries++;
                        return;
                    }
                }
            } catch (e) {
                log("warn", "output check: " + e.message);
                return stopCheck();
            }
            if (++task.tries > 10) return stopCheck();
            task.timer = setTimeout(probe, 80);
        }
        task.timer = setTimeout(probe, 65);
    }

    function rebuildChain() {
        if (!S.ctx) return;
        ensureBusNodes(S.ctx);
        var st = C.getState(), useWorklet = S.mode === "worklet" && S.workletNode;
        S.outBus.gain.value = 1;
        if (st.bypass || useWorklet) {
            var next = st.bypass ? S.inBus : S.workletNode;
            if (next !== S.internalTail) {
                if (!st.bypass) S.inBus.connect(next);
                next.connect(S.outBus);
                clearNative();
                disconnectRoute(S.internalTail);
                S.internalTail = next;
            }
            if (useWorklet) pushWorkletState(st);
        } else {
            var plan = nativePlan(st, S.ctx);
            if (chain && chain.key === plan.key) tune(chain, plan, st, false);
            else {
                try { buildNative(st, plan); }
                catch (e) {
                    if (!S.internalTail) { S.inBus.connect(S.outBus); S.internalTail = S.inBus; }
                    S.lastError = "native: " + e.message;
                    log("error", S.lastError);
                    return;
                }
            }
        }
        if (/^native: /.test(S.lastError)) S.lastError = "";
        S.lastAppliedSig = stateSignature(st);
        checkOutput();
    }

    function disconnectRoute(tail) {
        if (!tail || (tail !== S.inBus && tail !== S.workletNode)) return;
        if (tail !== S.inBus) {
            try { S.inBus.disconnect(tail); } catch (e) { /* already detached */ }
        }
        try { tail.disconnect(S.outBus); } catch (e) { /* already detached */ }
    }

    function clearRoute() {
        disconnectRoute(S.internalTail);
        S.internalTail = null;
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
    // registerProcessor is scoped to the context. Keep a successful registration
    // even when the user switches engines before addModule finishes.
    var modules = new WeakMap(), unavailable = new WeakSet();
    function registerProcessorModule(ctx) {
        if (modules.has(ctx)) return modules.get(ctx);
        var url = g.FP3PeqWorklet.buildBlobUrl();
        if (!url) return Promise.reject(new Error("Blob URL unavailable"));
        S.workletUrl = url;
        function release() {
            try { g.URL.revokeObjectURL(url); } catch (e) { /* ignore */ }
            if (S.workletUrl === url) S.workletUrl = null;
        }
        var p;
        try { p = ctx.audioWorklet.addModule(url); }
        catch (err) { p = Promise.reject(err); }
        if (!p || typeof p.then !== "function") p = Promise.reject(new Error("addModule unsupported"));
        p = p.then(release, function (err) {
            release();
            modules.delete(ctx);
            throw err;
        });
        modules.set(ctx, p);
        return p;
    }

    function loadWorklet(ctx, gen) {
        if (S.workletReady) { S.mode = "worklet"; S.degraded = false; rebuildChain(); return; }
        if (S.workletLoading) return;
        if (unavailable.has(ctx)) { S.mode = "native"; S.degraded = true; return; }
        if (!g.FP3PeqWorklet || !ctx || !ctx.audioWorklet || typeof ctx.audioWorklet.addModule !== "function") {
            log("warn", "AudioWorklet unsupported, using native engine");
            if (ctx) unavailable.add(ctx);
            S.mode = "native";
            S.degraded = true;
            return;
        }
        S.workletLoading = true;
        var p = registerProcessorModule(ctx);
        function current() {
            if (S.generation !== gen || ctx !== S.ctx) return false;
            S.workletLoading = false;
            return C.getState().engine !== "native";
        }
        p.then(function () {
            if (!current()) return;
            try {
                var node = new AudioWorkletNode(ctx, g.FP3PeqWorklet.PROCESSOR_NAME, {
                    numberOfInputs: 1,
                    numberOfOutputs: 1,
                    outputChannelCount: [2],
                    channelCount: 2,
                    channelCountMode: "explicit",
                    channelInterpretation: "speakers"
                });
                node.onprocessorerror = function () {
                    if (node !== S.workletNode || ctx !== S.ctx) return;
                    S.workletReady = false;
                    unavailable.add(ctx);
                    if (S.mode === "worklet") {
                        S.mode = "native";
                        S.degraded = true;
                        S.lastError = "AudioWorklet processorerror";
                        rebuildChain();
                        emit("engine", { mode: S.mode, degraded: true });
                    }
                    S.workletNode = null;
                };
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
                S.lastError = "";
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
                unavailable.add(ctx);
                log("error", "AudioWorkletNode create failed: " + (e && e.message));
                rebuildChain();
                emit("engine", { mode: S.mode, degraded: true });
            }
        }, function (err) {
            if (!current()) return;
            S.workletReady = false;
            S.mode = "native";
            S.degraded = true;
            unavailable.add(ctx);
            S.lastError = "addModule: " + (err && err.message ? err.message : String(err));
            log("error", "audioWorklet.addModule failed: " + S.lastError);
            rebuildChain();
            emit("engine", { mode: S.mode, degraded: true });
        });
    }

    // =====================================================================
    // 挂载 / 卸载
    // =====================================================================
    var slotBus = null;
    function attach(detail) {
        if (!detail || !detail.audioContext) {
            log("warn", "attach ignored: no audioContext in detail");
            return false;
        }
        var ctx = detail.audioContext;
        var gen = S.generation;
        S.detail = detail;
        S.attached = true;

        var st = C.getState();
        var want = st.engine || "auto";
        var modeBefore = S.mode;

        if (ctx !== S.ctx || !S.inBus) {
            // 新 context：所有节点作废
            teardownNodes();
            gen = ++S.generation;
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
            if (slotBus !== bus) {
                bus.registerSlot({ id: SLOT_ID, priority: SLOT_PRIORITY, version: VERSION, wire: wire, unwire: unwire });
                slotBus = bus;
            }
            S.manualWired = false;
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
        try { if (src) src.disconnect(analyser || destination); } catch (e) { /* ignore */ }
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
        stopCheck();
        clearNative();
        S.workletReady = S.workletLoading = false;
        S.internalTail = null;
        S.lastAppliedSig = "";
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
        unhook();
        if (S.manualWired && S.detail && S.ctx) {
            var src = S.detail.eqBus || S.detail.source;
            try { src.disconnect(S.inBus); } catch (e) { /* ignore */ }
            try { src.connect(S.detail.analyser || S.detail.destination || S.ctx.destination); } catch (e) { /* ignore */ }
        }
        var bus = slotBus;
        slotBus = null;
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
        if (!S.ctx) return;
        if (stateSignature(st) !== S.lastAppliedSig) rebuildChain();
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
            S.lastError = "";
            S.degraded = false;   // 用户主动选择，不算降级
            rebuildChain();
            emit("engine", { mode: S.mode });
        } else if (S.ctx) {
            unavailable.delete(S.ctx); // explicit selection permits retry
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
            iirCount: chain ? chain.fixed.filter(Boolean).length : 0,
            approximateShelf: !!S.shelfApprox,
            limiterAvailable: !!S.limiterNode || S.mode === "worklet",
            contextState: S.ctx ? S.ctx.state : "none",
            sampleRate: S.ctx ? S.ctx.sampleRate : 0,
            lastError: S.lastError,
            recoveries: S.recoveries,
            bypass: !!st.bypass,
            outputGain: st.outputGain,
            effectiveGain: effectiveOutputGain(st),
            meter: S.meter
        };
    }

    // =====================================================================
    // 自动接入（不依赖 UI 打开）：bus 事件 + 0.1.x DOM 事件 + 轮询兜底
    // =====================================================================
    var autoHooked = false, cleanup = [];
    function unhook() {
        autoHooked = false;
        cleanup.splice(0).forEach(function (stop) {
            try { stop(); } catch (e) { /* ignore */ }
        });
    }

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
            var listen = function (evt, cb) {
                var off = bus.on(evt, cb);
                cleanup.push(typeof off === "function" ? off : function () { if (bus.off) bus.off(evt, cb); });
            };
            listen(bus.EVENTS.GRAPH_ATTACHED, function (payload) {
                if (payload && payload.audioContext) { tryAttach(payload); return; }
                var d = resolveFP3Detail();
                if (d) tryAttach(d);
            });
            listen(bus.EVENTS.HOST_CHANGED, function () {
                var d = resolveFP3Detail();
                if (d) tryAttach(d);
            });
            listen(bus.EVENTS.GRAPH_DETACHED, function () {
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
                    var update = function (ev) {
                        if (autoHooked && ev && ev.detail) tryAttach(ev.detail);
                    };
                    p.addEventListener("audioSourceUpdated", update);
                    cleanup.push(function () { p.removeEventListener("audioSourceUpdated", update); });
                } catch (e) { /* ignore */ }
                var d0 = resolveFP3Detail();
                if (d0) tryAttach(d0);
                return;
            }
            if (retries > 40) clearInterval(timer);
        }, 500);
        cleanup.push(function () { clearInterval(timer); });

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
