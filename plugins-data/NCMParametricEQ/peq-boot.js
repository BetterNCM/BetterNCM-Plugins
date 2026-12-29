/**
 * peq-boot.js — NCMParametricEQ 启动入口（manifest 最后一个注入文件）
 *
 * 关键点：
 *   - **不碰 channel 命令桥**（那是 FrontendPlay3 的职责，旧版 PEQ 也遵守这一点）。
 *   - 面板未打开也要工作：autoHook() 负责在任意时刻接入 FP3 的音频图。
 *   - 面板打开才创建画布与 rAF 循环，关闭即停（0.1.x 会一直跑）。
 *
 * License: GPL-3.0-or-later
 */
(function (g) {
    "use strict";

    var D = g.FP3PeqDspCore;
    var C = g.FP3PeqCore;
    var X = g.FP3PeqDsp;
    var U = g.FP3PeqUI;
    var P = g.FP3PeqPreset || null;   // 预设标准（AutoEQ 兼容），缺失时降级

    if (!D || !C || !X || !U) {
        try { console.error("[PEQ] boot aborted: missing module", { core: !!D, state: !!C, dsp: !!X, ui: !!U }); } catch (e) { /* ignore */ }
        return;
    }

    var configEl = null;
    var saveTimer = 0, previousApi, publicApi;

    function startAutoSave() {
        if (saveTimer) return;
        saveTimer = setInterval(function () { C.save(false); }, 2500);
    }

    function boot() {
        var info = { source: "unknown", migrated: false };
        try {
            info = C.load();
        } catch (e) {
            try { console.error("[PEQ] state load failed", e); } catch (e2) { /* ignore */ }
        }

        try {
            X.autoHook();
        } catch (e) {
            try { console.error("[PEQ] autoHook failed", e); } catch (e2) { /* ignore */ }
        }

        try {
            X.apply();
        } catch (e) { /* ignore */ }

        startAutoSave();

        // 公开 API（供第三方脚本 / 宏使用）
        try {
            if (!publicApi) previousApi = g.PEQ;
            publicApi = g.PEQ = {
                version: C.version,
                core: C,
                dsp: X,
                dspCore: D,
                ui: U,
                state: C.getState,
                status: X.status,
                setEngine: X.setEngine,
                loadPreset: function (name) { var ok = C.loadPreset(name); if (ok) X.apply(); return ok; },
                setBypass: function (on) { var s = C.getState(); s.bypass = !!on; C.markDirty(); X.applyNow(); },
                setBand: function (index, patch) {
                    var st = C.getState();
                    if (!st.bands[index]) return false;
                    for (var k in patch) {
                        if (Object.prototype.hasOwnProperty.call(patch, k)) st.bands[index][k] = patch[k];
                    }
                    st.bands[index] = D.normalizeBand(st.bands[index], st.bands[index].id);
                    C.markDirty();
                    X.apply();
                    return true;
                },
                curve: function (freqs) {
                    var st = C.getState();
                    return D.magnitudeDb(st.bands, X.state.ctx ? X.state.ctx.sampleRate : 48000, freqs);
                },
                // ---- 预设标准 API（3.1.0 起）----
                presetFormat: P ? P.SCHEMA : null,
                listPresets: C.listPresets,
                getPreset: C.getPreset,
                applyPreset: function (name) { var ok = C.applyPreset(name); if (ok) X.apply(); return ok; },
                savePreset: function (name, opts) { return C.savePreset(name, null, opts); },
                renamePreset: C.renamePreset,
                deletePreset: C.deletePreset,
                importPreset: function (text, opts) {
                    var r = C.importPreset(text, opts || {});
                    if (r && r.ok) X.apply();
                    return r;
                },
                exportPresetText: C.exportPresetText,
                exportPresetJson: C.exportPresetJson,
                exportAllText: C.exportAllText,
                /** 直接吃 AutoEQ / EqualizerAPO / JSON / 旧版数组，返回 canonical 预设（不落盘） */
                parsePreset: function (text) {
                    if (P && P.fromAnything) return P.fromAnything(text);
                    return { ok: false, error: "peq-preset.js 未加载" };
                }
            };
        } catch (e) { /* ignore */ }

        try {
            if (g.FP3Core && g.FP3Core.log) {
                g.FP3Core.log("info", "[peq] loaded, state=" + info.source + (info.migrated ? " (migrated from 0.1.x)" : ""));
            }
        } catch (e) { /* ignore */ }
    }

    function teardown() {
        if (publicApi && g.PEQ === publicApi) {
            if (previousApi === undefined) delete g.PEQ;
            else g.PEQ = previousApi;
        }
        publicApi = null;
        if (saveTimer) { clearInterval(saveTimer); saveTimer = 0; }
        try { C.save(true); } catch (e) { /* ignore */ }
        try { U.destroy(); } catch (e) { /* ignore */ }
        try { X.detach(); } catch (e) { /* ignore */ }
    }

    try {
        plugin.onLoad(function () { boot(); });
    } catch (e) {
        try { console.error("[PEQ] plugin.onLoad unavailable", e); } catch (e2) { /* ignore */ }
    }

    try {
        plugin.onConfig(function () {
            if (!configEl) configEl = document.createElement("div");
            try {
                U.mount(configEl);
            } catch (e) {
                configEl.textContent = "面板渲染失败：" + (e && e.message ? e.message : String(e));
            }
            return configEl;
        });
    } catch (e) {
        try { console.warn("[PEQ] plugin.onConfig unavailable", e); } catch (e2) { /* ignore */ }
    }

    try {
        if (typeof plugin.onUnload === "function") plugin.onUnload(function () { teardown(); });
    } catch (e) { /* ignore */ }

    // 热重载兜底
    try {
        if (typeof plugin.onLoad !== "function" && g.channel) boot();
    } catch (e) { /* ignore */ }
})(typeof window !== "undefined" ? window : globalThis);
