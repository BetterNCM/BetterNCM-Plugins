/**
 * fp-audio-bus.js — FrontendPlay 音频总线协议 (v2)
 *
 * 作用：
 *   1. 让「拥有 Web Audio 图的一方」(host, 通常是 FrontendPlay3) 与
 *      「消费/插入 DSP 的一方」(slot, 通常是 NCMParametricEQ 或第三方插件)
 *      解耦。host 不再硬编码 eqBus → analyser 的直连，而是一条可插拔的
 *      rack：head(eqBus) → [slots by priority] → analyser → destination。
 *   2. 提供一个跨插件事件总线（兼容旧的 mainPlugin EventTarget 用法）。
 *
 * 设计约束：
 *   - 纯 ES5，无依赖，可被多次注入（两个插件各带一份副本）。
 *   - 幂等：已存在同版本或更新版本时直接复用，不覆盖注册表。
 *   - 不碰 channel 命令桥（那永远是 FrontendPlay3 的职责）。
 *
 * License: GPL-3.0-or-later
 */
(function (g) {
    "use strict";

    var VERSION = "2.0.1";

    var EVENTS = {
        HOST_CHANGED: "fpbus:hostChanged",
        SLOTS_CHANGED: "fpbus:slotsChanged",
        TRACK: "fpbus:track",
        SEEKED: "fpbus:seeked",
        PLAY_STATE: "fpbus:playState",
        GRAPH_ATTACHED: "fpbus:graphAttached",
        GRAPH_DETACHED: "fpbus:graphDetached",
        ERROR: "fpbus:error",
        REWIRE_REQUEST: "fpbus:rewireRequest"
    };

    function vcmp(a, b) {
        var pa = String(a).split(".");
        var pb = String(b).split(".");
        for (var i = 0; i < Math.max(pa.length, pb.length); i++) {
            var x = parseInt(pa[i] || "0", 10) || 0;
            var y = parseInt(pb[i] || "0", 10) || 0;
            if (x !== y) return x > y ? 1 : -1;
        }
        return 0;
    }

    var prev = g.FPAudioBus;
    if (prev && typeof prev.version === "string" && vcmp(prev.version, "2.0.0") >= 0 && typeof prev.registerSlot === "function") {
        // 旧插件可能持有 v2 的引用与注销函数，不能把同一页面拆成两条总线。
        return;
    }

    // 接管旧实例时保留其已注册内容（仅当结构可读）
    var inheritedSlots = Object.create(null);
    var inheritedListeners = Object.create(null);
    try {
        if (prev && prev.__isFpBus) {
            var os = prev.getSlots ? prev.getSlots() : [];
            for (var si = 0; si < os.length; si++) inheritedSlots[os[si].id] = os[si];
            if (prev.__listeners) Object.keys(prev.__listeners).forEach(function (key) {
                inheritedListeners[key] = prev.__listeners[key];
            });
        }
    } catch (e) { /* ignore */ }

    var slots = inheritedSlots;
    var registrations = Object.create(null);
    var listeners = inheritedListeners;
    var host = null;
    var stats = { emits: 0, slotErrors: 0, lastError: null, installedAt: Date.now() };

    function nowIso() {
        try { return new Date().toISOString(); } catch (e) { return ""; }
    }

    function safeErr(e) {
        try {
            return String((e && e.stack) || (e && e.message) || e);
        } catch (e2) { return "unknown-error"; }
    }

    function on(evt, fn) {
        if (typeof evt !== "string" || typeof fn !== "function") return function () { };
        var list = listeners[evt] || (listeners[evt] = []);
        list.push(fn);
        return function () { off(evt, fn); };
    }

    function off(evt, fn) {
        var list = listeners[evt];
        if (!list) return;
        for (var i = list.length - 1; i >= 0; i--) {
            if (list[i] === fn) list.splice(i, 1);
        }
    }

    function emit(evt, detail) {
        stats.emits++;
        var list = listeners[evt];
        if (!list || !list.length) return;
        // 复制一份，允许监听器内部反注册
        var snapshot = list.slice();
        for (var i = 0; i < snapshot.length; i++) {
            try {
                snapshot[i](detail, evt);
            } catch (e) {
                stats.lastError = safeErr(e);
                try { console.error("[FPBus] listener error on " + evt, e); } catch (e2) { /* ignore */ }
            }
        }
    }

    /**
     * host 需要实现：
     *   {
     *     id: string, version: string,
     *     getContext(): AudioContext|null,
     *     getElement(): HTMLAudioElement|null,
     *     getHead(): AudioNode|null,          // 传给第一个 slot 的输入节点（eqBus）
     *     getAnalyser(): AnalyserNode|null,
     *     getDestination(): AudioNode|null,
     *     rewire(): void,                     // 请求 host 重建 rack
     *     isEnabled(): boolean
     *   }
     */
    function setHost(h) {
        if (h && (typeof h.getHead !== "function" || typeof h.rewire !== "function")) {
            stats.lastError = "invalid host: missing getHead/rewire";
            emit(EVENTS.ERROR, { where: "setHost", error: stats.lastError });
            return false;
        }
        host = h || null;
        emit(EVENTS.HOST_CHANGED, host);
        // host 上线后重放已注册的 slot，让先加载的插件也能插入
        if (host) {
            try { host.rewire(); } catch (e) {
                stats.lastError = safeErr(e);
                emit(EVENTS.ERROR, { where: "host.rewire", error: stats.lastError });
            }
        }
        return true;
    }

    function getHost() { return host; }

    function clearHost(expected) {
        if (expected && host !== expected) return;
        host = null;
        emit(EVENTS.HOST_CHANGED, null);
    }

    /**
     * slot 需要实现：
     *   {
     *     id: string,                  // 唯一 id，例如 "peq"
     *     priority: number,            // 小者靠前（更靠近音源）
     *     wire(inputNode, ctx): AudioNode|null,   // 返回链尾节点
     *     unwire?(): void
     *   }
     */
    function registerSlot(slot) {
        if (!slot || typeof slot.id !== "string" || !slot.id.trim() || typeof slot.wire !== "function") {
            emit(EVENTS.ERROR, { where: "registerSlot", error: "invalid slot" });
            return function () { };
        }
        var id = slot.id, previous = slots[id], ticket = {};
        registrations[id] = ticket;
        slots[id] = slot;
        if (previous && previous !== slot && typeof previous.unwire === "function") {
            try { previous.unwire(); } catch (e) { stats.lastError = safeErr(e); }
        }
        emit(EVENTS.SLOTS_CHANGED, getSlots());
        if (host) { try { host.rewire(); } catch (e) { stats.lastError = safeErr(e); } }
        return function () { if (registrations[id] === ticket) unregisterSlot(id); };
    }

    function unregisterSlot(id) {
        if (!slots[id]) return;
        var s = slots[id];
        delete registrations[id];
        delete slots[id];
        try { if (typeof s.unwire === "function") s.unwire(); } catch (e) { /* ignore */ }
        emit(EVENTS.SLOTS_CHANGED, getSlots());
        if (host) { try { host.rewire(); } catch (e) { stats.lastError = safeErr(e); } }
    }

    function priority(s) { return typeof s.priority === "number" && isFinite(s.priority) ? s.priority : 100; }

    function getSlots() {
        var out = [];
        for (var k in slots) {
            if (Object.prototype.hasOwnProperty.call(slots, k)) out.push(slots[k]);
        }
        out.sort(function (a, b) {
            return priority(a) - priority(b);
        });
        return out;
    }

    function hasSlot(id) { return !!slots[id]; }

    function rewire() {
        if (!host) return false;
        try { host.rewire(); return true; } catch (e) {
            stats.lastError = safeErr(e);
            emit(EVENTS.ERROR, { where: "rewire", error: stats.lastError });
            return false;
        }
    }

    function status() {
        return {
            version: VERSION,
            hasHost: !!host,
            hostId: host ? host.id : null,
            slots: getSlots().map(function (s) {
                return { id: s.id, priority: priority(s), version: s.version || null };
            }),
            listenerCounts: (function () {
                var o = {};
                for (var k in listeners) {
                    if (Object.prototype.hasOwnProperty.call(listeners, k)) o[k] = listeners[k].length;
                }
                return o;
            })(),
            stats: {
                emits: stats.emits,
                slotErrors: stats.slotErrors,
                lastError: stats.lastError,
                installedAt: nowIso()
            }
        };
    }

    var api = {
        __isFpBus: true,
        version: VERSION,
        EVENTS: EVENTS,
        on: on,
        off: off,
        emit: emit,
        setHost: setHost,
        getHost: getHost,
        clearHost: clearHost,
        registerSlot: registerSlot,
        unregisterSlot: unregisterSlot,
        getSlots: getSlots,
        hasSlot: hasSlot,
        rewire: rewire,
        status: status,
        __listeners: listeners
    };

    g.FPAudioBus = api;

    try {
        if (!g.__FPBUS_INSTALL_LOG__) g.__FPBUS_INSTALL_LOG__ = [];
        g.__FPBUS_INSTALL_LOG__.push({ version: VERSION, time: nowIso(), replaced: prev ? (prev.version || "?") : null });
    } catch (e) { /* ignore */ }
})(typeof window !== "undefined" ? window : globalThis);
