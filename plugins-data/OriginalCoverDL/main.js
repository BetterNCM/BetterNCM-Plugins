(() => {
  const key = 'OriginalCoverDL.settings.v1';
  const defaults = { mode: 'original', size: 1000, enlarge: true, logging: true, radio: true };
  const validSize = n => Number.isInteger(n) && n >= 1 && n <= 9999;

  function readSettings() {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return defaults;
      const value = JSON.parse(raw);
      if (['original', 'native', 'resize'].includes(value.mode) &&
          validSize(value.size) && typeof value.enlarge === 'boolean') {
        return { ...value, logging: value.logging !== false, radio: value.radio !== false };
      }
      if (value.mode === 'original' || value.mode === 'native') return { ...defaults, mode: value.mode };
    } catch (error) {
      console.warn('[OriginalCoverDL] 无法读取设置', error);
    }
    return { ...defaults, mode: 'native' };
  }

  let settings = readSettings();
  function clientVersion() {
    const scripts = Array.from(document.scripts, el => el.src);
    // Both versions load hybrid/app.chunk; only known build hashes identify a version.
    if (scripts.some(src => src.includes('/pub/core.12f60b8.js') ||
        src.includes('/pub/hybrid/app.chunk.12f60b8.js'))) return '2.10.13';
    if (scripts.some(src => src.includes('/pub/hybrid/app.chunk.176e5ba.js'))) return '3.1.45';
    const ua = navigator.userAgent.match(/NeteaseMusicDesktop\/(\d+\.\d+\.\d+)/i);
    if (ua) return ua[1];
    try {
      const version = String(betterncm.ncm.getNCMVersion()).match(/\b[vV]?([23]\.\d+\.\d+)\b/);
      if (version) return version[1];
    } catch (_) {}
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
      if (/^https?:$/.test(url.protocol) && /\.music\.126\.net$/.test(url.hostname)) return url.href;
    } catch (_) {}
    return null;
  };
  const displayLimit = 100;
  let output, session = settings.logging ? {} : null;
  const recent = [];
  let scrollFrame;
  function logRow(stamp, level, title, detail) {
    const row = document.createElement('span');
    row.className = 'ocdl-entry';
    const time = document.createElement('time');
    time.dateTime = stamp.replace(' ', 'T');
    time.title = stamp;
    time.textContent = stamp.slice(11);
    const kind = document.createElement('span');
    kind.className = 'ocdl-kind';
    kind.textContent = '下载';
    if (level === 'WARN') {
      row.classList.add('ocdl-warn');
      kind.textContent = '警告';
    }
    const body = document.createElement('span');
    body.className = 'ocdl-body';
    body.textContent = title;
    if (detail) {
      const note = document.createElement('span');
      note.className = 'ocdl-detail';
      note.textContent = detail;
      body.append(note);
    }
    row.append(time, kind, body);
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
  function log(title, { detail, level = 'INFO' }) {
    if (!session) return;
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    const stamp = local.toISOString().slice(0, 19).replace('T', ' ');
    const row = logRow(stamp, level, title, detail);
    recent.push(row);
    if (recent.length > displayLimit) recent.shift();
    showLog(row);
  }
  function measure(address) {
    return new Promise(resolve => {
      const started = performance.now();
      let url;
      try { url = new URL(address); } catch (_) { return resolve({ error: '地址无效', ms: 0 }); }
      if (!/^https?:$/.test(url.protocol) || !/\.music\.126\.net$/.test(url.hostname)) return resolve({ error: '来源不支持', ms: 0 });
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
    return id ? `歌曲 ID: ${id}` : '未知曲目';
  }
  function trackId(track) {
    return [track.lyricId, track.songId, track.song?.id, track.offlineId, track.id]
      .map(value => /^(?:offline-)?(?:track-)?([1-9]\d*)(?:-image)?$/.exec(String(value)))
      .find(Boolean)?.[1];
  }
  async function inspectCover(track, original, result) {
    const current = session;
    const mode = describe();
    const label = trackLabel(track);
    const first = measure(original);
    const [before, after] = await Promise.all([first, original === result ? first : measure(result)]);
    const summary = r => r.size || `未知（${r.error}，${r.ms} ms）`;
    if (current === session) log(label, {
      detail: `原图 ${summary(before)} → 实际 ${summary(after)} | ${mode === '原图' ? '原图模式' : mode}`,
      level: before.error || after.error ? 'WARN' : 'INFO'
    });
  }
  function describe() {
    if (settings.mode === 'native') {
      const ratio = window.devicePixelRatio || 1;
      const edge = Math.min(9999, Math.ceil(640 * ratio));
      return `网易云默认 | 640 × ${Number((ratio * 100).toFixed(4))}% → 预计 ${edge}×${edge} px`;
    }
    if (settings.mode === 'original') return '原图';
    return `自定义 ${settings.size} px，${settings.enlarge ? '允许' : '禁止'}放大`;
  }
  window.__originalCoverDL = (track, native) => {
    const source = track.picUrl;
    function fallback(reason) {
      log(trackLabel(track), { detail: `${reason}，沿用网易云默认 | 尺寸未知`, level: 'WARN' });
      return native();
    }
    if (typeof source !== 'string' || !source) return fallback('缺少封面地址');
    let original, result;
    try {
      const url = new URL(source, 'https://music.163.com');
      if (!/^https?:$/.test(url.protocol) || !/\.music\.126\.net$/.test(url.hostname)) return fallback('不支持的图片来源');
      url.protocol = 'https:';
      url.hash = '';
      // Don't discard unknown query parameters (e.g. signed URLs).
      const keep = url.search.slice(1).split('&').filter(part => part &&
        !/^(imageView|param|thumbnail|quality|enlarge|type)(=|$)/.test(part));
      url.search = keep.join('&');
      original = url.href;
      if (settings.mode === 'resize') {
        const n = settings.size;
        keep.push('imageView', `enlarge=${settings.enlarge === true ? 1 : 0}`,
          'quality=100', `thumbnail=${n}y${n}`);
      }
      url.search = keep.join('&');
      result = url.href;
    } catch (_) {
      return fallback('封面地址解析失败');
    }
    if (settings.mode === 'native') result = native();
    if (session) inspectCover(track, original, result).catch(() => {});
    return result;
  };

  plugin.onConfig(() => {
    let version = clientVersion();
    let supportsRadio = supportsProgramCover(version);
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
        .ocdl-panel .ocdl-radio-row[aria-disabled=true], .ocdl-panel fieldset:disabled { opacity:.45; pointer-events:none }
        .ocdl-panel .ocdl-row { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center;
          gap:12px; padding:12px 2px; color:inherit }
        .ocdl-panel .ocdl-row + .ocdl-row, .ocdl-panel fieldset + .ocdl-row { border-top:1px solid #80808038 }
        .ocdl-panel .ocdl-row span { min-width:0; font-weight:600; white-space:normal }
        .ocdl-panel small { display:block; margin-top:2px; font:12px/1.6 "Microsoft YaHei UI",sans-serif; opacity:.75 }
        .ocdl-panel pre { margin:4px 0 0; padding:0 10px; background:#80808012; border-radius:8px; max-height:15em;
          overflow:auto; white-space:normal; overflow-wrap:anywhere; font: .93em/1.6 "Microsoft YaHei UI",sans-serif;
          font-variant-numeric:tabular-nums; color:inherit; user-select:text }
        .ocdl-panel .ocdl-entry { display:grid; grid-template-columns:8ch 2.25em minmax(0,1fr); gap:.7em;
          align-items:baseline; padding:.55em 0; font-family:Consolas,monospace }
        .ocdl-panel .ocdl-entry + .ocdl-entry { border-top:1px solid #80808030 }
        .ocdl-panel .ocdl-entry time { color:inherit; opacity:.78; font:inherit }
        .ocdl-panel .ocdl-kind, .ocdl-panel .ocdl-body { font-family:"Microsoft YaHei UI",sans-serif; color:inherit }
        .ocdl-panel .ocdl-kind { font-weight:600; font-size:.93em; text-align:center }
        .ocdl-panel .ocdl-warn .ocdl-kind { background:#e99a2638; border-radius:3px; box-shadow:inset 2px 0 #d99124 }
        .ocdl-panel .ocdl-body { min-width:0; white-space:normal; overflow-wrap:anywhere }
        .ocdl-panel .ocdl-detail { display:block; font-size:.94em; opacity:.82; margin-top:.1em }
        .ocdl-panel pre[hidden] { display:none!important }
        .ocdl-panel pre:empty::before { content:'等待封面请求…' }
        .ocdl-panel #ocdl-size { box-sizing:border-box; width:88px; padding:6px 5px; border:0!important;
          outline:none!important; box-shadow:none!important; background:#80808030; border-radius:8px; color:inherit;
          font:600 15px/20px "Segoe UI",sans-serif; font-variant-numeric:tabular-nums; text-align:center; transition:background-color .15s }
        .ocdl-panel #ocdl-size:hover { background:#80808046 }
        .ocdl-panel #ocdl-size:focus { background:#80808050; color:inherit; caret-color:currentColor }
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
      <fieldset aria-label="自定义封面">
        <label class="ocdl-row">
          <span>自定义尺寸<small>允许输入 1–9999 的任意值</small></span>
          <input id="ocdl-size" type="text" inputmode="numeric" pattern="[0-9]+" autocomplete="off" required></label>
        <div class="ocdl-row">
          <span id="ocdl-up-text">允许放大<small>当原始封面小于上方设置的尺寸时，未启用则按原始尺寸下载，启用后则自动放大至设置的尺寸。</small></span>
          <input id="ocdl-up" type="checkbox" role="switch" aria-labelledby="ocdl-up-text"></div>
      </fieldset>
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
    panel.querySelector('.ocdl-version').textContent = '已安装版本 v' + (plugin.manifest?.version || '0.1.0');
    for (const github of panel.querySelectorAll('.ocdl-github')) github.onclick = event => {
      if (typeof window.betterncm?.ncm?.openUrl !== 'function') return;
      window.betterncm.ncm.openUrl(github.href);
      event.preventDefault();
    };
    const buttons = panel.querySelectorAll('button');
    const fields = panel.querySelector('fieldset');
    const size = panel.querySelector('#ocdl-size');
    const enlarge = panel.querySelector('#ocdl-up');
    const radio = panel.querySelector('#ocdl-radio');
    const logging = panel.querySelector('#ocdl-log');
    output = panel.querySelector('pre');
    showLog();
    const status = panel.querySelector('[role=status]');
    function render() {
      buttons.forEach((b, i) => {
        b.setAttribute('aria-pressed', b.value === settings.mode);
        if (b.value === settings.mode) panel.style.setProperty('--ocdl-offset', `${i * 100}%`);
      });
      panel.querySelector('.ocdl-mode-help').textContent = {
        original: '直接获取原始尺寸的封面。',
        resize: '按下方设置的尺寸和放大选项获取封面。',
        native: '按 640 px × 系统显示缩放比例获取封面。'
      }[settings.mode];
      fields.disabled = settings.mode !== 'resize';
      size.value = settings.size;
      enlarge.checked = settings.enlarge;
      radio.disabled = !supportsRadio;
      radio.parentElement.setAttribute('aria-disabled', String(!supportsRadio));
      radio.checked = !supportsRadio || settings.radio;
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
    radio.onchange = () => { if (supportsRadio) save({ radio: radio.checked }); };
    if (!version) {
      Promise.resolve().then(() => window.legacyNativeCmder?.call('update.getVersion', 'core'))
        .then(value => {
          version = clientVersion() || String(value).match(/[23]\.\d+\.\d+/)?.[0] || '';
          supportsRadio = supportsProgramCover(version);
          render();
        }).catch(() => {});
    }
    logging.onchange = () => save({ logging: logging.checked });
    enlarge.onchange = () => save({ enlarge: enlarge.checked });
    size.oninput = () => { status.textContent = ''; };
    size.onblur = () => {
      const pixels = Math.min(9999, Number(size.value));
      size.value = size.validity.valid && validSize(pixels) ? pixels : settings.size;
      if (Number(size.value) !== settings.size) save({ size: Number(size.value) });
    };
    size.onkeydown = event => { if (event.key === 'Enter') size.blur(); };
    render();
    return panel;
  });
})();
