(() => {
  const key = 'OriginalCoverDL.settings.v1';
  const defaults = { mode: 'original', size: 1000, enlarge: true, quality: 100, forceJpeg: false, logging: true, radio: true };
  const numberFields = {
    size: { label: '自定义尺寸', max: 9999 },
    quality: { label: '封面质量', max: 100 }
  };
  const validNumber = (name, n) => Number.isInteger(n) && n >= 1 && n <= numberFields[name].max;
  const isCoverUrl = url => /^https?:$/.test(url.protocol) && /\.music\.126\.net$/.test(url.hostname);

  function readSettings() {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return defaults;
      const value = JSON.parse(raw);
      const hasSize = validNumber('size', value.size);
      const hasEnlarge = typeof value.enlarge === 'boolean';
      // A broken resize setting must not reset unrelated switches, especially logging.
      const canResize = value.mode === 'resize' && hasSize && hasEnlarge;
      return {
        mode: value.mode === 'original' || canResize ? value.mode : 'native',
        size: hasSize ? value.size : defaults.size,
        enlarge: hasEnlarge ? value.enlarge : defaults.enlarge,
        quality: validNumber('quality', value.quality) ? value.quality : defaults.quality,
        forceJpeg: value.forceJpeg === true, logging: value.logging !== false, radio: value.radio !== false
      };
    } catch (error) {
      console.warn('[OriginalCoverDL] 无法读取设置', error);
    }
    return { ...defaults, mode: 'native' };
  }

  let settings = readSettings();
  const parseVersion = value => String(value).match(/\b[vV]?([23]\.\d+\.\d+)\b/)?.[1] || '';
  function clientVersion() {
    const scripts = Array.from(document.scripts, el => el.src);
    // Both versions load hybrid/app.chunk; only known build hashes identify a version.
    if (scripts.some(src => /\/pub\/(?:core|hybrid\/app\.chunk)\.(?:12f60b8|2acb09d)\.js(?:[?#]|$)/.test(src))) return '2.10.13';
    if (scripts.some(src => /\/pub\/hybrid\/app\.chunk\.176e5ba\.js(?:[?#]|$)/.test(src))) return '3.1.45';
    const ua = navigator.userAgent.match(/NeteaseMusicDesktop\/(\d+\.\d+\.\d+)/i);
    if (ua) return ua[1];
    try { return parseVersion(betterncm.ncm.getNCMVersion()); } catch (_) {}
    return '';
  }
  const supportsProgramCover = version => version.startsWith('2.10.');
  // Only the 2.10.x manifest rule calls this hook. Do not depend on API readiness at startup.
  window.__ocdlProgramCover = program => {
    if (!settings.radio || typeof program?.coverUrl !== 'string') return null;
    const version = clientVersion();
    if (version && !supportsProgramCover(version)) return null;
    try {
      const url = new URL(program.coverUrl, 'https://music.163.com');
      if (isCoverUrl(url)) return url.href;
    } catch (_) {}
    return null;
  };
  const displayLimit = 100;
  let output, session = settings.logging ? {} : null;
  const recent = [];
  let scrollFrame;
  function logLine(text, compact) {
    const line = document.createElement('span');
    line.className = 'ocdl-log-line';
    line.title = text;
    if (compact) {
      line.classList.add('ocdl-log-config');
      const full = document.createElement('span');
      full.textContent = text;
      const short = document.createElement('span');
      short.setAttribute('aria-hidden', 'true');
      short.dataset.compact = compact;
      line.append(full, short);
    } else line.textContent = text;
    return line;
  }
  function logRow(stamp, { type, title }, { config, dimensions, warning }) {
    const row = document.createElement('span');
    row.className = 'ocdl-entry';
    if (warning) row.classList.add('ocdl-warn');
    const time = document.createElement('time');
    time.dateTime = stamp.replace(' ', 'T');
    time.title = stamp;
    time.textContent = stamp.slice(11);
    const kind = document.createElement('span');
    kind.className = 'ocdl-kind';
    kind.textContent = type;
    const info = logLine(title);
    info.prepend(time, ' ', kind, ' ');
    row.append(info, logLine(config.full, config.compact), logLine(dimensions));
    return row;
  }
  function showLog(added) {
    if (!output) return;
    if (added) {
      output.append(added);
      if (output.childElementCount > displayLimit) output.firstElementChild.remove();
    } else output.replaceChildren(...recent);
    if (!scrollFrame) scrollFrame = requestAnimationFrame(() => {
      scrollFrame = null;
      if (output && !output.hidden) output.scrollTop = output.scrollHeight;
    });
  }
  function log(label, options) {
    if (!session) return;
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    const stamp = local.toISOString().slice(0, 19).replace('T', ' ');
    const row = logRow(stamp, label, options);
    recent.push(row);
    if (recent.length > displayLimit) recent.shift();
    showLog(row);
  }
  function measure(address) {
    return new Promise(resolve => {
      const started = performance.now();
      let url;
      try { url = new URL(address); } catch (_) { return resolve({ error: '地址无效', ms: 0 }); }
      if (!isCoverUrl(url)) return resolve({ error: '来源不支持', ms: 0 });
      const image = new Image();
      const timer = setTimeout(() => finish({ error: '测量超时' }), 10000);
      function finish(result) {
        clearTimeout(timer);
        image.onload = image.onerror = null;
        image.removeAttribute('src');
        resolve({ ...result, ms: Math.round(performance.now() - started) });
      }
      image.referrerPolicy = 'no-referrer';
      image.onload = () => finish(image.naturalWidth && image.naturalHeight
        ? { size: `${image.naturalWidth}×${image.naturalHeight}` } : { error: '尺寸无效' });
      image.onerror = () => finish({ error: '加载或解码失败' });
      image.setAttribute('src', address);
    });
  }
  function trackLabel(track) {
    // Both clients prefix tag metadata with dj: or music:. Only fall back to lyricId on cover tasks.
    const comm = typeof track.comm === 'string' ? track.comm : '';
    const podcast = comm.startsWith('dj:') || (!comm && track.lyricId === 0 && !!track.picUrl);
    return { type: podcast ? '播客' : '普通', title: trackTitle(track, podcast) };
  }
  function trackTitle(track, podcast) {
    const ext = track.ext || {};
    const clean = value => typeof value === 'string'
      ? value.replace(/[\x00-\x1f\u2028\u2029]+/g, ' ').trim().slice(0, 160) : '';
    const name = clean(ext.tit2) || clean(track.name) || clean(track.songName) ||
      clean(track.song?.name) || clean(ext.title) || clean(ext.name);
    const artist = clean(ext.tpe1) || clean(track.artist);
    if (name) return artist ? `${artist} - ${name}` : name;
    const path = ext.media_rel_path;
    if (typeof path === 'string' && !path.includes('://')) {
      const file = clean(path.split(/[\\/]/).pop().replace(/\.(flac|mp3|m4a|aac|ncm|wav)$/i, ''));
      if (file) return file;
    }
    const id = trackId(track);
    return id ? `${podcast ? '节目' : '歌曲'} ID: ${id}` : '未知曲目';
  }
  function trackId(track) {
    return [track.lyricId, track.songId, track.song?.id, track.offlineId, track.id]
      .map(value => /^(?:offline-)?(?:track-)?([1-9]\d*)(?:-image)?$/.exec(String(value)))
      .find(Boolean)?.[1];
  }
  async function inspectCover(track, original, result) {
    const current = session;
    const label = trackLabel(track);
    const config = describe(label.type, result);
    const first = measure(original);
    const [before, after] = await Promise.all([first, original === result ? first : measure(result)]);
    const summary = r => r.size || `未知（${r.error} ${r.ms} ms）`;
    if (current !== session) return;
    const warning = !!(before.error || after.error);
    const dimensions = `原图 ${summary(before)} → 实际 ${summary(after)}`;
    log(label, { config, warning, dimensions: warning ? `警告：${dimensions}` : dimensions });
  }
  function describe(type, address) {
    const onOff = enabled => enabled ? '开' : '关';
    const qualityNote = '不可指定质量';
    const podcast = type === '播客';
    let full, compact;
    if (settings.mode === 'original') {
      full = `原图模式 ${qualityNote} 不缩放`;
      compact = `原图 ${qualityNote} 不缩放`;
    } else if (settings.mode === 'resize') {
      const { size, quality, enlarge } = settings;
      full = `自定义 ${size} px 质量 ${quality} ${enlarge ? '允许' : '禁止'}放大`;
      compact = `自定义 ${size}px 质量${quality} 放大${onOff(enlarge)}`;
    } else {
      // Log only validated client parameters, not saved custom values or raw URL data.
      let params;
      try {
        const url = new URL(address);
        if (isCoverUrl(url)) params = url.searchParams;
      } catch (_) {}
      const ratio = window.devicePixelRatio || 1;
      const edge = Math.min(9999, Math.ceil(640 * ratio));
      const target = /^(\d{1,4})[xyz]\1$/i.exec(params?.get('thumbnail') || params?.get('param'));
      const size = target ? target[1] : `预计 ${edge}`;
      // Both client rules start with quality=100, even if the generated URL omits it.
      const q = Number(params?.get('quality'));
      const quality = validNumber('quality', q) ? q : 100;
      const up = params?.get('enlarge');
      const scale = up === '1' ? '允许放大' : up === '0' ? '禁止放大' : '放大默认';
      const shortSize = target ? `${size}px` : `≈${edge}`;
      const shortScale = `放大${up === '1' ? '开' : up === '0' ? '关' : '—'}`;
      full = `网易云默认 ${size} px ${qualityNote}（固定 ${quality}） ${scale}`;
      compact = `默认${shortSize} 固定质量${quality} ${shortScale}`;
    }
    const jpeg = onOff(settings.forceJpeg);
    let suffix = ` 强制使用 JPEG ${jpeg}`;
    let shortSuffix = ` 强制JPEG${jpeg}`;
    if (podcast) {
      const native = clientVersion().startsWith('3.');
      suffix += native ? ' 播客封面 原生' : ` 播客修复 ${onOff(settings.radio)}`;
      shortSuffix += native ? ' 原生' : ` 修复${onOff(settings.radio)}`;
    }
    // Leave room for the fixed-quality note and the podcast switch on the same line.
    full += podcast && settings.mode === 'native' ? shortSuffix : suffix;
    return { full, compact: compact + shortSuffix };
  }
  function queryExcept(url, exclude) {
    // Compare decoded names, but keep flags, duplicate keys and signed values byte-for-byte.
    const keys = Array.from(url.searchParams.keys());
    return url.search.slice(1).split('&').filter(Boolean).filter((_, i) => !exclude.test(keys[i]));
  }
  function applyCoverSettings(address) {
    let url;
    try { url = new URL(address); } catch (_) { return null; }
    if (!isCoverUrl(url)) return null;
    const parts = queryExcept(url, /^(imageView|param|type)$/i);
    if (settings.mode === 'resize') {
      const n = settings.size;
      parts.push(`enlarge=${settings.enlarge ? 1 : 0}`, `quality=${settings.quality}`, `thumbnail=${n}y${n}`);
    } else if (settings.mode === 'native') {
      // imageView ignores the client's legacy param size unless it is sent as thumbnail.
      const param = url.searchParams.get('param');
      if (param && /^\d+[xyz]\d+$/.test(param) && !url.searchParams.has('thumbnail')) {
        parts.push(`thumbnail=${param}`);
      }
    }
    if (settings.forceJpeg) parts.push('type=jpg');
    url.search = ['imageView', ...parts].join('&');
    return url.href;
  }
  window.__originalCoverDL = (track, native) => {
    const source = track.picUrl;
    function fallback(reason, address, action = '沿用网易云默认') {
      if (session) {
        const label = trackLabel(track);
        log(label, { config: describe(label.type, address), dimensions: `未知 | 警告：${reason} ${action}`, warning: true });
      }
      return address;
    }
    if (typeof source !== 'string' || !source) return fallback('缺少封面地址', native());
    let url;
    try { url = new URL(source, 'https://music.163.com'); }
    catch (_) { return fallback('封面地址解析失败', native()); }
    if (!isCoverUrl(url)) return fallback('不支持的图片来源', native());
    url.protocol = 'https:';
    url.hash = '';
    url.search = queryExcept(url, /^(imageView|param|thumbnail|quality|enlarge|type)$/i).join('&');
    const original = url.href;
    let result = settings.mode === 'native' ? native() : original;
    if (settings.mode === 'resize' || settings.forceJpeg) {
      const processed = applyCoverSettings(result);
      if (!processed) return fallback('无法应用封面设置', result, '沿用原封面地址');
      result = processed;
    }
    if (session) inspectCover(track, original, result).catch(() => {});
    return result;
  };

  function numberRow(name) {
    const { label, max } = numberFields[name];
    const id = `ocdl-${name}`;
    return `<div class="ocdl-row">
      <span><label for="${id}">${label}</label><small id="${id}-help">输入 1–${max} 的整数，清空后恢复为 ${defaults[name]}。</small></span>
      <input id="${id}" name="${name}" class="ocdl-number" type="text" inputmode="numeric" pattern="[0-9]+" autocomplete="off" required aria-describedby="${id}-help"></div>`;
  }

  plugin.onConfig(() => {
    let version = '';
    const panel = document.createElement('div');
    panel.className = 'ocdl-panel';
    panel.innerHTML = `
      <style>
        .ocdl-panel { max-width:540px; padding:16px; color:inherit; font:14px/1.5 "Microsoft YaHei UI",sans-serif;
          --ocdl-accent:#fff }
        .ocdl-panel .ocdl-title { margin:0 0 14px; font:600 18px/1.4 "Segoe UI","Microsoft YaHei UI",sans-serif; color:inherit }
        .ocdl-panel .ocdl-footer { display:flex; align-items:center; justify-content:space-between; gap:6px; margin-top:12px; font-size:12px }
        .ocdl-footer .ocdl-version, .ocdl-footer .ocdl-github { color:inherit; opacity:.72 }
        .ocdl-footer .ocdl-github { display:inline-flex; align-items:center; gap:6px; padding:0 5px; height:28px; border-radius:6px; color:inherit; cursor:pointer; white-space:nowrap }
        .ocdl-footer .ocdl-github, .ocdl-footer .ocdl-github:hover { background:transparent; text-decoration:none; transition:opacity .15s }
        .ocdl-footer .ocdl-github:hover { opacity:1 }
        .ocdl-footer .ocdl-github svg { width:17px!important; height:17px!important; max-width:17px; max-height:17px; fill:currentColor!important; pointer-events:none }
        .ocdl-panel .ocdl-modes { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); position:relative;
          padding:3px; background:#80808019; border-radius:10px }
        .ocdl-panel .ocdl-modes::before { content:''; position:absolute; top:3px; bottom:3px; left:3px;
          width:calc((100% - 6px)/3); border-radius:8px; background:var(--ocdl-accent); pointer-events:none;
          transform:translateX(var(--ocdl-offset)); box-shadow:0 1px 5px #0002, inset 0 0 0 1px #0002 }
        .ocdl-panel .ocdl-modes button { position:relative; padding:8px 2px; border:0; border-radius:8px;
          color:inherit; background:transparent; cursor:pointer; font:inherit; min-width:0; transition:background-color .15s }
        .ocdl-panel button:hover { background:#80808022 }
        .ocdl-panel button[aria-pressed=true] { color:#202020; font-weight:600 }
        .ocdl-panel fieldset { min-width:0; padding:0; margin:10px 0 0; border:0 }
        .ocdl-panel legend { position:absolute; width:1px; height:1px; padding:0; overflow:hidden; clip-path:inset(50%); white-space:nowrap }
        .ocdl-panel .ocdl-radio-row[aria-disabled=true], .ocdl-panel fieldset:disabled { opacity:.45; pointer-events:none }
        .ocdl-panel .ocdl-row { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center;
          gap:12px; padding:12px 2px; color:inherit }
        .ocdl-panel .ocdl-row + .ocdl-row, .ocdl-panel fieldset + .ocdl-row { border-top:1px solid #80808038 }
        .ocdl-panel .ocdl-row span { min-width:0; font-weight:600; white-space:normal }
        .ocdl-panel small { display:block; margin-top:2px; font:12px/1.6 "Microsoft YaHei UI",sans-serif; opacity:.75 }
        .ocdl-panel pre { margin:4px 0 0; padding:0 10px; background:#80808012; border-radius:8px; max-height:15em;
          overflow:auto; white-space:normal; overflow-wrap:anywhere; font: .93em/1.6 "Microsoft YaHei UI",sans-serif;
          font-variant-numeric:tabular-nums; color:inherit; user-select:text; container-type:inline-size }
        .ocdl-panel .ocdl-entry { display:block; padding:.55em 0 }
        .ocdl-panel .ocdl-entry + .ocdl-entry { border-top:1px solid #80808030 }
        .ocdl-panel .ocdl-log-line { display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
        .ocdl-panel .ocdl-log-line + .ocdl-log-line { margin-block-start:.1em; margin-inline-start:auto;
          inline-size:fit-content; min-inline-size:min(100%,max(30em,100% - 8.6em)); max-inline-size:100%; font-size:.94em; opacity:.82 }
        .ocdl-panel .ocdl-log-config { white-space:normal }
        @container (max-width:35em) {
          .ocdl-panel pre:not(:focus-visible) .ocdl-log-config > :first-child { position:absolute; inline-size:1px; block-size:1px; overflow:hidden; clip-path:inset(50%) }
          .ocdl-panel pre:not(:focus-visible) .ocdl-log-config [data-compact]::after { content:attr(data-compact); user-select:none }
        }
        @container (max-width:23em) {
          .ocdl-panel .ocdl-log-config [data-compact] { font-size:.94em; letter-spacing:-.02em }
        }
        .ocdl-panel pre:focus-visible .ocdl-log-line { white-space:normal }
        .ocdl-panel .ocdl-entry time { display:inline-block; inline-size:4.8em; color:inherit; opacity:.78; font-family:Consolas,monospace }
        .ocdl-panel .ocdl-kind { display:inline-block; inline-size:2.4em; margin-inline-end:.45em; text-align:center; font-size:.94em; font-weight:600 }
        .ocdl-panel .ocdl-warn .ocdl-kind { background:#e99a2638; border-radius:3px; box-shadow:inset 2px 0 #d99124 }
        .ocdl-panel pre[hidden] { display:none!important }
        .ocdl-panel pre:empty::before { content:'等待封面请求…' }
        .ocdl-panel .ocdl-number { box-sizing:border-box; width:88px; padding:6px 5px; border:0!important;
          outline:none!important; box-shadow:none!important; background:#80808030; border-radius:8px; color:inherit;
          font:600 15px/20px "Segoe UI",sans-serif; font-variant-numeric:tabular-nums; text-align:center; transition:background-color .15s }
        .ocdl-panel .ocdl-number:hover { background:#80808046 }
        .ocdl-panel .ocdl-number:focus { background:#80808050; color:inherit; caret-color:currentColor; box-shadow:inset 0 -2px currentColor!important }
        .ocdl-panel input[role=switch] { appearance:none; flex:none; display:block; position:relative; width:36px; height:21px;
          border:0; margin:0; border-radius:12px; background:#808080aa; cursor:pointer }
        .ocdl-panel input[role=switch]:checked { background:var(--ocdl-accent); box-shadow:inset 0 0 0 1px #0004 }
        .ocdl-panel input[role=switch]::before { content:''; position:absolute; left:3px; top:3px; width:15px; height:15px; border-radius:50%; background:white }
        .ocdl-panel input[role=switch]:checked::before { transform:translateX(15px); background:#202020 }
        @keyframes ocdl-log-in { from { opacity:0; transform:translateY(-4px) } }
        @media (prefers-reduced-motion:no-preference) {
          .ocdl-panel .ocdl-modes::before { transition:transform 300ms cubic-bezier(.22,.8,.3,1) }
          .ocdl-panel input[role=switch]::before { transition:transform 150ms ease-out }
          .ocdl-panel input[role=switch] { transition:background-color 150ms }
          .ocdl-panel fieldset { transition:opacity .18s }
          .ocdl-panel pre:not([hidden]) { animation:ocdl-log-in 300ms ease-out }
        }
        .ocdl-panel :focus-visible { outline:2px solid currentColor; outline-offset:2px }
        .ocdl-panel [role=status] { font-size:13px }
      </style>
      <h2 class="ocdl-title">OriginalCoverDL 设置</h2>
      <div class="ocdl-modes" role="group" aria-label="下载封面模式">
        <button type="button" value="original">原图</button>
        <button type="button" value="resize">自定义</button>
        <button type="button" value="native">网易云默认</button>
      </div>
      <small class="ocdl-mode-help" aria-live="polite" style="margin:8px 2px 0;white-space:normal"></small>
      <fieldset>
        <legend>自定义封面</legend>
        ${numberRow('size')}
        ${numberRow('quality')}
        <div class="ocdl-row">
          <span id="ocdl-up-text">允许放大<small>当原始封面小于自定义尺寸时，未启用则按原始尺寸下载，启用后则自动放大至设置的尺寸。</small></span>
          <input id="ocdl-up" type="checkbox" role="switch" aria-labelledby="ocdl-up-text"></div>
      </fieldset>
      <div class="ocdl-row">
        <span><label for="ocdl-jpeg">强制使用 JPEG</label><small id="ocdl-jpeg-help">客户端在 Tag 中始终将封面标为 JPEG，但云端默认返回的图片可能是 PNG 等格式。开启后，云端将封面转为 JPEG 再返回。此功能用于修复部分软件的解析问题。</small></span>
        <input id="ocdl-jpeg" type="checkbox" role="switch" aria-describedby="ocdl-jpeg-help"></div>
      <div class="ocdl-row ocdl-radio-row">
        <span id="ocdl-radio-text">修复播客封面下载<small>下载播客时优先使用节目封面，缺失时使用专辑封面。仅在网易云 2.x 下生效，3.x 已原生使用正确的封面来源。</small></span>
        <input id="ocdl-radio" type="checkbox" role="switch" aria-labelledby="ocdl-radio-text"></div>
      <div class="ocdl-row">
        <span id="ocdl-log-text">日志输出<small>仅显示本次运行最近 ${displayLimit} 首曲目的下载记录，不保存到本地。</small></span>
        <input id="ocdl-log" type="checkbox" role="switch" aria-labelledby="ocdl-log-text"></div>
      <pre hidden tabindex="0" aria-label="最近的封面日志"></pre>
      <div role="status"></div>
      <div class="ocdl-footer">
        <span class="ocdl-version"></span>
        <span style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
        <a class="ocdl-github" href="https://github.com/SmallM1NG/OriginalCoverDL/issues" target="_blank" rel="noopener noreferrer" title="问题反馈 · GitHub Issues" aria-label="问题反馈">
          <svg aria-hidden="true" viewBox="0 0 16 16"><path fill-rule="evenodd" d="M8 0a8 8 0 1 0 0 16A8 8 0 1 0 8 0Zm0 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 1 0 0-13ZM8 6a2 2 0 1 0 0 4 2 2 0 1 0 0-4Z"/></svg>
          问题反馈
        </a>
        <a class="ocdl-github" href="https://github.com/SmallM1NG/OriginalCoverDL" target="_blank" rel="noopener noreferrer" title="源代码仓库 · GitHub" aria-label="源代码仓库">
          <svg aria-hidden="true" viewBox="0 0 16 16"><path d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.49c-2.23.49-2.7-.95-2.7-.95-.36-.92-.89-1.16-.89-1.16-.73-.5.05-.49.05-.49.8.06 1.23.83 1.23.83.72 1.23 1.88.87 2.34.66.07-.52.28-.87.51-1.07-1.78-.2-3.65-.89-3.65-3.96 0-.87.31-1.59.82-2.15-.08-.2-.35-1.02.08-2.12 0 0 .67-.22 2.2.82A7.7 7.7 0 0 1 8 3.86c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.43 1.1.16 1.92.08 2.12.51.56.82 1.28.82 2.15 0 3.08-1.88 3.75-3.66 3.95.29.25.54.74.54 1.49v2.19c0 .21.15.46.55.38A8 8 0 0 0 8 0Z"/></svg>
          源代码仓库
        </a>
        </span>
      </div>`;
    panel.querySelector('.ocdl-version').textContent = '已安装版本 v' + (plugin.manifest?.version || '0.1.1');
    for (const github of panel.querySelectorAll('.ocdl-github')) github.onclick = event => {
      if (typeof window.betterncm?.ncm?.openUrl !== 'function') return;
      window.betterncm.ncm.openUrl(github.href);
      event.preventDefault();
    };
    const buttons = panel.querySelectorAll('button');
    const fields = panel.querySelector('fieldset');
    const numbers = fields.querySelectorAll('.ocdl-number');
    const enlarge = panel.querySelector('#ocdl-up');
    const jpeg = panel.querySelector('#ocdl-jpeg');
    const radio = panel.querySelector('#ocdl-radio');
    const logging = panel.querySelector('#ocdl-log');
    output = panel.querySelector('pre');
    showLog();
    const status = panel.querySelector('[role=status]');
    function renderRadio(legacyVersion) {
      if (!version) version = clientVersion() || parseVersion(legacyVersion);
      const supported = supportsProgramCover(version);
      radio.disabled = !supported;
      radio.parentElement.setAttribute('aria-disabled', String(!supported));
      radio.checked = version && !supported ? true : settings.radio;
    }
    function render() {
      buttons.forEach((b, i) => {
        b.setAttribute('aria-pressed', b.value === settings.mode);
        if (b.value === settings.mode) panel.style.setProperty('--ocdl-offset', `${i * 100}%`);
      });
      panel.querySelector('.ocdl-mode-help').textContent = {
        original: '直接获取原始尺寸的封面。',
        resize: '按下方的尺寸、质量和放大设置获取封面。',
        native: '按 640 px × 系统显示缩放比例获取封面。'
      }[settings.mode];
      fields.disabled = settings.mode !== 'resize';
      for (const input of numbers) input.value = settings[input.name];
      enlarge.checked = settings.enlarge;
      jpeg.checked = settings.forceJpeg;
      renderRadio();
      logging.checked = settings.logging;
      output.hidden = !settings.logging;
    }
    function save(change) {
      if (Object.keys(change).every(k => settings[k] === change[k])) return;
      const next = { ...settings, ...change };
      try {
        localStorage.setItem(key, JSON.stringify(next));
        settings = next;
        if ('logging' in change) {
          session = settings.logging ? {} : null;
          recent.length = 0;
          showLog();
        }
        status.textContent = '';
      } catch (_) {
        status.textContent = '保存失败，已恢复上次设置。';
      }
      render();
    }
    buttons.forEach(b => b.onclick = () => save({ mode: b.value }));
    radio.onchange = () => { if (!radio.disabled) save({ radio: radio.checked }); };
    logging.onchange = () => save({ logging: logging.checked });
    enlarge.onchange = () => save({ enlarge: enlarge.checked });
    jpeg.onchange = () => save({ forceJpeg: jpeg.checked });
    for (const input of numbers) {
      const name = input.name;
      input.oninput = () => { status.textContent = ''; };
      input.onkeydown = event => { if (event.key === 'Enter' && !event.isComposing) input.blur(); };
      input.onblur = () => {
        if (input.value === '') input.value = defaults[name];
        const value = Number(input.value);
        if (input.validity.valid && validNumber(name, value)) {
          save({ [name]: value });
        } else {
          const { label, max } = numberFields[name];
          status.textContent = `${label}应为 1–${max} 的整数，已恢复上次设置。`;
        }
        input.value = settings[name];
      };
    }
    render();
    if (!version) {
      // A late version response must not overwrite a number being edited.
      Promise.resolve().then(() => window.legacyNativeCmder?.call('update.getVersion', 'core'))
        .then(renderRadio).catch(() => {});
    }
    return panel;
  });
})();
