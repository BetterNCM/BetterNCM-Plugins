/**
 * peq-ui.js — NCMParametricEQ 面板（Pro-Q 风格交互 + 预设管理器）
 * frontendplay-parametric-eq 3.2.0
 *
 * 这一版重写的三件事（对应用户报告）：
 *   #1 刚进入 EQ 界面会诡异拉伸 → 不再用假的兜底尺寸建位图；改为
 *      ResizeObserver + 双 rAF + 「矩形不可用就不画」的重试策略（见 peq-plot.js）。
 *   #4 界面专业化 → 单行品牌头 + 全宽画布 + 紧凑 inspector + 快捷键，
 *      浅色卡片质感、频段彩色节点、实时频谱、电平表。
 *   #6 预设管理 → 独立管理器（搜索/载入/重命名/保存/删除/导出/导入），
 *      删除与「保存到已有预设」一律二次确认；**双击一行即可载入**；
 *      导入支持 AutoEQ / EqualizerAPO / JSON / 旧版裸数组（见 peq-preset.js）。
 *
 * 3.2.0（用户第三轮反馈）：
 *   #1 频谱显示失真 → 改用 getFloatFrequencyData 的真 dBFS 数据（-96…-6），
 *      不再「低频永远顶到 +18dB」；峰值用二次曲线 + 线性插值绘制，不再出现方块。
 *   #2 频段条 → 收起时是左下角色块，点「频段 ▾」展开成一行一行的 EQ 参数
 *      （类型 / 频率 / 增益 / Q / 斜率，可单独启停与删除）。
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

    var VERSION = "1.01";
    // GitHub 仓库地址（作者：FFlollipop）
    var REPO_URL = "https://github.com/FFlollipop/NCMParametricEQ";
    var FEEDBACK_URL = REPO_URL + "/issues";
    var STYLE_ID = "fp3-peq-style";
    var THEME_KEY = "peq.theme";
    var THEME_DARK = "dark";
    var THEME_LIGHT = "light";
    var TYPE_CHOICES = [
        ["peaking", "峰值 Peaking"],
        ["lowshelf", "低架 Low Shelf"],
        ["highshelf", "高架 High Shelf"],
        ["lowpass", "低通 Low Pass"],
        ["highpass", "高通 High Pass"],
        ["notch", "陷波 Notch"],
        ["bandpass", "带通 Band Pass"],
        ["tilt", "倾斜 Tilt"]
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
    var dismissTimer = 0;
    var fadeTimer = 0;
    var overEditor = false;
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
            refs.themeBtn.textContent = theme === THEME_LIGHT ? "切换深色" : "切换浅色";
            refs.themeBtn.setAttribute("title", theme === THEME_LIGHT ? "当前浅色主题，点击切换为深色" : "当前深色主题，点击切换为浅色");
            refs.themeBtn.setAttribute("aria-label", "切换界面主题");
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
        // 兜底分析仪（宿主的 1024 bin）只做很轻的平滑，主要交给 peq-plot 的 dB 域 attack/release
        if (a && a.smoothingTimeConstant !== undefined) a.smoothingTimeConstant = 0.3;
        return a;
    }

    // ---------------------------------------------------------------------
    // 专用频谱分析仪（3.3.0）
    // 宿主那个 analyser 是 2048 点 FFT（1024 bin，48k 下 23Hz 一格）。
    // 20~300Hz 只落到十几个 bin 上，再铺到 240 根对数轴上必然是台阶状——这正是
    // 「频谱看起来很奇怪」的主因。这里自己开一个 16384 点（8192 bin ≈ 5.9Hz）的
    // 分析仪，从 EQ 输出节点分出一路（旁路时等价于输入），后面串一个 0 增益出口，
    // 只是为了让这个节点进入渲染图（不然 getFloatFrequencyData 只会读到 -Infinity），
    // 音量上不会有任何重复叠加。
    // ---------------------------------------------------------------------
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
            if (specTap.fftSize !== undefined) specTap.fftSize = 16384;
            specTap.smoothingTimeConstant = 0;      // 平滑全在 peq-plot 里做，避免两层叠加变迟钝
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

    function commit(audioToo) {
        C.markDirty();
        if (audioToo !== false) {
            try { X.apply(); } catch (e) { /* ignore */ }
        }
        scheduleSave();
    }

    function flash(msg) {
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
    ".peq-head{display:flex;align-items:center;gap:10px 12px;flex-wrap:wrap;flex:0 0 auto;padding-bottom:2px}",
    ".peq-brand{display:flex;align-items:baseline;gap:4px;margin-right:auto;white-space:nowrap;cursor:default}",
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
    ".peq-head-actions{display:flex;align-items:center;gap:8px;flex:0 0 auto}",
    ".peq-btn.peq-bypass{gap:6px;padding:6px 13px;letter-spacing:0;font-weight:600}",
    ".peq-btn.peq-bypass:before{content:'';display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--ok)}",
    ".peq-btn.peq-bypass.on{color:var(--danger);border-color:var(--line2);background:var(--danger-bg)}",
    ".peq-btn.peq-bypass.on:before{background:var(--danger)}",
    ".peq-right{margin-left:auto;display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
    ".peq-gain{display:flex;align-items:center;gap:10px;padding:5px 12px;border-radius:12px;border:1px solid var(--line);background:var(--panel2)}",
    ".peq-gain span{font-size:12px;font-weight:600;color:var(--dim)}",
    ".peq-gain input[type=range]{width:150px;max-width:42vw;height:16px;accent-color:var(--accent);background:transparent;cursor:pointer}",
    ".peq-gain b{font-size:12px;font-variant-numeric:tabular-nums;color:var(--text-strong);min-width:52px;text-align:right}",
    ".peq-sel{height:30px;border-radius:8px;border:1px solid var(--line2);background:var(--input);color:var(--text);font-size:12px;padding:0 8px;cursor:pointer}",
    ".peq-graph,.peq-ins,.peq-output{min-width:0;background:var(--panel);border:1px solid var(--line);border-radius:16px;box-shadow:var(--shadow);overflow:hidden}",
    ".peq-section-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px}",
    ".peq-section-head h3{position:relative;font-family:inherit;font-size:14px;font-weight:650;line-height:1.4;margin:0;padding-left:11px;color:var(--text-strong)}",
    ".peq-section-head h3:before{content:'';position:absolute;left:0;top:50%;width:3px;height:14px;border-radius:999px;background:var(--accent);transform:translateY(-50%)}",
    ".peq-graph>.peq-section-head{padding:12px 16px}",
    ".peq-graph-tools{display:flex;align-items:center;flex-wrap:wrap;gap:6px}",
    ".peq-graph-tools .peq-btn{padding:4px 10px;min-height:28px;font-size:11.5px}",
    ".peq-stage{position:relative;height:clamp(280px,32vw,430px);min-height:190px;flex:1 1 auto;border-radius:0;border:0;border-top:1px solid var(--line);background:var(--stage);overflow:hidden;contain:layout paint}",
    ".peq-canvas{display:block;width:100%;height:100%;touch-action:none}",
    ".peq-legend{display:flex;flex-wrap:wrap;gap:6px 18px;margin:0;padding:10px 16px 12px;border-top:1px solid var(--line);color:var(--dim);font-size:11.5px}",
    ".peq-legend-item{display:inline-flex;align-items:center;gap:6px}",
    ".peq-legend-dot{display:inline-block;width:8px;height:8px;border-radius:50%;flex:0 0 auto}",
    ".peq-legend-dot.curve{background:var(--accent)}",
    ".peq-legend-dot.spec{background:linear-gradient(180deg,rgba(91,156,255,.75),rgba(91,156,255,.18))}",
    ".peq-legend-dot.vu{background:linear-gradient(0deg,#22c55e,#f59e0b 80%,#ef4444)}",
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
    ".peq-editor-empty{color:var(--dim);font-size:12px}",
    ".peq-limrow{display:flex;align-items:center;gap:8px;padding:0 2px 4px;flex-wrap:wrap}",
    ".peq-limhint{font-size:10px;color:var(--warn)}",
    ".peq-sidem{position:absolute;top:12px;right:10px;bottom:12px;width:96px;display:flex;flex-direction:column;align-items:stretch;gap:4px;pointer-events:none;z-index:3;background:var(--panel2);border:1px solid var(--line);border-radius:10px;padding:7px 6px 5px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.02)}",
    ".peq-meters{position:relative;display:grid;grid-template-columns:28px 1fr 1fr;gap:2px;flex:1 1 auto;min-height:0;width:100%;padding:3px 3px 4px;border-radius:8px;background:var(--chip);border:1px solid var(--line);overflow:hidden}",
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
    ".peq-float:hover,.peq-float:focus-within{opacity:1}",
    ".peq-float[data-hot=\"1\"]{opacity:1}",
    ".peq-float header{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid var(--line);color:var(--text-strong);cursor:move;touch-action:none;user-select:none}",
    ".peq-float[data-dragging=1] header{cursor:grabbing}",
    ".peq-float .peq-fields{padding:4px 0;gap:8px 10px}",
    ".peq-float header button{border:0;color:var(--dim);background:transparent;font-size:17px;line-height:1;cursor:pointer;padding:2px 5px;border-radius:6px}",
    ".peq-float header button:hover{background:var(--hover);color:var(--text-strong)}",
    ".peq-float[data-phase=drag]{opacity:.24;pointer-events:none;transition:opacity 100ms}",
    ".peq-float[data-phase=leaving]{opacity:0;transform:translateY(3px) scale(.985);pointer-events:none}",
    ".peq-dialog{position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:var(--dialog-bg);padding:24px}",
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
    "@media(max-width:640px){.peq-head{gap:8px}.peq-graph>.peq-section-head{padding:10px 12px}.peq-ins,.peq-output{padding:12px}.peq-stage{height:280px}.peq-float{width:260px;max-width:calc(100% - 24px)}.peq-sidem{width:84px}.peq-meters{grid-template-columns:22px 1fr 1fr}}",
    "@media(prefers-reduced-motion:reduce){.peq-float{transition:none!important}}"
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
        if (modalLayer) return modalLayer;
        modalLayer = document.createElement("div");
        modalLayer.className = "peq-modal-layer";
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
        var entry = { wrap: wrap, card: card, closed: false };
        var api = {
            close: close,
            card: card,
            body: body,
            foot: foot
        };

        function close() {
            if (entry.closed) return;
            entry.closed = true;
            try { wrap.parentNode && wrap.parentNode.removeChild(wrap); } catch (e) { /* ignore */ }
            for (var i = modalStack.length - 1; i >= 0; i--) {
                if (modalStack[i] === entry) { modalStack.splice(i, 1); break; }
            }
            if (!modalStack.length && layer.style) layer.style.display = "none";
            bindKeys();
            if (opener && opener.isConnected && opener.focus) opener.focus();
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
        bindKeys();
        var firstInput = body.querySelector && body.querySelector("input:not([disabled])");
        (firstInput || x).focus();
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
                    try { inp.focus(); inp.select(); } catch (e) { /* ignore */ }
                }, 30);
                inp.addEventListener("keydown", function (ev) {
                    if (ev.key === "Enter") {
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
    function bindKeys() {
        if (boundKey) {
            if (!modalStack.length) {
                g.removeEventListener("keydown", boundKey, true);
                boundKey = null;
            }
            return;
        }
        if (!modalStack.length || !g.addEventListener) return;
        boundKey = function (ev) {
            if (ev.key === "Escape" && modalStack.length) {
                var top = modalStack[modalStack.length - 1];
                ev.preventDefault();
                // 关闭最上层对话框
                var wrap = top.wrap;
                var x = null;
                if (wrap && wrap.lastChild) x = wrap.lastChild;
                if (x) {
                    var xs = x.querySelector ? x.querySelector(".peq-x") : null;
                    if (xs) { xs.click(); return; }
                }
                if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap);
                modalStack.pop();
            }
        };
        g.addEventListener("keydown", boundKey, true);
    }

    function onPanelKey(ev) {
        if (modalStack.length || ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey || ev.isComposing) return;
        if (ev.key === "Escape" && editorBand) { closeEditor(); root.focus(); ev.preventDefault(); return; }
        var tag = (ev.target && ev.target.tagName) ? String(ev.target.tagName).toLowerCase() : "";
        if (tag === "input" || tag === "select" || tag === "textarea" || (ev.target && ev.target.isContentEditable)) return;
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
                    b.freq = clamp(Math.round(b.freq * (ev.key === "ArrowLeft" ? 1 / step : step) * 100) / 100, 10, 20000);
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
            clamp(Math.round((gainDb || 0) * 10) / 10, -18, 18),
            1,
            "peaking"
        );
        st.bands.push(nb);
        st.selected = nb.id;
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
                body.appendChild(el("p", "peq-hint",
                    "A/B 用来快速比较两套设置。切换时会先把当前状态写回所在槽位。"));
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
            message: presetLibAvailable()
                ? "保存为标准格式（与 AutoEQ / EqualizerAPO 兼容）。同名预设会问一次再保存进去。"
                : "预设库模块未加载，将保存为旧格式。",
            value: cur,
            placeholder: "例如：HD600 哈曼补偿",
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
                message: "同名预设已经存在，保存会替换它的内容，替换后无法恢复。",
                detail: "如果想保留旧版本，请先改名（管理器里有「重命名」）。",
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
        // core.applyPreset 内部已写好 presetName / baseline / markDirty
        scheduleSave();
        try { X.apply(); } catch (e) { /* ignore */ }
        syncAll();
        flash("已载入：" + name);
    }

    function loadPresetWithConfirm(name) {
        if (!C.isPresetDirty || !C.isPresetDirty()) { loadPresetByName(name); return; }
        confirmDialog({
            title: "载入「" + name + "」？",
            message: "当前改动还没有保存成预设，载入后会丢失。",
            confirmLabel: "载入",
            onConfirm: function () { loadPresetByName(name); }
        });
    }

    function tagOf(item) {
        if (item.factory) return { cls: "peq-tag f", text: "内置" };
        if (item.source === "autoEQ") return { cls: "peq-tag a", text: "AutoEQ" };
        if (item.source === "migrated") return { cls: "peq-tag m", text: "已迁移" };
        return { cls: "peq-tag", text: "标准" };
    }

    function openPresetManager() {
        var api = openDialog({
            title: "预设库",
            subtitle: presetLibAvailable() ? "AutoEQ / EqualizerAPO 兼容" : "预设库模块缺失（降级模式）",
            wide: true,
            onClose: function () { if (managerApi === api) managerApi = null; },
            build: function (body, dlg) {
                var search = el("input", "peq-input");
                search.type = "text";
                search.setAttribute("placeholder", "搜索预设名 / 来源…");
                body.appendChild(search);
                var listWrap = el("div", "peq-list");
                if (listWrap.style) listWrap.style.marginTop = "10px";
                body.appendChild(listWrap);

                dlg.refresh = function () {
                    var kw = String(search.value || "").trim().toLowerCase();
                    clearChildren(listWrap);
                    var items = [];
                    try { items = C.listPresets() || []; } catch (e) { items = []; }
                    var shown = 0;
                    var st = state();
                    for (var i = 0; i < items.length; i++) {
                        var it = items[i];
                        var hay = (it.name + " " + (it.desc || "") + " " + (it.source || "")).toLowerCase();
                        if (kw && hay.indexOf(kw) < 0) continue;
                        shown++;
                        listWrap.appendChild(presetRow(it, st.presetName === it.name, dlg));
                    }
                    if (!shown) {
                        listWrap.appendChild(el("div", "peq-empty",
                            kw ? "没有匹配「" + kw + "」的预设" : "还没有自定义预设，先用右上角「保存」存一个。"));
                    }
                };

                search.addEventListener("input", function () { dlg.refresh(); });
                dlg.refresh();
            },
            actions: [
                {
                    label: "导入文件…", onClick: function () { importFromFile(); }
                },
                {
                    label: "粘贴导入…", onClick: function () { importFromPaste(); }
                },
                {
                    label: "导出全部", onClick: function () { exportAll(); }
                },
                { spacer: true },
                {
                    label: "关闭", kind: "on", onClick: function (a) { a.close(); }
                }
            ]
        });
        managerApi = api;
        if (typeof api.refresh === "function") {
            try { api.refresh(); } catch (e) { /* ignore */ }
        }
        return api;
    }

    function migratedCount() {
        var s = C.presetState ? C.presetState() : null;
        if (!s || !s.migrated) return 0;
        var m = s.migrated;
        if (typeof m === "number") return m;
        if (typeof m.migrated === "number") return m.migrated;
        return 0;
    }

    function presetRow(item, isCurrent, dlg) {
        var row = el("div", "peq-row" + (isCurrent ? " sel" : ""));
        row.setAttribute("data-preset", item.name);
        row.setAttribute("title", "双击载入「" + item.name + "」");
        var tag = tagOf(item);
        row.appendChild(el("span", "peq-rname", item.name));
        row.appendChild(el("span", tag.cls, tag.text));
        if (item.bands) row.appendChild(el("span", "peq-n", item.bands + " 段"));
        if (item.preamp) {
            row.appendChild(el("span", "peq-n", "Preamp " + (item.preamp > 0 ? "+" : "") + item.preamp + " dB"));
        }

        var actWrap = el("div");
        actWrap.style.display = "flex";
        actWrap.style.gap = "5px";

        var loadB = el("button", "peq-tbtn", "载入");
        loadB.type = "button";
        loadB.addEventListener("click", function () {
            if (dlg) dlg.close();
            loadPresetWithConfirm(item.name);
        });
        actWrap.appendChild(loadB);

        if (!item.factory) {
            var renameB = el("button", "peq-tbtn", "重命名");
            renameB.type = "button";
            renameB.addEventListener("click", function () { renamePresetFlow(item.name, dlg); });
            actWrap.appendChild(renameB);

            var replaceB = el("button", "peq-tbtn", "保存");
            replaceB.type = "button";
            replaceB.setAttribute("title", "用当前频段设置保存回「" + item.name + "」");
            replaceB.addEventListener("click", function () { overwritePresetFlow(item.name, dlg); });
            actWrap.appendChild(replaceB);

        }

        var delB = el("button", "peq-tbtn danger", "删除");
        delB.type = "button";
        delB.addEventListener("click", function () { deletePresetFlow(item.name, dlg); });
        actWrap.appendChild(delB);

        var expB = el("button", "peq-tbtn", "导出");
        expB.type = "button";
        expB.addEventListener("click", function () { exportPresetDialog(item.name); });
        actWrap.appendChild(expB);

        // 单击 = 选中高亮；双击整行 = 直接载入（最常用动作，不必再去按按钮）
        row.addEventListener("click", function (ev) {
            var t = ev && ev.target;
            if (t && t.tagName === "BUTTON") return;
            var sibs = row.parentNode && row.parentNode.children;
            if (sibs) {
                for (var si = 0; si < sibs.length; si++) {
                    if (sibs[si] && sibs[si].classList) sibs[si].classList.remove("sel");
                }
            }
            if (row.classList) row.classList.add("sel");
        });
        row.addEventListener("dblclick", function (ev) {
            var t = ev && ev.target;
            if (t && t.tagName === "BUTTON") return;
            if (dlg) dlg.close();
            loadPresetWithConfirm(item.name);
        });

        row.appendChild(actWrap);
        return row;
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
                    if (dlg && dlg.refresh) dlg.refresh();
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
                                if (dlg && dlg.refresh) dlg.refresh();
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
            message: "会把当前的频段设置写进这个预设，原来的内容无法恢复。",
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
        document.body.appendChild(inp);
        inp.addEventListener("change", function () {
            var f = inp.files && inp.files[0];
            if (!f) return;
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
            subtitle: "AutoEQ / EqualizerAPO / JSON / 旧版预设",
            wide: true,
            build: function (body) {
                body.appendChild(el("p", "peq-hint",
                    "直接粘贴 AutoEQ 的 ParametricEQ.txt 内容，或本插件导出的 JSON。例如："));
                var pre = el("pre", "peq-textarea");
                pre.style.minHeight = "70px";
                pre.textContent = "Preamp: -6.0 dB\nFilter 1: ON PK Fc 105 Hz Gain 5.5 dB Q 0.70\nFilter 2: ON LSC Fc 105 Hz Gain 5.5 dB Q 0.70";
                body.appendChild(pre);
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
                message: (res && res.error) || "既不是 AutoEQ/EqualizerAPO 文本，也不是本插件的预设 JSON。",
                detail: "支持的文本形式：Preamp: -6.0 dB + Filter 1: ON PK Fc 105 Hz Gain 5.5 dB Q 0.70",
                confirmLabel: "知道了",
                onConfirm: function () { }
            });
            return;
        }
        if (res.renamed) flash("已导入：" + res.name + "（重名，已加序号）");
        else flash("已导入：" + res.name);
        refreshManager();
        return res;
    }

    function refreshManager() {
        if (managerApi && typeof managerApi.refresh === "function") {
            try { managerApi.refresh(); } catch (e) { /* ignore */ }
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
                body.appendChild(el("p", "peq-hint",
                    "标准 EqualizerAPO 文本（Preamp + Filter 行），AutoEQ / Wavelet / EqualizerAPO 都能直接读；"
                    + "插件扩展参数写在 # fp3: 注释里，导入本插件时无损还原。"));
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
                body.appendChild(el("p", "peq-hint", "JSON 包，可整体再导入（重名自动加序号）。"));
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
        brand.appendChild(el("b", null, "NCMParametric"));
        brand.appendChild(el("i", null, "EQ"));
        brand.appendChild(el("span", "peq-ver", "v" + VERSION));
        head.appendChild(brand);

        var pgrp = el("div", "peq-presetgrp");
        var presetBtn = el("button", "peq-preset");
        presetBtn.type = "button";
        presetBtn.setAttribute("data-act", "lib");
        presetBtn.setAttribute("title", "打开预设库（双击也可以）");
        var pname = el("span", "peq-pname", "（未命名）");
        var star = el("span", "peq-star", "•");
        star.setAttribute("title", "有未保存的改动");
        presetBtn.appendChild(el("span", "peq-preset-label", "预设"));
        presetBtn.appendChild(pname);
        presetBtn.appendChild(star);
        pgrp.appendChild(presetBtn);
        pgrp.appendChild(btn("保存", "save"));
        presetBtn.appendChild(el("span", "peq-caret", "▾"));
        head.appendChild(pgrp);

        var tools = el("div", "peq-graph-tools");
        var output = el("section", "peq-output");
        var outputHead = el("div", "peq-output-head");
        var advanced = el("details", "peq-advanced");
        advanced.appendChild(el("summary", null, "引擎与限幅"));

        var gainWrap = el("div", "peq-gain");
        gainWrap.appendChild(el("span", null, "输出增益"));
        var gainRange = el("input");
        gainRange.type = "range";
        gainRange.setAttribute("min", "-24");
        gainRange.setAttribute("max", "24");
        gainRange.setAttribute("step", "0.5");
        gainRange.setAttribute("data-act", "outgain");
        gainRange.value = "0";
        gainRange.setAttribute("aria-label", "输出增益（dB）");
        gainRange.setAttribute("title", "输出增益（AutoEQ 的 Preamp 就在这里）");
        var gainVal = el("b", null, "0.0 dB");
        gainWrap.appendChild(gainRange);
        gainWrap.appendChild(gainVal);
        outputHead.appendChild(gainWrap);
        output.appendChild(outputHead);

        var engineSel = el("select", "peq-sel");
        engineSel.setAttribute("data-act", "engine");
        engineSel.setAttribute("title", "处理引擎：auto 优先 AudioWorklet，失败自动降级到 BiquadFilter");
        [["auto", "自动（推荐）"], ["worklet", "AudioWorklet"], ["native", "原生 Biquad"]].forEach(function (o) {
            var op = el("option", null, o[1]);
            op.setAttribute("value", o[0]);
            engineSel.appendChild(op);
        });
        var engineField = labeled("处理引擎", engineSel);

        var specBtn = btn("频谱", "spec", "on");
        specBtn.setAttribute("title", "显示/隐藏实时频谱");
        tools.appendChild(specBtn);
        var abBtn = btn("A / B", "ab");
        abBtn.setAttribute("title", "点击切换 A/B；右键打开对比面板");
        tools.appendChild(abBtn);
        tools.appendChild(btn("对比设置", "ab-settings"));
        var bypBtn = btn("BYPASS", "bypass", "peq-bypass");
        bypBtn.setAttribute("title", "全局旁路：真实绕过滤波器（快捷键 B）");
        var themeBtn = btn(theme === THEME_LIGHT ? "切换深色" : "切换浅色", "theme", "peq-theme");
        themeBtn.setAttribute("aria-label", "切换界面主题");
        themeBtn.setAttribute("title", theme === THEME_LIGHT ? "当前浅色主题，点击切换为深色" : "当前深色主题，点击切换为浅色");
        var headActions = el("div", "peq-head-actions");
        headActions.appendChild(bypBtn);
        headActions.appendChild(themeBtn);
        head.appendChild(headActions);
        r.appendChild(head);

        // ---------------- 画布 ----------------
        var graph = el("section", "peq-graph");
        var graphHead = el("div", "peq-section-head");
        graphHead.appendChild(el("h3", null, "频响曲线"));
        graphHead.appendChild(tools);
        graph.appendChild(graphHead);
        var stage = el("div", "peq-stage");
        var cv = el("canvas", "peq-canvas");
        stage.appendChild(cv);

        // 电平表：一个大表框内分左右两个声道，dB 刻度显示在条前面
        var meters = el("div", "peq-meters");
        var vuScale = el("div", "peq-vu-scale");
        meters.appendChild(vuScale);
        var mL = meterRow("L");
        var mR = meterRow("R");
        meters.appendChild(mL.row);
        meters.appendChild(mR.row);
        var VU_TICKS = [3, 0, -3, -6, -9, -12, -15, -18, -21, -24, -27, -30, -33, -36, -39];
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
        function legendItem(dotClass, text) {
            var item = el("span", "peq-legend-item");
            item.appendChild(el("i", "peq-legend-dot " + dotClass));
            item.appendChild(el("span", null, text));
            return item;
        }
        legend.appendChild(legendItem("curve", "频响曲线"));
        legend.appendChild(legendItem("spec", "实时频谱"));
        legend.appendChild(legendItem("vu", "输出峰值 L/R · dBFS"));
        graph.appendChild(legend);
        r.appendChild(graph);

        // ---------------- inspector ----------------
        var ins = el("div", "peq-ins");

        // 频段区（3.3.0）：第一行是色块节点，紧跟一行**只有三角**的展开按钮，
        // 展开后是每个频段的内联参数行（可直接改类型/频率/增益或斜率/Q），
        // 底部那一排 inspector 字段继续保留，两边同步。
        var bandHead = el("div", "peq-section-head");
        bandHead.appendChild(el("h3", null, "频段编辑"));
        ins.appendChild(bandHead);
        var strip = el("div", "peq-bandstrip");
        var chipRow = el("div", "peq-chiprow");
        var chips = el("div", "peq-chips");
        chipRow.appendChild(chips);

        var chevBtn = el("button", "peq-chevbtn");
        chevBtn.type = "button";
        chevBtn.setAttribute("data-act", "bandlist");
        chevBtn.setAttribute("aria-expanded", "false");
        chevBtn.setAttribute("title", "展开 / 收起频段参数");
        chevBtn.textContent = "展开频段表";
        bandHead.appendChild(chevBtn);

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
        fields.appendChild(labeled("类型", typeSel));

        var freqIn = numberInput("freq", "1", "10", "20000");
        fields.appendChild(labeled("频率", freqIn, "Hz"));

        var gainIn = numberInput("gain", "0.1", "-24", "24");
        fields.appendChild(labeled("增益", gainIn, "dB"));

        var qIn = numberInput("q", "0.01", "0.1", "24");
        var qLabel = el("span", null, "Q");
        var qWrap = labeledEl(qLabel, qIn);
        fields.appendChild(qWrap);

        var slopeSel = el("select", "peq-sel");
        slopeSel.setAttribute("data-act", "slope");
        [12, 24, 36, 48].forEach(function (s) {
            var op = el("option", null, s + " dB/oct");
            op.setAttribute("value", String(s));
            slopeSel.appendChild(op);
        });
        var slopeWrap = labeled("斜率", slopeSel);
        fields.appendChild(slopeWrap);

        var enBtn = el("button", "peq-tbtn", "启用");
        enBtn.type = "button";
        enBtn.setAttribute("data-act", "enable");
        fields.appendChild(enBtn);

        var delBtn = el("button", "peq-tbtn danger", "删除");
        delBtn.type = "button";
        delBtn.setAttribute("data-act", "band-del");
        fields.appendChild(delBtn);

        var editor = el("section", "peq-float");
        editor.hidden = true;
        var cardHead = el("header");
        cardHead.setAttribute("data-drag-handle", "1");
        cardHead.setAttribute("title", "拖动移动面板");
        var bandTitle = el("strong");
        var readout = el("span", "peq-ver");
        var close = btn("×", "close-editor");
        close.setAttribute("aria-label", "收起频段编辑器");
        cardHead.appendChild(bandTitle);
        cardHead.appendChild(readout);
        cardHead.appendChild(close);
        editor.appendChild(cardHead);
        editor.appendChild(fields);
        stage.appendChild(editor);
        var empty = el("div", "peq-editor-empty", "选择或添加一个频段以编辑参数");
        ins.appendChild(empty);
        r.appendChild(ins);

        // ---------------- 输出级（4.0.0）：真峰值限幅 ----------------
        // 静态 autoGain 只能按曲线峰值一次性让出余量，管不住瞬态与鼓点；
        // 这一排是「兜底不出爆音」：超过 ceiling 才动作，正常音量逐样本透明。
        var limRow = el("div", "peq-limrow");
        var limBtn = el("button", "peq-tbtn", "限幅");
        limBtn.type = "button";
        limBtn.setAttribute("data-act", "limit-toggle");
        limBtn.setAttribute("title", "真峰值限幅：超过天花板的瞬态会被压住（不是只看界面数字，真的改声音）");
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
        output.appendChild(advanced);
        r.appendChild(output);

        // ---------------- 页脚 ----------------
        var foot = el("div", "peq-foot");
        var dot = el("span", "peq-dot");
        var statusTxt = el("span", null, "初始化…");
        var flashTxt = el("span", "peq-flash", "");
        var statusPill = el("div", "peq-status");
        statusPill.appendChild(dot);
        statusPill.appendChild(statusTxt);
        foot.appendChild(statusPill);
        foot.appendChild(flashTxt);
        var links = el("div", "peq-links");
        links.appendChild(linkButton("源码仓库", REPO_URL));
        links.appendChild(linkButton("问题反馈", FEEDBACK_URL));
        foot.appendChild(links);
        r.appendChild(foot);

        refs = {
            root: r,
            presetName: pname,
            star: star,
            gainRange: gainRange,
            gainVal: gainVal,
            engineSel: engineSel,
            specBtn: specBtn,
            abBtn: abBtn,
            bypBtn: bypBtn,
            themeBtn: themeBtn,
            editor: editor, bandTitle: bandTitle, readout: readout,
            editorHead: cardHead,
            stage: stage,
            canvas: cv,
            chips: chips,
            strip: strip,
            fields: fields,
            empty: empty,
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
            qLabel: qLabel,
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
            refs.bandToggle.textContent = bandListOpen ? "收起频段表" : "展开频段表";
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
        if (m.hold) {
            m.hold.style.bottom = (hold * 100).toFixed(1) + "%";
            m.bar.className = m.bar.className.replace(" act", "") + (hold > 0.02 ? " act" : "");
        }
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
        if (refs.gainVal) refs.gainVal.textContent = fmtSigned(st.outputGain || 0) + " dB";
        if (refs.engineSel) refs.engineSel.value = st.engine || "auto";
        if (refs.bypBtn) {
            refs.bypBtn.className = "peq-btn peq-bypass" + (st.bypass ? " on" : "");
            refs.bypBtn.textContent = st.bypass ? "均衡已旁路" : "均衡已启用";
            refs.bypBtn.setAttribute("aria-pressed", String(!st.bypass));
        }
        if (refs.specBtn) {
            refs.specBtn.className = "peq-btn" + (st.spectrumEnabled !== false ? " on" : "");
            refs.specBtn.setAttribute("aria-pressed", String(st.spectrumEnabled !== false));
        }
        if (refs.abBtn) refs.abBtn.textContent = "A/B · " + (st.abSlot || "A");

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
                ? (degradedNative ? "native 引擎：用 DynamicsCompressor 近似（非真峰值）" : "")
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
                    c.style.borderLeftColor = C.colorOf(band, idx);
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
            var add = el("button", "peq-add", "+ 添加频段");
            add.type = "button";
            add.setAttribute("title", "添加频段（双击画布也能加）");
            add.addEventListener("click", function () {
                addBandAt(1000, 0);
            });
            refs.chips.appendChild(add);
        }

        if (bandListOpen) renderBandRows(st);

        syncInspector(b);
    }

    function syncInspector(b) {
        var has = !!b;
        if (!b || b.id !== editorBand) closeEditor();
        else {
            refs.editor.hidden = false;
            refs.bandTitle.textContent = "频段 " + (bands().indexOf(b) + 1);
            refs.editor.style.borderTopColor = C.colorOf(b, bands().indexOf(b));
        }
        refs.fields.hidden = !has;
        refs.empty.hidden = has;
        if (refs.typeSel) refs.typeSel.value = has ? b.type : "peaking";
        if (refs.freqIn) refs.freqIn.value = has ? String(Math.round(b.freq * 100) / 100) : "";
        if (refs.gainIn) refs.gainIn.value = has ? String(Math.round(b.gain * 10) / 10) : "";
        var isShelf = has && (b.type === "lowshelf" || b.type === "highshelf");
        var isCut = has && (b.type === "lowpass" || b.type === "highpass");
        if (refs.qWrap) refs.qWrap.style.display = isCut ? "none" : "flex";
        if (refs.slopeWrap) refs.slopeWrap.style.display = isCut ? "flex" : "none";
        if (refs.qIn) refs.qIn.value = has ? String(Math.round(b.q * 100) / 100) : "";
        if (refs.qLabel) refs.qLabel.textContent = isShelf ? "Q (斜率型)" : "Q";
        if (refs.slopeSel) refs.slopeSel.value = String(has ? (b.slope || 12) : 12);
        if (refs.gainIn) refs.gainIn.disabled = isCut;

        if (refs.enBtn) {
            var on = has && b.enabled !== false;
            refs.enBtn.className = "peq-tbtn" + (on ? "" : " muted");
            refs.enBtn.textContent = on ? "频段已启用" : "频段已停用";
            refs.enBtn.setAttribute("aria-pressed", String(on));
        }
        positionEditor(b);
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
        if (s.attached) parts.push(s.mode === "worklet" ? "Worklet" : "原生 Biquad");
        if (s.filters) parts.push(s.filters + " 级滤波");
        if (s.sampleRate) parts.push((s.sampleRate / 1000).toFixed(1) + " kHz");
        if (s.attached && s.contextState && s.contextState !== "running") parts.push("ctx:" + s.contextState);
        if (s.degraded) parts.push("已降级");
        if (s.lastError) parts.push("错误:" + String(s.lastError).slice(0, 40));
        var text = parts.join(" · ");
        if (text !== lastStatusText) {
            refs.status.textContent = text;
            lastStatusText = text;
        }
        if (refs.dot) {
            var cls = "peq-dot";
            if (s.lastError) cls += " err";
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
        return { x: cx, y: cy };
    }

    function editorIsHot() {
        if (drag || editorDrag || overEditor) return true;
        return !!(refs.editor && refs.editor.contains && document.activeElement && refs.editor.contains(document.activeElement));
    }

    function cancelEditorFade() {
        clearTimeout(dismissTimer);
        clearTimeout(fadeTimer);
        dismissTimer = fadeTimer = 0;
        if (!refs.editor) return;
        refs.editor.setAttribute("data-hot", editorIsHot() ? "1" : "0");
        refs.editor.setAttribute("data-phase", drag ? "drag" : "preview");
    }

    function closeEditor() {
        cancelEditorFade();
        editorBand = null;
        overEditor = false;
        editorDragPos = null;
        editorDrag = null;
        if (refs.editor) {
            if (refs.editor.removeAttribute) refs.editor.removeAttribute("data-dragging");
            else refs.editor.setAttribute("data-dragging", "0");
            if (refs.editor.removeAttribute) refs.editor.removeAttribute("data-hot");
            else refs.editor.setAttribute("data-hot", "0");
        }
        if (refs.editor) refs.editor.hidden = true;
    }

    function scheduleEditorFade() {
        var card = refs.editor;
        if (!editorBand || !card || overEditor || drag || editorDragPos || editorDrag || dismissTimer || fadeTimer) return;
        dismissTimer = setTimeout(function () {
            dismissTimer = 0;
            if (overEditor || drag || card.contains(document.activeElement)) return;
            card.setAttribute("data-hot", "0");
            card.setAttribute("data-phase", "leaving");
            fadeTimer = setTimeout(closeEditor, 165);
        }, 240);
    }

    function editorBounds() {
        var card = refs.editor;
        var w = (card && card.offsetWidth) || 290;
        var h = (card && card.offsetHeight) || 120;
        var pw = (plot && plot.w) || (refs.stage && refs.stage.offsetWidth) || 300;
        var ph = (plot && plot.h) || (refs.stage && refs.stage.offsetHeight) || 200;
        return { w: w, h: h, maxL: Math.max(4, pw - w - 4), maxT: Math.max(5, ph - h - 5) };
    }

    function positionEditor(band) {
        if (!plot || !plot.ready || !band || !refs.editor || refs.editor.hidden) return;
        var card = refs.editor;
        var bb = editorBounds();
        var left, top;
        if (editorDragPos) {
            left = clamp(editorDragPos.left, 4, bb.maxL);
            top = clamp(editorDragPos.top, 5, bb.maxT);
            editorDragPos = { left: left, top: top };
        } else {
            var x = plot.freqToX(band.freq);
            var y = plot.dbToY(isCutType(band.type) ? 0 : band.gain);
            var right = plot.w - 64;
            left = x + 15 + bb.w <= right ? x + 15 : x - bb.w - 15;
            left = Math.max(4, Math.min(right - bb.w, left));
            top = Math.max(5, Math.min(plot.h - bb.h - 5, y - bb.h / 2));
        }
        card.style.left = left + "px";
        card.style.top = top + "px";
    }

    function onEditorDragStart(ev) {
        if (!refs.editor || refs.editor.hidden) return;
        var t = ev && ev.target;
        if (t && (t.tagName === "BUTTON" || (t.getAttribute && t.getAttribute("data-act")))) return;
        if (ev && typeof ev.button === "number" && ev.button !== 0) return;
        cancelEditorFade();
        editorDrag = {
            startX: ev && ev.clientX != null ? ev.clientX : 0,
            startY: ev && ev.clientY != null ? ev.clientY : 0,
            startLeft: parseFloat(refs.editor.style.left) || 0,
            startTop: parseFloat(refs.editor.style.top) || 0
        };
        refs.editor.setAttribute("data-dragging", "1");
        refs.editor.setAttribute("data-hot", "1");
        try {
            if (refs.editorHead && refs.editorHead.setPointerCapture && ev && ev.pointerId != null) {
                refs.editorHead.setPointerCapture(ev.pointerId);
            }
        } catch (e) { /* old CEF */ }
        if (ev && ev.preventDefault) ev.preventDefault();
    }

    function onEditorDragMove(ev) {
        if (!editorDrag || !refs.editor) return;
        var cx = ev && ev.clientX != null ? ev.clientX : 0;
        var cy = ev && ev.clientY != null ? ev.clientY : 0;
        var bb = editorBounds();
        var left = clamp(editorDrag.startLeft + (cx - editorDrag.startX), 4, bb.maxL);
        var top = clamp(editorDrag.startTop + (cy - editorDrag.startY), 5, bb.maxT);
        editorDragPos = { left: left, top: top };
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
        cancelEditorFade();
        if (editorBand && !overEditor) scheduleEditorFade();
    }

    function openEditor(band) {
        if (!band) return;
        if (editorBand !== band.id) {
            editorDragPos = null;
            editorDrag = null;
            if (refs.editor) {
                if (refs.editor.removeAttribute) refs.editor.removeAttribute("data-dragging");
                else refs.editor.setAttribute("data-dragging", "0");
            }
        }
        cancelEditorFade();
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
            refs.editor.setAttribute("data-hot", "0");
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
        hover = { x: p.x, y: p.y };
        if (!drag) {
            if (canvasEl && canvasEl.style) {
                var hit = plot && plot.ready ? plot.hitBand(bands(), p.x, p.y, 30) : null;
                if (hit) {
                    if (dismissTimer || fadeTimer) cancelEditorFade();
                    if (editorBand !== hit.band.id && !refs.editor.contains(document.activeElement) && !editorDragPos) openEditor(hit.band);
                } else scheduleEditorFade();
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
            var f = plot.xToFreq(p.x);
            band.freq = clamp(Math.round(f * (f < 100 ? 10 : 1)) / (f < 100 ? 10 : 1), 10, 20000);
            var gv = plot.yToDb(p.y);
            band.gain = clamp(Math.round(gv * 10) / 10, -24, 24);
        }
        commit();
        syncFieldsOnly();
        if (ev.preventDefault) ev.preventDefault();
    }

    function onPointerUp() {
        if (!drag) return;
        drag = null;
        cancelEditorFade();
        if (!hover) scheduleEditorFade();
        scheduleSave();
    }

    function onDoubleClick(ev) {
        if (!plot || !plot.ready) return;
        var p = canvasPoint(ev);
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
        if (refs.editorHead) {
            refs.editorHead.addEventListener("pointerdown", onEditorDragStart);
            refs.editorHead.addEventListener("pointermove", onEditorDragMove);
            refs.editorHead.addEventListener("pointerup", onEditorDragEnd);
            refs.editorHead.addEventListener("pointercancel", onEditorDragEnd);
        }
        refs.editor.addEventListener("pointerenter", function () {
            overEditor = true;
            cancelEditorFade();
        });
        refs.editor.addEventListener("pointerleave", function () {
            overEditor = false;
            cancelEditorFade();
            scheduleEditorFade();
        });
        refs.editor.addEventListener("focusin", cancelEditorFade);
        refs.editor.addEventListener("focusout", function () {
            cancelEditorFade();
            scheduleEditorFade();
        });
        root.addEventListener("pointerdown", function (event) {
            if (editorBand && event.target !== canvasEl && !refs.editor.contains(event.target) && !refs.chips.contains(event.target)) closeEditor();
        });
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
                case "spec":
                    st.spectrumEnabled = st.spectrumEnabled === false;
                    if (!st.spectrumEnabled) releaseSpectrumTap();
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
                    if (refs.gainVal) refs.gainVal.textContent = fmtSigned(st.outputGain) + " dB";
                    commit();
                    break;
                case "freq":
                    if (!b) return;
                    b.freq = clamp(v, 10, 20000);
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
                    if (act === "brow-freq") rb.freq = clamp(v, 10, 20000);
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
                if (!drag) scheduleEditorFade();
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
    function frame() {
        if (!running) return;
        rafId = g.requestAnimationFrame(frame);
        if (!plot || !root || root.isConnected === false || document.hidden === true) return;

        if (!plot.ready) {
            if (!plot.ensureSize()) {
                // 布局还没准备好：每帧重试，最多 ~2 秒；之后靠 ResizeObserver / resize 事件
                if (sizeRetry < 120) sizeRetry++;
                return;
            }
            sizeRetry = 0;
        }

        var st = state();
        var an = st.spectrumEnabled !== false ? spectrumAnalyser() : null;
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
        if (editorBand) refs.readout.textContent = "";
        // 电平表每帧刷新：峰值表的起音不跟帧率对齐就会漏鼓点
        paintLevels(timeNow());
        try {
            plot.draw({
                bands: st.bands,
                selected: st.selected,
                sampleRate: X.state && X.state.ctx ? X.state.ctx.sampleRate : 48000,
                spectrumDb: dbBuf,
                spectrumBytes: bytes,
                spectrumMinDb: minDb,
                spectrumMaxDb: maxDb,
                bins: bins,
                spectrumSmoothing: st.spectrumSmoothing,
                decay: st.spectrumDecay,
                externalMeters: true,
                inPeak: meter ? meter.inPeak : 0,
                outPeak: meter ? meter.outPeak : 0,
                bypass: !!st.bypass,
                showSpectrum: st.spectrumEnabled !== false,
                hover: hover
            });
        } catch (e) {
            // 绘图异常不应打断界面：只在页脚提示，限制频率
            if (refs.status) refs.status.textContent = "绘图异常：" + (e && e.message);
        }
    }

    // =====================================================================
    // 尺寸：ResizeObserver + window.resize + 双 rAF（修 #1）
    // =====================================================================
    function watchSize() {
        var stage = refs.stage;
        var RO = g.ResizeObserver || (typeof ResizeObserver !== "undefined" ? ResizeObserver : null);
        if (RO && stage) {
            try {
                resizeObserver = new RO(function () {
                    if (plot) plot.invalidateSize();
                });
                resizeObserver.observe(stage);
            } catch (e) {
                resizeObserver = null;
            }
        }
        if (g.addEventListener) g.addEventListener("resize", onWinResize);
    }

    function onWinResize() {
        if (plot) plot.invalidateSize();
        // 窗口尺寸变化后连续两帧再量一次（CEF 里布局更新有时滞后一帧）
        var raf = g.requestAnimationFrame;
        if (raf) {
            raf(function () {
                if (plot) plot.ensureSize(true);
                raf(function () { if (plot) plot.ensureSize(true); });
            });
        } else if (plot) {
            plot.ensureSize(true);
        }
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

        if (PL && PL.create) {
            plot = PL.create(canvasEl);
            plot.invalidateSize();
        }
        applyTheme(theme, false);

        bindUI();
        watchSize();
        syncAll();
        toggleBandList(bandListOpen);   // 恢复上一次的展开/收起状态
        updateStatus();

        statusTimer = setInterval(updateStatus, 1000);
        running = true;
        sizeRetry = 0;
        var raf = g.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); };
        rafId = raf(frame);

        // 首次进入的「诡异拉伸」就是因为容器还没布局：mount 后连续两帧再量
        raf(function () {
            if (plot) plot.ensureSize(true);
            raf(function () { if (plot) plot.ensureSize(true); });
        });

        return root;
    }

    function destroy() {
        closeEditor();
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
        editorBand = null;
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
