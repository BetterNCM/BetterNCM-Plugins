/**
 * peq-core.js — NCMParametricEQ 状态、预设与持久化
 *
 * 存储键：
 *   - `peq.v3.state`   v3 状态（本文件写）
 *   - `peq.state`      0.1.x 旧状态（只读迁移，不删）
 *   - `peq.presets`    预设集合（与旧版同键、同结构，能直接读旧预设）
 *
 * License: GPL-3.0-or-later
 */
(function (g) {
    "use strict";

    if (g.FP3PeqCore && g.FP3PeqCore.version) return;

    var D = g.FP3PeqDspCore;
    if (!D) throw new Error("peq-core.js requires peq-dsp-core.js");

    var VERSION = "1.1.0";
    var STATE_KEY = "peq.v3.state";
    var LEGACY_STATE_KEY = "peq.state";
    var PRESET_KEY = "peq.presets";        // 0.1.2 的旧键：只读，用于迁移 & 回滚安全
    var PRESET_KEY_V2 = "peq.presets.v2";  // 标准格式存储（fp3-peq-preset v1）
    var PRESET_MIGRATED_KEY = "peq.presets.migrated";
    var FACTORY_REMOVED_KEY = "peq.presets.factoryRemoved";

    var MAX_BANDS = 24;

    var DEFAULTS = {
        version: 3,
        bands: [],
        selected: null,
        bypass: false,
        outputGain: 0,          // dB, -24..+24
        spectrumEnabled: true,
        spectrumSmoothing: 0.75,
        spectrumDecay: 0.92,
        spectrumFreeze: false,
        engine: "auto",         // auto | worklet | native
        analysis: 0.7,          // 曲线平滑度
        abSlot: "A",
        ab: { A: null, B: null },
        presetName: "（未命名）",
        autoGain: false,        // 自动补偿输出增益（静态：按曲线峰值一次性让出余量）
        // 4.0.0 输出级：采样峰值软限幅。静态补偿管不住瞬态，限幅器兜底，
        // 默认关闭，开启后只在超过 ceiling 时动作，正常音量下逐样本透明。
        limiter: {
            enabled: false,     // 默认关：先让用户自己确认听感，面板上可一键开
            ceilingDb: -1,      // 天花板（-12..0）
            releaseMs: 80,      // 释放时间
            kneeDb: 2           // 软拐点宽度
        }
    };

    var BAND_COLORS = [
        "#4a9eff", "#ff6b6b", "#4ecdc4", "#ffd93d", "#a78bfa", "#f472b6",
        "#34d399", "#fb923c", "#60a5fa", "#f87171", "#c084fc", "#2dd4bf"
    ];

    var PALETTE = BAND_COLORS;

    // ---------------------------------------------------------------------
    // localStorage
    // ---------------------------------------------------------------------
    function lsGet(key, fallback) {
        try {
            var raw = g.localStorage.getItem(key);
            if (raw == null) return fallback;
            return JSON.parse(raw);
        } catch (e) { return fallback; }
    }

    function lsSet(key, value) {
        try {
            g.localStorage.setItem(key, JSON.stringify(value));
            return true;
        } catch (e) { return false; }
    }

    var bandSeq = 1;
    function nextBandId() {
        bandSeq++;
        return "b" + Date.now().toString(36) + "_" + bandSeq;
    }

    function makeBand(freq, gainDb, q, type) {
        return D.normalizeBand({
            id: nextBandId(),
            type: type || "peaking",
            freq: freq != null ? freq : 1000,
            gain: gainDb != null ? gainDb : 0,
            q: q != null ? q : 1,
            slope: 12,
            enabled: true
        }, nextBandId());
    }

    function colorOf(band, index) {
        if (band && band.color) return band.color;
        return BAND_COLORS[(index || 0) % BAND_COLORS.length];
    }

    // ---------------------------------------------------------------------
    // 工厂预设（都是真实合理的 EQ 用法，不是玄学）
    // ---------------------------------------------------------------------
    function P(name, desc, bandsSpec, extra) {
        var bands = [];
        for (var i = 0; i < bandsSpec.length; i++) {
            var s = bandsSpec[i];
            var b = makeBand(s[1], s[2], s[3], s[0]);
            if (s[4] === false) b.enabled = false;
            if (s[6]) b.slope = s[6];
            bands.push(b);
        }
        var o = { name: name, desc: desc, bands: bands, outputGain: 0, factory: true };
        if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) o[k] = extra[k];
        return o;
    }

    var FACTORY_PRESETS = [
        P("平直", "全通，用于 A/B 参考", []),
        P("低频增强", "轻微增加低频厚度，保持整体平衡", [
            ["lowshelf", 90, 2.5, 0.707],
            ["peaking", 250, 1.0, 1.2]
        ]),
        P("人声清晰", "温和提亮中频细节，让歌词更清楚", [
            ["peaking", 1800, 1.8, 1.0],
            ["peaking", 3500, 1.2, 1.4],
            ["highshelf", 10000, 1.2, 0.707]
        ])
    ];

    // ---------------------------------------------------------------------
    // 状态
    // ---------------------------------------------------------------------
    var state = null;
    var dirty = false;
    // 载入/保存预设时的「基准签名」，用于判断当前频段是否已被改动（UI 上的 * ）
    var presetBaseline = "";

    function defaultState() {
        var s = JSON.parse(JSON.stringify({ version: DEFAULTS.version, ab: DEFAULTS.ab }));
        for (var k in DEFAULTS) {
            if (!Object.prototype.hasOwnProperty.call(DEFAULTS, k)) continue;
            if (k === "bands") continue;
            if (k === "ab") continue;
            s[k] = DEFAULTS[k];
        }
        s.bands = [
            makeBand(60, 0, 0.7, "lowshelf"),
            makeBand(220, 0, 1.4, "peaking"),
            makeBand(1000, 0, 1.0, "peaking"),
            makeBand(4000, 0, 1.4, "peaking"),
            makeBand(12000, 0, 0.7, "highshelf")
        ];
        s.selected = s.bands[1].id;
        return s;
    }

    function coerceState(raw) {
        var base = defaultState();
        if (!raw || typeof raw !== "object") return base;
        var out = base;
        if (Array.isArray(raw.bands)) {
            var bands = [];
            for (var i = 0; i < raw.bands.length && bands.length < MAX_BANDS; i++) {
                var nb = D.normalizeBand(raw.bands[i], "b" + i);
                if (raw.bands[i] && raw.bands[i].id) nb.id = String(raw.bands[i].id);
                else nb.id = nextBandId();
                if (raw.bands[i] && raw.bands[i].color) nb.color = String(raw.bands[i].color);
                bands.push(nb);
            }
            if (bands.length) out.bands = bands;
        }
        var numeric = { outputGain: [-24, 24], spectrumSmoothing: [0, 0.95], spectrumDecay: [0.5, 0.99], analysis: [0, 1] };
        for (var k in numeric) {
            if (!Object.prototype.hasOwnProperty.call(numeric, k)) continue;
            if (raw[k] != null && isFinite(Number(raw[k]))) {
                out[k] = D.clamp(Number(raw[k]), numeric[k][0], numeric[k][1]);
            }
        }
        if (typeof raw.bypass === "boolean") out.bypass = raw.bypass;
        if (typeof raw.spectrumEnabled === "boolean") out.spectrumEnabled = raw.spectrumEnabled;
        if (typeof raw.spectrumFreeze === "boolean") out.spectrumFreeze = raw.spectrumFreeze;
        if (typeof raw.autoGain === "boolean") out.autoGain = raw.autoGain;
        if (raw.limiter && typeof raw.limiter === "object") {
            var rl = raw.limiter;
            var lim = {
                enabled: rl.enabled === true,
                ceilingDb: isFinite(Number(rl.ceilingDb)) ? D.clamp(Number(rl.ceilingDb), -12, 0) : -1,
                releaseMs: isFinite(Number(rl.releaseMs)) ? D.clamp(Number(rl.releaseMs), 10, 1000) : 80,
                kneeDb: isFinite(Number(rl.kneeDb)) ? D.clamp(Number(rl.kneeDb), 0, 12) : 2
            };
            out.limiter = lim;
        }
        if (raw.engine === "worklet" || raw.engine === "native" || raw.engine === "auto") out.engine = raw.engine;
        if (raw.abSlot === "A" || raw.abSlot === "B") out.abSlot = raw.abSlot;
        if (raw.ab && typeof raw.ab === "object") out.ab = { A: raw.ab.A || null, B: raw.ab.B || null };
        if (typeof raw.presetName === "string") out.presetName = raw.presetName;
        if (raw.selected && out.bands.some(function (b) { return b.id === raw.selected; })) {
            out.selected = raw.selected;
        } else {
            out.selected = out.bands.length ? out.bands[0].id : null;
        }
        return out;
    }

    function load() {
        var migratedPresets = null;
        var raw = lsGet(STATE_KEY, null);
        if (raw) {
            state = coerceState(raw);
            migratedPresets = migrateLegacyPresets();
            return { source: "v3", migrated: false, presets: migratedPresets };
        }
        // 从 0.1.x 迁移（旧结构：{bands,outputGain,bypass,ab}）
        var legacy = lsGet(LEGACY_STATE_KEY, null);
        if (legacy) {
            state = coerceState(legacy);
            dirty = true;
            save(true);
            migratedPresets = migrateLegacyPresets();
            return { source: "legacy", migrated: true, presets: migratedPresets };
        }
        state = defaultState();
        dirty = true;
        migratedPresets = migrateLegacyPresets();
        return { source: "default", migrated: false, presets: migratedPresets };
    }

    function getState() {
        if (!state) load();
        return state;
    }

    function markDirty() { dirty = true; }

    function save(force) {
        if (!force && !dirty) return false;
        if (!state) return false;
        var ok = lsSet(STATE_KEY, state);
        if (ok) dirty = false;
        return ok;
    }

    function snapshotBands() {
        var s = getState();
        return { bands: JSON.parse(JSON.stringify(s.bands)), outputGain: s.outputGain };
    }

    function applySnapshot(snap) {
        if (!snap) return false;
        var s = getState();
        s.bands = [];
        var raw = snap.bands || [];
        for (var i = 0; i < raw.length && i < MAX_BANDS; i++) {
            var nb = D.normalizeBand(raw[i], "b" + i);
            nb.id = raw[i] && raw[i].id ? String(raw[i].id) : nextBandId();
            if (raw[i] && raw[i].color) nb.color = String(raw[i].color);
            s.bands.push(nb);
        }
        if (snap.outputGain != null) s.outputGain = D.clamp(Number(snap.outputGain) || 0, -24, 24);
        if (!s.bands.some(function (b) { return b.id === s.selected; })) {
            s.selected = s.bands.length ? s.bands[0].id : null;
        }
        markDirty();
        return true;
    }

    // ---------------------------------------------------------------------
    // 预设（标准格式 = fp3-peq-preset v1，见 peq-preset.js）
    //
    // 存储布局：
    //   peq.presets.v2   ← 标准格式（本版本读写）
    //   peq.presets      ← 0.1.2 的旧键，**只读**，用于自动迁移与回滚安全
    // 之所以不原地改写旧键：万一用户回滚到 0.1.2，它的 loadPreset 只会
    // cloneBands(数组)，读到对象会直接坏掉；保留旧键 = 回滚仍然可用。
    // ---------------------------------------------------------------------
    function presetLib() { return g.FP3PeqPreset || null; }

    function readPresetStore() { return lsGet(PRESET_KEY_V2, {}) || {}; }
    function writePresetStore(store) { return lsSet(PRESET_KEY_V2, store); }

    /** 没有 peq-preset.js 时的最小降级（裸数组 / 快照 / canonical 三种都能读） */
    function fallbackCanonical(value, name) {
        var arr = null;
        var preamp = 0;
        var nm = name;
        if (Object.prototype.toString.call(value) === "[object Array]") {
            arr = value;
        } else if (value && Object.prototype.toString.call(value.bands) === "[object Array]") {
            arr = value.bands;
            preamp = Number(value.preamp != null ? value.preamp : value.outputGain) || 0;
            nm = name || value.name;
        }
        if (!arr) return null;
        var bands = [];
        for (var i = 0; i < arr.length && bands.length < MAX_BANDS; i++) {
            bands.push(D.normalizeBand(arr[i], "p" + i));
        }
        return {
            schema: "fp3-peq-preset",
            version: 1,
            name: String(nm || "预设"),
            preamp: D.clamp(preamp, -24, 24),
            bands: bands,
            meta: { source: "fallback", app: "frontendplay-parametric-eq" }
        };
    }

    /** 任意历史/外部形状 → 标准预设（失败返回 null，不抛异常） */
    function toCanonical(value, name) {
        var P = presetLib();
        if (P && P.fromAnything) {
            try {
                var r = P.fromAnything(value, name);
                if (r && r.ok && r.preset) return r.preset;
            } catch (e) { /* 落到下面的降级实现 */ }
        }
        return fallbackCanonical(value, name);
    }

    /**
     * 把 0.1.2 的旧预设搬进 v2 存储（幂等；旧键保持原样）。
     * 旧值形状是**裸数组**（plugins/ParametricEQ/index.js:788），这正是
     * 3.0.0 载入后「什么都不变」的原因。
     */
    function migrateLegacyPresets() {
        var legacy = lsGet(PRESET_KEY, null);
        if (!legacy || typeof legacy !== "object") return { migrated: 0, total: 0 };
        var v2 = readPresetStore();
        var names = Object.keys(legacy);
        var migrated = 0;
        var failed = [];
        for (var i = 0; i < names.length; i++) {
            var n = names[i];
            if (v2[n]) continue; // v2 同名优先，不覆盖
            var c = toCanonical(legacy[n], n);
            if (!c) { failed.push(n); continue; }
            c.name = n;
            c.meta = c.meta || {};
            if (!c.meta.createdAt) c.meta.createdAt = Date.now();
            c.meta.migratedAt = Date.now();
            v2[n] = c;
            migrated++;
        }
        if (migrated) {
            writePresetStore(v2);
            lsSet(PRESET_MIGRATED_KEY, { at: Date.now(), total: names.length, migrated: migrated });
        }
        return { migrated: migrated, total: names.length, failed: failed };
    }

    function factoryByName(name) {
        for (var i = 0; i < FACTORY_PRESETS.length; i++) {
            if (FACTORY_PRESETS[i].name === name) return FACTORY_PRESETS[i];
        }
        return null;
    }

    function readFactoryRemoved() {
        var list = lsGet(FACTORY_REMOVED_KEY, []);
        return Object.prototype.toString.call(list) === "[object Array]" ? list : [];
    }

    function isFactoryRemoved(name) {
        return readFactoryRemoved().indexOf(name) >= 0;
    }

    function activeFactoryByName(name) {
        var f = factoryByName(name);
        return (f && !isFactoryRemoved(name)) ? f : null;
    }

    function writeFactoryRemoved(list) {
        return lsSet(FACTORY_REMOVED_KEY, list);
    }

    function restoreFactoryPresets() {
        return writeFactoryRemoved([]);
    }

    function listPresets() {
        var out = [];
        var i;
        for (i = 0; i < FACTORY_PRESETS.length; i++) {
            var f = FACTORY_PRESETS[i];
            if (isFactoryRemoved(f.name)) continue;
            out.push({
                name: f.name,
                desc: f.desc,
                factory: true,
                bands: f.bands.length,
                preamp: f.outputGain || 0,
                source: "factory"
            });
        }
        var store = readPresetStore();
        var names = Object.keys(store).sort();
        for (i = 0; i < names.length; i++) {
            var p = store[names[i]];
            var n = (p && p.bands) ? p.bands.length : 0;
            out.push({
                name: names[i],
                desc: (p && p.meta && p.meta.desc) || "用户预设",
                factory: false,
                bands: n,
                preamp: (p && p.preamp != null) ? p.preamp : 0,
                updatedAt: p && p.meta && p.meta.updatedAt,
                source: (p && p.meta && p.meta.source) || "manual"
            });
        }
        return out;
    }

    /** 取标准预设；工厂预设也会被规范成同一形状 */
    function getPreset(name) {
        var f = activeFactoryByName(name);
        if (f) return toCanonical(f, name);
        var store = readPresetStore();
        if (!store[name]) return null;
        var c = toCanonical(store[name], name);
        if (c) c.name = name;
        return c;
    }

    function hasPreset(name) {
        return !!activeFactoryByName(name) || !!readPresetStore()[name];
    }

    function stamp() { return new Date().toISOString(); }

    /**
     * 保存当前频段为预设。
     * @param {string} name
     * @param {object} [snapshot] 省略则用当前状态（兼容旧的第二参传快照写法）
     * @param {object} [opts] { overwrite:boolean, desc:string, force:boolean }
     * @returns {{ok:boolean, existed:boolean, reason?:string}}
     */
    function savePreset(name, snapshot, opts) {
        if (snapshot && snapshot.overwrite !== undefined && opts === undefined &&
            snapshot.bands === undefined) {
            // savePreset(name, {overwrite:true}) 的宽松写法
            opts = snapshot;
            snapshot = null;
        }
        opts = opts || {};
        var nm = String(name == null ? "" : name).trim();
        if (!nm) return { ok: false, existed: false, reason: "empty-name" };

        var store = readPresetStore();
        var builtin = factoryByName(nm);
        if (builtin && !isFactoryRemoved(nm)) {
            return { ok: false, existed: true, reason: "factory" };
        }
        var existed = !!store[nm];
        if (existed && !opts.overwrite) {
            return { ok: false, existed: true, reason: "exists" };
        }

        var snap = snapshot && Object.prototype.toString.call(snapshot.bands) === "[object Array]"
            ? snapshot
            : snapshotBands();

        var base = existed ? toCanonical(store[nm], nm) : null;
        var P = presetLib();
        var preset = {
            schema: "fp3-peq-preset",
            version: 1,
            name: nm,
            preamp: D.clamp(Number(snap.outputGain) || 0, -24, 24),
            bands: [],
            meta: {
                source: (base && base.meta && base.meta.source) || "manual",
                app: "frontendplay-parametric-eq",
                createdAt: (base && base.meta && base.meta.createdAt) || stamp(),
                updatedAt: stamp(),
                desc: opts.desc || (base && base.meta && base.meta.desc) || ""
            }
        };
        for (var i = 0; i < snap.bands.length && i < MAX_BANDS; i++) {
            preset.bands.push(D.normalizeBand(snap.bands[i], "b" + i));
        }
        if (!preset.bands.length && !opts.allowEmpty) {
            // 全是空频段的「预设」毫无意义，但也允许用户显式保存（allowEmpty）
            preset.bands = [];
        }
        if (P && P.normalizePreset) preset = P.normalizePreset(preset);

        store[nm] = preset;
        if (!writePresetStore(store)) return { ok: false, existed: existed, reason: "storage-full" };

        var s = getState();
        s.presetName = nm;
        presetBaseline = signatureOf(snapshotBands());
        markDirty();
        return { ok: true, existed: existed };
    }

    function deletePreset(name) {
        if (factoryByName(name) && !isFactoryRemoved(name)) {
            var removed = readFactoryRemoved();
            removed.push(String(name));
            var saved = writeFactoryRemoved(removed);
            if (saved && getState().presetName === name) markDirty();
            return saved;
        }
        var store = readPresetStore();
        if (!store[name]) return false;
        delete store[name];
        var ok = writePresetStore(store);
        if (ok && getState().presetName === name) markDirty();
        return ok;
    }

    function renamePreset(oldName, newName, opts) {
        opts = opts || {};
        var from = String(oldName == null ? "" : oldName).trim();
        var to = String(newName == null ? "" : newName).trim();
        if (!from || !to) return { ok: false, reason: "empty-name" };
        if (from === to) return { ok: true, existed: true };
        var store = readPresetStore();
        if (!store[from]) return { ok: false, reason: "not-found" };
        if (store[to] && !opts.overwrite) return { ok: false, reason: "exists" };
        var p = store[from];
        delete store[from];
        if (p) {
            p.name = to;
            p.meta = p.meta || {};
            p.meta.updatedAt = stamp();
        }
        store[to] = p;
        if (!writePresetStore(store)) return { ok: false, reason: "storage-full" };
        if (getState().presetName === from) getState().presetName = to;
        markDirty();
        return { ok: true };
    }

    function duplicatePreset(name, newName) {
        var p = getPreset(name);
        if (!p) return { ok: false, reason: "not-found" };
        var target = newName;
        if (!target) {
            var base = String(name) + " 副本";
            target = base;
            var i = 2;
            while (hasPreset(target)) { target = base + " " + i; i++; }
        }
        return savePreset(target, { bands: p.bands, outputGain: p.preamp },
            { overwrite: false, desc: (p.meta && p.meta.desc) || "" });
    }

    /** 应用标准预设：频段 + preamp（→ outputGain） */
    function applyPreset(name) {
        var p = getPreset(name);
        if (!p || p.bands.length > MAX_BANDS) return false;
        applySnapshot({ bands: p.bands, outputGain: p.preamp });
        var s = getState();
        s.presetName = name;
        presetBaseline = signatureOf(snapshotBands());
        markDirty();
        return true;
    }

    function loadPreset(name) { return applyPreset(name); }

    /**
     * 导入任意格式（AutoEQ .txt / EqualizerAPO .txt / 旧 JSON / 裸数组）。
     * @returns {{ok:boolean, name?:string, preset?:object, error?:string, from?:string, renamed?:boolean}}
     */
    function importPreset(input, opts) {
        opts = opts || {};
        var P = presetLib();
        var r;
        if (P && P.fromAnything) {
            r = P.fromAnything(input, opts.name);
        } else {
            var c = fallbackCanonical(input, opts.name);
            r = c ? { ok: true, preset: c, from: "fallback" } : { ok: false, error: "无法识别该预设格式" };
        }
        if (!r || !r.ok) return { ok: false, error: (r && r.error) || "无法识别该预设格式" };

        var preset = r.preset;
        if (preset.bands.length > MAX_BANDS) return { ok: false, reason: "too-many-bands", error: "预设有 " + preset.bands.length + " 段，最多支持 " + MAX_BANDS + " 段。请精简后重试，原预设未改动。" };
        var base = String(opts.name || preset.name || "导入的预设").trim() || "导入的预设";
        var name = base;
        var renamed = false;
        if (!opts.overwrite) {
            var i = 2;
            while (hasPreset(name)) { name = base + " (" + i + ")"; i++; renamed = true; }
        }
        preset.name = name;
        preset.meta = preset.meta || {};
        preset.meta.importedAt = Date.now();

        var store = readPresetStore();
        store[name] = preset;
        if (!writePresetStore(store)) return { ok: false, error: "localStorage 写入失败（可能已满）" };

        if (opts.apply !== false) applyPreset(name);
        return { ok: true, name: name, preset: preset, from: r.from, renamed: renamed };
    }

    function exportPresetText(name) {
        var p = getPreset(name);
        if (!p) return null;
        var P = presetLib();
        if (P && P.serializeText) return P.serializeText(p);
        var lines = ["Preamp: " + (p.preamp || 0).toFixed(1) + " dB"];
        for (var i = 0; i < p.bands.length; i++) {
            var b = p.bands[i];
            lines.push("Filter " + (i + 1) + ": " + (b.enabled === false ? "OFF" : "ON") +
                " PK Fc " + Math.round(b.freq) + " Hz Gain " + b.gain.toFixed(1) + " dB Q " + b.q.toFixed(2));
        }
        return lines.join("\n") + "\n";
    }

    function exportPresetJson(name) {
        var p = getPreset(name);
        if (!p) return null;
        return JSON.stringify(p, null, 2);
    }

    function exportAllText() {
        var out = [];
        var list = listPresets();
        for (var i = 0; i < list.length; i++) {
            if (list[i].factory) continue;
            var t = exportPresetText(list[i].name);
            if (t) out.push({ name: list[i].name, text: t });
        }
        return out;
    }

    /**
     * 脚本/其它插件用的限幅器入口：只改传入的字段，其余保持。
     * 例：FP3PeqCore.setLimiter({ enabled: true, ceilingDb: -1.5 })
     */
    function setLimiter(patch, opts) {
        var s = getState();
        var cur = s.limiter || DEFAULTS.limiter;
        var next = {
            enabled: cur.enabled,
            ceilingDb: cur.ceilingDb,
            releaseMs: cur.releaseMs,
            kneeDb: cur.kneeDb
        };
        if (patch && typeof patch === "object") {
            for (var k in patch) {
                if (Object.prototype.hasOwnProperty.call(patch, k)) next[k] = patch[k];
            }
        }
        s.limiter = (D && D.normalizeLimiter) ? D.normalizeLimiter(next) : next;
        markDirty();
        if (opts && opts.save !== false) save(true);
        return s.limiter;
    }

    /** 「当前频段是否已偏离载入的预设」——UI 用它显示 * 号 */
    function signatureOf(snap) {
        try { return JSON.stringify(snap); } catch (e) { return ""; }
    }

    function isPresetDirty() {
        if (!presetBaseline) return false;
        return signatureOf(snapshotBands()) !== presetBaseline;
    }

    function presetState() {
        var s = getState();
        return {
            name: s.presetName || "（未命名）",
            dirty: isPresetDirty(),
            migrated: lsGet(PRESET_MIGRATED_KEY, null)
        };
    }

    // ---------------------------------------------------------------------
    // A/B
    // ---------------------------------------------------------------------
    function saveAB(slot) {
        var s = getState();
        s.ab[slot] = snapshotBands();
        markDirty();
        return true;
    }

    function loadAB(slot) {
        var s = getState();
        if (!s.ab[slot]) { saveAB(slot); return false; }
        applySnapshot(s.ab[slot]);
        s.abSlot = slot;
        markDirty();
        return true;
    }

    function compareAB() {
        var s = getState();
        var other = s.abSlot === "A" ? "B" : "A";
        if (!s.ab[s.abSlot]) saveAB(s.abSlot);
        if (!s.ab[other]) saveAB(other);
        var cur = snapshotBands();
        var target = s.ab[other];
        applySnapshot(target);
        s.ab[other] = cur;
        s.abSlot = other;
        markDirty();
        return other;
    }

    g.FP3PeqCore = {
        version: VERSION,
        STATE_KEY: STATE_KEY,
        LEGACY_STATE_KEY: LEGACY_STATE_KEY,
        PRESET_KEY: PRESET_KEY,
        PRESET_KEY_V2: PRESET_KEY_V2,
        PRESET_MIGRATED_KEY: PRESET_MIGRATED_KEY,
        FACTORY_REMOVED_KEY: FACTORY_REMOVED_KEY,
        MAX_BANDS: MAX_BANDS,
        DEFAULTS: DEFAULTS,
        BAND_COLORS: BAND_COLORS,
        PALETTE: PALETTE,
        FACTORY_PRESETS: FACTORY_PRESETS,
        colorOf: colorOf,
        makeBand: makeBand,
        nextBandId: nextBandId,
        load: load,
        getState: getState,
        markDirty: markDirty,
        save: save,
        snapshotBands: snapshotBands,
        applySnapshot: applySnapshot,
        // 预设（标准格式 fp3-peq-preset v1）
        toCanonical: toCanonical,
        migrateLegacyPresets: migrateLegacyPresets,
        listPresets: listPresets,
        getPreset: getPreset,
        hasPreset: hasPreset,
        isFactoryRemoved: isFactoryRemoved,
        restoreFactoryPresets: restoreFactoryPresets,
        savePreset: savePreset,
        deletePreset: deletePreset,
        renamePreset: renamePreset,
        duplicatePreset: duplicatePreset,
        applyPreset: applyPreset,
        loadPreset: loadPreset,
        importPreset: importPreset,
        exportPresetText: exportPresetText,
        exportPresetJson: exportPresetJson,
        exportAllText: exportAllText,
        isPresetDirty: isPresetDirty,
        presetState: presetState,
        setLimiter: setLimiter,
        saveAB: saveAB,
        loadAB: loadAB,
        compareAB: compareAB
    };
})(typeof window !== "undefined" ? window : globalThis);
