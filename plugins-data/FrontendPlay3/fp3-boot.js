/**
 * fp3-boot.js — 启动入口（manifest.injects.Main 的**最后一个**文件）
 *
 * 只有这个文件使用 `plugin.onLoad` / `plugin.onConfig`：
 * BetterNCM 的多文件注入里，`plugin` 全局只在最后一份脚本中可用。
 *
 * 职责：
 *   1. 兼容层：`window.FP3`、mainPlugin facade、`betterncm_native.audio`、`betterncm.isMRBNCM`。
 *   2. 按顺序初始化 bridge（会挂 channel 钩子）。
 *   3. 挂配置面板。
 *   4. 卸载清理（若宿主提供 onUnload）。
 *
 * License: GPL-3.0-or-later
 */
(function (g) {
    "use strict";

    var C = g.FP3Core;
    var B = g.FP3Bridge;
    var A = g.FP3Audio;
    var U = g.FP3UI;

    if (!C || !B || !A || !U) {
        try { console.error("[FP3] boot aborted: missing module", { core: !!C, bridge: !!B, audio: !!A, ui: !!U }); } catch (e) { /* ignore */ }
        return;
    }

    var mainPlugin = null;
    var configEl = null;
    var installed = false;
    var savedFacade = null;

    function announce(type) {
        try {
            if (typeof g.dispatchEvent === "function" && typeof g.CustomEvent === "function") {
                g.dispatchEvent(new g.CustomEvent(type));
            }
        } catch (e) { /* lifecycle notifications must not interrupt the host */ }
    }

    function saveProp(obj, key) {
        var rec = { had: false, value: undefined };
        try {
            rec.had = Object.prototype.hasOwnProperty.call(obj, key);
            rec.value = obj[key];
        } catch (e) { /* ignore */ }
        return rec;
    }

    function restoreProp(obj, key, rec) {
        try {
            if (!obj || !rec) return;
            if (rec.had) obj[key] = rec.value;
            else delete obj[key];
        } catch (e) { /* ignore */ }
    }

    function installFacade(mp) {
        if (!mp || installed) return;
        installed = true;
        mainPlugin = mp;
        savedFacade = {
            mp: mp,
            mpProps: {},
            mainPluginGlobal: saveProp(g, "__FP3_MAIN_PLUGIN__"),
            fp3Global: saveProp(g, "FP3"),
            nativeAudio: { had: false, value: undefined },
            nativeHad: false,
            isMRBNCM: null,
            betterncmHad: false
        };
        var mpKeys = ["fp3", "info", "getFFTData", "audioSource", "audioContext", "audioAnalyser", "eqBus", "eventBus"];
        for (var i = 0; i < mpKeys.length; i++) savedFacade.mpProps[mpKeys[i]] = saveProp(mp, mpKeys[i]);
        try {
            if (g.betterncm_native) {
                savedFacade.nativeHad = true;
                savedFacade.nativeAudio = saveProp(g.betterncm_native, "audio");
            }
        } catch (e) { /* ignore */ }
        try {
            if (g.betterncm) {
                savedFacade.betterncmHad = true;
                savedFacade.isMRBNCM = saveProp(g.betterncm, "isMRBNCM");
            }
        } catch (e) { /* ignore */ }
        try { g.__FP3_MAIN_PLUGIN__ = mp; } catch (e) { /* ignore */ }

        var S = B.state;

        // ---- 0.1.x 兼容面：旧 NCMParametricEQ / 第三方脚本按这些符号找东西 ----
        try {
            mp.fp3 = S;
            mp.info = S.info;
            mp.getFFTData = function () { return A.getFFTData(); };
            mp.audioSource = function () { return A.state.source; };
            mp.audioContext = function () { return A.state.ctx; };
            mp.audioAnalyser = function () { return A.state.analyser; };
            mp.eqBus = function () { return A.state.eqBus; };
            S.eventBus = mp;
        } catch (e) {
            C.log("error", "facade install failed: " + C.safeErr(e));
        }

        // ---- window.FP3：新公开 API ----
        try {
            g.FP3 = savedFacade.published = {
                version: C.version,
                core: C,
                audio: A,
                bridge: B,
                ui: U,
                state: S,
                getFFTData: A.getFFTData,
                getFFTDataInto: A.getFFTDataInto,
                audioContext: function () { return A.state.ctx; },
                audioAnalyser: function () { return A.state.analyser; },
                eqBus: function () { return A.state.eqBus; },
                rewire: A.rewire,
                status: B.status,
                getPlayback: B.getPlayback,
                setEnabled: B.setEnabled,
                log: C.dumpLog
            };
        } catch (e) {
            C.log("error", "window.FP3 install failed: " + C.safeErr(e));
        }

        // ---- 原生侧 shim（旧版行为，某些主题/插件会探测） ----
        try {
            if (typeof betterncm_native !== "undefined") {
                // Retain extra methods supplied by the client or other plugins.
                var previous = savedFacade.nativeAudio.value;
                var base = previous && typeof previous === "object" ? previous : null;
                betterncm_native.audio = savedFacade.audioShim = Object.assign({}, base, {
                    getFFTData: function () { return A.getFFTData(); },
                    acquireFFTData: function () { },
                    releaseFFTData: function () { }
                });
            }
        } catch (e) { /* ignore */ }
        try { (betterncm || {}).isMRBNCM = true; } catch (e) { /* ignore */ }
    }

    function restoreFacade() {
        if (!installed || !savedFacade) return;
        try {
            var mp = savedFacade.mp;
            for (var k in savedFacade.mpProps) {
                if (Object.prototype.hasOwnProperty.call(savedFacade.mpProps, k)) {
                    restoreProp(mp, k, savedFacade.mpProps[k]);
                }
            }
        } catch (e) { /* ignore */ }
        if (g.__FP3_MAIN_PLUGIN__ === savedFacade.mp) restoreProp(g, "__FP3_MAIN_PLUGIN__", savedFacade.mainPluginGlobal);
        if (g.FP3 === savedFacade.published) restoreProp(g, "FP3", savedFacade.fp3Global);
        try {
            if (savedFacade.nativeHad && g.betterncm_native && g.betterncm_native.audio === savedFacade.audioShim) {
                restoreProp(g.betterncm_native, "audio", savedFacade.nativeAudio);
            }
        } catch (e2) { /* ignore */ }
        try {
            if (savedFacade.betterncmHad && g.betterncm) restoreProp(g.betterncm, "isMRBNCM", savedFacade.isMRBNCM);
        } catch (e3) { /* ignore */ }
        installed = false;
        mainPlugin = null;
        savedFacade = null;
    }

    function boot(selfPlugin) {
        var mp = (selfPlugin && selfPlugin.mainPlugin) || selfPlugin;
        installFacade(mp);

        var res;
        try {
            res = B.init();
        } catch (e) {
            C.log("error", "bridge init failed: " + C.safeErr(e));
            C.writeDiag("fp3-error.json", { time: C.iso(), where: "bridge.init", error: C.safeErr(e) }, true);
            res = { hooked: false };
        }

        C.log("info", "booted, channel.call hooked=" + !!(res && res.hooked));
        if (installed) announce("fp3:ready");
        return res;
    }

    function teardown() {
        if (installed) announce("fp3:unload");
        try { U.destroy(); } catch (e) { /* ignore */ }
        try { B.teardown(); } catch (e) { /* ignore */ }
        try { A.unregisterBusHost(); } catch (e) { /* ignore */ }
        try { C.revokeAllUrls(); } catch (e) { /* ignore */ }
        try { restoreFacade(); } catch (e) { /* ignore */ }
        C.log("info", "torn down");
    }

    // =====================================================================
    // 宿主回调
    // =====================================================================
    try {
        plugin.onLoad(function (selfPlugin) {
            boot(selfPlugin);
        });
    } catch (e) {
        try { console.error("[FP3] plugin.onLoad unavailable", e); } catch (e2) { /* ignore */ }
    }

    try {
        plugin.onConfig(function () {
            if (!configEl) configEl = document.createElement("div");
            try {
                U.mount(configEl);
            } catch (e) {
                C.log("error", "config UI failed: " + C.safeErr(e));
                configEl.textContent = "配置面板渲染失败：" + C.safeErr(e);
            }
            return configEl;
        });
    } catch (e) {
        try { console.warn("[FP3] plugin.onConfig unavailable", e); } catch (e2) { /* ignore */ }
    }

    try {
        if (typeof plugin.onUnload === "function") {
            plugin.onUnload(function () { teardown(); });
        }
    } catch (e) { /* ignore */ }

    // 宿主若已加载完而我们错过了 onLoad（热重载场景），兜底自启动
    try {
        if (typeof plugin.onLoad !== "function" && g.channel) boot(plugin);
    } catch (e) { /* ignore */ }
})(typeof window !== "undefined" ? window : globalThis);
