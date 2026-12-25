// 天际屏桌面歌词 —— BetterNCM 插件。
//
// 职责边界：插件只做「取数据 + 转发」，一帧画面都不画。歌词的渲染全在宿主
// （overlay.exe 里的 WebView2）那边，插件把它当成一个本地小服务来用。
//
//   ┌────────────┐  取   ┌────────┐  HTTP   ┌────────────┐  WebView2  ┌────────┐
//   │ 网易云渲染 │ ────► │ 本插件 │ ──────► │ overlay.exe│ ─────────► │ 天际屏 │
//   └────────────┘       └────────┘ 127.0.0.1└────────────┘            └────────┘
//
// 五路数据。除了歌名/歌手那一路可能额外发一次 GET，其余都取自网易云自己身上（主题色
// 也是 —— 算它的 Material You Theme 就在同一个页面里），除此之外不向任何服务器发请求：
//
//   歌词   拦截渲染进程的 fetch / XMLHttpRequest，认出 /song/lyric 的响应。
//          不写 hijack：hijack 的 from 串是和某一个具体版本的 bundle 逐字对上的，
//          网易云一升级就静默失效；网络层是稳定的公共接口。
//   进度   channel 的原生事件 audioplayer.onPlayProgress / onPlayState。
//          channel 是网易云给宿主页面用的原生通道（betterncm.ncm.openUrl 内部
//          也是 channel.call('os.navigateExternal', ...)）。不用底部进度条那个
//          DOM：那是 React 画的，选择器和内部状态都随版本变。
//   歌曲   betterncm.ncm.getPlayingSong()（框架自己的 findApiFunction 摸出来的）。
//   歌名   getPlayingSong() 在 NCM 3.1.23 上是断的（一直返回 null），所以歌名/歌手
//          另有两路：底部播放条的 DOM 文本，以及按歌曲 id 向 music.163.com 发一次
//          /api/song/detail。**只有前两路都拿不到时才发那个请求**，一首歌最多一次；
//          取不到就只是没有歌名，歌词与主题色都不受影响。
//   主题色 Material You Theme 算好的调色板（就发布在同一个页面的 CSS 变量上，白拿）。
//          它算不出来时才退到自己采封面，都不发请求（梯子见 accentFromTheme，
//          暗色 / 亮色两套在设置页里选）。
//
// 数据流到宿主那边分成两个端点：
//   POST /lyrics  换歌时推一次，带原始 lrc/yrc/tlyric 文本；歌名/歌手迟到时就着
//                 **同一份歌词**再推一次（渲染器收到同一份歌词只换元数据，不重建行）
//   POST /sync    进度与播放状态，节流后高频推
//   POST /log     插件的警告与错误，和宿主共用 skyline.log
// 两端都要 x-skyline-token，令牌来自宿主写下的 port.json。

(() => {
  'use strict';

  // 相对 BetterNCM 的数据目录（BETTERNCM_PROFILE，默认 C:\betterncm）。
  // 宿主的全部运行时文件都放在 skyline-overlay/ 下；插件与宿主共用一份日志。
  const DATA_DIR = './skyline-overlay';
  const PORT_PATH = `${DATA_DIR}/port.json`;
  const LOG_PATH = `${DATA_DIR}/skyline.log`;

  const REPO_URL = 'https://github.com/lemonno2333/skyline-lyric';
  const ISSUES_URL = `${REPO_URL}/issues`;

  function openExternalUrl(url) {
    try {
      if (typeof betterncm?.ncm?.openUrl === 'function') {
        betterncm.ncm.openUrl(url);
        return true;
      }
    } catch (e) {
      log('打开外部链接失败', String(e));
    }
    return false;
  }

  // ── 宿主自动寻址与按版本释放（方案 C）─────────────────────
  // 优先级：
  //   1. 用户在设置页手动填写的 exePath（非空时覆盖）
  //   2. 版本化运行目录 <dataPath>\skyline-overlay\runtime-<ver>\overlay.exe
  //      不存在时自动从插件目录内的 overlay.zip 释放，避开 plugins_runtime 清理锁文件
  //   3. 未打包插件目录兼容 <pluginDir>\overlay\overlay.exe
  //   4. 数据目录独立放置兜底 <dataPath>\skyline-overlay\{overlay.exe, bin\overlay.exe}
  let cachedDataPath = null;

  function normalizeWinPath(p) {
    const raw = String(p ?? '').trim();
    if (!raw) return '';
    const isUnc = raw.startsWith('\\\\') || raw.startsWith('//');
    let out = raw.replace(/[\\/]+/g, '\\');
    out = out.replace(/\\\.\\/g, '\\').replace(/^\.\\/, '');
    if (isUnc && !out.startsWith('\\\\')) out = `\\${out}`;
    if (out.length > 3 && out.endsWith('\\')) out = out.slice(0, -1);
    return out;
  }

  function joinWinPath(base, rel) {
    const r = String(rel ?? '').trim();
    if (!r) return normalizeWinPath(base);
    if (/^[a-zA-Z]:[\\/]|^\\\\/.test(r)) return normalizeWinPath(r);
    const cleaned = r.replace(/^[.][\\/]+/, '').replace(/^[\\/]+/, '');
    const b = normalizeWinPath(base).replace(/[\\]+$/, '');
    return normalizeWinPath(b ? `${b}\\${cleaned}` : cleaned);
  }

  function runtimeVersionTag() {
    const ver = String(plugin?.manifest?.version ?? '0').trim() || '0';
    return ver.replace(/[^0-9a-zA-Z._-]/g, '_');
  }

  async function getDataPath() {
    if (cachedDataPath) return cachedDataPath;
    try {
      const p = await betterncm?.app?.getDataPath?.();
      if (typeof p === 'string' && p.trim()) {
        cachedDataPath = normalizeWinPath(p);
        return cachedDataPath;
      }
    } catch { /* 退回 BetterNCM 默认数据目录 */ }
    return 'C:\\betterncm';
  }

  async function fsExists(p) {
    if (!p) return false;
    try { return !!(await betterncm?.fs?.exists?.(p)); } catch { return false; }
  }

  async function cleanupOldRuntimes(dataPath, keepDirName) {
    const overlayRoot = joinWinPath(dataPath, DATA_DIR);
    try {
      const entries = await betterncm?.fs?.readDir?.(overlayRoot);
      if (!Array.isArray(entries)) return;
      for (const entry of entries) {
        const name = String(entry ?? '').replace(/[\\/]+$/, '').split(/[\\/]/).pop();
        if (!name || name === keepDirName || !/^runtime-/.test(name)) continue;
        const target = joinWinPath(overlayRoot, name);
        try { await betterncm?.fs?.remove?.(target); } catch { /* 旧进程可能仍占用，忽略 */ }
      }
    } catch { /* 清理失败不影响启动 */ }
  }

  function sanitizeCustomExePath(raw) {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) return '';
    if (/["<>|*?\u0000-\u001f]/.test(trimmed) || !/\.exe$/i.test(trimmed)) {
      log('自定义宿主路径无效，无法启动（必须是本地 .exe 可执行文件路径）');
      return '';
    }
    return trimmed;
  }

  async function resolveHostExe({ extract = true } = {}) {
    const rawCustom = String(cfg('exePath', '') ?? '').trim();
    if (rawCustom) {
      const validCustom = sanitizeCustomExePath(rawCustom);
      if (!validCustom) return { path: '', source: 'invalid-custom' };
      return { path: validCustom, source: 'custom' };
    }

    const dataPath = await getDataPath();
    const runtimeName = `runtime-${runtimeVersionTag()}`;
    const runtimeDir = joinWinPath(dataPath, `${DATA_DIR}/${runtimeName}`);
    const runtimeExe = joinWinPath(runtimeDir, 'overlay.exe');
    const runtimeHtml = joinWinPath(runtimeDir, 'web/overlay.html');
    if (await fsExists(runtimeExe) && await fsExists(runtimeHtml)) {
      return { path: runtimeExe, source: 'runtime' };
    }

    const pluginDir = plugin?.pluginPath ? joinWinPath(dataPath, plugin.pluginPath) : '';
    const bundledZip = pluginDir ? joinWinPath(pluginDir, 'overlay.zip') : '';
    if (bundledZip && await fsExists(bundledZip)) {
      if (!extract) return { path: runtimeExe, source: 'pending-extract', zipPath: bundledZip };
      try {
        await betterncm?.fs?.mkdir?.(runtimeDir);
        const unzipped = await betterncm?.fs?.unzip?.(bundledZip, runtimeDir);
        if (unzipped && await fsExists(runtimeExe) && await fsExists(runtimeHtml)) {
          void cleanupOldRuntimes(dataPath, runtimeName);
          return { path: runtimeExe, source: 'runtime' };
        }
        log('解压内置宿主包失败：解压后未找到 overlay.exe 或 web/overlay.html');
      } catch (e) {
        log('解压内置宿主包失败', String(e));
      }
    }

    if (pluginDir) {
      const devExe = joinWinPath(pluginDir, 'overlay/overlay.exe');
      if (await fsExists(devExe)) return { path: devExe, source: 'plugin-dir' };
    }

    for (const rel of [`${DATA_DIR}/overlay.exe`, `${DATA_DIR}/bin/overlay.exe`]) {
      const candidate = joinWinPath(dataPath, rel);
      if (await fsExists(candidate)) return { path: candidate, source: 'data-dir' };
    }

    return null;
  }

  // ── 日志 ──────────────────────────────────────────────────
  // 只保留警告和错误。宿主在线时经 /log 由宿主串行追加；宿主未启动时才由插件
  // 直接写入同一个文件。每天第一次写入会丢弃昨天及更早的内容。
  const fallbackLogQueue = { current: Promise.resolve() };
  const recentImportantLogs = new Map();

  function fmt(value, depth = 0) {
    if (value === null || value === undefined) return String(value);
    const t = typeof value;
    if (t === 'string') return value.length > 300 ? `${value.slice(0, 300)}…(${value.length})` : value;
    if (t === 'number' || t === 'boolean') return String(value);
    if (t === 'function') return '[fn]';
    if (depth >= 2) return Array.isArray(value) ? `[Array(${value.length})]` : '{…}';
    if (Array.isArray(value)) {
      const head = value.slice(0, 4).map((v) => fmt(v, depth + 1)).join(', ');
      return `[${head}${value.length > 4 ? `, …(${value.length})` : ''}]`;
    }
    const keys = Object.keys(value);
    const head = keys.slice(0, 12)
      .map((k) => `${k}: ${fmt(value[k], depth + 1)}`).join(', ');
    return `{${head}${keys.length > 12 ? `, …(${keys.length})` : ''}}`;
  }

  function logLevel(text) {
    if (/失败|错误|异常|致命|无法|未能|不支持|未知|不可用|不认识|等不到|没就绪|没找到|找不到|找不着|没有歌词字段|始终没有|只有 orpheus|HTTP\s+[45]\d\d|\b(error|failed|exception|fatal|unable)\b/i.test(text)) {
      return /警告|warning|\bwarn\b/i.test(text) ? 'warning' : 'error';
    }
    return '';
  }

  function writeFallbackLog(level, message) {
    fallbackLogQueue.current = fallbackLogQueue.current.then(async () => {
      const now = new Date();
      const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const stamp = `${date} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}.${String(now.getMilliseconds()).padStart(3, '0')}`;
      let previous = '';
      try { previous = betterncm_native.fs.readFileText(LOG_PATH) || ''; } catch { /* 首次写入时文件尚不存在 */ }
      if (previous && !previous.startsWith(`[${date} `)) previous = '';
      const line = `[${stamp}] [插件][${level}] ${message}\n`;
      try { await betterncm.fs.writeFileText(LOG_PATH, previous + line); } catch { /* 日志故障不能影响播放 */ }
    }).catch(() => {});
  }

  function writeImportantLog(level, message) {
    Promise.resolve().then(async () => {
      if (host) {
        try {
          const res = await fetch(`http://127.0.0.1:${host.port}/log`, {
            method: 'POST',
            headers: { 'x-skyline-token': host.token, 'content-type': 'application/json' },
            body: JSON.stringify({ level, message }),
          });
          if (res.ok) return;
        } catch { /* 宿主关掉或尚未就绪时，落到插件的本地写入 */ }
      }
      writeFallbackLog(level, message);
    }).catch(() => {});
  }

  function log(...parts) {
    const text = parts.map((p) => (typeof p === 'string' ? p : fmt(p))).join(' ');
    const level = logLevel(text);
    if (!level) return;
    const now = Date.now();
    const prior = recentImportantLogs.get(text);
    if (prior && now - prior.lastAt < 60000) {
      prior.suppressed += 1;
      return;
    }
    recentImportantLogs.set(text, { lastAt: now, suppressed: 0 });
    if (recentImportantLogs.size > 100) {
      recentImportantLogs.delete(recentImportantLogs.keys().next().value);
    }
    // 错误对象和意外换行压成单行，便于后续查看和筛选。
    const repeats = prior?.suppressed ? `（过去 1 分钟重复 ${prior.suppressed} 次）` : '';
    writeImportantLog(level, [...`${text}${repeats}`.replace(/[\u0000-\u001f\u007f]+/g, ' ')].slice(0, 3000).join(''));
  }

  // ── 配置 ──────────────────────────────────────────────────
  //
  // BetterNCM 的 plugin.getConfig/setConfig 存在 localStorage 里
  // （键 config.betterncm.<slug>），不走网易云的 config.json。
  const cfg = (key, fallback) => plugin.getConfig(key, fallback);
  const setCfg = (key, value) => plugin.setConfig(key, value);

  // ── 与宿主通讯 ────────────────────────────────────────────

  let host = null;   // { port, token }
  let heartbeatHostKey = null;
  let heartbeatUnsupported = false;
  let replayedHostKey = null;
  let replayInFlightHostKey = null;
  let hostRefreshInFlight = false;
  let refreshPluginHostUi = null;

  function forgetHost() {
    host = null;
    replayedHostKey = null;
  }

  function notifyPluginHostUi() {
    if (!refreshPluginHostUi) return;
    Promise.resolve().then(refreshPluginHostUi).catch((e) => {
      log('刷新宿主设置界面失败', String(e));
    });
  }

  /** 读宿主的 port.json。宿主没起来时返回 null。 */
  function readPort() {
    try {
      const raw = betterncm_native.fs.readFileText(PORT_PATH);
      if (!raw) return null;
      const meta = JSON.parse(raw);
      if (!meta || !meta.port || !meta.token) return null;
      return { port: meta.port, token: meta.token, pid: meta.pid };
    } catch (e) {
      log('读 port.json 失败', String(e));
      return null;
    }
  }

  async function alive(port) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`, { cache: 'no-store' });
      return res.ok;
    } catch {
      return false;
    }
  }

  /** 只连接已经运行的宿主；插件启动和普通数据事件都不能拉起它。 */
  async function connectExistingHost() {
    if (host && await alive(host.port)) return true;
    forgetHost();
    const meta = readPort();
    if (!meta || !await alive(meta.port)) return false;
    host = meta;
    log(`连接到已运行的宿主 port=${meta.port} pid=${meta.pid}`);
    notifyPluginHostUi();
    return true;
  }

  async function post(path, payload) {
    if (!host) return false;
    try {
      const res = await fetch(`http://127.0.0.1:${host.port}${path}`, {
        method: 'POST',
        headers: { 'x-skyline-token': host.token, 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) log(`POST ${path} -> HTTP ${res.status}`);
      return res.ok;
    } catch (e) {
      log(`POST ${path} 失败`, String(e));
      // 宿主可能被关掉了：下次要用之前重新探测
      forgetHost();
      return false;
    }
  }

  async function postHeartbeat() {
    if (!host) return false;
    const key = `${host.pid ?? ''}:${host.port}`;
    if (key !== heartbeatHostKey) {
      heartbeatHostKey = key;
      heartbeatUnsupported = false;
    }
    if (heartbeatUnsupported) return false;
    try {
      const res = await fetch(`http://127.0.0.1:${host.port}/heartbeat`, {
        method: 'POST',
        headers: { 'x-skyline-token': host.token, 'content-type': 'application/json' },
        body: '{}',
      });
      if (res.status === 404) {
        heartbeatUnsupported = true;
        log('当前宿主版本不支持进程心跳；请更新 overlay.exe 以启用网易云退出联动');
        return false;
      }
      if (!res.ok) log(`POST /heartbeat -> HTTP ${res.status}`);
      return res.ok;
    } catch (e) {
      log('POST /heartbeat 失败', String(e));
      forgetHost();
      return false;
    }
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /**
   * 让宿主做一件事（托盘菜单里那几个动作）。
   *
   * 插件够不到 WebView2 的消息通道，所以走 HTTP。名字与宿主 RunCommand 里的一一对应。
   */
  async function postCommand(name) {
    if (!host) await connectExistingHost();
    return post('/command', { name });
  }

  /** 读宿主的当前设置。老宿主上没有这条路由，返回 null（调用方据此把整块藏起来）。 */
  async function fetchSettings() {
    if (!host) await connectExistingHost();
    if (!host) return null;
    try {
      const res = await fetch(`http://127.0.0.1:${host.port}/settings`, {
        headers: { 'x-skyline-token': host.token },
        cache: 'no-store',
      });
      if (!res.ok) return null;
      return await res.json();
    } catch (e) {
      log('读宿主设置失败', String(e));
      return null;
    }
  }

  // ── 播放控制：宿主 → 插件的反向通道 ────────────────────────
  //
  // 工具栏上那三个按钮（上一曲 / 播放暂停 / 下一曲）按在**宿主**那边，而真正能操作播放
  // 的只有插件（它在网易云的页面里）—— 所以宿主把命令攒进一个队列，插件来取。
  // 通道是 `GET /control`：宿主平时只被动收推送，这是唯一一条反过来的路。

  /** 宿主的命令名 → 网易云内部那两个 action 的写法。 */
  const CONTROL_ACTIONS = {
    prev: { type: 'playing/jump2Track',
      payload: { flag: -1, type: 'call', triggerScene: 'miniBar' } },
    next: { type: 'playing/jump2Track',
      payload: { flag: 1, type: 'call', triggerScene: 'miniBar' } },
    playPause: { type: 'playing/switchResumeOrPause', payload: { triggerScene: 'miniBar' } },
  };

  /** 走到「网易云自己的热键」那一级时用的名字（见 reactHotkeyFrom）。 */
  const CONTROL_HOTKEYS = { prev: 'playprev', next: 'playnext', playPause: 'play_pause' };

  /**
   * 底部播放条的 DOM 锚点。梯子两级都从它出发。
   *
   * 首选外面那个 wrapper：它的 React 组件层级更浅，dispatch 就在附近；`.cmd-space.btns`
   * 是按钮那一排，作为兜底（它的父级通常就是 wrapper）。
   */
  function playBarAnchor() {
    const doc = typeof document !== 'undefined' ? document : null;
    if (!doc?.querySelector) return null;
    let wrapper = null;
    try { wrapper = doc.querySelector('div[class*="DefaultBarWrapper"]'); } catch { /* 忽略 */ }
    if (wrapper) return wrapper;
    let btns = null;
    try { btns = doc.querySelector('.cmd-space.btns'); } catch { /* 忽略 */ }
    return btns?.parentElement ?? btns ?? null;
  }

  /**
   * 顺着 React fiber 往上找 `props` 里带某个函数的那个组件。
   *
   * 网易云的播放条是 React 写的，它自己的按钮点下去走的就是 `props.dispatch({type:
   * 'playing/jump2Track', ...})`。与其去点按钮，不如直接找那个 dispatch —— 语义与它自己
   * 的按钮完全一致，也不受按钮尺寸、位置改动的影响。
   *
   * React 把 fiber 挂在 DOM 节点的 `__reactFiber$xxx` 上（键名带随机后缀），老版本是
   * `__reactInternalInstance$xxx`，两个都认。找到之后先在本组件上找，再沿 return 往上。
   *
   * @param {Element} el 起点（播放条上的任意节点）
   * @param {string} prop 要找的 props 键名
   * @returns {Function|null}
   */
  function reactPropFrom(el, prop) {
    let node = el;
    // 30 层 DOM 祖先 / 40 层 fiber 是够用的宽松值 —— 找不着就是真没有，不是走得太浅
    for (let depth = 0; node && depth < 30; depth += 1) {
      let keys = [];
      try { keys = Object.keys(node); } catch { keys = []; }
      for (const key of keys) {
        if (!key.startsWith('__reactFiber$') && !key.startsWith('__reactInternalInstance$')) continue;
        let fiber = node[key];
        for (let up = 0; fiber && up < 40; up += 1) {
          const props = fiber.memoizedProps;
          if (props && typeof props[prop] === 'function') return props[prop];
          fiber = fiber.return;
        }
      }
      node = node.parentElement;
    }
    return null;
  }

  /**
   * 在 `.cmd-space.btns` 那一排里按**尺寸**认按钮。
   *
   * 40×40 那个是播放/暂停，两侧小一圈的是上一曲 / 下一曲（NCM 3.1.x 实测）。认不出来
   * 就返回 null —— 宁可什么都不做，也不要乱点一个按钮（点错就是切了别的东西）。
   */
  function playBarButton(cmd) {
    const doc = typeof document !== 'undefined' ? document : null;
    let btns = null;
    try { btns = doc?.querySelector?.('.cmd-space.btns'); } catch { btns = null; }
    if (!btns) return null;
    const size = (el) => {
      const r = el?.getBoundingClientRect?.();
      return r ? [Math.round(r.width), Math.round(r.height)] : null;
    };
    const kids = [...btns.children];
    if (cmd === 'playPause') {
      return kids.find((el) => { const s = size(el); return !!s && s[0] === 40 && s[1] === 40; }) ?? null;
    }
    const small = kids.filter((el) => { const s = size(el); return !!s && s[0] > 0 && s[0] <= 30; });
    return (cmd === 'prev' ? small[0] : small[small.length - 1]) ?? null;
  }

  /**
   * 一条控制命令走一遍梯子，一级一级降。每级的成败都进日志 —— 网易云内部结构变了
   * 之后，只有播放控制失败才会写入统一日志。
   *
   * @returns {boolean} 有没有哪一级成功
   */
  function tryControl(cmd) {
    const action = CONTROL_ACTIONS[cmd];
    if (!action) {
      log(`播放控制：宿主给了个不认识的命令 ${cmd}`);
      return false;
    }
    const anchor = playBarAnchor();
    if (!anchor) {
      log(`播放控制 ${cmd} 失败：页面上找不到播放条`);
      return false;
    }

    // 第 1 级：网易云内部的 dispatch。能摸到它自己的热键处理函数就优先用它 ——
    // 那是它给全局快捷键走的路，语义最稳。
    try {
      const hotkey = reactPropFrom(anchor, 'handleHotkey');
      if (hotkey) {
        hotkey(CONTROL_HOTKEYS[cmd]);
        log(`播放控制 ${cmd}：走网易云的热键 ${CONTROL_HOTKEYS[cmd]}`);
        return true;
      }
      const dispatch = reactPropFrom(anchor, 'dispatch');
      if (dispatch) {
        dispatch(action);
        log(`播放控制 ${cmd}：走 react dispatch ${action.type}`);
        return true;
      }
      log(`播放控制 ${cmd}：fiber 里没找到 dispatch`);
    } catch (e) {
      log(`播放控制 ${cmd}：第 1 级抛了`, String(e));
    }

    // 第 2 级：直接点它自己的按钮
    try {
      const btn = playBarButton(cmd);
      if (btn?.click) {
        btn.click();
        log(`播放控制 ${cmd}：走 DOM 点击`);
        return true;
      }
    } catch (e) {
      log(`播放控制 ${cmd}：第 2 级抛了`, String(e));
    }
    return false;
  }

  /**
   * 执行一条控制命令。两级都不行就等 300ms 再来一遍 —— 切歌那一瞬 DOM 正在重绘，
   * 那一下常常是白跑的。
   */
  async function runControl(cmd) {
    if (tryControl(cmd)) return;
    await sleep(300);
    if (tryControl(cmd)) return;
    log(`播放控制 ${cmd} 失败：react 里没找到 dispatch，DOM 里也没认出播放条`);
  }

  /**
   * 取一次宿主攒下的控制命令。
   *
   * 不启动宿主：这里每 250ms 轮询一次，宿主未运行时不发请求，等用户从侧栏打开。
   */
  async function pollControl() {
    if (!host) return;
    try {
      const res = await fetch(`http://127.0.0.1:${host.port}/control`, {
        headers: { 'x-skyline-token': host.token },
        cache: 'no-store',
      });
      if (!res.ok) {
        // 老宿主上没有这条路由。只写一次就够 —— 它每次轮询都会 404，刷日志没有意义。
        if (res.status === 404 && !notedNoControl) {
          notedNoControl = true;
          log('宿主没有 /control（老版本），工具栏上的播放控制不可用');
        }
        return;
      }
      const body = await res.json();
      for (const cmd of body?.cmds ?? []) await runControl(String(cmd));
    } catch {
      // 与 post 同一个处理：宿主可能被关掉了，下次要用之前重新探测
      forgetHost();
    }
  }
  let notedNoControl = false;

  /** 只响应明确的手动启动请求；无 manual 标记时仅探测已运行的宿主。 */
  async function ensureHost({ manual = false } = {}) {
    if (await connectExistingHost()) return true;
    if (!manual) return false;

    // 只由侧栏开关或设置页的明确启动按钮走到这里。
    const resolved = await resolveHostExe({ extract: true });
    if (!resolved?.path) {
      log('找不到天际屏宿主程序 overlay.exe，请重新安装完整 .plugin 插件包或在设置中手动指定路径');
      return false;
    }
    const exe = resolved.path;
    const staleMeta = readPort();
    if (staleMeta) log(`port.json 里的 ${staleMeta.port} 连不上，按「宿主崩了」处理，重新拉起`);
    log('拉起宿主', exe);
    // 第三个参数是 showWindow。宿主是 ShellExecuteExW 起的，nShow 会盖掉进程第一次
    // ShowWindow —— 传 false 的话悬浮窗一出来就是隐藏的，这是 util::exec 的行为。
    const ok = await betterncm.app.exec(`"${exe}"`, false, true);
    if (!ok) {
      log('exec 返回失败，检查上面那个路径是否存在');
      return false;
    }

    for (let i = 0; i < 40; i++) {
      await sleep(250);
      const found = readPort();
      // 只认「能答上健康检查」这一条。端口是否和刚才那个不同不作判据 —— 系统分配
      // 端口本来就可能复用，而 alive() 已经问过一遍了，那才是真正的事实。
      if (found && await alive(found.port)) {
        host = found;
        log(`宿主就绪 port=${found.port} pid=${found.pid}（等了 ${i * 250 + 250}ms）`);
        return true;
      }
    }
    log('等了 10 秒宿主也没就绪，查看 skyline.log');
    return false;
  }

  // ── 接管网易云自己的桌面歌词按钮 ─────────────────────────

  const RETIRED_SIDEBAR_TOGGLE_ID = 'skyline-lyric-toggle';
  const RETIRED_SIDEBAR_STYLE_ID = 'skyline-lyric-toggle-style';
  let nativeLyricsButton = null;
  let nativeLyricsToggleBusy = false;
  let nativeLyricsClickHooked = false;
  let nativeLyricsHookLogged = false;

  function paintNativeLyricsButton(running, busy = nativeLyricsToggleBusy) {
    if (!nativeLyricsButton?.isConnected) return;
    nativeLyricsButton.classList.toggle('skyline-lyric-native-active', running);
    nativeLyricsButton.classList.toggle('skyline-lyric-native-busy', busy);
  }

  function findPlayerActionControl(event) {
    const path = typeof event.composedPath === 'function'
      ? event.composedPath()
      : (() => {
        const nodes = [];
        for (let node = event.target; node; node = node.parentElement) nodes.push(node);
        return nodes;
      })();
    return path.find((node) => node instanceof Element
      && node.matches('button, .cmd-button, [role="button"], a')) ?? null;
  }

  function isInPlayerActionArea(control) {
    const side = control?.closest('.side.right-side, .side[class*="right"]');
    if (!side) return false;
    const wrapper = side.closest('div[class*="DefaultBarWrapper"], .default-bar-wrapper');
    return !wrapper || wrapper.contains(control);
  }

  function matchesKnownNativeLyricsButton(control) {
    try {
      const span = document.evaluate(
        '/html/body/div[2]/div[1]/section/div[4]/div[3]/div/div/div[2]/div[3]/div/button[2]/span',
        document,
        null,
        XPathResult.FIRST_ORDERED_NODE_TYPE,
        null,
      ).singleNodeValue;
      return !!span && span.closest('button') === control;
    } catch {
      return false;
    }
  }

  function collectReactLabelStrings(control) {
    const labels = [];
    const visit = (value, key = '', depth = 0, seen = new Set()) => {
      if (typeof value === 'string') {
        if (value.length <= 100 && (/label|title|tooltip|aria|icon|name|text|children/i.test(key)
          || /桌面\s*歌词|歌词|desktop.?lyrics?/i.test(value))) labels.push(value);
        return;
      }
      if (!value || typeof value !== 'object' || depth >= 3 || seen.has(value)) return;
      seen.add(value);
      let entries;
      try { entries = Object.entries(value).slice(0, 32); } catch { return; }
      for (const [childKey, child] of entries) {
        if (/label|title|tooltip|aria|icon|name|text|children/i.test(childKey)
          || (child && typeof child === 'object')) {
          visit(child, childKey, depth + 1, seen);
        }
      }
    };

    for (let node = control, depth = 0; node && depth < 5; node = node.parentElement, depth += 1) {
      let keys = [];
      try { keys = Object.keys(node); } catch { /* 忽略 */ }
      for (const key of keys) {
        if (!key.startsWith('__reactFiber$') && !key.startsWith('__reactInternalInstance$')) continue;
        let fiber = node[key];
        for (let up = 0; fiber && up < 8; up += 1, fiber = fiber.return) {
          visit(fiber.memoizedProps);
        }
      }
    }
    return labels;
  }

  function shouldHookNativeLyricsButton() {
    return cfg('hookNativeLyricsBtn', true) !== false;
  }

  function isNativeLyricsButton(control) {
    if (!isInPlayerActionArea(control)) return false;

    const labels = [];
    const nodes = [control, ...control.querySelectorAll('*')].slice(0, 40);
    for (const node of nodes) {
      if (typeof node.className === 'string') labels.push(node.className);
      for (const attr of ['aria-label', 'title', 'alt', 'data-title', 'data-tooltip',
        'data-tip', 'data-original-title', 'data-icon']) {
        const value = node.getAttribute?.(attr);
        if (value) labels.push(value);
      }
      const text = node.textContent?.trim();
      if (text && text.length <= 32) labels.push(text);
    }
    labels.push(...collectReactLabelStrings(control));

    const matchedByLabel = labels.some((value) => {
      const label = value.trim();
      const compact = label.replace(/\s+/g, '');
      return /桌面\s*歌词|desktop[\s._-]*lyrics?|desk[-_]?lyrics?/i.test(label)
        || /^(?:(?:显示|隐藏|打开|关闭|切换)(?:网易云)?桌面?歌词|网易云桌面歌词)$/.test(compact)
        || /^(?:歌词|词|lyrics?)$/i.test(compact)
        || /(?:^|[\s_-])(?:icon[-_])?lyrics?(?:$|[\s_-])/i.test(label);
    });
    if (matchedByLabel) return true;

    const hasExplicitOtherAction = labels.some((value) =>
      /音量|静音|列表|队列|音质|音效|循环|随机|模式|一起听|心动|喜欢|收藏|volume|mute|playlist|queue|quality|loop|shuffle/i
        .test(value));
    if (hasExplicitOtherAction) return false;

    // 绝对 XPath 仅作最后兜底，避免其他美化播放条插件调整按钮顺序时误拦截。
    return matchesKnownNativeLyricsButton(control);
  }

  function interceptNativeLyricsClick(event) {
    if (!shouldHookNativeLyricsButton()) return;
    const control = findPlayerActionControl(event);
    if (!control || !isNativeLyricsButton(control)) return;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    nativeLyricsButton = control;
    if (!nativeLyricsHookLogged) {
      nativeLyricsHookLogged = true;
      log('已接管网易云原生桌面歌词按钮点击');
    }
    void toggleOverlayFromNativeLyricsButton(control);
  }

  function hookNativeLyricsButton() {
    const doc = typeof document !== 'undefined' ? document : null;
    if (!doc?.addEventListener || nativeLyricsClickHooked) return;

    // 清理旧版本插入的按钮；隐藏规则也能覆盖热重载时旧 MutationObserver 的短暂重挂。
    doc.getElementById(RETIRED_SIDEBAR_TOGGLE_ID)?.remove();
    let retiredStyle = doc.getElementById(RETIRED_SIDEBAR_STYLE_ID);
    if (!retiredStyle) {
      retiredStyle = doc.createElement('style');
      retiredStyle.id = RETIRED_SIDEBAR_STYLE_ID;
      (doc.head ?? doc.documentElement).appendChild(retiredStyle);
    }
    retiredStyle.textContent = `
      #${RETIRED_SIDEBAR_TOGGLE_ID} { display: none !important; }
      .skyline-lyric-native-active { color: var(--md-sys-color-primary, #6486b8) !important; }
      .skyline-lyric-native-busy { opacity: .65; }
    `;
    doc.addEventListener('click', interceptNativeLyricsClick, true);
    nativeLyricsClickHooked = true;
    log('已安装网易云桌面歌词按钮点击钩子');
  }

  async function toggleOverlayFromNativeLyricsButton(button) {
    if (nativeLyricsToggleBusy) return;
    nativeLyricsButton = button;
    nativeLyricsToggleBusy = true;
    paintNativeLyricsButton(!!host, true);
    let runningAfterToggle = false;
    try {
      if (await connectExistingHost()) {
        const port = host.port;
        const ok = await post('/command', { name: 'quit' });
        if (ok) {
          log('网易云桌面歌词按钮：已请求关闭天际屏歌词');
          forgetHost();
          // 等宿主处理退出命令并移除 port.json，避免按钮短暂又读到旧状态。
          for (let i = 0; i < 20 && await alive(port); i += 1) await sleep(100);
        }
        runningAfterToggle = !ok;
      } else {
        const ok = await ensureHost({ manual: true });
        if (ok) {
          await postHeartbeat();
          if (lastEventSong) await fetchLyricsForSong(lastEventSong);
          await replayLatestTrack();
          log('网易云桌面歌词按钮：天际屏歌词已打开');
          runningAfterToggle = true;
        }
      }
    } catch (e) {
      log('网易云桌面歌词按钮处理失败', String(e));
    } finally {
      nativeLyricsToggleBusy = false;
      paintNativeLyricsButton(runningAfterToggle, false);
      refreshHostConnection();
      notifyPluginHostUi();
    }
  }

  async function refreshHostConnection() {
    if (hostRefreshInFlight) return;
    hostRefreshInFlight = true;
    try {
      const running = await connectExistingHost();
      paintNativeLyricsButton(running, nativeLyricsToggleBusy);
      if (!running) {
        replayedHostKey = null;
        return;
      }

      const connectedKey = `${host.pid ?? ''}:${host.port}`;
      // 插件热重载或宿主先于插件启动时，自动补发缓存的当前曲目。
      // 设置页的「启动天际屏」也会 replayLatestTrack；自动连上时必须走同一条路，
      // 否则旧歌词/颜色会一直留在宿主里，直到用户手动点一次按钮。
      if (lastEventSong && normalizeSongId(lastEventSong) !== currentSongId) {
        void fetchLyricsForSong(lastEventSong);
        return;
      }
      if (replayedHostKey !== connectedKey && replayInFlightHostKey !== connectedKey) {
        replayInFlightHostKey = connectedKey;
        void replayLatestTrack()
          .then((ok) => {
            if (ok && host && `${host.pid ?? ''}:${host.port}` === connectedKey) {
              replayedHostKey = connectedKey;
            }
          })
          .catch((e) => log('自动重播当前曲目失败', String(e)))
          .finally(() => {
            if (replayInFlightHostKey === connectedKey) replayInFlightHostKey = null;
          });
      }
    } finally {
      hostRefreshInFlight = false;
    }
  }

  // ── 歌词：拦住网易云自己的歌词响应 ────────────────────────
  //
  // 命中这几类：
  //   https://…/api/song/lyric/v1?id=…          eapi/weapi 各种前缀
  //   orpheus://localmusic/lyric                本地歌曲
  const LYRIC_URL = /song\/lyric|localmusic\/lyric|\/lyric\?/i;

  // 一份歌词散在好几个字段里：ytlrc / ttlrc 是逐字译文和逐字音译，不同接口给的
  // 组合不一样，都认。
  const LYRIC_KEYS = ['lrc', 'yrc', 'tlyric', 'ytlrc', 'ttlrc', 'romalrc', 'klyric'];

  /**
   * 从网易云的歌词响应里挖出原始文本。不同接口的包装层数不一样，所以往下找。
   *
   * 判据是「有没有歌词字段」而不是「歌词字段里有没有字」。对一首没有歌词的曲子，
   * 网易云回的是 lrc / yrc 都在、但都是空串 —— 那也是一份歌词，它的意思是
   * 「这首没有歌词」。把空串交下去，宿主会把画面清掉；若在这里返回 null，就会被
   * 当成「这不是歌词响应」，上一首的歌词会一直留在屏幕上不动。
   */
  function extractRaw(node, depth = 0) {
    if (!node || typeof node !== 'object' || depth > 4) return null;
    const pick = (v) => (v && typeof v.lyric === 'string' ? v.lyric : null);
    if (LYRIC_KEYS.some((k) => pick(node[k]) !== null)) {
      return {
        lrc: pick(node.lrc),
        yrc: pick(node.yrc),
        tlyric: pick(node.tlyric) ?? pick(node.ytlrc) ?? pick(node.ttlrc),
        romalrc: pick(node.romalrc),
      };
    }

    for (const key of ['data', 'lyric', 'lyrics', 'result', 'songs', 'payload']) {
      const found = extractRaw(node[key], depth + 1);
      if (found) return found;
    }
    return null;
  }

  let rawKey = null;   // 上一份歌词的指纹，用来去重
  // 上一份推出去的原始歌词。补推元数据时要原样再发一遍（见 pushMetaIfChanged）。
  let lastRawSent = null;
  // 宿主未运行时仍缓存最后一首歌词，用户打开天际屏时立即补发。
  let latestLyricsPayload = null;
  let lyricFetchSongId = null;
  let lyricFetchAttemptAt = 0;
  let lyricFetchPromise = null;
  // 当前这首歌的 id（从歌词 URL 或 onProcessLyrics 的参数上认出来）。兜底查详情要用它。
  let currentSongId = null;

  /**
   * 最近一次推给宿主的元数据。
   *
   * 换歌那一次是**全量**推（见 onLyricPayload），补推只看这里哪个字段变了 ——
   * 一秒一次的轮询因此不会刷屏。
   */
  const sentMeta = { accent: null, secondary: null, title: null, artist: null, coverUrl: null };
  /**
   * 现在卡片上那个歌名是哪条路来的。
   *
   * 用来挡住一种覆盖：getSong() 给的歌名是**权威**的，DOM 那边晚一步读到的东西不该
   * 把它盖掉（底部播放条是 React 画的，切歌瞬间可能还是上一首的内容）。
   */
  let sentTitleFrom = null;

  /**
   * 从一个「可能带后缀、可能带引号」的值里抠出纯数字的歌曲 id。
   *
   * 实机载荷长这样：`1338664017_HZ7B8C` —— 歌曲 id 加一段后缀。进度事件的第一个参数
   * 和 onProcessLyrics 的第二个参数都是这个形状，所以两边共用这一个函数。
   *
   * 要求至少 4 位：歌名之类的东西里随便一个数字不该被当成 id。
   */
  function normalizeSongId(value) {
    const text = typeof value === 'number' ? String(value)
      : typeof value === 'string' ? value : '';
    return /^\d{4,}/.exec(text)?.[0] ?? null;
  }

  /**
   * 歌词请求 URL 里的歌曲 id（`…/song/lyric/v1?id=1338664017`）。认不出返回 null。
   *
   * 拿它是为了回答一个纯靠时间答不出的问题：**这个位置是不是这首歌的**。
   */
  function songIdFromUrl(url) {
    return normalizeSongId(/[?&]id=(\d+)/.exec(url)?.[1] ?? null);
  }

  async function onLyricPayload(url, json, idHint) {
    const raw = extractRaw(json);
    if (!raw) return;
    const key = `${raw.lrc ?? ''}|${raw.yrc ?? ''}|${raw.tlyric ?? ''}`;
    if (key === rawKey) return;
    rawKey = key;

    const song = getSong();
    // 主题色有三路来头：Material You Theme 算好的调色板（白拿，颜色和播放器其它地方
    // 一致）、它的种子、或者让渲染器拿封面自己采（三级见 accentFromTheme）。getSong()
    // 在 NCM 3.1.23 上是断的，所以封面主要靠 DOM。**有 accent 就不去找封面了** ——
    // 桥优先用 accent，白找一趟没意义，而且日志会跟着乱（明明有颜色，却报一句「封面
    // 用不了」）。
    const accentInfo = accentFromTheme();
    const accent = accentInfo?.color ?? null;
    const secondary = accentInfo?.secondary ?? null;
    const coverUrl = song?.coverUrl ?? (accent ? undefined : coverFromDom() ?? undefined);

    // 这份歌词是哪首歌的。URL 里没有 id 时（onProcessLyrics 那条路）用调用方给的提示，
    // 两条都没有就认不出来 —— 那时下面「有没有歌名」的兜底也无从谈起。
    const lyricSong = songIdFromUrl(url) ?? normalizeSongId(idHint);
    currentSongId = lyricSong;
    // 只有**按 id 认人**的来源（getSong / 上一次问过的缓存详情）才进首次载荷。
    // DOM 来的歌名/歌手一律只走补推：切歌那一瞬底部播放条上挂的还是上一首的内容，
    // 塞进首次载荷的话卡片会先显示上一首的歌名，约一秒后才被补推纠正 —— 看着像闪了一下。
    const cached = lyricSong ? detailCache.get(lyricSong) : null;
    const title = song?.title ?? cached?.title;
    const artist = song?.artist ?? cached?.artist;
    const titleFrom = song?.title ? 'getSong' : cached?.title ? '详情缓存' : null;

    log(`歌词到手（${url.slice(0, 80)}）lrc=${raw.lrc?.length ?? 0} yrc=${raw.yrc?.length ?? 0} `
      + `tlyric=${raw.tlyric?.length ?? 0} id=${lyricSong ?? '?'} `
      + `歌名=${title ? `${title}（来自 ${titleFrom}）` : '暂时没有，等补推'}`
      // 主题色把「哪一级给的」一起写进去：真机上判断我们拿到的是 MyT 的成品调色板、
      // 它的种子，还是只能自己采封面，全看这一句（三级见 accentFromTheme）。
      + ` 主题色=${accentInfo ? `${accentInfo.color}（${accentInfo.from}）`
        : coverUrl ? `从封面采（${coverUrl}）` : '三条路都没拿到'}`);

    // 原始文本直接丢给宿主，解析在页面那边做（renderer/lyric-format.js 的
    // buildLyrics）—— 解析器只该有一份，而且那份已经有用例覆盖。
    //
    // 位置**只在新鲜时**跟着走。切歌那一瞬 lastPosMs 还是上一首的收尾值（实测
    // 204078ms），拿它去配新歌的歌词，画面就停在「新歌里对应 204 秒的那一句」——
    // 用户报的正是这个。不带这个字段时页面会把位置归零从头走，等下一次 sync 校准
    // （见 host-bridge.js 的 lyrics 分支）。
    //
    // 「新鲜」是两件事，缺一不可：
    //   * **是不是这首歌的** —— 进度事件里的歌曲 id 与这份歌词的歌曲 id 对不上，
    //     就是换歌了。这一层不能省：网易云是放到末尾才切的，事件往往**刚刚**才来过，
    //     只看新旧的话上一首的收尾位置会蒙混过关，一直要等到自愈之后才纠正。
    //   * **够不够新** —— 事件断了（回调被顶掉，见 healIfSilent）时位置就冻住了。
    // 任一层判不出来（id 形状变了、URL 里没有 id）就退回只看新旧，不会因此更糟。
    // onProcessLyrics 那条路给的不是真 URL，没有 id 可比，所以它只有第二层。
    const sameSong = !lyricSong || !lastEventSong || lyricSong === lastEventSong;
    const fresh = sameSong && Date.now() - lastEventAt <= FRESH_MS;

    sentMeta.accent = accent ?? null;
    sentMeta.secondary = secondary;
    sentMeta.coverUrl = coverUrl ?? null;
    sentMeta.title = title ?? null;
    sentMeta.artist = artist ?? null;
    sentTitleFrom = titleFrom;
    lastRawSent = raw;
    latestLyricsPayload = {
      title: sentMeta.title,
      artist: sentMeta.artist,
      secondary,
      coverUrl,
      raw,
      ...(accent ? { accent } : {}),
      ...(fresh ? { positionMs: Math.round(lastPosMs), playing: lastPlaying } : {}),
    };
    if (await connectExistingHost()) {
      await post('/lyrics', latestLyricsPayload);
    } else {
      log('歌词已缓存；等待用户从右侧栏打开天际屏');
    }

    // 歌名还没着落，而 DOM 此刻也没给出东西 —— 才去问详情接口（DOM 命中的话，补推
    // 那条路一秒内就会把它推上去，用不着发这个请求，这就是「DOM 优先」）。
    // **必须等首次载荷发完再做**：否则详情抢在换歌那一次之前把 title 补推上去，
    // 紧接着的首次载荷又会把它覆盖回 null（同一份歌词，去重看不出区别）。
    if (!title && lyricSong && !trackFromDom()) fetchSongDetail(lyricSong).then(() => pushMetaIfChanged());
  }

  /** 宿主刚启动时重发当前曲目与播放位置，不必等网易云再次请求歌词。 */
  async function replayLatestTrack() {
    if (!host) return false;
    let lyricsOk = true;
    if (latestLyricsPayload) {
      const payload = {
        ...latestLyricsPayload,
        title: sentMeta.title,
        artist: sentMeta.artist,
        secondary: sentMeta.secondary,
        raw: lastRawSent ?? latestLyricsPayload.raw,
      };
      if (sentMeta.accent) payload.accent = sentMeta.accent;
      else delete payload.accent;
      if (sentMeta.coverUrl) payload.coverUrl = sentMeta.coverUrl;
      else delete payload.coverUrl;
      lyricsOk = await post('/lyrics', payload);
    }
    const syncOk = await post('/sync', { positionMs: Math.round(lastPosMs), playing: lastPlaying });
    // 补抓到的歌名、歌手或主题色可能是在宿主关闭期间才到的。
    pushMetaIfChanged();
    return lyricsOk && syncOk;
  }

  /** 播放事件有歌曲 id、但网易云尚未请求歌词时，补取当前曲目的歌词。 */
  async function fetchLyricsForSong(songId) {
    const id = normalizeSongId(songId);
    if (!id) return false;
    if (currentSongId === id && latestLyricsPayload) return true;
    if (lyricFetchSongId === id && lyricFetchPromise) return lyricFetchPromise;
    if (lyricFetchSongId === id && Date.now() - lyricFetchAttemptAt < 15_000) return false;

    lyricFetchSongId = id;
    const request = (async () => {
      if (!await connectExistingHost()) return false;
      lyricFetchAttemptAt = Date.now();
      const url = `https://music.163.com/api/song/lyric?id=${id}&lv=-1&kv=-1&tv=-1`;
      log(`主动取歌词开始 id=${id}`);
      try {
        const response = await window.fetch(url, { credentials: 'include', cache: 'no-store' });
        if (!response.ok) {
          log(`主动取歌词 HTTP ${response.status} id=${id}`);
          return false;
        }
        const payload = await response.json();
        if (lastEventSong && normalizeSongId(lastEventSong) !== id) return false;
        if (!extractRaw(payload)) {
          log(`主动取歌词响应没有歌词字段 id=${id}`);
          return false;
        }
        await onLyricPayload(url, payload, id);
        log(`主动取歌词完成 id=${id}`);
        return true;
      } catch (e) {
        log(`主动取歌词失败 id=${id}`, String(e));
        return false;
      }
    })();
    lyricFetchPromise = request;
    try {
      return await request;
    } finally {
      if (lyricFetchPromise === request) lyricFetchPromise = null;
    }
  }

  /**
   * 元数据看护：主题色与歌名/歌手都可能比歌词慢一步。
   *
   * **主题色**：Material You Theme 要等新封面的 `<img>` load 完再 canvas 取色，而我们
   * 切歌时立刻就把歌词推走了 —— 那一刻读到的多半还是**上一首**的颜色。
   *
   * **歌名/歌手**：getPlayingSong() 在 NCM 3.1.23 上是断的，得靠 DOM 或详情接口，
   * 两者都可能比歌词晚（详情接口是网络请求，DOM 要等 React 重绘）。
   *
   * 所以这里一秒看一眼，哪个变了就用**同一份歌词**再推一遍，只带变了的那几项。
   *
   * 补推是安全的：渲染器收到「与屏幕上逐字段相同的歌词」时只更新元数据，既不重建行
   * 也不碰播放位置（见 host-bridge.js 里那段）。要是走 setLyrics 重建，正在走的时钟
   * 会被「没有位置就归零」那条分支打回去，为了换个歌名不值当。
   *
   * 复用 /lyrics 而不是新开一个路由：宿主只对 /lyrics 做整包透传（/sync、/settings
   * 都是解析字段的），新路由得改 C++、重编译还得重启宿主（会锁镜像）。
   */
  function pushMetaIfChanged() {
    if (!host || !lastRawSent) return;   // 宿主不在，或者还没推过歌词（没东西可配）
    const patch = {};

    // 主题色：MyT 已经算好的那个，白拿
    const accentInfo = accentFromTheme();
    const accent = accentInfo?.color ?? null;
    if (accent && accent !== sentMeta.accent) {
      log(`主题色变了，补推一次 ${sentMeta.accent ?? '(无)'} -> ${accent}`);
      patch.accent = accent;
      sentMeta.accent = accent;
    }

    // 待播放行使用同一套 MD3 动态调色板的 secondary role。若当前 MyT 版本没有发布
    // secondary，就显式清空，让渲染器退回当前 primary，不能沿用上一首的 secondary。
    const secondary = accentInfo?.secondary ?? null;
    if (secondary !== sentMeta.secondary) {
      patch.secondary = secondary;
      sentMeta.secondary = secondary;
    }

    // 歌名/歌手：DOM 优先，都没有就去问详情接口（异步，回来了自己再推一次）。
    // getSong() 不在这里查 —— 它每调一次都要在框架里摸一遍内部函数，一秒一次太贵，
    // 而且换歌时 onLyricPayload 已经问过它了。
    const late = lateTrackMeta();
    if (late?.title && late.title !== sentMeta.title) {
      patch.title = late.title;
      sentMeta.title = late.title;
      sentTitleFrom = late.from;
      // 是哪条路命中的要落进日志 —— 底部播放条那几个类名带版本哈希，选择器一旦失效
      // 就只剩这一行能说明「歌名是从哪儿来的」（见 trackFromDom）。
      log(`歌名来自 ${late.from}：${late.title}${late.artist ? ` / ${late.artist}` : ''}`);
    }
    if (late?.artist && late.artist !== sentMeta.artist) {
      patch.artist = late.artist;
      sentMeta.artist = late.artist;
    }
    // 详情接口还顺带给出真 https 封面（DOM 上那个多半是 orpheus://，渲染器加载不了）。
    // 有主题色时不必给 —— 渲染器优先用 accent，白推一趟。
    if (late?.coverUrl && late.coverUrl !== sentMeta.coverUrl && !sentMeta.accent) {
      patch.coverUrl = late.coverUrl;
      sentMeta.coverUrl = late.coverUrl;
    }

    if (Object.keys(patch).length) {
      log('补推元数据', patch);
      post('/lyrics', { raw: lastRawSent, ...patch });
    }
  }

  /**
   * 此刻能拿到的歌名/歌手 —— 补推那条路上的取值顺序：**DOM 优先，详情接口兜底**
   * （详情请求本身又只在 DOM 也没给出东西时才发，见下面那段）。
   *
   * 只有一种情况会让 DOM 排到后面：`sentTitleFrom === 'getSong'`。那是权威来源
   * （框架摸出来的歌曲对象），DOM 晚一步读到的东西不该把它盖掉。
   */
  function lateTrackMeta() {
    const dom = trackFromDom();
    if (dom?.title && sentTitleFrom !== 'getSong') return { ...dom, coverUrl: null };

    if (!currentSongId) return null;
    const cached = detailCache.get(currentSongId);
    if (cached?.title) return { ...cached, from: '详情接口' };

    // 这首歌还没问过详情，而 DOM 此刻也没给出东西 —— 去问一次。fetchSongDetail 内部
    // 有「先占坑再 await」的去重和 1.5s 超时，所以一秒一次的轮询不会重复发请求。
    fetchSongDetail(currentSongId).then((d) => { if (d) pushMetaIfChanged(); });
    return null;
  }

  /** 网易云自己也会用 window.onProcessLyrics 收歌词；有就顺一份，没有也不影响。 */
  function hookOnProcessLyrics() {
    const prev = window.onProcessLyrics;
    if (typeof prev !== 'function') return false;
    if (prev.__skyWrapped) return true;
    const wrapped = function (lyric, songId) {
      try {
        // 载荷就是歌词对象本身，直接交下去（onLyricPayload 里会挖出 lrc/yrc）
        if (extractRaw(lyric)) {
          onLyricPayload(`onProcessLyrics(${songId ?? '?'})`, { data: lyric }, songId);
        }
      } catch (e) { log('onProcessLyrics 处理失败', String(e)); }
      return prev.apply(this, arguments);
    };
    wrapped.__skyWrapped = true;
    window.onProcessLyrics = wrapped;
    log('window.onProcessLyrics 已挂上');
    return true;
  }

  function wrapFetch() {
    const orig = window.fetch;
    if (typeof orig !== 'function') return false;
    if (orig.__skyWrapped) return true;
    const wrapped = function (input, init) {
      const url = typeof input === 'string' ? input : (input?.url ?? '');
      const p = orig.apply(this, arguments);
      if (LYRIC_URL.test(url)) {
        p.then((res) => res.clone().text())
          .then((text) => { try { onLyricPayload(url, JSON.parse(text)); } catch {} })
          .catch(() => {});
      }
      return p;
    };
    wrapped.__skyWrapped = true;
    window.fetch = wrapped;
    return true;
  }

  function wrapXhr() {
    if (typeof XMLHttpRequest === 'undefined' || !XMLHttpRequest.prototype) return false;
    const open = XMLHttpRequest.prototype.open;
    const send = XMLHttpRequest.prototype.send;
    if (open.__skyWrapped && send.__skyWrapped) return true;
    if (!open.__skyWrapped) {
      const wrappedOpen = function (method, url) {
        this.__skyUrl = url;
        return open.apply(this, arguments);
      };
      wrappedOpen.__skyWrapped = true;
      XMLHttpRequest.prototype.open = wrappedOpen;
    }
    if (!send.__skyWrapped) {
      const wrappedSend = function () {
        const url = this.__skyUrl;
        if (url && LYRIC_URL.test(url)) {
          this.addEventListener('load', () => {
            try { onLyricPayload(url, JSON.parse(this.responseText)); } catch {}
          });
        }
        return send.apply(this, arguments);
      };
      wrappedSend.__skyWrapped = true;
      XMLHttpRequest.prototype.send = wrappedSend;
    }
    return true;
  }

  // ── 歌曲 ──────────────────────────────────────────────────

  function getSong() {
    let raw = null;
    try { raw = betterncm.ncm.getPlayingSong(); } catch { return null; }
    const d = raw?.data ?? raw;
    if (!d) return null;
    // 封面字段在不同版本里叫法不一样，能拿到就拿，拿不到主题色就退回渲染器的默认值。
    const cover = d.album?.picUrl ?? d.al?.picUrl ?? d.album?.blurPicUrl ?? undefined;
    const artist = (d.artists ?? d.ar ?? []).map((a) => a.name).filter(Boolean).join(' / ');
    return { id: d.id, title: d.name, artist: artist || undefined, coverUrl: cover };
  }

  // ── 主题色 ────────────────────────────────────────────────
  //
  // getSong() 在 NCM 3.1.23 上返回 null（BetterNCM 那个接口是「摸」出来的，版本一变
  // 就断），所以封面不能只靠它。按「谁更好看」排，三条来路：
  //
  //   1. Material You Theme **算完之后**的调色板。它把封面主色当种子，喂进 Google
  //      material-color-utilities 的 HCT 空间（感知色相/彩度/明度），按亮暗两套
  //      scheme 生成一整张调色板，就发布在同一个页面的 CSS 变量上 —— 白拿，而且
  //      这才是 MyT 界面上那个好看的颜色（见 paletteFromTheme）。
  //   2. 退到它的**种子**（window.mdCoverDominantColor）。种子是原料：48×48 → Celebi
  //      量化 → Score 选最大色簇，出来的是原样最饱和的那一簇（实测 `#15fdfd`，顶格
  //      的青），画在暗底歌词上很扎眼。留着它是因为调色板哪天读不到了，它至少还是
  //      「这首歌的色」—— 也就是精确退回改动前的行为。
  //   3. 自己从 DOM 里找封面图，交给渲染器采样。
  //
  // 渲染器那边 host-bridge.js 的优先级本来就是「accent 优先，coverUrl 兜底」，所以
  // 几条都给也不会白采一次。

  /**
   * MyT 在没有种子时照样会发布的那两个占位灰，归一成 `#rrggbb` 的样子。
   *
   * 它内部那张 `--md-dynamic-*` 的表里写死着 `rgb(128, 128, 128)`（浅色）与
   * `rgb(180, 180, 180)`（暗色），取不到种子时就拿这两个顶上。照单全收的话歌词会从
   * 「有颜色」退化成一片灰 —— 比用种子还糟，所以命中就当它根本没有调色板，往下走。
   */
  const MYT_FALLBACK_GREYS = ['#808080', '#b4b4b4'];

  /**
   * 读一个自定义属性当前算出来的值。
   *
   * 先问 document.body 再问 documentElement：自定义属性会继承，声明在 `html` /
   * `:root` / `body` 上（甚至藏在它注入的那张带 `!important` 的覆盖表里）的，从 body
   * 上都读得到；反过来只看 documentElement 就会漏掉声明在 body 上的那种。
   */
  function cssVarOf(name) {
    const doc = typeof document !== 'undefined' ? document : null;
    if (!doc || typeof getComputedStyle !== 'function') return '';
    for (const el of [doc.body, doc.documentElement]) {
      if (!el) continue;
      try {
        const v = getComputedStyle(el).getPropertyValue(name);
        if (v && v.trim()) return v.trim();
      } catch { /* 这个元素读不到就试下一个 */ }
    }
    return '';
  }

  /**
   * `rgb(r, g, b)` / `#rrggbb` 一律归一成 `#rrggbb`；认不出返回 null。
   *
   * MyT 发布的是 `rgb(...)` 字符串（它是 `"rgb(" + r + ", " + g + ", " + b + ")"` 拼的），
   * 而我们一路推给渲染器的都是 `#rrggbb`，在这儿统一。
   */
  function normalizeColor(text) {
    if (typeof text !== 'string') return null;
    const t = text.trim();
    if (!t) return null;
    const hex = /^#([0-9a-f]{6})$/i.exec(t);
    if (hex) return `#${hex[1].toLowerCase()}`;
    // 别的 hex 写法（3 位、8 位、带 alpha）一律不认 —— 下面那个数字正则会从 `#0b0c0d`
    // 里把数字抠出来拼成 `#000000`，认不出好过认错。
    if (t.startsWith('#')) return null;
    const m = /(\d{1,3})\D+(\d{1,3})\D+(\d{1,3})/.exec(t);
    if (!m) return null;
    const parts = m.slice(1, 4).map(Number);
    if (parts.some((n) => !Number.isFinite(n) || n > 255)) return null;
    return `#${parts.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
  }

  /**
   * 两套可选的调色板。选哪套由设置页的「歌词取色方案」定（`accentScheme`，默认 `dark`）：
   *
   *   * `dark`  —— 暗色 scheme 的 primary。Material 规定暗面取 tone 80：**亮而柔**，
   *     画在深色底上就是一串发亮的字。
   *   * `light` —— 亮色 scheme 的 primary，tone 40：**更深、更饱和**，也就是 MyT 在浅色
   *     主题下画界面用的那个色。
   *
   * 两套都是 MyT 从同一个封面种子里生成的，只是取了 tone 不同的一半 —— 所以「换一个」
   * 不会跑出这首歌的色系。
   *
   * 名字里的「浅/深」说的是**取出来的颜色本身**（也就是歌词字色），不是主题的明暗：
   * 设置页里那两项就是照这个写的，免得被读成「字体颜色」的深浅。
   */
  const ACCENT_SCHEMES = {
    dark: ['--md-dynamic-dark-primary', 'MyT 浅色调色板'],
    light: ['--md-dynamic-light-primary', 'MyT 深色调色板'],
  };
  const SECONDARY_SCHEMES = {
    dark: '--md-dynamic-dark-secondary',
    light: '--md-dynamic-light-secondary',
  };
  const ACCENT_SCHEME_DEFAULT = 'dark';

  /** 当前选中的取色方案。配置里是个不认识的值（手改过）时退回默认。 */
  function accentScheme() {
    const v = cfg('accentScheme', ACCENT_SCHEME_DEFAULT);
    return ACCENT_SCHEMES[v] ? v : ACCENT_SCHEME_DEFAULT;
  }

  /**
   * Material You Theme 算好的调色板（HCT 之后的结果）。
   *
   * 先读设置里选中的那一套；读不到（MyT 版本不同、变量被改名）就退到它**此刻生效**的
   * 那个 accent —— 那个写在 document.body 的行内样式上，暗色主题下等于暗色 primary、
   * 浅色主题下等于亮色 primary，至少还是 MyT 的配色，比直接掉回种子强。
   *
   * 它取的是「当前色源」的调色板：色源默认是封面，用户改成自定义颜色时跟随自定义 ——
   * 那正是用户自己挑的配色，跟随它就是对的。（种子那一级才必须固定取封面主色。）
   *
   * @returns {{color: string, secondary: string|null, from: string}|null} 没有可用调色板时返回 null
   */
  function paletteFromTheme() {
    for (const [name, from] of [
      ACCENT_SCHEMES[accentScheme()],
      ['--md-accent-color', 'MyT 当前主题色'],
    ]) {
      const color = normalizeColor(cssVarOf(name));
      if (!color) continue;
      // 占位灰 = 它根本没有调色板（没取到种子）。这时宁可自己去采封面。
      if (MYT_FALLBACK_GREYS.includes(color)) continue;
      const secondary = normalizeColor(cssVarOf(SECONDARY_SCHEMES[accentScheme()]));
      return {
        color,
        from,
        secondary: secondary && !MYT_FALLBACK_GREYS.includes(secondary) ? secondary : null,
      };
    }
    return null;
  }

  /**
   * Material You Theme 采出来的封面主色**种子**。
   *
   * 它把结果发布在 window.mdCoverDominantColor 上，是一个 ARGB 整数（缓存文件里就是
   * 4281235887 这个样子）。也有版本可能直接给字符串，一并认。
   *
   * 这是调色板的原料，不是 MyT 界面上显示的那个颜色（见 paletteFromTheme）。特意取
   * **封面**主色而不是它当前生效的色源：调色板读不到时退回这一级，那时「这首歌的封面
   * 是什么色」是唯一说得通的依据。
   *
   * @returns {string|null} `#rrggbb`，没有就返回 null（调用方退回自己采样）
   */
  function seedFromTheme() {
    let v;
    try { v = window.mdCoverDominantColor; } catch { return null; }
    if (typeof v === 'string') return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null;
    if (typeof v !== 'number' || !Number.isFinite(v)) return null;
    // ARGB：低 24 位才是颜色，最高位是 alpha（MyT 给的是 0xFF……）
    const rgb = (v >>> 0) & 0xffffff;
    return rgb ? `#${rgb.toString(16).padStart(6, '0')}` : null;
  }

  /**
   * 给歌词用的主题色：MyT 的成品优先，其次它的种子，都没有就 null（调用方退回自己采）。
   *
   * @returns {{color: string, from: string, secondary?: string|null}|null} `#rrggbb` 主色、
   *   可选的 MD3 secondary role 和颜色来源。来源只进日志，方便现场排查取色路径。
   */
  function accentFromTheme() {
    const palette = paletteFromTheme();
    if (palette) return palette;
    const seed = seedFromTheme();
    return seed ? { color: seed, from: 'MyT 主色种子' } : null;
  }

  /** 封面图的候选选择器，照搬 Material You Theme（都在 NCM 3.x 的页面上验证过）。 */
  const COVER_SELECTORS = [
    '#page_pc_mini_bar img',        // 底部播放条：永远在，首选
    '#VINYL_COVER_ELEMENT_ID img',  // 播放页的黑胶
    '.cover-container-rotate img',
    '.cover-area img',
    '.TrackInfoContainer img',
  ];

  /** 渲染尺寸够大吗 —— 滤掉图标、占位图、还没加载出来的。 */
  function isBigEnough(img) {
    let r;
    try { r = img?.getBoundingClientRect?.(); } catch { return false; }
    return !!r && r.width > 24 && r.height > 24;
  }

  /** 这一张是我们能用的封面吗 —— MyT 的判据：http(s) 且渲染尺寸 > 24×24。 */
  function looksLikeCover(img) {
    return typeof img?.src === 'string' && /^https?:/i.test(img.src) && isBigEnough(img);
  }

  /**
   * 这张是「真封面，但是我们用不了」的那种吗。
   *
   * `orpheus://cache/…` 是网易云进程内部的协议，渲染器是独立进程，加载不了。单独认
   * 出来是为了写日志 —— 否则「页面上明明有封面，怎么没颜色」查不出来。
   * data: / blob: 那种是占位图，不算，免得日志乱叫。
   */
  function isUnusableCover(img) {
    return typeof img?.src === 'string' && img.src.startsWith('orpheus://') && isBigEnough(img);
  }

  /**
   * 从页面 DOM 里找当前歌曲的封面地址。
   *
   * @returns {string|null} http(s) 的封面地址；没有就返回 null
   */
  function coverFromDom() {
    const doc = typeof document !== 'undefined' ? document : null;
    if (!doc?.querySelectorAll) return null;
    let sawUnusable = false;
    for (const sel of COVER_SELECTORS) {
      let imgs;
      try { imgs = doc.querySelectorAll(sel); } catch { continue; }
      for (const img of imgs ?? []) {
        if (looksLikeCover(img)) return img.src;
        if (isUnusableCover(img)) sawUnusable = true;
      }
    }
    // 一条都没取到时说明一句，否则日志里只有「没颜色」，看不出是哪一步断的。
    if (sawUnusable) log('页面上只有 orpheus:// 封面（网易云进程内部的协议），渲染器加载不了');
    return null;
  }

  // ── 歌名 / 歌手 ───────────────────────────────────────────
  //
  // getSong() 在 NCM 3.1.23 上返回 null，所以歌名得另找出路。按「谁更可信」排：
  //
  //   1. getSong()            —— 别的 NCM 版本上它是好的，有就用（见 onLyricPayload）
  //   2. 底部播放条的 DOM 文本 —— 页面当场就有，不用等、不用发请求
  //   3. 按 id 拉 song/detail  —— 前两条都没有时的兜底（见 fetchSongDetail）
  //
  // 2 和 3 都只走**补推**（pushMetaIfChanged），不塞进换歌那一次的首次载荷 ——
  // 切歌那一瞬底部播放条上挂的还是上一首的歌名，塞进去卡片会先显示错的（见那里的注释）。

  /**
   * 底部播放条里歌名/歌手的候选容器。
   *
   * 这几个类名带哈希后缀（`songPlayInfo_s1140jsx`），随版本会变，所以一律**前缀**匹配。
   * 命中不了也不要紧：落到 fetchSongDetail 那条路，功能不受影响，日志里能看出走的哪条。
   *
   * 本机 3.1.23 的实测结构（`C:\betterncm\md33recon-rootlayout.txt`）：
   *   footer > … > div.DefaultBarWrapper_d196mrsa > div.side > div.left
   *          > { div.miniVinylWrapper（封面）, div.songPlayInfo_s1140jsx（歌名/歌手） }
   * 歌名与歌手是里面的 `div.title`（首个子 span）与 `span.author` —— 这两个是**非**
   * 哈希类名（同一段 JSX 里写死的），所以能直接选。
   *
   * needArtist 是给「这个容器够不够专一」留的余地：songPlayInfo 只装这一首歌，最可信；
   * 另外两个容器更大（整条播放条 / 整个黑胶块），选出来的可能是别处的标题，所以要求
   * 它们至少得选出个歌手来，否则宁可不认。
   */
  const TRACK_SELECTORS = [
    { sel: '[class*="songPlayInfo"]', needArtist: false },
    { sel: '#page_pc_mini_bar', needArtist: true },
    { sel: '[class*="DefaultBarWrapper"]', needArtist: true },
  ];

  function textOf(el) {
    const t = el?.textContent;
    return typeof t === 'string' ? t.replace(/\s+/g, ' ').trim() : '';
  }

  /**
   * 从一个容器里选歌名：`.title` 下第一个**不是** `.link` / `.author` 的 span。
   *
   * 那一段 JSX 是 `div.title > span(歌名) + span.link("-") + span.author(歌手)` ——
   * 分隔符和歌手也在里面，所以不能直接取 `.title` 的 textContent（会得到
   * 「歌名-歌手」一长串）。
   *
   * 备选 `.main-title` / `.vinly-title`：播放页那边用的是这两个类名，同一份 bundle 里
   * 能找到。都没有就退回 `.title` 整体的文本 —— 宁可带个「-歌手」的尾巴，也比空着强。
   */
  function titleFromBox(box) {
    const title = box?.querySelector?.('.title');
    if (title) {
      for (const span of title.querySelectorAll('span')) {
        if (span.classList?.contains('link') || span.classList?.contains('author')) continue;
        const t = textOf(span);
        if (t) return t;
      }
      const whole = textOf(title);
      if (whole) return whole;
    }
    for (const sel of ['.main-title', '.vinly-title']) {
      const t = textOf(box?.querySelector?.(sel));
      if (t) return t;
    }
    return '';
  }

  /** 从页面 DOM 里读出当前歌曲的歌名/歌手。读不到返回 null（不是空对象）。 */
  function trackFromDom() {
    const doc = typeof document !== 'undefined' ? document : null;
    if (!doc?.querySelectorAll) return null;
    for (const { sel, needArtist } of TRACK_SELECTORS) {
      let boxes;
      try { boxes = doc.querySelectorAll(sel); } catch { continue; }
      for (const box of boxes ?? []) {
        const title = titleFromBox(box);
        const artist = textOf(box.querySelector?.('.author'));
        if (!title) continue;
        if (needArtist && !artist) continue;
        return { title, artist: artist || null, from: sel };
      }
    }
    return null;
  }

  /**
   * 按歌曲 id 向 music.163.com 拉一次详情。
   *
   * 这是三条来路里的兜底，只在没有歌名时才调用（见 lateTrackMeta）。同一个 id 只发
   * 一次：缓存里先放一个占位条目再去 await，所以并发进来的第二次调用直接拿到占位。
   *
   * 这个接口无需登录、无加密（本机实测）：`GET /api/song/detail/?ids=[id]` 返回
   * `songs[0].name` / `artists[].name` / `album.picUrl`。请求走的是页面自己的 fetch，
   * 与插件已经拦下的 /song/lyric 同源同条件，不是新的风险面。
   *
   * @returns {Promise<{title:string, artist:string|null, coverUrl:string|null}|null>}
   *          拿不到一律 null，调用方当成「这条路也没有」
   */
  const detailCache = new Map();   // id -> 详情对象 / null（null = 问过了，没有）

  async function fetchSongDetail(id) {
    if (!id) return null;
    if (detailCache.has(id)) return detailCache.get(id);
    // 先占位再去 await：轮询每秒一次，不占位的话同一首歌会连着发好几个请求
    detailCache.set(id, null);

    const url = `https://music.163.com/api/song/detail/?ids=[${id}]`;
    // 1.5 秒还没回来就当没有。宿主那边卡片是靠歌词开唱的，等太久没意义；
    // 超时只是「这次没有歌名」，不缓存失败结果之外的任何东西。
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ac ? setTimeout(() => ac.abort(), 1500) : 0;
    try {
      const res = await fetch(url, ac ? { signal: ac.signal } : undefined);
      if (!res.ok) { log(`歌曲详情 HTTP ${res.status}（id=${id}），这首没有歌名`); return null; }
      const json = await res.json();
      const song = json?.songs?.[0];
      const title = typeof song?.name === 'string' ? song.name.trim() : '';
      if (!title) { log(`歌曲详情里没有歌名（id=${id}）`); return null; }
      const artist = (song.artists ?? []).map((a) => a?.name).filter(Boolean).join(' / ');
      const detail = {
        title,
        artist: artist || null,
        coverUrl: song.album?.picUrl ?? null,
      };
      detailCache.set(id, detail);
      log(`歌曲详情到手（id=${id}）${title} / ${detail.artist ?? '?'}`);
      return detail;
    } catch (e) {
      log(`歌曲详情请求失败（id=${id}）`, String(e));
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // ── 进度 ──────────────────────────────────────────────────
  //
  // channel 上的事件，载荷是 (歌曲 id, 值) —— 值在最后一个参数上。用 find() 去找
  // 「第一个数字」会先撞上歌曲 id（RefinedNowPlayingNext 的 Vt(e, t) 也是取第二个
  // 参数当秒数）。两个事件的载荷形状都没有公开文档，所以这里把见过的几种都认下来；
  // 认不出来就保持原状态，并把原始载荷写进日志 —— 日志是唯一能确认某个版本到底发
  // 什么的地方。
  //
  // 拿不到 channel 就退化成「不推进度」——宿主那边会按最后一次校准值自己插值，
  // 画面不至于停，只是拖进度条之后会偏。

  /** 位置跟歌词一起推的时候，最多允许它旧到这个程度（毫秒）。见 onLyricPayload。 */
  const FRESH_MS = 4000;
  /** 多久没收到进度/状态事件就认为回调已经掉了。见 healIfSilent。 */
  const SILENCE_MS = 4000;
  /** 自愈之间至少隔这么久，免得日志被刷满；静默越久放得越宽（见 healIfSilent）。 */
  const HEAL_MIN_INTERVAL_MS = 10000;
  const HEAL_MAX_INTERVAL_MS = 60000;
  /** 多久看一眼进度事件还活着没有。 */
  const HEAL_TICK_MS = 2000;
  /** 多久看一眼主题色/歌名变了没有（见 pushMetaIfChanged）。 */
  const ACCENT_TICK_MS = 1000;
  /**
   * 多久取一次宿主攒下的播放控制命令（见 pollControl）。
   *
   * 250ms 是「按下去就觉得响应了」的量级，而一次空取只是一个本地回环 GET —— 比进度
   * 事件的频率还低。
   */
  const CONTROL_POLL_MS = 250;

  let lastPosMs = 0;
  let lastPlaying = false;
  let lastSentMs = -1e9;
  let lastSentPlaying = null;
  // 最近一次真的收到进度/状态事件的时刻（Date.now()）。两处看护都靠它：
  //   * 位置跟着歌词一起推的时候必须**新鲜**（见 onLyricPayload 里的 FRESH_MS）
  //   * 静太久说明回调被顶掉了，自己重新注册（见 healIfSilent）
  // 初值取当下：刚启动就推送歌词时位置也确实是 0，不该判成「过期」。
  let lastEventAt = Date.now();
  // 最近一次进度/状态事件说的是哪首歌（从载荷里抠出来的数字 id，见 songIdFromArgs）。
  // 位置是**属于某首歌**的 —— 换歌之后哪怕事件刚刚才来过，那个位置也是上一首的。
  let lastEventSong = null;
  let lastHealAt = 0;       // 上一次自愈的时刻，用来限流
  let healGap = HEAL_MIN_INTERVAL_MS;   // 自愈的最小间隔，静默越久放得越宽
  let healCount = 0;
  let probe = 0;            // 自愈之后头几条事件的原始载荷写进日志，用来核对形状
  let healTimer = null;     // 看护定时器（healIfSilent），全插件只留一个
  let progressSeen = 0;   // 前几次的原始载荷写进日志，用来核对这个版本的发法
  let stateSeen = 0;
  // onPlayState 有没有给过权威的播放状态。给过之后，进度事件就不再能翻这个状态了
  // —— 否则暂停会被下一条进度事件冲掉，见 onPlayProgress 里那段。
  let stateKnown = false;

  /**
   * 播放位置（秒）。
   *
   * 实测载荷是 (歌曲 id, 位置秒, 状态) —— **三个**参数，位置在第二个上。
   * RefinedNowPlayingNext 的 Vt(e, t) 取的也是第二个参数。
   *
   * 别去取「最后一个数字」：那是状态。之前的调试记录里就是这么把 145.02 读成 1 的 ——
   * 进度被钉死在 1 秒，宿主那边只有一个开头的位置，之后全靠自己插值，于是歌词
   * 永远停在第一行、和歌对不上。看起来像卡死，其实是位置源错了。
   */
  function parsePosition(args) {
    // 从第二个参数开始找，第一个是歌曲 id，不能被当成秒数
    for (let i = args.length > 1 ? 1 : 0; i < args.length; i++) {
      const a = args[i];
      if (typeof a === 'number' && Number.isFinite(a)) return a;
      // 有的版本给的是个对象
      if (a && typeof a === 'object') {
        for (const k of ['position', 'progress', 'currentTime', 'time']) {
          if (typeof a[k] === 'number' && Number.isFinite(a[k])) return a[k];
        }
      }
    }
    return null;
  }

  /** 在不在播。布尔 / 0|1|2 / "pause"|"resume" 三种都认，认不出来返回 null。 */
  function parsePlayFlag(args) {
    const last = args[args.length - 1];
    if (typeof last === 'boolean') return last;
    if (typeof last === 'number' && Number.isFinite(last)) {
      if (last === 1) return true;          // 1 = 播
      if (last === 0 || last === 2) return false;   // 0 = 停，2 = 暂停
      return null;
    }
    if (typeof last === 'string') {
      // 取复合串的最后一段 —— RNP 的 Ae() 就是把状态按 "|" 切开后读最后一段的
      const tail = last.trim().toLowerCase().split('|').pop();
      if (/^(resume|play|playing|started?)$/.test(tail)) return true;
      if (/^(pause|paused|stop|stopped|end|ended)$/.test(tail)) return false;
    }
    return null;
  }

  /**
   * 进度/状态载荷里说的是哪首歌。
   *
   * 实机载荷长这样：`[1338664017_HZ7B8C, 26.35, 1]` —— 歌曲 id 加一段后缀；也有
   * 直接给纯数字的。抠不出来就返回 null，调用方退回「只看新旧」的老办法。
   */
  function songIdFromArgs(args) {
    return normalizeSongId(args[0]);
  }

  function throttleSync() {
    // 宿主还不在线时不要把「已发送」的水位推上去，否则等它起来之后，
    // 第一次真正该发的进度会因为「和上次一样」被判成重复而漏掉。
    if (!host) return;
    const moved = Math.abs(lastPosMs - lastSentMs) >= 250;
    if (!moved && lastPlaying === lastSentPlaying) return;
    lastSentMs = lastPosMs;
    lastSentPlaying = lastPlaying;
    post('/sync', { positionMs: Math.round(lastPosMs), playing: lastPlaying });
  }

  /**
   * 进度事件静太久就自己重新注册一次。
   *
   * 为什么需要：网易云的 channel.registerCall 是**单槽**的。LegacyHacker 把回调
   * 塞进 REGISTER_CALL_NS_LISTENER_MAP.nej[name]，同名再注册就把上一个顶掉
   * （见 orpheus.ntpk 里 vendors~app 的 makeHackyRegisterCallStub）。页面里任何
   * 一个组件重新注册这个事件，我们的回调就悄悄没了 —— 实测切歌之后进度事件再也
   * 不来，lastPosMs 冻在上一首的收尾位置（204078ms），新歌的歌词配着那个位置显示，
   * 画面就停在「新歌里对应 204 秒的那一句」。
   *
   * 同名重注册是幂等的：原生那边拿的是同一个 stub，只是把槽重新指向我们的回调。
   * 而且只在**真的收不到**事件时才做，不去抢别人正在用的槽。
   */
  function healIfSilent() {
    if (typeof channel === 'undefined' || typeof channel.registerCall !== 'function') return;
    const now = Date.now();
    if (now - lastEventAt < SILENCE_MS) return;
    // 静默越久，重试越稀：真的没在播时（用户关了播放器）也不至于把日志刷满。
    if (now - lastHealAt < healGap) return;
    lastHealAt = now;
    healGap = Math.min(healGap * 2, HEAL_MAX_INTERVAL_MS);
    healCount += 1;
    log(`进度事件静了 ${Math.round((now - lastEventAt) / 1000)}s，重新注册 channel 回调`
      + `（第 ${healCount} 次，上次位置 ${Math.round(lastPosMs)}ms）`);
    probe = 3;
    attachChannel();
  }

  // channel.registerCall 为单槽接口：对我们关注的事件做链式多播包装，
  // 避免覆盖其他插件或网易云自身后续注册的回调。
  const upstreamChannelListeners = new Map();
  let channelRegisterWrapped = false;
  let origRegisterCall = null;

  function handleChannelProgress(...args) {
    // 自愈之后头几条必须留下原始载荷：形状要是变了，这里是唯一的证据。
    if (probe > 0) { probe -= 1; log('（自愈后）onPlayProgress 载荷', args); }
    lastEventAt = Date.now();
    healGap = HEAL_MIN_INTERVAL_MS;
    const evSong = songIdFromArgs(args);
    if (evSong) {
      lastEventSong = evSong;
      if (host) void fetchLyricsForSong(evSong);
    }
    const seconds = parsePosition(args);
    // 上限一天的秒数：真读到歌曲 id 那种大数时在这里当场拦下，而不是把进度
    // 一跳到几十万秒，那会让画面直接跳到歌词末尾。
    if (seconds === null || seconds < 0 || seconds > 86400) {
      if (progressSeen++ < 5) log('onPlayProgress 载荷不认识，忽略', args);
      return;
    }
    if (progressSeen++ < 5) log(`onPlayProgress ${seconds}s`, args);
    const posMs = seconds * 1000;
    // 位置在**往前走**才说明在播。以前这里是无条件 `lastPlaying = true`，于是刚收到
    // 的暂停会被紧接着的一条进度事件冲回播放态 —— 用户看到的就是「暂停了歌词还在
    // 自己滚」（暂停时网易云仍会发进度事件，只是位置不变）。
    //
    // stateKnown 兜的是另一种情形：刚启动就播到一半、还没收到过 onPlayState，
    // 那时只能靠进度事件推断。一旦收到过权威值，状态就只由 onPlayState 说了算。
    if (!stateKnown && posMs !== lastPosMs) lastPlaying = true;
    lastPosMs = posMs;
    throttleSync();
  }

  function handleChannelState(...args) {
    if (probe > 0) { probe -= 1; log('（自愈后）onPlayState 载荷', args); }
    lastEventAt = Date.now();
    healGap = HEAL_MIN_INTERVAL_MS;
    const evSong = songIdFromArgs(args);
    if (evSong) {
      lastEventSong = evSong;
      if (host) void fetchLyricsForSong(evSong);
    }
    const flag = parsePlayFlag(args);
    if (stateSeen++ < 5) log(`onPlayState -> ${flag}`, args);
    if (flag === null) return;   // 没见过这种载荷：保持原状态，日志里留着现场
    // 这是权威值：从此进度事件不能再翻播放状态（见 onPlayProgress 里那段）
    stateKnown = true;
    lastPlaying = flag;
    throttleSync();
  }

  const CHANNEL_DISPATCHERS = {
    'audioplayer.onPlayProgress': function skylineProgressMulticast(...args) {
      try { handleChannelProgress(...args); } catch (e) { log('onPlayProgress 处理异常', String(e)); }
      const upstream = upstreamChannelListeners.get('audioplayer.onPlayProgress');
      if (typeof upstream === 'function') return upstream.apply(this, args);
    },
    'audioplayer.onPlayState': function skylineStateMulticast(...args) {
      try { handleChannelState(...args); } catch (e) { log('onPlayState 处理异常', String(e)); }
      const upstream = upstreamChannelListeners.get('audioplayer.onPlayState');
      if (typeof upstream === 'function') return upstream.apply(this, args);
    },
  };

  function wrapChannelRegister() {
    if (channelRegisterWrapped) return true;
    if (typeof channel === 'undefined' || typeof channel.registerCall !== 'function') return false;
    origRegisterCall = channel.registerCall;
    const orig = origRegisterCall;
    const wrapped = function (name, fn) {
      const dispatcher = CHANNEL_DISPATCHERS[name];
      if (!dispatcher) return orig.apply(this, arguments);
      if (typeof fn === 'function' && fn !== dispatcher) {
        upstreamChannelListeners.set(name, fn);
      }
      return orig.call(this, name, dispatcher);
    };
    wrapped.__skyWrapped = true;
    channel.registerCall = wrapped;
    channelRegisterWrapped = true;
    return true;
  }

  function attachChannel() {
    if (typeof channel === 'undefined' || typeof channel.registerCall !== 'function') return false;
    wrapChannelRegister();
    const register = origRegisterCall ?? channel.registerCall;
    register.call(channel, 'audioplayer.onPlayProgress', CHANNEL_DISPATCHERS['audioplayer.onPlayProgress']);
    register.call(channel, 'audioplayer.onPlayState', CHANNEL_DISPATCHERS['audioplayer.onPlayState']);

    log('已订阅 channel: audioplayer.onPlayProgress / onPlayState');
    // attachChannel 会被反复调用（启动时轮询、自愈时重来），看护定时器只能有一个。
    if (!healTimer) healTimer = setInterval(healIfSilent, HEAL_TICK_MS);
    return true;
  }

  // ── 启动 ──────────────────────────────────────────────────

  function waitFor(test, timeoutMs = 60000) {
    return new Promise((resolve) => {
      const started = Date.now();
      const timer = setInterval(() => {
        let ok = false;
        try { ok = test(); } catch { ok = false; }
        if (ok || Date.now() - started > timeoutMs) {
          clearInterval(timer);
          resolve(ok);
        }
      }, 250);
    });
  }

  async function boot() {
    // 这几行只是给日志留个现场，用可选调用而不是直接调：真要是哪个版本的框架
    // 少了其中一个，异常会从这里冒出去，后面的接管 fetch / 订阅 channel / 拉起
    // 宿主就全都不执行了 —— 那不成了一个「插件装上了但什么也不干」的哑巴。
    const call = (fn, fallback = '?') => { try { return fn() ?? fallback; } catch { return fallback; } };
    log(`插件启动 NCM=${call(() => betterncm.ncm?.getNCMFullVersion?.())} `
      + `package=${call(() => betterncm.ncm?.getNCMPackageVersion?.())} `
      + `app=${window.APP_CONF?.appver ?? '?'}`);
    log(`channel 现在${typeof channel === 'undefined' ? '还没有' : '已存在'}，`
      + `window.onProcessLyrics ${typeof window.onProcessLyrics === 'function' ? '存在' : '不存在'}`);

    // 原生按钮钩子和宿主心跳不依赖播放 channel，先启动，避免网易云晚注册 channel 时漏掉心跳。
    hookNativeLyricsButton();
    refreshHostConnection();
    setInterval(() => {
      // 独立于宿主探测和歌词重播；两者的请求暂时卡住时，心跳仍按时发送。
      if (host) void postHeartbeat();
      refreshHostConnection();
    }, 2000);

    // fetch/XHR 得尽早包，晚了就漏掉已经发出去的请求。
    const wrapped = [wrapFetch() ? 'fetch' : null, wrapXhr() ? 'XMLHttpRequest' : null].filter(Boolean);
    log(wrapped.length ? `已接管 ${wrapped.join(' / ')}` : '两个网络接口都没接上，歌词只能靠 onProcessLyrics');

    if (!hookOnProcessLyrics()) {
      // 网易云自己可能稍后才装上这个钩子，等一会儿再看一眼。
      setTimeout(() => { if (!hookOnProcessLyrics()) log('window.onProcessLyrics 始终没有出现'); }, 5000);
    }

    if (!attachChannel()) {
      const ok = await waitFor(() => attachChannel());
      if (!ok) log('等不到 channel，进度只能靠宿主自己插值了');
    }

    // 主题色看护（Material You Theme 的颜色迟到，见 pushMetaIfChanged）。
    setInterval(pushMetaIfChanged, ACCENT_TICK_MS);
    // 工具栏上那三个播放按钮：宿主把命令攒在队列里，这里来取（见 pollControl）。
    // 它自己不拉起宿主，所以宿主不在时这里就是空转一次 fetch 都省了。
    setInterval(pollControl, CONTROL_POLL_MS);
    // 它换颜色时还会派一个 md-dominant-color-change 事件，听见就立刻补推，省掉最多
    // 一秒的等待。事件没来（版本不同、它没装）也不影响 —— 上面的轮询是兜底。
    try {
      (document.body ?? document).addEventListener('md-dominant-color-change', pushMetaIfChanged);
    } catch { /* 没有 document 也无所谓，轮询照样工作 */ }
  }

  boot().catch((e) => log('启动异常', String(e)));

  // ── 设置界面 ──────────────────────────────────────────────
  //
  // BetterNCM 的 plugin.onConfig(fn) 才是设置项的正路（框架会把返回的元素塞进插件
  // 管理页），比 waitForElement 找一个自己插进去的位置稳。
  plugin.onConfig(() => {
    const wrap = document.createElement('div');
    // 颜色一律继承插件管理页自己的文字色，一个写死的色值都不要：面板是塞进网易云
    // 页面里的，跟着它的主题走才对。
    // 这里原先是 `color:var(--bncm-fg,#ddd)` —— 那个变量在框架里（连装好的那些插件
    // 里）都不存在，于是永远落到 #ddd 这个浅灰兜底：用户把网易云切成亮色主题之后，
    // 整页的字都是浅灰的，看不见。降级（说明、次要读数）改用 opacity，那条在两种
    // 主题下都对，也是同仓 ncm-better-download 那类插件的写法。
    wrap.style.cssText = 'box-sizing:border-box;max-width:780px;padding:16px;display:flex;'
      + 'flex-direction:column;gap:14px;font-size:13px;color:inherit';

    const header = document.createElement('div');
    header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:12px';
    const titleBox = document.createElement('div');
    const title = document.createElement('div');
    title.textContent = '天际屏桌面歌词';
    title.style.cssText = 'font-weight:700;font-size:18px;line-height:1.35';
    const intro = document.createElement('div');
    intro.textContent = '管理歌词显示、取色效果和悬浮窗行为';
    intro.style.cssText = 'opacity:.65;margin-top:3px';
    titleBox.append(title, intro);
    const status = document.createElement('span');
    status.style.cssText = 'flex:none;padding:5px 9px;border:1px solid rgba(127,127,127,.35);'
      + 'border-radius:999px;opacity:.8;font-size:12px';
    status.textContent = host ? `宿主在线 · ${host.port}` : '宿主未连接';
    header.append(titleBox, status);
    wrap.appendChild(header);

    const linksRow = document.createElement('div');
    linksRow.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap';
    const makeLinkBtn = (text, url) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = text;
      btn.style.cssText = 'padding:4px 10px;border-radius:4px;'
        + 'border:1px solid rgba(127,127,127,.4);background:rgba(127,127,127,.14);'
        + 'color:inherit;cursor:pointer;font-size:12px';
      btn.onclick = () => openExternalUrl(url);
      return btn;
    };
    linksRow.append(
      makeLinkBtn('源代码仓库（GitHub）', REPO_URL),
      makeLinkBtn('问题反馈（GitHub Issues）', ISSUES_URL),
    );
    wrap.appendChild(linksRow);

    const makeCard = (heading, description) => {
      const card = document.createElement('section');
      card.style.cssText = 'display:flex;flex-direction:column;gap:13px;padding:15px;'
        + 'border:1px solid rgba(127,127,127,.28);border-radius:10px;'
        + 'background:rgba(127,127,127,.055)';
      const cardTitle = document.createElement('div');
      cardTitle.textContent = heading;
      cardTitle.style.cssText = 'font-size:14px;font-weight:650';
      const cardDescription = document.createElement('div');
      cardDescription.textContent = description;
      cardDescription.style.cssText = 'font-size:12px;opacity:.62;margin-top:3px;line-height:1.5';
      const cardHead = document.createElement('div');
      cardHead.append(cardTitle, cardDescription);
      const body = document.createElement('div');
      body.style.cssText = 'display:flex;flex-direction:column;gap:11px;min-width:0';
      card.append(cardHead, body);
      wrap.appendChild(card);
      return body;
    };
    const runtimeBody = makeCard('宿主与启动', '选择悬浮窗程序，并管理它的启动和运行状态');
    const lyricBody = makeCard('歌词与颜色', '调整歌词大小、时间轴和自动取色方案');
    const appearanceBody = makeCard('悬浮窗外观与行为', '这些选项会同步保存到天际屏宿主');

    const row = document.createElement('label');
    row.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap';
    row.appendChild(document.createTextNode('宿主程序'));
    const input = document.createElement('input');
    input.type = 'text';
    input.value = cfg('exePath', '');
    input.placeholder = '留空则自动使用插件内置的 overlay.exe';
    // 表单控件不继承 color（浏览器给它们的是自己的 UA 色），所以 color:inherit 必须
    // 显式写。底色与描边用中性的半透明灰：写死的深色（原来的 #2a2a2a / #3a3a3a）
    // 遇上亮色主题就成「深底深字」，跟面板根上是同一个病。
    input.style.cssText = 'flex:1;padding:4px 6px;border-radius:4px;'
      + 'border:1px solid rgba(127,127,127,.45);background:rgba(127,127,127,.14);'
      + 'color:inherit;font-family:inherit';
    row.appendChild(input);
    runtimeBody.appendChild(row);

    const exeHint = document.createElement('div');
    exeHint.style.cssText = 'font-size:12px;opacity:.68;line-height:1.5;word-break:break-all';
    const refreshExeHint = async () => {
      const resolved = await resolveHostExe({ extract: false });
      if (!resolved) {
        exeHint.textContent = '当前状态：未找到 overlay.exe，请重新安装完整插件包或手动填写路径。';
        return;
      }
      if (resolved.source === 'invalid-custom') {
        exeHint.textContent = '当前状态：自定义路径无效（请填写不含引号/通配符的本地 .exe 路径，或留空自动寻址）。';
        return;
      }
      const labelMap = {
        custom: '自定义路径',
        runtime: '已释放的内置宿主',
        'pending-extract': '内置宿主包（首次启动时自动释放）',
        'plugin-dir': '插件目录宿主',
        'data-dir': '数据目录宿主',
      };
      exeHint.textContent = `当前解析（${labelMap[resolved.source] ?? resolved.source}）：${resolved.path}`;
    };
    runtimeBody.appendChild(exeHint);
    void refreshExeHint();

    const save = document.createElement('button');
    save.textContent = '保存';
    // 与输入框同一套中性色。mkButton 是照抄这份 cssText 的，所以改这里等于改那排
    // 命令按钮（启动 / 隐藏 / 重载 / 打开日志 / 退出）。
    save.style.cssText = 'align-self:flex-start;padding:4px 12px;border-radius:4px;'
      + 'border:1px solid rgba(127,127,127,.45);background:rgba(127,127,127,.2);'
      + 'color:inherit;cursor:pointer';
    save.onclick = () => {
      setCfg('exePath', input.value.trim());
      save.textContent = '已保存';
      void refreshExeHint();
      setTimeout(() => { save.textContent = '保存'; }, 1200);
    };
    runtimeBody.appendChild(save);

    const hookRow = document.createElement('label');
    hookRow.style.cssText = 'display:flex;gap:8px;align-items:center';
    const hookBox = document.createElement('input');
    hookBox.type = 'checkbox';
    hookBox.checked = shouldHookNativeLyricsButton();
    hookBox.onchange = () => {
      setCfg('hookNativeLyricsBtn', hookBox.checked);
      if (!hookBox.checked && nativeLyricsButton?.classList) {
        nativeLyricsButton.classList.remove('skyline-lyric-native-active', 'skyline-lyric-native-busy');
      }
    };
    hookRow.append(
      hookBox,
      document.createTextNode('接管网易云原生桌面歌词按钮（关闭可避免与修改播放条的插件冲突）'),
    );
    runtimeBody.appendChild(hookRow);

    /**
     * 一根滑块：文字 + 轨道 + 右侧读数。拖动会连着触发，等停手再推 —— 宿主每收一次
     * 都要写盘并重推一次设置；`onCommit` 拿到的已经是数字。
     *
     * `name` 也标明推给宿主的键名，避免不同滑块的数值范围重合时难以区分。
     */
    const mkRange = (label, { name, min, max, value, format = String, onCommit }) => {
      const row = document.createElement('label');
      row.style.cssText = 'display:grid;grid-template-columns:minmax(112px,auto) minmax(100px,1fr) 3em;gap:10px;align-items:center';
      row.appendChild(document.createTextNode(label));
      const input = document.createElement('input');
      input.type = 'range';
      input.name = name;
      input.min = String(min);
      input.max = String(max);
      input.step = '1';
      input.value = String(value);
      input.style.cssText = 'flex:1';
      const readout = document.createElement('span');
      readout.style.cssText = 'width:3em;text-align:right;opacity:.7';
      const show = () => { readout.textContent = format(input.value); };
      show();
      let timer = 0;
      input.oninput = () => {
        show();
        clearTimeout(timer);
        timer = setTimeout(() => onCommit(Number(input.value)), 150);
      };
      row.appendChild(input);
      row.appendChild(readout);
      // 调用方要 `row` 去挂进面板，偶尔也要 `input`（比如透明模式要禁用不透明度）
      return { row, input };
    };

    // ── 歌词字号 ──
    // 这一项**必须**经过宿主：settings 消息是宿主推给歌词页的（它读自己的
    // settings.ini），插件的 setConfig 只写 localStorage，到不了那个页面。
    // 所以双写：本地存一份让滑块下次有个初值，同时 POST 给宿主让它落盘并下发。
    lyricBody.appendChild(mkRange('主歌词字号', {
      name: 'currentFontSize',
      min: 16,              // 与宿主 POST /settings 的夹取范围一致
      max: 140,
      value: cfg('currentFontSize', 58),
      onCommit: async (v) => {
        const size = v || 58;
        setCfg('currentFontSize', size);
        if (!host) await connectExistingHost();
        post('/settings', { currentFontSize: size });
      },
    }).row);

    // ── 时间轴 ──
    // 网易云的 lrc 与 yrc 是**两条时间轴**，同一句能差 1.3 秒以上，而且是渐变的
    // （详见 renderer/lyric-format.js 的 buildLyrics）。默认跟逐字数据 —— 客户端
    // 自己的卡拉 OK 就是走它的，这样才和它的歌词详情页对得上。
    // 万一实机上反而是 lrc 对，把这个勾去掉即可立刻生效（重解析现成的歌词，不用换歌）。
    const timeRow = document.createElement('label');
    timeRow.style.cssText = 'display:flex;gap:8px;align-items:center';
    const timeBox = document.createElement('input');
    timeBox.type = 'checkbox';
    timeBox.checked = cfg('preferWordTiming', true) !== false;
    timeBox.onchange = async () => {
      setCfg('preferWordTiming', timeBox.checked);
      if (!host) await connectExistingHost();
      post('/settings', { preferWordTiming: timeBox.checked });
    };
    timeRow.appendChild(timeBox);
    timeRow.appendChild(
      document.createTextNode('歌词时间轴跟随逐字数据（去掉则改用 lrc 的行时间）'));
    lyricBody.appendChild(timeRow);

    // ── 歌词取色方案（浅 / 深）──
    // MyT 从同一个封面种子里生成两套调色板，取哪一套是**插件自己**定得了的事（见
    // paletteFromTheme），所以这一项只存本地、不用经过宿主 —— 与上面那条正好相反。
    // 改完立刻重推一次颜色，否则得等下一首歌（轮询虽然一秒就发现，但没必要等）。
    //
    // 文案说的是**取出来的字色**：`dark` 取的是暗色 scheme 的 primary（tone 80，亮而
    // 柔），`light` 取的是亮色 scheme 的 tone 40（更深更饱和）。写「暗色 / 亮色」容易被
    // 读成字体颜色的深浅，正好反过来。
    const schemeRow = document.createElement('label');
    schemeRow.style.cssText = 'display:flex;gap:8px;align-items:center';
    schemeRow.appendChild(document.createTextNode('歌词取色方案'));
    const schemeSel = document.createElement('select');
    schemeSel.name = 'accentScheme';
    // 与路径输入框同一套中性色（设置页在亮色主题下也得看得见字）
    schemeSel.style.cssText = input.style.cssText;
    for (const [value, text] of [
      ['dark', '浅色（字体颜色更亮，推荐）'],
      ['light', '深色（字体颜色更深）'],
    ]) {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = text;
      schemeSel.appendChild(opt);
    }
    schemeSel.value = accentScheme();
    schemeSel.onchange = () => {
      setCfg('accentScheme', schemeSel.value);
      pushMetaIfChanged();
    };
    schemeRow.appendChild(schemeSel);
    lyricBody.appendChild(schemeRow);

    // ── 宿主设置（与托盘右键菜单里的同一批）──────────────────
    //
    // 这些项的权威在宿主那边（它读自己的 settings.ini 并推给歌词页），插件的
    // setConfig 到不了，所以**只经由 HTTP**：初值 GET /settings，改动 POST /settings。
    // 本地一份都不存 —— 存了就会和宿主那份分叉，下次打开页面显示的是个假初值。
    //
    // 老宿主上没有 GET /settings（它是随这一版一起加的），那时整块藏起来并说明原因 ——
    // 比摆一堆点不动的开关强。写路径对未知键本来就是忽略，所以老宿主不会被打坏。
    const hostBox = document.createElement('div');
    hostBox.style.cssText = 'display:flex;flex-direction:column;gap:10px';
    appearanceBody.appendChild(hostBox);
    const runtimeActions = document.createElement('div');
    runtimeActions.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap';
    let hostSettingsRenderId = 0;

    const mkButton = (text) => {
      const b = document.createElement('button');
      b.textContent = text;
      b.style.cssText = save.style.cssText;
      return b;
    };
    const mkCheck = (label, get, set) => {
      const lab = document.createElement('label');
      lab.style.cssText = 'display:flex;gap:8px;align-items:center';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = !!get();
      box.onchange = () => set(box.checked);
      lab.appendChild(box);
      lab.appendChild(document.createTextNode(label));
      return lab;
    };

    /**
     * 把「悬浮窗设置」那一块（重新）画一遍。
     *
     * 之所以是个能再调的函数而不是一次性 IIFE：初值来自宿主，宿主没在跑时这里只能显示
     * 一句提示 —— 而用户很可能正是从**这一页**把悬浮窗启动起来的（那个按钮就在下面），
     * 启动完了不重画的话，这一块还挂着「读不到宿主设置」，看着像没生效。
     */
    const renderHostSettings = async () => {
      const renderId = ++hostSettingsRenderId;
      hostBox.replaceChildren();
      const st = await fetchSettings();
      // 连接宿主时可能触发另一轮刷新，只保留最新一轮，避免旧请求覆盖新设置。
      if (renderId !== hostSettingsRenderId) return;
      if (!st) {
        const miss = document.createElement('div');
        miss.style.cssText = 'padding:10px 12px;border-radius:7px;'
          + 'background:rgba(127,127,127,.09);opacity:.75;line-height:1.6';
        miss.textContent = '宿主未连接。启动天际屏后，这里的外观选项会自动显示。';
        hostBox.appendChild(miss);
        runtimeActions.replaceChildren();
        return;
      }

      const makeGroup = (heading) => {
        const group = document.createElement('div');
        group.style.cssText = 'display:flex;flex-direction:column;gap:10px;padding:11px 12px;'
          + 'border-radius:7px;background:rgba(127,127,127,.075)';
        const label = document.createElement('div');
        label.textContent = heading;
        label.style.cssText = 'font-size:12px;font-weight:650;opacity:.76';
        group.appendChild(label);
        hostBox.appendChild(group);
        return group;
      };
      const backgroundGroup = makeGroup('背景与氛围');
      const lyricGroup = makeGroup('歌词显示');
      const behaviorGroup = makeGroup('窗口行为');

      const push = async (patch) => {
        if (!host) await connectExistingHost();
        post('/settings', patch);
      };

      // 面板不透明度：宿主收的是 0..95 的整数百分比（页面拿到的是它除以 100）
      const { row: alphaRow, input: alphaInput } = mkRange('面板不透明度', {
        name: 'bgAlpha',
        min: 0,               // 与宿主 SetBgAlpha 的夹取范围一致
        max: 95,
        value: Number(st.bgAlpha) || 0,
        format: (v) => `${v}%`,
        onCommit: (v) => push({ bgAlpha: v }),
      });
      backgroundGroup.appendChild(alphaRow);

      // 氛围字密度：背景里漂着的上几句残影最多留几块（0 = 关掉氛围字群）。
      // 上限 30 与宿主 kMaxAmbientVisible 一致。
      const { row: densityRow } = mkRange('氛围字密度', {
        name: 'ambientMaxVisible',
        min: 0,
        max: 30,
        value: Number(st.ambientMaxVisible ?? 14),
        format: (v) => (Number(v) === 0 ? '关' : v),
        onCommit: (v) => push({ ambientMaxVisible: v }),
      });
      backgroundGroup.appendChild(densityRow);

      // 透明模式：背景板、辉光、暗角全隐去，只剩歌词浮在桌面上。开着的时候那根
      // 不透明度滑块就没有意义了（它只管背景板那一层）—— 禁用比让它空转诚实。
      let transparentOn = !!st.transparentBg;
      const syncAlpha = () => {
        alphaInput.disabled = transparentOn;
        alphaRow.style.opacity = transparentOn ? '.45' : '';
      };
      backgroundGroup.appendChild(mkCheck('透明模式（隐去背景板、辉光与暗角，只留歌词）',
        () => transparentOn,
        (v) => { transparentOn = v; syncAlpha(); push({ transparentBg: v }); }));
      syncAlpha();

      // ── 文字辉光（透明模式下才有意义）──
      // 没有背景板时歌词直接压在桌面/网页上，同一个颜色在亮底和暗底上总有一边读不清 ——
      // 明暗与浓度都交给用户（宿主落了盘再推给歌词页，见 skyline.js 的 _rescale）。
      // 与上面两项同一个规矩：只经由 HTTP，本地一份都不存。
      const glowRow = document.createElement('label');
      glowRow.style.cssText = 'display:flex;gap:8px;align-items:center';
      glowRow.appendChild(document.createTextNode('文字辉光明暗'));
      const glowSel = document.createElement('select');
      glowSel.name = 'glowPolarity';
      glowSel.style.cssText = input.style.cssText;
      for (const [value, text] of [
        ['dark', '暗色阴影（背景偏亮时用）'],
        ['light', '亮色辉光（背景偏暗时用）'],
      ]) {
        const opt = document.createElement('option');
        opt.value = value;
        opt.textContent = text;
        glowSel.appendChild(opt);
      }
      // 宿主那边是个字符串，只认 'light'，别的（老宿主没这一项、或者被手改坏了）都按暗色
      glowSel.value = st.glowPolarity === 'light' ? 'light' : 'dark';
      glowSel.onchange = () => push({ glowPolarity: glowSel.value });
      glowRow.appendChild(glowSel);
      lyricGroup.appendChild(glowRow);

      // 强度：0 就是不加那一层。上限 100 与宿主 POST /settings 的夹取范围一致。
      const { row: glowAlphaRow } = mkRange('文字辉光强度', {
        name: 'glowAlpha',
        min: 0,
        max: 100,
        value: Number(st.glowAlpha ?? 55),
        format: (v) => `${v}%`,
        onCommit: (v) => push({ glowAlpha: v }),
      });
      lyricGroup.appendChild(glowAlphaRow);

      // 副歌词（翻译）：关掉之后译文那一行不显示。**歌手不受影响** —— 歌名/歌手是走
      // 合成歌名行的，它带的 subAlways 让那一行不随这一项消失（歌手不是译文）。
      const { row: secondaryFontRow } = mkRange('副歌词字号', {
        name: 'secondaryFontSize',
        min: 8,
        max: 72,
        value: Number(st.secondaryFontSize ?? 24),
        format: (v) => `${v}px`,
        onCommit: (v) => push({ secondaryFontSize: v }),
      });
      lyricGroup.appendChild(secondaryFontRow);

      lyricGroup.appendChild(mkCheck('显示副歌词（翻译）',
        () => st.showTranslation !== false, (v) => push({ showTranslation: v })));

      behaviorGroup.appendChild(mkCheck('锁定桌面歌词（点击穿透、不能拖动）',
        () => st.locked, (v) => push({ locked: v })));
      behaviorGroup.appendChild(mkCheck('隐藏网易云自带的桌面歌词',
        () => st.hideNative, (v) => push({ hideNative: v })));
      behaviorGroup.appendChild(mkCheck('全屏铺满主屏',
        () => st.fullscreen, (v) => push({ fullscreen: v })));

      // ── 动作按钮（托盘菜单里那几个）──
      const cmdRow = document.createElement('div');
      cmdRow.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap';

      const vis = mkButton(st.visible ? '隐藏悬浮窗' : '显示悬浮窗');
      vis.onclick = async () => {
        const ok = await postCommand('toggleVisible');
        // 按钮字面按「点完之后」翻，跟宿主的说法一致；真实状态以下次读到的为准
        if (ok) vis.textContent = vis.textContent.startsWith('隐藏') ? '显示悬浮窗' : '隐藏悬浮窗';
      };
      cmdRow.appendChild(vis);

      const reload = mkButton('重载页面');
      reload.onclick = async () => {
        reload.textContent = '已发送';
        postCommand('reload');
        setTimeout(() => { reload.textContent = '重载页面'; }, 1500);
      };
      cmdRow.appendChild(reload);

      const logs = mkButton('打开错误日志');
      logs.onclick = () => postCommand('openLog');
      cmdRow.appendChild(logs);

      const quit = mkButton('退出悬浮窗');
      quit.onclick = async () => {
        // 宿主退出后会删除 port.json；需要时可用右侧栏开关或下方按钮重新启动。
        await postCommand('quit');
        quit.textContent = '已退出';
        setTimeout(() => { quit.textContent = '退出悬浮窗'; }, 2000);
      };
      cmdRow.appendChild(quit);
      runtimeActions.replaceChildren();
      runtimeActions.appendChild(cmdRow);
    };
    // 起手先画一遍。初值要等一次 GET /settings，所以这一块是异步出现的。
    renderHostSettings();

    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap';

    const launch = document.createElement('button');
    launch.textContent = '启动天际屏';
    launch.style.cssText = save.style.cssText;
    launch.onclick = async () => {
      launch.textContent = '启动中…';
      // 设置页里的这个按钮同样是明确的手动启动动作。
      const ok = await ensureHost({ manual: true });
      launch.textContent = ok ? `已启动（端口 ${host.port}）` : '启动失败，请查看错误日志';
      setTimeout(() => { launch.textContent = '启动天际屏'; }, 2500);
      // 宿主起来了才能读到它的设置。刚才是从「读不到」那一版画出来的话，这里重画一次，
      // 不然上面那块会一直挂着提示（见 renderHostSettings）。
      if (ok) {
        await postHeartbeat();
        await replayLatestTrack();
        await refreshExeHint();
        await refreshPluginHostUi?.();
      }
    };
    actions.appendChild(launch);

    actions.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap';
    runtimeBody.appendChild(actions);
    runtimeBody.appendChild(runtimeActions);

    refreshPluginHostUi = async () => {
      status.textContent = host ? `宿主在线 · ${host.port}` : '宿主未连接';
      await renderHostSettings();
    };

    const hint = document.createElement('div');
    hint.style.cssText = 'opacity:.62;line-height:1.6;font-size:12px';
    hint.textContent = '日志：<数据目录>/skyline-overlay/skyline.log（仅警告和错误；启动时清理前一天及更早日志）';
    wrap.appendChild(hint);

    return wrap;
  });

  log('插件脚本已求值');
})();
