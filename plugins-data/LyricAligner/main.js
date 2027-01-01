/* LyricAligner — standalone BetterNCM plugin.
 * Single-side word-by-word lyric aligner powered by on-device Neri ONNX WASM,
 * frontend phoneme prediction, and AMLL/QQ/Kugou sources via window.rnpLyricAlignerBridge.
 */
(() => {
	'use strict';

	const __modules = {
		"./aligner.js": (require, module, exports) => {
'use strict';

const {
	AUDIO_EXT_PATTERN,
	MIN_LINE_LENGTH_MS,
	MAX_LINE_LENGTH_MS,
	EMIT_EVERY_N_LINES,
	EMIT_INTERVAL_MS,
	LA_EVENTS,
	runtimeState,
	isEnabled,
	getStore,
	getUnencryptedLocalPath,
	songYrcCache,
	setSongYrcCache,
	showStatus,
	onlineEnabled,
	predictEnabled,
	amllEnabled,
	crossPlatformEnabled,
	autoBestLyricsEnabled,
	enSyllablesEnabled,
	localOnnxEnabled,
	cacheAlignEnabled,
	getPriorityOrder,
	emitLyricAlignerEvent,
} = require('./config');
const {
	extractAlignableText,
	isMetadataLyricLine,
	isRapLine,
	detectSongLanguage,
	orderLineIndicesForAlignment,
	buildHubertFaYrc,
} = require('./lyric-utils');
const {
	tokenizeLineForPrediction,
	estimateSongTempo,
	estimateLocalTempos,
	capPredictedLineLength,
	predictLineAlignment,
	calibrateLineWithAudioEnvelope,
	normalizeLyricKey,
	projectChorusTemplate,
} = require('./phoneme-predict');
const {
	timingKey,
	saveTimings,
	loadTimings,
	loadLegacyTimings,
	loadCurrentVersionTimingsByTime,
} = require('./cache');
const { fetchAmllTtmlLyrics } = require('./sources/amll');
const { getTrackMetaForFallback } = require('./sources/external-common');
const { fetchKugouKrcLyrics } = require('./sources/kugou');
const { fetchQqQrcLyrics } = require('./sources/qq');
const { resolveBestWordLyric } = require('./sources/best-match');
const { watchPlayback } = require('./playback-watcher');
const { defaultNeriEngine } = require('./neri/engine');
const { decodeUcBuffer, audioBuffer } = require('./neri/audio');
const { decodeAudioChannels, setAnalysisProgress } = require('./neri/browser-loader');

const skippedWordLyricSongs = new Set();

const readLocalBinaryFile = async (filePath, { signal, fs } = {}) => {
	if (!filePath || signal?.aborted) return null;
	const fsApi = fs || (typeof betterncm !== 'undefined' ? betterncm?.fs : null);
	if (fsApi && typeof fsApi.readFileBinary === 'function') {
		try {
			const data = await fsApi.readFileBinary(filePath);
			if (data && !signal?.aborted) return data;
		} catch (_) {}
	}
	if (fsApi && typeof fsApi.mountFile === 'function' && typeof fetch === 'function') {
		try {
			const url = await fsApi.mountFile(filePath);
			if (url && !signal?.aborted) {
				const resp = await fetch(url, signal ? { signal } : undefined);
				if (resp?.ok) return await resp.arrayBuffer();
			}
		} catch (_) {}
	}
	if (fsApi && typeof fsApi.readFile === 'function') {
		try {
			const data = await fsApi.readFile(filePath);
			if (data && !signal?.aborted) {
				if (typeof data.arrayBuffer === 'function') return await data.arrayBuffer();
				if (data instanceof ArrayBuffer || (typeof data.byteLength === 'number' && typeof data.slice === 'function' && !data.buffer)) {
					return data;
				}
				if (data.buffer && typeof data.buffer.slice === 'function') {
					return audioBuffer(data, true);
				}
			}
		} catch (_) {}
	}
	if (typeof fetch === 'function' && !signal?.aborted) {
		try {
			const fileUrl = 'file:///' + String(filePath).replace(/\\/g, '/').replace(/^\/+/, '');
			const resp = await fetch(fileUrl, signal ? { signal } : undefined);
			if (resp?.ok) return await resp.arrayBuffer();
		} catch (_) {}
	}
	return null;
};

let cachedWebpackRequire = null;
const getNcmWebpackCacheDir = () => {
	try {
		if (!cachedWebpackRequire && typeof window !== 'undefined' && Array.isArray(window.webpackJsonp)) {
			const probeId = '__la_storage_probe__';
			window.webpackJsonp.push([
				[probeId],
				{ [probeId](_m, _e, req) { cachedWebpackRequire = req; } },
				[[probeId]],
			]);
		}
		const cache = cachedWebpackRequire?.c;
		if (!cache || typeof cache !== 'object') return '';
		for (const mod of Object.values(cache)) {
			const ex = mod?.exports;
			if (!ex || typeof ex !== 'object') continue;
			if (typeof ex._cacheDir === 'string' && ex._cacheDir.trim()) return ex._cacheDir.trim();
			for (const val of Object.values(ex)) {
				if (val && typeof val === 'object') {
					const dir = typeof val.cacheDir === 'string' ? val.cacheDir : (typeof val._cacheDir === 'string' ? val._cacheDir : '');
					if (dir && dir.trim()) return dir.trim();
				}
			}
		}
	} catch (_) {}
	return '';
};

const getNcmCacheDirs = async () => {
	const dirs = [];
	try {
		const custom = typeof localStorage !== 'undefined' ? localStorage.getItem('hfa_ncm_cache_dir') : '';
		if (custom && String(custom).trim()) dirs.push(String(custom).trim().replace(/[\\/]+$/, ''));
	} catch (_) {}
	try {
		const webpackCache = getNcmWebpackCacheDir().replace(/[\\/]+$/, '');
		if (webpackCache) {
			dirs.push(webpackCache);
			if (!/[\\/]Cache[\\/]Cache$/i.test(webpackCache)) dirs.push(webpackCache + '\\Cache');
		}
	} catch (_) {}
	try {
		const ncmSettingCache = String(getStore()?.getState?.()?.setting?.storageCachePath || '').trim().replace(/[\\/]+$/, '');
		if (ncmSettingCache) {
			dirs.push(ncmSettingCache);
			if (!/[\\/]Cache[\\/]Cache$/i.test(ncmSettingCache)) dirs.push(ncmSettingCache + '\\Cache');
		}
	} catch (_) {}
	try {
		if (typeof betterncm !== 'undefined' && typeof betterncm?.ncm?.getCachePath === 'function') {
			const p = String((await betterncm.ncm.getCachePath()) || '').trim().replace(/[\\/]+$/, '');
			if (p) {
				dirs.push(p);
				if (!/[\\/]Cache[\\/]Cache$/i.test(p)) dirs.push(p + '\\Cache');
			}
		}
	} catch (_) {}
	try {
		const localAppData = (typeof process !== 'undefined' && process?.env?.LOCALAPPDATA)
			|| (typeof globalThis !== 'undefined' && globalThis?.process?.env?.LOCALAPPDATA);
		if (localAppData) {
			dirs.push(String(localAppData).replace(/[\\/]+$/, '') + '\\Netease\\CloudMusic\\Cache\\Cache');
		}
	} catch (_) {}
	try {
		if (typeof betterncm !== 'undefined' && typeof betterncm?.app?.getDataPath === 'function') {
			const dataPath = String((await betterncm.app.getDataPath()) || '').trim();
			const m = dataPath.match(/^([A-Za-z]:[\\/]Users[\\/][^\\/]+)/i);
			if (m) {
				dirs.push(m[1] + '\\AppData\\Local\\Netease\\CloudMusic\\Cache\\Cache');
			}
		}
	} catch (_) {}
	return Array.from(new Set(dirs));
};

const parseNcmIdxComplete = (text) => {
	if (!text) return null;
	try {
		const parsed = JSON.parse(String(text));
		if (!parsed || typeof parsed !== 'object') return null;
		if (parsed.t === true) return true;
		const size = Number(parsed.size);
		if (size > 0 && Array.isArray(parsed.zone)) {
			const target = `0 ${size - 1}`;
			if (parsed.zone.some((z) => String(z ?? '').trim() === target)) return true;
		}
		return false;
	} catch (_) {
		return null;
	}
};

// Index filenames only. Completion is volatile and must be read on each poll.
const directoryIndexes = new WeakMap();
const INDEX_TTL = 30000;
const DISCOVERY_TTL = 3000;

const indexCacheDirectory = async (fsApi, dir) => {
	const entries = await fsApi.readDir(dir);
	const songs = new Map();
	const sidecars = new Map();
	const root = dir.replace(/[\\/]+$/, '') + '\\';
	if (!Array.isArray(entries)) return songs;
	for (let i = 0; i < entries.length; i++) {
		if (i && i % 2048 === 0 && typeof setTimeout === 'function') {
			await new Promise(resolve => setTimeout(resolve, 0));
		}
		const raw = String(entries[i] || '');
		const start = Math.max(raw.lastIndexOf('/'), raw.lastIndexOf('\\')) + 1;
		const base = raw.slice(start);
		const dash = base.indexOf('-');
		if (dash < 1) continue;
		const path = start ? raw : root + raw;
		if (/\.idx$/i.test(base)) {
			sidecars.set(base.toLowerCase(), path);
			continue;
		}
		const isUc = /\.uc!?$/i.test(base);
		if (!isUc && !AUDIO_EXT_PATTERN.test(base)) continue;
		const id = base.slice(0, dash);
		if (!songs.has(id)) songs.set(id, []);
		songs.get(id).push({ path, isUc, partial: base.endsWith('!'),
			idx: isUc ? base.replace(/\.uc!?$/i, '.idx').toLowerCase() : '' });
	}
	for (const candidates of songs.values()) {
		for (const file of candidates) file.idx = sidecars.get(file.idx);
		candidates.sort((a, b) => Number(a.partial) - Number(b.partial));
	}
	return songs;
};

const lookupCacheFiles = async (fsApi, dir, id) => {
	let dirs = directoryIndexes.get(fsApi);
	if (!dirs) directoryIndexes.set(fsApi, dirs = new Map());
	const key = dir.toLowerCase();
	let entry = dirs.get(key);
	if (entry?.songs) {
		const files = entry.songs.get(id);
		const stable = files?.some(file => !file.partial && (!file.isUc || file.idx));
		if (Date.now() - entry.time >= (stable ? INDEX_TTL : DISCOVERY_TTL)) entry = null;
	}
	if (!entry) {
		if (dirs.size >= 8) dirs.delete(dirs.keys().next().value);
		entry = { pending: indexCacheDirectory(fsApi, dir) };
		dirs.set(key, entry);
	}
	try {
		if (!entry.songs) {
			entry.songs = await entry.pending;
			entry.time = Date.now();
		}
		return entry.songs.get(id) || [];
	} catch (error) {
		if (dirs.get(key) === entry) dirs.delete(key);
		throw error;
	}
};

const findNcmCacheAudioFile = async (songId, { fs } = {}) => {
	const id = String(songId ?? '').trim();
	if (!id) return null;
	const fsApi = fs || (typeof betterncm !== 'undefined' ? betterncm?.fs : null);
	if (!fsApi || typeof fsApi.readDir !== 'function') return null;
	const dirs = await getNcmCacheDirs({ fs });
	let incomplete = null;
	for (const dir of dirs) {
		try {
			const files = await lookupCacheFiles(fsApi, dir, id);
			for (const { path, isUc, partial, idx } of files) {
				let complete = !partial;
				if (idx && typeof fsApi.readFileText === 'function') {
					try {
						complete = parseNcmIdxComplete(await fsApi.readFileText(idx)) ?? complete;
					} catch (_) {}
				}
				if (complete) return { path, isUc, complete };
				if (!incomplete) incomplete = { path, isUc, complete };
			}
		} catch (_) {}
	}
	return incomplete;
};

const readOnlineCachedAudioBytes = async (songId, { signal, fs, requireComplete = false } = {}) => {
	if (signal?.aborted) return null;
	const found = await findNcmCacheAudioFile(songId, { fs });
	if (!found || (requireComplete && !found.complete) || signal?.aborted) return null;
	const rawBytes = await readLocalBinaryFile(found.path, { signal, fs });
	if (signal?.aborted) return null;
	if (!rawBytes?.byteLength) {
		// A .uc! file may have been renamed or evicted since the last scan.
		const api = fs || (typeof betterncm !== 'undefined' ? betterncm?.fs : null);
		directoryIndexes.delete(api);
		return null;
	}
	return found.isUc ? defaultNeriEngine.decodeCache(rawBytes, signal) : rawBytes;
};
const notifyExternalWordLyrics = (songId, _sourceName = '') => {
	const id = String(songId ?? '').trim();
	if (!id) return;
	skippedWordLyricSongs.add(id);
	while (skippedWordLyricSongs.size > 64) {
		const oldest = skippedWordLyricSongs.values().next().value;
		if (oldest === undefined) break;
		skippedWordLyricSongs.delete(oldest);
	}
	if (runtimeState.activeInterceptSongId === id) {
		runtimeState.activeInterceptSongId = '';
		runtimeState.activeInterceptAbort?.abort();
		runtimeState.activeInterceptAbort = null;
	}
	runtimeState.stopStream();
};

let analysisSequence = 0;
const alignLyrics = async ({ songId, lines, rawLyrics, startLineIndex = 0, signal, onUpdate, _fromIntercept = false } = {}) => {
	if (signal?.aborted) return null;
	const sequence = ++analysisSequence;
	setAnalysisProgress(null);
	if (!isEnabled()) {
		runtimeState.stopStream();
		return null;
	}
	const songIdStr = String(songId ?? '').trim();
	const emitUpdate = (payload) => {
		onUpdate?.(payload);
		if (payload) {
			emitLyricAlignerEvent(LA_EVENTS.LYRICS_UPDATED, {
				songId: songIdStr,
				source: payload.source || null,
				payload,
			});
		}
	};
	if (_fromIntercept && songIdStr && skippedWordLyricSongs.has(songIdStr)) {
		return null;
	}
	const prioOrder = getPriorityOrder();
	const alignerRank = prioOrder.indexOf('aligner');
	const officialRank = prioOrder.indexOf('official');
	const isAmllSrc = rawLyrics?.source?.name === 'AMLL TTML DB';
	const hasOffYrc = Boolean(rawLyrics?.yrc?.lyric?.trim()) && !isAmllSrc && !rawLyrics?.source?.apiIntercepted;
	const useAutoBest = autoBestLyricsEnabled();
	if (useAutoBest && !_fromIntercept) {
		if (isAmllSrc && !rawLyrics?.source?.apiIntercepted) {
			runtimeState.stopStream();
			return null;
		}
		if (!rawLyrics && Array.isArray(lines)
			&& lines.some((l) => Array.isArray(l?.dynamicLyric) && l.dynamicLyric.length > 1)) {
			runtimeState.stopStream();
			return null;
		}
		const winner = await resolveBestWordLyric({
			songId: songIdStr,
			rawLyrics,
			hasOfficialYrc: hasOffYrc,
			signal,
		});
		if (signal?.aborted) return null;
		if (winner?.sourceKey === 'official') {
			runtimeState.stopStream();
			return null;
		}
		if (winner?.sourceKey === 'amll' && winner.payload?.yrc?.lyric) {
			runtimeState.stopStream();
			notifyExternalWordLyrics(songIdStr, 'AMLL TTML DB');
			const emitPayload = {
				yrc: winner.payload.yrc,
				...(winner.payload.lrc?.lyric ? { lrc: winner.payload.lrc } : {}),
				tlyric: winner.payload.tlyric?.lyric ? winner.payload.tlyric : { version: 1, lyric: '' },
				romalrc: winner.payload.romalrc?.lyric ? winner.payload.romalrc : { version: 1, lyric: '' },
				...(winner.payload.amllRaw ? { amllRaw: winner.payload.amllRaw } : {}),
				source: winner.payload.source || { name: 'AMLL TTML DB' },
			};
			showStatus('自动选择最佳歌词：AMLL TTML DB');
			emitUpdate(emitPayload);
			return emitPayload;
		}
		if ((winner?.sourceKey === 'kugou' || winner?.sourceKey === 'qq') && winner.payload?.yrc?.lyric) {
			runtimeState.stopStream();
			const srcName = winner.payload.source?.name || winner.sourceKey;
			if (songIdStr) notifyExternalWordLyrics(songIdStr, srcName);
			const emitPayload = {
				yrc: winner.payload.yrc,
				...(winner.payload.lrc?.lyric ? { lrc: winner.payload.lrc } : {}),
				tlyric: winner.payload.tlyric?.lyric ? winner.payload.tlyric : { version: 1, lyric: '' },
				romalrc: winner.payload.romalrc?.lyric ? winner.payload.romalrc : { version: 1, lyric: '' },
				source: winner.payload.source,
			};
			showStatus(`自动选择最佳歌词：${srcName}`);
			emitUpdate(emitPayload);
			return emitPayload;
		}
	} else {
		if (rawLyrics && !rawLyrics?.source?.apiIntercepted) {
			if ((hasOffYrc && officialRank >= 0 && officialRank < alignerRank)
				&& !prioOrder.slice(0, officialRank).some((k) => (
					(k === 'amll' && amllEnabled())
					|| ((k === 'kugou' || k === 'qq') && crossPlatformEnabled())
				))) {
				runtimeState.stopStream();
				return null;
			}
			if (isAmllSrc && prioOrder.indexOf('amll') >= 0 && prioOrder.indexOf('amll') < alignerRank) {
				runtimeState.stopStream();
				return null;
			}
		}
		const officialOverriddenByHigher = hasOffYrc && officialRank > 0
			&& prioOrder.slice(0, officialRank).some((k) => (
				(k === 'amll' && amllEnabled())
				|| ((k === 'kugou' || k === 'qq') && crossPlatformEnabled())
			));
		if (!officialOverriddenByHigher && alignerRank > 0 && Array.isArray(lines)
			&& lines.some((l) => Array.isArray(l?.dynamicLyric) && l.dynamicLyric.length > 1)) {
			runtimeState.stopStream();
			return null;
		}
	}
	if (!useAutoBest && !_fromIntercept && alignerRank > 0) {
		const preSources = prioOrder.slice(0, alignerRank);
		for (const src of preSources) {
			if (signal?.aborted) return null;
			if (src === 'official') {
				if (hasOffYrc) {
					runtimeState.stopStream();
					return null;
				}
			} else if (src === 'amll') {
				if (isAmllSrc) {
					runtimeState.stopStream();
					return null;
				}
				if (amllEnabled() && /^[1-9]\d*$/.test(songIdStr)) {
					const amllPayload = await fetchAmllTtmlLyrics(songIdStr, { signal });
					if (signal?.aborted) return null;
					if (amllPayload?.yrc?.lyric) {
						runtimeState.stopStream();
						notifyExternalWordLyrics(songIdStr, 'AMLL TTML DB');
						const emitPayload = {
							yrc: amllPayload.yrc,
							...(amllPayload.lrc?.lyric ? { lrc: amllPayload.lrc } : {}),
							tlyric: amllPayload.tlyric?.lyric ? amllPayload.tlyric : { version: 1, lyric: '' },
							romalrc: amllPayload.romalrc?.lyric ? amllPayload.romalrc : { version: 1, lyric: '' },
							...(amllPayload.amllRaw ? { amllRaw: amllPayload.amllRaw } : {}),
							source: amllPayload.source || { name: 'AMLL TTML DB' },
						};
						showStatus('已命中 AMLL TTML 逐字歌词');
						emitUpdate(emitPayload);
						return emitPayload;
					}
				}
			} else if ((src === 'kugou' || src === 'qq') && crossPlatformEnabled()) {
				const trackMeta = getTrackMetaForFallback(songIdStr, rawLyrics);
				if (trackMeta?.title) {
					const extPayload = src === 'kugou'
						? await fetchKugouKrcLyrics(trackMeta, { signal })
						: await fetchQqQrcLyrics(trackMeta, { signal });
					if (signal?.aborted) return null;
					if (extPayload?.yrc?.lyric) {
						runtimeState.stopStream();
						if (songIdStr) notifyExternalWordLyrics(songIdStr, extPayload.source?.name || src);
						const emitPayload = {
							yrc: extPayload.yrc,
							...(extPayload.lrc?.lyric ? { lrc: extPayload.lrc } : {}),
							tlyric: extPayload.tlyric?.lyric ? extPayload.tlyric : { version: 1, lyric: '' },
							romalrc: extPayload.romalrc?.lyric ? extPayload.romalrc : { version: 1, lyric: '' },
							source: extPayload.source,
						};
						showStatus(`已命中 ${extPayload.source?.name || src} 逐字歌词`);
						emitUpdate(emitPayload);
						return emitPayload;
					}
				}
			}
		}
	}
	if (songIdStr) skippedWordLyricSongs.delete(songIdStr);
	if (!_fromIntercept && songId != null) {
		runtimeState.lastBridgeSongId = String(songId);
	}
	const prevAudioPath = getUnencryptedLocalPath();
	const prevPlaying = getStore()?.getState?.()?.playing;
	const willStayOnline = !prevAudioPath && prevPlaying
		&& /^[1-9]\d*$/.test(String(songId)) && onlineEnabled() && isEnabled();
	runtimeState.stopStream(willStayOnline);
	showStatus('等待可用音源');
	if (!isEnabled()) {
		console.debug('[LyricAligner] Alignment skipped: disabled');
		return null;
	}
	const audioPath = getUnencryptedLocalPath();
	const playing = getStore()?.getState?.()?.playing;
	const playingIds = [
		playing?.resourceTrackId,
		playing?.onlineResourceId,
		playing?.curPlaying?.track?.id,
		playing?.curPlaying?.id,
		playing?.originFromTrack?.lrcid,
		playing?.originFromTrack?.track?.tid,
		playing?.curTrack?.id,
	].map((v) => String(v ?? '').trim()).filter(Boolean);
	const playingIdMatches = playingIds.length === 0 || playingIds.includes(String(songId ?? '').trim());
	const online = !audioPath && playing && playingIdMatches
		&& /^[1-9]\d*$/.test(String(songId)) && onlineEnabled();
	if (!online && !AUDIO_EXT_PATTERN.test(audioPath)) return null;
	if (!Array.isArray(lines) || lines.length === 0) return null;

	const fingerprint = lines.map((l) => `${l?.time ?? 0}:${l?.originalLyric ?? ''}`).join('|');
	const enSylTag = enSyllablesEnabled() ? ':ensyl' : ':enword';
	const cacheKey = `${audioPath}::${fingerprint}${enSylTag}`;
	if (!online && songYrcCache.has(cacheKey)) {
		const cachedYrc = songYrcCache.get(cacheKey);
		songYrcCache.delete(cacheKey);
		songYrcCache.set(cacheKey, cachedYrc);
		const payload = { yrc: { lyric: cachedYrc }, source: { name: 'LyricAligner(模型)', externalAligner: true } };
		emitUpdate(payload);
		return payload;
	}

	const songLang = detectSongLanguage(lines);
	const order = orderLineIndicesForAlignment(lines.length, startLineIndex);
	const alignedByIndex = new Map();
	const reusedByIndex = new Map();
	const legacyByIndex = new Map();
	const predictedByIndex = new Map();
	const displayedByIndex = new Map();
	const deferredIndices = new Set();
	const legacyKeys = [];
	let getCurrentPlayMs = () => null;
	let newlyAlignedCount = 0;
	let lastEmitAt = 0;
	let lastEmittedYrc = '';

	const track = playing?.curPlaying?.track ?? playing?.curTrack;
	const trackMeta = track ?? playing?.curPlaying?.mainSong ?? playing?.curPlaying?.program;
	const localMeta = playing?.curPlaying?.localTrack;
	const songName = String(trackMeta?.name || localMeta?.title || localMeta?.name || '').trim();
	const artistArr = trackMeta?.artists ?? trackMeta?.ar ?? localMeta?.artists;
	const artist = Array.isArray(artistArr)
		? artistArr.map((a) => String(a?.name ?? a ?? '').trim()).filter(Boolean).join(' / ')
		: String(trackMeta?.artistName || localMeta?.artist || '').trim();
	const trackDurationMs = Math.round(Number(track?.duration || track?.dt || playing?.resourceDuration || 0));
	const jobs = [];
	for (const idx of order) {
		const line = lines[idx];
		const text = !line?.isInterlude && extractAlignableText(line?.originalLyric);
		if (!text) continue;
		const start = Math.max(0, Math.round(Number(line.time) || 0));
		if (isMetadataLyricLine(text, { idx, timeMs: start, songName, artist })) continue;
		const next = lines[idx + 1];
		const isLastLine = !(Number(line.duration) > 0) && !next;
		let raw;
		if (Number(line.duration) > 0) {
			raw = Number(line.duration);
		} else if (next) {
			raw = Number(next.time) - start;
		} else if (trackDurationMs > start + 1000) {
			raw = Math.min(15000, Math.max(MIN_LINE_LENGTH_MS, trackDurationMs - start - 500));
		} else {
			raw = Math.min(12000, Math.max(4000, text.length * 450));
		}
		if (!Number.isFinite(raw) || raw < MIN_LINE_LENGTH_MS) continue;
		const romanLyric = typeof line?.romanLyric === 'string' ? line.romanLyric.trim() : '';
		jobs.push({ idx, start, length: Math.min(MAX_LINE_LENGTH_MS, Math.round(raw)), text, lang: songLang, isLastLine, romanLyric });
	}
	const jobsByIndex = new Map(jobs.map((j) => [j.idx, j]));
	const songMsPerWeight = estimateSongTempo(jobs, songLang);
	const localTempos = estimateLocalTempos(jobs, songLang);

	const applyChorusTemplate = (srcJob, srcAligned) => {
		const normKey = normalizeLyricKey(srcJob.text);
		if (normKey.length < 2) return 0;
		let reused = 0;
		for (const other of jobs) {
			if (other.idx === srcJob.idx || alignedByIndex.has(other.idx)) continue;
			if (normalizeLyricKey(other.text) !== normKey) continue;
			const projected = projectChorusTemplate(srcJob, srcAligned, other);
			if (projected) {
				reusedByIndex.set(other.idx, projected);
				reused += 1;
			}
		}
		return reused;
	};

	const emitProgress = (force = false) => {
		if (signal?.aborted) return;
		const playMs = getCurrentPlayMs();
		for (const job of jobs) {
			const best = alignedByIndex.get(job.idx)
				?? reusedByIndex.get(job.idx)
				?? legacyByIndex.get(job.idx)
				?? predictedByIndex.get(job.idx);
			if (!best) continue;
			const existing = displayedByIndex.get(job.idx);
			if (existing === best) {
				deferredIndices.delete(job.idx);
				continue;
			}
			const isCurrentlySung = existing !== undefined && playMs !== null
				&& playMs >= job.start - 150 && playMs <= job.start + job.length + 150;
			if (isCurrentlySung) {
				deferredIndices.add(job.idx);
				continue;
			}
			displayedByIndex.set(job.idx, best);
			deferredIndices.delete(job.idx);
		}
		if (displayedByIndex.size === 0) return;
		const now = Date.now();
		if (
			!force
			&& displayedByIndex.size > 1
			&& newlyAlignedCount < EMIT_EVERY_N_LINES
			&& (now - lastEmitAt) < EMIT_INTERVAL_MS
		) {
			return;
		}
		const yrc = buildHubertFaYrc(lines, displayedByIndex);
		if (!yrc || yrc === lastEmittedYrc) return;
		lastEmittedYrc = yrc;
		lastEmitAt = now;
		newlyAlignedCount = 0;
		const hasReal = alignedByIndex.size > 0 || reusedByIndex.size > 0;
		const hasPredicted = jobs.some((j) =>
			!alignedByIndex.has(j.idx)
			&& !reusedByIndex.has(j.idx)
			&& !legacyByIndex.has(j.idx)
			&& predictedByIndex.has(j.idx));
		const source = hasReal
			? { name: hasPredicted ? 'LyricAligner(模型) / LyricAligner(音素)' : 'LyricAligner(模型)', externalAligner: true }
			: legacyByIndex.size > 0
				? { name: 'LyricAligner(模型 · 旧版缓存)', externalAligner: true, legacyCache: true }
				: { name: 'LyricAligner(音素)', externalAligner: true, predicted: true };
		emitUpdate({ yrc: { lyric: yrc }, source });
	};

	const flushDeferred = (playMs) => {
		if (!deferredIndices.size) return;
		let ready = false;
		for (const idx of deferredIndices) {
			const job = jobsByIndex.get(idx);
			if (!job || playMs < job.start - 150 || playMs > job.start + job.length + 150) {
				ready = true;
				break;
			}
		}
		if (ready) emitProgress(true);
	};
	if (!jobs.length) return null;
	const key = timingKey(songId, fingerprint + JSON.stringify(jobs.map(j => j.length)) + enSylTag);
	const predictMissingLines = () => {
		if (alignedByIndex.size < jobs.length && predictEnabled()) {
			for (const job of jobs) {
				if (!alignedByIndex.has(job.idx) && !reusedByIndex.has(job.idx) && !legacyByIndex.has(job.idx)) {
					const predictLen = job.isLastLine
						? Math.min(job.length, Math.max(4000, Math.round(job.text.length * 450)))
						: job.length;
					const predicted = predictLineAlignment(job.text, job.start, predictLen, {
						lang: songLang,
						romanLyric: job.romanLyric,
						msPerWeight: localTempos.get(job.idx) ?? songMsPerWeight,
					});
					if (predicted.length) predictedByIndex.set(job.idx, predicted);
				}
			}
		}
	};
	if (online) {
		const cache = loadTimings(key);
		for (const job of jobs) {
			const row = cache.get(job.idx);
			if (Array.isArray(row) && row.length) {
				alignedByIndex.set(job.idx, row);
				applyChorusTemplate(job, row);
			}
		}
		if (alignedByIndex.size < jobs.length) {
			const legacy = loadLegacyTimings(songId, key, jobsByIndex);
			for (const [idx, row] of legacy.map) {
				if (!alignedByIndex.has(idx)) legacyByIndex.set(idx, row);
			}
			legacyKeys.push(...legacy.keys);
		}
		predictMissingLines();
		emitProgress(true);
		if (alignedByIndex.size === jobs.length) {
			showStatus('已从缓存载入 ' + jobs.length + ' 行');
			return null;
		}
	}

	const analyzeAudio = async rawBytes => {
		const start = Date.now();
		const title = songName || String(audioPath || '').split(/[\\/]/).pop() || songIdStr;
		const clear = () => {
			if (sequence === analysisSequence) setAnalysisProgress(null);
		};
		const onProgress = progress => {
			if (sequence !== analysisSequence || signal?.aborted) return;
			setAnalysisProgress({ ...progress, title, elapsedMs: Date.now() - start });
		};
		signal?.addEventListener?.('abort', clear, { once: true });
		try {
			onProgress({ stage: 'decode' });
			const decoded = await decodeAudioChannels(rawBytes, true);
			if (signal?.aborted) return new Map();
			const results = await defaultNeriEngine.alignFullAudio({
				signal, onProgress, ...decoded, lang: songLang,
				lines: jobs.map(job => ({ time: job.start, duration: job.length, originalLyric: job.text })),
			});
			onProgress({ stage: 'done', completed: results.size, total: jobs.length });
			return results;
		} catch (err) {
			onProgress({ stage: 'error', message: String(err?.message || err) });
			throw err;
		} finally {
			signal?.removeEventListener?.('abort', clear);
		}
	};

	const isLocalOnnxReady = () => localOnnxEnabled() && defaultNeriEngine.isReady();

	if (online) {
		const tryOnlinePreCacheAlign = async (requireComplete = true) => {
			if (!cacheAlignEnabled() || !isLocalOnnxReady() || signal?.aborted) return null;
			try {
				const rawBytes = await readOnlineCachedAudioBytes(songId, { signal, requireComplete });
				if (signal?.aborted || !rawBytes) return null;
				showStatus('正在读取预缓存音频整首对齐…');
				const results = await analyzeAudio(rawBytes);
				if (signal?.aborted) return null;
				let alignedFromCache = 0;
				for (let jIdx = 0; jIdx < jobs.length; jIdx += 1) {
					const spans = results.get(jIdx);
					if (!Array.isArray(spans) || !spans.length) continue;
					const job = jobs[jIdx];
					alignedByIndex.set(job.idx, spans);
					applyChorusTemplate(job, spans);
					newlyAlignedCount += 1;
					alignedFromCache += 1;
				}
				if (alignedFromCache > 0) {
					const lineTexts = {};
					for (const [lIdx, lJob] of jobsByIndex.entries()) {
						if (alignedByIndex.has(lIdx)) lineTexts[lIdx] = lJob.text;
					}
					saveTimings(key, alignedByIndex, legacyKeys, {
						songId: String(songId || ''),
						songName,
						artist,
						mode: 'online',
						lang: songLang,
						totalLines: jobs.length,
						lineTexts,
					});
					const finalYrc = buildHubertFaYrc(lines, alignedByIndex);
					if (finalYrc) {
						setSongYrcCache(cacheKey, finalYrc);
						const payload = { yrc: { lyric: finalYrc }, source: { name: 'LyricAligner(端侧)', externalAligner: true } };
						return { payload, finalYrc };
					}
				}
			} catch (err) {
				console.debug('[LyricAligner] Online pre-cache full-audio align failed, falling back to stream:', err);
			}
			return null;
		};

		const immediatePreCache = await tryOnlinePreCacheAlign(true);
		if (immediatePreCache) {
			if (immediatePreCache.finalYrc !== lastEmittedYrc) {
				emitUpdate(immediatePreCache.payload);
			}
			showStatus('端侧预缓存对齐完成 ' + alignedByIndex.size + ' / ' + jobs.length + ' 行');
			return immediatePreCache.payload;
		}

		// Background pre-cache poller: align full song once NCM finishes downloading the .uc/.idx pre-cache
		const scheduleFn = (typeof window !== 'undefined' && typeof window.setTimeout === 'function')
			? window.setTimeout.bind(window)
			: (typeof setTimeout === 'function' ? setTimeout : null);
		const clearFn = (typeof window !== 'undefined' && typeof window.clearTimeout === 'function')
			? window.clearTimeout.bind(window)
			: (typeof clearTimeout === 'function' ? clearTimeout : null);
		if (scheduleFn && cacheAlignEnabled()) {
			let pollTimer = null;
			let pollAttempts = 0;
			let pollStopped = false;
			const stopPoller = () => {
				pollStopped = true;
				if (pollTimer !== null && clearFn) {
					clearFn(pollTimer);
					pollTimer = null;
				}
			};
			if (signal && typeof signal.addEventListener === 'function') {
				signal.addEventListener('abort', stopPoller, { once: true });
			}
			const tickPoll = async () => {
				pollTimer = null;
				if (pollStopped || signal?.aborted || !cacheAlignEnabled() || alignedByIndex.size === jobs.length) {
					stopPoller();
					return;
				}
				pollAttempts += 1;
				const done = await tryOnlinePreCacheAlign(true);
				if (pollStopped || signal?.aborted) {
					stopPoller();
					return;
				}
				if (done) {
					stopPoller();
					emitProgress(true);
					showStatus('端侧预缓存对齐完成 ' + alignedByIndex.size + ' / ' + jobs.length + ' 行');
					runtimeState.stopStream();
					return;
				}
				if (pollAttempts < 20) {
					pollTimer = scheduleFn(tickPoll, 1500);
				} else {
					stopPoller();
				}
			};
			pollTimer = scheduleFn(tickPoll, 1500);
		}
		jobs.sort((a, b) => a.start - b.start);
		const watcher = watchPlayback({
			songId,
			jobs,
			signal,
			aligned: alignedByIndex,
			onAdvance: flushDeferred,
			submit: async ({ idx, isLastLine: _isLastLine, romanLyric: _romanLyric, ...body }, samples, current) => {
				const tryEnvelopeCalibrate = () => {
					if (!current() || signal?.aborted) return;
					if (alignedByIndex.has(idx) || reusedByIndex.has(idx) || legacyByIndex.has(idx)) return;
					const baseSpans = predictedByIndex.get(idx);
					if (!baseSpans || !samples) return;
					const calibrated = calibrateLineWithAudioEnvelope(samples, body.start, body.length, baseSpans);
					if (calibrated && calibrated.length) {
						predictedByIndex.set(idx, calibrated);
						const srcJob = jobsByIndex.get(idx);
						const srcNormKey = srcJob ? normalizeLyricKey(srcJob.text) : '';
						if (srcNormKey.length >= 2) {
							for (const other of jobs) {
								if (other.idx === idx || alignedByIndex.has(other.idx) || reusedByIndex.has(other.idx) || legacyByIndex.has(other.idx)) continue;
								if (normalizeLyricKey(other.text) !== srcNormKey) continue;
								const projected = projectChorusTemplate(srcJob, calibrated, other);
								if (projected && projected.length) predictedByIndex.set(other.idx, projected);
							}
						}
						emitProgress(false);
					}
				};
				if (!isLocalOnnxReady()) {
					tryEnvelopeCalibrate();
					return;
				}
				let result = null;
				try {
					result = await defaultNeriEngine.alignLinePcm({
						pcm: samples,
						sampleRate: 48000,
						channels: 1,
						lineStartMs: body.start,
						lineLengthMs: body.length,
						text: body.text,
						lang: songLang,
					});
				} catch (_) {
					tryEnvelopeCalibrate();
					return;
				}
				if (!current() || signal?.aborted || !Array.isArray(result) || !result.length) {
					tryEnvelopeCalibrate();
					return;
				}
				const compact = result.map(({ start_char, end_char, start_ms, end_ms }) =>
					({ start_char, end_char, start_ms, end_ms }));
				alignedByIndex.set(idx, compact);
				const job = jobsByIndex.get(idx);
				const reusedCount = job ? applyChorusTemplate(job, compact) : 0;
				const lineTexts = {};
				for (const [lIdx, lJob] of jobsByIndex.entries()) {
					if (alignedByIndex.has(lIdx)) lineTexts[lIdx] = lJob.text;
				}
				saveTimings(key, alignedByIndex, legacyKeys, {
					songId: String(songId || ''),
					songName,
					artist,
					mode: 'online',
					lang: songLang,
					totalLines: jobs.length,
					lineTexts,
				});
				legacyKeys.length = 0;
				showStatus('端侧在线对齐完成 ' + alignedByIndex.size + ' / ' + jobs.length + ' 行');
				newlyAlignedCount += 1;
				emitProgress(reusedCount > 0 || alignedByIndex.size === jobs.length);
				if (alignedByIndex.size === jobs.length) runtimeState.stopStream();
			},
		});
		if (watcher?.getCurrentPlayMs) getCurrentPlayMs = watcher.getCurrentPlayMs;
		return null;
	}

	if (audioPath) {
		const localBaseName = String(audioPath).split(/[\\/]/).pop() || '本地歌曲';
		const localCacheId = songIdStr || ('local-' + localBaseName);
		const localKey = timingKey(localCacheId, audioPath + '::' + fingerprint + JSON.stringify(jobs.map((j) => j.length)) + enSylTag);
		const localCache = loadTimings(localKey);
		if (localCache.size > 0) {
			for (const job of jobs) {
				const row = localCache.get(job.idx);
				if (Array.isArray(row) && row.length) {
					alignedByIndex.set(job.idx, row);
					applyChorusTemplate(job, row);
				}
			}
			if (alignedByIndex.size > 0) {
				const finalYrc = buildHubertFaYrc(lines, alignedByIndex);
				if (finalYrc) {
					setSongYrcCache(cacheKey, finalYrc);
					const payload = { yrc: { lyric: finalYrc }, source: { name: 'LyricAligner(端侧)', externalAligner: true } };
					if (finalYrc !== lastEmittedYrc) {
						emitUpdate(payload);
					}
					showStatus('已从缓存载入 ' + alignedByIndex.size + ' 行');
					return payload;
				}
			}
		}
		if (!isLocalOnnxReady()) {
			predictMissingLines();
			emitProgress(true);
			return null;
		}
		try {
			const rawBytes = await readLocalBinaryFile(audioPath, { signal });
			if (signal?.aborted) return null;
			if (rawBytes) {
				const results = await analyzeAudio(rawBytes);
				if (signal?.aborted) return null;
				for (let jIdx = 0; jIdx < jobs.length; jIdx += 1) {
					const spans = results.get(jIdx);
					if (!Array.isArray(spans) || !spans.length) continue;
					const job = jobs[jIdx];
					alignedByIndex.set(job.idx, spans);
					applyChorusTemplate(job, spans);
					newlyAlignedCount += 1;
				}
				if (alignedByIndex.size > 0) {
					const lineTexts = {};
					for (const [lIdx, lJob] of jobsByIndex.entries()) {
						if (alignedByIndex.has(lIdx)) lineTexts[lIdx] = lJob.text;
					}
					saveTimings(localKey, alignedByIndex, [], {
						songId: String(songId || localCacheId),
						songName: songName || localBaseName,
						artist,
						mode: 'local',
						lang: songLang,
						totalLines: jobs.length,
						lineTexts,
					});
					const finalYrc = buildHubertFaYrc(lines, alignedByIndex);
					if (finalYrc) {
						setSongYrcCache(cacheKey, finalYrc);
						const payload = { yrc: { lyric: finalYrc }, source: { name: 'LyricAligner(端侧)', externalAligner: true } };
						if (finalYrc !== lastEmittedYrc) {
							emitUpdate(payload);
						}
						showStatus('端侧本地对齐完成 ' + alignedByIndex.size + ' / ' + jobs.length + ' 行');
						return payload;
					}
				}
			}
		} catch (err) {
			console.debug('[LyricAligner] Local ONNX full-audio align failed:', err);
		}
	}

	return null;
};

module.exports = {
	skippedWordLyricSongs,
	notifyExternalWordLyrics,
	alignLyrics,
	decodeUcBuffer,
	findNcmCacheAudioFile,
	readOnlineCachedAudioBytes,
};

		},
		"./api-intercept.js": (require, module, exports) => {
'use strict';

const {
	MIN_LINE_LENGTH_MS,
	MAX_LINE_LENGTH_MS,
	LA_EVENTS,
	runtimeState,
	isEnabled,
	interceptApiEnabled,
	amllEnabled,
	crossPlatformEnabled,
	autoBestLyricsEnabled,
	enSyllablesEnabled,
	getPriorityOrder,
	getBestMatchPriority,
	emitLyricAlignerEvent,
} = require('./config');
const {
	extractAlignableText,
	isMetadataLyricLine,
	detectSongLanguage,
	buildHubertFaYrc,
	parseSimpleLrc,
} = require('./lyric-utils');
const {
	estimateSongTempo,
	estimateLocalTempos,
	predictLineAlignment,
	normalizeLyricKey,
	projectChorusTemplate,
} = require('./phoneme-predict');
const {
	timingKey,
	loadTimings,
	loadLegacyTimings,
	loadCurrentVersionTimingsByTime,
} = require('./cache');
const {
	INTERCEPT_BEST_TIMEOUT_MS,
	getAmllCacheEntry,
	fetchAmllTtmlLyrics,
} = require('./sources/amll');
const {
	getTrackMetaForFallback,
	makeExternalCacheKey,
	getExternalPlatformCacheEntry,
} = require('./sources/external-common');
const { fetchKugouKrcLyrics } = require('./sources/kugou');
const { fetchQqQrcLyrics } = require('./sources/qq');
const {
	scoreWordLyricCandidate,
	selectBestWordLyricCandidate,
	resolveBestWordLyric,
} = require('./sources/best-match');
const {
	skippedWordLyricSongs,
	notifyExternalWordLyrics,
	alignLyrics,
} = require('./aligner');

const LYRIC_API_URL_RE = /(?:^|\/)(?:e|we)?api\/(?:song\/lyric(?:\/v1)?|cloud\/lyric\/get)(?:\?|$)/i;

const extractSongIdFromLyricUrl = (url) => {
	const m = String(url ?? '').match(/[?&](?:id|songId)=([1-9]\d*)(?:&|$)/i);
	return m ? m[1] : '';
};

const attachRomaLines = (lines, romaText) => {
	if (!romaText || !lines.length) return;
	const romaLines = parseSimpleLrc(romaText);
	if (!romaLines.length) return;
	let rIdx = 0;
	for (const line of lines) {
		while (rIdx + 1 < romaLines.length && romaLines[rIdx + 1].time <= line.time + 300) {
			if (Math.abs(romaLines[rIdx + 1].time - line.time) <= Math.abs(romaLines[rIdx].time - line.time)) {
				rIdx += 1;
			} else {
				break;
			}
		}
		const candidate = romaLines[rIdx];
		if (candidate && Math.abs(candidate.time - line.time) <= 300) {
			line.romanLyric = candidate.originalLyric;
		}
	}
};

const injectYrcIntoApiResponse = (url, data, { allowOverrideOfficial = false } = {}) => {
	try {
		if (!data || typeof data !== 'object' || !LYRIC_API_URL_RE.test(String(url ?? ''))) {
			return { data, modified: false };
		}
		const existingYrc = typeof data.yrc === 'string' ? data.yrc : data?.yrc?.lyric;
		if (!allowOverrideOfficial && typeof existingYrc === 'string' && existingYrc.trim()) {
			return { data, modified: false };
		}
		const isPlainCloud = typeof data.lrc === 'string';
		const lrcText = isPlainCloud ? data.lrc : data?.lrc?.lyric;
		if (typeof lrcText !== 'string' || !lrcText.trim()) {
			return { data, modified: false };
		}
		const lines = parseSimpleLrc(lrcText);
		if (!lines.length) return { data, modified: false };
		const romaText = (typeof data?.yromalrc === 'string' ? data.yromalrc : data?.yromalrc?.lyric)
			|| (typeof data?.romalrc === 'string' ? data.romalrc : data?.romalrc?.lyric)
			|| '';
		attachRomaLines(lines, romaText);

		const songId = extractSongIdFromLyricUrl(url);
		const songLang = detectSongLanguage(lines);
		const trackDurMs = Number(getTrackMetaForFallback(songId, data)?.durationMs) || 0;
		const fingerprint = lines.map((l) => `${l?.time ?? 0}:${l?.originalLyric ?? ''}`).join('|');
		const jobs = [];
		for (let idx = 0; idx < lines.length; idx++) {
			const line = lines[idx];
			const text = extractAlignableText(line?.originalLyric);
			if (!text) continue;
			const start = Math.max(0, Math.round(Number(line.time) || 0));
			if (isMetadataLyricLine(text, { idx, timeMs: start })) continue;
			const isLastLine = idx === lines.length - 1;
			const raw = isLastLine && trackDurMs > start
				? Math.min(15000, trackDurMs - start)
				: (Number(line.duration) > 0 ? Number(line.duration) : 4000);
			if (!Number.isFinite(raw) || raw < MIN_LINE_LENGTH_MS) continue;
			jobs.push({
				idx,
				start,
				length: Math.min(MAX_LINE_LENGTH_MS, Math.round(raw)),
				text,
				isLastLine,
				romanLyric: typeof line.romanLyric === 'string' ? line.romanLyric.trim() : '',
			});
		}
		if (!jobs.length) return { data, modified: false };

		const jobsByIndex = new Map(jobs.map((j) => [j.idx, j]));
		const bestMap = new Map();
		let currentHits = 0;
		let legacyHits = 0;
		if (songId) {
			const enSylTag = enSyllablesEnabled() ? ':ensyl' : ':enword';
			const key = timingKey(songId, fingerprint + JSON.stringify(jobs.map((j) => j.length)) + enSylTag);
			const cache = loadTimings(key);
			for (const job of jobs) {
				const row = cache.get(job.idx);
				if (Array.isArray(row) && row.length) {
					bestMap.set(job.idx, row);
					currentHits += 1;
					const normKey = normalizeLyricKey(job.text);
					if (normKey.length >= 2) {
						for (const other of jobs) {
							if (other.idx === job.idx || bestMap.has(other.idx)) continue;
							if (normalizeLyricKey(other.text) !== normKey) continue;
							const projected = projectChorusTemplate(job, row, other);
							if (projected) bestMap.set(other.idx, projected);
						}
					}
				}
			}
			if (currentHits < jobs.length) {
				const byTime = loadCurrentVersionTimingsByTime(songId, key, jobs);
				for (const job of jobs) {
					if (bestMap.has(job.idx)) continue;
					const row = byTime.get(job.idx);
					if (!Array.isArray(row) || !row.length) continue;
					bestMap.set(job.idx, row);
					currentHits += 1;
					const normKey = normalizeLyricKey(job.text);
					if (normKey.length >= 2) {
						for (const other of jobs) {
							if (other.idx === job.idx || bestMap.has(other.idx)) continue;
							if (normalizeLyricKey(other.text) !== normKey) continue;
							const projected = projectChorusTemplate(job, row, other);
							if (projected) bestMap.set(other.idx, projected);
						}
					}
				}
			}
			if (currentHits < jobs.length) {
				const legacy = loadLegacyTimings(songId, key, jobsByIndex);
				for (const [idx, row] of legacy.map) {
					if (!bestMap.has(idx)) {
						bestMap.set(idx, row);
						legacyHits += 1;
					}
				}
			}
		}
		const songMsPerWeight = estimateSongTempo(jobs, songLang);
		const localTempos = estimateLocalTempos(jobs, songLang);
		let predictedHits = 0;
		for (const job of jobs) {
			if (bestMap.has(job.idx)) continue;
			const predicted = predictLineAlignment(job.text, job.start, job.length, {
				lang: songLang,
				romanLyric: job.romanLyric,
				msPerWeight: localTempos.get(job.idx) ?? songMsPerWeight,
			});
			if (predicted.length) {
				bestMap.set(job.idx, predicted);
				predictedHits += 1;
			}
		}
		const rawYrc = buildHubertFaYrc(lines, bestMap);
		if (!rawYrc) return { data, modified: false };
		const jsonCreditLines = lrcText
			.split(/\r?\n/)
			.map((s) => s.trim())
			.filter((s) => /^\{"t":\d+,"c":\[.*\]\}$/.test(s));
		const yrc = jsonCreditLines.length > 0 ? `${jsonCreditLines.join('\n')}\n${rawYrc}` : rawYrc;

		const source = currentHits > 0
			? {
				name: predictedHits > 0 ? 'LyricAligner(模型) / LyricAligner(音素)' : 'LyricAligner(模型)',
				externalAligner: true,
				apiIntercepted: true,
			}
			: legacyHits > 0
				? { name: 'LyricAligner(模型 · 旧版缓存)', externalAligner: true, legacyCache: true, apiIntercepted: true }
				: { name: 'LyricAligner(音素)', externalAligner: true, predicted: true, apiIntercepted: true };

		const patched = {
			...data,
			yrc: isPlainCloud ? yrc : { version: 1, lyric: yrc },
			source,
		};
		if (currentHits < jobs.length && /^[1-9]\d*$/.test(songId) && runtimeState.activeInterceptSongId !== songId
			&& !window.rnpSupportsAudibleClock && !skippedWordLyricSongs.has(String(songId))
			&& typeof window.setTimeout === 'function') {
			runtimeState.activeInterceptSongId = songId;
			window.setTimeout(() => {
				if (!isEnabled() || !interceptApiEnabled() || skippedWordLyricSongs.has(String(songId))) {
					runtimeState.activeInterceptSongId = '';
					return;
				}
				if (runtimeState.lastBridgeSongId === String(songId)) return;
				const curSrc = window.currentLyrics?.songId === String(songId)
					? window.currentLyrics?.contributors?.lyricSource
					: null;
				if (curSrc && !curSrc.externalAligner) return;
				if (runtimeState.activeInterceptAbort) runtimeState.activeInterceptAbort.abort();
				const controller = new AbortController();
				runtimeState.activeInterceptAbort = controller;
				alignLyrics({
					songId,
					lines,
					signal: controller.signal,
					_fromIntercept: true,
					onUpdate: (payload) => {
						if (controller.signal.aborted || runtimeState.activeInterceptSongId !== songId) return;
						if (typeof window.onProcessLyrics === 'function' && payload?.yrc?.lyric) {
							window.onProcessLyrics({
								...data,
								yrc: isPlainCloud ? payload.yrc.lyric : payload.yrc,
								source: payload.source,
							}, songId);
						}
					},
				}).catch(() => {});
			}, 150);
		}
		return { data: patched, modified: true };
	} catch (_) {
		return { data, modified: false };
	}
};

const mergeExternalWordPayloadIntoApiResponse = (data, payload, { allowOverrideOfficial = false } = {}) => {
	if (!data || typeof data !== 'object' || !payload?.yrc?.lyric) {
		return { data, modified: false };
	}
	const existingYrc = typeof data.yrc === 'string' ? data.yrc : data?.yrc?.lyric;
	if (!allowOverrideOfficial && typeof existingYrc === 'string' && existingYrc.trim()) {
		return { data, modified: false };
	}
	const isPlainCloud = typeof data.lrc === 'string';
	const patched = {
		...data,
		yrc: isPlainCloud ? payload.yrc.lyric : { version: 1, lyric: payload.yrc.lyric },
		...(payload.lrc?.lyric ? { lrc: isPlainCloud ? payload.lrc.lyric : payload.lrc } : {}),
		tlyric: payload.tlyric?.lyric
			? (isPlainCloud ? payload.tlyric.lyric : payload.tlyric)
			: (isPlainCloud ? '' : { version: 1, lyric: '' }),
		romalrc: payload.romalrc?.lyric
			? (isPlainCloud ? payload.romalrc.lyric : payload.romalrc)
			: (isPlainCloud ? '' : { version: 1, lyric: '' }),
		source: payload.source || { name: 'External', externalAligner: true },
	};
	if (payload.tlyric?.lyric) {
		patched.ytlrc = isPlainCloud ? payload.tlyric.lyric : payload.tlyric;
	} else {
		delete patched.ytlrc;
	}
	delete patched.ttlrc;
	if (payload.romalrc?.lyric) {
		patched.yromalrc = isPlainCloud ? payload.romalrc.lyric : payload.romalrc;
	} else {
		delete patched.yromalrc;
	}
	return { data: patched, modified: true };
};

const mergeAmllIntoApiResponse = (data, amllPayload, { allowOverrideOfficial = false } = {}) => {
	if (!data || typeof data !== 'object' || !amllPayload?.yrc?.lyric) {
		return { data, modified: false };
	}
	const existingYrc = typeof data.yrc === 'string' ? data.yrc : data?.yrc?.lyric;
	if (!allowOverrideOfficial && typeof existingYrc === 'string' && existingYrc.trim()) {
		return { data, modified: false };
	}
	const isPlainCloud = typeof data.lrc === 'string';
	const patched = {
		...data,
		yrc: isPlainCloud ? amllPayload.yrc.lyric : { version: 1, lyric: amllPayload.yrc.lyric },
		...(amllPayload.lrc?.lyric ? { lrc: isPlainCloud ? amllPayload.lrc.lyric : amllPayload.lrc } : {}),
		tlyric: amllPayload.tlyric?.lyric
			? (isPlainCloud ? amllPayload.tlyric.lyric : amllPayload.tlyric)
			: (isPlainCloud ? '' : { version: 1, lyric: '' }),
		romalrc: amllPayload.romalrc?.lyric
			? (isPlainCloud ? amllPayload.romalrc.lyric : amllPayload.romalrc)
			: (isPlainCloud ? '' : { version: 1, lyric: '' }),
		...(amllPayload.amllRaw ? { amllRaw: amllPayload.amllRaw } : {}),
		source: { name: 'AMLL TTML DB' },
	};
	if (amllPayload.tlyric?.lyric) {
		patched.ytlrc = isPlainCloud ? amllPayload.tlyric.lyric : amllPayload.tlyric;
	} else {
		delete patched.ytlrc;
	}
	delete patched.ttlrc;
	if (amllPayload.romalrc?.lyric) {
		patched.yromalrc = isPlainCloud ? amllPayload.romalrc.lyric : amllPayload.romalrc;
	} else {
		delete patched.yromalrc;
	}
	return { data: patched, modified: true };
};

const installApiInterceptors = () => {
	if (window.__lyricAlignerApiHooked) return;
	window.__lyricAlignerApiHooked = true;

	let rawFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
	if (rawFetch) {
		const origFetch = rawFetch;
		window.fetch = async (input, init) => {
			const url = typeof input === 'string' ? input : (input?.url || '');
			const response = await origFetch(input, init);
			if (!isEnabled() || !interceptApiEnabled() || !response?.ok || !LYRIC_API_URL_RE.test(String(url))) {
				return response;
			}
			try {
				const json = await response.clone().json();
				const existingYrc = typeof json?.yrc === 'string' ? json.yrc : json?.yrc?.lyric;
				const hasOfficialYrc = typeof existingYrc === 'string' && existingYrc.trim().length > 0;
				const songId = extractSongIdFromLyricUrl(url);
				const order = getPriorityOrder();
				const reqSignal = init?.signal || (input && typeof input === 'object' ? input.signal : undefined);
				if (reqSignal?.aborted) return response;
				let patched = null;
				let modified = false;
				if (autoBestLyricsEnabled()) {
					const winner = await resolveBestWordLyric({
						songId,
						rawLyrics: json,
						hasOfficialYrc,
						fetchImpl: origFetch,
						signal: reqSignal,
						timeoutMs: INTERCEPT_BEST_TIMEOUT_MS,
					});
					if (reqSignal?.aborted) return response;
					if (winner?.sourceKey === 'official') return response;
					if (winner?.sourceKey === 'amll' && winner.payload?.yrc?.lyric) {
						notifyExternalWordLyrics(songId, 'AMLL TTML DB');
						const merged = mergeAmllIntoApiResponse(json, winner.payload, { allowOverrideOfficial: true });
						if (merged.modified) {
							patched = merged.data;
							modified = true;
						}
					} else if ((winner?.sourceKey === 'kugou' || winner?.sourceKey === 'qq') && winner.payload?.yrc?.lyric) {
						notifyExternalWordLyrics(songId, winner.payload.source?.name || winner.sourceKey);
						const merged = mergeExternalWordPayloadIntoApiResponse(json, winner.payload, { allowOverrideOfficial: true });
						if (merged.modified) {
							patched = merged.data;
							modified = true;
						}
					} else {
						const injected = injectYrcIntoApiResponse(url, json, { allowOverrideOfficial: true });
						if (injected.modified) {
							patched = injected.data;
							modified = true;
						}
					}
				} else {
					for (const src of order) {
						if (src === 'official') {
							if (hasOfficialYrc) return response;
						} else if (src === 'amll') {
							if (amllEnabled() && songId) {
								const amll = await fetchAmllTtmlLyrics(songId, { fetchImpl: origFetch, signal: reqSignal });
								if (reqSignal?.aborted) return response;
								if (amll?.yrc?.lyric) {
									notifyExternalWordLyrics(songId, 'AMLL TTML DB');
									const merged = mergeAmllIntoApiResponse(json, amll, { allowOverrideOfficial: true });
									if (merged.modified) {
										patched = merged.data;
										modified = true;
										break;
									}
								}
							}
						} else if (src === 'kugou' || src === 'qq') {
							if (crossPlatformEnabled() && songId) {
								const meta = getTrackMetaForFallback(songId, json);
								if (meta?.title) {
									const ext = src === 'kugou'
										? await fetchKugouKrcLyrics(meta, { fetchImpl: origFetch, signal: reqSignal })
										: await fetchQqQrcLyrics(meta, { fetchImpl: origFetch, signal: reqSignal });
									if (reqSignal?.aborted) return response;
									if (ext?.yrc?.lyric) {
										notifyExternalWordLyrics(songId, ext.source?.name || src);
										const merged = mergeExternalWordPayloadIntoApiResponse(json, ext, { allowOverrideOfficial: true });
										if (merged.modified) {
											patched = merged.data;
											modified = true;
											break;
										}
									}
								}
							}
						} else if (src === 'aligner') {
							const injected = injectYrcIntoApiResponse(url, json, { allowOverrideOfficial: true });
							if (injected.modified) {
								patched = injected.data;
								modified = true;
								break;
							}
						}
					}
				}
				if (!modified || typeof Response !== 'function') return response;
				const headers = new Headers(response.headers);
				headers.set('content-type', 'application/json; charset=utf-8');
				headers.delete('content-length');
				headers.delete('content-encoding');
				return new Response(JSON.stringify(patched), {
					status: response.status,
					statusText: response.statusText,
					headers,
				});
			} catch (_) {
				return response;
			}
		};
	}

	if (typeof XMLHttpRequest === 'function' && XMLHttpRequest.prototype) {
		const origOpen = XMLHttpRequest.prototype.open;
		const origSend = XMLHttpRequest.prototype.send;
		XMLHttpRequest.prototype.open = function (method, url, ...rest) {
			this.__laUrl = String(url ?? '');
			return origOpen.call(this, method, url, ...rest);
		};
		XMLHttpRequest.prototype.send = function (...args) {
			const url = this.__laUrl || '';
			if (isEnabled() && interceptApiEnabled() && LYRIC_API_URL_RE.test(url) && !this.__laWrapped) {
				this.__laWrapped = true;
				const xhr = this;
				let cached;
				const compute = () => {
					if (cached !== undefined) return cached;
					cached = null;
					try {
						if (xhr.readyState !== 4 || xhr.status < 200 || xhr.status >= 300) return null;
						const protoText = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'responseText')?.get;
						const protoResp = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'response')?.get;
						const rawText = xhr.responseType === '' || xhr.responseType === 'text'
							? protoText?.call(xhr)
							: (xhr.responseType === 'json' ? JSON.stringify(protoResp?.call(xhr)) : '');
						if (!rawText) return null;
						const json = JSON.parse(rawText);
						const existingYrc = typeof json?.yrc === 'string' ? json.yrc : json?.yrc?.lyric;
						const hasOfficialYrc = typeof existingYrc === 'string' && existingYrc.trim().length > 0;
						const songId = extractSongIdFromLyricUrl(url);
						const order = getPriorityOrder();
						let result = null;
						if (autoBestLyricsEnabled()) {
							const preferredSource = getBestMatchPriority();
							const candidates = [];
							if (hasOfficialYrc) {
								if (preferredSource === 'official' && scoreWordLyricCandidate('official', json, { matchScore: 100 }).highConfidence) {
									return null;
								}
								candidates.push({ sourceKey: 'official', payload: json, matchScore: 100 });
							}
							if (amllEnabled() && songId) {
								const amllEntry = getAmllCacheEntry(songId);
								if (amllEntry.hit) {
									const hit = amllEntry.value;
									if (hit?.yrc?.lyric) {
										candidates.push({ sourceKey: 'amll', payload: hit, matchScore: 100 });
									}
								} else if (rawFetch) {
									fetchAmllTtmlLyrics(songId, { fetchImpl: rawFetch }).catch(() => {});
								}
							}
							if (crossPlatformEnabled() && songId) {
								const meta = getTrackMetaForFallback(songId, json);
								for (const src of ['kugou', 'qq']) {
									const ck = makeExternalCacheKey(src, meta);
									const extEntry = ck ? getExternalPlatformCacheEntry(ck) : { hit: false, value: null };
									if (extEntry.hit) {
										const hit = extEntry.value;
										if (hit?.yrc?.lyric) {
											candidates.push({ sourceKey: src, payload: hit, matchScore: hit.matchScore });
										}
									} else if (meta?.title && rawFetch) {
										(src === 'kugou'
											? fetchKugouKrcLyrics(meta, { fetchImpl: rawFetch })
											: fetchQqQrcLyrics(meta, { fetchImpl: rawFetch })
										).catch(() => {});
									}
								}
							}
							const winner = selectBestWordLyricCandidate(candidates, { preferredSource });
							if (winner?.sourceKey === 'official') return null;
							if (winner?.sourceKey === 'amll' && winner.payload?.yrc?.lyric) {
								notifyExternalWordLyrics(songId, 'AMLL TTML DB');
								result = mergeAmllIntoApiResponse(json, winner.payload, { allowOverrideOfficial: true });
							} else if ((winner?.sourceKey === 'kugou' || winner?.sourceKey === 'qq') && winner.payload?.yrc?.lyric) {
								notifyExternalWordLyrics(songId, winner.payload.source?.name || winner.sourceKey);
								result = mergeExternalWordPayloadIntoApiResponse(json, winner.payload, { allowOverrideOfficial: true });
							} else {
								result = injectYrcIntoApiResponse(url, json, { allowOverrideOfficial: true });
							}
						} else {
							for (const src of order) {
								if (src === 'official') {
									if (hasOfficialYrc) return null;
								} else if (src === 'amll') {
									if (amllEnabled() && songId) {
										const amllEntry = getAmllCacheEntry(songId);
										if (amllEntry.hit) {
											const hit = amllEntry.value;
											if (hit?.yrc?.lyric) {
												notifyExternalWordLyrics(songId, 'AMLL TTML DB');
												result = mergeAmllIntoApiResponse(json, hit, { allowOverrideOfficial: true });
												if (result?.modified) break;
											}
										} else if (rawFetch) {
											fetchAmllTtmlLyrics(songId, { fetchImpl: rawFetch }).catch(() => {});
										}
									}
								} else if (src === 'kugou' || src === 'qq') {
									if (crossPlatformEnabled() && songId) {
										const meta = getTrackMetaForFallback(songId, json);
										const ck = makeExternalCacheKey(src, meta);
										const extEntry = ck ? getExternalPlatformCacheEntry(ck) : { hit: false, value: null };
										if (extEntry.hit) {
											const hit = extEntry.value;
											if (hit?.yrc?.lyric) {
												notifyExternalWordLyrics(songId, hit.source?.name || src);
												result = mergeExternalWordPayloadIntoApiResponse(json, hit, { allowOverrideOfficial: true });
												if (result?.modified) break;
											}
										} else if (meta?.title && rawFetch) {
											(src === 'kugou'
												? fetchKugouKrcLyrics(meta, { fetchImpl: rawFetch })
												: fetchQqQrcLyrics(meta, { fetchImpl: rawFetch })
											).catch(() => {});
										}
									}
								} else if (src === 'aligner') {
									result = injectYrcIntoApiResponse(url, json, { allowOverrideOfficial: true });
									if (result?.modified) break;
								}
							}
						}
						if (!result?.modified) return null;
						cached = { data: result.data, text: JSON.stringify(result.data) };
						return cached;
					} catch (_) {
						return null;
					}
				};
				try {
					const protoText = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'responseText')?.get;
					const protoResp = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'response')?.get;
					Object.defineProperty(xhr, 'responseText', {
						configurable: true,
						get() {
							const hit = compute();
							return hit ? hit.text : protoText?.call(xhr);
						},
					});
					Object.defineProperty(xhr, 'response', {
						configurable: true,
						get() {
							const hit = compute();
							if (!hit) return protoResp?.call(xhr);
							return xhr.responseType === 'json' ? hit.data : hit.text;
						},
					});
				} catch (_) {}
			}
			return origSend.apply(this, args);
		};
	}
};

const resetInterceptState = () => {
	runtimeState.activeInterceptSongId = '';
	runtimeState.activeInterceptAbort?.abort();
	runtimeState.activeInterceptAbort = null;
};

module.exports = {
	injectYrcIntoApiResponse,
	installApiInterceptors,
	resetInterceptState,
};

		},
		"./cache.js": (require, module, exports) => {
'use strict';

const {
	STORAGE_PREFIX,
	MAX_SONG_YRC_CACHE,
	PLUGIN_VERSION,
	TIMING_CACHE_VERSION,
	timingPrefix,
	LA_EVENTS,
	songYrcCache,
	getTimingCacheLimit,
	emitLyricAlignerEvent,
} = require('./config');

const TIMING_DB_NAME = 'lyric-aligner-timings-db';
const TIMING_DB_VERSION = 1;
const TIMING_STORE_NAME = 'timings';
const MAX_PERSISTED_TIMING_CACHE = 500;
const idbTimingMirror = new Map();
let idbEnabled = false;
let idbInitPromise = null;

const openTimingDb = () => new Promise((resolve, reject) => {
	if (typeof indexedDB === 'undefined' || typeof indexedDB?.open !== 'function') {
		resolve(null);
		return;
	}
	const req = indexedDB.open(TIMING_DB_NAME, TIMING_DB_VERSION);
	req.onupgradeneeded = () => {
		const db = req.result;
		if (!db.objectStoreNames.contains(TIMING_STORE_NAME)) {
			db.createObjectStore(TIMING_STORE_NAME);
		}
	};
	req.onsuccess = () => resolve(req.result);
	req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
});

const idbTimingPut = async (key, raw) => {
	try {
		const db = await openTimingDb();
		if (!db) return false;
		return await new Promise((resolve) => {
			const tx = db.transaction(TIMING_STORE_NAME, 'readwrite');
			const req = tx.objectStore(TIMING_STORE_NAME).put(String(raw), key);
			req.onsuccess = () => { db.close(); resolve(true); };
			req.onerror = () => { db.close(); resolve(false); };
		});
	} catch (_) {
		return false;
	}
};

const idbTimingDelete = async (key) => {
	try {
		const db = await openTimingDb();
		if (!db) return false;
		return await new Promise((resolve) => {
			const tx = db.transaction(TIMING_STORE_NAME, 'readwrite');
			const req = tx.objectStore(TIMING_STORE_NAME).delete(key);
			req.onsuccess = () => { db.close(); resolve(true); };
			req.onerror = () => { db.close(); resolve(false); };
		});
	} catch (_) {
		return false;
	}
};

const idbTimingClear = async () => {
	try {
		const db = await openTimingDb();
		if (!db) return false;
		return await new Promise((resolve) => {
			const tx = db.transaction(TIMING_STORE_NAME, 'readwrite');
			const req = tx.objectStore(TIMING_STORE_NAME).clear();
			req.onsuccess = () => { db.close(); resolve(true); };
			req.onerror = () => { db.close(); resolve(false); };
		});
	} catch (_) {
		return false;
	}
};

const initTimingIdb = () => {
	if (idbInitPromise) return idbInitPromise;
	if (typeof indexedDB === 'undefined' || typeof indexedDB?.open !== 'function') {
		idbInitPromise = Promise.resolve(false);
		return idbInitPromise;
	}
	idbInitPromise = (async () => {
		try {
			const db = await openTimingDb();
			if (!db) return false;
			await new Promise((resolve) => {
				const tx = db.transaction(TIMING_STORE_NAME, 'readonly');
				const store = tx.objectStore(TIMING_STORE_NAME);
				if (typeof store.getAllKeys === 'function' && typeof store.getAll === 'function') {
					const keysReq = store.getAllKeys();
					const valsReq = store.getAll();
					let keys = null;
					let vals = null;
					const done = () => {
						if (keys !== null && vals !== null) {
							for (let i = 0; i < keys.length; i += 1) {
								if (typeof vals[i] === 'string' && !idbTimingMirror.has(String(keys[i]))) {
									idbTimingMirror.set(String(keys[i]), vals[i]);
								}
							}
							db.close();
							resolve();
						}
					};
					keysReq.onsuccess = () => { keys = keysReq.result || []; done(); };
					valsReq.onsuccess = () => { vals = valsReq.result || []; done(); };
					keysReq.onerror = () => { db.close(); resolve(); };
					valsReq.onerror = () => { db.close(); resolve(); };
				} else if (typeof store.openCursor === 'function') {
					const req = store.openCursor();
					req.onsuccess = () => {
						const cur = req.result;
						if (cur) {
							if (typeof cur.value === 'string' && !idbTimingMirror.has(String(cur.key))) {
								idbTimingMirror.set(String(cur.key), cur.value);
							}
							cur.continue();
						} else {
							db.close();
							resolve();
						}
					};
					req.onerror = () => { db.close(); resolve(); };
				} else {
					db.close();
					resolve();
				}
			});
			// Migrate existing localStorage timing entries into IndexedDB
			const legacyLsPrefix = STORAGE_PREFIX + 'timing-';
			const toMigrate = [];
			try {
				for (const k of Object.keys(localStorage)) {
					if (!k.startsWith(legacyLsPrefix)) continue;
					const raw = localStorage.getItem(k);
					if (raw) toMigrate.push([k, raw]);
				}
			} catch (_) {}
			for (const [k, raw] of toMigrate) {
				if (!idbTimingMirror.has(k)) {
					idbTimingMirror.set(k, raw);
					await idbTimingPut(k, raw);
				}
				try { localStorage.removeItem(k); } catch (_) {}
			}
			idbEnabled = true;
			return true;
		} catch (_) {
			return false;
		}
	})();
	return idbInitPromise;
};

const waitForTimingCacheReady = () => idbInitPromise || Promise.resolve(false);

const getTimingRaw = (key) => {
	if (idbTimingMirror.has(key)) return idbTimingMirror.get(key);
	try {
		return localStorage.getItem(key);
	} catch (_) {
		return null;
	}
};

const getAllTimingEntries = () => {
	const map = new Map();
	const prefix = STORAGE_PREFIX + 'timing-';
	try {
		for (const k of Object.keys(localStorage)) {
			if (!k.startsWith(prefix)) continue;
			const raw = localStorage.getItem(k);
			if (raw !== null && raw !== undefined) map.set(k, raw);
		}
	} catch (_) {}
	for (const [k, raw] of idbTimingMirror.entries()) {
		if (k.startsWith(prefix)) map.set(k, raw);
	}
	return map;
};

const removeTimingKeyEverywhere = (key) => {
	idbTimingMirror.delete(key);
	if (idbEnabled || (typeof indexedDB !== 'undefined' && typeof indexedDB?.open === 'function')) {
		idbTimingDelete(key);
	}
	try { localStorage.removeItem(key); } catch (_) {}
};

const clearAllTimingStorage = () => {
	idbTimingMirror.clear();
	if (idbEnabled || (typeof indexedDB !== 'undefined' && typeof indexedDB?.open === 'function')) {
		idbTimingClear();
	}
	try {
		for (const k of Object.keys(localStorage)) {
			if (k.startsWith(STORAGE_PREFIX + 'timing-')) localStorage.removeItem(k);
		}
	} catch (_) {}
};

initTimingIdb();

const timingKey = (songId, fingerprint) => {
	let h = 2166136261;
	for (let i = 0; i < fingerprint.length; i++) h = Math.imul(h ^ fingerprint.charCodeAt(i), 16777619);
	return timingPrefix + songId + '-' + (h >>> 0);
};

const trimTimingCacheToLimit = (limit = getTimingCacheLimit(), excludeKey = '') => {
	const cap = Math.max(1, Math.floor(Number(limit) || 500));
	let removed = 0;
	const useIdb = idbEnabled || (typeof indexedDB !== 'undefined' && typeof indexedDB?.open === 'function');
	if (useIdb) {
		if (idbTimingMirror.size <= cap) return 0;
		const ranked = [];
		for (const [ek, raw] of idbTimingMirror.entries()) {
			if (ek === excludeKey) continue;
			let ts = 0;
			try { ts = Number(JSON.parse(raw)?.updatedAt) || 0; } catch (_) {}
			ranked.push([ek, ts]);
		}
		ranked.sort((a, b) => a[1] - b[1]);
		while (idbTimingMirror.size > cap && ranked.length > 0) {
			const [evictKey] = ranked.shift();
			removeTimingKeyEverywhere(evictKey);
			removed += 1;
		}
	} else {
		const lsCap = Math.min(cap, MAX_SONG_YRC_CACHE);
		const keys = Object.keys(localStorage).filter((k) => k.startsWith(timingPrefix) && k !== excludeKey);
		const ranked = keys.map((ek) => {
			let ts = 0;
			try { ts = Number(JSON.parse(localStorage.getItem(ek))?.updatedAt) || 0; } catch (_) {}
			return [ek, ts];
		});
		ranked.sort((a, b) => a[1] - b[1]);
		const targetCount = excludeKey ? Math.max(0, lsCap - 1) : lsCap;
		while (ranked.length > targetCount) {
			const [evictKey] = ranked.shift();
			try { localStorage.removeItem(evictKey); } catch (_) {}
			removed += 1;
		}
	}
	return removed;
};

const saveTimings = (key, aligned, legacyKeys = [], meta = null) => {
	try {
		const envelope = {
			version: TIMING_CACHE_VERSION,
			pluginVersion: PLUGIN_VERSION,
			alignVersion: 'neri-v3',
			updatedAt: Date.now(),
			entries: [...aligned],
		};
		if (meta && typeof meta === 'object') {
			if (meta.songId) envelope.songId = String(meta.songId);
			if (meta.songName) envelope.songName = String(meta.songName).slice(0, 120);
			if (meta.artist) envelope.artist = String(meta.artist).slice(0, 120);
			if (meta.mode) envelope.mode = meta.mode === 'local' ? 'local' : 'online';
			if (meta.lang) envelope.lang = String(meta.lang).slice(0, 16);
			if (Number(meta.totalLines) > 0) envelope.totalLines = Number(meta.totalLines);
			if (meta.lineTexts && typeof meta.lineTexts === 'object') envelope.lineTexts = meta.lineTexts;
		}
		const serialized = JSON.stringify(envelope);
		const useIdb = idbEnabled || (typeof indexedDB !== 'undefined' && typeof indexedDB?.open === 'function');
		const limit = getTimingCacheLimit();
		if (useIdb) {
			idbTimingMirror.set(key, serialized);
			idbTimingPut(key, serialized);
			try { localStorage.removeItem(key); } catch (_) {}
			trimTimingCacheToLimit(limit, key);
		} else {
			trimTimingCacheToLimit(limit, key);
			localStorage.setItem(key, serialized);
		}
		for (const oldKey of legacyKeys) {
			if (oldKey && oldKey !== key) removeTimingKeyEverywhere(oldKey);
		}
	} catch (_) { /* A full storage quota should not stop live updates. */ }
};

const parseTimingEntries = (raw) => {
	if (!raw) return null;
	const parsed = JSON.parse(raw);
	if (Array.isArray(parsed)) return { entries: parsed, version: '', alignVersion: '' };
	if (parsed && typeof parsed === 'object' && Array.isArray(parsed.entries)) {
		return {
			entries: parsed.entries,
			version: String(parsed.version ?? ''),
			alignVersion: String(parsed.alignVersion ?? ''),
		};
	}
	return null;
};

const touchTimingEntry = (key, raw) => {
	try {
		const obj = JSON.parse(raw);
		if (!obj || typeof obj !== 'object' || !Array.isArray(obj.entries) || obj.version !== TIMING_CACHE_VERSION) return;
		const now = Date.now();
		if (Number(obj.updatedAt) === now) return;
		obj.updatedAt = now;
		const serialized = JSON.stringify(obj);
		const useIdb = idbEnabled || (typeof indexedDB !== 'undefined' && typeof indexedDB?.open === 'function');
		if (useIdb) {
			idbTimingMirror.set(key, serialized);
			idbTimingPut(key, serialized);
		} else {
			localStorage.setItem(key, serialized);
		}
	} catch (_) { /* ignore storage errors on LRU touch */ }
};

const loadTimings = (key) => {
	try {
		const raw = getTimingRaw(key);
		const parsed = parseTimingEntries(raw);
		if (!parsed || parsed.version !== TIMING_CACHE_VERSION) return new Map();
		if (parsed.entries.length > 0) touchTimingEntry(key, raw);
		return new Map(parsed.entries);
	} catch (_) {
		return new Map();
	}
};

const loadLegacyTimings = (songId, currentKey, jobsByIndex) => {
	const map = new Map();
	const keys = [];
	const isValidLegacyRow = (job, row) => (
		Boolean(job)
		&& Array.isArray(row)
		&& row.length > 0
		&& Number.isFinite(Number(row[0]?.start_ms))
		&& Math.abs(Number(row[0].start_ms) - job.start) <= 3000
		&& row.every((s) => Number.isFinite(Number(s?.end_char)) && Number(s.end_char) <= job.text.length)
	);
	const mergeEntries = (entries) => {
		if (!Array.isArray(entries)) return;
		for (const pair of entries) {
			if (!Array.isArray(pair) || pair.length < 2) continue;
			const [idx, row] = pair;
			if (map.has(idx)) continue;
			const job = jobsByIndex.get(idx);
			if (isValidLegacyRow(job, row)) map.set(idx, row);
		}
	};

	// Scan previous timing-v* keys for the same songId (highest version first, exact hash first)
	try {
		const currentSuffix = currentKey.slice(timingPrefix.length);
		const prefixRe = new RegExp('^' + STORAGE_PREFIX.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + 'timing-v(\\d+)-' + String(songId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-');
		const candidates = [];
		const allEntries = getAllTimingEntries();
		for (const [k, raw] of allEntries.entries()) {
			if (k.startsWith(timingPrefix)) continue;
			const m = k.match(prefixRe);
			if (!m) continue;
			const ver = Number(m[1]) || 0;
			const suffix = k.slice((STORAGE_PREFIX + 'timing-v' + m[1] + '-').length);
			candidates.push({ key: k, ver, exact: suffix === currentSuffix ? 1 : 0, raw });
			keys.push(k);
		}
		candidates.sort((a, b) => (b.ver - a.ver) || (b.exact - a.exact));
		for (const item of candidates) {
			try {
				const parsed = parseTimingEntries(item.raw);
				if (parsed) mergeEntries(parsed.entries);
			} catch (_) { /* ignore damaged legacy entry */ }
		}
	} catch (_) { /* ignore storage enumeration errors */ }

	return { map, keys };
};

const loadCurrentVersionTimingsByTime = (songId, excludeKey, jobs) => {
	const matched = new Map();
	if (!songId || !Array.isArray(jobs) || !jobs.length) return matched;
	const songPrefix = `${timingPrefix}${songId}-`;
	const isCompatibleRow = (job, row) => (
		Boolean(job)
		&& Array.isArray(row)
		&& row.length > 0
		&& Number.isFinite(Number(row[0]?.start_ms))
		&& Math.abs(Number(row[0].start_ms) - job.start) <= 1200
		&& row.every((s) => Number.isFinite(Number(s?.end_char)) && Number(s.end_char) <= job.text.length)
	);
	try {
		const allEntries = getAllTimingEntries();
		const keys = [];
		for (const k of allEntries.keys()) {
			if (k !== excludeKey && k.startsWith(songPrefix)) keys.push(k);
		}
		for (const k of keys) {
			try {
				const raw = allEntries.get(k);
				const parsed = parseTimingEntries(raw);
				if (!parsed || parsed.version !== TIMING_CACHE_VERSION) continue;
				let hit = false;
				for (const pair of parsed.entries) {
					if (!Array.isArray(pair) || pair.length < 2) continue;
					const row = pair[1];
					if (!Array.isArray(row) || !row.length || !Number.isFinite(Number(row[0]?.start_ms))) continue;
					const rowStart = Number(row[0].start_ms);
					let bestJob = null;
					let bestDiff = Infinity;
					for (const job of jobs) {
						if (matched.has(job.idx)) continue;
						const diff = Math.abs(rowStart - job.start);
						if (diff <= 1200 && diff < bestDiff && isCompatibleRow(job, row)) {
							bestDiff = diff;
							bestJob = job;
						}
					}
					if (bestJob) {
						matched.set(bestJob.idx, row);
						hit = true;
					}
				}
				if (hit) touchTimingEntry(k, raw);
			} catch (_) { /* ignore damaged entry */ }
		}
	} catch (_) { /* ignore storage enumeration errors */ }
	return matched;
};

const isLegacyTimingKey = (key) => !key.startsWith(timingPrefix);

const getCacheStats = () => {
	let current = 0;
	let legacy = 0;
	let online = 0;
	let local = 0;
	let totalLines = 0;
	let totalBytes = 0;
	try {
		for (const [k, rawVal] of getAllTimingEntries().entries()) {
			const raw = rawVal || '';
			totalBytes += raw.length;
			const parsed = parseTimingEntries(raw);
			const entries = parsed?.entries || [];
			totalLines += entries.length;
			const isLegacy = isLegacyTimingKey(k, parsed);
			if (isLegacy) {
				legacy += 1;
			} else {
				current += 1;
			}
			let rawObj = null;
			try { rawObj = JSON.parse(raw); } catch (_) {}
			if (rawObj && typeof rawObj === 'object' && rawObj.mode === 'local') {
				local += 1;
			} else {
				online += 1;
			}
		}
	} catch (_) { /* ignore storage enumeration errors */ }
	return {
		current,
		legacy,
		online,
		local,
		totalSongs: current + legacy,
		totalLines,
		totalBytes,
	};
};

const listCachedSongs = () => {
	const songs = [];
	const keyIdRe = new RegExp('^' + STORAGE_PREFIX.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + 'timing-v\\d+-([^-]+)-');
	try {
		for (const [k, raw] of getAllTimingEntries().entries()) {
			if (!raw) continue;
			let parsed = null;
			try { parsed = JSON.parse(raw); } catch (_) {}
			const meta = parseTimingEntries(raw);
			const entries = meta?.entries || (Array.isArray(parsed) ? parsed : []);
			const idMatch = k.match(keyIdRe);
			const songId = String((parsed && typeof parsed === 'object' ? parsed.songId : '') || (idMatch ? idMatch[1] : '') || '');
			const updatedMs = Number(parsed && typeof parsed === 'object' ? parsed.updatedAt : 0) || 0;
			const updatedTs = updatedMs > 1e12 ? Math.floor(updatedMs / 1000) : Math.floor(updatedMs);
			const alignedLines = entries.length;
			const totalLines = Math.max(Number(parsed && typeof parsed === 'object' ? parsed.totalLines : 0) || 0, alignedLines);
			songs.push({
				songKey: k,
				songId,
				songName: String((parsed && typeof parsed === 'object' ? parsed.songName : '') || (songId ? `歌曲 ${songId}` : k)),
				artist: String((parsed && typeof parsed === 'object' ? parsed.artist : '') || ''),
				mode: (parsed && typeof parsed === 'object' && parsed.mode === 'local') ? 'local' : 'online',
				lang: String((parsed && typeof parsed === 'object' ? parsed.lang : '') || 'auto'),
				alignVersion: String((meta?.alignVersion || (parsed && typeof parsed === 'object' ? parsed.alignVersion : '')) || ''),
				isLegacy: isLegacyTimingKey(k, meta),
				alignedLines,
				totalLines,
				updatedTs,
				bytes: raw.length,
			});
		}
	} catch (_) { /* ignore storage enumeration errors */ }
	songs.sort((a, b) => (b.updatedTs || 0) - (a.updatedTs || 0));
	return songs;
};

const deleteCachedSong = (songKey) => {
	const key = String(songKey ?? '');
	if (!key || !key.startsWith(STORAGE_PREFIX + 'timing-')) return false;
	const raw = getTimingRaw(key);
	if (raw === null || raw === undefined) return false;
	removeTimingKeyEverywhere(key);
	songYrcCache.clear();
	emitLyricAlignerEvent(LA_EVENTS.CACHE_CLEARED, {
		scope: 'keys',
		keys: [key],
		shouldReloadLyrics: true,
	});
	return true;
};

const clearLegacyCache = () => {
	let removed = 0;
	try {
		for (const [k, raw] of getAllTimingEntries().entries()) {
			const parsed = parseTimingEntries(raw);
			if (isLegacyTimingKey(k, parsed)) {
				removeTimingKeyEverywhere(k);
				removed += 1;
			}
		}
	} catch (_) { /* ignore storage errors */ }
	if (removed > 0) {
		emitLyricAlignerEvent(LA_EVENTS.CACHE_CLEARED, {
			scope: 'legacy',
			removed,
			shouldReloadLyrics: true,
		});
	}
	return removed;
};

const clearCacheByCategory = (category) => {
	const cat = String(category ?? 'all').trim();
	if (cat === 'legacy') return clearLegacyCache();
	if (cat !== 'online' && cat !== 'local' && cat !== 'all') return 0;

	let removed = 0;
	try {
		for (const [k, raw] of getAllTimingEntries().entries()) {
			if (cat === 'all') {
				removeTimingKeyEverywhere(k);
				removed += 1;
				continue;
			}
			let parsed = null;
			try { parsed = JSON.parse(raw || ''); } catch (_) {}
			const mode = (parsed && typeof parsed === 'object' && parsed.mode === 'local') ? 'local' : 'online';
			if (mode === cat) {
				removeTimingKeyEverywhere(k);
				removed += 1;
			}
		}
	} catch (_) { /* ignore storage errors */ }

	if (cat === 'all' || cat === 'local') {
		songYrcCache.clear();
	}
	if (removed > 0 || cat === 'all') {
		emitLyricAlignerEvent(LA_EVENTS.CACHE_CLEARED, {
			scope: cat,
			removed,
			shouldReloadLyrics: true,
		});
	}
	return removed;
};

module.exports = {
	timingKey,
	saveTimings,
	parseTimingEntries,
	loadTimings,
	loadLegacyTimings,
	loadCurrentVersionTimingsByTime,
	isLegacyTimingKey,
	getCacheStats,
	listCachedSongs,
	deleteCachedSong,
	clearLegacyCache,
	clearCacheByCategory,
	clearAllTimingStorage,
	trimTimingCacheToLimit,
	waitForTimingCacheReady,
};

		},
		"./config.js": (require, module, exports) => {
'use strict';

const STORAGE_PREFIX = 'hubertfa-lyrics-';
const MODEL_COMMIT_SHA = 'f59edd8589c2c285208101f8d376ac7b3ec2b654';
const ASSET_SHA256 = Object.freeze({
	int8: '45ed7a6b759defb6a9ade3f361ea6abd82b4aa1c283aee58aa46890163d0b04d',
	fp32: '2c60dd79c93581600b33bbc6684d9ca32e87824773bf1dcdc160b670fc523663',
	pron: '4dc5fb94d7d2d56cf6fe17abac1a05d048e936a04ee8e3ca57706a7baae10c56',
});
const GITHUB_CHINA_MIRRORS = [
	'https://gh-proxy.org/',
	'https://gh-proxy.com/',
	'https://hk.gh-proxy.com/',
	'https://ghproxy.net/',
];
const buildMirrorDownloadUrls = (rawUrl) => {
	const url = String(rawUrl ?? '').trim();
	if (!url) return [];
	const rawMatch = url.match(/^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/i);
	if (rawMatch) {
		const [, owner, repo, branch, filePath] = rawMatch;
		const jsdmirrorUrl = `https://cdn.jsdmirror.com/gh/${owner}/${repo}@${branch}/${filePath}`;
		const fastlyUrl = `https://fastly.jsdelivr.net/gh/${owner}/${repo}@${branch}/${filePath}`;
		return [jsdmirrorUrl, fastlyUrl, ...GITHUB_CHINA_MIRRORS.map((prefix) => prefix + url), url];
	}
	if (/^https:\/\/(?:github\.com|raw\.githubusercontent\.com)\//i.test(url)) {
		return [...GITHUB_CHINA_MIRRORS.map((prefix) => prefix + url), url];
	}
	if (/^https:\/\/huggingface\.co\//i.test(url)) {
		return [url.replace(/^https:\/\/huggingface\.co\//i, 'https://hf-mirror.com/'), url];
	}
	return [url];
};
const DEFAULT_ONNX_MODEL_URLS = Object.freeze({
	int8: `https://raw.githubusercontent.com/SUlTlUS/LyricAligner/${MODEL_COMMIT_SHA}/models/nla-t-v3-int8.onnx`,
	fp32: `https://raw.githubusercontent.com/SUlTlUS/LyricAligner/${MODEL_COMMIT_SHA}/models/nla-t-v3-fp32.onnx`,
});
const DEFAULT_ONNX_PRON_URL = 'https://github.com/cwuom/NeriPlayer/releases/download/lyric-alignment-v3/nla-pron-v3.bin';
const AUDIO_EXT_PATTERN = /\.(?:flac|mp3|wav|m4a|aac|ogg|opus|wma)$/i;
const CJK_CHAR_PATTERN = /[\u3400-\u9fff]/g;
const MAX_SONG_YRC_CACHE = 32;
const DEFAULT_TIMING_CACHE_LIMIT = 500;
const MIN_TIMING_CACHE_LIMIT = 50;
const MAX_TIMING_CACHE_LIMIT = 10000;
const TIMING_CACHE_LIMIT_OPTIONS = Object.freeze([200, 500, 1000, 2000, 5000]);
const MIN_LINE_LENGTH_MS = 300;
const MAX_LINE_LENGTH_MS = 35000;
const EMIT_EVERY_N_LINES = 4;
const EMIT_INTERVAL_MS = 1200;

const readSetting = (key, fallback) => {
	try {
		const raw = localStorage.getItem(STORAGE_PREFIX + key);
		if (raw === null || raw === '') return fallback;
		return raw;
	} catch (_) {
		return fallback;
	}
};

const writeSetting = (key, value) => {
	try {
		localStorage.setItem(STORAGE_PREFIX + key, String(value));
	} catch (_) {
		// ignore storage quota errors
	}
};

const isEnabled = () => readSetting('enabled', 'true') !== 'false';

const getStore = () => {
	const root = document.getElementById('root')?._reactRootContainer?._internalRoot?.current;
	const queue = root ? [root] : [];
	for (let i = 0; queue.length && i < 150; i += 1) {
		const fiber = queue.shift();
		const store = fiber?.memoizedProps?.store;
		if (store?.getState && store?.subscribe) {
			return store;
		}
		if (fiber?.child) queue.push(fiber.child);
		if (fiber?.sibling) queue.push(fiber.sibling);
	}
	return null;
};

const getUnencryptedLocalPath = () => {
	const playing = getStore()?.getState?.()?.playing;
	const local = playing?.curPlaying?.localTrack;
	if (playing?.trackFileType === 'local' && local?.filename && !local.encryptFile) {
		return String(local.filename).trim();
	}
	return '';
};

const songYrcCache = new Map();
// Shared mutable runtime state across modules (never destructure primitives from this object).
const runtimeState = {
	stopStream: () => {},
	statusLabel: undefined,
	status: '等待缺少逐字时间的歌曲',
	lastBridgeSongId: '',
	activeInterceptSongId: '',
	activeInterceptAbort: null,
	onPriorityChange: null,
};

const setSongYrcCache = (key, yrc) => {
	if (!key || !yrc) return;
	if (songYrcCache.has(key)) {
		songYrcCache.delete(key);
	}
	songYrcCache.set(key, yrc);
	while (songYrcCache.size > MAX_SONG_YRC_CACHE) {
		const oldestKey = songYrcCache.keys().next().value;
		if (!oldestKey) break;
		songYrcCache.delete(oldestKey);
	}
};

const PLUGIN_VERSION = '1.0.2';
const API_VERSION = 1;
const TIMING_CACHE_VERSION = 'v5';
const timingPrefix = STORAGE_PREFIX + 'timing-' + TIMING_CACHE_VERSION + '-';

const showStatus = message => {
	runtimeState.status = message;
	if (runtimeState.statusLabel) runtimeState.statusLabel.textContent = message;
};
const onlineEnabled = () => true;
const predictEnabled = () => true;
const interceptApiEnabled = () => readSetting('intercept-api', 'false') === 'true';
const amllEnabled = () => readSetting('amll-enabled', 'true') !== 'false';
const crossPlatformEnabled = () => readSetting('cross-platform-enabled', 'true') !== 'false';
const autoBestLyricsEnabled = () => readSetting('auto-best-lyrics', 'true') !== 'false';
const enSyllablesEnabled = () => true;
const localOnnxEnabled = () => readSetting('local-onnx-enabled', 'true') !== 'false';
const cacheAlignEnabled = () => readSetting('cache-align-enabled', 'true') !== 'false';
const getTimingCacheLimit = () => {
	const n = Math.floor(Number(readSetting('cache-limit', String(DEFAULT_TIMING_CACHE_LIMIT))));
	if (!Number.isFinite(n)) return DEFAULT_TIMING_CACHE_LIMIT;
	return Math.max(MIN_TIMING_CACHE_LIMIT, Math.min(MAX_TIMING_CACHE_LIMIT, n));
};
const getOnnxModelVariant = () => (
	String(readSetting('onnx-model-variant', 'int8') || '').trim().toLowerCase() === 'fp32' ? 'fp32' : 'int8'
);
const getDefaultOnnxModelUrl = (variant = getOnnxModelVariant()) => (
	DEFAULT_ONNX_MODEL_URLS[variant === 'fp32' ? 'fp32' : 'int8']
);
const getOnnxModelUrl = () => String(readSetting('onnx-model-url', '') || '').trim() || getDefaultOnnxModelUrl();
const getOnnxPronUrl = () => String(readSetting('onnx-pron-url', DEFAULT_ONNX_PRON_URL) || '').trim() || DEFAULT_ONNX_PRON_URL;
const LA_EVENTS = Object.freeze({
	READY: 'lyricaligner:ready',
	CONFIG_CHANGED: 'lyricaligner:config-changed',
	CACHE_CLEARED: 'lyricaligner:cache-cleared',
	LYRICS_UPDATED: 'lyricaligner:lyrics-updated',
});
const getPublicConfig = () => ({
	enabled: isEnabled(),
	interceptApi: interceptApiEnabled(),
	autoBestLyrics: autoBestLyricsEnabled(),
	enSyllables: enSyllablesEnabled(),
	bestMatchPriority: getBestMatchPriority(),
	priorityOrder: getPriorityOrder(),
	amllEnabled: amllEnabled(),
	crossPlatformEnabled: crossPlatformEnabled(),
	localOnnxEnabled: localOnnxEnabled(),
	cacheAlignEnabled: cacheAlignEnabled(),
	localOnnxVariant: getOnnxModelVariant(),
	timingCacheLimit: getTimingCacheLimit(),
});
const emitLyricAlignerEvent = (name, detail = {}) => {
	const payload = {
		version: PLUGIN_VERSION,
		apiVersion: API_VERSION,
		timestamp: Date.now(),
		...detail,
	};
	const makeEvent = () => {
		if (typeof CustomEvent === 'function') {
			return new CustomEvent(name, { detail: payload, bubbles: true });
		}
		const ev = new Event(name);
		try { ev.detail = payload; } catch (_) {}
		return ev;
	};
	try {
		if (typeof document !== 'undefined' && typeof document.dispatchEvent === 'function') {
			document.dispatchEvent(makeEvent());
		} else if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
			window.dispatchEvent(makeEvent());
		}
	} catch (_) {}
};
const BEST_MATCH_SOURCES = ['official', 'amll', 'qq', 'kugou'];
const BEST_MATCH_LABELS = {
	official: '网易云音乐',
	amll: 'AMLLDB',
	qq: 'QQ 音乐',
	kugou: '酷狗音乐',
};
const getBestMatchPriority = () => {
	const v = String(readSetting('best-match-priority', 'amll') || '').trim();
	return BEST_MATCH_SOURCES.includes(v) ? v : 'amll';
};
const setBestMatchPriority = (val) => {
	const next = BEST_MATCH_SOURCES.includes(val) ? val : 'amll';
	writeSetting('best-match-priority', next);
	runtimeState.onPriorityChange?.();
	emitLyricAlignerEvent(LA_EVENTS.CONFIG_CHANGED, {
		key: 'bestMatchPriority',
		value: next,
		shouldReloadLyrics: true,
		config: getPublicConfig(),
	});
	document.dispatchEvent(new Event('rnp-lyric-format-changed'));
};
const DEFAULT_PRIORITY_ORDER = ['official', 'amll', 'kugou', 'qq', 'aligner'];
const PRIORITY_LABELS = {
	official: '网易云音乐',
	amll: 'AMLLDB',
	qq: 'QQ 音乐',
	kugou: '酷狗音乐',
	aligner: 'LyricAligner',
};
const normalizePriorityOrder = (raw) => {
	const list = Array.isArray(raw)
		? raw
		: String(raw ?? '').split(',').map((s) => s.trim()).filter(Boolean);
	const out = [];
	for (const item of list) {
		const key = String(item ?? '').trim();
		if (DEFAULT_PRIORITY_ORDER.includes(key) && !out.includes(key)) out.push(key);
	}
	for (const fallback of DEFAULT_PRIORITY_ORDER) {
		if (!out.includes(fallback)) out.push(fallback);
	}
	return out;
};
const getPriorityOrder = () => normalizePriorityOrder(
	readSetting('priority-order', DEFAULT_PRIORITY_ORDER.join(','))
);
const setPriorityOrder = (nextOrder) => {
	const normalized = normalizePriorityOrder(nextOrder);
	writeSetting('priority-order', normalized.join(','));
	runtimeState.onPriorityChange?.();
	emitLyricAlignerEvent(LA_EVENTS.CONFIG_CHANGED, {
		key: 'priorityOrder',
		value: normalized,
		shouldReloadLyrics: true,
		config: getPublicConfig(),
	});
	document.dispatchEvent(new Event('rnp-lyric-format-changed'));
	return normalized;
};

const openExternalUrl = (url) => {
	if (typeof betterncm !== 'undefined' && typeof betterncm?.ncm?.openUrl === 'function') {
		betterncm.ncm.openUrl(url);
	} else if (typeof betterncm !== 'undefined' && typeof betterncm?.app?.exec === 'function') {
		betterncm.app.exec(url);
	} else {
		window.open?.(url, '_blank');
	}
};

module.exports = {
	STORAGE_PREFIX,
	MODEL_COMMIT_SHA,
	ASSET_SHA256,
	GITHUB_CHINA_MIRRORS,
	buildMirrorDownloadUrls,
	DEFAULT_ONNX_MODEL_URLS,
	DEFAULT_ONNX_PRON_URL,
	AUDIO_EXT_PATTERN,
	CJK_CHAR_PATTERN,
	MAX_SONG_YRC_CACHE,
	DEFAULT_TIMING_CACHE_LIMIT,
	MIN_TIMING_CACHE_LIMIT,
	MAX_TIMING_CACHE_LIMIT,
	TIMING_CACHE_LIMIT_OPTIONS,
	MIN_LINE_LENGTH_MS,
	MAX_LINE_LENGTH_MS,
	EMIT_EVERY_N_LINES,
	EMIT_INTERVAL_MS,
	PLUGIN_VERSION,
	API_VERSION,
	TIMING_CACHE_VERSION,
	timingPrefix,
	LA_EVENTS,
	BEST_MATCH_SOURCES,
	BEST_MATCH_LABELS,
	DEFAULT_PRIORITY_ORDER,
	PRIORITY_LABELS,
	runtimeState,
	readSetting,
	writeSetting,
	isEnabled,
	getStore,
	getUnencryptedLocalPath,
	songYrcCache,
	setSongYrcCache,
	showStatus,
	onlineEnabled,
	predictEnabled,
	interceptApiEnabled,
	amllEnabled,
	crossPlatformEnabled,
	autoBestLyricsEnabled,
	enSyllablesEnabled,
	localOnnxEnabled,
	cacheAlignEnabled,
	getTimingCacheLimit,
	getOnnxModelVariant,
	getDefaultOnnxModelUrl,
	getOnnxModelUrl,
	getOnnxPronUrl,
	getPublicConfig,
	emitLyricAlignerEvent,
	getBestMatchPriority,
	setBestMatchPriority,
	normalizePriorityOrder,
	getPriorityOrder,
	setPriorityOrder,
	openExternalUrl,
};

		},
		"./lyric-utils.js": (require, module, exports) => {
'use strict';

const {
	CJK_CHAR_PATTERN,
	enSyllablesEnabled,
} = require('./config');
const {
	splitEnglishWordToSyllables,
	getEnSyllableWeight,
} = require('./phoneme-tables');

const extractAlignableText = (rawText) => {
	const text = String(rawText ?? '').replace(/[\x00-\x1f\x7f]/g, '').trim();
	if (!text || text.length > 300) {
		return '';
	}
	if (!/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u1100-\u11ff\u3130-\u318fA-Za-z\u00C0-\u024F]/.test(text)) {
		return '';
	}
	return text;
};

const METADATA_ROLE_PART = '(?:作词|作詞|填词|词|作曲|曲|词曲|编曲|編曲|制作人|制作|监制|策划|企划|统筹|出品|发行|推广|宣传|文案|视觉|封面|演唱|原唱|翻唱|主唱|歌|唄|歌唱|和声|和声编写|伴唱|配唱|人声|录音|录音师|录音室|混音|混音师|混音室|母带|后期|吉他|电吉他|木吉他|贝斯|鼓|打击乐|键盘|钢琴|弦乐|小提琴|大提琴|古筝|二胡|笛子|琵琶|萨克斯|音乐总监|音乐制作|版权|翻译|校对|时间轴|歌词制作|LRC制作|字幕|鸣谢|专辑|歌名|曲名|OP|SP|ISRC|BPM|コーラス|ギター|ベース|ドラム|キーボード|ピアノ|ミックス|マスタリング|Lyrics?|Lyricist|Music|Composer|Composed|Arranger|Arranged|Producer|Produced|Written|Vocals?|Singer|Artist|Mix(?:ed|ing)?|Master(?:ed|ing)?|Record(?:ed|ing)?|Guitar|Bass|Drums?|Piano|Keyboard|Strings?|Chorus|Backing|Director|Label|Publisher|Album|Title|Song|Track)';
const METADATA_COLON_RE = new RegExp(`^${METADATA_ROLE_PART}(?:\\s*[\\/／、・,&＆+]\\s*${METADATA_ROLE_PART})*\\s*[:：]`, 'i');
const METADATA_BY_RE = /^(?:lyrics|music|composed|arranged|produced|written|mixed|mastered|performed|sung|vocals?)\s+by\b/i;
const METADATA_NOTICE_RE = /(?:纯音乐.*请欣赏|没有填词的纯音乐|未经著作权人许可|不得翻唱.*翻录|版权所有|all\s+rights\s+reserved|copyright\s*[©(])/i;
const METADATA_INSTRUMENTAL_RE = /^(?:pure\s*music|instrumental|inst\.?)$/i;
const METADATA_END_RE = /^[-—–=~～·•*\s]*(?:end|fin|完|终|終)[-—–=~～·•*\s]*$/i;
const METADATA_PLATFORM_RE = /^(?:网易云音乐|QQ音乐|酷狗音乐|酷我音乐|虾米音乐|咪咕音乐)(?:\s*[:：\-—–·|]|$)/i;
const METADATA_SECTION_RE = /^(?:\[[^\]]{1,24}\]|【[^】]{1,24}】|\([^)]{1,24}\)|（[^）]{1,24}）)$/;
const METADATA_SECTION_WORD_RE = /(?:intro|verse|chorus|pre-?chorus|bridge|outro|interlude|hook|solo|rap|instrumental|music|break|refrain|coda|前奏|间奏|尾奏|主歌|副歌|桥段|过门|独奏|吉他|钢琴|萨克斯|念白|旁白|合声|合唱|伴奏)/i;

const normalizeMetaMatch = (val) => String(val ?? '').toLowerCase().replace(/\s+/g, '');

const isMetadataLyricLine = (rawText, opts = {}) => {
	const text = String(rawText ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
	if (!text) return true;
	if (METADATA_COLON_RE.test(text)) return true;
	if (METADATA_BY_RE.test(text)) return true;
	if (METADATA_NOTICE_RE.test(text)) return true;
	if (METADATA_INSTRUMENTAL_RE.test(text)) return true;
	if (METADATA_END_RE.test(text)) return true;
	if (METADATA_PLATFORM_RE.test(text)) return true;
	if (METADATA_SECTION_RE.test(text) && METADATA_SECTION_WORD_RE.test(text)) return true;

	const idx = Number.isInteger(opts?.idx) ? opts.idx : -1;
	const timeMs = Number(opts?.timeMs ?? 0);
	const songName = String(opts?.songName ?? '').trim();
	const artist = String(opts?.artist ?? '').trim();
	if (songName && ((idx >= 0 && idx <= 2) || timeMs <= 5000)) {
		const normLine = normalizeMetaMatch(text);
		const normSong = normalizeMetaMatch(songName);
		if (normSong && normLine === normSong) return true;
		const parts = text.split(/\s*[-—–/|]\s*/).map(normalizeMetaMatch).filter(Boolean);
		if (normSong && parts.length === 2 && artist) {
			const artistVariants = [normalizeMetaMatch(artist)];
			for (const seg of artist.split(/\s*[\/／、,&＆]\s*/)) {
				const n = normalizeMetaMatch(seg);
				if (n && !artistVariants.includes(n)) artistVariants.push(n);
			}
			const [a, b] = parts;
			if ((a === normSong && artistVariants.includes(b)) || (b === normSong && artistVariants.includes(a))) {
				return true;
			}
		}
	}
	return false;
};

const FR_COMMON_WORD_RE = /\b(?:je|tu|il|elle|nous|vous|ils|elles|le|la|les|un|une|des|du|de|et|ou|mais|pour|dans|sur|avec|sans|pas|plus|qui|que|mon|ton|son|ma|ta|sa|mes|tes|ses|c'est|j'ai|n'est|est|suis|être|avoir|amour|cœur|nuit|jour|toujours|jamais|merci)\b/gi;
const FR_DIACRITIC_RE = /[àâäæçéèêëîïôœùûüÿ]/i;
const isRapLine = (text, lengthMs) => {
	const raw = String(text ?? '');
	const len = Number(lengthMs) || 0;
	if (!raw || len < 800) return false;
	const durSec = Math.max(0.8, len / 1000);
	const words = raw.match(/[A-Za-z\u00C0-\u024F]+(?:'[A-Za-z\u00C0-\u024F]+)*/g) || [];
	const cjk = raw.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g) || [];
	return (words.length / durSec) >= 4.2 || (cjk.length / durSec) >= 6.8;
};

const detectSongLanguage = (lines) => {
	let kanaCount = 0;
	let hangulCount = 0;
	let frScore = 0;
	let hasCjk = false;
	let hasLatin = false;
	if (Array.isArray(lines)) {
		for (let i = 0; i < lines.length; i++) {
			const line = lines[i];
			const t = String(line?.originalLyric ?? '');
			if (isMetadataLyricLine(t, { idx: i, timeMs: Number(line?.time ?? 0) })) continue;
			const kana = t.match(/[\u3040-\u30ff]/g);
			if (kana) kanaCount += kana.length;
			const hangul = t.match(/[\uac00-\ud7af]/g);
			if (hangul) hangulCount += hangul.length;
			if (!hasCjk && /[\u3400-\u9fff]/.test(t)) hasCjk = true;
			if (/[A-Za-z\u00C0-\u024F]/.test(t)) {
				hasLatin = true;
				if (FR_DIACRITIC_RE.test(t)) frScore += 2;
				const frWords = t.match(FR_COMMON_WORD_RE);
				if (frWords) frScore += frWords.length;
			}
		}
	}
	if (hangulCount >= 2 && hangulCount >= kanaCount) return 'ko';
	if (kanaCount >= 2) return 'ja';
	if (hasCjk) return 'zh';
	if (hasLatin && frScore >= 2) return 'fr';
	if (hasLatin) return 'en';
	return 'auto';
};

const orderLineIndicesForAlignment = (total, startIndex = 0) => {
	const count = Math.max(0, Math.floor(Number(total) || 0));
	if (count === 0) return [];
	const start = ((Math.floor(Number(startIndex) || 0) % count) + count) % count;
	const order = [];
	for (let i = 0; i < count; i += 1) {
		order.push((start + i) % count);
	}
	return order;
};

const formatWordText = (word) => String(word ?? '').replace(/\(/g, '（');

const buildAlignedLineSpans = (originalText, alignedChars, { expandEnSyllables } = {}) => {
	const raw = String(originalText ?? '');
	if (!Array.isArray(alignedChars) || alignedChars.length === 0) return null;
	const shouldExpandEn = expandEnSyllables !== undefined ? Boolean(expandEnSyllables) : enSyllablesEnabled();

	const hasCharOffsets = alignedChars.every(
		(item) => Number.isFinite(Number(item?.start_char)) && Number.isFinite(Number(item?.end_char))
	);
	if (hasCharOffsets) {
		const spans = [];
		let cursor = 0;
		let leadingPrefix = '';
		for (let i = 0; i < alignedChars.length; i += 1) {
			const item = alignedChars[i];
			const sc = Math.max(cursor, Math.min(raw.length, Math.floor(Number(item.start_char))));
			const ec = Math.max(sc, Math.min(raw.length, Math.floor(Number(item.end_char))));
			if (ec <= sc) continue;
			const gap = raw.slice(cursor, sc);
			const piece = raw.slice(sc, ec);
			const startMs = Math.max(0, Math.round(Number(item.start_ms) || 0));
			const endMs = Math.max(startMs + 1, Math.round(Number(item.end_ms) || startMs + 1));
			const isStandaloneEnWord = shouldExpandEn
				&& (sc === 0 || !/[A-Za-z]/.test(raw[sc - 1]))
				&& (ec === raw.length || !/[A-Za-z]/.test(raw[ec]))
				&& /^[A-Za-z]+(?:'[A-Za-z]+)*$/.test(piece);
			const sylParts = isStandaloneEnWord ? splitEnglishWordToSyllables(piece) : null;
			if (sylParts && sylParts.length > 1 && (endMs - startMs) >= sylParts.length) {
				const weights = sylParts.map((p) => getEnSyllableWeight(p));
				const totalW = weights.reduce((acc, v) => acc + v, 0) || 1;
				const totalDur = endMs - startMs;
				let accW = 0;
				let prevEnd = startMs;
				for (let pIdx = 0; pIdx < sylParts.length; pIdx += 1) {
					const part = sylParts[pIdx];
					const pStart = pIdx === 0
						? startMs
						: Math.min(endMs - (sylParts.length - pIdx), prevEnd);
					accW += weights[pIdx];
					const rawEnd = pIdx === sylParts.length - 1
						? endMs
						: Math.round(startMs + totalDur * (accW / totalW));
					const pEnd = Math.max(pStart + 1, Math.min(endMs - (sylParts.length - 1 - pIdx), rawEnd));
					prevEnd = pEnd;
					if (pIdx === 0) {
						if (spans.length === 0) {
							leadingPrefix += gap;
							spans.push({ time: pStart, duration: pEnd - pStart, word: leadingPrefix + part });
							leadingPrefix = '';
						} else {
							spans[spans.length - 1].word += gap;
							spans.push({ time: pStart, duration: pEnd - pStart, word: part });
						}
					} else {
						spans.push({ time: pStart, duration: pEnd - pStart, word: part });
					}
				}
			} else if (spans.length === 0) {
				leadingPrefix += gap;
				spans.push({
					time: startMs,
					duration: endMs - startMs,
					word: leadingPrefix + piece,
				});
				leadingPrefix = '';
			} else {
				spans[spans.length - 1].word += gap;
				spans.push({
					time: startMs,
					duration: endMs - startMs,
					word: piece,
				});
			}
			cursor = ec;
		}
		if (spans.length > 0 && cursor < raw.length) {
			spans[spans.length - 1].word += raw.slice(cursor);
		}
		return spans.length ? spans : null;
	}

	const chars = Array.from(raw);
	const spans = [];
	let alignedIdx = 0;
	let leadingPrefix = '';

	for (let i = 0; i < chars.length; i += 1) {
		const ch = chars[i];
		const isCjk = /[\u3400-\u9fff]/.test(ch);
		if (isCjk && alignedIdx < alignedChars.length) {
			const item = alignedChars[alignedIdx];
			const startMs = Math.max(0, Math.round(Number(item.start_ms) || 0));
			const endMs = Math.max(startMs + 1, Math.round(Number(item.end_ms) || startMs + 1));
			spans.push({
				time: startMs,
				duration: endMs - startMs,
				word: leadingPrefix + ch,
			});
			leadingPrefix = '';
			alignedIdx += 1;
		} else if (spans.length > 0) {
			spans[spans.length - 1].word += ch;
		} else {
			leadingPrefix += ch;
		}
	}

	return spans.length ? spans : null;
};

const buildHubertFaYrc = (lines, alignedByIndex) => {
	if (!Array.isArray(lines) || lines.length === 0) return '';
	const rows = [];
	for (let i = 0; i < lines.length; i += 1) {
		const line = lines[i];
		if (!line || line.isInterlude || !line.originalLyric) continue;
		const lineTime = Math.max(0, Math.round(Number(line.time) || 0));
		const nextLine = lines[i + 1];
		const fallbackDuration = Math.max(
			1,
			Math.round(
				Number(line.duration) > 0
					? Number(line.duration)
					: (nextLine ? Number(nextLine.time) - lineTime : 4000)
			)
		);

		const aligned = alignedByIndex.get(i);
		if (Array.isArray(aligned) && aligned.length > 0) {
			const spans = buildAlignedLineSpans(line.originalLyric, aligned);
			if (spans && spans.length > 0) {
				const firstStart = spans[0].time;
				const lineStart = Math.min(lineTime, firstStart);
				const lastSpan = spans[spans.length - 1];
				const lineDuration = Math.max(1, (lastSpan.time + lastSpan.duration) - lineStart);
				const encoded = spans
					.map((s) => `(${s.time},${s.duration},0)${formatWordText(s.word)}`)
					.join('');
				rows.push(`[${lineStart},${lineDuration}]${encoded}`);
				continue;
			}
		}

		const safeText = formatWordText(line.originalLyric);
		rows.push(`[${lineTime},${fallbackDuration}](${lineTime},${fallbackDuration},0)${safeText}`);
	}
	return rows.join('\n');
};

const parseSimpleLrc = (rawLrc) => {
	const raw = String(rawLrc ?? '').trim();
	if (!raw) return [];
	const offsetMatch = raw.match(/\[offset\s*:\s*(-?\d+)\s*\]/i);
	const offsetMs = offsetMatch ? Number(offsetMatch[1]) || 0 : 0;
	const tagRe = /\[(\d+):(\d+)(?:[.:](\d+))?\]/g;
	const rows = new Map();
	for (const line of raw.split(/\r?\n/)) {
		const matches = [...line.matchAll(tagRe)];
		if (!matches.length) continue;
		const text = line.replace(tagRe, '').trim();
		for (const m of matches) {
			const fracMs = m[3] ? Math.round(Number('0.' + m[3]) * 1000) : 0;
			const rawT = Number(m[1]) * 60000 + Number(m[2]) * 1000 + fracMs;
			const t = Math.max(0, Math.round(rawT - offsetMs));
			if (Number.isFinite(t) && t >= 0) {
				if (text || !rows.has(t)) rows.set(t, text);
			}
		}
	}
	const times = [...rows.keys()].sort((a, b) => a - b);
	const kept = [];
	for (let i = 0; i < times.length; i++) {
		const t = times[i];
		const text = rows.get(t);
		const nextT = times[i + 1];
		if (text) {
			kept.push({ time: t, text });
		} else if (nextT !== undefined && (nextT - t) > 5000 && kept.length > 0 && kept[kept.length - 1].text) {
			kept.push({ time: t, text: '' });
		}
	}
	const lines = [];
	for (let i = 0; i < kept.length; i++) {
		const cur = kept[i];
		if (!cur.text) continue;
		const next = kept[i + 1];
		lines.push({
			time: cur.time,
			duration: next !== undefined ? Math.max(1, next.time - cur.time) : 4000,
			originalLyric: cur.text,
		});
	}
	return lines;
};

module.exports = {
	FR_DIACRITIC_RE,
	extractAlignableText,
	isMetadataLyricLine,
	isRapLine,
	detectSongLanguage,
	orderLineIndicesForAlignment,
	formatWordText,
	buildAlignedLineSpans,
	buildHubertFaYrc,
	parseSimpleLrc,
};

		},
		"./main.js": (require, module, exports) => {
'use strict';

const {
	STORAGE_PREFIX,
	PLUGIN_VERSION,
	API_VERSION,
	LA_EVENTS,
	runtimeState,
	songYrcCache,
	showStatus,
	autoBestLyricsEnabled,
	localOnnxEnabled,
	buildMirrorDownloadUrls,
	getPublicConfig,
	emitLyricAlignerEvent,
	getBestMatchPriority,
	setBestMatchPriority,
	getPriorityOrder,
	setPriorityOrder,
} = require('./config');
const { splitEnglishWordToSyllables } = require('./phoneme-tables');
const {
	isMetadataLyricLine,
	isRapLine,
	detectSongLanguage,
} = require('./lyric-utils');
const {
	predictLineAlignment,
	estimateLocalTempos,
	calibrateLineWithAudioEnvelope,
} = require('./phoneme-predict');
const {
	getCacheStats,
	listCachedSongs,
	deleteCachedSong,
	clearLegacyCache,
	clearCacheByCategory,
	clearAllTimingStorage,
	trimTimingCacheToLimit,
	waitForTimingCacheReady,
} = require('./cache');
const {
	amllTtmlCache,
	parseTtmlToYrcPayload,
	fetchAmllTtmlLyrics,
} = require('./sources/amll');
const {
	externalPlatformCache,
	bytesToHex,
	scoreExternalTrackCandidate,
} = require('./sources/external-common');
const {
	decryptKrcBytes,
	parseKrcToYrcPayload,
	fetchKugouKrcLyrics,
} = require('./sources/kugou');
const {
	decryptQrcHex,
	parseQrcToYrcPayload,
	des3QrcTransform,
	fetchQqQrcLyrics,
} = require('./sources/qq');
const {
	scoreWordLyricCandidate,
	selectBestWordLyricCandidate,
	resolveBestWordLyric,
	checkLyricSourceAvailability,
	checkAllLyricSourcesAvailability,
} = require('./sources/best-match');
const {
	skippedWordLyricSongs,
	notifyExternalWordLyrics,
	alignLyrics,
} = require('./aligner');
const {
	injectYrcIntoApiResponse,
	installApiInterceptors,
	resetInterceptState,
} = require('./api-intercept');
const { showWelcomeModal } = require('./ui/welcome');
const { registerSettingsPanel } = require('./ui/settings');
const { resampleTo16kMono, computeLogMelWindow } = require('./neri/mel');
const { parsePronBin } = require('./neri/pron');
const { ctcForceAlign } = require('./neri/ctc-align');
const { createNeriEngine, defaultNeriEngine } = require('./neri/engine');
const {
	getLocalOnnxStatus,
	subscribeLocalOnnxStatus,
	refreshLocalOnnxCacheStatus,
	sha256Hex,
	importLocalOnnxAsset,
	initLocalOnnxEngine,
	clearLocalOnnxCache,
	decodeAudioTo16kMono,
} = require('./neri/browser-loader');

runtimeState.onPriorityChange = () => {
	skippedWordLyricSongs.clear();
	resetInterceptState();
};

// best-match.js has already loaded and captured baseFetch before patching fetch/XHR.
installApiInterceptors();

window.rnpLyricAlignerBridge = {
	version: PLUGIN_VERSION,
	apiVersion: API_VERSION,
	EVENTS: LA_EVENTS,
	getConfig: getPublicConfig,
	alignLyrics,
	notifyExternalWordLyrics,
	getPriorityOrder,
	setPriorityOrder,
	isAutoBestEnabled: autoBestLyricsEnabled,
	getBestMatchPriority,
	setBestMatchPriority,
	scoreWordLyricCandidate,
	selectBestWordLyricCandidate,
	resolveBestWordLyric,
	showWelcomeModal,
	predictLineAlignment,
	estimateLocalTempos,
	calibrateLineWithAudioEnvelope,
	splitEnglishWordToSyllables,
	isMetadataLyricLine,
	isRapLine,
	detectSongLanguage,
	injectYrcIntoApiResponse,
	parseTtmlToYrcPayload,
	fetchAmllTtmlLyrics,
	decryptKrcBytes,
	parseKrcToYrcPayload,
	decryptQrcHex,
	parseQrcToYrcPayload,
	des3QrcTransform,
	bytesToHex,
	scoreExternalTrackCandidate,
	fetchKugouKrcLyrics,
	fetchQqQrcLyrics,
	checkLyricSourceAvailability,
	checkAllLyricSourcesAvailability,
	clearLegacyCache,
	getCacheStats,
	listCachedSongs,
	deleteCachedSong,
	clearCacheByCategory,
	trimTimingCacheToLimit,
	waitForTimingCacheReady,
	neri: {
		resampleTo16kMono,
		computeLogMelWindow,
		parsePronBin,
		ctcForceAlign,
		createNeriEngine,
		defaultNeriEngine,
		getLocalOnnxStatus,
		subscribeLocalOnnxStatus,
		refreshLocalOnnxCacheStatus,
		sha256Hex,
		importLocalOnnxAsset,
		initLocalOnnxEngine,
		clearLocalOnnxCache,
		decodeAudioTo16kMono,
		buildMirrorDownloadUrls,
	},
	clearCache: () => {
		runtimeState.stopStream();
		showStatus('缓存已清空');
		songYrcCache.clear();
		amllTtmlCache.clear();
		externalPlatformCache.clear();
		clearAllTimingStorage();
		emitLyricAlignerEvent(LA_EVENTS.CACHE_CLEARED, {
			scope: 'all',
			shouldReloadLyrics: true,
		});
	},
};

emitLyricAlignerEvent(LA_EVENTS.READY, { config: getPublicConfig() });
document.dispatchEvent(new Event('rnp-lyric-format-changed'));
window.setTimeout(() => {
	if (!window.currentLyrics?.contributors?.lyricSource?.externalAligner) {
		document.dispatchEvent(new Event('rnp-lyric-format-changed'));
	}
}, 1000);
if (typeof document !== 'undefined' && document.body && typeof window.setTimeout === 'function') {
	window.setTimeout(() => {
		showWelcomeModal(false);
	}, 1200);
}
if (localOnnxEnabled() && typeof window?.setTimeout === 'function') {
	window.setTimeout(() => {
		initLocalOnnxEngine({ allowDownload: false }).catch(() => {});
	}, 1000);
}

registerSettingsPanel();

		},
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
		"./neri/browser-loader.js": (require, module, exports) => {
'use strict';

// Clean-room MIT browser-side loader & IndexedDB cache for bundled onnxruntime-web (WASM) + Neri ONNX assets.
const {
	ASSET_SHA256,
	buildMirrorDownloadUrls,
	localOnnxEnabled,
	getOnnxModelVariant,
	getDefaultOnnxModelUrl,
	getOnnxModelUrl,
	getOnnxPronUrl,
	readSetting,
	writeSetting,
} = require('../config');
const { audioBuffer, mixChannels } = require('./audio');
const { defaultNeriEngine } = require('./engine');
const { startWorker } = require('./worker-client');

const DB_NAME = 'lyric-aligner-onnx-cache';
const DB_VERSION = 2;
const STORE_NAME = 'blobs';
const KEY_MODEL = 'model';
const KEY_PRON = 'pron-v1';
const getModelCacheKey = (variant = getOnnxModelVariant()) => (variant === 'fp32' ? 'model-fp32-v1' : 'model-int8-v1');
const VALID_CACHE_KEYS = new Set(['model-int8-v1', 'model-fp32-v1', 'pron-v1']);
const MAX_CACHE_ENTRY_BYTES = 16 * 1024 * 1024;
const getLocalModelFilenames = (variant = getOnnxModelVariant()) => (
	variant === 'fp32'
		? ['nla-t-v3-fp32.onnx', 'model.onnx']
		: ['nla-t-v3-int8.onnx', 'model.onnx']
);

const SHA256_K = new Uint32Array([
	0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
	0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
	0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
	0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
	0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
	0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
	0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
	0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const sha256PureJs = (bytes) => {
	const len = bytes.byteLength;
	const bitLen = len * 8;
	const paddedLen = Math.ceil((len + 9) / 64) * 64;
	const buf = new Uint8Array(paddedLen);
	buf.set(bytes, 0);
	buf[len] = 0x80;
	const view = new DataView(buf.buffer);
	const hi = Math.floor(bitLen / 0x100000000);
	const lo = bitLen >>> 0;
	view.setUint32(paddedLen - 8, hi, false);
	view.setUint32(paddedLen - 4, lo, false);

	let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
	let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
	const w = new Uint32Array(64);
	const ror = (x, n) => (x >>> n) | (x << (32 - n));

	for (let off = 0; off < paddedLen; off += 64) {
		for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(off + i * 4, false);
		for (let i = 16; i < 64; i += 1) {
			const s0 = ror(w[i - 15], 7) ^ ror(w[i - 15], 18) ^ (w[i - 15] >>> 3);
			const s1 = ror(w[i - 2], 17) ^ ror(w[i - 2], 19) ^ (w[i - 2] >>> 10);
			w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
		}
		let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
		for (let i = 0; i < 64; i += 1) {
			const S1 = ror(e, 6) ^ ror(e, 11) ^ ror(e, 25);
			const ch = (e & f) ^ (~e & g);
			const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
			const S0 = ror(a, 2) ^ ror(a, 13) ^ ror(a, 22);
			const maj = (a & b) ^ (a & c) ^ (b & c);
			const temp2 = (S0 + maj) >>> 0;
			h = g; g = f; f = e; e = (d + temp1) >>> 0;
			d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
		}
		h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
		h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
	}
	return [h0, h1, h2, h3, h4, h5, h6, h7].map((x) => x.toString(16).padStart(8, '0')).join('');
};

const sha256Hex = async (raw) => {
	const bytes = toUint8(raw) || new Uint8Array(0);
	const subtle = (typeof crypto !== 'undefined' && crypto?.subtle)
		|| (typeof globalThis !== 'undefined' && globalThis?.crypto?.subtle);
	if (subtle && typeof subtle.digest === 'function') {
		try {
			const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
			const digest = await subtle.digest('SHA-256', copy);
			return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
		} catch (_) {}
	}
	return sha256PureJs(bytes);
};

const memCache = new Map();
const statusListeners = new Set();
let initPromise = null;
let loadedVariant = '';
let activeWorker = null;
const resetEngine = () => {
	activeWorker = null;
	loadedVariant = '';
	defaultNeriEngine.configure({ runMel: null, pronBuffer: null });
};
let status = {
	backend: 'none',
	workerError: '',
	state: 'idle',
	variant: getOnnxModelVariant(),
	hasModel: false,
	hasPron: false,
	ortLoaded: false,
	message: '未加载',
};

const emitStatus = (patch = {}) => {
	status = { ...status, ...patch };
	const snapshot = { ...status };
	if (patch.state && typeof betterncm !== 'undefined' && betterncm?.fs?.writeFileText) {
		try {
			const { state, backend, variant, workerError, message } = snapshot;
			const report = { time: new Date().toISOString(), warmupMs: snapshot.warmupMs, state, backend, variant, workerHost: snapshot.workerHost, workerError, message };
			Promise.resolve(betterncm.fs.writeFileText('LyricAligner-status.json', JSON.stringify(report))).catch(() => {});
		} catch (_) {}
	}
	for (const fn of statusListeners) {
		try {
			fn(snapshot);
		} catch (_) {}
	}
	return snapshot;
};

// Frequent analysis updates stay in memory and never write song data to disk.
const setAnalysisProgress = analysis => {
	if (analysis || status.analysis) emitStatus({ analysis });
};

const getLocalOnnxStatus = () => ({ ...status });

const subscribeLocalOnnxStatus = (fn) => {
	if (typeof fn !== 'function') return () => {};
	statusListeners.add(fn);
	try {
		fn(getLocalOnnxStatus());
	} catch (_) {}
	return () => statusListeners.delete(fn);
};

const openCacheDb = () => new Promise((resolve, reject) => {
	if (typeof indexedDB === 'undefined' || !indexedDB?.open) {
		resolve(null);
		return;
	}
	try {
		const req = indexedDB.open(DB_NAME, DB_VERSION);
		req.onupgradeneeded = () => {
			const db = req.result;
			if (!db.objectStoreNames.contains(STORE_NAME)) {
				db.createObjectStore(STORE_NAME);
			} else {
				try {
					const store = req.transaction.objectStore(STORE_NAME);
					if (typeof store.getAllKeys === 'function') {
						const kReq = store.getAllKeys();
						kReq.onsuccess = () => {
							for (const k of (kReq.result || [])) {
								if (!VALID_CACHE_KEYS.has(String(k))) {
									try { store.delete(k); } catch (_) {}
								}
							}
						};
					}
				} catch (_) {}
			}
		};
		req.onsuccess = () => resolve(req.result);
		req.onblocked = () => resolve(null);
		req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
	} catch (err) {
		reject(err);
	}
});

const toUint8 = (data) => {
	if (!data) return null;
	if (data instanceof Uint8Array) return data;
	if (data instanceof ArrayBuffer) return new Uint8Array(data);
	if (ArrayBuffer.isView(data)) {
		return new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
	}
	// Cross-realm ArrayBuffer (e.g. Node vm context)
	if (typeof data.byteLength === 'number' && data.byteLength > 0) {
		try {
			return new Uint8Array(data);
		} catch (_) {}
	}
	return null;
};

const cacheGet = async (key) => {
	try {
		const db = await openCacheDb();
		if (!db) return memCache.get(key) || null;
		return await new Promise((resolve, reject) => {
			const tx = db.transaction(STORE_NAME, 'readonly');
			const req = tx.objectStore(STORE_NAME).get(key);
			req.onsuccess = () => {
				db.close();
				resolve(toUint8(req.result));
			};
			req.onerror = () => {
				db.close();
				reject(req.error || new Error('IndexedDB get failed'));
			};
		});
	} catch (_) {
		return memCache.get(key) || null;
	}
};

const cachePut = async (key, raw) => {
	if (!VALID_CACHE_KEYS.has(key)) return false;
	const bytes = toUint8(raw);
	if (!bytes || !bytes.byteLength || bytes.byteLength > MAX_CACHE_ENTRY_BYTES) return false;
	memCache.set(key, bytes);
	try {
		const db = await openCacheDb();
		if (!db) return true;
		return await new Promise((resolve, reject) => {
			const tx = db.transaction(STORE_NAME, 'readwrite');
			const store = tx.objectStore(STORE_NAME);
			const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
			const req = store.put(copy, key);
			req.onsuccess = () => {
				try {
					if (typeof store.getAllKeys === 'function') {
						const kReq = store.getAllKeys();
						kReq.onsuccess = () => {
							for (const k of (kReq.result || [])) {
								if (!VALID_CACHE_KEYS.has(String(k))) {
									try { store.delete(k); } catch (_) {}
								}
							}
							db.close();
							resolve(true);
						};
						kReq.onerror = () => {
							db.close();
							resolve(true);
						};
						return;
					}
				} catch (_) {}
				db.close();
				resolve(true);
			};
			req.onerror = () => {
				db.close();
				reject(req.error || new Error('IndexedDB put failed'));
			};
		});
	} catch (_) {
		return true;
	}
};

const cacheHas = async (key) => {
	if (memCache.has(key)) return true;
	const hit = await cacheGet(key);
	return Boolean(hit && hit.byteLength > 0);
};

const cacheDelete = async (key) => {
	memCache.delete(key);
	try {
		const db = await openCacheDb();
		if (!db) return;
		await new Promise((resolve) => {
			const tx = db.transaction(STORE_NAME, 'readwrite');
			const req = tx.objectStore(STORE_NAME).delete(key);
			req.onsuccess = () => {
				db.close();
				resolve();
			};
			req.onerror = () => {
				db.close();
				resolve();
			};
		});
	} catch (_) {}
};

const cacheClear = async () => {
	memCache.clear();
	try {
		const db = await openCacheDb();
		if (!db) return;
		await new Promise((resolve) => {
			const tx = db.transaction(STORE_NAME, 'readwrite');
			const req = tx.objectStore(STORE_NAME).clear();
			req.onsuccess = () => {
				db.close();
				resolve();
			};
			req.onerror = () => {
				db.close();
				resolve();
			};
		});
	} catch (_) {}
};

const refreshLocalOnnxCacheStatus = async () => {
	const variant = getOnnxModelVariant();
	const modelKey = getModelCacheKey(variant);
	const [hasModel, hasPron] = await Promise.all([
		cacheHas(modelKey),
		cacheHas(KEY_PRON),
	]);
	const ortLoaded = true;
	const ready = defaultNeriEngine.isReady() && loadedVariant === variant;
	const variantLabel = variant === 'fp32' ? '标准版' : '轻量版';
	if (status.variant === variant && (status.state === 'loading' || status.state === 'error')) {
		return emitStatus({ hasModel, hasPron, ortLoaded });
	}
	if (ready) {
		return emitStatus({ state: 'ready', variant, hasModel, hasPron, ortLoaded, message: `${variantLabel}模型已就绪，播放时自动逐字对齐` });
	}
	let message = `点击「下载 / 加载」自动获取${variantLabel}模型与发音词典`;
	if (hasModel && hasPron) message = `${variantLabel}模型和发音词典已就绪，点击「下载 / 加载」即可启用`;
	else if (hasModel) message = `已缓存${variantLabel}模型，点击「下载 / 加载」获取发音词典`;
	else if (hasPron) message = `已缓存发音词典，点击「下载 / 加载」获取${variantLabel}模型`;
	return emitStatus({
		state: status.state === 'loading' ? 'loading' : 'idle',
		variant,
		hasModel,
		hasPron,
		ortLoaded,
		message,
	});
};

const safeHost = (url) => {
	try {
		return new URL(url).host || url;
	} catch (_) {
		return String(url ?? '').slice(0, 48);
	}
};

const LOCAL_MODELS_DIR = 'LyricAligner-models';
const LOCAL_MODEL_FILENAMES = ['nla-t-v3-int8.onnx', 'nla-t-v3-fp32.onnx', 'model.onnx'];
const LOCAL_PRON_FILENAMES = ['nla-pron-v3.bin', 'pron.bin'];

const readBetterncmLocalBinary = async (relPath) => {
	if (typeof betterncm === 'undefined' || !betterncm?.fs) return null;
	try {
		if (typeof betterncm.fs.exists === 'function') {
			const ok = await betterncm.fs.exists(relPath);
			if (!ok) return null;
		}
		if (typeof betterncm.fs.readFile === 'function') {
			const data = await betterncm.fs.readFile(relPath);
			if (!data) return null;
			if (typeof data.arrayBuffer === 'function') {
				const buf = await data.arrayBuffer();
				const bytes = toUint8(buf);
				return (bytes && bytes.byteLength > 0) ? bytes : null;
			}
			const bytes = toUint8(data);
			return (bytes && bytes.byteLength > 0) ? bytes : null;
		}
	} catch (_) {}
	return null;
};

const readLocalAssetFromBetterNcm = async (candidates, validate) => {
	for (const name of candidates) {
		const bytes = await readBetterncmLocalBinary(`${LOCAL_MODELS_DIR}/${name}`);
		if (bytes && bytes.byteLength > 0 && (!validate || validate(bytes))) {
			return { name, bytes };
		}
	}
	return null;
};

const looksLikeHtml = (bytes) => {
	if (!bytes || bytes.byteLength < 6) return false;
	const head = String.fromCharCode(...Array.from(bytes.subarray(0, 16))).trimStart().toLowerCase();
	return head.startsWith('<!doc') || head.startsWith('<html') || head.startsWith('<head') || head.startsWith('<body');
};

const looksLikeJsonError = (bytes) => {
	if (!bytes || !bytes.byteLength) return false;
	const limit = Math.min(bytes.byteLength, 32);
	for (let i = 0; i < limit; i += 1) {
		const c = bytes[i];
		if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) continue;
		return c === 0x7b || c === 0x5b; // '{' or '['
	}
	return false;
};

const isValidOnnxModelBytes = (bytes, { minBytes = 500 * 1024 } = {}) => (
	Boolean(bytes)
	&& bytes.byteLength >= minBytes
	&& !looksLikeHtml(bytes)
	&& !looksLikeJsonError(bytes)
);

const downloadFromCandidateUrls = async (candidates, fetchImpl, { validate, expectedSha256 = '', label = '资源', allowText = false, connectTimeoutMs = 15000, stallTimeoutMs = 30000 } = {}) => {
	const fn = fetchImpl || (typeof fetch === 'function' ? fetch : null);
	if (!Array.isArray(candidates) || !candidates.length) throw new Error(`未配置${label} URL`);
	const wantedHash = String(expectedSha256 || '').trim().toLowerCase();

	const errors = [];
	if (fn) {
		for (const cand of candidates) {
			const host = safeHost(cand);
			emitStatus({ state: 'loading', message: `正在下载${label} (${host})…` });
			const controller = typeof AbortController === 'function' ? new AbortController() : null;
			let timer = (controller && typeof setTimeout === 'function' && connectTimeoutMs > 0)
				? setTimeout(() => controller.abort(), connectTimeoutMs)
				: null;
			const resetTimer = (ms) => {
				if (timer !== null && typeof clearTimeout === 'function') clearTimeout(timer);
				timer = (controller && typeof setTimeout === 'function' && ms > 0)
					? setTimeout(() => controller.abort(), ms)
					: null;
			};
			try {
				const resp = await fn(cand, {
					cache: 'no-store',
					...(controller ? { signal: controller.signal } : {}),
				});
				if (!resp || !resp.ok) {
					errors.push(`${host}: HTTP ${resp?.status ?? 'error'}`);
					continue;
				}
				let bytes = null;
				if (resp.body && typeof resp.body.getReader === 'function') {
					const total = Number(resp.headers?.get?.('content-length') || 0);
					const reader = resp.body.getReader();
					const chunks = [];
					let received = 0;
					let lastProgressAt = 0;
					while (true) {
						resetTimer(stallTimeoutMs);
						const { done, value } = await reader.read();
						if (done) break;
						const chunk = toUint8(value);
						if (chunk && chunk.byteLength > 0) {
							chunks.push(chunk);
							received += chunk.byteLength;
							const now = Date.now();
							if (now - lastProgressAt >= 250) {
								lastProgressAt = now;
								const gotMb = (received / 1048576).toFixed(1);
								emitStatus({
									state: 'loading',
									message: total > 0
										? `正在下载${label} (${gotMb} / ${(total / 1048576).toFixed(1)} MB)…`
										: `正在下载${label} (${gotMb} MB)…`,
								});
							}
						}
					}
					const merged = new Uint8Array(received);
					let offset = 0;
					for (const ch of chunks) {
						merged.set(ch, offset);
						offset += ch.byteLength;
					}
					bytes = merged;
				} else {
					resetTimer(180000);
					const buf = await resp.arrayBuffer();
					bytes = toUint8(buf);
				}
				if (!bytes || !bytes.byteLength) {
					errors.push(`${host}: 返回空文件`);
					continue;
				}
				if (looksLikeHtml(bytes) || (!allowText && looksLikeJsonError(bytes)) || (typeof validate === 'function' && !validate(bytes))) {
					errors.push(`${host}: 返回无效内容`);
					continue;
				}
				if (wantedHash) {
					const actualHash = await sha256Hex(bytes);
					if (actualHash !== wantedHash) {
						errors.push(`${host}: SHA-256 校验失败`);
						continue;
					}
				}
				return bytes;
			} catch (err) {
				errors.push(err?.name === 'AbortError'
					? `${host}: 超时`
					: `${host}: ${err?.message || '连接失败'}`);
			} finally {
				if (timer !== null && typeof clearTimeout === 'function') clearTimeout(timer);
			}
		}
	} else {
		errors.push('无可用 fetch');
	}

	throw new Error(`${label}下载失败（已尝试 ${candidates.length} 个源）：${errors.slice(0, 3).join(' | ')}`);
};

const downloadBinary = async (url, fetchImpl, opts = {}) => (
	downloadFromCandidateUrls(buildMirrorDownloadUrls(url), fetchImpl, opts)
);

const isValidPronMagic = (bytes) => (
	Boolean(bytes)
	&& bytes.byteLength >= 8
	&& bytes[0] === 0x4e // N
	&& bytes[1] === 0x50 // P
	&& bytes[2] === 0x52 // R
	&& bytes[3] === 0x31 // 1
);

const importLocalOnnxAsset = async (kind, arrayBuffer) => {
	const bytes = toUint8(arrayBuffer);
	if (!bytes || !bytes.byteLength) {
		throw new Error('文件内容为空');
	}
	if (bytes.byteLength > MAX_CACHE_ENTRY_BYTES) {
		throw new Error('文件体积超过 16 MB 上限');
	}
	if (kind === KEY_PRON && !isValidPronMagic(bytes)) {
		throw new Error('发音表格式无效（需要 NPR1 / nla-pron-v3.bin）');
	}
	if (kind !== KEY_MODEL && kind !== 'pron') {
		throw new Error(`未知资源类型: ${kind}`);
	}
	const targetKey = kind === KEY_MODEL ? getModelCacheKey(getOnnxModelVariant()) : KEY_PRON;
	await cachePut(targetKey, bytes);
	writeSetting(`manual-${targetKey}`, '1');
	await refreshLocalOnnxCacheStatus();
	if (localOnnxEnabled() && (await cacheHas(getModelCacheKey(getOnnxModelVariant()))) && (await cacheHas(KEY_PRON))) {
		await initLocalOnnxEngine({ allowDownload: false });
	}
	return getLocalOnnxStatus();
};

const initLocalOnnxEngine = ({ forceDownload = false, allowDownload = true, verifySha256, fetchImpl, wasmPaths, variant } = {}) => {
	if (initPromise) return initPromise;
	const activeVariant = variant === 'fp32' ? 'fp32' : (variant === 'int8' ? 'int8' : getOnnxModelVariant());
	const modelKey = getModelCacheKey(activeVariant);
	const variantLabel = activeVariant === 'fp32' ? '标准版模型' : '轻量版模型';
	const hasCustomModelUrl = Boolean(String(readSetting('onnx-model-url', '') || '').trim()) && !(variant && variant !== getOnnxModelVariant());
	const hasCustomPronUrl = Boolean(String(readSetting('onnx-pron-url', '') || '').trim());
	const isManualModel = !forceDownload && readSetting(`manual-${modelKey}`, '') === '1';
	const isManualPron = !forceDownload && readSetting(`manual-${KEY_PRON}`, '') === '1';
	const enforceModelHash = typeof verifySha256 === 'boolean' ? verifySha256 : (!fetchImpl && !hasCustomModelUrl);
	const enforcePronHash = typeof verifySha256 === 'boolean' ? verifySha256 : (!fetchImpl && !hasCustomPronUrl);
	initPromise = (async () => {
		try {
			if (allowDownload) {
				emitStatus({ state: 'loading', warmupMs: null, workerError: '', variant: activeVariant, message: `正在准备${variantLabel}…` });
			}
			const minModelBytes = fetchImpl ? 4 : 500 * 1024;
			const expectedModelHash = enforceModelHash ? ASSET_SHA256[activeVariant] : '';
			const expectedPronHash = enforcePronHash ? ASSET_SHA256.pron : '';
			const cachedModelHash = isManualModel ? '' : expectedModelHash;
			const cachedPronHash = isManualPron ? '' : expectedPronHash;

			let modelBytes = forceDownload ? null : await cacheGet(modelKey);
			if (modelBytes && (!isValidOnnxModelBytes(modelBytes, { minBytes: minModelBytes })
				|| (cachedModelHash && (await sha256Hex(modelBytes)) !== cachedModelHash))) {
				await cacheDelete(modelKey);
				modelBytes = null;
			}
			if (!modelBytes || !modelBytes.byteLength) {
				const localModel = forceDownload ? null : await readLocalAssetFromBetterNcm(
					getLocalModelFilenames(activeVariant),
					(b) => isValidOnnxModelBytes(b, { minBytes: minModelBytes }),
				);
				if (localModel && (!expectedModelHash || (await sha256Hex(localModel.bytes)) === expectedModelHash)) {
					modelBytes = localModel.bytes;
					writeSetting(`manual-${modelKey}`, '');
					await cachePut(modelKey, modelBytes);
					emitStatus({ state: 'loading', variant: activeVariant, hasModel: true, message: `已找到本地${variantLabel}` });
				} else if (!allowDownload) {
					emitStatus({ state: 'idle', variant: activeVariant });
					await refreshLocalOnnxCacheStatus();
					return false;
				} else {
					const modelUrl = (variant && variant !== getOnnxModelVariant())
						? getDefaultOnnxModelUrl(activeVariant)
						: getOnnxModelUrl();
					if (!modelUrl) {
						emitStatus({ state: 'error', variant: activeVariant, hasModel: false, message: '请先导入模型文件，或在下方填写下载地址' });
						return false;
					}
					modelBytes = await downloadBinary(modelUrl, fetchImpl, {
						label: variantLabel,
						validate: (b) => isValidOnnxModelBytes(b, { minBytes: minModelBytes }),
						expectedSha256: expectedModelHash,
					});
					writeSetting(`manual-${modelKey}`, '');
					await cachePut(modelKey, modelBytes);
				}
			}
			emitStatus({ variant: activeVariant, hasModel: true });

			let pronBytes = forceDownload ? null : await cacheGet(KEY_PRON);
			if (pronBytes && (!isValidPronMagic(pronBytes)
				|| (cachedPronHash && (await sha256Hex(pronBytes)) !== cachedPronHash))) {
				await cacheDelete(KEY_PRON);
				pronBytes = null;
			}
			if (!pronBytes || !pronBytes.byteLength) {
				const localPron = forceDownload ? null : await readLocalAssetFromBetterNcm(LOCAL_PRON_FILENAMES, isValidPronMagic);
				if (localPron && (!expectedPronHash || (await sha256Hex(localPron.bytes)) === expectedPronHash)) {
					pronBytes = localPron.bytes;
					writeSetting(`manual-${KEY_PRON}`, '');
					await cachePut(KEY_PRON, pronBytes);
					emitStatus({ state: 'loading', variant: activeVariant, hasPron: true, message: '已找到本地发音词典' });
				} else if (!allowDownload) {
					emitStatus({ state: 'idle', variant: activeVariant });
					await refreshLocalOnnxCacheStatus();
					return false;
				} else {
					const pronUrl = getOnnxPronUrl();
					pronBytes = await downloadBinary(pronUrl, fetchImpl, {
						label: '发音词典',
						validate: isValidPronMagic,
						expectedSha256: expectedPronHash,
					});
					writeSetting(`manual-${KEY_PRON}`, '');
					await cachePut(KEY_PRON, pronBytes);
				}
			}
			emitStatus({ variant: activeVariant, hasPron: true, ortLoaded: true, state: 'loading', message: '正在启动对齐引擎…' });
			let worker;
			for (let attempt = 1; attempt <= 2; attempt++) {
				try {
					worker = await startWorker(wasmPaths, modelBytes, pronBytes, err => {
						if (!activeWorker || activeWorker !== worker) return;
						resetEngine();
						emitStatus({ state: 'error', backend: 'none', workerHost: '', workerError: err.message,
							message: 'Worker 已停止，已停用模型推理。可手动重试。' });
					}, () => {
						emitStatus({ state: 'loading', message: `正在后台预热${variantLabel}…` });
					});
					break;
				} catch (err) {
					const workerError = String(err?.message || err);
					if (attempt === 1) {
						emitStatus({ state: 'loading', workerError, message: 'Worker 启动失败，正在重试（2/2）…' });
						if (typeof setTimeout === 'function') await new Promise(resolve => setTimeout(resolve, 300));
						continue;
					}
					resetEngine();
					// Only explicit model parse errors justify evicting cached weights.
					const corrupt = /protobuf parsing failed|invalid protobuf|failed to parse (?:the )?model/i.test(workerError);
					if (corrupt) await cacheDelete(modelKey);
					emitStatus({ state: 'error', backend: 'none', workerHost: '', workerError, hasModel: !corrupt,
						message: corrupt ? '模型文件损坏，已自动清理缓存，请重新加载。'
							: 'Worker 两次启动失败，已停用模型推理。仍可使用音素预测和外部歌词源。' });
					return false;
				}
			}
			defaultNeriEngine.configure({ worker, runMel: null, pronBuffer: null });
			activeWorker = worker;
			loadedVariant = activeVariant;
			emitStatus({
				state: 'ready',
				backend: 'worker',
				workerError: '',
				workerHost: worker.host,
				warmupMs: worker.warmupMs,
				variant: activeVariant,
				hasModel: true,
				hasPron: true,
				ortLoaded: true,
				message: `${variantLabel}已就绪，播放时自动逐字对齐`,
			});
			return true;
		} catch (err) {
			emitStatus({
				state: 'error',
				variant: activeVariant,
				message: err?.message ? `模型加载失败：${err.message}` : '模型加载失败',
			});
			return false;
		} finally {
			initPromise = null;
		}
	})();
	return initPromise;
};

const clearLocalOnnxCache = async () => {
	await cacheClear();
	resetEngine();
	return emitStatus({
		state: 'idle',
		backend: 'none', workerHost: '', workerError: '', warmupMs: null, analysis: null,
		variant: getOnnxModelVariant(),
		hasModel: false,
		hasPron: false,
		message: '模型缓存已清空',
	});
};

const decodeAudioChannels = async (arrayBuffer, consume = false) => {
	const Ctx = (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext))
		|| (typeof AudioContext !== 'undefined' ? AudioContext : null);
	// Decoding does not need an output device. Let the browser's audio
	// decoder resample to 16 kHz without opening a playback stream.
	const Offline = typeof window !== 'undefined' && (window.OfflineAudioContext || window.webkitOfflineAudioContext);
	let ctx;
	if (Offline) {
		try { ctx = new Offline(1, 1, 16000); } catch (_) {}
	}
	if (!ctx) {
		if (!Ctx) throw new Error('当前环境不支持 AudioContext 解码');
		try { ctx = new Ctx({ sampleRate: 16000 }); }
		catch (_) { ctx = new Ctx(); }
	}
	try {
		const audioBuf = await ctx.decodeAudioData(audioBuffer(arrayBuffer, consume));
		const planes = Array.from({ length: audioBuf.numberOfChannels || 1 }, (_, c) => audioBuf.getChannelData(c));
		return { planes, sampleRate: audioBuf.sampleRate };
	} finally {
		try {
			await ctx.close?.();
		} catch (_) {}
	}
};

// Keep the public, non-consuming helper compatible with existing callers.
const decodeAudioTo16kMono = async bytes => {
	const { planes, sampleRate } = await decodeAudioChannels(bytes);
	return mixChannels(planes, sampleRate);
};

module.exports = {
	setAnalysisProgress,
	decodeAudioChannels,
	getLocalOnnxStatus,
	subscribeLocalOnnxStatus,
	refreshLocalOnnxCacheStatus,
	sha256Hex,
	importLocalOnnxAsset,
	initLocalOnnxEngine,
	clearLocalOnnxCache,
	decodeAudioTo16kMono,
};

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
		"./neri/worker-client.js": (require, module, exports) => {
'use strict';

// Inlined by scripts/bundle.cjs so BetterNCM only needs to load main.js.
const workerCode = "/* LyricAligner — standalone BetterNCM plugin.\n * Single-side word-by-word lyric aligner powered by on-device Neri ONNX WASM,\n * frontend phoneme prediction, and AMLL/QQ/Kugou sources via window.rnpLyricAlignerBridge.\n */\n(() => {\n\t'use strict';\n\n\tconst __modules = {\n\t\t\"./neri/audio.js\": (require, module, exports) => {\n'use strict';\n\nconst { SR, resampleTo16kMono } = require('./mel');\n\n// Only consume buffers owned by this decode operation. A view can share its\n// backing store with unrelated bytes, so isolate a partial range first.\nconst audioBuffer = (data, consume = false) => {\n\tconst buffer = data.buffer || data;\n\tconst offset = data.byteOffset || 0;\n\tif (consume && !offset && data.byteLength === buffer.byteLength) return buffer;\n\treturn buffer.slice(offset, offset + data.byteLength);\n};\n\nconst decodeUcBuffer = (data, consume = false) => {\n\tif (!data) return null;\n\tconst bytes = new Uint8Array(audioBuffer(data, consume));\n\tfor (let i = 0; i < bytes.length; i++) bytes[i] ^= 0xa3;\n\treturn bytes.buffer;\n};\n\n// Decoded channels belong to this job. Reuse the first plane for the mix.\nconst mixChannels = (planes, sampleRate) => {\n\tconst mono = planes[0];\n\tif (planes.length > 1) {\n\t\tfor (let c = 1; c < planes.length; c++) {\n\t\t\tconst channel = planes[c];\n\t\t\tfor (let i = 0; i < mono.length; i++) mono[i] += channel[i];\n\t\t}\n\t\tconst scale = 1 / planes.length;\n\t\tfor (let i = 0; i < mono.length; i++) mono[i] *= scale;\n\t}\n\treturn sampleRate === SR ? mono : resampleTo16kMono(mono, sampleRate, 1);\n};\n\nmodule.exports = { audioBuffer, decodeUcBuffer, mixChannels };\n\n\t\t},\n\t\t\"./neri/ctc-align.js\": (require, module, exports) => {\n'use strict';\n\n// Clean-room MIT CTC Viterbi forced aligner for 50 fps [T, 128] outputs\n// (columns 0..126 are IPA logits with blank=0, column 127 is voicing log-odds).\nconst DEFAULT_NUM_CLASSES = 127;\nconst DEFAULT_STRIDE = 128;\nconst DEFAULT_FRAME_MS = 20;\nconst NEG_INF = -1e30;\n\nconst logSoftmaxFrames = (rawOut, frameCount, numClasses = DEFAULT_NUM_CLASSES, stride = DEFAULT_STRIDE) => {\n\tconst T = Math.max(0, Math.floor(frameCount));\n\tconst out = new Float32Array(T * numClasses);\n\tfor (let t = 0; t < T; t += 1) {\n\t\tconst srcBase = t * stride;\n\t\tconst dstBase = t * numClasses;\n\t\tlet maxVal = -Infinity;\n\t\tfor (let c = 0; c < numClasses; c += 1) {\n\t\t\tconst v = rawOut[srcBase + c];\n\t\t\tif (v > maxVal) maxVal = v;\n\t\t}\n\t\tlet sumExp = 0;\n\t\tfor (let c = 0; c < numClasses; c += 1) {\n\t\t\tsumExp += Math.exp(rawOut[srcBase + c] - maxVal);\n\t\t}\n\t\tconst logZ = maxVal + Math.log(sumExp > 0 ? sumExp : 1);\n\t\tfor (let c = 0; c < numClasses; c += 1) {\n\t\t\tout[dstBase + c] = rawOut[srcBase + c] - logZ;\n\t\t}\n\t}\n\treturn out;\n};\n\nconst ctcForceAlign = (\n\trawOut,\n\tunits,\n\t{\n\t\tlineStartMs = 0,\n\t\tframeCount,\n\t\tframeMs = DEFAULT_FRAME_MS,\n\t\tnumClasses = DEFAULT_NUM_CLASSES,\n\t\tstride = DEFAULT_STRIDE,\n\t\thasVoicingCol = true,\n\t} = {},\n) => {\n\tif (!rawOut || !Array.isArray(units) || units.length === 0) return [];\n\tconst maxFrames = Math.floor(rawOut.length / stride);\n\tconst T = Math.min(maxFrames, frameCount > 0 ? Math.floor(frameCount) : maxFrames);\n\tif (T <= 0) return [];\n\n\tconst activeUnits = units.filter((u) => u && Array.isArray(u.phones) && u.phones.length > 0);\n\tif (activeUnits.length === 0) return [];\n\n\t// Build CTC state sequence: [blank, p0, blank, p1, blank, ...]\n\tconst states = [0];\n\tconst stateUnit = [-1];\n\tfor (let u = 0; u < activeUnits.length; u += 1) {\n\t\tconst phones = activeUnits[u].phones;\n\t\tfor (let p = 0; p < phones.length; p += 1) {\n\t\t\tconst id = phones[p];\n\t\t\tif (id <= 0 || id >= numClasses) continue;\n\t\t\tstates.push(id);\n\t\t\tstateUnit.push(u);\n\t\t\tstates.push(0);\n\t\t\tstateUnit.push(-1);\n\t\t}\n\t}\n\tconst S = states.length;\n\tif (S <= 1) return [];\n\n\t// If audio is shorter than minimum required CTC frames, return empty\n\tlet minRequired = 0;\n\tfor (let s = 1; s < S; s += 2) {\n\t\tminRequired += 1;\n\t\tif (s + 2 < S && states[s] === states[s + 2]) minRequired += 1;\n\t}\n\tif (T < minRequired) return [];\n\n\tconst logProbs = logSoftmaxFrames(rawOut, T, numClasses, stride);\n\tconst backptr = new Uint8Array(T * S);\n\tlet prevDp = new Float32Array(S);\n\tlet currDp = new Float32Array(S);\n\tprevDp.fill(NEG_INF);\n\tprevDp[0] = logProbs[states[0]];\n\tif (S > 1) prevDp[1] = logProbs[states[1]];\n\n\tfor (let t = 1; t < T; t += 1) {\n\t\tconst lpBase = t * numClasses;\n\t\tconst bpBase = t * S;\n\t\tcurrDp.fill(NEG_INF);\n\n\t\tfor (let s = 0; s < S; s += 1) {\n\t\t\tlet best = prevDp[s];\n\t\t\tlet choice = 0; // stay\n\t\t\tif (s > 0 && prevDp[s - 1] > best) {\n\t\t\t\tbest = prevDp[s - 1];\n\t\t\t\tchoice = 1; // from s-1\n\t\t\t}\n\t\t\tif (s > 1 && states[s] !== 0 && states[s] !== states[s - 2] && prevDp[s - 2] > best) {\n\t\t\t\tbest = prevDp[s - 2];\n\t\t\t\tchoice = 2; // skip blank\n\t\t\t}\n\t\t\tif (best > NEG_INF * 0.5) {\n\t\t\t\tcurrDp[s] = best + logProbs[lpBase + states[s]];\n\t\t\t\tbackptr[bpBase + s] = choice;\n\t\t\t}\n\t\t}\n\n\t\tconst swap = prevDp;\n\t\tprevDp = currDp;\n\t\tcurrDp = swap;\n\t}\n\n\tlet endState = S - 1;\n\tif (S > 1 && prevDp[S - 2] > prevDp[S - 1]) {\n\t\tendState = S - 2;\n\t}\n\tif (prevDp[endState] <= NEG_INF * 0.5) return [];\n\n\tconst path = new Int32Array(T);\n\tlet cur = endState;\n\tfor (let t = T - 1; t >= 0; t -= 1) {\n\t\tpath[t] = cur;\n\t\tif (t > 0) {\n\t\t\tcur -= backptr[t * S + cur];\n\t\t}\n\t}\n\n\t// Collect first/last frame per active unit\n\tconst unitStart = new Int32Array(activeUnits.length).fill(-1);\n\tconst unitEnd = new Int32Array(activeUnits.length).fill(-1);\n\tfor (let t = 0; t < T; t += 1) {\n\t\tconst u = stateUnit[path[t]];\n\t\tif (u >= 0) {\n\t\t\tif (unitStart[u] < 0) unitStart[u] = t;\n\t\t\tunitEnd[u] = t;\n\t\t}\n\t}\n\n\t// Voicing-guided trim for final unit trailing silence\n\tif (hasVoicingCol && stride > numClasses) {\n\t\tconst lastIdx = activeUnits.length - 1;\n\t\tif (unitStart[lastIdx] >= 0) {\n\t\t\tlet f1 = unitEnd[lastIdx];\n\t\t\twhile (f1 > unitStart[lastIdx] && rawOut[f1 * stride + numClasses] < 0) {\n\t\t\t\tf1 -= 1;\n\t\t\t}\n\t\t\tunitEnd[lastIdx] = f1;\n\t\t}\n\t}\n\n\tconst maxMs = lineStartMs + T * frameMs;\n\tconst spans = [];\n\tlet prevEndMs = lineStartMs;\n\tfor (let u = 0; u < activeUnits.length; u += 1) {\n\t\tif (unitStart[u] < 0) continue;\n\t\tconst f0 = unitStart[u];\n\t\tconst f1 = Math.max(f0, unitEnd[u]);\n\t\tlet sMs = Math.round(lineStartMs + f0 * frameMs);\n\t\tlet eMs = Math.round(lineStartMs + (f1 + 1) * frameMs);\n\t\tif (sMs < prevEndMs) sMs = prevEndMs;\n\t\tif (eMs < sMs + frameMs) eMs = Math.min(maxMs, sMs + frameMs);\n\t\tif (eMs <= sMs) eMs = sMs + 1;\n\t\tprevEndMs = eMs;\n\t\tspans.push({\n\t\t\tstart_char: activeUnits[u].start_char,\n\t\t\tend_char: activeUnits[u].end_char,\n\t\t\tstart_ms: sMs,\n\t\t\tend_ms: eMs,\n\t\t});\n\t}\n\n\t// Gentle bridging: extend each non-final unit's end toward next start only when gap is small (<= 160ms)\n\tfor (let i = 0; i < spans.length - 1; i += 1) {\n\t\tconst gap = spans[i + 1].start_ms - spans[i].end_ms;\n\t\tif (gap > 0 && gap <= 160) {\n\t\t\tspans[i].end_ms = spans[i + 1].start_ms;\n\t\t}\n\t}\n\n\treturn spans;\n};\n\nmodule.exports = {\n\tDEFAULT_NUM_CLASSES,\n\tDEFAULT_STRIDE,\n\tDEFAULT_FRAME_MS,\n\tlogSoftmaxFrames,\n\tctcForceAlign,\n};\n\n\t\t},\n\t\t\"./neri/engine.js\": (require, module, exports) => {\n'use strict';\n\n// Clean-room MIT in-process Neri ONNX lyric alignment engine.\nconst {\n\tSR,\n\tMELS,\n\tWIN_FRAMES,\n\tOUT_FRAMES,\n\tFRAME_MS,\n\tresampleTo16kMono,\n\tcomputeLogMelWindow,\n} = require('./mel');\nconst { audioBuffer, decodeUcBuffer, mixChannels } = require('./audio');\nconst { parsePronBin } = require('./pron');\nconst { ctcForceAlign } = require('./ctc-align');\n\nconst WIN_SAMPLES = 20 * SR; // 320,000 samples (20s)\nconst HOP_SAMPLES = 16 * SR; // 256,000 samples (16s), 2s edge crop on overlap\nconst CROP_FRAMES = 100; // 2s @ 50 fps\n\nconst normalizeRms = (pcm16k, targetRms = 0.1, maxGain = 20) => {\n\tconst n = pcm16k ? pcm16k.length : 0;\n\tif (!n) return pcm16k;\n\tlet sumSq = 0;\n\tfor (let i = 0; i < n; i += 1) {\n\t\tconst v = pcm16k[i];\n\t\tsumSq += v * v;\n\t}\n\tconst rms = Math.sqrt(sumSq / n);\n\tif (rms <= 1e-5) return pcm16k;\n\tconst gain = Math.min(maxGain, targetRms / (rms + 1e-6));\n\tif (Math.abs(gain - 1) < 0.02) return pcm16k;\n\tconst out = new Float32Array(n);\n\tfor (let i = 0; i < n; i += 1) out[i] = pcm16k[i] * gain;\n\treturn out;\n};\n\nconst createNeriEngine = ({ runMel = null, pronBuffer = null } = {}) => {\n\tlet backend = null;\n\tlet melRunner = typeof runMel === 'function' ? runMel : null;\n\tlet pronDict = pronBuffer ? parsePronBin(pronBuffer) : null;\n\n\tconst configure = ({ worker = null, runMel: nextRunner, pronBuffer: nextPron, pronDict: nextDict } = {}) => {\n\t\tif (backend && backend !== worker) backend.dispose();\n\t\tbackend = worker;\n\t\tif (nextRunner !== undefined) {\n\t\t\tmelRunner = typeof nextRunner === 'function' ? nextRunner : null;\n\t\t}\n\t\tif (nextDict !== undefined) {\n\t\t\tpronDict = nextDict || null;\n\t\t} else if (nextPron !== undefined) {\n\t\t\tpronDict = nextPron ? parsePronBin(nextPron) : null;\n\t\t}\n\t};\n\n\tconst isReady = () => backend ? backend.isReady() : Boolean(melRunner && pronDict);\n\n\tconst runWindow = async (pcm16k, offsetSamples) => {\n\t\tconst mel = computeLogMelWindow(pcm16k, offsetSamples, WIN_FRAMES);\n\t\tconst raw = await melRunner(mel, [1, MELS, WIN_FRAMES]);\n\t\tif (raw instanceof Float32Array) return raw;\n\t\tif (ArrayBuffer.isView(raw)) return new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4));\n\t\treturn Float32Array.from(raw);\n\t};\n\n\tconst alignLinePcm = async ({ pcm, sampleRate = 48000, channels = 1, lineStartMs = 0, lineLengthMs = 0, text = '', lang = 'zh' }) => {\n\t\tif (!isReady() || !text) return null;\n\t\tconst pcm16k = normalizeRms(resampleTo16kMono(pcm, sampleRate, channels));\n\t\tif (!pcm16k.length) return null;\n\t\tconst units = pronDict.textToUnits(text, lang);\n\t\tif (!units.length) return null;\n\n\t\tconst rawOut = await runWindow(pcm16k, 0);\n\t\tconst estFrames = Math.ceil((lineLengthMs > 0 ? lineLengthMs : (pcm16k.length / SR) * 1000) / FRAME_MS);\n\t\tconst frameCount = Math.max(1, Math.min(OUT_FRAMES, estFrames));\n\t\tconst spans = ctcForceAlign(rawOut, units, { lineStartMs, frameCount, frameMs: FRAME_MS });\n\t\treturn spans.length ? spans : null;\n\t};\n\n\tconst alignFullAudio = async ({ signal, onProgress, planes, pcm, pcm16k: preResampled, sampleRate = SR, channels = 1, lines = [], lang = 'zh' }) => {\n\t\tif (!isReady() || !Array.isArray(lines) || !lines.length) return new Map();\n\t\tif (signal?.aborted) return new Map();\n\t\tonProgress?.({ stage: 'prepare' });\n\t\tconst rawPcm16k = planes ? mixChannels(planes, sampleRate) : (preResampled && typeof preResampled.length === 'number')\n\t\t\t? preResampled\n\t\t\t: resampleTo16kMono(pcm, sampleRate, channels);\n\t\tif (!rawPcm16k.length) return new Map();\n\t\tconst pcm16k = normalizeRms(rawPcm16k);\n\n\t\tconst totalFrames = Math.max(1, Math.ceil((pcm16k.length / SR) * 50));\n\t\tconst stitched = new Float32Array(totalFrames * 128);\n\n\t\tconst total = 1 + Math.ceil(Math.max(0, pcm16k.length - WIN_SAMPLES) / HOP_SAMPLES);\n\t\tconst reportWindow = completed => onProgress?.({ stage: 'inference', completed, total });\n\t\treportWindow(0);\n\t\tif (pcm16k.length <= WIN_SAMPLES) {\n\t\t\tif (typeof setTimeout === 'function') await new Promise(resolve => setTimeout(resolve, 0));\n\t\t\tif (signal?.aborted) return new Map();\n\t\t\tconst wOut = await runWindow(pcm16k, 0);\n\t\t\tstitched.set(wOut.subarray(0, Math.min(wOut.length, stitched.length)));\n\t\t\treportWindow(1);\n\t\t} else {\n\t\t\tlet startSample = 0;\n\t\t\tlet windowIdx = 0;\n\t\t\twhile (startSample < pcm16k.length) {\n\t\t\t\tif (typeof setTimeout === 'function') await new Promise(resolve => setTimeout(resolve, 0));\n\t\t\t\tif (signal?.aborted) return new Map();\n\t\t\t\tconst wOut = await runWindow(pcm16k, startSample);\n\t\t\t\tconst baseFrame = Math.floor(startSample / (SR / 50));\n\t\t\t\tconst skipStart = windowIdx === 0 ? 0 : CROP_FRAMES;\n\t\t\t\tconst isLast = startSample + WIN_SAMPLES >= pcm16k.length;\n\t\t\t\tconst keepEnd = isLast ? OUT_FRAMES : OUT_FRAMES - CROP_FRAMES;\n\t\t\t\tfor (let f = skipStart; f < keepEnd; f += 1) {\n\t\t\t\t\tconst dstF = baseFrame + f;\n\t\t\t\t\tif (dstF >= totalFrames) break;\n\t\t\t\t\tstitched.set(wOut.subarray(f * 128, (f + 1) * 128), dstF * 128);\n\t\t\t\t}\n\t\t\t\treportWindow(windowIdx + 1);\n\t\t\t\tif (isLast) break;\n\t\t\t\tstartSample += HOP_SAMPLES;\n\t\t\t\twindowIdx += 1;\n\t\t\t}\n\t\t}\n\n\t\tonProgress?.({ stage: 'align', total: lines.length });\n\t\tconst results = new Map();\n\t\tfor (let i = 0; i < lines.length; i += 1) {\n\t\t\tconst line = lines[i];\n\t\t\tconst text = String(line?.originalLyric ?? line?.text ?? '').trim();\n\t\t\tif (!text) continue;\n\t\t\tconst startMs = Math.max(0, Number(line?.time ?? line?.start ?? 0));\n\t\t\tconst durMs = Math.max(20, Number(line?.duration ?? line?.length ?? 4000));\n\t\t\tconst f0 = Math.max(0, Math.floor(startMs / FRAME_MS));\n\t\t\tconst f1 = Math.min(totalFrames, Math.ceil((startMs + durMs) / FRAME_MS));\n\t\t\tif (f1 <= f0) continue;\n\t\t\tconst units = pronDict.textToUnits(text, lang);\n\t\t\tif (!units.length) continue;\n\t\t\tconst slice = stitched.subarray(f0 * 128, f1 * 128);\n\t\t\tconst spans = ctcForceAlign(slice, units, {\n\t\t\t\tlineStartMs: startMs,\n\t\t\t\tframeCount: f1 - f0,\n\t\t\t\tframeMs: FRAME_MS,\n\t\t\t});\n\t\t\tif (spans.length) results.set(i, spans);\n\t\t}\n\t\treturn results;\n\t};\n\n\treturn {\n\t\tconfigure,\n\t\tisReady,\n\t\t// Exercise the same FFT, mel filters and ONNX session as real audio.\n\t\tasync warmup() {\n\t\t\tconst output = await runWindow(new Float32Array(WIN_SAMPLES), 0);\n\t\t\tif (output.length !== OUT_FRAMES * 128) throw new Error('模型预热输出尺寸异常');\n\t\t},\n\t\tdecodeCache: async (bytes, signal) => {\n\t\t\tif (!backend) return decodeUcBuffer(bytes);\n\t\t\tconst buffer = audioBuffer(bytes, true);\n\t\t\treturn backend.call('decodeCache', { buffer, signal }, [buffer]);\n\t\t},\n\t\talignLinePcm: args => backend ? backend.call('alignLinePcm', args) : alignLinePcm(args),\n\t\talignFullAudio: args => {\n\t\t\tif (!backend) return alignFullAudio(args);\n\t\t\t// Only the internal decoder hands over ownership. Callers supplying\n\t\t\t// pcm16k or streaming samples may still need them after cancellation.\n\t\t\tconst transfer = args.planes ? [...new Set(args.planes.map(p => p.buffer))] : [];\n\t\t\treturn backend.call('alignFullAudio', args, transfer);\n\t\t},\n\t};\n};\n\nconst defaultNeriEngine = createNeriEngine();\n\nmodule.exports = {\n\tcreateNeriEngine,\n\tdefaultNeriEngine,\n};\n\n\t\t},\n\t\t\"./neri/mel.js\": (require, module, exports) => {\n'use strict';\n\n// Clean-room MIT implementation of 16 kHz mono resampling and 80-band HTK Log-Mel\n// spectrogram matching: SR=16000, HOP=160, N_FFT=512, WIN_LEN=400, MELS=80, fmin=30, fmax=7800.\nconst SR = 16000;\nconst HOP = 160;\nconst N_FFT = 512;\nconst N_BINS = (N_FFT >> 1) + 1; // 257\nconst MELS = 80;\nconst WIN_LEN = 400;\nconst WIN_PAD = (N_FFT - WIN_LEN) >> 1; // 56\nconst STFT_PAD = (N_FFT - HOP) >> 1; // 176\nconst WIN_FRAMES = 2000;\nconst OUT_FRAMES = 1000;\nconst FRAME_MS = 20;\n\nlet cachedHann = null;\nlet cachedMelBank = null;\nlet cachedBitRev = null;\nlet cachedTwCos = null;\nlet cachedTwSin = null;\n\nconst ensureFftTables = () => {\n\tif (cachedBitRev) return;\n\tcachedBitRev = new Uint16Array(N_FFT);\n\tconst bits = 9; // log2(512)\n\tfor (let i = 0; i < N_FFT; i += 1) {\n\t\tlet r = 0;\n\t\tfor (let b = 0; b < bits; b += 1) {\n\t\t\tr = (r << 1) | ((i >> b) & 1);\n\t\t}\n\t\tcachedBitRev[i] = r;\n\t}\n\tcachedTwCos = new Float32Array(N_FFT >> 1);\n\tcachedTwSin = new Float32Array(N_FFT >> 1);\n\tfor (let k = 0; k < (N_FFT >> 1); k += 1) {\n\t\tconst angle = (-2 * Math.PI * k) / N_FFT;\n\t\tcachedTwCos[k] = Math.cos(angle);\n\t\tcachedTwSin[k] = Math.sin(angle);\n\t}\n};\n\nconst fft512InPlace = (re, im) => {\n\tensureFftTables();\n\tfor (let i = 0; i < N_FFT; i += 1) {\n\t\tconst j = cachedBitRev[i];\n\t\tif (j > i) {\n\t\t\tconst tr = re[i];\n\t\t\tre[i] = re[j];\n\t\t\tre[j] = tr;\n\t\t\tconst ti = im[i];\n\t\t\tim[i] = im[j];\n\t\t\tim[j] = ti;\n\t\t}\n\t}\n\tfor (let size = 2; size <= N_FFT; size <<= 1) {\n\t\tconst half = size >> 1;\n\t\tconst step = N_FFT / size;\n\t\tfor (let i = 0; i < N_FFT; i += size) {\n\t\t\tfor (let j = 0; j < half; j += 1) {\n\t\t\t\tconst tw = j * step;\n\t\t\t\tconst wr = cachedTwCos[tw];\n\t\t\t\tconst wi = cachedTwSin[tw];\n\t\t\t\tconst u = i + j;\n\t\t\t\tconst v = u + half;\n\t\t\t\tconst xr = re[v] * wr - im[v] * wi;\n\t\t\t\tconst xi = re[v] * wi + im[v] * wr;\n\t\t\t\tre[v] = re[u] - xr;\n\t\t\t\tim[v] = im[u] - xi;\n\t\t\t\tre[u] += xr;\n\t\t\t\tim[u] += xi;\n\t\t\t}\n\t\t}\n\t}\n};\n\nconst ensureHannWindow = () => {\n\tif (cachedHann) return cachedHann;\n\t// Periodic Hann window matching torch.hann_window(400)\n\tcachedHann = new Float32Array(WIN_LEN);\n\tfor (let n = 0; n < WIN_LEN; n += 1) {\n\t\tcachedHann[n] = 0.5 * (1 - Math.cos((2 * Math.PI * n) / WIN_LEN));\n\t}\n\treturn cachedHann;\n};\n\nconst hzToMel = (f) => 2595 * Math.log10(1 + f / 700);\n\nconst ensureMelBank = () => {\n\tif (cachedMelBank) return cachedMelBank;\n\tconst mMin = hzToMel(30);\n\tconst mMax = hzToMel(7800);\n\tconst edges = new Float64Array(MELS + 2);\n\tfor (let i = 0; i < MELS + 2; i += 1) {\n\t\tedges[i] = mMin + ((mMax - mMin) * i) / (MELS + 1);\n\t}\n\tconst freqs = new Float64Array(N_BINS);\n\tfor (let k = 0; k < N_BINS; k += 1) {\n\t\tfreqs[k] = hzToMel(((SR / 2) * k) / (N_BINS - 1));\n\t}\n\t// Sparse representation for fast matrix multiply\n\tconst bank = new Array(MELS);\n\tfor (let m = 0; m < MELS; m += 1) {\n\t\tconst left = edges[m];\n\t\tconst center = edges[m + 1];\n\t\tconst right = edges[m + 2];\n\t\tconst upDen = center - left;\n\t\tconst downDen = right - center;\n\t\tconst idxs = [];\n\t\tconst wts = [];\n\t\tfor (let k = 0; k < N_BINS; k += 1) {\n\t\t\tconst fm = freqs[k];\n\t\t\tconst up = (fm - left) / upDen;\n\t\t\tconst down = (right - fm) / downDen;\n\t\t\tconst w = Math.min(up, down);\n\t\t\tif (w > 0) {\n\t\t\t\tidxs.push(k);\n\t\t\t\twts.push(w);\n\t\t\t}\n\t\t}\n\t\tbank[m] = {\n\t\t\tidxs: Uint16Array.from(idxs),\n\t\t\twts: Float32Array.from(wts),\n\t\t};\n\t}\n\tcachedMelBank = bank;\n\treturn bank;\n};\n\nconst resampleTo16kMono = (pcm, sampleRate, channels = 1) => {\n\tif (!pcm) return new Float32Array(0);\n\tconst sr = Number(sampleRate) > 0 ? Number(sampleRate) : SR;\n\tconst ch = Math.max(1, Math.floor(Number(channels) || 1));\n\tlet src;\n\tif (pcm instanceof Int16Array) {\n\t\tsrc = pcm;\n\t} else if (pcm instanceof Float32Array) {\n\t\tsrc = pcm;\n\t} else if (pcm instanceof ArrayBuffer) {\n\t\tsrc = new Int16Array(pcm);\n\t} else if (ArrayBuffer.isView(pcm)) {\n\t\tsrc = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.byteLength / 2));\n\t} else {\n\t\treturn new Float32Array(0);\n\t}\n\tconst isI16 = src instanceof Int16Array;\n\tconst scale = isI16 ? 1 / 32768 : 1;\n\tconst nFrames = Math.floor(src.length / ch);\n\tif (nFrames <= 0) return new Float32Array(0);\n\n\tconst mono = new Float32Array(nFrames);\n\tif (ch === 1) {\n\t\tfor (let i = 0; i < nFrames; i += 1) mono[i] = src[i] * scale;\n\t} else {\n\t\tconst inv = scale / ch;\n\t\tfor (let i = 0; i < nFrames; i += 1) {\n\t\t\tlet sum = 0;\n\t\t\tconst base = i * ch;\n\t\t\tfor (let c = 0; c < ch; c += 1) sum += src[base + c];\n\t\t\tmono[i] = sum * inv;\n\t\t}\n\t}\n\n\tif (Math.abs(sr - SR) < 1) return mono;\n\tconst outLen = Math.max(0, Math.round((nFrames * SR) / sr));\n\tif (outLen === 0) return new Float32Array(0);\n\tconst out = new Float32Array(outLen);\n\tconst ratio = sr / SR;\n\tconst last = nFrames - 1;\n\tfor (let i = 0; i < outLen; i += 1) {\n\t\tconst pos = i * ratio;\n\t\tconst i0 = Math.floor(pos);\n\t\tconst i1 = i0 < last ? i0 + 1 : last;\n\t\tconst frac = pos - i0;\n\t\tout[i] = mono[i0] + (mono[i1] - mono[i0]) * frac;\n\t}\n\treturn out;\n};\n\nconst computeLogMelWindow = (pcm16k, offsetSamples = 0, numFrames = WIN_FRAMES) => {\n\tconst frames = Math.max(1, Math.floor(numFrames));\n\tconst out = new Float32Array(MELS * frames);\n\tconst hann = ensureHannWindow();\n\tconst melBank = ensureMelBank();\n\tconst re = new Float32Array(N_FFT);\n\tconst im = new Float32Array(N_FFT);\n\tconst power = new Float32Array(N_BINS);\n\tconst srcLen = pcm16k ? pcm16k.length : 0;\n\n\t// Matches: x_pad = pad(x, (176, 336)); torch.stft(x_pad, 512, 160, 400, hann(400), center=False)\n\tfor (let t = 0; t < frames; t += 1) {\n\t\tre.fill(0);\n\t\tim.fill(0);\n\t\tconst baseInPadded = t * HOP;\n\t\tfor (let n = 0; n < WIN_LEN; n += 1) {\n\t\t\tconst srcIdx = offsetSamples + baseInPadded + WIN_PAD + n - STFT_PAD;\n\t\t\tif (srcIdx >= 0 && srcIdx < srcLen) {\n\t\t\t\tre[WIN_PAD + n] = pcm16k[srcIdx] * hann[n];\n\t\t\t}\n\t\t}\n\t\tfft512InPlace(re, im);\n\t\tfor (let k = 0; k < N_BINS; k += 1) {\n\t\t\tpower[k] = re[k] * re[k] + im[k] * im[k];\n\t\t}\n\t\tfor (let m = 0; m < MELS; m += 1) {\n\t\t\tconst band = melBank[m];\n\t\t\tconst idxs = band.idxs;\n\t\t\tconst wts = band.wts;\n\t\t\tlet acc = 0;\n\t\t\tfor (let j = 0; j < idxs.length; j += 1) {\n\t\t\t\tacc += power[idxs[j]] * wts[j];\n\t\t\t}\n\t\t\tconst clamped = acc > 1e-6 ? acc : 1e-6;\n\t\t\tout[m * frames + t] = (Math.log(clamped) + 4) * 0.25;\n\t\t}\n\t}\n\treturn out;\n};\n\nmodule.exports = {\n\tSR,\n\tHOP,\n\tN_FFT,\n\tMELS,\n\tWIN_LEN,\n\tWIN_FRAMES,\n\tOUT_FRAMES,\n\tFRAME_MS,\n\tresampleTo16kMono,\n\tcomputeLogMelWindow,\n};\n\n\t\t},\n\t\t\"./neri/pron.js\": (require, module, exports) => {\n'use strict';\n\n// Clean-room MIT binary reader for NPR1 pronunciation tables (nla-pron-v3.bin).\nconst DIGIT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];\nconst SMALL_KANA = new Set(['ァ', 'ィ', 'ゥ', 'ェ', 'ォ', 'ャ', 'ュ', 'ョ', 'ヮ', 'ヵ', 'ヶ']);\nconst HAN_CHAR_RE = /[\\u3400-\\u9fff]/;\nconst LATIN_WORD_RE = /[A-Za-z0-9][A-Za-z0-9'’]*/g;\nconst KANA_CHAR_RE = /[\\u3040-\\u30ffー]/;\nconst HA_WORD_NEXT = new Set('じずなるしやらねれげくぐがか');\nconst HE_WORD_NEXT = new Set('やんこ');\n\nconst toKatakanaChar = (ch) => {\n\tconst code = ch.charCodeAt(0);\n\treturn (code >= 0x3041 && code <= 0x3096) ? String.fromCharCode(code + 0x60) : ch;\n};\n\nconst toBytes = (input) => {\n\tif (input instanceof Uint8Array) return input;\n\tif (input instanceof ArrayBuffer) return new Uint8Array(input);\n\tif (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);\n\tif (input && typeof input.byteLength === 'number') {\n\t\tif (input.buffer && typeof input.byteOffset === 'number') {\n\t\t\treturn new Uint8Array(input.buffer, input.byteOffset, input.byteLength);\n\t\t}\n\t\treturn new Uint8Array(input);\n\t}\n\tthrow new TypeError('parsePronBin expects an ArrayBuffer or Uint8Array');\n};\n\nconst readAscii = (bytes, start, len) => {\n\tlet s = '';\n\tfor (let i = 0; i < len; i += 1) s += String.fromCharCode(bytes[start + i]);\n\treturn s;\n};\n\nconst readUtf16Le = (bytes, start, codeUnits) => {\n\tlet s = '';\n\tfor (let i = 0; i < codeUnits; i += 1) {\n\t\tconst p = start + i * 2;\n\t\ts += String.fromCharCode(bytes[p] | (bytes[p + 1] << 8));\n\t}\n\treturn s;\n};\n\nconst decodeLow8Kana = (bytes, start, len) => {\n\tlet s = '';\n\tfor (let i = 0; i < len; i += 1) {\n\t\tconst b = bytes[start + i];\n\t\ts += b === 0 ? '^' : String.fromCharCode(0x3000 | b);\n\t}\n\treturn s;\n};\n\nconst splitMoras = (katakana) => katakana.match(/.[ァィゥェォャュョヮー]*/g) || [];\n\nconst parsePronBin = (buffer) => {\n\tconst bytes = toBytes(buffer);\n\tif (bytes.length < 8) {\n\t\tthrow new Error('NPR1 buffer too small');\n\t}\n\tconst magic = readAscii(bytes, 0, 4);\n\tif (magic !== 'NPR1') {\n\t\tthrow new Error(`Invalid pronunciation table magic: ${magic}`);\n\t}\n\n\tconst view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);\n\tlet pos = 4;\n\n\tconst readU32 = () => {\n\t\tif (pos + 4 > bytes.length) {\n\t\t\tthrow new Error('NPR1 buffer truncated (u32)');\n\t\t}\n\t\tconst v = view.getUint32(pos, true);\n\t\tpos += 4;\n\t\treturn v;\n\t};\n\tconst readBlob = () => {\n\t\tconst len = readU32();\n\t\tif (len > bytes.length - pos) {\n\t\t\tthrow new Error('NPR1 buffer truncated (blob)');\n\t\t}\n\t\tconst start = pos;\n\t\tpos += len;\n\t\treturn { start, len };\n\t};\n\tconst checkCount = (name, value, max) => {\n\t\tif (value > max) {\n\t\t\tthrow new Error(`NPR1 invalid ${name} count: ${value}`);\n\t\t}\n\t\treturn value;\n\t};\n\n\t// --- Chinese section ---\n\tconst numSyl = checkCount('syllable', readU32(), 100000);\n\tconst sylBlob = readBlob();\n\tconst sylTable = new Array(numSyl);\n\tlet sp = sylBlob.start;\n\tconst sylEnd = sylBlob.start + sylBlob.len;\n\tfor (let i = 0; i < numSyl; i += 1) {\n\t\tif (sp >= sylEnd) throw new Error('NPR1 syllable table truncated');\n\t\tconst slen = bytes[sp++];\n\t\tif (sp + slen > sylEnd) throw new Error('NPR1 syllable entry truncated');\n\t\tconst ids = new Uint8Array(slen);\n\t\tfor (let j = 0; j < slen; j += 1) ids[j] = bytes[sp++];\n\t\tsylTable[i] = ids;\n\t}\n\tconst hanCount = 0xA000 - 0x3400;\n\tif (pos + hanCount * 2 > bytes.length) {\n\t\tthrow new Error('NPR1 han table truncated');\n\t}\n\tconst hanTable = new Uint16Array(hanCount);\n\tfor (let i = 0; i < hanCount; i += 1) {\n\t\thanTable[i] = view.getUint16(pos + i * 2, true);\n\t}\n\tpos += hanCount * 2;\n\n\t// --- English section ---\n\tconst numEnWords = checkCount('English word', readU32(), 500000);\n\tconst enWordLens = readBlob();\n\tconst enWordsBlob = readBlob();\n\tconst enPhoneLens = readBlob();\n\tconst enPhonesBlob = readBlob();\n\tif (enWordLens.len < numEnWords || enPhoneLens.len < numEnWords) {\n\t\tthrow new Error('NPR1 English length table truncated');\n\t}\n\n\tconst enWordOffs = new Uint32Array(numEnWords);\n\tconst enPhoneOffs = new Uint32Array(numEnWords);\n\tlet wOff = enWordsBlob.start;\n\tlet pOff = enPhonesBlob.start;\n\tconst wEnd = enWordsBlob.start + enWordsBlob.len;\n\tconst pEnd = enPhonesBlob.start + enPhonesBlob.len;\n\tfor (let i = 0; i < numEnWords; i += 1) {\n\t\tenWordOffs[i] = wOff;\n\t\tenPhoneOffs[i] = pOff;\n\t\twOff += bytes[enWordLens.start + i];\n\t\tpOff += bytes[enPhoneLens.start + i];\n\t\tif (wOff > wEnd || pOff > pEnd) {\n\t\t\tthrow new Error('NPR1 English table out of bounds');\n\t\t}\n\t}\n\n\tconst numSpell = checkCount('spell rule', readU32(), 100000);\n\tconst spellBlob = readBlob();\n\tconst spellRules = new Array(numSpell);\n\tlet rp = spellBlob.start;\n\tconst spellEnd = spellBlob.start + spellBlob.len;\n\tfor (let i = 0; i < numSpell; i += 1) {\n\t\tif (rp >= spellEnd) throw new Error('NPR1 spell rule table truncated');\n\t\tconst klen = bytes[rp++];\n\t\tif (rp + klen >= spellEnd) throw new Error('NPR1 spell rule key truncated');\n\t\tconst key = readAscii(bytes, rp, klen);\n\t\trp += klen;\n\t\tconst vlen = bytes[rp++];\n\t\tif (rp + vlen > spellEnd) throw new Error('NPR1 spell rule value truncated');\n\t\tconst val = Array.from(bytes.subarray(rp, rp + vlen));\n\t\trp += vlen;\n\t\tspellRules[i] = [key, val];\n\t}\n\n\t// --- Japanese Kana section (U+30A0..U+30FF) ---\n\tconst kanaBlob = readBlob();\n\tconst kanaTable = new Array(96);\n\tlet kp = kanaBlob.start;\n\tconst kanaEnd = kanaBlob.start + kanaBlob.len;\n\tfor (let i = 0; i < 96; i += 1) {\n\t\tif (kp >= kanaEnd) throw new Error('NPR1 kana table truncated');\n\t\tconst klen = bytes[kp++];\n\t\tif (kp + klen > kanaEnd) throw new Error('NPR1 kana entry truncated');\n\t\tkanaTable[i] = Array.from(bytes.subarray(kp, kp + klen));\n\t\tkp += klen;\n\t}\n\tconst vowelsBlob = readBlob();\n\tconst vowelSet = new Set(bytes.subarray(vowelsBlob.start, vowelsBlob.start + vowelsBlob.len));\n\tconst jSibBlob = readBlob();\n\tconst jPhone = jSibBlob.len > 0 ? bytes[jSibBlob.start] : -1;\n\tconst sibSet = new Set(bytes.subarray(jSibBlob.start + 1, jSibBlob.start + jSibBlob.len));\n\n\t// --- Japanese Kanji reading table (optional trailing section) ---\n\tconst jaKanjiMap = new Map();\n\tif (pos + 4 <= bytes.length) {\n\t\tconst numJa = checkCount('Japanese kanji', readU32(), 500000);\n\t\tif (numJa > 0 && pos + 4 <= bytes.length) {\n\t\t\tconst jaLenBlob = readBlob();\n\t\t\tconst jaKeyBlob = readBlob();\n\t\t\tconst jaFollowBlob = readBlob();\n\t\t\tconst jaReadLenBlob = readBlob();\n\t\t\tconst jaReadBlob = readBlob();\n\t\t\tconst jaWeightBlob = readBlob();\n\t\t\tif (jaLenBlob.len < numJa || jaReadLenBlob.len < numJa || jaWeightBlob.len < numJa) {\n\t\t\t\tthrow new Error('NPR1 Japanese length/weight table truncated');\n\t\t\t}\n\n\t\t\tlet kPos = jaKeyBlob.start;\n\t\t\tlet fPos = jaFollowBlob.start;\n\t\t\tlet rPos = jaReadBlob.start;\n\t\t\tconst kEnd = jaKeyBlob.start + jaKeyBlob.len;\n\t\t\tconst fEnd = jaFollowBlob.start + jaFollowBlob.len;\n\t\t\tconst rEnd = jaReadBlob.start + jaReadBlob.len;\n\t\t\tfor (let i = 0; i < numJa; i += 1) {\n\t\t\t\tconst lb = bytes[jaLenBlob.start + i];\n\t\t\t\tconst kLen = lb >> 4;\n\t\t\t\tconst fLen = lb & 0x0f;\n\t\t\t\tconst rLen = bytes[jaReadLenBlob.start + i];\n\t\t\t\tif (kPos + kLen * 2 > kEnd || fPos + fLen > fEnd || rPos + rLen > rEnd) {\n\t\t\t\t\tthrow new Error('NPR1 Japanese entry out of bounds');\n\t\t\t\t}\n\t\t\t\tconst kanji = readUtf16Le(bytes, kPos, kLen);\n\t\t\t\tkPos += kLen * 2;\n\t\t\t\tconst follow = decodeLow8Kana(bytes, fPos, fLen);\n\t\t\t\tfPos += fLen;\n\t\t\t\tconst reading = decodeLow8Kana(bytes, rPos, rLen);\n\t\t\t\trPos += rLen;\n\t\t\t\tconst weight = bytes[jaWeightBlob.start + i];\n\t\t\t\tlet list = jaKanjiMap.get(kanji);\n\t\t\t\tif (!list) {\n\t\t\t\t\tlist = [];\n\t\t\t\t\tjaKanjiMap.set(kanji, list);\n\t\t\t\t}\n\t\t\t\tlist.push({ follow, reading, weight });\n\t\t\t}\n\t\t}\n\t}\n\n\tconst lookupZh = (ch) => {\n\t\tif (!ch) return [];\n\t\tconst code = ch.charCodeAt(0);\n\t\tif (code < 0x3400 || code >= 0xA000) return [];\n\t\tconst sylIdx = hanTable[code - 0x3400];\n\t\tif (!sylIdx || sylIdx >= sylTable.length) return [];\n\t\treturn Array.from(sylTable[sylIdx]);\n\t};\n\n\tconst findEnWord = (word) => {\n\t\tlet lo = 0;\n\t\tlet hi = numEnWords - 1;\n\t\twhile (lo <= hi) {\n\t\t\tconst mid = (lo + hi) >> 1;\n\t\t\tconst start = enWordOffs[mid];\n\t\t\tconst len = bytes[enWordLens.start + mid];\n\t\t\tlet cmp = 0;\n\t\t\tconst minLen = Math.min(len, word.length);\n\t\t\tfor (let i = 0; i < minLen; i += 1) {\n\t\t\t\tconst diff = bytes[start + i] - word.charCodeAt(i);\n\t\t\t\tif (diff !== 0) {\n\t\t\t\t\tcmp = diff;\n\t\t\t\t\tbreak;\n\t\t\t\t}\n\t\t\t}\n\t\t\tif (cmp === 0) cmp = len - word.length;\n\t\t\tif (cmp === 0) {\n\t\t\t\tconst ps = enPhoneOffs[mid];\n\t\t\t\tconst pl = bytes[enPhoneLens.start + mid];\n\t\t\t\treturn Array.from(bytes.subarray(ps, ps + pl));\n\t\t\t}\n\t\t\tif (cmp < 0) lo = mid + 1;\n\t\t\telse hi = mid - 1;\n\t\t}\n\t\treturn null;\n\t};\n\n\tconst lookupEn = (rawWord) => {\n\t\tconst w = String(rawWord ?? '').toLowerCase().replace(/’/g, \"'\");\n\t\tif (!w) return [];\n\t\tif (/^\\d+$/.test(w)) {\n\t\t\tconst out = [];\n\t\t\tfor (let i = 0; i < w.length; i += 1) {\n\t\t\t\tconst d = findEnWord(DIGIT_WORDS[Number(w[i])]);\n\t\t\t\tif (d) out.push(...d);\n\t\t\t}\n\t\t\treturn out;\n\t\t}\n\t\tconst trimmed = w.replace(/^'+|'+$/g, '');\n\t\tconst candidates = [w, trimmed];\n\t\tif (w.endsWith(\"in'\") || w.endsWith('in')) candidates.push(trimmed + 'g');\n\t\tcandidates.push(w.replace(/'/g, ''));\n\t\tfor (const q of candidates) {\n\t\t\tif (!q) continue;\n\t\t\tconst hit = findEnWord(q);\n\t\t\tif (hit) return hit;\n\t\t}\n\t\t// Fallback spelling rules\n\t\tlet rest = w.replace(/'/g, '');\n\t\tconst out = [];\n\t\twhile (rest.length > 0) {\n\t\t\tlet matched = false;\n\t\t\tfor (let i = 0; i < spellRules.length; i += 1) {\n\t\t\t\tconst [k, v] = spellRules[i];\n\t\t\t\tif (k && rest.startsWith(k)) {\n\t\t\t\t\tout.push(...v);\n\t\t\t\t\trest = rest.slice(k.length);\n\t\t\t\t\tmatched = true;\n\t\t\t\t\tbreak;\n\t\t\t\t}\n\t\t\t}\n\t\t\tif (!matched) rest = rest.slice(1);\n\t\t}\n\t\treturn out;\n\t};\n\n\tconst kanaToIds = (katakana) => {\n\t\tconst out = [];\n\t\tfor (let i = 0; i < katakana.length; i += 1) {\n\t\t\tconst ch = katakana[i];\n\t\t\tconst code = ch.charCodeAt(0);\n\t\t\tif (code < 0x30A0 || code > 0x30FF) continue;\n\t\t\tlet v = kanaTable[code - 0x30A0];\n\t\t\tif (!v || !v.length) continue;\n\t\t\tif (SMALL_KANA.has(ch) && out.length > 0) {\n\t\t\t\tif (vowelSet.has(out[out.length - 1])) out.pop();\n\t\t\t\tif (v[0] === jPhone && out.length > 0 && sibSet.has(out[out.length - 1])) {\n\t\t\t\t\tv = v.slice(1);\n\t\t\t\t}\n\t\t\t}\n\t\t\tfor (let j = 0; j < v.length; j += 1) out.push(v[j]);\n\t\t}\n\t\treturn out;\n\t};\n\n\tconst lookupJaKanjiRun = (kanjiRun, followingHira) => {\n\t\tconst readings = new Array(kanjiRun.length).fill('');\n\t\tlet i = 0;\n\t\twhile (i < kanjiRun.length) {\n\t\t\tlet bestLen = 0;\n\t\t\tlet bestReading = '';\n\t\t\tconst maxL = Math.min(kanjiRun.length - i, 6);\n\t\t\tfor (let len = maxL; len >= 1; len -= 1) {\n\t\t\t\tconst piece = kanjiRun.slice(i, i + len);\n\t\t\t\tconst entries = jaKanjiMap.get(piece);\n\t\t\t\tif (!entries) continue;\n\t\t\t\tconst isEnd = (i + len === kanjiRun.length);\n\t\t\t\tlet bestScore = -1;\n\t\t\t\tlet pick = '';\n\t\t\t\tfor (const e of entries) {\n\t\t\t\t\tconst followMatch = !e.follow || (e.follow === '^' ? isEnd : (isEnd && followingHira.startsWith(e.follow)));\n\t\t\t\t\tif (followMatch && e.weight > bestScore) {\n\t\t\t\t\t\tbestScore = e.weight;\n\t\t\t\t\t\tpick = e.reading;\n\t\t\t\t\t}\n\t\t\t\t}\n\t\t\t\tif (pick) {\n\t\t\t\t\tbestLen = len;\n\t\t\t\t\tbestReading = pick;\n\t\t\t\t\tbreak;\n\t\t\t\t}\n\t\t\t}\n\t\t\tif (bestLen > 0) {\n\t\t\t\tconst moras = splitMoras(bestReading);\n\t\t\t\tfor (let k = 0; k < bestLen; k += 1) {\n\t\t\t\t\tconst a = Math.floor((moras.length * k) / bestLen);\n\t\t\t\t\tconst b = Math.floor((moras.length * (k + 1)) / bestLen);\n\t\t\t\t\treadings[i + k] = moras.slice(a, b).join('');\n\t\t\t\t}\n\t\t\t\ti += bestLen;\n\t\t\t} else {\n\t\t\t\ti += 1;\n\t\t\t}\n\t\t}\n\t\treturn readings;\n\t};\n\n\tconst textToUnits = (rawText, lang = 'zh') => {\n\t\tconst text = String(rawText ?? '');\n\t\tif (!text) return [];\n\t\tconst isJa = lang === 'ja';\n\t\tconst units = [];\n\n\t\t// Pre-index Latin words so each word maps cleanly to a single unit\n\t\tconst latinSpans = [];\n\t\tLATIN_WORD_RE.lastIndex = 0;\n\t\tlet lm;\n\t\twhile ((lm = LATIN_WORD_RE.exec(text)) !== null) {\n\t\t\tlatinSpans.push({ start: lm.index, end: lm.index + lm[0].length, text: lm[0] });\n\t\t}\n\t\tlet latinPtr = 0;\n\n\t\tlet i = 0;\n\t\twhile (i < text.length) {\n\t\t\tif (latinPtr < latinSpans.length && i === latinSpans[latinPtr].start) {\n\t\t\t\tconst sp = latinSpans[latinPtr++];\n\t\t\t\tunits.push({\n\t\t\t\t\tstart_char: sp.start,\n\t\t\t\t\tend_char: sp.end,\n\t\t\t\t\ttext: sp.text,\n\t\t\t\t\tphones: lookupEn(sp.text),\n\t\t\t\t});\n\t\t\t\ti = sp.end;\n\t\t\t\tcontinue;\n\t\t\t}\n\n\t\t\tconst ch = text[i];\n\t\t\tif (HAN_CHAR_RE.test(ch)) {\n\t\t\t\tif (isJa && jaKanjiMap.size > 0) {\n\t\t\t\t\tlet runEnd = i + 1;\n\t\t\t\t\twhile (runEnd < text.length && HAN_CHAR_RE.test(text[runEnd])) runEnd += 1;\n\t\t\t\t\tlet hiraEnd = runEnd;\n\t\t\t\t\twhile (hiraEnd < text.length && text.charCodeAt(hiraEnd) >= 0x3041 && text.charCodeAt(hiraEnd) <= 0x3096) hiraEnd += 1;\n\t\t\t\t\tconst kanjiRun = text.slice(i, runEnd);\n\t\t\t\t\tconst followHira = text.slice(runEnd, hiraEnd);\n\t\t\t\t\tconst readings = lookupJaKanjiRun(kanjiRun, followHira);\n\t\t\t\t\tfor (let k = 0; k < kanjiRun.length; k += 1) {\n\t\t\t\t\t\tconst phones = readings[k] ? kanaToIds(readings[k]) : lookupZh(kanjiRun[k]);\n\t\t\t\t\t\tunits.push({\n\t\t\t\t\t\t\tstart_char: i + k,\n\t\t\t\t\t\t\tend_char: i + k + 1,\n\t\t\t\t\t\t\ttext: kanjiRun[k],\n\t\t\t\t\t\t\tphones,\n\t\t\t\t\t\t});\n\t\t\t\t\t}\n\t\t\t\t\ti = runEnd;\n\t\t\t\t\tcontinue;\n\t\t\t\t}\n\t\t\t\tunits.push({\n\t\t\t\t\tstart_char: i,\n\t\t\t\t\tend_char: i + 1,\n\t\t\t\t\ttext: ch,\n\t\t\t\t\tphones: lookupZh(ch),\n\t\t\t\t});\n\t\t\t\ti += 1;\n\t\t\t\tcontinue;\n\t\t\t}\n\n\t\t\tif (KANA_CHAR_RE.test(ch)) {\n\t\t\t\tlet kEnd = i + 1;\n\t\t\t\twhile (kEnd < text.length && (SMALL_KANA.has(text[kEnd]) || text[kEnd] === 'ー')) {\n\t\t\t\t\tkEnd += 1;\n\t\t\t\t}\n\t\t\t\tlet kata = '';\n\t\t\t\tfor (let p = i; p < kEnd; p += 1) {\n\t\t\t\t\tconst c = text[p];\n\t\t\t\t\tconst prev = p > 0 ? text[p - 1] : ' ';\n\t\t\t\t\tconst next = p + 1 < text.length ? text[p + 1] : ' ';\n\t\t\t\t\tif (c === 'は' && (HAN_CHAR_RE.test(prev) || !HA_WORD_NEXT.has(next))) {\n\t\t\t\t\t\tkata += 'ワ';\n\t\t\t\t\t} else if (c === 'へ' && prev !== ' ' && !HE_WORD_NEXT.has(next)) {\n\t\t\t\t\t\tkata += 'エ';\n\t\t\t\t\t} else {\n\t\t\t\t\t\tkata += toKatakanaChar(c);\n\t\t\t\t\t}\n\t\t\t\t}\n\t\t\t\tunits.push({\n\t\t\t\t\tstart_char: i,\n\t\t\t\t\tend_char: kEnd,\n\t\t\t\t\ttext: text.slice(i, kEnd),\n\t\t\t\t\tphones: kanaToIds(kata),\n\t\t\t\t});\n\t\t\t\ti = kEnd;\n\t\t\t\tcontinue;\n\t\t\t}\n\n\t\t\ti += 1;\n\t\t}\n\t\treturn units;\n\t};\n\n\treturn {\n\t\tlookupZh,\n\t\tlookupEn,\n\t\tlookupKana: (str) => kanaToIds(Array.from(String(str ?? ''), toKatakanaChar).join('')),\n\t\ttextToUnits,\n\t\tstats: {\n\t\t\tzhSyllables: numSyl,\n\t\t\tenWords: numEnWords,\n\t\t\tspellRules: numSpell,\n\t\t\tjaKanjiKeys: jaKanjiMap.size,\n\t\t},\n\t};\n};\n\nmodule.exports = {\n\tparsePronBin,\n};\n\n\t\t},\n\t\t\"./neri/runner.js\": (require, module, exports) => {\n'use strict';\n\nconst createRunner = async (ort, modelBytes) => {\n\tconst session = await ort.InferenceSession.create(modelBytes, { executionProviders: ['wasm'] });\n\tconst input = session.inputNames?.[0] || 'mel';\n\tconst output = session.outputNames?.[0] || 'output';\n\treturn async (mel, dims) => {\n\t\tconst tensor = new ort.Tensor('float32', mel, dims);\n\t\tconst outputs = await session.run({ [input]: tensor });\n\t\tconst data = outputs?.[output]?.data;\n\t\tif (!data) throw new Error('ONNX 推理未返回输出数据');\n\t\treturn data;\n\t};\n};\n\nmodule.exports = { createRunner };\n\n\t\t},\n\t\t\"./neri/worker.js\": (require, module, exports) => {\n'use strict';\n\nconst { defaultNeriEngine: engine } = require('./engine');\nconst { decodeUcBuffer } = require('./audio');\nconst { createRunner } = require('./runner');\n\nconst active = new Map();\nself.onmessage = async ({ data: { id, method, args } }) => {\n\tif (method === 'cancel') {\n\t\tactive.get(id)?.abort();\n\t\treturn;\n\t}\n\tconst controller = new AbortController();\n\tactive.set(id, controller);\n\ttry {\n\t\tlet result;\n\t\tconst onProgress = progress => self.postMessage({ id, progress });\n\t\tif (method === 'init') {\n\t\t\tconst { modelBytes, pronBytes } = args;\n\t\t\tlet { wasmPaths } = args;\n\t\t\tif (typeof self.ort === 'undefined' && typeof importScripts === 'function') {\n\t\t\t\timportScripts('./vendor/ort.min.js');\n\t\t\t}\n\t\t\tconst ort = self.ort;\n\t\t\tif (!ort?.InferenceSession) {\n\t\t\t\tthrow new Error('缺少内置 onnxruntime-web 运行时');\n\t\t\t}\n\t\t\tif (!wasmPaths && typeof self.location?.href === 'string' && /^https?:/i.test(self.location.href)) {\n\t\t\t\tconst simdUrl = new URL('./vendor/ort-wasm-simd.wasm', self.location.href).href;\n\t\t\t\twasmPaths = { 'ort-wasm-simd.wasm': simdUrl, 'ort-wasm.wasm': simdUrl };\n\t\t\t}\n\t\t\tObject.assign(ort.env.wasm, { numThreads: 1, simd: true, wasmPaths });\n\t\t\tengine.configure({ runMel: await createRunner(ort, modelBytes), pronBuffer: pronBytes });\n\t\t\tonProgress({ stage: 'warmup' });\n\t\t\tconst start = Date.now();\n\t\t\tawait engine.warmup();\n\t\t\tresult = { warmupMs: Date.now() - start };\n\t\t} else if (method === 'decodeCache') {\n\t\t\tresult = decodeUcBuffer(args.buffer, true);\n\t\t\tself.postMessage({ id, result, transfer: [result] }, [result]);\n\t\t\treturn;\n\t\t} else {\n\t\t\tresult = await engine[method]({ ...args, signal: controller.signal, onProgress });\n\t\t}\n\t\tself.postMessage({ id, result });\n\t} catch (err) {\n\t\tself.postMessage({ id, error: String(err?.message || err) });\n\t} finally {\n\t\tactive.delete(id);\n\t}\n};\n\n\t\t}\n\t};\n\n\tconst __cache = Object.create(null);\n\n\tconst __resolve = (fromId, rel) => {\n\t\tconst parts = fromId.split('/');\n\t\tparts.pop();\n\t\tfor (const seg of rel.split('/')) {\n\t\t\tif (!seg || seg === '.') continue;\n\t\t\tif (seg === '..') {\n\t\t\t\tif (parts.length > 1) parts.pop();\n\t\t\t} else {\n\t\t\t\tparts.push(seg);\n\t\t\t}\n\t\t}\n\t\tlet resolved = parts.join('/');\n\t\tif (!resolved.startsWith('./')) resolved = './' + resolved;\n\t\tif (!Object.prototype.hasOwnProperty.call(__modules, resolved) && !resolved.endsWith('.js')) {\n\t\t\tresolved += '.js';\n\t\t}\n\t\treturn resolved;\n\t};\n\n\tconst __require = (id) => {\n\t\tif (Object.prototype.hasOwnProperty.call(__cache, id)) {\n\t\t\treturn __cache[id].exports;\n\t\t}\n\t\tconst factory = __modules[id];\n\t\tif (!factory) {\n\t\t\tthrow new Error(`[LyricAligner] Module not found: ${id}`);\n\t\t}\n\t\tconst mod = { exports: {} };\n\t\t__cache[id] = mod;\n\t\tfactory((spec) => __require(__resolve(id, spec)), mod, mod.exports);\n\t\treturn mod.exports;\n\t};\n\n\t__require(\"./neri/worker.js\");\n})();\n";

const generateNonce = () => {
	if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
		const buf = new Uint8Array(16);
		crypto.getRandomValues(buf);
		return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
	}
	return Array.from({ length: 4 }, () => Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0')).join('');
};

// The orpheus document disallows blob workers. Mount only the plugin's static
// assets on BetterNCM's loopback server and use a nonce-authenticated private channel.
const createHostedWorker = async () => {
	const base = await betterncm.fs.mountDir('plugins_runtime/lyric-aligner');
	const url = new URL(String(base).replace(/\/$/, '') + '/worker-host.html');
	if (url.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(url.hostname)) {
		throw new Error('BetterNCM 未返回本机插件地址');
	}
	const nonce = generateNonce();
	const frame = document.createElement('iframe');
	frame.hidden = true;
	frame.src = `${url.href}#${nonce}`;
	const { port1, port2 } = new MessageChannel();
	const terminate = () => {
		port1.close();
		frame.remove();
	};
	try {
		await new Promise((resolve, reject) => {
			const timeout = setTimeout(() => finish(new Error('本机 Worker 页面加载超时')), 6000);
			const finish = err => {
				clearTimeout(timeout);
				frame.onload = frame.onerror = port1.onmessage = null;
				document.removeEventListener('securitypolicyviolation', blocked);
				if (err) reject(err);
				else resolve();
			};
			const blocked = event => {
				if (event.blockedURI?.startsWith(url.origin)) finish(new Error('本机页面被拒绝：' + event.violatedDirective));
			};
			document.addEventListener('securitypolicyviolation', blocked);
			frame.onerror = () => finish(new Error('无法打开本机 Worker 页面'));
			frame.onload = () => {
				try {
					frame.contentWindow.postMessage({ nonce }, url.origin, [port2]);
				} catch (err) { finish(err); }
			};
			port1.onmessage = ({ data }) => finish(data.ready ? null : new Error(data.error));
			document.body.appendChild(frame);
		});
		return { port: port1, terminate };
	} catch (err) {
		terminate();
		throw err;
	}
};

const startWorker = async (wasmPaths, modelBytes, pronBytes, onFailure, onWarmup) => {
	if (!workerCode) throw new Error('插件缺少 Worker 脚本');
	if (typeof Worker !== 'function') throw new Error('当前页面不支持 Web Worker');
	let worker, terminate;
	const hosted = typeof location !== 'undefined' && location.protocol === 'orpheus:'
		&& typeof betterncm !== 'undefined' && betterncm?.fs?.mountDir;
	if (hosted) {
		({ port: worker, terminate } = await createHostedWorker());
	} else {
		const script = new Blob([workerCode], { type: 'text/javascript' });
		const url = URL.createObjectURL(script);
		try {
			worker = new Worker(url, { name: 'LyricAligner' });
			terminate = () => worker.terminate();
		} finally {
			URL.revokeObjectURL(url);
		}
	}

	const pending = new Map();
	let sequence = 0;
	let closed = false;
	let initialized = false;
	const dispose = (error = new Error('Alignment worker stopped')) => {
		if (closed) return;
		closed = true;
		terminate();
		for (const request of pending.values()) request.finish(error);
	};
	const fail = error => {
		if (closed) return;
		dispose(error);
		if (initialized) onFailure?.(error);
	};
	worker.onerror = event => fail(new Error(`Worker 脚本加载失败 (行 ${event.lineno || 0}) ${event.message || ''}`));
	worker.onmessageerror = () => fail(new Error('Worker 消息解析失败'));
	worker.onmessage = ({ data: { id, result, error, fatal, progress } }) => {
		if (fatal) return fail(new Error(fatal));
		const request = pending.get(id);
		if (!request) return;
		if (progress) {
			request.onProgress?.(progress);
			return;
		}
		request.finish(error ? new Error(error) : null, result);
	};

	const call = (method, { signal, onProgress, ...args }, transfer = []) => new Promise((resolve, reject) => {
		if (closed) return reject(new Error('Alignment worker stopped'));
		if (signal?.aborted) return resolve(method === 'decodeCache' ? null : new Map());
		const id = ++sequence;
		const cancel = () => {
			finish(null, method === 'decodeCache' ? null : new Map());
			worker.postMessage({ id, method: 'cancel' });
		};
		const finish = (err, result) => {
			pending.delete(id);
			signal?.removeEventListener?.('abort', cancel);
			if (err) reject(err);
			else resolve(result);
		};
		pending.set(id, { finish, onProgress });
		signal?.addEventListener?.('abort', cancel, { once: true });
		try {
			worker.postMessage({ id, method, args, transfer }, transfer);
		} catch (err) {
			finish(err);
		}
	});

	const timeout = setTimeout(() => dispose(new Error('Alignment worker startup timeout')), 30000);
	try {
		const { warmupMs } = await call('init', { wasmPaths, modelBytes, pronBytes, onProgress: onWarmup });
		initialized = true;
		return { warmupMs, host: hosted ? 'localhost' : 'direct', call, dispose, isReady: () => !closed };
	} catch (err) {
		dispose();
		throw err;
	} finally {
		clearTimeout(timeout);
	}
};

module.exports = { startWorker };

		},
		"./phoneme-predict.js": (require, module, exports) => {
'use strict';

const {
	CJK_CHAR_PATTERN,
	enSyllablesEnabled,
} = require('./config');
const {
	getZhCharWeight,
	splitEnglishWordToSyllables,
	getEnSyllableWeight,
	ZH_LIGHT_PARTICLES,
	EN_FUNCTION_WORDS,
	EN_WORD_WEIGHTS,
	KANA_DIGRAPHS,
	KANA_SINGLES,
	KO_COMPOUND_VOWELS,
} = require('./phoneme-tables');
const {
	FR_DIACRITIC_RE,
	isMetadataLyricLine,
	isRapLine,
	formatWordText,
} = require('./lyric-utils');

const getEnWordWeight = (text) => {
	const fullLower = text.toLowerCase();
	if (Object.prototype.hasOwnProperty.call(EN_WORD_WEIGHTS, fullLower)) {
		return EN_WORD_WEIGHTS[fullLower];
	}
	const lower = fullLower.replace(/'[a-z]*$/, '');
	if (Object.prototype.hasOwnProperty.call(EN_WORD_WEIGHTS, lower)) {
		return EN_WORD_WEIGHTS[lower];
	}
	if (!lower) return 1.0;
	const diphthongMatches = lower.match(/ai|ay|oi|oy|ou|ow|au|aw|ei|ey|ie/g);
	let normalized = lower.replace(/(?:tion|sion|cial|tial|ious|eous)$/g, 'shun');
	const groups = normalized.match(/[aeiouy]+/g) || [];
	let syllables = groups.length || 1;
	if (normalized.length > 3 && /e$/.test(normalized) && !/(?:le|ee|oe|ye)$/.test(normalized) && syllables > 1) {
		syllables -= 1;
	} else if (normalized.length > 4 && /[^td]ed$/.test(normalized) && syllables > 1) {
		syllables -= 1;
	} else if (normalized.length > 4 && /[^sxzch]es$/.test(normalized) && syllables > 1) {
		syllables -= 1;
	}
	syllables = Math.max(1, syllables);
	const diphCount = Math.min(syllables, diphthongMatches ? diphthongMatches.length : 0);
	const consonants = (normalized.match(/[bcdfghjklmnpqrstvwxz]/g) || []).length;
	return Math.max(0.4, diphCount * 1.25 + (syllables - diphCount) * 1.0 + consonants * 0.28);
};

const toKatakana = (str) => {
	let out = '';
	for (let i = 0; i < str.length; i++) {
		const c = str.charCodeAt(i);
		out += c >= 0x3041 && c <= 0x3096 ? String.fromCharCode(c + 0x60) : str[i];
	}
	return out;
};
const kanaTokenRomajiCandidates = (text) => {
	const kata = toKatakana(text).replace(/[ッー]+/g, '');
	if (kata.length >= 2 && Object.prototype.hasOwnProperty.call(KANA_DIGRAPHS, kata.slice(0, 2))) {
		return KANA_DIGRAPHS[kata.slice(0, 2)];
	}
	if (kata.length >= 1 && Object.prototype.hasOwnProperty.call(KANA_SINGLES, kata[0])) {
		return KANA_SINGLES[kata[0]];
	}
	return [];
};
const tokenizeRomaji = (romanLyric, enSet) => {
	const raw = String(romanLyric ?? '')
		.replace(/ā/gi, 'aa').replace(/ī/gi, 'ii').replace(/ū/gi, 'uu').replace(/ē/gi, 'ee').replace(/ō/gi, 'ou')
		.trim();
	if (!raw) return [];
	const out = [];
	const parts = raw.split(/\s+/);
	const moraRe = /([bcdfghjklmpqrstvwz])(?=\1)|(?:sh|ch|ts|ky|gy|sy|zy|ty|dy|ny|hy|by|py|my|ry|dj|dz|kw|gw|[bcdfghjklmnpqrstvwz])?[aeiou]|n(?![aeiouy])/gi;
	for (const part of parts) {
		const cleaned = part.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, '');
		if (!cleaned) continue;
		const lower = cleaned.toLowerCase();
		if (enSet.has(lower)) {
			out.push({ type: 'en', value: lower, units: 1 });
			continue;
		}
		const seg = lower.replace(/'/g, '');
		moraRe.lastIndex = 0;
		let mm;
		while ((mm = moraRe.exec(seg)) !== null) {
			if (mm[1]) {
				out.push({ type: 'cl', value: 'cl', units: 0.45 });
			} else {
				out.push({ type: 'mora', value: mm[0], units: 1.0 });
			}
		}
	}
	return out;
};
const estimateJapaneseMoraWeights = (tokens, romanLyric) => {
	const enSet = new Set();
	for (const t of tokens) {
		if (t.kind === 'en') enSet.add(t.text.toLowerCase());
	}
	const morae = tokenizeRomaji(romanLyric, enSet);
	const unitBase = 1.15;
	if (!morae.length) {
		for (const t of tokens) {
			if (t.kind === 'kanji') t.weight = 2.0 * unitBase;
			else if (t.kind === 'kana') t.weight = (1.0 + t.longCount * 0.55 + t.sokuonCount * 0.45) * unitBase;
		}
		return;
	}
	const anchors = [];
	for (let i = 0; i < tokens.length; i++) {
		const t = tokens[i];
		if (t.kind === 'en') {
			anchors.push({ ti: i, type: 'en', cands: [t.text.toLowerCase()] });
		} else if (t.kind === 'kana' && t.cands.length) {
			anchors.push({ ti: i, type: 'mora', cands: t.cands });
		}
	}
	const A = anchors.length;
	const M = morae.length;
	const T = tokens.length;
	const NEG = -1e9;
	const dp = Array.from({ length: A + 1 }, () => new Float64Array(M + 1));
	const pick = Array.from({ length: A + 1 }, () => new Uint8Array(M + 1));
	for (let i = 1; i <= A; i++) {
		const anc = anchors[i - 1];
		const relT = anc.ti / Math.max(1, T);
		for (let j = 1; j <= M; j++) {
			let best = dp[i - 1][j];
			let dir = 1; // skip anchor
			if (dp[i][j - 1] > best) {
				best = dp[i][j - 1];
				dir = 2; // skip mora
			}
			const mItem = morae[j - 1];
			if (mItem.type === anc.type && anc.cands.includes(mItem.value)) {
				const relM = (j - 1) / Math.max(1, M);
				const score = dp[i - 1][j - 1] + 10.0 - Math.abs(relT - relM) * 0.5;
				if (score > best && score > NEG) {
					best = score;
					dir = 3; // match
				}
			}
			dp[i][j] = best;
			pick[i][j] = dir;
		}
	}
	const matched = [];
	let ai = A, mj = M;
	while (ai > 0 && mj > 0) {
		const d = pick[ai][mj];
		if (d === 3) {
			matched.push([anchors[ai - 1].ti, mj - 1]);
			ai--; mj--;
		} else if (d === 1) {
			ai--;
		} else {
			mj--;
		}
	}
	matched.reverse();
	const bounds = [[-1, -1], ...matched, [T, M]];
	for (let b = 0; b < bounds.length - 1; b++) {
		const [ti0, mj0] = bounds[b];
		const [ti1, mj1] = bounds[b + 1];
		const kanjiIndices = [];
		for (let k = ti0 + 1; k < ti1; k++) {
			if (tokens[k].kind === 'kanji') kanjiIndices.push(k);
		}
		if (!kanjiIndices.length) continue;
		let spanUnits = 0;
		for (let mIdx = mj0 + 1; mIdx < mj1; mIdx++) {
			spanUnits += morae[mIdx].units;
		}
		const perKanji = spanUnits > 0 ? Math.max(0.8, spanUnits / kanjiIndices.length) : 2.0;
		for (const k of kanjiIndices) {
			tokens[k].weight = perKanji * unitBase;
		}
	}
	for (const t of tokens) {
		if (t.kind === 'kana') {
			t.weight = (1.0 + t.longCount * 0.55 + t.sokuonCount * 0.45) * unitBase;
		} else if (t.kind === 'kanji' && !(t.weight > 0)) {
			t.weight = 2.0 * unitBase;
		}
	}
};

const getKoCharWeight = (ch) => {
	const code = ch.charCodeAt(0) - 0xAC00;
	if (code < 0 || code > 11171) return 1.0;
	const batchim = (code % 28) !== 0;
	const vowel = Math.floor(code / 28) % 21;
	return 1.0 + (batchim ? 0.18 : 0) + (KO_COMPOUND_VOWELS.has(vowel) ? 0.15 : 0);
};
const getFrWordWeight = (text) => {
	const lower = String(text || '').toLowerCase().replace(/^[a-z]'/, '');
	if (!lower) return 1.0;
	const groups = lower.match(/[aeiouyàâäæéèêëîïôœùûüÿ]+/g) || [];
	let syllables = groups.length || 1;
	if (lower.length > 2 && /(?:e|es|ent)$/.test(lower) && !/(?:é|ée|ées|és)$/.test(lower) && syllables > 1) {
		syllables -= 1;
	}
	syllables = Math.max(1, syllables);
	const consonants = (lower.match(/[bcdfghjklmnpqrstvwxzç]/g) || []).length;
	return Math.max(0.45, syllables * 1.08 + consonants * 0.26);
};
const tokenizeLineForPrediction = (originalText, opts = {}) => {
	const raw = String(originalText ?? '');
	if (!raw) return { tokens: [], totalWeight: 0 };
	const lang = opts?.lang || '';
	const romanLyric = opts?.romanLyric || '';
	const isJaLine = lang === 'ja' || /[\u3040-\u30ff]/.test(raw);
	const isFrLine = lang === 'fr' || FR_DIACRITIC_RE.test(raw);
	const tokenRe = /[A-Za-z\u00C0-\u024F]+(?:'[A-Za-z\u00C0-\u024F]+)*|[\u3040-\u30ff][ゃゅょぁぃぅぇぉゎャュョァィゥェォヮっッー]*|[\uac00-\ud7af]|[\u3400-\u9fff]/g;
	const tokens = [];
	let m;
	while ((m = tokenRe.exec(raw)) !== null) {
		const text = m[0];
		const start_char = m.index;
		const end_char = start_char + text.length;
		if (/^[A-Za-z\u00C0-\u024F]/.test(text)) {
			const isFrWord = lang === 'fr' || FR_DIACRITIC_RE.test(text);
			if (!isFrWord) {
				const useEnSyllables = opts?.enSyllables !== undefined ? Boolean(opts.enSyllables) : enSyllablesEnabled();
				if (useEnSyllables) {
					const parts = splitEnglishWordToSyllables(text);
					if (parts.length > 1) {
						const wordWeight = getEnWordWeight(text);
						const rawWeights = parts.map((p, pIdx) => getEnSyllableWeight(p, pIdx, parts.length));
						const rawSum = rawWeights.reduce((acc, v) => acc + v, 0) || 1;
						let pos = start_char;
						for (let pIdx = 0; pIdx < parts.length; pIdx += 1) {
							const part = parts[pIdx];
							tokens.push({
								kind: 'en',
								text: part,
								start_char: pos,
								end_char: pos + part.length,
								weight: wordWeight * (rawWeights[pIdx] / rawSum),
								pause: 0,
							});
							pos += part.length;
						}
						continue;
					}
				}
			}
			const w = isFrWord ? getFrWordWeight(text) : getEnWordWeight(text);
			tokens.push({ kind: isFrWord ? 'fr' : 'en', text, start_char, end_char, weight: w, pause: 0 });
		} else if (/^[\uac00-\ud7af]/.test(text)) {
			tokens.push({ kind: 'ko', text, start_char, end_char, weight: getKoCharWeight(text), pause: 0 });
		} else if (/^[\u3040-\u30ff]/.test(text)) {
			const longCount = (text.match(/ー/g) || []).length;
			const sokuonCount = (text.match(/[っッ]/g) || []).length;
			const cands = kanaTokenRomajiCandidates(text);
			tokens.push({
				kind: 'kana', text, start_char, end_char, longCount, sokuonCount, cands,
				weight: (1.0 + longCount * 0.55 + sokuonCount * 0.45) * 1.15,
				pause: 0,
			});
		} else {
			tokens.push({
				kind: isJaLine ? 'kanji' : 'zh', text, start_char, end_char,
				weight: isJaLine ? 2.0 * 1.15 : getZhCharWeight(text),
				pause: 0,
			});
		}
	}
	if (isJaLine && tokens.some((t) => t.kind === 'kanji')) {
		estimateJapaneseMoraWeights(tokens, romanLyric);
	}
	if (!tokens.length) return { tokens: [], totalWeight: 0 };
	for (let i = 0; i < tokens.length; i++) {
		const t = tokens[i];
		const gapEnd = i + 1 < tokens.length ? tokens[i + 1].start_char : raw.length;
		const gap = raw.slice(t.end_char, gapEnd);
		if (i < tokens.length - 1) {
			if (t.kind === 'en' && EN_FUNCTION_WORDS.has(t.text.toLowerCase())) {
				t.weight *= 0.74;
			} else if (t.kind === 'zh' && ZH_LIGHT_PARTICLES.has(t.text) && !/[…~～!！?？]/.test(gap)) {
				t.weight *= 0.78;
			}
			if (/[,，、;；]/.test(gap)) {
				t.weight += 0.16;
				t.pause += 0.36;
			} else if (/[.。!！?？…~～]/.test(gap)) {
				t.weight += 0.22;
				t.pause += 0.50;
			} else if (/\s/.test(gap)) {
				t.weight += 0.04;
				t.pause += 0.10;
			}
		}
	}
	// Phrase-final lengthening on the last token.
	tokens[tokens.length - 1].weight *= 1.25;
	const totalWeight = tokens.reduce((sum, t) => sum + t.weight + (t.pause || 0), 0) || 1;
	return { tokens, totalWeight };
};

const estimateSongTempo = (jobs, songLang) => {
	const rates = [];
	for (const job of jobs || []) {
		if (job.isLastLine || !(job.length >= 800) || !(job.length <= 10000)) continue;
		const { totalWeight } = tokenizeLineForPrediction(job.text, { lang: songLang, romanLyric: job.romanLyric });
		if (!(totalWeight > 0)) continue;
		const rate = job.length / totalWeight;
		if (rate >= 120 && rate <= 750) rates.push(rate);
	}
	if (rates.length < 3) return 380;
	rates.sort((a, b) => a - b);
	const mid = Math.floor(rates.length / 2);
	const median = rates.length % 2 ? rates[mid] : (rates[mid - 1] + rates[mid]) / 2;
	return Math.max(180, Math.min(620, median));
};

const estimateLocalTempos = (jobs, songLang) => {
	const map = new Map();
	if (!Array.isArray(jobs) || !jobs.length) return map;
	const globalRate = estimateSongTempo(jobs, songLang);
	const ordered = jobs.slice().sort((a, b) => (a.start - b.start) || (a.idx - b.idx));
	const rates = ordered.map((job) => {
		if (job.isLastLine || !(job.length >= 800) || !(job.length <= 10000)) return null;
		const { totalWeight } = tokenizeLineForPrediction(job.text, { lang: songLang, romanLyric: job.romanLyric });
		if (!(totalWeight > 0)) return null;
		const rate = job.length / totalWeight;
		return (rate >= 120 && rate <= 750) ? rate : null;
	});
	for (let i = 0; i < ordered.length; i += 1) {
		const win = [];
		for (let j = Math.max(0, i - 3); j <= Math.min(ordered.length - 1, i + 3); j += 1) {
			if (rates[j] !== null) win.push(rates[j]);
		}
		if (win.length >= 2) {
			win.sort((a, b) => a - b);
			const mid = Math.floor(win.length / 2);
			const localMed = win.length % 2 ? win[mid] : (win[mid - 1] + win[mid]) / 2;
			map.set(ordered[i].idx, Math.max(170, Math.min(620, Math.round(0.6 * localMed + 0.4 * globalRate))));
		} else {
			map.set(ordered[i].idx, globalRate);
		}
	}
	return map;
};

const capPredictedLineLength = (lineLength, totalWeight, msPerWeight = 380) => {
	if (!(lineLength > 0)) return 0;
	const rate = Number(msPerWeight) > 0 ? Math.max(150, Math.min(700, Number(msPerWeight))) : 380;
	const maxVocalMs = Math.min(14000, Math.round(Math.max(2200, totalWeight * rate * 1.45 + 600)));
	return Math.min(lineLength, maxVocalMs);
};

const predictLineAlignment = (originalText, lineStart, lineLength, opts = {}) => {
	const raw = String(originalText ?? '');
	if (!raw || !(lineLength > 0)) return [];
	const { tokens, totalWeight } = tokenizeLineForPrediction(raw, opts);
	if (!tokens.length) return [];
	const msPerWeight = Number(opts?.msPerWeight) > 0 ? Math.max(150, Math.min(700, Number(opts.msPerWeight))) : 380;
	const cappedLen = capPredictedLineLength(lineLength, totalWeight, msPerWeight);
	const rawDensity = lineLength / totalWeight;
	const isFastLine = rawDensity < msPerWeight * 0.88 || isRapLine(raw, lineLength);
	const onset = isFastLine ? Math.min(30, Math.round(cappedLen * 0.02)) : Math.min(80, Math.round(cappedLen * 0.04));
	const effectiveLen = Math.max(Math.min(cappedLen, 200), Math.min(cappedLen, Math.round(cappedLen * 0.94)));
	const availMs = Math.max(tokens.length, effectiveLen - onset);
	const out = [];

	if (tokens.length >= 2) {
		const lastTok = tokens[tokens.length - 1];
		const bodyTokens = tokens.slice(0, -1);
		const bodyWeight = bodyTokens.reduce((sum, t) => sum + t.weight + (t.pause || 0), 0) || 1;
		const naturalBodyMs = Math.round(bodyWeight * msPerWeight * 1.12);
		const naturalTailMs = Math.round(lastTok.weight * msPerWeight * 1.15);
		const useTailConcentration = availMs > naturalBodyMs + naturalTailMs * 1.25;
		if (useTailConcentration) {
			const bodyMs = Math.min(availMs - Math.max(120, Math.round(naturalTailMs * 0.6)), naturalBodyMs);
			const tailMs = Math.min(availMs - bodyMs, Math.min(2400, Math.max(Math.round(naturalTailMs * 1.8), 600)));
			const bodyEndLimit = lineStart + onset + Math.max(bodyTokens.length, bodyMs);
			const spanEndLimit = bodyEndLimit + Math.max(1, tailMs);
			let acc = 0;
			let prevEnd = lineStart + onset;
			for (let i = 0; i < bodyTokens.length; i++) {
				const t = bodyTokens[i];
				const pause = t.pause || 0;
				const startMs = Math.max(prevEnd, Math.round(lineStart + onset + bodyMs * (acc / bodyWeight)));
				const endAcc = acc + t.weight;
				const rawEnd = Math.round(lineStart + onset + bodyMs * (endAcc / bodyWeight));
				const clampedStart = Math.min(Math.max(lineStart, bodyEndLimit - (bodyTokens.length - i)), startMs);
				const clampedEnd = Math.max(clampedStart + 1, Math.min(bodyEndLimit, rawEnd));
				prevEnd = clampedEnd;
				acc = endAcc + pause;
				out.push({ start_char: t.start_char, end_char: t.end_char, start_ms: clampedStart, end_ms: clampedEnd });
			}
			const lastStart = Math.max(prevEnd, bodyEndLimit);
			const lastEnd = Math.max(lastStart + 1, spanEndLimit);
			out.push({ start_char: lastTok.start_char, end_char: lastTok.end_char, start_ms: lastStart, end_ms: lastEnd });
			return out;
		}
	}

	// Adaptive final-token weight for normal vs fast lines.
	const effWeights = tokens.map((t, i) => (
		i === tokens.length - 1 ? t.weight * (isFastLine ? 0.90 : 1.06) : t.weight
	));
	const effTotal = tokens.reduce((sum, t, i) => sum + effWeights[i] + (t.pause || 0), 0) || 1;
	const spanEndLimit = lineStart + effectiveLen;
	let acc = 0;
	let prevEnd = lineStart + onset;
	for (let i = 0; i < tokens.length; i++) {
		const t = tokens[i];
		const w = effWeights[i];
		const pause = t.pause || 0;
		const startMs = Math.max(prevEnd, Math.round(lineStart + onset + availMs * (acc / effTotal)));
		const endAcc = acc + w;
		const rawEnd = i === tokens.length - 1
			? spanEndLimit
			: Math.round(lineStart + onset + availMs * (endAcc / effTotal));
		const clampedStart = Math.min(Math.max(lineStart, spanEndLimit - (tokens.length - i)), startMs);
		const clampedEnd = Math.max(clampedStart + 1, Math.min(spanEndLimit, rawEnd));
		prevEnd = clampedEnd;
		acc = endAcc + pause;
		out.push({ start_char: t.start_char, end_char: t.end_char, start_ms: clampedStart, end_ms: clampedEnd });
	}
	return out;
};

const calibrateLineWithAudioEnvelope = (samples, lineStart, lineLength, spans, sampleRate = 48000) => {
	if (!samples || !samples.length || samples.length < 4800 || !(lineLength >= 300) || !Array.isArray(spans) || !spans.length) {
		return null;
	}
	const step = Math.max(1, Math.round(sampleRate / 16000));
	const effSr = sampleRate / step;
	const frameLen = Math.max(1, Math.round(effSr * 0.02)); // 20ms frames
	const isInt16 = samples instanceof Int16Array;
	const scale = isInt16 ? 1 / 32768 : 1;
	// 1-pole vocal band-pass (~300Hz HPF + ~3400Hz LPF at 16kHz)
	const alphaHP = 0.89;
	const alphaLP = 0.57;
	let prevX = 0;
	let prevHP = 0;
	let prevLP = 0;
	const energies = [];
	let sumSq = 0;
	let count = 0;
	for (let i = 0; i < samples.length; i += step) {
		const x = samples[i] * scale;
		const hp = alphaHP * (prevHP + x - prevX);
		prevX = x;
		prevHP = hp;
		const lp = prevLP + alphaLP * (hp - prevLP);
		prevLP = lp;
		sumSq += lp * lp;
		count += 1;
		if (count === frameLen) {
			energies.push(Math.sqrt(sumSq / count));
			sumSq = 0;
			count = 0;
		}
	}
	if (energies.length < 6) return null;
	const sorted = energies.slice().sort((a, b) => a - b);
	const p15 = sorted[Math.floor((sorted.length - 1) * 0.15)];
	const p90 = sorted[Math.floor((sorted.length - 1) * 0.90)];
	if (p90 < 0.008 || (p90 / Math.max(p15, 1e-6)) < 1.65) return null;
	const thr = p15 + (p90 - p15) * 0.22;
	let onIdx = -1;
	let offIdx = -1;
	for (let i = 0; i < energies.length - 1; i += 1) {
		if (energies[i] >= thr && energies[i + 1] >= thr) {
			if (onIdx === -1) onIdx = i;
			offIdx = i + 1;
		}
	}
	if (onIdx < 0 || offIdx <= onIdx) return null;
	const detectedOnsetMs = Math.max(0, Math.min(1200, Math.round(lineLength * 0.35), onIdx * 20));
	const detectedOffsetMs = Math.min(lineLength, Math.max(detectedOnsetMs + 300, (offIdx + 1) * 20));
	const newSpan = detectedOffsetMs - detectedOnsetMs;
	if (newSpan < Math.max(300, spans.length * 40)) return null;

	const oldStart = Number(spans[0].start_ms);
	const oldEnd = Number(spans[spans.length - 1].end_ms);
	const oldSpan = Math.max(1, oldEnd - oldStart);
	const targetStart = lineStart + detectedOnsetMs;
	const targetEnd = lineStart + detectedOffsetMs;
	const out = [];
	let prevEnd = targetStart;
	for (let i = 0; i < spans.length; i += 1) {
		const s = spans[i];
		const rStart = Math.max(0, Math.min(1, (Number(s.start_ms) - oldStart) / oldSpan));
		const rEnd = Math.max(rStart, Math.min(1, (Number(s.end_ms) - oldStart) / oldSpan));
		const rawStart = Math.round(targetStart + newSpan * rStart);
		const rawEnd = i === spans.length - 1 ? targetEnd : Math.round(targetStart + newSpan * rEnd);
		const clampedStart = Math.min(Math.max(prevEnd, rawStart), targetEnd - (spans.length - i));
		const clampedEnd = Math.max(clampedStart + 1, Math.min(targetEnd - (spans.length - 1 - i), rawEnd));
		prevEnd = clampedEnd;
		out.push({
			start_char: s.start_char,
			end_char: s.end_char,
			start_ms: clampedStart,
			end_ms: clampedEnd,
		});
	}
	return out;
};

const IGNORED_LYRIC_CHAR_RE = (() => {
	try {
		return /[\s\p{P}\p{S}]/u;
	} catch (_) {
		return /\s/;
	}
})();

const extractNormalizedCharSpans = (text) => {
	const str = String(text ?? '');
	const out = [];
	for (let i = 0; i < str.length; ) {
		const cp = str.codePointAt(i);
		const len = cp > 0xffff ? 2 : 1;
		const ch = str.slice(i, i + len);
		if (!IGNORED_LYRIC_CHAR_RE.test(ch)) {
			out.push({ ch: ch.toLowerCase(), start: i, end: i + len });
		}
		i += len;
	}
	return out;
};

const normalizeLyricKey = (text) => {
	try {
		return String(text ?? '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
	} catch (_) {
		return String(text ?? '').toLowerCase().replace(/\s+/g, '');
	}
};

const projectChorusTemplate = (srcJob, srcAligned, targetJob) => {
	if (!Array.isArray(srcAligned) || !srcAligned.length || !(srcJob.length > 0) || !(targetJob.length > 0)) return null;
	const srcText = String(srcJob.text ?? '');
	const targetText = String(targetJob.text ?? '');
	const isExact = srcText === targetText;
	let srcNorm = null;
	let targetNorm = null;
	if (!isExact) {
		srcNorm = extractNormalizedCharSpans(srcText);
		targetNorm = extractNormalizedCharSpans(targetText);
		if (!srcNorm.length || srcNorm.length !== targetNorm.length) return null;
		for (let k = 0; k < srcNorm.length; k += 1) {
			if (srcNorm[k].ch !== targetNorm[k].ch) return null;
		}
	}
	const targetEnd = targetJob.start + targetJob.length;
	const srcFirstStart = Number(srcAligned[0].start_ms);
	const srcLastEnd = Number(srcAligned[srcAligned.length - 1].end_ms);
	const srcVocalSpan = Math.max(200, srcLastEnd - srcFirstStart);
	const srcOnset = Math.min(500, Math.max(0, srcFirstStart - srcJob.start));
	const hasTailMismatch = (srcJob.length - srcVocalSpan >= 5000)
		|| (targetJob.length - srcVocalSpan >= 5000);
	const baseSrcStart = hasTailMismatch ? srcFirstStart : srcJob.start;
	const baseSrcLen = hasTailMismatch ? srcVocalSpan : srcJob.length;
	const targetSpan = hasTailMismatch
		? Math.min(Math.max(200, targetJob.length - srcOnset), srcVocalSpan)
		: targetJob.length;
	const baseTargetStart = hasTailMismatch
		? targetJob.start + Math.min(srcOnset, Math.max(0, targetJob.length - targetSpan))
		: targetJob.start;
	const out = [];
	let prevEnd = baseTargetStart;
	let minK = 0;
	for (let i = 0; i < srcAligned.length; i++) {
		const s = srcAligned[i];
		let mappedStart = s.start_char;
		let mappedEnd = s.end_char;
		if (!isExact && Number.isFinite(Number(s.start_char)) && Number.isFinite(Number(s.end_char))) {
			const sc = Number(s.start_char);
			const ec = Number(s.end_char);
			let firstK = -1;
			let lastK = -1;
			for (let k = minK; k < srcNorm.length; k += 1) {
				if (srcNorm[k].end > sc && srcNorm[k].start < ec) {
					if (firstK === -1) firstK = k;
					lastK = k;
				} else if (srcNorm[k].start >= ec) {
					break;
				}
			}
			if (firstK === -1) continue;
			mappedStart = targetNorm[firstK].start;
			mappedEnd = targetNorm[lastK].end;
			minK = lastK + 1;
		}
		const rStart = Math.max(0, Math.min(1, (Number(s.start_ms) - baseSrcStart) / baseSrcLen));
		const rEnd = Math.max(rStart, Math.min(1, (Number(s.end_ms) - baseSrcStart) / baseSrcLen));
		const rawA = Math.round(baseTargetStart + rStart * targetSpan);
		const rawB = Math.round(baseTargetStart + rEnd * targetSpan);
		const a = Math.max(prevEnd, Math.min(targetEnd - 1, rawA));
		const b = Math.max(a + 1, Math.min(targetEnd, rawB));
		prevEnd = b;
		out.push({ start_char: mappedStart, end_char: mappedEnd, start_ms: a, end_ms: b });
	}
	return out.length ? out : null;
};

module.exports = {
	tokenizeLineForPrediction,
	estimateSongTempo,
	estimateLocalTempos,
	capPredictedLineLength,
	predictLineAlignment,
	calibrateLineWithAudioEnvelope,
	normalizeLyricKey,
	projectChorusTemplate,
};

		},
		"./phoneme-tables.js": (require, module, exports) => {
'use strict';

// Pure-frontend G2P tables generated from pypinyin (U+4E00..U+9FA5) and CMUdict.
const ZH_LONG_FINAL_B64 = 'EoUIWtIwBxAAANwBAgQCQAQCIAAW+YFACHKMtpACR5YRAsAAuSBACAwABMAqoCQcAQSACCAbA8KAoBoQACA0AQVWwEHqggXCN4iGkCAwCIDA6FCMIqCLY1D2BhekcjQU5BMAtkiQEki4owAMVBM+GUSJoBA32KWYgb8wIJBx+RAiCAKMDKACARChAgoJFmOpQuiUoCABoArAMzEwojGAAUQDEsQDAxxAmAAAaAAwoIAkAEGIhgChgAGQAAFESADQJDQCAAAwASAAsQCJEIAAJACCAE4IAEQFOCBJIxbAEDAAEAEgMgQSBUARABAMIcgFAgAgDZEVYABABQgKAgAwAhwYoQBasSAGgDAUgCBgBQIBAAEgDEHASQXEECDsJQYCQNUMcUwAJgYAhaoGCAwDIDAYAIKIHMoDtHAgKCQeBAAkyQKRgCoQs71sYLUKGR4yjIaEZzAgEiosvEDCEcAhQGASgSAM0gAQRjJBqQkToklwEDEiQAFQAAhBCBjN4ghAhaeAgxADEBoMDUB7gACTAUCU2hgiAHAA0NlAcmAAQm4CEAluLAg3Iu8SEKAAxQDAR4jiBUndICYI6aAYoFChAMaBQOZpDwGAhJAACBAECAGAIISBgiAENiQABiHwoDEF0QGAJJUSZAEAlyABHmaDjwQBJywJQAAFeIQeuKECgAgwAAMBKkIMAYEVRRykDPmJWgSUZgkxg5UERkCAqciLxBICGBFBRPyFoAxIABTsg0UbZlpUkBEzlQEEADMDLrAWZYAQEMAFDwzAOBWCQXgEwRMACB4cMCHOIBQIIXiCSFVJGAsAKoIRgwyUDcAKiuqIa3IzAIQ0FLEGAgFQADKkI+lIsQKgEgCAHgAQDkAQBIAMIICARAEBAAABAwCshB4gAKQCCE4gqQUjAAEAhwAUCGcSMIaQYDByC8EQDwgAMxAoCQaIAgTQEAiAHxYxFMBwFoyT1AASIaYKyAkgEABBAMKwaw2oRgDIAkEAygA6FKpkgAADBSGACgI8ECQACIAFhHIA0RNEQO05cQqIAYRQwTNAZGEGAMULBIMVBIUrEGgATMgO3wIAQBiAyAiLNRJAAQ4AQIJvMQAYJIAAAxAAJJAsCQISCIJAUoQPECiDQgrKC4CjYBCAgKUDbIRHEgJEABrEEskG0GAQBIjg8AIAygAAsFAhUmgEgKCJQ9IIKQQqGwKDPJ6iAIQY4CLKGgiVBAMUA80QRUEAySBAWABpnkMWDtBFADBABQaIAAoQAhC4IAoAUGImqQgVAACAAQAgOAgIFoYowwNhEQTBkJyaA2AA0ACIAQAEBgMIwgEKukBADAFEECVQB/AACDCYJCVMkfUIgKhZihBJUAnSAEMlHWIEI5oAgEYOIGKwgcCexQUyiK2AABBAAJxCICFEQAkgBUjEigpjXc3nCQUYBAEAEFxIxCANJBMADGAIDwAEGAWiEInYkcAcMYsWCRZU0LYAJQCpbAKKOFLYJhAxAghSpsAIIADEJyDvMH/JDCQQAAkBJLZYpADkoUBJAsoAjEACDFBE0oihASD1SCoEMEHkOCDhAOAgMMCEZRAC4AKFoRiYiFEKSeMgoIRkAUSlTJNoMkgUFBiExwIQANoSQAojYjKQFEAZygIQULTfKASiBDSSSpSWIBgJgAGE0AkUU1BmhuJi2CHzIZcgTCIAAQBAHGgAkAEC4AAQqB8ErgHsQACAKAggAjEUgp3AIhBsODUIgMQAKUQrAAAiQQKIKITMIdOQQQQFVthMQiVKGQEAhBgQhaKIhaSIEIjVHAEAqRGQAQRAEACgA7gWYJM0qzCAmo0GASExKCNjMJKAREQYOCVbAApoZIBmIEAUBAGgAQBQAQANkBCACAAAJxQAtAADQAQKQLAgwRIAKkAQFQlUiaZAcugXEECy6HWCkvjxyU4RoUCjAhAgAFygFqUw0DKKzAGKgXAG6C4g5sVAkA+woIoAAU2x4ggAYgAAQylVjwAQgwAAEIPACmhYCkAMg2tBMCAAAAECIIAILFhAxpwjGkteSIgRCgwOwAyDmN0MH3Qg1iEaAkwJGjYIlQYkUOKKQBRGaUEUQiSECIGGzAcYqhg4wUkhKKE/wV4aHwAiAADABJaghWZdg0oLQBBpwAYUQgBAKgAgBiTBwGxQAlfdHXIAAEwaAUeCkAEISBHASdI5A6AYLKIgBJNCAVBGIAlKVSMIyEuDzYTEigL4gNEKQiAEARANAo6HMsRYIoJHoSMwi0SEAAIACIATOIoFgEQLEgDAtxKAbAh9yiUNQaogAIAQBHJIiAFEbjIAQAEQVGJEgDESAPgIh0IGkA6iKFBGUBiIgDKCkQATBEeEBLTVAhBKgQACaQ2oApZCAgAAqkiqABCzhEIBEAFNjFsAkWEAECCKMWVHgBBCqAUYAAEoAQoYEUSIDBAEgAqiQKGEEiACRkgYAgyCoCnRhMQigJYCwA1ngIA0BCiiBZAPnDAgxRAiRg4AADUNAUKQdiECAckAIgQAAAABQAFwRAEgLFiOAAAlQgCccAtQkgMBKAEACgQkOAIwIGg4AQcgBEAhBDQAxBgAgBAGABCoAKAAEUGIREaEEoZFgrCBADgNRSGMkBqYpIQacCQBIBAiEmJqARRYBAQIEoQCBLiSAAgEUUCoACjAQCBRiBBTpIgBEA4AJABEAASIJAhgBkDogMEWk2CFQIEMF1OQQgAIgIgEBZUACgAABKAQPAAwEAMgAJgqqQIKLgEwAm04FoJwQAVycQKkAUFAlSAQGIwAAUSAT+EggJoQIEnYMYcAoEIAwQCSAYjKGKAAgssMJwJIBFAkACgBEiMgTAwwAIQQIAIAyQCAEUAnLKrGCBAQgEYnQAUSggwQNiChqijIDVgEAIgAQieBAEAEiDlQBCFFoCABqaAAFEoAAZCCATCAAELACEFA8hE4QI4ZgGCixAgQh0ygQgS+REkIJIUWSAQWFQHMgZp5YkAUuIA5gAYj0AGIWcfCDYIQX4ELmEhDBCqoDjzIkWxiBNJIgRQMDogogkhYUGkZwAmIRAABYyluABjinAhOyaEEcA5ohFBAAAXAwTgYglwAQASACEJSjmCIIoFBJAKgZkEgABRgBBAgGCkgJgAAYphQBIG7IIDJiIEF3z9MFAAAaICsbzCyACRjghQAAIAClyyQACUAAhwBIgEsH0Gg0AJMaWAKg0OQBNjXAgcIEQAArA4AQEMlCQMQEJiIlICAFGAAMAJEQAAAADJQBOQKgCYGEYA3CpghiBggOARaCiAAEiuQQMWAAMKASUWUCAhAEegLEvISgYAEAGMEgIIgEIEIwoAgQEoAAYJhxIiAZUHSA0YClKAYgkL0UAJaQQFACsQAQFpNcsiBgIcWAjCgWCAgHARJUBgwCsIiAogAUImQkgQKAIy5RxBAoARIQNQYGgDKgM2MyAnIiIgNgEhGnRsAAkBDBQykBNiaEEQgAQCgQEgi5UBFAgFAAwAAFwAACFDgnQYA';
const ZH_NO_INIT_B64 = 'AAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAABAAAAAkAAAAAAAQAAAAAAAABAAAAAAAAAAAAAAQAAAAQAAAAAAAAAAEAAAAAAAACABAAAACAAAAAIAAAAUAAAAAAAAAAAAAAAAAAAAEAAAAAAIAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAQAEAQAAAAAAgAEEAAAAAAAAAAAAAAAQAEAAAIACAgCAAAAAAAAAAGAAACAUAAAEAAAAAAAgAAAAAkAAEEAAAAAAAgAAAQAAAAAAAQEAAAAICIAQAEEAAAAAAAAgAAAASCAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAIAIAAAAAAAiAACAAAAACAAAAABAgAAEAAAAAAAACAAAABAAAAAAAAAAQAAAQAAAAAAAAAAAAAAAAAAQAAAKIAAAAAAAAAAAAAgQAAAAAAAEAAAAAAACAgAMABAAAAAAIAAAAAIAAABAAQAAAEAACAAAAAAAAAAgAAAAAAAAAAAAAAAAIAAAAAAAAAAAAAAAAAAAAAHAAAAAAAAAAAAgAAIACACAACAAABAQDCQAAAAwAAAAAAAAAAAIAAAAAAAAAAACAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAgAAQAAAAAAAAgAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAJAAAAAAAAABAAAAAAAAAIAAAAAACAIAAAAAAAAAAABBAAAAAAAAAAAAAAABAggAAAAAAAAAAAAAAACAAAAAAAAgBAAAAAgAAAAAAAAgAAAAAAAAAIAAAABAAAAAAAAAAACAAAAAAAAAAAAAAAAQAAAAAAAAAAAEAAAAgIAAAAAQAAAAAAAAAAAAAAAAAASAAAAAAAAAAAAAAAAAABAAAAACgAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAoAAAAAAAAACAAAgACAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAgAAAAAAAAAAAAQAAAAAAAAAYAAAAAMAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAACAEAAAAAAAACAAAABAAABQAAAAAQAAAAAAAAQAEAAAQBAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAgAAgAAACAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABQAAAAAAAAEAAAAAABAAAAAAAAAAAAAAAAAAAAAQAAAgAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAABABAAAAAAAAAAAAAAQAAAAAAkAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAADAAAAAAAAAAAAAAAIAAAAAAAIAAQAAAAAACAAAAAAAAAAAAAgAAAAQAAQAAAAAAAAAAAgAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgEAAAAAAAAAAAAAQAAAAAAAAAAAGBIAAAAAAQAAAQAgAAAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAAgAAAAAAQAAAAAEBAAABAAJACAAAAAAAAAAgAAAAAAAAAQAAIAAAAAAAAAADAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAABCBAAQAABAAAgAAIAAAAAAAgAAAAAAAEAAAAAAAAAAAAAGAAAAAAAAAAAAAAAAFCAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAQABAAAAAAAAAAAAAAAAAAAABgAAAAAAAAAAAAAAAQAAAAAAAAAABAAAAAAAAAAABgABAAAAAAAAAAAAAAAAAAgAAAAAAAgAAAAAAAQAAAAECAAAAQAAAAAQAAAAAAAAEAAACAAAAAEAgAAAAAAAAAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAABAAAAAAAAAAAACAAAAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAEAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAACAAAAAAAAAAAAAAACAEABSAAAAAAAAAAABAACAAAAAAAAACIAQAQAAAABAAEACAAAAAAEAIAAAAAAABAAAAAEAIAAAAAAAAAgAAAAAgACAAAAEAIAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAAAAIAARAAAEAAAAAAAAAAAAAEAAgAAAAAAAAAAAAAAAAgAAAAgAAAAAAAAAAAAAAkAAAAAEACIAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAIAAAABAAAAAAAAAAAAAQAAAAAAAEBAAAAAAAAAQAAABAEAAAAAAAAABAAAAAAABAAAAAAAAAABARAAAAAAAAAAAAAAAAAAAEAAAAAAgAAAAAAAAAAAAAAAAQAAAAgAIAAIAAAAICAAAAAAAAAAAQAAAAAAgAAEIAAAAAAAAAAAIAAAAABAIEAAAIAAAAAAAAQAEEAIgAAAAAAAAAAAAEAAAAAACAAABACAAAAAAAAADAAACAAAAAAAAAAAAAAIAAIAMAAAAAAAGAAAAAAAAAAAAAkAAAAAAAAAAAAAAAAABAIAAACBAAAAAAAAAAggAAAAAAYAAAAAAAAAAAQAAAJAAAAAAAAAAIAAAAAAAAAAAAAEACAAAAAAAAAAAAgAAAAAAAAAAAAAAAAADAAAAAAAADAAAAAAAAAAAAAAAAAAAABAAAEBAAAAAAAAAiAAAAAIAAAAAAAEBAAAAAAAAAAQAAAAIACAAABAGAABAAAAAAgBAAAAAAAAJAAAAAAAAAAAAAgAAABIBCAAAAAAAAAAAAAAAAAAAAAAAAAgAAAgAAAAAAAAAAIAAAAAABgAAAAAAAA';
const EN_WORD_WEIGHTS = {"through":1.56,"though":1.53,"thought":1.56,"queue":1.56,"beautiful":4.4,"people":2.84,"world":1.84,"every":3.28,"heaven":2.84,"forever":3.56,"together":3.84,"believe":2.84,"breathe":1.84,"fire":2.53,"hour":2.25,"choir":2.81,"rhythm":2.84,"ocean":2.81,"heart":1.84,"night":1.81,"light":1.81,"eyes":1.53,"tears":1.84,"dreams":2.12,"smile":2.09,"while":1.81,"time":1.81,"life":1.81,"love":1.56,"roses":3.09,"where":1.56,"there":1.56,"their":1.56,"would":1.56,"could":1.56,"should":1.56,"someone":3.12,"something":3.12,"everything":4.12,"nothing":2.84,"tonight":3.09,"tomorrow":4.09,"yesterday":4.37,"memory":3.56,"melody":3.84,"lonely":3.09,"only":2.81,"always":3.09,"away":2.53,"again":2.56,"against":3.12,"because":2.84,"before":2.84,"behind":3.37,"between":3.12,"beyond":2.84,"change":2.09,"chance":1.84,"close":2.09,"come":1.56,"done":1.56,"gone":1.56,"have":1.56,"give":1.56,"live":1.81,"move":1.56,"prove":1.84,"some":1.56,"none":1.56,"one":1.56,"once":1.84,"two":1.28,"you":1.28,"your":1.56,"our":2.25,"are":1.28,"were":1.28,"here":1.56,"heard":1.56,"earth":1.28,"learn":1.56,"year":1.56,"near":1.56,"fear":1.56,"clear":1.84,"dear":1.56,"bear":1.56,"wear":1.56,"swear":1.84,"break":2.09,"great":2.09,"dead":1.56,"head":1.56,"bread":1.84,"ready":2.56,"heavy":2.56,"steady":2.84,"already":3.84,"water":2.56,"father":2.56,"mother":2.56,"brother":2.84,"other":2.28,"another":3.56,"flower":2.81,"power":2.53,"tower":2.53,"shower":2.53,"shadow":2.81,"window":3.09,"follow":2.81,"hollow":2.81,"sorrow":2.81,"borrow":2.81,"yellow":2.81,"pillow":2.81,"narrow":2.81,"arrow":2.53,"quiet":3.09,"silence":3.37,"science":3.09,"diamond":3.37,"giant":3.09,"lion":2.81,"angel":3.09,"danger":3.09,"stranger":3.65,"finger":2.84,"singer":2.56,"younger":2.84,"longer":2.84,"stronger":3.4,"answer":2.56,"laughter":2.84,"daughter":2.56,"caught":1.56,"taught":1.56,"brought":1.84,"fought":1.56,"bought":1.56,"ought":1.28,"enough":2.56,"tough":1.56,"rough":1.56,"laugh":1.56,"cough":1.56,"high":1.53,"sigh":1.53,"might":1.81,"right":1.81,"sight":1.81,"bright":2.09,"flight":2.09,"fright":2.09,"midnight":3.37,"sunlight":3.37,"moonlight":3.37,"starlight":3.65,"daylight":3.34,"goodbye":3.09,"sky":1.81,"fly":1.81,"cry":1.81,"try":1.81,"why":1.53,"my":1.53,"by":1.53,"lies":1.81,"dies":1.81,"skies":2.09,"fries":2.09,"piece":1.56,"peace":1.56,"friend":2.12,"field":1.84,"yield":1.84,"shield":1.84,"grief":1.84,"brief":1.84,"chief":1.56,"thief":1.56,"build":1.84,"built":1.84,"guilt":1.84,"guitar":2.84,"guess":1.56,"guest":1.84,"guard":1.84,"guide":1.81,"beauty":2.84,"music":3.12,"future":2.84,"nature":2.81,"picture":2.84,"capture":2.84,"treasure":2.84,"pleasure":2.84,"measure":2.56,"sure":1.56,"pure":1.84,"cure":1.84,"desire":3.81,"higher":2.53,"tired":2.81,"wire":2.53,"entire":3.81,"admire":3.09,"inspire":3.37,"empire":3.81,"whole":1.81,"whose":1.56,"who":1.28,"whom":1.56,"write":1.81,"wrong":1.56,"wrap":1.56,"wrist":1.84,"know":1.53,"knew":1.28,"known":1.81,"knee":1.28,"knife":1.81,"knock":1.56,"knot":1.56,"sign":1.81,"design":3.09,"reign":1.81,"foreign":2.84,"island":3.09,"listen":2.84,"often":2.84,"soften":2.84,"castle":2.84,"whistle":2.84,"hustle":2.84,"muscle":2.84,"autumn":2.56,"column":2.84,"solemn":2.84,"climb":2.09,"comb":1.81,"lamb":1.56,"numb":1.56,"thumb":1.56,"bomb":1.56,"tomb":1.56,"womb":1.56,"debt":1.56,"doubt":1.81,"subtle":2.84,"honest":2.84,"honor":2.28,"ghost":2.09,"echo":2.53,"chaos":2.81,"chorus":2.84,"ache":1.53,"stomach":3.12,"school":1.84,"scheme":1.84,"machine":2.84,"shine":1.81,"mine":1.81,"line":1.81,"fine":1.81,"wine":1.81,"pine":1.81,"vine":1.81,"divine":3.09,"define":3.09,"combine":3.37,"blind":2.37,"find":2.09,"kind":2.09,"mind":2.09,"wind":2.09,"wild":2.09,"child":2.09,"mild":2.09,"cold":2.09,"gold":2.09,"hold":2.09,"old":1.81,"sold":2.09,"told":2.09,"bold":2.09,"fold":2.09,"roll":1.81,"soul":1.81,"bowl":1.81,"control":3.65,"most":2.09,"post":2.09,"host":2.09,"lost":1.84,"cost":1.84,"rose":1.81,"chose":1.81,"those":1.81,"nose":1.81,"pose":1.81,"glow":1.81,"flow":1.81,"grow":1.81,"show":1.53,"slow":1.81,"snow":1.81,"blow":1.81,"throw":1.81,"below":2.81,"now":1.53,"how":1.53,"cow":1.53,"bow":1.53,"vow":1.53,"allow":2.53,"crowd":2.09,"cloud":2.09,"loud":1.81,"proud":2.09,"sound":2.09,"round":2.09,"found":2.09,"ground":2.37,"bound":2.09,"wound":2.09,"around":2.81,"down":1.81,"town":1.81,"crown":2.09,"drown":2.09,"brown":2.09,"clown":2.09,"frown":2.09,"gown":1.81,"voice":1.81,"choice":1.81,"noise":1.81,"joy":1.53,"boy":1.53,"toy":1.53,"destroy":3.37,"enjoy":2.81,"employ":3.09,"royal":2.81,"loyal":2.81,"rain":1.81,"pain":1.81,"vain":1.81,"gain":1.81,"main":1.81,"plain":2.09,"train":2.09,"chain":1.81,"brain":2.09,"drain":2.09,"stain":2.09,"remain":3.09,"explain":3.65,"wait":1.81,"faith":1.81,"day":1.53,"way":1.53,"say":1.53,"stay":1.81,"play":1.81,"pray":1.81,"gray":1.81,"may":1.53,"pay":1.53,"lay":1.53,"ray":1.53,"bay":1.53,"today":2.81,"okay":2.78,"dream":1.84,"stream":2.12,"scream":2.12,"cream":1.84,"team":1.56,"beam":1.56,"gleam":1.84,"seem":1.56,"seen":1.56,"been":1.56,"green":1.84,"queen":1.84,"screen":2.12,"sweet":1.84,"street":2.12,"meet":1.56,"feet":1.56,"beat":1.56,"heat":1.56,"seat":1.56,"neat":1.56,"treat":1.84,"repeat":2.84,"part":1.84,"start":2.12,"dark":1.84,"spark":2.12,"mark":1.84,"park":1.84,"star":1.84,"far":1.56,"car":1.56,"scar":1.84,"war":1.56,"door":1.56,"floor":1.84,"more":1.56,"core":1.56,"sore":1.56,"tore":1.56,"wore":1.56,"shore":1.56,"store":1.84,"score":1.84,"never":2.56,"ever":2.28,"over":2.53,"under":2.56,"wonder":2.84,"thunder":2.84,"summer":2.56,"winter":2.84,"river":2.56,"silver":2.84,"mirror":2.56,"better":2.56,"letter":2.56,"matter":2.56,"shatter":2.56,"scatter":2.84,"little":2.84,"middle":2.84,"riddle":2.84,"simple":3.12,"single":3.12,"sparkle":3.4,"circle":2.84,"purple":2.84,"gentle":3.12,"candle":3.12,"handle":3.12,"battle":2.84,"bottle":2.84,"settle":2.84,"pretty":2.84,"city":2.56,"pity":2.56,"empty":2.84,"twenty":3.12,"plenty":3.12,"happy":2.56,"sorry":2.56,"worry":2.28,"hurry":2.28,"carry":2.56,"marry":2.56,"starry":2.84,"story":2.84,"glory":2.84,"history":3.84,"mystery":3.84,"victory":4.12,"century":3.84,"energy":3.56,"fantasy":4.12,"ecstasy":4.12,"symphony":4.12,"harmony":4.12,"destiny":4.12,"eternity":4.84,"infinity":5.12,"reality":4.84,"gravity":4.12,"serenity":4.84,"clarity":4.12,"purity":4.12,"duty":2.56,"party":2.84,"dirty":2.56,"thirty":2.56,"forty":2.84,"fifty":2.84,"sixty":3.12,"seventy":4.12,"eighty":2.53,"ninety":3.09,"hundred":3.4,"thousand":3.37,"million":3.12,"billion":3.12,"second":3.12,"minute":2.84,"moment":3.37,"morning":3.12,"evening":2.84,"sunshine":3.37,"rainbow":3.34,"heartbeat":3.4,"footstep":3.4,"tear":1.56,"years":1.84,"fears":1.84,"ear":1.28,"ears":1.56,"hear":1.56,"appear":2.56,"disappear":4.12,"remember":4.12,"september":4.4,"november":4.37,"december":4.12,"february":5.4,"january":5.12,"saturday":3.84,"wednesday":3.12,"thursday":3.09,"tuesday":2.84,"monday":2.84,"friday":3.09,"sunday":3.09,"baby":2.81,"maybe":2.81,"lady":2.81,"crazy":3.09,"lazy":2.81,"hazy":2.81,"daisy":2.81,"devil":2.84,"evil":2.56,"level":2.84,"rebel":2.84,"travel":3.12,"novel":2.84,"model":2.84,"hotel":3.09,"motel":3.09,"channel":2.84,"tunnel":2.84,"funnel":2.84,"panel":2.84,"petal":2.84,"metal":2.84,"final":3.09,"total":3.09,"local":3.09,"vocal":3.09,"vital":3.09,"fatal":3.09,"special":3.12,"social":3.09,"crucial":3.12,"official":3.84,"artificial":5.4,"superficial":5.4,"nation":3.09,"station":3.37,"passion":2.84,"fashion":2.84,"action":2.84,"fraction":3.4,"motion":3.09,"emotion":4.09,"devotion":4.37,"potion":3.09,"notion":3.09,"vision":2.84,"mission":2.84,"decision":4.12,"illusion":3.84,"confusion":4.68,"delusion":4.12,"explosion":4.93,"question":3.4,"suggestion":4.4,"opinion":4.12,"union":3.12,"companion":4.68,"champion":4.12,"canyon":3.12,"crayons":3.37,"reason":2.84,"season":2.84,"prison":3.12,"poison":3.09,"person":2.84,"lesson":2.84,"blossom":3.12,"awesome":2.56,"handsome":3.12,"ransom":3.12,"freedom":3.12,"kingdom":3.12,"wisdom":3.12,"random":3.12,"seldom":3.12,"phantom":3.12,"symptom":3.4,"system":3.12,"whisper":2.84,"echoes":2.81,"heroes":3.09,"zeroes":3.09,"goes":1.81,"does":1.56,"shoes":1.56,"blues":1.84,"clues":1.84,"views":1.84,"news":1.56,"flew":1.56,"blew":1.56,"grew":1.56,"drew":1.56,"threw":1.56,"chew":1.28,"crew":1.56,"brew":1.56,"dew":1.28,"few":1.56,"new":1.28,"pew":1.56,"sew":1.53,"stew":1.56,"view":1.56};
const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const decodeBase64Bytes = (b64) => {
	if (typeof atob === 'function') {
		const bin = atob(b64);
		const out = new Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
		return out;
	}
	if (typeof Buffer !== 'undefined') {
		return new Uint8Array(Buffer.from(b64, 'base64'));
	}
	const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
	const len = Math.floor((clean.length * 3) / 4);
	const out = new Uint8Array(len);
	let p = 0;
	for (let i = 0; i < clean.length; i += 4) {
		const a = B64_CHARS.indexOf(clean[i]);
		const b = B64_CHARS.indexOf(clean[i + 1]);
		const c = i + 2 < clean.length ? B64_CHARS.indexOf(clean[i + 2]) : -1;
		const d = i + 3 < clean.length ? B64_CHARS.indexOf(clean[i + 3]) : -1;
		if (p < len) out[p++] = (a << 2) | (b >> 4);
		if (c >= 0 && p < len) out[p++] = ((b & 15) << 4) | (c >> 2);
		if (d >= 0 && p < len) out[p++] = ((c & 3) << 6) | d;
	}
	return out;
};
let zhLongBitmap = null;
let zhNoInitBitmap = null;
const getZhCharWeight = (ch) => {
	const code = ch.charCodeAt(0);
	if (code < 0x4E00 || code > 0x9FA5) return 1.08;
	if (!zhLongBitmap) {
		zhLongBitmap = decodeBase64Bytes(ZH_LONG_FINAL_B64);
		zhNoInitBitmap = decodeBase64Bytes(ZH_NO_INIT_B64);
	}
	const idx = code - 0x4E00;
	const byteIdx = idx >> 3;
	const mask = 1 << (idx & 7);
	const isLong = (zhLongBitmap[byteIdx] & mask) !== 0;
	const noInit = (zhNoInitBitmap[byteIdx] & mask) !== 0;
	return 1.0 + (noInit ? 0 : 0.08) + (isLong ? 0.18 : 0);
};
const EN_SYLLABLE_EXCEPTIONS = {
	beautiful: ['beau', 'ti', 'ful'],
	tomorrow: ['to', 'mor', 'row'],
	forever: ['for', 'ev', 'er'],
	together: ['to', 'geth', 'er'],
	remember: ['re', 'mem', 'ber'],
	everything: ['ev', 'ery', 'thing'],
	everyone: ['ev', 'ery', 'one'],
	every: ['ev', 'ery'],
	someone: ['some', 'one'],
	something: ['some', 'thing'],
	nothing: ['noth', 'ing'],
	tonight: ['to', 'night'],
	today: ['to', 'day'],
	yesterday: ['yes', 'ter', 'day'],
	heaven: ['heav', 'en'],
	heavenly: ['heav', 'en', 'ly'],
	people: ['peo', 'ple'],
	memory: ['mem', 'o', 'ry'],
	memories: ['mem', 'o', 'ries'],
	melody: ['mel', 'o', 'dy'],
	lonely: ['lone', 'ly'],
	only: ['on', 'ly'],
	always: ['al', 'ways'],
	away: ['a', 'way'],
	again: ['a', 'gain'],
	against: ['a', 'gainst'],
	because: ['be', 'cause'],
	before: ['be', 'fore'],
	behind: ['be', 'hind'],
	between: ['be', 'tween'],
	beyond: ['be', 'yond'],
	already: ['al', 'read', 'y'],
	another: ['an', 'oth', 'er'],
	wonderful: ['won', 'der', 'ful'],
	emotion: ['e', 'mo', 'tion'],
	universe: ['u', 'ni', 'verse'],
	paradise: ['par', 'a', 'dise'],
	disappear: ['dis', 'ap', 'pear'],
	running: ['run', 'ning'],
	falling: ['fall', 'ing'],
	dreaming: ['dream', 'ing'],
	believing: ['be', 'liev', 'ing'],
	believe: ['be', 'lieve'],
	feeling: ['feel', 'ing'],
	feelings: ['feel', 'ings'],
	holding: ['hold', 'ing'],
	calling: ['call', 'ing'],
	waiting: ['wait', 'ing'],
	starlight: ['star', 'light'],
	moonlight: ['moon', 'light'],
	sunlight: ['sun', 'light'],
	midnight: ['mid', 'night'],
	daylight: ['day', 'light'],
	heartbeat: ['heart', 'beat'],
	goodbye: ['good', 'bye'],
	anyway: ['an', 'y', 'way'],
	anything: ['an', 'y', 'thing'],
	anywhere: ['an', 'y', 'where'],
	never: ['nev', 'er'],
	ever: ['ev', 'er'],
	over: ['o', 'ver'],
	under: ['un', 'der'],
	better: ['bet', 'ter'],
	summer: ['sum', 'mer'],
	winter: ['win', 'ter'],
	river: ['riv', 'er'],
	silver: ['sil', 'ver'],
	shadow: ['shad', 'ow'],
	window: ['win', 'dow'],
	follow: ['fol', 'low'],
	sorrow: ['sor', 'row'],
	flower: ['flow', 'er'],
	power: ['pow', 'er'],
	water: ['wa', 'ter'],
	little: ['lit', 'tle'],
	bottle: ['bot', 'tle'],
	battle: ['bat', 'tle'],
	happy: ['hap', 'py'],
	sorry: ['sor', 'ry'],
	story: ['sto', 'ry'],
	glory: ['glo', 'ry'],
	baby: ['ba', 'by'],
	maybe: ['may', 'be'],
	music: ['mu', 'sic'],
	magic: ['mag', 'ic'],
	broken: ['bro', 'ken'],
	open: ['o', 'pen'],
	eternity: ['e', 'ter', 'ni', 'ty'],
	infinity: ['in', 'fin', 'i', 'ty'],
	reality: ['re', 'al', 'i', 'ty'],
	harmony: ['har', 'mo', 'ny'],
	symphony: ['sym', 'pho', 'ny'],
	destiny: ['des', 'ti', 'ny'],
	history: ['his', 'to', 'ry'],
	mystery: ['mys', 'te', 'ry'],
	silence: ['si', 'lence'],
	diamond: ['di', 'a', 'mond'],
	angel: ['an', 'gel'],
	stranger: ['stran', 'ger'],
	danger: ['dan', 'ger'],
	rainbow: ['rain', 'bow'],
	sunshine: ['sun', 'shine'],
	morning: ['morn', 'ing'],
	evening: ['eve', 'ning'],
	thousand: ['thou', 'sand'],
	million: ['mil', 'lion'],
	second: ['sec', 'ond'],
	minute: ['min', 'ute'],
	moment: ['mo', 'ment'],
	promise: ['prom', 'ise'],
	without: ['with', 'out'],
	within: ['with', 'in'],
	around: ['a', 'round'],
	along: ['a', 'long'],
	alone: ['a', 'lone'],
	alive: ['a', 'live'],
	awake: ['a', 'wake'],
	about: ['a', 'bout'],
	above: ['a', 'bove'],
	across: ['a', 'cross'],
	after: ['af', 'ter'],
	until: ['un', 'til'],
	into: ['in', 'to'],
	onto: ['on', 'to'],
	upon: ['u', 'pon'],
};
const EN_ONSET_3 = new Set(['str', 'spr', 'scr', 'thr', 'shr']);
const EN_ONSET_2 = new Set([
	'bl', 'br', 'ch', 'cl', 'cr', 'dr', 'fl', 'fr', 'gh', 'gl', 'gr',
	'ph', 'pl', 'pr', 'sc', 'sh', 'sk', 'sl', 'sm', 'sn', 'sp', 'st',
	'sw', 'th', 'tr', 'tw', 'wh', 'wr',
]);
const splitEnglishWordToSyllables = (word) => {
	const raw = String(word ?? '');
	if (!raw || raw.length < 4 || !/^[A-Za-z]+(?:'[A-Za-z]+)*$/.test(raw)) return [raw];
	const lower = raw.toLowerCase();
	if (Object.prototype.hasOwnProperty.call(EN_SYLLABLE_EXCEPTIONS, lower)) {
		const template = EN_SYLLABLE_EXCEPTIONS[lower];
		if (template.join('') === lower) {
			const out = [];
			let pos = 0;
			for (const seg of template) {
				out.push(raw.slice(pos, pos + seg.length));
				pos += seg.length;
			}
			return out.length ? out : [raw];
		}
	}
	if (lower.includes("'")) {
		const base = lower.slice(0, lower.indexOf("'"));
		if (base.length < 5) return [raw];
	}
	const core = lower.replace(/'[a-z]*$/, '');
	const nuclei = [];
	const vRe = /[aeiouy]+/g;
	let vm;
	while ((vm = vRe.exec(core)) !== null) {
		nuclei.push([vm.index, vm.index + vm[0].length]);
	}
	if (nuclei.length > 1) {
		const last = nuclei[nuclei.length - 1];
		const endsAtCore = last[1] === core.length;
		if (core.length > 3 && endsAtCore && core[last[0]] === 'e' && last[1] - last[0] === 1
			&& !/(?:le|ee|oe|ye)$/.test(core)) {
			nuclei.pop();
		} else if (core.length > 4 && /[^td]ed$/.test(core) && last[0] === core.length - 2) {
			nuclei.pop();
		} else if (core.length > 4 && /[^sxzch]es$/.test(core) && last[0] === core.length - 2) {
			nuclei.pop();
		}
	}
	if (nuclei.length <= 1) return [raw];
	const cuts = [0];
	for (let i = 0; i < nuclei.length - 1; i += 1) {
		const cStart = nuclei[i][1];
		const cEnd = nuclei[i + 1][0];
		const cLen = cEnd - cStart;
		let cut = cStart;
		if (cLen >= 2) {
			const cluster = core.slice(cStart, cEnd);
			if (cLen >= 3 && EN_ONSET_3.has(cluster.slice(-3))) {
				cut = cEnd - 3;
			} else if (EN_ONSET_2.has(cluster.slice(-2))) {
				cut = cEnd - 2;
			} else {
				cut = cEnd - 1;
			}
		}
		if (cut > cuts[cuts.length - 1] && cut < raw.length) {
			cuts.push(cut);
		}
	}
	cuts.push(raw.length);
	const parts = [];
	for (let i = 0; i < cuts.length - 1; i += 1) {
		if (cuts[i + 1] > cuts[i]) parts.push(raw.slice(cuts[i], cuts[i + 1]));
	}
	return parts.length ? parts : [raw];
};
const ZH_LIGHT_PARTICLES = new Set(['的', '了', '着', '过', '地', '得', '呢', '吗', '吧', '嘛', '么']);
const EN_FUNCTION_WORDS = new Set([
	'the', 'a', 'an', 'of', 'to', 'in', 'on', 'at', 'for', 'and', 'or', 'but', 'nor', 'so', 'as', 'by',
	'is', 'am', 'are', 'was', 'were', 'be', 'been', 'has', 'have', 'had', 'do', 'does', 'did',
	'it', 'its', 'my', 'your', 'his', 'her', 'our', 'their', 'this', 'that', 'with', 'from',
]);

const KANA_DIGRAPHS = {
	'キャ': ['kya'], 'キュ': ['kyu'], 'キョ': ['kyo'], 'キェ': ['kye'],
	'シャ': ['sha', 'sya'], 'シュ': ['shu', 'syu'], 'ショ': ['sho', 'syo'], 'シェ': ['she'],
	'チャ': ['cha', 'tya'], 'チュ': ['chu', 'tyu'], 'チョ': ['cho', 'tyo'], 'チェ': ['che'],
	'ニャ': ['nya'], 'ニュ': ['nyu'], 'ニョ': ['nyo'],
	'ヒャ': ['hya'], 'ヒュ': ['hyu'], 'ヒョ': ['hyo'],
	'ミャ': ['mya'], 'ミュ': ['myu'], 'ミョ': ['myo'],
	'リャ': ['rya'], 'リュ': ['ryu'], 'リョ': ['ryo'],
	'ギャ': ['gya'], 'ギュ': ['gyu'], 'ギョ': ['gyo'],
	'ジャ': ['ja', 'jya', 'zya'], 'ジュ': ['ju', 'jyu', 'zyu'], 'ジョ': ['jo', 'jyo', 'zyo'], 'ジェ': ['je'],
	'ヂャ': ['ja', 'dya'], 'ヂュ': ['ju', 'dyu'], 'ヂョ': ['jo', 'dyo'],
	'ビャ': ['bya'], 'ビュ': ['byu'], 'ビョ': ['byo'],
	'ピャ': ['pya'], 'ピュ': ['pyu'], 'ピョ': ['pyo'],
	'ティ': ['ti'], 'トゥ': ['tu'], 'ディ': ['di'], 'ドゥ': ['du'],
	'ファ': ['fa'], 'フィ': ['fi'], 'フェ': ['fe'], 'フォ': ['fo'],
	'ウィ': ['wi'], 'ウェ': ['we'], 'ウォ': ['wo'],
	'ヴァ': ['va'], 'ヴィ': ['vi'], 'ヴェ': ['ve'], 'ヴォ': ['vo'],
};
const KANA_SINGLES = {
	'ア': ['a'], 'イ': ['i'], 'ウ': ['u'], 'エ': ['e'], 'オ': ['o'],
	'カ': ['ka'], 'キ': ['ki'], 'ク': ['ku'], 'ケ': ['ke'], 'コ': ['ko'],
	'サ': ['sa'], 'シ': ['shi', 'si'], 'ス': ['su'], 'セ': ['se'], 'ソ': ['so'],
	'タ': ['ta'], 'チ': ['chi', 'ti'], 'ツ': ['tsu', 'tu'], 'テ': ['te'], 'ト': ['to'],
	'ナ': ['na'], 'ニ': ['ni'], 'ヌ': ['nu'], 'ネ': ['ne'], 'ノ': ['no'],
	'ハ': ['ha', 'wa'], 'ヒ': ['hi'], 'フ': ['fu', 'hu'], 'ヘ': ['he', 'e'], 'ホ': ['ho'],
	'マ': ['ma'], 'ミ': ['mi'], 'ム': ['mu'], 'メ': ['me'], 'モ': ['mo'],
	'ヤ': ['ya'], 'ユ': ['yu'], 'ヨ': ['yo'],
	'ラ': ['ra'], 'リ': ['ri'], 'ル': ['ru'], 'レ': ['re'], 'ロ': ['ro'],
	'ワ': ['wa'], 'ヰ': ['i'], 'ヱ': ['e'], 'ヲ': ['o', 'wo'], 'ン': ['n', 'm'],
	'ガ': ['ga'], 'ギ': ['gi'], 'グ': ['gu'], 'ゲ': ['ge'], 'ゴ': ['go'],
	'ザ': ['za'], 'ジ': ['ji', 'zi'], 'ズ': ['zu'], 'ゼ': ['ze'], 'ゾ': ['zo'],
	'ダ': ['da'], 'ヂ': ['ji', 'di'], 'ヅ': ['zu', 'du'], 'デ': ['de'], 'ド': ['do'],
	'バ': ['ba'], 'ビ': ['bi'], 'ブ': ['bu'], 'ベ': ['be'], 'ボ': ['bo'],
	'パ': ['pa'], 'ピ': ['pi'], 'プ': ['pu'], 'ペ': ['pe'], 'ポ': ['po'],
	'ヴ': ['vu'],
};

const KO_COMPOUND_VOWELS = new Set([2, 3, 6, 7, 9, 10, 11, 14, 15, 16, 19]);

const getEnSyllableWeight = (part, idx = 0, totalParts = 1) => {
	const lower = String(part ?? '').toLowerCase();
	if (!lower) return 0.45;
	const hasDiph = /ai|ay|oi|oy|ou|ow|au|aw|ei|ey|ie|ea|ee|oo/.test(lower);
	const consonants = (lower.match(/[bcdfghjklmnpqrstvwxz]/g) || []).length;
	let w = Math.max(0.45, (hasDiph ? 1.25 : 1.0) + consonants * 0.25);
	if (totalParts > 1) {
		if (idx === 0 && /^(?:a|be|to|re|un|in|en|de|dis|for|con|com|pre|pro)$/.test(lower)) {
			w *= 0.76;
		} else if (idx === totalParts - 1 && /^(?:ing|ings|ed|er|es|ly|ful|less|ness|ment|tion|sion|ble|ple|tle|dle|gle|cle|ry|ty|ny|dy|zy|py|by|ow|en|on|an|al|el|il|ul)$/.test(lower)) {
			w *= 0.80;
		} else if (idx === 0 || (idx === 1 && totalParts >= 2)) {
			w *= 1.22;
		}
	}
	return w;
};

module.exports = {
	decodeBase64Bytes,
	getZhCharWeight,
	splitEnglishWordToSyllables,
	getEnSyllableWeight,
	ZH_LIGHT_PARTICLES,
	EN_FUNCTION_WORDS,
	EN_WORD_WEIGHTS,
	KANA_DIGRAPHS,
	KANA_SINGLES,
	KO_COMPOUND_VOWELS,
};

		},
		"./playback-watcher.js": (require, module, exports) => {
'use strict';

const {
	MIN_LINE_LENGTH_MS,
	MAX_LINE_LENGTH_MS,
	runtimeState,
	showStatus,
} = require('./config');

let ownFanout;
const getChannelMux = () => {
	if (typeof channel === 'undefined' || !channel?.registerCall) return null;
	if (channel.registerCall.__rnpMultiplexer) return channel.registerCall.__rnpMultiplexer;
	if (typeof channel.registerCall !== 'function') return null;
	const listeners = new Map();
	const hooked = new Set();
	const mux = {
		addListener(name, cb, ch) {
			if (!listeners.has(name)) listeners.set(name, new Set());
			listeners.get(name).add(cb);
			if (!hooked.has(name)) {
				hooked.add(name);
				try {
					channel.registerCall(name, (...args) => {
						const set = listeners.get(name);
						if (!set) return;
						for (const fn of [...set]) {
							try { fn(...args); } catch (_) {}
						}
					}, ch);
				} catch (_) {}
			}
		},
		removeListener(name, cb) {
			const set = listeners.get(name);
			if (set) set.delete(cb);
		},
	};
	try { channel.registerCall.__rnpMultiplexer = mux; } catch (_) {}
	return mux;
};

const watchPlayback = ({ songId, jobs, signal, aligned, submit, onAdvance }) => {
	const mux = getChannelMux();
	if (!mux || !channel.call || signal?.aborted) {
		showStatus('播放接口不可用');
		return { getCurrentPlayMs: () => null };
	}
	const report = action => showStatus(action + ' · 已缓存 ' + aligned.size + ' / ' + jobs.length + ' 行');
	report('等待播放器音频');
	const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
	let receiving = false;
	let cursor = null;
	let ptsActive = false;
	let lastProgress = null;
	let lastProgressWall = 0;
	let lastAudioWall = 0;
	let retryTimer = null;
	let currentPlayMs = null;
	let seekTargetMs = null;
	let seekUntilMs = 0;
	let active = null;
	let pending = Promise.resolve();
	let queued = 0;
	let closed = false;
	const onSeek = (...args) => {
		active = null;
		cursor = null;
		let targetSec = NaN;
		for (const candidate of [args[3], args[1], args[0]]) {
			const num = Number(candidate);
			if (candidate !== null && candidate !== undefined && candidate !== '' && Number.isFinite(num) && num >= 0) {
				targetSec = num;
				break;
			}
		}
		if (Number.isFinite(targetSec)) {
			seekTargetMs = targetSec * 1000;
			seekUntilMs = nowMs() + 800;
			currentPlayMs = seekTargetMs;
			lastProgress = { frame: Math.round(targetSec * 48000), wallMs: nowMs() };
			onAdvance?.(currentPlayMs);
		}
	};
	const onPlayState = (_, value) => {
		const action = String(value ?? '').toLowerCase().split('|').pop();
		if (action === 'pause') {
			active = null;
			cursor = null;
		}
	};
	const progress = (_, seconds) => {
		const frame = Math.round(Number(seconds) * 48000);
		if (!Number.isFinite(frame) || frame < 0) return;
		currentPlayMs = Number(seconds) * 1000;
		const now = nowMs();
		lastProgressWall = now;
		let jumped = false;
		if (ptsActive) {
			if (lastProgress !== null) {
				const wallDelta = now - lastProgress.wallMs;
				if (wallDelta >= 0 && wallDelta < 2000) {
					const expected = lastProgress.frame + Math.round(wallDelta * 48);
					jumped = Math.abs(frame - expected) > 16800; // > 350 ms deviation from wall clock
				}
			}
			lastProgress = { frame, wallMs: now };
			if (jumped) {
				cursor = null;
				active = null;
				seekTargetMs = frame / 48;
				seekUntilMs = now + 800;
			}
		} else {
			jumped = cursor !== null && Math.abs(frame - cursor) > 12000;
			lastProgress = { frame, wallMs: now };
			if (cursor === null || jumped) {
				cursor = frame;
				active = null;
				if (jumped) {
					seekTargetMs = frame / 48;
					seekUntilMs = now + 800;
				}
			}
		}
		onAdvance?.(currentPlayMs);
	};
	const audio = packet => {
		if (closed || !packet?.data?.byteLength || packet.data.byteLength % 4) return;
		lastAudioWall = nowMs();
		const hasRawPts = packet?.pts !== null && packet?.pts !== undefined && packet?.pts !== '';
		const rawPts = hasRawPts ? Number(packet.pts) : NaN;
		if (Number.isFinite(rawPts) && rawPts >= 0) {
			if (seekTargetMs !== null) {
				if (nowMs() < seekUntilMs && Math.abs(rawPts - seekTargetMs) > 1500) {
					// Drop stale pre-seek tail packet without touching cursor or currentPlayMs.
					return;
				}
				seekTargetMs = null;
			}
			ptsActive = true;
			currentPlayMs = rawPts;
			const ptsFrame = Math.round(rawPts * 48);
			if (cursor === null) {
				cursor = ptsFrame;
			} else {
				const gap = ptsFrame - cursor;
				if (gap < -1680 || gap > 9600) {
					// Discontinuity: backward > 35 ms or forward > 200 ms -> treat as seek.
					active = null;
					cursor = ptsFrame;
				} else if (gap > 1680) {
					// Short forward gap (35-200 ms): advance cursor, leaving zero-filled silence
					// in active.samples without dropping the line.
					cursor = ptsFrame;
				}
				// Tiny jitter (|gap| <= 35 ms): keep sample-counted cursor continuous.
			}
		} else if (cursor === null) {
			return;
		}
		if (!receiving) {
			receiving = true;
			report('正在接收播放缓冲');
		}
		const stereo = new Int16Array(packet.data);
		const end = cursor + stereo.length / 2;
		const enqueue = (job, samples) => {
			// Bound the queue when inference falls behind short consecutive lines.
			if (queued >= 4) return;
			queued++;
			pending = pending.then(() => {
				if (!closed && !aligned.has(job.idx)) return submit(job, samples, () => !closed);
			}).catch(err => {
				if (!closed) {
					showStatus('对齐失败，请检查本机服务');
					console.debug('[LyricAligner] PCM alignment failed', err);
				}
			}).finally(() => { queued--; });
		};
		for (const job of jobs) {
			const first = job.start * 48;
			if (first >= end) break;
			const last = first + job.length * 48;
			if (last <= cursor || aligned.has(job.idx)) {
				if (active?.job === job && !aligned.has(job.idx)) {
					const { samples } = active;
					active = null;
					enqueue(job, samples);
				}
				continue;
			}
			// Reject partial lines after a seek, including a seek into the same line.
			if (first >= cursor) active = { job, samples: new Int16Array(last - first) };
			if (active?.job !== job) continue;
			for (let f = Math.max(cursor, first); f < Math.min(end, last); f++) {
				const i = (f - cursor) * 2;
				active.samples[f - first] = (stereo[i] + stereo[i + 1]) >> 1;
			}
			if (end >= last) {
				const { samples } = active;
				active = null;
				enqueue(job, samples);
			}
		}
		cursor = end;
	};
	const stop = (keepAudioEnabled = false) => {
		if (closed) return;
		closed = true;
		active = null;
		if (retryTimer !== null) {
			window.clearInterval?.(retryTimer);
			retryTimer = null;
		}
		mux.removeListener('audioplayer.onPlayProgress', progress);
		mux.removeListener('audioplayer.onAudioData', audio);
		mux.removeListener('audioplayer.onSeek', onSeek);
		mux.removeListener('audioplayer.onPlayState', onPlayState);
		signal?.removeEventListener('abort', stop);
		if (runtimeState.stopStream === stop) runtimeState.stopStream = () => {};
		// The native switch is shared with visualizers. Never turn off another listener.
		if (keepAudioEnabled !== true
			&& !window.legacyNativeCmder?._envAdapter?.registerCallStubs?.['audioplayer.onAudioData']?.websdk
			&& !sharedAudio) channel.call('audioplayer.enableAudioData', () => {}, [0]);
	};
	const previous = window.legacyNativeCmder?._envAdapter?.registerCallStubs?.['audioplayer.onAudioData']?.nej;
	const sharedAudio = previous && previous !== ownFanout;
	runtimeState.stopStream = stop;
	signal?.addEventListener('abort', stop, { once: true });
	mux.addListener('audioplayer.onPlayProgress', progress, channel);
	mux.addListener('audioplayer.onAudioData', audio, channel);
	mux.addListener('audioplayer.onSeek', onSeek, channel);
	mux.addListener('audioplayer.onPlayState', onPlayState, channel);
	if (!previous) ownFanout = window.legacyNativeCmder?._envAdapter?.registerCallStubs?.['audioplayer.onAudioData']?.nej;
	channel.call('audioplayer.enableAudioData', () => {}, [1]);
	if (typeof window.setInterval === 'function') {
		retryTimer = window.setInterval(() => {
			if (closed) return;
			const now = nowMs();
			const audioStale = !receiving || (lastProgressWall > 0 && now - lastProgressWall < 2000 && now - lastAudioWall > 1500);
			if (audioStale) {
				channel.call('audioplayer.enableAudioData', () => {}, [1]);
			}
		}, 1500);
	}
	return { getCurrentPlayMs: () => currentPlayMs };
};

module.exports = {
	getChannelMux,
	watchPlayback,
};

		},
		"./sources/amll.js": (require, module, exports) => {
'use strict';

const { amllEnabled } = require('../config');
const { formatWordText } = require('../lyric-utils');

const AMLL_TTML_MIRRORS = [
	'https://amlldb.bikonoo.com/ncm-lyrics/{id}.ttml',
	'https://amll.mirror.dimeta.top/api/db/ncm-lyrics/{id}.ttml',
	'https://raw.githubusercontent.com/amll-dev/amll-ttml-db/main/ncm-lyrics/{id}.ttml',
];
const AMLL_MAX_CACHE = 200;
const AMLL_TIMEOUT_MS = 3500;
const MISS_CACHE_TTL_MS = 5 * 60 * 1000;
const INTERCEPT_BEST_TIMEOUT_MS = 3000;
let preferredAmllMirror = '';
const amllTtmlCache = new Map();
const amllInFlight = new Map();
const XML_ENTITY_MAP = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const decodeXmlEntities = (input) => String(input ?? '').replace(
	/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g,
	(match, entity) => {
		if (entity[0] === '#') {
			const code = (entity[1] === 'x' || entity[1] === 'X')
				? parseInt(entity.slice(2), 16)
				: parseInt(entity.slice(1), 10);
			return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
				? String.fromCodePoint(code)
				: match;
		}
		return XML_ENTITY_MAP[entity] ?? match;
	}
);

const getXmlAttr = (attrs, name) => {
	const m = String(attrs ?? '').match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)')`));
	return m ? decodeXmlEntities(m[2] ?? m[3] ?? '') : '';
};

const stripXmlTags = (xml) => decodeXmlEntities(String(xml ?? '').replace(/<[^>]+>/g, ''));

const parseTtmlTime = (timeStr) => {
	const raw = String(timeStr ?? '').trim();
	if (!raw) return null;
	const hms = raw.match(/^(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/);
	if (hms) {
		const h = Number(hms[1] || 0);
		const m = Number(hms[2]);
		const s = Number(hms[3]);
		return (Number.isFinite(h) && Number.isFinite(m) && Number.isFinite(s))
			? Math.round((h * 3600 + m * 60 + s) * 1000)
			: null;
	}
	const sec = raw.match(/^(\d+(?:\.\d+)?)s?$/);
	if (sec) {
		const s = Number(sec[1]);
		return Number.isFinite(s) ? Math.round(s * 1000) : null;
	}
	return null;
};

const formatLrcTimestamp = (ms) => {
	const totalMs = Math.max(0, Math.round(ms));
	const min = Math.floor(totalMs / 60000);
	const sec = Math.floor((totalMs % 60000) / 1000);
	const mil = totalMs % 1000;
	return `[${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(mil).padStart(3, '0')}]`;
};

const parseTtmlParagraphSpans = (innerXml) => {
	const words = [];
	const translations = [];
	const romans = [];
	const tagRe = /<\/?span\b([^>]*)>/gi;
	let cursor = 0;
	let pendingSpace = false;
	let m;
	while ((m = tagRe.exec(innerXml)) !== null) {
		if (m[0].startsWith('</')) {
			cursor = tagRe.lastIndex;
			continue;
		}
		if (m.index > cursor && words.length > 0 && /\s/.test(decodeXmlEntities(innerXml.slice(cursor, m.index)))) {
			pendingSpace = true;
		}
		const attrs = m[1] || '';
		if (/\/\s*$/.test(attrs)) {
			cursor = tagRe.lastIndex;
			continue;
		}
		const contentStart = tagRe.lastIndex;
		let depth = 1;
		let contentEnd = innerXml.length;
		let closeEnd = innerXml.length;
		let nested;
		while (depth > 0 && (nested = tagRe.exec(innerXml)) !== null) {
			const isClose = nested[0].startsWith('</');
			const isSelf = !isClose && /\/\s*$/.test(nested[1] || '');
			if (isClose) {
				depth -= 1;
				if (depth === 0) {
					contentEnd = nested.index;
					closeEnd = tagRe.lastIndex;
				}
			} else if (!isSelf) {
				depth += 1;
			}
		}
		const rawContent = innerXml.slice(contentStart, contentEnd);
		const role = getXmlAttr(attrs, 'ttm:role');
		if (role === 'x-bg') {
			cursor = closeEnd;
			continue;
		}
		if (role === 'x-translation') {
			const text = stripXmlTags(rawContent).trim();
			const lang = getXmlAttr(attrs, 'xml:lang').trim();
			if (text) translations.push({ lang, text });
			cursor = closeEnd;
			continue;
		}
		if (role === 'x-roman') {
			const text = stripXmlTags(rawContent).trim();
			if (text) romans.push(text);
			cursor = closeEnd;
			continue;
		}
		const begin = parseTtmlTime(getXmlAttr(attrs, 'begin'));
		const end = parseTtmlTime(getXmlAttr(attrs, 'end'));
		const text = stripXmlTags(rawContent);
		if (begin !== null && end !== null && text.length > 0) {
			if (pendingSpace && words.length > 0 && !/\s$/.test(words[words.length - 1].word)) {
				words[words.length - 1].word += ' ';
			}
			pendingSpace = false;
			words.push({ time: begin, duration: Math.max(0, end - begin), word: text });
		}
		cursor = closeEnd;
	}
	return { words, translations, romans };
};

const doWordIntervalsOverlap = (wordsA, wordsB, toleranceMs = 80) => {
	for (const a of wordsA) {
		const aStart = a.time;
		const aEnd = a.time + a.duration;
		for (const b of wordsB) {
			const bStart = b.time;
			const bEnd = b.time + b.duration;
			const overlap = Math.min(aEnd, bEnd) - Math.max(aStart, bStart);
			if (overlap > toleranceMs) return true;
		}
	}
	return false;
};

const mergeChronologicalWords = (wordsA, wordsB) => {
	const tagged = [
		...wordsA.map((w, idx) => ({ ...w, src: 0, idx })),
		...wordsB.map((w, idx) => ({ ...w, src: 1, idx })),
	];
	tagged.sort((a, b) => (a.time - b.time) || (a.src - b.src) || (a.idx - b.idx));
	const merged = [];
	for (let i = 0; i < tagged.length; i += 1) {
		const cur = { time: tagged[i].time, duration: tagged[i].duration, word: tagged[i].word };
		if (merged.length > 0) {
			const prev = merged[merged.length - 1];
			if (tagged[i].src !== tagged[i - 1].src && !/\s$/.test(prev.word) && !/^\s/.test(cur.word)) {
				prev.word += ' ';
			}
		}
		merged.push(cur);
	}
	if (merged.length > 0) {
		merged[merged.length - 1].word = merged[merged.length - 1].word.replace(/\s+$/, '');
	}
	return merged;
};

const mergeUniqueTranslations = (listA, listB) => {
	const out = [...listA];
	const seen = new Set(listA.map((t) => `${t.lang || ''}\0${t.text}`));
	for (const item of listB) {
		const key = `${item.lang || ''}\0${item.text}`;
		if (!seen.has(key)) {
			seen.add(key);
			out.push(item);
		}
	}
	return out;
};

const mergeUniqueRomans = (listA, listB) => {
	const out = [...listA];
	const seen = new Set(listA);
	for (const r of listB) {
		if (!seen.has(r)) {
			seen.add(r);
			out.push(r);
		}
	}
	return out;
};

const downgradeDuetParagraphs = (entries) => {
	const result = [];
	for (const entry of entries) {
		if (result.length === 0) {
			result.push({
				...entry,
				words: entry.words.map((w) => ({ ...w })),
				translations: [...entry.translations],
				romans: [...entry.romans],
			});
			continue;
		}
		const prev = result[result.length - 1];
		const sameStart = Math.abs(entry.lineBegin - prev.lineBegin) <= 20;
		const contained = entry.lineBegin >= prev.lineBegin && entry.lineEnd <= prev.lineEnd + 20;
		if ((sameStart || contained) && !doWordIntervalsOverlap(prev.words, entry.words)) {
			prev.words = mergeChronologicalWords(prev.words, entry.words);
			prev.lineBegin = Math.min(prev.lineBegin, entry.lineBegin);
			prev.lineEnd = Math.max(prev.lineEnd, entry.lineEnd);
			prev.translations = mergeUniqueTranslations(prev.translations, entry.translations);
			prev.romans = mergeUniqueRomans(prev.romans, entry.romans);
			continue;
		}
		const cloned = {
			...entry,
			words: entry.words.map((w) => ({ ...w })),
			translations: [...entry.translations],
			romans: [...entry.romans],
		};
		if (sameStart) {
			const prevFirst = prev.words[0]?.time ?? prev.lineBegin;
			const curFirst = cloned.words[0]?.time ?? cloned.lineBegin;
			if (curFirst < prevFirst) {
				result[result.length - 1] = cloned;
				prev.lineBegin = Math.max(prevFirst, cloned.lineBegin + 1);
				prev.lineEnd = Math.max(prev.lineEnd, prev.lineBegin);
				result.push(prev);
			} else {
				cloned.lineBegin = Math.max(curFirst, prev.lineBegin + 1);
				cloned.lineEnd = Math.max(cloned.lineEnd, cloned.lineBegin);
				result.push(cloned);
			}
			continue;
		}
		result.push(cloned);
	}
	return result;
};

const normalizeDuetText = (text) => String(text ?? '').replace(/\s+/g, '').replace(/\(/g, '（');

const parseTtmlHeadAgents = (xml) => {
	const groupAgents = new Set(['v1000']);
	const headMatch = String(xml ?? '').match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
	if (!headMatch) return groupAgents;
	const agentRe = /<ttm:agent\b([^>]*)\/?\s*>/gi;
	let m;
	while ((m = agentRe.exec(headMatch[1])) !== null) {
		const attrs = m[1] || '';
		const id = getXmlAttr(attrs, 'xml:id') || getXmlAttr(attrs, 'id');
		const type = getXmlAttr(attrs, 'type').toLowerCase();
		if (id && (type === 'group' || type === 'other')) {
			groupAgents.add(id);
		}
	}
	return groupAgents;
};

const parseTtmlToYrcPayload = (ttmlXml, { rawOutput = false, includeRaw = true } = {}) => {
	const xml = String(ttmlXml ?? '');
	if (!xml) return null;
	const bodyMatch = xml.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
	const bodyContent = bodyMatch ? bodyMatch[1] : xml;
	const rawEntries = [];
	const pRe = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
	let pMatch;
	while ((pMatch = pRe.exec(bodyContent)) !== null) {
		const attrs = pMatch[1] || '';
		const { words, translations, romans } = parseTtmlParagraphSpans(pMatch[2] || '');
		if (!words.length) continue;
		const pBegin = parseTtmlTime(getXmlAttr(attrs, 'begin'));
		const pEnd = parseTtmlTime(getXmlAttr(attrs, 'end'));
		const lineBegin = pBegin ?? words[0].time;
		const last = words[words.length - 1];
		const lineEnd = pEnd ?? (last.time + last.duration);
		rawEntries.push({
			lineBegin,
			lineEnd,
			words,
			translations,
			romans,
			agent: getXmlAttr(attrs, 'ttm:agent'),
		});
	}
	if (!rawEntries.length) return null;

	const buildPayloadFromEntries = (entries, isRaw) => {
		const groupAgents = isRaw ? parseTtmlHeadAgents(xml) : null;
		const yrcLines = [];
		const lrcLines = [];
		const tlyricByLang = new Map();
		const romalrcLines = [];
		const duetTimes = [];
		const duetEntries = [];
		let primaryAgent = '';
		for (const entry of entries) {
			const { lineBegin, lineEnd, words, translations, romans, agent } = entry;
			const lineDuration = Math.max(0, lineEnd - lineBegin);
			const plain = words.map((w) => w.word).join('').trim();
			if (isRaw && agent && !groupAgents.has(agent)) {
				if (!primaryAgent) {
					primaryAgent = agent;
				} else if (agent !== primaryAgent) {
					duetTimes.push(lineBegin);
					duetEntries.push({
						time: lineBegin,
						text: normalizeDuetText(plain),
					});
				}
			}
			yrcLines.push(`[${lineBegin},${lineDuration}]${words.map((w) => `(${w.time},${w.duration},0)${formatWordText(w.word)}`).join('')}`);
			const ts = formatLrcTimestamp(lineBegin);
			lrcLines.push(`${ts}${plain}`);
			if (translations.length) {
				const buckets = new Map();
				for (const item of translations) {
					const k = item.lang || '';
					if (!buckets.has(k)) buckets.set(k, []);
					buckets.get(k).push(item.text);
				}
				for (const [k, list] of buckets.entries()) {
					if (!tlyricByLang.has(k)) tlyricByLang.set(k, []);
					tlyricByLang.get(k).push(`${ts}${list.join(' / ')}`);
				}
			}
			if (romans.length) {
				romalrcLines.push(`${ts}${romans.join(' ')}`);
			}
		}
		if (!yrcLines.length) return null;
		let tlyricByLangObj = null;
		if (isRaw && tlyricByLang.size > 0) {
			tlyricByLangObj = {};
			for (const [k, lines] of tlyricByLang.entries()) {
				tlyricByLangObj[k] = lines.join('\n');
			}
		}
		const pickTlyric = () => {
			for (const pref of ['zh-Hans', 'zh-CN', 'zh', 'zh-Hant', 'zh-TW', '']) {
				if (tlyricByLang.has(pref)) return tlyricByLang.get(pref).join('\n');
			}
			const first = tlyricByLang.values().next().value;
			return first ? first.join('\n') : '';
		};
		const tlyric = tlyricByLang.size ? pickTlyric() : '';
		return {
			yrc: { lyric: yrcLines.join('\n') },
			lrc: { lyric: lrcLines.join('\n') },
			...(tlyric ? { tlyric: { lyric: tlyric } } : {}),
			...(tlyricByLangObj ? { tlyricByLang: tlyricByLangObj } : {}),
			...(romalrcLines.length ? { romalrc: { lyric: romalrcLines.join('\n') } } : {}),
			...(isRaw && duetTimes.length ? { duetTimes } : {}),
			...(isRaw && duetEntries.length ? { duetEntries } : {}),
			...(isRaw ? { amllMetaComplete: true } : {}),
			source: { name: 'AMLL TTML DB' },
		};
	};

	if (rawOutput) {
		return buildPayloadFromEntries(rawEntries, true);
	}
	const stdPayload = buildPayloadFromEntries(downgradeDuetParagraphs(rawEntries), false);
	if (!stdPayload) return null;
	if (includeRaw) {
		const rawPayload = buildPayloadFromEntries(rawEntries, true);
		if (rawPayload) {
			stdPayload.amllRaw = rawPayload;
		}
	}
	return stdPayload;
};

const getAmllCacheEntry = (songId) => {
	if (!amllTtmlCache.has(songId)) return { hit: false, value: null };
	const entry = amllTtmlCache.get(songId);
	if (entry && entry.expiresAt > 0 && Date.now() >= entry.expiresAt) {
		amllTtmlCache.delete(songId);
		return { hit: false, value: null };
	}
	return { hit: true, value: entry ? entry.value : null };
};

const setAmllCache = (songId, value) => {
	if (amllTtmlCache.size >= AMLL_MAX_CACHE && !amllTtmlCache.has(songId)) {
		const oldest = amllTtmlCache.keys().next().value;
		if (oldest !== undefined) amllTtmlCache.delete(oldest);
	}
	amllTtmlCache.set(songId, {
		value,
		expiresAt: value ? 0 : Date.now() + MISS_CACHE_TTL_MS,
	});
};

const fetchAmllTtmlLyrics = async (songId, { signal, fetchImpl, mirrors = AMLL_TTML_MIRRORS, timeoutMs = AMLL_TIMEOUT_MS } = {}) => {
	const id = String(songId ?? '').trim();
	const fn = fetchImpl || (typeof fetch === 'function' ? fetch : null);
	if (!/^[1-9]\d*$/.test(id) || !fn) return null;
	const cacheKey = id;
	const cached = getAmllCacheEntry(cacheKey);
	if (cached.hit) return cached.value;
	if (amllInFlight.has(cacheKey)) return amllInFlight.get(cacheKey);
	const orderedMirrors = (preferredAmllMirror && mirrors.includes(preferredAmllMirror))
		? [preferredAmllMirror, ...mirrors.filter((m) => m !== preferredAmllMirror)]
		: mirrors;
	const job = (async () => {
		for (const tpl of orderedMirrors) {
			if (signal?.aborted) return null;
			const url = tpl.replace('{id}', encodeURIComponent(id));
			const controller = typeof AbortController === 'function' ? new AbortController() : null;
			const onAbort = () => controller?.abort();
			if (controller && signal) {
				if (signal.aborted) controller.abort();
				else signal.addEventListener('abort', onAbort, { once: true });
			}
			const timer = (controller && typeof setTimeout === 'function')
				? setTimeout(() => controller.abort(), timeoutMs)
				: null;
			try {
				const res = await fn(url, controller ? { signal: controller.signal } : undefined);
				if (res?.status === 404) {
					preferredAmllMirror = tpl;
					setAmllCache(cacheKey, null);
					return null;
				}
				if (!res?.ok) continue;
				preferredAmllMirror = tpl;
				const xml = await res.text();
				const payload = parseTtmlToYrcPayload(xml);
				setAmllCache(cacheKey, payload);
				return payload;
			} catch (_) {
				if (signal?.aborted) return null;
			} finally {
				if (timer !== null && typeof clearTimeout === 'function') clearTimeout(timer);
				signal?.removeEventListener?.('abort', onAbort);
			}
		}
		return null;
	})();
	amllInFlight.set(cacheKey, job);
	try {
		return await job;
	} finally {
		amllInFlight.delete(cacheKey);
	}
};

module.exports = {
	AMLL_TTML_MIRRORS,
	AMLL_MAX_CACHE,
	AMLL_TIMEOUT_MS,
	MISS_CACHE_TTL_MS,
	INTERCEPT_BEST_TIMEOUT_MS,
	XML_ENTITY_MAP,
	formatLrcTimestamp,
	amllTtmlCache,
	getAmllCacheEntry,
	parseTtmlToYrcPayload,
	fetchAmllTtmlLyrics,
};

		},
		"./sources/best-match.js": (require, module, exports) => {
'use strict';

const {
	isEnabled,
	amllEnabled,
	crossPlatformEnabled,
	autoBestLyricsEnabled,
	localOnnxEnabled,
	getBestMatchPriority,
	getPriorityOrder,
} = require('../config');
const { defaultNeriEngine } = require('../neri/engine');
const {
	AMLL_TTML_MIRRORS,
	AMLL_TIMEOUT_MS,
	fetchAmllTtmlLyrics,
} = require('./amll');
const {
	EXTERNAL_PLATFORM_TIMEOUT_MS,
	getTrackMetaForFallback,
	fetchWithTimeout,
} = require('./external-common');
const { fetchKugouKrcLyrics } = require('./kugou');
const { fetchQqQrcLyrics } = require('./qq');

const scoreWordLyricCandidate = (sourceKey, payload, { matchScore } = {}) => {
	const yrcText = typeof payload?.yrc === 'string' ? payload.yrc : (payload?.yrc?.lyric || '');
	const yrcLines = String(yrcText ?? '').split(/\r?\n/);
	let yrcLineCount = 0;
	for (const ln of yrcLines) {
		if (/^\[\d+,\d+\]\(\d+,\d+,\d+\)/.test(ln.trim())) yrcLineCount += 1;
	}
	if (yrcLineCount === 0) {
		return { valid: false, total: 0, highConfidence: false, yrcLineCount: 0, confidence: 0 };
	}
	const rawConf = matchScore !== undefined ? matchScore : (payload?.matchScore !== undefined ? payload.matchScore : 100);
	const confidence = Math.max(0, Math.min(100, Number(rawConf) || 0));
	const highConfidence = confidence >= 85 && yrcLineCount >= 3;
	let bonus = 0;
	const hasTrans = Boolean(
		(typeof payload?.tlyric === 'string' ? payload.tlyric : payload?.tlyric?.lyric)?.trim()
		|| (typeof payload?.ytlrc === 'string' ? payload.ytlrc : payload?.ytlrc?.lyric)?.trim()
		|| payload?.amllRaw?.tlyric?.lyric?.trim()
		|| (payload?.amllRaw?.tlyricByLang && Object.keys(payload.amllRaw.tlyricByLang).length > 0)
	);
	if (hasTrans) bonus += 6;
	const hasRoma = Boolean(
		(typeof payload?.romalrc === 'string' ? payload.romalrc : payload?.romalrc?.lyric)?.trim()
		|| (typeof payload?.yromalrc === 'string' ? payload.yromalrc : payload?.yromalrc?.lyric)?.trim()
		|| payload?.amllRaw?.romalrc?.lyric?.trim()
	);
	if (hasRoma) bonus += 3;
	const hasDuet = Boolean(
		(Array.isArray(payload?.amllRaw?.duetEntries) && payload.amllRaw.duetEntries.length > 0)
		|| (Array.isArray(payload?.duetEntries) && payload.duetEntries.length > 0)
	);
	if (hasDuet) bonus += 4;
	const penalty = yrcLineCount < 3 ? 20 : 0;
	return {
		valid: true,
		total: confidence + bonus - penalty,
		highConfidence,
		yrcLineCount,
		confidence,
	};
};

const selectBestWordLyricCandidate = (candidates, { preferredSource = getBestMatchPriority(), priorityOrder = getPriorityOrder() } = {}) => {
	const list = Array.isArray(candidates) ? candidates : [];
	const scored = [];
	for (const item of list) {
		if (!item || !item.payload) continue;
		const score = scoreWordLyricCandidate(item.sourceKey, item.payload, { matchScore: item.matchScore });
		if (score.valid) {
			scored.push({ ...item, score });
		}
	}
	if (scored.length === 0) return null;
	const highConf = scored.filter((c) => c.score.highConfidence);
	if (highConf.length >= 2) {
		const preferred = highConf.find((c) => c.sourceKey === preferredSource);
		if (preferred) return preferred;
	}
	const pool = highConf.length > 0 ? highConf : scored;
	const rankOf = (key) => {
		const idx = priorityOrder.indexOf(key);
		return idx >= 0 ? idx : 999;
	};
	pool.sort((a, b) => {
		if (b.score.total !== a.score.total) return b.score.total - a.score.total;
		const aPref = a.sourceKey === preferredSource ? -1 : 0;
		const bPref = b.sourceKey === preferredSource ? -1 : 0;
		if (aPref !== bPref) return aPref - bPref;
		return rankOf(a.sourceKey) - rankOf(b.sourceKey);
	});
	return pool[0];
};

const resolveBestWordLyric = async ({ songId, rawLyrics, hasOfficialYrc, fetchImpl, signal, timeoutMs = 0 } = {}) => {
	if (signal?.aborted) return null;
	const id = String(songId ?? '').trim();
	const preferredSource = getBestMatchPriority();
	const jobs = [];
	if (hasOfficialYrc && rawLyrics) {
		const officialCandidate = { sourceKey: 'official', payload: rawLyrics, matchScore: 100 };
		if (preferredSource === 'official') {
			const sc = scoreWordLyricCandidate('official', rawLyrics, { matchScore: 100 });
			if (sc.valid && sc.highConfidence) {
				return { ...officialCandidate, score: sc };
			}
		}
		jobs.push(Promise.resolve(officialCandidate));
	}
	const raceController = typeof AbortController === 'function' ? new AbortController() : null;
	let raceTimer = null;
	let onAbortFinish = null;
	const onParentAbort = () => {
		raceController?.abort();
		if (onAbortFinish) onAbortFinish();
	};
	if (signal && raceController) {
		signal.addEventListener?.('abort', onParentAbort, { once: true });
	}
	const raceSignal = raceController?.signal || signal;
	const cleanup = () => {
		if (raceTimer !== null && typeof clearTimeout === 'function') {
			clearTimeout(raceTimer);
			raceTimer = null;
		}
		if (signal && raceController) {
			signal.removeEventListener?.('abort', onParentAbort);
		}
	};
	if (amllEnabled() && /^[1-9]\d*$/.test(id)) {
		jobs.push(
			fetchAmllTtmlLyrics(id, { signal: raceSignal, fetchImpl })
				.then((payload) => (payload?.yrc?.lyric ? { sourceKey: 'amll', payload, matchScore: 100 } : null))
				.catch(() => null)
		);
	}
	if (crossPlatformEnabled()) {
		const meta = getTrackMetaForFallback(id, rawLyrics);
		if (meta?.title) {
			jobs.push(
				fetchKugouKrcLyrics(meta, { signal: raceSignal, fetchImpl })
					.then((payload) => (payload?.yrc?.lyric ? { sourceKey: 'kugou', payload, matchScore: payload.matchScore } : null))
					.catch(() => null)
			);
			jobs.push(
				fetchQqQrcLyrics(meta, { signal: raceSignal, fetchImpl })
					.then((payload) => (payload?.yrc?.lyric ? { sourceKey: 'qq', payload, matchScore: payload.matchScore } : null))
					.catch(() => null)
			);
		}
	}
	if (jobs.length === 0) {
		cleanup();
		return null;
	}
	return new Promise((resolve) => {
		const results = [];
		let remaining = jobs.length;
		let settled = false;
		const finish = (winner) => {
			if (settled) return;
			settled = true;
			cleanup();
			resolve(winner);
		};
		onAbortFinish = () => finish(null);
		if (timeoutMs > 0 && typeof setTimeout === 'function') {
			raceTimer = setTimeout(() => {
				raceController?.abort();
				finish(selectBestWordLyricCandidate(results, { preferredSource }));
			}, timeoutMs);
		}
		if (signal?.aborted) {
			finish(null);
			return;
		}
		for (const job of jobs) {
			job.then((item) => {
				if (!settled && item) {
					results.push(item);
					if (item.sourceKey === preferredSource) {
						const sc = scoreWordLyricCandidate(item.sourceKey, item.payload, { matchScore: item.matchScore });
						if (sc.valid && sc.highConfidence) {
							raceController?.abort();
							finish({ ...item, score: sc });
							return;
						}
					}
				}
				remaining -= 1;
				if (remaining === 0 && !settled) {
					finish(selectBestWordLyricCandidate(results, { preferredSource }));
				}
			}).catch(() => {
				remaining -= 1;
				if (remaining === 0 && !settled) {
					finish(selectBestWordLyricCandidate(results, { preferredSource }));
				}
			});
		}
	});
};

const baseFetch = (typeof window !== 'undefined' && typeof window.fetch === 'function')
	? window.fetch.bind(window)
	: (typeof fetch === 'function' ? fetch : null);
const SOURCE_PROBE_TIMEOUT_MS = 4000;

const safeUrlHost = (url) => {
	try {
		return new URL(url).host || url;
	} catch (_) {
		const m = String(url ?? '').match(/^https?:\/\/([^/]+)/i);
		return m ? m[1] : String(url ?? '');
	}
};

const checkLyricSourceAvailability = async (sourceKey, { fetchImpl, signal, timeoutMs = SOURCE_PROBE_TIMEOUT_MS } = {}) => {
	const key = String(sourceKey ?? '').trim();
	const fn = fetchImpl || baseFetch || (typeof fetch === 'function' ? fetch : null);

	if (key === 'official') {
		return {
			source: 'official',
			status: 'ok',
			label: '内置可用',
			detail: '网易云客户端内置歌词接口',
		};
	}

	if (key === 'amll') {
		if (!amllEnabled()) {
			return { source: 'amll', status: 'disabled', label: '已关闭' };
		}
		if (!fn) {
			return { source: 'amll', status: 'off', label: '不可用', detail: '当前环境无可用 fetch' };
		}
		let lastErr = '';
		for (const tpl of AMLL_TTML_MIRRORS) {
			const url = tpl.replace('{id}', '186016');
			const t0 = Date.now();
			try {
				let res = await fetchWithTimeout(fn, url, { method: 'HEAD', cache: 'no-store' }, signal, timeoutMs);
				if (res?.status === 405) {
					res = await fetchWithTimeout(fn, url, { method: 'GET', cache: 'no-store' }, signal, timeoutMs);
				}
				const latencyMs = Math.max(0, Date.now() - t0);
				if (res && (res.ok || res.status === 404)) {
					return {
						source: 'amll',
						status: 'ok',
						label: `可用 · ${latencyMs}ms`,
						latencyMs,
						detail: safeUrlHost(url),
					};
				}
				lastErr = `HTTP ${res?.status ?? 'error'}`;
			} catch (err) {
				if (signal?.aborted) {
					return { source: 'amll', status: 'off', label: '已取消' };
				}
				lastErr = err?.name === 'AbortError' ? '连接超时' : (err?.message || '镜像连接失败');
			}
		}
		return {
			source: 'amll',
			status: 'off',
			label: '不可用',
			detail: lastErr || '镜像连接失败',
		};
	}

	if (key === 'kugou') {
		if (!crossPlatformEnabled()) {
			return { source: 'kugou', status: 'disabled', label: '已关闭' };
		}
		if (!fn) {
			return { source: 'kugou', status: 'off', label: '不可用', detail: '当前环境无可用 fetch' };
		}
		const t0 = Date.now();
		try {
			const url = 'https://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=%E6%99%B4%E5%A4%A9';
			const res = await fetchWithTimeout(fn, url, { method: 'GET', cache: 'no-store' }, signal, timeoutMs);
			const latencyMs = Math.max(0, Date.now() - t0);
			if (!res?.ok) {
				return { source: 'kugou', status: 'off', label: '不可用', detail: `HTTP ${res?.status ?? 'error'}` };
			}
			const json = await res.json();
			if (Array.isArray(json?.candidates)) {
				return {
					source: 'kugou',
					status: 'ok',
					label: `可用 · ${latencyMs}ms`,
					latencyMs,
					detail: `酷狗搜索正常（${json.candidates.length} 条候选）`,
				};
			}
			return { source: 'kugou', status: 'off', label: '不可用', detail: '响应格式异常' };
		} catch (err) {
			const reason = err?.name === 'AbortError' ? '连接超时' : (err?.message || '请求失败');
			return { source: 'kugou', status: 'off', label: '不可用', detail: reason };
		}
	}

	if (key === 'qq') {
		if (!crossPlatformEnabled()) {
			return { source: 'qq', status: 'disabled', label: '已关闭' };
		}
		if (!fn) {
			return { source: 'qq', status: 'off', label: '不可用', detail: '当前环境无可用 fetch' };
		}
		const t0 = Date.now();
		try {
			const body = {
				comm: { ct: '19', cv: '1859', uin: '0' },
				req: {
					method: 'DoSearchForQQMusicDesktop',
					module: 'music.search.SearchCgiService',
					param: { grp: 1, num_per_page: 1, page_num: 1, query: '晴天', search_type: 0 },
				},
			};
			const res = await fetchWithTimeout(
				fn,
				'https://u.y.qq.com/cgi-bin/musicu.fcg',
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(body),
					cache: 'no-store',
				},
				signal,
				timeoutMs,
			);
			const latencyMs = Math.max(0, Date.now() - t0);
			if (!res?.ok) {
				return { source: 'qq', status: 'off', label: '不可用', detail: `HTTP ${res?.status ?? 'error'}` };
			}
			const json = await res.json();
			const list = json?.req?.data?.body?.song?.list;
			if (json?.code === 0 || Array.isArray(list)) {
				const count = Array.isArray(list) ? list.length : 0;
				return {
					source: 'qq',
					status: 'ok',
					label: `可用 · ${latencyMs}ms`,
					latencyMs,
					detail: `QQ 音乐搜索正常（${count} 条候选）`,
				};
			}
			return { source: 'qq', status: 'off', label: '不可用', detail: '响应格式异常' };
		} catch (err) {
			const reason = err?.name === 'AbortError' ? '连接超时' : (err?.message || '请求失败');
			return { source: 'qq', status: 'off', label: '不可用', detail: reason };
		}
	}

	if (key === 'aligner') {
		if (!isEnabled()) {
			return { source: 'aligner', status: 'disabled', label: '已关闭' };
		}
		if (localOnnxEnabled() && defaultNeriEngine.isReady()) {
			return {
				source: 'aligner',
				status: 'ok',
				label: '模型已就绪',
				detail: '已加载本地对齐模型，可自动逐字对齐',
			};
		}
		return {
			source: 'aligner',
			status: 'warn',
			label: '仅节奏估算',
			detail: '尚未加载对齐模型，暂使用歌词节奏估算',
		};
	}

	return { source: key, status: 'off', label: '未知来源' };
};

const checkAllLyricSourcesAvailability = async (options = {}) => {
	const order = getPriorityOrder();
	const entries = await Promise.all(
		order.map(async (key) => [key, await checkLyricSourceAvailability(key, options)])
	);
	return Object.fromEntries(entries);
};

module.exports = {
	scoreWordLyricCandidate,
	selectBestWordLyricCandidate,
	resolveBestWordLyric,
	checkLyricSourceAvailability,
	checkAllLyricSourcesAvailability,
};

		},
		"./sources/external-common.js": (require, module, exports) => {
'use strict';

const { getStore } = require('../config');
const { MISS_CACHE_TTL_MS } = require('./amll');

// --- Clean-room MIT Kugou KRC & QQ Music QRC cross-platform word-by-word fallback ---
const EXTERNAL_PLATFORM_TIMEOUT_MS = 4500;
const EXTERNAL_PLATFORM_CACHE_MAX = 120;
const externalPlatformCache = new Map();
const externalPlatformInFlight = new Map();

const getExternalPlatformCacheEntry = (key) => {
	if (!key || !externalPlatformCache.has(key)) return { hit: false, value: null };
	const entry = externalPlatformCache.get(key);
	if (entry && entry.expiresAt > 0 && Date.now() >= entry.expiresAt) {
		externalPlatformCache.delete(key);
		return { hit: false, value: null };
	}
	return { hit: true, value: entry ? entry.value : null };
};

const setExternalPlatformCache = (key, value) => {
	if (!key) return;
	if (externalPlatformCache.has(key)) externalPlatformCache.delete(key);
	externalPlatformCache.set(key, {
		value,
		expiresAt: value ? 0 : Date.now() + MISS_CACHE_TTL_MS,
	});
	while (externalPlatformCache.size > EXTERNAL_PLATFORM_CACHE_MAX) {
		const oldest = externalPlatformCache.keys().next().value;
		externalPlatformCache.delete(oldest);
	}
};

const hexToBytes = (hex) => {
	const clean = String(hex ?? '').replace(/\s+/g, '');
	if (!clean || clean.length % 2 !== 0 || /[^0-9a-fA-F]/.test(clean)) {
		throw new Error('invalid hex');
	}
	const out = new Uint8Array(clean.length / 2);
	for (let i = 0; i < out.length; i++) {
		out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
	}
	return out;
};

const bytesToHex = (bytes) => {
	let s = '';
	for (let i = 0; i < bytes.length; i++) {
		s += bytes[i].toString(16).padStart(2, '0');
	}
	return s;
};

const decodeUtf8Bytes = (bytes) => {
	if (typeof TextDecoder === 'function') {
		return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
	}
	let bin = '';
	for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
	return decodeURIComponent(escape(bin));
};

const inflateZlib = async (bytes) => {
	if (typeof DecompressionStream === 'function') {
		const stream = new DecompressionStream('deflate');
		const writer = stream.writable.getWriter();
		writer.write(bytes).catch(() => {});
		writer.close().catch(() => {});
		const reader = stream.readable.getReader();
		const chunks = [];
		let total = 0;
		try {
			while (true) {
				const { done, value } = await reader.read();
				if (done) break;
				if (value && value.byteLength) {
					chunks.push(value);
					total += value.byteLength;
				}
			}
		} catch (err) {
			// 3DES/ECB zero-padded blocks (e.g. QQ QRC) leave 1-7 trailing bytes after zlib EOS.
			if (total === 0 || !/trailing junk|extra data/i.test(String(err?.message || err?.code || ''))) {
				throw err;
			}
		}
		const out = new Uint8Array(total);
		let offset = 0;
		for (const chunk of chunks) {
			out.set(chunk, offset);
			offset += chunk.byteLength;
		}
		return decodeUtf8Bytes(out);
	}
	throw new Error('DecompressionStream unavailable');
};

// Reuse formatLrcTimestamp(ms) -> "[mm:ss.mmm]" defined above for AMLL TTML parsing.

// Standard KRC 16-byte XOR key

const normalizeMatchText = (s) => String(s ?? '')
	.toLowerCase()
	.replace(/[\u3000\s]+/g, ' ')
	.replace(/[()（）【】\[\]「」『』·\-—_.,!?;:'"’‘“”]/g, ' ')
	.replace(/\s+/g, ' ')
	.trim();

const VERSION_TAG_RE = /\b(live|remix|dj|instrumental|karaoke|cover|demo|acoustic|inst)\b|伴奏|现场|翻唱/i;

const scoreExternalTrackCandidate = (query, candidate) => {
	const qTitle = normalizeMatchText(query?.title);
	const cTitle = normalizeMatchText(candidate?.title);
	if (!qTitle || !cTitle) return 0;

	const qDur = Number(query?.durationMs) || 0;
	const cDur = Number(candidate?.durationMs) || 0;
	if (qDur > 0 && cDur > 0 && Math.abs(qDur - cDur) > 10000) return 0;

	let score = 0;
	if (cTitle === qTitle) {
		score += 60;
	} else if (cTitle.includes(qTitle) || qTitle.includes(cTitle)) {
		score += 35;
	} else {
		return 0;
	}

	const qArtists = (Array.isArray(query?.artists) ? query.artists : [query?.artist])
		.map((a) => normalizeMatchText(a))
		.filter(Boolean);
	const cArtists = (Array.isArray(candidate?.artists) ? candidate.artists : [candidate?.artist])
		.map((a) => normalizeMatchText(a))
		.filter(Boolean);
	if (qArtists.length > 0 && cArtists.length > 0) {
		const cJoined = cArtists.join(' ');
		const hit = qArtists.some((qa) => cArtists.some((ca) => ca === qa || ca.includes(qa) || qa.includes(ca)) || cJoined.includes(qa));
		if (hit) score += 25;
	} else if (qArtists.length === 0) {
		score += 10;
	}

	if (qDur > 0 && cDur > 0) {
		const diff = Math.abs(qDur - cDur);
		if (diff <= 2000) score += 15;
		else if (diff <= 5000) score += 8;
	}

	const qTag = VERSION_TAG_RE.test(String(query?.title ?? ''));
	const cTag = VERSION_TAG_RE.test(String(candidate?.title ?? ''));
	if (qTag !== cTag) score -= 25;

	return Math.max(0, score);
};

const getTrackMetaForFallback = (songId, rawLyrics) => {
	const playing = getStore()?.getState?.()?.playing;
	const track = playing?.curPlaying?.track
		|| playing?.curPlaying?.mainSong
		|| playing?.curPlaying?.localTrack
		|| playing?.curTrack
		|| playing?.originFromTrack?.track
		|| playing?.originFromTrack
		|| null;
	const localTrack = playing?.curPlaying?.localTrack || null;
	const candidateIds = [
		playing?.resourceTrackId,
		playing?.onlineResourceId,
		playing?.curPlaying?.track?.id,
		playing?.curPlaying?.id,
		playing?.curPlaying?.localTrack?.id,
		playing?.originFromTrack?.lrcid,
		playing?.originFromTrack?.track?.tid,
		playing?.originFromTrack?.track?.id,
		playing?.curTrack?.id,
		track?.id,
	].map((v) => String(v ?? '').trim()).filter(Boolean);
	const songIdStr = String(songId ?? '').trim();
	const idMatches = !songIdStr || candidateIds.length === 0 || candidateIds.includes(songIdStr);

	const rawTitle = String(
		(idMatches ? (track?.name || track?.title || localTrack?.title || localTrack?.name || playing?.resourceName || playing?.title) : '')
		|| rawLyrics?.songName
		|| rawLyrics?.title
		|| ''
	).trim();
	const title = rawTitle.replace(/\.(mp3|flac|wav|m4a|ogg|aac|opus|wma|ncm)$/i, '').trim();

	const extractArtistsFrom = (obj) => {
		if (!obj) return [];
		if (Array.isArray(obj.artists)) {
			return obj.artists.map((a) => (typeof a === 'string' ? a : (a?.name || ''))).filter(Boolean);
		}
		if (Array.isArray(obj.ar)) {
			return obj.ar.map((a) => a?.name || '').filter(Boolean);
		}
		if (Array.isArray(obj.singers)) {
			return obj.singers.map((a) => (typeof a === 'string' ? a : (a?.name || ''))).filter(Boolean);
		}
		if (typeof obj.artist === 'string' && obj.artist.trim()) {
			return obj.artist.split(/[\/、,，]+/).map((s) => s.trim()).filter(Boolean);
		}
		return [];
	};

	let artists = [];
	if (idMatches) {
		artists = extractArtistsFrom(track);
		if (!artists.length && localTrack && localTrack !== track) {
			artists = extractArtistsFrom(localTrack);
		}
	}
	if (!artists.length && Array.isArray(rawLyrics?.artists)) {
		artists = rawLyrics.artists.map((a) => String(a || '').trim()).filter(Boolean);
	}
	const msCandidate = idMatches
		? (track?.duration || track?.dt || localTrack?.duration || localTrack?.dt || playing?.resourceDuration || 0)
		: 0;
	const fallbackDur = Number(msCandidate) > 0
		? Number(msCandidate)
		: (Number(rawLyrics?.durationMs) > 0
			? Number(rawLyrics.durationMs)
			: (idMatches ? (Number(playing?.duration) || 0) : 0));
	const durationMs = fallbackDur > 0 && fallbackDur < 10000 ? fallbackDur * 1000 : fallbackDur;
	return { title, artists, durationMs };
};

const makeExternalCacheKey = (platform, meta) => {
	const t = normalizeMatchText(meta?.title);
	if (!t) return '';
	const a = (Array.isArray(meta?.artists) ? meta.artists : [meta?.artist])
		.map((x) => normalizeMatchText(x)).filter(Boolean).sort().join(',');
	const d = Math.round((Number(meta?.durationMs) || 0) / 1000);
	return `${platform}:${t}|${a}|${d}`;
};

const fetchWithTimeout = async (fn, url, init, signal, timeoutMs) => {
	const controller = typeof AbortController === 'function' ? new AbortController() : null;
	const onAbort = () => controller?.abort();
	if (controller && signal) {
		if (signal.aborted) controller.abort();
		else signal.addEventListener('abort', onAbort, { once: true });
	}
	const timer = (controller && typeof setTimeout === 'function')
		? setTimeout(() => controller.abort(), timeoutMs)
		: null;
	try {
		return await fn(url, controller ? { ...(init || {}), signal: controller.signal } : init);
	} finally {
		if (timer !== null && typeof clearTimeout === 'function') clearTimeout(timer);
		signal?.removeEventListener?.('abort', onAbort);
	}
};


module.exports = {
	EXTERNAL_PLATFORM_TIMEOUT_MS,
	EXTERNAL_PLATFORM_CACHE_MAX,
	externalPlatformCache,
	externalPlatformInFlight,
	getExternalPlatformCacheEntry,
	setExternalPlatformCache,
	hexToBytes,
	bytesToHex,
	decodeUtf8Bytes,
	inflateZlib,
	normalizeMatchText,
	scoreExternalTrackCandidate,
	getTrackMetaForFallback,
	makeExternalCacheKey,
	fetchWithTimeout,
};

		},
		"./sources/kugou.js": (require, module, exports) => {
'use strict';

const { crossPlatformEnabled } = require('../config');
const { decodeBase64Bytes } = require('../phoneme-tables');
const { formatWordText } = require('../lyric-utils');
const { formatLrcTimestamp } = require('./amll');
const {
	EXTERNAL_PLATFORM_TIMEOUT_MS,
	externalPlatformInFlight,
	getExternalPlatformCacheEntry,
	setExternalPlatformCache,
	decodeUtf8Bytes,
	inflateZlib,
	scoreExternalTrackCandidate,
	makeExternalCacheKey,
	fetchWithTimeout,
} = require('./external-common');

const KRC_XOR_KEY = new Uint8Array([
	64, 71, 97, 119, 94, 50, 116, 71,
	81, 54, 49, 45, 206, 210, 110, 105,
]);

const decryptKrcBytes = async (rawBytes) => {
	const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes || 0);
	if (bytes.length <= 4) throw new Error('krc too short');
	if (bytes[0] !== 0x6b || bytes[1] !== 0x72 || bytes[2] !== 0x63 || bytes[3] !== 0x31) {
		throw new Error('invalid krc header');
	}
	const payload = new Uint8Array(bytes.length - 4);
	for (let i = 0; i < payload.length; i++) {
		payload[i] = bytes[i + 4] ^ KRC_XOR_KEY[i & 15];
	}
	return inflateZlib(payload);
};

const parseKrcToYrcPayload = (krcText) => {
	const text = String(krcText ?? '').replace(/^\uFEFF/, '');
	if (!text.trim()) return null;
	const lines = text.split(/\r?\n/);
	const yrcLines = [];
	const lrcLines = [];
	const lineStarts = [];
	const langHeaders = [];
	let tlyric = null;
	let romalrc = null;

	for (const rawLine of lines) {
		const line = rawLine.trim();
		if (!line) continue;
		const langMatch = line.match(/^\[language:([^\]]+)\]$/i);
		if (langMatch) {
			langHeaders.push(langMatch[1].trim());
			continue;
		}
		const headMatch = line.match(/^\[(\d+),(\d+)\](.*)$/);
		if (!headMatch) continue;
		const lineStart = Number(headMatch[1]);
		const lineDur = Math.max(0, Number(headMatch[2]));
		const body = headMatch[3] || '';
		if (!Number.isFinite(lineStart) || !body) continue;

		const wordRe = /<(\d+),(\d+),\d+>([^<]*)/g;
		let m;
		const yrcTokens = [];
		let plainText = '';
		while ((m = wordRe.exec(body)) !== null) {
			const wOff = Number(m[1]);
			const wDur = Math.max(0, Number(m[2]));
			const wText = m[3];
			if (!wText) continue;
			const absStart = lineStart + (Number.isFinite(wOff) ? wOff : 0);
			yrcTokens.push(`(${absStart},${wDur},0)${formatWordText(wText)}`);
			plainText += wText;
		}
		if (yrcTokens.length === 0) continue;
		lineStarts.push(lineStart);
		yrcLines.push(`[${lineStart},${lineDur}]${yrcTokens.join('')}`);
		if (plainText.trim()) {
			lrcLines.push(`${formatLrcTimestamp(lineStart)}${plainText}`);
		}
	}

	if (yrcLines.length === 0) return null;

	// Parse [language:...] after lineStarts is complete (real KRC puts it in the header before lyrics).
	for (const b64 of langHeaders) {
		try {
			const jsonStr = decodeUtf8Bytes(decodeBase64Bytes(b64));
			const langObj = JSON.parse(jsonStr);
			const items = Array.isArray(langObj?.content) ? langObj.content : [];
			for (const item of items) {
				const rows = Array.isArray(item?.lyricContent) ? item.lyricContent : [];
				if (!rows.length) continue;
				const itemType = Number(item?.type);
				const built = [];
				for (let i = 0; i < rows.length; i++) {
					const cells = Array.isArray(rows[i]) ? rows[i] : [rows[i]];
					const joined = cells.map((c) => String(c ?? '')).join('');
					const txt = itemType === 0 ? joined.replace(/\s+/g, ' ').trim() : joined.trim();
					if (!txt || i >= lineStarts.length) continue;
					built.push(`${formatLrcTimestamp(lineStarts[i])}${txt}`);
				}
				if (built.length > 0) {
					if (itemType === 1 && !tlyric) tlyric = { version: 1, lyric: built.join('\n') };
					else if (itemType === 0 && !romalrc) romalrc = { version: 1, lyric: built.join('\n') };
				}
			}
		} catch (_) {}
	}

	return {
		yrc: { version: 1, lyric: yrcLines.join('\n') },
		...(lrcLines.length > 0 ? { lrc: { version: 1, lyric: lrcLines.join('\n') } } : {}),
		...(tlyric ? { tlyric } : {}),
		...(romalrc ? { romalrc } : {}),
		source: { name: '酷狗 KRC', externalAligner: true },
	};
};

// Clean-room MIT QQ Music QRC custom DES/3DES (ECB) matching wangqr/QQMusicDES quirks:
// 1) 32-bit word byte-swap (BITNUM), 2) sbox2[23]=15 and sbox4[53]=10,
// 3) D-half PC-2 offset by +1 (bitPos 28 reads 0), 4) D(K3)->E(K2)->D(K1) / E(K1)->D(K2)->E(K3).

const fetchKugouKrcLyrics = async (meta, { signal, fetchImpl, timeoutMs = EXTERNAL_PLATFORM_TIMEOUT_MS } = {}) => {
	const fn = fetchImpl || (typeof fetch === 'function' ? fetch : null);
	const title = String(meta?.title ?? '').trim();
	if (!title || !fn) return null;
	const cacheKey = makeExternalCacheKey('kugou', meta);
	const cached = cacheKey ? getExternalPlatformCacheEntry(cacheKey) : { hit: false, value: null };
	if (cached.hit) return cached.value;
	if (cacheKey && externalPlatformInFlight.has(cacheKey)) return externalPlatformInFlight.get(cacheKey);

	const job = (async () => {
		try {
			const artists = Array.isArray(meta?.artists) ? meta.artists.filter(Boolean) : [];
			const primaryKeyword = artists[0] ? `${artists[0]} - ${title}` : title;
			const durMs = Number(meta?.durationMs) || 0;
			const queryKugou = async (kw) => {
				const searchUrl = `https://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=${encodeURIComponent(kw)}${durMs > 0 ? `&duration=${Math.round(durMs)}` : ''}`;
				const searchRes = await fetchWithTimeout(fn, searchUrl, { method: 'GET' }, signal, timeoutMs);
				if (!searchRes?.ok) return [];
				const searchJson = await searchRes.json();
				return Array.isArray(searchJson?.candidates) ? searchJson.candidates : [];
			};
			let candidates = await queryKugou(primaryKeyword);
			if (candidates.length === 0 && artists[0]) {
				candidates = await queryKugou(title);
			}
			let best = null;
			let bestScore = 0;
			for (const c of candidates) {
				const s = scoreExternalTrackCandidate(meta, {
					title: c?.song || '',
					artist: c?.singer || '',
					durationMs: Number(c?.duration) || 0,
				});
				if (s > bestScore) {
					bestScore = s;
					best = c;
				}
			}
			if (!best || bestScore < 45 || !best.id || !best.accesskey) {
				setExternalPlatformCache(cacheKey, null);
				return null;
			}
			const dlUrl = `https://lyrics.kugou.com/download?ver=1&client=pc&id=${encodeURIComponent(best.id)}&accesskey=${encodeURIComponent(best.accesskey)}&fmt=krc&charset=utf8`;
			const dlRes = await fetchWithTimeout(fn, dlUrl, { method: 'GET' }, signal, timeoutMs);
			if (!dlRes?.ok) return null;
			const dlJson = await dlRes.json();
			if (!dlJson?.content) {
				setExternalPlatformCache(cacheKey, null);
				return null;
			}
			const krcText = await decryptKrcBytes(decodeBase64Bytes(String(dlJson.content).trim()));
			const payload = parseKrcToYrcPayload(krcText);
			if (payload) payload.matchScore = bestScore;
			setExternalPlatformCache(cacheKey, payload);
			return payload;
		} catch (_) {
			if (signal?.aborted) return null;
			return null;
		}
	})();

	if (cacheKey) externalPlatformInFlight.set(cacheKey, job);
	try {
		return await job;
	} finally {
		if (cacheKey) externalPlatformInFlight.delete(cacheKey);
	}
};


module.exports = {
	decryptKrcBytes,
	parseKrcToYrcPayload,
	fetchKugouKrcLyrics,
};

		},
		"./sources/qq.js": (require, module, exports) => {
'use strict';

const { crossPlatformEnabled } = require('../config');
const { formatWordText } = require('../lyric-utils');
const {
	XML_ENTITY_MAP,
	formatLrcTimestamp,
} = require('./amll');
const {
	EXTERNAL_PLATFORM_TIMEOUT_MS,
	externalPlatformInFlight,
	getExternalPlatformCacheEntry,
	setExternalPlatformCache,
	hexToBytes,
	decodeUtf8Bytes,
	inflateZlib,
	scoreExternalTrackCandidate,
	makeExternalCacheKey,
	fetchWithTimeout,
} = require('./external-common');

const DES_IP = [
	58,50,42,34,26,18,10,2, 60,52,44,36,28,20,12,4,
	62,54,46,38,30,22,14,6, 64,56,48,40,32,24,16,8,
	57,49,41,33,25,17,9,1,  59,51,43,35,27,19,11,3,
	61,53,45,37,29,21,13,5, 63,55,47,39,31,23,15,7,
];
const DES_FP = [
	40,8,48,16,56,24,64,32, 39,7,47,15,55,23,63,31,
	38,6,46,14,54,22,62,30, 37,5,45,13,53,21,61,29,
	36,4,44,12,52,20,60,28, 35,3,43,11,51,19,59,27,
	34,2,42,10,50,18,58,26, 33,1,41,9,49,17,57,25,
];
const DES_E = [
	32,1,2,3,4,5,    4,5,6,7,8,9,     8,9,10,11,12,13,  12,13,14,15,16,17,
	16,17,18,19,20,21, 20,21,22,23,24,25, 24,25,26,27,28,29, 28,29,30,31,32,1,
];
const DES_P = [
	16,7,20,21, 29,12,28,17, 1,15,23,26, 5,18,31,10,
	2,8,24,14,  32,27,3,9,   19,13,30,6, 22,11,4,25,
];
const DES_PC1 = [
	57,49,41,33,25,17,9,  1,58,50,42,34,26,18,
	10,2,59,51,43,35,27,  19,11,3,60,52,44,36,
	63,55,47,39,31,23,15, 7,62,54,46,38,30,22,
	14,6,61,53,45,37,29,  21,13,5,28,20,12,4,
];
const DES_PC2_QQ = [
	14,17,11,24,1,5,  3,28,15,6,21,10,
	23,19,12,4,26,8,  16,7,27,20,13,2,
	42,53,32,38,48,56, 31,41,52,46,34,49,
	45,50,40,57,35,54, 47,43,51,37,30,33,
];
const DES_SHIFTS = [1,1,2,2,2,2,2,2,1,2,2,2,2,2,2,1];
const DES_SBOX = [
	[14,4,13,1,2,15,11,8,3,10,6,12,5,9,0,7, 0,15,7,4,14,2,13,1,10,6,12,11,9,5,3,8, 4,1,14,8,13,6,2,11,15,12,9,7,3,10,5,0, 15,12,8,2,4,9,1,7,5,11,3,14,10,0,6,13],
	[15,1,8,14,6,11,3,4,9,7,2,13,12,0,5,10, 3,13,4,7,15,2,8,15,12,0,1,10,6,9,11,5, 0,14,7,11,10,4,13,1,5,8,12,6,9,3,2,15, 13,8,10,1,3,15,4,2,11,6,7,12,0,5,14,9],
	[10,0,9,14,6,3,15,5,1,13,12,7,11,4,2,8, 13,7,0,9,3,4,6,10,2,8,5,14,12,11,15,1, 13,6,4,9,8,15,3,0,11,1,2,12,5,10,14,7, 1,10,13,0,6,9,8,7,4,15,14,3,11,5,2,12],
	[7,13,14,3,0,6,9,10,1,2,8,5,11,12,4,15, 13,8,11,5,6,15,0,3,4,7,2,12,1,10,14,9, 10,6,9,0,12,11,7,13,15,1,3,14,5,2,8,4, 3,15,0,6,10,10,13,8,9,4,5,11,12,7,2,14],
	[2,12,4,1,7,10,11,6,8,5,3,15,13,0,14,9, 14,11,2,12,4,7,13,1,5,0,15,10,3,9,8,6, 4,2,1,11,10,13,7,8,15,9,12,5,6,3,0,14, 11,8,12,7,1,14,2,13,6,15,0,9,10,4,5,3],
	[12,1,10,15,9,2,6,8,0,13,3,4,14,7,5,11, 10,15,4,2,7,12,9,5,6,1,13,14,0,11,3,8, 9,14,15,5,2,8,12,3,7,0,4,10,1,13,11,6, 4,3,2,12,9,5,15,10,11,14,1,7,6,0,8,13],
	[4,11,2,14,15,0,8,13,3,12,9,7,5,10,6,1, 13,0,11,7,4,9,1,10,14,3,5,12,2,15,8,6, 1,4,11,13,12,3,7,14,10,15,6,8,0,5,9,2, 6,11,13,8,1,4,10,7,9,5,0,15,14,2,3,12],
	[13,2,8,4,6,15,11,1,10,9,3,14,5,0,12,7, 1,15,13,8,10,3,7,4,12,5,6,11,0,14,9,2, 7,11,4,1,9,12,14,2,0,6,10,13,15,3,5,8, 2,1,14,7,4,10,8,13,15,12,9,0,3,5,6,11],
];

const swap32 = (bytes) => {
	const out = new Uint8Array(bytes.length);
	for (let i = 0; i < bytes.length; i += 4) {
		out[i] = bytes[i + 3];
		out[i + 1] = bytes[i + 2];
		out[i + 2] = bytes[i + 1];
		out[i + 3] = bytes[i];
	}
	return out;
};
const getBit = (bytes, pos1) => {
	const idx = pos1 - 1;
	return (bytes[idx >> 3] >> (7 - (idx & 7))) & 1;
};
const permuteBits = (srcBytes, table) => {
	const out = new Uint8Array(Math.ceil(table.length / 8));
	for (let i = 0; i < table.length; i++) {
		if (table[i] <= srcBytes.length * 8 && getBit(srcBytes, table[i])) {
			out[i >> 3] |= 1 << (7 - (i & 7));
		}
	}
	return out;
};
const desSubkeys = (key8) => {
	const k56 = permuteBits(swap32(key8), DES_PC1);
	let c = ((k56[0] << 20) | (k56[1] << 12) | (k56[2] << 4) | (k56[3] >> 4)) & 0x0fffffff;
	let d = (((k56[3] & 0x0f) << 24) | (k56[4] << 16) | (k56[5] << 8) | k56[6]) & 0x0fffffff;
	const subkeys = [];
	for (let r = 0; r < 16; r++) {
		const sh = DES_SHIFTS[r];
		c = ((c << sh) | (c >>> (28 - sh))) & 0x0fffffff;
		d = ((d << sh) | (d >>> (28 - sh))) & 0x0fffffff;
		const k48 = new Uint8Array(6);
		for (let j = 0; j < 24; j++) {
			const bitPos = DES_PC2_QQ[j] - 1;
			if ((c >>> (27 - bitPos)) & 1) k48[j >> 3] |= 1 << (7 - (j & 7));
		}
		for (let j = 24; j < 48; j++) {
			const bitPos = (DES_PC2_QQ[j] - 1) - 28;
			if (bitPos >= 0 && bitPos < 28 && ((d >>> (27 - bitPos)) & 1)) {
				k48[j >> 3] |= 1 << (7 - (j & 7));
			}
		}
		subkeys.push(k48);
	}
	return subkeys;
};
const desBlock = (block8, subkeys, decrypt) => {
	const ip = permuteBits(swap32(block8), DES_IP);
	const l = ip.slice(0, 4);
	const r = ip.slice(4, 8);
	const sOut = new Uint8Array(4);
	for (let round = 0; round < 16; round++) {
		const k = subkeys[decrypt ? 15 - round : round];
		const er = permuteBits(r, DES_E);
		for (let i = 0; i < 6; i++) er[i] ^= k[i];
		sOut.fill(0);
		for (let s = 0; s < 8; s++) {
			const bitStart = s * 6 + 1;
			const b0 = getBit(er, bitStart);
			const b1 = getBit(er, bitStart + 1);
			const b2 = getBit(er, bitStart + 2);
			const b3 = getBit(er, bitStart + 3);
			const b4 = getBit(er, bitStart + 4);
			const b5 = getBit(er, bitStart + 5);
			const row = (b0 << 1) | b5;
			const col = (b1 << 3) | (b2 << 2) | (b3 << 1) | b4;
			const val = DES_SBOX[s][row * 16 + col];
			if ((s & 1) === 0) sOut[s >> 1] |= val << 4;
			else sOut[s >> 1] |= val;
		}
		const f = permuteBits(sOut, DES_P);
		for (let i = 0; i < 4; i++) {
			const prevR = r[i];
			r[i] = l[i] ^ f[i];
			l[i] = prevR;
		}
	}
	const preFp = new Uint8Array(8);
	preFp.set(r, 0);
	preFp.set(l, 4);
	return swap32(permuteBits(preFp, DES_FP));
};

const QRC_DES_KEY_BYTES = new Uint8Array(
	Array.from('!@#)(*$%123ZXC!@!@#)(NHL', (ch) => ch.charCodeAt(0))
);
const QRC_SUBKEYS_1 = desSubkeys(QRC_DES_KEY_BYTES.slice(0, 8));
const QRC_SUBKEYS_2 = desSubkeys(QRC_DES_KEY_BYTES.slice(8, 16));
const QRC_SUBKEYS_3 = desSubkeys(QRC_DES_KEY_BYTES.slice(16, 24));

const des3QrcTransform = (bytes, decrypt) => {
	const len = bytes.length - (bytes.length % 8);
	const out = new Uint8Array(len);
	for (let i = 0; i < len; i += 8) {
		const blk = bytes.slice(i, i + 8);
		const res = decrypt
			? desBlock(desBlock(desBlock(blk, QRC_SUBKEYS_3, true), QRC_SUBKEYS_2, false), QRC_SUBKEYS_1, true)
			: desBlock(desBlock(desBlock(blk, QRC_SUBKEYS_1, false), QRC_SUBKEYS_2, true), QRC_SUBKEYS_3, false);
		out.set(res, i);
	}
	return out;
};

const decryptQrcHex = async (hexStr) => {
	const enc = hexToBytes(hexStr);
	const dec = des3QrcTransform(enc, true);
	return inflateZlib(dec);
};

const unescapeXmlEntities = (s) => String(s ?? '')
	.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
	.replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
	.replace(/&([a-zA-Z]+);/g, (m, k) => XML_ENTITY_MAP[k] ?? m);

const normalizeQqAuxLyricToLrc = (raw, { isRoma = false } = {}) => {
	let text = String(raw ?? '').replace(/^\uFEFF/, '').trim();
	if (!text) return '';
	const xmlMatch = text.match(/LyricContent="([\s\S]*?)"/);
	text = unescapeXmlEntities(xmlMatch ? xmlMatch[1] : text);
	const out = [];
	for (const rawLine of text.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line) continue;
		const qrcHead = line.match(/^\[(\d+),(\d+)\](.*)$/);
		if (qrcHead) {
			const lineStart = Number(qrcHead[1]);
			if (!Number.isFinite(lineStart)) continue;
			const plain = String(qrcHead[3] || '')
				.replace(/\(\d+,\d+\)/g, '')
				.replace(/\s+/g, ' ')
				.trim();
			if (!plain || plain === '//') continue;
			out.push(`${formatLrcTimestamp(lineStart)}${plain}`);
			continue;
		}
		const lrcHead = line.match(/^(\[\d{1,3}:\d{2}(?:\.\d{1,3})?\])(.*)$/);
		if (lrcHead) {
			const plain = isRoma ? lrcHead[2].replace(/\s+/g, ' ').trim() : lrcHead[2].trim();
			if (!plain || plain === '//') continue;
			out.push(`${lrcHead[1]}${plain}`);
		}
	}
	return out.join('\n');
};

const parseQrcToYrcPayload = (qrcRaw, { transText = '', romaText = '' } = {}) => {
	let text = String(qrcRaw ?? '').replace(/^\uFEFF/, '');
	if (!text.trim()) return null;
	const xmlMatch = text.match(/LyricContent="([\s\S]*?)"/);
	if (xmlMatch) {
		text = unescapeXmlEntities(xmlMatch[1]);
	}
	const yrcLines = [];
	const lrcLines = [];
	for (const rawLine of text.split(/\r?\n/)) {
		const line = rawLine.trim();
		const head = line.match(/^\[(\d+),(\d+)\](.*)$/);
		if (!head) continue;
		const lineStart = Number(head[1]);
		const lineDur = Math.max(0, Number(head[2]));
		const body = head[3] || '';
		if (!Number.isFinite(lineStart) || !body) continue;

		const wordRe = /([\s\S]*?)\((\d+),(\d+)\)/g;
		let m;
		const yrcTokens = [];
		let plainText = '';
		while ((m = wordRe.exec(body)) !== null) {
			const wText = m[1];
			const wStart = Number(m[2]);
			const wDur = Math.max(0, Number(m[3]));
			if (!wText) continue;
			yrcTokens.push(`(${wStart},${wDur},0)${formatWordText(wText)}`);
			plainText += wText;
		}
		if (yrcTokens.length === 0) continue;
		yrcLines.push(`[${lineStart},${lineDur}]${yrcTokens.join('')}`);
		if (plainText.trim()) {
			lrcLines.push(`${formatLrcTimestamp(lineStart)}${plainText}`);
		}
	}
	if (yrcLines.length === 0) return null;
	const cleanTrans = normalizeQqAuxLyricToLrc(transText, { isRoma: false });
	const cleanRoma = normalizeQqAuxLyricToLrc(romaText, { isRoma: true });
	return {
		yrc: { version: 1, lyric: yrcLines.join('\n') },
		...(lrcLines.length > 0 ? { lrc: { version: 1, lyric: lrcLines.join('\n') } } : {}),
		...(cleanTrans ? { tlyric: { version: 1, lyric: cleanTrans } } : {}),
		...(cleanRoma ? { romalrc: { version: 1, lyric: cleanRoma } } : {}),
		source: { name: 'QQ QRC', externalAligner: true },
	};
};


const decodeOptionalQqExtraText = async (raw) => {
	const s = String(raw ?? '').trim();
	if (!s) return '';
	if (s.includes('[0')) return s;
	if (/^[0-9a-fA-F]{16,}$/.test(s) && s.length % 16 === 0) {
		try { return await decryptQrcHex(s); } catch (_) {}
	}
	try {
		return decodeUtf8Bytes(decodeBase64Bytes(s));
	} catch (_) {
		return '';
	}
};

const fetchQqQrcLyrics = async (meta, { signal, fetchImpl, timeoutMs = EXTERNAL_PLATFORM_TIMEOUT_MS } = {}) => {
	const fn = fetchImpl || (typeof fetch === 'function' ? fetch : null);
	const title = String(meta?.title ?? '').trim();
	if (!title || !fn) return null;
	const cacheKey = makeExternalCacheKey('qq', meta);
	const cached = cacheKey ? getExternalPlatformCacheEntry(cacheKey) : { hit: false, value: null };
	if (cached.hit) return cached.value;
	if (cacheKey && externalPlatformInFlight.has(cacheKey)) return externalPlatformInFlight.get(cacheKey);

	const job = (async () => {
		try {
			const artists = Array.isArray(meta?.artists) ? meta.artists.filter(Boolean) : [];
			const query = [title, artists[0] || ''].filter(Boolean).join(' ').trim();
			const searchBody = {
				comm: { ct: '19', cv: '1859', uin: '0' },
				req: {
					method: 'DoSearchForQQMusicDesktop',
					module: 'music.search.SearchCgiService',
					param: { grp: 1, num_per_page: 5, page_num: 1, query, search_type: 0 },
				},
			};
			const searchRes = await fetchWithTimeout(
				fn,
				'https://u.y.qq.com/cgi-bin/musicu.fcg',
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json; charset=utf-8' },
					body: JSON.stringify(searchBody),
				},
				signal,
				timeoutMs,
			);
			let songs = [];
			if (searchRes?.ok) {
				const searchJson = await searchRes.json();
				songs = Array.isArray(searchJson?.req?.data?.body?.song?.list)
					? searchJson.req.data.body.song.list
					: [];
			}
			if (songs.length === 0 && !signal?.aborted) {
				const sosoUrl = `https://c.y.qq.com/soso/fcgi-bin/client_search_cp?w=${encodeURIComponent(query)}&n=5&p=1&format=json`;
				const sosoRes = await fetchWithTimeout(fn, sosoUrl, { method: 'GET' }, signal, timeoutMs);
				if (sosoRes?.ok) {
					const sosoJson = await sosoRes.json();
					const sosoList = Array.isArray(sosoJson?.data?.song?.list) ? sosoJson.data.song.list : [];
					songs = sosoList.map((s) => ({
						id: s?.songid ?? s?.id,
						mid: s?.songmid ?? s?.mid,
						name: s?.songname ?? s?.name ?? s?.title ?? '',
						singer: Array.isArray(s?.singer) ? s.singer : [],
						interval: s?.interval,
					}));
				}
			}
			let best = null;
			let bestScore = 0;
			for (const item of songs) {
				const s = scoreExternalTrackCandidate(meta, {
					title: item?.name || item?.title || '',
					artists: Array.isArray(item?.singer) ? item.singer.map((a) => a?.name || '').filter(Boolean) : [],
					durationMs: (Number(item?.interval) || 0) * 1000,
				});
				if (s > bestScore) {
					bestScore = s;
					best = item;
				}
			}
			const songId = Number(best?.id) || 0;
			const songMid = String(best?.mid || '').trim();
			if (!best || bestScore < 45 || (!songId && !songMid)) {
				setExternalPlatformCache(cacheKey, null);
				return null;
			}
			const lyricBody = {
				comm: { ct: '19', cv: '1859', uin: '0' },
				req: {
					method: 'GetPlayLyricInfo',
					module: 'music.musichallSong.PlayLyricInfo',
					param: {
						songID: songId,
						songMID: songMid,
						qrc: 1,
						trans: 1,
						roma: 1,
						crypt: 1,
					},
				},
			};
			const lrcRes = await fetchWithTimeout(
				fn,
				'https://u.y.qq.com/cgi-bin/musicu.fcg',
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json; charset=utf-8' },
					body: JSON.stringify(lyricBody),
				},
				signal,
				timeoutMs,
			);
			if (!lrcRes?.ok) return null;
			const lrcJson = await lrcRes.json();
			const data = lrcJson?.req?.data || {};
			const rawQrc = String(data.lyric || '').trim();
			if (!rawQrc) {
				setExternalPlatformCache(cacheKey, null);
				return null;
			}
			const qrcText = rawQrc.includes('LyricContent=') || rawQrc.startsWith('[')
				? rawQrc
				: await decryptQrcHex(rawQrc);
			const transText = await decodeOptionalQqExtraText(data.trans);
			const romaText = await decodeOptionalQqExtraText(data.roma);
			const payload = parseQrcToYrcPayload(qrcText, { transText, romaText });
			if (payload) payload.matchScore = bestScore;
			setExternalPlatformCache(cacheKey, payload);
			return payload;
		} catch (_) {
			if (signal?.aborted) return null;
			return null;
		}
	})();

	if (cacheKey) externalPlatformInFlight.set(cacheKey, job);
	try {
		return await job;
	} finally {
		if (cacheKey) externalPlatformInFlight.delete(cacheKey);
	}
};

module.exports = {
	des3QrcTransform,
	decryptQrcHex,
	parseQrcToYrcPayload,
	fetchQqQrcLyrics,
};

		},
		"./ui/cache-manager.js": (require, module, exports) => {
'use strict';

const {
	TIMING_CACHE_LIMIT_OPTIONS,
	LA_EVENTS,
	writeSetting,
	getTimingCacheLimit,
	getPublicConfig,
	emitLyricAlignerEvent,
} = require('../config');
const {
	listCachedSongs,
	deleteCachedSong,
	clearCacheByCategory,
	clearLegacyCache,
	trimTimingCacheToLimit,
} = require('../cache');

const CATEGORY_TABS = [
	['all', '全部'],
	['online', '在线'],
	['local', '本地'],
	['legacy', '旧版'],
];

const formatKB = (bytes) => {
	const kb = (Number(bytes) || 0) / 1024;
	return kb >= 1024 ? `${(kb / 1024).toFixed(2)} MB` : `${kb.toFixed(1)} KB`;
};

const createCacheManagerCard = ({
	onStatus,
	onClearAll,
	getMemoryCacheCounts,
	onClearMemoryCache,
	onStatsChanged,
} = {}) => {
	let activeCategory = 'all';
	let queryText = '';

	const card = document.createElement('div');
	card.className = 'hfa-card col';

	// Header
	const head = document.createElement('div');
	head.style.display = 'flex';
	head.style.alignItems = 'center';
	head.style.justifyContent = 'space-between';
	head.style.gap = '8px';
	head.style.flexWrap = 'wrap';

	const titleWrap = document.createElement('div');
	titleWrap.className = 'hfa-title-wrap';
	const title = document.createElement('div');
	title.className = 'hfa-card-title';
	title.textContent = '已保存的歌词';
	const summaryBadge = document.createElement('span');
	summaryBadge.className = 'hfa-badge';
	titleWrap.append(title, summaryBadge);

	const refreshBtn = document.createElement('button');
	refreshBtn.type = 'button';
	refreshBtn.className = 'hfa-btn';
	refreshBtn.textContent = '刷新';
	head.append(titleWrap, refreshBtn);

	// Tabs
	const tabBar = document.createElement('div');
	tabBar.className = 'hfa-tabs';
	const tabButtons = new Map();
	for (const [key, label] of CATEGORY_TABS) {
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.className = 'hfa-tab' + (key === activeCategory ? ' active' : '');
		btn.textContent = label;
		btn.addEventListener('click', () => {
			activeCategory = key;
			render();
		});
		tabButtons.set(key, { btn, label });
		tabBar.appendChild(btn);
	}

	// Search
	const searchInput = document.createElement('input');
	searchInput.type = 'text';
	searchInput.className = 'hfa-input';
	searchInput.placeholder = '搜索歌名或歌手…';
	searchInput.addEventListener('input', () => {
		queryText = String(searchInput.value || '').trim().toLowerCase();
		render();
	});

	// Scrollable list
	const listEl = document.createElement('div');
	listEl.className = 'hfa-cache-list';

	// Memory / 3rd-party cache row
	const memRow = document.createElement('div');
	memRow.style.display = 'flex';
	memRow.style.alignItems = 'center';
	memRow.style.justifyContent = 'space-between';
	memRow.style.gap = '8px';
	memRow.style.flexWrap = 'wrap';
	const memDesc = document.createElement('div');
	memDesc.className = 'hfa-card-desc';
	const clearMemBtn = document.createElement('button');
	clearMemBtn.type = 'button';
	clearMemBtn.className = 'hfa-btn';
	clearMemBtn.textContent = '清理临时缓存';
	clearMemBtn.addEventListener('click', () => {
		if (typeof onClearMemoryCache === 'function') onClearMemoryCache();
		render();
	});
	memRow.append(memDesc, clearMemBtn);

	// Bottom actions
	const actionRow = document.createElement('div');
	actionRow.className = 'hfa-actions';

	const clearCatBtn = document.createElement('button');
	clearCatBtn.type = 'button';
	clearCatBtn.className = 'hfa-btn';
	clearCatBtn.textContent = '清理当前分类';
	clearCatBtn.addEventListener('click', () => {
		if (activeCategory === 'all' && typeof onClearAll === 'function') {
			onClearAll();
		} else {
			const removed = clearCacheByCategory(activeCategory);
			onStatus?.(removed > 0 ? `已清理当前分类 ${removed} 条缓存` : '当前分类没有可清理的缓存');
		}
		refresh();
	});

	const clearLegacyBtn = document.createElement('button');
	clearLegacyBtn.type = 'button';
	clearLegacyBtn.className = 'hfa-btn primary';
	clearLegacyBtn.textContent = '清理旧版';
	clearLegacyBtn.addEventListener('click', () => {
		const removed = clearLegacyCache();
		onStatus?.(removed > 0 ? `已清理 ${removed} 首旧版记录` : '没有可清理的旧版记录');
		refresh();
	});

	const clearAllBtn = document.createElement('button');
	clearAllBtn.type = 'button';
	clearAllBtn.className = 'hfa-btn';
	clearAllBtn.textContent = '清空全部';
	clearAllBtn.addEventListener('click', () => {
		if (typeof onClearAll === 'function') onClearAll();
		else clearCacheByCategory('all');
		refresh();
	});

	actionRow.append(clearCatBtn, clearLegacyBtn, clearAllBtn);

	const matchesCategory = (s) => {
		if (activeCategory === 'all') return true;
		if (activeCategory === 'legacy') return Boolean(s.isLegacy);
		return s.mode === activeCategory;
	};

	const render = () => {
		const allSongs = listCachedSongs();
		const counts = { all: allSongs.length, online: 0, local: 0, legacy: 0 };
		let totalLines = 0;
		let totalBytes = 0;
		for (const s of allSongs) {
			if (s.mode === 'local') counts.local += 1;
			else counts.online += 1;
			if (s.isLegacy) counts.legacy += 1;
			totalLines += s.alignedLines || 0;
			totalBytes += s.bytes || 0;
		}
		summaryBadge.textContent = `共 ${allSongs.length} 首 · ${totalLines} 行 · ${formatKB(totalBytes)}`;

		for (const [key, { btn, label }] of tabButtons.entries()) {
			btn.className = 'hfa-tab' + (key === activeCategory ? ' active' : '');
			btn.textContent = `${label} (${counts[key]})`;
		}

		if (typeof getMemoryCacheCounts === 'function') {
			const m = getMemoryCacheCounts() || {};
			memDesc.textContent = `临时缓存：AMLL ${m.amll || 0} 首 · QQ/酷狗 ${m.external || 0} 首 · 本地 ${m.yrc || 0} 首`;
		}

		const filtered = allSongs.filter((s) => {
			if (!matchesCategory(s)) return false;
			if (!queryText) return true;
			const hay = `${s.songName} ${s.artist} ${s.songId}`.toLowerCase();
			return hay.includes(queryText);
		});

		listEl.innerHTML = '';
		if (!filtered.length) {
			const empty = document.createElement('div');
			empty.className = 'hfa-card-desc';
			empty.style.padding = '8px 2px';
			empty.textContent = allSongs.length ? '没有找到匹配的歌曲' : '还没有保存过逐字歌词';
			listEl.appendChild(empty);
			return;
		}

		for (const s of filtered) {
			const row = document.createElement('div');
			row.className = 'hfa-cache-row';

			const meta = document.createElement('div');
			meta.className = 'hfa-cache-meta';

			const nameEl = document.createElement('div');
			nameEl.className = 'hfa-cache-name';
			nameEl.textContent = s.songName;

			const sub = document.createElement('div');
			sub.className = 'hfa-cache-sub';

			const modePill = document.createElement('span');
			modePill.className = 'hfa-pill' + (s.mode === 'local' ? ' local' : '');
			modePill.textContent = s.mode === 'local' ? '本地' : '在线';
			sub.appendChild(modePill);

			if (s.isLegacy) {
				const legPill = document.createElement('span');
				legPill.className = 'hfa-pill legacy';
				legPill.textContent = '旧版';
				sub.appendChild(legPill);
			}

			const info = document.createElement('span');
			const who = s.artist || (s.mode === 'online' ? `ID ${s.songId}` : '本地音频');
			info.textContent = `${who} · ${s.alignedLines}/${s.totalLines} 行`;
			sub.appendChild(info);

			meta.append(nameEl, sub);

			const delBtn = document.createElement('button');
			delBtn.type = 'button';
			delBtn.className = 'hfa-btn';
			delBtn.textContent = '删除';
			delBtn.addEventListener('click', () => {
				if (deleteCachedSong(s.songKey)) {
					onStatus?.(`已删除缓存：${s.songName}`);
					refresh();
				}
			});

			row.append(meta, delBtn);
			listEl.appendChild(row);
		}
	};

	const refresh = () => {
		render();
		onStatsChanged?.();
	};

	// Cache limit selector row
	const limitRow = document.createElement('div');
	limitRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;';
	const limitLabel = document.createElement('span');
	limitLabel.className = 'hfa-card-desc';
	limitLabel.textContent = '缓存上限（超出自动淘汰最久未播放）';
	const limitSelect = document.createElement('select');
	limitSelect.className = 'hfa-input';
	limitSelect.style.cssText = 'min-width:120px;flex-shrink:0;';
	const currentLimit = getTimingCacheLimit();
	const options = TIMING_CACHE_LIMIT_OPTIONS.includes(currentLimit)
		? TIMING_CACHE_LIMIT_OPTIONS
		: [...TIMING_CACHE_LIMIT_OPTIONS, currentLimit].sort((a, b) => a - b);
	for (const val of options) {
		const opt = document.createElement('option');
		opt.value = String(val);
		opt.textContent = val === 500 ? '500 首（默认）' : `${val} 首`;
		limitSelect.appendChild(opt);
	}
	limitSelect.value = String(currentLimit);
	limitSelect.addEventListener('change', () => {
		const next = Number(limitSelect.value) || 500;
		writeSetting('cache-limit', next);
		const trimmed = trimTimingCacheToLimit(next);
		emitLyricAlignerEvent(LA_EVENTS.CONFIG_CHANGED, {
			key: 'timingCacheLimit',
			value: next,
			shouldReloadLyrics: false,
			config: getPublicConfig(),
		});
		refresh();
		onStatus?.(trimmed > 0
			? `缓存上限已调整为 ${next} 首，已清理 ${trimmed} 首较旧缓存`
			: `缓存上限已调整为 ${next} 首`);
	});
	limitRow.append(limitLabel, limitSelect);

	refreshBtn.addEventListener('click', () => refresh());
	card.append(head, tabBar, searchInput, listEl, limitRow, memRow, actionRow);
	render();

	return { card, refresh };
};

module.exports = {
	createCacheManagerCard,
};

		},
		"./ui/settings-styles.js": (require, module, exports) => {
'use strict';

const SETTINGS_PANEL_CSS = `
.hfa-cfg {
	--hfa-card: rgba(127, 134, 148, 0.14);
	--hfa-card-hover: rgba(127, 134, 148, 0.20);
	--hfa-border: rgba(127, 134, 148, 0.16);
	--hfa-muted: rgba(127, 134, 148, 0.92);
	--hfa-accent: #ff3b30;
	--hfa-accent-hover: #e62e23;
	display: flex;
	flex-direction: column;
	gap: 16px;
	padding: 14px 12px 18px;
	font-size: 13px;
	line-height: 1.45;
	color: inherit;
}
.hfa-header {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
}
.hfa-title-wrap {
	display: flex;
	align-items: center;
	gap: 8px;
	flex-wrap: wrap;
}
.hfa-title {
	font-size: 20px;
	font-weight: 800;
	letter-spacing: -0.02em;
}
.hfa-badge {
	font-size: 11px;
	font-weight: 700;
	padding: 2px 8px;
	border-radius: 999px;
	background: var(--hfa-card);
	border: 1px solid var(--hfa-border);
	color: var(--hfa-muted);
}
.hfa-badge.ok {
	background: rgba(22, 163, 74, 0.16);
	border-color: transparent;
	color: #16a34a;
}
.hfa-badge.warn {
	background: rgba(217, 119, 6, 0.16);
	border-color: transparent;
	color: #d97706;
}
.hfa-badge.off {
	background: rgba(255, 59, 48, 0.15);
	border-color: transparent;
	color: var(--hfa-accent);
}
.hfa-prio-left {
	display: flex;
	align-items: center;
	gap: 6px;
	flex-wrap: wrap;
	min-width: 0;
}
.hfa-cols {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 16px;
}
@media (max-width: 680px) {
	.hfa-cols { grid-template-columns: 1fr; }
}
.hfa-group {
	display: flex;
	flex-direction: column;
	gap: 8px;
}
.hfa-group-title {
	font-size: 12px;
	font-weight: 700;
	color: var(--hfa-muted);
	padding-left: 2px;
}
.hfa-card {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 14px;
	padding: 13px 15px;
	border-radius: 12px;
	background: var(--hfa-card);
	border: 1px solid var(--hfa-border);
}
.hfa-card.col {
	flex-direction: column;
	align-items: stretch;
	gap: 10px;
}
.hfa-card-body {
	display: flex;
	flex-direction: column;
	gap: 3px;
	min-width: 0;
}
.hfa-card-title {
	font-size: 14px;
	font-weight: 600;
}
.hfa-card-desc {
	font-size: 12px;
	color: var(--hfa-muted);
}
.hfa-switch {
	position: relative;
	display: inline-block;
	width: 44px;
	height: 24px;
	flex-shrink: 0;
	cursor: pointer;
}
.hfa-switch input {
	position: absolute;
	opacity: 0;
	width: 0;
	height: 0;
}
.hfa-slider {
	position: absolute;
	inset: 0;
	border-radius: 999px;
	border: 2px solid rgba(108, 117, 131, 0.72);
	background: transparent;
	transition: background 0.18s ease, border-color 0.18s ease;
}
.hfa-slider::before {
	content: '';
	position: absolute;
	width: 14px;
	height: 14px;
	left: 3px;
	top: 3px;
	border-radius: 50%;
	background: rgba(108, 117, 131, 0.85);
	transition: transform 0.18s ease, background 0.18s ease, width 0.18s ease, height 0.18s ease, top 0.18s ease, left 0.18s ease;
}
.hfa-switch input:checked + .hfa-slider {
	background: var(--hfa-accent);
	border-color: var(--hfa-accent);
}
.hfa-switch input:checked + .hfa-slider::before {
	width: 18px;
	height: 18px;
	left: 1px;
	top: 1px;
	background: #ffffff;
	transform: translateX(20px);
}
.hfa-actions {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	align-items: center;
}
.hfa-btn {
	border: 1px solid var(--hfa-border);
	background: var(--hfa-card);
	color: inherit;
	padding: 6px 12px;
	border-radius: 9px;
	font-size: 12px;
	font-weight: 600;
	cursor: pointer;
	transition: background 0.15s ease;
}
.hfa-btn:hover { background: var(--hfa-card-hover); }
.hfa-btn.primary {
	background: var(--hfa-accent);
	border-color: transparent;
	color: #ffffff;
}
.hfa-btn.primary:hover { background: var(--hfa-accent-hover); }
.hfa-details {
	border-radius: 12px;
	background: var(--hfa-card);
	border: 1px solid var(--hfa-border);
	padding: 10px 14px;
}
.hfa-details summary {
	cursor: pointer;
	font-weight: 600;
	font-size: 13px;
	color: var(--hfa-muted);
	user-select: none;
}
.hfa-details-body {
	display: flex;
	flex-direction: column;
	gap: 10px;
	margin-top: 12px;
}
.hfa-field {
	display: flex;
	flex-direction: column;
	gap: 4px;
	font-size: 12px;
	color: var(--hfa-muted);
}
.hfa-input {
	padding: 7px 10px;
	border-radius: 8px;
	border: 1px solid var(--hfa-border);
	background: rgba(127, 134, 148, 0.08);
	color: inherit;
	font-size: 12.5px;
}
.hfa-tabs {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
}
.hfa-tab {
	border: 1px solid var(--hfa-border);
	background: transparent;
	color: inherit;
	padding: 4px 10px;
	border-radius: 999px;
	font-size: 11.5px;
	font-weight: 600;
	cursor: pointer;
}
.hfa-tab:hover { background: var(--hfa-card-hover); }
.hfa-tab.active {
	background: var(--hfa-accent);
	border-color: transparent;
	color: #ffffff;
}
.hfa-cache-list {
	max-height: 240px;
	overflow-y: auto;
	display: flex;
	flex-direction: column;
	gap: 6px;
}
.hfa-cache-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding: 7px 10px;
	border-radius: 8px;
	background: rgba(127, 134, 148, 0.10);
	border: 1px solid var(--hfa-border);
}
.hfa-cache-meta {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
	flex: 1;
}
.hfa-cache-name {
	font-size: 12.5px;
	font-weight: 600;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.hfa-cache-sub {
	display: flex;
	align-items: center;
	gap: 6px;
	flex-wrap: wrap;
	font-size: 11px;
	color: var(--hfa-muted);
}
.hfa-pill {
	font-size: 10px;
	font-weight: 700;
	padding: 1px 6px;
	border-radius: 999px;
	background: rgba(59, 130, 246, 0.16);
	color: #3b82f6;
}
.hfa-pill.local {
	background: rgba(22, 163, 74, 0.16);
	color: #16a34a;
}
.hfa-pill.legacy {
	background: rgba(217, 119, 6, 0.16);
	color: #d97706;
}
`;

const makeToggleCard = (title, desc, checked, onChange) => {
	const card = document.createElement('div');
	card.className = 'hfa-card';
	const body = document.createElement('div');
	body.className = 'hfa-card-body';
	const t = document.createElement('div');
	t.className = 'hfa-card-title';
	t.textContent = title;
	const d = document.createElement('div');
	d.className = 'hfa-card-desc';
	d.textContent = desc;
	body.append(t, d);

	const sw = document.createElement('label');
	sw.className = 'hfa-switch';
	const input = document.createElement('input');
	input.type = 'checkbox';
	input.checked = Boolean(checked);
	input.addEventListener('change', () => onChange(input.checked));
	const slider = document.createElement('span');
	slider.className = 'hfa-slider';
	sw.append(input, slider);

	card.append(body, sw);
	return card;
};

module.exports = {
	SETTINGS_PANEL_CSS,
	makeToggleCard,
};

		},
		"./ui/settings.js": (require, module, exports) => {
'use strict';

const {
	PLUGIN_VERSION,
	TIMING_CACHE_VERSION,
	DEFAULT_ONNX_PRON_URL,
	LA_EVENTS,
	BEST_MATCH_SOURCES,
	BEST_MATCH_LABELS,
	PRIORITY_LABELS,
	runtimeState,
	songYrcCache,
	readSetting,
	writeSetting,
	isEnabled,
	showStatus,
	interceptApiEnabled,
	amllEnabled,
	crossPlatformEnabled,
	autoBestLyricsEnabled,
	localOnnxEnabled,
	cacheAlignEnabled,
	getOnnxModelVariant,
	getDefaultOnnxModelUrl,
	getOnnxPronUrl,
	getPublicConfig,
	emitLyricAlignerEvent,
	getBestMatchPriority,
	setBestMatchPriority,
	openExternalUrl,
} = require('../config');
const {
	getCacheStats,
} = require('../cache');
const { amllTtmlCache } = require('../sources/amll');
const { externalPlatformCache } = require('../sources/external-common');
const { checkAllLyricSourcesAvailability } = require('../sources/best-match');
const { skippedWordLyricSongs } = require('../aligner');
const { showWelcomeModal } = require('./welcome');
const { SETTINGS_PANEL_CSS, makeToggleCard } = require('./settings-styles');
const { createCacheManagerCard } = require('./cache-manager');
const {
	subscribeLocalOnnxStatus,
	refreshLocalOnnxCacheStatus,
	importLocalOnnxAsset,
	initLocalOnnxEngine,
	clearLocalOnnxCache,
} = require('../neri/browser-loader');

const registerSettingsPanel = () => {
	if (typeof plugin !== 'undefined' && typeof plugin?.onConfig === 'function') {
		plugin.onConfig(() => {
			const wrap = document.createElement('div');
			wrap.className = 'hfa-cfg';

			const style = document.createElement('style');
			style.textContent = SETTINGS_PANEL_CSS;
			wrap.appendChild(style);

			// Header
			const header = document.createElement('div');
			header.className = 'hfa-header';
			const titleWrap = document.createElement('div');
			titleWrap.className = 'hfa-title-wrap';
			const titleEl = document.createElement('div');
			titleEl.className = 'hfa-title';
			titleEl.textContent = 'LyricAligner';
			const verBadge = document.createElement('span');
			verBadge.className = 'hfa-badge';
			verBadge.textContent = 'v' + PLUGIN_VERSION;
			titleWrap.append(titleEl, verBadge);

			const headerActions = document.createElement('div');
			headerActions.className = 'hfa-actions';
			const guideBtn = document.createElement('button');
			guideBtn.type = 'button';
			guideBtn.className = 'hfa-btn';
			guideBtn.textContent = '使用说明';
			guideBtn.addEventListener('click', () => showWelcomeModal(true));
			const repoBtn = document.createElement('button');
			repoBtn.type = 'button';
			repoBtn.className = 'hfa-btn';
			repoBtn.textContent = '项目主页';
			repoBtn.addEventListener('click', () => openExternalUrl('https://github.com/SUlTlUS/LyricAligner'));
			const issueBtn = document.createElement('button');
			issueBtn.type = 'button';
			issueBtn.className = 'hfa-btn';
			issueBtn.textContent = '问题反馈';
			issueBtn.addEventListener('click', () => openExternalUrl('https://github.com/SUlTlUS/LyricAligner/issues'));
			headerActions.append(guideBtn, repoBtn, issueBtn);
			header.append(titleWrap, headerActions);
			wrap.appendChild(header);

			// Two-column card grid
			const cols = document.createElement('div');
			cols.className = 'hfa-cols';

			// Left column: Plugin settings
			const pluginGroup = document.createElement('div');
			pluginGroup.className = 'hfa-group';
			const pluginTitle = document.createElement('div');
			pluginTitle.className = 'hfa-group-title';
			pluginTitle.textContent = '歌词设置';
			pluginGroup.appendChild(pluginTitle);

			pluginGroup.appendChild(makeToggleCard(
				'启用逐字歌词',
				'总开关。关闭后将暂停逐字歌词匹配与自动生成。',
				isEnabled(),
				(checked) => {
					writeSetting('enabled', checked);
					runtimeState.stopStream();
					if (!checked) {
						runtimeState.activeInterceptSongId = '';
						runtimeState.activeInterceptAbort?.abort();
						runtimeState.activeInterceptAbort = null;
					}
					emitLyricAlignerEvent(LA_EVENTS.CONFIG_CHANGED, {
						key: 'enabled',
						value: Boolean(checked),
						shouldReloadLyrics: true,
						config: getPublicConfig(),
					});
					document.dispatchEvent(new Event('rnp-lyric-format-changed'));
					probeSourcesAvailability();
				}
			));
			pluginGroup.appendChild(makeToggleCard(
				'兼容第三方歌词插件',
				'开启后，其他支持逐字歌词的插件也能使用本插件生成的歌词（切歌后生效）。',
				interceptApiEnabled(),
				(checked) => {
					writeSetting('intercept-api', checked);
					if (!checked) {
						runtimeState.activeInterceptSongId = '';
						runtimeState.activeInterceptAbort?.abort();
						runtimeState.activeInterceptAbort = null;
					}
					emitLyricAlignerEvent(LA_EVENTS.CONFIG_CHANGED, {
						key: 'interceptApi',
						value: Boolean(checked),
						shouldReloadLyrics: true,
						config: getPublicConfig(),
					});
					document.dispatchEvent(new Event('rnp-lyric-format-changed'));
				}
			));

			pluginGroup.appendChild(makeToggleCard(
				'启用 AMLL 歌词库',
				'默认开启。仅向 AMLL 镜像发送数字歌曲 ID 以匹配逐字 TTML 歌词（不含账号凭据、音频或本地路径）。',
				amllEnabled(),
				(checked) => {
					writeSetting('amll-enabled', checked);
					skippedWordLyricSongs.clear();
					emitLyricAlignerEvent(LA_EVENTS.CONFIG_CHANGED, {
						key: 'amllEnabled',
						value: Boolean(checked),
						shouldReloadLyrics: true,
						config: getPublicConfig(),
					});
					document.dispatchEvent(new Event('rnp-lyric-format-changed'));
					probeSourcesAvailability();
				}
			));

			pluginGroup.appendChild(makeToggleCard(
				'启用跨平台歌词检索（QQ / 酷狗）',
				'默认开启。QQ 音乐发送歌名 + 第一艺人；酷狗音乐发送歌名 + 第一艺人 + 时长（ms），用于匹配并本地解密逐字歌词。',
				crossPlatformEnabled(),
				(checked) => {
					writeSetting('cross-platform-enabled', checked);
					skippedWordLyricSongs.clear();
					emitLyricAlignerEvent(LA_EVENTS.CONFIG_CHANGED, {
						key: 'crossPlatformEnabled',
						value: Boolean(checked),
						shouldReloadLyrics: true,
						config: getPublicConfig(),
					});
					document.dispatchEvent(new Event('rnp-lyric-format-changed'));
					probeSourcesAvailability();
				}
			));

			pluginGroup.appendChild(makeToggleCard(
				'自动使用最佳歌词',
				'自动检索网易云、AMLLDB、QQ 和酷狗歌词，若存在完美匹配的逐字歌词则自动优先采用。',
				autoBestLyricsEnabled(),
				(checked) => {
					writeSetting('auto-best-lyrics', checked);
					skippedWordLyricSongs.clear();
					runtimeState.activeInterceptSongId = '';
					runtimeState.activeInterceptAbort?.abort();
					runtimeState.activeInterceptAbort = null;
					emitLyricAlignerEvent(LA_EVENTS.CONFIG_CHANGED, {
						key: 'autoBestLyrics',
						value: Boolean(checked),
						shouldReloadLyrics: true,
						config: getPublicConfig(),
					});
					document.dispatchEvent(new Event('rnp-lyric-format-changed'));
				}
			));

			const bestMatchCard = document.createElement('div');
			bestMatchCard.className = 'hfa-card';
			const bestMatchBody = document.createElement('div');
			bestMatchBody.className = 'hfa-card-body';
			const bestMatchTitle = document.createElement('div');
			bestMatchTitle.className = 'hfa-card-title';
			bestMatchTitle.textContent = '歌词匹配优先级';
			const bestMatchDesc = document.createElement('div');
			bestMatchDesc.className = 'hfa-card-desc';
			bestMatchDesc.textContent = '在多个歌词源都存在高置信度匹配时，优先选择该歌词源的结果。';
			bestMatchBody.append(bestMatchTitle, bestMatchDesc);
			const bestMatchSelect = document.createElement('select');
			bestMatchSelect.className = 'hfa-input';
			bestMatchSelect.style.cssText = 'min-width:138px;flex-shrink:0;';
			for (const key of BEST_MATCH_SOURCES) {
				const opt = document.createElement('option');
				opt.value = key;
				opt.textContent = BEST_MATCH_LABELS[key] || key;
				bestMatchSelect.appendChild(opt);
			}
			bestMatchSelect.value = getBestMatchPriority();
			bestMatchSelect.addEventListener('change', () => {
				setBestMatchPriority(bestMatchSelect.value);
			});
			bestMatchCard.append(bestMatchBody, bestMatchSelect);
			pluginGroup.appendChild(bestMatchCard);

			// Lyric source availability card (replaces legacy manual priority list)
			const prioCard = document.createElement('div');
			prioCard.className = 'hfa-card col';
			const prioHead = document.createElement('div');
			prioHead.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;flex-wrap:wrap;';
			const prioTitle = document.createElement('div');
			prioTitle.className = 'hfa-card-title';
			prioTitle.textContent = '歌词来源状态';
			const prioProbeBtn = document.createElement('button');
			prioProbeBtn.type = 'button';
			prioProbeBtn.className = 'hfa-btn';
			prioProbeBtn.style.cssText = 'padding:3px 9px;font-size:11.5px;';
			prioProbeBtn.textContent = '重新检测';
			prioHead.append(prioTitle, prioProbeBtn);
			const prioDesc = document.createElement('div');
			prioDesc.className = 'hfa-card-desc';
			prioDesc.textContent = '查看各歌词来源当前的网络连接与就绪状态。';
			const prioList = document.createElement('div');
			prioList.style.cssText = 'display:flex;flex-direction:column;gap:6px;width:100%;margin-top:4px;';
			let sourceAvailability = {};
			let sourceProbeInFlight = false;
			const availabilityDisplayOrder = ['official', 'amll', 'qq', 'kugou', 'aligner'];
			const renderPriorityList = () => {
				prioList.innerHTML = '';
				availabilityDisplayOrder.forEach((key) => {
					const row = document.createElement('div');
					row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border-radius:8px;background:rgba(127,134,148,0.12);border:1px solid var(--hfa-border);';
					const label = document.createElement('span');
					label.style.cssText = 'font-size:12.5px;font-weight:600;';
					label.textContent = PRIORITY_LABELS[key] || key;
					const info = sourceAvailability[key];
					const badge = document.createElement('span');
					if (!info || info.status === 'checking') {
						badge.className = 'hfa-badge';
						badge.textContent = info?.label || '检测中…';
					} else if (info.status === 'ok') {
						badge.className = 'hfa-badge ok';
						badge.textContent = info.label;
					} else if (info.status === 'warn') {
						badge.className = 'hfa-badge warn';
						badge.textContent = info.label;
					} else if (info.status === 'disabled') {
						badge.className = 'hfa-badge';
						badge.textContent = info.label;
					} else {
						badge.className = 'hfa-badge off';
						badge.textContent = info.label || '不可用';
					}
					if (info?.detail) badge.title = info.detail;
					row.append(label, badge);
					prioList.appendChild(row);
				});
			};
			const probeSourcesAvailability = () => {
				if (sourceProbeInFlight) return;
				sourceProbeInFlight = true;
				prioProbeBtn.disabled = true;
				prioProbeBtn.textContent = '检测中…';
				const pending = {};
				for (const key of availabilityDisplayOrder) {
					pending[key] = { source: key, status: 'checking', label: '检测中…' };
				}
				sourceAvailability = pending;
				renderPriorityList();
				checkAllLyricSourcesAvailability()
					.then((results) => {
						sourceAvailability = results || {};
					})
					.catch(() => {})
					.finally(() => {
						sourceProbeInFlight = false;
						prioProbeBtn.disabled = false;
						prioProbeBtn.textContent = '重新检测';
						renderPriorityList();
					});
			};
			prioProbeBtn.addEventListener('click', () => probeSourcesAvailability());
			renderPriorityList();
			prioCard.append(prioHead, prioDesc, prioList);
			pluginGroup.appendChild(prioCard);

			// Right column: On-device model settings
			const serverGroup = document.createElement('div');
			serverGroup.className = 'hfa-group';
			const onnxTitle = document.createElement('div');
			onnxTitle.className = 'hfa-group-title';
			onnxTitle.textContent = '端侧歌词生成';
			serverGroup.appendChild(onnxTitle);

			serverGroup.appendChild(makeToggleCard(
				'开启端侧生成',
				'没有现成逐字歌词时，直接在本地根据歌声实时生成逐字歌词，无需联网或安装额外软件。',
				localOnnxEnabled(),
				(checked) => {
					writeSetting('local-onnx-enabled', checked);
					emitLyricAlignerEvent(LA_EVENTS.CONFIG_CHANGED, {
						key: 'localOnnxEnabled',
						value: Boolean(checked),
						shouldReloadLyrics: true,
						config: getPublicConfig(),
					});
					if (checked) {
						initLocalOnnxEngine({ allowDownload: false }).catch(() => {});
					}
				}
			));

			serverGroup.appendChild(makeToggleCard(
				'开启缓存对齐',
				'播放歌曲时直接读取网易云预缓存音频，下载完成即一次性生成整首逐字歌词；关闭后改为边播边实时生成。',
				cacheAlignEnabled(),
				(checked) => {
					writeSetting('cache-align-enabled', checked);
					emitLyricAlignerEvent(LA_EVENTS.CONFIG_CHANGED, {
						key: 'cacheAlignEnabled',
						value: Boolean(checked),
						shouldReloadLyrics: true,
						config: getPublicConfig(),
					});
					document.dispatchEvent(new Event('rnp-lyric-format-changed'));
				}
			));

			const onnxCard = document.createElement('div');
			onnxCard.className = 'hfa-card col';
			const onnxHead = document.createElement('div');
			onnxHead.style.display = 'flex';
			onnxHead.style.alignItems = 'center';
			onnxHead.style.justifyContent = 'space-between';
			onnxHead.style.gap = '8px';
			const onnxCardTitle = document.createElement('div');
			onnxCardTitle.className = 'hfa-card-title';
			onnxCardTitle.textContent = '模型与发音词典';
			const onnxBadge = document.createElement('span');
			onnxBadge.className = 'hfa-badge';
			onnxBadge.textContent = '未加载';
			onnxHead.append(onnxCardTitle, onnxBadge);
			const onnxStatusDesc = document.createElement('div');
			onnxStatusDesc.className = 'hfa-card-desc';
			onnxStatusDesc.textContent = '已内置 ORT 运行时。点击「下载 / 加载」后才下载模型（2.3 MB / 7.5 MB）与发音词典（4.0 MB），并自动校验 SHA-256。';

			const runtimeDesc = document.createElement('div');
			runtimeDesc.className = 'hfa-card-desc';
			runtimeDesc.style.cssText = 'overflow-wrap:anywhere;user-select:text;';
			runtimeDesc.setAttribute('role', 'status');

			const analysisRow = document.createElement('div');
			analysisRow.style.cssText = 'width:100%;min-width:0;';
			analysisRow.hidden = true;
			const analysisText = document.createElement('div');
			analysisText.className = 'hfa-card-desc';
			analysisText.style.overflowWrap = 'anywhere';
			const analysisBar = document.createElement('progress');
			analysisBar.setAttribute('aria-label', '整首音频分析进度');
			analysisBar.style.cssText = 'display:block;width:100%;height:7px;margin-top:6px;accent-color:var(--hfa-accent,#3b82f6)';
			analysisRow.append(analysisText, analysisBar);
			const renderAnalysis = progress => {
				analysisRow.hidden = !progress;
				if (!progress) return;
				const { stage, completed, total, title, elapsedMs } = progress;
				let text;
				analysisBar.style.display = stage === 'error' ? 'none' : 'block';
				analysisBar.removeAttribute('value');
				if (stage === 'inference') {
					analysisBar.max = total;
					analysisBar.value = completed;
					text = `音频分析 ${Math.floor(completed * 100 / total)}% · ${completed}/${total} 段`;
				} else if (stage === 'done') {
					analysisBar.max = 1;
					analysisBar.value = 1;
					text = `分析完成 · 已对齐 ${completed}/${total} 行`;
				} else if (stage === 'error') {
					text = '分析失败 · ' + progress.message;
				} else {
					text = { decode: '正在解码音频', prepare: '正在处理声道与音量', align: '正在对齐歌词' }[stage];
				}
				analysisText.textContent = [title, text, (elapsedMs / 1000).toFixed(1) + ' 秒'].filter(Boolean).join(' · ');
			};

			const variantRow = document.createElement('div');
			variantRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;flex-wrap:wrap;';
			const variantLabel = document.createElement('span');
			variantLabel.className = 'hfa-card-desc';
			variantLabel.textContent = '模型版本';
			const variantSelect = document.createElement('select');
			variantSelect.className = 'hfa-input';
			variantSelect.style.cssText = 'flex:1;min-width:190px;';
			for (const [val, text] of [
				['int8', '轻量版（INT8 · 2.3 MB，推荐，速度快）'],
				['fp32', '标准版（FP32 · 7.5 MB，精度略高）'],
			]) {
				const opt = document.createElement('option');
				opt.value = val;
				opt.textContent = text;
				variantSelect.appendChild(opt);
			}
			variantSelect.value = getOnnxModelVariant();
			variantRow.append(variantLabel, variantSelect);

			const onnxActions = document.createElement('div');
			onnxActions.className = 'hfa-actions';
			const modelFileInput = document.createElement('input');
			modelFileInput.type = 'file';
			modelFileInput.accept = '.onnx';
			modelFileInput.style.display = 'none';
			modelFileInput.addEventListener('change', async () => {
				const f = modelFileInput.files?.[0];
				if (!f) return;
				try {
					await importLocalOnnxAsset('model', await f.arrayBuffer());
					showStatus('已导入模型：' + f.name);
				} catch (err) {
					showStatus('导入模型失败：' + (err?.message || err));
				} finally {
					modelFileInput.value = '';
				}
			});
			const pronFileInput = document.createElement('input');
			pronFileInput.type = 'file';
			pronFileInput.accept = '.bin';
			pronFileInput.style.display = 'none';
			pronFileInput.addEventListener('change', async () => {
				const f = pronFileInput.files?.[0];
				if (!f) return;
				try {
					await importLocalOnnxAsset('pron', await f.arrayBuffer());
					showStatus('已导入发音词典：' + f.name);
				} catch (err) {
					showStatus('导入发音词典失败：' + (err?.message || err));
				} finally {
					pronFileInput.value = '';
				}
			});

			const importModelBtn = document.createElement('button');
			importModelBtn.type = 'button';
			importModelBtn.className = 'hfa-btn';
			importModelBtn.textContent = '导入模型';
			importModelBtn.addEventListener('click', () => modelFileInput.click());

			const importPronBtn = document.createElement('button');
			importPronBtn.type = 'button';
			importPronBtn.className = 'hfa-btn';
			importPronBtn.textContent = '导入发音词典';
			importPronBtn.addEventListener('click', () => pronFileInput.click());

			const initOnnxBtn = document.createElement('button');
			initOnnxBtn.type = 'button';
			initOnnxBtn.className = 'hfa-btn primary';
			initOnnxBtn.textContent = '下载 / 加载';
			initOnnxBtn.addEventListener('click', () => {
				initLocalOnnxEngine({ forceDownload: false }).catch(() => {});
			});

			const clearOnnxBtn = document.createElement('button');
			clearOnnxBtn.type = 'button';
			clearOnnxBtn.className = 'hfa-btn';
			clearOnnxBtn.textContent = '清空模型';
			clearOnnxBtn.addEventListener('click', () => {
				clearLocalOnnxCache().then(() => showStatus('已清空本地模型缓存'));
			});

			const weightSourceRow = document.createElement('div');
			weightSourceRow.className = 'hfa-card-desc';
			weightSourceRow.style.cssText = 'display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-top:2px;';
			const weightLabel = document.createElement('span');
			weightLabel.textContent = '权重来源：';
			const makeLinkBtn = (text, url) => {
				const b = document.createElement('button');
				b.type = 'button';
				b.textContent = text;
				b.style.cssText = 'border:none;background:none;padding:0;color:var(--hfa-accent,#3b82f6);font-size:inherit;cursor:pointer;text-decoration:underline;';
				b.addEventListener('click', () => openExternalUrl(url));
				return b;
			};
			const sep = document.createElement('span');
			sep.textContent = '·';
			const sep2 = document.createElement('span');
			sep2.textContent = '·';
			weightSourceRow.append(
				weightLabel,
				makeLinkBtn('原版 PTE (cwuom/neri-lyric-alignment · CC BY-NC-SA 4.0)', 'https://github.com/cwuom/neri-lyric-alignment'),
				sep,
				makeLinkBtn('转换后 ONNX', 'https://github.com/SUlTlUS/LyricAligner/tree/main/models'),
				sep2,
				makeLinkBtn('转换工具 (pte-to-onnx)', 'https://github.com/SUlTlUS/pte-to-onnx'),
			);

			onnxActions.append(importModelBtn, importPronBtn, initOnnxBtn, clearOnnxBtn, modelFileInput, pronFileInput);
			onnxCard.append(onnxHead, onnxStatusDesc, runtimeDesc, analysisRow, variantRow, onnxActions, weightSourceRow);
			serverGroup.appendChild(onnxCard);

			subscribeLocalOnnxStatus((st) => {
				const mode = st.backend === 'worker' ? 'Web Worker · 后台推理'
					: st.state === 'error' ? '模型推理已停用' : st.state === 'loading' ? '正在启动' : '尚未启动';
				const warmup = st.backend === 'worker' && Number.isFinite(st.warmupMs) ? ` · 预热完成（${st.warmupMs} ms）` : '';
				renderAnalysis(st.analysis);
				runtimeDesc.textContent = '运行模式：' + mode + warmup + (st.workerError ? '。Worker 异常：' + st.workerError : '');
				initOnnxBtn.disabled = clearOnnxBtn.disabled = st.state === 'loading';
				initOnnxBtn.textContent = st.workerError ? '重试 Worker' : '下载 / 加载';
				if (st.state === 'ready') {
					onnxBadge.className = 'hfa-badge ok';
					onnxBadge.textContent = 'Worker 已就绪';
				} else if (st.state === 'loading') {
					onnxBadge.className = 'hfa-badge warn';
					onnxBadge.textContent = '加载中…';
				} else if (st.state === 'error') {
					onnxBadge.className = 'hfa-badge off';
					onnxBadge.textContent = '启动失败';
				} else {
					onnxBadge.className = 'hfa-badge';
					onnxBadge.textContent = (st.hasModel && st.hasPron) ? '已导入' : '未加载';
				}
				onnxStatusDesc.textContent = st.message || '已内置 ORT 运行时。点击「下载 / 加载」后才下载模型（2.3 MB / 7.5 MB）与发音词典（4.0 MB），并自动校验 SHA-256。';
			});
			refreshLocalOnnxCacheStatus().catch(() => {});

			// Collapsible custom download URL settings
			const details = document.createElement('details');
			details.className = 'hfa-details';
			const summary = document.createElement('summary');
			summary.textContent = '高级设置（自定义下载地址与缓存目录）';
			const advBody = document.createElement('div');
			advBody.className = 'hfa-details-body';

			const onnxModelUrlLabel = document.createElement('label');
			onnxModelUrlLabel.className = 'hfa-field';
			onnxModelUrlLabel.textContent = '模型文件下载地址（可选）';
			const onnxModelUrlInput = document.createElement('input');
			onnxModelUrlInput.type = 'text';
			onnxModelUrlInput.className = 'hfa-input';
			onnxModelUrlInput.value = readSetting('onnx-model-url', '');
			onnxModelUrlInput.placeholder = getDefaultOnnxModelUrl(getOnnxModelVariant());
			onnxModelUrlInput.addEventListener('change', () => {
				writeSetting('onnx-model-url', onnxModelUrlInput.value.trim());
			});
			onnxModelUrlLabel.appendChild(onnxModelUrlInput);

			variantSelect.addEventListener('change', () => {
				const nextVariant = variantSelect.value === 'fp32' ? 'fp32' : 'int8';
				writeSetting('onnx-model-variant', nextVariant);
				onnxModelUrlInput.placeholder = getDefaultOnnxModelUrl(nextVariant);
				emitLyricAlignerEvent(LA_EVENTS.CONFIG_CHANGED, {
					key: 'localOnnxVariant',
					value: nextVariant,
					shouldReloadLyrics: false,
					config: getPublicConfig(),
				});
				refreshLocalOnnxCacheStatus().catch(() => {});
				if (localOnnxEnabled()) {
					initLocalOnnxEngine({ forceDownload: false, allowDownload: false }).catch(() => {});
				}
			});

			const onnxPronUrlLabel = document.createElement('label');
			onnxPronUrlLabel.className = 'hfa-field';
			onnxPronUrlLabel.textContent = '发音词典下载地址（默认官方源）';
			const onnxPronUrlInput = document.createElement('input');
			onnxPronUrlInput.type = 'text';
			onnxPronUrlInput.className = 'hfa-input';
			onnxPronUrlInput.value = getOnnxPronUrl();
			onnxPronUrlInput.placeholder = DEFAULT_ONNX_PRON_URL;
			onnxPronUrlInput.addEventListener('change', () => {
				writeSetting('onnx-pron-url', onnxPronUrlInput.value.trim() || DEFAULT_ONNX_PRON_URL);
			});
			onnxPronUrlLabel.appendChild(onnxPronUrlInput);

			const ncmCacheDirLabel = document.createElement('label');
			ncmCacheDirLabel.className = 'hfa-field';
			ncmCacheDirLabel.textContent = '网易云音频缓存目录（可选，留空自动检测）';
			const ncmCacheDirInput = document.createElement('input');
			ncmCacheDirInput.type = 'text';
			ncmCacheDirInput.className = 'hfa-input';
			try {
				ncmCacheDirInput.value = localStorage.getItem('hfa_ncm_cache_dir') || '';
			} catch (_) {}
			ncmCacheDirInput.placeholder = '例如 D:\\CloudMusic\\Cache\\Cache';
			ncmCacheDirInput.addEventListener('change', () => {
				const val = ncmCacheDirInput.value.trim();
				try {
					if (val) localStorage.setItem('hfa_ncm_cache_dir', val);
					else localStorage.removeItem('hfa_ncm_cache_dir');
				} catch (_) {}
			});
			ncmCacheDirLabel.appendChild(ncmCacheDirInput);

			advBody.append(onnxModelUrlLabel, onnxPronUrlLabel, ncmCacheDirLabel);
			details.append(summary, advBody);
			serverGroup.appendChild(details);

			const stateCacheTitle = document.createElement('div');
			stateCacheTitle.className = 'hfa-group-title';
			stateCacheTitle.textContent = '状态与缓存';
			serverGroup.appendChild(stateCacheTitle);

			const statusCard = document.createElement('div');
			statusCard.className = 'hfa-card col';
			const statusBody = document.createElement('div');
			statusBody.className = 'hfa-card-body';
			const statusHeading = document.createElement('div');
			statusHeading.className = 'hfa-card-title';
			statusHeading.textContent = '当前状态';
			runtimeState.statusLabel = document.createElement('div');
			runtimeState.statusLabel.className = 'hfa-card-desc';
			runtimeState.statusLabel.textContent = runtimeState.status;
			const cacheStatsEl = document.createElement('div');
			cacheStatsEl.className = 'hfa-card-desc';
			const refreshCacheStats = () => {
				const s = getCacheStats();
				cacheStatsEl.textContent = s.legacy > 0
					? `已保存 ${s.current} 首歌曲 · ${s.legacy} 首旧版记录`
					: `已保存 ${s.current} 首歌曲`;
			};
			refreshCacheStats();
			statusBody.append(statusHeading, runtimeState.statusLabel, cacheStatsEl);
			statusCard.appendChild(statusBody);
			serverGroup.appendChild(statusCard);

			const { card: cacheCard } = createCacheManagerCard({
				onStatus: showStatus,
				onStatsChanged: refreshCacheStats,
				onClearAll: () => {
					window.rnpLyricAlignerBridge.clearCache();
					document.dispatchEvent(new Event('rnp-lyric-format-changed'));
				},
				getMemoryCacheCounts: () => ({
					amll: amllTtmlCache.size,
					external: externalPlatformCache.size,
					yrc: songYrcCache.size,
				}),
				onClearMemoryCache: () => {
					const total = amllTtmlCache.size + externalPlatformCache.size + songYrcCache.size;
					amllTtmlCache.clear();
					externalPlatformCache.clear();
					songYrcCache.clear();
					showStatus(total > 0 ? `已清理临时缓存 ${total} 条` : '临时缓存已为空');
				},
			});
			serverGroup.appendChild(cacheCard);

			cols.append(pluginGroup, serverGroup);
			wrap.appendChild(cols);

			probeSourcesAvailability();

			return wrap;
		});
	}
};

module.exports = {
	registerSettingsPanel,
};

		},
		"./ui/welcome.js": (require, module, exports) => {
'use strict';

const {
	PLUGIN_VERSION,
	readSetting,
	writeSetting,
	openExternalUrl,
} = require('../config');

const WELCOME_SEEN_KEY = 'welcome-seen';
const WELCOME_MODAL_ID = 'lyric-aligner-welcome-modal';

const showWelcomeModal = (force = false) => {
	if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
		return false;
	}
	if (!force && readSetting(WELCOME_SEEN_KEY, '') === '1') {
		return false;
	}
	if (typeof document.getElementById === 'function' && document.getElementById(WELCOME_MODAL_ID)) {
		return false;
	}

	const overlay = document.createElement('div');
	overlay.id = WELCOME_MODAL_ID;
	overlay.setAttribute('role', 'dialog');
	overlay.setAttribute('aria-modal', 'true');
	overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(10,12,18,0.62);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei UI",system-ui,sans-serif;';

	const card = document.createElement('div');
	card.style.cssText = 'width:min(480px,100%);border-radius:16px;padding:22px 24px 20px;background:#1e2029;color:#f3f4f6;border:1px solid rgba(255,255,255,0.12);box-shadow:0 20px 60px rgba(0,0,0,0.45);display:flex;flex-direction:column;gap:14px;line-height:1.55;box-sizing:border-box;';

	const head = document.createElement('div');
	head.style.cssText = 'display:flex;align-items:center;gap:12px;';
	const logo = document.createElement('div');
	logo.style.cssText = 'width:40px;height:40px;border-radius:11px;background:linear-gradient(145deg,#0E4370 0%,#166298 55%,#1E86BA 100%);border:1px solid rgba(195,240,255,0.35);box-shadow:0 6px 16px rgba(14,67,112,0.30);display:flex;align-items:center;justify-content:center;flex-shrink:0;box-sizing:border-box;';
	logo.innerHTML = '<svg viewBox="0 0 32 32" width="24" height="24" aria-hidden="true"><rect x="4.6" y="12.2" width="3.0" height="7.6" rx="1.5" fill="#FFFFFF" fill-opacity="0.96"/><rect x="9.6" y="8.0" width="3.0" height="16.0" rx="1.5" fill="#FFFFFF" fill-opacity="0.96"/><rect x="14.4" y="5.4" width="3.2" height="21.2" rx="1.6" fill="#B8F2FF"/><rect x="19.4" y="8.6" width="3.0" height="14.8" rx="1.5" fill="#FFFFFF" fill-opacity="0.96"/><rect x="24.4" y="12.6" width="3.0" height="6.8" rx="1.5" fill="#FFFFFF" fill-opacity="0.96"/></svg>';
	const titleBox = document.createElement('div');
	titleBox.style.cssText = 'display:flex;flex-direction:column;gap:2px;min-width:0;';
	const titleRow = document.createElement('div');
	titleRow.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;';
	const titleEl = document.createElement('div');
	titleEl.style.cssText = 'font-size:18px;font-weight:800;letter-spacing:-0.01em;';
	titleEl.textContent = '欢迎使用 LyricAligner';
	const verBadge = document.createElement('span');
	verBadge.style.cssText = 'font-size:11px;font-weight:700;padding:1px 8px;border-radius:999px;background:rgba(255,255,255,0.10);color:#d1d5db;';
	verBadge.textContent = 'v' + PLUGIN_VERSION;
	titleRow.append(titleEl, verBadge);
	const subEl = document.createElement('div');
	subEl.style.cssText = 'font-size:12.5px;color:#9ca3af;';
	subEl.textContent = '网易云逐字歌词助手 · 快速上手';
	titleBox.append(titleRow, subEl);
	head.append(logo, titleBox);

	const makeStep = (num, title, desc) => {
		const row = document.createElement('div');
		row.style.cssText = 'display:flex;gap:10px;padding:10px 12px;border-radius:11px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.07);';
		const numEl = document.createElement('div');
		numEl.style.cssText = 'width:22px;height:22px;border-radius:50%;background:rgba(255,59,48,0.20);color:#ff6b63;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0;margin-top:2px;';
		numEl.textContent = String(num);
		const body = document.createElement('div');
		body.style.cssText = 'display:flex;flex-direction:column;gap:2px;font-size:12.5px;';
		const tEl = document.createElement('div');
		tEl.style.cssText = 'font-weight:700;color:#f9fafb;';
		tEl.textContent = title;
		const dEl = document.createElement('div');
		dEl.style.cssText = 'color:#b5bcc8;';
		dEl.textContent = desc;
		body.append(tEl, dEl);
		row.append(numEl, body);
		return row;
	};

	const steps = document.createElement('div');
	steps.style.cssText = 'display:flex;flex-direction:column;gap:8px;';
	steps.append(
		makeStep(1, '自动匹配多个歌词源（默认开启，可随时关闭）', '播歌时会并发检索网易云、AMLL 歌词库（仅发数字歌曲 ID）、QQ 音乐（歌名 + 第一艺人）和酷狗音乐（歌名 + 第一艺人 + 时长 ms）；不含账号凭据或音频。如需关闭，可在设置页左栏切换。'),
		makeStep(2, '端侧模型生成（按需手动下载）', '已内置 ONNX Runtime Web 运行时，不会在启动时自动联网下载模型。需要时请在设置页点击「下载 / 加载」获取模型（INT8 约 2.3 MB / FP32 约 7.5 MB）与发音词典（约 4.0 MB），默认源强制校验 SHA-256。所有已生成的歌词（最多 500 首，含歌词文本与歌名/艺人）仅保存在本地 IndexedDB，可在设置页分类管理。'),
	);

	const weightHint = document.createElement('div');
	weightHint.style.cssText = 'font-size:11.5px;color:#9ca3af;line-height:1.5;';
	weightHint.textContent = '对齐模型权重来源于 cwuom/neri-lyric-alignment（CC BY-NC-SA 4.0），本插件不内置权重文件。';

	const linksRow = document.createElement('div');
	linksRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;';
	const makeBtn = (label, primary = false) => {
		const b = document.createElement('button');
		b.type = 'button';
		b.textContent = label;
		b.style.cssText = primary
			? 'border:none;border-radius:9px;padding:7px 16px;background:#ff3b30;color:#fff;font-size:13px;font-weight:700;cursor:pointer;'
			: 'border:1px solid rgba(255,255,255,0.14);border-radius:9px;padding:6px 12px;background:rgba(255,255,255,0.06);color:#e5e7eb;font-size:12px;font-weight:600;cursor:pointer;';
		return b;
	};
	const repoBtn = makeBtn('项目主页');
	repoBtn.addEventListener('click', () => openExternalUrl('https://github.com/SUlTlUS/LyricAligner'));
	const pteWeightsBtn = makeBtn('原版权重 (PTE)');
	pteWeightsBtn.addEventListener('click', () => openExternalUrl('https://github.com/cwuom/neri-lyric-alignment'));
	const onnxWeightsBtn = makeBtn('转换后权重 (ONNX)');
	onnxWeightsBtn.addEventListener('click', () => openExternalUrl('https://github.com/SUlTlUS/LyricAligner/tree/main/models'));
	const issueBtn = makeBtn('问题反馈');
	issueBtn.addEventListener('click', () => openExternalUrl('https://github.com/SUlTlUS/LyricAligner/issues'));
	linksRow.append(repoBtn, pteWeightsBtn, onnxWeightsBtn, issueBtn);

	const footer = document.createElement('div');
	footer.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;padding-top:4px;';
	const hint = document.createElement('span');
	hint.style.cssText = 'font-size:11.5px;color:#9ca3af;';
	hint.textContent = '之后可随时在插件设置顶部点击「使用说明」再次查看';
	const startBtn = makeBtn('开始使用', true);
	footer.append(hint, startBtn);

	const onKeyDown = (e) => {
		if (e?.key === 'Escape') dismiss();
	};
	const dismiss = () => {
		writeSetting(WELCOME_SEEN_KEY, '1');
		document.removeEventListener?.('keydown', onKeyDown);
		overlay.remove?.();
		if (overlay.parentNode?.removeChild) overlay.parentNode.removeChild(overlay);
	};
	startBtn.addEventListener('click', dismiss);
	overlay.addEventListener('click', (e) => {
		if (e?.target === overlay) dismiss();
	});
	document.addEventListener?.('keydown', onKeyDown);

	card.append(head, steps, weightHint, linksRow, footer);
	overlay.appendChild(card);
	document.body.appendChild(overlay);
	return true;
};

module.exports = {
	showWelcomeModal,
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

	__require("./main.js");
})();
