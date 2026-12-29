/**
 * peq-ui.js — NCMParametricEQ 面板（Pro-Q 风格交互 + 预设管理器）
 * 频响画布、频段编辑、预设预览及对话框。
 *
 * 兼容性：
 *   - 不碰 channel 命令桥（NCMParametricEQ 的硬契约），只调 core/dsp。
 *   - 只用 ES5 语法与保守 DOM API（appendChild / setAttribute / textContent），
 *     ResizeObserver、classList 等可选能力一律 typeof 守卫。
 *
 * License: GPL-3.0-or-later
 */
(function (g) {
    "use strict";

    if (g.FP3PeqUI && g.FP3PeqUI.__v3) return;

    var C = g.FP3PeqCore;
    var X = g.FP3PeqDsp;
    var PL = g.FP3PeqPlot;
    var PZ = g.FP3PeqPreset || null;

    var VERSION = "1.1.0";
    // GitHub 仓库地址（作者：FFlollipop）
    var REPO_URL = "https://github.com/FFlollipop/NCMParametricEQ";
    var FEEDBACK_URL = REPO_URL + "/issues";
    var STYLE_ID = "fp3-peq-style";
    var THEME_KEY = "peq.theme";
    var THEME_DARK = "dark";
    var THEME_LIGHT = "light";
    var TYPE_CHOICES = [
        ["peaking", "峰值"],
        ["lowshelf", "低架"],
        ["highshelf", "高架"],
        ["lowpass", "低通"],
        ["highpass", "高通"],
        ["notch", "陷波"],
        ["bandpass", "带通"],
        ["tilt", "倾斜"]
    ];

    // =====================================================================
    // 运行时状态
    // =====================================================================
    var root = null;
    var hostEl = null;
    var canvasEl = null;
    var plot = null;
    var refs = {};
    var running = false;
    var rafId = 0;
    var sizeRetry = 0;
    var resizeObserver = null;
    var statusTimer = 0;
    var saveTimer = 0;
    var flashTimer = 0;
    var flashPrev = "";
    var spectrumBuf = null;
    var spectrumF32 = null;
    var spectrumBins = 0;
    var bandListOpen = false;
    var editorBand = null;
    var previewBand = null, previewTimer = 0, leaveTimer = 0;
    var tapEpoch = -1;
    var meterTick = 0;
    // 专用高分辨率频谱分析仪（3.3.0）：见 spectrumAnalyser()
    var specTap = null;
    var specTapSrc = null;
    var specSink = null;
    // 输出电平表（4.1.0）：见 levelTap()
    var lvlSrc = null;
    var lvlL = null;
    var lvlR = null;
    var lvlSplit = null;
    var lvlSink = null;
    var lvlTaps = null;
    var lvlMono = true;
    var drag = null;
    var editorDragPos = null;
    var editorDrag = null;
    var hover = null;
    var modalLayer = null;
    var modalStack = [];
    var boundKey = null;
    var lastStatusText = "";
    var styleInjected = false;
    var theme = THEME_DARK;

    // =====================================================================
    // 工具
    // =====================================================================
    function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

    function readTheme() {
        var t = THEME_DARK;
        try {
            if (g.localStorage) {
                var v = g.localStorage.getItem(THEME_KEY);
                if (v === THEME_LIGHT || v === THEME_DARK) t = v;
            }
        } catch (e) { /* ignore */ }
        return t;
    }

    function persistTheme(t) {
        try {
            if (g.localStorage) g.localStorage.setItem(THEME_KEY, t);
        } catch (e) { /* ignore */ }
    }

    function applyTheme(t, persist) {
        theme = t === THEME_LIGHT ? THEME_LIGHT : THEME_DARK;
        if (root && root.setAttribute) root.setAttribute("data-theme", theme);
        if (modalLayer && modalLayer.setAttribute) modalLayer.setAttribute("data-theme", theme);
        if (refs && refs.themeBtn) {
            setIcon(refs.themeBtn, theme === THEME_LIGHT ? "dark" : "light", theme === THEME_LIGHT ? "深色" : "浅色");
        }
        if (plot && plot.setTheme) plot.setTheme(theme);
        if (persist) persistTheme(theme);
    }

    /** 单调毫秒（电平表弹道用）；没有 performance 就退回 Date.now */
    function timeNow() {
        if (g.performance && typeof g.performance.now === "function") return g.performance.now();
        return Date.now();
    }

    function el(tag, cls, text) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }

    function btn(label, act, cls) {
        var b = el("button", "peq-btn" + (cls ? " " + cls : ""), label);
        b.setAttribute("data-act", act);
        b.type = "button";
        return b;
    }

    var icons = {
        undo: "M9 5 3 11l6 6M3 11h11a6 6 0 0 1 6 6v2",
        redo: "m15 5 6 6-6 6m6-6H10a6 6 0 0 0-6 6v2",
        trash: "M4 6h16m-12 0V3h8v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
        save: "M4 3h13l4 4v14H3V3h1M8 3v6h8V3M7 21v-8h10v8",
        zoom: "M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6",
        shrink: "M10 4v6H4m16 0h-6V4M4 14h6v6m4 0v-6h6",
        light: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4",
        dark: "M20.7 14.1A9 9 0 0 1 9.9 3.3a9 9 0 1 0 10.8 10.8Z",
        settings: "M4 7h3m5 0h8M4 17h8m5 0h3M12 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0m5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0"
    };
    function setIcon(button, name, label) {
        button.setAttribute("aria-label", label);
        button.setAttribute("title", label);
        if (button.getAttribute("data-icon") === name) return;
        button.setAttribute("data-icon", name);
        clearChildren(button);
        button.textContent = "";
        var ns = "http://www.w3.org/2000/svg";
        var svg = document.createElementNS(ns, "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("fill", "none");
        svg.setAttribute("stroke", "currentColor");
        svg.setAttribute("stroke-width", "1.8");
        svg.setAttribute("stroke-linecap", "round");
        svg.setAttribute("stroke-linejoin", "round");
        svg.setAttribute("aria-hidden", "true");
        var path = document.createElementNS(ns, "path");
        path.setAttribute("d", icons[name]);
        svg.appendChild(path);
        button.appendChild(svg);
    }
    function iconButton(label, act, name) {
        var button = btn("", act, "peq-icon");
        setIcon(button, name || act, label);
        return button;
    }

    function openExternal(url) {
        try {
            if (g.betterncm && g.betterncm.ncm && typeof g.betterncm.ncm.openUrl === "function") {
                g.betterncm.ncm.openUrl(url);
                return;
            }
        } catch (e) { /* ignore */ }
        try { if (g.open) g.open(url, "_blank"); } catch (e2) { /* ignore */ }
    }

    function linkButton(label, url) {
        var b = el("button", "peq-link", label);
        b.type = "button";
        b.title = url;
        b.onclick = function () { openExternal(url); };
        return b;
    }

    /** 清空子节点（兼容没有 firstChild 的极简 DOM 实现） */
    function clearChildren(node) {
        if (!node) return;
        while (node.firstChild) node.removeChild(node.firstChild);
        if (node.children && node.children.length) {
            while (node.children.length) node.removeChild(node.children[0]);
        }
    }

    function state() { return C.getState(); }

    function bands() { return C.getState().bands || []; }

    function selectedBand() {
        var st = state();
        for (var i = 0; i < st.bands.length; i++) {
            if (st.bands[i].id === st.selected) return st.bands[i];
        }
        return null;
    }

    function findBand(id) {
        if (id == null) return null;
        var list = bands();
        for (var i = 0; i < list.length; i++) {
            if (String(list[i].id) === String(id)) return list[i];
        }
        return null;
    }

    function analyser() {
        var A = g.FP3Audio;
        var a = null;
        if (A && A.state && A.state.analyser) a = A.state.analyser;
        if (!a) {
            var bus = g.FPAudioBus;
            if (bus && typeof bus.audioAnalyser === "function") {
                try { a = bus.audioAnalyser(); } catch (e) { a = null; }
            }
        }
        return a;
    }

    // ---------------------------------------------------------------------
    // Match input and output windows (~85–93 ms at common sample rates).
    function analysisSize(ctx) {
        return ctx.sampleRate > 96000 ? 16384 : ctx.sampleRate > 48000 ? 8192 : 4096;
    }

    function spectrumAnalyser() {
        var A = g.FP3Audio;
        var D = g.FP3PeqDsp;
        var ctx = A && A.state ? A.state.ctx : null;
        var src = D && D.state ? (D.state.outBus || D.state.inBus) : null;
        if (!ctx || !src || !ctx.createAnalyser) return analyser();
        if (specTap && specTapSrc === src) return specTap;

        releaseSpectrumTap();

        try {
            specTap = ctx.createAnalyser();
            if (specTap.fftSize !== undefined) specTap.fftSize = analysisSize(ctx);
            specTap.smoothingTimeConstant = 0;
            if (specTap.minDecibels !== undefined) specTap.minDecibels = -120;
            if (specTap.maxDecibels !== undefined) specTap.maxDecibels = 0;
            specTapSrc = src;
            src.connect(specTap);
            if (ctx.createGain) {
                specSink = ctx.createGain();
                specSink.gain.value = 0;
                specTap.connect(specSink);
                specSink.connect(A.state.destination || ctx.destination);
            }
        } catch (e) {
            releaseSpectrumTap();
            return analyser();
        }
        return specTap;
    }

    function releaseSpectrumTap() {
        releaseInput();
        try { if (specTapSrc && specTap) specTapSrc.disconnect(specTap); } catch (e) { /* already detached */ }
        try { if (specSink) specSink.disconnect(); } catch (e) { /* ignore */ }
        try { if (specTap) specTap.disconnect(); } catch (e) { /* ignore */ }
        specSink = null;
        specTap = null;
        specTapSrc = null;
    }

    function scheduleSave() {
        if (saveTimer) return;
        saveTimer = setTimeout(function () {
            saveTimer = 0;
            try { C.save(false); } catch (e) { /* ignore */ }
        }, 500);
    }

    // Undo belongs to the current preset and A/B slot. A drag is a single edit.
    var edits = [], cursor = -1;
    function historyState() {
        var st = state();
        return JSON.stringify({ bands: st.bands, outputGain: st.outputGain,
            autoGain: st.autoGain, limiter: st.limiter });
    }
    function historyButtons() {
        if (refs.undo) refs.undo.disabled = cursor <= 0;
        if (refs.redo) refs.redo.disabled = cursor + 1 >= edits.length;
    }
    function resetHistory() {
        edits = [historyState()];
        cursor = 0;
        historyButtons();
    }
    function checkpoint() {
        if (!root || drag) return;
        var value = historyState();
        if (edits[cursor] === value) return;
        edits.splice(cursor + 1);
        edits.push(value);
        if (edits.length > 41) edits.shift();
        cursor = edits.length - 1;
        historyButtons();
    }
    function travel(step) {
        if (drag || !edits[cursor + step]) return;
        var snapshot = JSON.parse(edits[cursor += step]);
        closeEditor();
        C.applySnapshot(snapshot);
        state().autoGain = snapshot.autoGain;
        state().limiter = snapshot.limiter;
        historyButtons();
        scheduleSave();
        X.apply();
        syncAll();
    }

    function commit(audioToo) {
        if (audioToo !== false) {
            checkpoint();
            if (refs.star && C.isPresetDirty) refs.star.className = "peq-star" + (C.isPresetDirty() ? " on" : "");
        }
        C.markDirty();
        if (audioToo !== false) {
            try { X.apply(); } catch (e) { /* ignore */ }
        }
        scheduleSave();
    }

    function flash(msg) {
        if (modalStack.length) {
            var note = modalStack[modalStack.length - 1].note;
            note.textContent = msg;
            clearTimeout(note.timer);
            note.timer = setTimeout(function () { note.textContent = ""; }, 2600);
            return;
        }
        if (!refs.flash) return;
        if (!flashPrev) flashPrev = refs.status ? refs.status.textContent : "";
        refs.flash.textContent = msg;
        refs.flash.style.opacity = "1";
        if (flashTimer) clearTimeout(flashTimer);
        flashTimer = setTimeout(function () {
            flashTimer = 0;
            if (refs.flash) refs.flash.style.opacity = "0";
        }, 2600);
    }

    // =====================================================================
    // 样式（只注入一次）
    // =====================================================================
    var CSS = [
    ".peq-root,.peq-modal-layer{--panel:#161b22;--panel2:#1c232d;--input:#0d1117;--chip:#222c38;--hover:#212b37;--line:#2a3340;--line2:#3a4556;--text:#dbe4ef;--text-strong:#f0f6fc;--dim:#93a1b5;--accent:#5b9cff;--accent2:rgba(91,156,255,.16);--danger:#f87171;--danger-bg:rgba(248,113,113,.12);--ok:#3fb950;--warn:#fbbf24;--stage:#0d1117;--shadow:0 1px 2px rgba(0,0,0,.35),0 12px 32px rgba(0,0,0,.30);--dialog-bg:rgba(0,0,0,.55)}",
    ".peq-root[data-theme=light],.peq-modal-layer[data-theme=light]{--panel:#ffffff;--panel2:#f8fafc;--input:#ffffff;--chip:#eef2f7;--hover:#f8fafc;--line:#e6ebf2;--line2:#d6dde8;--text:#1f2937;--text-strong:#0f172a;--dim:#64748b;--accent:#2563eb;--accent2:#eff6ff;--danger:#dc2626;--danger-bg:#fef2f2;--ok:#0f9f6e;--warn:#b45309;--stage:#ffffff;--shadow:0 1px 2px rgba(15,23,42,.03),0 10px 30px rgba(15,23,42,.04);--dialog-bg:rgba(15,23,42,.28)}",
    ".peq-root{position:relative;display:flex;flex-direction:column;gap:14px;width:100%;height:auto;min-height:0;padding:clamp(12px,2vw,22px);box-sizing:border-box;background:transparent;color:var(--text);font:13px/1.5 -apple-system,'Segoe UI',system-ui,'Microsoft YaHei',sans-serif;border-radius:16px;contain:layout;overflow:auto;user-select:none;-webkit-user-select:none}",
    ".peq-root[data-theme=dark]{background:radial-gradient(1100px 260px at 10% -30%,rgba(91,156,255,.10),transparent 62%),#0d1117}",
    ".peq-root *{box-sizing:border-box}",
    ".peq-root button,.peq-root summary{cursor:pointer}",
    ".peq-root :focus-visible,.peq-card :focus-visible{outline:2px solid var(--accent);outline-offset:2px}",
    ".peq-root [hidden]{display:none!important}",
    ".peq-head{flex-wrap:wrap;flex:none}",
    ".peq-brand b,.peq-brand i{font-size:21px;font-weight:700;letter-spacing:-.02em;line-height:1.2;color:var(--text-strong)}",
    ".peq-brand i{font-style:normal;color:var(--accent)}",
    ".peq-ver{margin-left:5px;font:11px/1.4 Consolas,monospace;color:var(--dim);background:var(--chip);border-radius:999px;padding:2px 8px;white-space:nowrap}",
    ".peq-presetgrp{display:flex;align-items:center;gap:6px;min-width:0;max-width:100%}",
    ".peq-preset{display:flex;align-items:center;gap:7px;max-width:250px;min-width:0;min-height:32px;padding:6px 11px;border-radius:10px;border:1px solid var(--line2);background:var(--panel);color:var(--text);font-size:12px;box-shadow:0 1px 2px rgba(15,23,42,.04);transition:border-color .15s,background .15s}",
    ".peq-preset:hover{border-color:var(--accent);background:var(--hover)}",
    ".peq-preset-label,.peq-caret{font-size:11px;color:var(--dim)}",
    ".peq-pname{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
    ".peq-star{color:var(--accent);font-size:15px;line-height:1;opacity:0}",
    ".peq-star.on{opacity:1}",
    ".peq-btn,.peq-tbtn{display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:30px;padding:5px 11px;border-radius:999px;border:1px solid var(--line2);background:var(--panel);color:var(--text);font-size:12px;font-weight:500;line-height:1.2;white-space:nowrap;box-shadow:0 1px 2px rgba(15,23,42,.03);transition:background .15s,border-color .15s,color .15s}",
    ".peq-btn:hover,.peq-tbtn:hover{border-color:var(--line2);background:var(--hover);color:var(--text-strong)}",
    ".peq-btn.on,.peq-tbtn.on{border-color:var(--accent);background:var(--accent2);color:var(--accent)}",
    ".peq-btn.danger,.peq-tbtn.danger{color:var(--danger);border-color:var(--line2)}",
    ".peq-btn.danger:hover,.peq-tbtn.danger:hover{background:var(--danger-bg);border-color:var(--danger);color:var(--danger)}",
    ".peq-tbtn.muted{opacity:.55}",
    ".peq-theme{min-width:78px;gap:5px}",
    ".peq-right{margin-left:auto;display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
    ".peq-gain{display:flex;align-items:center;gap:10px;padding:5px 12px;border-radius:12px;border:1px solid var(--line);background:var(--panel2)}",
    ".peq-gain span{font-size:12px;font-weight:600;color:var(--dim)}",
    ".peq-gain input[type=range]{width:150px;max-width:42vw;height:16px;accent-color:var(--accent);background:transparent;cursor:pointer}",
    ".peq-gain b{font-size:12px;font-variant-numeric:tabular-nums;color:var(--text-strong);min-width:52px;text-align:right}",
    ".peq-sel{height:30px;border-radius:8px;border:1px solid var(--line2);background:var(--input);color:var(--text);font-size:12px;padding:0 8px;cursor:pointer}",
    ".peq-graph,.peq-ins,.peq-output{min-width:0;background:var(--panel);border:1px solid var(--line);border-radius:16px;box-shadow:var(--shadow);overflow:hidden}",
    ".peq-graph-tools{display:flex;align-items:center;flex-wrap:wrap;gap:6px}",
    ".peq-graph-tools .peq-btn{padding:4px 10px;min-height:28px;font-size:11.5px}",
    ".peq-stage{position:relative;height:clamp(280px,32vw,430px);min-height:190px;flex:1 1 auto;border-radius:0;border:0;border-top:1px solid var(--line);background:var(--stage);overflow:hidden;contain:layout paint}",
    ".peq-canvas{position:absolute;inset:0;display:block;width:100%;height:100%;touch-action:none}",
    ".peq-legend{display:flex;flex-wrap:wrap;gap:6px 18px;margin:0;padding:10px 16px 12px;border-top:1px solid var(--line);color:var(--dim);font-size:11.5px}",
    ".peq-ins{display:flex;flex-direction:column;align-items:stretch;gap:12px;padding:14px 16px}",
    ".peq-bandstrip{display:flex;flex-direction:column;gap:6px;flex:1 1 auto;min-width:0;width:100%}",
    ".peq-chiprow{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0;width:100%}",
    ".peq-chips{display:flex;align-items:center;gap:6px;flex-wrap:wrap;max-width:100%}",
    ".peq-chevbtn{display:flex;align-items:center;justify-content:center;width:100%;height:26px;padding:0;margin:0;border:1px solid var(--line);border-radius:8px;background:var(--panel2);color:var(--dim);cursor:pointer;font-size:12px;line-height:1;transition:background .14s,color .14s}",
    ".peq-chevbtn:hover{color:var(--text-strong);background:var(--hover)}",
    ".peq-bandstrip.open .peq-chevbtn{color:var(--accent);background:var(--accent2);border-color:var(--line2)}",
    ".peq-bandlist{display:none;flex-direction:column;gap:4px;max-height:220px;overflow-y:auto;overflow-x:hidden;padding-right:2px}",
    ".peq-bandstrip.open .peq-bandlist{display:flex}",
    ".peq-bandrow{display:block;padding:4px 8px;border-radius:9px;border:1px solid transparent;background:var(--panel2);font-size:11.5px;color:var(--dim)}",
    ".peq-bandrow:hover{background:var(--hover)}",
    ".peq-bandrow.sel{border-color:var(--accent);background:var(--accent2)}",
    ".peq-bandrow.off{opacity:.5}",
    ".peq-bandrow>summary{padding:4px;color:var(--text);cursor:pointer}",
    ".peq-bandrow[open]>:not(summary){margin:3px}",
    ".peq-brow-dot{display:inline-block;width:8px;height:8px;border-radius:3px;margin-right:4px}",
    ".peq-brow-n{display:inline-block;min-width:12px;text-align:right;font-variant-numeric:tabular-nums;opacity:.55;font-size:10px}",
    ".peq-brow-sel{height:26px;border-radius:6px;border:1px solid var(--line);background:var(--input);color:var(--text);font-size:11px;padding:0 3px;cursor:pointer}",
    ".peq-brow-in{height:26px;width:54px;padding:0 4px;border-radius:6px;border:1px solid var(--line);background:var(--input);color:var(--text);font-size:11px;font-variant-numeric:tabular-nums}",
    ".peq-brow-in.g{width:48px}.peq-brow-in.q{width:46px}",
    ".peq-brow-in:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 2px var(--accent2)}",
    ".peq-brow-in:disabled{opacity:.35}",
    ".peq-brow-sp{flex:1 1 auto;min-width:0}",
    ".peq-brow-btn{width:24px;height:24px;flex:0 0 auto;border-radius:6px;border:1px solid var(--line2);background:var(--input);color:var(--dim);cursor:pointer;font-size:10px;line-height:1;padding:0}",
    ".peq-brow-btn:hover{border-color:var(--accent);color:var(--accent)}",
    ".peq-brow-btn.del:hover{border-color:var(--danger);color:var(--danger)}",
    ".peq-chip{min-width:32px;width:auto;height:30px;padding:0 8px;border-radius:8px;border:1px solid var(--line);border-left-width:4px;border-left-style:solid;background:var(--input);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;font:600 12px Consolas,monospace;color:var(--text);transition:background .14s,box-shadow .14s}",
    ".peq-chip:hover{background:var(--hover)}",
    ".peq-chip.sel{background:var(--accent2);color:var(--accent);box-shadow:0 0 0 2px var(--accent2)}",
    ".peq-chip.off{opacity:.4}",
    ".peq-add{min-height:30px;padding:0 10px;border-radius:8px;border:1px dashed var(--line2);background:transparent;color:var(--accent);cursor:pointer;font-size:12px}",
    ".peq-add:hover{border-color:var(--accent);background:var(--accent2)}",
    ".peq-fields{display:flex;align-items:center;gap:8px 10px;flex-wrap:wrap}",
    ".peq-field{display:flex;align-items:center;gap:5px;font-size:11.5px;color:var(--dim)}",
    ".peq-field span{white-space:nowrap}",
    ".peq-field input[type=number]{width:76px;height:30px;padding:0 8px;border-radius:8px;border:1px solid var(--line);background:var(--input);color:var(--text);font-size:12px;font-variant-numeric:tabular-nums}",
    ".peq-field input[type=number]:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 2px var(--accent2)}",
    ".peq-field select{height:30px;border-radius:8px;border:1px solid var(--line);background:var(--input);color:var(--text);font-size:12px;padding:0 6px;max-width:150px}",
    ".peq-field em{font-style:normal;color:var(--dim);font-size:10.5px}",
    ".peq-limrow{display:flex;align-items:center;gap:8px;padding:0 2px 4px;flex-wrap:wrap}",
    ".peq-limhint{font-size:10px;color:var(--warn)}",
    ".peq-sidem{position:absolute;top:12px;right:10px;bottom:12px;width:96px;display:flex;flex-direction:column;align-items:stretch;gap:4px;pointer-events:none;z-index:3;background:var(--panel2);border:1px solid var(--line);border-radius:10px;padding:7px 6px 5px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.02)}",
    ".peq-meters{position:relative;display:grid;grid-template-columns:28px 1fr 1fr;gap:2px;flex:1 1 auto;min-height:0;width:100%;padding:11px 3px 4px;border-radius:8px;background:var(--chip);border:1px solid var(--line);overflow:hidden}",
    ".peq-mrow{display:flex;flex-direction:column;align-items:center;gap:2px;flex:1 1 0;min-height:0}",
    ".peq-mtag{font-size:9px;line-height:1;color:var(--dim);text-align:center;flex:0 0 auto}",
    ".peq-mbar{position:relative;width:100%;flex:1 1 auto;min-height:0;border-radius:2px;overflow:hidden;background:var(--stage);box-shadow:inset 0 0 0 1px var(--line)}",
    ".peq-mbar i{position:absolute;left:0;right:0;bottom:0;height:0;background:linear-gradient(0deg,#22c55e,#84cc16 62%,#f59e0b 86%,#ef4444)}",
    ".peq-mbar b{position:absolute;left:0;right:0;height:2px;bottom:0;background:var(--text-strong);opacity:0}",
    ".peq-mbar.act b{opacity:.75}",
    ".peq-vu-scale{position:relative;z-index:4;min-width:0;border-right:1px solid var(--line);font:10px/1 Consolas,monospace;color:var(--dim)}",
    ".peq-vu-tick{position:absolute;left:0;right:0;height:1px;display:flex;align-items:center;justify-content:center;gap:2px;transform:translateY(50%)}",
    ".peq-vu-tick i{display:none}",
    ".peq-vu-tick em{font-style:normal;font-size:10px;line-height:1;color:var(--dim);letter-spacing:-.02em;font-variant-numeric:tabular-nums}",
    ".peq-mnum{font:11px Consolas,monospace;color:var(--text);text-align:center;flex:0 0 auto;padding-top:2px}",
    ".peq-output{padding:12px 16px;display:flex;align-items:baseline;flex-wrap:wrap;justify-content:space-between;gap:8px 20px;overflow:visible}",
    ".peq-output-head{flex:1 1 220px}",
    ".peq-advanced>summary{color:var(--dim);font-size:12px;padding:4px}",
    ".peq-advanced[open]{width:100%;border-top:1px solid var(--line);padding-top:8px}",
    ".peq-advanced[open]>summary{margin-bottom:8px}",
    ".peq-advanced>.peq-field,.peq-advanced .peq-limrow{display:inline-flex;vertical-align:middle;margin-right:12px;padding:0}",
    ".peq-foot{display:flex;align-items:center;gap:10px;flex:0 0 auto;font-size:11px;color:var(--dim);min-height:16px;padding:0 4px;flex-wrap:wrap}",
    ".peq-status{display:inline-flex;align-items:center;gap:6px;min-width:0;padding:4px 10px;border-radius:999px;background:var(--panel2);border:1px solid var(--line);line-height:1.3}",
    ".peq-dot{width:7px;height:7px;border-radius:50%;background:var(--dim);flex:0 0 auto}",
    ".peq-dot.ok{background:var(--ok)}.peq-dot.warn{background:var(--warn)}.peq-dot.err{background:var(--danger)}",
    ".peq-flash{margin-left:auto;color:var(--accent);opacity:0;transition:opacity .25s}",
    ".peq-links{display:flex;align-items:center;gap:4px;flex:0 0 auto}",
    ".peq-link{border:0;background:transparent;color:var(--dim);font:inherit;font-size:11px;padding:2px 5px;border-radius:6px;cursor:pointer}",
    ".peq-link:hover{color:var(--accent);background:var(--hover)}",
    ".peq-float{position:absolute;z-index:4;width:300px;max-width:calc(100% - 72px);max-height:calc(100% - 16px);overflow:auto;padding:14px;border:1px solid var(--line);border-top:3px solid var(--accent);border-radius:14px;background:var(--panel);color:var(--text);box-shadow:0 12px 36px rgba(0,0,0,.30),0 2px 8px rgba(0,0,0,.18);opacity:.74;transform-origin:center;transition:opacity 120ms ease,transform 140ms ease-out}",
    ".peq-float header{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid var(--line);color:var(--text-strong);cursor:move;touch-action:none;user-select:none}",
    ".peq-float[data-dragging='1'] header{cursor:grabbing}",
    ".peq-float .peq-fields{padding:4px 0;gap:8px 10px}",
    ".peq-float header button{border:0;color:var(--dim);background:transparent;font-size:17px;line-height:1;cursor:pointer;padding:2px 5px;border-radius:6px}",
    ".peq-float header button:hover{background:var(--hover);color:var(--text-strong)}",
    ".peq-dialog{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:var(--dialog-bg);padding:24px}",
    ".peq-card{width:min(620px,94vw);max-height:min(78vh,720px);display:flex;flex-direction:column;border-radius:16px;border:1px solid var(--line);background:var(--panel);color:var(--text);box-shadow:0 24px 64px rgba(0,0,0,.35);font:13px/1.5 -apple-system,'Segoe UI',system-ui,'Microsoft YaHei',sans-serif;overflow:hidden}",
    ".peq-card.wide{width:min(760px,96vw)}",
    ".peq-card-head{display:flex;align-items:center;gap:8px;padding:14px 18px;border-bottom:1px solid var(--line)}",
    ".peq-card-head b{font-size:15px;font-weight:650;color:var(--text-strong)}",
    ".peq-card-head em{font-style:normal;color:var(--dim);font-size:11.5px}",
    ".peq-card-head .peq-x{margin-left:auto;width:28px;height:28px;border-radius:8px;border:1px solid var(--line);background:var(--input);color:var(--dim);cursor:pointer;font-size:15px;line-height:1}",
    ".peq-card-head .peq-x:hover{background:var(--hover);color:var(--text-strong)}",
    ".peq-card-body{padding:16px 18px;overflow:auto;flex:1 1 auto;min-height:0}",
    ".peq-card-foot{display:flex;align-items:center;gap:8px;padding:12px 18px;border-top:1px solid var(--line);flex-wrap:wrap;background:var(--panel2)}",
    ".peq-card-foot .peq-spacer{margin-left:auto}",
    ".peq-input{width:100%;height:34px;padding:0 11px;border-radius:9px;border:1px solid var(--line2);background:var(--input);color:var(--text);font-size:12.5px}",
    ".peq-input:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px var(--accent2)}",
    ".peq-textarea{width:100%;min-height:190px;padding:10px;border-radius:10px;border:1px solid var(--line2);background:var(--input);color:var(--text);font:12px/1.6 Consolas,monospace;resize:vertical;white-space:pre;overflow:auto}",
    ".peq-hint{color:var(--dim);font-size:11.5px;margin:0 0 8px}",
    ".peq-hint code{background:var(--chip);border:1px solid var(--line);border-radius:4px;padding:0 4px;color:var(--accent)}",
    ".peq-list{display:flex;flex-direction:column;gap:6px}",
    ".peq-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:9px 11px;border-radius:10px;border:1px solid var(--line);background:var(--panel)}",
    ".peq-row:hover{border-color:var(--line2);background:var(--hover)}",
    ".peq-row.sel{border-color:var(--accent);background:var(--accent2)}",
    ".peq-row .peq-rname{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;font-weight:500;color:var(--text)}",
    ".peq-tag{font-size:10px;padding:2px 7px;border-radius:999px;border:1px solid var(--line2);color:var(--dim);white-space:nowrap;background:var(--input)}",
    ".peq-tag.f{color:var(--accent);border-color:var(--accent);background:var(--accent2)}",
    ".peq-tag.a{color:var(--warn);border-color:var(--line2)}",
    ".peq-tag.m{color:var(--ok);border-color:var(--line2)}",
    ".peq-row .peq-n{font-size:11px;color:var(--dim);white-space:nowrap}",
    ".peq-empty{padding:24px;text-align:center;color:var(--dim);font-size:12px}",
    ".peq-danger-note{color:var(--danger)}",
    "@media(prefers-reduced-motion:reduce){.peq-float{transition:none!important}}"
].join("\n");

    CSS += [
        ".peq-root[data-theme=dark],.peq-modal-layer[data-theme=dark]{--panel:#191b26;--panel2:#20232f;--chip:#2b2f40;--accent:#f6d875;--accent2:#f6d87518;--line:#2e3140;--line2:#3e4353;--dim:#aaafc1;--input:#11131d;--stage:#10111c;--hover:#303446;--ok:#5de0b2;--ink:#151722;--dial:#303543;--rim:#555c70}",
        ".peq-root[data-theme=light],.peq-modal-layer[data-theme=light]{--panel:#fcfcfe;--panel2:#f0f2f7;--chip:#e4e8f1;--accent:#4d4fbd;--accent2:#e9eaff;--line:#dfe3ec;--line2:#cdd2e0;--dim:#596177;--hover:#eef0f9;--ok:#008965;--ink:white;--dial:#fff;--rim:#b9c3d5}",
        ".peq-root{font-variant-numeric:tabular-nums;background:var(--panel);isolation:isolate;gap:0;padding:0;border-radius:12px;border:1px solid var(--line);--shadow:none}",
        ".peq-root.peq-wide{position:fixed!important;inset:0 0 80px!important;width:auto!important;height:auto!important;border-radius:0;border:none;z-index:2147483000;overscroll-behavior:contain;-webkit-app-region:no-drag;box-shadow:0 6px 20px #07081933}",
        ".peq-root[aria-hidden=true],.peq-dialog[aria-hidden=true]{pointer-events:none}",
        ".peq-root .peq-head{gap:7px;display:flex;padding:9px 12px;align-items:center}",
        ".peq-brand{display:flex;align-items:center;gap:3px;margin-right:8px;white-space:nowrap;cursor:default}",
        ".peq-brand b,.peq-brand i{font-size:16px;letter-spacing:-.5px}",
        ".peq-brand .peq-ver{display:none}",
        ".peq-emblem{display:inline-flex;gap:2px;height:26px;align-items:center;margin-right:5px}",
        ".peq-emblem span{width:2px;background:var(--accent);border-radius:4px}",
        ".peq-head-actions,.peq-tools2,.peq-history{display:flex;align-items:center;gap:2px}",
        ".peq-tools2,.peq-history{padding-right:7px;border-right:1px solid var(--line)}",
        ".peq-head-actions{margin-left:auto}",
        ".peq-root .peq-presetgrp{flex:1 1 180px;max-width:480px;margin:auto;gap:4px}",
        ".peq-root .peq-preset{flex:1;max-width:none;min-height:30px;background:var(--input);border-color:var(--line);border-radius:6px;box-shadow:none}",
        ".peq-preset-label{font-size:12px}",
        ".peq-pname{font-weight:600}",
        ".peq-presetgrp .peq-caret{margin-left:auto}",
        ".peq-root .peq-btn,.peq-root .peq-tbtn,.peq-modal-layer button{cursor:pointer;box-shadow:none;border-radius:6px;font-size:12px}",
        ".peq-root .peq-btn{min-height:29px;padding:5px 9px;border:1px solid transparent;background:transparent;color:var(--dim)}",
        ".peq-root .peq-btn:hover:not(:disabled),.peq-root .peq-chevbtn:hover{background:var(--hover);color:var(--text-strong)}",
        ".peq-root .peq-btn.on,.peq-root .peq-chevbtn[aria-expanded=true]{background:var(--accent2);color:var(--accent)}",
        ".peq-root .peq-active{font-weight:700;color:var(--accent)}",
        ".peq-root .peq-btn:disabled{opacity:.38;cursor:default}",
        ".peq-root .peq-btn.peq-icon{padding:0;width:30px;min-width:30px;height:30px}",
        ".peq-icon svg,.peq-preset svg{width:17px;height:17px;flex:none;pointer-events:none}",
        ".peq-bypass{position:relative;display:flex;align-items:center;gap:7px;padding:0 8px;height:30px;cursor:pointer;color:var(--dim);font-size:12px;white-space:nowrap;user-select:none}",
        ".peq-bypass input{position:absolute;width:1px;height:1px;opacity:0;margin:0}",
        ".peq-bypass i{position:relative;width:23px;height:13px;border-radius:12px;background:var(--rim);transition:background .16s}",
        ".peq-bypass i:before{content:'';position:absolute;top:2px;left:2px;width:9px;height:9px;border-radius:50%;background:white;transition:transform .18s cubic-bezier(.2,.8,.2,1)}",
        ".peq-bypass input:checked+i{background:var(--accent)}",
        ".peq-bypass input:checked+i:before{transform:translateX(10px);background:var(--ink)}",
        ".peq-bypass input:focus-visible+i{outline:2px solid var(--accent);outline-offset:3px}",
        ".peq-bypass:hover,.peq-bypass input:checked~span{color:var(--accent)}",
        ".peq-root.peq-compact .peq-presetgrp{order:5;flex:1 1 100%;max-width:100%}",
        ".peq-root.peq-compact .peq-head{gap:5px;padding:7px 10px}",
        ".peq-compact .peq-brand{margin-right:auto}",
        ".peq-root.peq-small .peq-brand b,.peq-root.peq-small .peq-emblem{display:none}",
        ".peq-root.peq-small .peq-head-actions{margin-left:0}",
        ".peq-root.peq-tiny .peq-head{gap:3px;padding:5px}.peq-tiny .peq-brand{display:none}.peq-tiny .peq-tools2,.peq-tiny .peq-history{padding-right:2px}.peq-tiny .peq-head-actions{margin-left:auto!important}",
        ".peq-root.peq-tiny .peq-icon{width:25px;min-width:25px}.peq-tiny .peq-bypass{padding:0 3px;gap:4px}",
        ".peq-root.peq-tiny .peq-graph-tools .peq-btn{font-size:10px;padding:2px;gap:2px}.peq-tiny .peq-graph-tools [data-act=spec]:before,.peq-tiny .peq-graph-tools [data-act=input-spectrum]:before{width:6px}",
        ".peq-root.peq-tiny .peq-steps .peq-btn{width:21px}.peq-tiny .peq-scale{gap:2px;font-size:10px}.peq-root.peq-tiny .peq-graph-tools{gap:0}",
        ".peq-root.peq-tiny .peq-plot-bar{left:3px;right:3px}.peq-root.peq-tiny .peq-links{margin-left:0;padding-left:0}",
        ".peq-root.peq-tiny .peq-float header strong{font-size:11px;white-space:nowrap}.peq-root.peq-tiny .peq-float header{gap:1px}.peq-root.peq-tiny .peq-float header .peq-sel{width:52px;padding:0}",
        ".peq-root.peq-short .peq-float,.peq-root.peq-small .peq-float{width:274px;padding:6px 8px}.peq-short .peq-float .peq-dial,.peq-small .peq-float .peq-dial{width:35px;height:35px}",
        ".peq-root.peq-short .peq-float header,.peq-root.peq-small .peq-float header{margin:0 0 3px}.peq-root.peq-short .peq-float .peq-field,.peq-root.peq-small .peq-float .peq-field{gap:0}",
        ".peq-root.peq-short .peq-float .peq-dial:after,.peq-root.peq-small .peq-float .peq-dial:after{inset:5px 16.5px}",
        ".peq-root.peq-short .peq-float .peq-field:not([hidden]){display:grid;grid-template-columns:29px minmax(0,1fr);grid-template-rows:15px 19px;min-width:0;justify-items:center}",
        ".peq-root.peq-short .peq-float .peq-dial{grid-area:1/1/3/2;width:28px;height:28px}.peq-root.peq-short .peq-float .peq-dial:after{inset:4px 13px}",
        ".peq-root.peq-short .peq-float .peq-field span{font-size:10px}.peq-root.peq-short .peq-float .peq-field input{height:19px;font-size:11px;padding:0}",
        ".peq-root.peq-short.peq-tiny .peq-float .peq-field:not([hidden]){grid-template-columns:minmax(0,1fr)}.peq-short.peq-tiny .peq-float .peq-dial{display:none}",
        ".peq-root .peq-graph,.peq-root .peq-ins,.peq-root .peq-output{box-shadow:none;border:0;border-radius:0;flex:none}",
        ".peq-root .peq-graph{display:flex;flex-direction:column;border-top:1px solid var(--line)}",
        ".peq-root .peq-stage{height:var(--plot-height,clamp(260px,46vh,520px));border:0}",
        ".peq-root.peq-wide .peq-graph{flex:1 0 auto}",
        ".peq-root.peq-wide .peq-stage{height:0;min-height:220px;flex:1 0 220px}",
        ".peq-root .peq-sidem{top:28px;right:3px;bottom:4px;width:55px;gap:0;padding:0 3px 0 0;border:0;background:transparent;box-shadow:none}",
        ".peq-root .peq-meters{border:none;grid-template-columns:24px 1fr 1fr;padding:11px 2px 4px;background:transparent}",
        ".peq-root .peq-mbar{background:var(--chip)}",
        ".peq-root .peq-mbar i{background:linear-gradient(0deg,#168d90,#58ddb4 67%,#fed565 86%,#ff6a63 95%);background-position:bottom;background-repeat:no-repeat}",
        ".peq-root .peq-vu-scale{margin:1px 0 14px;border:0}",
        ".peq-vu-tick:first-child em{transform:translateY(-4px)}",
        ".peq-root .peq-ins{padding:7px 12px;border-top:1px solid var(--line)}",
        ".peq-root .peq-chiprow{flex-wrap:nowrap;gap:10px}",
        ".peq-root .peq-chips{flex:1;min-width:0;gap:5px;max-height:86px;overflow:auto;scrollbar-width:thin}",
        ".peq-root .peq-chip,.peq-root .peq-add{border-radius:6px;padding:0 6px;min-width:27px;height:26px;min-height:26px;font-size:12px;box-shadow:none}",
        ".peq-root .peq-chip{border:1px solid transparent;background:var(--panel2);border-bottom:2px solid var(--band)}",
        ".peq-root .peq-chip.sel,.peq-root .peq-chip:hover{color:var(--text-strong);border:1px solid var(--band);box-shadow:inset 0 -2px var(--band)}",
        ".peq-root .peq-add{font:18px/1 Arial;color:var(--dim)}",
        ".peq-root .peq-chevbtn{width:auto;flex:none;gap:9px;padding:0 8px;background:transparent;border:0}.peq-chevbtn:after{content:'';width:5px;height:5px;border-right:1px solid;border-bottom:1px solid;transform:rotate(45deg) translateY(-1px);transition:transform .16s}.peq-chevbtn[aria-expanded=true]:after{transform:rotate(225deg)}",
        ".peq-root .peq-output{align-items:center;gap:6px 14px;border-top:1px solid var(--line);padding:7px 12px;background:var(--panel2)}",
        // The player overlays an MV shortcut in the lower-right corner.
        ".peq-root:not(.peq-wide) .peq-output{padding-right:60px}",
        ".peq-root.peq-compact .peq-output{padding-top:4px;padding-bottom:4px;row-gap:2px}.peq-root.peq-compact .peq-ins{padding-block:5px}",
        ".peq-root.peq-small .peq-output{padding-right:10px}.peq-root.peq-small .peq-advanced{margin-right:46px}",
        ".peq-root.peq-tiny .peq-output-head{flex-basis:100%}.peq-root.peq-tiny .peq-gain{gap:4px}",
        ".peq-root .peq-output-head{display:flex;align-items:center;gap:8px;flex:1 1 230px}",
        ".peq-plot-bar{position:absolute;z-index:2;top:6px;left:13px;right:13px;display:flex;justify-content:space-between;align-items:center;pointer-events:none}",
        ".peq-plot-bar>*{pointer-events:auto}",
        ".peq-scale,.peq-steps{display:flex;align-items:center;font:12px 'Segoe UI',sans-serif;color:var(--dim);gap:5px}",
        ".peq-steps{position:relative;isolation:isolate;border-radius:7px;padding:2px;background:var(--panel2);gap:0}",
        ".peq-steps:before{content:'';position:absolute;left:2px;top:2px;width:calc((100% - 4px)/3);height:22px;background:var(--chip);border-radius:5px;transform:translateX(200%);transition:transform .2s cubic-bezier(.2,.85,.2,1);z-index:-1}",
        ".peq-steps[data-step='0']:before{transform:translateX(0)}.peq-steps[data-step='1']:before{transform:translateX(100%)}",
        ".peq-root .peq-steps .peq-btn{height:22px;min-height:0;width:32px;padding:0;background:none!important;border:0;font:12px 'Segoe UI',sans-serif}",
        ".peq-root .peq-steps .peq-btn[aria-pressed=true]{color:var(--accent);font-weight:600}",
        ".peq-root .peq-graph-tools{gap:2px;flex-wrap:nowrap}",
        ".peq-root .peq-graph-tools .peq-btn{padding:3px 8px;min-height:25px;gap:6px;background:none;font-weight:400}",
        ".peq-graph-tools [data-act=spec]:before,.peq-graph-tools [data-act=input-spectrum]:before{content:'';width:13px;height:2px;border-radius:2px;background:var(--rim)}",
        ".peq-root .peq-graph-tools .peq-btn.on{color:var(--text-strong)}",
        ".peq-graph-tools [data-act=spec].on:before{background:#95abda}.peq-graph-tools [data-act=input-spectrum].on:before{background:#e9974a}",
        ".peq-graph-tools [data-act=freeze]:before{content:'';height:10px;width:3px;border-left:2px solid;border-right:2px solid;box-sizing:content-box}",
        ".peq-root .peq-graph-tools [data-act=freeze].on{color:var(--accent)}",
        ".peq-graph-tools [data-act=freeze].on:before{height:0;width:0;border:5px solid transparent;border-left:8px solid currentColor;border-right:none}",
        ".peq-small .peq-plot-bar{left:6px;right:6px}.peq-small .peq-graph-tools .peq-btn{padding:3px 4px;gap:3px;font-size:11px}.peq-small .peq-steps .peq-btn{width:25px}",

        ".peq-root .peq-gain{padding:0;flex:1;min-width:0;gap:7px;border:0;justify-content:flex-end}",
        ".peq-root .peq-gain span{white-space:nowrap}",
        ".peq-root .peq-gain input[type=range]{width:90px;flex:1;min-width:40px;max-width:210px;-webkit-appearance:none;background:transparent}",
        ".peq-gain input[type=range]::-webkit-slider-runnable-track{height:4px;border-radius:3px;background:linear-gradient(90deg,var(--line2) var(--lo),var(--accent) var(--lo),var(--accent) var(--hi),var(--line2) var(--hi))}",
        ".peq-gain input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:12px;height:12px;margin-top:-4px;border-radius:50%;background:var(--accent);box-shadow:0 0 0 2px var(--panel2);cursor:ew-resize}",
        ".peq-root .peq-foot{padding:0;font-size:11px;gap:8px;min-height:24px;flex:0 1 auto}.peq-compact .peq-foot{width:100%}",
        ".peq-root .peq-status{padding:0;background:none;border:0}",
        ".peq-root .peq-legend{padding:0;border:0;gap:8px;align-items:center}",
        ".peq-root .peq-links{margin-left:4px;border-left:1px solid var(--line2);padding-left:8px}.peq-compact .peq-links{margin-left:auto;border:0}",
        ".peq-root .peq-flash{font-size:12px;position:absolute;z-index:5;left:50%;bottom:34px;max-width:90%;transform:translateX(-50%);pointer-events:none;background:var(--panel);box-shadow:0 4px 20px #0003;padding:5px 12px;border-radius:8px}",
        ".peq-flash:empty{display:none}",
        ".peq-root .peq-float{width:316px;max-width:calc(100% - 74px);padding:9px 12px 12px;border-radius:12px;opacity:.82;backdrop-filter:blur(7px);border-top-width:2px;box-shadow:0 10px 26px #09091d40}",
        ".peq-root .peq-float{background:rgba(25,27,38,.86)}.peq-root[data-theme=light] .peq-float{background:rgba(252,252,254,.9)}",
        ".peq-root .peq-float[data-phase=preview]{opacity:.66}",
        ".peq-root .peq-float:hover,.peq-root .peq-float:focus-within,.peq-root .peq-float[data-dragging='1'],.peq-root .peq-float[data-phase=dial]{opacity:1;background:var(--panel)}",
        ".peq-root .peq-float[data-phase=drag]{opacity:0;pointer-events:none;transition-duration:75ms}",
        ".peq-root .peq-float header strong,.peq-root .peq-float header [data-act=enable][aria-pressed=true]{color:var(--band)}",
        ".peq-root .peq-float input[type=number]{font-size:13px;color:var(--text-strong)}",
        ".peq-root .peq-float .peq-dial:hover{filter:brightness(1.15)}",
        ".peq-root .peq-float header [data-act=band-del]{color:var(--dim)}.peq-root .peq-float header [data-act=band-del]:hover{color:var(--danger)}",
        "@keyframes peq-open-card{from{transform:translateY(6px) scale(.985)}to{transform:none}}",
        "@keyframes peq-enter{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}",
        ".peq-root .peq-float:not([hidden]){animation:peq-open-card .17s ease-out}",
        ".peq-modal-layer .peq-card,.peq-root .peq-bandlist:not([hidden]),.peq-advanced[open] .peq-limrow{animation:peq-enter .16s ease-out}",
        ".peq-root .peq-btn,.peq-root .peq-chip,.peq-root .peq-dial,.peq-root .peq-bypass,.peq-modal-layer button{transition:color .14s,background-color .14s,border-color .14s,filter .14s,transform .14s}",
        ".peq-root .peq-btn:active:not(:disabled),.peq-root .peq-chip:active,.peq-modal-layer button:active{transform:scale(.96)}",
        ".peq-root .peq-chip:hover{transform:translateY(-1px)}",
        "@media(prefers-reduced-motion:reduce){.peq-root *,.peq-root *:before,.peq-modal-layer *{transition:none!important;animation:none!important}}",

        ".peq-root .peq-float header{margin:0 0 8px;border:0;padding:0;gap:5px;font-size:12px}",
        ".peq-root .peq-float header .peq-sel{font-size:12px;background:var(--panel2);width:66px;max-width:30%;height:25px;border:none;color:var(--text)}",
        ".peq-root .peq-float header .peq-sel option{background:var(--panel)}",
        ".peq-root .peq-float header strong{margin-right:auto}",
        ".peq-root .peq-float header button{font-size:12px;height:24px;min-height:24px;padding:2px 5px}",
        ".peq-root .peq-float header .peq-icon,.peq-root .peq-float header [data-act=close-editor]{font-size:19px;width:24px;height:24px;min-width:0;min-height:0;padding:0}",
        ".peq-root .peq-float header .peq-icon svg{width:15px;height:15px}",
        ".peq-root .peq-float header [data-act=enable]:before{content:'';width:6px;height:6px;border-radius:50%;background:currentColor}",

        ".peq-root .peq-float .peq-fields{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;padding:0}",
        ".peq-float .peq-field{display:flex;flex-direction:column;align-items:center;gap:3px}",
        ".peq-float .peq-field input[type=number],.peq-float .peq-field select{padding:0 3px;width:100%;min-width:0;text-align:center;height:22px;background:transparent;border:0;font:12px Consolas,monospace;border-radius:4px}",
        ".peq-float .peq-field input:hover,.peq-float .peq-field input:focus{background:var(--input)}",
        ".peq-float .peq-field input::-webkit-inner-spin-button{-webkit-appearance:none}",
        ".peq-float .peq-field em{display:none}",
        ".peq-dial{display:block;position:relative;width:48px;height:48px;flex:none;cursor:ns-resize;border-radius:50%;touch-action:none;background:conic-gradient(from 140deg,transparent 0deg 80deg,var(--rim) 80deg var(--arc-start),var(--band) var(--arc-start) var(--arc-end),var(--rim) var(--arc-end) 360deg)}",
        ".peq-dial:before{content:'';position:absolute;inset:3px;border-radius:50%;border:2px solid var(--panel);background:linear-gradient(150deg,var(--rim),var(--dial) 50%);box-shadow:0 3px 5px #10101b55}",
        ".peq-dial:after{content:'';position:absolute;inset:6px 23px;border-radius:2px;background:linear-gradient(var(--text-strong) 0 28%,transparent 28%);transform:rotate(var(--angle))}",
        ".peq-dial[aria-disabled=true]{opacity:.32;cursor:default}",
        ".peq-modal-layer{position:fixed;inset:0;z-index:2147483500;isolation:isolate;overscroll-behavior:contain;-webkit-app-region:no-drag}",
        ".peq-modal-layer *{box-sizing:border-box}",
        ".peq-modal-layer .peq-dialog{padding:14px;overscroll-behavior:contain}",
        ".peq-modal-layer .peq-card{position:relative;max-height:calc(100vh - 40px);box-shadow:0 20px 65px #04081955}",
        ".peq-dialog[aria-hidden=true] .peq-card{filter:brightness(.86)}",
        ".peq-modal-layer .peq-card-body{overscroll-behavior:contain}",
        ".peq-modal-layer .peq-notice:not(:empty){position:absolute;bottom:64px;left:50%;transform:translateX(-50%);background:var(--text-strong);color:var(--panel);padding:6px 12px;border-radius:6px;pointer-events:none}",
        ".peq-modal-layer .peq-card.peq-library{width:min(818px,97vw);height:min(525px,90vh)}",
        ".peq-library .peq-card-body{display:grid;grid-template-columns:36% minmax(0,1fr);padding:0}",
        ".peq-browser{display:flex;flex-direction:column;min-height:0;gap:10px;background:var(--panel2);padding:15px;border-right:1px solid var(--line)}",
        ".peq-filters{display:flex;gap:3px}",
        ".peq-filters .peq-btn{flex:1;border:0;background:transparent;padding:4px;color:var(--dim);min-height:26px}",
        ".peq-filters .peq-btn[aria-pressed=true]{background:var(--panel);color:var(--accent);font-weight:600}",
        ".peq-results{overflow:auto;overscroll-behavior:contain;flex:1;padding:3px}",
        ".peq-results .peq-row{width:100%;border:0;flex-wrap:nowrap;height:39px;margin:1px 0;background:transparent;text-align:left;cursor:pointer}",
        ".peq-results .peq-row:hover{background:var(--hover)}",
        ".peq-results .peq-row.sel{background:var(--accent2);box-shadow:inset 3px 0 var(--accent)}",
        ".peq-results .peq-current{color:var(--ok);font-size:11px;white-space:nowrap}",
        ".peq-preview{display:flex;flex-direction:column;gap:12px;min-width:0;padding:22px 24px;overflow:auto;overscroll-behavior:contain}",
        ".peq-detail-title,.peq-meta,.peq-operations{display:flex;align-items:center;gap:8px}",
        ".peq-detail-title b{font-size:20px;color:var(--text-strong);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
        ".peq-meta,.peq-preview-note{color:var(--dim);font-size:12px;font-variant-numeric:tabular-nums;gap:18px}",
        ".peq-preview .peq-mini{width:100%;height:auto;background:var(--input);border-radius:9px;border:1px solid var(--line);flex:none}",
        ".peq-preview .peq-operations{margin-top:auto;flex-wrap:wrap}",
        ".peq-operations .danger{margin-left:auto}",
        ".peq-operations .peq-btn{background:none;border-color:transparent;padding:4px 7px}",
        ".peq-preview .peq-primary{background:var(--accent);color:var(--ink);font-weight:600;border:none;min-height:36px}",
        ".peq-preview .peq-primary:hover{filter:brightness(1.08)}",
        ".peq-modal-layer .peq-card-foot{gap:5px;flex-shrink:0}",
        ".peq-modal-layer .peq-card-head{flex-shrink:0}",
        "@media(max-width:690px){.peq-library .peq-card-body{display:block}.peq-browser{height:210px;border:0}.peq-preview{padding:14px}.peq-library .peq-mini{max-height:140px}.peq-library .peq-card-foot{padding:8px}.peq-library .peq-card-foot button{padding:5px}.peq-library .peq-operations{gap:3px}}"
    ].join("\n");

    function injectStyle() {
        var doc = document;
        if (!doc || !doc.head) return;
        if (styleInjected) return;
        if (doc.getElementById && doc.getElementById(STYLE_ID)) { styleInjected = true; return; }
        var s = doc.createElement("style");
        s.id = STYLE_ID;
        s.textContent = CSS;
        doc.head.appendChild(s);
        styleInjected = true;
    }

    // =====================================================================
    // 对话框系统（含二次确认）
    // =====================================================================
    function ensureModalLayer() {
        if (modalLayer && modalLayer.parentNode) return modalLayer;
        modalLayer = document.createElement("div");
        modalLayer.className = "peq-modal-layer";
        modalLayer.addEventListener("keydown", function (ev) { ev.stopPropagation(); });
        if (modalLayer.setAttribute) modalLayer.setAttribute("data-theme", theme);
        document.body.appendChild(modalLayer);
        return modalLayer;
    }

    /**
     * openDialog({title, subtitle, build(body, api), actions:[{label, kind, onClick(api)}],
     *             wide, onClose})
     * api: {close(), setDirty(), card}
     */
    function openDialog(opts) {
        opts = opts || {};
        var layer = ensureModalLayer();
        var wrap = el("div", "peq-dialog");
        var card = el("div", "peq-card" + (opts.wide ? " wide" : ""));
        var head = el("div", "peq-card-head");
        head.appendChild(el("b", null, opts.title || ""));
        if (opts.subtitle) head.appendChild(el("em", null, opts.subtitle));
        var x = el("button", "peq-x", "✕");
        x.type = "button";
        head.appendChild(x);
        card.appendChild(head);

        var body = el("div", "peq-card-body");
        card.appendChild(body);
        var foot = el("div", "peq-card-foot");
        card.appendChild(foot);
        wrap.appendChild(card);
        layer.appendChild(wrap);
        if (layer.style) layer.style.display = "block";

        card.setAttribute("role", "dialog");
        card.setAttribute("aria-modal", "true");
        card.setAttribute("aria-label", opts.title || "对话框");
        x.setAttribute("aria-label", "关闭对话框");
        var opener = document.activeElement;
        var entry = { wrap: wrap, card: card, closed: false, close: close };
        var note = el("div", "peq-notice");
        note.setAttribute("role", "status");
        card.appendChild(note);
        entry.note = note;
        var api = {
            close: close,
            card: card,
            body: body,
            foot: foot,
            isTop: function () { return modalStack[modalStack.length - 1] === entry; }
        };

        function close() {
            if (entry.closed) return;
            var wasTop = modalStack[modalStack.length - 1] === entry;
            entry.closed = true;
            clearTimeout(note.timer);
            try { wrap.parentNode && wrap.parentNode.removeChild(wrap); } catch (e) { /* ignore */ }
            for (var i = modalStack.length - 1; i >= 0; i--) {
                if (modalStack[i] === entry) { modalStack.splice(i, 1); break; }
            }
            if (!modalStack.length && layer.style) layer.style.display = "none";
            bindKeys();
            if (wasTop) {
                var parent = modalStack[modalStack.length - 1];
                if (opener && opener.isConnected && opener.focus && (!parent || parent.wrap.contains(opener))) opener.focus();
                else if (parent && parent.focus) parent.focus();
            }
            if (typeof opts.onClose === "function") {
                try { opts.onClose(); } catch (e) { /* ignore */ }
            }
        }
        x.addEventListener("click", close);

        if (typeof opts.build === "function") {
            try { opts.build(body, api); } catch (e) {
                body.appendChild(el("div", "peq-danger-note", "界面构建失败：" + (e && e.message)));
            }
        }

        var acts = opts.actions || [];
        for (var i = 0; i < acts.length; i++) {
            (function (a) {
                if (a.spacer) { foot.appendChild(el("div", "peq-spacer")); return; }
                var b = el("button", "peq-btn" + (a.kind ? " " + a.kind : ""), a.label);
                b.type = "button";
                b.addEventListener("click", function () {
                    if (typeof a.onClick === "function") a.onClick(api);
                });
                foot.appendChild(b);
            })(acts[i]);
        }

        modalStack.push(entry);
        entry.focus = function () {
            var field = body.querySelector && body.querySelector("input:not([disabled]),textarea:not([disabled])");
            (field || x).focus();
        };
        entry.focus();
        bindKeys();
        return api;
    }

    /** 二次确认（危险操作统一走这里） */
    function confirmDialog(o) {
        o = o || {};
        return openDialog({
            title: o.title || "请确认",
            subtitle: o.subtitle || "",
            build: function (body) {
                var p = el("div", o.danger ? "peq-danger-note" : "peq-hint", o.message || "");
                body.appendChild(p);
                if (o.detail) body.appendChild(el("div", "peq-hint", o.detail));
            },
            actions: [
                {
                    label: "取消",
                    onClick: function (api) { api.close(); if (o.onCancel) o.onCancel(); }
                },
                {
                    label: o.confirmLabel || "确定",
                    kind: o.danger ? "danger" : "on",
                    onClick: function (api) {
                        api.close();
                        if (o.onConfirm) o.onConfirm();
                    }
                }
            ]
        });
    }

    function promptDialog(o) {
        o = o || {};
        return openDialog({
            title: o.title || "输入",
            subtitle: o.subtitle || "",
            build: function (body, api) {
                if (o.message) body.appendChild(el("p", "peq-hint", o.message));
                var inp = el("input", "peq-input");
                inp.type = "text";
                inp.value = o.value || "";
                inp.setAttribute("placeholder", o.placeholder || "");
                body.appendChild(inp);
                api.input = inp;
                setTimeout(function () {
                    try { if (api.isTop()) { inp.focus(); inp.select(); } } catch (e) { /* ignore */ }
                }, 30);
                inp.addEventListener("keydown", function (ev) {
                    if (ev.key === "Enter" && !ev.isComposing) {
                        ev.preventDefault();
                        api.close();
                        if (o.onSubmit) o.onSubmit(String(inp.value || "").trim());
                    }
                });
            },
            actions: [
                { label: "取消", onClick: function (api) { api.close(); } },
                {
                    label: o.confirmLabel || "确定", kind: "on",
                    onClick: function (api) {
                        var v = api.input ? String(api.input.value || "").trim() : "";
                        api.close();
                        if (o.onSubmit) o.onSubmit(v);
                    }
                }
            ]
        });
    }

    // =====================================================================
    // 键盘
    // =====================================================================
    // The editor and the dialog portal are siblings in wide mode. Only the
    // top dialog participates in hit testing and keyboard navigation.
    function bindKeys() {
        var active = modalStack.length > 0;
        if (root) root.setAttribute("aria-hidden", String(active));
        modalStack.forEach(function (item, index) {
            item.wrap.setAttribute("aria-hidden", String(index < modalStack.length - 1));
        });
        if (!active) {
            if (boundKey) g.removeEventListener("keydown", boundKey, true);
            boundKey = null;
            return;
        }
        if (boundKey || !g.addEventListener) return;
        boundKey = function (ev) {
            var top = modalStack[modalStack.length - 1];
            if (!top || ev.isComposing) return;
            if (ev.key === "Escape") {
                ev.preventDefault();
                ev.stopPropagation();
                top.close();
            } else if (ev.key === "Tab" && top.card.querySelectorAll) {
                var focusable = Array.prototype.filter.call(top.card.querySelectorAll(
                    "button,input,select,textarea,a[href],[tabindex]"), function (n) {
                    return !n.disabled && n.tabIndex >= 0 && n.getClientRects().length;
                });
                var index = focusable.indexOf(document.activeElement);
                if (index < 0 || (ev.shiftKey ? index === 0 : index === focusable.length - 1)) {
                    ev.preventDefault();
                    var target = focusable[ev.shiftKey ? focusable.length - 1 : 0];
                    if (target) target.focus();
                }
            }
        };
        g.addEventListener("keydown", boundKey, true);
    }

    var wide = false, hold = false, showInput = true, inputMeter = null;
    var layoutPending = false, scrollPane = null;
    function getScrollPane() {
        for (var p = hostEl; p && p !== document.body && p.nodeType === 1; p = p.parentNode) {
            if (/(auto|scroll)/.test(g.getComputedStyle(p).overflowY) && p.clientHeight > 200) return p;
        }
        return null;
    }
    function fitPanel() {
        if (!root) return;
        var w = root.clientWidth || 0;
        var layout = "peq-root" + (wide ? " peq-wide" : "");
        // Moving in/out of document.body changes the containing block first.
        if (wide !== (root.className.indexOf("peq-wide") >= 0)) {
            root.className = layout;
            w = root.clientWidth || 0;
        }
        layout += (w && w < 800 ? " peq-compact" : "") + (w && w < 490 ? " peq-small" : "") +
            (w && w < 370 ? " peq-tiny" : "");
        if (root.className.replace(" peq-short", "") !== layout) root.className = layout;
        if (!w || !refs.stage || !root.style.setProperty) return;
        if (!wide) {
            var pane = getScrollPane();
            if (resizeObserver && pane !== scrollPane) {
                if (scrollPane && resizeObserver.unobserve) resizeObserver.unobserve(scrollPane);
                scrollPane = pane;
                if (pane) resizeObserver.observe(pane);
            }
            var available = pane ? pane.clientHeight : (g.innerHeight || 800);
            // 两个取整后的高度相减会把当前画布的亚像素误差带入下一次布局。
            // 只量画布之外的三个 border-box，加上外框和图表分隔线。
            var controls = 3;
            for (var i = 0; i < refs.controls.length; i++) {
                var node = refs.controls[i];
                controls += parseFloat(g.getComputedStyle(node).height) || node.offsetHeight || 0;
            }
            var height = clamp(Math.round(Math.min(w * .66, available - controls - 36)), 252, 780);
            var value = height + "px";
            if (root.style.getPropertyValue("--plot-height") !== value) root.style.setProperty("--plot-height", value);
        }
        if (refs.stage.clientHeight < 385) layout += " peq-short";
        if (root.className !== layout) root.className = layout;
    }
    function toggleWide() {
        if (!root || !hostEl || !document.body || modalStack.length) return;
        wide = !wide;
        if (root.parentNode) root.parentNode.removeChild(root);
        (wide ? document.body : hostEl).appendChild(root);
        fitPanel();
        setIcon(refs.zoom, wide ? "shrink" : "zoom", wide ? "退出全屏" : "全屏");
        refs.zoom.setAttribute("aria-pressed", String(wide));
        if (refs.zoom.focus) refs.zoom.focus();
        onWinResize();
    }
    function releaseInput() {
        if (!inputMeter) return;
        try { inputMeter.src.disconnect(inputMeter.node); } catch (e) {}
        try { inputMeter.node.disconnect(); } catch (e) {}
        inputMeter = null;
    }
    function readInput() {
        var src = X.state.inBus, ctx = X.state.ctx;
        if (!src || !ctx || !X.state.attached) { releaseInput(); return null; }
        try {
            if (!inputMeter || inputMeter.src !== src) {
                releaseInput();
                var node = ctx.createAnalyser();
                node.fftSize = analysisSize(ctx);
                node.smoothingTimeConstant = 0;
                inputMeter = { node: node, src: src, values: new Float32Array(node.frequencyBinCount) };
                src.connect(node);
                if (specSink) node.connect(specSink);
            }
            inputMeter.node.getFloatFrequencyData(inputMeter.values);
            return inputMeter.values;
        } catch (e) { releaseInput(); return null; }
    }

    function onPanelKey(ev) {
        if (!modalStack.length && !ev.defaultPrevented && !ev.isComposing && ev.ctrlKey && !ev.altKey &&
                !/^(INPUT|TEXTAREA|SELECT)$/i.test(ev.target && ev.target.tagName) &&
                !(ev.target && ev.target.isContentEditable) && /^[zy]$/i.test(ev.key)) {
            travel(ev.shiftKey || /^y$/i.test(ev.key) ? 1 : -1);
            ev.preventDefault();
            ev.stopPropagation();
            return;
        }
        if (modalStack.length || ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey || ev.isComposing) return;
        if (ev.key === "Escape" && (editorBand || previewBand)) { closeEditor(); root.focus(); ev.preventDefault(); ev.stopPropagation(); return; }
        if (ev.key === "Escape" && wide) { toggleWide(); ev.preventDefault(); ev.stopPropagation(); return; }
        var tag = (ev.target && ev.target.tagName) ? String(ev.target.tagName).toLowerCase() : "";
        if ((tag === "input" && ev.target !== refs.bypBtn) || tag === "select" || tag === "textarea" || (ev.target && ev.target.isContentEditable)) return;
        var b = selectedBand();
        var handled = true;
        switch (ev.key) {
            case "Delete":
            case "Backspace":
                if (b) removeBand(b);
                break;
            case "b":
            case "B":
                toggleBypass();
                break;
            case "ArrowLeft":
            case "ArrowRight":
                if (b) {
                    var step = ev.shiftKey ? 1.05 : 1.005;
                    b.freq = clamp(Math.round(b.freq * (ev.key === "ArrowLeft" ? 1 / step : step) * 100) / 100, 20, 20000);
                    commit();
                    syncAll();
                }
                break;
            case "ArrowUp":
            case "ArrowDown":
                if (b) {
                    var gstep = ev.shiftKey ? 1 : 0.1;
                    b.gain = clamp(Math.round((b.gain + (ev.key === "ArrowUp" ? gstep : -gstep)) * 10) / 10, -24, 24);
                    commit();
                    syncAll();
                }
                break;
            case "[":
            case "]":
                if (b) {
                    var qf = ev.key === "]" ? 1.08 : 1 / 1.08;
                    b.q = clamp(Math.round(b.q * qf * 100) / 100, 0.1, 24);
                    commit();
                    syncAll();
                }
                break;
            case "a":
            case "A":
                switchAB();
                break;
            default:
                handled = false;
        }
        if (handled) ev.preventDefault();
    }

    // =====================================================================
    // 频段操作
    // =====================================================================
    function addBandAt(freq, gainDb) {
        var st = state();
        if (st.bands.length >= C.MAX_BANDS) {
            flash("最多 " + C.MAX_BANDS + " 个频段");
            return null;
        }
        var nb = C.makeBand(
            clamp(Math.round(freq || 1000), 20, 20000),
            clamp(Math.round((gainDb || 0) * 10) / 10, -24, 24),
            1,
            "peaking"
        );
        st.bands.push(nb);
        st.selected = nb.id;
        closeEditor();
        editorBand = nb.id;
        commit();
        syncAll();
        return nb;
    }

    function removeBand(band) {
        if (!band) return;
        var st = state();
        for (var i = 0; i < st.bands.length; i++) {
            if (st.bands[i].id === band.id) { st.bands.splice(i, 1); break; }
        }
        if (st.selected === band.id) {
            st.selected = st.bands.length ? st.bands[Math.min(i, st.bands.length - 1)].id : null;
        }
        commit();
        syncAll();
    }

    function toggleBypass() {
        var st = state();
        st.bypass = !st.bypass;
        commit();
        syncAll();
    }

    function switchAB() {
        var st = state();
        var other = st.abSlot === "A" ? "B" : "A";
        C.saveAB(st.abSlot);
        if (!st.ab[other]) {
            C.saveAB(other);            // 空槽位：先把当前存进去，避免切过去是空白
        }
        C.loadAB(other);
        resetHistory();
        scheduleSave();
        X.apply();
        syncAll();
        flash("切换到 " + other + " 组");
    }

    function abDialog() {
        var st = state();
        openDialog({
            title: "A/B 对比",
            subtitle: "当前 " + st.abSlot,
            build: function (body) {
                var row = el("div", "peq-list");
                ["A", "B"].forEach(function (slot) {
                    var r = el("div", "peq-row" + (st.abSlot === slot ? " sel" : ""));
                    r.appendChild(el("span", "peq-rname", "槽位 " + slot));
                    var n = st.ab[slot] && st.ab[slot].bands ? st.ab[slot].bands.length : 0;
                    r.appendChild(el("span", "peq-n", n ? n + " 个频段" : "空"));
                    row.appendChild(r);
                });
                body.appendChild(row);
            },
            actions: [
                {
                    label: "复制当前到另一槽位", onClick: function (api) {
                        var other = st.abSlot === "A" ? "B" : "A";
                        C.saveAB(other);
                        api.close();
                        flash("已复制到 " + other);
                    }
                },
                {
                    label: "切换到 A", onClick: function (api) {
                        api.close();
                        if (st.abSlot !== "A") switchAB(); else flash("已在 A 组");
                    }
                },
                {
                    label: "切换到 B", onClick: function (api) {
                        api.close();
                        if (st.abSlot !== "B") switchAB(); else flash("已在 B 组");
                    }
                },
                { label: "关闭", kind: "on", onClick: function (api) { api.close(); } }
            ]
        });
    }

    // =====================================================================
    // 预设：保存 / 载入 / 管理
    // =====================================================================
    function presetLibAvailable() {
        return !!(PZ && C.importPreset && C.listPresets);
    }

    function savePresetFlow() {
        var st = state();
        var cur = st.presetName && st.presetName !== "（未命名）" ? st.presetName : "";
        promptDialog({
            title: "保存预设",
            message: presetLibAvailable() ? "" : "将保存为旧格式",
            value: cur,
            placeholder: "预设名称",
            onSubmit: function (name) {
                if (!name) { flash("预设名不能为空"); return; }
                doSavePreset(name, false);
            }
        });
    }

    function doSavePreset(name, overwrite) {
        var res = C.savePreset(name, C.snapshotBands(), { overwrite: !!overwrite });
        if (res && res.ok) {
            var st = state();
            st.presetName = name;
            C.markDirty();
            scheduleSave();
            syncAll();
            flash("已保存：" + name);
            return;
        }
        if (res && res.reason === "exists") {
            confirmDialog({
                title: "「" + name + "」已存在，保存进去？",
                message: "已有同名预设，覆盖后无法恢复。",
                danger: true,
                confirmLabel: "保存",
                onConfirm: function () { doSavePreset(name, true); }
            });
            return;
        }
        flash("保存失败：" + ((res && res.reason) || "未知原因"));
    }

    function loadPresetByName(name) {
        var ok = C.applyPreset ? C.applyPreset(name) : false;
        if (!ok) { flash("载入失败：" + name); return; }
        resetHistory();
        // core.applyPreset 内部已写好 presetName / baseline / markDirty
        scheduleSave();
        try { X.apply(); } catch (e) { /* ignore */ }
        syncAll();
        flash("已载入：" + name);
    }

    function tagOf(item) {
        if (item.factory) return { cls: "peq-tag f", text: "内置" };
        if (item.source === "autoEQ") return { cls: "peq-tag a", text: "AutoEQ" };
        if (item.source === "migrated") return { cls: "peq-tag m", text: "已迁移" };
        return { cls: "peq-tag", text: "标准" };
    }

    // Selection in the library is private. Only an explicit load touches DSP state.
    function drawPresetPreview(canvas, preset) {
        var dsp = g.FP3PeqDspCore;
        var fs = X.state.ctx ? X.state.ctx.sampleRate : 48000;
        var points = new Float32Array(401), i;
        for (i = 0; i <= 400; i++) points[i] = 20 * Math.pow(1000, i / 400);
        var bands = preset.bands.map(function (b, index) { return dsp.normalizeBand(b, index); });
        var curve = dsp.magnitudeDb(bands, fs, points);
        var range = 6;
        for (i = 0; i <= 400; i++) range = Math.min(48, Math.max(range, Math.ceil(Math.abs(curve[i]) / 6) * 6));
        canvas.width = 880;
        canvas.height = 300;
        var ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.setTransform(2, 0, 0, 2, 0, 0);
        var light = theme === THEME_LIGHT;
        var accent = light ? "#4741a7" : "#ffe379";
        ctx.strokeStyle = light ? "#dce7eb" : "#213445";
        ctx.fillStyle = light ? "#516678" : "#9cb4c9";
        ctx.font = "11px Segoe UI, Microsoft YaHei, sans-serif";
        ctx.beginPath();
        [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].forEach(function (freq) {
            var x = 25 + Math.log(freq / 20) / Math.log(1000) * 390;
            ctx.moveTo(x, 12); ctx.lineTo(x, 124);
            ctx.textAlign = "center";
            ctx.fillText(freq < 1000 ? String(freq) : freq / 1000 + "k", x, 141);
        });
        [12, 40, 68, 96, 124].forEach(function (y) {
            ctx.moveTo(25, y); ctx.lineTo(415, y);
        });
        ctx.stroke();
        ctx.textAlign = "right";
        ctx.fillText("+" + range, 21, 16);
        ctx.fillText("0", 21, 72);
        ctx.fillText("-" + range, 21, 127);
        ctx.beginPath();
        for (i = 0; i <= 400; i++) {
            var y = 68 - clamp(curve[i] / range, -1, 1) * 56;
            if (i) ctx.lineTo(25 + i * 390 / 400, y);
            else ctx.moveTo(25, y);
        }
        ctx.lineWidth = 2;
        ctx.strokeStyle = accent;
        ctx.stroke();
        ctx.lineTo(415, 68); ctx.lineTo(25, 68); ctx.closePath();
        ctx.fillStyle = accent + "22";
        ctx.fill();
    }

    function openPresetManager() {
        if (managerApi) return managerApi;
        var api = openDialog({
            title: "预设库",
            subtitle: presetLibAvailable() ? "AutoEQ / EqualizerAPO" : "预设模块不可用",
            wide: true,
            onClose: function () { if (managerApi === api) managerApi = null; },
            build: function (body, dlg) {
                dlg.card.className += " peq-library";
                var sidebar = el("div", "peq-browser");
                var search = el("input", "peq-input");
                search.type = "text";
                search.setAttribute("placeholder", "搜索名称或来源");
                search.setAttribute("aria-label", "搜索预设");
                sidebar.appendChild(search);
                var filters = el("div", "peq-filters");
                sidebar.appendChild(filters);
                var list = el("div", "peq-results");
                list.setAttribute("role", "listbox");
                list.setAttribute("aria-label", "预设列表");
                sidebar.appendChild(list);
                body.appendChild(sidebar);
                var detail = el("div", "peq-preview");
                body.appendChild(detail);
                var filter = 0, rows = [], items = [], index = -1, chosen = state().presetName;
                var groups = ["全部", "我的", "内置"];
                groups.forEach(function (label, n) {
                    var button = btn(label, "filter-" + n);
                    button.addEventListener("click", function () { filter = n; dlg.refresh(); });
                    filters.appendChild(button);
                });
                function apply() {
                    if (!chosen) return;
                    var name = chosen;
                    function accept() { dlg.close(); loadPresetByName(name); }
                    if (!C.isPresetDirty || !C.isPresetDirty()) { accept(); return; }
                    confirmDialog({
                        title: "载入「" + name + "」？",
                        message: "当前编辑尚未保存，载入后会丢失这些改动。",
                        confirmLabel: "载入", onConfirm: accept
                    });
                }
                function select(n, focus) {
                    if (!items[n]) return;
                    index = n;
                    var item = items[n];
                    chosen = item.name;
                    rows.forEach(function (row, i) {
                        row.className = "peq-row" + (i === n ? " sel" : "");
                        row.setAttribute("aria-selected", String(i === n));
                        row.tabIndex = i === n ? 0 : -1;
                    });
                    if (focus) rows[n].focus();
                    if (rows[n].scrollIntoView) rows[n].scrollIntoView({ block: "nearest" });
                    clearChildren(detail);
                    var preset = C.getPreset(chosen);
                    if (!preset) { detail.appendChild(el("p", "peq-empty", "无法读取预设")); return; }
                    var title = el("div", "peq-detail-title");
                    title.appendChild(el("b", null, item.name));
                    var tag = tagOf(item);
                    title.appendChild(el("span", tag.cls, tag.text));
                    detail.appendChild(title);
                    var meta = el("div", "peq-meta");
                    meta.appendChild(el("span", null, item.bands + " 个频段"));
                    meta.appendChild(el("span", null, "前置增益  " + fmtSigned(item.preamp) + " dB"));
                    detail.appendChild(meta);
                    var chart = el("canvas", "peq-mini");
                    chart.setAttribute("aria-label", "预设频响曲线，横轴频率，纵轴增益");
                    detail.appendChild(chart);
                    drawPresetPreview(chart, preset);
                    chart.title = "频响预览";
                    var ops = el("div", "peq-operations");
                    function action(label, cls, handle) {
                        var b = el("button", "peq-btn " + cls, label);
                        b.type = "button";
                        b.addEventListener("click", handle);
                        ops.appendChild(b);
                    }
                    if (!item.factory) {
                        action("重命名", "", function () { renamePresetFlow(item.name, dlg); });
                        action("保存到此预设", "", function () { overwritePresetFlow(item.name, dlg); });
                    }
                    action("导出", "", function () { exportPresetDialog(item.name); });
                    action("删除", "danger", function () { deletePresetFlow(item.name, dlg); });
                    detail.appendChild(ops);
                    var load = btn("载入预设", "apply-preset", "peq-primary");
                    load.addEventListener("click", apply);
                    detail.appendChild(load);
                }
                function navigate(ev) {
                    if (ev.isComposing || !items.length) return;
                    var next = index;
                    if (ev.key === "ArrowDown") next++;
                    else if (ev.key === "ArrowUp") next--;
                    else if (ev.key === "Enter") { ev.preventDefault(); apply(); return; }
                    else return;
                    ev.preventDefault();
                    ev.stopPropagation();
                    select(clamp(next, 0, items.length - 1), ev.target !== search);
                }
                list.addEventListener("keydown", navigate);
                search.addEventListener("keydown", navigate);
                search.addEventListener("input", function () { dlg.refresh(); });
                dlg.refresh = function (preferred) {
                    if (preferred) { search.value = ""; filter = 0; }
                    var kw = String(search.value || "").trim().toLowerCase();
                    var all = C.listPresets() || [];
                    var counts = [all.length, 0, 0];
                    items = all.filter(function (item) {
                        var group = item.factory ? 2 : 1;
                        counts[group]++;
                        var hay = [item.name, item.desc, item.source, tagOf(item).text].join(" ").toLowerCase();
                        return (!filter || filter === group) && hay.indexOf(kw) !== -1;
                    });
                    groups.forEach(function (label, n) {
                        var b = filters.children[n];
                        b.textContent = label + " " + counts[n];
                        b.setAttribute("aria-pressed", String(filter === n));
                    });
                    clearChildren(list);
                    clearChildren(detail);
                    var initial = 0;
                    rows = items.map(function (item, n) {
                        var row = el("button", "peq-row");
                        row.type = "button";
                        row.setAttribute("role", "option");
                        row.setAttribute("data-preset", item.name);
                        row.setAttribute("title", "双击载入「" + item.name + "」");
                        row.appendChild(el("span", "peq-rname", item.name));
                        if (item.name === state().presetName) row.appendChild(el("span", "peq-current", "当前"));
                        row.appendChild(el("span", "peq-n", item.bands + " 段"));
                        row.addEventListener("click", function () { select(n); });
                        row.addEventListener("dblclick", function () { select(n); apply(); });
                        if (item.name === (preferred || chosen)) initial = n;
                        list.appendChild(row);
                        return row;
                    });
                    if (rows.length) select(initial);
                    else {
                        index = -1;
                        chosen = null;
                        detail.appendChild(el("div", "peq-empty", kw ? "没有匹配的预设，请更换关键词" : "这里还没有预设，可从文件或剪贴板导入"));
                    }
                };
                dlg.refresh();
            },
            actions: [
                { label: "导入文件…", onClick: function () { importFromFile(); } },
                { label: "粘贴导入…", onClick: function () { importFromPaste(); } },
                { label: "导出全部", onClick: function () { exportAll(); } },
                { spacer: true },
                { label: "关闭", onClick: function (a) { a.close(); } }
            ]
        });
        managerApi = api;
        return api;
    }

    function renamePresetFlow(name, dlg) {
        promptDialog({
            title: "重命名预设",
            value: name,
            onSubmit: function (next) {
                if (!next || next === name) return;
                var res = C.renamePreset ? C.renamePreset(name, next) : { ok: false, reason: "unsupported" };
                if (res && res.ok) {
                    flash("已重命名为：" + next);
                    if (dlg && dlg.refresh) dlg.refresh(next);
                    syncAll();
                } else if (res && res.reason === "exists") {
                    confirmDialog({
                        title: "目标名已存在",
                        message: "「" + next + "」已经存在，要覆盖它吗？",
                        danger: true,
                        confirmLabel: "覆盖",
                        onConfirm: function () {
                            var r2 = C.renamePreset(name, next, { overwrite: true });
                            if (r2 && r2.ok) {
                                flash("已覆盖并重命名为：" + next);
                                if (dlg && dlg.refresh) dlg.refresh(next);
                                syncAll();
                            } else {
                                flash("重命名失败");
                            }
                        }
                    });
                } else {
                    flash("重命名失败：" + ((res && res.reason) || ""));
                }
            }
        });
    }

    function overwritePresetFlow(name, dlg) {
        confirmDialog({
            title: "保存到「" + name + "」？",
            message: "将用当前设置覆盖此预设，操作无法撤销。",
            danger: true,
            confirmLabel: "保存",
            onConfirm: function () {
                var res = C.savePreset(name, C.snapshotBands(), { overwrite: true });
                if (res && res.ok) {
                    flash("已保存：" + name);
                    if (dlg && dlg.refresh) dlg.refresh();
                    syncAll();
                } else {
                    flash("保存失败：" + ((res && res.reason) || ""));
                }
            }
        });
    }

    function deletePresetFlow(name, dlg) {
        confirmDialog({
            title: "删除预设「" + name + "」？",
            message: "此操作无法撤销。",
            danger: true,
            confirmLabel: "删除",
            onConfirm: function () {
                var ok = C.deletePreset ? C.deletePreset(name) : false;
                flash(ok ? "已删除：" + name : "删除失败");
                if (dlg && dlg.refresh) dlg.refresh();
                syncAll();
            }
        });
    }

    // ---------------------------------------------------------------
    // 导入 / 导出
    // ---------------------------------------------------------------
    function importFromFile() {
        var inp = document.createElement("input");
        inp.type = "file";
        inp.setAttribute("accept", ".txt,.json,.eq,.csv,.peq,text/plain,application/json");
        inp.style.display = "none";
        (managerApi ? managerApi.body : document.body).appendChild(inp);
        inp.addEventListener("cancel", cleanup);
        inp.addEventListener("change", function () {
            var f = inp.files && inp.files[0];
            if (!f) { cleanup(); return; }
            var baseName = String(f.name || "导入的预设").replace(/\.[^.]+$/, "");
            var FR = g.FileReader || (typeof FileReader !== "undefined" ? FileReader : null);
            if (!FR) { flash("当前环境不支持读取文件，请用「粘贴导入」"); cleanup(); return; }
            var r = new FR();
            r.onload = function () {
                handleImportText(String(r.result || ""), baseName);
                cleanup();
            };
            r.onerror = function () { flash("读取文件失败"); cleanup(); };
            try { r.readAsText(f); } catch (e) { flash("读取文件失败：" + e.message); cleanup(); }
        });
        function cleanup() {
            try { inp.parentNode && inp.parentNode.removeChild(inp); } catch (e) { /* ignore */ }
        }
        try { inp.click(); } catch (e) { flash("无法打开文件选择器，请用「粘贴导入」"); cleanup(); }
    }

    function importFromPaste() {
        openDialog({
            title: "粘贴导入",
            subtitle: "AutoEQ / EqualizerAPO / JSON",
            wide: true,
            build: function (body) {
                var ta = el("textarea", "peq-textarea");
                ta.setAttribute("placeholder", "在此粘贴预设内容…");
                body.appendChild(ta);
                body.__ta = ta;
            },
            actions: [
                { label: "取消", onClick: function (a) { a.close(); } },
                {
                    label: "导入", kind: "on", onClick: function (a) {
                        var ta = a.body.__ta;
                        var text = ta ? String(ta.value || "") : "";
                        if (!text.trim()) { flash("内容为空"); return; }
                        a.close();
                        handleImportText(text, "粘贴的预设");
                    }
                }
            ]
        });
    }

    function handleImportText(text, baseName) {
        if (!presetLibAvailable()) { flash("预设库模块未加载，无法导入"); return; }

        // 先看是不是「导出全部」的 JSON 包
        var bundle = null;
        try {
            var trimmed = String(text).trim();
            if (trimmed.charAt(0) === "{") {
                var obj = JSON.parse(trimmed);
                if (obj && obj.schema === "fp3-peq-preset-bundle" && obj.presets && obj.presets.length) {
                    bundle = obj.presets;
                }
            }
        } catch (e) { bundle = null; }

        if (bundle) {
            confirmDialog({
                title: "导入 " + bundle.length + " 个预设？",
                message: "会逐个导入，重名的自动加序号，不会覆盖现有预设。",
                confirmLabel: "导入",
                onConfirm: function () {
                    var ok = 0;
                    for (var i = 0; i < bundle.length; i++) {
                        var r = C.importPreset(bundle[i], {
                            name: bundle[i] && bundle[i].name ? bundle[i].name : (baseName + " " + (i + 1)),
                            apply: false
                        });
                        if (r && r.ok) ok++;
                    }
                    flash("已导入 " + ok + "/" + bundle.length + " 个预设");
                    refreshManager();
                }
            });
            return;
        }

        var res = C.importPreset(text, { name: baseName, apply: false });
        if (!res || !res.ok) {
            confirmDialog({
                title: "无法识别该预设",
                message: (res && res.error) || "不支持的预设格式",
                confirmLabel: "知道了",
                onConfirm: function () { }
            });
            return;
        }
        if (res.renamed) flash("已导入：" + res.name + "（重名，已加序号）");
        else flash("已导入：" + res.name);
        refreshManager(res.name);
        return res;
    }

    function refreshManager(name) {
        if (managerApi && typeof managerApi.refresh === "function") {
            try { managerApi.refresh(name); } catch (e) { /* ignore */ }
        }
    }

    var managerApi = null;

    function exportName(name) {
        var safe = PZ && PZ.safeFileName ? PZ.safeFileName(name) : String(name).replace(/[\\/:*?"<>|]+/g, "_");
        return safe || "preset";
    }

    function presetTextOf(name) {
        if (!C.exportPresetText) return null;
        try {
            var t = C.exportPresetText(name);
            if (t == null) return null;
            if (typeof t === "string") return t;
            if (t.text != null) return String(t.text);
            return null;
        } catch (e) { return null; }
    }

    function downloadText(fileName, text) {
        try {
            var BlobCtor = g.Blob || (typeof Blob !== "undefined" ? Blob : null);
            var URLCtor = g.URL || (typeof URL !== "undefined" ? URL : null);
            if (!BlobCtor || !URLCtor || !URLCtor.createObjectURL) return false;
            var blob = new BlobCtor([text], { type: "text/plain;charset=utf-8" });
            var url = URLCtor.createObjectURL(blob);
            var a = document.createElement("a");
            a.href = url;
            a.download = fileName;
            a.style.display = "none";
            document.body.appendChild(a);
            a.click();
            setTimeout(function () {
                try { a.parentNode && a.parentNode.removeChild(a); } catch (e) { /* ignore */ }
                try { URLCtor.revokeObjectURL(url); } catch (e) { /* ignore */ }
            }, 4000);
            return true;
        } catch (e) {
            return false;
        }
    }

    function copyText(text) {
        var nav = g.navigator;
        if (nav && nav.clipboard && nav.clipboard.writeText) {
            try {
                nav.clipboard.writeText(text);
                return true;
            } catch (e) { /* fall through */ }
        }
        try {
            var ta = document.createElement("textarea");
            ta.value = text;
            ta.style.position = "fixed";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.select();
            var ok = document.execCommand && document.execCommand("copy");
            document.body.removeChild(ta);
            return !!ok;
        } catch (e) { return false; }
    }

    function exportPresetDialog(name) {
        var text = presetTextOf(name);
        if (!text) { flash("导出失败：预设不存在或缺少模块"); return; }
        var fileName = exportName(name) + ".txt";
        openDialog({
            title: "导出预设",
            subtitle: fileName,
            wide: true,
            build: function (body) {
                var ta = el("textarea", "peq-textarea");
                ta.value = text;
                body.appendChild(ta);
                body.__ta = ta;
            },
            actions: [
                {
                    label: "复制到剪贴板", onClick: function (a) {
                        var ta = a.body.__ta;
                        flash(copyText(ta ? ta.value : text) ? "已复制" : "复制失败，请手动全选复制");
                    }
                },
                {
                    label: "下载 .txt", kind: "on", onClick: function (a) {
                        var ta = a.body.__ta;
                        var ok = downloadText(fileName, ta ? ta.value : text);
                        flash(ok ? "已开始下载：" + fileName : "当前环境不允许下载，请用「复制到剪贴板」");
                    }
                },
                { label: "关闭", onClick: function (a) { a.close(); } }
            ]
        });
    }

    function exportAll() {
        if (!presetLibAvailable()) { flash("预设库模块未加载"); return; }
        var items = C.listPresets() || [];
        var user = [];
        for (var i = 0; i < items.length; i++) if (!items[i].factory) user.push(items[i]);
        if (!user.length) { flash("没有自定义预设可导出"); return; }
        var bundle = { schema: "fp3-peq-preset-bundle", version: 1, app: "frontendplay-parametric-eq", presets: [] };
        for (var k = 0; k < user.length; k++) {
            var p = C.getPreset ? C.getPreset(user[k].name) : null;
            if (p) bundle.presets.push(p);
        }
        var text = JSON.stringify(bundle, null, 2);
        var fileName = "parametric-eq-presets.json";
        openDialog({
            title: "导出全部预设",
            subtitle: user.length + " 个自定义预设",
            wide: true,
            build: function (body) {
                var ta = el("textarea", "peq-textarea");
                ta.value = text;
                body.appendChild(ta);
                body.__ta = ta;
            },
            actions: [
                { label: "复制到剪贴板", onClick: function (a) { flash(copyText(text) ? "已复制" : "复制失败"); } },
                {
                    label: "下载 .json", kind: "on", onClick: function () {
                        flash(downloadText(fileName, text) ? "已开始下载：" + fileName : "当前环境不允许下载，请复制");
                    }
                },
                { label: "关闭", onClick: function (a) { a.close(); } }
            ]
        });
    }

    // =====================================================================
    // 构建界面
    // =====================================================================
    function build() {
        var r = el("div", "peq-root");
        if (r.setAttribute) r.setAttribute("data-theme", theme);

        // ---------------- 头部 ----------------
        var head = el("div", "peq-head");
        var brand = el("div", "peq-brand");
        var emblem = el("span", "peq-emblem");
        [7, 14, 21, 11, 6].forEach(function (height) {
            var line = el("span");
            line.style.height = height + "px";
            emblem.appendChild(line);
        });
        brand.appendChild(emblem);
        brand.appendChild(el("b", null, "NCMParametric"));
        brand.appendChild(el("i", null, "EQ"));
        brand.appendChild(el("span", "peq-ver", "v" + VERSION));
        head.appendChild(brand);

        var pgrp = el("div", "peq-presetgrp");
        var presetBtn = el("button", "peq-preset");
        presetBtn.type = "button";
        presetBtn.setAttribute("data-act", "lib");
        presetBtn.setAttribute("title", "预设库");
        var pname = el("span", "peq-pname", "（未命名）");
        var star = el("span", "peq-star", "•");
        star.setAttribute("title", "有未保存的改动");
        presetBtn.appendChild(el("span", "peq-preset-label", "预设库"));
        presetBtn.appendChild(pname);
        presetBtn.appendChild(star);
        pgrp.appendChild(presetBtn);
        pgrp.appendChild(iconButton("保存预设", "save"));
        presetBtn.appendChild(el("span", "peq-caret", "▾"));
        var actions = el("div", "peq-history");
        var undo = iconButton("撤销  Ctrl+Z", "undo"), redo = iconButton("重做  Ctrl+Y", "redo");
        actions.appendChild(undo);
        actions.appendChild(redo);
        head.appendChild(actions);
        head.appendChild(pgrp);

        var tools = el("div", "peq-graph-tools");
        var output = el("section", "peq-output");
        var outputHead = el("div", "peq-output-head");
        var advanced = el("details", "peq-advanced");
        advanced.appendChild(el("summary", null, "引擎与限幅"));

        var gainWrap = el("div", "peq-gain");
        gainWrap.appendChild(el("span", null, "输出"));
        var gainRange = el("input");
        gainRange.type = "range";
        gainRange.setAttribute("min", "-24");
        gainRange.setAttribute("max", "24");
        gainRange.setAttribute("step", "0.5");
        gainRange.setAttribute("data-act", "outgain");
        gainRange.value = "0";
        gainRange.setAttribute("aria-label", "输出增益（dB）");
        gainRange.setAttribute("title", "输出增益");
        var gainVal = el("b", null, "0.0 dB");
        gainWrap.appendChild(gainRange);
        gainWrap.appendChild(gainVal);
        outputHead.appendChild(gainWrap);
        var autoBtn = btn("自动余量", "auto-gain", "peq-auto");
        autoBtn.setAttribute("title", "自动预留 1 dB 余量");
        outputHead.appendChild(autoBtn);

        var engineSel = el("select", "peq-sel");
        engineSel.setAttribute("data-act", "engine");
        engineSel.setAttribute("title", "处理引擎");
        [["auto", "自动（推荐）"], ["worklet", "AudioWorklet"], ["native", "原生 Biquad"]].forEach(function (o) {
            var op = el("option", null, o[1]);
            op.setAttribute("value", o[0]);
            engineSel.appendChild(op);
        });
        var engineField = labeled("处理引擎", engineSel);

        var specBtn = btn("输出频谱", "spec", "on");
        specBtn.setAttribute("title", "显示/隐藏实时频谱");
        tools.appendChild(specBtn);
        var abBtn = btn("A / B", "ab");
        abBtn.setAttribute("title", "切换 A/B");
        var compareBtn = iconButton("对比设置", "ab-settings", "settings");
        var bypass = el("label", "peq-bypass");
        bypass.title = "旁路  B";
        var bypBtn = el("input");
        bypBtn.type = "checkbox";
        bypBtn.setAttribute("data-act", "bypass");
        bypBtn.setAttribute("aria-label", "旁路");
        bypBtn.setAttribute("aria-keyshortcuts", "B");
        bypass.appendChild(bypBtn);
        bypass.appendChild(el("i"));
        bypass.appendChild(el("span", null, "旁路"));
        var themeBtn = iconButton("主题", "theme", "light");
        var zoom = iconButton("全屏", "zoom");
        var tools2 = el("div", "peq-tools2");
        tools2.appendChild(abBtn);
        tools2.appendChild(compareBtn);
        head.appendChild(tools2);
        var headActions = el("div", "peq-head-actions");
        headActions.appendChild(bypass);
        headActions.appendChild(themeBtn);
        headActions.appendChild(zoom);
        head.appendChild(headActions);
        var inputBtn = btn("输入对照", "input-spectrum");
        inputBtn.setAttribute("title", "叠加均衡处理前的频谱");
        tools.appendChild(inputBtn);
        var holdBtn = btn("冻结", "freeze");
        tools.appendChild(holdBtn);
        var scale = el("div", "peq-scale");
        scale.setAttribute("role", "group");
        scale.setAttribute("aria-label", "增益显示范围");
        scale.appendChild(el("span", null, "±"));
        var rail = el("div", "peq-steps");
        var scaleChoices = [6, 12, 24].map(function (value) {
            var choice = btn(String(value), "scale-" + value);
            choice.setAttribute("aria-label", "±" + value + " dB");
            choice.setAttribute("aria-pressed", String(value === 24));
            rail.appendChild(choice);
            return choice;
        });
        scale.appendChild(rail);
        scale.appendChild(el("span", null, "dB"));
        r.appendChild(head);

        // ---------------- 画布 ----------------
        var graph = el("section", "peq-graph");
        var stage = el("div", "peq-stage");
        var cv = el("canvas", "peq-canvas");
        stage.appendChild(cv);
        var bar = el("div", "peq-plot-bar");
        bar.appendChild(scale);
        bar.appendChild(tools);
        stage.appendChild(bar);

        // 电平表：一个大表框内分左右两个声道，dB 刻度显示在条前面
        var meters = el("div", "peq-meters");
        var vuScale = el("div", "peq-vu-scale");
        meters.appendChild(vuScale);
        var mL = meterRow("L");
        var mR = meterRow("R");
        meters.appendChild(mL.row);
        meters.appendChild(mR.row);
        var VU_TICKS = [3, 0, -6, -12, -18, -24, -30, -36, -42, -48, -54, -60];
        for (var vti = 0; vti < VU_TICKS.length; vti++) {
            var vdb = VU_TICKS[vti];
            var vt = el("span", "peq-vu-tick");
            vt.appendChild(el("i"));
            vt.appendChild(el("em", null, vdb === 3 ? "+3" : String(vdb)));
            vt.style.bottom = (clamp((vdb - LVL_FLOOR) / (LVL_TOP - LVL_FLOOR), 0, 1) * 100).toFixed(2) + "%";
            vuScale.appendChild(vt);
        }

        var sideM = el("div", "peq-sidem");
        sideM.appendChild(meters);
        var mNum = el("span", "peq-mnum", "");
        var mNumTxt = el("b", null, "-∞");
        mNum.appendChild(mNumTxt);
        sideM.appendChild(mNum);
        sideM.setAttribute("title", "输出电平（左/右声道，峰值，dBFS）");
        stage.appendChild(sideM);
        graph.appendChild(stage);
        var legend = el("div", "peq-legend");
        var signalInfo = el("span", "peq-signalInfo");
        legend.appendChild(signalInfo);
        r.appendChild(graph);

        // ---------------- inspector ----------------
        var ins = el("div", "peq-ins");

        var strip = el("div", "peq-bandstrip");
        var chipRow = el("div", "peq-chiprow");
        var chips = el("div", "peq-chips");
        chipRow.appendChild(chips);

        var chevBtn = el("button", "peq-chevbtn");
        chevBtn.type = "button";
        chevBtn.setAttribute("data-act", "bandlist");
        chevBtn.setAttribute("aria-expanded", "false");
        chevBtn.setAttribute("title", "展开 / 收起频段参数");
        chevBtn.textContent = "频段表";
        chipRow.appendChild(chevBtn);
        var bandList = el("div", "peq-bandlist");
        strip.appendChild(chipRow);
        strip.appendChild(bandList);
        ins.appendChild(strip);

        var fields = el("div", "peq-fields");
        var typeSel = el("select", "peq-sel");
        typeSel.setAttribute("data-act", "type");
        TYPE_CHOICES.forEach(function (t) {
            var op = el("option", null, t[1]);
            op.setAttribute("value", t[0]);
            typeSel.appendChild(op);
        });
        typeSel.setAttribute("aria-label", "滤波器");
        var freqIn = numberInput("freq", "1", "20", "20000");
        var gainIn = numberInput("gain", "0.1", "-24", "24");
        var qIn = numberInput("q", "0.01", "0.1", "24");
        var freqWrap = dialField("频率 · Hz", freqIn, "freq", 20, 20000, 1000);
        var gainField = dialField("增益 · dB", gainIn, "gain", -24, 24, 0);
        var qWrap = dialField("Q", qIn, "q", 0.1, 24, 1);
        fields.appendChild(freqWrap);
        fields.appendChild(gainField);
        fields.appendChild(qWrap);

        var slopeSel = el("select", "peq-sel");
        slopeSel.setAttribute("data-act", "slope");
        [12, 24, 36, 48].forEach(function (s) {
            var op = el("option", null, s + " dB/oct");
            op.setAttribute("value", String(s));
            slopeSel.appendChild(op);
        });
        var slopeWrap = dialField("斜率", slopeSel, "slope", 12, 48, 12);
        fields.appendChild(slopeWrap);

        var enBtn = el("button", "peq-tbtn", "启用");
        enBtn.type = "button";
        enBtn.setAttribute("data-act", "enable");


        var delBtn = iconButton("删除频段", "band-del", "trash");


        var editor = el("section", "peq-float");
        editor.hidden = true;
        var cardHead = el("header");
        cardHead.setAttribute("data-drag-handle", "1");
        cardHead.setAttribute("title", "拖动移动面板");
        var bandTitle = el("strong");

        var close = btn("×", "close-editor");
        close.setAttribute("aria-label", "收起频段编辑器");
        cardHead.appendChild(bandTitle);
        cardHead.appendChild(typeSel);
        cardHead.appendChild(enBtn);
        cardHead.appendChild(delBtn);
        cardHead.appendChild(close);
        editor.appendChild(cardHead);
        editor.appendChild(fields);
        stage.appendChild(editor);

        r.appendChild(ins);

        // ---------------- 输出级（4.0.0）：峰值限幅 ----------------
        // 静态 autoGain 只能按曲线峰值一次性让出余量，管不住瞬态与鼓点；
        // 原生压缩器只提供近似保护，不能保证绝对峰值上限。
        var limRow = el("div", "peq-limrow");
        var limBtn = el("button", "peq-tbtn", "限幅");
        limBtn.type = "button";
        limBtn.setAttribute("data-act", "limit-toggle");
        limBtn.setAttribute("title", "原生引擎使用压缩器近似限幅，Worklet 使用采样峰值限幅");
        limRow.appendChild(limBtn);

        var ceilIn = numberInput("limit-ceil", "0.1", "-12", "0");
        limRow.appendChild(labeled("天花板", ceilIn, "dBFS"));

        var limRelIn = numberInput("limit-rel", "10", "10", "1000");
        limRow.appendChild(labeled("释放", limRelIn, "ms"));

        // 4.2.0：电平表已搬到画布右侧走道（见 stage 那段），这里只留一句提示。
        var limHint = el("span", "peq-limhint", "");
        limRow.appendChild(limHint);
        advanced.appendChild(engineField);
        advanced.appendChild(limRow);

        // ---------------- 页脚 ----------------
        var foot = el("div", "peq-foot");
        var dot = el("span", "peq-dot");
        var statusTxt = el("span", null, "初始化…");
        var flashTxt = el("span", "peq-flash", "");
        var statusPill = el("div", "peq-status");
        statusPill.appendChild(dot);
        statusPill.appendChild(statusTxt);
        foot.appendChild(statusPill);
        foot.appendChild(legend);
        stage.appendChild(flashTxt);
        var links = el("div", "peq-links");
        links.appendChild(linkButton("源码仓库", REPO_URL));
        links.appendChild(linkButton("问题反馈", FEEDBACK_URL));
        foot.appendChild(links);
        output.appendChild(foot);
        output.appendChild(outputHead);
        output.appendChild(advanced);
        r.appendChild(output);

        refs = {
            root: r,
            controls: [head, ins, output],
            presetName: pname,
            star: star,
            gainRange: gainRange,
            gainVal: gainVal,
            engineSel: engineSel,
            undo: undo, redo: redo,
            specBtn: specBtn, zoom: zoom, autoBtn: autoBtn, signalInfo: signalInfo,
            holdBtn: holdBtn, inputBtn: inputBtn, scaleChoices: scaleChoices, rail: rail,
            abBtn: abBtn,
            bypBtn: bypBtn,
            themeBtn: themeBtn,
            editor: editor, bandTitle: bandTitle,
            editorHead: cardHead,
            stage: stage,
            canvas: cv,
            chips: chips,
            strip: strip,
            fields: fields,
            bandToggle: chevBtn,
            bandList: bandList,
            limBtn: limBtn,
            limCeil: ceilIn,
            limRel: limRelIn,
            meters: meters,
            mNum: mNum,
            mNumTxt: mNumTxt,
            mL: mL,
            mR: mR,
            limHint: limHint,
            typeSel: typeSel,
            freqIn: freqIn,
            gainIn: gainIn,
            qIn: qIn,
            dials: [freqWrap, gainField, qWrap, slopeWrap],
            qWrap: qWrap,
            slopeSel: slopeSel,
            slopeWrap: slopeWrap,
            enBtn: enBtn,
            dot: dot,
            status: statusTxt,
            flash: flashTxt
        };
        return r;
    }

    // =====================================================================
    // 频段列表（收起=色块，展开=一行一行的 EQ）
    // =====================================================================
    function toggleBandList(force) {
        bandListOpen = force == null ? !bandListOpen : !!force;
        if (refs.strip) refs.strip.className = "peq-bandstrip" + (bandListOpen ? " open" : "");
        if (refs.bandList) {
            refs.bandList.className = "peq-bandlist" + (bandListOpen ? " open" : "");
            // 内联 display 兜底：老 CEF / 测试沙箱不一定会算 CSS 类，行为仍要确定
            refs.bandList.style.display = bandListOpen ? "flex" : "none";
        }
        if (refs.bandToggle) {
            refs.bandToggle.setAttribute("aria-expanded", String(bandListOpen));
            refs.bandToggle.title = bandListOpen ? "收起频段表" : "展开频段表";
        }
        if (bandListOpen) renderBandRows(state());
        else if (refs.bandList) { clearChildren(refs.bandList); }
        // 展开时把选中的那一行滚进视野
        if (bandListOpen && refs.bandList) {
            var sel = refs.bandList.querySelector ? refs.bandList.querySelector(".peq-bandrow.sel") : null;
            if (sel && sel.scrollIntoView) {
                try { sel.scrollIntoView({ block: "nearest" }); } catch (e) { /* 老 CEF 忽略 */ }
            }
        }
        return bandListOpen;
    }

    // 行的类型下拉用短标签（长标签会把一行撑爆）
    var ROW_TYPE_LABELS = [
        ["peaking", "峰值"],
        ["lowshelf", "低架"],
        ["highshelf", "高架"],
        ["lowpass", "低通"],
        ["highpass", "高通"],
        ["notch", "陷波"],
        ["bandpass", "带通"],
        ["tilt", "倾斜"]
    ];

    function isCutType(type) {
        return type === "lowpass" || type === "highpass";
    }

    function rowNumberInput(act, bandId, value, step, min, max, extraClass) {
        var i = el("input", "peq-brow-in" + (extraClass ? " " + extraClass : ""));
        i.type = "number";
        i.setAttribute("data-act", act);
        i.setAttribute("data-band", bandId);
        i.setAttribute("step", step);
        i.setAttribute("min", min);
        i.setAttribute("max", max);
        i.value = value;
        return i;
    }

    function renderBandRows(st) {
        var list = refs.bandList;
        if (!list) return;
        var opened = Object.create(null);
        for (var j = 0; j < list.children.length; j++) {
            var old = list.children[j];
            if (old.open) opened[old.getAttribute("data-band")] = true;
        }
        clearChildren(list);
        if (!st || !st.bands) return;
        for (var i = 0; i < st.bands.length; i++) {
            (function (band, idx) {
                var isSel = band.id === st.selected;
                var off = band.enabled === false;
                var cut = isCutType(band.type);
                var row = el("details", "peq-bandrow" + (isSel ? " sel" : "") + (off ? " off" : ""));
                row.setAttribute("data-band", band.id);

                row.open = !!opened[band.id];
                var summary = el("summary", null, "频段 " + (idx + 1) + " · " + PL.fmtFreq(band.freq) + " · " + fmtSigned(band.gain) + " dB");
                row.appendChild(summary);
                var dot = el("span", "peq-brow-dot");
                dot.style.background = C.colorOf(band, idx);
                row.appendChild(dot);
                row.appendChild(el("span", "peq-brow-n", String(idx + 1)));

                // 类型：直接在这里改
                var tsel = el("select", "peq-brow-sel");
                tsel.setAttribute("data-act", "brow-type");
                tsel.setAttribute("data-band", band.id);
                tsel.setAttribute("title", "这一段是哪种滤波器");
                for (var ti = 0; ti < ROW_TYPE_LABELS.length; ti++) {
                    var op = el("option", null, ROW_TYPE_LABELS[ti][1]);
                    op.setAttribute("value", ROW_TYPE_LABELS[ti][0]);
                    tsel.appendChild(op);
                }
                tsel.value = band.type;
                row.appendChild(tsel);

                // 频率
                row.appendChild(rowNumberInput("brow-freq", band.id,
                    String(Math.round(band.freq * 100) / 100), "1", "20", "20000", null));

                // 增益（cut 型没有增益，改成斜率）
                if (cut) {
                    var ssel = el("select", "peq-brow-sel");
                    ssel.setAttribute("data-act", "brow-slope");
                    ssel.setAttribute("data-band", band.id);
                    ssel.setAttribute("title", "每倍频衰减多少 dB");
                    [12, 24, 36, 48].forEach(function (s) {
                        var sop = el("option", null, s + "dB");
                        sop.setAttribute("value", String(s));
                        ssel.appendChild(sop);
                    });
                    ssel.value = String(band.slope || 12);
                    row.appendChild(ssel);
                } else {
                    row.appendChild(rowNumberInput("brow-gain", band.id,
                        String(Math.round(band.gain * 10) / 10), "0.1", "-24", "24", "g"));
                    // Q
                    row.appendChild(rowNumberInput("brow-q", band.id,
                        String(Math.round(band.q * 100) / 100), "0.01", "0.1", "24", "q"));
                }

                row.appendChild(el("span", "peq-brow-sp"));

                var en = el("button", "peq-brow-btn", off ? "○" : "●");
                en.type = "button";
                en.setAttribute("data-act", "brow-enable");
                en.setAttribute("data-band", band.id);
                en.setAttribute("title", off ? "启用这一段" : "禁用这一段");
                row.appendChild(en);

                var del = el("button", "peq-brow-btn del", "×");
                del.type = "button";
                del.setAttribute("data-act", "brow-del");
                del.setAttribute("data-band", band.id);
                del.setAttribute("title", "删除这一段");
                row.appendChild(del);

                row.addEventListener("click", function (ev) {
                    var t = ev && ev.target;
                    if (t && t.getAttribute && t.getAttribute("data-act")) return;   // 控件交给委托处理器
                    selectRow(band.id);
                });

                list.appendChild(row);
            })(st.bands[i], i);
        }
    }

    /** 选中某一段：只刷 class，不重建 DOM（否则正在编辑的输入框会失焦） */
    function selectRow(id) {
        var st = state();
        if (!st) return;
        if (st.selected !== id) {
            st.selected = id;
            commit(false);
        }
        paintSelection(st);
        syncInspector(selectedBand());
    }

    function paintSelection(st) {
        if (!st) return;
        var i, kids;
        if (refs.bandList && refs.bandList.children) {
            kids = refs.bandList.children;
            for (i = 0; i < kids.length; i++) {
                var re = kids[i];
                if (!re || !re.getAttribute) continue;
                var b = findBand(re.getAttribute("data-band"));
                var cls = "peq-bandrow";
                if (b && b.id === st.selected) cls += " sel";
                if (b && b.enabled === false) cls += " off";
                re.className = cls;
            }
        }
        if (refs.chips && refs.chips.children) {
            kids = refs.chips.children;
            for (i = 0; i < kids.length; i++) {
                var ce = kids[i];
                if (!ce || !ce.getAttribute) continue;
                if (ce.getAttribute("data-band") == null) continue;
                ce.setAttribute("aria-pressed", String(st.bands[i].id === st.selected));
                ce.className = "peq-chip" + (st.bands[i] && st.bands[i].id === st.selected ? " sel" : "")
                    + (st.bands[i] && st.bands[i].enabled === false ? " off" : "");
            }
        }
    }

    // 输出电平表（4.1.0）
    // 与 GR 不同，电平是「你实际听到的输出有多大」，跟限幅开不开无关，
    // 所以它每帧都更新（读时域峰值，比 FFT 便宜得多）。
    var LVL_FLOOR = -60;             // 表盘下限 dBFS
    var LVL_TOP = 3;                 // VU 表盘上限 dBFS
    var LVL_RELEASE = 26;            // 每秒回落 dB
    var LVL_HOLD_MS = 1200;          // 峰值保持时长
    var lvl = { l: LVL_FLOOR, r: LVL_FLOOR, pl: LVL_FLOOR, pr: LVL_FLOOR, plAt: 0, prAt: 0, lastAt: 0, peak: LVL_FLOOR };
    var lvlBuf = null;

    function levelTap() {
        var dsp = X.state;
        var src = dsp && dsp.outBus;
        var ctx = src && (src.context || dsp.ctx);
        if (!ctx || !src || !ctx.createAnalyser) {
            if (lvlSrc) releaseLevelTap();
            return null;
        }
        var epoch = dsp.meterTapEpoch || 0;
        if (lvlSrc === src && lvlL && tapEpoch === epoch) return lvlTaps;
        tapEpoch = epoch;
        releaseLevelTap();

        function mkAnalyser() {
            var an = ctx.createAnalyser();
            if (an.fftSize !== undefined) an.fftSize = 1024;   // 21ms 窗口：够抓鼓点，也不拖尾
            if (an.smoothingTimeConstant !== undefined) an.smoothingTimeConstant = 0;
            return an;
        }
        lvlSrc = src;
        try {
            lvlSink = ctx.createGain();
            lvlSink.gain.value = 0;
            lvlSink.connect(ctx.destination);
            lvlL = mkAnalyser();
            lvlL.connect(lvlSink);
            lvlMono = true;
            if (ctx.createChannelSplitter) {
                try {
                    lvlSplit = ctx.createChannelSplitter(2);
                    lvlR = mkAnalyser();
                    lvlR.connect(lvlSink);
                    lvlSplit.connect(lvlL, 0);
                    lvlSplit.connect(lvlR, 1);
                    src.connect(lvlSplit);
                    lvlMono = false;
                } catch (splitError) {
                    if (lvlSplit) lvlSplit.disconnect();
                    if (lvlR) lvlR.disconnect();
                    lvlSplit = lvlR = null;
                }
            }
            if (lvlMono) src.connect(lvlL);
            lvlTaps = { l: lvlL, r: lvlR, mono: lvlMono };
            return lvlTaps;
        } catch (e) {
            releaseLevelTap();
            return null;
        }
    }

    function releaseLevelTap() {
        try { if (lvlSrc && (lvlSplit || lvlL)) lvlSrc.disconnect(lvlSplit || lvlL); } catch (e) { /* already detached */ }
        try { if (lvlSink) lvlSink.disconnect(); } catch (e) { /* already detached */ }
        lvlSink = null;
        try { if (lvlSplit) lvlSplit.disconnect(); } catch (e) { /* ignore */ }
        try { if (lvlL) lvlL.disconnect(); } catch (e2) { /* ignore */ }
        try { if (lvlR) lvlR.disconnect(); } catch (e3) { /* ignore */ }
        lvlSplit = null;
        lvlL = null;
        lvlR = null;
        lvlSrc = null;
        lvlTaps = null;
        lvlBuf = null;
    }

    function peakDb(an) {
        if (!an) return null;
        var n = an.fftSize || 1024;
        if (!lvlBuf || lvlBuf.length !== n) lvlBuf = new Float32Array(n);
        try {
            if (!an.getFloatTimeDomainData) return null;
            an.getFloatTimeDomainData(lvlBuf);
        } catch (e) { return null; }
        var p = 0;
        for (var i = 0; i < n; i++) {
            var v = lvlBuf[i] < 0 ? -lvlBuf[i] : lvlBuf[i];
            if (v > p) p = v;
        }
        return p > 0 ? 20 * Math.log(p) / Math.LN10 : LVL_FLOOR;
    }

    function paintLevels(nowMs) {
        if (!refs.mL || !refs.mR) return;
        var t = levelTap();
        var dt = lvl.lastAt ? Math.min(0.2, (nowMs - lvl.lastAt) / 1000) : 0.016;
        lvl.lastAt = nowMs;

        var pl = t ? peakDb(t.l) : null;
        var pr = t && t.r ? peakDb(t.r) : pl;
        if (pl == null) pl = LVL_FLOOR;
        if (pr == null) pr = pl;

        // 起音立刻跟上，回落按固定斜率（和常规表的 VU/峰值模式一个手感）
        lvl.l = Math.max(pl, lvl.l - LVL_RELEASE * dt);
        lvl.r = Math.max(pr, lvl.r - LVL_RELEASE * dt);
        if (lvl.l < LVL_FLOOR) lvl.l = LVL_FLOOR;
        if (lvl.r < LVL_FLOOR) lvl.r = LVL_FLOOR;

        if (pl >= lvl.pl || nowMs - lvl.plAt > LVL_HOLD_MS) {
            if (pl >= lvl.pl) { lvl.pl = pl; lvl.plAt = nowMs; }
            else if (nowMs - lvl.plAt > LVL_HOLD_MS) lvl.pl = Math.max(lvl.l, lvl.pl - LVL_RELEASE * dt);
        }
        if (pr >= lvl.pr || nowMs - lvl.prAt > LVL_HOLD_MS) {
            if (pr >= lvl.pr) { lvl.pr = pr; lvl.prAt = nowMs; }
            else if (nowMs - lvl.prAt > LVL_HOLD_MS) lvl.pr = Math.max(lvl.r, lvl.pr - LVL_RELEASE * dt);
        }

        function norm(db) { return clamp((db - LVL_FLOOR) / (LVL_TOP - LVL_FLOOR), 0, 1); }
        paintBar(refs.mL, norm(lvl.l), norm(lvl.pl));
        paintBar(refs.mR, norm(lvl.r), norm(lvl.pr));

        var peak = Math.max(lvl.pl, lvl.pr);
        if (refs.mNumTxt) {
            refs.mNumTxt.textContent = peak <= LVL_FLOOR + 0.5 ? "-∞" : peak.toFixed(1);
        }
    }

    function paintBar(m, level, hold) {
        if (!m || !m.fill) return;
        // 4.2.0：竖表——填充用 height（从底往上长），峰值保持线用 bottom
        m.fill.style.height = (level * 100).toFixed(1) + "%";
        if (level > 0) m.fill.style.backgroundSize = "100% " + (100 / level).toFixed(1) + "%";
        if (m.hold) {
            m.hold.style.bottom = (hold * 100).toFixed(1) + "%";
            m.bar.className = m.bar.className.replace(" act", "") + (hold > 0.02 ? " act" : "");
        }
    }

    // The dial and its numeric input share one value and one undo checkpoint per drag.
    function dialField(label, input, key, min, max, initial) {
        var box = el("div", "peq-field");
        var dial = el("div", "peq-dial");
        var log = key === "freq" || key === "q";
        function norm(v) { return log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min); }
        input.setAttribute("aria-label", label);
        dial.setAttribute("data-dial", key);
        dial.setAttribute("aria-hidden", "true");
        box.appendChild(el("span", null, label));
        box.appendChild(dial);
        box.appendChild(input);
        box.paint = function (b) {
            var pos = clamp(norm(b[key]), 0, 1);
            var origin = key === "gain" ? .5 : 0;
            dial.setAttribute("aria-disabled", String(!!input.disabled));
            var css = dial.style;
            if (!css.setProperty) return;
            css.setProperty("--angle", (280 * pos - 140) + "deg");
            css.setProperty("--arc-start", (80 + 280 * Math.min(origin, pos)) + "deg");
            css.setProperty("--arc-end", (80 + 280 * Math.max(origin, pos)) + "deg");
        };
        function change(v) {
            var b = selectedBand();
            if (!b || input.disabled) return;
            b[key] = clamp(key === "slope" ? Math.round(v / 12) * 12 :
                key === "gain" ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100, min, max);
            commit();
            syncFieldsOnly();
            if (key === "slope") input.value = String(b.slope);
        }
        dial.addEventListener("pointerdown", function (ev) {
            var b = selectedBand();
            if (ev.button !== 0 || !b || drag || input.disabled) return;
            ev.preventDefault();
            if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
            refs.editor.setAttribute("data-phase", "dial");
            drag = { mode: "dial", dial: dial, id: b.id, startY: ev.clientY, value: norm(b[key]) };
            if (dial.setPointerCapture) dial.setPointerCapture(ev.pointerId);
        });
        dial.addEventListener("pointermove", function (ev) {
            if (!drag || drag.dial !== dial) return;
            var pos = clamp(drag.value + (drag.startY - ev.clientY) / (ev.shiftKey ? 900 : 180), 0, 1);
            change(log ? min * Math.pow(max / min, pos) : min + (max - min) * pos);
        });
        function end() {
            if (!drag || drag.dial !== dial) return;
            drag = null;
            refs.editor.setAttribute("data-phase", "idle");
            checkpoint();
            syncAll();
        }
        ["pointerup", "pointercancel", "lostpointercapture"].forEach(function (name) { dial.addEventListener(name, end); });
        dial.addEventListener("dblclick", function () { change(initial); syncAll(); });
        return box;
    }

    function paintDials(b) {
        if (!b || !refs.dials) return;
        refs.dials.forEach(function (field) { field.paint(b); });
    }

    function labeled(labelText, input, unit) {
        return labeledEl(el("span", null, labelText), input, unit);
    }
    function labeledEl(labelSpan, input, unit) {
        var w = el("label", "peq-field");
        w.appendChild(labelSpan);
        w.appendChild(input);
        if (unit) w.appendChild(el("em", null, unit));
        return w;
    }

    function numberInput(act, step, min, max) {
        var i = el("input");
        i.type = "number";
        i.setAttribute("data-act", act);
        i.setAttribute("step", step);
        i.setAttribute("min", min);
        i.setAttribute("max", max);
        return i;
    }

    /** 电平表的一行：条（i=填充，b=峰值保持线）+ 声道标签 */
    function meterRow(tag) {
        var row = el("div", "peq-mrow");
        var bar = el("span", "peq-mbar");
        var fill = el("i");
        var hold = el("b");
        bar.appendChild(fill);
        bar.appendChild(hold);
        // 4.2.0 竖表：条在上、标签在下（横排时代是"标签在左、条在右"）
        row.appendChild(bar);
        row.appendChild(el("span", "peq-mtag", tag));
        return { row: row, bar: bar, fill: fill, hold: hold };
    }

    // =====================================================================
    // 同步界面 ←→ 状态
    // =====================================================================
    function syncAll() {
        if (!root) return;
        var st = state();
        var b = selectedBand();

        if (refs.presetName) refs.presetName.textContent = st.presetName || "（未命名）";
        if (refs.star) refs.star.className = "peq-star" + (st.presetDirty !== false && C.isPresetDirty && C.isPresetDirty() ? " on" : "");
        if (refs.gainRange) refs.gainRange.value = String(st.outputGain || 0);
        paintGain(st.outputGain || 0);
        if (refs.gainVal) refs.gainVal.textContent = fmtSigned(st.outputGain || 0) + " dB";
        if (refs.engineSel) refs.engineSel.value = st.engine || "auto";
        refs.bypBtn.checked = !!st.bypass;
        if (refs.specBtn) {
            refs.specBtn.className = "peq-btn" + (st.spectrumEnabled !== false ? " on" : "");
            refs.specBtn.setAttribute("aria-pressed", String(st.spectrumEnabled !== false));
        }
        var specOn = st.spectrumEnabled !== false;
        refs.holdBtn.disabled = !specOn;
        refs.holdBtn.textContent = hold ? "继续" : "冻结";
        [[refs.autoBtn, st.autoGain], [refs.holdBtn, hold], [refs.inputBtn, showInput && specOn]].forEach(function (pair) {
            pair[0].setAttribute("aria-pressed", String(!!pair[1]));
            pair[0].className = "peq-btn" + (pair[0] === refs.autoBtn ? " peq-auto" : "") + (pair[1] ? " on" : "");
        });
        updateStatus();
        if (refs.abBtn) {
            var slot = st.abSlot || "A";
            refs.abBtn.setAttribute("aria-label", "A/B · " + slot);
            clearChildren(refs.abBtn);
            refs.abBtn.textContent = "";
            refs.abBtn.appendChild(el("span", slot === "A" ? "peq-active" : "", "A"));
            refs.abBtn.appendChild(el("span", null, "/"));
            refs.abBtn.appendChild(el("span", slot === "B" ? "peq-active" : "", "B"));
        }

        // 输出级（4.0.0）
        var lim = st.limiter || {};
        if (refs.limBtn) {
            refs.limBtn.className = "peq-tbtn" + (lim.enabled ? " on" : "");
            refs.limBtn.textContent = lim.enabled ? "限幅已开启" : "限幅已关闭";
            refs.limBtn.setAttribute("aria-pressed", String(!!lim.enabled));
        }
        refs.limCeil.disabled = refs.limRel.disabled = !lim.enabled;
        if (refs.limCeil && document.activeElement !== refs.limCeil) {
            refs.limCeil.value = String(lim.ceilingDb == null ? -1 : lim.ceilingDb);
        }
        if (refs.limRel && document.activeElement !== refs.limRel) {
            refs.limRel.value = String(lim.releaseMs == null ? 80 : lim.releaseMs);
        }
        var degradedNative = X.state && X.state.mode === "native";
        if (refs.limHint) {
            refs.limHint.textContent = lim.enabled
                ? (degradedNative ? "原生压缩器近似限幅" : "")
                : "";
        }

        // 频段 chips
        if (refs.chips) {
            clearChildren(refs.chips);
            for (var i = 0; i < st.bands.length; i++) {
                (function (band, idx) {
                    var c = el("button", "peq-chip" + (band.id === st.selected ? " sel" : "")
                        + (band.enabled === false ? " off" : ""), String(idx + 1));
                    c.type = "button";
                    if (c.style.setProperty) c.style.setProperty("--band", C.colorOf(band, idx));
                    c.setAttribute("data-band", band.id);
                    c.setAttribute("aria-label", "选择频段 " + (idx + 1));
                    c.setAttribute("aria-pressed", String(band.id === st.selected));
                    c.setAttribute("title", (PL && PL.fmtFreq ? PL.fmtFreq(band.freq) : band.freq + " Hz") + " · " + fmtSigned(band.gain) + " dB");
                    c.addEventListener("click", function () {
                        if (editorBand === band.id) closeEditor();
                        else openEditor(band);
                    });
                    refs.chips.appendChild(c);
                })(st.bands[i], i);
            }
            var add = el("button", "peq-add", "+");
            add.type = "button";
            add.setAttribute("title", "添加频段");
            add.setAttribute("aria-label", "添加频段");
            add.addEventListener("click", function () {
                addBandAt(1000, 0);
            });
            refs.chips.appendChild(add);
        }

        if (bandListOpen) renderBandRows(st);

        syncInspector(b);
    }

    function syncInspector(b) {
        if (previewBand && !editorBand) b = findBand(previewBand);
        var has = !!b;
        if (!b || b.id !== (editorBand || previewBand)) closeEditor();
        else {
            refs.editor.hidden = false;
            refs.bandTitle.textContent = "频段 " + (bands().indexOf(b) + 1);
            var color = C.colorOf(b, bands().indexOf(b));
            refs.editor.style.borderTopColor = color;
            if (refs.editor.style.setProperty) refs.editor.style.setProperty("--band", color);
        }
        refs.fields.hidden = !has;
        if (refs.typeSel) refs.typeSel.value = has ? b.type : "peaking";
        if (refs.freqIn) refs.freqIn.value = has ? String(Math.round(b.freq * 100) / 100) : "";
        if (refs.gainIn) refs.gainIn.value = has ? String(Math.round(b.gain * 10) / 10) : "";

        var isCut = has && (b.type === "lowpass" || b.type === "highpass");
        if (refs.qWrap) refs.qWrap.hidden = !!isCut;
        if (refs.slopeWrap) refs.slopeWrap.hidden = !isCut;
        if (refs.qIn) refs.qIn.value = has ? String(Math.round(b.q * 100) / 100) : "";

        if (refs.slopeSel) refs.slopeSel.value = String(has ? (b.slope || 12) : 12);
        if (refs.gainIn) refs.gainIn.disabled = isCut || (has && (b.type === "notch" || b.type === "bandpass"));
        refs.dials[1].hidden = !!refs.gainIn.disabled;
        refs.fields.style.gridTemplateColumns = refs.gainIn.disabled ? "repeat(2,minmax(0,1fr))" : "";
        paintDials(b);

        if (refs.enBtn) {
            var on = has && b.enabled !== false;
            refs.enBtn.className = "peq-tbtn" + (on ? "" : " muted");
            refs.enBtn.textContent = on ? "已开" : "已关";
            refs.enBtn.title = on ? "旁路频段" : "启用频段";
            refs.enBtn.setAttribute("aria-pressed", String(on));
        }
        positionEditor(b);
    }

    function paintGain(db) {
        var css = refs.gainRange.style;
        if (!css.setProperty) return;
        var percent = (db + 24) * 100 / 48;
        css.setProperty("--lo", Math.min(50, percent) + "%");
        css.setProperty("--hi", Math.max(50, percent) + "%");
    }

    function fmtSigned(v) {
        var n = Math.round((v || 0) * 10) / 10;
        return (n > 0 ? "+" : "") + n.toFixed(1);
    }

    function updateStatus() {
        if (!refs.status) return;
        var s = null;
        try { s = X.status(); } catch (e) { s = null; }
        if (!s) { refs.status.textContent = "音频引擎未就绪"; return; }
        var parts = [];
        parts.push(s.attached ? "已接入音源" : "等待 FrontendPlay3 音源");
        if (s.attached) parts.push(s.mode === "worklet" ? "Worklet" : (s.iirCount ? "Biquad + IIR" : "原生 Biquad"));
        if (s.attached && s.filters) parts.push(s.filters + " 级滤波");
        if (s.attached && s.sampleRate) parts.push((s.sampleRate / 1000).toFixed(1) + " kHz");
        if (s.attached && s.contextState && s.contextState !== "running") parts.push("ctx:" + s.contextState);
        if (s.attached && s.iirCount) parts.push("IIR × " + s.iirCount);
        if (s.attached && s.approximateShelf) parts.push("搁架 Q 受限");
        if (s.attached && s.bypass) parts.push("原声旁路");
        if (s.attached && !s.bypass && state().limiter.enabled && !s.limiterAvailable) parts.push("限幅不可用");
        if (refs.signalInfo) {
            refs.signalInfo.textContent = s.bypass || !s.attached ? "" : (s.sampleRate ? s.sampleRate / 1000 + " kHz   " : "") + fmtSigned(s.effectiveGain) + " dB";
            refs.signalInfo.title = "处理采样率与实际输出增益（包含自动余量）";
        }
        refs.status.title = s.degraded ? "当前环境无法使用 AudioWorklet，已切换到 Web Audio 原生滤波引擎。" : "";
        if (s.lastError) parts.push("错误:" + String(s.lastError).slice(0, 40));
        refs.status.title = parts.join(" · ") + (refs.status.title ? " · " + refs.status.title : "");
        var text = s.lastError && !s.degraded ? "引擎异常" : !s.attached ? "待机" : s.bypass ? "旁路" :
            s.approximateShelf ? "搁架 Q 受限" : (s.mode === "worklet" ? "Worklet" : "Native");
        if (text !== lastStatusText || refs.status.textContent !== text) {
            refs.status.textContent = text;
            lastStatusText = text;
        }
        if (refs.dot) {
            var cls = "peq-dot";
            if (s.lastError && !s.degraded) cls += " err";
            else if (!s.attached) cls += " warn";
            else if (s.attached && s.contextState === "running") cls += " ok";
            else cls += " warn";
            refs.dot.className = cls;
        }
        if (flashPrev === "") flashPrev = text;
    }

    // =====================================================================
    // 画布交互
    // =====================================================================
    function canvasPoint(ev) {
        var rect = canvasEl.getBoundingClientRect ? canvasEl.getBoundingClientRect() : null;
        var left = rect ? rect.left : 0;
        var top = rect ? rect.top : 0;
        var cx = (ev.clientX != null ? ev.clientX : (ev.touches && ev.touches[0] ? ev.touches[0].clientX : 0)) - left;
        var cy = (ev.clientY != null ? ev.clientY : (ev.touches && ev.touches[0] ? ev.touches[0].clientY : 0)) - top;
        if (rect && rect.width && rect.height && plot && plot.ready) {
            cx *= plot.w / rect.width;
            cy *= plot.h / rect.height;
        }
        return { x: cx, y: cy };
    }

    function cancelPreview() {
        clearTimeout(previewTimer);
        clearTimeout(leaveTimer);
        previewTimer = leaveTimer = 0;
        previewBand = null;
    }

    // A hover preview shares the inspector but never changes the selected
    // band, audio settings or undo history until the user interacts with it.
    function preview(id) {
        if (editorBand || drag) return;
        clearTimeout(previewTimer);
        if (!id) {
            if (previewBand && !leaveTimer) leaveTimer = setTimeout(closeEditor, 240);
            return;
        }
        clearTimeout(leaveTimer);
        leaveTimer = 0;
        if (previewBand === id) return;
        previewTimer = setTimeout(function () {
            if (!editorBand && !drag && hover && hover.id === id && !modalStack.length && findBand(id)) {
                previewBand = id;
                refs.editor.setAttribute("data-phase", "preview");
                syncInspector(findBand(id));
            }
        }, 140);
    }

    function pinPreview() {
        if (previewBand) openEditor(findBand(previewBand));
    }

    function closeEditor() {
        cancelPreview();
        if (drag && drag.mode === "dial") { drag = null; checkpoint(); }
        editorBand = null;
        editorDragPos = editorDrag = null;
        if (refs.editor) {
            refs.editor.setAttribute("data-phase", "idle");
            refs.editor.setAttribute("data-dragging", "0");
            refs.editor.hidden = true;
        }
    }

    function editorBounds() {
        var card = refs.editor;
        var w = (card && card.offsetWidth) || 290;
        var h = (card && card.offsetHeight) || 120;
        var pw = (plot && plot.w) || (refs.stage && refs.stage.offsetWidth) || 300;
        var ph = (plot && plot.h) || (refs.stage && refs.stage.offsetHeight) || 200;
        return { w: w, h: h, maxL: Math.max(4, pw - w - 64), maxT: Math.max(38, ph - h - 5) };
    }

    function positionEditor(band) {
        if (!plot || !plot.ready || !band || !refs.editor || refs.editor.hidden) return;
        var card = refs.editor;
        var bb = editorBounds();
        var left, top;
        if (editorDragPos) {
            left = 4 + editorDragPos.x * (bb.maxL - 4);
            top = 38 + editorDragPos.y * (bb.maxT - 38);
        } else {
            var x = plot.freqToX(band.freq);
            var y = plot.dbToY(isCutType(band.type) ? 0 : band.gain);
            var right = plot.w - 64;
            var margin = right >= bb.w + 38 ? 38 : 4;
            left = clamp(x - bb.w / 2, margin, Math.max(margin, right - bb.w));
            var bottom = Math.max(38, plot.h - bb.h - 24);
            top = y <= (plot.h + 14) / 2 ? Math.min(bottom, y + 100) : Math.max(39, y - bb.h - 100);
            if (y >= top - 18 && y <= top + bb.h + 18) {
                if (x > bb.w + 20) left = x - bb.w - 16;
                else if (right - x > bb.w + 20) left = x + 16;
            }
        }
        card.style.left = left + "px";
        card.style.top = top + "px";
    }

    function onEditorDragStart(ev) {
        if (!refs.editor || refs.editor.hidden) return;
        var t = ev && ev.target;
        if (t && (t.tagName === "BUTTON" || (t.getAttribute && t.getAttribute("data-act")))) return;
        if (ev && typeof ev.button === "number" && ev.button !== 0) return;
        editorDrag = {
            origin: canvasPoint(ev),
            startLeft: parseFloat(refs.editor.style.left) || 0,
            startTop: parseFloat(refs.editor.style.top) || 0
        };
        refs.editor.setAttribute("data-dragging", "1");
        try {
            if (refs.editorHead && refs.editorHead.setPointerCapture && ev && ev.pointerId != null) {
                refs.editorHead.setPointerCapture(ev.pointerId);
            }
        } catch (e) { /* old CEF */ }
        if (ev && ev.preventDefault) ev.preventDefault();
    }

    function onEditorDragMove(ev) {
        if (!editorDrag || !refs.editor) return;
        var p = canvasPoint(ev), bb = editorBounds();
        var left = clamp(editorDrag.startLeft + (p.x - editorDrag.origin.x), 4, bb.maxL);
        var top = clamp(editorDrag.startTop + (p.y - editorDrag.origin.y), 38, bb.maxT);
        editorDragPos = { x: (left - 4) / Math.max(1, bb.maxL - 4), y: (top - 38) / Math.max(1, bb.maxT - 38) };
        refs.editor.style.left = left + "px";
        refs.editor.style.top = top + "px";
        if (ev && ev.preventDefault) ev.preventDefault();
    }

    function onEditorDragEnd() {
        if (!editorDrag) return;
        editorDrag = null;
        if (refs.editor) {
            if (refs.editor.removeAttribute) refs.editor.removeAttribute("data-dragging");
            else refs.editor.setAttribute("data-dragging", "0");
        }
    }

    function openEditor(band) {
        if (!band) return;
        cancelPreview();
        refs.editor.setAttribute("data-phase", "idle");
        if (editorBand !== band.id) {
            editorDragPos = null;
            editorDrag = null;
            if (refs.editor) {
                if (refs.editor.removeAttribute) refs.editor.removeAttribute("data-dragging");
                else refs.editor.setAttribute("data-dragging", "0");
            }
        }
        editorBand = band.id;
        var st = state();
        st.selected = band.id;
        paintSelection(st);
        syncInspector(band);
    }

    function onPointerDown(ev) {
        if (!plot || !plot.ready) return;
        var p = canvasPoint(ev);
        var hit = plot.hitBand(bands(), p.x, p.y, 14);
        var st = state();
        if (ev.button > 0 || drag) return;
        if (root.focus) root.focus({preventScroll:true});
        hover = null;
        if (previewBand && !hit) closeEditor();
        if (hit) {
            openEditor(hit.band);
            drag = {
                id: hit.band.id,
                mode: ev.shiftKey ? "q" : "fg",
                startX: p.x,
                startY: p.y,
                startFreq: hit.band.freq,
                startGain: hit.band.gain,
                startQ: hit.band.q
            };
            refs.editor.setAttribute("data-phase", "drag");
            try { if (canvasEl.setPointerCapture && ev.pointerId != null) canvasEl.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
            commit(false);
            syncAll();
        } else if (st.selected) {
            closeEditor();
            st.selected = null;
            commit(false);
            syncAll();
        }
        if (ev.preventDefault) ev.preventDefault();
    }

    function onPointerMove(ev) {
        var p = canvasPoint(ev);
        if (drag && drag.mode === "dial") return;
        var previous = hover && hover.id;
        hover = { x: p.x, y: p.y };
        if (!drag) {
            if (canvasEl && canvasEl.style) {
                var hit = plot && plot.ready ? plot.hitBand(bands(), p.x, p.y, 15) : null;
                if (hit) hover.id = hit.band.id;
                if (previous !== hover.id) preview(hover.id);
                canvasEl.style.cursor = hit ? "grab" : "crosshair";
            }
            return;
        }
        var st = state();
        var band = null;
        for (var i = 0; i < st.bands.length; i++) if (st.bands[i].id === drag.id) band = st.bands[i];
        if (!band) { drag = null; return; }

        if (drag.mode === "q") {
            var dq = (p.x - drag.startX) / 60;
            band.q = clamp(Math.round(drag.startQ * Math.pow(2, dq) * 100) / 100, 0.1, 24);
        } else {
            var f = drag.startFreq * plot.xToFreq(p.x) / plot.xToFreq(drag.startX);
            band.freq = clamp(Math.round(f * (f < 100 ? 10 : 1)) / (f < 100 ? 10 : 1), 20, 20000);
            if (!isCutType(band.type) && band.type !== "notch" && band.type !== "bandpass") {
                var gv = drag.startGain + plot.yToDb(p.y) - plot.yToDb(drag.startY);
                band.gain = clamp(Math.round(gv * 10) / 10, -24, 24);
            }
        }
        commit();
        syncFieldsOnly();
        if (ev.preventDefault) ev.preventDefault();
    }

    function onPointerUp() {
        if (!drag || drag.mode === "dial") return;
        drag = null;
        checkpoint();
        refs.editor.setAttribute("data-phase", "idle");
        syncInspector(selectedBand());
        scheduleSave();
    }

    function onDoubleClick(ev) {
        if (!plot || !plot.ready) return;
        var p = canvasPoint(ev);
        if (p.y < 36) return;
        var hit = plot.hitBand(bands(), p.x, p.y, 14);
        if (hit) {
            hit.band.enabled = hit.band.enabled === false;
            commit();
            syncAll();
        } else {
            addBandAt(plot.xToFreq(p.x), plot.yToDb(p.y));
        }
    }

    function onWheel(ev) {
        if (!plot || !plot.ready) return;
        var p = canvasPoint(ev);
        var hit = plot.hitBand(bands(), p.x, p.y, 16);
        if (!hit) return;
        var b = hit.band;
        var dir = (ev.deltaY || 0) > 0 ? -1 : 1;
        if (b.type === "lowpass" || b.type === "highpass") {
            var steps = [12, 24, 36, 48];
            var cur = steps.indexOf(b.slope || 12);
            if (cur < 0) cur = 0;
            b.slope = steps[clamp(cur + dir, 0, 3)];
        } else {
            b.q = clamp(Math.round(b.q * Math.pow(1.12, dir) * 100) / 100, 0.1, 24);
        }
        state().selected = b.id;
        commit();
        syncAll();
        if (ev.preventDefault) ev.preventDefault();
    }

    function onContextMenu(ev) {
        if (!plot || !plot.ready) return;
        var p = canvasPoint(ev);
        var hit = plot.hitBand(bands(), p.x, p.y, 16);
        if (!hit) return;
        ev.preventDefault();
        var b = hit.band;
        state().selected = b.id;
        syncAll();
        openDialog({
            title: "频段 " + (PL && PL.fmtFreq ? PL.fmtFreq(b.freq) : b.freq + " Hz"),
            subtitle: (PL && PL.fmtDb ? PL.fmtDb(b.gain) : b.gain + " dB"),
            build: function (body, api) {
                var list = el("div", "peq-list");
                TYPE_CHOICES.forEach(function (t) {
                    var row = el("div", "peq-row" + (b.type === t[0] ? " sel" : ""));
                    row.appendChild(el("span", "peq-rname", t[1]));
                    row.appendChild(el("span", "peq-n", b.type === t[0] ? "当前" : ""));
                    if (row.style) row.style.cursor = "pointer";
                    row.addEventListener("click", function () {
                        b.type = t[0];
                        commit();
                        syncAll();
                        api.close();
                    });
                    list.appendChild(row);
                });
                body.appendChild(list);
            },
            actions: [
                {
                    label: b.enabled === false ? "启用" : "禁用", onClick: function (a) {
                        b.enabled = b.enabled === false;
                        commit(); syncAll(); a.close();
                    }
                },
                {
                    label: "删除该频段", kind: "danger", onClick: function (a) {
                        a.close();
                        removeBand(b);
                    }
                },
                { label: "关闭", onClick: function (a) { a.close(); } }
            ]
        });
    }

    // 只刷新数值字段（拖动时避免重建 chips 造成闪烁）
    function syncFieldsOnly() {
        var b = selectedBand();
        paintDials(b);
        if (!b) return;
        if (refs.freqIn && document.activeElement !== refs.freqIn) {
            refs.freqIn.value = String(Math.round(b.freq * 100) / 100);
        }
        if (refs.gainIn && document.activeElement !== refs.gainIn) {
            refs.gainIn.value = String(Math.round(b.gain * 10) / 10);
        }
        if (refs.qIn && document.activeElement !== refs.qIn) {
            refs.qIn.value = String(Math.round(b.q * 100) / 100);
        }
        // 拖动 / 键盘微调时：列表若展开，同步那一行的内联输入（不重建整表，避免闪烁和失焦）
        if (bandListOpen && refs.bandList && refs.bandList.children) {
            var kids = refs.bandList.children;
            for (var i = 0; i < kids.length; i++) {
                var rowEl = kids[i];
                if (!rowEl || !rowEl.getAttribute) continue;
                if (String(rowEl.getAttribute("data-band")) !== String(b.id)) continue;
                var cells = rowEl.children || [];
                for (var j = 0; j < cells.length; j++) {
                    var cell = cells[j];
                    if (!cell || !cell.getAttribute) continue;
                    var act = cell.getAttribute("data-act");
                    if (!act || act.indexOf("brow-") !== 0) continue;
                    if (document.activeElement === cell) continue;   // 正在编辑的框不要抢
                    if (act === "brow-freq") {
                        cell.value = String(Math.round(b.freq * 100) / 100);
                    } else if (act === "brow-gain") {
                        cell.value = String(Math.round(b.gain * 10) / 10);
                    } else if (act === "brow-q") {
                        cell.value = String(Math.round(b.q * 100) / 100);
                    } else if (act === "brow-type") {
                        cell.value = b.type;
                    } else if (act === "brow-slope") {
                        cell.value = String(b.slope || 12);
                    }
                }
                break;
            }
        }
    }

    // =====================================================================
    // 事件绑定
    // =====================================================================
    function bindUI() {
        refs.editor.addEventListener("pointerenter", function () {
            clearTimeout(leaveTimer);
            leaveTimer = 0;
        });
        refs.editor.addEventListener("pointerleave", function () { preview(null); });
        refs.editor.addEventListener("pointerdown", pinPreview, true);
        refs.editor.addEventListener("focusin", pinPreview);
        if (refs.editorHead) {
            refs.editorHead.addEventListener("pointerdown", onEditorDragStart);
            refs.editorHead.addEventListener("pointermove", onEditorDragMove);
            refs.editorHead.addEventListener("pointerup", onEditorDragEnd);
            refs.editorHead.addEventListener("pointercancel", onEditorDragEnd);
        }
        // 事件委托：所有 data-act 按钮
        root.addEventListener("click", function (ev) {
            var node = ev.target;
            var act = null;
            while (node && node !== root) {
                if (node.getAttribute) {
                    act = node.getAttribute("data-act");
                    if (act) break;
                }
                node = node.parentNode;
            }
            if (!act) return;
            var st = state();
            var b = selectedBand();
            switch (act) {
                case "close-editor": closeEditor(); break;
                case "manager":
                case "lib":
                    managerApi = openPresetManager();
                    break;
                case "save":
                    savePresetFlow();
                    break;
                case "theme":
                    applyTheme(theme === THEME_DARK ? THEME_LIGHT : THEME_DARK, true);
                    break;
                case "outgain":
                    break;   // 由 input 事件处理
                case "engine":
                    break;   // 由 change 处理
                case "scale-6":
                case "scale-12":
                case "scale-24":
                    if (plot) {
                        plot.range = Number(act.slice(6));
                        refs.scaleChoices.forEach(function (option, index) {
                            option.setAttribute("aria-pressed", String(option === node));
                            if (option === node) refs.rail.setAttribute("data-step", String(index));
                        });
                        positionEditor(findBand(previewBand) || selectedBand());
                    }
                    break;
                case "undo": travel(-1); break;
                case "redo": travel(1); break;
                case "zoom": toggleWide(); break;
                case "auto-gain":
                    st.autoGain = !st.autoGain;
                    commit(); syncAll(); break;
                case "freeze":
                    hold = !hold;
                    syncAll(); break;
                case "input-spectrum":
                    showInput = st.spectrumEnabled === false || !showInput;
                    hold = false;
                    if (!showInput) releaseInput();
                    else st.spectrumEnabled = true;
                    commit(false); syncAll(); break;
                case "spec":
                    st.spectrumEnabled = st.spectrumEnabled === false;
                    if (!st.spectrumEnabled) { hold = false; releaseSpectrumTap(); if (plot) plot.resetSpectrum(); }
                    commit(false);
                    syncAll();
                    break;
                case "ab-settings":
                    abDialog();
                    break;
                case "ab":
                    switchAB();
                    break;
                case "bypass":
                    toggleBypass();
                    break;
                case "limit-toggle": {
                    var L = g.FP3PeqDspCore;
                    if (!st.limiter) {
                        st.limiter = L && L.normalizeLimiter ? L.normalizeLimiter({})
                            : { enabled: false, ceilingDb: -1, releaseMs: 80, kneeDb: 2 };
                    }
                    st.limiter.enabled = !st.limiter.enabled;
                    commit();
                    syncAll();
                    flash(st.limiter.enabled ? "限幅已开（天花板 " + st.limiter.ceilingDb + " dBFS）" : "限幅已关");
                    break;
                }
                case "enable":
                    if (b) {
                        b.enabled = b.enabled === false;
                        commit();
                        syncAll();
                    }
                    break;
                case "band-del":
                    if (b) removeBand(b);
                    break;
                case "bandlist":
                    toggleBandList();
                    break;
                case "brow-enable": {
                    var eb = findBand(node && node.getAttribute ? node.getAttribute("data-band") : null);
                    if (eb) {
                        eb.enabled = eb.enabled === false;
                        commit();
                        syncAll();
                    }
                    break;
                }
                case "brow-del": {
                    var rb2 = findBand(node && node.getAttribute ? node.getAttribute("data-band") : null);
                    if (rb2) removeBand(rb2);
                    break;
                }
                default:
                    break;
            }
        });

        // input / change
        root.addEventListener("input", function (ev) {
            var t = ev.target;
            var act = t && t.getAttribute ? t.getAttribute("data-act") : null;
            if (!act) return;
            var st = state();
            var b = selectedBand();
            var v = Number(t.value);
            if (String(t.value).trim() === "" || !isFinite(v)) return;
            switch (act) {
                case "outgain":
                    st.outputGain = clamp(v, -24, 24);
                    paintGain(st.outputGain);
                    if (refs.gainVal) refs.gainVal.textContent = fmtSigned(st.outputGain) + " dB";
                    commit();
                    break;
                case "freq":
                    if (!b) return;
                    b.freq = clamp(v, 20, 20000);
                    commit();
                    break;
                case "gain":
                    if (!b) return;
                    b.gain = clamp(v, -24, 24);
                    commit();
                    break;
                case "q":
                    if (!b) return;
                    b.q = clamp(v, 0.1, 24);
                    commit();
                    break;
                case "brow-freq":
                case "brow-gain":
                case "brow-q": {
                    // 行内联编辑：直接改这一段，不动底部 inspector 的选择态
                    var rb = findBand(t.getAttribute ? t.getAttribute("data-band") : null);
                    if (!rb) return;
                    if (act === "brow-freq") rb.freq = clamp(v, 20, 20000);
                    else if (act === "brow-gain") rb.gain = clamp(v, -24, 24);
                    else rb.q = clamp(v, 0.1, 24);
                    commit();
                    break;
                }
                case "limit-ceil": {
                    if (!st.limiter) return;
                    st.limiter.ceilingDb = clamp(v, -12, 0);
                    if (refs.limHint) refs.limHint.textContent = "";
                    commit();
                    break;
                }
                case "limit-rel": {
                    if (!st.limiter) return;
                    st.limiter.releaseMs = clamp(v, 10, 1000);
                    commit();
                    break;
                }
                default:
                    break;
            }
            if (b) paintDials(b);
        });

        root.addEventListener("change", function (ev) {
            var t = ev.target;
            var act = t && t.getAttribute ? t.getAttribute("data-act") : null;
            if (!act) return;
            if (t.type === "number") {
                var value = Number(t.value);
                if (t.value !== "" && isFinite(value)) t.value = String(clamp(value, Number(t.getAttribute("min")), Number(t.getAttribute("max"))));
                else if (act === "limit-ceil") t.value = String(state().limiter.ceilingDb);
                else if (act === "limit-rel") t.value = String(state().limiter.releaseMs);
                else if (act.indexOf("brow-") === 0) {
                    var edited = findBand(t.getAttribute("data-band"));
                    if (edited) t.value = String(edited[act.slice(5)]);
                } else syncInspector(selectedBand());
                syncFieldsOnly();
                return;
            }
            var st = state();
            var b = selectedBand();
            switch (act) {
                case "engine":
                    st.engine = t.value;
                    try { X.setEngine(t.value); } catch (e) { /* ignore */ }
                    C.markDirty();
                    scheduleSave();
                    break;
                case "type":
                    if (b) { b.type = t.value; commit(); syncAll(); }
                    break;
                case "slope":
                    if (b) { b.slope = parseInt(t.value, 10) || 12; commit(); syncAll(); }
                    break;
                case "brow-type": {
                    var tb = findBand(t.getAttribute ? t.getAttribute("data-band") : null);
                    if (tb) { tb.type = t.value; commit(); syncAll(); }
                    break;
                }
                case "brow-slope": {
                    var sb = findBand(t.getAttribute ? t.getAttribute("data-band") : null);
                    if (sb) { sb.slope = parseInt(t.value, 10) || 12; commit(); syncAll(); }
                    break;
                }
                default:
                    break;
            }
        });

        // 点/聚焦到行内控件时把这一段设为选中（只刷 class，不重建 DOM，避免输入框失焦）
        root.addEventListener("focusin", function (ev) {
            var t = ev.target;
            var act = t && t.getAttribute ? t.getAttribute("data-act") : null;
            if (!act || act.indexOf("brow-") !== 0) return;
            if (act === "brow-enable" || act === "brow-del") return;
            var fb = findBand(t.getAttribute("data-band"));
            if (fb) selectRow(fb.id);
        });

        // A/B 右键 → 对比面板
        if (refs.abBtn) {
            refs.abBtn.addEventListener("contextmenu", function (ev) {
                ev.preventDefault();
                abDialog();
            });
        }

        // 画布
        if (canvasEl) {
            canvasEl.addEventListener("pointerdown", onPointerDown);
            canvasEl.addEventListener("pointermove", onPointerMove);
            canvasEl.addEventListener("pointerup", onPointerUp);
            canvasEl.addEventListener("pointercancel", onPointerUp);
            canvasEl.addEventListener("pointerleave", function () {
                hover = null;
                preview(null);
            });
            canvasEl.addEventListener("dblclick", onDoubleClick);
            canvasEl.addEventListener("contextmenu", onContextMenu);
            try {
                canvasEl.addEventListener("wheel", onWheel, { passive: false });
            } catch (e) {
                canvasEl.addEventListener("wheel", onWheel);
            }
        }

        // 键盘
        root.tabIndex = 0;
        root.addEventListener("keydown", onPanelKey);
    }

    // =====================================================================
    // 渲染循环
    // =====================================================================
    function frame(timestamp) {
        if (!running) return;
        rafId = g.requestAnimationFrame(frame);
        if (!plot || !root || root.isConnected === false || document.hidden === true || (root.getClientRects && !root.getClientRects().length)) {
            releaseSpectrumTap(); releaseLevelTap();
            return;
        }

        if (modalStack.length) return;
        if (layoutPending) {
            layoutPending = false;
            fitPanel();
            plot.invalidateSize();
        }
        if (!plot.ready || plot.sizeDirty) {
            if (sizeRetry >= 120 || !plot.ensureSize()) {
                // 布局还没准备好：每帧重试，最多 ~2 秒；之后靠 ResizeObserver / resize 事件
                if (sizeRetry < 120) sizeRetry++;
                return;
            }
            sizeRetry = 0;
            positionEditor(findBand(previewBand) || selectedBand());
        }

        var st = state();
        var an = !hold && st.spectrumEnabled !== false ? spectrumAnalyser() : null;
        var dbBuf = null;
        var bytes = null;
        var bins = 0;
        var minDb = -100;
        var maxDb = -30;
        if (an && (an.getFloatFrequencyData || an.getByteFrequencyData)) {
            bins = an.frequencyBinCount || 1024;
            try {
                // 真 dB 优先：8bit 量化是「频谱画成方块」的一半原因（另一半是老的对数取最大值）
                if (an.getFloatFrequencyData) {
                    if (!spectrumF32 || spectrumBins !== bins) {
                        spectrumF32 = new Float32Array(bins);
                        spectrumBins = bins;
                    }
                    an.getFloatFrequencyData(spectrumF32);
                    dbBuf = spectrumF32;
                } else {
                    if (!spectrumBuf || spectrumBins !== bins) {
                        spectrumBuf = new Uint8Array(bins);
                        spectrumBins = bins;
                    }
                    an.getByteFrequencyData(spectrumBuf);
                    bytes = spectrumBuf;
                    minDb = isFinite(an.minDecibels) ? an.minDecibels : -100;
                    maxDb = isFinite(an.maxDecibels) ? an.maxDecibels : -30;
                }
            } catch (e) {
                dbBuf = null;
                bytes = null;
            }
        }

        var meter = (X.state && X.state.meter) ? X.state.meter : null;
        var fresh = meter && X.state.mode === "worklet" && X.state.attached && !st.bypass && Date.now() - meter.at < 250;
        if (meter && meter.pendingPeaks) meter.pendingPeaks = null;
        if (!fresh) meter = null;

        // 电平表每帧刷新：峰值表的起音不跟帧率对齐就会漏鼓点
        paintLevels(timeNow());
        try {
            plot.draw({
                time: timestamp,
                bands: st.bands,
                selected: drag ? st.selected : (hover && hover.id) || st.selected,
                hideLabel: !(drag && drag.mode !== "dial") && (!hover || !hover.id || hover.id === (editorBand || previewBand)),
                sampleRate: X.state && X.state.ctx ? X.state.ctx.sampleRate : 48000,
                inputDb: !hold && showInput && an ? readInput() : null,
                showInput: showInput, frozen: hold,
                spectrumDb: dbBuf,
                spectrumBytes: bytes,
                spectrumMinDb: minDb,
                spectrumMaxDb: maxDb,
                bins: bins,
                externalMeters: true,
                inPeak: meter ? meter.inPeak : 0,
                outPeak: meter ? meter.outPeak : 0,
                bypass: !!st.bypass,
                showSpectrum: st.spectrumEnabled !== false,
                hover: drag || (hover && hover.id) ? null : hover
            });
        } catch (e) {
            // 绘图异常不应打断界面：只在页脚提示，限制频率
            if (refs.status) refs.status.textContent = "绘图异常：" + (e && e.message);
        }
    }

    // =====================================================================
    // 观察器在绘制之后运行。改写画布像素尺寸会清空位图，只能在下一帧绘制前执行。
    // =====================================================================
    function watchSize() {
        var stage = refs.stage;
        var RO = g.ResizeObserver || (typeof ResizeObserver !== "undefined" ? ResizeObserver : null);
        if (RO && stage) {
            try {
                resizeObserver = new RO(function () {
                    sizeRetry = 0;
                    layoutPending = true;
                });
                resizeObserver.observe(stage);
                resizeObserver.observe(root);
                refs.controls.forEach(function (node) { resizeObserver.observe(node); });
            } catch (e) {
                resizeObserver = null;
            }
        }
        if (g.addEventListener) g.addEventListener("resize", onWinResize);
    }

    function onWinResize() {
        fitPanel();
        sizeRetry = 0;
        layoutPending = true;
    }

    // =====================================================================
    // 生命周期
    // =====================================================================
    function stopLoop() {
        running = false;
        if (rafId && g.cancelAnimationFrame) {
            try { g.cancelAnimationFrame(rafId); } catch (e) { /* ignore */ }
        }
        rafId = 0;
    }

    function mount(elHost) {
        if (!C || !X) {
            throw new Error("peq-ui.js requires peq-core.js / peq-dsp.js");
        }
        if (!PL) throw new Error("peq-ui.js requires peq-plot.js");
        destroy();
        injectStyle();
        theme = readTheme();

        hostEl = elHost || document.createElement("div");
        root = build();
        canvasEl = refs.canvas;
        if (hostEl.innerHTML !== undefined) hostEl.innerHTML = "";
        hostEl.appendChild(root);
        fitPanel();

        if (PL && PL.create) {
            plot = PL.create(canvasEl);
            plot.invalidateSize();
        }
        applyTheme(theme, false);

        bindUI();
        resetHistory();
        watchSize();
        syncAll();
        toggleBandList(bandListOpen);   // 恢复上一次的展开/收起状态
        updateStatus();

        statusTimer = setInterval(function () { if (root && root.isConnected !== false && !document.hidden) updateStatus(); }, 1000);
        running = true;
        sizeRetry = 0;
        layoutPending = true;
        var raf = g.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); };
        rafId = raf(frame);

        return root;
    }

    function destroy() {
        layoutPending = false;
        scrollPane = null;
        closeEditor();
        releaseInput();
        wide = hold = false;
        showInput = true;
        stopLoop();
        if (statusTimer) { clearInterval(statusTimer); statusTimer = 0; }
        if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; }
        if (flashTimer) { clearTimeout(flashTimer); flashTimer = 0; }
        if (resizeObserver) {
            try { resizeObserver.disconnect(); } catch (e) { /* ignore */ }
            resizeObserver = null;
        }
        if (g.removeEventListener) g.removeEventListener("resize", onWinResize);
        if (root) root.removeEventListener("keydown", onPanelKey);
        if (boundKey && g.removeEventListener) {
            g.removeEventListener("keydown", boundKey, true);
            boundKey = null;
        }
        // 关闭所有对话框
        while (modalStack.length) {
            var m = modalStack.pop();
            clearTimeout(m.note.timer);
            try { m.wrap.parentNode && m.wrap.parentNode.removeChild(m.wrap); } catch (e) { /* ignore */ }
        }
        if (modalLayer) {
            try { modalLayer.parentNode && modalLayer.parentNode.removeChild(modalLayer); } catch (e) { /* ignore */ }
            modalLayer = null;
        }
        if (root) {
            try { C.save(false); } catch (e) { /* ignore */ }
            try { root.parentNode && root.parentNode.removeChild(root); } catch (e) { /* ignore */ }
        }
        root = null;
        canvasEl = null;
        plot = null;
        refs = {};
        managerApi = null;
        spectrumBuf = null;
        spectrumF32 = null;
        spectrumBins = 0;
        editorDragPos = null;
        editorDrag = null;
        editorBand = drag = hover = null;
        bandListOpen = false;
        meterTick = 0;
        releaseSpectrumTap();
        releaseLevelTap();
        drag = null;
        hover = null;
        lastStatusText = "";
    }

    function isRunning() {
        return !!(running && root && (root.isConnected || (document.body && document.body.contains && document.body.contains(root))));
    }

    g.FP3PeqUI = {
        __v3: true,
        version: VERSION,
        mount: mount,
        destroy: destroy,
        isRunning: isRunning,
        isMounted: isRunning,
        openPresetManager: function () { managerApi = openPresetManager(); return managerApi; },
        presetManager: openPresetManager,
        confirm: confirmDialog,
        prompt: promptDialog,
        plot: function () { return plot; },
        refresh: syncAll
    };
})(typeof window !== "undefined" ? window : globalThis);
