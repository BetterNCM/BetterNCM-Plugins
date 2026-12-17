/**
 * fp3-ncm.js — 浏览器端 .ncm 解密（可复用于 Web Worker）
 *
 * 与旧版 ncm-decrypt.js 的关键差别：
 *   1. 解密核心被封在一个**完全自闭合**的工厂函数里（不引用任何外层变量），
 *      因此可以 `String(factory)` 序列化后在 Web Worker 里重建同一份实现。
 *   2. 拆出 `parse()` / `xorRange()`，支持协作式分片解密（不阻塞 UI）与进度回调。
 *   3. 保留 `window.NCMDecrypt.decryptNcm(ArrayBuffer) -> {audio, format, mime}` 旧契约，
 *      第三方或旧插件调用方式不变。
 *
 * 算法（2026 现役客户端下载格式）：
 *   magic "CTENFDAM" @0, offset=10
 *   keyLen u32LE @10; key ^0x64; AES-128-ECB(PKCS7) with CORE_KEY; 去掉 17 字节
 *   "neteasecloudmusic" 前缀后为 KeyData → 自定义 KeyBox(256)
 *   metaLen u32LE; meta（AES + META_KEY，仅诊断用，可跳过）
 *   cover: frameLen = u32LE @ off+5 → off += frameLen + 13
 *   audio: 剩余全部，audio[i] ^= KeyBox[i & 255]
 *
 * 仅用于用户本地合法持有内容的播放与处理。GPL-3.0-or-later
 */
(function (g) {
    "use strict";

    // =====================================================================
    // 自闭合工厂：可安全序列化进 Worker
    // =====================================================================
    function createNcmDecryptor() {
        var VERSION = "2.2.0";

        var CORE_KEY = [0x68, 0x7a, 0x48, 0x52, 0x41, 0x6d, 0x73, 0x6f, 0x35, 0x6b, 0x49, 0x6e, 0x62, 0x61, 0x78, 0x57]; // "hzHRAmso5kInbaxW"
        var META_KEY = [0x23, 0x31, 0x34, 0x6c, 0x6a, 0x6b, 0x5f, 0x21, 0x5c, 0x5d, 0x26, 0x30, 0x55, 0x3c, 0x27, 0x28];
        var MAGIC = [0x43, 0x54, 0x45, 0x4e, 0x46, 0x44, 0x41, 0x4d]; // "CTENFDAM"

        var MIME = {
            flac: "audio/flac",
            mp3: "audio/mpeg",
            m4a: "audio/mp4",
            mp4: "audio/mp4",
            ogg: "audio/ogg",
            wav: "audio/wav"
        };

        // ---- AES-128 ECB (decrypt only) ------------------------------------
        var SBOX = null;
        var INV = null;

        function mul(a, b) {
            var r = 0;
            for (var i = 0; i < 8; i++) {
                if (b & 1) r ^= a;
                var hi = a & 0x80;
                a = (a << 1) & 0xff;
                if (hi) a ^= 0x1b;
                b >>= 1;
            }
            return r;
        }
        function rotl(x, n) { return ((x << n) | (x >>> (8 - n))) & 0xff; }

        function initTables() {
            if (SBOX) return;
            var sbox = new Uint8Array(256);
            var inv = new Uint8Array(256);
            for (var i = 0; i < 256; i++) {
                var m = 0;
                if (i !== 0) {
                    for (var j = 1; j < 256; j++) {
                        if (mul(i, j) === 1) { m = j; break; }
                    }
                }
                sbox[i] = (m ^ rotl(m, 1) ^ rotl(m, 2) ^ rotl(m, 3) ^ rotl(m, 4) ^ 0x63) & 0xff;
            }
            for (var k = 0; k < 256; k++) {
                inv[sbox[k]] = k;
            }
            SBOX = sbox;
            INV = inv;
        }

        function expandKey(key) {
            initTables();
            var rk = new Uint8Array(176);
            rk.set(key);
            var i = 16, rcon = 1, t0, t1, t2, t3;
            while (i < 176) {
                t0 = rk[i - 4]; t1 = rk[i - 3]; t2 = rk[i - 2]; t3 = rk[i - 1];
                if (i % 16 === 0) {
                    var tmp = t0;
                    t0 = SBOX[t1] ^ rcon;
                    t1 = SBOX[t2];
                    t2 = SBOX[t3];
                    t3 = SBOX[tmp];
                    rcon = (rcon << 1) ^ ((rcon & 0x80) ? 0x1b : 0);
                    rcon &= 0xff;
                }
                rk[i] = rk[i - 16] ^ t0; i++;
                rk[i] = rk[i - 16] ^ t1; i++;
                rk[i] = rk[i - 16] ^ t2; i++;
                rk[i] = rk[i - 16] ^ t3; i++;
            }
            return rk;
        }

        function invShift(s) {
            var t = s[13]; s[13] = s[9]; s[9] = s[5]; s[5] = s[1]; s[1] = t;
            t = s[2]; s[2] = s[10]; s[10] = t;
            t = s[6]; s[6] = s[14]; s[14] = t;
            t = s[3]; s[3] = s[7]; s[7] = s[11]; s[11] = s[15]; s[15] = t;
        }
        function invSub(s) {
            for (var i = 0; i < 16; i++) s[i] = INV[s[i]];
        }
        function invMix(s) {
            for (var c = 0; c < 4; c++) {
                var i = c * 4, a = s[i], b = s[i + 1], c0 = s[i + 2], d = s[i + 3];
                s[i] = mul(a, 14) ^ mul(b, 11) ^ mul(c0, 13) ^ mul(d, 9);
                s[i + 1] = mul(a, 9) ^ mul(b, 14) ^ mul(c0, 11) ^ mul(d, 13);
                s[i + 2] = mul(a, 13) ^ mul(b, 9) ^ mul(c0, 14) ^ mul(d, 11);
                s[i + 3] = mul(a, 11) ^ mul(b, 13) ^ mul(c0, 9) ^ mul(d, 14);
            }
        }
        function addRK(s, rk, round) {
            for (var i = 0; i < 16; i++) s[i] ^= rk[round * 16 + i];
        }
        function decryptBlock(rk, src, off) {
            var s = new Uint8Array(16);
            s.set(src.subarray(off, off + 16));
            addRK(s, rk, 10);
            for (var r = 9; r >= 1; r--) {
                invShift(s); invSub(s); addRK(s, rk, r); invMix(s);
            }
            invShift(s); invSub(s); addRK(s, rk, 0);
            return s;
        }

        /** AES-128-ECB 解密并去 PKCS7 填充 */
        function aesEcbDecrypt(key, data) {
            initTables();
            var rk = expandKey(key);
            var out = new Uint8Array(data.length - (data.length % 16));
            for (var i = 0; i + 16 <= data.length; i += 16) {
                out.set(decryptBlock(rk, data, i), i);
            }
            if (out.length > 0) {
                var pad = out[out.length - 1];
                if (pad >= 1 && pad <= 16 && pad <= out.length) out = out.subarray(0, out.length - pad);
            }
            return out;
        }

        // ---- KeyBox --------------------------------------------------------
        function getKeyBox(keyData) {
            var box = new Uint8Array(256);
            for (var i = 0; i < 256; i++) box[i] = i;
            var j = 0;
            var klen = keyData.length || 1;
            for (var i2 = 0; i2 < 256; i2++) {
                j = (box[i2] + j + keyData[i2 % klen]) & 255;
                var t = box[i2]; box[i2] = box[j]; box[j] = t;
            }
            var out = new Uint8Array(256);
            for (var n = 0; n < 256; n++) {
                var i3 = (n + 1) & 255;
                var si = box[i3];
                var sj = box[(i3 + si) & 255];
                out[n] = box[(si + sj) & 255];
            }
            return out;
        }

        // ---- helpers -------------------------------------------------------
        function u32(v, o) {
            return (v[o] | (v[o + 1] << 8) | (v[o + 2] << 16) | (v[o + 3] << 24)) >>> 0;
        }

        function detectFormat(a) {
            if (!a || a.length < 12) return "";
            if (a[0] === 0x66 && a[1] === 0x4c && a[2] === 0x61 && a[3] === 0x43) return "flac";
            if (a[0] === 0x49 && a[1] === 0x44 && a[2] === 0x33) return "mp3";
            if (a[0] === 0xff && (a[1] & 0xe0) === 0xe0) return "mp3";
            if (a[4] === 0x66 && a[5] === 0x74 && a[6] === 0x79 && a[7] === 0x70) return "m4a";
            if (a[0] === 0x4f && a[1] === 0x67 && a[2] === 0x67 && a[3] === 0x53) return "ogg";
            if (a[0] === 0x52 && a[1] === 0x49 && a[2] === 0x46 && a[3] === 0x46) return "wav";
            return "";
        }

        function readMagic(u8) {
            for (var i = 0; i < 8; i++) {
                if (u8[i] !== MAGIC[i]) return false;
            }
            return true;
        }

        function decodeB64(str) {
            try {
                /* eslint-disable no-undef */
                if (typeof atob === "function") return atob(str);
                if (typeof Buffer !== "undefined") return Buffer.from(str, "base64").toString("binary");
                /* eslint-enable no-undef */
            } catch (e) { /* ignore */ }
            return null;
        }

        /** 解析 meta（失败不影响播放，仅诊断用） */
        function parseMeta(cipherText) {
            try {
                var plain = aesEcbDecrypt(META_KEY, cipherText);
                var s = "";
                for (var i = 0; i < plain.length; i++) s += String.fromCharCode(plain[i]);
                var idx = s.indexOf(":");
                var b64 = idx >= 0 ? s.slice(idx + 1) : s;
                var json = decodeB64(b64);
                if (!json) return null;
                // 逐字节 UTF-8 解码，避免 btoa/atob 破坏非 ASCII
                var bytes = new Uint8Array(json.length);
                for (var k = 0; k < json.length; k++) bytes[k] = json.charCodeAt(k) & 0xff;
                try {
                    if (typeof TextDecoder !== "undefined") {
                        return JSON.parse(new TextDecoder("utf-8").decode(bytes));
                    }
                } catch (e) { /* ignore */ }
                return null;
            } catch (e) {
                return null;
            }
        }

        /**
         * 只解析容器结构，不触碰音频区。快（O(1)）。
         * @returns {{keyBox: Uint8Array, audioOffset: number, audioLength: number,
         *            meta: object|null, containerVersion: number}}
         */
        function parse(ab, opts) {
            opts = opts || {};
            var u8 = new Uint8Array(ab);
            if (u8.length < 16 || !readMagic(u8)) {
                throw new Error("not ncm: bad magic");
            }
            var o = 10;
            var keyLen = u32(u8, o); o += 4;
            if (keyLen <= 0 || keyLen > 4096 || o + keyLen > u8.length) {
                throw new Error("not ncm: bad key length " + keyLen);
            }
            var keyCipher = new Uint8Array(keyLen);
            for (var k = 0; k < keyLen; k++) keyCipher[k] = u8[o + k] ^ 100;
            o += keyLen;

            var keyPlain = aesEcbDecrypt(CORE_KEY, keyCipher);
            var keyData = keyPlain.subarray(17); // 去掉 "neteasecloudmusic"
            var keyBox = getKeyBox(keyData);

            var metaLen = u32(u8, o); o += 4;
            var meta = null;
            if (metaLen > 0) {
                if (o + metaLen > u8.length) throw new Error("not ncm: meta overflow");
                if (opts.parseMeta) meta = parseMeta(u8.subarray(o, o + metaLen));
                o += metaLen;
            }

            // cover: CRC32(4) + 未知(1) + frameLen(4) + [cover frames] + pad
            if (o + 9 > u8.length) throw new Error("not ncm: cover header overflow");
            var frameLen = u32(u8, o + 5);
            var next = o + frameLen + 13;
            if (next > u8.length) {
                // 极少数文件 frameLen 字段异常：退化为中心距偏移的保守修复
                next = Math.min(u8.length, o + 13);
                if (next >= u8.length) throw new Error("not ncm: cover offset overflow");
            }
            o = next;

            return {
                keyBox: keyBox,
                audioOffset: o,
                audioLength: u8.length - o,
                meta: meta,
                containerVersion: keyLen
            };
        }

        /** 对 [start,end) 区间做 KeyBox 循环异或，写入 out（可指向自身） */
        function xorRange(src, keyBox, srcOffset, start, end, out, outOffset) {
            outOffset = outOffset || 0;
            for (var i = start; i < end; i++) {
                var a = srcOffset + i;
                out[outOffset + (i - start)] = src[a] ^ keyBox[i & 255];
            }
            return out;
        }

        /**
         * 一次性同步解密（旧契约）。
         * @returns {{audio: Uint8Array, format: string, mime: string, meta: object|null,
         *            durationMs: number, head: Uint8Array}}
         */
        function decryptNcm(ab, opts) {
            var t0 = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
            opts = opts || {};
            var parsed = parse(ab, opts);
            var u8 = new Uint8Array(ab);
            var len = parsed.audioLength;
            if (len <= 0) throw new Error("not ncm: empty audio region");
            var audio = new Uint8Array(len);
            xorRange(u8, parsed.keyBox, parsed.audioOffset, 0, len, audio, 0);
            var format = detectFormat(audio);
            var t1 = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
            return {
                audio: audio,
                format: format,
                mime: MIME[format] || "application/octet-stream",
                meta: parsed.meta || null,
                durationMs: Math.round(t1 - t0),
                head: Array.prototype.slice.call(audio.subarray(0, 8))
            };
        }

        return {
            version: VERSION,
            CORE_KEY: CORE_KEY,
            MIME: MIME,
            parse: parse,
            xorRange: xorRange,
            decryptNcm: decryptNcm,
            detectFormat: detectFormat,
            getKeyBox: getKeyBox
        };
    }

    // =====================================================================
    // 安装到全局
    // =====================================================================
    g.__FP3_NCM_FACTORY__ = createNcmDecryptor;

    if (!g.__FP3_NCM__) {
        g.__FP3_NCM__ = createNcmDecryptor();
        // 旧契约（0.1.x）保持可用
        g.NCMDecrypt = g.__FP3_NCM__;
    }

    var api = g.__FP3_NCM__;

    // =====================================================================
    // Worker 化 / 分片异步解密
    // =====================================================================
    function yieldToUI() {
        return new Promise(function (resolve) { setTimeout(resolve, 0); });
    }

    function buildWorkerSource(factorySource) {
        return [
            "/* frontendplay3 ncm worker (generated) */",
            "var __factory = (" + factorySource + ");",
            "var api = __factory();",
            "self.onmessage = function (ev) {",
            "    var d = ev.data || {};",
            "    if (d.type !== 'decrypt') return;",
            "    try {",
            "        var r = api.decryptNcm(d.buffer, { parseMeta: !!d.parseMeta });",
            "        var buf = r.audio.buffer.byteLength === r.audio.length",
            "            ? r.audio.buffer",
            "            : r.audio.buffer.slice(r.audio.byteOffset, r.audio.byteOffset + r.audio.byteLength);",
            "        self.postMessage({",
            "            type: 'done', id: d.id, format: r.format, mime: r.mime,",
            "            byteLength: r.audio.length, durationMs: r.durationMs,",
            "            meta: r.meta || null, buffer: buf",
            "        }, [buf]);",
            "    } catch (e) {",
            "        self.postMessage({ type: 'error', id: d.id, message: String((e && e.message) || e) });",
            "    }",
            "};"
        ].join("\n");
    }

    /**
     * 创建一个 Worker 解密器。
     * 返回 null 表示当前环境不可用（调用方应回退到分片/同步路径）。
     */
    function createWorkerDecryptor() {
        if (typeof Worker === "undefined" || typeof Blob === "undefined" || typeof URL === "undefined"
            || typeof URL.createObjectURL !== "function") {
            return null;
        }
        if (typeof g.__FP3_NCM_FACTORY__ !== "function") return null;

        var worker = null;
        var workerUrl = null;
        var seq = 0;
        var pending = Object.create(null);

        try {
            var source = buildWorkerSource(String(g.__FP3_NCM_FACTORY__));
            var blob = new Blob([source], { type: "text/javascript" });
            workerUrl = URL.createObjectURL(blob);
            worker = new Worker(workerUrl);
        } catch (e) {
            try { if (worker && worker.terminate) worker.terminate(); } catch (e2) { /* ignore */ }
            try { if (workerUrl) URL.revokeObjectURL(workerUrl); } catch (e3) { /* ignore */ }
            return null;
        }

        worker.onerror = function (ev) {
            var err = new Error("ncm worker error: " + (ev && ev.message ? ev.message : "unknown"));
            flush(err);
        };
        worker.onmessage = function (ev) {
            var d = ev.data || {};
            var job = pending[d.id];
            if (!job) return;
            delete pending[d.id];
            clearTimeout(job.timer);
            if (d.type === "done") {
                job.resolve({
                    audio: new Uint8Array(d.buffer),
                    format: d.format,
                    mime: d.mime,
                    meta: d.meta,
                    durationMs: d.durationMs,
                    viaWorker: true
                });
            } else {
                job.reject(new Error(d.message || "ncm worker failed"));
            }
        };

        function flush(err) {
            for (var k in pending) {
                if (Object.prototype.hasOwnProperty.call(pending, k)) {
                    clearTimeout(pending[k].timer);
                    pending[k].reject(err);
                    delete pending[k];
                }
            }
        }

        return {
            get available() { return !!worker; },
            decrypt: function (ab, opts) {
                opts = opts || {};
                var timeoutMs = opts.timeoutMs || 20000;
                return new Promise(function (resolve, reject) {
                    var id = "job" + (++seq);
                    var timer = setTimeout(function () {
                        if (pending[id]) {
                            delete pending[id];
                            reject(new Error("ncm worker timeout after " + timeoutMs + "ms"));
                        }
                    }, timeoutMs);
                    pending[id] = { resolve: resolve, reject: reject, timer: timer };
                    try {
                        worker.postMessage({
                            type: "decrypt",
                            id: id,
                            buffer: ab,
                            parseMeta: !!opts.parseMeta
                        });
                    } catch (e) {
                        clearTimeout(timer);
                        delete pending[id];
                        reject(e);
                    }
                });
            },
            terminate: function () {
                flush(new Error("ncm worker terminated"));
                try { if (worker) worker.terminate(); } catch (e) { /* ignore */ }
                try { if (workerUrl) URL.revokeObjectURL(workerUrl); } catch (e) { /* ignore */ }
                worker = null;
            }
        };
    }

    /**
     * 主线程协作式分片解密：每片 yield 一次，进度可观测，UI 不卡死。
     * @param {ArrayBuffer} ab
     * @param {{chunkBytes?: number, parseMeta?: boolean, onProgress?: function}} opts
     * @returns {Promise<{audio: Uint8Array, format: string, mime: string, meta: object|null}>}
     */
    function decryptNcmChunked(ab, opts) {
        opts = opts || {};
        var chunkBytes = opts.chunkBytes || 4 * 1024 * 1024;
        var t0 = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
        var parsed;
        try {
            parsed = api.parse(ab, { parseMeta: !!opts.parseMeta });
        } catch (e) {
            return Promise.reject(e);
        }
        var u8 = new Uint8Array(ab);
        var len = parsed.audioLength;
        if (len <= 0) return Promise.reject(new Error("not ncm: empty audio region"));
        var audio = new Uint8Array(len);
        var pos = 0;

        function step() {
            if (pos >= len) {
                var format = api.detectFormat(audio);
                var t1 = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
                if (typeof opts.onProgress === "function") opts.onProgress(1, len, len);
                return Promise.resolve({
                    audio: audio,
                    format: format,
                    mime: api.MIME[format] || "application/octet-stream",
                    meta: parsed.meta || null,
                    durationMs: Math.round(t1 - t0),
                    viaWorker: false,
                    chunked: true
                });
            }
            var end = Math.min(len, pos + chunkBytes);
            api.xorRange(u8, parsed.keyBox, parsed.audioOffset, pos, end, audio, pos);
            var done = end;
            pos = end;
            if (typeof opts.onProgress === "function") {
                try { opts.onProgress(done / len, done, len); } catch (e) { /* ignore */ }
            }
            return yieldToUI().then(step);
        }

        return step();
    }

    g.__FP3_NCM_ASYNC__ = {
        createWorkerDecryptor: createWorkerDecryptor,
        decryptNcmChunked: decryptNcmChunked,
        buildWorkerSource: buildWorkerSource
    };
})(typeof window !== "undefined" ? window : globalThis);
