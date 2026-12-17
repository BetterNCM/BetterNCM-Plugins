/**
 * peq-plot.js — NCMParametricEQ 的频谱/曲线画布
 * frontendplay-parametric-eq 3.1.0
 *
 * 设计目标（对齐 Pro-Q 的观感，但不复制其资产）：
 *   - 深色玻璃底 + 细网格 + 频率/增益刻度；
 *   - 实时频谱（填充渐变 + 平滑峰值线）；
 *   - 每个频段一条淡色独立曲线，总曲线高亮描边 + 辉光；
 *   - 频段节点是实心圆 + 类型字形，选中时有白色描边与参数气泡；
 *   - 悬停十字线 + 右上角读数；
 *   - 右侧输入/输出电平条。
 *
 * ⚠ 关于「刚进入界面诡异拉伸」（用户报告 #1）：
 *   旧实现 resize() 里对 rect 做了 `Math.max(160, …)` 兜底下限——面板刚挂载、
 *   容器还没布局时 rect 为 0，于是位图按 320×200 建立，而 CSS 把 canvas 拉到
 *   容器的真实尺寸（如 900×260），结果就是**位图被拉伸**，只有改动窗口尺寸触发
 *   resize 才恢复正常。
 *   现在的规则：**矩形不可用就不建位图、这一帧不画**，交给 ResizeObserver /
 *   双 rAF 重试；位图尺寸永远等于 容器 CSS 尺寸 × dpr。
 *
 * License: GPL-3.0-or-later
 */
(function (g) {
    "use strict";

    if (g.FP3PeqPlot) return;

    var F_MIN = 20;
    var F_MAX = 20000;
    var DB_MIN = -18;
    var DB_MAX = 18;
    var LOG_F_MIN = Math.log(F_MIN) / Math.LN10;
    var LOG_F_MAX = Math.log(F_MAX) / Math.LN10;

    var CURVE_POINTS = 360;
    var SPEC_BINS = 240;

    // 频谱刻度：真 dBFS 窗口（和 EQ 增益的 ±18dB 是两个刻度的东西，别再混用）
    // 3.3.0：上沿从 -6 改成 0。满刻度音乐（母带 -0.1dBFS）在 -6 顶格会被削成一条平顶，
    // 观感就是「方块频谱」；0 dBFS 是数字音频的真实天花板，正常内容不会贴顶。
    var SPEC_DB_MIN = -100;
    var SPEC_DB_MAX = 0;
    var SPEC_FLOOR = -200;      // 「无信号」的存储值，远低于显示下沿
    var SPEC_FALL_DB = 30;      // 峰值回落速度 dB/s

    // 绘图区内边距（给刻度留位置）
    var PAD = { left: 34, right: 104, top: 16, bottom: 20 };

    var GRID_FREQS = [20, 30, 50, 70, 100, 200, 300, 500, 700, 1000, 2000, 3000, 5000, 7000, 10000, 20000];
    var LABEL_FREQS = { 20: "20", 50: "50", 100: "100", 200: "200", 500: "500", 1000: "1k", 2000: "2k", 5000: "5k", 10000: "10k", 20000: "20k" };
    var GRID_DBS = [-18, -12, -6, -3, 0, 3, 6, 12, 18];

    var THEMES = {
        dark: {
            bg0: "#0d1117", bg1: "#161d26",
            grid: "rgba(148,163,184,0.07)", gridStrong: "rgba(148,163,184,0.13)",
            zero: "rgba(148,163,184,0.25)", text: "rgba(226,232,240,0.55)", textStrong: "rgba(241,245,249,0.92)",
            sum: "#60a5fa", sumFill: "rgba(96,165,250,0.14)", axis: "rgba(148,163,184,0.16)",
            specFillTop: "rgba(96,165,250,0.30)", specFillMid: "rgba(96,165,250,0.12)", specFillBottom: "rgba(96,165,250,0.01)",
            specFillSolid: "rgba(96,165,250,0.14)", specPeak: "rgba(96,165,250,0.34)", specTop: "rgba(96,165,250,0.85)",
            emptyLine: "rgba(148,163,184,0.35)", bypassFill: "rgba(148,163,184,0.08)",
            curveGlow: "rgba(96,165,250,0.45)", bypassStroke: "rgba(148,163,184,0.45)",
            nodeDisabledFill: "rgba(71,85,105,0.95)", nodeSelectedStroke: "#f8fafc", nodeDisabledSlash: "rgba(226,232,240,0.55)",
            nodeLabelBg: "rgba(15,23,42,0.94)", nodeLabelText: "rgba(241,245,249,0.95)",
            hoverLine: "rgba(148,163,184,0.30)", hoverBg: "rgba(15,23,42,0.94)",
            meterTrack: "rgba(148,163,184,0.12)", meterIn: "rgba(96,165,250,0.90)", meterOut: "rgba(52,211,153,0.92)"
        },
        light: {
            bg0: "#ffffff", bg1: "#f8fafc",
            grid: "rgba(15,23,42,0.045)", gridStrong: "rgba(15,23,42,0.09)",
            zero: "rgba(15,23,42,0.16)", text: "rgba(15,23,42,0.48)", textStrong: "rgba(15,23,42,0.86)",
            sum: "#2563eb", sumFill: "rgba(37,99,235,0.10)", axis: "rgba(15,23,42,0.10)",
            specFillTop: "rgba(37,99,235,0.22)", specFillMid: "rgba(37,99,235,0.09)", specFillBottom: "rgba(37,99,235,0.01)",
            specFillSolid: "rgba(37,99,235,0.10)", specPeak: "rgba(37,99,235,0.28)", specTop: "rgba(37,99,235,0.72)",
            emptyLine: "rgba(15,23,42,0.22)", bypassFill: "rgba(15,23,42,0.04)",
            curveGlow: "rgba(37,99,235,0.35)", bypassStroke: "rgba(15,23,42,0.28)",
            nodeDisabledFill: "rgba(226,232,240,0.90)", nodeSelectedStroke: "#0f172a", nodeDisabledSlash: "rgba(15,23,42,0.40)",
            nodeLabelBg: "rgba(255,255,255,0.96)", nodeLabelText: "rgba(15,23,42,0.90)",
            hoverLine: "rgba(15,23,42,0.16)", hoverBg: "rgba(255,255,255,0.94)",
            meterTrack: "rgba(15,23,42,0.07)", meterIn: "rgba(37,99,235,0.85)", meterOut: "rgba(16,185,129,0.90)"
        }
    };
    var C = THEMES.dark;

    function logFreqToNorm(f) {
        var v = Math.log(Math.max(1, f)) / Math.LN10;
        var t = (v - LOG_F_MIN) / (LOG_F_MAX - LOG_F_MIN);
        return t < 0 ? 0 : (t > 1 ? 1 : t);
    }

    function smoothstep(t) { return t * t * (3 - 2 * t); }

    function Plot(canvas) {
        this.canvas = canvas || null;
        this.ctx = canvas && canvas.getContext ? canvas.getContext("2d") : null;
        this.w = 0;
        this.h = 0;
        this.dpr = 1;
        this.ready = false;
        this.sizeDirty = true;
        this.hover = null;
        this.lastDrawAt = 0;
        this.theme = "dark";
        C = THEMES.dark;

        this.curveFreqs = new Float32Array(CURVE_POINTS);
        this.curveOut = new Float32Array(CURVE_POINTS);
        this.bandOut = new Float32Array(CURVE_POINTS);
        // 频谱一律在 dB 域里存（真值，不做 8bit 量化）
        this.specDb = new Float32Array(SPEC_BINS);
        this.specPeakDb = new Float32Array(SPEC_BINS);
        this.specTargetDb = new Float32Array(SPEC_BINS);
        this.specDb.fill(SPEC_FLOOR);
        this.specPeakDb.fill(SPEC_FLOOR);
        this.specTargetDb.fill(SPEC_FLOOR);
        this.byteDb = new Float32Array(1024);
        // 每列的 FFT bin 窗口（分数位置）：窗口宽度 ≤1 bin 时插值取值，
        // 宽度 >1 bin 时取窗口内最大值 —— 这就是「常规频谱软件」的做法。
        this.binLo = new Float32Array(SPEC_BINS);
        this.binHi = new Float32Array(SPEC_BINS);
        this.colRaw = new Float32Array(SPEC_BINS);
        this.colAmp = new Float32Array(SPEC_BINS);
        this.colSmooth = new Float32Array(SPEC_BINS);
        this.specY = new Float32Array(SPEC_BINS);
        this.specPeakY = new Float32Array(SPEC_BINS);
        this.lastBins = 0;
        this.lastSampleRate = 0;
        this.lastFrameAt = 0;
        this.buildFreqTable();
    }

    Plot.prototype.buildFreqTable = function () {
        for (var i = 0; i < CURVE_POINTS; i++) {
            var t = i / (CURVE_POINTS - 1);
            this.curveFreqs[i] = Math.pow(10, LOG_F_MIN + t * (LOG_F_MAX - LOG_F_MIN));
        }
    };

    Plot.prototype.setTheme = function (theme) {
        this.theme = theme === "light" ? "light" : "dark";
        C = THEMES[this.theme];
    };

    // 对数频带 → FFT bin 的**分数位置**。
    // 旧实现按 [i0,i1] 取区间最大值：对数低端一个 log bin 覆盖几十个 FFT bin（峰值被抬高且低端整片削顶），
    // 高端又多个 log bin 落在同一个 FFT bin 上（相邻列取到同一个值 → 阶梯/方块感）。
    // 现在改为「对数几何中心频率 → 分数 bin 位置 → 线性插值」，配合真 dB 数据，峰值是尖的。
    // 每列对应一段对数频率区间 → 换成 FFT bin 的分数窗口 [lo, hi]
    Plot.prototype.buildBinTable = function (bins, sampleRate) {
        var nyq = (sampleRate || 48000) / 2;
        if (!(bins > 0) || !(nyq > 0)) return;
        var maxPos = bins - 1;
        var span = LOG_F_MAX - LOG_F_MIN;
        for (var b = 0; b < SPEC_BINS; b++) {
            var fLo = Math.pow(10, LOG_F_MIN + (b / SPEC_BINS) * span);
            var fHi = Math.pow(10, LOG_F_MIN + ((b + 1) / SPEC_BINS) * span);
            var lo = fLo / nyq * bins;
            var hi = fHi / nyq * bins;
            if (!(lo >= 0)) lo = 0;
            if (!(hi >= lo)) hi = lo;
            if (lo > maxPos) lo = maxPos;
            if (hi > maxPos) hi = maxPos;
            this.binLo[b] = lo;
            this.binHi[b] = hi;
        }
        this.lastBins = bins;
        this.lastSampleRate = sampleRate || 48000;
    };

    function dbToAmp(db) {
        if (!isFinite(db)) return 0;
        if (db < -160) return 0;
        return Math.pow(10, db / 20);
    }

    function ampToDb(amp) {
        if (!(amp > 1e-10)) return SPEC_FLOOR;
        return 20 * Math.log(amp) / Math.LN10;
    }

    // dB → 0..1（频谱自己的窗口，和 EQ 的 ±18dB 完全是两套刻度）
    Plot.prototype.specNorm = function (db) {
        if (!isFinite(db)) db = SPEC_DB_MIN;
        var t = (db - SPEC_DB_MIN) / (SPEC_DB_MAX - SPEC_DB_MIN);
        return t < 0 ? 0 : (t > 1 ? 1 : t);
    };

    // ------------------------------------------------------------------
    // 尺寸：矩形不可用就不建位图（这正是修 #1 的关键）
    // ------------------------------------------------------------------
    Plot.prototype.invalidateSize = function () { this.sizeDirty = true; };

    Plot.prototype.ensureSize = function (force) {
        var c = this.canvas;
        if (!c) return false;
        if (!force && !this.sizeDirty && this.ready) return true;

        var rect = null;
        try {
            rect = c.getBoundingClientRect ? c.getBoundingClientRect() : null;
        } catch (e) { rect = null; }

        var w = rect ? Math.round(rect.width) : 0;
        var h = rect ? Math.round(rect.height) : 0;
        if (!rect || w < 32 || h < 32) {
            // 容器还没布局：保持 ready=false，绝不建立错尺寸位图
            this.ready = false;
            this.sizeDirty = true;
            return false;
        }

        var dpr = Math.min(2, g.devicePixelRatio || 1);
        this.w = w;
        this.h = h;
        this.dpr = dpr;
        var pw = Math.round(w * dpr);
        var ph = Math.round(h * dpr);
        if (c.width !== pw) c.width = pw;
        if (c.height !== ph) c.height = ph;
        if (this.ctx && this.ctx.setTransform) this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.ready = true;
        this.sizeDirty = false;
        return true;
    };

    // 兼容旧调用名
    Plot.prototype.resize = function () { return this.ensureSize(true); };

    // 绘图区（去掉刻度边距后的矩形）
    Plot.prototype.plotRect = function () {
        var pl = PAD.left;
        var pt = PAD.top;
        var pr = this.w - PAD.right;
        var pb = this.h - PAD.bottom;
        if (pr - pl < 8) { pl = 0; pr = this.w; }
        if (pb - pt < 8) { pt = 0; pb = this.h; }
        return { x: pl, y: pt, w: pr - pl, h: pb - pt };
    };

    Plot.prototype.freqToX = function (f) {
        var r = this.plotRect();
        return r.x + logFreqToNorm(f) * r.w;
    };

    Plot.prototype.xToFreq = function (x) {
        var r = this.plotRect();
        var t = r.w > 0 ? (x - r.x) / r.w : 0;
        t = t < 0 ? 0 : (t > 1 ? 1 : t);
        return Math.pow(10, LOG_F_MIN + t * (LOG_F_MAX - LOG_F_MIN));
    };

    Plot.prototype.dbToY = function (db) {
        var r = this.plotRect();
        var t = (db - DB_MIN) / (DB_MAX - DB_MIN);
        t = t < 0 ? 0 : (t > 1 ? 1 : t);
        return r.y + r.h - t * r.h;
    };

    Plot.prototype.yToDb = function (y) {
        var r = this.plotRect();
        var t = r.h > 0 ? 1 - (y - r.y) / r.h : 0.5;
        t = t < 0 ? 0 : (t > 1 ? 1 : t);
        return DB_MIN + t * (DB_MAX - DB_MIN);
    };

    // ------------------------------------------------------------------
    // 频谱数据
    // ------------------------------------------------------------------
    // 线性插值取一个分数 bin 位置的 dB 值（-Infinity 视为底噪）
    function sampleDb(arr, len, pos) {
        if (!(len > 0)) return SPEC_FLOOR;
        if (!(pos > 0)) {
            var v0 = arr[0];
            return isFinite(v0) ? v0 : SPEC_FLOOR;
        }
        if (pos >= len - 1) {
            var v1 = arr[len - 1];
            return isFinite(v1) ? v1 : SPEC_FLOOR;
        }
        var i0 = Math.floor(pos);
        var frac = pos - i0;
        var a = arr[i0];
        var b = arr[i0 + 1];
        if (!isFinite(a)) a = SPEC_FLOOR;
        if (!isFinite(b)) b = SPEC_FLOOR;
        return a + (b - a) * frac;
    }

    /**
     * 一列 = 一段对数频率区间。区间窄于 1 个 bin 时插值取点（低频，保证不出现台阶），
     * 宽于 1 个 bin 时取窗口内最大值（中高频，保证偶发窄峰不被平均掉）。
     * 这就是常规频谱分析仪「看起来正常」的关键：不是把所有 bin 平均成一条糊线，
     * 也不是只取一个点导致漏峰。
     */
    function columnDb(arr, len, lo, hi) {
        if (!(len > 0)) return SPEC_FLOOR;
        if (hi - lo < 1) return sampleDb(arr, len, (lo + hi) * 0.5);
        var i0 = Math.floor(lo);
        var i1 = Math.ceil(hi);
        if (i0 < 0) i0 = 0;
        if (i1 > len - 1) i1 = len - 1;
        var mx = SPEC_FLOOR;
        for (var i = i0; i <= i1; i++) {
            var v = arr[i];
            if (!isFinite(v)) continue;
            if (v > mx) mx = v;
        }
        return mx;
    }

    // 主入口：真 dB 数据（getFloatFrequencyData）
    Plot.prototype.pushSpectrumDb = function (data, bins, sampleRate, decay) {
        if (!data || !(bins > 0)) return;
        if (bins !== this.lastBins || sampleRate !== this.lastSampleRate) {
            this.buildBinTable(bins, sampleRate);
        }
        var d = decay;
        if (!(d > 0.2 && d < 1)) d = 0.9;

        var now = Date.now();
        var dt = this.lastFrameAt > 0 ? (now - this.lastFrameAt) / 1000 : 1 / 60;
        if (!(dt > 0) || dt > 0.25) dt = 1 / 60;
        this.lastFrameAt = now;
        var fall = SPEC_FALL_DB * dt;

        var atk = 0.7;
        var rel = 0.05 + (1 - d) * 0.62;        // decay 越接近 1，回落越慢
        var floorDb = SPEC_DB_MIN - 30;
        var b;

        // 1) 每列取原始 dB
        var raw = this.colRaw;
        for (b = 0; b < SPEC_BINS; b++) {
            var v = columnDb(data, bins, this.binLo[b], this.binHi[b]);
            if (!isFinite(v) || v < floorDb) v = floorDb;
            raw[b] = v;
        }

        // 2) 横向平滑放在**线性幅度域**做：[1 2 4 2 1]/10。
        //    如果在 dB 域平均，一个尖峰会被邻列的 -100dB 底噪拖低成一半高度，
        //    看起来就是「峰被削平」；线性域平均只掉 3~6dB，符合真实分析仪的观感。
        var amp = this.colAmp;
        for (b = 0; b < SPEC_BINS; b++) amp[b] = dbToAmp(raw[b]);
        var sm = this.colSmooth;
        for (b = 0; b < SPEC_BINS; b++) {
            var a0 = amp[b > 1 ? b - 2 : 0];
            var a1 = amp[b > 0 ? b - 1 : 0];
            var a2 = amp[b];
            var a3 = amp[b < SPEC_BINS - 1 ? b + 1 : SPEC_BINS - 1];
            var a4 = amp[b < SPEC_BINS - 2 ? b + 2 : SPEC_BINS - 1];
            sm[b] = (a0 + a1 * 2 + a2 * 4 + a3 * 2 + a4) * 0.1;
        }

        // 3) 时间平滑（攻击快、释放按 decay），峰值包络独立按 dB/s 回落
        for (b = 0; b < SPEC_BINS; b++) {
            var target = ampToDb(sm[b]);
            if (target < floorDb) target = floorDb;
            this.specTargetDb[b] = target;
            var cur = this.specDb[b];
            this.specDb[b] = cur + (target - cur) * (target > cur ? atk : rel);
            var hold = this.specPeakDb[b] - fall;
            if (hold < target) hold = target;
            if (hold < floorDb) hold = floorDb;
            this.specPeakDb[b] = hold;
        }
    };

    // 兼容入口：getByteFrequencyData（0..255 → minDb..maxDb 线性还原成 dB）
    Plot.prototype.pushSpectrum = function (bytes, bins, sampleRate, decay, minDb, maxDb) {
        if (!bytes || !(bins > 0)) return;
        var min = isFinite(minDb) ? minDb : -100;
        var max = isFinite(maxDb) ? maxDb : -30;
        if (this.byteDb.length < bins) this.byteDb = new Float32Array(bins);
        var out = this.byteDb;
        var span = (max - min) / 255;
        for (var i = 0; i < bins; i++) out[i] = min + bytes[i] * span;
        this.pushSpectrumDb(out.subarray(0, bins), bins, sampleRate, decay);
    };

    Plot.prototype.resetSpectrum = function () {
        for (var i = 0; i < SPEC_BINS; i++) {
            this.specDb[i] = SPEC_FLOOR;
            this.specPeakDb[i] = SPEC_FLOOR;
            this.specTargetDb[i] = SPEC_FLOOR;
        }
        this.lastFrameAt = 0;
    };

    // ------------------------------------------------------------------
    // 绘制
    // ------------------------------------------------------------------
    Plot.prototype.paintBackground = function () {
        var ctx = this.ctx;
        var w = this.w;
        var h = this.h;
        var grad = ctx.createLinearGradient ? ctx.createLinearGradient(0, 0, 0, h) : null;
        if (grad) {
            grad.addColorStop(0, C.bg0);
            grad.addColorStop(1, C.bg1);
            ctx.fillStyle = grad;
        } else {
            ctx.fillStyle = C.bg0;
        }
        ctx.fillRect(0, 0, w, h);
    };

    Plot.prototype.paintGrid = function () {
        var ctx = this.ctx;
        var r = this.plotRect();
        var i;
        ctx.lineWidth = 1;
        if (ctx.setLineDash) ctx.setLineDash([]);

        // 纵向频率线
        for (i = 0; i < GRID_FREQS.length; i++) {
            var f = GRID_FREQS[i];
            var x = Math.round(this.freqToX(f)) + 0.5;
            var labelled = LABEL_FREQS[f];
            ctx.strokeStyle = labelled ? C.gridStrong : C.grid;
            ctx.beginPath();
            ctx.moveTo(x, r.y);
            ctx.lineTo(x, r.y + r.h);
            ctx.stroke();
            if (labelled) {
                ctx.fillStyle = C.text;
                ctx.textAlign = "center";
                ctx.fillText(labelled, x, r.y + r.h + 13);
            }
        }

        // 横向 dB 线
        for (i = 0; i < GRID_DBS.length; i++) {
            var db = GRID_DBS[i];
            var y = Math.round(this.dbToY(db)) + 0.5;
            ctx.strokeStyle = db === 0 ? C.zero : (db % 6 === 0 ? C.gridStrong : C.grid);
            ctx.beginPath();
            ctx.moveTo(r.x, y);
            ctx.lineTo(r.x + r.w, y);
            ctx.stroke();
            if (db % 6 === 0 || db === 0) {
                ctx.fillStyle = C.text;
                ctx.textAlign = "right";
                ctx.fillText((db > 0 ? "+" : "") + db, r.x - 7, y + 3.5);
            }
        }

        // 绘图区边框
        ctx.strokeStyle = C.axis;
        ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
    };

    // 用二次曲线做中点平滑：相邻顶点间插一个控制点，
    // 比直接 lineTo 更接近「分析仪」的观感，同时不会把尖峰抹平成一个平台。
    // skipMove=true 时**不**自己 moveTo：调用方已经把当前点放在 (x0, ys[0]) 上，
    // 再 moveTo 一次会把填充路径切成两个子路径 —— 填充结果变成
    // 「频谱曲线 + 右下角连一条斜线」的楔形，看起来就是一道斜着的蓝色渐变（4.1.0 修复）。
    function traceSmooth(ctx, ys, x0, dx, n, skipMove) {
        if (n <= 1) return;
        if (!skipMove) ctx.moveTo(x0, ys[0]);
        for (var i = 1; i < n - 1; i++) {
            var cx = x0 + i * dx;
            var cy = ys[i];
            var mx = x0 + (i + 0.5) * dx;
            var my = (ys[i] + ys[i + 1]) * 0.5;
            ctx.quadraticCurveTo(cx, cy, mx, my);
        }
        ctx.lineTo(x0 + (n - 1) * dx, ys[n - 1]);
    }

    /** 频谱：真 dB 数据 → 自己的 dBFS 刻度 → 平滑路径（峰值是尖的，不会削顶成方块） */
    Plot.prototype.paintSpectrum = function (scale) {
        if (!this.ctx) return;
        var r = this.plotRect();
        if (!(r.w > 8 && r.h > 8)) return;
        var ctx = this.ctx;
        var i;
        var amp = scale == null ? 1 : scale;
        if (!(amp > 0)) return;

        var n = SPEC_BINS;
        var dx = r.w / (n - 1);
        var baseY = r.y + r.h;
        var yv = this.specY;
        var yp = this.specPeakY;
        for (i = 0; i < n; i++) {
            yv[i] = baseY - this.specNorm(this.specDb[i]) * amp * r.h;
            yp[i] = baseY - this.specNorm(this.specPeakDb[i]) * amp * r.h;
        }

        // 填充：越靠上越亮，底部收进背景，像常见的分析仪那样「有体量但不糊」
        // 4.1.0：traceSmooth 传 skipMove=true，否则填充路径被 moveTo 断开，
        // 结果是一个「曲线 + 右下角斜线」的楔形（用户看到的斜向蓝色渐变）。
        ctx.beginPath();
        ctx.moveTo(r.x, baseY);
        ctx.lineTo(r.x, yv[0]);
        traceSmooth(ctx, yv, r.x, dx, n, true);
        ctx.lineTo(r.x + r.w, baseY);
        ctx.closePath();
        var grad = ctx.createLinearGradient ? ctx.createLinearGradient(0, r.y, 0, baseY) : null;
        if (grad) {
            grad.addColorStop(0, C.specFillTop);
            grad.addColorStop(0.6, C.specFillMid);
            grad.addColorStop(1, C.specFillBottom);
            ctx.fillStyle = grad;
        } else {
            ctx.fillStyle = C.specFillSolid;
        }
        ctx.fill();

        // 峰值包络：极细的一条，重点是让「刚刚响过的位置」留一点痕迹
        ctx.beginPath();
        traceSmooth(ctx, yp, r.x, dx, n);
        ctx.strokeStyle = C.specPeak;
        ctx.lineWidth = 1;
        ctx.stroke();

        // 顶部轮廓线：频谱的「皮肤」，没有它整体会糊成一团
        ctx.beginPath();
        traceSmooth(ctx, yv, r.x, dx, n);
        ctx.strokeStyle = C.specTop;
        ctx.lineWidth = 1.3;
        ctx.stroke();

        // 3.3.0：图内文字标签全部去掉。
        // 刻度已经在左侧 dB 轴和「±18dB 是 EQ、dBFS 是频谱」的文档里讲清楚了，
        // 画在画布左上角只会挡住低频区，而且让画面看起来像调试版。
    };


    /** 单段曲线（淡）与总曲线（亮） */
    Plot.prototype.paintCurves = function (bands, selected, sampleRate, bypass) {
        var ctx = this.ctx;
        if (!ctx || !bands) return;
        var D = g.FP3PeqDspCore;
        if (!D) return;
        var fs = sampleRate || 48000;
        var r = this.plotRect();
        var n = CURVE_POINTS;
        var i, k;

        var active = [];
        for (k = 0; k < bands.length; k++) {
            if (bands[k] && bands[k].enabled !== false) active.push(bands[k]);
        }

        // 每段一条淡曲线
        ctx.lineWidth = 1;
        for (k = 0; k < active.length; k++) {
            var band = active[k];
            var color = (g.FP3PeqCore && g.FP3PeqCore.colorOf) ? g.FP3PeqCore.colorOf(band, k) : "#7aa2ff";
            D.magnitudeDb([band], fs, this.curveFreqs, this.bandOut);
            ctx.strokeStyle = hexToRgba(color, band.id === selected ? 0.55 : 0.22);
            ctx.beginPath();
            for (i = 0; i < n; i++) {
                var x = r.x + (i / (n - 1)) * r.w;
                var y = this.dbToY(this.bandOut[i]);
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            ctx.stroke();
        }

        // 总曲线
        if (!active.length) {
            // 空频段：画一条 0dB 直线，避免「什么都没有」的困惑
            ctx.strokeStyle = C.emptyLine;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            var y0 = this.dbToY(0);
            ctx.moveTo(r.x, y0);
            ctx.lineTo(r.x + r.w, y0);
            ctx.stroke();
            return;
        }

        D.magnitudeDb(active, fs, this.curveFreqs, this.curveOut);

        // 填充（曲线与 0dB 之间）
        var zeroY = this.dbToY(0);
        ctx.beginPath();
        ctx.moveTo(r.x, zeroY);
        for (i = 0; i < n; i++) {
            ctx.lineTo(r.x + (i / (n - 1)) * r.w, this.dbToY(this.curveOut[i]));
        }
        ctx.lineTo(r.x + r.w, zeroY);
        ctx.closePath();
        ctx.fillStyle = bypass ? C.bypassFill : C.sumFill;
        ctx.fill();

        // 描边 + 辉光
        ctx.save();
        if (ctx.shadowBlur !== undefined) {
            ctx.shadowColor = bypass ? "rgba(0,0,0,0)" : C.curveGlow;
            ctx.shadowBlur = bypass ? 0 : 8;
        }
        ctx.strokeStyle = bypass ? C.bypassStroke : C.sum;
        ctx.lineWidth = 2;
        if (ctx.setLineDash) ctx.setLineDash(bypass ? [5, 5] : []);
        ctx.beginPath();
        for (i = 0; i < n; i++) {
            var x2 = r.x + (i / (n - 1)) * r.w;
            var y2 = this.dbToY(this.curveOut[i]);
            if (i === 0) ctx.moveTo(x2, y2);
            else ctx.lineTo(x2, y2);
        }
        ctx.stroke();
        if (ctx.setLineDash) ctx.setLineDash([]);
        ctx.restore();

    };

    // 节点轮廓：不同滤波类型用不同形状（Pro-Q 式），比单个字母好认也好听
    function nodePath(ctx, type, x, y, R) {
        var r = R;
        var k;
        ctx.beginPath();
        switch (type) {
            case "lowshelf":
            case "highshelf":
                // 三角形 = 搁架（半侧抬起）
                ctx.moveTo(x, y - r * 1.06);
                ctx.lineTo(x + r, y + r * 0.86);
                ctx.lineTo(x - r, y + r * 0.86);
                ctx.closePath();
                break;
            case "lowpass":
            case "highpass":
                // 圆角方块 = 截止
                k = r * 0.55;
                ctx.moveTo(x - r + k, y - r);
                ctx.lineTo(x + r - k, y - r);
                ctx.quadraticCurveTo(x + r, y - r, x + r, y - r + k);
                ctx.lineTo(x + r, y + r - k);
                ctx.quadraticCurveTo(x + r, y + r, x + r - k, y + r);
                ctx.lineTo(x - r + k, y + r);
                ctx.quadraticCurveTo(x - r, y + r, x - r, y + r - k);
                ctx.lineTo(x - r, y - r + k);
                ctx.quadraticCurveTo(x - r, y - r, x - r + k, y - r);
                ctx.closePath();
                break;
            case "notch":
                // 菱形 = 陷波
                ctx.moveTo(x, y - r * 1.1);
                ctx.lineTo(x + r * 1.1, y);
                ctx.lineTo(x, y + r * 1.1);
                ctx.lineTo(x - r * 1.1, y);
                ctx.closePath();
                break;
            case "bandpass":
                // 横向长六边形 = 带通
                ctx.moveTo(x - r * 0.55, y - r);
                ctx.lineTo(x + r * 0.55, y - r);
                ctx.lineTo(x + r * 1.15, y);
                ctx.lineTo(x + r * 0.55, y + r);
                ctx.lineTo(x - r * 0.55, y + r);
                ctx.lineTo(x - r * 1.15, y);
                ctx.closePath();
                break;
            case "tilt":
                // 斜三角 = 倾斜
                ctx.moveTo(x - r * 1.05, y + r * 0.8);
                ctx.lineTo(x + r * 1.05, y + r * 0.8);
                ctx.lineTo(x + r * 1.05, y - r * 0.5);
                ctx.closePath();
                break;
            default:
                ctx.arc(x, y, r, 0, Math.PI * 2);
        }
    }

    /** 频段节点 */
    Plot.prototype.paintNodes = function (bands, selected, bypass) {
        var ctx = this.ctx;
        if (!ctx || !bands) return;
        var i;
        for (i = 0; i < bands.length; i++) {
            var b = bands[i];
            if (!b) continue;
            var color = (g.FP3PeqCore && g.FP3PeqCore.colorOf) ? g.FP3PeqCore.colorOf(b, i) : "#7aa2ff";
            var x = this.freqToX(b.freq);
            var y = this.dbToY(b.type === "lowpass" || b.type === "highpass" ? 0 : b.gain);
            var isSel = b.id === selected;
            var enabled = b.enabled !== false;
            var R = isSel ? 9 : 7;

            // 光晕
            if (isSel && ctx.shadowBlur !== undefined) {
                ctx.save();
                ctx.shadowColor = hexToRgba(color, 0.8);
                ctx.shadowBlur = 14;
            }

            nodePath(ctx, b.type, x, y, R);
            ctx.fillStyle = enabled ? color : C.nodeDisabledFill;
            ctx.fill();

            ctx.lineWidth = isSel ? 2 : 1.3;
            ctx.strokeStyle = isSel ? C.nodeSelectedStroke : hexToRgba(color, enabled ? 0.95 : 0.45);
            if (ctx.setLineDash) ctx.setLineDash(enabled ? [] : [3, 3]);
            ctx.stroke();
            if (ctx.setLineDash) ctx.setLineDash([]);
            if (isSel && ctx.shadowBlur !== undefined) ctx.restore();

            // 禁用状态：形状内部打一个斜杠
            if (!enabled) {
                ctx.strokeStyle = C.nodeDisabledSlash;
                ctx.lineWidth = 1.2;
                ctx.beginPath();
                ctx.moveTo(x - R * 0.55, y + R * 0.55);
                ctx.lineTo(x + R * 0.55, y - R * 0.55);
                ctx.stroke();
            }

            // 选中气泡
            if (isSel) this.paintNodeLabel(b, x, y, color, bypass);
        }
    };

    Plot.prototype.paintNodeLabel = function (b, x, y, color) {
        var ctx = this.ctx;
        if (!ctx || !ctx.measureText) return;
        var cut = (b.type === "lowpass" || b.type === "highpass");
        var txt = typeName(b.type) + "  " + fmtFreq(b.freq) + "  " +
            (cut ? ("斜率 " + (b.slope || 12) + " dB/oct") : fmtDb(b.gain)) + "  Q " + fmtQ(b.q);
        var tw = (ctx.measureText(txt).width || 100) + 16;
        var th = 20;
        var bx = Math.min(this.w - tw - 4, Math.max(4, x - tw / 2));
        var by = y - 34;
        if (by < 2) by = y + 16;
        ctx.fillStyle = C.nodeLabelBg;
        ctx.fillRect(bx, by, tw, th);
        ctx.strokeStyle = hexToRgba(color, 0.7);
        ctx.lineWidth = 1;
        ctx.strokeRect(bx + 0.5, by + 0.5, tw - 1, th - 1);
        ctx.fillStyle = C.nodeLabelText;
        ctx.textAlign = "left";
        ctx.fillText(txt, bx + 8, by + 14);
    };

    /** 右侧输入/输出电平条 */
    Plot.prototype.paintMeters = function (inPeak, outPeak) {
        var ctx = this.ctx;
        if (!ctx) return;
        var r = this.plotRect();
        var x = r.x + r.w + 10;
        var h = r.h;
        var wBar = 5;

        function bar(x0, ratio, color) {
            var hh = Math.max(0, Math.min(1, ratio || 0)) * h;
            ctx.fillStyle = C.meterTrack;
            ctx.fillRect(x0, r.y, wBar, h);
            ctx.fillStyle = color;
            ctx.fillRect(x0, r.y + h - hh, wBar, hh);
        }
        bar(x, inPeak, C.meterIn);
        bar(x + wBar + 3, outPeak, C.meterOut);

    };

    /** 悬停十字线与读数 */
    Plot.prototype.paintHover = function (hover) {
        var ctx = this.ctx;
        if (!ctx || !hover) return;
        var r = this.plotRect();
        if (hover.x < r.x || hover.x > r.x + r.w || hover.y < r.y || hover.y > r.y + r.h) return;
        ctx.strokeStyle = C.hoverLine;
        ctx.lineWidth = 1;
        if (ctx.setLineDash) ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(hover.x, r.y);
        ctx.lineTo(hover.x, r.y + r.h);
        ctx.moveTo(r.x, hover.y);
        ctx.lineTo(r.x + r.w, hover.y);
        ctx.stroke();
        if (ctx.setLineDash) ctx.setLineDash([]);

        var txt = fmtFreq(this.xToFreq(hover.x)) + "   " + fmtDb(this.yToDb(hover.y));
        ctx.fillStyle = C.hoverBg;
        var tw = (ctx.measureText ? ctx.measureText(txt).width : 90) + 14;
        var bx = Math.min(r.x + r.w - tw - 4, Math.max(r.x + 4, hover.x + 10));
        ctx.fillRect(bx, r.y + 4, tw, 18);
        ctx.fillStyle = C.textStrong;
        ctx.textAlign = "left";
        ctx.fillText(txt, bx + 7, r.y + 17);
    };

    /**
     * 画一帧。
     * opts: { bands, selected, sampleRate,
     *         spectrumDb | spectrumBytes, bins, spectrumMinDb, spectrumMaxDb,
     *         spectrumSmoothing, decay,
     *         inPeak, outPeak, bypass, showSpectrum, spectrumScale, hover }
     * spectrumDb 优先（真 dB，无 8bit 量化）；只有一份 byte 数据时才走 spectrumBytes。
     */
    Plot.prototype.draw = function (opts) {
        opts = opts || {};
        if (!this.ctx) return false;
        if (!this.ensureSize()) return false;
        var ctx = this.ctx;
        ctx.clearRect(0, 0, this.w, this.h);
        this.hover = opts.hover || null;

        this.paintBackground();
        var showSpec = opts.showSpectrum !== false;
        if (showSpec) {
            if (opts.spectrumDb) {
                this.pushSpectrumDb(opts.spectrumDb, opts.bins || 1024, opts.sampleRate, opts.decay);
            } else if (opts.spectrumBytes) {
                this.pushSpectrum(opts.spectrumBytes, opts.bins || 1024, opts.sampleRate, opts.decay,
                    opts.spectrumMinDb, opts.spectrumMaxDb);
            }
            this.paintSpectrum(opts.spectrumScale == null ? 1 : opts.spectrumScale);
        }
        this.paintGrid();
        this.paintCurves(opts.bands || [], opts.selected, opts.sampleRate, !!opts.bypass);
        this.paintNodes(opts.bands || [], opts.selected, !!opts.bypass);
        if (!opts.externalMeters) this.paintMeters(opts.inPeak, opts.outPeak);
        this.paintHover(this.hover);
        return true;
    };

    // ------------------------------------------------------------------
    // 命中测试
    // ------------------------------------------------------------------
    Plot.prototype.hitBand = function (bands, px, py, radius) {
        if (!bands || !bands.length) return null;
        var rad = radius || 12;
        var best = null;
        for (var i = 0; i < bands.length; i++) {
            var b = bands[i];
            if (!b) continue;
            var x = this.freqToX(b.freq);
            var y = this.dbToY(b.type === "lowpass" || b.type === "highpass" ? 0 : b.gain);
            var dx = px - x;
            var dy = py - y;
            var d = Math.sqrt(dx * dx + dy * dy);
            if (d <= rad && (!best || d < best.dist)) {
                best = { band: b, index: i, dist: d };
            }
        }
        return best;
    };

    // ------------------------------------------------------------------
    // 小工具
    // ------------------------------------------------------------------
    function fmtFreq(f) {
        if (!isFinite(f)) return "-";
        if (f >= 1000) return (f / 1000).toFixed(f >= 10000 ? 0 : 1) + " kHz";
        return Math.round(f) + " Hz";
    }

    function fmtDb(v) {
        if (!isFinite(v)) return "-";
        return (v > 0 ? "+" : "") + (Math.round(v * 10) / 10) + " dB";
    }

    function fmtQ(v) {
        if (!isFinite(v)) return "-";
        return (Math.round(v * 100) / 100).toFixed(2);
    }

    function typeGlyph(type) {
        if (type === "peaking") return "P";
        if (type === "lowshelf") return "L";
        if (type === "highshelf") return "H";
        if (type === "lowpass") return "LP";
        if (type === "highpass") return "HP";
        if (type === "notch") return "N";
        if (type === "bandpass") return "B";
        if (type === "tilt") return "T";
        return "";
    }

    var TYPE_NAME = {
        peaking: "峰值",
        lowshelf: "低搁架",
        highshelf: "高搁架",
        lowpass: "低通",
        highpass: "高通",
        notch: "陷波",
        bandpass: "带通",
        tilt: "倾斜"
    };

    function typeName(type) { return TYPE_NAME[type] || type; }

    function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }

    function hexToRgba(hex, alpha) {
        var h = String(hex || "#7aa2ff").replace("#", "");
        if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
        var n = parseInt(h, 16);
        if (!isFinite(n)) return "rgba(122,162,255," + alpha + ")";
        var r = (n >> 16) & 255;
        var gg = (n >> 8) & 255;
        var b = n & 255;
        return "rgba(" + r + "," + gg + "," + b + "," + alpha + ")";
    }

    g.FP3PeqPlot = {
        version: "1.3.0",
        create: function (canvas) { return new Plot(canvas); },
        Plot: Plot,
        F_MIN: F_MIN,
        F_MAX: F_MAX,
        DB_MIN: DB_MIN,
        DB_MAX: DB_MAX,
        SPEC_DB_MIN: SPEC_DB_MIN,
        SPEC_DB_MAX: SPEC_DB_MAX,
        PAD: PAD,
        CURVE_POINTS: CURVE_POINTS,
        SPEC_BINS: SPEC_BINS,
        logFreqToNorm: logFreqToNorm,
        fmtFreq: fmtFreq,
        fmtDb: fmtDb,
        fmtQ: fmtQ,
        typeGlyph: typeGlyph,
        typeName: typeName,
        hexToRgba: hexToRgba,
        clamp01: clamp01,
        smoothstep: smoothstep
    };
})(typeof window !== "undefined" ? window : globalThis);
