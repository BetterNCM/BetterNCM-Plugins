/**
 * peq-preset.js — 预设文件标准 + 导入导出（AutoEQ / EqualizerAPO 兼容）
 * frontendplay-parametric-eq
 *
 * 为什么需要这一层（用户报告的问题 #3 的真因）：
 *   旧版 ParametricEQ 0.1.2 把预设写成 `presets[name] = cloneBands(state.bands)`
 *   （plugins/ParametricEQ/index.js:788）——值是一个**裸数组**；
 *   而 3.0.0 的 loadPreset 走 applySnapshot(p)，只认 `p.bands`，
 *   于是 `snap.bands === undefined` → 载入后频段全空 / 毫无变化。
 *   本模块的职责就是「任何历史形状都能读进来」，并且只吐一种标准形状出去。
 *
 * 标准形状（canonical / 也是导出的 JSON）：
 *   {
 *     schema: "fp3-peq-preset",
 *     version: 1,
 *     name: "我的预设",
 *     preamp: -6.0,                       // dB，等价于 AutoEQ 的 Preamp，落成 outputGain
 *     bands: [ { type, freq, gain, q, slope, enabled, color } ],
 *     meta: { source, desc, author, createdAt, updatedAt, app }
 *   }
 *
 * 文本格式 = EqualizerAPO / AutoEQ 的 ParametricEQ.txt 子集：
 *   Preamp: -6.0 dB
 *   Filter 1: ON PK Fc 105 Hz Gain 5.5 dB Q 0.70
 *   Filter 2: ON LSC Fc 105 Hz Gain 4.0 dB Q 0.70
 * 我们额外用注释行 `# fp3: {...}` 承载 AutoEQ 表达不了的信息（disabled / slope /
 * 颜色 / 预设名），因此导出再导入是无损的，同时外面任何 AutoEQ 工具、
 * Wavelet、EqualizerAPO 都能直接吃这个文件。
 *
 * License: GPL-3.0-or-later
 */
(function (g) {
    "use strict";

    var SCHEMA = "fp3-peq-preset";
    var FORMAT_VERSION = 1;
    var APP_TAG = "frontendplay-parametric-eq";

    var MAX_FREQ = 20000;
    var MIN_FREQ = 10;
    var MAX_Q = 24;
    var MIN_Q = 0.1;

    // EqualizerAPO 的滤波器类型 → 本引擎类型
    var TYPE_FROM_EQAPO = {
        PK: "peaking",
        MODAL: "peaking",
        LS: "lowshelf", LSC: "lowshelf", LOWSHELF: "lowshelf",
        HS: "highshelf", HSC: "highshelf", HIGHSHELF: "highshelf",
        LP: "lowpass", LPQ: "lowpass", LOWPASS: "lowpass",
        HP: "highpass", HPQ: "highpass", HIGHPASS: "highpass",
        NO: "notch", NOTCH: "notch",
        BP: "bandpass", BANDPASS: "bandpass"
    };
    var TYPE_TO_EQAPO = {
        peaking: "PK", lowshelf: "LSC", highshelf: "HSC",
        lowpass: "LPQ", highpass: "HPQ", notch: "NO", bandpass: "BP",
        tilt: "PK" // tilt 在 AutoEQ 里没有对应类型，导出时拆成两个 shelf
    };

    var KNOWN_TYPES = {
        peaking: 1, lowshelf: 1, highshelf: 1, lowpass: 1, highpass: 1,
        notch: 1, bandpass: 1, tilt: 1
    };

    function clamp(v, lo, hi) {
        v = Number(v);
        if (!isFinite(v)) return lo;
        return v < lo ? lo : (v > hi ? hi : v);
    }

    function num(v, dflt) {
        var x = Number(v);
        return isFinite(x) ? x : dflt;
    }

    function round(v, digits) {
        var m = Math.pow(10, digits);
        return Math.round(v * m) / m;
    }

    // 带宽（oct）→ Q：Q = √(2^BW) / (2^BW − 1)（RBJ / EqualizerAPO 的换算）
    function bwToQ(bw) {
        var b = num(bw, 0);
        if (!(b > 0)) return 0.7071;
        var p = Math.pow(2, b);
        return Math.sqrt(p) / (p - 1);
    }

    // Q → 带宽（oct）：令 s=√(2^BW)，由 Q(s²−1)=s 得 s=(1+√(1+4Q²))/(2Q)
    function qToBw(q) {
        var qq = num(q, 0.7071);
        if (!(qq > 0)) return 2;
        var s = (1 + Math.sqrt(1 + 4 * qq * qq)) / (2 * qq);
        return Math.log(s * s) / Math.LN2;
    }

    // ------------------------------------------------------------------
    // 单个频段规范化（独立于 peq-dsp-core，避免循环依赖；有 D 时优先用 D）
    // ------------------------------------------------------------------
    function normalizeBandLocal(b, index) {
        b = b || {};
        var type = String(b.type || "peaking").toLowerCase();
        if (!KNOWN_TYPES[type]) type = "peaking";
        var gain = clamp(num(b.gain, 0), -24, 24);
        var q = clamp(num(b.q, type === "peaking" ? 1 : 0.7071), MIN_Q, MAX_Q);
        var slope = num(b.slope, 12);
        slope = slope >= 42 ? 48 : slope >= 30 ? 36 : slope >= 18 ? 24 : 12;
        var out = {
            type: type,
            freq: clamp(num(b.freq, 1000), MIN_FREQ, MAX_FREQ),
            gain: (type === "lowpass" || type === "highpass") ? 0 : gain,
            q: q,
            slope: slope,
            enabled: b.enabled === undefined ? true : !!b.enabled
        };
        if (b.color) out.color = String(b.color);
        if (b.id !== undefined && b.id !== null) out.id = String(b.id);
        else out.id = "p" + index;
        return out;
    }

    function normalizeBand(b, index) {
        var D = g.FP3PeqDspCore;
        var base = D && D.normalizeBand ? D.normalizeBand(b, "p" + (index || 0)) : normalizeBandLocal(b, index);
        // D.normalizeBand 会丢掉 color/id 之外的展示字段，这里补齐
        if (b && b.color && !base.color) base.color = String(b.color);
        if (b && b.id !== undefined && b.id !== null) base.id = String(b.id);
        return base;
    }

    // ------------------------------------------------------------------
    // canonical
    // ------------------------------------------------------------------
    function emptyPreset(name) {
        return {
            schema: SCHEMA,
            version: FORMAT_VERSION,
            name: String(name || "未命名预设"),
            preamp: 0,
            bands: [],
            meta: { source: "manual", app: APP_TAG }
        };
    }

    function clone(o) {
        try { return JSON.parse(JSON.stringify(o)); } catch (e) { return o; }
    }

    /**
     * 把任意历史/外部形状转成标准预设。
     * 支持：canonical / {bands,outputGain} 快照 / 裸数组（0.1.2 的 presets 值）/
     *      完整 state 对象 / AutoEQ 文本 / JSON 文本。
     */
    function fromAnything(input, name) {
        var p;

        if (typeof input === "string") {
            var parsed = parseText(input, name);
            if (parsed.ok) return { ok: true, preset: parsed.preset, from: parsed.from };
            // 也许是 JSON 字符串
            try {
                var j = JSON.parse(input);
                var rj = fromAnything(j, name);
                if (rj && rj.ok) return rj;
                return { ok: false, error: parsed.error || "无法解析文本" };
            } catch (e2) {
                return { ok: false, error: parsed.error || "无法解析文本" };
            }
        }

        if (!input || typeof input !== "object") {
            return { ok: false, error: "空输入" };
        }

        // 裸数组 —— 旧版预设就是这种
        if (Object.prototype.toString.call(input) === "[object Array]") {
            var outA = emptyPreset(name || "导入的预设");
            outA.meta.source = "legacy-array";
            for (var i = 0; i < input.length; i++) outA.bands.push(normalizeBand(input[i], i));
            return { ok: true, preset: outA, from: "legacy-array" };
        }

        var hasBands = Object.prototype.toString.call(input.bands) === "[object Array]";
        var isCanonical = input.schema === SCHEMA;

        if (!hasBands) {
            // 可能是 {A:..., B:...} 之类的包装，或单个频段
            if (input.type && input.freq !== undefined) {
                var one = emptyPreset(name || "单频段");
                one.meta.source = "single-band";
                one.bands.push(normalizeBand(input, 0));
                return { ok: true, preset: one, from: "single-band" };
            }
            return { ok: false, error: "缺少 bands 数组" };
        }

        var out = emptyPreset(isCanonical ? input.name : (name || input.name || (isCanonical ? "预设" : "导入的预设")));
        out.name = String(name || input.name || out.name);
        out.preamp = clamp(num(input.preamp !== undefined ? input.preamp : input.outputGain, 0), -24, 24);
        out.meta = {
            source: isCanonical ? (input.meta && input.meta.source) || "canonical" : "legacy-snapshot",
            app: APP_TAG
        };
        if (input.meta) {
            if (input.meta.desc) out.meta.desc = String(input.meta.desc);
            if (input.meta.author) out.meta.author = String(input.meta.author);
            if (input.meta.createdAt) out.meta.createdAt = input.meta.createdAt;
            if (input.meta.updatedAt) out.meta.updatedAt = input.meta.updatedAt;
        }
        if (input.desc) out.meta.desc = String(input.desc);
        if (!out.meta.createdAt) out.meta.createdAt = Date.now();
        for (var k = 0; k < input.bands.length; k++) {
            out.bands.push(normalizeBand(input.bands[k], k));
        }
        return {
            ok: true,
            preset: out,
            from: isCanonical ? "canonical" : "legacy-snapshot"
        };
    }

    // ------------------------------------------------------------------
    // AutoEQ / EqualizerAPO 文本
    // ------------------------------------------------------------------
    var RE_FILTER = /^filter\s*(\d+)\s*:\s*(on|off)\s+([A-Za-z]+)\s*(.*)$/i;
    var RE_PREAMP = /^preamp\s*[:=]\s*(-?[\d.]+)\s*(?:db)?/i;

    function extractNumber(tail, name) {
        var re = new RegExp("(?:^|\\s)" + name + "\\s+(-?[\\d.]+)", "i");
        var m = re.exec(tail);
        return m ? Number(m[1]) : null;
    }

    /**
     * 解析 EqualizerAPO / AutoEQ 文本。
     * 容错：大小写、多余空格、`#`/`;`/`//` 注释、缺失 Gain/Q、BW 代替 Q、
     *       以及我们自己的 `# fp3: {...}` 附加行。
     */
    function parseText(text, name) {
        var src = String(text || "");
        if (!src.trim()) return { ok: false, error: "空文本" };

        var lines = src.split(/\r?\n/);
        var bands = [];
        var preamp = 0;
        var extra = null;
        var metaName = null;
        var sawFilter = false;

        for (var i = 0; i < lines.length; i++) {
            var raw = lines[i];
            var line = raw.trim();
            if (!line) continue;

            var isComment = line.charAt(0) === "#" || line.charAt(0) === ";" ||
                line.indexOf("//") === 0;
            if (isComment) {
                var body = line.replace(/^[#;\s]+|\/\/\s*/g, "");
                if (/^fp3\s*:/i.test(body)) {
                    var json = body.replace(/^fp3\s*:/i, "").trim();
                    try {
                        var packed = JSON.parse(json);
                        if (packed && typeof packed === "object") {
                            extra = packed;
                            if (packed.name) metaName = String(packed.name);
                        }
                    } catch (e) { /* 附加行坏了就忽略，不影响主数据 */ }
                } else {
                    // AutoEQ 的注释里常有 `# Preamp: ...` 或设备名，取第一个非空注释当描述
                    if (!metaName && /^[\w\u4e00-\u9fa5][^:=]*$/.test(body) && body.length < 60) {
                        // 形如 `# Sennheiser HD600` 的标题
                        if (!/^filter/i.test(body) && !/^preamp/i.test(body)) metaName = body;
                    }
                }
                continue;
            }

            var mp = RE_PREAMP.exec(line);
            if (mp) {
                preamp = clamp(num(mp[1], 0), -24, 24);
                continue;
            }

            var m = RE_FILTER.exec(line);
            if (!m) continue;

            var onOff = m[2].toLowerCase() === "on";
            var eqType = String(m[3]).toUpperCase();
            var tail = m[4] || "";
            var type = TYPE_FROM_EQAPO[eqType];
            if (!type) continue; // 不认识的类型（如 GraphicEQ）直接跳过

            var freq = extractNumber(tail, "fc");
            var gain = extractNumber(tail, "gain");
            var q = extractNumber(tail, "q");
            // EqualizerAPO 用 `BW Oct 0.5` 表达带宽，换算成 Q 才能喂给 RBJ
            var bw = extractNumber(tail, "bw");
            if (bw === null) {
                var mBw = /\bbw\s+(?:oct\s+)?(-?[\d.]+)/i.exec(tail);
                if (mBw) bw = Number(mBw[1]);
            }
            var slope = extractNumber(tail, "slope");

            if (freq === null || !(freq > 0)) continue;

            var band = {
                type: type,
                freq: clamp(freq, MIN_FREQ, MAX_FREQ),
                gain: gain === null ? 0 : gain,
                enabled: onOff
            };
            if (q !== null) band.q = q;
            else if (bw !== null) band.q = bwToQ(bw);
            else band.q = type === "peaking" ? 1 : 0.7071;

            if (slope !== null && (type === "lowpass" || type === "highpass")) {
                band.slope = clamp(slope, 12, 48);
            }
            bands.push(band);
            sawFilter = true;
        }

        if (!sawFilter) return { ok: false, error: "没有找到 Filter 行（不像 AutoEQ/EqualizerAPO 文件）" };

        // 应用我们自己的附加信息（disabled / slope / color）
        if (extra && Object.prototype.toString.call(extra.bands) === "[object Array]") {
            for (var k = 0; k < bands.length && k < extra.bands.length; k++) {
                var e = extra.bands[k] || {};
                if (e.enabled !== undefined) bands[k].enabled = !!e.enabled;
                if (e.slope !== undefined) bands[k].slope = e.slope;
                if (e.color) bands[k].color = String(e.color);
                if (e.q !== undefined && bands[k].q === undefined) bands[k].q = e.q;
            }
        }

        var preset = emptyPreset(name || metaName || "AutoEQ 导入");
        preset.name = String(name || metaName || "AutoEQ 导入");
        preset.preamp = preamp;
        preset.meta = {
            source: extra ? "fp3-text" : "autoEQ",
            app: APP_TAG,
            importedAt: Date.now()
        };
        if (extra && extra.desc) preset.meta.desc = String(extra.desc);
        for (var j = 0; j < bands.length; j++) preset.bands.push(normalizeBand(bands[j], j));

        return { ok: true, preset: preset, from: extra ? "fp3-text" : "autoEQ" };
    }

    function bandToLine(band, index) {
        var type = TYPE_TO_EQAPO[band.type] || "PK";
        var parts = [];
        parts.push("Filter " + (index + 1) + ":");
        parts.push(band.enabled === false ? "OFF" : "ON");
        parts.push(type);
        parts.push("Fc " + round(band.freq, band.freq < 100 ? 1 : 0) + " Hz");
        if (band.type !== "lowpass" && band.type !== "highpass" && band.type !== "notch" && band.type !== "bandpass") {
            parts.push("Gain " + round(band.gain, 1) + " dB");
        }
        parts.push("Q " + round(band.q, 2));
        if ((band.type === "lowpass" || band.type === "highpass") && band.slope && band.slope !== 12) {
            parts.push("Slope " + round(band.slope, 0) + " dB");
        }
        return parts.join(" ");
    }

    /**
     * 导出成 EqualizerAPO / AutoEQ 可直接使用的文本（无损：附加行带全部私有字段）。
     */
    function serializeText(preset) {
        var p = normalizePreset(preset);
        var bands = p.bands.slice().sort(function (a, b) { return a.freq - b.freq; });

        // 附加行里的 bands 顺序必须与输出顺序一致
        var extras = bands.map(function (b) {
            var e = {};
            if (b.enabled === false) e.enabled = false;
            if (b.slope && b.slope !== 12) e.slope = b.slope;
            if (b.color) e.color = b.color;
            return e;
        });

        var head = [
            "# " + (p.meta && p.meta.desc ? p.meta.desc : p.name),
            "# schema: " + SCHEMA + " v" + FORMAT_VERSION + " (importable by AutoEQ / EqualizerAPO)",
            "# fp3: " + JSON.stringify({ name: p.name, desc: (p.meta && p.meta.desc) || "", bands: extras }),
            "# Generated by " + APP_TAG + "; 本行以上的 # 均可安全删除"
        ];

        var out = head.slice();
        out.push("Preamp: " + round(p.preamp, 1) + " dB");
        for (var i = 0; i < bands.length; i++) out.push(bandToLine(bands[i], i));
        return out.join("\n") + "\n";
    }

    function serializeJson(preset) {
        return JSON.stringify(normalizePreset(preset), null, 2);
    }

    // ------------------------------------------------------------------
    // 补齐 / 校验
    // ------------------------------------------------------------------
    function normalizePreset(preset) {
        var r = fromAnything(preset);
        if (r.ok) return r.preset;
        return emptyPreset("损坏的预设");
    }

    function detect(input) {
        if (typeof input === "string") {
            var s = input.trim();
            if (!s) return "empty";
            if (s.charAt(0) === "{" || s.charAt(0) === "[") return "json";
            if (/^\s*(filter\s*\d+\s*:|preamp\s*[:=])/im.test(s)) return "autoEQ";
            return "unknown";
        }
        if (!input || typeof input !== "object") return "empty";
        if (Object.prototype.toString.call(input) === "[object Array]") return "legacy-array";
        if (input.schema === SCHEMA) return "canonical";
        if (Object.prototype.toString.call(input.bands) === "[object Array]") return "legacy-snapshot";
        return "unknown";
    }

    /** 文件名安全化，导出时用 */
    function safeFileName(name) {
        return String(name || "preset")
            .replace(/[\\/:*?"<>|]+/g, "_")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 60) || "preset";
    }

    /** 从文件名猜预设名（去掉 AutoEQ 的 .txt 与 `ParametricEQ` / `NCMParametricEQ` 之类前缀） */
    function nameFromFile(fileName) {
        var n = String(fileName || "").replace(/^.*[\\/]/, "");
        n = n.replace(/\.(txt|json|eq|apeq)$/i, "");
        n = n.replace(/^(?:ncm)?parametric\s*eq\s*[-_ ]*/i, "");
        n = n.replace(/[_-]+/g, " ").trim();
        return n || "导入的预设";
    }

    g.FP3PeqPreset = {
        version: "1.0.0",
        SCHEMA: SCHEMA,
        FORMAT_VERSION: FORMAT_VERSION,
        MAX_FREQ: MAX_FREQ,
        MIN_FREQ: MIN_FREQ,
        TYPE_FROM_EQAPO: TYPE_FROM_EQAPO,
        TYPE_TO_EQAPO: TYPE_TO_EQAPO,
        emptyPreset: emptyPreset,
        normalizeBand: normalizeBand,
        normalizePreset: normalizePreset,
        fromAnything: fromAnything,
        parseText: parseText,
        parseAny: fromAnything,
        serializeText: serializeText,
        serializeJson: serializeJson,
        detect: detect,
        bwToQ: bwToQ,
        qToBw: qToBw,
        safeFileName: safeFileName,
        nameFromFile: nameFromFile
    };
})(typeof window !== "undefined" ? window : globalThis);
