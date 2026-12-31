/* LyricAligner — standalone BetterNCM plugin.
 * Bridges local HubertFA forced-alignment server (127.0.0.1:19764) to
 * compatible lyric plugins via window.rnpLyricAlignerBridge.
 */
(() => {
	'use strict';

	const STORAGE_PREFIX = 'hubertfa-lyrics-';
	const DEFAULT_ENDPOINT = 'http://127.0.0.1:19764/line';
	const DEFAULT_KEY_PATH = '';
	const AUDIO_EXT_PATTERN = /\.(?:flac|mp3|wav|m4a|aac|ogg|opus|wma)$/i;
	const CJK_CHAR_PATTERN = /[\u3400-\u9fff]/g;
	const MAX_SONG_YRC_CACHE = 32;
	const SERVER_COOLDOWN_MS = 30000;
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
	const getEndpoint = () => readSetting('endpoint', DEFAULT_ENDPOINT).trim() || DEFAULT_ENDPOINT;
	const getKeyPath = () => readSetting('key-path', DEFAULT_KEY_PATH).trim() || DEFAULT_KEY_PATH;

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
	let cachedToken = '';
	let cachedTokenPath = '';
	let serverUnavailableUntil = 0;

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

	const buildAlignedLineSpans = (originalText, alignedChars) => {
		const raw = String(originalText ?? '');
		if (!Array.isArray(alignedChars) || alignedChars.length === 0) return null;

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
				if (spans.length === 0) {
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
					const lastSpan = spans[spans.length - 1];
					const lineDuration = Math.max(1, (lastSpan.time + lastSpan.duration) - firstStart);
					const encoded = spans
						.map((s) => `(${s.time},${s.duration},0)${formatWordText(s.word)}`)
						.join('');
					rows.push(`[${firstStart},${lineDuration}]${encoded}`);
					continue;
				}
			}

			const safeText = formatWordText(line.originalLyric);
			rows.push(`[${lineTime},${fallbackDuration}](${lineTime},${fallbackDuration},0)${safeText}`);
		}
		return rows.join('\n');
	};

	const readKey = async (keyPath) => {
		if (!keyPath) return '';
		if (typeof betterncm === 'undefined' || !betterncm?.fs) {
			console.debug('[LyricAligner] betterncm.fs unavailable, cannot read key:', keyPath);
			return '';
		}
		if (typeof betterncm.fs.readFileText === 'function') {
			try {
				const raw = await betterncm.fs.readFileText(keyPath);
				const token = String(raw ?? '').trim();
				if (token) return token;
			} catch (err) {
				console.debug('[LyricAligner] readFileText failed, falling back to readFile:', keyPath, err);
			}
		}
		if (typeof betterncm.fs.readFile === 'function') {
			try {
				const file = await betterncm.fs.readFile(keyPath);
				let raw = '';
				if (typeof file?.text === 'function') {
					raw = await file.text();
				} else if (typeof file?.arrayBuffer === 'function') {
					raw = new TextDecoder('utf-8').decode(await file.arrayBuffer());
				} else if (typeof file === 'string') {
					raw = file;
				}
				const token = String(raw ?? '').trim();
				if (token) return token;
			} catch (err) {
				console.debug('[LyricAligner] readFile failed:', keyPath, err);
			}
		}
		console.debug('[LyricAligner] Could not read key file:', keyPath);
		return '';
	};

	const PLUGIN_VERSION = '0.3.0';
	const API_VERSION = 1;
	const MIN_SERVER_VERSION = '0.3.0';
	const MIN_API_VERSION = 1;
	const MAX_API_VERSION = 1;
	const TIMING_CACHE_VERSION = 'v4';
	const timingPrefix = STORAGE_PREFIX + 'timing-' + TIMING_CACHE_VERSION + '-';
	const ALIGN_VERSION_KEY = 'align-version';
	let serverAlignVersion = readSetting(ALIGN_VERSION_KEY, '');
	let lastServerCompat = null;

	const parseSemver = (ver) => {
		const clean = String(ver ?? '').trim().replace(/^[vV]/, '').split(/[-+]/)[0];
		if (!clean) return null;
		const parts = clean.split('.');
		if (!parts[0] || !parts.slice(0, 3).every((p) => /^\d+$/.test(p))) return null;
		return [Number(parts[0]) || 0, Number(parts[1]) || 0, Number(parts[2]) || 0];
	};

	const compareSemver = (a, b) => {
		const pa = parseSemver(a);
		const pb = parseSemver(b);
		if (!pa || !pb) return 0;
		for (let i = 0; i < 3; i += 1) {
			if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
		}
		return 0;
	};

	const evaluateServerCompat = (info) => {
		const serverVersion = String(info?.serverVersion || info?.version || '').trim();
		const rawApi = info?.apiVersion;
		const apiVersion = rawApi !== undefined && rawApi !== null && String(rawApi).trim() !== ''
			? Number(rawApi)
			: null;
		const minPluginVersion = String(info?.minPluginVersion || '').trim();
		if (apiVersion !== null && Number.isFinite(apiVersion)) {
			if (apiVersion < MIN_API_VERSION) {
				return {
					compatible: false,
					level: 'incompatible',
					serverVersion,
					apiVersion,
					minPluginVersion,
					reason: `服务端 API v${apiVersion} 过旧，需要 v${MIN_API_VERSION}–v${MAX_API_VERSION}，请升级服务端`,
				};
			}
			if (apiVersion > MAX_API_VERSION) {
				return {
					compatible: false,
					level: 'incompatible',
					serverVersion,
					apiVersion,
					minPluginVersion,
					reason: `服务端 API v${apiVersion} 过新，当前插件支持 v${MIN_API_VERSION}–v${MAX_API_VERSION}，请升级插件`,
				};
			}
		}
		if (serverVersion && parseSemver(serverVersion) && compareSemver(serverVersion, MIN_SERVER_VERSION) < 0) {
			return {
				compatible: false,
				level: 'incompatible',
				serverVersion,
				apiVersion,
				minPluginVersion,
				reason: `服务端版本 v${serverVersion} 过旧，需要 >= v${MIN_SERVER_VERSION}，请升级服务端`,
			};
		}
		if (minPluginVersion && parseSemver(minPluginVersion) && compareSemver(PLUGIN_VERSION, minPluginVersion) < 0) {
			return {
				compatible: false,
				level: 'incompatible',
				serverVersion,
				apiVersion,
				minPluginVersion,
				reason: `插件版本 v${PLUGIN_VERSION} 过旧，服务端要求 >= v${minPluginVersion}，请升级插件`,
			};
		}
		if ((apiVersion === null || !Number.isFinite(apiVersion)) && !serverVersion) {
			return {
				compatible: true,
				level: 'warn',
				serverVersion,
				apiVersion: null,
				minPluginVersion,
				reason: '服务端未返回协议版本（可能为旧版）',
			};
		}
		return { compatible: true, level: 'ok', serverVersion, apiVersion, minPluginVersion, reason: '' };
	};

	const clientVersionHeaders = () => ({
		'X-LyricAligner-Plugin-Version': PLUGIN_VERSION,
		'X-LyricAligner-Api-Version': String(API_VERSION),
	});

	const observeAlignVersion = (response) => {
		const headers = response?.headers;
		const v = String(headers?.get?.('X-HubertFA-Align-Version') ?? '').trim();
		if (v && v !== serverAlignVersion) {
			serverAlignVersion = v;
			writeSetting(ALIGN_VERSION_KEY, v);
			songYrcCache.clear();
		}
		const sv = String(headers?.get?.('X-LyricAligner-Server-Version') ?? '').trim();
		const av = headers?.get?.('X-LyricAligner-Api-Version');
		const mpv = String(headers?.get?.('X-LyricAligner-Min-Plugin-Version') ?? '').trim();
		if (sv || (av !== null && av !== undefined && String(av).trim() !== '') || mpv) {
			lastServerCompat = evaluateServerCompat({
				serverVersion: sv,
				apiVersion: av,
				minPluginVersion: mpv,
			});
			if (!lastServerCompat.compatible && lastServerCompat.reason) {
				showStatus(lastServerCompat.reason);
			}
		}
	};
	let stopStream = () => {};
	let statusLabel;
	let status = '等待缺少逐字时间的歌曲';
	const showStatus = message => {
		status = message;
		if (statusLabel) statusLabel.textContent = message;
	};
	const onlineEnabled = () => true;
	const predictEnabled = () => true;
	const prealignNextEnabled = () => readSetting('prealign-next', 'true') !== 'false';
	const interceptApiEnabled = () => readSetting('intercept-api', 'false') === 'true';
	const amllEnabled = () => readSetting('amll-enabled', 'true') !== 'false';
	const amllRawOutputEnabled = () => readSetting('amll-raw-output', 'false') === 'true';
	const DEFAULT_PRIORITY_ORDER = ['official', 'amll', 'aligner'];
	const PRIORITY_LABELS = {
		official: '网易云官方逐字歌词',
		amll: 'AMLL TTML 歌词库',
		aligner: 'LyricAligner（模型 / 音素）',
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
		skippedWordLyricSongs.clear();
		activeInterceptSongId = '';
		activeInterceptAbort?.abort();
		activeInterceptAbort = null;
		document.dispatchEvent(new Event('rnp-lyric-format-changed'));
		return normalized;
	};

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
	const KO_COMPOUND_VOWELS = new Set([2, 3, 6, 7, 9, 10, 11, 14, 15, 16, 19]);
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
				const w = isFrLine ? getFrWordWeight(text) : getEnWordWeight(text);
				tokens.push({ kind: isFrLine ? 'fr' : 'en', text, start_char, end_char, weight: w });
			} else if (/^[\uac00-\ud7af]/.test(text)) {
				tokens.push({ kind: 'ko', text, start_char, end_char, weight: getKoCharWeight(text) });
			} else if (/^[\u3040-\u30ff]/.test(text)) {
				const longCount = (text.match(/ー/g) || []).length;
				const sokuonCount = (text.match(/[っッ]/g) || []).length;
				const cands = kanaTokenRomajiCandidates(text);
				tokens.push({
					kind: 'kana', text, start_char, end_char, longCount, sokuonCount, cands,
					weight: (1.0 + longCount * 0.55 + sokuonCount * 0.45) * 1.15,
				});
			} else {
				tokens.push({
					kind: isJaLine ? 'kanji' : 'zh', text, start_char, end_char,
					weight: isJaLine ? 2.0 * 1.15 : getZhCharWeight(text),
				});
			}
		}
		if (isJaLine && tokens.some((t) => t.kind === 'kanji')) {
			estimateJapaneseMoraWeights(tokens, romanLyric);
		}
		if (!tokens.length) return { tokens: [], totalWeight: 0 };
		for (let i = 0; i < tokens.length; i++) {
			const gapEnd = i + 1 < tokens.length ? tokens[i + 1].start_char : raw.length;
			const gap = raw.slice(tokens[i].end_char, gapEnd);
			if (/[,，、;；]/.test(gap)) tokens[i].weight += 0.45;
			else if (/[.。!！?？…~～]/.test(gap)) tokens[i].weight += 0.65;
			else if (/\s/.test(gap)) tokens[i].weight += 0.12;
		}
		// Phrase-final lengthening on the last token.
		tokens[tokens.length - 1].weight *= 1.35;
		const totalWeight = tokens.reduce((sum, t) => sum + t.weight, 0) || 1;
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
		const cappedLen = capPredictedLineLength(lineLength, totalWeight, opts?.msPerWeight);
		const onset = Math.min(80, Math.round(cappedLen * 0.04));
		const effectiveLen = Math.max(Math.min(cappedLen, 200), Math.min(cappedLen, Math.round(cappedLen * 0.94)));
		const spanEndLimit = lineStart + effectiveLen;
		const out = [];
		let acc = 0;
		let prevEnd = lineStart + onset;
		for (let i = 0; i < tokens.length; i++) {
			const t = tokens[i];
			const startMs = Math.max(prevEnd, Math.round(lineStart + onset + (effectiveLen - onset) * (acc / totalWeight)));
			acc += t.weight;
			const rawEnd = i === tokens.length - 1
				? spanEndLimit
				: Math.round(lineStart + onset + (effectiveLen - onset) * (acc / totalWeight));
			const clampedStart = Math.min(Math.max(lineStart, spanEndLimit - (tokens.length - i)), startMs);
			const clampedEnd = Math.max(clampedStart + 1, Math.min(spanEndLimit, rawEnd));
			prevEnd = clampedEnd;
			out.push({ start_char: t.start_char, end_char: t.end_char, start_ms: clampedStart, end_ms: clampedEnd });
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
		for (let i = 0; i < srcAligned.length; i++) {
			const s = srcAligned[i];
			const rStart = Math.max(0, Math.min(1, (Number(s.start_ms) - baseSrcStart) / baseSrcLen));
			const rEnd = Math.max(rStart, Math.min(1, (Number(s.end_ms) - baseSrcStart) / baseSrcLen));
			const rawA = Math.round(baseTargetStart + rStart * targetSpan);
			const rawB = Math.round(baseTargetStart + rEnd * targetSpan);
			const a = Math.max(prevEnd, Math.min(targetEnd - 1, rawA));
			const b = Math.max(a + 1, Math.min(targetEnd, rawB));
			prevEnd = b;
			out.push({ start_char: s.start_char, end_char: s.end_char, start_ms: a, end_ms: b });
		}
		return out.length ? out : null;
	};

	const parseSimpleLrc = (rawLrc) => {
		const raw = String(rawLrc ?? '').trim();
		if (!raw) return [];
		const tagRe = /\[(\d+):(\d+(?:\.\d+)?)\]/g;
		const rows = new Map();
		for (const line of raw.split(/\r?\n/)) {
			const matches = [...line.matchAll(tagRe)];
			if (!matches.length) continue;
			const text = line.replace(tagRe, '').trim();
			for (const m of matches) {
				const t = Math.round((Number(m[1]) * 60 + Number(m[2])) * 1000);
				if (Number.isFinite(t) && t >= 0) {
					if (text || !rows.has(t)) rows.set(t, text);
				}
			}
		}
		const times = [...rows.keys()].sort((a, b) => a - b);
		const lines = [];
		for (let i = 0; i < times.length; i++) {
			const t = times[i];
			const text = rows.get(t);
			if (!text) continue;
			const nextT = times[i + 1];
			lines.push({
				time: t,
				duration: nextT !== undefined ? Math.max(1, nextT - t) : 4000,
				originalLyric: text,
			});
		}
		return lines;
	};

	let prealignAbort = null;
	let prealignTimer = null;
	const cancelPrealign = () => {
		if (prealignTimer !== null) {
			window.clearTimeout?.(prealignTimer);
			prealignTimer = null;
		}
		if (prealignAbort) {
			prealignAbort.abort();
			prealignAbort = null;
		}
	};

	const getNextUnencryptedLocalTrack = (currentPath) => {
		const state = getStore()?.getState?.();
		if (!state) return null;
		const playing = state.playing;
		const containers = [state.playingList, playing?.playingList].filter((c) => c && typeof c === 'object');
		const playingId = String(playing?.resourceTrackId ?? playing?.curTrack?.id ?? '');
		const resolveList = (container) => {
			const isRandom = Boolean(container.isRandom || container.playMode === 2 || playing?.playMode === 2);
			const keys = isRandom
				? ['randomList', 'randomQueue', 'shuffleList', 'trackQueue', 'list', 'playingList', 'tracks', 'queue', 'items', 'data']
				: ['trackQueue', 'list', 'playingList', 'tracks', 'queue', 'items', 'data', 'originList', 'randomList', 'shuffleList'];
			for (const k of keys) {
				const val = container[k];
				if (Array.isArray(val) && val.length > 1) return val;
			}
			return null;
		};
		for (const container of containers) {
			const list = resolveList(container);
			if (!list) continue;
			let curIdx = -1;
			const rawIdx = Number(container.currentIndex ?? container.playingIndex ?? container.curIndex ?? container.index);
			if (Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < list.length) {
				curIdx = rawIdx;
			} else if (playingId) {
				curIdx = list.findIndex((item) => String(item?.id ?? item?.track?.id ?? item?.resourceTrackId ?? '') === playingId);
			}
			if (curIdx < 0 && currentPath) {
				curIdx = list.findIndex((item) => String((item?.localTrack ?? item?.track?.localTrack ?? item)?.filename ?? '').trim() === currentPath);
			}
			if (curIdx < 0) continue;
			const nextItem = list[(curIdx + 1) % list.length];
			const local = nextItem?.localTrack ?? nextItem?.track?.localTrack ?? nextItem;
			const filename = String(local?.filename ?? '').trim();
			if (filename && !local.encryptFile && AUDIO_EXT_PATTERN.test(filename) && filename !== currentPath) {
				return { path: filename };
			}
		}
		return null;
	};

	const scheduleNextLocalPrealign = (endpoint, keyPath, currentPath) => {
		if (!prealignNextEnabled() || !isEnabled()) return;
		if (typeof window.rnpLocalLyricsBridge?.readLocal !== 'function') return;
		if (!/^http:\/\/127\.0\.0\.1:\d+\/line$/.test(endpoint)) return;
		cancelPrealign();
		const run = async () => {
			prealignTimer = null;
			const next = getNextUnencryptedLocalTrack(currentPath);
			if (!next) return;
			const controller = new AbortController();
			prealignAbort = controller;
			try {
				const rawLrc = await window.rnpLocalLyricsBridge.readLocal(next.path);
				if (controller.signal.aborted || !rawLrc) return;
				const nextLines = parseSimpleLrc(rawLrc);
				if (!nextLines.length) return;
				const fp = nextLines.map((l) => `${l.time}:${l.originalLyric}`).join('|');
				const nextCacheKey = `${next.path}::${fp}`;
				if (songYrcCache.has(nextCacheKey)) return;
				let token = (cachedTokenPath === keyPath && cachedToken) ? cachedToken : await readKey(keyPath);
				if (controller.signal.aborted) return;
				if (token) {
					cachedToken = token;
					cachedTokenPath = keyPath;
				}
				const lang = detectSongLanguage(nextLines);
				const alignedMap = new Map();
				for (let i = 0; i < nextLines.length; i++) {
					if (controller.signal.aborted) return;
					const line = nextLines[i];
					const text = extractAlignableText(line.originalLyric);
					if (!text || isMetadataLyricLine(text, { idx: i, timeMs: Number(line.time || 0) })) continue;
					const len = Math.min(MAX_LINE_LENGTH_MS, Math.max(MIN_LINE_LENGTH_MS, Math.round(line.duration)));
					const headers = { 'Content-Type': 'application/json' };
					if (token) headers['X-RNP-Key'] = token;
					const resp = await fetch(endpoint, {
						redirect: 'error',
						method: 'POST',
						headers,
						body: JSON.stringify({ path: next.path, start: line.time, length: len, text, lang }),
						signal: controller.signal,
					});
					if (!resp?.ok) {
						if (resp?.status === 403) break;
						continue;
					}
					observeAlignVersion(resp);
					const result = await resp.json();
					if (Array.isArray(result) && result.length) alignedMap.set(i, result);
				}
				if (controller.signal.aborted || !alignedMap.size) return;
				const finalYrc = buildHubertFaYrc(nextLines, alignedMap);
				if (finalYrc) {
					setSongYrcCache(nextCacheKey, finalYrc);
					console.debug('[LyricAligner] Pre-aligned next local track:', next.path, alignedMap.size, 'lines');
				}
			} catch (err) {
				if (!controller.signal.aborted) {
					console.debug('[LyricAligner] Next-track pre-align skipped:', err);
				}
			} finally {
				if (prealignAbort === controller) prealignAbort = null;
			}
		};
		if (typeof window.setTimeout === 'function') {
			prealignTimer = window.setTimeout(run, 1500);
		}
	};

	// Cache only offsets and times. The lyrics can change without a song ID change.
	const timingKey = (songId, fingerprint) => {
		let h = 2166136261;
		for (let i = 0; i < fingerprint.length; i++) h = Math.imul(h ^ fingerprint.charCodeAt(i), 16777619);
		return timingPrefix + songId + '-' + (h >>> 0);
	};

	const saveTimings = (key, aligned, legacyKeys = []) => {
		try {
			const keys = Object.keys(localStorage).filter(k => k.startsWith(timingPrefix) && k !== key);
			while (keys.length >= MAX_SONG_YRC_CACHE) localStorage.removeItem(keys.shift());
			localStorage.setItem(key, JSON.stringify({
				version: TIMING_CACHE_VERSION,
				pluginVersion: PLUGIN_VERSION,
				alignVersion: serverAlignVersion || 'unknown',
				updatedAt: Date.now(),
				entries: [...aligned],
			}));
			for (const oldKey of legacyKeys) {
				if (oldKey && oldKey !== key) localStorage.removeItem(oldKey);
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

	const loadTimings = (key) => {
		try {
			const parsed = parseTimingEntries(localStorage.getItem(key));
			if (!parsed || parsed.version !== TIMING_CACHE_VERSION) return new Map();
			if (serverAlignVersion && parsed.alignVersion && parsed.alignVersion !== serverAlignVersion) {
				return new Map();
			}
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

		// 1. Check same key with mismatched alignVersion (overwritten in place on save)
		try {
			const currentParsed = parseTimingEntries(localStorage.getItem(currentKey));
			if (
				currentParsed
				&& currentParsed.version === TIMING_CACHE_VERSION
				&& serverAlignVersion
				&& currentParsed.alignVersion
				&& currentParsed.alignVersion !== serverAlignVersion
			) {
				mergeEntries(currentParsed.entries);
			}
		} catch (_) { /* ignore damaged entries */ }

		// 2. Scan previous timing-v* keys for the same songId (highest version first, exact hash first)
		try {
			const currentSuffix = currentKey.slice(timingPrefix.length);
			const prefixRe = new RegExp('^' + STORAGE_PREFIX.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + 'timing-v(\\d+)-' + String(songId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-');
			const candidates = [];
			for (const k of Object.keys(localStorage)) {
				if (k.startsWith(timingPrefix)) continue;
				const m = k.match(prefixRe);
				if (!m) continue;
				const ver = Number(m[1]) || 0;
				const suffix = k.slice((STORAGE_PREFIX + 'timing-v' + m[1] + '-').length);
				candidates.push({ key: k, ver, exact: suffix === currentSuffix ? 1 : 0 });
				keys.push(k);
			}
			candidates.sort((a, b) => (b.ver - a.ver) || (b.exact - a.exact));
			for (const item of candidates) {
				try {
					const parsed = parseTimingEntries(localStorage.getItem(item.key));
					if (parsed) mergeEntries(parsed.entries);
				} catch (_) { /* ignore damaged legacy entry */ }
			}
		} catch (_) { /* ignore storage enumeration errors */ }

		return { map, keys };
	};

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
			if (stopStream === stop) stopStream = () => {};
			// The native switch is shared with visualizers. Never turn off another listener.
			if (keepAudioEnabled !== true
				&& !window.legacyNativeCmder?._envAdapter?.registerCallStubs?.['audioplayer.onAudioData']?.websdk
				&& !sharedAudio) channel.call('audioplayer.enableAudioData', () => {}, [0]);
		};
		const previous = window.legacyNativeCmder?._envAdapter?.registerCallStubs?.['audioplayer.onAudioData']?.nej;
		const sharedAudio = previous && previous !== ownFanout;
		stopStream = stop;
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

	const skippedWordLyricSongs = new Set();
	const notifyExternalWordLyrics = (songId, _sourceName = '') => {
		const id = String(songId ?? '').trim();
		if (!id) return;
		skippedWordLyricSongs.add(id);
		while (skippedWordLyricSongs.size > 64) {
			const oldest = skippedWordLyricSongs.values().next().value;
			if (oldest === undefined) break;
			skippedWordLyricSongs.delete(oldest);
		}
		if (activeInterceptSongId === id) {
			activeInterceptSongId = '';
			activeInterceptAbort?.abort();
			activeInterceptAbort = null;
		}
		stopStream();
	};

	const alignLyrics = async ({ songId, lines, rawLyrics, startLineIndex = 0, signal, onUpdate, _fromIntercept = false } = {}) => {
		if (signal?.aborted) return null;
		const songIdStr = String(songId ?? '').trim();
		if (_fromIntercept && songIdStr && skippedWordLyricSongs.has(songIdStr)) {
			return null;
		}
		const prioOrder = getPriorityOrder();
		const alignerRank = prioOrder.indexOf('aligner');
		if (rawLyrics && !rawLyrics?.source?.apiIntercepted) {
			const isAmllSrc = rawLyrics?.source?.name === 'AMLL TTML DB';
			const hasOffYrc = Boolean(rawLyrics?.yrc?.lyric?.trim()) && !isAmllSrc;
			if ((hasOffYrc && prioOrder.indexOf('official') < alignerRank)
				|| (isAmllSrc && prioOrder.indexOf('amll') < alignerRank)) {
				stopStream();
				return null;
			}
		}
		if (alignerRank > 0 && Array.isArray(lines)
			&& lines.some((l) => Array.isArray(l?.dynamicLyric) && l.dynamicLyric.length > 1)) {
			stopStream();
			return null;
		}
		if (songIdStr) skippedWordLyricSongs.delete(songIdStr);
		if (!_fromIntercept && songId != null) {
			lastBridgeSongId = String(songId);
		}
		const prevAudioPath = getUnencryptedLocalPath();
		const prevPlaying = getStore()?.getState?.()?.playing;
		const willStayOnline = !prevAudioPath && prevPlaying && prevPlaying.trackFileType !== 'local'
			&& /^[1-9]\d*$/.test(String(songId)) && onlineEnabled() && isEnabled();
		stopStream(willStayOnline);
		cancelPrealign();
		showStatus('等待可用音源');
		if (!isEnabled()) {
			console.debug('[LyricAligner] Alignment skipped: disabled');
			return null;
		}
		const audioPath = getUnencryptedLocalPath();
		const playing = getStore()?.getState?.()?.playing;
		const playingId = playing?.resourceTrackId || playing?.originFromTrack?.lrcid || playing?.originFromTrack?.track?.tid || playing?.curTrack?.id;
		const online = !audioPath && playing && (!playingId || String(playingId) === String(songId)) && playing.trackFileType !== 'local'
			&& /^[1-9]\d*$/.test(String(songId)) && onlineEnabled();
		if (!online && !AUDIO_EXT_PATTERN.test(audioPath)) return null;
		if (!Array.isArray(lines) || lines.length === 0) return null;

		const fingerprint = lines.map((l) => `${l?.time ?? 0}:${l?.originalLyric ?? ''}`).join('|');
		const cacheKey = `${audioPath}::${fingerprint}`;
		if (!online && songYrcCache.has(cacheKey)) {
			const cachedYrc = songYrcCache.get(cacheKey);
			songYrcCache.delete(cacheKey);
			songYrcCache.set(cacheKey, cachedYrc);
			const payload = { yrc: { lyric: cachedYrc }, source: { name: 'LyricAligner(模型)', externalAligner: true } };
			onUpdate?.(payload);
			scheduleNextLocalPrealign(getEndpoint(), getKeyPath(), audioPath);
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

		const applyChorusTemplate = (srcJob, srcAligned) => {
			const normKey = normalizeLyricKey(srcJob.text);
			if (normKey.length < 2) return 0;
			let reused = 0;
			for (const other of jobs) {
				if (other.idx === srcJob.idx || alignedByIndex.has(other.idx)) continue;
				if (other.text !== srcJob.text) continue;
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
			onUpdate?.({ yrc: { lyric: yrc }, source });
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
		const key = timingKey(songId, fingerprint + JSON.stringify(jobs.map(j => j.length)));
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
			if (alignedByIndex.size < jobs.length && predictEnabled()) {
				for (const job of jobs) {
					if (!alignedByIndex.has(job.idx) && !reusedByIndex.has(job.idx) && !legacyByIndex.has(job.idx)) {
						const predictLen = job.isLastLine
							? Math.min(job.length, Math.max(4000, Math.round(job.text.length * 450)))
							: job.length;
						const predicted = predictLineAlignment(job.text, job.start, predictLen, {
							lang: songLang,
							romanLyric: job.romanLyric,
							msPerWeight: songMsPerWeight,
						});
						if (predicted.length) predictedByIndex.set(job.idx, predicted);
					}
				}
			}
			emitProgress(true);
			if (alignedByIndex.size === jobs.length) {
				showStatus('已从缓存载入 ' + jobs.length + ' 行');
				const syncEndpoint = getEndpoint();
				if (/^http:\/\/127\.0\.0\.1:\d+\/line$/.test(syncEndpoint) && typeof window.setTimeout === 'function') {
					window.setTimeout(() => {
						try {
							const syncUrl = syncEndpoint.replace(/\/line$/, '/api/song-cache');
							const syncLines = jobs
								.map((job) => {
									const spans = alignedByIndex.get(job.idx);
									if (!Array.isArray(spans) || !spans.length) return null;
									const tokens = spans.map((sp) => ({
										text: job.text.slice(sp.start_char, sp.end_char),
										start_ms: sp.start_ms,
										end_ms: sp.end_ms,
										start_char: sp.start_char,
										end_char: sp.end_char,
									}));
									return { idx: job.idx, start: job.start, length: job.length, text: job.text, tokens };
								})
								.filter(Boolean);
							if (!syncLines.length) return;
							const headers = { 'Content-Type': 'application/json', ...clientVersionHeaders() };
							if (cachedToken) headers['X-RNP-Key'] = cachedToken;
							fetch(syncUrl, {
								redirect: 'error',
								method: 'POST',
								headers,
								body: JSON.stringify({
									songId: String(songId || ''),
									songName,
									artist,
									mode: 'online',
									lang: songLang,
									totalLines: jobs.length,
									lines: syncLines,
								}),
							}).catch(() => {});
						} catch (_) {}
					}, 200);
				}
				scheduleNextLocalPrealign(syncEndpoint, getKeyPath(), '');
				return null;
			}
		}

		if (Date.now() < serverUnavailableUntil) {
			console.debug('[LyricAligner] Alignment skipped: server in cooldown until', new Date(serverUnavailableUntil).toISOString());
			return null;
		}

		const endpoint = getEndpoint();
		if (!/^http:\/\/127\.0\.0\.1:\d+\/line$/.test(endpoint)) return null;
		const keyPath = getKeyPath();
		let token = (cachedTokenPath === keyPath && cachedToken) ? cachedToken : await readKey(keyPath);
		if (signal?.aborted) return null;
		if (token) {
			cachedToken = token;
			cachedTokenPath = keyPath;
		}

		const requestLine = async (body, samples, retried = false) => {
			const headers = {
				'Content-Type': samples ? 'application/octet-stream' : 'application/json',
				...clientVersionHeaders(),
			};
			if (token) headers['X-RNP-Key'] = token;
			const response = await fetch(samples ? endpoint.replace(/\/line$/, '/pcm') : endpoint, {
				redirect: 'error',
				method: 'POST',
				headers,
				body: samples ? new Blob([JSON.stringify(body), '\n', samples]) : JSON.stringify(body),
				...(signal ? { signal } : {}),
			});
			if (response?.status === 403 && !retried) {
				const refreshed = await readKey(keyPath);
				if (refreshed && refreshed !== token) {
					token = refreshed;
					cachedToken = refreshed;
					cachedTokenPath = keyPath;
					return requestLine(body, samples, true);
				}
			}
			observeAlignVersion(response);
			return response;
		};

		if (online) {
			if (predictEnabled() && predictedByIndex.size > 0) {
				const jaNoRomaLines = [];
				for (const job of jobs) {
					if (!predictedByIndex.has(job.idx) || job.romanLyric) continue;
					const hasJaContext = songLang === 'ja' || /[\u3040-\u30ff]/.test(job.text);
					if (!hasJaContext || !/[\u3400-\u9fff]/.test(job.text)) continue;
					const { totalWeight } = tokenizeLineForPrediction(job.text, { lang: songLang, romanLyric: job.romanLyric });
					const baseLen = job.isLastLine
						? Math.min(job.length, Math.max(4000, Math.round(job.text.length * 450)))
						: job.length;
					const predictLen = capPredictedLineLength(baseLen, totalWeight, songMsPerWeight);
					jaNoRomaLines.push({ idx: job.idx, start: job.start, length: predictLen, text: job.text });
				}
				if (jaNoRomaLines.length > 0) {
					const predictUrl = endpoint.replace(/\/line$/, '/predict');
					const predictHeaders = { 'Content-Type': 'application/json', ...clientVersionHeaders() };
					if (token) predictHeaders['X-RNP-Key'] = token;
					fetch(predictUrl, {
						redirect: 'error',
						method: 'POST',
						headers: predictHeaders,
						body: JSON.stringify({ lang: 'ja', lines: jaNoRomaLines }),
						...(signal ? { signal } : {}),
					}).then(async (resp) => {
						if (!resp?.ok || signal?.aborted) return;
						observeAlignVersion(resp);
						const data = await resp.json();
						if (!Array.isArray(data) || signal?.aborted) return;
						let updated = 0;
						for (const pair of data) {
							if (!Array.isArray(pair) || pair.length < 2) continue;
							const [idx, spans] = pair;
							if (!Array.isArray(spans) || !spans.length) continue;
							if (alignedByIndex.has(idx) || reusedByIndex.has(idx) || legacyByIndex.has(idx)) continue;
							predictedByIndex.set(idx, spans.map(({ start_char, end_char, start_ms, end_ms }) =>
								({ start_char, end_char, start_ms, end_ms })));
							updated += 1;
						}
						if (updated > 0) emitProgress(true);
					}).catch(() => { /* silently keep local frontend prediction */ });
				}
			}
			jobs.sort((a, b) => a.start - b.start);
			const watcher = watchPlayback({
				songId,
				jobs,
				signal,
				aligned: alignedByIndex,
				onAdvance: flushDeferred,
				submit: async ({ idx, isLastLine: _isLastLine, romanLyric: _romanLyric, ...body }, samples, current) => {
					const response = await requestLine({
						...body,
						isRap: isRapLine(body.text, body.length),
						songId: String(songId || ''),
						songName,
						artist,
						totalLines: jobs.length,
						lineIdx: idx,
					}, samples);
					if (!current()) return;
					if (!response.ok) return showStatus('本机对齐服务返回 HTTP ' + response.status);
					const result = await response.json();
					if (!current() || signal?.aborted || !Array.isArray(result) || !result.length) return;
					const compact = result.map(({ start_char, end_char, start_ms, end_ms }) =>
						({ start_char, end_char, start_ms, end_ms }));
					alignedByIndex.set(idx, compact);
					const job = jobsByIndex.get(idx);
					const reusedCount = job ? applyChorusTemplate(job, compact) : 0;
					saveTimings(key, alignedByIndex, legacyKeys);
					legacyKeys.length = 0;
					showStatus('在线对齐完成 ' + alignedByIndex.size + ' / ' + jobs.length + ' 行');
					if (reusedCount > 0 || alignedByIndex.size === jobs.length) emitProgress(true);
					if (alignedByIndex.size === jobs.length) stopStream();
				},
			});
			if (watcher?.getCurrentPlayMs) getCurrentPlayMs = watcher.getCurrentPlayMs;
			scheduleNextLocalPrealign(endpoint, keyPath, '');
			return null;
		}

		for (const { idx, isLastLine: _isLastLine, romanLyric: _romanLyric, ...body } of jobs) {
			if (signal?.aborted) return null;
			let response;
			try {
				response = await requestLine({
					path: audioPath,
					...body,
					isRap: isRapLine(body.text, body.length),
					songId: String(songId || ''),
					songName,
					artist,
					totalLines: jobs.length,
					lineIdx: idx,
				});
			} catch (err) {
				if (!signal?.aborted) {
					serverUnavailableUntil = Date.now() + SERVER_COOLDOWN_MS;
					console.debug('[LyricAligner] Server unreachable, entering cooldown:', endpoint, err);
				}
				break;
			}

			if (signal?.aborted) return null;
			if (!response || !response.ok) {
				console.debug('[LyricAligner] HTTP error from aligner:', response?.status, 'line', idx);
				if (response?.status === 403) break;
				continue;
			}

			let result;
			try {
				result = await response.json();
			} catch (_) {
				continue;
			}
			if (Array.isArray(result) && result.length > 0) {
				alignedByIndex.set(idx, result);
				const job = jobsByIndex.get(idx);
				if (job) applyChorusTemplate(job, result);
				newlyAlignedCount += 1;
				emitProgress(false);
			}
		}

		if (signal?.aborted || alignedByIndex.size === 0) return null;
		const finalYrc = buildHubertFaYrc(lines, alignedByIndex);
		if (!finalYrc) return null;
		setSongYrcCache(cacheKey, finalYrc);
		const payload = { yrc: { lyric: finalYrc }, source: { name: 'LyricAligner(模型)', externalAligner: true } };
		if (finalYrc !== lastEmittedYrc) {
			onUpdate?.(payload);
		}
		scheduleNextLocalPrealign(endpoint, keyPath, audioPath);
		return payload;
	};

	const getCacheStats = () => {
		let current = 0;
		let legacy = 0;
		try {
			for (const k of Object.keys(localStorage)) {
				if (!k.startsWith(STORAGE_PREFIX + 'timing-')) continue;
				if (!k.startsWith(timingPrefix)) {
					legacy += 1;
					continue;
				}
				const parsed = parseTimingEntries(localStorage.getItem(k));
				if (parsed && serverAlignVersion && parsed.alignVersion && parsed.alignVersion !== serverAlignVersion) {
					legacy += 1;
				} else {
					current += 1;
				}
			}
		} catch (_) { /* ignore storage enumeration errors */ }
		return { current, legacy };
	};

	const clearLegacyCache = () => {
		let removed = 0;
		try {
			for (const k of Object.keys(localStorage)) {
				if (!k.startsWith(STORAGE_PREFIX + 'timing-')) continue;
				if (!k.startsWith(timingPrefix)) {
					localStorage.removeItem(k);
					removed += 1;
					continue;
				}
				const parsed = parseTimingEntries(localStorage.getItem(k));
				if (parsed && serverAlignVersion && parsed.alignVersion && parsed.alignVersion !== serverAlignVersion) {
					localStorage.removeItem(k);
					removed += 1;
				}
			}
		} catch (_) { /* ignore storage errors */ }
		return removed;
	};

	const LYRIC_API_URL_RE = /(?:^|\/)(?:e|we)?api\/(?:song\/lyric(?:\/v1)?|cloud\/lyric\/get)(?:\?|$)/i;
	let activeInterceptSongId = '';
	let activeInterceptAbort = null;
	let lastBridgeSongId = '';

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
			const fingerprint = lines.map((l) => `${l?.time ?? 0}:${l?.originalLyric ?? ''}`).join('|');
			const jobs = [];
			for (let idx = 0; idx < lines.length; idx++) {
				const line = lines[idx];
				const text = extractAlignableText(line?.originalLyric);
				if (!text) continue;
				const start = Math.max(0, Math.round(Number(line.time) || 0));
				if (isMetadataLyricLine(text, { idx, timeMs: start })) continue;
				const raw = Number(line.duration) > 0 ? Number(line.duration) : 4000;
				if (!Number.isFinite(raw) || raw < MIN_LINE_LENGTH_MS) continue;
				jobs.push({
					idx,
					start,
					length: Math.min(MAX_LINE_LENGTH_MS, Math.round(raw)),
					text,
					romanLyric: typeof line.romanLyric === 'string' ? line.romanLyric.trim() : '',
				});
			}
			if (!jobs.length) return { data, modified: false };

			const jobsByIndex = new Map(jobs.map((j) => [j.idx, j]));
			const bestMap = new Map();
			let currentHits = 0;
			let legacyHits = 0;
			if (songId) {
				const key = timingKey(songId, fingerprint + JSON.stringify(jobs.map((j) => j.length)));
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
								if (other.text !== job.text) continue;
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
			let predictedHits = 0;
			for (const job of jobs) {
				if (bestMap.has(job.idx)) continue;
				const predicted = predictLineAlignment(job.text, job.start, job.length, {
					lang: songLang,
					romanLyric: job.romanLyric,
					msPerWeight: songMsPerWeight,
				});
				if (predicted.length) {
					bestMap.set(job.idx, predicted);
					predictedHits += 1;
				}
			}
			const yrc = buildHubertFaYrc(lines, bestMap);
			if (!yrc) return { data, modified: false };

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
			if (currentHits < jobs.length && /^[1-9]\d*$/.test(songId) && activeInterceptSongId !== songId
				&& !window.rnpSupportsAudibleClock && !skippedWordLyricSongs.has(String(songId))
				&& typeof window.setTimeout === 'function') {
				activeInterceptSongId = songId;
				window.setTimeout(() => {
					if (!isEnabled() || !interceptApiEnabled() || skippedWordLyricSongs.has(String(songId))) {
						activeInterceptSongId = '';
						return;
					}
					if (lastBridgeSongId === String(songId)) return;
					const curSrc = window.currentLyrics?.songId === String(songId)
						? window.currentLyrics?.contributors?.lyricSource
						: null;
					if (curSrc && !curSrc.externalAligner) return;
					if (activeInterceptAbort) activeInterceptAbort.abort();
					const controller = new AbortController();
					activeInterceptAbort = controller;
					alignLyrics({
						songId,
						lines,
						signal: controller.signal,
						_fromIntercept: true,
						onUpdate: (payload) => {
							if (controller.signal.aborted || activeInterceptSongId !== songId) return;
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

	const AMLL_TTML_MIRRORS = [
		'https://amlldb.bikonoo.com/ncm-lyrics/{id}.ttml',
		'https://amll.mirror.dimeta.top/api/db/ncm-lyrics/{id}.ttml',
		'https://raw.githubusercontent.com/amll-dev/amll-ttml-db/main/ncm-lyrics/{id}.ttml',
	];
	const AMLL_MAX_CACHE = 200;
	const AMLL_TIMEOUT_MS = 3500;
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

	const parseTtmlToYrcPayload = (ttmlXml, { rawOutput = amllRawOutputEnabled() } = {}) => {
		const xml = String(ttmlXml ?? '');
		if (!xml) return null;
		const groupAgents = rawOutput ? parseTtmlHeadAgents(xml) : null;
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

		const entries = rawOutput ? rawEntries : downgradeDuetParagraphs(rawEntries);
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
			if (rawOutput && agent && !groupAgents.has(agent)) {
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
		if (rawOutput && tlyricByLang.size > 0) {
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
			...(rawOutput && duetTimes.length ? { duetTimes } : {}),
			...(rawOutput && duetEntries.length ? { duetEntries } : {}),
			...(rawOutput ? { amllMetaComplete: true } : {}),
			source: { name: 'AMLL TTML DB' },
		};
	};

	const setAmllCache = (songId, value) => {
		if (amllTtmlCache.size >= AMLL_MAX_CACHE && !amllTtmlCache.has(songId)) {
			const oldest = amllTtmlCache.keys().next().value;
			if (oldest !== undefined) amllTtmlCache.delete(oldest);
		}
		amllTtmlCache.set(songId, value);
	};

	const fetchAmllTtmlLyrics = async (songId, { signal, fetchImpl, mirrors = AMLL_TTML_MIRRORS, timeoutMs = AMLL_TIMEOUT_MS } = {}) => {
		const id = String(songId ?? '').trim();
		const fn = fetchImpl || (typeof fetch === 'function' ? fetch : null);
		if (!/^[1-9]\d*$/.test(id) || !fn) return null;
		const rawOutput = amllRawOutputEnabled();
		const cacheKey = `${id}:${rawOutput ? 'raw' : 'std'}`;
		if (amllTtmlCache.has(cacheKey)) return amllTtmlCache.get(cacheKey);
		if (amllInFlight.has(cacheKey)) return amllInFlight.get(cacheKey);
		const job = (async () => {
			for (const tpl of mirrors) {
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
						setAmllCache(cacheKey, null);
						return null;
					}
					if (!res?.ok) continue;
					const xml = await res.text();
					const payload = parseTtmlToYrcPayload(xml, { rawOutput });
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

	const mergeAmllIntoApiResponse = (data, amllPayload, { allowOverrideOfficial = false } = {}) => {
		if (!data || typeof data !== 'object' || !amllPayload?.yrc?.lyric) {
			return { data, modified: false };
		}
		const existingYrc = typeof data.yrc === 'string' ? data.yrc : data?.yrc?.lyric;
		if (!allowOverrideOfficial && typeof existingYrc === 'string' && existingYrc.trim()) {
			return { data, modified: false };
		}
		const isPlainCloud = typeof data.lrc === 'string';
		const hasLrc = Boolean((isPlainCloud ? data.lrc : data?.lrc?.lyric)?.trim());
		const hasTlyric = Boolean((typeof data.tlyric === 'string' ? data.tlyric : data?.tlyric?.lyric)?.trim()
			|| data?.ytlrc?.lyric?.trim() || data?.ttlrc?.lyric?.trim());
		const hasRoma = Boolean((typeof data.romalrc === 'string' ? data.romalrc : data?.romalrc?.lyric)?.trim()
			|| data?.yromalrc?.lyric?.trim());
		const isRawAmll = Boolean(amllPayload.amllMetaComplete);
		const useAmllTlyric = Boolean(amllPayload.tlyric?.lyric) && (!hasTlyric || (isRawAmll && allowOverrideOfficial));
		const useAmllRoma = Boolean(amllPayload.romalrc?.lyric) && (!hasRoma || (isRawAmll && allowOverrideOfficial));
		const patched = {
			...data,
			yrc: isPlainCloud ? amllPayload.yrc.lyric : { version: 1, lyric: amllPayload.yrc.lyric },
			...(!hasLrc && amllPayload.lrc?.lyric ? { lrc: isPlainCloud ? amllPayload.lrc.lyric : amllPayload.lrc } : {}),
			...(useAmllTlyric
				? {
					tlyric: isPlainCloud ? amllPayload.tlyric.lyric : amllPayload.tlyric,
					...(isRawAmll && amllPayload.tlyricByLang ? { tlyricByLang: amllPayload.tlyricByLang } : {}),
					...(isRawAmll && allowOverrideOfficial ? { ytlrc: undefined, ttlrc: undefined } : {}),
				}
				: {}),
			...(useAmllRoma
				? {
					romalrc: isPlainCloud ? amllPayload.romalrc.lyric : amllPayload.romalrc,
					...(isRawAmll && allowOverrideOfficial ? { yromalrc: undefined } : {}),
				}
				: {}),
			...(isRawAmll && amllPayload.duetTimes ? { duetTimes: amllPayload.duetTimes } : {}),
			...(isRawAmll && amllPayload.duetEntries ? { duetEntries: amllPayload.duetEntries } : {}),
			...(isRawAmll ? { amllMetaComplete: true } : {}),
			source: { name: 'AMLL TTML DB' },
		};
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
					let patched = null;
					let modified = false;
					for (const src of order) {
						if (src === 'official') {
							if (hasOfficialYrc) return response;
						} else if (src === 'amll') {
							if (amllEnabled() && songId) {
								const amll = await fetchAmllTtmlLyrics(songId, { fetchImpl: origFetch });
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
						} else if (src === 'aligner') {
							const injected = injectYrcIntoApiResponse(url, json, { allowOverrideOfficial: true });
							if (injected.modified) {
								patched = injected.data;
								modified = true;
								break;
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
							for (const src of order) {
								if (src === 'official') {
									if (hasOfficialYrc) return null;
								} else if (src === 'amll') {
									if (amllEnabled() && songId) {
										if (amllTtmlCache.has(songId)) {
											const hit = amllTtmlCache.get(songId);
											if (hit?.yrc?.lyric) {
												notifyExternalWordLyrics(songId, 'AMLL TTML DB');
												result = mergeAmllIntoApiResponse(json, hit, { allowOverrideOfficial: true });
												if (result?.modified) break;
											}
										} else if (rawFetch) {
											fetchAmllTtmlLyrics(songId, { fetchImpl: rawFetch }).catch(() => {});
										}
									}
								} else if (src === 'aligner') {
									result = injectYrcIntoApiResponse(url, json, { allowOverrideOfficial: true });
									if (result?.modified) break;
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

	installApiInterceptors();

	const openExternalUrl = (url) => {
		if (typeof betterncm !== 'undefined' && typeof betterncm?.ncm?.openUrl === 'function') {
			betterncm.ncm.openUrl(url);
		} else if (typeof betterncm !== 'undefined' && typeof betterncm?.app?.exec === 'function') {
			betterncm.app.exec(url);
		} else {
			window.open?.(url, '_blank');
		}
	};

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
		subEl.textContent = 'BetterNCM 逐字歌词插件 · 首次使用引导';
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
			makeStep(1, '开箱即用', '缺少逐字歌词时使用纯前端音素预测，无需服务端；可在设置中开启「拦截网易云底层歌词 API（通用模式）」与 AMLL TTML 歌词库，并自定义官方 / AMLL / LyricAligner 优先级。'),
			makeStep(2, '服务端高精度对齐（可选）', '启动 LyricAlignerServer 并在控制台一键导入或下载推理模型，播放时自动生成逐字歌词供下次播放使用。'),
		);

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
		const consoleBtn = makeBtn('打开服务端控制台');
		consoleBtn.addEventListener('click', () => openExternalUrl(getEndpoint().replace(/\/line$/, '/')));
		const repoBtn = makeBtn('GitHub 仓库 / 下载服务端');
		repoBtn.addEventListener('click', () => openExternalUrl('https://github.com/SUlTlUS/LyricAligner'));
		const issueBtn = makeBtn('问题反馈');
		issueBtn.addEventListener('click', () => openExternalUrl('https://github.com/SUlTlUS/LyricAligner/issues'));
		linksRow.append(consoleBtn, repoBtn, issueBtn);

		const footer = document.createElement('div');
		footer.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;padding-top:4px;';
		const hint = document.createElement('span');
		hint.style.cssText = 'font-size:11.5px;color:#9ca3af;';
		hint.textContent = '之后可随时在插件设置点击「使用引导」重新打开';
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

		card.append(head, steps, linksRow, footer);
		overlay.appendChild(card);
		document.body.appendChild(overlay);
		return true;
	};

	const SERVER_HEARTBEAT_INTERVAL_MS = 25000;
	let lastHeartbeatAt = 0;

	const sendServerHeartbeat = async (force = false) => {
		if (!isEnabled()) return false;
		const now = Date.now();
		if (!force && now - lastHeartbeatAt < 10000) return false;
		lastHeartbeatAt = now;
		try {
			const healthUrl = getEndpoint().replace(/\/line$/, '/health')
				+ `?pluginVersion=${encodeURIComponent(PLUGIN_VERSION)}&apiVersion=${encodeURIComponent(API_VERSION)}`;
			const res = await fetch(healthUrl, { cache: 'no-store' });
			if (!res || !res.ok) return false;
			const data = await res.json();
			lastServerCompat = evaluateServerCompat(data);
			return true;
		} catch (_) {
			return false;
		}
	};

	window.rnpLyricAlignerBridge = {
		version: PLUGIN_VERSION,
		apiVersion: API_VERSION,
		minServerVersion: MIN_SERVER_VERSION,
		compareSemver,
		evaluateServerCompat,
		getCompatibility: () => lastServerCompat,
		sendServerHeartbeat,
		alignLyrics,
		notifyExternalWordLyrics,
		getPriorityOrder,
		setPriorityOrder,
		showWelcomeModal,
		predictLineAlignment,
		isMetadataLyricLine,
		isRapLine,
		detectSongLanguage,
		injectYrcIntoApiResponse,
		parseTtmlToYrcPayload,
		fetchAmllTtmlLyrics,
		clearLegacyCache,
		getCacheStats,
		clearCache: () => {
			stopStream();
			cancelPrealign();
			showStatus('缓存已清空');
			songYrcCache.clear();
			amllTtmlCache.clear();
			for (const key of Object.keys(localStorage)) {
				if (key.startsWith(STORAGE_PREFIX + 'timing-')) localStorage.removeItem(key);
			}
			cachedToken = '';
			cachedTokenPath = '';
			serverUnavailableUntil = 0;
		},
	};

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

	if (typeof plugin !== 'undefined' && typeof window?.setTimeout === 'function') {
		window.setTimeout(() => {
			sendServerHeartbeat(true);
		}, 1500);
		if (typeof window?.setInterval === 'function') {
			window.setInterval(() => {
				if (typeof document === 'undefined' || !document.hidden) {
					sendServerHeartbeat(false);
				}
			}, SERVER_HEARTBEAT_INTERVAL_MS);
		}
		if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
			document.addEventListener('visibilitychange', () => {
				if (!document.hidden) sendServerHeartbeat(false);
			});
		}
	}

	if (typeof plugin !== 'undefined' && typeof plugin?.onConfig === 'function') {
		plugin.onConfig(() => {
			const wrap = document.createElement('div');
			wrap.className = 'hfa-cfg';

			const style = document.createElement('style');
			style.textContent = `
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
				.hfa-badge.off {
					background: rgba(255, 59, 48, 0.15);
					border-color: transparent;
					color: var(--hfa-accent);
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
			`;
			wrap.appendChild(style);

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
			const healthBadge = document.createElement('span');
			healthBadge.className = 'hfa-badge';
			healthBadge.textContent = '检测服务中…';
			titleWrap.append(titleEl, verBadge, healthBadge);

			const headerActions = document.createElement('div');
			headerActions.className = 'hfa-actions';
			const guideBtn = document.createElement('button');
			guideBtn.type = 'button';
			guideBtn.className = 'hfa-btn';
			guideBtn.textContent = '使用引导';
			guideBtn.addEventListener('click', () => showWelcomeModal(true));
			const repoBtn = document.createElement('button');
			repoBtn.type = 'button';
			repoBtn.className = 'hfa-btn';
			repoBtn.textContent = '开源仓库';
			repoBtn.addEventListener('click', () => openExternalUrl('https://github.com/SUlTlUS/LyricAligner'));
			const issueBtn = document.createElement('button');
			issueBtn.type = 'button';
			issueBtn.className = 'hfa-btn';
			issueBtn.textContent = '问题反馈';
			issueBtn.addEventListener('click', () => openExternalUrl('https://github.com/SUlTlUS/LyricAligner/issues'));
			const openUiBtn = document.createElement('button');
			openUiBtn.type = 'button';
			openUiBtn.className = 'hfa-btn';
			openUiBtn.textContent = '打开服务端页面';
			openUiBtn.addEventListener('click', () => {
				openExternalUrl(getEndpoint().replace(/\/line$/, '/'));
			});
			headerActions.append(guideBtn, repoBtn, issueBtn, openUiBtn);
			header.append(titleWrap, headerActions);
			wrap.appendChild(header);

			// Two-column card grid
			const cols = document.createElement('div');
			cols.className = 'hfa-cols';

			// Left column: Core features
			const coreGroup = document.createElement('div');
			coreGroup.className = 'hfa-group';
			const coreTitle = document.createElement('div');
			coreTitle.className = 'hfa-group-title';
			coreTitle.textContent = '核心功能';
			coreGroup.appendChild(coreTitle);

			coreGroup.appendChild(makeToggleCard(
				'启用逐字歌词生成',
				'音素预测生成时，可以连接本地服务端模型生成更准确的逐字歌词。第二次播放时直接使用缓存的歌词。',
				isEnabled(),
				(checked) => {
					writeSetting('enabled', checked);
					stopStream();
					serverUnavailableUntil = 0;
					document.dispatchEvent(new Event('rnp-lyric-format-changed'));
				}
			));
			coreGroup.appendChild(makeToggleCard(
				'队列下一首本地歌曲后台预对齐',
				'播放空闲时，本地服务端模型预先分析队列中下一首未加密本地音频。',
				prealignNextEnabled(),
				(checked) => {
					writeSetting('prealign-next', checked);
					if (!checked) cancelPrealign();
				}
			));
			coreGroup.appendChild(makeToggleCard(
				'拦截网易云底层歌词 API（通用模式）',
				'直接向网易云歌词接口注入逐字时间轴，第三方歌词插件可生效（切歌后生效）。',
				interceptApiEnabled(),
				(checked) => {
					writeSetting('intercept-api', checked);
					if (!checked) {
						activeInterceptSongId = '';
						activeInterceptAbort?.abort();
						activeInterceptAbort = null;
					}
					document.dispatchEvent(new Event('rnp-lyric-format-changed'));
				}
			));
			coreGroup.appendChild(makeToggleCard(
				'输出原版 AMLL 歌词（不降级对唱）',
				'默认自动将 AMLL 对唱歌词降级合并为普通逐字歌词，兼容不支持左右对唱的插件；开启后保留 AMLL 原始分段与对唱/多译文信息。',
				amllRawOutputEnabled(),
				(checked) => {
					writeSetting('amll-raw-output', checked);
					amllTtmlCache.clear();
					document.dispatchEvent(new Event('rnp-lyric-format-changed'));
				}
			));

			// Configurable priority order card
			const prioCard = document.createElement('div');
			prioCard.className = 'hfa-card col';
			const prioHead = document.createElement('div');
			prioHead.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;';
			const prioTitle = document.createElement('div');
			prioTitle.className = 'hfa-card-title';
			prioTitle.textContent = '逐字歌词来源优先级';
			const prioResetBtn = document.createElement('button');
			prioResetBtn.type = 'button';
			prioResetBtn.className = 'hfa-btn';
			prioResetBtn.style.cssText = 'padding:3px 9px;font-size:11.5px;';
			prioResetBtn.textContent = '恢复默认';
			prioHead.append(prioTitle, prioResetBtn);
			const prioDesc = document.createElement('div');
			prioDesc.className = 'hfa-card-desc';
			prioDesc.textContent = '按从上到下的顺序选择逐字歌词来源，排在前面的命中后不再调用后面的来源。';
			const prioList = document.createElement('div');
			prioList.style.cssText = 'display:flex;flex-direction:column;gap:6px;width:100%;margin-top:4px;';
			const renderPriorityList = () => {
				const order = getPriorityOrder();
				prioList.innerHTML = '';
				order.forEach((key, idx) => {
					const row = document.createElement('div');
					row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border-radius:8px;background:rgba(127,134,148,0.12);border:1px solid var(--hfa-border);';
					const label = document.createElement('span');
					label.style.cssText = 'font-size:12.5px;font-weight:600;';
					label.textContent = `${idx + 1}. ${PRIORITY_LABELS[key] || key}`;
					const controls = document.createElement('div');
					controls.style.cssText = 'display:flex;gap:4px;';
					const upBtn = document.createElement('button');
					upBtn.type = 'button';
					upBtn.className = 'hfa-btn';
					upBtn.style.cssText = 'padding:2px 8px;font-size:11.5px;';
					upBtn.textContent = '↑';
					upBtn.disabled = idx === 0;
					upBtn.addEventListener('click', () => {
						if (idx === 0) return;
						const next = [...order];
						[next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
						setPriorityOrder(next);
						renderPriorityList();
					});
					const downBtn = document.createElement('button');
					downBtn.type = 'button';
					downBtn.className = 'hfa-btn';
					downBtn.style.cssText = 'padding:2px 8px;font-size:11.5px;';
					downBtn.textContent = '↓';
					downBtn.disabled = idx === order.length - 1;
					downBtn.addEventListener('click', () => {
						if (idx >= order.length - 1) return;
						const next = [...order];
						[next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
						setPriorityOrder(next);
						renderPriorityList();
					});
					controls.append(upBtn, downBtn);
					row.append(label, controls);
					prioList.appendChild(row);
				});
			};
			prioResetBtn.addEventListener('click', () => {
				setPriorityOrder(DEFAULT_PRIORITY_ORDER);
				renderPriorityList();
			});
			renderPriorityList();
			prioCard.append(prioHead, prioDesc, prioList);
			coreGroup.appendChild(prioCard);

			// Engine selector & vocal separation synced with local server /api/config
			const engineCard = document.createElement('div');
			engineCard.className = 'hfa-card col';
			const engineTitle = document.createElement('div');
			engineTitle.className = 'hfa-card-title';
			engineTitle.textContent = '主对齐引擎';
			const engineDesc = document.createElement('div');
			engineDesc.className = 'hfa-card-desc';
			engineDesc.textContent = '自动模式按语种与语速在 HubertFA / SOFA / Sherpa-ONNX / WhisperX 间切换。';
			const engineSelect = document.createElement('select');
			engineSelect.className = 'hfa-input';
			for (const [val, label, isDisabled] of [
				['auto', '自动路由（推荐）', false],
				['hubertfa', 'HubertFA', false],
				['sofa', 'SOFA（实验性）', true],
				['sherpa', 'Sherpa-ONNX（实验性）', true],
				['whisperx', 'WhisperX（计划支持）', true],
			]) {
				const opt = document.createElement('option');
				opt.value = val;
				opt.textContent = label;
				if (isDisabled) opt.disabled = true;
				engineSelect.appendChild(opt);
			}
			const pushServerConfig = (patch) => {
				const cfgUrl = getEndpoint().replace(/\/line$/, '/api/config');
				fetch(cfgUrl, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json', ...clientVersionHeaders() },
					body: JSON.stringify(patch),
				})
					.then((r) => (r.ok ? r.json() : Promise.reject()))
					.then(() => showStatus('服务端引擎配置已更新'))
					.catch(() => showStatus('无法连接服务端，配置未同步'));
			};
			engineSelect.addEventListener('change', () => pushServerConfig({ engine: engineSelect.value }));
			engineCard.append(engineTitle, engineDesc, engineSelect);
			coreGroup.appendChild(engineCard);

			const vocalCard = makeToggleCard(
				'人声分离前置 (ONNX)',
				'对齐前提取人声以减少伴奏干扰；需自行下载 MDX-Net / Mel-Band-RoFormer 模型放入 models/vocal/。',
				false,
				(checked) => pushServerConfig({ vocalSeparation: checked })
			);
			const vocalCheckbox = vocalCard.querySelector('input[type="checkbox"]');
			coreGroup.appendChild(vocalCard);

			// Right column: Server & Cache
			const cacheGroup = document.createElement('div');
			cacheGroup.className = 'hfa-group';
			const cacheTitle = document.createElement('div');
			cacheTitle.className = 'hfa-group-title';
			cacheTitle.textContent = '服务与缓存';
			cacheGroup.appendChild(cacheTitle);

			const statusCard = document.createElement('div');
			statusCard.className = 'hfa-card col';
			const statusBody = document.createElement('div');
			statusBody.className = 'hfa-card-body';
			const statusHeading = document.createElement('div');
			statusHeading.className = 'hfa-card-title';
			statusHeading.textContent = '当前状态';
			statusLabel = document.createElement('div');
			statusLabel.className = 'hfa-card-desc';
			statusLabel.textContent = status;
			const cacheStatsEl = document.createElement('div');
			cacheStatsEl.className = 'hfa-card-desc';
			const refreshCacheStats = () => {
				const s = getCacheStats();
				cacheStatsEl.textContent = `当前 ${TIMING_CACHE_VERSION}: ${s.current} 首 · 旧版缓存: ${s.legacy} 首`;
			};
			refreshCacheStats();
			statusBody.append(statusHeading, statusLabel, cacheStatsEl);
			statusCard.appendChild(statusBody);
			cacheGroup.appendChild(statusCard);

			const cacheCard = document.createElement('div');
			cacheCard.className = 'hfa-card col';
			const cacheBody = document.createElement('div');
			cacheBody.className = 'hfa-card-body';
			const cacheCardTitle = document.createElement('div');
			cacheCardTitle.className = 'hfa-card-title';
			cacheCardTitle.textContent = '歌词缓存';
			const cacheDesc = document.createElement('div');
			cacheDesc.className = 'hfa-card-desc';
			cacheDesc.textContent = '新版生成后会自动替换对应旧缓存，也可在此手动清理旧版条目。';
			cacheBody.append(cacheCardTitle, cacheDesc);

			const actionRow = document.createElement('div');
			actionRow.className = 'hfa-actions';
			const clearLegacyBtn = document.createElement('button');
			clearLegacyBtn.type = 'button';
			clearLegacyBtn.className = 'hfa-btn primary';
			clearLegacyBtn.textContent = '清除旧版缓存';
			clearLegacyBtn.addEventListener('click', () => {
				const removed = clearLegacyCache();
				refreshCacheStats();
				showStatus(removed > 0 ? `已清除 ${removed} 条旧版缓存` : '没有可清除的旧版缓存');
			});
			const clearAllBtn = document.createElement('button');
			clearAllBtn.type = 'button';
			clearAllBtn.className = 'hfa-btn';
			clearAllBtn.textContent = '清空全部缓存';
			clearAllBtn.addEventListener('click', () => {
				window.rnpLyricAlignerBridge.clearCache();
				refreshCacheStats();
				document.dispatchEvent(new Event('rnp-lyric-format-changed'));
			});
			actionRow.append(clearLegacyBtn, clearAllBtn);
			cacheCard.append(cacheBody, actionRow);
			cacheGroup.appendChild(cacheCard);

			cols.append(coreGroup, cacheGroup);
			wrap.appendChild(cols);

			// Collapsible Advanced settings
			const details = document.createElement('details');
			details.className = 'hfa-details';
			const summary = document.createElement('summary');
			summary.textContent = '高级设置';
			const advBody = document.createElement('div');
			advBody.className = 'hfa-details-body';

			const endpointLabel = document.createElement('label');
			endpointLabel.className = 'hfa-field';
			endpointLabel.textContent = '服务地址';
			const endpointInput = document.createElement('input');
			endpointInput.type = 'text';
			endpointInput.className = 'hfa-input';
			endpointInput.value = getEndpoint();
			endpointInput.addEventListener('change', () => {
				writeSetting('endpoint', endpointInput.value.trim() || DEFAULT_ENDPOINT);
				serverUnavailableUntil = 0;
				probeHealth();
			});
			endpointLabel.appendChild(endpointInput);

			const keyLabel = document.createElement('label');
			keyLabel.className = 'hfa-field';
			keyLabel.textContent = '密钥文件路径（可选，网易云内默认自动认证）';
			const keyInput = document.createElement('input');
			keyInput.type = 'text';
			keyInput.className = 'hfa-input';
			keyInput.value = readSetting('key-path', '');
			keyInput.placeholder = '留空自动认证（仅非网易云环境需填写 rnp.key 路径）';
			keyInput.addEventListener('change', () => {
				writeSetting('key-path', keyInput.value.trim());
				cachedToken = '';
				cachedTokenPath = '';
			});
			keyLabel.appendChild(keyInput);

			advBody.append(endpointLabel, keyLabel);
			details.append(summary, advBody);
			wrap.appendChild(details);

			const probeHealth = () => {
				const healthUrl = getEndpoint().replace(/\/line$/, '/health')
					+ `?pluginVersion=${encodeURIComponent(PLUGIN_VERSION)}&apiVersion=${encodeURIComponent(API_VERSION)}`;
				const cfgUrl = getEndpoint().replace(/\/line$/, '/api/config');
				fetch(healthUrl, { cache: 'no-store' })
					.then((r) => (r.ok ? r.json() : Promise.reject()))
					.then((d) => {
						const compat = evaluateServerCompat(d);
						lastServerCompat = compat;
						if (compat.level === 'incompatible') {
							healthBadge.className = 'hfa-badge off';
							healthBadge.textContent = `版本不兼容 · ${compat.reason}`;
							healthBadge.title = compat.reason;
							showStatus(compat.reason);
						} else if (compat.level === 'warn') {
							healthBadge.className = 'hfa-badge';
							healthBadge.textContent = `服务在线（旧版）· Align v${d.alignVersion || '?'}`;
							healthBadge.title = compat.reason;
						} else {
							healthBadge.className = 'hfa-badge ok';
							healthBadge.textContent = `服务在线 · v${compat.serverVersion || '?'} · API v${compat.apiVersion ?? '?'} · Align v${d.alignVersion || '?'}`;
							healthBadge.title = '';
						}
						return fetch(cfgUrl, { cache: 'no-store' })
							.then((r) => (r.ok ? r.json() : null))
							.then((cfgData) => {
								const c = cfgData?.engineConfig;
								if (!c) return;
								engineSelect.value = c.engine || 'auto';
								if (vocalCheckbox) vocalCheckbox.checked = Boolean(c.vocalSeparation);
							})
							.catch(() => {});
					})
					.catch(() => {
						healthBadge.className = 'hfa-badge off';
						healthBadge.textContent = '服务未连接';
					});
			};
			probeHealth();

			return wrap;
		});
	}
})();
