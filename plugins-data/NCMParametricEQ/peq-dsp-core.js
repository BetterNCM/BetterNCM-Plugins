/**
 * peq-dsp-core.js — NCMParametricEQ 的 DSP 单一真源
 *
 * 这个文件里的 `createPeqDspCore()` 是**完全自闭合**的工厂函数：
 *   - 主线程用它做曲线绘制、参数校验、native 降级引擎的系数计算；
 *   - AudioWorklet 用 `String(createPeqDspCore)` 在 worklet 线程重建同一份实现。
 * 因此「画的曲线」和「跑的滤波」永远来自同一套系数，不会出现 UI 与听感不一致。
 *
 * 滤波器设计：RBJ Audio EQ Cookbook（biquad），transposed direct form II 实现。
 *   - peaking / notch / bandpass：单级，Q 由带宽或 Q 直接给出。
 *   - lowpass / highpass：Butterworth 级联，slope 12/24/36/48 dB/oct → 1..4 级，
 *     第 i 级 Q_i = 1 / (2 cos((2i-1)π/(4k)))，各级同一截止频率。
 *   - lowshelf / highshelf：slope 12/24/36/48 用 k 级级联，每级增益 gain/k，
 *     使总搁架增益仍等于 gain（近似 Butterworth 陡度）；每级的 alpha 用 **Q 形式**
 *     （alpha = sin(w0)/(2Q)）以兼容 AutoEQ / EqualizerAPO / Pro-Q 导出的 LSC/HSC。
 *   - tilt：= lowshelf(-g/2) + highshelf(+g/2) 两个独立的「段」。
 *
 * License: GPL-3.0-or-later
 */
(function (g) {
    "use strict";

    if (g.FP3PeqDspCore) return;

    function createPeqDspCore() {
        var FREQ_MIN = 20;
        var FREQ_MAX = 20000;
        var DB_MIN = -24;
        var DB_MAX = 24;
        var Q_MIN = 0.1;
        var Q_MAX = 24;

        var BAND_TYPES = [
            "peaking", "lowshelf", "highshelf", "lowpass", "highpass", "notch", "bandpass", "tilt"
        ];

        function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

        function num(v, d) {
            var n = Number(v);
            return isFinite(n) ? n : d;
        }

        function dbToLin(db) { return Math.pow(10, db / 20); }
        function linToDb(x) { return 20 * Math.log10(Math.max(x, 1e-12)); }

        /** 把一个 band 描述规范化（缺字段补默认、越界夹紧） */
        function normalizeBand(b, idFallback) {
            var type = BAND_TYPES.indexOf(b && b.type) >= 0 ? b.type : "peaking";
            var out = {
                id: (b && b.id != null) ? b.id : idFallback,
                type: type,
                freq: clamp(num(b && b.freq, 1000), FREQ_MIN, FREQ_MAX),
                gain: clamp(num(b && b.gain, 0), DB_MIN, DB_MAX),
                // Q 默认值按类型给：peaking 用 1，shelf 用 0.707（RBJ / AutoEQ 惯例）
                q: clamp(num(b && b.q, (type === "lowshelf" || type === "highshelf" || type === "tilt") ? 0.7071067811865476 : 1), Q_MIN, Q_MAX),
                // 12/24/36/48 dB/oct（仅 LP/HP/shelf/tilt 有意义）
                slope: [12, 24, 36, 48].indexOf(b && b.slope) >= 0 ? b.slope : 12,
                enabled: !(b && b.enabled === false)
            };
            // LP/HP 的 gain 不参与 RBJ 公式，归零避免 UI 出现无意义的增益值；
            // tilt 必须保留 gain（它会被展开成 ±gain/2 的 shelf 对）。
            if (type === "lowpass" || type === "highpass") out.gain = 0;
            return out;
        }

        /** 该 band 需要几级 biquad（决定 slope 语义） */
        function stageCount(band) {
            if (!band) return 0;
            if (band.type === "lowpass" || band.type === "highpass") {
                return Math.max(1, Math.min(4, Math.round((band.slope || 12) / 12)));
            }
            if (band.type === "lowshelf" || band.type === "highshelf") {
                return Math.max(1, Math.min(4, Math.round((band.slope || 12) / 12)));
            }
            if (band.type === "tilt") return 1; // tilt 展开成两段，各自单级
            return 1;
        }

        /** Butterworth 第 i 级（1-based）的 Q */
        function butterQ(i, k) {
            if (k <= 1) return 0.7071067811865476;
            return 1 / (2 * Math.cos((2 * i - 1) * Math.PI / (4 * k)));
        }

        // ------------------------------------------------------------------
        // RBJ 系数（返回 a0 已归一化的 5 元组）
        // ------------------------------------------------------------------
        function coeffs(band, sampleRate, gainOverrideDb, freqOverrideHz) {
            var fs = sampleRate > 0 ? sampleRate : 48000;
            var f = clamp(freqOverrideHz != null ? freqOverrideHz : band.freq, FREQ_MIN, Math.min(FREQ_MAX, fs * 0.49));
            var q = clamp(band.q, Q_MIN, Q_MAX);
            var gainDb = (gainOverrideDb != null) ? clamp(gainOverrideDb, DB_MIN, DB_MAX) : band.gain;
            // RBJ 记法：A = 10^(gainDb/40)。dbToLin 是 10^(x/20)，所以这里传 gainDb/2。
            // （曾误写为 gainDb/40 → 实际增益只有设定值的 1/20 dB，曲线与听感全部失真。）
            var A = dbToLin(gainDb / 2);
            var w0 = 2 * Math.PI * f / fs;
            var cosw = Math.cos(w0);
            var sinw = Math.sin(w0);
            var alpha = sinw / (2 * q);
            var b0, b1, b2, a0, a1, a2, sqA;

            switch (band.type) {
                case "peaking":
                    b0 = 1 + alpha * A; b1 = -2 * cosw; b2 = 1 - alpha * A;
                    a0 = 1 + alpha / A; a1 = -2 * cosw; a2 = 1 - alpha / A;
                    break;
                case "notch":
                    b0 = 1; b1 = -2 * cosw; b2 = 1;
                    a0 = 1 + alpha; a1 = -2 * cosw; a2 = 1 - alpha;
                    break;
                case "bandpass": // 恒定 0dB 峰值
                    b0 = alpha; b1 = 0; b2 = -alpha;
                    a0 = 1 + alpha; a1 = -2 * cosw; a2 = 1 - alpha;
                    break;
                case "lowpass":
                    b0 = (1 - cosw) / 2; b1 = 1 - cosw; b2 = (1 - cosw) / 2;
                    a0 = 1 + alpha; a1 = -2 * cosw; a2 = 1 - alpha;
                    break;
                case "highpass":
                    b0 = (1 + cosw) / 2; b1 = -(1 + cosw); b2 = (1 + cosw) / 2;
                    a0 = 1 + alpha; a1 = -2 * cosw; a2 = 1 - alpha;
                    break;
                case "lowshelf":
                    sqA = Math.sqrt(A);
                    // RBJ 的 shelf 有两种参数化：S（斜率）与 Q。AutoEQ / EqualizerAPO /
                    // Pro-Q 导出的 LSC/HSC 带的是 **Q**（通常 0.70），旧实现固定 S=1
                    // 会把 Q 完全忽略，导致导入的 AutoEQ 预设低频架形状走样。
                    // 这里统一用 Q 形式：alpha = sin(w0)/(2Q)。
                    alpha = sinw / (2 * q);
                    b0 = A * ((A + 1) - (A - 1) * cosw + 2 * sqA * alpha);
                    b1 = 2 * A * ((A - 1) - (A + 1) * cosw);
                    b2 = A * ((A + 1) - (A - 1) * cosw - 2 * sqA * alpha);
                    a0 = (A + 1) + (A - 1) * cosw + 2 * sqA * alpha;
                    a1 = -2 * ((A - 1) + (A + 1) * cosw);
                    a2 = (A + 1) + (A - 1) * cosw - 2 * sqA * alpha;
                    break;
                case "highshelf":
                    sqA = Math.sqrt(A);
                    alpha = sinw / (2 * q); // 与 lowshelf 一致：Q 形式
                    b0 = A * ((A + 1) + (A - 1) * cosw + 2 * sqA * alpha);
                    b1 = -2 * A * ((A - 1) + (A + 1) * cosw);
                    b2 = A * ((A + 1) + (A - 1) * cosw - 2 * sqA * alpha);
                    a0 = (A + 1) - (A - 1) * cosw + 2 * sqA * alpha;
                    a1 = 2 * ((A - 1) - (A + 1) * cosw);
                    a2 = (A + 1) - (A - 1) * cosw - 2 * sqA * alpha;
                    break;
                default:
                    b0 = 1; b1 = 0; b2 = 0; a0 = 1; a1 = 0; a2 = 0;
            }

            if (a0 === 0 || !isFinite(a0)) return { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 };
            return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
        }

        /**
         * 把一个 band 展开成若干「段」(segment)：
         *   { type, freq, gainDb, q } —— 每段对应一个 biquad
         * tilt 会展开成 lowshelf + highshelf 两段。
         */
        function expandBand(band) {
            var out = [];
            if (!band || !band.enabled) return out;
            if (band.type === "tilt") {
                var g = band.gain;
                var k = Math.max(1, Math.min(4, Math.round((band.slope || 12) / 12)));
                for (var s = 0; s < k; s++) {
                    out.push({ kind: "lowshelf", freq: band.freq, gainDb: -g / 2 / k, q: 0.7071067811865476, bandId: band.id });
                    out.push({ kind: "highshelf", freq: band.freq, gainDb: g / 2 / k, q: 0.7071067811865476, bandId: band.id });
                }
                return out;
            }
            var n = stageCount(band);
            var perStageGain = (band.type === "lowshelf" || band.type === "highshelf") ? (band.gain / n) : band.gain;
            for (var i = 1; i <= n; i++) {
                out.push({
                    kind: band.type,
                    freq: band.freq,
                    gainDb: perStageGain,
                    q: (band.type === "lowpass" || band.type === "highpass") ? butterQ(i, n) : band.q,
                    bandId: band.id
                });
            }
            return out;
        }

        /** 解析式幅频响应（dB），freqs 为 Hz 数组 */
        function magnitudeDb(bands, sampleRate, freqs, out) {
            var n = freqs ? freqs.length : 0;
            var res = out && out.length === n ? out : new Float32Array(n);
            for (var i = 0; i < n; i++) res[i] = 0;
            if (!bands || !bands.length) return res;
            var fs = sampleRate > 0 ? sampleRate : 48000;

            for (var bi = 0; bi < bands.length; bi++) {
                var band = bands[bi];
                if (!band || !band.enabled) continue;
                var segs = expandBand(band);
                for (var si = 0; si < segs.length; si++) {
                    var seg = segs[si];
                    var c = coeffs({ type: seg.kind, freq: seg.freq, q: seg.q, gain: seg.gainDb }, fs, seg.gainDb, seg.freq);
                    for (var fi = 0; fi < n; fi++) {
                        var w = 2 * Math.PI * clamp(freqs[fi], 1, fs * 0.49) / fs;
                        var cw = Math.cos(w), sw = Math.sin(w);
                        var c2w = Math.cos(2 * w), s2w = Math.sin(2 * w);
                        var nre = c.b0 + c.b1 * cw + c.b2 * c2w;
                        var nim = -(c.b1 * sw + c.b2 * s2w);
                        var dre = 1 + c.a1 * cw + c.a2 * c2w;
                        var dim = -(c.a1 * sw + c.a2 * s2w);
                        var num2 = nre * nre + nim * nim;
                        var den2 = dre * dre + dim * dim;
                        var mag2 = den2 > 1e-24 ? num2 / den2 : 0;
                        res[fi] += 10 * Math.log10(Math.max(mag2, 1e-12));
                    }
                }
            }
            return res;
        }

        // =================================================================
        // 4.0.0 输出级：自动余量（auto headroom）+ 采样峰值软限幅器
        //
        // 为什么要有：
        //   EQ 提升 +12dB 时，即便用户没动「输出」滑块，整条链路也可能超过 0 dBFS。
        //   3.x 的做法只有一个静态的 autoGain（把输出整体拉低），问题是
        //   a) 它按「曲线最大值」一次性算，无法处理瞬态（鼓点、齿音），
        //      于是仍然会削波。
        //   4.0.0 两层配合：静态 autoHeadroom 保证「平均不超」，限幅器兜住「瞬态不超」。
        // =================================================================

        /** 归一化限幅参数 */
        function normalizeLimiter(l) {
            l = l || {};
            return {
                enabled: l.enabled === true,
                ceilingDb: clamp(num(l.ceilingDb, -1), -12, 0),
                releaseMs: clamp(num(l.releaseMs, 80), 10, 1000),
                // 软拐点宽度（dB）：在 ceiling 之下这么宽的区间开始渐进压缩，
                // 0 = 硬限幅（会出谐波），默认 2dB 听起来更"干净"
                kneeDb: clamp(num(l.kneeDb, 2), 0, 12)
            };
        }

        /**
         * 计算限幅器的目标增益（幅度域，0..1）。
         * 纯函数：给定当前包络与参数，返回这一采样点应该乘上的增益。
         * 抽出来是为了能在测试里断言数学行为，而不必跑整个 worklet。
         */
        function limiterGain(envelope, cfg, sampleRate) {
            var c = normalizeLimiter(cfg);
            if (!c.enabled) return 1;
            var ceilLin = dbToLin(c.ceilingDb);
            var kneeLin = dbToLin(c.ceilingDb - c.kneeDb);
            if (!(envelope > ceilLin)) {
                // 峰值在 ceiling 之下：膝盖区里做软化（不产生硬拐点）
                if (c.kneeDb > 0 && envelope > kneeLin && kneeLin > 0) {
                    var t = (envelope - kneeLin) / Math.max(1e-9, ceilLin - kneeLin);
                    // 只做极轻微的预压缩（最多 -0.5dB），保持"透明"
                    return 1 - 0.06 * t * t;
                }
                return 1;
            }
            return clamp(ceilLin / Math.max(envelope, 1e-9), 0.02, 1);
        }

        /**
         * 软削波：限幅器之后仍可能掠过 ceiling（因为增益是按包络算的），
         * 用 tanh 形状的软饱和把残余峰压住，并且不产生硬切的高频毛刺。
         */
        function softClip(x, ceilingLin) {
            var c = ceilingLin > 0 ? ceilingLin : dbToLin(-1);
            var a = Math.abs(x);
            if (a <= c * 0.85) return x;
            var over = (a - c * 0.85) / (c * 0.15);
            var shaped = c * (0.85 + 0.15 * Math.tanh(over));
            return x < 0 ? -shaped : shaped;
        }

        /**
         * 静态余量：根据曲线最大正增益给出建议 preamp（dB，≤0）。
         * @param bands 频段数组
         * @param sampleRate 采样率
         * @param opts {targetDb, maxReductionDb} targetDb 留多少余量（默认 -1）
         */
        function autoHeadroomDb(bands, sampleRate, opts) {
            opts = opts || {};
            var target = num(opts.targetDb, -1);
            var maxRed = Math.abs(num(opts.maxReductionDb, 24));
            // 平坦曲线 = 不改变电平，不需要让余量（不是「永远先减 1dB」：
            // 那会让用户打开 autoGain 就听到音量变小，而完全没削波风险）
            if (!bands || !bands.length) return 0;
            // Include every band centre. A logarithmic grid alone misses narrow boosts.
            var freqs = [], i, j;
            for (i = 0; i <= 128; i++) freqs.push(FREQ_MIN * Math.pow(1000, i / 128));
            for (i = 0; i < bands.length; i++) {
                var band = bands[i];
                if (!band.enabled) continue;
                var f = band.freq, width = 0.5 / Math.max(1, band.q);
                freqs.push(f, f * Math.exp(width), f * Math.exp(-width));
            }
            freqs.sort(function (a, b) { return a - b; });
            var mags = magnitudeDb(bands, sampleRate, freqs);
            var peak = -Infinity, at = 0;
            for (j = 0; j < mags.length; j++) {
                if (mags[j] > peak) { peak = mags[j]; at = j; }
            }
            // Refine the strongest region, including peaks between overlapping bands.
            var lo = freqs[Math.max(0, at - 1)], hi = freqs[Math.min(freqs.length - 1, at + 1)];
            for (i = 0; i < 5 && peak > 0 && hi > lo; i++) {
                var step = (hi - lo) / 4;
                var points = [lo + step, lo + 2 * step, hi - step];
                var local = magnitudeDb(bands, sampleRate, points);
                peak = Math.max(peak, local[0], local[1], local[2]);
                if (local[0] > local[1]) hi -= step * 2;
                else if (local[2] > local[1]) lo += step * 2;
                else { lo += step; hi -= step; }
            }
            if (!isFinite(peak)) return 0;
            // 只对「曲线本身抬升的地方」让余量；压低频段不需要（那只会更响不了）
            var need = peak > 0 ? Math.min(0, target - peak) : 0;
            return clamp(need, -maxRed, 0);
        }

        /** 峰值表：给 worklet 上报用（快攻慢放，便于 UI 画柱状表） */
        function makeMeter(sampleRate) {
            return { peak: 0, rms: 0, hold: 0, holdAt: 0, fs: sampleRate > 0 ? sampleRate : 48000 };
        }

        function meterPush(m, peakAbs, rmsIn) {
            var rel = Math.exp(-1 / (0.25 * m.fs));   // 250ms 回落
            m.peak = Math.max(peakAbs, m.peak * rel);
            m.rms = Math.sqrt(rmsIn * rmsIn * 0.1 + m.rms * m.rms * 0.9);
            if (m.peak >= m.hold) { m.hold = m.peak; m.holdAt = 0; }
            return m;
        }

        return {
            version: "4.0.0",
            FREQ_MIN: FREQ_MIN,
            FREQ_MAX: FREQ_MAX,
            DB_MIN: DB_MIN,
            DB_MAX: DB_MAX,
            Q_MIN: Q_MIN,
            Q_MAX: Q_MAX,
            BAND_TYPES: BAND_TYPES,
            clamp: clamp,
            dbToLin: dbToLin,
            linToDb: linToDb,
            normalizeBand: normalizeBand,
            normalizeLimiter: normalizeLimiter,
            stageCount: stageCount,
            butterQ: butterQ,
            coeffs: coeffs,
            expandBand: expandBand,
            magnitudeDb: magnitudeDb,
            limiterGain: limiterGain,
            softClip: softClip,
            autoHeadroomDb: autoHeadroomDb,
            makeMeter: makeMeter,
            meterPush: meterPush
        };
    }

    g.createPeqDspCore = createPeqDspCore;
    g.FP3PeqDspCore = createPeqDspCore();
})(typeof window !== "undefined" ? window : globalThis);
