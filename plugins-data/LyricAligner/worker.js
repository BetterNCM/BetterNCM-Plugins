/* LyricAligner — standalone BetterNCM plugin.
 * Single-side word-by-word lyric aligner powered by on-device Neri ONNX WASM,
 * frontend phoneme prediction, and AMLL/QQ/Kugou sources via window.rnpLyricAlignerBridge.
 */
(() => {
	'use strict';

	const __modules = {
		"./neri/audio.js": (require, module, exports) => {
'use strict';

const { SR, resampleTo16kMono } = require('./mel');

// Only consume buffers owned by this decode operation. A view can share its
// backing store with unrelated bytes, so isolate a partial range first.
const audioBuffer = (data, consume = false) => {
	const buffer = data.buffer || data;
	const offset = data.byteOffset || 0;
	if (consume && !offset && data.byteLength === buffer.byteLength) return buffer;
	return buffer.slice(offset, offset + data.byteLength);
};

const decodeUcBuffer = (data, consume = false) => {
	if (!data) return null;
	const bytes = new Uint8Array(audioBuffer(data, consume));
	for (let i = 0; i < bytes.length; i++) bytes[i] ^= 0xa3;
	return bytes.buffer;
};

// Decoded channels belong to this job. Reuse the first plane for the mix.
const mixChannels = (planes, sampleRate) => {
	const mono = planes[0];
	if (planes.length > 1) {
		for (let c = 1; c < planes.length; c++) {
			const channel = planes[c];
			for (let i = 0; i < mono.length; i++) mono[i] += channel[i];
		}
		const scale = 1 / planes.length;
		for (let i = 0; i < mono.length; i++) mono[i] *= scale;
	}
	return sampleRate === SR ? mono : resampleTo16kMono(mono, sampleRate, 1);
};

module.exports = { audioBuffer, decodeUcBuffer, mixChannels };

		},
		"./neri/ctc-align.js": (require, module, exports) => {
'use strict';

// Clean-room MIT CTC Viterbi forced aligner for 50 fps [T, 128] outputs
// (columns 0..126 are IPA logits with blank=0, column 127 is voicing log-odds).
const DEFAULT_NUM_CLASSES = 127;
const DEFAULT_STRIDE = 128;
const DEFAULT_FRAME_MS = 20;
const NEG_INF = -1e30;

const logSoftmaxFrames = (rawOut, frameCount, numClasses = DEFAULT_NUM_CLASSES, stride = DEFAULT_STRIDE) => {
	const T = Math.max(0, Math.floor(frameCount));
	const out = new Float32Array(T * numClasses);
	for (let t = 0; t < T; t += 1) {
		const srcBase = t * stride;
		const dstBase = t * numClasses;
		let maxVal = -Infinity;
		for (let c = 0; c < numClasses; c += 1) {
			const v = rawOut[srcBase + c];
			if (v > maxVal) maxVal = v;
		}
		let sumExp = 0;
		for (let c = 0; c < numClasses; c += 1) {
			sumExp += Math.exp(rawOut[srcBase + c] - maxVal);
		}
		const logZ = maxVal + Math.log(sumExp > 0 ? sumExp : 1);
		for (let c = 0; c < numClasses; c += 1) {
			out[dstBase + c] = rawOut[srcBase + c] - logZ;
		}
	}
	return out;
};

const ctcForceAlign = (
	rawOut,
	units,
	{
		lineStartMs = 0,
		frameCount,
		frameMs = DEFAULT_FRAME_MS,
		numClasses = DEFAULT_NUM_CLASSES,
		stride = DEFAULT_STRIDE,
		hasVoicingCol = true,
	} = {},
) => {
	if (!rawOut || !Array.isArray(units) || units.length === 0) return [];
	const maxFrames = Math.floor(rawOut.length / stride);
	const T = Math.min(maxFrames, frameCount > 0 ? Math.floor(frameCount) : maxFrames);
	if (T <= 0) return [];

	const activeUnits = units.filter((u) => u && Array.isArray(u.phones) && u.phones.length > 0);
	if (activeUnits.length === 0) return [];

	// Build CTC state sequence: [blank, p0, blank, p1, blank, ...]
	const states = [0];
	const stateUnit = [-1];
	for (let u = 0; u < activeUnits.length; u += 1) {
		const phones = activeUnits[u].phones;
		for (let p = 0; p < phones.length; p += 1) {
			const id = phones[p];
			if (id <= 0 || id >= numClasses) continue;
			states.push(id);
			stateUnit.push(u);
			states.push(0);
			stateUnit.push(-1);
		}
	}
	const S = states.length;
	if (S <= 1) return [];

	// If audio is shorter than minimum required CTC frames, return empty
	let minRequired = 0;
	for (let s = 1; s < S; s += 2) {
		minRequired += 1;
		if (s + 2 < S && states[s] === states[s + 2]) minRequired += 1;
	}
	if (T < minRequired) return [];

	const logProbs = logSoftmaxFrames(rawOut, T, numClasses, stride);
	const backptr = new Uint8Array(T * S);
	let prevDp = new Float32Array(S);
	let currDp = new Float32Array(S);
	prevDp.fill(NEG_INF);
	prevDp[0] = logProbs[states[0]];
	if (S > 1) prevDp[1] = logProbs[states[1]];

	for (let t = 1; t < T; t += 1) {
		const lpBase = t * numClasses;
		const bpBase = t * S;
		currDp.fill(NEG_INF);

		for (let s = 0; s < S; s += 1) {
			let best = prevDp[s];
			let choice = 0; // stay
			if (s > 0 && prevDp[s - 1] > best) {
				best = prevDp[s - 1];
				choice = 1; // from s-1
			}
			if (s > 1 && states[s] !== 0 && states[s] !== states[s - 2] && prevDp[s - 2] > best) {
				best = prevDp[s - 2];
				choice = 2; // skip blank
			}
			if (best > NEG_INF * 0.5) {
				currDp[s] = best + logProbs[lpBase + states[s]];
				backptr[bpBase + s] = choice;
			}
		}

		const swap = prevDp;
		prevDp = currDp;
		currDp = swap;
	}

	let endState = S - 1;
	if (S > 1 && prevDp[S - 2] > prevDp[S - 1]) {
		endState = S - 2;
	}
	if (prevDp[endState] <= NEG_INF * 0.5) return [];

	const path = new Int32Array(T);
	let cur = endState;
	for (let t = T - 1; t >= 0; t -= 1) {
		path[t] = cur;
		if (t > 0) {
			cur -= backptr[t * S + cur];
		}
	}

	// Collect first/last frame per active unit
	const unitStart = new Int32Array(activeUnits.length).fill(-1);
	const unitEnd = new Int32Array(activeUnits.length).fill(-1);
	for (let t = 0; t < T; t += 1) {
		const u = stateUnit[path[t]];
		if (u >= 0) {
			if (unitStart[u] < 0) unitStart[u] = t;
			unitEnd[u] = t;
		}
	}

	// Voicing-guided trim for final unit trailing silence
	if (hasVoicingCol && stride > numClasses) {
		const lastIdx = activeUnits.length - 1;
		if (unitStart[lastIdx] >= 0) {
			let f1 = unitEnd[lastIdx];
			while (f1 > unitStart[lastIdx] && rawOut[f1 * stride + numClasses] < 0) {
				f1 -= 1;
			}
			unitEnd[lastIdx] = f1;
		}
	}

	const maxMs = lineStartMs + T * frameMs;
	const spans = [];
	let prevEndMs = lineStartMs;
	for (let u = 0; u < activeUnits.length; u += 1) {
		if (unitStart[u] < 0) continue;
		const f0 = unitStart[u];
		const f1 = Math.max(f0, unitEnd[u]);
		let sMs = Math.round(lineStartMs + f0 * frameMs);
		let eMs = Math.round(lineStartMs + (f1 + 1) * frameMs);
		if (sMs < prevEndMs) sMs = prevEndMs;
		if (eMs < sMs + frameMs) eMs = Math.min(maxMs, sMs + frameMs);
		if (eMs <= sMs) eMs = sMs + 1;
		prevEndMs = eMs;
		spans.push({
			start_char: activeUnits[u].start_char,
			end_char: activeUnits[u].end_char,
			start_ms: sMs,
			end_ms: eMs,
		});
	}

	// Gentle bridging: extend each non-final unit's end toward next start only when gap is small (<= 160ms)
	for (let i = 0; i < spans.length - 1; i += 1) {
		const gap = spans[i + 1].start_ms - spans[i].end_ms;
		if (gap > 0 && gap <= 160) {
			spans[i].end_ms = spans[i + 1].start_ms;
		}
	}

	return spans;
};

module.exports = {
	DEFAULT_NUM_CLASSES,
	DEFAULT_STRIDE,
	DEFAULT_FRAME_MS,
	logSoftmaxFrames,
	ctcForceAlign,
};

		},
		"./neri/engine.js": (require, module, exports) => {
'use strict';

// Clean-room MIT in-process Neri ONNX lyric alignment engine.
const {
	SR,
	MELS,
	WIN_FRAMES,
	OUT_FRAMES,
	FRAME_MS,
	resampleTo16kMono,
	computeLogMelWindow,
} = require('./mel');
const { audioBuffer, decodeUcBuffer, mixChannels } = require('./audio');
const { parsePronBin } = require('./pron');
const { ctcForceAlign } = require('./ctc-align');

const WIN_SAMPLES = 20 * SR; // 320,000 samples (20s)
const HOP_SAMPLES = 16 * SR; // 256,000 samples (16s), 2s edge crop on overlap
const CROP_FRAMES = 100; // 2s @ 50 fps

const normalizeRms = (pcm16k, targetRms = 0.1, maxGain = 20) => {
	const n = pcm16k ? pcm16k.length : 0;
	if (!n) return pcm16k;
	let sumSq = 0;
	for (let i = 0; i < n; i += 1) {
		const v = pcm16k[i];
		sumSq += v * v;
	}
	const rms = Math.sqrt(sumSq / n);
	if (rms <= 1e-5) return pcm16k;
	const gain = Math.min(maxGain, targetRms / (rms + 1e-6));
	if (Math.abs(gain - 1) < 0.02) return pcm16k;
	const out = new Float32Array(n);
	for (let i = 0; i < n; i += 1) out[i] = pcm16k[i] * gain;
	return out;
};

const createNeriEngine = ({ runMel = null, pronBuffer = null } = {}) => {
	let backend = null;
	let melRunner = typeof runMel === 'function' ? runMel : null;
	let pronDict = pronBuffer ? parsePronBin(pronBuffer) : null;

	const configure = ({ worker = null, runMel: nextRunner, pronBuffer: nextPron, pronDict: nextDict } = {}) => {
		if (backend && backend !== worker) backend.dispose();
		backend = worker;
		if (nextRunner !== undefined) {
			melRunner = typeof nextRunner === 'function' ? nextRunner : null;
		}
		if (nextDict !== undefined) {
			pronDict = nextDict || null;
		} else if (nextPron !== undefined) {
			pronDict = nextPron ? parsePronBin(nextPron) : null;
		}
	};

	const isReady = () => backend ? backend.isReady() : Boolean(melRunner && pronDict);

	const runWindow = async (pcm16k, offsetSamples) => {
		const mel = computeLogMelWindow(pcm16k, offsetSamples, WIN_FRAMES);
		const raw = await melRunner(mel, [1, MELS, WIN_FRAMES]);
		if (raw instanceof Float32Array) return raw;
		if (ArrayBuffer.isView(raw)) return new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4));
		return Float32Array.from(raw);
	};

	const alignLinePcm = async ({ pcm, sampleRate = 48000, channels = 1, lineStartMs = 0, lineLengthMs = 0, text = '', lang = 'zh' }) => {
		if (!isReady() || !text) return null;
		const pcm16k = normalizeRms(resampleTo16kMono(pcm, sampleRate, channels));
		if (!pcm16k.length) return null;
		const units = pronDict.textToUnits(text, lang);
		if (!units.length) return null;

		const rawOut = await runWindow(pcm16k, 0);
		const estFrames = Math.ceil((lineLengthMs > 0 ? lineLengthMs : (pcm16k.length / SR) * 1000) / FRAME_MS);
		const frameCount = Math.max(1, Math.min(OUT_FRAMES, estFrames));
		const spans = ctcForceAlign(rawOut, units, { lineStartMs, frameCount, frameMs: FRAME_MS });
		return spans.length ? spans : null;
	};

	const alignFullAudio = async ({ signal, onProgress, planes, pcm, pcm16k: preResampled, sampleRate = SR, channels = 1, lines = [], lang = 'zh' }) => {
		if (!isReady() || !Array.isArray(lines) || !lines.length) return new Map();
		if (signal?.aborted) return new Map();
		onProgress?.({ stage: 'prepare' });
		const rawPcm16k = planes ? mixChannels(planes, sampleRate) : (preResampled && typeof preResampled.length === 'number')
			? preResampled
			: resampleTo16kMono(pcm, sampleRate, channels);
		if (!rawPcm16k.length) return new Map();
		const pcm16k = normalizeRms(rawPcm16k);

		const totalFrames = Math.max(1, Math.ceil((pcm16k.length / SR) * 50));
		const stitched = new Float32Array(totalFrames * 128);

		const total = 1 + Math.ceil(Math.max(0, pcm16k.length - WIN_SAMPLES) / HOP_SAMPLES);
		const reportWindow = completed => onProgress?.({ stage: 'inference', completed, total });
		reportWindow(0);
		if (pcm16k.length <= WIN_SAMPLES) {
			if (typeof setTimeout === 'function') await new Promise(resolve => setTimeout(resolve, 0));
			if (signal?.aborted) return new Map();
			const wOut = await runWindow(pcm16k, 0);
			stitched.set(wOut.subarray(0, Math.min(wOut.length, stitched.length)));
			reportWindow(1);
		} else {
			let startSample = 0;
			let windowIdx = 0;
			while (startSample < pcm16k.length) {
				if (typeof setTimeout === 'function') await new Promise(resolve => setTimeout(resolve, 0));
				if (signal?.aborted) return new Map();
				const wOut = await runWindow(pcm16k, startSample);
				const baseFrame = Math.floor(startSample / (SR / 50));
				const skipStart = windowIdx === 0 ? 0 : CROP_FRAMES;
				const isLast = startSample + WIN_SAMPLES >= pcm16k.length;
				const keepEnd = isLast ? OUT_FRAMES : OUT_FRAMES - CROP_FRAMES;
				for (let f = skipStart; f < keepEnd; f += 1) {
					const dstF = baseFrame + f;
					if (dstF >= totalFrames) break;
					stitched.set(wOut.subarray(f * 128, (f + 1) * 128), dstF * 128);
				}
				reportWindow(windowIdx + 1);
				if (isLast) break;
				startSample += HOP_SAMPLES;
				windowIdx += 1;
			}
		}

		onProgress?.({ stage: 'align', total: lines.length });
		const results = new Map();
		for (let i = 0; i < lines.length; i += 1) {
			const line = lines[i];
			const text = String(line?.originalLyric ?? line?.text ?? '').trim();
			if (!text) continue;
			const startMs = Math.max(0, Number(line?.time ?? line?.start ?? 0));
			const durMs = Math.max(20, Number(line?.duration ?? line?.length ?? 4000));
			const f0 = Math.max(0, Math.floor(startMs / FRAME_MS));
			const f1 = Math.min(totalFrames, Math.ceil((startMs + durMs) / FRAME_MS));
			if (f1 <= f0) continue;
			const units = pronDict.textToUnits(text, lang);
			if (!units.length) continue;
			const slice = stitched.subarray(f0 * 128, f1 * 128);
			const spans = ctcForceAlign(slice, units, {
				lineStartMs: startMs,
				frameCount: f1 - f0,
				frameMs: FRAME_MS,
			});
			if (spans.length) results.set(i, spans);
		}
		return results;
	};

	return {
		configure,
		isReady,
		// Exercise the same FFT, mel filters and ONNX session as real audio.
		async warmup() {
			const output = await runWindow(new Float32Array(WIN_SAMPLES), 0);
			if (output.length !== OUT_FRAMES * 128) throw new Error('模型预热输出尺寸异常');
		},
		decodeCache: async (bytes, signal) => {
			if (!backend) return decodeUcBuffer(bytes);
			const buffer = audioBuffer(bytes, true);
			return backend.call('decodeCache', { buffer, signal }, [buffer]);
		},
		alignLinePcm: args => backend ? backend.call('alignLinePcm', args) : alignLinePcm(args),
		alignFullAudio: args => {
			if (!backend) return alignFullAudio(args);
			// Only the internal decoder hands over ownership. Callers supplying
			// pcm16k or streaming samples may still need them after cancellation.
			const transfer = args.planes ? [...new Set(args.planes.map(p => p.buffer))] : [];
			return backend.call('alignFullAudio', args, transfer);
		},
	};
};

const defaultNeriEngine = createNeriEngine();

module.exports = {
	createNeriEngine,
	defaultNeriEngine,
};

		},
		"./neri/mel.js": (require, module, exports) => {
'use strict';

// Clean-room MIT implementation of 16 kHz mono resampling and 80-band HTK Log-Mel
// spectrogram matching: SR=16000, HOP=160, N_FFT=512, WIN_LEN=400, MELS=80, fmin=30, fmax=7800.
const SR = 16000;
const HOP = 160;
const N_FFT = 512;
const N_BINS = (N_FFT >> 1) + 1; // 257
const MELS = 80;
const WIN_LEN = 400;
const WIN_PAD = (N_FFT - WIN_LEN) >> 1; // 56
const STFT_PAD = (N_FFT - HOP) >> 1; // 176
const WIN_FRAMES = 2000;
const OUT_FRAMES = 1000;
const FRAME_MS = 20;

let cachedHann = null;
let cachedMelBank = null;
let cachedBitRev = null;
let cachedTwCos = null;
let cachedTwSin = null;

const ensureFftTables = () => {
	if (cachedBitRev) return;
	cachedBitRev = new Uint16Array(N_FFT);
	const bits = 9; // log2(512)
	for (let i = 0; i < N_FFT; i += 1) {
		let r = 0;
		for (let b = 0; b < bits; b += 1) {
			r = (r << 1) | ((i >> b) & 1);
		}
		cachedBitRev[i] = r;
	}
	cachedTwCos = new Float32Array(N_FFT >> 1);
	cachedTwSin = new Float32Array(N_FFT >> 1);
	for (let k = 0; k < (N_FFT >> 1); k += 1) {
		const angle = (-2 * Math.PI * k) / N_FFT;
		cachedTwCos[k] = Math.cos(angle);
		cachedTwSin[k] = Math.sin(angle);
	}
};

const fft512InPlace = (re, im) => {
	ensureFftTables();
	for (let i = 0; i < N_FFT; i += 1) {
		const j = cachedBitRev[i];
		if (j > i) {
			const tr = re[i];
			re[i] = re[j];
			re[j] = tr;
			const ti = im[i];
			im[i] = im[j];
			im[j] = ti;
		}
	}
	for (let size = 2; size <= N_FFT; size <<= 1) {
		const half = size >> 1;
		const step = N_FFT / size;
		for (let i = 0; i < N_FFT; i += size) {
			for (let j = 0; j < half; j += 1) {
				const tw = j * step;
				const wr = cachedTwCos[tw];
				const wi = cachedTwSin[tw];
				const u = i + j;
				const v = u + half;
				const xr = re[v] * wr - im[v] * wi;
				const xi = re[v] * wi + im[v] * wr;
				re[v] = re[u] - xr;
				im[v] = im[u] - xi;
				re[u] += xr;
				im[u] += xi;
			}
		}
	}
};

const ensureHannWindow = () => {
	if (cachedHann) return cachedHann;
	// Periodic Hann window matching torch.hann_window(400)
	cachedHann = new Float32Array(WIN_LEN);
	for (let n = 0; n < WIN_LEN; n += 1) {
		cachedHann[n] = 0.5 * (1 - Math.cos((2 * Math.PI * n) / WIN_LEN));
	}
	return cachedHann;
};

const hzToMel = (f) => 2595 * Math.log10(1 + f / 700);

const ensureMelBank = () => {
	if (cachedMelBank) return cachedMelBank;
	const mMin = hzToMel(30);
	const mMax = hzToMel(7800);
	const edges = new Float64Array(MELS + 2);
	for (let i = 0; i < MELS + 2; i += 1) {
		edges[i] = mMin + ((mMax - mMin) * i) / (MELS + 1);
	}
	const freqs = new Float64Array(N_BINS);
	for (let k = 0; k < N_BINS; k += 1) {
		freqs[k] = hzToMel(((SR / 2) * k) / (N_BINS - 1));
	}
	// Sparse representation for fast matrix multiply
	const bank = new Array(MELS);
	for (let m = 0; m < MELS; m += 1) {
		const left = edges[m];
		const center = edges[m + 1];
		const right = edges[m + 2];
		const upDen = center - left;
		const downDen = right - center;
		const idxs = [];
		const wts = [];
		for (let k = 0; k < N_BINS; k += 1) {
			const fm = freqs[k];
			const up = (fm - left) / upDen;
			const down = (right - fm) / downDen;
			const w = Math.min(up, down);
			if (w > 0) {
				idxs.push(k);
				wts.push(w);
			}
		}
		bank[m] = {
			idxs: Uint16Array.from(idxs),
			wts: Float32Array.from(wts),
		};
	}
	cachedMelBank = bank;
	return bank;
};

const resampleTo16kMono = (pcm, sampleRate, channels = 1) => {
	if (!pcm) return new Float32Array(0);
	const sr = Number(sampleRate) > 0 ? Number(sampleRate) : SR;
	const ch = Math.max(1, Math.floor(Number(channels) || 1));
	let src;
	if (pcm instanceof Int16Array) {
		src = pcm;
	} else if (pcm instanceof Float32Array) {
		src = pcm;
	} else if (pcm instanceof ArrayBuffer) {
		src = new Int16Array(pcm);
	} else if (ArrayBuffer.isView(pcm)) {
		src = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.byteLength / 2));
	} else {
		return new Float32Array(0);
	}
	const isI16 = src instanceof Int16Array;
	const scale = isI16 ? 1 / 32768 : 1;
	const nFrames = Math.floor(src.length / ch);
	if (nFrames <= 0) return new Float32Array(0);

	const mono = new Float32Array(nFrames);
	if (ch === 1) {
		for (let i = 0; i < nFrames; i += 1) mono[i] = src[i] * scale;
	} else {
		const inv = scale / ch;
		for (let i = 0; i < nFrames; i += 1) {
			let sum = 0;
			const base = i * ch;
			for (let c = 0; c < ch; c += 1) sum += src[base + c];
			mono[i] = sum * inv;
		}
	}

	if (Math.abs(sr - SR) < 1) return mono;
	const outLen = Math.max(0, Math.round((nFrames * SR) / sr));
	if (outLen === 0) return new Float32Array(0);
	const out = new Float32Array(outLen);
	const ratio = sr / SR;
	const last = nFrames - 1;
	for (let i = 0; i < outLen; i += 1) {
		const pos = i * ratio;
		const i0 = Math.floor(pos);
		const i1 = i0 < last ? i0 + 1 : last;
		const frac = pos - i0;
		out[i] = mono[i0] + (mono[i1] - mono[i0]) * frac;
	}
	return out;
};

const computeLogMelWindow = (pcm16k, offsetSamples = 0, numFrames = WIN_FRAMES) => {
	const frames = Math.max(1, Math.floor(numFrames));
	const out = new Float32Array(MELS * frames);
	const hann = ensureHannWindow();
	const melBank = ensureMelBank();
	const re = new Float32Array(N_FFT);
	const im = new Float32Array(N_FFT);
	const power = new Float32Array(N_BINS);
	const srcLen = pcm16k ? pcm16k.length : 0;

	// Matches: x_pad = pad(x, (176, 336)); torch.stft(x_pad, 512, 160, 400, hann(400), center=False)
	for (let t = 0; t < frames; t += 1) {
		re.fill(0);
		im.fill(0);
		const baseInPadded = t * HOP;
		for (let n = 0; n < WIN_LEN; n += 1) {
			const srcIdx = offsetSamples + baseInPadded + WIN_PAD + n - STFT_PAD;
			if (srcIdx >= 0 && srcIdx < srcLen) {
				re[WIN_PAD + n] = pcm16k[srcIdx] * hann[n];
			}
		}
		fft512InPlace(re, im);
		for (let k = 0; k < N_BINS; k += 1) {
			power[k] = re[k] * re[k] + im[k] * im[k];
		}
		for (let m = 0; m < MELS; m += 1) {
			const band = melBank[m];
			const idxs = band.idxs;
			const wts = band.wts;
			let acc = 0;
			for (let j = 0; j < idxs.length; j += 1) {
				acc += power[idxs[j]] * wts[j];
			}
			const clamped = acc > 1e-6 ? acc : 1e-6;
			out[m * frames + t] = (Math.log(clamped) + 4) * 0.25;
		}
	}
	return out;
};

module.exports = {
	SR,
	HOP,
	N_FFT,
	MELS,
	WIN_LEN,
	WIN_FRAMES,
	OUT_FRAMES,
	FRAME_MS,
	resampleTo16kMono,
	computeLogMelWindow,
};

		},
		"./neri/pron.js": (require, module, exports) => {
'use strict';

// Clean-room MIT binary reader for NPR1 pronunciation tables (nla-pron-v3.bin).
const DIGIT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const SMALL_KANA = new Set(['ァ', 'ィ', 'ゥ', 'ェ', 'ォ', 'ャ', 'ュ', 'ョ', 'ヮ', 'ヵ', 'ヶ']);
const HAN_CHAR_RE = /[\u3400-\u9fff]/;
const LATIN_WORD_RE = /[A-Za-z0-9][A-Za-z0-9'’]*/g;
const KANA_CHAR_RE = /[\u3040-\u30ffー]/;
const HA_WORD_NEXT = new Set('じずなるしやらねれげくぐがか');
const HE_WORD_NEXT = new Set('やんこ');

const toKatakanaChar = (ch) => {
	const code = ch.charCodeAt(0);
	return (code >= 0x3041 && code <= 0x3096) ? String.fromCharCode(code + 0x60) : ch;
};

const toBytes = (input) => {
	if (input instanceof Uint8Array) return input;
	if (input instanceof ArrayBuffer) return new Uint8Array(input);
	if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
	if (input && typeof input.byteLength === 'number') {
		if (input.buffer && typeof input.byteOffset === 'number') {
			return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
		}
		return new Uint8Array(input);
	}
	throw new TypeError('parsePronBin expects an ArrayBuffer or Uint8Array');
};

const readAscii = (bytes, start, len) => {
	let s = '';
	for (let i = 0; i < len; i += 1) s += String.fromCharCode(bytes[start + i]);
	return s;
};

const readUtf16Le = (bytes, start, codeUnits) => {
	let s = '';
	for (let i = 0; i < codeUnits; i += 1) {
		const p = start + i * 2;
		s += String.fromCharCode(bytes[p] | (bytes[p + 1] << 8));
	}
	return s;
};

const decodeLow8Kana = (bytes, start, len) => {
	let s = '';
	for (let i = 0; i < len; i += 1) {
		const b = bytes[start + i];
		s += b === 0 ? '^' : String.fromCharCode(0x3000 | b);
	}
	return s;
};

const splitMoras = (katakana) => katakana.match(/.[ァィゥェォャュョヮー]*/g) || [];

const parsePronBin = (buffer) => {
	const bytes = toBytes(buffer);
	if (bytes.length < 8) {
		throw new Error('NPR1 buffer too small');
	}
	const magic = readAscii(bytes, 0, 4);
	if (magic !== 'NPR1') {
		throw new Error(`Invalid pronunciation table magic: ${magic}`);
	}

	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let pos = 4;

	const readU32 = () => {
		if (pos + 4 > bytes.length) {
			throw new Error('NPR1 buffer truncated (u32)');
		}
		const v = view.getUint32(pos, true);
		pos += 4;
		return v;
	};
	const readBlob = () => {
		const len = readU32();
		if (len > bytes.length - pos) {
			throw new Error('NPR1 buffer truncated (blob)');
		}
		const start = pos;
		pos += len;
		return { start, len };
	};
	const checkCount = (name, value, max) => {
		if (value > max) {
			throw new Error(`NPR1 invalid ${name} count: ${value}`);
		}
		return value;
	};

	// --- Chinese section ---
	const numSyl = checkCount('syllable', readU32(), 100000);
	const sylBlob = readBlob();
	const sylTable = new Array(numSyl);
	let sp = sylBlob.start;
	const sylEnd = sylBlob.start + sylBlob.len;
	for (let i = 0; i < numSyl; i += 1) {
		if (sp >= sylEnd) throw new Error('NPR1 syllable table truncated');
		const slen = bytes[sp++];
		if (sp + slen > sylEnd) throw new Error('NPR1 syllable entry truncated');
		const ids = new Uint8Array(slen);
		for (let j = 0; j < slen; j += 1) ids[j] = bytes[sp++];
		sylTable[i] = ids;
	}
	const hanCount = 0xA000 - 0x3400;
	if (pos + hanCount * 2 > bytes.length) {
		throw new Error('NPR1 han table truncated');
	}
	const hanTable = new Uint16Array(hanCount);
	for (let i = 0; i < hanCount; i += 1) {
		hanTable[i] = view.getUint16(pos + i * 2, true);
	}
	pos += hanCount * 2;

	// --- English section ---
	const numEnWords = checkCount('English word', readU32(), 500000);
	const enWordLens = readBlob();
	const enWordsBlob = readBlob();
	const enPhoneLens = readBlob();
	const enPhonesBlob = readBlob();
	if (enWordLens.len < numEnWords || enPhoneLens.len < numEnWords) {
		throw new Error('NPR1 English length table truncated');
	}

	const enWordOffs = new Uint32Array(numEnWords);
	const enPhoneOffs = new Uint32Array(numEnWords);
	let wOff = enWordsBlob.start;
	let pOff = enPhonesBlob.start;
	const wEnd = enWordsBlob.start + enWordsBlob.len;
	const pEnd = enPhonesBlob.start + enPhonesBlob.len;
	for (let i = 0; i < numEnWords; i += 1) {
		enWordOffs[i] = wOff;
		enPhoneOffs[i] = pOff;
		wOff += bytes[enWordLens.start + i];
		pOff += bytes[enPhoneLens.start + i];
		if (wOff > wEnd || pOff > pEnd) {
			throw new Error('NPR1 English table out of bounds');
		}
	}

	const numSpell = checkCount('spell rule', readU32(), 100000);
	const spellBlob = readBlob();
	const spellRules = new Array(numSpell);
	let rp = spellBlob.start;
	const spellEnd = spellBlob.start + spellBlob.len;
	for (let i = 0; i < numSpell; i += 1) {
		if (rp >= spellEnd) throw new Error('NPR1 spell rule table truncated');
		const klen = bytes[rp++];
		if (rp + klen >= spellEnd) throw new Error('NPR1 spell rule key truncated');
		const key = readAscii(bytes, rp, klen);
		rp += klen;
		const vlen = bytes[rp++];
		if (rp + vlen > spellEnd) throw new Error('NPR1 spell rule value truncated');
		const val = Array.from(bytes.subarray(rp, rp + vlen));
		rp += vlen;
		spellRules[i] = [key, val];
	}

	// --- Japanese Kana section (U+30A0..U+30FF) ---
	const kanaBlob = readBlob();
	const kanaTable = new Array(96);
	let kp = kanaBlob.start;
	const kanaEnd = kanaBlob.start + kanaBlob.len;
	for (let i = 0; i < 96; i += 1) {
		if (kp >= kanaEnd) throw new Error('NPR1 kana table truncated');
		const klen = bytes[kp++];
		if (kp + klen > kanaEnd) throw new Error('NPR1 kana entry truncated');
		kanaTable[i] = Array.from(bytes.subarray(kp, kp + klen));
		kp += klen;
	}
	const vowelsBlob = readBlob();
	const vowelSet = new Set(bytes.subarray(vowelsBlob.start, vowelsBlob.start + vowelsBlob.len));
	const jSibBlob = readBlob();
	const jPhone = jSibBlob.len > 0 ? bytes[jSibBlob.start] : -1;
	const sibSet = new Set(bytes.subarray(jSibBlob.start + 1, jSibBlob.start + jSibBlob.len));

	// --- Japanese Kanji reading table (optional trailing section) ---
	const jaKanjiMap = new Map();
	if (pos + 4 <= bytes.length) {
		const numJa = checkCount('Japanese kanji', readU32(), 500000);
		if (numJa > 0 && pos + 4 <= bytes.length) {
			const jaLenBlob = readBlob();
			const jaKeyBlob = readBlob();
			const jaFollowBlob = readBlob();
			const jaReadLenBlob = readBlob();
			const jaReadBlob = readBlob();
			const jaWeightBlob = readBlob();
			if (jaLenBlob.len < numJa || jaReadLenBlob.len < numJa || jaWeightBlob.len < numJa) {
				throw new Error('NPR1 Japanese length/weight table truncated');
			}

			let kPos = jaKeyBlob.start;
			let fPos = jaFollowBlob.start;
			let rPos = jaReadBlob.start;
			const kEnd = jaKeyBlob.start + jaKeyBlob.len;
			const fEnd = jaFollowBlob.start + jaFollowBlob.len;
			const rEnd = jaReadBlob.start + jaReadBlob.len;
			for (let i = 0; i < numJa; i += 1) {
				const lb = bytes[jaLenBlob.start + i];
				const kLen = lb >> 4;
				const fLen = lb & 0x0f;
				const rLen = bytes[jaReadLenBlob.start + i];
				if (kPos + kLen * 2 > kEnd || fPos + fLen > fEnd || rPos + rLen > rEnd) {
					throw new Error('NPR1 Japanese entry out of bounds');
				}
				const kanji = readUtf16Le(bytes, kPos, kLen);
				kPos += kLen * 2;
				const follow = decodeLow8Kana(bytes, fPos, fLen);
				fPos += fLen;
				const reading = decodeLow8Kana(bytes, rPos, rLen);
				rPos += rLen;
				const weight = bytes[jaWeightBlob.start + i];
				let list = jaKanjiMap.get(kanji);
				if (!list) {
					list = [];
					jaKanjiMap.set(kanji, list);
				}
				list.push({ follow, reading, weight });
			}
		}
	}

	const lookupZh = (ch) => {
		if (!ch) return [];
		const code = ch.charCodeAt(0);
		if (code < 0x3400 || code >= 0xA000) return [];
		const sylIdx = hanTable[code - 0x3400];
		if (!sylIdx || sylIdx >= sylTable.length) return [];
		return Array.from(sylTable[sylIdx]);
	};

	const findEnWord = (word) => {
		let lo = 0;
		let hi = numEnWords - 1;
		while (lo <= hi) {
			const mid = (lo + hi) >> 1;
			const start = enWordOffs[mid];
			const len = bytes[enWordLens.start + mid];
			let cmp = 0;
			const minLen = Math.min(len, word.length);
			for (let i = 0; i < minLen; i += 1) {
				const diff = bytes[start + i] - word.charCodeAt(i);
				if (diff !== 0) {
					cmp = diff;
					break;
				}
			}
			if (cmp === 0) cmp = len - word.length;
			if (cmp === 0) {
				const ps = enPhoneOffs[mid];
				const pl = bytes[enPhoneLens.start + mid];
				return Array.from(bytes.subarray(ps, ps + pl));
			}
			if (cmp < 0) lo = mid + 1;
			else hi = mid - 1;
		}
		return null;
	};

	const lookupEn = (rawWord) => {
		const w = String(rawWord ?? '').toLowerCase().replace(/’/g, "'");
		if (!w) return [];
		if (/^\d+$/.test(w)) {
			const out = [];
			for (let i = 0; i < w.length; i += 1) {
				const d = findEnWord(DIGIT_WORDS[Number(w[i])]);
				if (d) out.push(...d);
			}
			return out;
		}
		const trimmed = w.replace(/^'+|'+$/g, '');
		const candidates = [w, trimmed];
		if (w.endsWith("in'") || w.endsWith('in')) candidates.push(trimmed + 'g');
		candidates.push(w.replace(/'/g, ''));
		for (const q of candidates) {
			if (!q) continue;
			const hit = findEnWord(q);
			if (hit) return hit;
		}
		// Fallback spelling rules
		let rest = w.replace(/'/g, '');
		const out = [];
		while (rest.length > 0) {
			let matched = false;
			for (let i = 0; i < spellRules.length; i += 1) {
				const [k, v] = spellRules[i];
				if (k && rest.startsWith(k)) {
					out.push(...v);
					rest = rest.slice(k.length);
					matched = true;
					break;
				}
			}
			if (!matched) rest = rest.slice(1);
		}
		return out;
	};

	const kanaToIds = (katakana) => {
		const out = [];
		for (let i = 0; i < katakana.length; i += 1) {
			const ch = katakana[i];
			const code = ch.charCodeAt(0);
			if (code < 0x30A0 || code > 0x30FF) continue;
			let v = kanaTable[code - 0x30A0];
			if (!v || !v.length) continue;
			if (SMALL_KANA.has(ch) && out.length > 0) {
				if (vowelSet.has(out[out.length - 1])) out.pop();
				if (v[0] === jPhone && out.length > 0 && sibSet.has(out[out.length - 1])) {
					v = v.slice(1);
				}
			}
			for (let j = 0; j < v.length; j += 1) out.push(v[j]);
		}
		return out;
	};

	const lookupJaKanjiRun = (kanjiRun, followingHira) => {
		const readings = new Array(kanjiRun.length).fill('');
		let i = 0;
		while (i < kanjiRun.length) {
			let bestLen = 0;
			let bestReading = '';
			const maxL = Math.min(kanjiRun.length - i, 6);
			for (let len = maxL; len >= 1; len -= 1) {
				const piece = kanjiRun.slice(i, i + len);
				const entries = jaKanjiMap.get(piece);
				if (!entries) continue;
				const isEnd = (i + len === kanjiRun.length);
				let bestScore = -1;
				let pick = '';
				for (const e of entries) {
					const followMatch = !e.follow || (e.follow === '^' ? isEnd : (isEnd && followingHira.startsWith(e.follow)));
					if (followMatch && e.weight > bestScore) {
						bestScore = e.weight;
						pick = e.reading;
					}
				}
				if (pick) {
					bestLen = len;
					bestReading = pick;
					break;
				}
			}
			if (bestLen > 0) {
				const moras = splitMoras(bestReading);
				for (let k = 0; k < bestLen; k += 1) {
					const a = Math.floor((moras.length * k) / bestLen);
					const b = Math.floor((moras.length * (k + 1)) / bestLen);
					readings[i + k] = moras.slice(a, b).join('');
				}
				i += bestLen;
			} else {
				i += 1;
			}
		}
		return readings;
	};

	const textToUnits = (rawText, lang = 'zh') => {
		const text = String(rawText ?? '');
		if (!text) return [];
		const isJa = lang === 'ja';
		const units = [];

		// Pre-index Latin words so each word maps cleanly to a single unit
		const latinSpans = [];
		LATIN_WORD_RE.lastIndex = 0;
		let lm;
		while ((lm = LATIN_WORD_RE.exec(text)) !== null) {
			latinSpans.push({ start: lm.index, end: lm.index + lm[0].length, text: lm[0] });
		}
		let latinPtr = 0;

		let i = 0;
		while (i < text.length) {
			if (latinPtr < latinSpans.length && i === latinSpans[latinPtr].start) {
				const sp = latinSpans[latinPtr++];
				units.push({
					start_char: sp.start,
					end_char: sp.end,
					text: sp.text,
					phones: lookupEn(sp.text),
				});
				i = sp.end;
				continue;
			}

			const ch = text[i];
			if (HAN_CHAR_RE.test(ch)) {
				if (isJa && jaKanjiMap.size > 0) {
					let runEnd = i + 1;
					while (runEnd < text.length && HAN_CHAR_RE.test(text[runEnd])) runEnd += 1;
					let hiraEnd = runEnd;
					while (hiraEnd < text.length && text.charCodeAt(hiraEnd) >= 0x3041 && text.charCodeAt(hiraEnd) <= 0x3096) hiraEnd += 1;
					const kanjiRun = text.slice(i, runEnd);
					const followHira = text.slice(runEnd, hiraEnd);
					const readings = lookupJaKanjiRun(kanjiRun, followHira);
					for (let k = 0; k < kanjiRun.length; k += 1) {
						const phones = readings[k] ? kanaToIds(readings[k]) : lookupZh(kanjiRun[k]);
						units.push({
							start_char: i + k,
							end_char: i + k + 1,
							text: kanjiRun[k],
							phones,
						});
					}
					i = runEnd;
					continue;
				}
				units.push({
					start_char: i,
					end_char: i + 1,
					text: ch,
					phones: lookupZh(ch),
				});
				i += 1;
				continue;
			}

			if (KANA_CHAR_RE.test(ch)) {
				let kEnd = i + 1;
				while (kEnd < text.length && (SMALL_KANA.has(text[kEnd]) || text[kEnd] === 'ー')) {
					kEnd += 1;
				}
				let kata = '';
				for (let p = i; p < kEnd; p += 1) {
					const c = text[p];
					const prev = p > 0 ? text[p - 1] : ' ';
					const next = p + 1 < text.length ? text[p + 1] : ' ';
					if (c === 'は' && (HAN_CHAR_RE.test(prev) || !HA_WORD_NEXT.has(next))) {
						kata += 'ワ';
					} else if (c === 'へ' && prev !== ' ' && !HE_WORD_NEXT.has(next)) {
						kata += 'エ';
					} else {
						kata += toKatakanaChar(c);
					}
				}
				units.push({
					start_char: i,
					end_char: kEnd,
					text: text.slice(i, kEnd),
					phones: kanaToIds(kata),
				});
				i = kEnd;
				continue;
			}

			i += 1;
		}
		return units;
	};

	return {
		lookupZh,
		lookupEn,
		lookupKana: (str) => kanaToIds(Array.from(String(str ?? ''), toKatakanaChar).join('')),
		textToUnits,
		stats: {
			zhSyllables: numSyl,
			enWords: numEnWords,
			spellRules: numSpell,
			jaKanjiKeys: jaKanjiMap.size,
		},
	};
};

module.exports = {
	parsePronBin,
};

		},
		"./neri/runner.js": (require, module, exports) => {
'use strict';

const createRunner = async (ort, modelBytes) => {
	const session = await ort.InferenceSession.create(modelBytes, { executionProviders: ['wasm'] });
	const input = session.inputNames?.[0] || 'mel';
	const output = session.outputNames?.[0] || 'output';
	return async (mel, dims) => {
		const tensor = new ort.Tensor('float32', mel, dims);
		const outputs = await session.run({ [input]: tensor });
		const data = outputs?.[output]?.data;
		if (!data) throw new Error('ONNX 推理未返回输出数据');
		return data;
	};
};

module.exports = { createRunner };

		},
		"./neri/worker.js": (require, module, exports) => {
'use strict';

const { defaultNeriEngine: engine } = require('./engine');
const { decodeUcBuffer } = require('./audio');
const { createRunner } = require('./runner');

const active = new Map();
self.onmessage = async ({ data: { id, method, args } }) => {
	if (method === 'cancel') {
		active.get(id)?.abort();
		return;
	}
	const controller = new AbortController();
	active.set(id, controller);
	try {
		let result;
		const onProgress = progress => self.postMessage({ id, progress });
		if (method === 'init') {
			const { modelBytes, pronBytes } = args;
			let { wasmPaths } = args;
			if (typeof self.ort === 'undefined' && typeof importScripts === 'function') {
				importScripts('./vendor/ort.min.js');
			}
			const ort = self.ort;
			if (!ort?.InferenceSession) {
				throw new Error('缺少内置 onnxruntime-web 运行时');
			}
			if (!wasmPaths && typeof self.location?.href === 'string' && /^https?:/i.test(self.location.href)) {
				const simdUrl = new URL('./vendor/ort-wasm-simd.wasm', self.location.href).href;
				wasmPaths = { 'ort-wasm-simd.wasm': simdUrl, 'ort-wasm.wasm': simdUrl };
			}
			Object.assign(ort.env.wasm, { numThreads: 1, simd: true, wasmPaths });
			engine.configure({ runMel: await createRunner(ort, modelBytes), pronBuffer: pronBytes });
			onProgress({ stage: 'warmup' });
			const start = Date.now();
			await engine.warmup();
			result = { warmupMs: Date.now() - start };
		} else if (method === 'decodeCache') {
			result = decodeUcBuffer(args.buffer, true);
			self.postMessage({ id, result, transfer: [result] }, [result]);
			return;
		} else {
			result = await engine[method]({ ...args, signal: controller.signal, onProgress });
		}
		self.postMessage({ id, result });
	} catch (err) {
		self.postMessage({ id, error: String(err?.message || err) });
	} finally {
		active.delete(id);
	}
};

		}
	};

	const __cache = Object.create(null);

	const __resolve = (fromId, rel) => {
		const parts = fromId.split('/');
		parts.pop();
		for (const seg of rel.split('/')) {
			if (!seg || seg === '.') continue;
			if (seg === '..') {
				if (parts.length > 1) parts.pop();
			} else {
				parts.push(seg);
			}
		}
		let resolved = parts.join('/');
		if (!resolved.startsWith('./')) resolved = './' + resolved;
		if (!Object.prototype.hasOwnProperty.call(__modules, resolved) && !resolved.endsWith('.js')) {
			resolved += '.js';
		}
		return resolved;
	};

	const __require = (id) => {
		if (Object.prototype.hasOwnProperty.call(__cache, id)) {
			return __cache[id].exports;
		}
		const factory = __modules[id];
		if (!factory) {
			throw new Error(`[LyricAligner] Module not found: ${id}`);
		}
		const mod = { exports: {} };
		__cache[id] = mod;
		factory((spec) => __require(__resolve(id, spec)), mod, mod.exports);
		return mod.exports;
	};

	__require("./neri/worker.js");
})();
