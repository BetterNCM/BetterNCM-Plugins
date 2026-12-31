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
					const lineStart = (firstStart >= lineTime && firstStart - lineTime <= 250) ? lineTime : firstStart;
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

	const PLUGIN_VERSION = '0.4.4';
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
	const crossPlatformEnabled = () => readSetting('cross-platform-enabled', 'true') !== 'false';
	const autoBestLyricsEnabled = () => readSetting('auto-best-lyrics', 'true') !== 'false';
	const enSyllablesEnabled = () => true;
	const autoLaunchServerEnabled = () => readSetting('auto-launch-server', 'false') === 'true';
	const followNcmExitEnabled = () => readSetting('follow-ncm-exit', 'true') !== 'false';
	const hideServerTrayEnabled = () => readSetting('hide-server-tray', 'false') === 'true';
	const getServerExePath = () => String(readSetting('server-exe-path', '') || '').trim();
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
		prealignNext: prealignNextEnabled(),
		autoLaunchServer: autoLaunchServerEnabled(),
		followNcmExit: followNcmExitEnabled(),
		hideServerTray: hideServerTrayEnabled(),
		endpoint: getEndpoint(),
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
		skippedWordLyricSongs.clear();
		activeInterceptSongId = '';
		activeInterceptAbort?.abort();
		activeInterceptAbort = null;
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
		skippedWordLyricSongs.clear();
		activeInterceptSongId = '';
		activeInterceptAbort?.abort();
		activeInterceptAbort = null;
		emitLyricAlignerEvent(LA_EVENTS.CONFIG_CHANGED, {
			key: 'priorityOrder',
			value: normalized,
			shouldReloadLyrics: true,
			config: getPublicConfig(),
		});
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
				const enSylTag = enSyllablesEnabled() ? ':ensyl' : ':enword';
				const nextCacheKey = `${next.path}::${fp}${enSylTag}`;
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
						body: JSON.stringify({ path: next.path, start: line.time, length: len, text, lang, enSyllables: enSyllablesEnabled() }),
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

	const saveTimings = (key, aligned, legacyKeys = [], meta = null) => {
		try {
			const keys = Object.keys(localStorage).filter(k => k.startsWith(timingPrefix) && k !== key);
			while (keys.length >= MAX_SONG_YRC_CACHE) localStorage.removeItem(keys.shift());
			const envelope = {
				version: TIMING_CACHE_VERSION,
				pluginVersion: PLUGIN_VERSION,
				alignVersion: serverAlignVersion || 'unknown',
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
			localStorage.setItem(key, JSON.stringify(envelope));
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
			const keys = [];
			for (const k of Object.keys(localStorage)) {
				if (k !== excludeKey && k.startsWith(songPrefix)) keys.push(k);
			}
			for (const k of keys) {
				try {
					const parsed = parseTimingEntries(localStorage.getItem(k));
					if (!parsed || parsed.version !== TIMING_CACHE_VERSION) continue;
					if (serverAlignVersion && parsed.alignVersion && parsed.alignVersion !== serverAlignVersion) continue;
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
						if (bestJob) matched.set(bestJob.idx, row);
					}
				} catch (_) { /* ignore damaged entry */ }
			}
		} catch (_) { /* ignore storage enumeration errors */ }
		return matched;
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
		if (!isEnabled()) {
			stopStream();
			cancelPrealign();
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
				stopStream();
				return null;
			}
			if (!rawLyrics && Array.isArray(lines)
				&& lines.some((l) => Array.isArray(l?.dynamicLyric) && l.dynamicLyric.length > 1)) {
				stopStream();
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
				stopStream();
				return null;
			}
			if (winner?.sourceKey === 'amll' && winner.payload?.yrc?.lyric) {
				stopStream();
				cancelPrealign();
				notifyExternalWordLyrics(songIdStr, 'AMLL TTML DB');
				const hasExistingT = Boolean((typeof rawLyrics?.tlyric === 'string' ? rawLyrics.tlyric : rawLyrics?.tlyric?.lyric)?.trim());
				const hasExistingR = Boolean((typeof rawLyrics?.romalrc === 'string' ? rawLyrics.romalrc : rawLyrics?.romalrc?.lyric)?.trim());
				const emitPayload = {
					yrc: winner.payload.yrc,
					...(winner.payload.lrc?.lyric ? { lrc: winner.payload.lrc } : {}),
					...(!hasExistingT && winner.payload.tlyric?.lyric ? { tlyric: winner.payload.tlyric } : {}),
					...(!hasExistingR && winner.payload.romalrc?.lyric ? { romalrc: winner.payload.romalrc } : {}),
					...(winner.payload.amllRaw ? { amllRaw: winner.payload.amllRaw } : {}),
					source: winner.payload.source || { name: 'AMLL TTML DB' },
				};
				showStatus('自动选择最佳歌词：AMLL TTML DB');
				emitUpdate(emitPayload);
				return emitPayload;
			}
			if ((winner?.sourceKey === 'kugou' || winner?.sourceKey === 'qq') && winner.payload?.yrc?.lyric) {
				stopStream();
				cancelPrealign();
				const srcName = winner.payload.source?.name || winner.sourceKey;
				if (songIdStr) notifyExternalWordLyrics(songIdStr, srcName);
				const hasExistingT = Boolean((typeof rawLyrics?.tlyric === 'string' ? rawLyrics.tlyric : rawLyrics?.tlyric?.lyric)?.trim());
				const hasExistingR = Boolean((typeof rawLyrics?.romalrc === 'string' ? rawLyrics.romalrc : rawLyrics?.romalrc?.lyric)?.trim());
				const emitPayload = {
					yrc: winner.payload.yrc,
					...(winner.payload.lrc?.lyric ? { lrc: winner.payload.lrc } : {}),
					...(!hasExistingT && winner.payload.tlyric?.lyric ? { tlyric: winner.payload.tlyric } : {}),
					...(!hasExistingR && winner.payload.romalrc?.lyric ? { romalrc: winner.payload.romalrc } : {}),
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
					stopStream();
					return null;
				}
				if (isAmllSrc && prioOrder.indexOf('amll') >= 0 && prioOrder.indexOf('amll') < alignerRank) {
					stopStream();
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
				stopStream();
				return null;
			}
		}
		if (!useAutoBest && !_fromIntercept && alignerRank > 0) {
			const preSources = prioOrder.slice(0, alignerRank);
			for (const src of preSources) {
				if (signal?.aborted) return null;
				if (src === 'official') {
					if (hasOffYrc) {
						stopStream();
						return null;
					}
				} else if (src === 'amll') {
					if (isAmllSrc) {
						stopStream();
						return null;
					}
					if (amllEnabled() && /^[1-9]\d*$/.test(songIdStr)) {
						const amllPayload = await fetchAmllTtmlLyrics(songIdStr, { signal });
						if (signal?.aborted) return null;
						if (amllPayload?.yrc?.lyric) {
							stopStream();
							cancelPrealign();
							notifyExternalWordLyrics(songIdStr, 'AMLL TTML DB');
							const hasExistingT = Boolean((typeof rawLyrics?.tlyric === 'string' ? rawLyrics.tlyric : rawLyrics?.tlyric?.lyric)?.trim());
							const hasExistingR = Boolean((typeof rawLyrics?.romalrc === 'string' ? rawLyrics.romalrc : rawLyrics?.romalrc?.lyric)?.trim());
							const emitPayload = {
								yrc: amllPayload.yrc,
								...(amllPayload.lrc?.lyric ? { lrc: amllPayload.lrc } : {}),
								...(!hasExistingT && amllPayload.tlyric?.lyric ? { tlyric: amllPayload.tlyric } : {}),
								...(!hasExistingR && amllPayload.romalrc?.lyric ? { romalrc: amllPayload.romalrc } : {}),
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
							stopStream();
							cancelPrealign();
							if (songIdStr) notifyExternalWordLyrics(songIdStr, extPayload.source?.name || src);
							const hasExistingT = Boolean((typeof rawLyrics?.tlyric === 'string' ? rawLyrics.tlyric : rawLyrics?.tlyric?.lyric)?.trim());
							const hasExistingR = Boolean((typeof rawLyrics?.romalrc === 'string' ? rawLyrics.romalrc : rawLyrics?.romalrc?.lyric)?.trim());
							const emitPayload = {
								yrc: extPayload.yrc,
								...(extPayload.lrc?.lyric ? { lrc: extPayload.lrc } : {}),
								...(!hasExistingT && extPayload.tlyric?.lyric ? { tlyric: extPayload.tlyric } : {}),
								...(!hasExistingR && extPayload.romalrc?.lyric ? { romalrc: extPayload.romalrc } : {}),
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
		const enSylTag = enSyllablesEnabled() ? ':ensyl' : ':enword';
		const cacheKey = `${audioPath}::${fingerprint}${enSylTag}`;
		if (!online && songYrcCache.has(cacheKey)) {
			const cachedYrc = songYrcCache.get(cacheKey);
			songYrcCache.delete(cacheKey);
			songYrcCache.set(cacheKey, cachedYrc);
			const payload = { yrc: { lyric: cachedYrc }, source: { name: 'LyricAligner(模型)', externalAligner: true } };
			emitUpdate(payload);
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
		const localTempos = estimateLocalTempos(jobs, songLang);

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
							msPerWeight: localTempos.get(job.idx) ?? songMsPerWeight,
						});
						if (predicted.length) predictedByIndex.set(job.idx, predicted);
					}
				}
			}
			emitProgress(true);
			if (alignedByIndex.size === jobs.length) {
				showStatus('已从缓存载入 ' + jobs.length + ' 行');
				syncPluginCacheToServer();
				scheduleNextLocalPrealign(getEndpoint(), getKeyPath(), '');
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
						body: JSON.stringify({ lang: 'ja', lines: jaNoRomaLines, enSyllables: enSyllablesEnabled() }),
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
					const tryEnvelopeCalibrate = () => {
						if (!current() || signal?.aborted) return;
						if (alignedByIndex.has(idx) || reusedByIndex.has(idx) || legacyByIndex.has(idx)) return;
						const baseSpans = predictedByIndex.get(idx);
						if (!baseSpans || !samples) return;
						const calibrated = calibrateLineWithAudioEnvelope(samples, body.start, body.length, baseSpans);
						if (calibrated && calibrated.length) {
							predictedByIndex.set(idx, calibrated);
							const srcJob = jobsByIndex.get(idx);
							if (srcJob && normalizeLyricKey(srcJob.text).length >= 2) {
								for (const other of jobs) {
									if (other.idx === idx || alignedByIndex.has(other.idx) || reusedByIndex.has(other.idx) || legacyByIndex.has(other.idx)) continue;
									if (other.text !== srcJob.text) continue;
									const projected = projectChorusTemplate(srcJob, calibrated, other);
									if (projected && projected.length) predictedByIndex.set(other.idx, projected);
								}
							}
							emitProgress(false);
						}
					};
					if (Date.now() < serverUnavailableUntil) {
						tryEnvelopeCalibrate();
						return;
					}
					let response;
					try {
						response = await requestLine({
							...body,
							enSyllables: enSyllablesEnabled(),
							isRap: isRapLine(body.text, body.length),
							songId: String(songId || ''),
							songName,
							artist,
							totalLines: jobs.length,
							lineIdx: idx,
						}, samples);
					} catch (_) {
						if (!signal?.aborted) serverUnavailableUntil = Date.now() + SERVER_COOLDOWN_MS;
						tryEnvelopeCalibrate();
						return;
					}
					if (!current()) return;
					if (!response.ok) {
						tryEnvelopeCalibrate();
						return showStatus('本机对齐服务返回 HTTP ' + response.status);
					}
					const result = await response.json();
					if (!current() || signal?.aborted || !Array.isArray(result) || !result.length) return;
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
					syncPluginCacheToServer();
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
					enSyllables: enSyllablesEnabled(),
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
			emitUpdate(payload);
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
		if (removed > 0) {
			syncPluginCacheToServer({ force: true });
			emitLyricAlignerEvent(LA_EVENTS.CACHE_CLEARED, {
				scope: 'legacy',
				removed,
				shouldReloadLyrics: true,
			});
		}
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
								if (other.text !== job.text) continue;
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
		let tlyric = null;
		let romalrc = null;

		for (const rawLine of lines) {
			const line = rawLine.trim();
			if (!line) continue;
			const langMatch = line.match(/^\[language:([^\]]+)\]$/i);
			if (langMatch) {
				try {
					const jsonStr = decodeUtf8Bytes(decodeBase64Bytes(langMatch[1].trim()));
					const langObj = JSON.parse(jsonStr);
					const items = Array.isArray(langObj?.content) ? langObj.content : [];
					for (const item of items) {
						const rows = Array.isArray(item?.lyricContent) ? item.lyricContent : [];
						if (!rows.length) continue;
						const built = [];
						for (let i = 0; i < rows.length; i++) {
							const cells = Array.isArray(rows[i]) ? rows[i] : [rows[i]];
							const txt = cells.map((c) => String(c ?? '')).join('').trim();
							if (!txt || i >= lineStarts.length) continue;
							built.push(`${formatLrcTimestamp(lineStarts[i])}${txt}`);
						}
						if (built.length > 0) {
							if (Number(item?.type) === 1 && !tlyric) tlyric = { version: 1, lyric: built.join('\n') };
							else if (Number(item?.type) === 0 && !romalrc) romalrc = { version: 1, lyric: built.join('\n') };
						}
					}
				} catch (_) {}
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
		const cleanTrans = String(transText ?? '').trim();
		const cleanRoma = String(romaText ?? '').trim();
		return {
			yrc: { version: 1, lyric: yrcLines.join('\n') },
			...(lrcLines.length > 0 ? { lrc: { version: 1, lyric: lrcLines.join('\n') } } : {}),
			...(cleanTrans ? { tlyric: { version: 1, lyric: cleanTrans } } : {}),
			...(cleanRoma ? { romalrc: { version: 1, lyric: cleanRoma } } : {}),
			source: { name: 'QQ QRC', externalAligner: true },
		};
	};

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
		const playingId = playing?.resourceTrackId
			|| playing?.onlineResourceId
			|| playing?.curPlaying?.track?.id
			|| playing?.curPlaying?.id
			|| playing?.originFromTrack?.lrcid
			|| playing?.originFromTrack?.track?.tid
			|| track?.id;
		const idMatches = !songId || !playingId || String(playingId) === String(songId);

		const title = String(
			(idMatches ? (track?.name || track?.title || playing?.resourceName || playing?.title) : '')
			|| rawLyrics?.songName
			|| rawLyrics?.title
			|| ''
		).trim();

		let artists = [];
		if (idMatches && track) {
			if (Array.isArray(track.artists)) {
				artists = track.artists.map((a) => (typeof a === 'string' ? a : (a?.name || ''))).filter(Boolean);
			} else if (Array.isArray(track.ar)) {
				artists = track.ar.map((a) => a?.name || '').filter(Boolean);
			} else if (Array.isArray(track.singers)) {
				artists = track.singers.map((a) => (typeof a === 'string' ? a : (a?.name || ''))).filter(Boolean);
			} else if (typeof track.artist === 'string' && track.artist.trim()) {
				artists = [track.artist.trim()];
			}
		}
		if (!artists.length && Array.isArray(rawLyrics?.artists)) {
			artists = rawLyrics.artists.map((a) => String(a || '').trim()).filter(Boolean);
		}
		const msCandidate = idMatches
			? (track?.duration || track?.dt || playing?.resourceDuration || 0)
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
			if (!fn) {
				return { source: 'aligner', status: 'warn', label: '仅音素（未连服务）', detail: '本地服务端未运行，自动使用前端音素预测' };
			}
			const t0 = Date.now();
			try {
				const healthUrl = getEndpoint().replace(/\/line$/, '/health')
					+ `?pluginVersion=${encodeURIComponent(PLUGIN_VERSION)}&apiVersion=${encodeURIComponent(API_VERSION)}`;
				const res = await fetchWithTimeout(fn, healthUrl, { method: 'GET', cache: 'no-store' }, signal, Math.min(timeoutMs, 2500));
				const latencyMs = Math.max(0, Date.now() - t0);
				if (res?.ok) {
					const data = await res.json();
					if (data?.ok) {
						const compat = evaluateServerCompat(data);
						if (compat.level === 'incompatible') {
							return {
								source: 'aligner',
								status: 'warn',
								label: '仅音素（版本不兼容）',
								latencyMs,
								detail: compat.reason,
							};
						}
						return {
							source: 'aligner',
							status: 'ok',
							label: `模型可用 · ${latencyMs}ms`,
							latencyMs,
							detail: `服务 v${compat.serverVersion || '?'} · Align v${data.alignVersion || '?'}`,
						};
					}
				}
			} catch (_) {
				// Fall through to warn state below.
			}
			return {
				source: 'aligner',
				status: 'warn',
				label: '仅音素（未连服务）',
				detail: '本地服务端未运行，自动使用前端音素预测',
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

	const mergeExternalWordPayloadIntoApiResponse = (data, payload, { allowOverrideOfficial = false } = {}) => {
		if (!data || typeof data !== 'object' || !payload?.yrc?.lyric) {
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
		const patched = {
			...data,
			yrc: isPlainCloud ? payload.yrc.lyric : { version: 1, lyric: payload.yrc.lyric },
			...(!hasLrc && payload.lrc?.lyric ? { lrc: isPlainCloud ? payload.lrc.lyric : payload.lrc } : {}),
			...(!hasTlyric && payload.tlyric?.lyric ? { tlyric: isPlainCloud ? payload.tlyric.lyric : payload.tlyric } : {}),
			...(!hasRoma && payload.romalrc?.lyric ? { romalrc: isPlainCloud ? payload.romalrc.lyric : payload.romalrc } : {}),
			source: payload.source || { name: 'External', externalAligner: true },
		};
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
		const hasLrc = Boolean((isPlainCloud ? data.lrc : data?.lrc?.lyric)?.trim());
		const hasTlyric = Boolean((typeof data.tlyric === 'string' ? data.tlyric : data?.tlyric?.lyric)?.trim()
			|| data?.ytlrc?.lyric?.trim() || data?.ttlrc?.lyric?.trim());
		const hasRoma = Boolean((typeof data.romalrc === 'string' ? data.romalrc : data?.romalrc?.lyric)?.trim()
			|| data?.yromalrc?.lyric?.trim());
		const useAmllTlyric = Boolean(amllPayload.tlyric?.lyric) && !hasTlyric;
		const useAmllRoma = Boolean(amllPayload.romalrc?.lyric) && !hasRoma;
		const patched = {
			...data,
			yrc: isPlainCloud ? amllPayload.yrc.lyric : { version: 1, lyric: amllPayload.yrc.lyric },
			...(!hasLrc && amllPayload.lrc?.lyric ? { lrc: isPlainCloud ? amllPayload.lrc.lyric : amllPayload.lrc } : {}),
			...(useAmllTlyric ? { tlyric: isPlainCloud ? amllPayload.tlyric.lyric : amllPayload.tlyric } : {}),
			...(useAmllRoma ? { romalrc: isPlainCloud ? amllPayload.romalrc.lyric : amllPayload.romalrc } : {}),
			...(amllPayload.amllRaw ? { amllRaw: amllPayload.amllRaw } : {}),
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
			makeStep(1, '开箱即用', '默认开启「自动使用最佳歌词」，自动在网易云、AMLLDB、QQ 音乐、酷狗音乐间匹配最佳逐字歌词（可自定义匹配优先级并检测歌词源可用性）；无现成逐字歌词时自动使用纯前端音素预测，支持通用模式 API 注入与对唱歌词双版本兼容。'),
			makeStep(2, '服务端高精度对齐（可选）', '启动 LyricAlignerServer 并在控制台一键导入或下载推理模型，播放时自动生成逐字歌词；模型缓存统一保存在插件本地，服务端启动后直接读取。'),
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

	let lastSyncedCacheSig = '';

	const buildPluginCacheSnapshot = () => {
		const songs = [];
		const keyIdRe = new RegExp('^' + STORAGE_PREFIX.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + 'timing-v\\d+-([^-]+)-');
		try {
			for (const k of Object.keys(localStorage)) {
				if (!k.startsWith(STORAGE_PREFIX + 'timing-')) continue;
				const raw = localStorage.getItem(k);
				if (!raw) continue;
				let parsed;
				try { parsed = JSON.parse(raw); } catch (_) { continue; }
				const entries = Array.isArray(parsed)
					? parsed
					: (parsed && typeof parsed === 'object' && Array.isArray(parsed.entries) ? parsed.entries : null);
				if (!entries) continue;
				const idMatch = k.match(keyIdRe);
				const songId = String(parsed?.songId || (idMatch ? idMatch[1] : '') || '');
				const lineTexts = (parsed?.lineTexts && typeof parsed.lineTexts === 'object') ? parsed.lineTexts : {};
				const updatedMs = Number(parsed?.updatedAt) || 0;
				const updatedTs = updatedMs > 1e12 ? Math.floor(updatedMs / 1000) : Math.floor(updatedMs);
				const lines = [];
				for (const pair of entries) {
					if (!Array.isArray(pair) || pair.length < 2 || !Array.isArray(pair[1])) continue;
					const lineIdx = Number(pair[0]) || 0;
					const spans = pair[1];
					if (!spans.length) continue;
					const startMs = Math.max(0, Math.round(Number(spans[0]?.start_ms) || 0));
					const endMs = Math.max(startMs, Math.round(Number(spans[spans.length - 1]?.end_ms) || startMs));
					const lineText = String(lineTexts[lineIdx] ?? '');
					const tokens = spans.map((sp) => {
						const sc = Number(sp?.start_char) || 0;
						const ec = Number(sp?.end_char) || sc;
						return {
							text: lineText ? lineText.slice(sc, ec) : '',
							start_ms: Math.round(Number(sp?.start_ms) || 0),
							end_ms: Math.round(Number(sp?.end_ms) || 0),
							start_char: sc,
							end_char: ec,
						};
					});
					lines.push({
						idx: lineIdx,
						start: startMs,
						length: Math.max(0, endMs - startMs),
						text: lineText,
						tokens,
					});
				}
				songs.push({
					songKey: k,
					songId,
					songName: String(parsed?.songName || (songId ? `歌曲 ${songId}` : k)),
					artist: String(parsed?.artist || ''),
					mode: parsed?.mode === 'local' ? 'local' : 'online',
					lang: String(parsed?.lang || 'auto'),
					alignVersion: String(parsed?.alignVersion || ''),
					totalLines: Math.max(Number(parsed?.totalLines) || 0, lines.length),
					updatedTs,
					lines,
				});
			}
		} catch (_) { /* ignore storage enumeration errors */ }
		songs.sort((a, b) => (b.updatedTs || 0) - (a.updatedTs || 0));
		return songs.slice(0, MAX_SONG_YRC_CACHE);
	};

	const syncPluginCacheToServer = async ({ force = false, ackDeleteSeq = 0 } = {}) => {
		if (!isEnabled()) return false;
		const endpoint = getEndpoint();
		if (!/^http:\/\/127\.0\.0\.1:\d+\/line$/.test(endpoint)) return false;
		const songs = buildPluginCacheSnapshot();
		const sig = songs.map((s) => `${s.songKey}:${s.updatedTs}:${s.lines.length}`).join('|');
		if (!force && !ackDeleteSeq) {
			if (songs.length === 0 && lastSyncedCacheSig === '') return false;
			if (sig === lastSyncedCacheSig) return false;
		}
		try {
			const syncUrl = endpoint.replace(/\/line$/, '/api/plugin-cache/sync');
			const headers = { 'Content-Type': 'application/json', ...clientVersionHeaders() };
			if (cachedToken) headers['X-RNP-Key'] = cachedToken;
			const body = { songs };
			if (ackDeleteSeq > 0) body.ackDeleteSeq = ackDeleteSeq;
			const res = await fetch(syncUrl, {
				redirect: 'error',
				method: 'POST',
				headers,
				body: JSON.stringify(body),
			});
			if (res?.ok) {
				lastSyncedCacheSig = sig;
				return true;
			}
		} catch (_) { /* server offline */ }
		return false;
	};

	const SERVER_HEARTBEAT_INTERVAL_MS = 25000;
	let lastHeartbeatAt = 0;
	let lastAutoLaunchAt = 0;

	const buildServerLaunchCommand = () => {
		const args = [];
		if (hideServerTrayEnabled()) args.push('--no-tray');
		if (followNcmExitEnabled()) args.push('--follow-process', 'cloudmusic.exe');
		const argsStr = args.length ? ` ${args.join(' ')}` : '';
		const exePath = getServerExePath();
		if (exePath) {
			return `"${exePath}"${argsStr}`;
		}
		return `cmd /c start "" /b "%LOCALAPPDATA%\\LyricAlignerServer\\current\\LyricAlignerServer.exe"${argsStr}`;
	};

	const tryAutoLaunchServer = ({ force = false } = {}) => {
		if (!force && !autoLaunchServerEnabled()) return false;
		if (!isEnabled()) return false;
		const now = Date.now();
		if (!force && lastAutoLaunchAt > 0 && now - lastAutoLaunchAt < 60000) return false;
		if (typeof betterncm === 'undefined' || typeof betterncm?.app?.exec !== 'function') return false;
		const cmd = buildServerLaunchCommand();
		lastAutoLaunchAt = now;
		try {
			betterncm.app.exec(cmd, false, true);
			showStatus('正在自动启动本地对齐服务端…');
			return true;
		} catch (_) {
			return false;
		}
	};

	const serverHealthListeners = new Set();
	const notifyServerHealth = (data) => {
		for (const fn of serverHealthListeners) {
			try {
				fn(data);
			} catch (_) {}
		}
	};

	const sendServerHeartbeat = async (force = false) => {
		if (!isEnabled()) return false;
		const now = Date.now();
		if (!force && now - lastHeartbeatAt < 10000) return false;
		lastHeartbeatAt = now;
		try {
			const healthUrl = getEndpoint().replace(/\/line$/, '/health')
				+ `?pluginVersion=${encodeURIComponent(PLUGIN_VERSION)}&apiVersion=${encodeURIComponent(API_VERSION)}`;
			const res = await fetch(healthUrl, { cache: 'no-store' });
			if (!res || !res.ok) {
				notifyServerHealth(null);
				return false;
			}
			const data = await res.json();
			lastServerCompat = evaluateServerCompat(data);
			if (typeof data?.executablePath === 'string' && /\.exe$/i.test(data.executablePath.trim()) && !getServerExePath()) {
				writeSetting('server-exe-path', data.executablePath.trim());
			}
			notifyServerHealth(data);
			const pending = data?.pendingCacheDeletes;
			if (pending && Number(pending.seq) > 0) {
				try {
					if (pending.all) {
						songYrcCache.clear();
						for (const key of Object.keys(localStorage)) {
							if (key.startsWith(STORAGE_PREFIX + 'timing-')) localStorage.removeItem(key);
						}
					} else if (Array.isArray(pending.keys)) {
						for (const delKey of pending.keys) {
							if (delKey && String(delKey).startsWith(STORAGE_PREFIX + 'timing-')) {
								localStorage.removeItem(delKey);
							}
						}
					}
					lastSyncedCacheSig = '';
				} catch (_) {}
				emitLyricAlignerEvent(LA_EVENTS.CACHE_CLEARED, {
					scope: pending.all ? 'all' : 'keys',
					...(pending.all ? {} : { keys: Array.isArray(pending.keys) ? pending.keys : [] }),
					shouldReloadLyrics: true,
				});
				await syncPluginCacheToServer({ force: true, ackDeleteSeq: Number(pending.seq) });
			} else {
				await syncPluginCacheToServer();
			}
			return true;
		} catch (_) {
			notifyServerHealth(null);
			return false;
		}
	};

	window.rnpLyricAlignerBridge = {
		version: PLUGIN_VERSION,
		apiVersion: API_VERSION,
		minServerVersion: MIN_SERVER_VERSION,
		EVENTS: LA_EVENTS,
		getConfig: getPublicConfig,
		compareSemver,
		evaluateServerCompat,
		getCompatibility: () => lastServerCompat,
		sendServerHeartbeat,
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
		buildPluginCacheSnapshot,
		syncPluginCacheToServer,
		buildServerLaunchCommand,
		tryAutoLaunchServer,
		clearCache: () => {
			stopStream();
			cancelPrealign();
			showStatus('缓存已清空');
			songYrcCache.clear();
			amllTtmlCache.clear();
			externalPlatformCache.clear();
			for (const key of Object.keys(localStorage)) {
				if (key.startsWith(STORAGE_PREFIX + 'timing-')) localStorage.removeItem(key);
			}
			lastSyncedCacheSig = '';
			cachedToken = '';
			cachedTokenPath = '';
			serverUnavailableUntil = 0;
			syncPluginCacheToServer({ force: true });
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

	if (typeof plugin !== 'undefined' && typeof window?.setTimeout === 'function') {
		window.setTimeout(() => {
			sendServerHeartbeat(true).then((ok) => {
				if (!ok && autoLaunchServerEnabled()) {
					if (tryAutoLaunchServer()) {
						window.setTimeout(() => sendServerHeartbeat(true), 2500);
					}
				}
			});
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
			healthBadge.style.cursor = 'pointer';
			healthBadge.title = '点击立即刷新服务状态';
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

			// Left column: Plugin settings
			const pluginGroup = document.createElement('div');
			pluginGroup.className = 'hfa-group';
			const pluginTitle = document.createElement('div');
			pluginTitle.className = 'hfa-group-title';
			pluginTitle.textContent = '插件设置';
			pluginGroup.appendChild(pluginTitle);

			pluginGroup.appendChild(makeToggleCard(
				'启用 LyricAligner',
				'插件总开关。关闭后将停止所有逐字歌词检索、接口注入与本地对齐生成。',
				isEnabled(),
				(checked) => {
					writeSetting('enabled', checked);
					stopStream();
					if (!checked) {
						cancelPrealign();
						activeInterceptSongId = '';
						activeInterceptAbort?.abort();
						activeInterceptAbort = null;
					}
					serverUnavailableUntil = 0;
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
				'自动使用最佳歌词',
				'自动检索网易云、AMLLDB、QQ 和酷狗歌词，若存在完美匹配的逐字歌词则自动优先采用。',
				autoBestLyricsEnabled(),
				(checked) => {
					writeSetting('auto-best-lyrics', checked);
					skippedWordLyricSongs.clear();
					activeInterceptSongId = '';
					activeInterceptAbort?.abort();
					activeInterceptAbort = null;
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
			prioTitle.textContent = '歌词源可用性';
			const prioProbeBtn = document.createElement('button');
			prioProbeBtn.type = 'button';
			prioProbeBtn.className = 'hfa-btn';
			prioProbeBtn.style.cssText = 'padding:3px 9px;font-size:11.5px;';
			prioProbeBtn.textContent = '检测可用性';
			prioHead.append(prioTitle, prioProbeBtn);
			const prioDesc = document.createElement('div');
			prioDesc.className = 'hfa-card-desc';
			prioDesc.textContent = '检测各逐字歌词来源的当前连通性与延迟状态。';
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
						prioProbeBtn.textContent = '检测可用性';
						renderPriorityList();
					});
			};
			prioProbeBtn.addEventListener('click', () => probeSourcesAvailability());
			renderPriorityList();
			prioCard.append(prioHead, prioDesc, prioList);
			pluginGroup.appendChild(prioCard);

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
			pluginGroup.appendChild(statusCard);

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
			pluginGroup.appendChild(cacheCard);

			// Right column: Server settings
			const serverGroup = document.createElement('div');
			serverGroup.className = 'hfa-group';
			const serverTitle = document.createElement('div');
			serverTitle.className = 'hfa-group-title';
			serverTitle.textContent = '服务端设置';
			serverGroup.appendChild(serverTitle);

			serverGroup.appendChild(makeToggleCard(
				'队列下一首本地歌曲后台预对齐',
				'播放空闲时，本地服务端模型预先分析队列中下一首未加密本地音频。',
				prealignNextEnabled(),
				(checked) => {
					writeSetting('prealign-next', checked);
					if (!checked) cancelPrealign();
					emitLyricAlignerEvent(LA_EVENTS.CONFIG_CHANGED, {
						key: 'prealignNext',
						value: Boolean(checked),
						shouldReloadLyrics: false,
						config: getPublicConfig(),
					});
				}
			));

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
			serverGroup.appendChild(engineCard);

			const vocalCard = makeToggleCard(
				'人声分离前置 (ONNX)',
				'对齐前提取人声以减少伴奏干扰；需自行下载 MDX-Net / Mel-Band-RoFormer 模型放入 models/vocal/。',
				false,
				(checked) => pushServerConfig({ vocalSeparation: checked })
			);
			const vocalCheckbox = vocalCard.querySelector('input[type="checkbox"]');
			serverGroup.appendChild(vocalCard);

			serverGroup.appendChild(makeToggleCard(
				'随网易云自动启动服务端',
				'启动网易云音乐且检测到本地服务未运行时自动拉起（默认探测 Velopack 安装路径）。',
				autoLaunchServerEnabled(),
				(checked) => {
					writeSetting('auto-launch-server', checked);
					emitLyricAlignerEvent(LA_EVENTS.CONFIG_CHANGED, {
						key: 'autoLaunchServer',
						value: Boolean(checked),
						shouldReloadLyrics: false,
						config: getPublicConfig(),
					});
					if (checked) {
						sendServerHeartbeat(true).then((ok) => {
							if (!ok && tryAutoLaunchServer({ force: true })) {
								window.setTimeout(() => probeHealth(), 2500);
							}
						});
					}
				}
			));

			serverGroup.appendChild(makeToggleCard(
				'随网易云退出自动关闭服务端',
				'由插件关联启动时传入 --follow-process cloudmusic.exe，网易云退出后自动结束服务端进程。',
				followNcmExitEnabled(),
				(checked) => {
					writeSetting('follow-ncm-exit', checked);
					emitLyricAlignerEvent(LA_EVENTS.CONFIG_CHANGED, {
						key: 'followNcmExit',
						value: Boolean(checked),
						shouldReloadLyrics: false,
						config: getPublicConfig(),
					});
				}
			));

			const hideTrayCard = makeToggleCard(
				'隐藏服务端托盘图标',
				'静默后台运行不占系统托盘（关联启动即时生效；已运行服务重启后生效）。',
				hideServerTrayEnabled(),
				(checked) => {
					writeSetting('hide-server-tray', checked);
					pushServerConfig({ hideTrayIcon: Boolean(checked) });
					emitLyricAlignerEvent(LA_EVENTS.CONFIG_CHANGED, {
						key: 'hideServerTray',
						value: Boolean(checked),
						shouldReloadLyrics: false,
						config: getPublicConfig(),
					});
				}
			);
			const hideTrayCheckbox = hideTrayCard.querySelector('input[type="checkbox"]');
			serverGroup.appendChild(hideTrayCard);

			// Collapsible server connection advanced settings
			const details = document.createElement('details');
			details.className = 'hfa-details';
			const summary = document.createElement('summary');
			summary.textContent = '服务端连接高级设置';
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
				emitLyricAlignerEvent(LA_EVENTS.CONFIG_CHANGED, {
					key: 'endpoint',
					value: getEndpoint(),
					shouldReloadLyrics: false,
					config: getPublicConfig(),
				});
				probeHealth();
				probeSourcesAvailability();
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

			const exeLabel = document.createElement('label');
			exeLabel.className = 'hfa-field';
			exeLabel.textContent = '服务端程序路径（留空自动探测默认安装路径）';
			const exeInput = document.createElement('input');
			exeInput.type = 'text';
			exeInput.className = 'hfa-input';
			exeInput.value = getServerExePath();
			exeInput.placeholder = '%LOCALAPPDATA%\\LyricAlignerServer\\current\\LyricAlignerServer.exe';
			exeInput.addEventListener('change', () => {
				writeSetting('server-exe-path', exeInput.value.trim());
			});
			exeLabel.appendChild(exeInput);

			const launchBtn = document.createElement('button');
			launchBtn.type = 'button';
			launchBtn.className = 'hfa-btn';
			launchBtn.textContent = '立即启动服务端';
			launchBtn.addEventListener('click', () => {
				if (tryAutoLaunchServer({ force: true })) {
					window.setTimeout(() => probeHealth(), 2500);
					window.setTimeout(() => probeHealth(), 5500);
				} else {
					showStatus('无法启动服务端，请检查程序路径');
				}
			});

			advBody.append(endpointLabel, keyLabel, exeLabel, launchBtn);
			details.append(summary, advBody);
			serverGroup.appendChild(details);

			cols.append(pluginGroup, serverGroup);
			wrap.appendChild(cols);

			let lastHealthOnline = null;
			let healthProbeInFlight = false;
			const syncServerCfgInputs = () => {
				const cfgUrl = getEndpoint().replace(/\/line$/, '/api/config');
				return fetch(cfgUrl, { cache: 'no-store' })
					.then((r) => (r.ok ? r.json() : null))
					.then((cfgData) => {
						const c = cfgData?.engineConfig;
						if (!c) return;
						engineSelect.value = c.engine || 'auto';
						if (vocalCheckbox) vocalCheckbox.checked = Boolean(c.vocalSeparation);
						if (hideTrayCheckbox && typeof c.hideTrayIcon === 'boolean') hideTrayCheckbox.checked = c.hideTrayIcon;
					})
					.catch(() => {});
			};
			const applyHealthData = (d) => {
				if (!d) {
					lastHealthOnline = false;
					healthBadge.className = 'hfa-badge off';
					healthBadge.textContent = '服务未连接';
					healthBadge.title = '点击立即刷新服务状态';
					return;
				}
				const compat = evaluateServerCompat(d);
				lastServerCompat = compat;
				if (typeof d?.executablePath === 'string' && /\.exe$/i.test(d.executablePath.trim()) && !exeInput.value.trim()) {
					exeInput.value = d.executablePath.trim();
				}
				if (compat.level === 'incompatible') {
					healthBadge.className = 'hfa-badge off';
					healthBadge.textContent = `版本不兼容 · ${compat.reason}`;
					healthBadge.title = `${compat.reason}（点击立即刷新）`;
					if (lastHealthOnline !== true) showStatus(compat.reason);
				} else if (compat.level === 'warn') {
					healthBadge.className = 'hfa-badge';
					healthBadge.textContent = `服务在线（旧版）· Align v${d.alignVersion || '?'}`;
					healthBadge.title = `${compat.reason}（点击立即刷新）`;
				} else {
					healthBadge.className = 'hfa-badge ok';
					healthBadge.textContent = `服务在线 · v${compat.serverVersion || '?'} · API v${compat.apiVersion ?? '?'} · Align v${d.alignVersion || '?'}`;
					healthBadge.title = '点击立即刷新服务状态';
				}
				lastHealthOnline = true;
			};
			const probeHealth = () => {
				if (healthProbeInFlight) return;
				healthProbeInFlight = true;
				const healthUrl = getEndpoint().replace(/\/line$/, '/health')
					+ `?pluginVersion=${encodeURIComponent(PLUGIN_VERSION)}&apiVersion=${encodeURIComponent(API_VERSION)}`;
				fetch(healthUrl, { cache: 'no-store' })
					.then((r) => (r.ok ? r.json() : Promise.reject()))
					.then((d) => {
						applyHealthData(d);
						return syncServerCfgInputs();
					})
					.catch(() => {
						applyHealthData(null);
					})
					.finally(() => {
						healthProbeInFlight = false;
					});
			};
			healthBadge.addEventListener('click', () => probeHealth());
			serverHealthListeners.add((d) => {
				const wasOffline = lastHealthOnline !== true;
				applyHealthData(d);
				if (d && wasOffline) syncServerCfgInputs();
			});
			if (typeof window?.setInterval === 'function') {
				window.setInterval(() => {
					if (wrap.isConnected && (typeof document === 'undefined' || !document.hidden)) {
						probeHealth();
					}
				}, 5000);
			}
			if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
				document.addEventListener('visibilitychange', () => {
					if (!document.hidden && wrap.isConnected) probeHealth();
				});
			}
			probeHealth();
			probeSourcesAvailability();

			return wrap;
		});
	}
})();
