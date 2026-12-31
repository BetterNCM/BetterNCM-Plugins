/*!
 * MD3E Expressive Glass v1.0.13
 * BetterNCM Theme Plugin for NetEase CloudMusic v3 (Chromium 91+)
 */
(function () {
  "use strict";
  var MD3E = {};

  // === config.js ===
/* ==========================================================================
   Config Store — Schema, Persistence, Pub-Sub & JSON Export/Import
   ========================================================================== */

MD3E.Config = (function () {
  var STORAGE_KEY = 'md3e-glass-theme.config.v1';

  var DEFAULT_CONFIG = {
    // 介面語言
    language: 'zh-TW',           // 'zh-TW' | 'zh-CN' | 'en'

    // 背景與暗部遮罩
    bgMode: 'aurora',            // 'custom' | 'cover' | 'aurora' | 'url'
    bgCustomId: '',              // Active saved gallery wallpaper ID
    bgUrl: '',                   // Remote / local URL wallpaper
    bgBlur: 14,                  // 0 - 60 px
    bgScrimOpacity: 46,          // 0 - 90 %
    bgScrimStyle: 'vignette',    // 'vignette' | 'tonal' | 'solid'
    bgBrightness: 88,            // 30 - 130 %
    bgSaturate: 115,             // 50 - 180 %
    bgFit: 'cover',              // 'cover' | 'contain'
    bgPosition: 'center',        // 'center' | 'top' | 'bottom'
    bgKenBurns: false,
    bgParallax: false,
    auroraDynamic: true,
    auroraBrightness: 100,       // 40 - 160 %
    auroraContrast: 100,         // 50 - 160 %
    auroraSpeed: 100,            // 20 - 300 %
    auroraFps: 24,               // 10 - 60 FPS

    // 色彩與主題
    themeAppearance: 'auto',     // 'auto' | 'dark' | 'light'
    colorSource: 'cover',        // 'cover' | 'wallpaper' | 'preset' | 'custom'
    colorScheme: 'expressive',   // 'expressive' | 'vibrant' | 'tonal-spot' | 'fidelity'
    presetId: 'electric-violet',
    customSeedHex: '#9b7cff',
    nativeMenuTint: false,

    // 毛玻璃質感
    glassQuality: 'balanced',    // 'ultra-fast' | 'balanced' | 'deep-frost'
    glassBlur: 10,               // 0 - 28 px
    glassOpacity: 52,            // 10 - 92 %
    glassRim: 28,                // 0 - 100 %
    glassTint: 16,               // 0 - 50 %
    sidebarCustomOpacity: 24,    // 0 - 85 %
    sidebarOpacity: 0,           // 0 - 80 %
    sidebarBrightness: 100,      // 50 - 150 %
    cornerStyle: 'expressive',   // 'expressive' | 'compact' | 'ultra'
    floatingPlaybar: true,
    vinylGlass: true,
    appleMusicPlayer: true,
    lyricBlur: true,
    lyricShadow: true,
    playerCustomBg: true,
    playerBgMode: 'cover-mesh',  // 'cover-mesh' | 'theme-bg'
    playerBgBrightness: 100,     // 40 - 160 %
    playerBgContrast: 100,       // 50 - 160 %
    playerBgScrim: 38,           // 0 - 85 %
    bgAudioReactive: false,
    bgAudioIntensity: 100,       // 20 - 160 %
    lyricAmllTtml: false,
    lyricDuetAlign: true,
    lyricBgVocals: true,
    lyricRomaji: false,
    filmGrain: false,
    hideLogo: false,
    perfBoost: true,

    // 動效引擎
    motionIntensity: 'expressive', // 'expressive' | 'balanced' | 'reduced'
    enableRipple: true,
    enableGlare: false,
    enableSlidingPill: true,
    enableFlowProgress: true,
    enableShapeMorph: true
  };

  var state = Object.assign({}, DEFAULT_CONFIG);
  var listeners = [];
  var persistTimer = null;
  var persistDirty = false;

  function persistNow() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {}
    try {
      if (typeof plugin !== 'undefined' && plugin && typeof plugin.setConfig === 'function') {
        plugin.setConfig('md3eConfig', state);
      }
    } catch (e) {}
  }

  function flushPersist() {
    if (persistTimer !== null) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    if (!persistDirty) return;
    persistDirty = false;
    persistNow();
  }

  function schedulePersist(immediate) {
    if (immediate || typeof setTimeout !== 'function') {
      if (persistTimer !== null && typeof clearTimeout === 'function') {
        clearTimeout(persistTimer);
        persistTimer = null;
      }
      persistDirty = false;
      persistNow();
      return;
    }
    persistDirty = true;
    if (persistTimer !== null && typeof clearTimeout === 'function') {
      clearTimeout(persistTimer);
    }
    persistTimer = setTimeout(flushPersist, 250);
    if (persistTimer && typeof persistTimer.unref === 'function') {
      persistTimer.unref();
    }
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('beforeunload', flushPersist);
  }

  function clampNumber(val, min, max, fallback) {
    var num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, num));
  }

  function sanitize(raw) {
    var next = Object.assign({}, DEFAULT_CONFIG, raw && typeof raw === 'object' ? raw : {});
    if (['zh-TW', 'zh-CN', 'en'].indexOf(next.language) === -1) next.language = DEFAULT_CONFIG.language;
    if (['custom', 'cover', 'aurora', 'url'].indexOf(next.bgMode) === -1) next.bgMode = DEFAULT_CONFIG.bgMode;
    if (['vignette', 'tonal', 'solid'].indexOf(next.bgScrimStyle) === -1) next.bgScrimStyle = DEFAULT_CONFIG.bgScrimStyle;
    if (['cover', 'contain'].indexOf(next.bgFit) === -1) next.bgFit = DEFAULT_CONFIG.bgFit;
    if (['center', 'top', 'bottom'].indexOf(next.bgPosition) === -1) next.bgPosition = DEFAULT_CONFIG.bgPosition;
    if (['auto', 'dark', 'light'].indexOf(next.themeAppearance) === -1) next.themeAppearance = DEFAULT_CONFIG.themeAppearance;
    if (['cover', 'wallpaper', 'preset', 'custom'].indexOf(next.colorSource) === -1) next.colorSource = DEFAULT_CONFIG.colorSource;
    if (['expressive', 'vibrant', 'tonal-spot', 'fidelity'].indexOf(next.colorScheme) === -1) next.colorScheme = DEFAULT_CONFIG.colorScheme;
    if (['expressive', 'compact', 'ultra'].indexOf(next.cornerStyle) === -1) next.cornerStyle = DEFAULT_CONFIG.cornerStyle;
    if (['ultra-fast', 'balanced', 'deep-frost'].indexOf(next.glassQuality) === -1) next.glassQuality = DEFAULT_CONFIG.glassQuality;
    if (['cover-mesh', 'theme-bg'].indexOf(next.playerBgMode) === -1) next.playerBgMode = DEFAULT_CONFIG.playerBgMode;
    if (['expressive', 'balanced', 'reduced'].indexOf(next.motionIntensity) === -1) next.motionIntensity = DEFAULT_CONFIG.motionIntensity;
    if (raw && typeof raw === 'object' && typeof raw.enableFlowProgress === 'undefined' && typeof raw.enableWavyProgress === 'boolean') {
      next.enableFlowProgress = raw.enableWavyProgress;
    }
    delete next.enableWavyProgress;
    delete next.enableStaggerReveal;

    next.bgBlur = clampNumber(next.bgBlur, 0, 60, DEFAULT_CONFIG.bgBlur);
    next.bgScrimOpacity = clampNumber(next.bgScrimOpacity, 0, 90, DEFAULT_CONFIG.bgScrimOpacity);
    next.bgBrightness = clampNumber(next.bgBrightness, 30, 130, DEFAULT_CONFIG.bgBrightness);
    next.bgSaturate = clampNumber(next.bgSaturate, 50, 180, DEFAULT_CONFIG.bgSaturate);
    next.glassBlur = clampNumber(next.glassBlur, 0, 28, DEFAULT_CONFIG.glassBlur);
    next.glassOpacity = clampNumber(next.glassOpacity, 10, 92, DEFAULT_CONFIG.glassOpacity);
    next.glassRim = clampNumber(next.glassRim, 0, 100, DEFAULT_CONFIG.glassRim);
    next.glassTint = clampNumber(next.glassTint, 0, 50, DEFAULT_CONFIG.glassTint);
    next.auroraDynamic = Boolean(next.auroraDynamic);
    next.auroraBrightness = clampNumber(next.auroraBrightness, 40, 160, DEFAULT_CONFIG.auroraBrightness);
    next.auroraContrast = clampNumber(next.auroraContrast, 50, 160, DEFAULT_CONFIG.auroraContrast);
    next.auroraSpeed = clampNumber(next.auroraSpeed, 20, 300, DEFAULT_CONFIG.auroraSpeed);
    next.auroraFps = clampNumber(next.auroraFps, 10, 60, DEFAULT_CONFIG.auroraFps);
    next.sidebarCustomOpacity = clampNumber(next.sidebarCustomOpacity, 0, 85, DEFAULT_CONFIG.sidebarCustomOpacity);
    next.sidebarOpacity = clampNumber(next.sidebarOpacity, 0, 80, DEFAULT_CONFIG.sidebarOpacity);
    next.sidebarBrightness = clampNumber(next.sidebarBrightness, 50, 150, DEFAULT_CONFIG.sidebarBrightness);
    next.lyricBlur = Boolean(next.lyricBlur);
    next.lyricShadow = next.lyricShadow !== false;
    next.playerCustomBg = next.playerCustomBg !== false;
    next.appleMusicPlayer = true;
    next.playerBgBrightness = clampNumber(next.playerBgBrightness, 40, 160, DEFAULT_CONFIG.playerBgBrightness);
    next.playerBgContrast = clampNumber(next.playerBgContrast, 50, 160, DEFAULT_CONFIG.playerBgContrast);
    next.playerBgScrim = clampNumber(next.playerBgScrim, 0, 85, DEFAULT_CONFIG.playerBgScrim);
    next.bgAudioReactive = false;
    next.bgAudioIntensity = clampNumber(next.bgAudioIntensity, 20, 160, DEFAULT_CONFIG.bgAudioIntensity);
    next.lyricAmllTtml = Boolean(next.lyricAmllTtml);
    next.lyricDuetAlign = next.lyricDuetAlign !== false;
    next.lyricBgVocals = next.lyricBgVocals !== false;
    next.lyricRomaji = Boolean(next.lyricRomaji);
    if (typeof next.customSeedHex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(next.customSeedHex)) {
      next.customSeedHex = DEFAULT_CONFIG.customSeedHex;
    }
    return next;
  }

  function load() {
    var parsed = null;
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) parsed = JSON.parse(raw);
    } catch (e) {}
    if (!parsed) {
      try {
        if (typeof plugin !== 'undefined' && plugin && typeof plugin.getConfig === 'function') {
          parsed = plugin.getConfig('md3eConfig', null);
        }
      } catch (e) {}
    }
    state = sanitize(parsed);
    return state;
  }

  function notify(changedKeys) {
    for (var i = 0; i < listeners.length; i++) {
      try {
        listeners[i](state, changedKeys);
      } catch (e) {
        console.error('[MD3E] Config listener error:', e);
      }
    }
  }

  function get() {
    return Object.assign({}, state);
  }

  function peek() {
    return state;
  }

  function set(partial) {
    if (!partial || typeof partial !== 'object') return state;
    var merged = sanitize(Object.assign({}, state, partial));
    var changedKeys = [];
    var keys = Object.keys(merged);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (merged[k] !== state[k]) changedKeys.push(k);
    }
    if (!changedKeys.length) return state;
    state = merged;
    schedulePersist(false);
    notify(changedKeys);
    return state;
  }

  function resetKeys(keys) {
    if (!Array.isArray(keys) || !keys.length) return state;
    var patch = {};
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (Object.prototype.hasOwnProperty.call(DEFAULT_CONFIG, k)) {
        patch[k] = DEFAULT_CONFIG[k];
      }
    }
    return set(patch);
  }

  function reset() {
    var prev = state;
    state = Object.assign({}, DEFAULT_CONFIG, { language: prev.language });
    var changedKeys = Object.keys(state).filter(function (k) {
      return state[k] !== prev[k];
    });
    schedulePersist(true);
    notify(changedKeys);
    return state;
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return function () {};
    listeners.push(fn);
    return function () {
      var idx = listeners.indexOf(fn);
      if (idx !== -1) listeners.splice(idx, 1);
    };
  }

  function exportJson() {
    return JSON.stringify(state, null, 2);
  }

  function importJson(jsonText) {
    var parsed = JSON.parse(jsonText);
    var prev = state;
    state = sanitize(parsed);
    var changedKeys = Object.keys(state).filter(function (k) {
      return state[k] !== prev[k];
    });
    schedulePersist(true);
    notify(changedKeys);
    return state;
  }

  load();

  return {
    DEFAULT_CONFIG: DEFAULT_CONFIG,
    get: get,
    peek: peek,
    set: set,
    reset: reset,
    resetKeys: resetKeys,
    flushPersist: flushPersist,
    subscribe: subscribe,
    exportJson: exportJson,
    importJson: importJson
  };
})();

  // === i18n.js ===
/* ==========================================================================
   I18n — Traditional Chinese (zh-TW), Simplified Chinese (zh-CN) & English
   (Chromium 91 Safe ES5, 100% Key Parity Across Locales)
   ========================================================================== */

MD3E.I18n = (function () {
  var LOCALES = [
    { id: 'zh-TW', label: '繁體中文' },
    { id: 'zh-CN', label: '简体中文' },
    { id: 'en', label: 'English' }
  ];

  var DICT = {
    'zh-TW': {
      'qc.title': 'MD3E Expressive Glass',
      'qc.subtitle': '開啟外觀控制中心，自訂背景、配色、玻璃質感與介面動效',
      'qc.openBtn': '開啟控制中心',
      'qc.langTitle': '介面語言 / Language',
      'qc.langDesc': '切換插件設定與外觀控制中心的顯示語言（支援繁體中文、簡體中文與 English）',
      'qc.linksTitle': '開源倉庫與問題回饋',
      'qc.linksDesc': '查看完整原始碼、更新紀錄，或前往 GitHub Issues 回報問題與建議',
      'qc.repoBtn': 'GitHub 原始碼倉庫',
      'qc.issuesBtn': '問題回饋 (Issues)',

      'studio.title': '外觀控制中心',
      'studio.subtitle': '快捷鍵 Ctrl+Shift+M',
      'studio.resetAll': '重設為預設值',
      'studio.close': '關閉',
      'studio.navTooltip': '外觀控制中心 (Ctrl+Shift+M)',
      'studio.conflictBanner': '偵測到同時啟用 <b>Material You Theme (NCM v3)</b>，建議於 BetterNCM 外掛管理中停用該主題以避免樣式衝突。',

      'tab.bg': '背景',
      'tab.color': '色彩',
      'tab.glass': '介面',
      'tab.motion': '動效',

      'section.reset': '重設',
      'section.resetTitle': '重設「{name}」',
      'section.bg-source': '背景來源',
      'section.bg-aurora': '極光背景與動態',
      'section.bg-player': '播放頁背景',
      'section.bg-blur-scrim': '模糊與遮罩',
      'section.bg-display': '顯示與動態',
      'section.color-appearance': '外觀模式',
      'section.color-theme': '主題配色',
      'section.color-presets': '配色方案',
      'section.color-system': '系統整合',
      'section.glass-quality': '渲染品質',
      'section.glass-material': '玻璃材質',
      'section.glass-sidebar': '側邊欄毛玻璃',
      'section.glass-corner': '圓角樣式',
      'section.glass-layout': '版面與元件',
      'section.motion-intensity': '動效強度',
      'section.motion-effects': '互動效果',
      'section.config-mgmt': '設定管理',

      'bg.previewChip': '背景預覽',
      'bg.previewStatusImage': '模糊 {blur}px · 遮罩 {scrim}%',
      'bg.previewStatusAurora': '亮度 {brightness}% · {detail}',
      'bg.previewStatic': '靜態',
      'bg.modeCustom': '本機圖片',
      'bg.modeCover': '專輯封面',
      'bg.modeAurora': '漸層背景',
      'bg.modeUrl': '圖片網址',
      'bg.dropzoneTitle': '選擇或拖曳本機圖片，亦支援 Ctrl+V 貼上',
      'bg.dropzoneHint': '支援 PNG、JPG、WebP 格式，本機最多儲存 6 張',
      'bg.galleryEmpty': '尚未匯入本機圖片',
      'bg.removeImgTitle': '移除圖片',
      'bg.urlPlaceholder': '輸入圖片網址 (https://...)',
      'bg.apply': '套用',
      'bg.auroraDynamic': '動態極光',
      'bg.auroraDynamicDesc': '於主畫面與播放頁啟用緩慢流動的極光色彩',
      'bg.auroraBrightness': '極光亮度',
      'bg.auroraContrast': '極光對比',
      'bg.auroraSpeed': '流動速度',
      'bg.auroraFps': '動態幀率',
      'bg.playerCustomBg': '啟用 MD3E 播放頁背景',
      'bg.playerCustomBgDesc': '接管常規黑膠／大封面背景；特殊動態主題將自動退讓',
      'bg.playerBgMode': '背景模式',
      'bg.playerCoverMesh': '封面漸層',
      'bg.playerThemeBg': '沿用主背景',
      'bg.playerBgBrightness': '背景亮度',
      'bg.playerBgContrast': '背景對比',
      'bg.playerBgScrim': '暗部遮罩',
      'bg.blurRadius': '模糊半徑',
      'bg.scrimOpacity': '遮罩強度',
      'bg.scrimStyle': '遮罩樣式',
      'bg.scrimVignette': '漸層暗角',
      'bg.scrimTonal': '主題著色',
      'bg.scrimSolid': '均勻覆蓋',
      'bg.brightness': '亮度',
      'bg.saturate': '飽和度',
      'bg.fit': '縮放方式',
      'bg.fitCover': '填滿畫面',
      'bg.fitContain': '完整顯示',
      'bg.position': '對齊位置',
      'bg.posTop': '頂部',
      'bg.posCenter': '置中',
      'bg.posBottom': '底部',
      'bg.parallax': '游標視差',
      'bg.parallaxDesc': '背景隨游標移動微調位置',
      'bg.kenBurns': '緩慢縮放',
      'bg.kenBurnsDesc': '背景以緩慢速率循環縮放',

      'color.modeAuto': '跟隨系統',
      'color.modeDark': '深色',
      'color.modeLight': '淺色',
      'color.source': '取色來源',
      'color.sourceCover': '專輯封面',
      'color.sourceWallpaper': '自訂背景',
      'color.sourcePreset': '預設方案',
      'color.sourceCustom': '自訂色彩',
      'color.scheme': '色調風格',
      'color.schemeExpressive': '鮮明',
      'color.schemeVibrant': '高飽和',
      'color.schemeTonal': '柔和',
      'color.schemeFidelity': '原色',
      'color.customSeed': '自訂主色',
      'color.nativeMenuTint': '同步原生選單強調色',
      'color.nativeMenuTintDesc': '將主題強調色套用至應用程式原生右鍵選單',

      'preset.electric-violet': '紫羅蘭',
      'preset.sakura-bloom': '玫瑰紅',
      'preset.cyber-cyan': '晴空藍',
      'preset.sunset-coral': '珊瑚橘',
      'preset.matcha-mist': '翡翠綠',
      'preset.midnight-indigo': '靛藍',
      'preset.amber-velvet': '琥珀黃',
      'preset.monochrome-frost': '銀灰',

      'glass.qualityFast': '流暢優先',
      'glass.qualityBalanced': '平衡',
      'glass.qualityDeep': '高畫質',
      'glass.blur': '背景模糊',
      'glass.opacity': '面板不透明度',
      'glass.rim': '邊框顯著度',
      'glass.tint': '主題色著色',
      'glass.sidebarCustomOpacity': '自訂背景毛玻璃不透明度',
      'glass.sidebarOpacity': '漸層背景底色不透明度',
      'glass.sidebarBrightness': '底色亮度',
      'glass.cornerCompact': '緊湊',
      'glass.cornerExpressive': '標準',
      'glass.cornerUltra': '圓潤',
      'glass.perfBoost': '效能最佳化',
      'glass.perfBoostDesc': '啟用圖層最佳化並降低背景閒置負載',
      'glass.floatingPlaybar': '懸浮播放列',
      'glass.floatingPlaybarDesc': '底部播放控制列改以圓角懸浮樣式顯示',
      'glass.vinylGlass': '播放頁介面融合',
      'glass.vinylGlassDesc': '統一播放頁與主視窗的毛玻璃視覺風格',
      'glass.appleMusicPlayer': '以大封面取代「唱片封面」樣式',
      'glass.appleMusicPlayerDesc': '於播放器模式選「唱片封面」時顯示大尺寸封面卡片，不影響黑膠與其他風格',
      'glass.lyricBlur': '非當前歌詞模糊',
      'glass.lyricBlurDesc': '對播放頁非當前演唱的歌詞套用柔和景深模糊',
      'glass.lyricShadow': '當前歌詞陰影與光暈',
      'glass.lyricShadowDesc': '為當前演唱歌詞（含逐字歌詞）套用陰影與發光效果，增強亮背景可讀性',
      'glass.filmGrain': '細微顆粒紋理',
      'glass.filmGrainDesc': '於背景疊加細微雜訊以平滑漸層過渡',
      'glass.hideLogo': '隱藏左上角標誌',
      'glass.hideLogoDesc': '隱藏側邊欄頂部的應用程式標誌',

      'motion.intensityExpressive': '完整',
      'motion.intensityBalanced': '適中',
      'motion.intensityReduced': '精簡',
      'motion.flowProgress': '進度條光效',
      'motion.flowProgressDesc': '播放中於進度條顯示柔和光澤',
      'motion.shapeMorph': '播放按鈕形變',
      'motion.shapeMorphDesc': '切換播放與暫停狀態時微調按鈕圓角',
      'motion.slidingPill': '側邊欄滑動指示條',
      'motion.slidingPillDesc': '切換導覽項目時平滑移動選中標記',
      'motion.glare': '游標反光效果',
      'motion.glareDesc': '游標移經播放列與控制中心時顯示微弱高光',
      'motion.ripple': '點擊波紋',
      'motion.rippleDesc': '點擊按鈕與導覽項目時顯示回饋波紋',
      'motion.exportBtn': '匯出設定',
      'motion.importBtn': '匯入設定',
      'motion.exportPathHint': '最近匯出路徑：{path}',

      'toast.removedImg': '已移除背景圖片',
      'toast.selectImageFile': '請選擇圖片格式檔案',
      'toast.appliedLocalBg': '已套用本機背景圖片',
      'toast.bgLoadFailed': '背景圖片載入失敗',
      'toast.resetAll': '已重設為預設設定',
      'toast.resetSection': '已重設「{name}」設定',
      'toast.invalidUrl': '請輸入有效的圖片網址',
      'toast.appliedUrl': '已套用圖片網址',
      'toast.copiedJson': '已將設定複製至剪貼簿',
      'toast.imported': '已匯入設定',
      'toast.importFailed': '設定檔格式無效，匯入失敗',
      'toast.exportedFile': '已匯出設定檔 {filename}',
      'toast.exportedPath': '已匯出設定檔至：{path}',

      'lyric.backAria': '回到正在播放的歌詞',
      'lyric.backBtn': '↺ 回到正在播放',
      'motion.modeShield': '已啟用 MD3E 蘋果風格播放舞台，為避免與原版黑膠封面衝突，已自動屏蔽播放器模式與樣式切換（如需使用原版樣式，請至控制中心關閉「大封面播放版面」）。',
      'motion.coverTitle': '點擊切換播放/暫停',
      'bg.noFileSelected': '未選取圖片檔案',
      'bg.defaultCustomName': '自訂背景',

      'stagePanel.title': 'MD3E 播放舞台選項',
      'stagePanel.subtitle': '大封面模式開啟時，可在此調整音訊律動背景、AMLL 逐字歌詞、對唱與羅馬音（如需切換網易雲原版黑膠樣式，可於下方一鍵關閉大封面版面）。',
      'stagePanel.disableStageBtn': '關閉大封面版面以使用原版樣式',
      'stagePanel.audioReactive': '背景跟隨音訊律動',
      'stagePanel.audioReactiveDesc': '隨音樂節拍與人聲動態律動（支援 WebAudio FFT 與歌詞節奏律動）',
      'stagePanel.audioIntensity': '律動強度',
      'stagePanel.audioModeFft': '即時 FFT',
      'stagePanel.audioModeRhythm': '節奏律動',
      'stagePanel.amllTtml': 'AMLL TTML 歌詞源',
      'stagePanel.amllTtmlDesc': '從 amll-ttml-db.gbclstudio.cn 取得逐字歌詞（支援對唱與小字背景人聲）',
      'stagePanel.duetAlign': '對唱左右雙聲道對齊',
      'stagePanel.duetAlignDesc': '副唱行靠右對齊顯示，重疊對唱時同步高亮',
      'stagePanel.bgVocals': '背景人聲小字（和聲）',
      'stagePanel.bgVocalsDesc': '顯示括號和聲小字與逐字掃光效果',
      'stagePanel.romaji': '顯示羅馬音音譯',
      'stagePanel.romajiDesc': '同時顯示日/韓文羅馬音與翻譯字幕（優先讀取 AMLL / 網易雲羅馬音）',
      'stagePanel.sourceTtml': '目前來源：AMLL TTML',
      'stagePanel.sourceYrc': '目前來源：網易雲逐字',
      'stagePanel.sourceLrc': '目前來源：網易雲原版',
      'stagePanel.needTtmlHint': '對唱與背景人聲小字需搭配 AMLL TTML 歌詞源方能顯示',
      'drawerStage.title': 'MD3E 舞台與背景',
      'drawerStage.bgLabel': '播放頁背景',
      'drawerStage.lyricLabel': '歌詞選項',
      'drawerStage.bgMesh': '流光混色',
      'drawerStage.bgTheme': '跟隨主題',
      'drawerStage.bgNative': '主題原版',
      'drawerStage.yieldHint': '原版特效背景',
      'drawerStage.amCover': '大封面替換',
      'drawerStage.audioReactive': '音訊律動',
      'drawerStage.amllTtml': 'AMLL 歌詞',
      'drawerStage.duet': '對唱分列',
      'drawerStage.bgVocals': '和聲小字',
      'drawerStage.romaji': '羅馬音',
      'drawerStage.shadow': '歌詞陰影',
      'drawerStage.intensity': '律動強度',
      'drawerStage.fold': '收合',
      'drawerStage.expand': '展開'
    },

    'zh-CN': {
      'qc.title': 'MD3E Expressive Glass',
      'qc.subtitle': '打开外观控制中心，自定义背景、配色方案、毛玻璃材质与界面动效',
      'qc.openBtn': '打开控制中心',
      'qc.langTitle': '界面语言 / Language',
      'qc.langDesc': '切换插件设置与外观控制中心的显示语言（支持繁体中文、简体中文与 English）',
      'qc.linksTitle': '开源仓库与问题反馈',
      'qc.linksDesc': '查看完整源代码、更新记录，或前往 GitHub Issues 反馈问题与建议',
      'qc.repoBtn': 'GitHub 源代码仓库',
      'qc.issuesBtn': '问题反馈 (Issues)',

      'studio.title': '外观控制中心',
      'studio.subtitle': '快捷键 Ctrl+Shift+M',
      'studio.resetAll': '重置为默认值',
      'studio.close': '关闭',
      'studio.navTooltip': '外观控制中心 (Ctrl+Shift+M)',
      'studio.conflictBanner': '检测到同时启用了 <b>Material You Theme (NCM v3)</b>，建议在 BetterNCM 插件管理中停用该主题以避免样式冲突。',

      'tab.bg': '背景',
      'tab.color': '色彩',
      'tab.glass': '界面',
      'tab.motion': '动效',

      'section.reset': '重置',
      'section.resetTitle': '重置“{name}”',
      'section.bg-source': '背景来源',
      'section.bg-aurora': '极光背景与动态',
      'section.bg-player': '播放页背景',
      'section.bg-blur-scrim': '模糊与遮罩',
      'section.bg-display': '显示与动态',
      'section.color-appearance': '外观模式',
      'section.color-theme': '主题配色',
      'section.color-presets': '配色方案',
      'section.color-system': '系统集成',
      'section.glass-quality': '渲染质量',
      'section.glass-material': '玻璃材质',
      'section.glass-sidebar': '侧边栏毛玻璃',
      'section.glass-corner': '圆角样式',
      'section.glass-layout': '布局与组件',
      'section.motion-intensity': '动效强度',
      'section.motion-effects': '交互效果',
      'section.config-mgmt': '配置管理',

      'bg.previewChip': '背景预览',
      'bg.previewStatusImage': '模糊 {blur}px · 遮罩 {scrim}%',
      'bg.previewStatusAurora': '亮度 {brightness}% · {detail}',
      'bg.previewStatic': '静态',
      'bg.modeCustom': '本地图片',
      'bg.modeCover': '专辑封面',
      'bg.modeAurora': '渐变背景',
      'bg.modeUrl': '图片网址',
      'bg.dropzoneTitle': '选择或拖拽本地图片，也支持 Ctrl+V 粘贴',
      'bg.dropzoneHint': '支持 PNG、JPG、WebP 格式，本地最多保存 6 张',
      'bg.galleryEmpty': '尚未导入本地图片',
      'bg.removeImgTitle': '移除图片',
      'bg.urlPlaceholder': '输入图片网址 (https://...)',
      'bg.apply': '应用',
      'bg.auroraDynamic': '动态极光',
      'bg.auroraDynamicDesc': '在主界面与播放页启用缓慢流动的极光色彩',
      'bg.auroraBrightness': '极光亮度',
      'bg.auroraContrast': '极光对比度',
      'bg.auroraSpeed': '流动速度',
      'bg.auroraFps': '动态帧率',
      'bg.playerCustomBg': '启用 MD3E 播放页背景',
      'bg.playerCustomBgDesc': '接管常规黑胶／大封面背景；特殊动态主题将自动退让',
      'bg.playerBgMode': '背景模式',
      'bg.playerCoverMesh': '封面渐变',
      'bg.playerThemeBg': '沿用主背景',
      'bg.playerBgBrightness': '背景亮度',
      'bg.playerBgContrast': '背景对比度',
      'bg.playerBgScrim': '暗部遮罩',
      'bg.blurRadius': '模糊半径',
      'bg.scrimOpacity': '遮罩强度',
      'bg.scrimStyle': '遮罩样式',
      'bg.scrimVignette': '渐变暗角',
      'bg.scrimTonal': '主题着色',
      'bg.scrimSolid': '均匀覆盖',
      'bg.brightness': '亮度',
      'bg.saturate': '饱和度',
      'bg.fit': '缩放方式',
      'bg.fitCover': '铺满画面',
      'bg.fitContain': '完整显示',
      'bg.position': '对齐位置',
      'bg.posTop': '顶部',
      'bg.posCenter': '居中',
      'bg.posBottom': '底部',
      'bg.parallax': '光标视差',
      'bg.parallaxDesc': '背景随鼠标移动微调位置',
      'bg.kenBurns': '缓慢缩放',
      'bg.kenBurnsDesc': '背景以缓慢速率循环缩放',

      'color.modeAuto': '跟随系统',
      'color.modeDark': '深色',
      'color.modeLight': '浅色',
      'color.source': '取色来源',
      'color.sourceCover': '专辑封面',
      'color.sourceWallpaper': '自定义背景',
      'color.sourcePreset': '预设方案',
      'color.sourceCustom': '自定义色彩',
      'color.scheme': '色调风格',
      'color.schemeExpressive': '鲜明',
      'color.schemeVibrant': '高饱和',
      'color.schemeTonal': '柔和',
      'color.schemeFidelity': '原色',
      'color.customSeed': '自定义主色',
      'color.nativeMenuTint': '同步原生菜单强调色',
      'color.nativeMenuTintDesc': '将主题强调色应用到应用原生右键菜单',

      'preset.electric-violet': '紫罗兰',
      'preset.sakura-bloom': '玫瑰红',
      'preset.cyber-cyan': '晴空蓝',
      'preset.sunset-coral': '珊瑚橘',
      'preset.matcha-mist': '翡翠绿',
      'preset.midnight-indigo': '靛蓝',
      'preset.amber-velvet': '琥珀黄',
      'preset.monochrome-frost': '银灰',

      'glass.qualityFast': '流畅优先',
      'glass.qualityBalanced': '平衡',
      'glass.qualityDeep': '高画质',
      'glass.blur': '背景模糊',
      'glass.opacity': '面板不透明度',
      'glass.rim': '边框显著度',
      'glass.tint': '主题色着色',
      'glass.sidebarCustomOpacity': '自定义背景毛玻璃不透明度',
      'glass.sidebarOpacity': '渐变背景底色不透明度',
      'glass.sidebarBrightness': '底色亮度',
      'glass.cornerCompact': '紧凑',
      'glass.cornerExpressive': '标准',
      'glass.cornerUltra': '圆润',
      'glass.perfBoost': '性能优化',
      'glass.perfBoostDesc': '启用图层优化并降低后台闲置负载',
      'glass.floatingPlaybar': '悬浮播放栏',
      'glass.floatingPlaybarDesc': '底部播放控制栏改为圆角悬浮样式显示',
      'glass.vinylGlass': '播放页界面融合',
      'glass.vinylGlassDesc': '统一播放页与主窗口的毛玻璃视觉风格',
      'glass.appleMusicPlayer': '以大封面取代“唱片封面”样式',
      'glass.appleMusicPlayerDesc': '在播放器模式选择“唱片封面”时显示大尺寸封面卡片，不影响黑胶与其他风格',
      'glass.lyricBlur': '非当前歌词模糊',
      'glass.lyricBlurDesc': '对播放页非当前演唱的歌词应用柔和景深模糊',
      'glass.lyricShadow': '当前歌词阴影与光晕',
      'glass.lyricShadowDesc': '为当前演唱歌词（含逐字歌词）应用阴影与发光效果，增强亮背景可读性',
      'glass.filmGrain': '细微颗粒纹理',
      'glass.filmGrainDesc': '在背景叠加细微噪点以平滑渐变过渡',
      'glass.hideLogo': '隐藏左上角标志',
      'glass.hideLogoDesc': '隐藏侧边栏顶部的应用标志',

      'motion.intensityExpressive': '完整',
      'motion.intensityBalanced': '适中',
      'motion.intensityReduced': '精简',
      'motion.flowProgress': '进度条光效',
      'motion.flowProgressDesc': '播放时在进度条显示柔和光泽',
      'motion.shapeMorph': '播放按钮形变',
      'motion.shapeMorphDesc': '切换播放与暂停状态时微调按钮圆角',
      'motion.slidingPill': '侧边栏滑动指示条',
      'motion.slidingPillDesc': '切换导航项目时平滑移动选中标记',
      'motion.glare': '光标反光效果',
      'motion.glareDesc': '鼠标移经播放栏与控制中心时显示微弱高光',
      'motion.ripple': '点击波纹',
      'motion.rippleDesc': '点击按钮与导航项目时显示反馈波纹',
      'motion.exportBtn': '导出配置',
      'motion.importBtn': '导入配置',
      'motion.exportPathHint': '最近导出路径：{path}',

      'toast.removedImg': '已移除背景图片',
      'toast.selectImageFile': '请选择图片格式文件',
      'toast.appliedLocalBg': '已应用本地背景图片',
      'toast.bgLoadFailed': '背景图片加载失败',
      'toast.resetAll': '已重置为默认设置',
      'toast.resetSection': '已重置“{name}”设置',
      'toast.invalidUrl': '请输入有效的图片网址',
      'toast.appliedUrl': '已应用图片网址',
      'toast.copiedJson': '已将配置复制到剪贴板',
      'toast.imported': '已导入配置',
      'toast.importFailed': '配置文件格式无效，导入失败',
      'toast.exportedFile': '已导出配置文件 {filename}',
      'toast.exportedPath': '已导出配置文件至：{path}',

      'lyric.backAria': '回到正在播放的歌词',
      'lyric.backBtn': '↺ 回到正在播放',
      'motion.modeShield': '已启用 MD3E 苹果风格播放舞台，为避免与原版黑胶封面冲突，已自动屏蔽播放器模式与样式切换（如需使用原版样式，请前往控制中心关闭“大封面播放布局”）。',
      'motion.coverTitle': '点击切换播放/暂停',
      'bg.noFileSelected': '未选择图片文件',
      'bg.defaultCustomName': '自定义背景',

      'stagePanel.title': 'MD3E 播放舞台选项',
      'stagePanel.subtitle': '大封面模式开启时，可在此调整音频律动背景、AMLL 逐字歌词、对唱与罗马音（如需切换网易云原版黑胶样式，可于下方一键关闭大封面布局）。',
      'stagePanel.disableStageBtn': '关闭大封面布局以使用原版样式',
      'stagePanel.audioReactive': '背景跟随音频律动',
      'stagePanel.audioReactiveDesc': '随音乐节拍与人声动态律动（支持 WebAudio FFT 与歌词节奏律动）',
      'stagePanel.audioIntensity': '律动强度',
      'stagePanel.audioModeFft': '实时 FFT',
      'stagePanel.audioModeRhythm': '节奏律动',
      'stagePanel.amllTtml': 'AMLL TTML 歌词源',
      'stagePanel.amllTtmlDesc': '从 amll-ttml-db.gbclstudio.cn 获取逐字歌词（支持对唱与小字背景人声）',
      'stagePanel.duetAlign': '对唱左右双声道对齐',
      'stagePanel.duetAlignDesc': '副唱行靠右对齐显示，重叠对唱时同步高亮',
      'stagePanel.bgVocals': '背景人声小字（和声）',
      'stagePanel.bgVocalsDesc': '显示括号和声小字与逐字扫光效果',
      'stagePanel.romaji': '显示罗马音音译',
      'stagePanel.romajiDesc': '同时显示日/韩文罗马音与翻译字幕（优先读取 AMLL / 网易云罗马音）',
      'stagePanel.sourceTtml': '当前来源：AMLL TTML',
      'stagePanel.sourceYrc': '当前来源：网易云逐字',
      'stagePanel.sourceLrc': '当前来源：网易云原版',
      'stagePanel.needTtmlHint': '对唱与背景人声小字需配合 AMLL TTML 歌词源显示',
      'drawerStage.title': 'MD3E 舞台与背景',
      'drawerStage.bgLabel': '播放页背景',
      'drawerStage.lyricLabel': '歌词选项',
      'drawerStage.bgMesh': '流光混色',
      'drawerStage.bgTheme': '跟随主题',
      'drawerStage.bgNative': '主题原版',
      'drawerStage.yieldHint': '原版特效背景',
      'drawerStage.amCover': '大封面替换',
      'drawerStage.audioReactive': '音频律动',
      'drawerStage.amllTtml': 'AMLL 歌词',
      'drawerStage.duet': '对唱分列',
      'drawerStage.bgVocals': '和声小字',
      'drawerStage.romaji': '罗马音',
      'drawerStage.shadow': '歌词阴影',
      'drawerStage.intensity': '律动强度',
      'drawerStage.fold': '收起',
      'drawerStage.expand': '展开'
    },

    'en': {
      'qc.title': 'MD3E Expressive Glass',
      'qc.subtitle': 'Open the Control Center to customize backgrounds, color palettes, glass materials, and motion',
      'qc.openBtn': 'Open Control Center',
      'qc.langTitle': 'Language / 介面語言',
      'qc.langDesc': 'Switch the display language for BetterNCM settings and the Control Center (繁體中文 / 简体中文 / English)',
      'qc.linksTitle': 'Source Code & Feedback',
      'qc.linksDesc': 'View full source code and releases, or report bugs and suggestions on GitHub Issues',
      'qc.repoBtn': 'GitHub Repository',
      'qc.issuesBtn': 'Report an Issue',

      'studio.title': 'Appearance Control Center',
      'studio.subtitle': 'Shortcut Ctrl+Shift+M',
      'studio.resetAll': 'Reset to Defaults',
      'studio.close': 'Close',
      'studio.navTooltip': 'Appearance Control Center (Ctrl+Shift+M)',
      'studio.conflictBanner': '<b>Material You Theme (NCM v3)</b> is also enabled. Please disable it in BetterNCM Plugin Manager to avoid style conflicts.',

      'tab.bg': 'Background',
      'tab.color': 'Colors',
      'tab.glass': 'Interface',
      'tab.motion': 'Motion',

      'section.reset': 'Reset',
      'section.resetTitle': 'Reset "{name}"',
      'section.bg-source': 'Background Source',
      'section.bg-aurora': 'Aurora & Motion',
      'section.bg-player': 'Player Background',
      'section.bg-blur-scrim': 'Blur & Scrim',
      'section.bg-display': 'Display & Transform',
      'section.color-appearance': 'Appearance Mode',
      'section.color-theme': 'Theme Palette',
      'section.color-presets': 'Color Presets',
      'section.color-system': 'System Integration',
      'section.glass-quality': 'Render Quality',
      'section.glass-material': 'Glass Material',
      'section.glass-sidebar': 'Sidebar Glass',
      'section.glass-corner': 'Corner Style',
      'section.glass-layout': 'Layout & Components',
      'section.motion-intensity': 'Motion Intensity',
      'section.motion-effects': 'Interactive Effects',
      'section.config-mgmt': 'Configuration',

      'bg.previewChip': 'Preview',
      'bg.previewStatusImage': 'Blur {blur}px · Scrim {scrim}%',
      'bg.previewStatusAurora': 'Brightness {brightness}% · {detail}',
      'bg.previewStatic': 'Static',
      'bg.modeCustom': 'Local Image',
      'bg.modeCover': 'Album Cover',
      'bg.modeAurora': 'Aurora Mesh',
      'bg.modeUrl': 'Image URL',
      'bg.dropzoneTitle': 'Click, drop a local image, or paste with Ctrl+V',
      'bg.dropzoneHint': 'Supports PNG, JPG, WebP (up to 6 images saved locally)',
      'bg.galleryEmpty': 'No local images imported yet',
      'bg.removeImgTitle': 'Remove Image',
      'bg.urlPlaceholder': 'Enter image URL (https://...)',
      'bg.apply': 'Apply',
      'bg.auroraDynamic': 'Dynamic Aurora',
      'bg.auroraDynamicDesc': 'Enable gently flowing aurora gradients on home and player views',
      'bg.auroraBrightness': 'Aurora Brightness',
      'bg.auroraContrast': 'Aurora Contrast',
      'bg.auroraSpeed': 'Flow Speed',
      'bg.auroraFps': 'Frame Rate',
      'bg.playerCustomBg': 'Enable MD3E Player Backdrop',
      'bg.playerCustomBgDesc': 'Render MD3E backdrop in classic/cover stages; auto-yields for custom dynamic themes',
      'bg.playerBgMode': 'Background Mode',
      'bg.playerCoverMesh': 'Cover Gradient',
      'bg.playerThemeBg': 'Match Main BG',
      'bg.playerBgBrightness': 'BG Brightness',
      'bg.playerBgContrast': 'BG Contrast',
      'bg.playerBgScrim': 'Dark Scrim',
      'bg.blurRadius': 'Blur Radius',
      'bg.scrimOpacity': 'Scrim Opacity',
      'bg.scrimStyle': 'Scrim Style',
      'bg.scrimVignette': 'Vignette',
      'bg.scrimTonal': 'Theme Tint',
      'bg.scrimSolid': 'Uniform Fill',
      'bg.brightness': 'Brightness',
      'bg.saturate': 'Saturation',
      'bg.fit': 'Scaling Fit',
      'bg.fitCover': 'Fill (Cover)',
      'bg.fitContain': 'Fit (Contain)',
      'bg.position': 'Alignment',
      'bg.posTop': 'Top',
      'bg.posCenter': 'Center',
      'bg.posBottom': 'Bottom',
      'bg.parallax': 'Cursor Parallax',
      'bg.parallaxDesc': 'Subtly shift background position with cursor movement',
      'bg.kenBurns': 'Slow Zoom',
      'bg.kenBurnsDesc': 'Continuously animate gentle background scaling',

      'color.modeAuto': 'System',
      'color.modeDark': 'Dark',
      'color.modeLight': 'Light',
      'color.source': 'Color Source',
      'color.sourceCover': 'Album Cover',
      'color.sourceWallpaper': 'Wallpaper',
      'color.sourcePreset': 'Preset',
      'color.sourceCustom': 'Custom Color',
      'color.scheme': 'Tone Style',
      'color.schemeExpressive': 'Expressive',
      'color.schemeVibrant': 'Vibrant',
      'color.schemeTonal': 'Tonal',
      'color.schemeFidelity': 'Fidelity',
      'color.customSeed': 'Custom Seed Color',
      'color.nativeMenuTint': 'Sync Native Menu Accent',
      'color.nativeMenuTintDesc': 'Apply the theme accent color to native context menus',

      'preset.electric-violet': 'Violet',
      'preset.sakura-bloom': 'Rose Red',
      'preset.cyber-cyan': 'Sky Blue',
      'preset.sunset-coral': 'Coral Orange',
      'preset.matcha-mist': 'Emerald',
      'preset.midnight-indigo': 'Indigo',
      'preset.amber-velvet': 'Amber Gold',
      'preset.monochrome-frost': 'Silver Frost',

      'glass.qualityFast': 'Performance',
      'glass.qualityBalanced': 'Balanced',
      'glass.qualityDeep': 'Deep Frost',
      'glass.blur': 'Backdrop Blur',
      'glass.opacity': 'Panel Opacity',
      'glass.rim': 'Rim Highlight',
      'glass.tint': 'Theme Color Tint',
      'glass.sidebarCustomOpacity': 'Custom BG Glass Opacity',
      'glass.sidebarOpacity': 'Aurora Backdrop Opacity',
      'glass.sidebarBrightness': 'Backdrop Brightness',
      'glass.cornerCompact': 'Compact',
      'glass.cornerExpressive': 'Standard',
      'glass.cornerUltra': 'Rounded',
      'glass.perfBoost': 'Performance Boost',
      'glass.perfBoostDesc': 'Optimize compositing layers and reduce idle GPU load',
      'glass.floatingPlaybar': 'Floating Playbar',
      'glass.floatingPlaybarDesc': 'Display bottom playbar as a rounded floating pill',
      'glass.vinylGlass': 'Unified Player Glass',
      'glass.vinylGlassDesc': 'Unify player and main window frosted-glass aesthetics',
      'glass.appleMusicPlayer': 'Large Cover for "Album Cover" Mode',
      'glass.appleMusicPlayerDesc': 'Replace native "唱片封面" with Large Cover card without blocking turntable/effect modes',
      'glass.lyricBlur': 'Non-Active Lyric Blur',
      'glass.lyricBlurDesc': 'Apply soft blur to non-active lyric lines on the player stage',
      'glass.lyricShadow': 'Active Lyric Shadow & Glow',
      'glass.lyricShadowDesc': 'Apply drop shadow and soft glow to active lyrics (including word-by-word lyrics)',
      'glass.filmGrain': 'Subtle Film Grain',
      'glass.filmGrainDesc': 'Overlay fine grain texture to smooth out gradient banding',
      'glass.hideLogo': 'Hide Top-Left Logo',
      'glass.hideLogoDesc': 'Hide the application logo at the top of the sidebar',

      'motion.intensityExpressive': 'Full',
      'motion.intensityBalanced': 'Balanced',
      'motion.intensityReduced': 'Reduced',
      'motion.flowProgress': 'Progress Glow',
      'motion.flowProgressDesc': 'Show soft specular glow along the playing progress bar',
      'motion.shapeMorph': 'Play Button Morph',
      'motion.shapeMorphDesc': 'Morph play button corner radius between play and pause',
      'motion.slidingPill': 'Sliding Nav Pill',
      'motion.slidingPillDesc': 'Smoothly glide the active indicator across sidebar items',
      'motion.glare': 'Pointer Glare',
      'motion.glareDesc': 'Show subtle pointer highlight on the playbar and Control Center',
      'motion.ripple': 'Click Ripple',
      'motion.rippleDesc': 'Display tactile ripple feedback on buttons and nav items',
      'motion.exportBtn': 'Export JSON',
      'motion.importBtn': 'Import JSON',
      'motion.exportPathHint': 'Last exported: {path}',

      'toast.removedImg': 'Background image removed',
      'toast.selectImageFile': 'Please select a valid image file',
      'toast.appliedLocalBg': 'Local background applied',
      'toast.bgLoadFailed': 'Failed to load background image',
      'toast.resetAll': 'Reset all settings to defaults',
      'toast.resetSection': 'Reset "{name}" settings',
      'toast.invalidUrl': 'Please enter a valid image URL',
      'toast.appliedUrl': 'Image URL applied',
      'toast.copiedJson': 'Settings copied to clipboard',
      'toast.imported': 'Settings imported',
      'toast.importFailed': 'Invalid config file format',
      'toast.exportedFile': 'Exported {filename}',
      'toast.exportedPath': 'Exported config to: {path}',

      'lyric.backAria': 'Back to currently playing lyrics',
      'lyric.backBtn': '↺ Back to Playing',
      'motion.modeShield': 'MD3E Large Cover Stage is active. Native turntable modes are disabled to prevent layout conflicts (disable "Large Cover Stage" in Control Center to restore).',
      'motion.coverTitle': 'Click to Play / Pause',
      'bg.noFileSelected': 'No image file selected',
      'bg.defaultCustomName': 'Custom Wallpaper',

      'stagePanel.title': 'MD3E Stage Options',
      'stagePanel.subtitle': 'Configure audio-reactive backdrop, AMLL TTML lyrics, duet alignment, background vocals, and romaji here. Disable Large Cover Stage below anytime to use native turntable skins.',
      'stagePanel.disableStageBtn': 'Turn Off Large Cover Stage for Native Modes',
      'stagePanel.audioReactive': 'Audio-Reactive Backdrop',
      'stagePanel.audioReactiveDesc': 'Pulse fluid backdrop & cover glow to music beat (WebAudio FFT / lyric rhythm)',
      'stagePanel.audioIntensity': 'Pulse Intensity',
      'stagePanel.audioModeFft': 'Live FFT',
      'stagePanel.audioModeRhythm': 'Rhythm Sync',
      'stagePanel.amllTtml': 'AMLL TTML Lyric Source',
      'stagePanel.amllTtmlDesc': 'Fetch syllable TTML lyrics from amll-ttml-db.gbclstudio.cn (supports duets & backing vocals)',
      'stagePanel.duetAlign': 'Duet Left/Right Alignment',
      'stagePanel.duetAlignDesc': 'Align secondary vocalist lines to the right and highlight overlapping duets',
      'stagePanel.bgVocals': 'Background Vocals (Small Text)',
      'stagePanel.bgVocalsDesc': 'Render parenthesized backing vocals (x-bg) with syllable sweep',
      'stagePanel.romaji': 'Show Romaji / Romanization',
      'stagePanel.romajiDesc': 'Display romanization alongside original lyrics and translation',
      'stagePanel.sourceTtml': 'Source: AMLL TTML',
      'stagePanel.sourceYrc': 'Source: NCM YRC',
      'stagePanel.sourceLrc': 'Source: NCM Native',
      'stagePanel.needTtmlHint': 'Duet & backing vocals require AMLL TTML source when available',
      'drawerStage.title': 'MD3E Stage & Backdrop',
      'drawerStage.bgLabel': 'Stage Backdrop',
      'drawerStage.lyricLabel': 'Lyrics',
      'drawerStage.bgMesh': 'Fluid Mesh',
      'drawerStage.bgTheme': 'Follow Theme',
      'drawerStage.bgNative': 'Native BG',
      'drawerStage.yieldHint': 'Native FX BG',
      'drawerStage.amCover': 'Large Cover',
      'drawerStage.audioReactive': 'Audio Pulse',
      'drawerStage.amllTtml': 'AMLL TTML',
      'drawerStage.duet': 'Duet Split',
      'drawerStage.bgVocals': 'BG Vocals',
      'drawerStage.romaji': 'Romaji',
      'drawerStage.shadow': 'Lyric Shadow',
      'drawerStage.intensity': 'Pulse',
      'drawerStage.fold': 'Collapse',
      'drawerStage.expand': 'Expand'
    }
  };

  function getLocale() {
    var lang = 'zh-TW';
    if (MD3E.Config) {
      var cfg = typeof MD3E.Config.peek === 'function' ? MD3E.Config.peek() : MD3E.Config.get();
      if (cfg && typeof cfg.language === 'string' && Object.prototype.hasOwnProperty.call(DICT, cfg.language)) {
        lang = cfg.language;
      }
    }
    return lang;
  }

  function t(key, params) {
    var locale = getLocale();
    var bundle = DICT[locale] || DICT['zh-TW'];
    var fallback = DICT['zh-TW'];
    var text = Object.prototype.hasOwnProperty.call(bundle, key)
      ? bundle[key]
      : (Object.prototype.hasOwnProperty.call(fallback, key) ? fallback[key] : String(key));
    if (params && typeof params === 'object') {
      var keys = Object.keys(params);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        text = text.split('{' + k + '}').join(String(params[k]));
      }
    }
    return text;
  }

  return {
    LOCALES: LOCALES,
    DICT: DICT,
    getLocale: getLocale,
    t: t
  };
})();

  // === color-engine.js ===
/* ==========================================================================
   Color Engine — MD3E Expressive Tonal Generator, Quantizer & NCM v3 Tokens
   ========================================================================== */

MD3E.ColorEngine = (function () {
  var PRESETS = [
    { id: 'electric-violet', name: '紫羅蘭', hex: '#9b7cff', tertiaryHex: '#f472b6' },
    { id: 'sakura-bloom',    name: '玫瑰紅', hex: '#fb7185', tertiaryHex: '#a78bfa' },
    { id: 'cyber-cyan',      name: '晴空藍', hex: '#38bdf8', tertiaryHex: '#34d399' },
    { id: 'sunset-coral',    name: '珊瑚橘', hex: '#fb923c', tertiaryHex: '#f472b6' },
    { id: 'matcha-mist',     name: '翡翠綠', hex: '#34d399', tertiaryHex: '#60a5fa' },
    { id: 'midnight-indigo', name: '靛藍', hex: '#6366f1', tertiaryHex: '#22d3ee' },
    { id: 'amber-velvet',    name: '琥珀黃', hex: '#fbbf24', tertiaryHex: '#f87171' },
    { id: 'monochrome-frost',name: '銀灰', hex: '#cbd5e1', tertiaryHex: '#94a3b8' }
  ];

  var styleEl = null;
  var currentRenderedPalette = null;
  var lastWrittenPaletteCss = '';
  var quantCanvas = null;
  var quantCtx = null;

  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  function hexToRgb(hex) {
    if (typeof hex !== 'string') return [155, 124, 255];
    var clean = hex.replace('#', '').trim();
    if (clean.length === 3) {
      clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
    }
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [155, 124, 255];
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16)
    ];
  }

  function rgbToHex(rgb) {
    return '#' + rgb.map(function (c) {
      return clamp(Math.round(c), 0, 255).toString(16).padStart(2, '0');
    }).join('');
  }

  function mixRgb(a, b, t) {
    var k = clamp(t, 0, 1);
    return [
      Math.round(a[0] + (b[0] - a[0]) * k),
      Math.round(a[1] + (b[1] - a[1]) * k),
      Math.round(a[2] + (b[2] - a[2]) * k)
    ];
  }

  function rgbStr(rgb) {
    return rgb[0] + ', ' + rgb[1] + ', ' + rgb[2];
  }

  function rgbaStr(rgb, alpha) {
    return 'rgba(' + rgb[0] + ', ' + rgb[1] + ', ' + rgb[2] + ', ' + Number(alpha.toFixed(3)) + ')';
  }

  function rgbToHsl(rgb) {
    var r = rgb[0] / 255;
    var g = rgb[1] / 255;
    var b = rgb[2] / 255;
    var max = Math.max(r, g, b);
    var min = Math.min(r, g, b);
    var h = 0;
    var s = 0;
    var l = (max + min) / 2;

    if (max !== min) {
      var d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return [h * 360, s * 100, l * 100];
  }

  function hslToRgb(h, s, l) {
    var hue = ((h % 360) + 360) % 360 / 360;
    var sat = clamp(s, 0, 100) / 100;
    var lig = clamp(l, 0, 100) / 100;

    if (sat === 0) {
      var v = Math.round(lig * 255);
      return [v, v, v];
    }

    function hue2rgb(p, q, t) {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    }

    var q = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
    var p = 2 * lig - q;
    return [
      Math.round(hue2rgb(p, q, hue + 1 / 3) * 255),
      Math.round(hue2rgb(p, q, hue) * 255),
      Math.round(hue2rgb(p, q, hue - 1 / 3) * 255)
    ];
  }

  function relativeLuminance(rgb) {
    var vals = rgb.map(function (c) {
      var v = c / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * vals[0] + 0.7152 * vals[1] + 0.0722 * vals[2];
  }

  function contrastRatio(rgbA, rgbB) {
    var l1 = relativeLuminance(rgbA);
    var l2 = relativeLuminance(rgbB);
    var hi = Math.max(l1, l2);
    var lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  }

  function hueDistance(h1, h2) {
    var a = ((Number(h1) % 360) + 360) % 360;
    var b = ((Number(h2) % 360) + 360) % 360;
    var d = Math.abs(a - b);
    return d > 180 ? 360 - d : d;
  }

  function normalizeAuroraRgb(rgb, isDark) {
    var hsl = rgbToHsl(rgb);
    var hh = hsl[0];
    var ss = hsl[1];
    var ll = hsl[2];
    if (isDark) {
      var outS = ss >= 14 ? clamp(ss, 56, 90) : ss;
      var outL = clamp(ll, 56, 72);
      return hslToRgb(hh, outS, outL);
    }
    var lightS = ss >= 14 ? clamp(ss, 42, 80) : ss;
    var lightL = clamp(ll, 46, 62);
    return hslToRgb(hh, lightS, lightL);
  }

  function normalizeDeg(hue) {
    return ((hue % 360) + 360) % 360;
  }

  /**
   * Generate a full MD3E Expressive palette from a seed RGB color.
   * Ensures vibrant accents and readable foreground/background contrast.
   */
  function generatePalette(seedRgb, scheme, mode, customTertiaryRgb, coverAccents) {
    var isDark = mode !== 'light';
    var hsl = rgbToHsl(seedRgb);
    var h = hsl[0];
    var s = hsl[1];

    var primarySat = s;
    var secondaryShift = 24;
    var secondarySat = s * 0.48;
    var tertiaryShift = 118;
    var tertiarySat = Math.max(46, s * 0.92);
    var surfaceSat = clamp(s * 0.22, 4, 22);

    if (scheme === 'expressive') {
      primarySat = s < 14 ? s : clamp(s * 1.15, 58, 92);
      secondaryShift = 26;
      secondarySat = s < 14 ? s * 0.6 : clamp(s * 0.42, 18, 48);
      tertiaryShift = 122;
      tertiarySat = s < 14 ? 32 : clamp(s * 1.05, 54, 92);
      surfaceSat = s < 12 ? 6 : clamp(s * 0.26, 10, 26);
    } else if (scheme === 'vibrant') {
      primarySat = s < 14 ? s : clamp(s * 1.25, 68, 96);
      secondaryShift = 42;
      secondarySat = s < 14 ? s * 0.7 : clamp(s * 0.68, 34, 68);
      tertiaryShift = 152;
      tertiarySat = s < 14 ? 40 : clamp(s * 1.12, 62, 96);
      surfaceSat = s < 12 ? 8 : clamp(s * 0.30, 12, 28);
    } else if (scheme === 'tonal-spot') {
      primarySat = clamp(s, 20, 74);
      secondaryShift = 8;
      secondarySat = clamp(s * 0.36, 12, 36);
      tertiaryShift = 60;
      tertiarySat = clamp(s * 0.58, 22, 56);
      surfaceSat = clamp(s * 0.16, 4, 16);
    } else if (scheme === 'fidelity') {
      primarySat = s;
      secondaryShift = 0;
      secondarySat = clamp(s * 0.45, 10, 48);
      tertiaryShift = 45;
      tertiarySat = clamp(s * 0.72, 18, 72);
      surfaceSat = clamp(s * 0.14, 4, 16);
    }

    var primary = isDark ? hslToRgb(h, primarySat, 74) : hslToRgb(h, clamp(primarySat, 32, 92), 44);
    var primaryContainer = isDark ? hslToRgb(h, clamp(primarySat * 0.75, 18, 70), 28) : hslToRgb(h, clamp(primarySat * 0.75, 22, 82), 86);
    var onPrimary = contrastRatio(primary, [16, 14, 24]) >= 4.5 ? [16, 14, 24] : [255, 255, 255];
    var onPrimaryContainer = isDark ? hslToRgb(h, clamp(primarySat * 0.6, 15, 70), 92) : hslToRgb(h, clamp(primarySat * 0.8, 20, 80), 18);

    var secondary = isDark ? hslToRgb(h + secondaryShift, secondarySat, 78) : hslToRgb(h + secondaryShift, secondarySat, 38);
    var tertiary = customTertiaryRgb
      ? (isDark ? mixRgb(customTertiaryRgb, [255, 255, 255], 0.18) : mixRgb(customTertiaryRgb, [0, 0, 0], 0.16))
      : (isDark ? hslToRgb(h + tertiaryShift, tertiarySat, 74) : hslToRgb(h + tertiaryShift, tertiarySat, 46));

    var surfaceLowest = isDark ? hslToRgb(h, surfaceSat, 7) : hslToRgb(h, surfaceSat * 0.7, 96);
    var surface = isDark ? hslToRgb(h, surfaceSat, 11) : hslToRgb(h, surfaceSat * 0.65, 93);
    var surfaceHigh = isDark ? hslToRgb(h, surfaceSat * 1.05, 17) : hslToRgb(h, surfaceSat * 0.6, 98);

    var onSurface = isDark ? hslToRgb(h, clamp(surfaceSat * 0.5, 4, 18), 94) : hslToRgb(h, clamp(surfaceSat * 0.6, 8, 24), 14);
    var onSurfaceMuted = isDark ? hslToRgb(h, clamp(surfaceSat * 0.45, 4, 16), 74) : hslToRgb(h, clamp(surfaceSat * 0.5, 6, 20), 38);

    var auroraSurfaceSat = (isDark && h >= 75 && h <= 195) ? Math.min(surfaceSat, 11) : surfaceSat;
    var auroraBase = isDark ? hslToRgb(h, auroraSurfaceSat, 6) : surfaceLowest;
    var aurC1, aurC2, aurC3;
    var seedIsGreen = h >= 75 && h <= 175;

    if (Array.isArray(coverAccents) && coverAccents.length >= 2) {
      aurC1 = normalizeAuroraRgb(coverAccents[0], isDark);
      aurC2 = normalizeAuroraRgb(coverAccents[1], isDark);
      if (coverAccents.length >= 3 && coverAccents[2]) {
        aurC3 = normalizeAuroraRgb(coverAccents[2], isDark);
      } else {
        var c1Hsl = rgbToHsl(aurC1);
        var c2Hue = rgbToHsl(aurC2)[0];
        var candA = normalizeDeg(c1Hsl[0] - 52);
        var candB = normalizeDeg(c1Hsl[0] + 52);
        var c1IsGreen = c1Hsl[0] >= 75 && c1Hsl[0] <= 175;
        var aGreen = !c1IsGreen && candA >= 85 && candA <= 155;
        var bGreen = !c1IsGreen && candB >= 85 && candB <= 155;
        var chosenC3Hue = (aGreen !== bGreen)
          ? (aGreen ? candB : candA)
          : (hueDistance(candA, c2Hue) >= hueDistance(candB, c2Hue) ? candA : candB);
        var c3Sat = c1Hsl[1] >= 14 ? clamp(c1Hsl[1], isDark ? 56 : 42, isDark ? 86 : 78) : c1Hsl[1];
        aurC3 = hslToRgb(chosenC3Hue, c3Sat, isDark ? 64 : 52);
      }
    } else {
      aurC1 = primary;
      if (customTertiaryRgb) {
        aurC2 = tertiary;
      } else {
        var tHue = normalizeDeg(h + tertiaryShift);
        if (!seedIsGreen && tHue >= 80 && tHue <= 160) {
          aurC2 = hslToRgb(h - 58, tertiarySat, isDark ? 68 : 46);
        } else {
          aurC2 = tertiary;
        }
      }
      var aurC2Hue = rgbToHsl(aurC2)[0];
      var c3Hue = normalizeDeg(h - 48);
      if (hueDistance(c3Hue, aurC2Hue) < 32 || (!seedIsGreen && c3Hue >= 80 && c3Hue <= 160)) {
        var altHue = normalizeDeg(h + 54);
        if (hueDistance(altHue, aurC2Hue) >= hueDistance(c3Hue, aurC2Hue) && (seedIsGreen || altHue < 80 || altHue > 160)) {
          c3Hue = altHue;
        } else if (hueDistance(c3Hue, aurC2Hue) < 32) {
          c3Hue = altHue;
        }
      }
      aurC3 = hslToRgb(c3Hue, s >= 14 ? clamp(primarySat * 0.82, 36, 82) : primarySat * 0.8, isDark ? 64 : 44);
    }

    return {
      mode: isDark ? 'dark' : 'light',
      scheme: scheme,
      seed: seedRgb,
      primary: primary,
      onPrimary: onPrimary,
      primaryContainer: primaryContainer,
      onPrimaryContainer: onPrimaryContainer,
      secondary: secondary,
      tertiary: tertiary,
      surfaceLowest: surfaceLowest,
      surface: surface,
      surfaceHigh: surfaceHigh,
      onSurface: onSurface,
      onSurfaceMuted: onSurfaceMuted,
      auroraBase: auroraBase,
      auroraColors: [aurC1, aurC2, aurC3]
    };
  }

  /**
   * Extract multi-hue vibrant cover accents + dominant color via reusable 24x24 Canvas quantization.
   */
  function extractCoverPaletteFromImage(img) {
    try {
      if (!img) return null;
      var w = img.naturalWidth || img.videoWidth || img.width || 0;
      var h = img.naturalHeight || img.videoHeight || img.height || 0;
      if (w === 0 || h === 0) return null;

      if (!quantCanvas) {
        quantCanvas = document.createElement('canvas');
        quantCanvas.width = 24;
        quantCanvas.height = 24;
        quantCtx = quantCanvas.getContext('2d');
      }
      if (!quantCtx) return null;
      quantCtx.clearRect(0, 0, 24, 24);
      quantCtx.drawImage(img, 0, 0, 24, 24);
      var data = quantCtx.getImageData(0, 0, 24, 24).data;

      var buckets = Object.create(null);
      for (var i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 128) continue;
        var r = data[i];
        var g = data[i + 1];
        var b = data[i + 2];
        var qr = r >> 3;
        var qg = g >> 3;
        var qb = b >> 3;
        var key = (qr << 10) | (qg << 5) | qb;
        if (!buckets[key]) {
          buckets[key] = { count: 0, rSum: 0, gSum: 0, bSum: 0 };
        }
        buckets[key].count++;
        buckets[key].rSum += r;
        buckets[key].gSum += g;
        buckets[key].bSum += b;
      }

      var candidates = [];
      var keys = Object.keys(buckets);
      for (var k = 0; k < keys.length; k++) {
        var bucket = buckets[keys[k]];
        var avg = [
          Math.round(bucket.rSum / bucket.count),
          Math.round(bucket.gSum / bucket.count),
          Math.round(bucket.bSum / bucket.count)
        ];
        var hsl = rgbToHsl(avg);
        var sat = hsl[1];
        var lig = hsl[2];
        var lumaPenalty = (lig < 12 || lig > 92) ? 0.28 : 1.0;
        var chromaWeight = sat > 18 ? (0.45 + (sat / 100) * 1.45) : 0.18;
        var score = bucket.count * chromaWeight * lumaPenalty;
        candidates.push({ rgb: avg, hue: hsl[0], sat: sat, lig: lig, score: score });
      }
      if (!candidates.length) return null;

      candidates.sort(function (a, b) {
        return b.score - a.score;
      });

      var dominant = candidates[0].rgb;
      var accents = [dominant];
      var accentHues = [candidates[0].hue];

      for (var ci = 1; ci < candidates.length && accents.length < 3; ci++) {
        var cand = candidates[ci];
        if (cand.sat < 20 || cand.lig < 14 || cand.lig > 90) continue;
        var farEnough = true;
        for (var ai = 0; ai < accentHues.length; ai++) {
          if (hueDistance(cand.hue, accentHues[ai]) < 34) {
            farEnough = false;
            break;
          }
        }
        if (farEnough) {
          accents.push(cand.rgb);
          accentHues.push(cand.hue);
        }
      }

      return { dominant: dominant, accents: accents };
    } catch (e) {
      return null;
    }
  }

  function extractDominantColorFromImage(img) {
    var pal = extractCoverPaletteFromImage(img);
    return pal ? pal.dominant : null;
  }

  function extractDominantColorFromUrl(url) {
    return new Promise(function (resolve) {
      if (!url) return resolve(null);
      var img = new Image();
      if (!url.startsWith('blob:') && !url.startsWith('data:')) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = function () {
        resolve(extractDominantColorFromImage(img));
      };
      img.onerror = function () {
        resolve(null);
      };
      img.src = url;
    });
  }

  function ensureStyleEl() {
    if (!styleEl || !document.head.contains(styleEl)) {
      styleEl = document.getElementById('md3e-token-override');
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = 'md3e-token-override';
        document.head.appendChild(styleEl);
      }
    }
    return styleEl;
  }

  function buildNcmVarsCss(pal, cfg) {
    var isDark = pal.mode === 'dark';
    var primary = pal.primary;
    var fg = pal.onSurface;
    var fgMuted = pal.onSurfaceMuted;
    var white = [255, 255, 255];
    var surfaceAlpha = clamp((cfg.glassOpacity || 52) / 100, 0.10, 0.92);
    var rimVal = cfg.glassRim != null ? cfg.glassRim : 28;
    var borderAlpha = clamp((rimVal / 100) * 0.13, 0, 0.14);
    var specAlpha = clamp((rimVal / 100) * 0.17, 0, 0.18);
    var tintAlpha = clamp((cfg.glassTint != null ? cfg.glassTint : 16) / 100, 0, 0.55);
    var isImageBg = Boolean(cfg && cfg.bgMode && cfg.bgMode !== 'aurora');
    var rawSidebarOpacity = isImageBg
      ? (cfg.sidebarCustomOpacity != null ? Number(cfg.sidebarCustomOpacity) : 24)
      : (cfg.sidebarOpacity != null ? Number(cfg.sidebarOpacity) : 0);
    var sidebarAlpha = clamp(rawSidebarOpacity / 100, 0, 0.85);
    var sidebarBri = clamp(cfg.sidebarBrightness != null ? Number(cfg.sidebarBrightness) : 100, 50, 150);
    var sidebarLift = 'rgba(255, 255, 255, 0)';
    if (sidebarBri > 100) {
      sidebarLift = 'rgba(255, 255, 255, ' + (((sidebarBri - 100) / 50) * (isDark ? 0.24 : 0.45)).toFixed(3) + ')';
    } else if (sidebarBri < 100) {
      sidebarLift = 'rgba(0, 0, 0, ' + (((100 - sidebarBri) / 50) * (isDark ? 0.34 : 0.16)).toFixed(3) + ')';
    }

    var lines = [];
    // MD3E tokens
    lines.push('--md3e-primary-rgb: ' + rgbStr(primary) + ';');
    lines.push('--md3e-primary: rgb(' + rgbStr(primary) + ');');
    lines.push('--md3e-on-primary-rgb: ' + rgbStr(pal.onPrimary) + ';');
    lines.push('--md3e-on-primary: rgb(' + rgbStr(pal.onPrimary) + ');');
    lines.push('--md3e-primary-container-rgb: ' + rgbStr(pal.primaryContainer) + ';');
    lines.push('--md3e-primary-container: rgb(' + rgbStr(pal.primaryContainer) + ');');
    lines.push('--md3e-on-primary-container-rgb: ' + rgbStr(pal.onPrimaryContainer) + ';');
    lines.push('--md3e-on-primary-container: rgb(' + rgbStr(pal.onPrimaryContainer) + ');');
    lines.push('--md3e-secondary-rgb: ' + rgbStr(pal.secondary) + ';');
    lines.push('--md3e-secondary: rgb(' + rgbStr(pal.secondary) + ');');
    lines.push('--md3e-tertiary-rgb: ' + rgbStr(pal.tertiary) + ';');
    lines.push('--md3e-tertiary: rgb(' + rgbStr(pal.tertiary) + ');');
    lines.push('--md3e-surface-lowest-rgb: ' + rgbStr(pal.surfaceLowest) + ';');
    lines.push('--md3e-surface-rgb: ' + rgbStr(pal.surface) + ';');
    lines.push('--md3e-surface-high-rgb: ' + rgbStr(pal.surfaceHigh) + ';');
    lines.push('--md3e-on-surface-rgb: ' + rgbStr(fg) + ';');
    lines.push('--md3e-on-surface: rgb(' + rgbStr(fg) + ');');
    lines.push('--md3e-on-surface-muted-rgb: ' + rgbStr(fgMuted) + ';');

    // Glass & background vars
    var baseBlur = clamp(cfg.glassBlur != null ? Number(cfg.glassBlur) : 10, 0, 28);
    var useFastBlurTier = Boolean(cfg && cfg.perfBoost !== false && cfg.glassQuality === 'balanced');
    var blurSm = useFastBlurTier ? Math.max(0, Math.min(6, Math.round(baseBlur * 0.6))) : (baseBlur + 2);
    var blurMd = useFastBlurTier ? Math.max(0, Math.min(8, Math.round(baseBlur * 0.8))) : (baseBlur + 4);
    var blurLg = useFastBlurTier ? Math.max(0, Math.min(10, baseBlur)) : (baseBlur + 6);
    var blurXl = useFastBlurTier ? Math.max(0, Math.min(12, baseBlur + 2)) : (baseBlur + 8);
    lines.push('--md3e-glass-blur: ' + baseBlur + 'px;');
    lines.push('--md3e-glass-blur-sm: ' + blurSm + 'px;');
    lines.push('--md3e-glass-blur-md: ' + blurMd + 'px;');
    lines.push('--md3e-glass-blur-lg: ' + blurLg + 'px;');
    lines.push('--md3e-glass-blur-xl: ' + blurXl + 'px;');
    lines.push('--md3e-glass-alpha: ' + surfaceAlpha.toFixed(2) + ';');
    lines.push('--md3e-glass-alpha-high: ' + clamp(surfaceAlpha + 0.16, 0.18, 0.96).toFixed(2) + ';');
    lines.push('--md3e-glass-alpha-low: ' + clamp(surfaceAlpha - 0.18, 0.08, 0.72).toFixed(2) + ';');
    lines.push('--md3e-glass-saturate: 1.15;');
    lines.push('--md3e-glass-border-alpha: ' + borderAlpha.toFixed(3) + ';');
    lines.push('--md3e-glass-specular-alpha: ' + specAlpha.toFixed(3) + ';');
    lines.push('--md3e-glass-tint-alpha: ' + tintAlpha.toFixed(3) + ';');
    lines.push('--md3e-sidebar-alpha: ' + sidebarAlpha.toFixed(3) + ';');
    lines.push('--md3e-sidebar-lift: ' + sidebarLift + ';');

    // NCM v3 native token overrides
    var primaryAlphas = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0.05];
    for (var i = 0; i < primaryAlphas.length; i++) {
      lines.push('--colorPrimary' + (i + 1) + ': ' + rgbaStr(primary, primaryAlphas[i]) + ' !important;');
    }
    var fgAlphas = [1, 0.85, 0.72, 0.58, 0.45, 0.34, 0.24, 0.16, 0.10, 0.06, 0.035, 0.045];
    for (var j = 0; j < fgAlphas.length; j++) {
      lines.push('--colorBlack' + (j + 1) + ': ' + rgbaStr(fg, fgAlphas[j]) + ' !important;');
      lines.push('--colorWhite' + (j + 1) + ': ' + rgbaStr(white, fgAlphas[j]) + ' !important;');
    }
    for (var s = 0; s < 7; s++) {
      lines.push('--colorSidebar' + (s + 1) + ': ' + rgbaStr(fg, fgAlphas[s]) + ' !important;');
    }
    lines.push('--colorSidebar8: ' + rgbaStr(pal.surfaceHigh, 0.65) + ' !important;');
    lines.push('--colorSidebar9: ' + rgbaStr(primary, 1) + ' !important;');
    lines.push('--colorSidebar10: ' + rgbaStr(primary, 1) + ' !important;');
    lines.push('--colorSidebar11: ' + rgbaStr(primary, 1) + ' !important;');
    lines.push('--colorSidebar12: ' + rgbaStr(primary, 1) + ' !important;');
    lines.push('--colorSidebar13: ' + rgbaStr(pal.onPrimary, 1) + ' !important;');

    lines.push('--colorSecondary1_1: ' + rgbaStr(primary, 1) + ' !important;');
    lines.push('--colorSecondary1_2: ' + rgbaStr(primary, 1) + ' !important;');
    lines.push('--colorSecondary2_1: ' + rgbaStr(primary, 1) + ' !important;');
    lines.push('--colorSecondary3_1: ' + rgbaStr(pal.tertiary, 1) + ' !important;');
    lines.push('--colorSecondary3_2: ' + rgbaStr(pal.primaryContainer, 0.75) + ' !important;');

    lines.push('--colorBackground: ' + rgbaStr(pal.surface, isDark ? 0.24 : 0.48) + ' !important;');
    lines.push('--colorBackgroundWhite: ' + rgbaStr(pal.surfaceHigh, clamp(surfaceAlpha * 0.46, 0.12, 0.50)) + ' !important;');

    lines.push('--colorFunction1: ' + rgbaStr(fg, 0.56) + ' !important;');
    lines.push('--colorFunction2: ' + rgbaStr(pal.surfaceHigh, clamp(surfaceAlpha * 0.48, 0.14, 0.52)) + ' !important;');
    lines.push('--colorFunction3: ' + rgbaStr(pal.surfaceHigh, clamp(surfaceAlpha * 0.42, 0.12, 0.46)) + ' !important;');
    lines.push('--colorFunction4: ' + rgbaStr(pal.surfaceHigh, clamp(surfaceAlpha + 0.24, 0.56, 0.86)) + ' !important;');
    lines.push('--colorFunction5: ' + rgbaStr(fg, 0.08) + ' !important;');
    lines.push('--colorFunction6: ' + rgbaStr(pal.surfaceHigh, clamp(surfaceAlpha * 0.52, 0.16, 0.54)) + ' !important;');
    lines.push('--colorFunction7: ' + rgbaStr(fg, 0.82) + ' !important;');
    lines.push('--colorFunction8: ' + rgbaStr(fg, 1) + ' !important;');
    lines.push('--colorFunction9: ' + rgbaStr(fg, 0.07) + ' !important;');
    lines.push('--colorFunction10: ' + rgbaStr(fg, 0.12) + ' !important;');
    lines.push('--colorFunction11: ' + rgbaStr(primary, 1) + ' !important;');
    lines.push('--colorFunction15: ' + rgbaStr(pal.surfaceHigh, 0.88) + ' !important;');
    lines.push('--colorFunction16: ' + rgbaStr(pal.surfaceLowest, 0.92) + ' !important;');
    lines.push('--colorFunction17: ' + rgbaStr(pal.surface, clamp(surfaceAlpha, 0.14, 0.85)) + ' !important;');

    lines.push('--colorMask1: rgba(0, 0, 0, 0.65) !important;');
    lines.push('--colorMask2: rgba(0, 0, 0, 0.30) !important;');
    lines.push('--colorMask3: rgba(0, 0, 0, 0.22) !important;');
    lines.push('--colorMask4: rgba(0, 0, 0, 0.10) !important;');
    lines.push('--colorMask5: rgba(0, 0, 0, 0) !important;');
    lines.push('--skin-blur: none !important;');
    lines.push('--minibar-hover--mask-bg: transparent !important;');

    lines.push('--reset-white: ' + rgbStr(pal.surfaceHigh) + ' !important;');
    lines.push('--reset-black: ' + rgbStr(fg) + ' !important;');

    var greyLevels = { 0: 249, 1: 230, 2: 198, 3: 167, 5: 107, 6: 85, 7: 65, 8: 46, 9: 28 };
    var gKeys = Object.keys(greyLevels);
    for (var g = 0; g < gKeys.length; g++) {
      var gk = gKeys[g];
      var t = (249 - greyLevels[gk]) / 221;
      var mixed = isDark ? mixRgb(pal.surfaceHigh, fg, t) : mixRgb(pal.surfaceHigh, fg, t);
      lines.push('--reset-grey-' + gk + ': ' + rgbStr(mixed) + ' !important;');
    }

    // RNP compatibility tokens
    lines.push('--rnp-accent-color: rgb(' + rgbStr(primary) + ');');
    lines.push('--rnp-accent-color-rgb: ' + rgbStr(primary) + ';');
    lines.push('--rnp-accent-color-on-primary: rgb(' + rgbStr(pal.onPrimary) + ');');
    lines.push('--rnp-accent-color-shade-2: rgb(' + rgbStr(fg) + ');');
    lines.push('--rnp-accent-color-shade-1: ' + rgbaStr(fg, 0.78) + ';');

    return ':root, html.md3e-glass-active {\n  ' + lines.join('\n  ') + '\n}';
  }

  function writePaletteNow(palette, cfg) {
    var cssText = buildNcmVarsCss(palette, cfg);
    if (cssText !== lastWrittenPaletteCss) {
      var el = ensureStyleEl();
      if (el.textContent !== cssText) {
        el.textContent = cssText;
      }
      lastWrittenPaletteCss = cssText;
    }
    currentRenderedPalette = palette;
    var wantDark = palette.mode === 'dark';
    var wantLight = palette.mode === 'light';
    if (document.body.classList.contains('md3e-dark') !== wantDark) {
      document.body.classList.toggle('md3e-dark', wantDark);
    }
    if (document.body.classList.contains('md3e-light') !== wantLight) {
      document.body.classList.toggle('md3e-light', wantLight);
    }
  }

  function applyPalette(palette, cfg) {
    writePaletteNow(palette, cfg);
    return palette;
  }

  function getPresetById(id) {
    for (var i = 0; i < PRESETS.length; i++) {
      if (PRESETS[i].id === id) return PRESETS[i];
    }
    return PRESETS[0];
  }

  return {
    PRESETS: PRESETS,
    hexToRgb: hexToRgb,
    rgbToHex: rgbToHex,
    rgbToHsl: rgbToHsl,
    hslToRgb: hslToRgb,
    contrastRatio: contrastRatio,
    generatePalette: generatePalette,
    extractCoverPaletteFromImage: extractCoverPaletteFromImage,
    extractDominantColorFromImage: extractDominantColorFromImage,
    extractDominantColorFromUrl: extractDominantColorFromUrl,
    applyPalette: applyPalette,
    getPresetById: getPresetById
  };
})();

  // === bg-manager.js ===
/* ==========================================================================
   Background Manager — Custom Wallpaper Upload, Dual Persistence, Blur & Scrim
   ========================================================================== */

MD3E.BgManager = (function () {
  var GALLERY_META_KEY = 'md3e-glass-theme.wallpapers.v1';
  var DB_NAME = 'md3e_glass_wallpapers_db';
  var DB_STORE = 'images';
  var FS_DIR = 'md3e-glass-theme/wallpapers';
  var MAX_GALLERY = 6;

  var stageEl = null;
  var bgVarsStyleEl = null;
  var auroraEl = null;
  var auroraLayerA = null;
  var auroraLayerB = null;
  var auroraActiveIdx = 0;
  var lastAuroraKey = '';
  var layerA = null;
  var layerB = null;
  var scrimEl = null;
  var activeLayerIndex = 0; // 0 = A, 1 = B
  var currentUrl = '';
  var activeSourceImg = null;
  var activeSourceUrl = '';
  var bakedObjectUrl = '';
  var bakedSidebarUrl = '';
  var bakeTimer = null;
  var sidebarBakeTimer = null;
  var sidebarResizeTimer = null;
  var lastBakeKey = '';
  var lastSidebarBakeKey = '';
  var playerBgEl = null;
  var playerLayerA = null;
  var playerLayerB = null;
  var playerActiveIdx = 0;
  var playerStableIdx = -1;
  var playerIncomingIdx = -1;
  var playerSwapStartAt = 0;
  var playerQueuedUrl = '';
  var currentPlayerRenderedUrl = '';
  var playerAuroraElRef = null;
  var playerAuroraRestoreTimer = null;
  var orbSwapSeq = 0;
  var orbSwapTimer = null;
  var playerSwapSeq = 0;
  var playerPrevHideTimer = null;
  var playerBakedUrl = '';
  var lastPlayerKey = '';
  var lastVisualFilterKey = '';
  var lastCssVarsKey = '';
  var prevLayerClearTimer = null;
  var mainSwapSeq = 0;
  var pendingRevokeMainUrl = '';
  var wallpaperBakeCanvas = null;
  var sidebarBakeCanvas = null;
  var blurMipCanvas = null;
  var blurPyramidCanvas = null;
  var playerMeshCanvas = null;
  var coverUploadCanvas = null;
  var coverUploadCtx = null;
  var floatSampleCanvas = null;
  var floatBlurBufR = null;
  var floatBlurBufG = null;
  var floatBlurBufB = null;
  var floatBlurTmpR = null;
  var floatBlurTmpG = null;
  var floatBlurTmpB = null;
  var ditherTileUrl = '';
  var ditherTilePromise = null;
  var ditherTileEls = [];
  var MAX_PLAYER_MESH_CACHE = 6;
  var playerMeshCache = typeof Map !== 'undefined' ? new Map() : null;
  var MAX_PLAYER_COVER_IMG_CACHE = 6;
  var playerCoverImgCache = typeof Map !== 'undefined' ? new Map() : null;
  var pendingPlayerBg = null;
  var playerBakeTimer = null;
  var releaseSourceImgTimer = null;
  var parallaxEnabled = false;
  var parallaxBound = false;
  var currentObjectUrls = {};
  var onWallpaperColorCb = null;
  var parallaxRaf = null;
  var targetPx = 0;
  var targetPy = 0;
  var parallaxWinW = typeof window !== 'undefined' ? (window.innerWidth || 1) : 1;
  var parallaxWinH = typeof window !== 'undefined' ? (window.innerHeight || 1) : 1;
  var lastParallaxAt = 0;
  var lastCommittedPx = -999;
  var lastCommittedPy = -999;
  var mainAuroraOrbs = [];
  var playerAuroraOrbs = [];
  var auroraRafId = null;
  var auroraTimerId = null;
  var lastAuroraFrameAt = 0;
  var mainAuroraPhase = 0;
  var playerAuroraPhase = 0;
  var auroraVelocity = 1;
  var lastAuroraMode = '';
  var lastUserScrollPerf = 0;
  var scrollYieldBound = false;
  var windowUnfocusedHibernated = false;
  var unfocusedHibernateTimer = null;
  var resizeCacheBound = false;
  var cachedStageW = 0;
  var cachedStageH = 0;
  var cachedVpBucketW = 0;
  var cachedVpBucketH = 0;
  var orbBaseAlphaLut = null;
  var orbBakeCanvas = null;
  var bakedOrbUrls = ['', '', ''];
  var lastOrbPaletteKey = '';
  var lastPaletteCache = null;
  var lastOrbsGpuScaled = null;
  var lastOrbsRef = null;
  var mainFluidCanvas = null;
  var mainFluidEngine = null;
  var playerFluidCanvas = null;
  var playerFluidEngine = null;
  var lastPlayerFluidCoverUrl = '';
  var isPlaybackActive = null;
  var audioReactiveMode = 'off';
  var audioCtx = null;
  var audioAnalyser = null;
  var audioFreqBuf = null;
  var connectedAudioEls = typeof WeakSet !== 'undefined' ? new WeakSet() : null;
  var audioPulseSmoothed = 0;
  var audioBassAvg = 0.25;
  var vocalImpulse = 0;
  var lastAudioProbePerf = 0;
  var audioProbeMisses = 0;
  var lastAudioPulseStr = '';
  var cachedCoverGlowEl = null;
  var trackTempoBpm = 112;

  function hasBetterNcmFs() {
    return typeof betterncm !== 'undefined' && betterncm && betterncm.fs &&
      typeof betterncm.fs.writeFile === 'function' &&
      typeof betterncm.fs.readFile === 'function';
  }

  function openDb() {
    return new Promise(function (resolve, reject) {
      if (typeof indexedDB === 'undefined') return reject(new Error('No IndexedDB'));
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function (ev) {
        var db = ev.target.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          db.createObjectStore(DB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = function (ev) { resolve(ev.target.result); };
      req.onerror = function (ev) { reject(ev.target.error || new Error('IDB error')); };
    });
  }

  function idbPut(id, blob) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put({ id: id, blob: blob });
        tx.oncomplete = function () { db.close(); resolve(true); };
        tx.onerror = function () { db.close(); reject(tx.error); };
      });
    });
  }

  function idbGet(id) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(DB_STORE, 'readonly');
        var req = tx.objectStore(DB_STORE).get(id);
        req.onsuccess = function () { db.close(); resolve(req.result ? req.result.blob : null); };
        req.onerror = function () { db.close(); reject(req.error); };
      });
    });
  }

  function idbDelete(id) {
    return openDb().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).delete(id);
        tx.oncomplete = function () { db.close(); resolve(true); };
        tx.onerror = function () { db.close(); resolve(false); };
      });
    }).catch(function () { return false; });
  }

  function loadGalleryMeta() {
    try {
      var raw = localStorage.getItem(GALLERY_META_KEY);
      if (raw) {
        var list = JSON.parse(raw);
        if (Array.isArray(list)) return list;
      }
    } catch (e) {}
    return [];
  }

  function saveGalleryMeta(list) {
    try {
      localStorage.setItem(GALLERY_META_KEY, JSON.stringify(list));
    } catch (e) {}
  }

  async function ensureFsDirs() {
    if (!hasBetterNcmFs()) return;
    try {
      if (!(await betterncm.fs.exists('md3e-glass-theme'))) {
        await betterncm.fs.mkdir('md3e-glass-theme');
      }
      if (!(await betterncm.fs.exists(FS_DIR))) {
        await betterncm.fs.mkdir(FS_DIR);
      }
    } catch (e) {}
  }

  async function resolveWallpaperBlobUrl(item) {
    if (!item) return null;
    if (currentObjectUrls[item.id]) return currentObjectUrls[item.id];

    var blob = null;
    if (hasBetterNcmFs() && item.fileName) {
      try {
        var path = FS_DIR + '/' + item.fileName;
        if (await betterncm.fs.exists(path)) {
          blob = await betterncm.fs.readFile(path);
        }
      } catch (e) {}
    }

    if (!blob || !(blob instanceof Blob) || blob.size === 0) {
      try {
        blob = await idbGet(item.id);
      } catch (e) {}
    }

    if (blob && blob instanceof Blob && blob.size > 0) {
      var url = URL.createObjectURL(blob);
      currentObjectUrls[item.id] = url;
      return url;
    }
    return null;
  }

  async function saveWallpaperFile(file) {
    if (!file) throw new Error((MD3E.I18n && typeof MD3E.I18n.t === 'function') ? MD3E.I18n.t('bg.noFileSelected') : '未選取圖片檔案');
    var extMatch = String(file.name || 'wallpaper.png').match(/\.(png|jpe?g|webp|gif|bmp|avif)$/i);
    var ext = extMatch ? extMatch[0].toLowerCase() : '.png';
    var id = 'wp_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
    var fileName = id + ext;

    // Dual persist: BetterNCM fs + IndexedDB
    if (hasBetterNcmFs()) {
      try {
        await ensureFsDirs();
        await betterncm.fs.writeFile(FS_DIR + '/' + fileName, file);
      } catch (e) {
        console.warn('[MD3E] betterncm.fs writeFile fallback to IDB:', e);
      }
    }
    try {
      await idbPut(id, file);
    } catch (e) {
      console.warn('[MD3E] IDB save warning:', e);
    }

    var url = URL.createObjectURL(file);
    currentObjectUrls[id] = url;

    var dominantRgb = await MD3E.ColorEngine.extractDominantColorFromUrl(url);

    var gallery = loadGalleryMeta();
    gallery.unshift({
      id: id,
      name: (file.name || ((MD3E.I18n && typeof MD3E.I18n.t === 'function') ? MD3E.I18n.t('bg.defaultCustomName') : '自訂背景')).slice(0, 36),
      fileName: fileName,
      createdAt: Date.now(),
      dominantRgb: dominantRgb
    });

    // Trim oldest items beyond MAX_GALLERY
    while (gallery.length > MAX_GALLERY) {
      var removed = gallery.pop();
      await deleteStoredBlob(removed);
    }
    saveGalleryMeta(gallery);

    return { item: gallery[0], url: url, gallery: gallery };
  }

  async function deleteStoredBlob(item) {
    if (!item) return;
    if (currentObjectUrls[item.id]) {
      try { URL.revokeObjectURL(currentObjectUrls[item.id]); } catch (e) {}
      delete currentObjectUrls[item.id];
    }
    if (hasBetterNcmFs() && item.fileName) {
      try {
        var path = FS_DIR + '/' + item.fileName;
        if (await betterncm.fs.exists(path)) {
          await betterncm.fs.remove(path);
        }
      } catch (e) {}
    }
    await idbDelete(item.id);
  }

  async function removeWallpaper(id) {
    var gallery = loadGalleryMeta();
    var target = null;
    var next = [];
    for (var i = 0; i < gallery.length; i++) {
      if (gallery[i].id === id) target = gallery[i];
      else next.push(gallery[i]);
    }
    if (target) await deleteStoredBlob(target);
    saveGalleryMeta(next);
    return next;
  }

  function nowPerf() {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  function updateCachedStageSize() {
    var vpW = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 1320;
    var vpH = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : 820;
    cachedStageW = Math.max(320, Math.round(vpW * 1.12));
    cachedStageH = Math.max(240, Math.round(vpH * 1.12));
    cachedVpBucketW = Math.round(vpW / 32);
    cachedVpBucketH = Math.round(vpH / 32);
  }

  function bindGlobalPerfListeners() {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    if (!scrollYieldBound) {
      scrollYieldBound = true;
      var scrollEndTimer = null;
      var markScroll = function (ev) {
        if (ev && ev.target && typeof ev.target.closest === 'function' &&
            ev.target.closest('[class*="VinylPageContainer_"], #page_pc_songplay, #vinyl-page-container, #mod_pc_lyric_record, .lyric')) {
          return;
        }
        if (ev && ev.type === 'scroll' && typeof document !== 'undefined' && document.body && document.body.classList &&
            (document.body.classList.contains('md3e-vinyl-open') || document.body.classList.contains('vinyl-mode'))) {
          return;
        }
        lastUserScrollPerf = nowPerf();
        if (typeof document !== 'undefined' && document.body && document.body.classList) {
          if (!document.body.classList.contains('md3e-scrolling')) {
            document.body.classList.add('md3e-scrolling');
          }
          if (scrollEndTimer !== null) clearTimeout(scrollEndTimer);
          scrollEndTimer = setTimeout(function () {
            scrollEndTimer = null;
            if (typeof document !== 'undefined' && document.body && document.body.classList) {
              document.body.classList.remove('md3e-scrolling');
            }
          }, 180);
          if (scrollEndTimer && typeof scrollEndTimer.unref === 'function') {
            scrollEndTimer.unref();
          }
        }
      };
      window.addEventListener('wheel', markScroll, { passive: true });
      window.addEventListener('scroll', markScroll, { passive: true, capture: true });
    }
    if (!resizeCacheBound) {
      resizeCacheBound = true;
      updateCachedStageSize();
      window.addEventListener('resize', function () {
        var prevBW = cachedVpBucketW;
        var prevBH = cachedVpBucketH;
        updateCachedStageSize();
        if ((prevBW !== cachedVpBucketW || prevBH !== cachedVpBucketH) && activeSourceImg && currentUrl) {
          if (sidebarResizeTimer !== null) clearTimeout(sidebarResizeTimer);
          sidebarResizeTimer = setTimeout(function () {
            sidebarResizeTimer = null;
            var curCfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
            scheduleSidebarBake(curCfg);
          }, 240);
        }
      }, { passive: true });
    }
  }

  function cbrtVal(x) {
    return typeof Math.cbrt === 'function' ? Math.cbrt(x) : (x < 0 ? -Math.pow(-x, 1 / 3) : Math.pow(x, 1 / 3));
  }

  function srgbToLinearChan(v) {
    var c = Math.min(1, Math.max(0, (Number(v) || 0) / 255));
    return c <= 0.04045 ? (c / 12.92) : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  function srgbToOklab(rgb, out, offset) {
    var r = rgb ? srgbToLinearChan(rgb[0]) : 0;
    var g = rgb ? srgbToLinearChan(rgb[1]) : 0;
    var b = rgb ? srgbToLinearChan(rgb[2]) : 0;
    var l = cbrtVal(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    var m = cbrtVal(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    var s = cbrtVal(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    var L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
    var A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
    var B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
    if (out) {
      var idx = offset || 0;
      out[idx] = L;
      out[idx + 1] = A;
      out[idx + 2] = B;
      return out;
    }
    return [L, A, B];
  }

  function createDualKawaseEngine(canvas, opts) {
    if (!canvas || typeof canvas.getContext !== 'function') {
      return null;
    }
    var OUT_W = 640;
    var OUT_H = 360;
    var FBO_SIZES = [128, 64, 32];
    canvas.width = OUT_W;
    canvas.height = OUT_H;

    var gl = null;
    try {
      gl = canvas.getContext('webgl2', {
        alpha: false,
        depth: false,
        stencil: false,
        antialias: false,
        premultipliedAlpha: false,
        preserveDrawingBuffer: false,
        powerPreference: 'low-power'
      });
    } catch (e) {
      gl = null;
    }
    if (!gl) return null;

    var VS_TRI =
      '#version 300 es\n' +
      'out vec2 vUv;\n' +
      'void main() {\n' +
      '  vec2 pos = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);\n' +
      '  vUv = pos;\n' +
      '  gl_Position = vec4(pos * 2.0 - 1.0, 0.0, 1.0);\n' +
      '}\n';

    var FS_AURORA =
      '#version 300 es\n' +
      'precision mediump float;\n' +
      'in vec2 vUv;\n' +
      'out vec4 fragColor;\n' +
      'uniform float uTime;\n' +
      'uniform float uWarpAmp;\n' +
      'uniform float uAudioPulse;\n' +
      'uniform vec3 uColor0;\n' +
      'uniform vec3 uColor1;\n' +
      'uniform vec3 uColor2;\n' +
      'uniform vec3 uColor3;\n' +
      'uniform vec3 uBandAlpha;\n' +
      'vec3 oklabToSrgb(vec3 c) {\n' +
      '  float l_ = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;\n' +
      '  float m_ = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;\n' +
      '  float s_ = c.x - 0.0894841775 * c.y - 1.2914855480 * c.z;\n' +
      '  float l = l_ * l_ * l_;\n' +
      '  float m = m_ * m_ * m_;\n' +
      '  float s = s_ * s_ * s_;\n' +
      '  vec3 lin = vec3(\n' +
      '    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,\n' +
      '    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,\n' +
      '    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s\n' +
      '  );\n' +
      '  return pow(clamp(lin, 0.0, 1.0), vec3(1.0 / 2.2));\n' +
      '}\n' +
      'void main() {\n' +
      '  vec2 uv = vUv;\n' +
      '  float t = uTime * 0.25;\n' +
      '  uv.x += (0.09 * sin(uv.y * 3.0 + t * 1.05) + 0.04 * cos(uv.y * 4.8 - t * 0.7)) * uWarpAmp;\n' +
      '  uv.y += (0.08 * cos(uv.x * 2.6 - t * 0.9)) * uWarpAmp;\n' +
      '  vec2 p1 = vec2(0.22 + 0.14 * sin(t * 0.75), 0.78 + 0.12 * cos(t * 0.58));\n' +
      '  vec2 p2 = vec2(0.82 + 0.13 * cos(t * 0.68), 0.72 + 0.14 * sin(t * 0.52));\n' +
      '  vec2 p3 = vec2(0.50 + 0.18 * sin(t * 0.55 + 2.1), 0.20 + 0.14 * cos(t * 0.72));\n' +
      '  vec2 d1 = (uv - p1) * vec2(1.0, 1.8);\n' +
      '  vec2 d2 = (uv - p2) * vec2(1.5, 1.0);\n' +
      '  vec2 d3 = (uv - p3) * vec2(1.2, 1.6);\n' +
      '  float w1 = exp(-dot(d1, d1) * 4.8) * uBandAlpha.x;\n' +
      '  float w2 = exp(-dot(d2, d2) * 4.4) * uBandAlpha.y;\n' +
      '  float w3 = exp(-dot(d3, d3) * 4.6) * uBandAlpha.z;\n' +
      '  float wSum = (w1 + w2 + w3) * (1.0 + uAudioPulse * 0.24);\n' +
      '  float cov = clamp(wSum, 0.0, 0.96);\n' +
      '  vec3 accentLab = (uColor1 * w1 + uColor2 * w2 + uColor3 * w3) / max(wSum, 0.0001);\n' +
      '  vec3 lab = mix(uColor0, accentLab, smoothstep(0.0, 0.94, cov));\n' +
      '  fragColor = vec4(oklabToSrgb(lab), 1.0);\n' +
      '}\n';

    var FS_COVER_MESH =
      '#version 300 es\n' +
      'precision mediump float;\n' +
      'in vec2 vUv;\n' +
      'out vec4 fragColor;\n' +
      'uniform sampler2D uTexPrev;\n' +
      'uniform sampler2D uTexCurr;\n' +
      'uniform float uMix;\n' +
      'uniform float uTime;\n' +
      'uniform float uWarpAmp;\n' +
      'uniform float uAudioPulse;\n' +
      'vec3 samplePreBlur(sampler2D tex, vec2 uv) {\n' +
      '  vec3 sum = texture(tex, clamp(uv, 0.01, 0.99)).rgb * 4.0;\n' +
      '  sum += texture(tex, clamp(uv + vec2(-0.055, -0.055), 0.01, 0.99)).rgb * 2.0;\n' +
      '  sum += texture(tex, clamp(uv + vec2(0.055, -0.055), 0.01, 0.99)).rgb * 2.0;\n' +
      '  sum += texture(tex, clamp(uv + vec2(-0.055, 0.055), 0.01, 0.99)).rgb * 2.0;\n' +
      '  sum += texture(tex, clamp(uv + vec2(0.055, 0.055), 0.01, 0.99)).rgb * 2.0;\n' +
      '  sum += texture(tex, clamp(uv + vec2(-0.095, 0.0), 0.01, 0.99)).rgb;\n' +
      '  sum += texture(tex, clamp(uv + vec2(0.095, 0.0), 0.01, 0.99)).rgb;\n' +
      '  sum += texture(tex, clamp(uv + vec2(0.0, -0.095), 0.01, 0.99)).rgb;\n' +
      '  sum += texture(tex, clamp(uv + vec2(0.0, 0.095), 0.01, 0.99)).rgb;\n' +
      '  return sum / 16.0;\n' +
      '}\n' +
      'void main() {\n' +
      '  float amp = uWarpAmp * (1.0 + uAudioPulse * 0.65);\n' +
      '  float mx = sin(uTime * 0.45) * 0.028 * amp;\n' +
      '  float my = cos(uTime * 0.36) * 0.025 * amp;\n' +
      '  float sc = 0.84 - sin(uTime * 0.30) * 0.03 * uWarpAmp - uAudioPulse * 0.042;\n' +
      '  vec2 uv = (vUv - 0.5) * vec2(sc, sc * 0.82) + 0.5 + vec2(mx, my);\n' +
      '  vec2 flipped = vec2(uv.x, 1.0 - uv.y);\n' +
      '  vec3 currCol = samplePreBlur(uTexCurr, flipped);\n' +
      '  if (uMix >= 0.999) {\n' +
      '    fragColor = vec4(currCol, 1.0);\n' +
      '    return;\n' +
      '  }\n' +
      '  vec3 prevCol = samplePreBlur(uTexPrev, flipped);\n' +
      '  fragColor = vec4(mix(prevCol, currCol, smoothstep(0.0, 1.0, uMix)), 1.0);\n' +
      '}\n';

    var FS_DOWN =
      '#version 300 es\n' +
      'precision mediump float;\n' +
      'in vec2 vUv;\n' +
      'out vec4 fragColor;\n' +
      'uniform sampler2D uTex;\n' +
      'uniform vec2 uHalfPixel;\n' +
      'uniform float uOffset;\n' +
      'void main() {\n' +
      '  vec4 sum = texture(uTex, vUv) * 4.0;\n' +
      '  sum += texture(uTex, vUv - uHalfPixel.xy * uOffset);\n' +
      '  sum += texture(uTex, vUv + uHalfPixel.xy * uOffset);\n' +
      '  sum += texture(uTex, vUv + vec2(uHalfPixel.x, -uHalfPixel.y) * uOffset);\n' +
      '  sum += texture(uTex, vUv - vec2(uHalfPixel.x, -uHalfPixel.y) * uOffset);\n' +
      '  fragColor = sum / 8.0;\n' +
      '}\n';

    var FS_UP =
      '#version 300 es\n' +
      'precision mediump float;\n' +
      'in vec2 vUv;\n' +
      'out vec4 fragColor;\n' +
      'uniform sampler2D uTex;\n' +
      'uniform vec2 uHalfPixel;\n' +
      'uniform float uOffset;\n' +
      'void main() {\n' +
      '  vec4 sum = texture(uTex, vUv + vec2(-uHalfPixel.x * 2.0, 0.0) * uOffset);\n' +
      '  sum += texture(uTex, vUv + vec2(-uHalfPixel.x, uHalfPixel.y) * uOffset) * 2.0;\n' +
      '  sum += texture(uTex, vUv + vec2(0.0, uHalfPixel.y * 2.0) * uOffset);\n' +
      '  sum += texture(uTex, vUv + vec2(uHalfPixel.x, uHalfPixel.y) * uOffset) * 2.0;\n' +
      '  sum += texture(uTex, vUv + vec2(uHalfPixel.x * 2.0, 0.0) * uOffset);\n' +
      '  sum += texture(uTex, vUv + vec2(uHalfPixel.x, -uHalfPixel.y) * uOffset) * 2.0;\n' +
      '  sum += texture(uTex, vUv + vec2(0.0, -uHalfPixel.y * 2.0) * uOffset);\n' +
      '  sum += texture(uTex, vUv + vec2(-uHalfPixel.x, -uHalfPixel.y) * uOffset) * 2.0;\n' +
      '  fragColor = sum / 12.0;\n' +
      '}\n';

    var FS_FINAL =
      '#version 300 es\n' +
      'precision mediump float;\n' +
      'in vec2 vUv;\n' +
      'out vec4 fragColor;\n' +
      'uniform sampler2D uTex;\n' +
      'uniform float uBrightness;\n' +
      'uniform float uContrast;\n' +
      'uniform float uContrastPivot;\n' +
      'uniform float uSaturate;\n' +
      'uniform float uScrimInner;\n' +
      'uniform float uScrimOuter;\n' +
      'float ign(vec2 p) {\n' +
      '  vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);\n' +
      '  return fract(magic.z * fract(dot(p, magic.xy)));\n' +
      '}\n' +
      'void main() {\n' +
      '  vec3 col = texture(uTex, vUv).rgb;\n' +
      '  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));\n' +
      '  col = mix(vec3(luma), col, uSaturate);\n' +
      '  col = (col - vec3(uContrastPivot)) * uContrast + vec3(uContrastPivot);\n' +
      '  col = clamp(col * uBrightness, 0.0, 1.0);\n' +
      '  if (uScrimOuter > 0.001) {\n' +
      '    vec2 d = (vUv - vec2(0.32, 0.55)) / vec2(0.68, 0.55);\n' +
      '    float vigT = clamp(length(d), 0.0, 1.0);\n' +
      '    vigT = vigT * vigT * (3.0 - 2.0 * vigT);\n' +
      '    col *= 1.0 - mix(uScrimInner, uScrimOuter, vigT);\n' +
      '  }\n' +
      '  float dither = (ign(gl_FragCoord.xy) - 0.5) * (1.5 / 255.0);\n' +
      '  fragColor = vec4(clamp(col + dither, 0.0, 1.0), 1.0);\n' +
      '}\n';

    var currLab = new Float32Array(12);
    var targetLab = new Float32Array(12);
    srgbToOklab([10, 12, 22], currLab, 0);
    srgbToOklab([124, 92, 240], currLab, 3);
    srgbToOklab([224, 108, 198], currLab, 6);
    srgbToOklab([78, 168, 240], currLab, 9);
    for (var ci = 0; ci < 12; ci++) targetLab[ci] = currLab[ci];

    var state = {
      contextLost: false,
      ready: false,
      seeded: false,
      coverLoaded: false,
      coverCrossfading: false,
      coverMix: 1.0,
      morphing: false,
      dirty: true,
      paletteKey: ''
    };

    var glRes = null;

    function compileShader(type, src) {
      var sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    }

    function linkProgram(vsSrc, fsSrc) {
      var vs = compileShader(gl.VERTEX_SHADER, vsSrc);
      var fs = compileShader(gl.FRAGMENT_SHADER, fsSrc);
      if (!vs || !fs) {
        if (vs) gl.deleteShader(vs);
        if (fs) gl.deleteShader(fs);
        return null;
      }
      var prog = gl.createProgram();
      if (!prog) {
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        return null;
      }
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        gl.deleteProgram(prog);
        return null;
      }
      return prog;
    }

    function initResources() {
      var progAurora = linkProgram(VS_TRI, FS_AURORA);
      var progCoverMesh = linkProgram(VS_TRI, FS_COVER_MESH);
      var progDown = linkProgram(VS_TRI, FS_DOWN);
      var progUp = linkProgram(VS_TRI, FS_UP);
      var progFinal = linkProgram(VS_TRI, FS_FINAL);
      if (!progAurora || !progCoverMesh || !progDown || !progUp || !progFinal) return false;

      var vao = typeof gl.createVertexArray === 'function' ? gl.createVertexArray() : null;
      if (vao && typeof gl.bindVertexArray === 'function') {
        gl.bindVertexArray(vao);
      }

      var internalFmt = gl.RGBA8 != null ? gl.RGBA8 : gl.RGBA;
      function createCoverTex() {
        var tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        var seedPx = typeof Uint8Array !== 'undefined' ? new Uint8Array([12, 14, 22, 255]) : null;
        gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, seedPx);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return tex;
      }
      var coverTexPrev = createCoverTex();
      var coverTexCurr = createCoverTex();
      gl.bindTexture(gl.TEXTURE_2D, null);

      var fbos = [];
      for (var i = 0; i < FBO_SIZES.length; i++) {
        var fSize = FBO_SIZES[i];
        var tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, fSize, fSize, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

        var fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        if (typeof gl.checkFramebufferStatus === 'function' &&
            gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          return false;
        }
        fbos.push({ fbo: fbo, tex: tex, size: fSize });
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      glRes = {
        vao: vao,
        fbos: fbos,
        coverTexPrev: coverTexPrev,
        coverTexCurr: coverTexCurr,
        downOffset: 1.25,
        upOffset: 1.25,
        aurora: {
          prog: progAurora,
          uTime: gl.getUniformLocation(progAurora, 'uTime'),
          uWarpAmp: gl.getUniformLocation(progAurora, 'uWarpAmp'),
          uAudioPulse: gl.getUniformLocation(progAurora, 'uAudioPulse'),
          uColor0: gl.getUniformLocation(progAurora, 'uColor0'),
          uColor1: gl.getUniformLocation(progAurora, 'uColor1'),
          uColor2: gl.getUniformLocation(progAurora, 'uColor2'),
          uColor3: gl.getUniformLocation(progAurora, 'uColor3'),
          uBandAlpha: gl.getUniformLocation(progAurora, 'uBandAlpha')
        },
        coverMesh: {
          prog: progCoverMesh,
          uTexPrev: gl.getUniformLocation(progCoverMesh, 'uTexPrev'),
          uTexCurr: gl.getUniformLocation(progCoverMesh, 'uTexCurr'),
          uMix: gl.getUniformLocation(progCoverMesh, 'uMix'),
          uTime: gl.getUniformLocation(progCoverMesh, 'uTime'),
          uWarpAmp: gl.getUniformLocation(progCoverMesh, 'uWarpAmp'),
          uAudioPulse: gl.getUniformLocation(progCoverMesh, 'uAudioPulse')
        },
        down: {
          prog: progDown,
          uTex: gl.getUniformLocation(progDown, 'uTex'),
          uHalfPixel: gl.getUniformLocation(progDown, 'uHalfPixel'),
          uOffset: gl.getUniformLocation(progDown, 'uOffset')
        },
        up: {
          prog: progUp,
          uTex: gl.getUniformLocation(progUp, 'uTex'),
          uHalfPixel: gl.getUniformLocation(progUp, 'uHalfPixel'),
          uOffset: gl.getUniformLocation(progUp, 'uOffset')
        },
        finalPass: {
          prog: progFinal,
          uTex: gl.getUniformLocation(progFinal, 'uTex'),
          uBrightness: gl.getUniformLocation(progFinal, 'uBrightness'),
          uContrast: gl.getUniformLocation(progFinal, 'uContrast'),
          uContrastPivot: gl.getUniformLocation(progFinal, 'uContrastPivot'),
          uSaturate: gl.getUniformLocation(progFinal, 'uSaturate'),
          uScrimInner: gl.getUniformLocation(progFinal, 'uScrimInner'),
          uScrimOuter: gl.getUniformLocation(progFinal, 'uScrimOuter')
        }
      };

      // Hoist constant texture unit & Dual Kawase offset uniforms once at init
      gl.useProgram(glRes.coverMesh.prog);
      gl.uniform1i(glRes.coverMesh.uTexPrev, 0);
      gl.uniform1i(glRes.coverMesh.uTexCurr, 1);

      gl.useProgram(glRes.down.prog);
      gl.uniform1i(glRes.down.uTex, 0);
      gl.uniform1f(glRes.down.uOffset, 1.25);

      gl.useProgram(glRes.up.prog);
      gl.uniform1i(glRes.up.uTex, 0);
      gl.uniform1f(glRes.up.uOffset, 1.25);

      gl.useProgram(glRes.finalPass.prog);
      gl.uniform1i(glRes.finalPass.uTex, 0);

      state.ready = true;
      state.dirty = true;
      return true;
    }

    if (!initResources()) return null;

    function onContextLost(ev) {
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      state.contextLost = true;
      state.ready = false;
      if (opts && typeof opts.onLost === 'function') opts.onLost();
    }
    function onContextRestored() {
      state.contextLost = false;
      if (initResources()) {
        if (opts && typeof opts.onRestored === 'function') opts.onRestored();
      }
    }
    if (typeof canvas.addEventListener === 'function') {
      canvas.addEventListener('webglcontextlost', onContextLost, false);
      canvas.addEventListener('webglcontextrestored', onContextRestored, false);
    }

    function setPalette(palette, instant) {
      if (!palette) return false;
      var base = (palette.auroraBase && palette.auroraBase.length >= 3)
        ? palette.auroraBase
        : ((palette.surfaceLowest && palette.surfaceLowest.length >= 3)
          ? palette.surfaceLowest
          : (palette.mode === 'light' ? [245, 247, 255] : [12, 14, 22]));
      var cList = Array.isArray(palette.auroraColors) && palette.auroraColors.length >= 3 ? palette.auroraColors : null;
      var primary = cList ? cList[0] : ((palette.primary && palette.primary.length >= 3) ? palette.primary : [124, 92, 240]);
      var tertiary = cList ? cList[1] : ((palette.tertiary && palette.tertiary.length >= 3) ? palette.tertiary : primary);
      var secondary = cList ? cList[2] : ((palette.secondary && palette.secondary.length >= 3) ? palette.secondary : primary);

      var nextKey = base.join(',') + '|' + primary.join(',') + '|' + tertiary.join(',') + '|' + secondary.join(',');
      if (state.seeded && nextKey === state.paletteKey && !instant) {
        return true;
      }
      state.paletteKey = nextKey;

      srgbToOklab(base, targetLab, 0);
      srgbToOklab(primary, targetLab, 3);
      srgbToOklab(tertiary, targetLab, 6);
      srgbToOklab(secondary, targetLab, 9);

      if (!state.seeded || instant) {
        for (var i = 0; i < 12; i++) currLab[i] = targetLab[i];
        state.seeded = true;
        state.morphing = false;
      } else {
        var maxDiff = 0;
        for (var k = 0; k < 12; k++) {
          var d = Math.abs(targetLab[k] - currLab[k]);
          if (d > maxDiff) maxDiff = d;
        }
        state.morphing = maxDiff >= 0.0005;
      }
      state.dirty = true;
      return true;
    }

    function setCoverImage(img, instant) {
      if (!state.ready || state.contextLost || !glRes || !img) return false;
      if (img.complete === false) return false;
      var w = img.naturalWidth || img.videoWidth || img.width || 0;
      var h = img.naturalHeight || img.videoHeight || img.height || 0;
      if (!(w > 0 && h > 0)) return false;

      var uploadSrc = img;
      try {
        if ((w > 128 || h > 128) && typeof document !== 'undefined' && typeof document.createElement === 'function') {
          try {
            if (!coverUploadCanvas) {
              coverUploadCanvas = document.createElement('canvas');
              coverUploadCanvas.width = 128;
              coverUploadCanvas.height = 128;
              coverUploadCtx = coverUploadCanvas.getContext ? coverUploadCanvas.getContext('2d') : null;
            }
            if (coverUploadCtx && typeof coverUploadCtx.drawImage === 'function') {
              coverUploadCtx.clearRect(0, 0, 128, 128);
              coverUploadCtx.drawImage(img, 0, 0, 128, 128);
              uploadSrc = coverUploadCanvas;
            }
          } catch (downErr) {
            uploadSrc = img;
          }
        }
        gl.activeTexture(gl.TEXTURE0);
        if (!state.coverLoaded || instant) {
          gl.bindTexture(gl.TEXTURE_2D, glRes.coverTexPrev);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, uploadSrc);
          gl.bindTexture(gl.TEXTURE_2D, glRes.coverTexCurr);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, uploadSrc);
          state.coverMix = 1.0;
          state.coverCrossfading = false;
          state.coverLoaded = true;
        } else {
          var tmp = glRes.coverTexPrev;
          glRes.coverTexPrev = glRes.coverTexCurr;
          glRes.coverTexCurr = tmp;
          gl.bindTexture(gl.TEXTURE_2D, glRes.coverTexCurr);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, uploadSrc);
          state.coverMix = 0.0;
          state.coverCrossfading = true;
        }
        gl.bindTexture(gl.TEXTURE_2D, null);
        state.dirty = true;
        return true;
      } catch (e) {
        if (uploadSrc === coverUploadCanvas) {
          coverUploadCanvas = null;
          coverUploadCtx = null;
        }
        try { gl.bindTexture(gl.TEXTURE_2D, null); } catch (ignore) {}
        return false;
      }
    }

    function render(timeSec, dtSec, params) {
      if (!state.ready || state.contextLost || !glRes) return false;
      var stepSec = Math.min(0.12, Math.max(0.016, Number(dtSec) || 0.033));
      if (state.morphing) {
        var k = Math.min(1, 1 - Math.exp(-stepSec * 4.5));
        var maxDiff = 0;
        for (var i = 0; i < 12; i++) {
          var diff = targetLab[i] - currLab[i];
          currLab[i] += diff * k;
          var rem = Math.abs(targetLab[i] - currLab[i]);
          if (rem > maxDiff) maxDiff = rem;
        }
        if (maxDiff < 0.0005) {
          for (var j = 0; j < 12; j++) currLab[j] = targetLab[j];
          state.morphing = false;
        }
      }
      if (state.coverCrossfading) {
        state.coverMix = Math.min(1.0, state.coverMix + stepSec / 0.80);
        if (state.coverMix >= 0.999) {
          state.coverMix = 1.0;
          state.coverCrossfading = false;
        }
      }

      var fbos = glRes.fbos;
      var p = params || {};
      var bandA = p.bandAlpha || [0.76, 0.68, 0.60];
      var isCoverMode = Boolean(p.mode === 'cover-mesh' && state.coverLoaded);

      // Pass 0: 128x128 Cover-Mesh OR Oklab MD3E Aurora generation
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbos[0].fbo);
      gl.viewport(0, 0, fbos[0].size, fbos[0].size);
      if (isCoverMode) {
        gl.useProgram(glRes.coverMesh.prog);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, glRes.coverTexPrev);
        gl.activeTexture(gl.TEXTURE0 + 1);
        gl.bindTexture(gl.TEXTURE_2D, glRes.coverTexCurr);
        gl.uniform1f(glRes.coverMesh.uMix, state.coverMix);
        gl.uniform1f(glRes.coverMesh.uTime, Number(timeSec) || 0);
        gl.uniform1f(glRes.coverMesh.uWarpAmp, p.warpAmp != null ? p.warpAmp : 1.0);
        gl.uniform1f(glRes.coverMesh.uAudioPulse, p.audioPulse != null ? p.audioPulse : 0.0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      } else {
        gl.useProgram(glRes.aurora.prog);
        gl.uniform1f(glRes.aurora.uTime, Number(timeSec) || 0);
        gl.uniform1f(glRes.aurora.uWarpAmp, p.warpAmp != null ? p.warpAmp : 1.0);
        gl.uniform1f(glRes.aurora.uAudioPulse, p.audioPulse != null ? p.audioPulse : 0.0);
        gl.uniform3f(glRes.aurora.uColor0, currLab[0], currLab[1], currLab[2]);
        gl.uniform3f(glRes.aurora.uColor1, currLab[3], currLab[4], currLab[5]);
        gl.uniform3f(glRes.aurora.uColor2, currLab[6], currLab[7], currLab[8]);
        gl.uniform3f(glRes.aurora.uColor3, currLab[9], currLab[10], currLab[11]);
        gl.uniform3f(glRes.aurora.uBandAlpha, bandA[0], bandA[1], bandA[2]);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      var blurOffset = p.blurOffset != null ? p.blurOffset : (isCoverMode ? 1.85 : 0.62);

      // Pass 1..2: Dual Kawase Downsample 128 -> 64 -> 32
      gl.useProgram(glRes.down.prog);
      if (blurOffset !== glRes.downOffset) {
        glRes.downOffset = blurOffset;
        gl.uniform1f(glRes.down.uOffset, blurOffset);
      }
      gl.activeTexture(gl.TEXTURE0);
      for (var d = 0; d < 2; d++) {
        var srcD = fbos[d];
        var dstD = fbos[d + 1];
        gl.bindFramebuffer(gl.FRAMEBUFFER, dstD.fbo);
        gl.viewport(0, 0, dstD.size, dstD.size);
        gl.bindTexture(gl.TEXTURE_2D, srcD.tex);
        gl.uniform2f(glRes.down.uHalfPixel, 0.5 / dstD.size, 0.5 / dstD.size);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      // Pass 3..4: Dual Kawase Upsample 32 -> 64 -> 128
      gl.useProgram(glRes.up.prog);
      if (blurOffset !== glRes.upOffset) {
        glRes.upOffset = blurOffset;
        gl.uniform1f(glRes.up.uOffset, blurOffset);
      }
      for (var u = 2; u >= 1; u--) {
        var srcU = fbos[u];
        var dstU = fbos[u - 1];
        gl.bindFramebuffer(gl.FRAMEBUFFER, dstU.fbo);
        gl.viewport(0, 0, dstU.size, dstU.size);
        gl.bindTexture(gl.TEXTURE_2D, srcU.tex);
        gl.uniform2f(glRes.up.uHalfPixel, 0.5 / dstU.size, 0.5 / dstU.size);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      // Final Pass: 128x128 -> Screen (640x360) with Saturation, Contrast, Vignette Scrim + IGN Dithering
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, OUT_W, OUT_H);
      gl.useProgram(glRes.finalPass.prog);
      gl.bindTexture(gl.TEXTURE_2D, fbos[0].tex);
      gl.uniform1f(glRes.finalPass.uBrightness, p.brightness != null ? p.brightness : 1.0);
      gl.uniform1f(glRes.finalPass.uContrast, p.contrast != null ? p.contrast : 1.0);
      gl.uniform1f(glRes.finalPass.uContrastPivot, p.contrastPivot != null ? p.contrastPivot : 0.30);
      gl.uniform1f(glRes.finalPass.uSaturate, p.saturate != null ? p.saturate : 1.0);
      var fallbackScrim = p.scrimAlpha != null ? p.scrimAlpha : 0.0;
      gl.uniform1f(glRes.finalPass.uScrimInner, p.scrimInner != null ? p.scrimInner : fallbackScrim);
      gl.uniform1f(glRes.finalPass.uScrimOuter, p.scrimOuter != null ? p.scrimOuter : fallbackScrim);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      state.dirty = false;
      return state.morphing || state.coverCrossfading;
    }

    function destroy() {
      if (typeof canvas.removeEventListener === 'function') {
        canvas.removeEventListener('webglcontextlost', onContextLost, false);
        canvas.removeEventListener('webglcontextrestored', onContextRestored, false);
      }
      if (gl && glRes) {
        try {
          for (var i = 0; i < glRes.fbos.length; i++) {
            if (typeof gl.deleteFramebuffer === 'function') gl.deleteFramebuffer(glRes.fbos[i].fbo);
            if (typeof gl.deleteTexture === 'function') gl.deleteTexture(glRes.fbos[i].tex);
          }
          if (typeof gl.deleteTexture === 'function') {
            gl.deleteTexture(glRes.coverTexPrev);
            gl.deleteTexture(glRes.coverTexCurr);
          }
          if (glRes.vao && typeof gl.deleteVertexArray === 'function') {
            gl.deleteVertexArray(glRes.vao);
          }
          if (typeof gl.deleteProgram === 'function') {
            gl.deleteProgram(glRes.aurora.prog);
            gl.deleteProgram(glRes.coverMesh.prog);
            gl.deleteProgram(glRes.down.prog);
            gl.deleteProgram(glRes.up.prog);
            gl.deleteProgram(glRes.finalPass.prog);
          }
          var ext = typeof gl.getExtension === 'function' ? gl.getExtension('WEBGL_lose_context') : null;
          if (ext && typeof ext.loseContext === 'function') ext.loseContext();
        } catch (e) {}
      }
      glRes = null;
      state.ready = false;
      state.contextLost = true;
    }

    return {
      isReady: function () { return state.ready && !state.contextLost; },
      isMorphing: function () { return state.morphing; },
      isCrossfading: function () { return state.morphing || state.coverCrossfading; },
      isDirty: function () { return state.dirty; },
      hasTexture: function () { return state.seeded; },
      hasCover: function () { return state.coverLoaded; },
      setCoverLoaded: function (v) { state.coverLoaded = Boolean(v); },
      setCoverImage: setCoverImage,
      clearCoverFlag: function () {
        state.coverLoaded = false;
        state.coverCrossfading = false;
        state.coverMix = 1.0;
      },
      markDirty: function () { state.dirty = true; },
      setPalette: setPalette,
      render: render,
      destroy: destroy,
      _getLabs: function () { return { curr: currLab, target: targetLab }; }
    };
  }

  function ensureStage() {
    bindGlobalPerfListeners();
    if (stageEl && document.body.contains(stageEl)) return;
    stageEl = document.getElementById('md3e-bg-stage');
    if (!stageEl) {
      stageEl = document.createElement('div');
      stageEl.id = 'md3e-bg-stage';
      stageEl.innerHTML =
        '<div id="md3e-bg-aurora">' +
          '<canvas id="md3e-bg-fluid" class="md3e-fluid-canvas" width="640" height="360"></canvas>' +
          '<div class="md3e-aurora-layer is-a is-active"></div>' +
          '<div class="md3e-aurora-layer is-b"></div>' +
          '<div class="md3e-aurora-orb is-1"></div>' +
          '<div class="md3e-aurora-orb is-2"></div>' +
          '<div class="md3e-aurora-orb is-3"></div>' +
        '</div>' +
        '<div id="md3e-bg-layer-a" class="md3e-bg-layer"></div>' +
        '<div id="md3e-bg-layer-b" class="md3e-bg-layer"></div>' +
        '<div id="md3e-bg-scrim" class="scrim-vignette"></div>' +
        '<div id="md3e-bg-dither" class="md3e-bg-dither"></div>' +
        '<div id="md3e-bg-grain"></div>';
      if (document.body.firstChild) {
        document.body.insertBefore(stageEl, document.body.firstChild);
      } else {
        document.body.appendChild(stageEl);
      }
    }
    auroraEl = document.getElementById('md3e-bg-aurora');
    if (auroraEl) {
      mainFluidCanvas = auroraEl.querySelector('#md3e-bg-fluid');
      if (!mainFluidCanvas && typeof document.createElement === 'function') {
        mainFluidCanvas = document.createElement('canvas');
        mainFluidCanvas.id = 'md3e-bg-fluid';
        mainFluidCanvas.className = 'md3e-fluid-canvas';
        mainFluidCanvas.width = 640;
        mainFluidCanvas.height = 360;
        auroraEl.insertBefore(mainFluidCanvas, auroraEl.firstChild);
      }
    }
    auroraLayerA = auroraEl ? auroraEl.querySelector('.md3e-aurora-layer.is-a') : null;
    auroraLayerB = auroraEl ? auroraEl.querySelector('.md3e-aurora-layer.is-b') : null;
    mainAuroraOrbs = auroraEl ? auroraEl.querySelectorAll('.md3e-aurora-orb') : [];
    layerA = document.getElementById('md3e-bg-layer-a');
    layerB = document.getElementById('md3e-bg-layer-b');
    scrimEl = document.getElementById('md3e-bg-scrim');
    if (!document.body.classList.contains('md3e-has-wallpaper')) {
      ensureMainFluidEngine();
    }
    if (document.body.classList.contains('md3e-has-wallpaper') || !mainFluidEngine || !mainFluidEngine.isReady()) {
      attachDitherTile(stageEl.querySelector('#md3e-bg-dither'));
    }
    if (!mainFluidEngine || !mainFluidEngine.isReady()) {
      applyBakedOrbTexturesToOrbs(mainAuroraOrbs);
    }
  }

  function ensureMainFluidEngine() {
    if (!mainFluidCanvas || !auroraEl) return null;
    if (!mainFluidEngine) {
      mainFluidEngine = createDualKawaseEngine(mainFluidCanvas, {
        onLost: function () {
          if (auroraEl && auroraEl.classList) auroraEl.classList.remove('is-webgl-fluid');
          if (stageEl) attachDitherTile(stageEl.querySelector('#md3e-bg-dither'));
          if (lastPaletteCache) applyBakedOrbTextures(lastPaletteCache);
          syncAuroraAnimationState();
        },
        onRestored: function () {
          if (auroraEl && auroraEl.classList) auroraEl.classList.add('is-webgl-fluid');
          if (lastPaletteCache) mainFluidEngine.setPalette(lastPaletteCache, true);
          mainFluidEngine.markDirty();
          syncAuroraAnimationState();
        }
      });
    }
    var ready = Boolean(mainFluidEngine && mainFluidEngine.isReady());
    if (auroraEl && auroraEl.classList) {
      auroraEl.classList.toggle('is-webgl-fluid', ready);
    }
    if (ready && lastPaletteCache && !mainFluidEngine.hasTexture()) {
      mainFluidEngine.setPalette(lastPaletteCache, true);
    }
    return mainFluidEngine;
  }

  function ign(x, y) {
    var v = 52.9829189 * ((0.06711056 * x + 0.00583715 * y) % 1);
    return v - Math.floor(v);
  }

  function applyDitherTileToEl(el, url) {
    if (!el || !url) return;
    el.style.backgroundImage = 'url("' + url.replace(/"/g, '\\"') + '")';
  }

  function ensureDitherTileUrl() {
    if (ditherTileUrl) return Promise.resolve(ditherTileUrl);
    if (ditherTilePromise) return ditherTilePromise;
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
      return Promise.resolve('');
    }
    ditherTilePromise = new Promise(function (resolve) {
      try {
        var size = 128;
        var c = document.createElement('canvas');
        c.width = size;
        c.height = size;
        var ctx = c.getContext('2d');
        if (!ctx || typeof ctx.createImageData !== 'function') {
          shrinkCanvas(c);
          resolve('');
          return;
        }
        var imgData = ctx.createImageData(size, size);
        var data = imgData.data;
        for (var y = 0; y < size; y++) {
          for (var x = 0; x < size; x++) {
            var p = (y * size + x) * 4;
            var t = ign(x, y) - ign(x + 17, y + 31);
            if (t >= 0) {
              data[p] = 255;
              data[p + 1] = 255;
              data[p + 2] = 255;
              data[p + 3] = Math.round(t * 5);
            } else {
              data[p] = 0;
              data[p + 1] = 0;
              data[p + 2] = 0;
              data[p + 3] = Math.round((-t) * 6);
            }
          }
        }
        ctx.putImageData(imgData, 0, 0);
        var finish = function (url) {
          shrinkCanvas(c);
          ditherTileUrl = url || '';
          if (ditherTileUrl) {
            for (var i = 0; i < ditherTileEls.length; i++) {
              applyDitherTileToEl(ditherTileEls[i], ditherTileUrl);
            }
          }
          resolve(ditherTileUrl);
        };
        if (typeof c.toBlob === 'function') {
          c.toBlob(function (blob) {
            finish(blob && blob.size > 0 ? URL.createObjectURL(blob) : '');
          }, 'image/png');
        } else if (typeof c.toDataURL === 'function') {
          finish(c.toDataURL('image/png'));
        } else {
          finish('');
        }
      } catch (e) {
        resolve('');
      }
    });
    return ditherTilePromise;
  }

  function attachDitherTile(el) {
    if (!el) return;
    if (ditherTileEls.indexOf(el) === -1) {
      ditherTileEls.push(el);
    }
    if (ditherTileUrl) {
      applyDitherTileToEl(el, ditherTileUrl);
    } else {
      ensureDitherTileUrl();
    }
  }

  function getOrbAlphaLut() {
    if (orbBaseAlphaLut) return orbBaseAlphaLut;
    var size = 160;
    var half = (size - 1) / 2;
    var lut = new Float32Array(size * size);
    for (var y = 0; y < size; y++) {
      var dy = (y - half) / half;
      for (var x = 0; x < size; x++) {
        var dx = (x - half) / half;
        var r = Math.sqrt(dx * dx + dy * dy);
        var a = 0;
        if (r < 1) {
          if (r <= 0.36) {
            var t1 = r / 0.36;
            var s1 = t1 * t1 * (3 - 2 * t1);
            a = 1.0 - s1 * 0.51;
          } else if (r <= 0.70) {
            var t2 = (r - 0.36) / 0.34;
            var s2 = t2 * t2 * (3 - 2 * t2);
            a = 0.49 - s2 * 0.36;
          } else {
            var t3 = (r - 0.70) / 0.30;
            var s3 = t3 * t3 * (3 - 2 * t3);
            a = 0.13 * (1 - s3);
          }
        }
        lut[y * size + x] = a;
      }
    }
    orbBaseAlphaLut = lut;
    return lut;
  }

  function revokeOrbUrls(urls) {
    if (!urls) return;
    for (var i = 0; i < urls.length; i++) {
      if (urls[i] && urls[i].indexOf('blob:') === 0) {
        try { URL.revokeObjectURL(urls[i]); } catch (e) {}
      }
    }
  }

  function bakeOrbTexture(rgb, peakAlpha) {
    try {
      if (!rgb || rgb.length < 3 || typeof document === 'undefined' || typeof document.createElement !== 'function') {
        return Promise.resolve('');
      }
      var size = 160;
      if (!orbBakeCanvas) {
        orbBakeCanvas = document.createElement('canvas');
      }
      orbBakeCanvas.width = size;
      orbBakeCanvas.height = size;
      var ctx = orbBakeCanvas.getContext('2d');
      if (!ctx || typeof ctx.createImageData !== 'function') {
        return Promise.resolve('');
      }
      var lut = getOrbAlphaLut();
      var imgData = ctx.createImageData(size, size);
      var data = imgData.data;
      var r = rgb[0] | 0;
      var g = rgb[1] | 0;
      var b = rgb[2] | 0;
      for (var y = 0; y < size; y++) {
        var rowOff = y * size;
        for (var x = 0; x < size; x++) {
          var idx = rowOff + x;
          var baseA = lut[idx] * peakAlpha * 255;
          if (baseA <= 0.05) continue;
          var dither = (ign(x, y) - 0.5) * 0.75;
          var aByte = Math.max(0, Math.min(255, Math.round(baseA + dither)));
          if (aByte === 0) continue;
          var p = idx * 4;
          data[p] = r;
          data[p + 1] = g;
          data[p + 2] = b;
          data[p + 3] = aByte;
        }
      }
      ctx.putImageData(imgData, 0, 0);
      if (typeof orbBakeCanvas.toBlob === 'function') {
        return new Promise(function (resolve) {
          try {
            orbBakeCanvas.toBlob(function (blob) {
              resolve(blob && blob.size > 0 ? URL.createObjectURL(blob) : '');
            }, 'image/png');
          } catch (e) {
            resolve('');
          }
        });
      }
      if (typeof orbBakeCanvas.toDataURL === 'function') {
        return Promise.resolve(orbBakeCanvas.toDataURL('image/png'));
      }
      return Promise.resolve('');
    } catch (e) {
      return Promise.resolve('');
    }
  }

  function applyBakedOrbTexturesToOrbs(orbs) {
    if (!orbs || !orbs.length) return;
    for (var i = 0; i < 3 && i < orbs.length; i++) {
      var u = bakedOrbUrls[i];
      if (u) {
        orbs[i].style.backgroundImage = 'url("' + u + '")';
        orbs[i].style.backgroundSize = '100% 100%';
        orbs[i].style.backgroundRepeat = 'no-repeat';
      } else {
        orbs[i].style.backgroundImage = '';
        orbs[i].style.backgroundSize = '';
        orbs[i].style.backgroundRepeat = '';
      }
    }
  }

  function setAuroraSwapping(el, swapping) {
    if (!el || !el.classList) return;
    el.classList.toggle('is-orb-swapping', Boolean(swapping));
  }

  function clearPlayerAuroraRestoreTimer() {
    if (playerAuroraRestoreTimer !== null) {
      clearTimeout(playerAuroraRestoreTimer);
      playerAuroraRestoreTimer = null;
    }
  }

  function applyBakedOrbTextures(palette) {
    if (!palette) return;
    var pKey = palette.primary.join(',') + '|' + palette.tertiary.join(',') + '|' + palette.secondary.join(',');
    if (pKey === lastOrbPaletteKey && bakedOrbUrls[0]) {
      clearPlayerAuroraRestoreTimer();
      applyBakedOrbTexturesToOrbs(mainAuroraOrbs);
      applyBakedOrbTexturesToOrbs(playerAuroraOrbs);
      setAuroraSwapping(playerAuroraElRef, false);
      setAuroraSwapping(auroraEl, false);
      return;
    }
    lastOrbPaletteKey = pKey;
    var seq = ++orbSwapSeq;
    Promise.all([
      bakeOrbTexture(palette.primary, 0.64),
      bakeOrbTexture(palette.tertiary, 0.56),
      bakeOrbTexture(palette.secondary, 0.50)
    ]).then(function (urls) {
      if (orbBakeCanvas) {
        orbBakeCanvas.width = 1;
        orbBakeCanvas.height = 1;
      }
      if (lastOrbPaletteKey !== pKey || seq !== orbSwapSeq) {
        revokeOrbUrls(urls);
        return;
      }
      var hasAll = Boolean(urls[0] && urls[1] && urls[2]);
      if (!hasAll) {
        revokeOrbUrls(urls);
        revokeOrbUrls(bakedOrbUrls);
        bakedOrbUrls = ['', '', ''];
        clearPlayerAuroraRestoreTimer();
        applyBakedOrbTexturesToOrbs(mainAuroraOrbs);
        applyBakedOrbTexturesToOrbs(playerAuroraOrbs);
        setAuroraSwapping(playerAuroraElRef, false);
        setAuroraSwapping(auroraEl, false);
        return;
      }
      Promise.all([
        preDecodeImageUrl(urls[0]),
        preDecodeImageUrl(urls[1]),
        preDecodeImageUrl(urls[2])
      ]).then(function () {
        if (lastOrbPaletteKey !== pKey || seq !== orbSwapSeq) {
          revokeOrbUrls(urls);
          return;
        }
        var hadPrevOrbs = Boolean(bakedOrbUrls[0]);
        if (orbSwapTimer !== null) {
          clearTimeout(orbSwapTimer);
          orbSwapTimer = null;
        }
        clearPlayerAuroraRestoreTimer();

        var commitOrbSwap = function () {
          var oldUrls = bakedOrbUrls.slice();
          bakedOrbUrls = urls;
          applyBakedOrbTexturesToOrbs(mainAuroraOrbs);
          applyBakedOrbTexturesToOrbs(playerAuroraOrbs);
          var clearSwapClass = function () {
            if (seq !== orbSwapSeq) return;
            setAuroraSwapping(playerAuroraElRef, false);
            setAuroraSwapping(auroraEl, false);
          };
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(clearSwapClass);
          } else {
            clearSwapClass();
          }
          var revokeTimer = setTimeout(function () {
            revokeOrbUrls(oldUrls);
          }, 600);
          if (revokeTimer && typeof revokeTimer.unref === 'function') {
            revokeTimer.unref();
          }
        };

        var playerAlreadyDimmed = !playerAuroraElRef || playerAuroraElRef.classList.contains('is-orb-swapping');
        var mainHiddenOrDimmed = !auroraEl || document.body.classList.contains('md3e-has-wallpaper') || auroraEl.classList.contains('is-orb-swapping');
        if (!hadPrevOrbs || (playerAlreadyDimmed && mainHiddenOrDimmed)) {
          commitOrbSwap();
          return;
        }

        if (playerAuroraElRef) setAuroraSwapping(playerAuroraElRef, true);
        if (auroraEl && !document.body.classList.contains('md3e-has-wallpaper')) {
          setAuroraSwapping(auroraEl, true);
        }
        orbSwapTimer = setTimeout(function () {
          orbSwapTimer = null;
          if (lastOrbPaletteKey !== pKey || seq !== orbSwapSeq) {
            revokeOrbUrls(urls);
            return;
          }
          commitOrbSwap();
        }, 230);
        if (orbSwapTimer && typeof orbSwapTimer.unref === 'function') {
          orbSwapTimer.unref();
        }
      });
    });
  }

  function resolveDarkStagePalette(palette, cfg) {
    if (!palette) return null;
    if (palette.mode === 'dark') return palette;
    if (palette.seed && MD3E.ColorEngine && typeof MD3E.ColorEngine.generatePalette === 'function') {
      return MD3E.ColorEngine.generatePalette(palette.seed, (cfg && cfg.colorScheme) || 'expressive', 'dark');
    }
    return palette;
  }

  function syncAuroraPalette(palette) {
    if (!palette) return;
    lastPaletteCache = palette;
    ensureStage();
    var curCfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
    var hasMainFluid = Boolean(!document.body.classList.contains('md3e-has-wallpaper') && ensureMainFluidEngine() && mainFluidEngine.isReady());
    if (hasMainFluid) {
      mainFluidEngine.setPalette(palette, !mainFluidEngine.hasTexture());
    }
    var hasPlayerFluid = Boolean(playerFluidEngine && playerFluidEngine.isReady());
    if (hasPlayerFluid) {
      playerFluidEngine.setPalette(resolveDarkStagePalette(palette, curCfg), !playerFluidEngine.hasTexture());
    }
    if (!hasMainFluid || (curCfg && curCfg.playerBgMode === 'theme-bg' && !hasPlayerFluid)) {
      applyBakedOrbTextures(palette);
    }
    if (!auroraLayerA || !auroraLayerB) return;

    var key = palette.mode + '|' + palette.primary.join(',') + '|' + palette.tertiary.join(',') + '|' + palette.secondary.join(',');
    if (key === lastAuroraKey) return;
    var hadPrev = Boolean(lastAuroraKey);
    lastAuroraKey = key;

    var isLight = palette.mode === 'light';
    var pRgb = palette.primary.join(', ');
    var tRgb = palette.tertiary.join(', ');
    var sRgb = palette.secondary.join(', ');
    var a1 = isLight ? '0.28' : '0.56';
    var a2 = isLight ? '0.22' : '0.44';
    var a3 = isLight ? '0.18' : '0.36';
    var grad =
      'radial-gradient(ellipse 68% 58% at 18% 20%, rgba(' + pRgb + ', ' + a1 + ') 0%, rgba(' + pRgb + ', 0) 70%), ' +
      'radial-gradient(ellipse 60% 54% at 86% 24%, rgba(' + tRgb + ', ' + a2 + ') 0%, rgba(' + tRgb + ', 0) 72%), ' +
      'radial-gradient(ellipse 70% 56% at 52% 90%, rgba(' + sRgb + ', ' + a3 + ') 0%, rgba(' + sRgb + ', 0) 72%)';

    if (!hadPrev) {
      var curLayer = auroraActiveIdx === 0 ? auroraLayerA : auroraLayerB;
      curLayer.style.background = grad;
      curLayer.classList.add('is-active');
    } else {
      var nextIdx = auroraActiveIdx === 0 ? 1 : 0;
      var nextLayer = nextIdx === 0 ? auroraLayerA : auroraLayerB;
      var prevLayer = auroraActiveIdx === 0 ? auroraLayerA : auroraLayerB;
      nextLayer.style.background = grad;
      nextLayer.classList.add('is-active');
      prevLayer.classList.remove('is-active');
      auroraActiveIdx = nextIdx;
    }
    syncAuroraAnimationState();
  }

  function revokeBakedUrl() {
    if (bakedObjectUrl) {
      try { URL.revokeObjectURL(bakedObjectUrl); } catch (e) {}
      bakedObjectUrl = '';
    }
  }

  function revokeSidebarBakedUrl() {
    if (bakedSidebarUrl) {
      if (bakedSidebarUrl.indexOf('blob:') === 0) {
        try { URL.revokeObjectURL(bakedSidebarUrl); } catch (e) {}
      }
      bakedSidebarUrl = '';
    }
    lastSidebarBakeKey = '';
    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      document.body.classList.remove('md3e-sidebar-baked');
    }
  }

  function buildSidebarBakeKey(url, cfg) {
    var vpW = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 1320;
    var vpH = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : 820;
    var isLight = typeof document !== 'undefined' && document.body && document.body.classList.contains('md3e-light');
    return [
      url || '',
      cfg.bgBlur,
      cfg.bgBrightness,
      cfg.bgSaturate,
      cfg.bgScrimOpacity,
      cfg.bgScrimStyle,
      cfg.bgFit,
      cfg.bgPosition,
      cfg.glassBlur != null ? cfg.glassBlur : 10,
      isLight ? 1 : 0,
      Math.round(vpW / 32),
      Math.round(vpH / 32)
    ].join('|');
  }

  function canUseSidebarBake(cfg) {
    if (!cfg || !currentUrl || cfg.bgMode === 'aurora') return false;
    if (cfg.perfBoost === false || cfg.glassQuality !== 'balanced') return false;
    var hasMotionBg = Boolean(cfg.bgKenBurns || cfg.bgParallax);
    if (hasMotionBg) return false;
    var activeSidebarOpacity = cfg.sidebarCustomOpacity != null ? Number(cfg.sidebarCustomOpacity) : 24;
    return activeSidebarOpacity > 0;
  }

  function shrinkCanvas(c) {
    if (c) {
      c.width = 1;
      c.height = 1;
    }
  }

  function preDecodeImageUrl(url) {
    if (!url || typeof Image !== 'function') return Promise.resolve();
    return new Promise(function (resolve) {
      var settled = false;
      function done() {
        if (!settled) {
          settled = true;
          resolve();
        }
      }
      var probe = new Image();
      if (typeof probe.decode === 'function') {
        probe.onload = function () {
          probe.decode().then(done, done);
        };
      } else {
        probe.onload = done;
      }
      probe.onerror = done;
      probe.src = url;
      if (probe.complete && (probe.naturalWidth > 0)) {
        if (typeof probe.decode === 'function') {
          probe.decode().then(done, done);
        } else {
          done();
        }
      }
    });
  }

  function applyTriangularDither(ctx, w, h, strength) {
    if (!ctx || !ctx.getImageData || !ctx.putImageData) return;
    try {
      var imgData = ctx.getImageData(0, 0, w, h);
      var data = imgData.data;
      var amp = typeof strength === 'number' ? strength : 0.75;
      for (var y = 0; y < h; y++) {
        var rowOff = y * w;
        for (var x = 0; x < w; x++) {
          var d = (ign(x, y) - 0.5) * amp;
          var p = (rowOff + x) * 4;
          var r = Math.round(data[p] + d);
          var g = Math.round(data[p + 1] + d);
          var b = Math.round(data[p + 2] + d);
          data[p] = r < 0 ? 0 : (r > 255 ? 255 : r);
          data[p + 1] = g < 0 ? 0 : (g > 255 ? 255 : g);
          data[p + 2] = b < 0 ? 0 : (b > 255 ? 255 : b);
        }
      }
      ctx.putImageData(imgData, 0, 0);
    } catch (e) {}
  }

  function scheduleReleaseSourceImg() {
    if (releaseSourceImgTimer !== null) {
      clearTimeout(releaseSourceImgTimer);
      releaseSourceImgTimer = null;
    }
    releaseSourceImgTimer = setTimeout(function () {
      releaseSourceImgTimer = null;
      if (!bakeTimer && !sidebarBakeTimer) {
        activeSourceImg = null;
      }
    }, 2000);
    if (releaseSourceImgTimer && typeof releaseSourceImgTimer.unref === 'function') {
      releaseSourceImgTimer.unref();
    }
  }

  function drawDownsampledBlur(img, dstCtx, dstW, dstH, blurPx, briNum, satNum, dx, dy, dw, dh, fillBg) {
    var briStr = Number(briNum || 1).toFixed(2);
    var satStr = Number(satNum || 1).toFixed(2);
    var colorFilter = '';
    if (briStr !== '1.00') colorFilter += 'brightness(' + briStr + ') ';
    if (satStr !== '1.00') colorFilter += 'saturate(' + satStr + ') ';

    if (!(blurPx >= 3) || dstW < 36 || dstH < 36) {
      var directFilter = (blurPx > 0.2 ? ('blur(' + blurPx.toFixed(1) + 'px) ') : '') + colorFilter;
      dstCtx.fillStyle = fillBg || '#0a0c14';
      dstCtx.fillRect(0, 0, dstW, dstH);
      dstCtx.imageSmoothingEnabled = true;
      dstCtx.imageSmoothingQuality = 'high';
      dstCtx.filter = directFilter ? directFilter.trim() : 'none';
      dstCtx.drawImage(img, dx, dy, dw, dh);
      dstCtx.filter = 'none';
      return;
    }

    var down = blurPx >= 18 ? 4 : (blurPx >= 7 ? 3 : 2);
    if (dstW <= 180 && down > 2) down = 2;
    var pw = Math.max(36, Math.round(dstW / down));
    var ph = Math.max(36, Math.round(dstH / down));
    var pScaleX = pw / dstW;
    var pScaleY = ph / dstH;
    var smallBlur = Math.max(1.0, blurPx * Math.min(pScaleX, pScaleY));
    var pad = Math.min(18, Math.max(4, Math.ceil(smallBlur * 2)));
    var bufW = pw + pad * 2;
    var bufH = ph + pad * 2;

    if (!blurMipCanvas) blurMipCanvas = document.createElement('canvas');
    if (!blurPyramidCanvas) blurPyramidCanvas = document.createElement('canvas');
    blurMipCanvas.width = bufW;
    blurMipCanvas.height = bufH;
    blurPyramidCanvas.width = bufW;
    blurPyramidCanvas.height = bufH;

    var mCtx = blurMipCanvas.getContext('2d');
    var pCtx = blurPyramidCanvas.getContext('2d');
    if (!mCtx || !pCtx) {
      shrinkCanvas(blurMipCanvas);
      shrinkCanvas(blurPyramidCanvas);
      return;
    }

    try {
      mCtx.fillStyle = fillBg || '#0a0c14';
      mCtx.fillRect(0, 0, bufW, bufH);
      mCtx.imageSmoothingEnabled = true;
      mCtx.imageSmoothingQuality = 'high';
      mCtx.drawImage(img, pad + dx * pScaleX, pad + dy * pScaleY, dw * pScaleX, dh * pScaleY);

      pCtx.fillStyle = fillBg || '#0a0c14';
      pCtx.fillRect(0, 0, bufW, bufH);
      pCtx.imageSmoothingEnabled = true;
      pCtx.imageSmoothingQuality = 'high';
      pCtx.filter = ('blur(' + smallBlur.toFixed(1) + 'px) ' + colorFilter).trim();
      pCtx.drawImage(blurMipCanvas, 0, 0, bufW, bufH);
      pCtx.filter = 'none';

      dstCtx.imageSmoothingEnabled = true;
      dstCtx.imageSmoothingQuality = 'high';
      dstCtx.drawImage(blurPyramidCanvas, pad, pad, pw, ph, 0, 0, dstW, dstH);
    } finally {
      shrinkCanvas(blurMipCanvas);
      shrinkCanvas(blurPyramidCanvas);
    }
  }

  function bakeSidebarFrostToCanvas(img, cfg) {
    if (!img || !img.complete || !(img.naturalWidth > 0)) return Promise.resolve(null);
    var srcW = img.naturalWidth;
    var srcH = img.naturalHeight;
    var vpW = Math.max(640, (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 1320);
    var vpH = Math.max(480, (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : 820);
    var sidebarW = 224;
    var outW = 128;
    var s = outW / sidebarW;
    var outH = Math.max(160, Math.min(560, Math.round(vpH * s)));

    if (!sidebarBakeCanvas) {
      sidebarBakeCanvas = document.createElement('canvas');
    }
    sidebarBakeCanvas.width = outW;
    sidebarBakeCanvas.height = outH;
    var ctx = sidebarBakeCanvas.getContext('2d');
    if (!ctx) return Promise.resolve(null);

    var isLight = typeof document !== 'undefined' && document.body && document.body.classList.contains('md3e-light');
    var fitScale = cfg.bgFit === 'contain' ? Math.min(vpW / srcW, vpH / srcH) : Math.max(vpW / srcW, vpH / srcH);
    var overscale = 1.04 + (cfg.bgBlur || 0) * 0.004;
    var drawW = srcW * fitScale * overscale;
    var drawH = srcH * fitScale * overscale;
    var offsetX = (vpW - drawW) * 0.5;
    var posFactor = cfg.bgPosition === 'top' ? 0 : (cfg.bgPosition === 'bottom' ? 1 : 0.5);
    var offsetY = (vpH - drawH) * posFactor;

    var glassBlurPx = cfg.glassBlur != null ? Number(cfg.glassBlur) : 10;
    var totalBlur = Math.max(2, ((cfg.bgBlur || 0) + glassBlurPx + 2) * s);
    var satBoost = ((cfg.bgSaturate || 100) / 100) * (isLight ? 1.45 : 1.35);
    var briBoost = (cfg.bgBrightness || 100) / 100;

    try {
      drawDownsampledBlur(
        img, ctx, outW, outH, totalBlur, briBoost, satBoost,
        offsetX * s, offsetY * s, drawW * s, drawH * s,
        isLight ? '#eef2fc' : '#0a0c14'
      );

      var scrimRgb = isLight ? '246, 248, 255' : '6, 8, 14';
      var scrimBase = isLight
        ? (cfg.bgScrimOpacity <= 0 ? 0 : Math.min(0.86, Math.max(0.42, (cfg.bgScrimOpacity / 100) * 1.18)))
        : ((cfg.bgScrimOpacity || 0) / 100);
      if (scrimBase > 0.005) {
        if (cfg.bgScrimStyle === 'solid') {
          ctx.fillStyle = 'rgba(' + scrimRgb + ', ' + scrimBase.toFixed(3) + ')';
          ctx.fillRect(0, 0, outW, outH);
        } else if (cfg.bgScrimStyle === 'tonal' && lastPaletteCache) {
          var gTonal = ctx.createLinearGradient(0, 0, outW, outH);
          var slRgb = (lastPaletteCache.surfaceLowest || [10, 12, 20]).join(', ');
          var sfRgb = (lastPaletteCache.surface || [16, 18, 28]).join(', ');
          gTonal.addColorStop(0, 'rgba(' + slRgb + ', ' + (scrimBase * 0.88).toFixed(3) + ')');
          gTonal.addColorStop(1, 'rgba(' + sfRgb + ', ' + scrimBase.toFixed(3) + ')');
          ctx.fillStyle = gTonal;
          ctx.fillRect(0, 0, outW, outH);
        } else {
          var edgeMul = isLight ? 1.08 : 1.16;
          var midMul = isLight ? 0.98 : 0.94;
          var gVig = ctx.createLinearGradient(0, 0, 0, outH);
          gVig.addColorStop(0, 'rgba(' + scrimRgb + ', ' + Math.min(0.92, scrimBase * edgeMul).toFixed(3) + ')');
          gVig.addColorStop(0.5, 'rgba(' + scrimRgb + ', ' + Math.min(0.92, scrimBase * midMul).toFixed(3) + ')');
          gVig.addColorStop(1, 'rgba(' + scrimRgb + ', ' + Math.min(0.92, scrimBase * edgeMul).toFixed(3) + ')');
          ctx.fillStyle = gVig;
          ctx.fillRect(0, 0, outW, outH);
        }
      }
      applyTriangularDither(ctx, outW, outH, 0.85);
    } catch (e) {
      shrinkCanvas(sidebarBakeCanvas);
      return Promise.resolve(null);
    }

    return new Promise(function (resolve) {
      function shrinkSidebarCanvas() {
        shrinkCanvas(sidebarBakeCanvas);
      }
      try {
        if (typeof sidebarBakeCanvas.toBlob === 'function') {
          sidebarBakeCanvas.toBlob(function (blob) {
            shrinkSidebarCanvas();
            if (blob && blob.size > 0) {
              resolve(URL.createObjectURL(blob));
            } else {
              resolve(null);
            }
          }, 'image/png');
        } else {
          var dataUrl = sidebarBakeCanvas.toDataURL('image/png');
          shrinkSidebarCanvas();
          resolve(dataUrl);
        }
      } catch (e) {
        shrinkSidebarCanvas();
        resolve(null);
      }
    });
  }

  function applySidebarFrostVar(url) {
    var val = url ? ('url("' + url.replace(/"/g, '\\"') + '")') : 'none';
    if (stageEl && stageEl.style) {
      stageEl.style.setProperty('--md3e-sidebar-frost-img', val);
    }
    if (typeof document !== 'undefined' && document.documentElement && document.documentElement.style) {
      document.documentElement.style.setProperty('--md3e-sidebar-frost-img', val);
    }
    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      document.body.classList.toggle('md3e-sidebar-baked', Boolean(url));
    }
  }

  function scheduleSidebarBake(cfg) {
    if (sidebarBakeTimer) {
      clearTimeout(sidebarBakeTimer);
      sidebarBakeTimer = null;
    }
    if (!canUseSidebarBake(cfg)) {
      if (bakedSidebarUrl) {
        revokeSidebarBakedUrl();
        applySidebarFrostVar('');
      }
      return;
    }
    if (!activeSourceImg || !currentUrl) return;
    var targetUrl = currentUrl;
    var nextKey = buildSidebarBakeKey(targetUrl, cfg);
    if (nextKey === lastSidebarBakeKey && bakedSidebarUrl) return;

    sidebarBakeTimer = setTimeout(function () {
      sidebarBakeTimer = null;
      if (currentUrl !== targetUrl || !activeSourceImg || !canUseSidebarBake(cfg)) return;
      bakeSidebarFrostToCanvas(activeSourceImg, cfg).then(function (newSidebarUrl) {
        if (!newSidebarUrl || currentUrl !== targetUrl || !canUseSidebarBake(cfg)) {
          if (newSidebarUrl && newSidebarUrl.indexOf('blob:') === 0) {
            try { URL.revokeObjectURL(newSidebarUrl); } catch (e) {}
          }
          return;
        }
        revokeSidebarBakedUrl();
        bakedSidebarUrl = newSidebarUrl;
        lastSidebarBakeKey = nextKey;
        applySidebarFrostVar(newSidebarUrl);
        scheduleReleaseSourceImg();
      });
    }, 180);
    if (sidebarBakeTimer && typeof sidebarBakeTimer.unref === 'function') {
      sidebarBakeTimer.unref();
    }
  }

  function setLayerBackground(layer, bgUrl, isBaked) {
    if (!layer) return;
    layer.style.backgroundImage = bgUrl ? ('url("' + bgUrl.replace(/"/g, '\\"') + '")') : '';
    layer.classList.toggle('is-baked', Boolean(isBaked));
  }

  function bakeWallpaperToCanvas(img, cfg) {
    if (!img || !img.complete || !(img.naturalWidth > 0)) return Promise.resolve(null);
    var srcW = img.naturalWidth;
    var srcH = img.naturalHeight;
    var vpMax = Math.min(1152, Math.max(960, Math.round((typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 1320) * 0.88)));
    var maxW = cfg.bgBlur >= 12 ? 320 : (cfg.bgBlur >= 6 ? 512 : (cfg.bgBlur >= 2 ? 840 : vpMax));
    var scaleRatio = srcW > maxW ? (maxW / srcW) : 1;
    var w = Math.max(1, Math.round(srcW * scaleRatio));
    var h = Math.max(1, Math.round(srcH * scaleRatio));

    if (!wallpaperBakeCanvas) {
      wallpaperBakeCanvas = document.createElement('canvas');
    }
    var canvas = wallpaperBakeCanvas;
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');
    if (!ctx) return Promise.resolve(null);

    var scaledBlur = Math.max(0, cfg.bgBlur * scaleRatio);
    var baseOverscale = 1.04 + cfg.bgBlur * 0.004;
    var overscale = (cfg.bgKenBurns || cfg.bgParallax) ? Math.max(1.08, baseOverscale) : baseOverscale;
    var dw = w * overscale;
    var dh = h * overscale;
    var dx = (w - dw) / 2;
    var dy = (h - dh) / 2;

    try {
      drawDownsampledBlur(
        img, ctx, w, h, scaledBlur,
        cfg.bgBrightness / 100, cfg.bgSaturate / 100,
        dx, dy, dw, dh, '#080a10'
      );
      if (cfg.bgBlur >= 6) {
        applyTriangularDither(ctx, w, h, 0.75);
      }
    } catch (e) {
      shrinkCanvas(wallpaperBakeCanvas);
      return Promise.resolve(null);
    }

    var wpMime = cfg.bgBlur >= 6 ? 'image/png' : 'image/jpeg';
    var wpQual = cfg.bgBlur >= 6 ? undefined : 0.90;

    return new Promise(function (resolve) {
      function shrinkBakeCanvas() {
        if (wallpaperBakeCanvas) {
          wallpaperBakeCanvas.width = 1;
          wallpaperBakeCanvas.height = 1;
        }
      }
      try {
        if (typeof canvas.toBlob === 'function') {
          canvas.toBlob(function (blob) {
            shrinkBakeCanvas();
            if (blob && blob.size > 0) {
              resolve(URL.createObjectURL(blob));
            } else {
              resolve(null);
            }
          }, wpMime, wpQual);
        } else {
          var dataUrl = canvas.toDataURL(wpMime, wpQual);
          shrinkBakeCanvas();
          resolve(dataUrl);
        }
      } catch (e) {
        shrinkBakeCanvas();
        resolve(null);
      }
    });
  }

  function scheduleBake(cfg) {
    if (bakeTimer) clearTimeout(bakeTimer);
    if (!activeSourceImg || !currentUrl) return;
    var targetUrl = currentUrl;
    var bakeKey = targetUrl + '|' + cfg.bgBlur + '|' + cfg.bgBrightness + '|' + cfg.bgSaturate + '|' + Boolean(cfg.bgKenBurns || cfg.bgParallax);
    if (bakeKey === lastBakeKey && bakedObjectUrl) return;

    bakeTimer = setTimeout(function () {
      bakeTimer = null;
      if (currentUrl !== targetUrl || !activeSourceImg) return;
      bakeWallpaperToCanvas(activeSourceImg, cfg).then(function (newBakedUrl) {
        if (!newBakedUrl || currentUrl !== targetUrl) {
          if (newBakedUrl && newBakedUrl.indexOf('blob:') === 0) {
            try { URL.revokeObjectURL(newBakedUrl); } catch (e) {}
          }
          return;
        }
        revokeBakedUrl();
        bakedObjectUrl = newBakedUrl;
        lastBakeKey = bakeKey;
        var activeLayer = activeLayerIndex === 0 ? layerA : layerB;
        setLayerBackground(activeLayer, newBakedUrl, true);
        scheduleReleaseSourceImg();
      });
    }, 220);
    if (bakeTimer && typeof bakeTimer.unref === 'function') {
      bakeTimer.unref();
    }
  }

  function clearMainLayerInstant(layer) {
    if (!layer) return;
    layer.style.transition = 'none';
    layer.classList.remove('is-active');
    layer.style.zIndex = '0';
    setLayerBackground(layer, '', false);
    if (typeof layer.offsetWidth === 'number') void layer.offsetWidth;
    layer.style.transition = '';
  }

  function revokePendingMainUrl() {
    if (pendingRevokeMainUrl && pendingRevokeMainUrl !== bakedObjectUrl && pendingRevokeMainUrl.indexOf('blob:') === 0) {
      try { URL.revokeObjectURL(pendingRevokeMainUrl); } catch (e) {}
    }
    pendingRevokeMainUrl = '';
  }

  function scheduleClearInactiveLayer(prevLayer, nextLayer, urlToRevoke, swapSeq) {
    if (prevLayerClearTimer !== null) {
      clearTimeout(prevLayerClearTimer);
      prevLayerClearTimer = null;
      revokePendingMainUrl();
    }
    pendingRevokeMainUrl = urlToRevoke || '';
    if (!prevLayer) {
      if (nextLayer) nextLayer.style.zIndex = '0';
      revokePendingMainUrl();
      return;
    }
    prevLayerClearTimer = setTimeout(function () {
      prevLayerClearTimer = null;
      if (swapSeq !== mainSwapSeq) return;
      clearMainLayerInstant(prevLayer);
      if (nextLayer) nextLayer.style.zIndex = '0';
      revokePendingMainUrl();
    }, 600);
    if (prevLayerClearTimer && typeof prevLayerClearTimer.unref === 'function') {
      prevLayerClearTimer.unref();
    }
  }

  function commitMainLayerSwap(targetUrl, isBaked, prevBakedToRevoke, swapSeq, urlGuard) {
    preDecodeImageUrl(targetUrl).then(function () {
      if (swapSeq !== mainSwapSeq || currentUrl !== urlGuard) {
        if (isBaked && targetUrl && targetUrl !== bakedObjectUrl && targetUrl.indexOf('blob:') === 0) {
          try { URL.revokeObjectURL(targetUrl); } catch (e) {}
        }
        return;
      }
      if (prevLayerClearTimer !== null) {
        clearTimeout(prevLayerClearTimer);
        prevLayerClearTimer = null;
        var staleLayer = activeLayerIndex === 0 ? layerB : layerA;
        clearMainLayerInstant(staleLayer);
        var activeCur = activeLayerIndex === 0 ? layerA : layerB;
        if (activeCur) activeCur.style.zIndex = '0';
        revokePendingMainUrl();
      }
      var nextIdx = activeLayerIndex === 0 ? 1 : 0;
      var nextLayer = nextIdx === 0 ? layerA : layerB;
      var prevLayer = activeLayerIndex === 0 ? layerA : layerB;
      var hasPrev = Boolean(prevLayer && prevLayer.classList.contains('is-active') && prevLayer.style.backgroundImage);

      if (!hasPrev) {
        if (prevLayer) clearMainLayerInstant(prevLayer);
        nextLayer.style.zIndex = '0';
        setLayerBackground(nextLayer, targetUrl, isBaked);
        nextLayer.classList.add('is-active');
        activeLayerIndex = nextIdx;
        if (prevBakedToRevoke && prevBakedToRevoke !== bakedObjectUrl && prevBakedToRevoke.indexOf('blob:') === 0) {
          try { URL.revokeObjectURL(prevBakedToRevoke); } catch (e) {}
        }
        document.body.classList.add('md3e-has-wallpaper');
        syncAuroraAnimationState();
        scheduleReleaseSourceImg();
        return;
      }

      prevLayer.style.zIndex = '0';
      nextLayer.style.transition = 'none';
      nextLayer.classList.remove('is-active');
      nextLayer.style.zIndex = '1';
      setLayerBackground(nextLayer, targetUrl, isBaked);
      if (typeof nextLayer.offsetWidth === 'number') void nextLayer.offsetWidth;
      nextLayer.style.transition = '';

      var finishFade = function () {
        if (swapSeq !== mainSwapSeq || currentUrl !== urlGuard) return;
        nextLayer.classList.add('is-active');
        activeLayerIndex = nextIdx;
        scheduleClearInactiveLayer(prevLayer, nextLayer, prevBakedToRevoke, swapSeq);
        document.body.classList.add('md3e-has-wallpaper');
        syncAuroraAnimationState();
        scheduleReleaseSourceImg();
      };
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(function () {
          if (swapSeq !== mainSwapSeq || currentUrl !== urlGuard) return;
          requestAnimationFrame(finishFade);
        });
      } else {
        finishFade();
      }
    });
  }

  function crossfadeToUrl(url, cfg) {
    ensureStage();
    if (!url) {
      ++mainSwapSeq;
      if (prevLayerClearTimer !== null) {
        clearTimeout(prevLayerClearTimer);
        prevLayerClearTimer = null;
      }
      revokePendingMainUrl();
      if (sidebarBakeTimer) {
        clearTimeout(sidebarBakeTimer);
        sidebarBakeTimer = null;
      }
      currentUrl = '';
      activeSourceImg = null;
      activeSourceUrl = '';
      lastBakeKey = '';
      revokeBakedUrl();
      revokeSidebarBakedUrl();
      applySidebarFrostVar('');
      clearMainLayerInstant(layerA);
      clearMainLayerInstant(layerB);
      document.body.classList.remove('md3e-has-wallpaper');
      syncAuroraAnimationState();
      return;
    }
    if (url === currentUrl) return;
    currentUrl = url;
    var swapSeq = ++mainSwapSeq;
    lastBakeKey = '';
    lastSidebarBakeKey = '';
    if (stageEl) attachDitherTile(stageEl.querySelector('#md3e-bg-dither'));

    var img = new Image();
    if (!url.startsWith('blob:') && !url.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = function () {
      if (currentUrl !== url || swapSeq !== mainSwapSeq) return;
      activeSourceImg = img;
      activeSourceUrl = url;

      var rgb = MD3E.ColorEngine.extractDominantColorFromImage(img);
      if (rgb && typeof onWallpaperColorCb === 'function') {
        onWallpaperColorCb(rgb, url);
      }

      var curCfg = cfg || MD3E.Config.get();
      var startBake = function () {
        if (currentUrl !== url || swapSeq !== mainSwapSeq) return;
        scheduleSidebarBake(curCfg);
        bakeWallpaperToCanvas(img, curCfg).then(function (newBakedUrl) {
          if (currentUrl !== url || swapSeq !== mainSwapSeq) {
            if (newBakedUrl && newBakedUrl.indexOf('blob:') === 0) {
              try { URL.revokeObjectURL(newBakedUrl); } catch (e) {}
            }
            return;
          }
          var prevBakedToRevoke = bakedObjectUrl;
          var targetUrl;
          var isBaked = false;
          if (newBakedUrl) {
            bakedObjectUrl = newBakedUrl;
            lastBakeKey = url + '|' + curCfg.bgBlur + '|' + curCfg.bgBrightness + '|' + curCfg.bgSaturate + '|' + Boolean(curCfg.bgKenBurns || curCfg.bgParallax);
            targetUrl = newBakedUrl;
            isBaked = true;
          } else {
            bakedObjectUrl = '';
            targetUrl = url;
          }
          commitMainLayerSwap(targetUrl, isBaked, prevBakedToRevoke, swapSeq, url);
        });
      };
      if (curCfg.bgMode === 'cover' && curCfg.bgBlur > 0) {
        if (typeof requestIdleCallback === 'function') {
          requestIdleCallback(startBake, { timeout: 140 });
        } else {
          var bakeDelay = setTimeout(startBake, 100);
          if (bakeDelay && typeof bakeDelay.unref === 'function') bakeDelay.unref();
        }
      } else {
        startBake();
      }
    };
    img.onerror = function () {
      if (currentUrl !== url || swapSeq !== mainSwapSeq) return;
      activeSourceImg = null;
      activeSourceUrl = '';
      revokeSidebarBakedUrl();
      applySidebarFrostVar('');
      var prevBakedToRevoke = bakedObjectUrl;
      bakedObjectUrl = '';
      commitMainLayerSwap(url, false, prevBakedToRevoke, swapSeq, url);
    };
    img.src = url;
  }

  function ensureBgVarsStyleEl() {
    if (!bgVarsStyleEl || !document.head.contains(bgVarsStyleEl)) {
      bgVarsStyleEl = document.getElementById('md3e-bg-vars');
      if (!bgVarsStyleEl) {
        bgVarsStyleEl = document.createElement('style');
        bgVarsStyleEl.id = 'md3e-bg-vars';
        document.head.appendChild(bgVarsStyleEl);
      }
    }
    return bgVarsStyleEl;
  }

  function applyVisualFilters(cfg) {
    ensureStage();
    var blurPx = cfg.bgBlur;
    var overscale = (1.04 + blurPx * 0.0036).toFixed(3);
    var isLight = document.body.classList.contains('md3e-light');
    var effectiveScrimAlpha = isLight
      ? (cfg.bgScrimOpacity <= 0 ? 0 : Math.min(0.86, Math.max(0.42, (cfg.bgScrimOpacity / 100) * 1.18)))
      : (cfg.bgScrimOpacity / 100);
    var scrimAlphaStr = effectiveScrimAlpha.toFixed(2);
    var scrimRgbStr = isLight ? '246, 248, 255' : '6, 8, 14';
    var brightnessStr = (cfg.bgBrightness / 100).toFixed(2);
    var saturateStr = (cfg.bgSaturate / 100).toFixed(2);
    var auroraBriStr = ((cfg.auroraBrightness != null ? cfg.auroraBrightness : 100) / 100).toFixed(2);
    var auroraConStr = ((cfg.auroraContrast != null ? cfg.auroraContrast : 100) / 100).toFixed(2);
    var playerBriStr = ((cfg.playerBgBrightness != null ? cfg.playerBgBrightness : 100) / 100).toFixed(2);
    var playerConStr = ((cfg.playerBgContrast != null ? cfg.playerBgContrast : 100) / 100).toFixed(2);
    var auroraFilters = [];
    if (auroraBriStr !== '1.00') auroraFilters.push('brightness(' + auroraBriStr + ')');
    if (auroraConStr !== '1.00') auroraFilters.push('contrast(' + auroraConStr + ')');
    var auroraFilterStr = auroraFilters.length ? auroraFilters.join(' ') : 'none';
    var playerFilters = [];
    if (playerBriStr !== '1.00') playerFilters.push('brightness(' + playerBriStr + ')');
    if (playerConStr !== '1.00') playerFilters.push('contrast(' + playerConStr + ')');
    var playerFilterStr = playerFilters.length ? playerFilters.join(' ') : 'none';
    var playerScrimVal = (cfg.playerBgScrim != null ? cfg.playerBgScrim : 38) / 100;
    var playerScrimInner = (playerScrimVal * 0.36).toFixed(3);
    var playerScrimOuter = Math.min(0.92, playerScrimVal * 1.10).toFixed(3);
    var bgPosStr = 'center ' + cfg.bgPosition;
    var sidebarFrostVal = bakedSidebarUrl ? ('url("' + bakedSidebarUrl.replace(/"/g, '\\"') + '")') : 'none';

    var cssVarsKey = [
      blurPx, overscale, scrimAlphaStr, scrimRgbStr,
      brightnessStr, saturateStr, auroraBriStr, auroraConStr,
      playerBriStr, playerConStr, playerScrimInner, playerScrimOuter,
      cfg.bgFit, bgPosStr,
      Boolean(bakedSidebarUrl), sidebarFrostVal
    ].join('|');

    var visualKey = [
      cssVarsKey,
      cfg.bgScrimStyle, Boolean(cfg.bgKenBurns), Boolean(cfg.bgParallax),
      Boolean(cfg.auroraDynamic), cfg.auroraSpeed, cfg.auroraFps, cfg.motionIntensity,
      Boolean(cfg.perfBoost !== false), cfg.glassQuality, cfg.glassBlur,
      cfg.sidebarCustomOpacity
    ].join('|');

    if (visualKey !== lastVisualFilterKey) {
      lastVisualFilterKey = visualKey;
      if (cssVarsKey !== lastCssVarsKey) {
        lastCssVarsKey = cssVarsKey;
        var varsCss =
          ':root, html.md3e-glass-active, #md3e-bg-stage {\n' +
          '  --md3e-bg-blur: ' + blurPx + 'px !important;\n' +
          '  --md3e-bg-overscale: ' + overscale + ' !important;\n' +
          '  --md3e-bg-brightness: ' + brightnessStr + ' !important;\n' +
          '  --md3e-bg-saturate: ' + saturateStr + ' !important;\n' +
          '  --md3e-aurora-brightness: ' + auroraBriStr + ' !important;\n' +
          '  --md3e-aurora-contrast: ' + auroraConStr + ' !important;\n' +
          '  --md3e-aurora-filter: ' + auroraFilterStr + ' !important;\n' +
          '  --md3e-player-bg-brightness: ' + playerBriStr + ' !important;\n' +
          '  --md3e-player-bg-contrast: ' + playerConStr + ' !important;\n' +
          '  --md3e-player-bg-filter: ' + playerFilterStr + ' !important;\n' +
          '  --md3e-player-scrim-inner: ' + playerScrimInner + ' !important;\n' +
          '  --md3e-player-scrim-outer: ' + playerScrimOuter + ' !important;\n' +
          '  --md3e-bg-fit: ' + cfg.bgFit + ' !important;\n' +
          '  --md3e-bg-pos: ' + bgPosStr + ' !important;\n' +
          '  --md3e-scrim-opacity: ' + scrimAlphaStr + ' !important;\n' +
          '  --md3e-scrim-rgb: ' + scrimRgbStr + ' !important;\n' +
          '  --md3e-sidebar-frost-img: ' + sidebarFrostVal + ' !important;\n' +
          '}';
        var bgVarsEl = ensureBgVarsStyleEl();
        if (bgVarsEl.textContent !== varsCss) {
          bgVarsEl.textContent = varsCss;
        }
      }

      scrimEl.classList.remove('scrim-solid', 'scrim-tonal', 'scrim-vignette');
      scrimEl.classList.add('scrim-' + cfg.bgScrimStyle);

      document.body.classList.toggle('md3e-bg-kenburns', Boolean(cfg.bgKenBurns) && cfg.motionIntensity !== 'reduced');
      parallaxEnabled = Boolean(cfg.bgParallax && cfg.motionIntensity === 'expressive');
      syncParallaxListeners();
      if (!parallaxEnabled) {
        if (layerA) layerA.style.transform = '';
        if (layerB) layerB.style.transform = '';
      }
      if (mainFluidEngine) mainFluidEngine.markDirty();
      if (playerFluidEngine) playerFluidEngine.markDirty();
      syncAuroraAnimationState();
    }

    // During live slider adjustments, restore unbaked image for instant feedback then debounced re-bake
    var expectedKey = currentUrl ? (currentUrl + '|' + cfg.bgBlur + '|' + cfg.bgBrightness + '|' + cfg.bgSaturate + '|' + Boolean(cfg.bgKenBurns || cfg.bgParallax)) : '';
    var needsMainBake = Boolean(currentUrl && expectedKey !== lastBakeKey);
    var needsSidebarBake = Boolean(canUseSidebarBake(cfg) && buildSidebarBakeKey(currentUrl, cfg) !== lastSidebarBakeKey);

    if ((needsMainBake || needsSidebarBake) && activeSourceImg && activeSourceUrl === currentUrl) {
      if (needsMainBake) {
        var activeLayer = activeLayerIndex === 0 ? layerA : layerB;
        setLayerBackground(activeLayer, activeSourceUrl, false);
        scheduleBake(cfg);
      }
      if (needsSidebarBake) {
        scheduleSidebarBake(cfg);
      }
    } else if ((needsMainBake || needsSidebarBake) && currentUrl && !activeSourceImg) {
      var reloadUrl = currentUrl;
      var reloadImg = new Image();
      if (!reloadUrl.startsWith('blob:') && !reloadUrl.startsWith('data:')) {
        reloadImg.crossOrigin = 'anonymous';
      }
      reloadImg.onload = function () {
        if (currentUrl !== reloadUrl) return;
        activeSourceImg = reloadImg;
        activeSourceUrl = reloadUrl;
        var latestCfg = MD3E.Config.peek ? MD3E.Config.peek() : cfg;
        var latestExpected = reloadUrl + '|' + latestCfg.bgBlur + '|' + latestCfg.bgBrightness + '|' + latestCfg.bgSaturate + '|' + Boolean(latestCfg.bgKenBurns || latestCfg.bgParallax);
        if (latestExpected !== lastBakeKey) {
          scheduleBake(latestCfg);
        }
        scheduleSidebarBake(latestCfg);
      };
      reloadImg.src = reloadUrl;
    } else if (!canUseSidebarBake(cfg) && bakedSidebarUrl) {
      revokeSidebarBakedUrl();
      applySidebarFrostVar('');
    }
  }

  async function syncFromConfig(cfg, coverUrl) {
    ensureStage();
    applyVisualFilters(cfg);

    if (cfg.bgMode === 'aurora') {
      crossfadeToUrl('', cfg);
      return;
    }

    if (cfg.bgMode === 'cover') {
      crossfadeToUrl(coverUrl || '', cfg);
      return;
    }

    if (cfg.bgMode === 'url') {
      crossfadeToUrl(cfg.bgUrl || '', cfg);
      return;
    }

    if (cfg.bgMode === 'custom') {
      var gallery = loadGalleryMeta();
      var chosen = null;
      for (var i = 0; i < gallery.length; i++) {
        if (gallery[i].id === cfg.bgCustomId) {
          chosen = gallery[i];
          break;
        }
      }
      if (!chosen && gallery.length > 0) chosen = gallery[0];
      if (!chosen) {
        crossfadeToUrl('', cfg);
        return;
      }
      var blobUrl = await resolveWallpaperBlobUrl(chosen);
      crossfadeToUrl(blobUrl || '', cfg);
    }
  }

  function onParallaxResize() {
    parallaxWinW = window.innerWidth || 1;
    parallaxWinH = window.innerHeight || 1;
  }

  function onParallaxPointerMove(ev) {
    if (!parallaxEnabled || document.hidden || !currentUrl || document.body.classList.contains('md3e-vinyl-open')) return;
    var nx = (ev.clientX / parallaxWinW - 0.5) * -18;
    var ny = (ev.clientY / parallaxWinH - 0.5) * -12;
    if (Math.abs(nx - lastCommittedPx) < 0.35 && Math.abs(ny - lastCommittedPy) < 0.35) return;
    targetPx = nx;
    targetPy = ny;
    if (parallaxRaf === null) {
      parallaxRaf = requestAnimationFrame(function () {
        parallaxRaf = null;
        var now = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
        var curCfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
        var minStep = curCfg.perfBoost ? 48 : 32;
        if (now - lastParallaxAt < minStep) return;
        lastParallaxAt = now;
        lastCommittedPx = targetPx;
        lastCommittedPy = targetPy;
        var activeL = (layerA && layerA.classList.contains('is-active')) ? layerA : layerB;
        var isBaked = Boolean(activeL && activeL.classList.contains('is-baked'));
        var overscale = isBaked ? '1.04' : (1.04 + curCfg.bgBlur * 0.0036).toFixed(3);
        var tf = 'translate3d(' + targetPx.toFixed(1) + 'px, ' + targetPy.toFixed(1) + 'px, 0) scale(' + overscale + ')';
        if (layerA && layerA.classList.contains('is-active')) layerA.style.transform = tf;
        if (layerB && layerB.classList.contains('is-active')) layerB.style.transform = tf;
      });
    }
  }

  function syncParallaxListeners() {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    if (parallaxEnabled && !parallaxBound) {
      parallaxBound = true;
      onParallaxResize();
      window.addEventListener('resize', onParallaxResize, { passive: true });
      window.addEventListener('pointermove', onParallaxPointerMove, { passive: true });
    } else if (!parallaxEnabled && parallaxBound) {
      parallaxBound = false;
      if (typeof window.removeEventListener === 'function') {
        window.removeEventListener('resize', onParallaxResize);
        window.removeEventListener('pointermove', onParallaxPointerMove);
      }
      if (parallaxRaf !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(parallaxRaf);
        parallaxRaf = null;
      }
    }
  }

  function initParallax() {
    syncParallaxListeners();
  }

  function ensurePlayerStageBg() {
    var vinylContainer = document.querySelector('[class*="VinylPageContainer_"]') ||
      document.getElementById('page_pc_songplay') ||
      document.getElementById('vinyl-page-container');
    if (!vinylContainer) return null;

    playerBgEl = vinylContainer.querySelector('#md3e-player-bg');
    if (!playerBgEl) {
      playerBgEl = document.createElement('div');
      playerBgEl.id = 'md3e-player-bg';
      playerBgEl.innerHTML =
        '<div class="md3e-player-bg-layer is-a"></div>' +
        '<div class="md3e-player-bg-layer is-b"></div>' +
        '<div id="md3e-player-bg-aurora">' +
          '<div class="md3e-aurora-orb is-1"></div>' +
          '<div class="md3e-aurora-orb is-2"></div>' +
          '<div class="md3e-aurora-orb is-3"></div>' +
        '</div>' +
        '<canvas id="md3e-player-fluid" class="md3e-fluid-canvas" width="640" height="360"></canvas>' +
        '<div class="md3e-player-bg-scrim"></div>' +
        '<div class="md3e-bg-dither"></div>';
      if (vinylContainer.firstChild) {
        vinylContainer.insertBefore(playerBgEl, vinylContainer.firstChild);
      } else {
        vinylContainer.appendChild(playerBgEl);
      }
    } else {
      if (!playerBgEl.querySelector('#md3e-player-fluid') && typeof document.createElement === 'function') {
        var fEl = document.createElement('canvas');
        fEl.id = 'md3e-player-fluid';
        fEl.className = 'md3e-fluid-canvas';
        fEl.width = 640;
        fEl.height = 360;
        var dSibling = playerBgEl.querySelector('.md3e-bg-dither');
        playerBgEl.insertBefore(fEl, dSibling || null);
      }
      if (!playerBgEl.querySelector('.md3e-bg-dither')) {
        var dEl = document.createElement('div');
        dEl.className = 'md3e-bg-dither';
        playerBgEl.appendChild(dEl);
      }
    }
    playerLayerA = playerBgEl.querySelector('.md3e-player-bg-layer.is-a');
    playerLayerB = playerBgEl.querySelector('.md3e-player-bg-layer.is-b');
    playerAuroraElRef = playerBgEl.querySelector('#md3e-player-bg-aurora');
    playerFluidCanvas = playerBgEl.querySelector('#md3e-player-fluid');
    playerAuroraOrbs = playerAuroraElRef ? playerAuroraElRef.querySelectorAll('.md3e-aurora-orb') : [];
    if (!playerFluidEngine && playerFluidCanvas) {
      playerFluidEngine = createDualKawaseEngine(playerFluidCanvas, {
        onLost: function () {
          if (playerBgEl && playerBgEl.classList) playerBgEl.classList.remove('is-webgl-fluid');
          if (playerBgEl) attachDitherTile(playerBgEl.querySelector('.md3e-bg-dither'));
          syncAuroraAnimationState();
        },
        onRestored: function () {
          var curCfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
          var mode = (curCfg && curCfg.playerBgMode) || 'cover-mesh';
          var useFluid = Boolean(mode !== 'theme-bg' || !document.body.classList.contains('md3e-has-wallpaper'));
          if (playerBgEl && playerBgEl.classList) playerBgEl.classList.toggle('is-webgl-fluid', useFluid);
          if (lastPaletteCache) playerFluidEngine.setPalette(resolveDarkStagePalette(lastPaletteCache, curCfg), true);
          if (mode !== 'theme-bg' && lastPlayerFluidCoverUrl && playerCoverImgCache && playerCoverImgCache.has(lastPlayerFluidCoverUrl)) {
            playerFluidEngine.setCoverImage(playerCoverImgCache.get(lastPlayerFluidCoverUrl), true);
          }
          playerFluidEngine.markDirty();
          syncAuroraAnimationState();
        }
      });
      if (playerFluidEngine && playerFluidEngine.isReady() && lastPaletteCache && !playerFluidEngine.hasTexture()) {
        var initCfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
        playerFluidEngine.setPalette(resolveDarkStagePalette(lastPaletteCache, initCfg), true);
      }
    }
    if (!playerFluidEngine || !playerFluidEngine.isReady()) {
      attachDitherTile(playerBgEl.querySelector('.md3e-bg-dither'));
      applyBakedOrbTexturesToOrbs(playerAuroraOrbs);
    }
    return playerBgEl;
  }

  function toMeshThumbUrl(src) {
    if (!src) return '';
    return src
      .replace(/([?&])param=\d+y\d+/gi, '$1param=200y200')
      .replace(/([?&])thumbnail=\d+y\d+/gi, '$1thumbnail=200y200')
      .replace(/([?&])resize=\d+y\d+/gi, '$1resize=200y200');
  }

  function cachePlayerCoverImg(url, img) {
    if (!playerCoverImgCache || !url || !img) return;
    if (playerCoverImgCache.has(url)) {
      playerCoverImgCache.delete(url);
    } else if (playerCoverImgCache.size >= MAX_PLAYER_COVER_IMG_CACHE) {
      var oldest = playerCoverImgCache.keys().next().value;
      playerCoverImgCache.delete(oldest);
    }
    playerCoverImgCache.set(url, img);
  }

  function cachePlayerMesh(cacheKey, bakedUrl) {
    if (!playerMeshCache || !cacheKey || !bakedUrl) return;
    if (playerMeshCache.has(cacheKey)) {
      playerMeshCache.delete(cacheKey);
    } else if (playerMeshCache.size >= MAX_PLAYER_MESH_CACHE) {
      var oldestKey = playerMeshCache.keys().next().value;
      var oldVal = playerMeshCache.get(oldestKey);
      playerMeshCache.delete(oldestKey);
      if (oldVal && oldVal.indexOf('blob:') === 0) {
        try { URL.revokeObjectURL(oldVal); } catch (e) {}
      }
    }
    playerMeshCache.set(cacheKey, bakedUrl);
  }

  function boxBlur1D(src, dst, w, h, radius, horizontal) {
    var rad = Math.max(1, radius | 0);
    var winSize = rad * 2 + 1;
    var inv = 1 / winSize;
    if (horizontal) {
      for (var y = 0; y < h; y++) {
        var off = y * w;
        var sum = src[off] * (rad + 1);
        for (var k = 1; k <= rad; k++) {
          sum += src[off + (k < w ? k : w - 1)];
        }
        for (var x = 0; x < w; x++) {
          dst[off + x] = sum * inv;
          var outX = x - rad;
          var inX = x + rad + 1;
          sum -= src[off + (outX > 0 ? outX : 0)];
          sum += src[off + (inX < w ? inX : w - 1)];
        }
      }
    } else {
      for (var cx = 0; cx < w; cx++) {
        var vsum = src[cx] * (rad + 1);
        for (var vk = 1; vk <= rad; vk++) {
          vsum += src[(vk < h ? vk : h - 1) * w + cx];
        }
        for (var cy = 0; cy < h; cy++) {
          dst[cy * w + cx] = vsum * inv;
          var outY = cy - rad;
          var inY = cy + rad + 1;
          vsum -= src[(outY > 0 ? outY : 0) * w + cx];
          vsum += src[(inY < h ? inY : h - 1) * w + cx];
        }
      }
    }
  }

  function bakeFloatGaussianMesh(img, outW, outH, scrimVal) {
    if (!img || !img.complete || !(img.naturalWidth > 0)) return Promise.resolve(null);
    var sw = 96;
    var sh = 60;
    if (!floatSampleCanvas) {
      floatSampleCanvas = document.createElement('canvas');
    }
    floatSampleCanvas.width = sw;
    floatSampleCanvas.height = sh;
    var sCtx = floatSampleCanvas.getContext('2d');
    if (!sCtx) {
      shrinkCanvas(floatSampleCanvas);
      return Promise.resolve(null);
    }

    var srcBytes;
    try {
      sCtx.fillStyle = '#0d0d14';
      sCtx.fillRect(0, 0, sw, sh);
      sCtx.imageSmoothingEnabled = true;
      sCtx.imageSmoothingQuality = 'high';
      var padX = sw * 0.16;
      var padY = sh * 0.16;
      var coverW = sw + padX * 2;
      var coverH = sh + padY * 2;
      var natW = img.naturalWidth || sw;
      var natH = img.naturalHeight || sh;
      var fitScale = Math.max(coverW / natW, coverH / natH);
      var dw = natW * fitScale;
      var dh = natH * fitScale;
      sCtx.drawImage(img, (sw - dw) * 0.5, (sh - dh) * 0.5, dw, dh);
      srcBytes = sCtx.getImageData(0, 0, sw, sh).data;
    } catch (e) {
      shrinkCanvas(floatSampleCanvas);
      return Promise.resolve(null);
    }
    shrinkCanvas(floatSampleCanvas);

    var n = sw * sh;
    if (!floatBlurBufR || floatBlurBufR.length !== n) {
      floatBlurBufR = new Float32Array(n);
      floatBlurBufG = new Float32Array(n);
      floatBlurBufB = new Float32Array(n);
      floatBlurTmpR = new Float32Array(n);
      floatBlurTmpG = new Float32Array(n);
      floatBlurTmpB = new Float32Array(n);
    }
    for (var i = 0; i < n; i++) {
      var p = i * 4;
      floatBlurBufR[i] = srcBytes[p];
      floatBlurBufG[i] = srcBytes[p + 1];
      floatBlurBufB[i] = srcBytes[p + 2];
    }

    var blurRadX = 11;
    var blurRadY = 8;
    for (var pass = 0; pass < 4; pass++) {
      boxBlur1D(floatBlurBufR, floatBlurTmpR, sw, sh, blurRadX, true);
      boxBlur1D(floatBlurTmpR, floatBlurBufR, sw, sh, blurRadY, false);
      boxBlur1D(floatBlurBufG, floatBlurTmpG, sw, sh, blurRadX, true);
      boxBlur1D(floatBlurTmpG, floatBlurBufG, sw, sh, blurRadY, false);
      boxBlur1D(floatBlurBufB, floatBlurTmpB, sw, sh, blurRadX, true);
      boxBlur1D(floatBlurTmpB, floatBlurBufB, sw, sh, blurRadY, false);
    }

    var bri = 0.82;
    var sat = 1.68;
    for (var k = 0; k < n; k++) {
      var r = floatBlurBufR[k];
      var g = floatBlurBufG[k];
      var b = floatBlurBufB[k];
      var luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = (luma + (r - luma) * sat) * bri;
      g = (luma + (g - luma) * sat) * bri;
      b = (luma + (b - luma) * sat) * bri;
      floatBlurBufR[k] = r < 0 ? 0 : (r > 255 ? 255 : r);
      floatBlurBufG[k] = g < 0 ? 0 : (g > 255 ? 255 : g);
      floatBlurBufB[k] = b < 0 ? 0 : (b > 255 ? 255 : b);
    }

    var sizeW = outW || 384;
    var sizeH = outH || 240;
    if (!playerMeshCanvas) {
      playerMeshCanvas = document.createElement('canvas');
    }
    playerMeshCanvas.width = sizeW;
    playerMeshCanvas.height = sizeH;
    var canvas = playerMeshCanvas;
    var ctx = canvas.getContext('2d');
    if (!ctx || typeof ctx.createImageData !== 'function') {
      shrinkCanvas(playerMeshCanvas);
      return Promise.resolve(null);
    }

    var sv = typeof scrimVal === 'number' ? scrimVal : 0.38;
    var innerA = sv * 0.34;
    var outerA = Math.min(0.90, sv * 1.05);
    var deltaA = outerA - innerA;

    var outImg = ctx.createImageData(sizeW, sizeH);
    var outData = outImg.data;
    var scaleX = (sw - 1) / Math.max(1, sizeW - 1);
    var scaleY = (sh - 1) / Math.max(1, sizeH - 1);
    var invWm1 = 1 / Math.max(1, sizeW - 1);
    var invHm1 = 1 / Math.max(1, sizeH - 1);
    for (var oy = 0; oy < sizeH; oy++) {
      var sy = oy * scaleY;
      var y0 = sy | 0;
      var y1 = y0 + 1 < sh ? y0 + 1 : y0;
      var fy = sy - y0;
      var fy0 = 1 - fy;
      var row0 = y0 * sw;
      var row1 = y1 * sw;
      var outRow = oy * sizeW;
      var ny = (oy * invHm1 - 0.45) / 0.55;
      var ny2 = ny * ny;
      for (var ox = 0; ox < sizeW; ox++) {
        var sx = ox * scaleX;
        var x0 = sx | 0;
        var x1 = x0 + 1 < sw ? x0 + 1 : x0;
        var fx = sx - x0;
        var fx0 = 1 - fx;

        var w00 = fx0 * fy0;
        var w10 = fx * fy0;
        var w01 = fx0 * fy;
        var w11 = fx * fy;

        var i00 = row0 + x0;
        var i10 = row0 + x1;
        var i01 = row1 + x0;
        var i11 = row1 + x1;

        var fr = floatBlurBufR[i00] * w00 + floatBlurBufR[i10] * w10 + floatBlurBufR[i01] * w01 + floatBlurBufR[i11] * w11;
        var fg = floatBlurBufG[i00] * w00 + floatBlurBufG[i10] * w10 + floatBlurBufG[i01] * w01 + floatBlurBufG[i11] * w11;
        var fb = floatBlurBufB[i00] * w00 + floatBlurBufB[i10] * w10 + floatBlurBufB[i01] * w01 + floatBlurBufB[i11] * w11;

        var nx = (ox * invWm1 - 0.32) / 0.68;
        var d2 = nx * nx + ny2;
        var vigT = d2 >= 1 ? 1 : Math.sqrt(d2);
        vigT = vigT * vigT * (3 - 2 * vigT);
        var vigMul = 1 - (innerA + deltaA * vigT);

        var d = (ign(ox, oy) - ign(ox + 17, oy + 31)) * 0.85;
        var rr = Math.round(fr * vigMul + d);
        var gg = Math.round(fg * vigMul + d);
        var bb = Math.round(fb * vigMul + d);
        var op = (outRow + ox) * 4;
        outData[op] = rr < 0 ? 0 : (rr > 255 ? 255 : rr);
        outData[op + 1] = gg < 0 ? 0 : (gg > 255 ? 255 : gg);
        outData[op + 2] = bb < 0 ? 0 : (bb > 255 ? 255 : bb);
        outData[op + 3] = 255;
      }
    }
    ctx.putImageData(outImg, 0, 0);

    return new Promise(function (resolve) {
      try {
        if (typeof canvas.toBlob === 'function') {
          canvas.toBlob(function (blob) {
            shrinkCanvas(playerMeshCanvas);
            resolve(blob && blob.size > 0 ? URL.createObjectURL(blob) : null);
          }, 'image/png');
        } else {
          var dataUrl = canvas.toDataURL('image/png');
          shrinkCanvas(playerMeshCanvas);
          resolve(dataUrl);
        }
      } catch (e) {
        shrinkCanvas(playerMeshCanvas);
        resolve(null);
      }
    });
  }

  function bakePlayerCoverMesh(img, cfg) {
    var scrimVal = (cfg && cfg.playerBgScrim != null ? Number(cfg.playerBgScrim) : 38) / 100;
    return bakeFloatGaussianMesh(img, 384, 240, scrimVal);
  }

  function clearPlayerLayerInstant(layer) {
    if (!layer) return;
    layer.style.transition = 'none';
    layer.classList.remove('is-active');
    layer.style.zIndex = '0';
    layer.style.backgroundImage = '';
    layer.style.transform = '';
    if (typeof layer.offsetWidth === 'number') void layer.offsetWidth;
    layer.style.transition = '';
  }

  function finalizePlayerTransition() {
    if (playerPrevHideTimer !== null) {
      clearTimeout(playerPrevHideTimer);
      playerPrevHideTimer = null;
    }
    if (playerIncomingIdx !== -1) {
      var oldStable = playerStableIdx === 0 ? playerLayerA : (playerStableIdx === 1 ? playerLayerB : null);
      var incomingLayer = playerIncomingIdx === 0 ? playerLayerA : playerLayerB;
      if (oldStable && oldStable !== incomingLayer) {
        clearPlayerLayerInstant(oldStable);
      }
      if (incomingLayer) {
        incomingLayer.style.zIndex = '0';
      }
      playerStableIdx = playerIncomingIdx;
      playerActiveIdx = playerIncomingIdx;
      playerIncomingIdx = -1;
    }
    if (playerQueuedUrl) {
      var nextQueued = playerQueuedUrl;
      playerQueuedUrl = '';
      swapPlayerBgLayer(nextQueued);
    }
  }

  function swapPlayerBgLayer(bgUrl) {
    if (!playerLayerA || !playerLayerB) return;
    if (!bgUrl) {
      ++playerSwapSeq;
      if (playerPrevHideTimer !== null) {
        clearTimeout(playerPrevHideTimer);
        playerPrevHideTimer = null;
      }
      playerQueuedUrl = '';
      playerStableIdx = -1;
      playerIncomingIdx = -1;
      currentPlayerRenderedUrl = '';
      clearPlayerLayerInstant(playerLayerA);
      clearPlayerLayerInstant(playerLayerB);
      return;
    }
    if (bgUrl === currentPlayerRenderedUrl && playerIncomingIdx === -1) return;

    if (playerIncomingIdx !== -1) {
      playerQueuedUrl = bgUrl;
      var elapsed = nowPerf() - playerSwapStartAt;
      if (elapsed >= 420) {
        finalizePlayerTransition();
      } else if (playerPrevHideTimer !== null) {
        clearTimeout(playerPrevHideTimer);
        var waitMs = Math.max(120, Math.round(440 - elapsed));
        var activeSeq = playerSwapSeq;
        playerPrevHideTimer = setTimeout(function () {
          playerPrevHideTimer = null;
          if (activeSeq !== playerSwapSeq) return;
          finalizePlayerTransition();
        }, waitMs);
        if (playerPrevHideTimer && typeof playerPrevHideTimer.unref === 'function') {
          playerPrevHideTimer.unref();
        }
      }
      return;
    }

    var seq = ++playerSwapSeq;
    preDecodeImageUrl(bgUrl).then(function () {
      if (seq !== playerSwapSeq || !playerLayerA || !playerLayerB) return;
      var safeUrl = 'url("' + bgUrl.replace(/"/g, '\\"') + '")';
      var stableLayer = playerStableIdx === 0 ? playerLayerA : (playerStableIdx === 1 ? playerLayerB : null);
      var hasStable = Boolean(stableLayer && stableLayer.classList.contains('is-active') && stableLayer.style.backgroundImage);

      if (!hasStable) {
        clearPlayerLayerInstant(playerLayerB);
        playerLayerA.style.transition = 'none';
        playerLayerA.style.zIndex = '0';
        playerLayerA.style.backgroundImage = safeUrl;
        playerLayerA.classList.add('is-active');
        if (typeof playerLayerA.offsetWidth === 'number') void playerLayerA.offsetWidth;
        playerLayerA.style.transition = '';
        playerStableIdx = 0;
        playerActiveIdx = 0;
        playerIncomingIdx = -1;
        currentPlayerRenderedUrl = bgUrl;
        return;
      }

      var nextIdx = playerStableIdx === 0 ? 1 : 0;
      var nextLayer = nextIdx === 0 ? playerLayerA : playerLayerB;
      stableLayer.style.zIndex = '0';
      nextLayer.style.transition = 'none';
      nextLayer.classList.remove('is-active');
      nextLayer.style.zIndex = '1';
      nextLayer.style.backgroundImage = safeUrl;
      if (stableLayer.style.transform) {
        nextLayer.style.transform = stableLayer.style.transform;
      }
      if (typeof nextLayer.offsetWidth === 'number') void nextLayer.offsetWidth;
      nextLayer.style.transition = '';

      var commitFade = function () {
        if (seq !== playerSwapSeq) return;
        nextLayer.classList.add('is-active');
        playerIncomingIdx = nextIdx;
        playerActiveIdx = nextIdx;
        playerSwapStartAt = nowPerf();
        currentPlayerRenderedUrl = bgUrl;
        playerPrevHideTimer = setTimeout(function () {
          playerPrevHideTimer = null;
          if (seq !== playerSwapSeq) return;
          finalizePlayerTransition();
        }, 720);
        if (playerPrevHideTimer && typeof playerPrevHideTimer.unref === 'function') {
          playerPrevHideTimer.unref();
        }
      };
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(function () {
          if (seq !== playerSwapSeq) return;
          requestAnimationFrame(commitFade);
        });
      } else {
        commitFade();
      }
    });
  }

  function isPlayerCustomBgAllowed(cfg) {
    var c = cfg || (MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get());
    if (!c || !c.vinylGlass || c.playerCustomBg === false) return false;
    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      if (document.body.classList.contains('md3e-player-bg-native') ||
          document.body.classList.contains('md3e-player-native-bg-yield')) {
        return false;
      }
    }
    return true;
  }

  function syncPlayerStageBackground(coverUrl, cfg, thumbImg) {
    if (document.body.classList.contains('rnp-lyric-page-open')) {
      return;
    }
    if (!cfg || !cfg.vinylGlass || !isPlayerCustomBgAllowed(cfg)) {
      pendingPlayerBg = null;
      if (playerFluidEngine && typeof playerFluidEngine.destroy === 'function') {
        playerFluidEngine.destroy();
        playerFluidEngine = null;
      }
      if (playerFluidCanvas && playerFluidCanvas.parentNode) {
        playerFluidCanvas.parentNode.removeChild(playerFluidCanvas);
      }
      playerFluidCanvas = null;
      if (playerBgEl && playerBgEl.style) {
        playerBgEl.style.display = 'none';
      }
      syncAuroraAnimationState();
      return;
    }
    var isVinylVisible = !document.body.classList.contains('md3e-stage-keepalive-hidden') &&
      (document.body.classList.contains('md3e-vinyl-open') || document.body.classList.contains('vinyl-mode'));
    if (!isVinylVisible) {
      pendingPlayerBg = { coverUrl: coverUrl, cfg: cfg, thumbImg: thumbImg || null };
      return;
    }
    pendingPlayerBg = null;

    var host = ensurePlayerStageBg();
    if (!host) return;
    if (host.style && host.style.display === 'none') {
      host.style.display = '';
    }

    var mode = cfg.playerBgMode || 'cover-mesh';
    host.classList.remove('is-theme-transparent');
    host.classList.toggle('is-cover-mesh', mode !== 'theme-bg');
    var hasWallpaper = document.body.classList.contains('md3e-has-wallpaper');
    var themeAuroraFluid = Boolean(mode === 'theme-bg' && !hasWallpaper);
    var useFluid = Boolean((mode !== 'theme-bg' || themeAuroraFluid) && playerFluidEngine && playerFluidEngine.isReady());
    host.classList.toggle('is-webgl-fluid', useFluid);

    if (mode === 'theme-bg') {
      if (useFluid) {
        if (lastPaletteCache) {
          playerFluidEngine.setPalette(resolveDarkStagePalette(lastPaletteCache, cfg), !playerFluidEngine.hasTexture());
        }
        syncAuroraAnimationState();
        return;
      }
      var themeUrl = bakedObjectUrl || currentUrl || '';
      var themeKey = 'theme|' + themeUrl;
      if (themeKey === lastPlayerKey) return;
      if (playerBakeTimer !== null) {
        clearTimeout(playerBakeTimer);
        playerBakeTimer = null;
      }
      lastPlayerKey = themeKey;
      swapPlayerBgLayer(themeUrl);
      syncAuroraAnimationState();
      return;
    }

    clearPlayerAuroraRestoreTimer();
    if (playerAuroraElRef) setAuroraSwapping(playerAuroraElRef, false);

    if (useFluid) {
      if (coverUrl === lastPlayerFluidCoverUrl && (!coverUrl || playerFluidEngine.hasCover())) {
        playerFluidEngine.markDirty();
        syncAuroraAnimationState();
        return;
      }
      if (playerBakeTimer !== null) {
        clearTimeout(playerBakeTimer);
        playerBakeTimer = null;
      }
      lastPlayerFluidCoverUrl = coverUrl || '';
      if (!coverUrl) {
        playerFluidEngine.clearCoverFlag();
        if (lastPaletteCache) playerFluidEngine.setPalette(resolveDarkStagePalette(lastPaletteCache, cfg), !playerFluidEngine.hasTexture());
        syncAuroraAnimationState();
        return;
      }

      if (!playerFluidEngine.hasTexture() && lastPaletteCache) {
        playerFluidEngine.setPalette(resolveDarkStagePalette(lastPaletteCache, cfg), true);
      }

      var commitFluidCoverImg = function (imgEl, cacheKeyUrl) {
        if (!imgEl || !playerFluidEngine || !playerFluidEngine.isReady()) return false;
        var ok = playerFluidEngine.setCoverImage(imgEl, !playerFluidEngine.hasCover());
        if (ok) {
          if (cacheKeyUrl) cachePlayerCoverImg(cacheKeyUrl, imgEl);
          syncAuroraAnimationState();
        }
        return ok;
      };

      var cachedCoverImg = playerCoverImgCache && playerCoverImgCache.get(coverUrl);
      if (cachedCoverImg && commitFluidCoverImg(cachedCoverImg, null)) {
        return;
      }

      var isInlineFluidCover = coverUrl.indexOf('blob:') === 0 || coverUrl.indexOf('data:') === 0;
      if (isInlineFluidCover && thumbImg && thumbImg.complete && thumbImg.naturalWidth > 0 &&
          (thumbImg.currentSrc === coverUrl || thumbImg.src === coverUrl) &&
          commitFluidCoverImg(thumbImg, coverUrl)) {
        return;
      }

      var activeFluidUrl = coverUrl;
      function fetchFluidCover(srcUrl, allowDirectRetry) {
        var img = new Image();
        img.decoding = 'async';
        if (!srcUrl.startsWith('blob:') && !srcUrl.startsWith('data:')) {
          img.crossOrigin = 'anonymous';
        }
        img.onload = function () {
          if (lastPlayerFluidCoverUrl !== activeFluidUrl) return;
          var finishDecode = function () {
            if (lastPlayerFluidCoverUrl !== activeFluidUrl) return;
            if (!commitFluidCoverImg(img, activeFluidUrl)) {
              if (allowDirectRetry && srcUrl !== activeFluidUrl) {
                fetchFluidCover(activeFluidUrl, false);
              } else if (lastPaletteCache) {
                playerFluidEngine.clearCoverFlag();
                playerFluidEngine.setPalette(resolveDarkStagePalette(lastPaletteCache, cfg), !playerFluidEngine.hasTexture());
                syncAuroraAnimationState();
              }
            }
          };
          if (typeof img.decode === 'function') {
            img.decode().then(finishDecode, finishDecode);
          } else {
            finishDecode();
          }
        };
        img.onerror = function () {
          if (lastPlayerFluidCoverUrl !== activeFluidUrl) return;
          if (allowDirectRetry && srcUrl !== activeFluidUrl) {
            fetchFluidCover(activeFluidUrl, false);
          } else if (lastPaletteCache) {
            playerFluidEngine.clearCoverFlag();
            playerFluidEngine.setPalette(resolveDarkStagePalette(lastPaletteCache, cfg), !playerFluidEngine.hasTexture());
            syncAuroraAnimationState();
          }
        };
        img.src = srcUrl;
      }

      playerBakeTimer = setTimeout(function () {
        playerBakeTimer = null;
        if (lastPlayerFluidCoverUrl !== activeFluidUrl) return;
        fetchFluidCover(toMeshThumbUrl(activeFluidUrl), true);
      }, 24);
      if (playerBakeTimer && typeof playerBakeTimer.unref === 'function') {
        playerBakeTimer.unref();
      }
      return;
    }

    var scrimKey = cfg.playerBgScrim != null ? Math.round(Number(cfg.playerBgScrim)) : 38;
    var coverKey = 'cover|' + scrimKey + '|' + (coverUrl || '');
    if (coverKey === lastPlayerKey) return;
    if (playerBakeTimer !== null) {
      clearTimeout(playerBakeTimer);
      playerBakeTimer = null;
    }
    lastPlayerKey = coverKey;

    if (!coverUrl) {
      swapPlayerBgLayer('');
      return;
    }

    var cachedMesh = playerMeshCache && playerMeshCache.get(coverKey);
    if (cachedMesh) {
      swapPlayerBgLayer(cachedMesh);
      return;
    }

    function fallbackFetchAndBake(srcUrl, allowDirectRetry) {
      var img = new Image();
      img.decoding = 'async';
      if (!srcUrl.startsWith('blob:') && !srcUrl.startsWith('data:')) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = function () {
        if (lastPlayerKey !== coverKey) return;
        bakePlayerCoverMesh(img, cfg).then(function (baked) {
          if (lastPlayerKey !== coverKey) return;
          if (baked) {
            cachePlayerMesh(coverKey, baked);
            playerBakedUrl = baked;
            swapPlayerBgLayer(baked);
          } else if (allowDirectRetry && srcUrl !== coverUrl) {
            fallbackFetchAndBake(coverUrl, false);
          }
        });
      };
      img.onerror = function () {
        if (lastPlayerKey !== coverKey) return;
        if (allowDirectRetry && srcUrl !== coverUrl) {
          fallbackFetchAndBake(coverUrl, false);
        }
      };
      img.src = srcUrl;
    }

    var isInlineCover = coverUrl.indexOf('blob:') === 0 || coverUrl.indexOf('data:') === 0;
    var thumbMatchesCover = Boolean(
      isInlineCover &&
      thumbImg &&
      thumbImg.complete &&
      thumbImg.naturalWidth > 0 &&
      (thumbImg.currentSrc === coverUrl || thumbImg.src === coverUrl)
    );

    playerBakeTimer = setTimeout(function () {
      playerBakeTimer = null;
      if (lastPlayerKey !== coverKey) return;
      if (thumbMatchesCover) {
        bakePlayerCoverMesh(thumbImg, cfg).then(function (baked) {
          if (lastPlayerKey !== coverKey) return;
          if (baked) {
            cachePlayerMesh(coverKey, baked);
            playerBakedUrl = baked;
            swapPlayerBgLayer(baked);
          } else {
            fallbackFetchAndBake(toMeshThumbUrl(coverUrl), true);
          }
        });
        return;
      }
      fallbackFetchAndBake(toMeshThumbUrl(coverUrl), true);
    }, 60);
    if (playerBakeTimer && typeof playerBakeTimer.unref === 'function') {
      playerBakeTimer.unref();
    }
  }

  function flushPendingPlayerBg() {
    if (!pendingPlayerBg) return;
    var p = pendingPlayerBg;
    pendingPlayerBg = null;
    syncPlayerStageBackground(p.coverUrl, p.cfg, p.thumbImg);
    syncAuroraAnimationState();
  }

  function resetAuroraOrbs(orbs) {
    if (!orbs || !orbs.length) return;
    for (var i = 0; i < orbs.length; i++) {
      orbs[i].classList.remove('is-gpu-scaled');
      orbs[i].style.transform = 'translate3d(0, 0, 0) scale(1)';
      orbs[i].style.opacity = '';
    }
  }

  function setOrbsGpuScaled(orbs, enabled) {
    if (!orbs || !orbs.length) return;
    var flag = Boolean(enabled);
    for (var i = 0; i < orbs.length; i++) {
      if (orbs[i].classList.contains('is-gpu-scaled') !== flag) {
        orbs[i].classList.toggle('is-gpu-scaled', flag);
      }
    }
  }

  function clearAuroraTimers() {
    if (auroraRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(auroraRafId);
    }
    auroraRafId = null;
    if (auroraTimerId !== null) {
      clearTimeout(auroraTimerId);
      auroraTimerId = null;
    }
  }

  function scheduleAuroraFrame(delayMs) {
    clearAuroraTimers();
    if (delayMs >= 24) {
      var wait = Math.max(8, Math.round(delayMs - 8));
      auroraTimerId = setTimeout(function () {
        auroraTimerId = null;
        if (typeof requestAnimationFrame === 'function') {
          auroraRafId = requestAnimationFrame(auroraStep);
        }
      }, wait);
      if (auroraTimerId && typeof auroraTimerId.unref === 'function') auroraTimerId.unref();
    } else if (typeof requestAnimationFrame === 'function') {
      auroraRafId = requestAnimationFrame(auroraStep);
    }
  }

  function isPlaybackActiveNow() {
    if (isPlaybackActive !== null) return isPlaybackActive;
    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      return document.body.classList.contains('md3e-is-playing') ||
        document.body.classList.contains('md3e-demo-playing');
    }
    return true;
  }

  function updateTrackTempoSeed(seedStr) {
    audioProbeMisses = 0;
    if (!seedStr) return;
    var hash = 0;
    for (var i = 0; i < seedStr.length; i++) {
      hash = ((hash * 31) + seedStr.charCodeAt(i)) & 0x7fffffff;
    }
    trackTempoBpm = 94 + (hash % 31);
  }

  function probeRealAudioSource() {
    var tNow = nowPerf();
    var backoffMs = audioProbeMisses >= 3 ? 30000 : (audioProbeMisses >= 1 ? 5000 : 1500);
    if (tNow - lastAudioProbePerf < backoffMs) return Boolean(audioAnalyser);
    lastAudioProbePerf = tNow;

    if (typeof window !== 'undefined') {
      var extAnalyser = window.__md3eAudioAnalyser ||
        (window.LibFrontendPlay && window.LibFrontendPlay.analyser);
      if (extAnalyser && typeof extAnalyser.getByteFrequencyData === 'function') {
        audioAnalyser = extAnalyser;
        audioProbeMisses = 0;
        if (!audioFreqBuf || audioFreqBuf.length !== (extAnalyser.frequencyBinCount || 128)) {
          audioFreqBuf = new Uint8Array(extAnalyser.frequencyBinCount || 128);
        }
        return true;
      }
    }

    if (typeof document === 'undefined' || typeof window === 'undefined') {
      audioProbeMisses++;
      return false;
    }
    var AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (typeof AudioCtx !== 'function') {
      audioProbeMisses++;
      return false;
    }

    try {
      var mediaEls = document.querySelectorAll('audio, video');
      var activeEl = null;
      for (var i = 0; i < mediaEls.length; i++) {
        var el = mediaEls[i];
        if (el && !el.paused && el.readyState >= 2) {
          activeEl = el;
          break;
        }
      }
      if (!activeEl) {
        if (!audioAnalyser) audioProbeMisses++;
        return Boolean(audioAnalyser);
      }
      if (connectedAudioEls && connectedAudioEls.has(activeEl)) {
        if (audioCtx && audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
          audioCtx.resume().catch(function () {});
        }
        audioProbeMisses = 0;
        return Boolean(audioAnalyser);
      }
      if (!audioCtx) audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        audioCtx.resume().catch(function () {});
      }
      if (!audioAnalyser && typeof audioCtx.createAnalyser === 'function') {
        audioAnalyser = audioCtx.createAnalyser();
        audioAnalyser.fftSize = 256;
        audioAnalyser.smoothingTimeConstant = 0.78;
        audioFreqBuf = new Uint8Array(audioAnalyser.frequencyBinCount);
      }
      if (audioAnalyser && typeof audioCtx.createMediaElementSource === 'function') {
        var srcNode = audioCtx.createMediaElementSource(activeEl);
        srcNode.connect(audioAnalyser);
        audioAnalyser.connect(audioCtx.destination);
        if (connectedAudioEls) connectedAudioEls.add(activeEl);
        audioProbeMisses = 0;
        return true;
      }
    } catch (e) {}
    if (!audioAnalyser) audioProbeMisses++;
    return Boolean(audioAnalyser);
  }

  function pulseAudioImpulse(strength) {
    var s = Math.max(0, Math.min(1, Number(strength) || 0));
    if (s <= 0) return;
    vocalImpulse = Math.min(1.0, Math.max(vocalImpulse, vocalImpulse * 0.35 + s * 0.75));
  }

  function sampleAudioEnergy(now, dtSec, cfg) {
    var safeDt = Math.max(0.008, Math.min(0.2, Number(dtSec) || 0.033));
    if (!cfg || !cfg.bgAudioReactive || cfg.motionIntensity === 'reduced' || !isPlaybackActiveNow()) {
      audioPulseSmoothed *= Math.exp(-safeDt * 8);
      vocalImpulse *= Math.exp(-safeDt * 7);
      if (audioPulseSmoothed < 0.002) audioPulseSmoothed = 0;
      if (vocalImpulse < 0.002) vocalImpulse = 0;
      if (audioReactiveMode !== 'off' && (!cfg || !cfg.bgAudioReactive)) {
        audioReactiveMode = 'off';
      }
      return audioPulseSmoothed;
    }

    var rawEnergy = 0;
    var gotFft = false;
    if (audioAnalyser && audioFreqBuf) {
      try {
        audioAnalyser.getByteFrequencyData(audioFreqBuf);
        var bassSum = 0;
        var bassBins = Math.min(6, audioFreqBuf.length);
        for (var b = 1; b < bassBins; b++) {
          bassSum += audioFreqBuf[b];
        }
        var midSum = 0;
        var midEnd = Math.min(26, audioFreqBuf.length);
        for (var m = bassBins; m < midEnd; m++) {
          midSum += audioFreqBuf[m];
        }
        var bass = bassBins > 1 ? (bassSum / ((bassBins - 1) * 255)) : 0;
        var mid = midEnd > bassBins ? (midSum / ((midEnd - bassBins) * 255)) : 0;
        if (bass + mid > 0.015) {
          gotFft = true;
          audioReactiveMode = 'fft';
          audioBassAvg = audioBassAvg * 0.92 + bass * 0.08;
          var onset = Math.max(0, (bass - audioBassAvg * 1.04) * 2.4);
          rawEnergy = Math.min(1.25, bass * 0.75 + mid * 0.35 + onset);
        }
      } catch (e) {}
    }

    if (!gotFft) {
      probeRealAudioSource();
      audioReactiveMode = 'rhythm';
      var clockSec = (MD3E.LyricEngine && typeof MD3E.LyricEngine.getCurrentTimeMs === 'function')
        ? (MD3E.LyricEngine.getCurrentTimeMs() / 1000)
        : (playerAuroraPhase * 1.25);
      if (!Number.isFinite(clockSec) || clockSec <= 0) {
        clockSec = now / 1000;
      }
      var beatPhase = clockSec * (trackTempoBpm / 60) * Math.PI;
      var kick = Math.pow(Math.max(0, Math.sin(beatPhase)), 6) * 0.56;
      var groove = (0.5 + 0.5 * Math.sin(beatPhase * 0.5 + 0.4)) * 0.16;
      rawEnergy = Math.min(1.2, kick + groove + vocalImpulse * 0.62);
    }

    vocalImpulse *= Math.exp(-safeDt * 4.5);
    if (vocalImpulse < 0.002) vocalImpulse = 0;

    var intensity = Math.min(1.6, Math.max(0.2, (cfg.bgAudioIntensity != null ? Number(cfg.bgAudioIntensity) : 100) / 100));
    var targetEnergy = Math.min(1.35, rawEnergy * intensity);
    var rate = targetEnergy > audioPulseSmoothed ? 18 : 6.5;
    audioPulseSmoothed += (targetEnergy - audioPulseSmoothed) * Math.min(1, 1 - Math.exp(-safeDt * rate));
    return audioPulseSmoothed;
  }

  function applyCoverGlowAudioPulse(pulseStr) {
    if (pulseStr === lastAudioPulseStr) return;
    lastAudioPulseStr = pulseStr;
    if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return;
    if (!cachedCoverGlowEl || cachedCoverGlowEl.isConnected === false) {
      cachedCoverGlowEl = document.querySelector('.md3e-am-cover-glow');
    }
    if (cachedCoverGlowEl && cachedCoverGlowEl.style) {
      cachedCoverGlowEl.style.setProperty('--md3e-audio-pulse', pulseStr);
    }
  }

  function syncAudioReactive(cfg) {
    var cur = cfg || (MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get());
    audioProbeMisses = 0;
    updateTrackTempoSeed(currentPlayerRenderedUrl || currentUrl || 'md3e');
    if (!cur || !cur.bgAudioReactive || cur.motionIntensity === 'reduced') {
      audioReactiveMode = 'off';
      audioPulseSmoothed = 0;
      vocalImpulse = 0;
      applyCoverGlowAudioPulse('0');
    } else {
      var hasFft = probeRealAudioSource();
      if (audioReactiveMode === 'off') {
        audioReactiveMode = hasFft ? 'fft' : 'rhythm';
      }
    }
    if (playerFluidEngine) playerFluidEngine.markDirty();
    if (mainFluidEngine) mainFluidEngine.markDirty();
    syncAuroraAnimationState();
  }

  function getActiveAuroraTarget() {
    if (document.hidden || windowUnfocusedHibernated) return null;
    var cfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
    var isRnp = document.body.classList.contains('rnp-lyric-page-open');
    var isVinylVisible = !document.body.classList.contains('md3e-stage-keepalive-hidden') &&
      (document.body.classList.contains('md3e-vinyl-open') || document.body.classList.contains('vinyl-mode'));
    if (isVinylVisible && cfg.vinylGlass && !isRnp) {
      if (!isPlayerCustomBgAllowed(cfg)) return null;
      if (playerBgEl && playerBgEl.classList.contains('is-webgl-fluid') && playerFluidEngine && playerFluidEngine.isReady()) {
        return { mode: 'player-fluid', engine: playerFluidEngine };
      }
      if (playerBgEl && playerBgEl.classList.contains('is-cover-mesh') && (playerLayerA || playerLayerB)) {
        return { mode: 'player-mesh', layers: [playerLayerA, playerLayerB] };
      }
      if (!playerAuroraOrbs || !playerAuroraOrbs.length) ensurePlayerStageBg();
      return (playerAuroraOrbs && playerAuroraOrbs.length >= 3)
        ? { mode: 'player', orbs: playerAuroraOrbs }
        : null;
    }
    if (!document.body.classList.contains('md3e-has-wallpaper') && !document.body.classList.contains('md3e-vinyl-settled')) {
      if (!mainFluidEngine && mainFluidCanvas) {
        ensureMainFluidEngine();
      }
      if (auroraEl && auroraEl.classList.contains('is-webgl-fluid') && mainFluidEngine && mainFluidEngine.isReady()) {
        return { mode: 'main-fluid', engine: mainFluidEngine };
      }
      return (mainAuroraOrbs && mainAuroraOrbs.length >= 3)
        ? { mode: 'main', orbs: mainAuroraOrbs }
        : null;
    }
    return null;
  }

  function auroraStep(now) {
    auroraRafId = null;
    var cfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
    var target = getActiveAuroraTarget();
    if (!target) return;
    var isFluidTarget = (target.mode === 'player-fluid' || target.mode === 'main-fluid');
    var dynamicEnabled = Boolean(cfg.auroraDynamic && cfg.motionIntensity !== 'reduced');
    var fluidFlowActive = Boolean(dynamicEnabled && isPlaybackActiveNow());
    var fluidNeedsWork = Boolean(isFluidTarget && target.engine && (target.engine.isCrossfading() || target.engine.isDirty()));
    if (isFluidTarget ? (!fluidFlowActive && !fluidNeedsWork) : !dynamicEnabled) return;

    if (target.mode !== lastAuroraMode) {
      lastAuroraMode = target.mode;
      auroraVelocity = 0.25;
    }

    var isTransitioning = document.body.classList.contains('md3e-vinyl-transitioning');
    var isScrollingNow = lastUserScrollPerf > 0 && (now - lastUserScrollPerf) < 160 && cfg.perfBoost !== false;
    var isUnfocused = (typeof document !== 'undefined' && document.body && document.body.classList && document.body.classList.contains('md3e-window-unfocused')) ||
      (typeof document !== 'undefined' && typeof document.hasFocus === 'function' && !document.hasFocus());
    var baseFps = Math.min(60, Math.max(8, Number(cfg.auroraFps) || 24));
    if (isFluidTarget) {
      var isCrossfadeActive = Boolean(target.engine && target.engine.isCrossfading());
      if (isScrollingNow && !isCrossfadeActive) {
        scheduleAuroraFrame(160);
        return;
      }
      var fluidBaseFps = Math.min(cfg.perfBoost !== false ? 24 : 30, baseFps);
      var crossfadeFps = cfg.perfBoost !== false ? 30 : 60;
      var fluidFps = (isCrossfadeActive && !isUnfocused)
        ? crossfadeFps
        : ((isScrollingNow || isUnfocused || isTransitioning) ? Math.min(fluidBaseFps, 10) : fluidBaseFps);
      var fluidMinInterval = 1000 / fluidFps;
      if (lastAuroraFrameAt > 0 && (now - lastAuroraFrameAt) < (fluidMinInterval - 0.5)) {
        scheduleAuroraFrame(fluidMinInterval - (now - lastAuroraFrameAt));
        return;
      }
      var fluidDt = lastAuroraFrameAt ? Math.min(240, Math.max(0, now - lastAuroraFrameAt)) : fluidMinInterval;
      lastAuroraFrameAt = now;
      var audioEnergy = sampleAudioEnergy(now, fluidDt / 1000, cfg);
      if (cfg.bgAudioReactive && cfg.motionIntensity !== 'reduced' &&
          typeof document !== 'undefined' && document.body && document.body.classList.contains('md3e-am-cover-active')) {
        var pulseStr = audioEnergy > 0.015 ? (Math.round(audioEnergy * 50) / 50).toFixed(2) : '0';
        applyCoverGlowAudioPulse(pulseStr);
      } else if (lastAudioPulseStr !== '0') {
        applyCoverGlowAudioPulse('0');
      }
      var fVel = isTransitioning ? 0.35 : 1.0;
      auroraVelocity += (fVel - auroraVelocity) * Math.min(1, fluidDt / 260);
      var fSpeedMul = Math.min(3.0, Math.max(0.2, (cfg.auroraSpeed != null ? Number(cfg.auroraSpeed) : 100) / 100));
      var fDeltaPhase = fluidFlowActive ? ((fluidDt / 1000) * 0.85 * fSpeedMul * auroraVelocity * (1 + audioEnergy * 1.35)) : 0;
      if (target.mode === 'player-fluid') {
        playerAuroraPhase += fDeltaPhase;
        var useCoverMesh = Boolean((cfg.playerBgMode || 'cover-mesh') !== 'theme-bg' && target.engine.hasCover());
        var isThemeBgFluid = (cfg.playerBgMode === 'theme-bg');
        var playerScrimVal = (cfg.playerBgScrim != null ? Number(cfg.playerBgScrim) : 38) / 100;
        var playerBriVal = isThemeBgFluid
          ? ((cfg.auroraBrightness != null ? Number(cfg.auroraBrightness) : 100) / 100)
          : ((cfg.playerBgBrightness != null ? Number(cfg.playerBgBrightness) : 100) / 100);
        var playerConVal = isThemeBgFluid
          ? ((cfg.auroraContrast != null ? Number(cfg.auroraContrast) : 100) / 100)
          : ((cfg.playerBgContrast != null ? Number(cfg.playerBgContrast) : 100) / 100);
        var baseWarpAmp = dynamicEnabled ? 1.0 : (useCoverMesh ? 0.0 : 0.35);
        target.engine.render(playerAuroraPhase, fluidDt / 1000, {
          mode: useCoverMesh ? 'cover-mesh' : 'aurora',
          blurOffset: useCoverMesh ? 1.85 : 0.62,
          warpAmp: baseWarpAmp * (1 + audioEnergy * 0.75),
          audioPulse: audioEnergy,
          bandAlpha: [0.80, 0.80, 0.74],
          saturate: (useCoverMesh ? 1.62 : 1.18) + audioEnergy * 0.15,
          brightness: (useCoverMesh ? (0.88 * playerBriVal) : playerBriVal) * (1 + audioEnergy * 0.11),
          contrast: playerConVal,
          contrastPivot: useCoverMesh ? 0.36 : 0.30,
          scrimInner: isThemeBgFluid ? (playerScrimVal * 0.16) : (playerScrimVal * 0.28),
          scrimOuter: isThemeBgFluid ? Math.min(0.45, playerScrimVal * 0.50) : Math.min(0.86, playerScrimVal * 0.92)
        });
      } else {
        mainAuroraPhase += fDeltaPhase;
        var isLightMain = typeof document !== 'undefined' && document.body && document.body.classList.contains('md3e-light');
        var auroraBriVal = (cfg.auroraBrightness != null ? Number(cfg.auroraBrightness) : 100) / 100;
        var auroraConVal = (cfg.auroraContrast != null ? Number(cfg.auroraContrast) : 100) / 100;
        target.engine.render(mainAuroraPhase, fluidDt / 1000, {
          mode: 'aurora',
          blurOffset: 0.62,
          warpAmp: (dynamicEnabled ? 1.0 : 0.35) * (1 + audioEnergy * 0.65),
          audioPulse: audioEnergy,
          bandAlpha: isLightMain ? [0.34, 0.32, 0.26] : [0.80, 0.80, 0.72],
          saturate: (isLightMain ? 1.08 : 1.18) + audioEnergy * 0.12,
          brightness: auroraBriVal * (1 + audioEnergy * 0.09),
          contrast: auroraConVal,
          contrastPivot: isLightMain ? 0.68 : 0.30,
          scrimInner: 0.0,
          scrimOuter: 0.0
        });
      }
      if (fluidFlowActive || target.engine.isCrossfading() || target.engine.isDirty()) {
        scheduleAuroraFrame(fluidMinInterval);
      }
      return;
    }

    var effectiveBaseFps = (cfg.perfBoost !== false && cfg.glassQuality === 'balanced') ? Math.min(baseFps, 8) : baseFps;
    var fps = (isScrollingNow || isUnfocused) ? Math.min(effectiveBaseFps, 4) : (isTransitioning ? Math.min(effectiveBaseFps, 8) : effectiveBaseFps);
    var minInterval = 1000 / fps;
    if (lastAuroraFrameAt > 0 && (now - lastAuroraFrameAt) < (minInterval - 0.5)) {
      scheduleAuroraFrame(minInterval - (now - lastAuroraFrameAt));
      return;
    }

    var dt = lastAuroraFrameAt ? Math.min(240, Math.max(0, now - lastAuroraFrameAt)) : minInterval;
    lastAuroraFrameAt = now;
    var targetVel = isTransitioning ? 0.28 : 1.0;
    auroraVelocity += (targetVel - auroraVelocity) * Math.min(1, dt / 260);
    var speedMul = Math.min(3.0, Math.max(0.2, (cfg.auroraSpeed != null ? Number(cfg.auroraSpeed) : 100) / 100));
    var deltaPhase = (dt / 1000) * 0.58 * speedMul * auroraVelocity;
    if (target.mode === 'player' || target.mode === 'player-mesh') {
      playerAuroraPhase += deltaPhase;
    } else {
      mainAuroraPhase += deltaPhase;
    }

    var p = (target.mode === 'player' || target.mode === 'player-mesh') ? playerAuroraPhase : mainAuroraPhase;
    if (target.mode === 'player-mesh') {
      var mx = Math.sin(p * 0.55) * 2.2;
      var my = Math.cos(p * 0.43) * 2.0;
      var ms = 1.07 + Math.sin(p * 0.36) * 0.035;
      var mtf = 'translate3d(' + mx.toFixed(2) + '%, ' + my.toFixed(2) + '%, 0) scale(' + ms.toFixed(4) + ')';
      var layers = target.layers || [];
      for (var li = 0; li < layers.length; li++) {
        if (layers[li] && layers[li].classList.contains('is-active')) {
          layers[li].style.transform = mtf;
        }
      }
      scheduleAuroraFrame(minInterval);
      return;
    }

    var orbs = target.orbs;
    var x1 = Math.sin(p * 0.88) * 14.5;
    var y1 = Math.cos(p * 0.64) * 12.0;
    var s1 = 1.04 + Math.sin(p * 0.56) * 0.14;

    var x2 = Math.cos(p * 0.74 + 1.8) * 15.5;
    var y2 = Math.sin(p * 0.59 + 0.9) * 12.5;
    var s2 = 1.04 + Math.cos(p * 0.51 + 1.2) * 0.15;

    var x3 = Math.sin(p * 0.61 + 3.4) * 16.0;
    var y3 = Math.cos(p * 0.76 + 2.5) * 11.5;
    var s3 = 1.03 + Math.sin(p * 0.47 + 2.7) * 0.13;

    var useGpuScaled = cfg.perfBoost !== false;
    if (lastOrbsGpuScaled !== useGpuScaled || lastOrbsRef !== orbs) {
      lastOrbsGpuScaled = useGpuScaled;
      lastOrbsRef = orbs;
      setOrbsGpuScaled(orbs, useGpuScaled);
    }

    if (useGpuScaled) {
      if (!cachedStageW || !cachedStageH) updateCachedStageSize();
      var baseSx0 = (cachedStageW * 1.04) / 160;
      var baseSy0 = (cachedStageH * 0.84) / 128;
      var tx0 = (x1 / 100) * cachedStageW * 1.04;
      var ty0 = (y1 / 100) * cachedStageH * 0.84;

      var baseSx1 = (cachedStageW * 0.96) / 160;
      var baseSy1 = (cachedStageH * 0.82) / 128;
      var tx1 = (x2 / 100) * cachedStageW * 0.96;
      var ty1 = (y2 / 100) * cachedStageH * 0.82;

      var baseSx2 = (cachedStageW * 1.08) / 160;
      var baseSy2 = (cachedStageH * 0.82) / 128;
      var tx2 = (x3 / 100) * cachedStageW * 1.08;
      var ty2 = (y3 / 100) * cachedStageH * 0.82;

      orbs[0].style.transform = 'translate3d(' + tx0.toFixed(1) + 'px, ' + ty0.toFixed(1) + 'px, 0) scale(' + (baseSx0 * s1).toFixed(3) + ', ' + (baseSy0 * s1).toFixed(3) + ')';
      orbs[1].style.transform = 'translate3d(' + tx1.toFixed(1) + 'px, ' + ty1.toFixed(1) + 'px, 0) scale(' + (baseSx1 * s2).toFixed(3) + ', ' + (baseSy1 * s2).toFixed(3) + ')';
      orbs[2].style.transform = 'translate3d(' + tx2.toFixed(1) + 'px, ' + ty2.toFixed(1) + 'px, 0) scale(' + (baseSx2 * s3).toFixed(3) + ', ' + (baseSy2 * s3).toFixed(3) + ')';
    } else {
      var r1 = Math.sin(p * 0.42) * 14;
      var r2 = Math.cos(p * 0.38 + 1.1) * 16;
      var r3 = Math.sin(p * 0.35 + 2.4) * 12;
      orbs[0].style.transform = 'translate3d(' + x1.toFixed(2) + '%, ' + y1.toFixed(2) + '%, 0) rotate(' + r1.toFixed(2) + 'deg) scale(' + s1.toFixed(3) + ')';
      orbs[1].style.transform = 'translate3d(' + x2.toFixed(2) + '%, ' + y2.toFixed(2) + '%, 0) rotate(' + r2.toFixed(2) + 'deg) scale(' + s2.toFixed(3) + ')';
      orbs[2].style.transform = 'translate3d(' + x3.toFixed(2) + '%, ' + y3.toFixed(2) + '%, 0) rotate(' + r3.toFixed(2) + 'deg) scale(' + s3.toFixed(3) + ')';
    }

    scheduleAuroraFrame(minInterval);
  }

  function syncAuroraAnimationState() {
    var cfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
    var target = getActiveAuroraTarget();
    var isFluidTarget = Boolean(target && (target.mode === 'player-fluid' || target.mode === 'main-fluid'));
    var fluidFlowActive = Boolean(cfg.auroraDynamic && cfg.motionIntensity !== 'reduced' && isPlaybackActiveNow());
    var fluidNeedsWork = Boolean(isFluidTarget && target.engine && (target.engine.isCrossfading() || target.engine.isDirty()));
    var shouldRun = Boolean(target && (isFluidTarget ? (fluidFlowActive || fluidNeedsWork) : (cfg.auroraDynamic && cfg.motionIntensity !== 'reduced')));

    if (!shouldRun) {
      clearAuroraTimers();
      lastAuroraFrameAt = 0;
      if (!cfg.auroraDynamic || cfg.motionIntensity === 'reduced') {
        resetAuroraOrbs(mainAuroraOrbs);
        resetAuroraOrbs(playerAuroraOrbs);
        if (playerLayerA) playerLayerA.style.transform = '';
        if (playerLayerB) playerLayerB.style.transform = '';
      }
      return;
    }

    if (target.orbs) {
      setOrbsGpuScaled(target.orbs, cfg.perfBoost !== false);
    }

    if (isFluidTarget && target.engine && target.engine.isCrossfading() && auroraTimerId !== null) {
      clearTimeout(auroraTimerId);
      auroraTimerId = null;
      if (typeof requestAnimationFrame === 'function') {
        lastAuroraFrameAt = 0;
        auroraRafId = requestAnimationFrame(auroraStep);
        return;
      }
    }

    if (auroraRafId === null && auroraTimerId === null && typeof requestAnimationFrame === 'function') {
      lastAuroraFrameAt = 0;
      auroraRafId = requestAnimationFrame(auroraStep);
    }
  }

  function onPlayStateChange(isPlaying) {
    isPlaybackActive = Boolean(isPlaying);
    syncAuroraAnimationState();
  }

  function onWindowFocusChange(focused) {
    if (unfocusedHibernateTimer !== null) {
      clearTimeout(unfocusedHibernateTimer);
      unfocusedHibernateTimer = null;
    }
    if (focused) {
      var wasHibernated = windowUnfocusedHibernated;
      windowUnfocusedHibernated = false;
      if (wasHibernated) {
        syncAuroraAnimationState();
      }
      return;
    }
    var cfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
    if (cfg && cfg.perfBoost === false) return;
    unfocusedHibernateTimer = setTimeout(function () {
      unfocusedHibernateTimer = null;
      var stillUnfocused = (typeof document !== 'undefined' && document.body && document.body.classList &&
        document.body.classList.contains('md3e-window-unfocused')) ||
        (typeof document !== 'undefined' && typeof document.hasFocus === 'function' && !document.hasFocus());
      if (!stillUnfocused) return;
      windowUnfocusedHibernated = true;
      clearAuroraTimers();
      lastAuroraFrameAt = 0;
    }, 2000);
    if (unfocusedHibernateTimer && typeof unfocusedHibernateTimer.unref === 'function') {
      unfocusedHibernateTimer.unref();
    }
  }

  function setOnWallpaperColor(cb) {
    onWallpaperColorCb = cb;
  }

  function getCurrentUrl() {
    return currentUrl;
  }

  return {
    ensureStage: ensureStage,
    syncAuroraPalette: syncAuroraPalette,
    loadGalleryMeta: loadGalleryMeta,
    resolveWallpaperBlobUrl: resolveWallpaperBlobUrl,
    saveWallpaperFile: saveWallpaperFile,
    removeWallpaper: removeWallpaper,
    applyVisualFilters: applyVisualFilters,
    syncFromConfig: syncFromConfig,
    syncPlayerStageBackground: syncPlayerStageBackground,
    flushPendingPlayerBg: flushPendingPlayerBg,
    syncAuroraAnimationState: syncAuroraAnimationState,
    syncAudioReactive: syncAudioReactive,
    pulseAudioImpulse: pulseAudioImpulse,
    getAudioReactiveMode: function () { return audioReactiveMode; },
    onPlayStateChange: onPlayStateChange,
    onWindowFocusChange: onWindowFocusChange,
    initParallax: initParallax,
    setOnWallpaperColor: setOnWallpaperColor,
    getCurrentUrl: getCurrentUrl,
    _srgbToOklab: srgbToOklab,
    _createDualKawaseEngine: createDualKawaseEngine
  };
})();

  // === cover-tracker.js ===
/* ==========================================================================
   Cover & Playback Tracker — Scoped Observers for NCM v3 Cover, Play & Mode
   ========================================================================== */

MD3E.CoverTracker = (function () {
  var COVER_SELECTORS = [
    'footer [class*="vinylImgCls_"] img',
    'footer .miniVinylWrapper img',
    '#page_pc_mini_bar img',
    '[class*="VinylPageContainer_"] .vinyl img:not(.md3e-am-cover-img)',
    '#VINYL_COVER_ELEMENT_ID img',
    '.cover-container-rotate img',
    '.cover-area img',
    '[class*="TrackInfoContainer_"] img',
    'footer img'
  ];

  var lastCoverSrc = '';
  var lastHighResCover = '';
  var lastCoverImgEl = null;
  var lastCoverRgb = null;
  var lastCoverAccents = null;
  var MAX_COVER_RGB_CACHE = 48;
  var coverRgbCache = typeof Map !== 'undefined' ? new Map() : null;
  var lastPlaying = null;
  var lastNativeMode = null;
  var lastHtmlStyleAttr = '';
  var scanTimer = null;
  var rgbExtractTimer = null;
  var observedFooter = null;
  var footerObserver = null;
  var observedVinyl = null;
  var vinylObserver = null;

  var callbacks = {
    onCoverChange: null,
    onPlayStateChange: null,
    onNativeModeChange: null,
    onNativeStyleChange: null
  };

  function toHighResCoverUrl(src) {
    if (!src) return '';
    if (src.startsWith('blob:') || src.startsWith('data:')) return src;
    var clean = src;
    if (clean.indexOf('orpheus://cache/?') === 0) {
      var unwrapped = clean.slice('orpheus://cache/?'.length);
      if (unwrapped.indexOf('http://') === 0 || unwrapped.indexOf('https://') === 0) {
        clean = unwrapped;
      }
    }
    var hasParam = /([?&])(param|thumbnail|resize)=\d+y\d+/i.test(clean);
    clean = clean
      .replace(/([?&])param=\d+y\d+/gi, '$1param=800y800')
      .replace(/([?&])thumbnail=\d+y\d+/gi, '$1thumbnail=800y800')
      .replace(/([?&])resize=\d+y\d+/gi, '$1resize=800y800');
    if (!hasParam && /music\.126\.net/i.test(clean)) {
      clean += (clean.indexOf('?') === -1 ? '?' : '&') + 'param=800y800';
    }
    return clean;
  }

  function findActiveCoverImg() {
    var fallback = null;
    for (var i = 0; i < COVER_SELECTORS.length; i++) {
      var imgs = document.querySelectorAll(COVER_SELECTORS[i]);
      for (var j = 0; j < imgs.length; j++) {
        var img = imgs[j];
        if (!img || !img.src) continue;
        if (!img.src.startsWith('http') && !img.src.startsWith('orpheus://') && !img.src.startsWith('blob:') && !img.src.startsWith('data:')) {
          continue;
        }
        if (i < 8) return img;
        if (img.naturalWidth >= 24 || img.width >= 24) {
          if (!fallback) fallback = img;
          continue;
        }
        var rect = img.getBoundingClientRect();
        if (!fallback && rect.width >= 24 && rect.height >= 24) fallback = img;
      }
    }
    return fallback;
  }

  function detectPlayingState() {
    if (document.body.classList.contains('md3e-demo-playing')) return true;
    if (MD3E.MotionEngine && typeof MD3E.MotionEngine.getReduxStore === 'function') {
      try {
        var store = MD3E.MotionEngine.getReduxStore(document.body);
        var pl = store && typeof store.getState === 'function' ? store.getState().playing : null;
        if (pl && typeof pl.playingState === 'number') {
          return pl.playingState === 2;
        }
      } catch (e) {}
    }
    var footer = document.querySelector('footer, #page_pc_mini_bar');
    if (!footer) return false;
    var pauseBtn = footer.querySelector(
      '#btn_pc_minibar_play.play-pause-btn, [data-testid="tid_playbar_play_btn"].play-pause-btn, button[title^="暂停"], button[title^="暫停"], [title^="暂停"], [title^="暫停"], [aria-label="暂停"], [aria-label="Pause"], [data-testid="tid_pause_btn"], .cmd-icon-pause'
    );
    if (pauseBtn) return true;
    var playBtn = footer.querySelector(
      'button[title^="播放"], [title^="播放"], [aria-label="播放"], [aria-label="Play"], [data-testid="tid_play_btn"], .cmd-icon-play'
    );
    if (playBtn) return false;
    return Boolean(lastPlaying);
  }

  function detectNativeThemeMode() {
    var styleAttr = document.documentElement.getAttribute('style') || '';
    var m = styleAttr.match(/--colorBackground:\s*rgba?\(([^)]+)\)/);
    if (m) {
      var parts = m[1].split(',').map(function (s) { return parseFloat(s); });
      if (parts.length >= 3 && !isNaN(parts[0])) {
        var lum = (0.299 * parts[0] + 0.587 * parts[1] + 0.114 * parts[2]) / 255;
        return lum > 0.5 ? 'light' : 'dark';
      }
    }
    try {
      var curTheme = typeof localStorage !== 'undefined' && localStorage.getItem('currentTheme');
      if (curTheme === 'dark' || curTheme === 'customskin' || curTheme === 'transparentglass') {
        return 'dark';
      }
      if (curTheme === 'light' || curTheme === 'red') {
        return 'light';
      }
    } catch (e) {}
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
      return 'light';
    }
    return 'dark';
  }

  function isIgnoredMutationTarget(t) {
    return Boolean(
      t && t.closest &&
      t.closest('.md3e-yrc-line, .lyric, [class*="LyricDisplay"], [class*="LyricOperatorContainer_"], .slider-default, [class*="StyledSliderContainer_"], .md3e-flow-beam, [class*="Time_"], [class*="Duration_"], .time, [class*="CommentTabContainer_"], [class*="CommentAreaContainer_"], .CommentCardWrapper_ck1ls5x, [class*="SimilarSongsCardContainer_"], [class*="IncludeSongCardContainer_"], [class*="BaiKeCardContainer_"]')
    );
  }

  function hasRelevantNodeInList(list, includeButtons) {
    if (!list || !list.length) return false;
    for (var i = 0; i < list.length; i++) {
      var n = list[i];
      if (!n || n.nodeType !== 1) continue;
      if (n.tagName === 'IMG') return true;
      if (includeButtons && n.tagName === 'BUTTON') return true;
      if (n.querySelector && n.querySelector(includeButtons ? 'img, button' : 'img')) return true;
    }
    return false;
  }

  function hasRelevantCoverMutation(mutations, isVinyl) {
    for (var i = 0; i < mutations.length; i++) {
      var m = mutations[i];
      var t = m.target;
      if (!t || t.nodeType !== 1 || isIgnoredMutationTarget(t)) continue;
      if (m.type === 'attributes') {
        if (t.tagName === 'IMG' && m.attributeName === 'src') return true;
        if (!isVinyl && (m.attributeName === 'class' || m.attributeName === 'title' || m.attributeName === 'aria-label')) {
          if (t.tagName === 'BUTTON' || t.id === 'btn_pc_minibar_play' ||
              (t.closest && t.closest('#btn_pc_minibar_play, [data-testid*="play"], .cmd-icon, button'))) {
            return true;
          }
        }
      } else if (m.type === 'childList') {
        if (hasRelevantNodeInList(m.addedNodes, !isVinyl) || hasRelevantNodeInList(m.removedNodes, !isVinyl)) {
          return true;
        }
      }
    }
    return false;
  }

  function attachFooterObserver() {
    if (!observedFooter || !observedFooter.isConnected) {
      var target = document.querySelector('footer') || document.querySelector('#page_pc_mini_bar');
      if (target && target !== observedFooter) {
        observedFooter = target;
        if (!footerObserver) {
          footerObserver = new MutationObserver(function (mutations) {
            if (hasRelevantCoverMutation(mutations, false)) scheduleScan();
          });
        } else {
          footerObserver.disconnect();
        }
        footerObserver.observe(target, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['src', 'title', 'aria-label', 'class']
        });
      }
    }

    if (!observedVinyl || !observedVinyl.isConnected) {
      var vinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
      if (vinyl && vinyl !== observedVinyl) {
        observedVinyl = vinyl;
        if (!vinylObserver) {
          vinylObserver = new MutationObserver(function (mutations) {
            if (hasRelevantCoverMutation(mutations, true)) scheduleScan();
          });
        } else {
          vinylObserver.disconnect();
        }
        vinylObserver.observe(vinyl, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['src']
        });
      }
    }
  }

  function cacheCoverRgb(src, entry) {
    if (!coverRgbCache || !src || !entry) return;
    if (coverRgbCache.has(src)) {
      coverRgbCache.delete(src);
    } else if (coverRgbCache.size >= MAX_COVER_RGB_CACHE) {
      var oldest = coverRgbCache.keys().next().value;
      coverRgbCache.delete(oldest);
    }
    coverRgbCache.set(src, entry);
  }

  function cancelRgbExtract() {
    if (rgbExtractTimer !== null) {
      if (typeof cancelIdleCallback === 'function' && rgbExtractTimer.idle) {
        cancelIdleCallback(rgbExtractTimer.id);
      } else {
        clearTimeout(rgbExtractTimer.id);
      }
      rgbExtractTimer = null;
    }
  }

  function scheduleRgbExtract(imgEl, src) {
    cancelRgbExtract();
    if (!imgEl || !src) return;
    var run = function () {
      rgbExtractTimer = null;
      if (lastCoverSrc !== src) return;
      if (!imgEl.complete || !(imgEl.naturalWidth > 0)) return;
      var pal = (typeof MD3E.ColorEngine.extractCoverPaletteFromImage === 'function')
        ? MD3E.ColorEngine.extractCoverPaletteFromImage(imgEl)
        : null;
      var rgb = pal ? pal.dominant : MD3E.ColorEngine.extractDominantColorFromImage(imgEl);
      var accents = pal && Array.isArray(pal.accents) ? pal.accents : (rgb ? [rgb] : null);
      if (rgb && lastCoverSrc === src) {
        lastCoverRgb = rgb;
        lastCoverAccents = accents;
        cacheCoverRgb(src, { rgb: rgb, accents: accents });
        if (typeof callbacks.onCoverChange === 'function') {
          callbacks.onCoverChange({
            src: lastCoverSrc,
            highResUrl: lastHighResCover,
            imgEl: imgEl,
            dominantRgb: rgb,
            coverAccents: accents,
            paletteOnly: true
          });
        }
      }
    };
    if (typeof requestIdleCallback === 'function') {
      rgbExtractTimer = { idle: true, id: requestIdleCallback(run, { timeout: 220 }) };
    } else {
      rgbExtractTimer = { idle: false, id: setTimeout(run, 160) };
    }
  }

  function scanNow() {
    attachFooterObserver();

    var isPlaying = detectPlayingState();
    if (isPlaying !== lastPlaying) {
      lastPlaying = isPlaying;
      if (document.body.classList.contains('md3e-is-playing') !== Boolean(isPlaying)) {
        document.body.classList.toggle('md3e-is-playing', isPlaying);
      }
      if (typeof callbacks.onPlayStateChange === 'function') {
        callbacks.onPlayStateChange(isPlaying);
      }
    }

    var nativeMode = detectNativeThemeMode();
    var modeChanged = nativeMode !== lastNativeMode;
    if (modeChanged) {
      lastNativeMode = nativeMode;
      if (typeof callbacks.onNativeModeChange === 'function') {
        callbacks.onNativeModeChange(nativeMode);
      }
    }

    var htmlStyleAttr = (document.documentElement.getAttribute('style') || '')
      .replace(/--md3e-[^:;]+:\s*[^;]*;?/g, '')
      .trim();
    if (htmlStyleAttr !== lastHtmlStyleAttr) {
      var hadPrevStyle = lastHtmlStyleAttr !== '';
      lastHtmlStyleAttr = htmlStyleAttr;
      if (hadPrevStyle && !modeChanged && typeof callbacks.onNativeStyleChange === 'function') {
        callbacks.onNativeStyleChange(nativeMode);
      }
    }

    var img = findActiveCoverImg();
    if (img && img.src && img.src !== lastCoverSrc) {
      var nextSrc = img.src;
      lastCoverSrc = nextSrc;
      lastHighResCover = toHighResCoverUrl(nextSrc);
      lastCoverImgEl = img;
      cancelRgbExtract();

      var cachedEntry = coverRgbCache && coverRgbCache.get(nextSrc);
      var cachedRgb = cachedEntry ? (Array.isArray(cachedEntry) ? cachedEntry : cachedEntry.rgb) : null;
      var cachedAccents = (cachedEntry && !Array.isArray(cachedEntry)) ? cachedEntry.accents : (cachedRgb ? [cachedRgb] : null);
      if (cachedRgb) {
        lastCoverRgb = cachedRgb;
        lastCoverAccents = cachedAccents;
      } else {
        lastCoverAccents = null;
        if (img.complete && img.naturalWidth > 0) {
          scheduleRgbExtract(img, nextSrc);
        } else {
          img.addEventListener('load', function () {
            if (lastCoverSrc !== nextSrc) return;
            scheduleRgbExtract(img, nextSrc);
          }, { once: true });
        }
      }
      if (typeof callbacks.onCoverChange === 'function') {
        callbacks.onCoverChange({
          src: lastCoverSrc,
          highResUrl: lastHighResCover,
          imgEl: img,
          dominantRgb: cachedRgb || null,
          coverAccents: cachedAccents || null,
          paletteOnly: false
        });
      }
    }
  }

  function scheduleScan() {
    if (scanTimer !== null) return;
    scanTimer = setTimeout(function () {
      scanTimer = null;
      scanNow();
    }, 150);
  }

  function start(opts) {
    if (opts) {
      callbacks.onCoverChange = opts.onCoverChange || null;
      callbacks.onPlayStateChange = opts.onPlayStateChange || null;
      callbacks.onNativeModeChange = opts.onNativeModeChange || null;
      callbacks.onNativeStyleChange = opts.onNativeStyleChange || null;
    }

    new MutationObserver(scheduleScan).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style', 'class']
    });

    if (window.matchMedia) {
      try {
        window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', scheduleScan);
      } catch (e) {}
    }

    scanNow();
    setInterval(function () {
      if (typeof document !== 'undefined' && document.hidden) return;
      scanNow();
    }, 20000);
  }

  function getState() {
    return {
      coverSrc: lastCoverSrc,
      highResCover: lastHighResCover,
      coverImgEl: lastCoverImgEl,
      coverRgb: lastCoverRgb,
      coverAccents: lastCoverAccents,
      isPlaying: Boolean(lastPlaying),
      nativeMode: lastNativeMode || 'dark'
    };
  }

  return {
    start: start,
    scanNow: scanNow,
    getState: getState,
    toHighResCoverUrl: toHighResCoverUrl
  };
})();

  // === motion-engine.js ===
/* ==========================================================================
   Motion Engine — Scoped Observers, Spring Ripple, Sliding Pill, Wavy Track
   ========================================================================== */

MD3E.MotionEngine = (function () {
  var started = false;
  var navIndicator = null;
  var lastPillEl = null;
  var lastPillKey = '';
  var scanTimer = null;
  var footerScanTimer = null;
  var sidebarPillTimer = null;
  var glareTargets = [];
  var glareEnabledNow = false;
  var glarePerf = typeof performance !== 'undefined' && performance.now ? function () { return performance.now(); } : function () { return Date.now(); };
  var vinylSettleTimer = null;
  var vinylClosingUntil = 0;
  var vinylTransitionTimer = null;
  var vinylDetectTimer = null;
  var vinylToggleTimer1 = null;
  var vinylToggleTimer2 = null;
  var observedSidebar = null;
  var sidebarObserver = null;
  var sidebarResizeObserver = null;
  var observedFooter = null;
  var footerObserver = null;
  var htmlMinibarObserver = null;
  var lastHasMinibar = false;
  var playbarRevealPending = false;
  var playbarRevealTimer = null;
  var playbarEnterEndTimer = null;
  var playbarHideGraceTimer = null;
  var playbarRevealSeq = 0;
  var drawerStageCollapsed = false;
  var observedVinyl = null;
  var vinylObserver = null;
  var bodyClassObserver = null;
  var lastBodyVinylMode = false;
  var cachedReduxStore = null;
  var lastStoreProbeAt = 0;
  var storeSubscribed = false;
  var portalObserver = null;
  var observedPortal = null;
  var lastPlaybarToggleAt = 0;
  var isSyntheticPlaybarClick = false;
  var playbarPointerDown = null;
  var playbarMoved = false;
  var playbarDownInteractive = false;
  var lastAmCoverUrl = '';
  var lastResourceId = null;
  var lastTrackId = '';
  var VINYL_STYLE_MAP_KEY = 'md3e-glass-theme.vinylStyleMap.v1';
  var LAST_VINYL_KIND_KEY = 'md3e-glass-theme.lastVinylEffectKind.v1';
  var learnedStyleMap = null;
  var pendingCardClickKind = '';
  var pendingCardClickAt = 0;
  var currentVinylEffectKind = (function () {
    try {
      if (typeof localStorage !== 'undefined') {
        var savedKind = localStorage.getItem(LAST_VINYL_KIND_KEY);
        if (savedKind === 'classic-vinyl' || savedKind === 'record-cover' || savedKind === 'special-bg') {
          return savedKind;
        }
      }
    } catch (e) {}
    return 'classic-vinyl';
  })();
  var keepAliveCollapsed = false;
  var keepAliveParked = false;
  var keepAliveParkTimer = null;
  var keepAliveExpandTimer = null;
  var keepAliveExpandRaf = 0;
  var keepAliveAnim = null;
  var keepAliveSavedHtmlVinylMode = false;
  var keepAliveSavedHtmlMainHidden = false;
  var keepAliveSavedBodyVinylMode = false;
  var keepAliveSavedBodyMainHidden = false;
  var keepAliveShellClassesStripped = false;
  var DEFAULT_VINYL_MOTION = { duration: 320, easing: 'ease' };
  var cachedNativeVinylMotion = null;
  var lastVinylMotionVarSig = '';

  var RIPPLE_TARGETS = [
    '.cmd-button',
    '[class*="LeftScrollContainer_"] [class*="ItemContainer_"]:not([class*="NavItemContainer_"])',
    '[class*="LeftScrollContainer_"] [class*="PlayListItemContent_"] .background',
    '[class*="StyledCategorysEntrance_"] .item',
    '.md3e-btn',
    '.md3e-seg-btn',
    '.md3e-preset-card',
    '.md3e-tab-btn',
    '.plugin-btn:not(.plugin-btn-disabled)'
  ].join(', ');

  function generateSpringKeyframes(fromVal, toVal, opts) {
    var stiffness = (opts && opts.stiffness) || 260;
    var damping = (opts && opts.damping) || 20;
    var mass = (opts && opts.mass) || 1;
    var steps = (opts && opts.steps) || 24;
    var dt = 1 / 60;
    var x = fromVal;
    var v = 0;
    var frames = [];

    for (var i = 0; i <= steps; i++) {
      var fSpring = -stiffness * (x - toVal);
      var fDamp = -damping * v;
      var a = (fSpring + fDamp) / mass;
      v += a * dt;
      x += v * dt;
      frames.push(x);
    }
    frames[0] = fromVal;
    frames[frames.length - 1] = toVal;
    return frames;
  }

  function peekCfg() {
    return MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
  }

  function animateSpringScale(el, fromScale, toScale, durationMs) {
    if (!el || typeof el.animate !== 'function') return;
    var cfg = peekCfg();
    if (cfg.motionIntensity === 'reduced') return;
    var values = generateSpringKeyframes(fromScale, toScale, {
      stiffness: cfg.motionIntensity === 'expressive' ? 320 : 280,
      damping: cfg.motionIntensity === 'expressive' ? 19 : 25,
      steps: 20
    });
    var keyframes = values.map(function (s) {
      return { transform: 'scale(' + s.toFixed(4) + ')' };
    });
    try {
      el.animate(keyframes, {
        duration: durationMs || 380,
        easing: 'linear',
        fill: 'none'
      });
    } catch (e) {}
  }

  function handlePointerDown(ev) {
    var cfg = peekCfg();
    if (!cfg.enableRipple || cfg.motionIntensity === 'reduced') return;
    if (ev.button !== 0) return;
    var target = ev.target && ev.target.closest ? ev.target.closest(RIPPLE_TARGETS) : null;
    if (!target) return;
    if (!cfg.vinylGlass && target.closest && target.closest('[class*="VinylPageContainer_"]')) return;

    var rect = target.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return;

    if (!target.__md3ePosChecked) {
      target.__md3ePosChecked = true;
      if (window.getComputedStyle(target).position === 'static') {
        target.style.position = 'relative';
      }
    }

    var host = target.querySelector(':scope > .md3e-ripple-host');
    if (!host) {
      host = document.createElement('span');
      host.className = 'md3e-ripple-host';
      target.appendChild(host);
    }

    var size = Math.max(rect.width, rect.height) * 2.1;
    var cx = ev.clientX - rect.left;
    var cy = ev.clientY - rect.top;

    var ripple = document.createElement('span');
    ripple.className = 'md3e-ripple';
    ripple.style.width = size + 'px';
    ripple.style.height = size + 'px';
    ripple.style.left = (cx - size / 2) + 'px';
    ripple.style.top = (cy - size / 2) + 'px';
    host.appendChild(ripple);

    if (typeof ripple.animate === 'function') {
      var anim = ripple.animate([
        { transform: 'scale(0.08)', opacity: 0.65 },
        { transform: 'scale(1)', opacity: 0 }
      ], {
        duration: 480,
        easing: 'cubic-bezier(0.2, 0, 0, 1)',
        fill: 'forwards'
      });
      anim.onfinish = function () {
        if (ripple.parentNode) ripple.parentNode.removeChild(ripple);
      };
    } else {
      setTimeout(function () {
        if (ripple.parentNode) ripple.parentNode.removeChild(ripple);
      }, 500);
    }
  }

  function bindGlareTarget(el) {
    if (!el) return;
    if (!el.classList.contains('md3e-glare-target')) {
      el.classList.add('md3e-glare-target');
    }
    if (!el.__md3eGlareRegistered) {
      el.__md3eGlareRegistered = true;
      glareTargets.push(el);
      var glareRafId = null;
      var pendingX = 0;
      var pendingY = 0;
      var lastMoveAt = 0;
      var lastMx = -9999;
      var lastMy = -9999;
      el.__md3eGlareHandlers = {
        onEnter: function () {
          el.__md3eGlareRect = el.getBoundingClientRect();
        },
        onMove: function (ev) {
          if (document.hidden || !glareEnabledNow) return;
          pendingX = ev.clientX;
          pendingY = ev.clientY;
          if (glareRafId !== null) return;
          glareRafId = requestAnimationFrame(function () {
            glareRafId = null;
            var now = glarePerf();
            if (now - lastMoveAt < 32) return;
            lastMoveAt = now;
            var rect = el.__md3eGlareRect || el.getBoundingClientRect();
            el.__md3eGlareRect = rect;
            var mx = Math.round(pendingX - rect.left);
            var my = Math.round(pendingY - rect.top);
            if (Math.abs(mx - lastMx) < 2 && Math.abs(my - lastMy) < 2) return;
            lastMx = mx;
            lastMy = my;
            el.style.setProperty('--md3e-mx', mx + 'px');
            el.style.setProperty('--md3e-my', my + 'px');
          });
        }
      };
    }
    if (glareEnabledNow && !el.__md3eGlareBound && typeof el.addEventListener === 'function') {
      el.__md3eGlareBound = true;
      el.addEventListener('pointerenter', el.__md3eGlareHandlers.onEnter, { passive: true });
      el.addEventListener('pointermove', el.__md3eGlareHandlers.onMove, { passive: true });
    }
  }

  function syncGlareListeners(enabled) {
    var next = Boolean(enabled);
    if (next === glareEnabledNow) return;
    glareEnabledNow = next;
    for (var i = 0; i < glareTargets.length; i++) {
      var el = glareTargets[i];
      if (!el || !el.__md3eGlareHandlers) continue;
      if (next && !el.__md3eGlareBound && typeof el.addEventListener === 'function') {
        el.__md3eGlareBound = true;
        el.addEventListener('pointerenter', el.__md3eGlareHandlers.onEnter, { passive: true });
        el.addEventListener('pointermove', el.__md3eGlareHandlers.onMove, { passive: true });
      } else if (!next && el.__md3eGlareBound && typeof el.removeEventListener === 'function') {
        el.__md3eGlareBound = false;
        el.removeEventListener('pointerenter', el.__md3eGlareHandlers.onEnter);
        el.removeEventListener('pointermove', el.__md3eGlareHandlers.onMove);
      }
    }
  }

  function invalidateGlareRects() {
    for (var i = 0; i < glareTargets.length; i++) {
      glareTargets[i].__md3eGlareRect = null;
    }
  }

  function initCursorGlare() {
    var footer = document.querySelector('footer:not(.page-footer)');
    if (footer) bindGlareTarget(footer);
    var studio = document.getElementById('md3e-studio-panel');
    if (studio) bindGlareTarget(studio);
  }

  function updateSidebarSlidingPill() {
    var cfg = peekCfg();
    var scroller = document.querySelector('[class*="LeftScrollContainer_"]');
    if (!scroller) return;

    if (!cfg.enableSlidingPill || cfg.motionIntensity === 'reduced') {
      document.body.classList.remove('md3e-sliding-pill-ready');
      lastPillEl = null;
      lastPillKey = '';
      if (navIndicator) navIndicator.style.opacity = '0';
      return;
    }

    var selected = scroller.querySelector('[class*="ItemContainer_"].selected:not([class*="NavItemContainer_"])');
    if (!selected) {
      lastPillEl = null;
      lastPillKey = '';
      if (navIndicator) navIndicator.style.opacity = '0';
      return;
    }

    if (!scroller.__md3ePosChecked) {
      scroller.__md3ePosChecked = true;
      if (window.getComputedStyle(scroller).position === 'static') {
        scroller.style.position = 'relative';
      }
    }

    if (!navIndicator || navIndicator.parentElement !== scroller) {
      navIndicator = document.createElement('div');
      navIndicator.className = 'md3e-nav-indicator';
      scroller.insertBefore(navIndicator, scroller.firstChild);
      lastPillEl = null;
      lastPillKey = '';
    }

    var cRect = scroller.getBoundingClientRect();
    var sRect = selected.getBoundingClientRect();
    if (sRect.width === 0 || sRect.height === 0) return;

    var top = sRect.top - cRect.top + scroller.scrollTop;
    var left = sRect.left - cRect.left + scroller.scrollLeft;
    var pillKey = left.toFixed(1) + '|' + top.toFixed(1) + '|' + sRect.width.toFixed(1) + '|' + sRect.height.toFixed(1);

    if (selected !== lastPillEl || pillKey !== lastPillKey || navIndicator.style.opacity !== '1') {
      lastPillEl = selected;
      lastPillKey = pillKey;
      navIndicator.style.width = sRect.width + 'px';
      navIndicator.style.height = sRect.height + 'px';
      navIndicator.style.transform = 'translate3d(' + left.toFixed(1) + 'px, ' + top.toFixed(1) + 'px, 0)';
      navIndicator.style.opacity = '1';
    }
    document.body.classList.add('md3e-sliding-pill-ready');
  }

  function ensureFlowProgress() {
    if (document.body && document.body.classList.contains('apb-active')) return;
    var cfg = peekCfg();
    var tracks = document.querySelectorAll(
      'footer:not(.page-footer) [class*="StyledSliderContainer_"] .track, ' +
      'footer:not(.page-footer) .slider-default .track'
    );
    for (var i = 0; i < tracks.length; i++) {
      var track = tracks[i];
      if (!track.querySelector('.md3e-flow-beam')) {
        var beam = document.createElement('div');
        beam.className = 'md3e-flow-beam';
        track.appendChild(beam);
      }
    }
    if (!cfg || !cfg.vinylGlass) {
      var staleBeams = document.querySelectorAll('[class*="VinylPageContainer_"] .page-footer .md3e-flow-beam');
      for (var j = 0; j < staleBeams.length; j++) {
        if (staleBeams[j].parentNode) staleBeams[j].parentNode.removeChild(staleBeams[j]);
      }
    }
  }

  var STRICT_PLAY_BTN_SELECTOR =
    '#btn_pc_minibar_play, [data-testid="tid_playbar_play_btn"], #demo-play-toggle, #demo-vinyl-play-toggle, [data-testid="tid_play_btn"], [data-testid="tid_pause_btn"]';

  function tagPlayButtonInRoot(rootEl) {
    if (!rootEl) return;
    var playBtn = rootEl.querySelector(STRICT_PLAY_BTN_SELECTOR);
    var existing = rootEl.querySelectorAll('.md3e-play-fab');
    for (var i = 0; i < existing.length; i++) {
      if (existing[i] !== playBtn) {
        existing[i].classList.remove('md3e-play-fab');
      }
    }
    if (playBtn) {
      var hostBtn = playBtn.closest('button') || playBtn;
      if (!hostBtn.classList.contains('md3e-play-fab')) {
        hostBtn.classList.add('md3e-play-fab');
        hostBtn.addEventListener('click', function () {
          animateSpringScale(hostBtn, 0.88, 1, 340);
        });
      }
    }
  }

  function ensureStoreSubscription(store) {
    if (storeSubscribed || !store || typeof store.subscribe !== 'function') return;
    storeSubscribed = true;
    var lastPageState = null;
    var lastDisplayMode = null;
    lastResourceId = null;
    var lastCurPlaying = null;
    var lastPlayingState = null;
    lastTrackId = '';
    var lastYrcRaw = null;
    var lastLyricCount = -1;
    var lastLyricOffset = null;
    try {
      var initState = store.getState();
      if (initState && initState['page:vinylPage']) lastPageState = initState['page:vinylPage'].pageState;
      if (initState && initState['page:vinylEffect']) {
        lastDisplayMode = initState['page:vinylEffect'].displayMode;
        lastResourceId = initState['page:vinylEffect'].currentResourceId;
      }
      if (initState && initState.playing) {
        lastCurPlaying = initState.playing.curPlaying || null;
        lastPlayingState = initState.playing.playingState;
        lastTrackId = (initState.playing.curTrack && initState.playing.curTrack.id) || initState.playing.resourceTrackId || '';
      }
      if (initState && initState['async:lyric']) {
        var alInit = initState['async:lyric'];
        lastYrcRaw = alInit.yrcInfo ? alInit.yrcInfo.yrc : null;
        lastLyricCount = alInit.lyricLines ? alInit.lyricLines.length : 0;
        lastLyricOffset = alInit.offset;
      }
    } catch (e) {}

    store.subscribe(function () {
      try {
        var st = store.getState();
        var vp = st && st['page:vinylPage'];
        var ve = st && st['page:vinylEffect'];
        var pl = st && st.playing;
        var al = st && st['async:lyric'];
        var ps = vp ? vp.pageState : null;
        var dm = ve ? ve.displayMode : null;
        var rid = ve ? ve.currentResourceId : null;
        if (dm !== lastDisplayMode || rid !== lastResourceId) {
          if (pendingCardClickKind && (Date.now() - pendingCardClickAt) < 2500 &&
              ((rid && rid !== lastResourceId) || (dm && dm !== lastDisplayMode))) {
            recordVinylStyleKind(rid, pendingCardClickKind, dm);
            pendingCardClickKind = '';
          }
          lastDisplayMode = dm;
          lastResourceId = rid;
          syncVinylEffectState(store);
        } else {
          lastDisplayMode = dm;
          lastResourceId = rid;
        }
        if (pl) {
          if (pl.curPlaying && !lastCurPlaying && !lastHasMinibar) {
            lastCurPlaying = pl.curPlaying;
            if (typeof requestAnimationFrame === 'function') {
              requestAnimationFrame(syncPlaybarAndFab);
            } else {
              syncPlaybarAndFab();
            }
          } else {
            lastCurPlaying = pl.curPlaying || null;
          }
          var nextTrackId = (pl.curTrack && pl.curTrack.id) || pl.resourceTrackId || '';
          if (nextTrackId) {
            var nextTrackStr = String(nextTrackId);
            if (lastTrackId && nextTrackStr !== String(lastTrackId)) {
              lastTrackId = nextTrackStr;
              if (MD3E.LyricEngine && typeof MD3E.LyricEngine.onTrackChange === 'function') {
                MD3E.LyricEngine.onTrackChange(nextTrackStr);
              }
            } else if (!lastTrackId) {
              lastTrackId = nextTrackStr;
            }
          }
          if (pl.playingState !== lastPlayingState) {
            lastPlayingState = pl.playingState;
            if (MD3E.LyricEngine && typeof MD3E.LyricEngine.onPlayingStateChange === 'function') {
              MD3E.LyricEngine.onPlayingStateChange(pl.playingState);
            }
          }
        }
        if (ps !== lastPageState) {
          var wasOpenBefore = document.body.classList.contains('md3e-vinyl-open');
          lastPageState = ps;
          if (ps === 'closing' || ps === 'closed') {
            exitKeepAliveState(false);
          }
          if (ps === 'opening' || ps === 'closing' || ps === 'opened') {
            captureNativeVinylMotion();
          }
          if (ps === 'opening' || ps === 'closing') {
            beginVinylTransition(Math.max(420, readNativeVinylMotion().duration + 60));
          } else if (ps === 'opened' || ps === 'closed') {
            endVinylTransition();
          }
          if (ps === 'opened') {
            scheduleVinylSettled(currentVinylEffectKind === 'special-bg' ? 600 : 1200);
          } else if (ps === 'closing') {
            clearVinylSettled(true);
          } else {
            if (ps === 'opening') {
              vinylClosingUntil = 0;
              syncVinylEffectState(store);
              if (peekCfg().vinylGlass && MD3E.LyricEngine && typeof MD3E.LyricEngine.prepareForVinylOpen === 'function') {
                MD3E.LyricEngine.prepareForVinylOpen();
              }
            }
            clearVinylSettled();
          }
          detectVinylOpen();
          if ((ps === 'opening' || ps === 'opened') && wasOpenBefore && peekCfg().vinylGlass &&
              MD3E.LyricEngine && typeof MD3E.LyricEngine.onVinylOpening === 'function') {
            MD3E.LyricEngine.onVinylOpening();
          }
          if (ps === 'opened' || ps === 'closed') {
            scheduleScan();
          }
        }
        if (al) {
          var nextYrcRaw = al.yrcInfo ? al.yrcInfo.yrc : null;
          var nextLyricCount = al.lyricLines ? al.lyricLines.length : 0;
          var nextLyricOffset = al.offset;
          if (nextYrcRaw !== lastYrcRaw || nextLyricCount !== lastLyricCount || nextLyricOffset !== lastLyricOffset) {
            lastYrcRaw = nextYrcRaw;
            lastLyricCount = nextLyricCount;
            lastLyricOffset = nextLyricOffset;
            if (peekCfg().vinylGlass && MD3E.LyricEngine && typeof MD3E.LyricEngine.onLyricDataChange === 'function') {
              MD3E.LyricEngine.onLyricDataChange();
            }
          }
        }
      } catch (e) {}
    });
  }

  function isVinylOpenNow() {
    var vinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
    if (keepAliveCollapsed) {
      if (!vinyl || vinyl.isConnected === false) {
        exitKeepAliveState(false);
      } else {
        return false;
      }
    }

    var canCheckDomGeometry = Boolean(!document.hidden && (window.innerHeight || 0) >= 120);
    var domVisible = null;
    if (vinyl) {
      var cs = window.getComputedStyle(vinyl);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') <= 0.05) {
        domVisible = false;
      } else if (vinyl.style && vinyl.style.transform && vinyl.style.transform.indexOf('100%') !== -1) {
        domVisible = false;
      } else if (canCheckDomGeometry) {
        var rect = vinyl.getBoundingClientRect();
        domVisible = Boolean(rect.height > 120 && rect.top < (window.innerHeight * 0.5) && rect.bottom > 100);
      }
    }

    var store = getReduxStore();
    if (store && typeof store.getState === 'function') {
      ensureStoreSubscription(store);
      try {
        var vp = store.getState()['page:vinylPage'];
        if (vp && typeof vp.pageState === 'string') {
          var reduxOpen = (vp.pageState === 'opened' || vp.pageState === 'opening');
          if (canCheckDomGeometry && vp.pageState === 'opened' && vinyl && domVisible === false && Date.now() >= vinylClosingUntil) {
            return false;
          }
          if (canCheckDomGeometry && vp.pageState === 'closed' && vinyl && domVisible === true && Date.now() >= vinylClosingUntil) {
            return true;
          }
          return reduxOpen;
        }
      } catch (e) {}
    }

    if (vinyl) {
      if (domVisible === false) return false;
      if (vinyl.classList.contains('is-open') || document.body.classList.contains('is-vinyl-open')) {
        return true;
      }
      if (domVisible !== null) return Boolean(domVisible);
    }
    return Boolean(
      document.body.classList.contains('vinyl-mode') ||
      (document.documentElement && document.documentElement.classList && document.documentElement.classList.contains('vinyl-mode'))
    );
  }

  function loadVinylStyleMap() {
    if (learnedStyleMap) return learnedStyleMap;
    learnedStyleMap = {};
    try {
      var raw = typeof localStorage !== 'undefined' && localStorage.getItem(VINYL_STYLE_MAP_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') learnedStyleMap = parsed;
      }
    } catch (e) {}
    return learnedStyleMap;
  }

  function persistLastVinylKind(kind) {
    if (!kind) return;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(LAST_VINYL_KIND_KEY, kind);
      }
    } catch (e) {}
  }

  function recordVinylStyleKind(rid, kind, dm) {
    if (!kind) return;
    var map = loadVinylStyleMap();
    var changed = false;
    if (rid) {
      var rKey = String(rid);
      if (map[rKey] !== kind) {
        map[rKey] = kind;
        changed = true;
      }
    }
    if (dm && rid) {
      var cKey = String(dm) + '|' + String(rid);
      if (map[cKey] !== kind) {
        map[cKey] = kind;
        changed = true;
      }
    }
    persistLastVinylKind(kind);
    if (!changed) return;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(VINYL_STYLE_MAP_KEY, JSON.stringify(map));
      }
    } catch (e) {}
  }

  function classifyStyleLabel(text) {
    var txt = String(text || '').replace(/\s+/g, '').trim();
    if (!txt) return '';
    if (txt.indexOf('唱片封面') !== -1 && txt.indexOf('全屏') === -1) return 'record-cover';
    if (txt.indexOf('经典黑胶') !== -1 || txt.indexOf('經典黑膠') !== -1 ||
        txt.indexOf('光影黑胶') !== -1 || txt.indexOf('光影黑膠') !== -1) {
      return 'classic-vinyl';
    }
    return 'special-bg';
  }

  function findEffectTitleInRedux(ve, rid) {
    if (!ve || typeof ve !== 'object' || !rid) return '';
    var keys = Object.keys(ve);
    for (var i = 0; i < keys.length; i++) {
      var val = ve[keys[i]];
      if (!Array.isArray(val)) continue;
      for (var j = 0; j < val.length; j++) {
        var item = val[j];
        if (!item || typeof item !== 'object') continue;
        var itemId = item.resourceId || item.id || item.effectId;
        if (itemId != null && String(itemId) === String(rid)) {
          return String(item.name || item.title || item.resourceName || '');
        }
      }
    }
    return '';
  }

  function detectVinylEffectKind(store) {
    var s = store || getReduxStore();
    var ve = null;
    if (s && typeof s.getState === 'function') {
      try {
        ve = s.getState()['page:vinylEffect'];
      } catch (e) {}
    }

    var vinylRoot = document.querySelector('[class*="VinylPageContainer_"], #page_pc_songplay, #vinyl-page-container');
    if (!ve && !vinylRoot) {
      return currentVinylEffectKind || 'classic-vinyl';
    }
    var rid = ve && ve.currentResourceId != null ? String(ve.currentResourceId) : '';
    var dm = ve && ve.displayMode != null ? String(ve.displayMode) : '';
    var map = loadVinylStyleMap();

    var panel = document.querySelector('#page_pc_songplay_style_card_choose, [class*="ModeSwitcherSideContainer_"]');
    if (panel) {
      var selCard = panel.querySelector('[class*="EffectCardContainer_"] .selected');
      if (selCard) {
        var cardWrap = selCard.closest ? selCard.closest('[class*="EffectCardContainer_"]') : null;
        var selKind = classifyStyleLabel(cardWrap ? cardWrap.textContent : '');
        if (selKind) {
          recordVinylStyleKind(rid, selKind, dm);
          return selKind;
        }
      }
    }

    if (dm && rid && map[dm + '|' + rid]) {
      return map[dm + '|' + rid];
    }
    if (rid && map[rid]) {
      return map[rid];
    }

    if (rid && ve) {
      var reduxTitle = findEffectTitleInRedux(ve, rid);
      if (reduxTitle) {
        var reduxKind = classifyStyleLabel(reduxTitle);
        if (reduxKind) {
          recordVinylStyleKind(rid, reduxKind, dm);
          return reduxKind;
        }
      }
    }

    if (vinylRoot) {
      if (vinylRoot.querySelector('[class*="CoverPageContainer_"], [class*="LyricEffectPageContainer_"], [class*="SoundEffectAnimationContainer_"]')) {
        return 'special-bg';
      }
      if (vinylRoot.querySelector('[class*="VinylCoverContainer_"]')) {
        return 'record-cover';
      }
    }

    if (rid && /^(?:album_?cover|vinyl_?cover|cover_?card|record_?cover|cover)$/i.test(rid)) {
      return 'record-cover';
    }
    if (dm && dm !== 'classic' && dm !== 'standard' && dm !== 'vinyl' && dm !== 'default') {
      return 'special-bg';
    }
    if (!rid || rid === 'default' || rid === 'classic') {
      return 'classic-vinyl';
    }
    return 'special-bg';
  }

  function syncVinylEffectState(store) {
    var s = store || getReduxStore();
    var vp = null;
    if (s && typeof s.getState === 'function') {
      try {
        vp = s.getState()['page:vinylPage'];
      } catch (e) {}
    }
    if ((vp && vp.pageState === 'closing') || Date.now() < vinylClosingUntil) {
      return;
    }

    var nextKind = detectVinylEffectKind(s);
    var cfg = peekCfg();
    var isRnp = document.body.classList.contains('rnp-lyric-page-open');
    var coverActive = Boolean(cfg.vinylGlass && !isRnp && nextKind === 'record-cover');
    var yieldBg = Boolean(!isRnp && nextKind === 'special-bg');
    var prevYield = document.body.classList.contains('md3e-player-native-bg-yield');
    var prevCoverActive = document.body.classList.contains('md3e-am-cover-active');

    var prevKind = currentVinylEffectKind;
    currentVinylEffectKind = nextKind;
    if (nextKind !== prevKind) {
      persistLastVinylKind(nextKind);
    }
    if (document.body && document.body.classList) {
      if (prevCoverActive !== coverActive) document.body.classList.toggle('md3e-am-cover-active', coverActive);
      if (prevYield !== yieldBg) document.body.classList.toggle('md3e-player-native-bg-yield', yieldBg);
    }

    if (prevCoverActive !== coverActive) {
      syncAppleMusicPlayer();
    }
    if (prevYield !== yieldBg && MD3E.BgManager) {
      var ts = MD3E.CoverTracker ? MD3E.CoverTracker.getState() : {};
      if (typeof MD3E.BgManager.syncPlayerStageBackground === 'function') {
        MD3E.BgManager.syncPlayerStageBackground(ts.highResCover, cfg, ts.coverImgEl);
      }
      if (typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
        MD3E.BgManager.syncAuroraAnimationState();
      }
    }
    syncModeDrawerStagePanel();
  }

  function removeLegacyModeShieldBanner() {
    var banners = document.querySelectorAll('.md3e-mode-shield-banner');
    for (var i = 0; i < banners.length; i++) {
      if (banners[i] && banners[i].parentNode) banners[i].parentNode.removeChild(banners[i]);
    }
    var shielded = document.querySelectorAll('.md3e-mode-shielded');
    for (var j = 0; j < shielded.length; j++) {
      shielded[j].classList.remove('md3e-mode-shielded');
    }
  }

  function drawerTr(key, fallback) {
    if (MD3E.I18n && typeof MD3E.I18n.t === 'function') {
      var v = MD3E.I18n.t(key);
      if (v && v !== key) return v;
    }
    return fallback;
  }

  function syncModeDrawerStagePanel() {
    var panel = document.querySelector('#page_pc_songplay_style_card_choose, [class*="ModeSwitcherSideContainer_"]');
    if (!panel) return;

    var cfg = peekCfg();
    var isRnp = document.body.classList.contains('rnp-lyric-page-open');
    if (!cfg.vinylGlass || isRnp) {
      var stale = panel.querySelectorAll('.md3e-drawer-stage');
      for (var sIdx = 0; sIdx < stale.length; sIdx++) {
        if (stale[sIdx].parentNode) stale[sIdx].parentNode.removeChild(stale[sIdx]);
      }
      return;
    }

    var wrapper = panel.querySelector('.effect-wrapper');
    var box = panel.querySelector('.md3e-drawer-stage');
    if (!box) {
      box = document.createElement('div');
      box.className = 'md3e-drawer-stage';
      box.innerHTML =
        '<div class="md3e-drawer-stage-head">' +
          '<div class="md3e-drawer-stage-title-wrap">' +
            '<span class="md3e-drawer-stage-title"></span>' +
            '<span class="md3e-drawer-stage-badge"></span>' +
          '</div>' +
          '<button type="button" class="md3e-drawer-stage-fold"></button>' +
        '</div>' +
        '<div class="md3e-drawer-stage-body">' +
          '<div class="md3e-drawer-group">' +
            '<div class="md3e-drawer-row-label" data-label="bg"></div>' +
            '<div class="md3e-drawer-seg">' +
              '<button type="button" class="md3e-drawer-pill" data-bg="cover-mesh"></button>' +
              '<button type="button" class="md3e-drawer-pill" data-bg="theme-bg"></button>' +
              '<button type="button" class="md3e-drawer-pill" data-bg="native"></button>' +
            '</div>' +
          '</div>' +
          '<div class="md3e-drawer-group is-separated">' +
            '<div class="md3e-drawer-row-label" data-label="lyric"></div>' +
            '<div class="md3e-drawer-chips">' +
              '<button type="button" class="md3e-drawer-pill" data-toggle="lyricAmllTtml"></button>' +
              '<button type="button" class="md3e-drawer-pill" data-toggle="lyricDuetAlign"></button>' +
              '<button type="button" class="md3e-drawer-pill" data-toggle="lyricBgVocals"></button>' +
              '<button type="button" class="md3e-drawer-pill" data-toggle="lyricRomaji"></button>' +
              '<button type="button" class="md3e-drawer-pill" data-toggle="lyricShadow"></button>' +
            '</div>' +
          '</div>' +
        '</div>';

      box.addEventListener('mousedown', function (ev) { ev.stopPropagation(); });
      box.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var foldBtn = ev.target && ev.target.closest ? ev.target.closest('.md3e-drawer-stage-fold') : null;
        if (foldBtn) {
          drawerStageCollapsed = !drawerStageCollapsed;
          syncModeDrawerStagePanel();
          return;
        }
        var bgBtn = ev.target && ev.target.closest ? ev.target.closest('[data-bg]') : null;
        if (bgBtn) {
          var bgVal = bgBtn.getAttribute('data-bg');
          if (bgVal === 'native') {
            MD3E.Config.set({ playerCustomBg: false });
          } else {
            MD3E.Config.set({
              playerCustomBg: true,
              playerBgMode: bgVal === 'theme-bg' ? 'theme-bg' : 'cover-mesh'
            });
          }
          syncModeDrawerStagePanel();
          return;
        }
        var toggleBtn = ev.target && ev.target.closest ? ev.target.closest('[data-toggle]') : null;
        if (toggleBtn) {
          var tKey = toggleBtn.getAttribute('data-toggle');
          var cur = peekCfg();
          var curVal = (tKey === 'lyricDuetAlign' || tKey === 'lyricBgVocals' || tKey === 'lyricShadow')
            ? (cur[tKey] !== false)
            : Boolean(cur[tKey]);
          var patch = {};
          patch[tKey] = !curVal;
          MD3E.Config.set(patch);
          syncModeDrawerStagePanel();
        }
      });
    }

    if (wrapper) {
      box.classList.remove('is-panel-direct');
      if (box.parentNode !== wrapper || wrapper.firstElementChild !== box) {
        wrapper.insertBefore(box, wrapper.firstChild);
      }
    } else {
      box.classList.add('is-panel-direct');
      var anchorLine = panel.querySelector('.line') || panel.querySelector('.modes');
      if (anchorLine && anchorLine.parentNode && box.previousElementSibling !== anchorLine) {
        anchorLine.parentNode.insertBefore(box, anchorLine.nextSibling);
      } else if (!box.parentNode) {
        panel.appendChild(box);
      }
    }

    var isYield = document.body.classList.contains('md3e-player-native-bg-yield');
    var activeBg = (cfg.playerCustomBg === false || isYield) ? 'native' : (cfg.playerBgMode === 'theme-bg' ? 'theme-bg' : 'cover-mesh');
    var nextSig = (cfg.language || '') + '|' + (drawerStageCollapsed ? 1 : 0) + '|' + (isYield ? 1 : 0) + '|' + activeBg + '|' +
      (cfg.lyricAmllTtml ? 1 : 0) + '|' + (cfg.lyricDuetAlign !== false ? 1 : 0) + '|' +
      (cfg.lyricBgVocals !== false ? 1 : 0) + '|' + (cfg.lyricRomaji ? 1 : 0) + '|' +
      (cfg.lyricShadow !== false ? 1 : 0) + '|' +
      (cfg.playerCustomBg !== false ? 1 : 0);
    if (box.__md3eSig === nextSig) return;
    box.__md3eSig = nextSig;

    box.classList.toggle('is-collapsed', drawerStageCollapsed);
    var titleEl = box.querySelector('.md3e-drawer-stage-title');
    if (titleEl) titleEl.textContent = drawerTr('drawerStage.title', 'MD3E 舞台與背景');
    var foldEl = box.querySelector('.md3e-drawer-stage-fold');
    if (foldEl) {
      foldEl.textContent = drawerStageCollapsed
        ? drawerTr('drawerStage.expand', '展開')
        : drawerTr('drawerStage.fold', '收合');
    }
    var badgeEl = box.querySelector('.md3e-drawer-stage-badge');
    if (badgeEl) {
      badgeEl.textContent = drawerTr('drawerStage.yieldHint', '原版特效背景');
      badgeEl.classList.toggle('is-visible', isYield);
    }
    var bgLabelEl = box.querySelector('.md3e-drawer-row-label[data-label="bg"]');
    if (bgLabelEl) bgLabelEl.textContent = drawerTr('drawerStage.bgLabel', '播放頁背景');
    var lyricLabelEl = box.querySelector('.md3e-drawer-row-label[data-label="lyric"]');
    if (lyricLabelEl) lyricLabelEl.textContent = drawerTr('drawerStage.lyricLabel', '歌詞選項');
    var bgLabels = {
      'cover-mesh': drawerTr('drawerStage.bgMesh', '流光混色'),
      'theme-bg': drawerTr('drawerStage.bgTheme', '跟隨主題'),
      'native': drawerTr('drawerStage.bgNative', '主題原版')
    };
    var bgBtns = box.querySelectorAll('[data-bg]');
    for (var bi = 0; bi < bgBtns.length; bi++) {
      var bKind = bgBtns[bi].getAttribute('data-bg');
      bgBtns[bi].textContent = bgLabels[bKind] || bKind;
      bgBtns[bi].classList.toggle('is-active', bKind === activeBg);
      bgBtns[bi].classList.toggle('is-yield', bKind === 'native' && isYield);
    }

    var toggleMeta = {
      lyricAmllTtml: { label: drawerTr('drawerStage.amllTtml', 'AMLL 歌詞'), on: Boolean(cfg.lyricAmllTtml) },
      lyricDuetAlign: { label: drawerTr('drawerStage.duet', '對唱分列'), on: cfg.lyricDuetAlign !== false },
      lyricBgVocals: { label: drawerTr('drawerStage.bgVocals', '和聲小字'), on: cfg.lyricBgVocals !== false },
      lyricRomaji: { label: drawerTr('drawerStage.romaji', '羅馬音'), on: Boolean(cfg.lyricRomaji) },
      lyricShadow: { label: drawerTr('drawerStage.shadow', '歌詞陰影'), on: cfg.lyricShadow !== false }
    };
    var tBtns = box.querySelectorAll('[data-toggle]');
    for (var ti = 0; ti < tBtns.length; ti++) {
      var tk = tBtns[ti].getAttribute('data-toggle');
      var meta = toggleMeta[tk];
      if (!meta) continue;
      tBtns[ti].textContent = meta.label;
      tBtns[ti].classList.toggle('is-active', meta.on);
    }
  }

  function endVinylTransition() {
    if (vinylTransitionTimer !== null) {
      clearTimeout(vinylTransitionTimer);
      vinylTransitionTimer = null;
    }
    if (document.body && document.body.classList.contains('md3e-vinyl-transitioning')) {
      document.body.classList.remove('md3e-vinyl-transitioning');
      if (MD3E.BgManager && typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
        MD3E.BgManager.syncAuroraAnimationState();
      }
    }
  }

  function isNativePlayerBgShowing() {
    var body = document.body;
    if (!body) return false;
    if (body.classList.contains('rnp-lyric-page-open')) {
      return false;
    }
    var cfg = peekCfg();
    return Boolean(
      !cfg.vinylGlass ||
      cfg.playerCustomBg === false ||
      currentVinylEffectKind === 'special-bg' ||
      body.classList.contains('md3e-player-bg-native') ||
      body.classList.contains('md3e-player-native-bg-yield')
    );
  }

  function splitCssList(str) {
    if (!str || typeof str !== 'string') return [];
    var out = [];
    var depth = 0;
    var start = 0;
    for (var i = 0; i < str.length; i++) {
      var ch = str.charAt(i);
      if (ch === '(') depth++;
      else if (ch === ')' && depth > 0) depth--;
      else if (ch === ',' && depth === 0) {
        var part = str.slice(start, i).trim();
        if (part) out.push(part);
        start = i + 1;
      }
    }
    var tail = str.slice(start).trim();
    if (tail) out.push(tail);
    return out;
  }

  function parseCssDurationMs(token) {
    if (!token || typeof token !== 'string') return 0;
    var t = token.trim().toLowerCase();
    var num = parseFloat(t);
    if (!Number.isFinite(num) || num <= 0) return 0;
    if (t.slice(-2) === 'ms') return num;
    if (t.slice(-1) === 's') return num * 1000;
    return 0;
  }

  function isSafeWaapiEasing(val) {
    if (!val || typeof val !== 'string') return false;
    var v = val.trim();
    if (!v) return false;
    var lower = v.toLowerCase();
    if (lower === 'none' || lower === 'initial' || lower === 'inherit' || lower === 'unset') return false;
    if (lower === 'ease' || lower === 'ease-in' || lower === 'ease-out' || lower === 'ease-in-out' ||
        lower === 'linear' || lower === 'step-start' || lower === 'step-end') {
      return true;
    }
    return /^(?:cubic-bezier|steps)\([^)]+\)$/i.test(v);
  }

  function extractMotionFromStyle(cs) {
    if (!cs) return null;
    var props = splitCssList(cs.transitionProperty || '');
    var durs = splitCssList(cs.transitionDuration || '');
    var eases = splitCssList(cs.transitionTimingFunction || '');
    var bestPropRank = -1;
    var bestDur = 0;
    var bestEase = '';
    for (var i = 0; i < props.length; i++) {
      var prop = String(props[i] || '').trim().toLowerCase();
      if (prop === 'none') continue;
      var rank = prop === 'transform' ? 2 : (prop === 'all' ? 1 : 0);
      if (rank === 0) continue;
      var durToken = durs.length ? durs[i % durs.length] : '';
      var dur = parseCssDurationMs(durToken);
      if (dur < 60 || dur > 1200) continue;
      var easeToken = eases.length ? eases[i % eases.length] : '';
      var easing = isSafeWaapiEasing(easeToken) ? easeToken.trim() : DEFAULT_VINYL_MOTION.easing;
      if (rank > bestPropRank) {
        bestPropRank = rank;
        bestDur = dur;
        bestEase = easing;
      }
    }
    if (bestPropRank >= 1) {
      return { duration: Math.round(bestDur), easing: bestEase };
    }
    var animName = cs.animationName ? String(cs.animationName).trim().toLowerCase() : 'none';
    if (animName && animName !== 'none') {
      var animDurs = splitCssList(cs.animationDuration || '');
      var animEases = splitCssList(cs.animationTimingFunction || '');
      for (var j = 0; j < animDurs.length; j++) {
        var aDur = parseCssDurationMs(animDurs[j]);
        if (aDur >= 60 && aDur <= 1200) {
          var aEaseToken = animEases.length ? animEases[j % animEases.length] : '';
          return {
            duration: Math.round(aDur),
            easing: isSafeWaapiEasing(aEaseToken) ? aEaseToken.trim() : DEFAULT_VINYL_MOTION.easing
          };
        }
      }
    }
    return null;
  }

  function applyVinylMotionCssVars(motion) {
    if (!motion) return;
    var root = document.documentElement;
    if (!root || !root.style || typeof root.style.setProperty !== 'function') return;
    var sig = motion.duration + '|' + motion.easing;
    if (sig === lastVinylMotionVarSig) return;
    lastVinylMotionVarSig = sig;
    root.style.setProperty('--md3e-vinyl-motion-dur', motion.duration + 'ms');
    root.style.setProperty('--md3e-vinyl-motion-ease', motion.easing);
  }

  function captureNativeVinylMotion(vinylEl) {
    if (document.body && document.body.classList && document.body.classList.contains('md3e-stage-keepalive-animating')) {
      return cachedNativeVinylMotion;
    }
    var vinyl = vinylEl || document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
    if (!vinyl || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
      return cachedNativeVinylMotion;
    }
    try {
      var cs = window.getComputedStyle(vinyl);
      var parsed = extractMotionFromStyle(cs);
      if (parsed) {
        cachedNativeVinylMotion = parsed;
        applyVinylMotionCssVars(parsed);
      }
    } catch (e) {}
    return cachedNativeVinylMotion;
  }

  function readNativeVinylMotion(vinylEl) {
    var captured = captureNativeVinylMotion(vinylEl);
    return captured || cachedNativeVinylMotion || DEFAULT_VINYL_MOTION;
  }

  function cancelKeepAliveAnim() {
    if (keepAliveAnim) {
      try { keepAliveAnim.onfinish = null; } catch (e) {}
      try { keepAliveAnim.cancel(); } catch (e) {}
      keepAliveAnim = null;
    }
  }

  function clearKeepAliveTimers() {
    cancelKeepAliveAnim();
    if (keepAliveParkTimer !== null) {
      clearTimeout(keepAliveParkTimer);
      keepAliveParkTimer = null;
    }
    if (keepAliveExpandTimer !== null) {
      clearTimeout(keepAliveExpandTimer);
      keepAliveExpandTimer = null;
    }
    if (keepAliveExpandRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(keepAliveExpandRaf);
      keepAliveExpandRaf = 0;
    }
  }

  function setKeepAliveVideosPaused(paused) {
    try {
      var vinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
      if (!vinyl || !vinyl.querySelectorAll) return;
      var videos = vinyl.querySelectorAll('video');
      for (var i = 0; i < videos.length; i++) {
        var v = videos[i];
        if (!v) continue;
        if (paused) {
          if (!v.paused && typeof v.pause === 'function') {
            v.__md3ePausedByKeepAlive = true;
            try { v.pause(); } catch (e) {}
          }
        } else if (v.__md3ePausedByKeepAlive) {
          v.__md3ePausedByKeepAlive = false;
          if (typeof v.play === 'function') {
            try { v.play(); } catch (e) {}
          }
        }
      }
    } catch (e) {}
  }

  function stripNcmVinylShellClassesForKeepAlive(saveFlags) {
    var htmlEl = document.documentElement;
    var bodyEl = document.body;
    if (saveFlags && !keepAliveShellClassesStripped) {
      keepAliveSavedHtmlVinylMode = Boolean(htmlEl && htmlEl.classList && htmlEl.classList.contains('vinyl-mode'));
      keepAliveSavedHtmlMainHidden = Boolean(htmlEl && htmlEl.classList && htmlEl.classList.contains('vinyl-mainpage-hidden'));
      keepAliveSavedBodyVinylMode = Boolean(bodyEl && bodyEl.classList && bodyEl.classList.contains('vinyl-mode'));
      keepAliveSavedBodyMainHidden = Boolean(bodyEl && bodyEl.classList && bodyEl.classList.contains('vinyl-mainpage-hidden'));
    }
    keepAliveShellClassesStripped = true;
    if (htmlEl && htmlEl.classList) {
      htmlEl.classList.remove('vinyl-mode', 'vinyl-mainpage-hidden');
    }
    if (bodyEl && bodyEl.classList) {
      bodyEl.classList.remove('vinyl-mode', 'vinyl-mainpage-hidden');
    }
  }

  function restoreNcmVinylShellClassesFromKeepAlive(includeMainHidden) {
    var htmlEl = document.documentElement;
    var bodyEl = document.body;
    if (htmlEl && htmlEl.classList) {
      if (keepAliveSavedHtmlVinylMode) htmlEl.classList.add('vinyl-mode');
      if (includeMainHidden && keepAliveSavedHtmlMainHidden) htmlEl.classList.add('vinyl-mainpage-hidden');
    }
    if (bodyEl && bodyEl.classList) {
      if (keepAliveSavedBodyVinylMode) bodyEl.classList.add('vinyl-mode');
      if (includeMainHidden && keepAliveSavedBodyMainHidden) bodyEl.classList.add('vinyl-mainpage-hidden');
    }
    if (includeMainHidden) {
      keepAliveShellClassesStripped = false;
    }
  }

  function installKeepAliveParkGuard() {
    if (typeof HTMLCanvasElement === 'undefined' || !HTMLCanvasElement.prototype || HTMLCanvasElement.prototype.__md3eParkGuarded) return;
    var origGetContext = HTMLCanvasElement.prototype.getContext;
    if (typeof origGetContext !== 'function') return;
    HTMLCanvasElement.prototype.__md3eParkGuarded = true;
    HTMLCanvasElement.prototype.getContext = function (type, attrs) {
      var ctx = origGetContext.apply(this, arguments);
      if (!ctx || ctx.__md3eParkWrapped) return ctx;
      var canvasEl = this;
      var isMd3e = Boolean(canvasEl && canvasEl.id && String(canvasEl.id).indexOf('md3e-') === 0);
      if (isMd3e) return ctx;
      var cachedParent = null;
      var cachedInVinyl = false;
      function isVinylCanvas() {
        if (!canvasEl.isConnected) return false;
        var p = canvasEl.parentNode;
        if (p !== cachedParent) {
          cachedParent = p;
          cachedInVinyl = Boolean(canvasEl.closest && canvasEl.closest('[class*="VinylPageContainer_"]'));
        }
        return cachedInVinyl;
      }
      var methods = (type === '2d')
        ? ['clearRect', 'drawImage', 'fillRect']
        : (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl')
          ? ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'clear', 'blitFramebuffer']
          : null;
      if (!methods) return ctx;
      ctx.__md3eParkWrapped = true;
      for (var i = 0; i < methods.length; i++) {
        (function (m) {
          var fn = ctx[m];
          if (typeof fn !== 'function') return;
          ctx[m] = function () {
            if (keepAliveParked && isVinylCanvas()) return;
            return fn.apply(this, arguments);
          };
        })(methods[i]);
      }
      return ctx;
    };
  }

  function canUseKeepAliveStage() {
    var cfg = peekCfg();
    var body = document.body;
    if (!cfg || !cfg.vinylGlass || !body) return false;
    if (body.classList.contains('rnp-lyric-page-open')) {
      return false;
    }
    if (!isNativePlayerBgShowing()) return false;
    var vinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
    if (!vinyl || vinyl.isConnected === false) return false;
    var store = getReduxStore();
    if (store && typeof store.getState === 'function') {
      ensureStoreSubscription(store);
      try {
        var vp = store.getState()['page:vinylPage'];
        if (vp && typeof vp.pageState === 'string') {
          return vp.pageState === 'opened';
        }
      } catch (e) {}
    }
    return isVinylOpenNow();
  }

  function collapseKeepAliveStage() {
    var vinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
    var vh = window.innerHeight || 720;
    var startY = 0;
    if (vinyl && typeof vinyl.getBoundingClientRect === 'function') {
      var curRect = vinyl.getBoundingClientRect();
      startY = Math.max(0, Math.min(vh, Math.round(curRect.top || 0)));
    }
    var motion = readNativeVinylMotion(vinyl);
    var collapseRatio = vh > 0 ? Math.max(0.25, Math.min(1, (vh - startY) / vh)) : 1;
    var collapseDur = startY > 2 ? Math.max(90, Math.round(motion.duration * collapseRatio)) : motion.duration;
    clearKeepAliveTimers();
    keepAliveCollapsed = true;
    keepAliveParked = false;
    stripNcmVinylShellClassesForKeepAlive(true);
    var body = document.body;
    var htmlEl = document.documentElement;
    if (htmlEl && htmlEl.classList) {
      htmlEl.classList.add('md3e-stage-keepalive-hidden');
    }
    if (body && body.classList) {
      body.classList.remove('md3e-vinyl-open', 'md3e-vinyl-settled', 'md3e-stage-keepalive-parked');
      body.classList.add('md3e-stage-keepalive-animating', 'md3e-stage-keepalive-hidden');
    }
    beginVinylTransition(collapseDur + 40);
    clearVinylSettled(true);
    if (MD3E.LyricEngine && typeof MD3E.LyricEngine.onVinylClosing === 'function') {
      MD3E.LyricEngine.onVinylClosing();
    }
    if (MD3E.BgManager && typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
      MD3E.BgManager.syncAuroraAnimationState();
    }
    var finished = false;
    function finishCollapse() {
      if (finished) return;
      finished = true;
      if (keepAliveParkTimer !== null) {
        clearTimeout(keepAliveParkTimer);
        keepAliveParkTimer = null;
      }
      if (!keepAliveCollapsed) return;
      keepAliveParked = true;
      if (document.body && document.body.classList) {
        document.body.classList.add('md3e-stage-keepalive-parked');
      }
      cancelKeepAliveAnim();
      if (document.body && document.body.classList) {
        document.body.classList.remove('md3e-stage-keepalive-animating');
      }
      setKeepAliveVideosPaused(true);
    }
    if (vinyl && typeof vinyl.animate === 'function') {
      try {
        keepAliveAnim = vinyl.animate(
          [
            { transform: 'translate3d(0, ' + startY + 'px, 0)' },
            { transform: 'translate3d(0, 100%, 0)' }
          ],
          {
            duration: collapseDur,
            easing: motion.easing,
            fill: 'forwards'
          }
        );
        if (keepAliveAnim) {
          keepAliveAnim.onfinish = finishCollapse;
        }
      } catch (e) {
        keepAliveAnim = null;
      }
    }
    keepAliveParkTimer = setTimeout(finishCollapse, collapseDur + 40);
  }

  function expandKeepAliveStage() {
    var vinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
    var vh = window.innerHeight || 720;
    var wasParked = keepAliveParked;
    var curY = vh;
    var startTransform = 'translate3d(0, 100%, 0)';
    if (!wasParked && vinyl && typeof vinyl.getBoundingClientRect === 'function') {
      var curRect = vinyl.getBoundingClientRect();
      curY = Math.max(0, Math.min(vh, Math.round(curRect.top || 0)));
      startTransform = 'translate3d(0, ' + curY + 'px, 0)';
    }
    var motion = readNativeVinylMotion(vinyl);
    var expandRatio = (!wasParked && vh > 0) ? Math.max(0.25, Math.min(1, curY / vh)) : 1;
    var expandDur = (!wasParked && curY < vh - 2) ? Math.max(90, Math.round(motion.duration * expandRatio)) : motion.duration;
    clearKeepAliveTimers();
    vinylClosingUntil = 0;
    keepAliveCollapsed = false;
    keepAliveParked = false;
    var body = document.body;
    var htmlEl = document.documentElement;
    if (body && body.classList) {
      body.classList.remove('md3e-stage-keepalive-parked', 'md3e-stage-keepalive-hidden');
      body.classList.add('md3e-stage-keepalive-animating', 'md3e-vinyl-open');
    }
    if (htmlEl && htmlEl.classList) {
      htmlEl.classList.remove('md3e-stage-keepalive-hidden');
    }
    beginVinylTransition(expandDur + 40);
    var postCommitDone = false;
    function runPostCommitWakeups() {
      keepAliveExpandRaf = 0;
      if (postCommitDone || keepAliveCollapsed) return;
      postCommitDone = true;
      setKeepAliveVideosPaused(false);
      if (MD3E.LyricEngine && typeof MD3E.LyricEngine.onVinylOpening === 'function') {
        MD3E.LyricEngine.onVinylOpening();
      }
      if (MD3E.BgManager) {
        if (typeof MD3E.BgManager.flushPendingPlayerBg === 'function') {
          MD3E.BgManager.flushPendingPlayerBg();
        }
        if (typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
          MD3E.BgManager.syncAuroraAnimationState();
        }
      }
    }
    var finished = false;
    function finishExpand() {
      if (finished) return;
      finished = true;
      if (keepAliveExpandTimer !== null) {
        clearTimeout(keepAliveExpandTimer);
        keepAliveExpandTimer = null;
      }
      if (keepAliveExpandRaf && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(keepAliveExpandRaf);
        keepAliveExpandRaf = 0;
      }
      if (keepAliveCollapsed) return;
      runPostCommitWakeups();
      cancelKeepAliveAnim();
      restoreNcmVinylShellClassesFromKeepAlive(true);
      if (document.body && document.body.classList) {
        document.body.classList.remove('md3e-stage-keepalive-animating');
      }
      endVinylTransition();
      scheduleVinylSettled(200);
    }
    if (vinyl && typeof vinyl.animate === 'function') {
      try {
        keepAliveAnim = vinyl.animate(
          [
            { transform: startTransform },
            { transform: 'translate3d(0, 0, 0)' }
          ],
          {
            duration: expandDur,
            easing: motion.easing,
            fill: 'forwards'
          }
        );
        if (keepAliveAnim) {
          keepAliveAnim.onfinish = finishExpand;
        }
      } catch (e) {
        keepAliveAnim = null;
      }
    }
    keepAliveExpandTimer = setTimeout(finishExpand, expandDur + 40);
    if (typeof requestAnimationFrame === 'function') {
      keepAliveExpandRaf = requestAnimationFrame(runPostCommitWakeups);
    } else {
      runPostCommitWakeups();
    }
  }

  function exitKeepAliveState(restoreNative) {
    clearKeepAliveTimers();
    setKeepAliveVideosPaused(false);
    keepAliveCollapsed = false;
    keepAliveParked = false;
    keepAliveShellClassesStripped = false;
    var body = document.body;
    var htmlEl = document.documentElement;
    if (body && body.classList) {
      body.classList.remove('md3e-stage-keepalive-hidden', 'md3e-stage-keepalive-parked', 'md3e-stage-keepalive-animating');
    }
    if (htmlEl && htmlEl.classList) {
      htmlEl.classList.remove('md3e-stage-keepalive-hidden');
    }
    if (restoreNative) {
      restoreNcmVinylShellClassesFromKeepAlive(true);
    }
  }

  function beginVinylTransition(durationMs) {
    if (vinylTransitionTimer !== null) {
      clearTimeout(vinylTransitionTimer);
      vinylTransitionTimer = null;
    }
    if (document.body && !document.body.classList.contains('md3e-vinyl-transitioning')) {
      document.body.classList.add('md3e-vinyl-transitioning');
      if (MD3E.BgManager && typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
        MD3E.BgManager.syncAuroraAnimationState();
      }
    }
    vinylTransitionTimer = setTimeout(function () {
      vinylTransitionTimer = null;
      endVinylTransition();
    }, typeof durationMs === 'number' ? durationMs : 420);
  }

  function clearVinylSettled(markClosing) {
    if (markClosing) {
      vinylClosingUntil = Date.now() + 900;
    }
    if (vinylSettleTimer !== null) {
      clearTimeout(vinylSettleTimer);
      vinylSettleTimer = null;
    }
    if (document.body.classList.contains('md3e-vinyl-settled')) {
      document.body.classList.remove('md3e-vinyl-settled');
      if (MD3E.BgManager && typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
        MD3E.BgManager.syncAuroraAnimationState();
      }
    }
  }

  function isVinylCoveringViewport() {
    var vinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
    if (!vinyl) return false;
    var cs = window.getComputedStyle(vinyl);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') <= 0.95) {
      return false;
    }
    var rect = vinyl.getBoundingClientRect();
    return rect.top <= 4 && rect.height >= ((window.innerHeight || 600) - 16);
  }

  function scheduleVinylSettled(delayMs) {
    if (vinylSettleTimer !== null) {
      clearTimeout(vinylSettleTimer);
      vinylSettleTimer = null;
    }
    if (!isVinylOpenNow()) {
      clearVinylSettled();
      return;
    }
    var now = Date.now();
    if (now < vinylClosingUntil) {
      var waitMs = Math.max(vinylClosingUntil - now, typeof delayMs === 'number' ? delayMs : 520);
      vinylSettleTimer = setTimeout(function () {
        vinylSettleTimer = null;
        if (Date.now() >= vinylClosingUntil && isVinylOpenNow() && isVinylCoveringViewport()) {
          document.body.classList.add('md3e-vinyl-settled');
          if (MD3E.BgManager && typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
            MD3E.BgManager.syncAuroraAnimationState();
          }
        }
      }, waitMs);
      return;
    }
    if (delayMs === 0 && isVinylCoveringViewport()) {
      document.body.classList.add('md3e-vinyl-settled');
      if (MD3E.BgManager && typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
        MD3E.BgManager.syncAuroraAnimationState();
      }
      return;
    }
    vinylSettleTimer = setTimeout(function () {
      vinylSettleTimer = null;
      if (Date.now() >= vinylClosingUntil && isVinylOpenNow() && isVinylCoveringViewport()) {
        document.body.classList.add('md3e-vinyl-settled');
        if (MD3E.BgManager && typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
          MD3E.BgManager.syncAuroraAnimationState();
        }
      }
    }, typeof delayMs === 'number' ? delayMs : 520);
  }

  function detectVinylOpen() {
    var wasOpen = document.body.classList.contains('md3e-vinyl-open');
    var isOpen = isVinylOpenNow();
    if (isOpen !== wasOpen) {
      document.body.classList.toggle('md3e-vinyl-open', isOpen);
      if (!isOpen) {
        clearVinylSettled();
      } else {
        scheduleVinylSettled(currentVinylEffectKind === 'special-bg' ? 600 : 1200);
      }
      if (MD3E.BgManager && typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
        MD3E.BgManager.syncAuroraAnimationState();
      }
    } else if (!isOpen) {
      clearVinylSettled();
    }
    if (isOpen) {
      syncVinylEffectState();
      if (!wasOpen) {
        syncAppleMusicPlayer();
        if (MD3E.BgManager && typeof MD3E.BgManager.flushPendingPlayerBg === 'function') {
          MD3E.BgManager.flushPendingPlayerBg();
        }
      }
    }
    if (isOpen !== wasOpen && MD3E.LyricEngine) {
      if (!isOpen && typeof MD3E.LyricEngine.onVinylClosing === 'function') {
        MD3E.LyricEngine.onVinylClosing();
      } else if (isOpen && peekCfg().vinylGlass) {
        if (typeof MD3E.LyricEngine.onVinylOpening === 'function') {
          MD3E.LyricEngine.onVinylOpening();
        } else if (typeof MD3E.LyricEngine.scanNow === 'function') {
          MD3E.LyricEngine.scanNow();
        }
      }
    }
    return isOpen;
  }

  function syncAppleMusicPlayer(coverUrl) {
    var trackerState = MD3E.CoverTracker ? MD3E.CoverTracker.getState() : {};
    var fallbackUrl = trackerState.coverSrc || '';
    var targetUrl = (typeof coverUrl === 'string' && coverUrl) ? coverUrl : (trackerState.highResCover || fallbackUrl);
    if (targetUrl) {
      lastAmCoverUrl = targetUrl;
    }

    var cfg = peekCfg();
    var isRnp = document.body.classList.contains('rnp-lyric-page-open');
    var coverModeOn = Boolean(cfg.vinylGlass && !isRnp && currentVinylEffectKind === 'record-cover');
    if (!coverModeOn) {
      var allVinylHosts = document.querySelectorAll('[class*="VinylPageContainer_"] .vinyl, [class*="VinylPageContainer_"] [class*="VinylCoverContainer_"], #page_pc_songplay .vinyl');
      for (var vh = 0; vh < allVinylHosts.length; vh++) {
        allVinylHosts[vh].classList.remove('md3e-am-active');
      }
      var allStages = document.querySelectorAll('[class*="VinylPageContainer_"] .md3e-am-cover-stage, #page_pc_songplay .md3e-am-cover-stage');
      for (var stIdx = 0; stIdx < allStages.length; stIdx++) {
        var stEl = allStages[stIdx];
        if (stEl && stEl.parentNode) stEl.parentNode.removeChild(stEl);
      }
      return;
    }

    var isVinylVisible = document.body.classList.contains('md3e-vinyl-open') || document.body.classList.contains('vinyl-mode');
    if (!isVinylVisible) return;

    var vinylEl = document.querySelector('[class*="VinylPageContainer_"] .vinyl, #page_pc_songplay .vinyl');
    var coverEl = document.querySelector('[class*="VinylPageContainer_"] [class*="VinylCoverContainer_"], #page_pc_songplay [class*="VinylCoverContainer_"]');
    var vinylHost = (vinylEl && vinylEl.offsetWidth > 40 && vinylEl.offsetHeight > 40) ? vinylEl : (coverEl || vinylEl);
    if (!vinylHost) return;

    var staleHosts = document.querySelectorAll('[class*="VinylPageContainer_"] .vinyl.md3e-am-active, [class*="VinylPageContainer_"] [class*="VinylCoverContainer_"].md3e-am-active, #page_pc_songplay .vinyl.md3e-am-active');
    for (var sh = 0; sh < staleHosts.length; sh++) {
      if (staleHosts[sh] !== vinylHost) staleHosts[sh].classList.remove('md3e-am-active');
    }
    var staleStages = document.querySelectorAll('[class*="VinylPageContainer_"] .md3e-am-cover-stage, #page_pc_songplay .md3e-am-cover-stage');
    for (var ss = 0; ss < staleStages.length; ss++) {
      if (staleStages[ss].parentNode && staleStages[ss].parentNode !== vinylHost) {
        staleStages[ss].parentNode.removeChild(staleStages[ss]);
      }
    }

    vinylHost.classList.add('md3e-am-active');
    var stage = vinylHost.querySelector(':scope > .md3e-am-cover-stage') || vinylHost.querySelector('.md3e-am-cover-stage');
    if (!stage) {
      var coverTitle = (MD3E.I18n && typeof MD3E.I18n.t === 'function') ? MD3E.I18n.t('motion.coverTitle') : '點擊切換播放/暫停';
      stage = document.createElement('div');
      stage.className = 'md3e-am-cover-stage';
      stage.innerHTML =
        '<div class="md3e-am-cover-glow"></div>' +
        '<div class="md3e-am-cover-frame" title="' + coverTitle.replace(/"/g, '&quot;') + '"><img class="md3e-am-cover-img" alt=""></div>';
      stage.addEventListener('click', function (ev) {
        ev.stopPropagation();
      });
      var frame = stage.querySelector('.md3e-am-cover-frame');
      frame.addEventListener('click', function (ev) {
        ev.stopPropagation();
        ev.preventDefault();
        animateSpringScale(frame, 0.94, 1, 380);
        var fab = document.querySelector(
          'footer #btn_pc_minibar_play, footer [data-testid="tid_playbar_play_btn"], footer .md3e-play-fab'
        );
        if (fab) fab.click();
      });
      vinylHost.appendChild(stage);
    }

    var img = stage.querySelector('.md3e-am-cover-img');
    if (img && lastAmCoverUrl && img.getAttribute('data-src') !== lastAmCoverUrl) {
      var candidateUrl = lastAmCoverUrl;
      img.setAttribute('data-src', candidateUrl);

      function applyImgWithFade(url) {
        if (img.getAttribute('src') && cfg.motionIntensity !== 'reduced' && typeof requestAnimationFrame === 'function') {
          img.style.opacity = '0.72';
          img.src = url;
          requestAnimationFrame(function () {
            requestAnimationFrame(function () {
              img.style.opacity = '1';
            });
          });
        } else {
          img.src = url;
        }
      }

      if (candidateUrl.indexOf('data:') === 0 || candidateUrl.indexOf('blob:') === 0) {
        applyImgWithFade(candidateUrl);
        return;
      }
      var stageUrl = candidateUrl.replace(/([?&])(param|thumbnail|resize)=800y800/gi, '$1$2=512y512');
      if (!img.getAttribute('src') && fallbackUrl && fallbackUrl !== stageUrl) {
        img.src = fallbackUrl;
      }
      var preloader = new Image();
      preloader.decoding = 'async';
      preloader.onload = function () {
        var commit = function () {
          if (img.getAttribute('data-src') === candidateUrl) {
            applyImgWithFade(stageUrl);
          }
        };
        if (typeof preloader.decode === 'function') {
          preloader.decode().then(commit, commit);
        } else {
          commit();
        }
      };
      preloader.onerror = function () {
        if (img.getAttribute('data-src') === candidateUrl && fallbackUrl && fallbackUrl !== stageUrl) {
          applyImgWithFade(fallbackUrl);
        }
      };
      preloader.src = stageUrl;
    }
  }

  function hasMinibarContent(footer) {
    if (!footer) return false;
    if (footer.querySelector('#page_pc_mini_bar, .default-bar-wrapper, [class*="DefaultBarWrapper_"], [class*="StyledSliderContainer_"], .slider-default')) {
      return true;
    }
    return Boolean(footer.childElementCount > 0 && footer.scrollHeight > 20);
  }

  function preparePlaybarImages(footer, onReady) {
    if (!footer) {
      if (typeof onReady === 'function') onReady();
      return;
    }
    var imgs = footer.querySelectorAll('#page_pc_mini_bar img');
    var pendingCount = 0;
    for (var i = 0; i < imgs.length; i++) {
      (function (img) {
        var readyNow = Boolean(img.complete && img.naturalWidth > 0);
        if (readyNow) {
          if (img.classList.contains('md3e-img-pending')) {
            img.classList.remove('md3e-img-pending');
          }
          return;
        }
        if (!img.classList.contains('md3e-img-pending')) {
          img.classList.add('md3e-img-pending');
        }
        pendingCount++;
        if (img.__md3ePendingHooked) return;
        img.__md3ePendingHooked = true;
        var done = false;
        function finish() {
          if (done) return;
          done = true;
          img.__md3ePendingHooked = false;
          if (img.classList.contains('md3e-img-pending')) {
            img.classList.remove('md3e-img-pending');
          }
          pendingCount--;
          if (pendingCount <= 0 && typeof onReady === 'function') onReady();
        }
        img.addEventListener('load', finish, { once: true });
        img.addEventListener('error', finish, { once: true });
      })(imgs[i]);
    }
    if (pendingCount === 0 && typeof onReady === 'function') {
      onReady();
    }
  }

  function revealPlaybarSmoothly(footer) {
    if (!footer || !hasMinibarContent(footer) || playbarRevealPending) return;
    playbarRevealPending = true;
    tagPlayButtonInRoot(footer);
    ensureFlowProgress();
    bindGlareTarget(footer);

    var seq = ++playbarRevealSeq;
    var rafReady = false;
    var imgReady = false;
    var committed = false;

    function commitReveal() {
      if (committed || seq !== playbarRevealSeq) return;
      if (!footer.isConnected || !hasMinibarContent(footer)) {
        playbarRevealPending = false;
        return;
      }
      committed = true;
      playbarRevealPending = false;
      if (playbarRevealTimer !== null) {
        clearTimeout(playbarRevealTimer);
        playbarRevealTimer = null;
      }
      tagPlayButtonInRoot(footer);
      ensureFlowProgress();
      var imgs = footer.querySelectorAll('#page_pc_mini_bar img.md3e-img-pending');
      for (var i = 0; i < imgs.length; i++) {
        if (imgs[i].complete && imgs[i].naturalWidth > 0 && imgs[i].classList.contains('md3e-img-pending')) {
          imgs[i].classList.remove('md3e-img-pending');
        }
      }
      lastHasMinibar = true;
      if (footer.classList.contains('md3e-playbar-entering')) {
        footer.classList.remove('md3e-playbar-entering');
      }
      void footer.offsetWidth;
      footer.classList.add('md3e-playbar-entering');
      document.body.classList.add('md3e-has-minibar');

      if (playbarEnterEndTimer !== null) {
        clearTimeout(playbarEnterEndTimer);
      }
      function cleanupEnter() {
        if (playbarEnterEndTimer !== null) {
          clearTimeout(playbarEnterEndTimer);
          playbarEnterEndTimer = null;
        }
        if (footer.classList.contains('md3e-playbar-entering')) {
          footer.classList.remove('md3e-playbar-entering');
        }
      }
      footer.addEventListener('animationend', cleanupEnter, { once: true });
      playbarEnterEndTimer = setTimeout(cleanupEnter, 580);
    }

    preparePlaybarImages(footer, function () {
      imgReady = true;
      if (rafReady) commitReveal();
    });

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () {
        rafReady = true;
        if (imgReady) commitReveal();
      });
    } else {
      rafReady = true;
      if (imgReady) commitReveal();
    }

    if (playbarRevealTimer !== null) clearTimeout(playbarRevealTimer);
    playbarRevealTimer = setTimeout(commitReveal, 140);
  }

  function syncPlaybarAndFab() {
    var footer = document.querySelector('footer:not(.page-footer)');
    var hasMinibar = hasMinibarContent(footer);

    if (!hasMinibar) {
      if (lastHasMinibar && document.body &&
          (document.body.classList.contains('md3e-vinyl-transitioning') || Date.now() < vinylClosingUntil)) {
        return;
      }
      if (lastHasMinibar && footer && footer.isConnected) {
        if (playbarHideGraceTimer === null) {
          playbarHideGraceTimer = setTimeout(function () {
            playbarHideGraceTimer = null;
            var liveFooter = document.querySelector('footer:not(.page-footer)');
            if (!hasMinibarContent(liveFooter)) {
              lastHasMinibar = false;
              document.body.classList.remove('md3e-has-minibar');
            } else {
              syncPlaybarAndFab();
            }
          }, 180);
        }
        return;
      }
      if (playbarHideGraceTimer !== null) {
        clearTimeout(playbarHideGraceTimer);
        playbarHideGraceTimer = null;
      }
      playbarRevealSeq++;
      playbarRevealPending = false;
      if (playbarRevealTimer !== null) {
        clearTimeout(playbarRevealTimer);
        playbarRevealTimer = null;
      }
      if (playbarEnterEndTimer !== null) {
        clearTimeout(playbarEnterEndTimer);
        playbarEnterEndTimer = null;
      }
      if (footer && footer.classList.contains('md3e-playbar-entering')) {
        footer.classList.remove('md3e-playbar-entering');
      }
      lastHasMinibar = false;
      document.body.classList.remove('md3e-has-minibar');
    } else if (!lastHasMinibar && !document.body.classList.contains('md3e-has-minibar')) {
      if (playbarHideGraceTimer !== null) {
        clearTimeout(playbarHideGraceTimer);
        playbarHideGraceTimer = null;
      }
      if (!playbarRevealPending) {
        revealPlaybarSmoothly(footer);
      }
    } else {
      if (playbarHideGraceTimer !== null) {
        clearTimeout(playbarHideGraceTimer);
        playbarHideGraceTimer = null;
      }
      playbarRevealPending = false;
      lastHasMinibar = true;
      document.body.classList.add('md3e-has-minibar');
      preparePlaybarImages(footer);
      if (footer) {
        bindGlareTarget(footer);
        tagPlayButtonInRoot(footer);
      }
    }

    var pageFooter = document.querySelector('[class*="VinylPageContainer_"] .page-footer');
    if (pageFooter) {
      var pfCfg = peekCfg();
      if (pfCfg && pfCfg.vinylGlass) {
        tagPlayButtonInRoot(pageFooter);
      } else {
        var staleFabs = pageFooter.querySelectorAll('.md3e-play-fab');
        for (var sf = 0; sf < staleFabs.length; sf++) {
          staleFabs[sf].classList.remove('md3e-play-fab');
        }
        var staleBeams = pageFooter.querySelectorAll('.md3e-flow-beam');
        for (var sb = 0; sb < staleBeams.length; sb++) {
          if (staleBeams[sb].parentNode) staleBeams[sb].parentNode.removeChild(staleBeams[sb]);
        }
      }
    }

    var studio = document.getElementById('md3e-studio-panel');
    if (studio) {
      bindGlareTarget(studio);
    }
  }

  function scheduleFooterScan() {
    if (footerScanTimer !== null) return;
    footerScanTimer = setTimeout(function () {
      footerScanTimer = null;
      syncPlaybarAndFab();
      ensureFlowProgress();
    }, 80);
  }

  function scheduleSidebarPillUpdate() {
    if (sidebarPillTimer !== null) return;
    sidebarPillTimer = setTimeout(function () {
      sidebarPillTimer = null;
      updateSidebarSlidingPill();
    }, 48);
  }

  function hasModeSwitcherNode(nodes) {
    if (!nodes || !nodes.length) return false;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (!n || n.nodeType !== 1) continue;
      if (n.matches && n.matches('#page_pc_songplay_style_card_choose, [class*="ModeSwitcherSideContainer_"]')) {
        return true;
      }
      if (n.querySelector && n.querySelector('#page_pc_songplay_style_card_choose, [class*="ModeSwitcherSideContainer_"]')) {
        return true;
      }
    }
    return false;
  }

  function attachScopedObservers() {
    if (!observedSidebar || !observedSidebar.isConnected) {
      var scroller = document.querySelector('[class*="LeftScrollContainer_"]');
      if (scroller && scroller !== observedSidebar) {
        observedSidebar = scroller;
        if (!sidebarObserver) {
          sidebarObserver = new MutationObserver(function (mutations) {
            for (var i = 0; i < mutations.length; i++) {
              var m = mutations[i];
              var t = m.target;
              if (t && (t === navIndicator || (t.classList && t.classList.contains('md3e-nav-indicator')))) {
                continue;
              }
              if (m.type === 'childList') {
                scheduleSidebarPillUpdate();
                return;
              }
              if (t && t.classList && (t.classList.contains('selected') || t === lastPillEl)) {
                scheduleSidebarPillUpdate();
                return;
              }
            }
          });
        } else {
          sidebarObserver.disconnect();
        }
        sidebarObserver.observe(scroller, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['class']
        });
        if (typeof ResizeObserver !== 'undefined') {
          if (!sidebarResizeObserver) {
            sidebarResizeObserver = new ResizeObserver(function () {
              scheduleSidebarPillUpdate();
            });
          } else {
            sidebarResizeObserver.disconnect();
          }
          sidebarResizeObserver.observe(scroller);
        }
      }
    }

    if (!observedFooter || !observedFooter.isConnected) {
      var footer = document.querySelector('footer:not(.page-footer)');
      if (footer && footer !== observedFooter) {
        observedFooter = footer;
        if (!footerObserver) {
          footerObserver = new MutationObserver(function (mutations) {
            if (!lastHasMinibar || playbarRevealPending) {
              var hasNow = hasMinibarContent(footer);
              if (!lastHasMinibar && !playbarRevealPending && hasNow) {
                syncPlaybarAndFab();
              } else if (playbarRevealPending && !hasNow) {
                syncPlaybarAndFab();
              }
              return;
            }
            var structuralRemoval = false;
            var relevant = false;
            for (var i = 0; i < mutations.length; i++) {
              var m = mutations[i];
              var t = m.target;
              if (!t || t.nodeType !== 1) continue;
              if (m.type === 'childList' && m.removedNodes && m.removedNodes.length > 0 &&
                  (t === footer || t.id === 'page_pc_mini_bar')) {
                structuralRemoval = true;
              }
              if (t === footer && m.type === 'attributes') continue;
              if (t.tagName === 'IMG' && m.type === 'attributes') continue;
              if (t.closest && t.closest('.md3e-flow-beam, .slider-default, [class*="StyledSliderContainer_"], .thumb, [class*="Time_"], [class*="Duration_"], [class*="Progress_"], [class*="CurrentTime_"], [class*="TotalTime_"], .current-time, .total-time, .time')) {
                continue;
              }
              relevant = true;
            }
            if (structuralRemoval && !hasMinibarContent(footer)) {
              syncPlaybarAndFab();
              return;
            }
            if (relevant) {
              scheduleFooterScan();
            }
          });
        } else {
          footerObserver.disconnect();
        }
        footerObserver.observe(footer, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['class', 'title']
        });
      }
    }

    if (!htmlMinibarObserver && document.documentElement && typeof MutationObserver !== 'undefined') {
      htmlMinibarObserver = new MutationObserver(function () {
        if (keepAliveCollapsed) {
          var hCl = document.documentElement.classList;
          if (hCl && (hCl.contains('vinyl-mode') || hCl.contains('vinyl-mainpage-hidden'))) {
            stripNcmVinylShellClassesForKeepAlive(false);
          }
        }
        var footerNow = document.querySelector('footer:not(.page-footer)');
        var hasNow = hasMinibarContent(footerNow);
        if (playbarRevealPending && hasNow) return;
        if (hasNow !== lastHasMinibar) {
          syncPlaybarAndFab();
        } else {
          scheduleFooterScan();
        }
      });
      htmlMinibarObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class']
      });
    }

    if (!observedVinyl || !observedVinyl.isConnected) {
      var vinylContainer = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
      if (vinylContainer && vinylContainer !== observedVinyl) {
        observedVinyl = vinylContainer;
        captureNativeVinylMotion(vinylContainer);
        if (!cachedReduxStore) {
          var st = getReduxStore(vinylContainer);
          if (st) ensureStoreSubscription(st);
        }
        if (!vinylObserver) {
          vinylObserver = new MutationObserver(function () {
            if (!keepAliveCollapsed && document.body && isVinylOpenNow() !== document.body.classList.contains('md3e-vinyl-open')) {
              if (vinylDetectTimer !== null) {
                clearTimeout(vinylDetectTimer);
                vinylDetectTimer = null;
              }
              detectVinylOpen();
              return;
            }
            if (vinylDetectTimer !== null) return;
            vinylDetectTimer = setTimeout(function () {
              vinylDetectTimer = null;
              detectVinylOpen();
            }, 50);
          });
        } else {
          vinylObserver.disconnect();
        }
        vinylObserver.observe(vinylContainer, {
          attributes: true,
          attributeFilter: ['style', 'class']
        });
        vinylContainer.addEventListener('transitionend', function (ev) {
          if (ev && ev.target && ev.target !== vinylContainer) return;
          if (keepAliveCollapsed) return;
          if (!ev || !ev.propertyName || ev.propertyName === 'transform' || ev.propertyName === 'opacity') {
            endVinylTransition();
            detectVinylOpen();
            if (isVinylOpenNow()) {
              scheduleVinylSettled(currentVinylEffectKind === 'special-bg' ? 600 : 1200);
            } else {
              clearVinylSettled();
            }
          }
        });
      }
    }

    if (!bodyClassObserver && document.body) {
      lastBodyVinylMode = document.body.classList.contains('vinyl-mode');
      bodyClassObserver = new MutationObserver(function () {
        if (keepAliveCollapsed) {
          var bCl = document.body.classList;
          if (bCl && (bCl.contains('vinyl-mode') || bCl.contains('vinyl-mainpage-hidden'))) {
            stripNcmVinylShellClassesForKeepAlive(false);
          }
          return;
        }
        var nowVinylMode = document.body.classList.contains('vinyl-mode');
        if (nowVinylMode !== lastBodyVinylMode) {
          lastBodyVinylMode = nowVinylMode;
          detectVinylOpen();
          scheduleScan();
        }
      });
      bodyClassObserver.observe(document.body, {
        attributes: true,
        attributeFilter: ['class']
      });
    }

    if (!observedPortal || !observedPortal.isConnected) {
      var portalRoot = document.querySelector('.cmd-portal, [class*="PortalWrapper_"]');
      if (portalRoot && portalRoot !== observedPortal) {
        observedPortal = portalRoot;
        if (!portalObserver) {
          portalObserver = new MutationObserver(function (mutations) {
            var cfg = peekCfg();
            if (!cfg.vinylGlass) return;
            for (var i = 0; i < mutations.length; i++) {
              if (hasModeSwitcherNode(mutations[i].addedNodes)) {
                syncModeDrawerStagePanel();
                setTimeout(syncModeDrawerStagePanel, 60);
                return;
              }
            }
          });
        } else {
          portalObserver.disconnect();
        }
        portalObserver.observe(portalRoot, {
          childList: true,
          subtree: true
        });
      }
    }
  }

  function extractStoreFromFiber(fiber) {
    if (!fiber || typeof fiber !== 'object') return null;
    var mp = fiber.memoizedProps;
    if (mp) {
      if (mp.store && typeof mp.store.dispatch === 'function' && typeof mp.store.getState === 'function') return mp.store;
      if (mp.value && mp.value.store && typeof mp.value.store.dispatch === 'function' && typeof mp.value.store.getState === 'function') {
        return mp.value.store;
      }
    }
    var sn = fiber.stateNode;
    if (sn && sn.store && typeof sn.store.dispatch === 'function' && typeof sn.store.getState === 'function') return sn.store;
    return null;
  }

  function getFiberFromElement(el) {
    if (!el) return null;
    var keys = Object.keys(el);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k.indexOf('__reactFiber$') === 0 || k.indexOf('__reactInternalInstance$') === 0 || k.indexOf('__reactContainer$') === 0) {
        return el[k];
      }
    }
    if (el._reactRootContainer && el._reactRootContainer._internalRoot && el._reactRootContainer._internalRoot.current) {
      return el._reactRootContainer._internalRoot.current;
    }
    return null;
  }

  function getReduxStore(startEl) {
    if (cachedReduxStore) return cachedReduxStore;
    var tNow = Date.now();
    if (lastStoreProbeAt && (tNow - lastStoreProbeAt) < 400) return null;
    lastStoreProbeAt = tNow;

    var cur = getFiberFromElement(startEl);
    var hops = 0;
    while (cur && hops < 120) {
      var s = extractStoreFromFiber(cur);
      if (s) {
        cachedReduxStore = s;
        return s;
      }
      cur = cur.return;
      hops++;
    }

    var rootEl = document.getElementById('root');
    var rootFiber = getFiberFromElement(rootEl);
    if (rootFiber) {
      var queue = [rootFiber];
      var visited = 0;
      while (queue.length > 0 && visited < 250) {
        var node = queue.shift();
        visited++;
        var found = extractStoreFromFiber(node);
        if (found) {
          cachedReduxStore = found;
          return found;
        }
        if (node.child) queue.push(node.child);
        if (node.sibling) queue.push(node.sibling);
      }
    }
    return null;
  }

  function findReduxDispatch(startEl) {
    var store = getReduxStore(startEl);
    return store && typeof store.dispatch === 'function' ? store.dispatch : null;
  }

  function initLyricClickToSeek() {
    document.addEventListener('click', function (ev) {
      if (ev.button !== 0) return;
      var cfg = peekCfg();
      if (!cfg.vinylGlass) return;
      if (!ev.target || !ev.target.closest) return;
      if (ev.target.closest('.action-link, a, button')) return;
      if (window.getSelection && String(window.getSelection()).trim().length > 0) return;

      var lineEl = ev.target.closest(
        '[class*="LyricDisplayInnerContainer_"] .lyric li.line[data-time], ' +
        '[class*="LyricDefaultPageContainer_"] .lyric li.line[data-time], ' +
        '.lyric-line[data-time]'
      );
      if (!lineEl) return;

      var sec = parseFloat(lineEl.getAttribute('data-time'));
      if (!Number.isFinite(sec) || sec < 0) return;

      var store = getReduxStore(lineEl);
      var dispatch = store && typeof store.dispatch === 'function' ? store.dispatch : null;
      if (dispatch) {
        try {
          var seekSec = sec;
          var st = typeof store.getState === 'function' ? store.getState() : null;
          var ft = st && st.playing && st.playing.freeTrialInfo;
          if (ft && Number.isFinite(Number(ft.start)) && Number(ft.start) > 0) {
            seekSec = Math.max(0, sec - Number(ft.start));
          }
          dispatch({ type: 'playing/setPlayingPosition', payload: { duration: seekSec } });
          if (!document.body.classList.contains('md3e-is-playing')) {
            dispatch({ type: 'playing/resume', payload: { triggerScene: 'unknown' } });
          }
        } catch (e) {}
      }

      var container = lineEl.closest('.lyric, [class*="LyricDisplayInnerContainer_"], [class*="LyricDefaultPageContainer_"]') || lineEl.parentElement;
      if (container) {
        var lines = container.querySelectorAll('.line, .lyric-line');
        for (var i = 0; i < lines.length; i++) {
          lines[i].classList.remove('current', 'active');
        }
      }
      lineEl.classList.add('current');

      try {
        window.dispatchEvent(new CustomEvent('md3e:lyric-seek', { detail: { time: sec } }));
      } catch (e) {}
      if (MD3E.LyricEngine && typeof MD3E.LyricEngine.scanNow === 'function') {
        MD3E.LyricEngine.scanNow();
      }
    });
  }

  function scanDom() {
    attachScopedObservers();
    removeLegacyModeShieldBanner();
    syncVinylEffectState();
    detectVinylOpen();
    syncPlaybarAndFab();
    ensureFlowProgress();
    syncAppleMusicPlayer();
    syncModeDrawerStagePanel();
    if (MD3E.BgManager && MD3E.CoverTracker) {
      var ts = MD3E.CoverTracker.getState();
      MD3E.BgManager.syncPlayerStageBackground(ts.highResCover, peekCfg(), ts.coverImgEl);
    }
    updateSidebarSlidingPill();
  }

  function scheduleScan() {
    if (scanTimer !== null) return;
    scanTimer = setTimeout(function () {
      scanTimer = null;
      scanDom();
    }, 80);
  }

  function setExclusiveClass(el, target, candidates) {
    if (!el || !el.classList) return;
    for (var i = 0; i < candidates.length; i++) {
      var c = candidates[i];
      if (c === target) {
        if (!el.classList.contains(c)) el.classList.add(c);
      } else if (el.classList.contains(c)) {
        el.classList.remove(c);
      }
    }
  }

  function toggleClassIfNeeded(el, cls, next) {
    if (!el || !el.classList) return;
    var flag = Boolean(next);
    if (el.classList.contains(cls) !== flag) {
      el.classList.toggle(cls, flag);
    }
  }

  function syncBodyClasses(cfg) {
    setExclusiveClass(document.body, 'md3e-motion-' + cfg.motionIntensity, [
      'md3e-motion-expressive', 'md3e-motion-balanced', 'md3e-motion-reduced'
    ]);
    toggleClassIfNeeded(document.body, 'md3e-ripple-enabled', Boolean(cfg.enableRipple) && cfg.motionIntensity !== 'reduced');
    var glareOn = Boolean(cfg.enableGlare) && cfg.motionIntensity === 'expressive';
    toggleClassIfNeeded(document.body, 'md3e-glare-enabled', glareOn);
    syncGlareListeners(glareOn);
    toggleClassIfNeeded(document.body, 'md3e-flow-enabled', Boolean(cfg.enableFlowProgress) && cfg.motionIntensity !== 'reduced');
    toggleClassIfNeeded(document.body, 'md3e-morph-enabled', Boolean(cfg.enableShapeMorph) && cfg.motionIntensity !== 'reduced');
    toggleClassIfNeeded(document.body, 'md3e-am-player-on', Boolean(cfg.vinylGlass));
    if (!cfg.vinylGlass && keepAliveCollapsed) {
      exitKeepAliveState(true);
      var closeBtn = findVinylCloseButton();
      if (closeBtn && typeof closeBtn.click === 'function') {
        try { closeBtn.click(); } catch (e) {}
      }
    }
    syncVinylEffectState();
    syncAppleMusicPlayer();
    syncModeDrawerStagePanel();
    updateSidebarSlidingPill();
  }

  function clearVinylToggleTimers() {
    if (vinylToggleTimer1 !== null) {
      clearTimeout(vinylToggleTimer1);
      vinylToggleTimer1 = null;
    }
    if (vinylToggleTimer2 !== null) {
      clearTimeout(vinylToggleTimer2);
      vinylToggleTimer2 = null;
    }
  }

  function findVinylCloseButton() {
    return (
      document.querySelector('[class*="VinylPageContainer_"] [data-testid="tid_vinyl_unfold_btn"]') ||
      document.querySelector('#page_pc_songplay [data-testid="tid_vinyl_unfold_btn"]') ||
      document.querySelector('[data-testid="tid_vinyl_unfold_btn"]') ||
      document.querySelector('[class*="VinylPageContainer_"] .page-header .left .close button') ||
      document.querySelector('[class*="VinylPageContainer_"] .page-header .close-btn') ||
      document.querySelector('#demo-close-player') ||
      document.querySelector('[class*="VinylPageContainer_"] .page-header .left .close')
    );
  }

  function findPlaybarCoverTrigger(footer) {
    if (!footer) return null;
    return (
      footer.querySelector('[data-testid="tid_btn_pc_minibar_vinyl"]') ||
      footer.querySelector('.miniVinylWrapper') ||
      footer.querySelector('#demo-mini-cover') ||
      footer.querySelector('[class*="vinylImgCls_"]')
    );
  }

  function triggerCloseVinylPage() {
    clearVinylToggleTimers();
    if (!keepAliveCollapsed && canUseKeepAliveStage()) {
      collapseKeepAliveStage();
      return;
    }
    beginVinylTransition(420);
    clearVinylSettled(true);
    var closeBtn = findVinylCloseButton();
    if (closeBtn) {
      closeBtn.click();
    } else {
      var vinylRoot = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('page_pc_songplay');
      if (vinylRoot && typeof vinylRoot.dispatchEvent === 'function' && typeof MouseEvent === 'function') {
        try {
          vinylRoot.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
        } catch (e) {}
      }
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(function () {
          var retryBtn = findVinylCloseButton();
          if (retryBtn) retryBtn.click();
        });
      }
    }
    vinylToggleTimer1 = setTimeout(detectVinylOpen, 60);
    vinylToggleTimer2 = setTimeout(detectVinylOpen, 450);
  }

  function triggerOpenVinylPage(footer) {
    clearVinylToggleTimers();
    if (keepAliveCollapsed) {
      expandKeepAliveStage();
      return;
    }
    vinylClosingUntil = 0;
    syncVinylEffectState();
    beginVinylTransition(420);
    if (document.body) {
      document.body.classList.add('md3e-vinyl-open');
    }
    if (MD3E.LyricEngine && typeof MD3E.LyricEngine.prepareForVinylOpen === 'function') {
      MD3E.LyricEngine.prepareForVinylOpen();
    }
    var coverTrigger = findPlaybarCoverTrigger(footer);
    if (coverTrigger) {
      isSyntheticPlaybarClick = true;
      try {
        coverTrigger.click();
      } finally {
        isSyntheticPlaybarClick = false;
      }
    }
    vinylToggleTimer1 = setTimeout(detectVinylOpen, 60);
    vinylToggleTimer2 = setTimeout(detectVinylOpen, 450);
  }

  function classifyPlaybarTarget(target) {
    var commentBtn = target.closest('[data-testid="tid_playbar_comment_btn"], [title="查看评论"], [title="查看評論"], #demo-comment-btn');
    var isCoverExpand = Boolean(target.closest('[data-testid="tid_btn_pc_minibar_vinyl"], .miniVinylWrapper, [class*="vinylImgCls_"], #demo-mini-cover'));
    var isInteractive = Boolean(target.closest(
      'button, a, input, [role="button"], [role="slider"], ' +
      '[class*="StyledSliderContainer_"], [class*="SpaceContainer_"], .slider-default, .hotzone-overlay, .thumb, ' +
      '[data-testid="tid_playbar_soundquality"], [data-testid="tid_playbar_comment_btn"], ' +
      '[data-testid="tid_playbar_play_btn"], #btn_pc_minibar_play, ' +
      '.cmd-button, .cmd-icon, [class*="TrackName"], [class*="Artist"], [class*="Like"], [class*="TitleWrapper_"], ' +
      '#demo-mini-title, #demo-mini-artist'
    ));
    return {
      commentBtn: commentBtn,
      isCoverExpand: isCoverExpand,
      isInteractive: isInteractive
    };
  }

  function toggleInlineVinylComment(commentBtn) {
    var store = getReduxStore(commentBtn);
    if (store && typeof store.getState === 'function' && typeof store.dispatch === 'function') {
      try {
        var state = store.getState();
        var vState = state && state['page:vinylPage'];
        var nextTab = (vState && vState.classicModeTab === 'comment') ? 'default' : 'comment';
        store.dispatch({
          type: 'page:vinylPage/onUpdate',
          payload: { classicModeTab: nextTab }
        });
      } catch (e) {}
    }
    try {
      window.dispatchEvent(new CustomEvent('md3e:vinyl-comment-toggle'));
    } catch (e) {}
  }

  function initPlaybarVinylControls() {
    var playbarMoveListening = false;

    function onPlaybarMouseMove(ev) {
      if (!playbarPointerDown || playbarMoved) return;
      if (Math.abs(ev.clientX - playbarPointerDown.x) > 6 || Math.abs(ev.clientY - playbarPointerDown.y) > 6) {
        playbarMoved = true;
        detachPlaybarMove();
      }
    }

    function detachPlaybarMove() {
      if (!playbarMoveListening) return;
      playbarMoveListening = false;
      document.removeEventListener('mousemove', onPlaybarMouseMove, true);
    }

    document.addEventListener('mousedown', function (ev) {
      if (ev.button !== 0 || !ev.target || !ev.target.closest) return;
      if (ev.target.closest(
        '[class*="VinylPageContainer_"] [data-testid="tid_vinyl_unfold_btn"], ' +
        '[class*="VinylPageContainer_"] .page-header .left .close, ' +
        '[class*="VinylPageContainer_"] .page-header .close-btn, ' +
        '#demo-close-player'
      )) {
        if (!keepAliveCollapsed && canUseKeepAliveStage()) {
          if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
          ev.stopPropagation();
          ev.preventDefault();
          return;
        }
        beginVinylTransition(420);
        clearVinylSettled(true);
      }
      if (ev.target.closest('footer')) {
        playbarPointerDown = { x: ev.clientX, y: ev.clientY };
        playbarMoved = false;
        if (!playbarMoveListening) {
          playbarMoveListening = true;
          document.addEventListener('mousemove', onPlaybarMouseMove, { capture: true, passive: true });
        }
        var infoDown = classifyPlaybarTarget(ev.target);
        playbarDownInteractive = Boolean(infoDown.isInteractive && !infoDown.isCoverExpand);
        if (!keepAliveCollapsed && !isVinylOpenNow() && (infoDown.isCoverExpand || !infoDown.isInteractive) &&
            peekCfg().vinylGlass && MD3E.LyricEngine && typeof MD3E.LyricEngine.prepareForVinylOpen === 'function') {
          MD3E.LyricEngine.prepareForVinylOpen();
        }
      }
    }, true);

    document.addEventListener('keydown', function (ev) {
      if (ev && ev.key === 'Escape' && isVinylOpenNow()) {
        if (!keepAliveCollapsed && canUseKeepAliveStage()) {
          if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
          ev.stopPropagation();
          ev.preventDefault();
          collapseKeepAliveStage();
          return;
        }
        beginVinylTransition(420);
        clearVinylSettled(true);
      }
    }, true);

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('blur', function () {
        playbarPointerDown = null;
        playbarDownInteractive = false;
        detachPlaybarMove();
      }, { passive: true });
    }

    document.addEventListener('mouseup', function (ev) {
      var wasMoved = playbarMoved;
      var wasDownInteractive = playbarDownInteractive;
      playbarPointerDown = null;
      playbarMoved = false;
      playbarDownInteractive = false;
      detachPlaybarMove();
      if (isSyntheticPlaybarClick || ev.button !== 0 || wasMoved || wasDownInteractive) return;

      var cfg = peekCfg();
      if (!cfg.vinylGlass) return;
      var isRnp = document.body.classList.contains('rnp-lyric-page-open');
      if (isRnp || !ev.target || !ev.target.closest) return;

      var footer = ev.target.closest('footer');
      if (!footer) return;

      var info = classifyPlaybarTarget(ev.target);
      var openNow = isVinylOpenNow();
      if (info.commentBtn && (openNow || keepAliveCollapsed)) {
        if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
        ev.stopPropagation();
        return;
      }

      if (info.isCoverExpand || !info.isInteractive) {
        if (openNow) {
          if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
          ev.stopPropagation();
          ev.preventDefault();
          lastPlaybarToggleAt = Date.now();
          triggerCloseVinylPage();
        } else if (keepAliveCollapsed || findPlaybarCoverTrigger(footer)) {
          if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
          ev.stopPropagation();
          ev.preventDefault();
          lastPlaybarToggleAt = Date.now();
          triggerOpenVinylPage(footer);
        }
      }
    }, true);

    document.addEventListener('click', function (ev) {
      if (isSyntheticPlaybarClick || ev.button !== 0) return;
      if (!ev.target || !ev.target.closest) return;

      var kaCfg = peekCfg();
      var kaRnp = document.body.classList.contains('rnp-lyric-page-open');
      if (kaCfg.vinylGlass && !kaRnp) {
        if (ev.target.closest('[class*="VinylPageContainer_"] [data-testid="tid_vinyl_unfold_btn"], [class*="VinylPageContainer_"] .page-header .left .close, [class*="VinylPageContainer_"] .page-header .close-btn, #demo-close-player')) {
          if (!keepAliveCollapsed && canUseKeepAliveStage()) {
            if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
            ev.stopPropagation();
            ev.preventDefault();
            collapseKeepAliveStage();
            return;
          }
        }
        var coverClickTarget = ev.target.closest('footer [data-testid="tid_btn_pc_minibar_vinyl"], footer .miniVinylWrapper, footer #demo-mini-cover, footer [class*="vinylImgCls_"]');
        if (coverClickTarget) {
          if (Date.now() - lastPlaybarToggleAt < 420) {
            if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
            ev.stopPropagation();
            ev.preventDefault();
            return;
          }
          if (keepAliveCollapsed) {
            if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
            ev.stopPropagation();
            ev.preventDefault();
            lastPlaybarToggleAt = Date.now();
            expandKeepAliveStage();
            return;
          }
        }
      }

      if (ev.target.closest('[data-testid="tid_vinyl_unfold_btn"], [class*="VinylPageContainer_"] .close-btn, #demo-close-player')) {
        clearVinylSettled();
      }

      var effectCard = ev.target.closest('#page_pc_songplay_style_card_choose [class*="EffectCardContainer_"], [class*="ModeSwitcherSideContainer_"] [class*="EffectCardContainer_"]');
      if (effectCard) {
        var clickedKind = classifyStyleLabel(effectCard.textContent);
        if (clickedKind) {
          pendingCardClickKind = clickedKind;
          pendingCardClickAt = Date.now();
          setTimeout(function () { syncVinylEffectState(); }, 40);
          setTimeout(function () { syncVinylEffectState(); }, 180);
        }
      }

      if (ev.target.closest('[class*="DidplayModeEntryStyle"], #demo-mode-btn')) {
        setTimeout(function () { syncVinylEffectState(); syncModeDrawerStagePanel(); }, 60);
        setTimeout(function () { syncVinylEffectState(); syncModeDrawerStagePanel(); }, 240);
        setTimeout(syncModeDrawerStagePanel, 500);
      }

      var cfg = peekCfg();
      var isRnp = document.body.classList.contains('rnp-lyric-page-open');

      if (!cfg.vinylGlass || isRnp) return;

      var footer = ev.target.closest('footer');
      if (!footer) return;

      var info = classifyPlaybarTarget(ev.target);
      var openNow = isVinylOpenNow();
      if (info.commentBtn && (openNow || keepAliveCollapsed)) {
        if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
        ev.stopPropagation();
        ev.preventDefault();
        if (keepAliveCollapsed) {
          expandKeepAliveStage();
        }
        toggleInlineVinylComment(info.commentBtn);
        return;
      }

      if (info.isCoverExpand || !info.isInteractive) {
        if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
        ev.stopPropagation();
        ev.preventDefault();
        if (Date.now() - lastPlaybarToggleAt < 420) {
          return;
        }
        lastPlaybarToggleAt = Date.now();
        if (openNow) {
          triggerCloseVinylPage();
        } else {
          triggerOpenVinylPage(footer);
        }
      }
    }, true);
  }

  function initPopupToggleGuards() {
    var SIDESHEET_PAIRS = [
      {
        trigger: '[data-testid="tid_playbar_playlist_btn"], #demo-queue-btn',
        panel: '[class*="CurPlayingListTrackWrapper_"], [class*="HeaderWrapper_h35th7g"]'
      },
      {
        trigger: '#page_pc_main_nav [data-testid*="message"], #page_pc_main_nav [title="消息"], #page_pc_main_nav [title="私信"], #page_pc_main_nav .cmd-icon-mail, #demo-msg-btn',
        panel: '[class*="MessageWrapper_"]'
      },
      {
        trigger: '[class*="DidplayModeEntryStyle"], #demo-mode-btn',
        panel: '[class*="ModeSwitcherSideContainer_"], #page_pc_songplay_style_card_choose'
      }
    ];

    var POPOVER_TRIGGER_SELECTOR =
      '[data-testid="tid_playbar_soundquality"], #demo-popover-btn, ' +
      '#page_pc_main_nav [class^="Bar_"], #demo-user-menu-btn, ' +
      '[data-testid*="volume"], [aria-haspopup], [aria-expanded]';

    var swallowTrigger = null;
    var lastSheetMaskClose = null;
    var pendingPopoverGuard = null;
    var lastClickedPopoverCandidate = null;
    var popoverOwnerMap = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

    function isNodeOrDescendant(el, root) {
      return Boolean(el && root && (el === root || (root.contains && root.contains(el))));
    }

    function findVisibleSideSheetForPanel(panelSelector) {
      var panels = document.querySelectorAll(panelSelector);
      for (var i = 0; i < panels.length; i++) {
        var sheet = panels[i].closest ? panels[i].closest('.cmd-sidesheet') : null;
        if (!sheet || sheet.classList.contains('cmd-sidesheet-hidden')) continue;
        var sheetCs = window.getComputedStyle(sheet);
        if (sheetCs.display === 'none' || sheetCs.visibility === 'hidden') continue;
        var inner = sheet.querySelector('.cmd-sidesheet-inner');
        if (!inner) continue;
        var innerCs = window.getComputedStyle(inner);
        if (innerCs.display === 'none' || inner.classList.contains('cmd-sidesheet-animation-content_hide_right')) continue;
        var rect = inner.getBoundingClientRect();
        if (rect.width > 20 && rect.height > 20) return sheet;
      }
      return null;
    }

    function closeSideSheetCleanly(sheet) {
      if (!sheet) return;
      var closeEl = sheet.querySelector('.cmd-sidesheet-close') ||
        sheet.querySelector('.cmd-sidesheet-mask') ||
        sheet.querySelector('[data-close-drawer]');
      if (closeEl && typeof closeEl.click === 'function') {
        closeEl.click();
      } else {
        var mask = sheet.querySelector('.cmd-sidesheet-mask');
        if (mask && typeof mask.dispatchEvent === 'function') {
          mask.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        }
      }
    }

    function findOpenPopoverOutside(target) {
      if (!document.querySelector('.cmd-popover-wrapper-show')) return null;
      var pops = document.querySelectorAll('.cmd-popover-wrapper.cmd-popover-wrapper-show:not(.cmd-popover-animation-hide)');
      for (var i = 0; i < pops.length; i++) {
        var p = pops[i];
        if (p.contains(target)) continue;
        var cs = window.getComputedStyle(p);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        var rect = p.getBoundingClientRect();
        if (rect.width > 10 && rect.height > 10) return p;
      }
      return null;
    }

    document.addEventListener('mousedown', function (ev) {
      if (ev.button !== 0 || !ev.target || !ev.target.closest) return;

      var openPop = findOpenPopoverOutside(ev.target);
      var cand = ev.target.closest(POPOVER_TRIGGER_SELECTOR) ||
        ev.target.closest('button, [role="button"], [data-testid], .cmd-tag, .cmd-button, [class^="Bar_"]');

      if (ev.target.closest('.cmd-sidesheet-mask')) {
        lastSheetMaskClose = { at: Date.now(), x: ev.clientX, y: ev.clientY };
        return;
      }

      for (var i = 0; i < SIDESHEET_PAIRS.length; i++) {
        var pair = SIDESHEET_PAIRS[i];
        var trig = ev.target.closest(pair.trigger);
        if (trig) {
          var openSheet = findVisibleSideSheetForPanel(pair.panel);
          if (openSheet) {
            swallowTrigger = { el: trig, at: Date.now() };
            closeSideSheetCleanly(openSheet);
            if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
            ev.stopPropagation();
            ev.preventDefault();
            return;
          }
        }
      }

      if (openPop && cand) {
        var owner = popoverOwnerMap ? popoverOwnerMap.get(openPop) : null;
        var isKnownPopoverTrigger = Boolean(ev.target.closest(POPOVER_TRIGGER_SELECTOR));
        if (isKnownPopoverTrigger || (owner && isNodeOrDescendant(ev.target, owner))) {
          pendingPopoverGuard = { popover: openPop, trigger: cand, at: Date.now() };
          return;
        }
      }
      if (cand && Boolean(ev.target.closest(POPOVER_TRIGGER_SELECTOR))) {
        lastClickedPopoverCandidate = { el: cand, at: Date.now() };
        setTimeout(function () {
          if (!popoverOwnerMap || !lastClickedPopoverCandidate) return;
          var pops = document.querySelectorAll('.cmd-popover-wrapper.cmd-popover-wrapper-show:not(.cmd-popover-animation-hide)');
          for (var j = 0; j < pops.length; j++) {
            if (!popoverOwnerMap.get(pops[j]) && (Date.now() - lastClickedPopoverCandidate.at) < 400) {
              popoverOwnerMap.set(pops[j], lastClickedPopoverCandidate.el);
            }
          }
        }, 40);
      }
    }, true);

    document.addEventListener('mouseup', function (ev) {
      if (ev.button !== 0 || !swallowTrigger) return;
      if ((Date.now() - swallowTrigger.at) < 450 && isNodeOrDescendant(ev.target, swallowTrigger.el)) {
        if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
        ev.stopPropagation();
        ev.preventDefault();
      }
    }, true);

    document.addEventListener('click', function (ev) {
      if (ev.button !== 0) return;

      if (swallowTrigger) {
        var sw = swallowTrigger;
        swallowTrigger = null;
        if ((Date.now() - sw.at) < 450 && isNodeOrDescendant(ev.target, sw.el)) {
          if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
          ev.stopPropagation();
          ev.preventDefault();
          return;
        }
      }

      if (lastSheetMaskClose) {
        var maskInfo = lastSheetMaskClose;
        lastSheetMaskClose = null;
        if ((Date.now() - maskInfo.at) < 420 && ev.target && ev.target.closest) {
          var dx = ev.clientX - maskInfo.x;
          var dy = ev.clientY - maskInfo.y;
          if (Math.sqrt(dx * dx + dy * dy) <= 20) {
            for (var j = 0; j < SIDESHEET_PAIRS.length; j++) {
              if (ev.target.closest(SIDESHEET_PAIRS[j].trigger)) {
                if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
                ev.stopPropagation();
                ev.preventDefault();
                return;
              }
            }
          }
        }
      }

      if (pendingPopoverGuard) {
        var g = pendingPopoverGuard;
        pendingPopoverGuard = null;
        if ((Date.now() - g.at) < 450 && isNodeOrDescendant(ev.target, g.trigger)) {
          var p = g.popover;
          var alreadyClosed = !p || !p.isConnected ||
            window.getComputedStyle(p).display === 'none' ||
            p.classList.contains('cmd-popover-animation-hide') ||
            !p.classList.contains('cmd-popover-wrapper-show');
          if (alreadyClosed) {
            if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
            ev.stopPropagation();
            ev.preventDefault();
            return;
          }
        }
      }
    }, true);
  }

  var STAGE_CFG_KEYS = {
    vinylGlass: 1,
    appleMusicPlayer: 1,
    playerCustomBg: 1,
    playerBgMode: 1,
    playerBgBrightness: 1,
    playerBgContrast: 1,
    playerBgScrim: 1,
    language: 1
  };

  var DRAWER_CFG_KEYS = {
    lyricAmllTtml: 1,
    lyricDuetAlign: 1,
    lyricBgVocals: 1,
    lyricRomaji: 1,
    lyricShadow: 1
  };

  function hasStageCfgChange(changedKeys) {
    if (!Array.isArray(changedKeys) || !changedKeys.length) return true;
    for (var i = 0; i < changedKeys.length; i++) {
      if (STAGE_CFG_KEYS[changedKeys[i]]) return true;
    }
    return false;
  }

  function hasDrawerCfgChange(changedKeys) {
    if (!Array.isArray(changedKeys) || !changedKeys.length) return true;
    for (var i = 0; i < changedKeys.length; i++) {
      if (DRAWER_CFG_KEYS[changedKeys[i]]) return true;
    }
    return false;
  }

  function start() {
    if (started) return;
    started = true;
    installKeepAliveParkGuard();
    initCursorGlare();
    initPopupToggleGuards();
    initPlaybarVinylControls();
    initLyricClickToSeek();
    document.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('resize', function () {
      invalidateGlareRects();
      scheduleScan();
    }, { passive: true });

    if (MD3E.Config && typeof MD3E.Config.subscribe === 'function') {
      MD3E.Config.subscribe(function (cfg, changedKeys) {
        var stageChanged = hasStageCfgChange(changedKeys);
        var drawerChanged = stageChanged || hasDrawerCfgChange(changedKeys);
        if (stageChanged) syncVinylEffectState();
        if (drawerChanged) syncModeDrawerStagePanel();
      });
    }
    syncBodyClasses(MD3E.Config.get());
    scanDom();
    setInterval(function () {
      if (document.hidden) return;
      attachScopedObservers();
      if (keepAliveCollapsed) {
        var liveVinyl = document.querySelector('[class*="VinylPageContainer_"]') || document.getElementById('vinyl-page-container');
        if (!liveVinyl || liveVinyl.isConnected === false) {
          exitKeepAliveState(false);
        }
      }
      syncPlaybarAndFab();
      ensureFlowProgress();
    }, 12000);
  }

  function refreshLocale() {
    var frame = document.querySelector('.md3e-am-cover-frame');
    if (frame && MD3E.I18n && typeof MD3E.I18n.t === 'function') {
      frame.title = MD3E.I18n.t('motion.coverTitle');
    }
    syncModeDrawerStagePanel();
  }

  return {
    start: start,
    scanDom: scanDom,
    syncPlaybarAndFab: syncPlaybarAndFab,
    detectVinylOpen: detectVinylOpen,
    syncVinylEffectState: syncVinylEffectState,
    syncModeDrawerStagePanel: syncModeDrawerStagePanel,
    syncBodyClasses: syncBodyClasses,
    syncAppleMusicPlayer: syncAppleMusicPlayer,
    refreshLocale: refreshLocale,
    generateSpringKeyframes: generateSpringKeyframes,
    animateSpringScale: animateSpringScale,
    getReduxStore: getReduxStore
  };
})();

  // === lyric-engine.js ===
/* ==========================================================================
   Lyric Engine — Apple Music YRC Word-by-Word Glow, Float & Quartic Scroll
   ========================================================================== */

MD3E.LyricEngine = (function () {
  var ACTIVE_LINE_ANCHOR_RATIO = 0.36;
  var started = false;
  var startedAtPerf = 0;
  var clockBaseMs = 0;
  var clockBasePerf = 0;
  var lastNativeProgressPerf = 0;
  var lastBridgeProgressPerf = 0;
  var lastNativeStatePerf = 0;
  var lastReduxStatePerf = 0;
  var lastRawProgressMs = -1;
  var preSeekProgressMs = -1;
  var pendingSeekTargetMs = -1;
  var pendingSeekUntilPerf = 0;
  var seekConfirmPending = false;
  var seekConfirmUntilPerf = 0;
  var hasNativeProgress = false;
  var nativePlaying = null;
  var reduxPlaying = null;
  var activePlayId = '';
  var lastPlayIdChangePerf = 0;
  var trackSwitchPending = false;
  var lastTrackId = '';
  var lastTrackChangePerf = 0;
  var stalePlayId = '';
  var lastSelfHealPerf = 0;
  var operatorRecenterTimers = [];
  var nativeListenersBound = false;
  var nativeBridgeMode = '';
  var wpRequireCache = null;
  var wpProbeInstalled = false;
  var bridgeRetryTimer = null;
  var cmderFallbackBound = false;
  var cmderBoundEvents = { PlayProgress: false, Seek: false, PlayState: false };
  var bridgeFallbackTimer = null;
  var seekListenerBound = false;
  var progressGetter = null;
  var progressObsSub = null;
  var activeLineActivatedPerf = 0;
  var lastFocusHydratedActive = false;

  var observedLyricUl = null;
  var lyricObserver = null;
  var ulStyleObserver = null;
  var ulResizeObserver = null;
  var isApplyingClockClass = false;
  var observedTrackArea = null;
  var trackAreaObserver = null;
  var tabDelegationBound = false;
  var activeLineEl = null;
  var activeWords = null;
  var activeLineAllSung = false;
  var activeFirstUnsungIdx = 0;
  var lastWordUpdateTimeMs = -Infinity;
  var lastWordTickResult = null;
  var lastWordTickPerf = 0;
  var lastWordLoopTickPerf = 0;
  var forceWordTick = true;
  var lastScrollBtnCheckPerf = 0;
  var wordRafId = null;
  var wordTimerId = null;
  var scanTimer = null;
  var vinylOpenedAt = 0;
  var openingSnapRaf = null;
  var openingSnapRaf2 = null;
  var vinylMountWatchRaf = null;
  var vinylMountWatchStart = 0;
  var onLyricDataRafId = null;
  var onLyricDataSettleTimer = null;
  var settleTimer1 = null;
  var positionSafetyTimer = null;
  var noTransitionTimer = null;
  var visibilityResumeRaf = null;
  var visibilityResumeTimer = null;
  var rootLyricMountObserver = null;
  var rootLyricMountTarget = null;
  var nativeScrollTopDesc = (typeof Element !== 'undefined' && Element.prototype && typeof Object.getOwnPropertyDescriptor === 'function')
    ? Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')
    : null;
  var hydrateBatchTimer = null;
  var activeYrcSig = '';
  var activeYrcOffsetMs = 0;
  var activeYrcLrcOffsetMs = 0;
  var baseLyricKey = '';
  var baseLyricOffsetMs = 0;
  var baseFirstDataTimeMs = NaN;
  var activeUserOffsetMs = 0;
  var ttmlUserOffsetMs = 0;
  var lastAppliedRawOffsetMs = 0;
  var freeStartTimeMs = 0;
  var userScrollActive = false;
  var userScrollStartedAt = 0;
  var backBtnEl = null;
  var lastYrcSignature = '';
  var parsedYrcCache = [];
  var LINE_LEAD_MS = 180;
  var WORD_LEAD_MS = 110;
  var TTML_LINE_LEAD_MS = 40;
  var TTML_WORD_LEAD_MS = 20;
  var AMLL_TTML_BASE = 'https://amll-ttml-db.gbclstudio.cn/ncm-lyrics/';
  var ttmlCache = typeof Map !== 'undefined' ? new Map() : null;
  var romaCache = typeof Map !== 'undefined' ? new Map() : null;
  var MAX_LYRIC_NET_CACHE = 24;
  var activeTtmlData = null;
  var activeTtmlSongId = '';
  var activeTtmlSignature = '';
  var ttmlMountEl = null;
  var ttmlNativeHostEl = null;
  var activeRomaLines = null;
  var activeRomaSongId = '';
  var activeOverlapLineEls = [];
  var pendingTtmlFetchId = '';
  var pendingRomaFetchId = '';

  function nowMs() {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  function peekConfig() {
    if (!MD3E.Config) return null;
    return MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
  }

  function setUlScrollTop(ul, value) {
    if (!ul) return;
    if (ul.__md3eNativeScrollTopSet) {
      ul.__md3eNativeScrollTopSet.call(ul, value);
    } else {
      ul.scrollTop = value;
    }
  }

  function markUlPositioned(ul) {
    if (positionSafetyTimer !== null) {
      clearTimeout(positionSafetyTimer);
      positionSafetyTimer = null;
    }
    if (ul && ul.classList && !ul.classList.contains('md3e-lyric-positioned')) {
      ul.classList.add('md3e-lyric-positioned');
    }
    if (ul && typeof ul.setAttribute === 'function' &&
        (typeof ul.getAttribute !== 'function' || ul.getAttribute('data-md3e-positioned') !== '1')) {
      ul.setAttribute('data-md3e-positioned', '1');
    }
  }

  /**
   * Parse NetEase YRC verbatim lyric format:
   *   [lineStartMs,lineDurMs](wordStartMs,wordDurMs,0)text...
   * Preserves literal parentheses inside lyric text and skips JSON metadata lines.
   */
  function parseYrc(rawYrc) {
    if (!rawYrc || typeof rawYrc !== 'string') return [];
    var rawLines = rawYrc.split(/\r\n|\r|\n/);
    var result = [];
    var headerRe = /^\s*\[(\d+),(\d+)\]\s*/;
    var tokenRe = /\((\d+),(\d+),\d+\)((?:(?!\(\d+,\d+,\d+\)).)*)/g;

    for (var i = 0; i < rawLines.length; i++) {
      var line = rawLines[i].trim();
      if (!line || line.charAt(0) === '{') continue;
      var headerMatch = headerRe.exec(line);
      if (!headerMatch) continue;

      var lineStart = parseInt(headerMatch[1], 10);
      var lineDur = parseInt(headerMatch[2], 10);
      if (!Number.isFinite(lineStart) || !Number.isFinite(lineDur)) continue;

      var body = line.slice(headerMatch[0].length);
      var words = [];
      var textParts = [];
      tokenRe.lastIndex = 0;
      var m;
      while ((m = tokenRe.exec(body)) !== null) {
        var wStart = parseInt(m[1], 10);
        var wDur = parseInt(m[2], 10);
        var wText = m[3] || '';
        if (!Number.isFinite(wStart) || !Number.isFinite(wDur) || !wText) continue;
        var safeDur = Math.max(1, wDur);
        words.push({
          startMs: wStart,
          durMs: safeDur,
          endMs: wStart + safeDur,
          text: wText
        });
        textParts.push(wText);
      }

      if (words.length > 0) {
        result.push({
          startMs: lineStart,
          durMs: Math.max(1, lineDur),
          endMs: lineStart + Math.max(1, lineDur),
          text: textParts.join(''),
          words: words
        });
      }
    }

    result.sort(function (a, b) {
      return a.startMs - b.startMs;
    });
    return result;
  }

  function decodeXmlEntities(str) {
    return String(str || '')
      .replace(/&#x([0-9a-fA-F]+);/g, function (_, hex) {
        return String.fromCharCode(parseInt(hex, 16));
      })
      .replace(/&#(\d+);/g, function (_, dec) {
        return String.fromCharCode(parseInt(dec, 10));
      })
      .replace(/&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }

  function parseXmlAttributes(attrText) {
    var attrs = Object.create(null);
    if (!attrText) return attrs;
    var attrRe = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    var m;
    while ((m = attrRe.exec(attrText)) !== null) {
      var val = m[2] !== undefined ? m[2] : (m[3] || '');
      attrs[m[1]] = decodeXmlEntities(val);
    }
    return attrs;
  }

  function parseXmlSimpleTree(xmlStr) {
    var root = { tag: '#root', attrs: {}, children: [] };
    var stack = [root];
    var clean = String(xmlStr || '')
      .replace(/^\uFEFF/, '')
      .replace(/<\?[\s\S]*?\?>/g, '')
      .replace(/<!--[\s\S]*?-->/g, '');
    var tagRe = /<(\/?)([A-Za-z0-9:_-]+)([^>]*?)(\/?)>/g;
    var lastIdx = 0;
    var m;
    while ((m = tagRe.exec(clean)) !== null) {
      if (m.index > lastIdx) {
        var textChunk = decodeXmlEntities(clean.slice(lastIdx, m.index));
        if (textChunk) {
          stack[stack.length - 1].children.push({ type: 'text', text: textChunk });
        }
      }
      lastIdx = tagRe.lastIndex;
      var isClose = Boolean(m[1]);
      var tagName = m[2];
      var attrRaw = m[3] || '';
      var isSelfClose = Boolean(m[4]);
      if (isClose) {
        for (var s = stack.length - 1; s >= 1; s--) {
          if (stack[s].tag === tagName) {
            stack.length = s;
            break;
          }
        }
      } else {
        var node = {
          type: 'el',
          tag: tagName,
          localName: tagName.indexOf(':') !== -1 ? tagName.slice(tagName.indexOf(':') + 1) : tagName,
          attrs: parseXmlAttributes(attrRaw),
          children: []
        };
        stack[stack.length - 1].children.push(node);
        if (!isSelfClose) {
          stack.push(node);
        }
      }
    }
    return root;
  }

  function getXmlNodeAttr(node, name) {
    if (!node) return '';
    var shortName = name.indexOf(':') !== -1 ? name.slice(name.indexOf(':') + 1) : name;
    if (node.type === 'el') {
      if (node.attrs && Object.prototype.hasOwnProperty.call(node.attrs, name)) return node.attrs[name];
      if (node.attrs && Object.prototype.hasOwnProperty.call(node.attrs, shortName)) return node.attrs[shortName];
      if (node.attrs) {
        var attrKeys = Object.keys(node.attrs);
        for (var ak = 0; ak < attrKeys.length; ak++) {
          var key = attrKeys[ak];
          var ci = key.indexOf(':');
          if ((ci !== -1 ? key.slice(ci + 1) : key) === shortName) {
            return node.attrs[key];
          }
        }
      }
      return '';
    }
    if (typeof node.getAttribute === 'function') {
      var direct = node.getAttribute(name);
      if (direct !== null && direct !== undefined && direct !== '') return direct;
      if (shortName !== name) {
        var byLocal = node.getAttribute(shortName);
        if (byLocal !== null && byLocal !== undefined && byLocal !== '') return byLocal;
      }
      if (node.attributes && typeof node.attributes.length === 'number') {
        for (var ai = 0; ai < node.attributes.length; ai++) {
          var attr = node.attributes[ai];
          if (!attr) continue;
          var aName = attr.name || attr.nodeName || '';
          var aLocal = attr.localName || (aName.indexOf(':') !== -1 ? aName.slice(aName.indexOf(':') + 1) : aName);
          if (aLocal === shortName && attr.value !== null && attr.value !== undefined && attr.value !== '') {
            return attr.value;
          }
        }
      }
    }
    return '';
  }

  function getXmlTagLocal(node) {
    if (!node) return '';
    if (node.localName) return String(node.localName).toLowerCase();
    var raw = node.tag || node.tagName || '';
    var ci = raw.indexOf(':');
    return (ci !== -1 ? raw.slice(ci + 1) : raw).toLowerCase();
  }

  function getXmlChildren(node) {
    if (!node) return [];
    if (Array.isArray(node.children)) return node.children;
    if (node.childNodes && typeof node.childNodes.length === 'number') {
      var out = [];
      for (var i = 0; i < node.childNodes.length; i++) {
        out.push(node.childNodes[i]);
      }
      return out;
    }
    return [];
  }

  function collectXmlText(node) {
    if (!node) return '';
    if (node.type === 'text' || node.nodeType === 3 || node.nodeType === 4) {
      return node.type === 'text' ? (node.text || '') : (node.nodeValue || '');
    }
    var children = getXmlChildren(node);
    var buf = [];
    for (var i = 0; i < children.length; i++) {
      buf.push(collectXmlText(children[i]));
    }
    return buf.join('');
  }

  function collectDirectVocalText(node) {
    if (!node) return '';
    if (node.type === 'text' || node.nodeType === 3 || node.nodeType === 4) {
      return node.type === 'text' ? (node.text || '') : (node.nodeValue || '');
    }
    if ((node.type === 'el' || node.nodeType === 1) && getXmlTagLocal(node) === 'span') {
      var role = getXmlNodeAttr(node, 'ttm:role');
      if (role === 'x-translation' || role === 'x-roman' || role === 'x-bg') {
        return '';
      }
    }
    var children = getXmlChildren(node);
    var buf = [];
    for (var i = 0; i < children.length; i++) {
      buf.push(collectDirectVocalText(children[i]));
    }
    return buf.join('');
  }

  function collectXmlElementsByLocal(node, localName, out) {
    var list = out || [];
    var children = getXmlChildren(node);
    for (var i = 0; i < children.length; i++) {
      var ch = children[i];
      if (!ch || (ch.type !== 'el' && ch.nodeType !== 1)) continue;
      if (getXmlTagLocal(ch) === localName) {
        list.push(ch);
      } else {
        collectXmlElementsByLocal(ch, localName, list);
      }
    }
    return list;
  }

  function parseTtmlTimeMs(raw) {
    if (raw === null || raw === undefined) return NaN;
    var s = String(raw).trim().replace(',', '.');
    if (!s) return NaN;
    if (/ms$/i.test(s)) {
      var msVal = parseFloat(s.slice(0, -2));
      return Number.isFinite(msVal) ? Math.round(msVal) : NaN;
    }
    if (/s$/i.test(s)) {
      var secVal = parseFloat(s.slice(0, -1));
      return Number.isFinite(secVal) ? Math.round(secVal * 1000) : NaN;
    }
    var parts = s.split(':');
    if (parts.length === 1) {
      var plain = parseFloat(parts[0]);
      return Number.isFinite(plain) ? Math.round(plain * 1000) : NaN;
    }
    if (parts.length === 2) {
      var m = parseFloat(parts[0]);
      var sec = parseFloat(parts[1]);
      if (Number.isFinite(m) && Number.isFinite(sec)) {
        return Math.round((m * 60 + sec) * 1000);
      }
    }
    if (parts.length === 3) {
      if (parts[2].indexOf('.') === -1 && parts[2].length === 3) {
        var mm = parseFloat(parts[0]);
        var ss = parseFloat(parts[1]);
        var ms = parseFloat(parts[2]);
        if (Number.isFinite(mm) && Number.isFinite(ss) && Number.isFinite(ms)) {
          return Math.round((mm * 60 + ss) * 1000 + ms);
        }
      }
      var h = parseFloat(parts[0]);
      var m2 = parseFloat(parts[1]);
      var sec2 = parseFloat(parts[2]);
      if (Number.isFinite(h) && Number.isFinite(m2) && Number.isFinite(sec2)) {
        return Math.round((h * 3600 + m2 * 60 + sec2) * 1000);
      }
    }
    return NaN;
  }

  function pickPreferredTtmlTranslation(list) {
    if (!list || !list.length) return '';
    var pref = ['zh-cn', 'zh-hans', 'zh-tw', 'zh-hant', 'zh'];
    for (var p = 0; p < pref.length; p++) {
      for (var i = 0; i < list.length; i++) {
        if (String(list[i].lang || '').toLowerCase().indexOf(pref[p]) === 0 && list[i].text) {
          return list[i].text;
        }
      }
    }
    for (var j = 0; j < list.length; j++) {
      if (list[j].text) return list[j].text;
    }
    return '';
  }

  function extractTtmlInlineContent(containerNode, fallbackStartMs, fallbackEndMs) {
    var words = [];
    var translations = [];
    var romans = [];
    var bgVocals = [];
    var pendingPrefix = '';

    function appendPlainToLastWordOrPrefix(txt) {
      if (!txt) return;
      if (words.length > 0) {
        words[words.length - 1].text += txt;
      } else {
        pendingPrefix += txt;
      }
    }

    function walkChildSpans(parent) {
      var children = getXmlChildren(parent);
      for (var i = 0; i < children.length; i++) {
        var ch = children[i];
        if (!ch) continue;
        if (ch.type === 'text' || ch.nodeType === 3 || ch.nodeType === 4) {
          var tVal = ch.type === 'text' ? (ch.text || '') : (ch.nodeValue || '');
          var cleanT = tVal.replace(/[\r\n\t]+/g, '');
          if (cleanT) {
            appendPlainToLastWordOrPrefix(cleanT);
          }
          continue;
        }
        if ((ch.type !== 'el' && ch.nodeType !== 1) || getXmlTagLocal(ch) !== 'span') continue;

        var role = getXmlNodeAttr(ch, 'ttm:role');
        if (role === 'x-translation') {
          var trTxt = collectXmlText(ch).replace(/\s+/g, ' ').trim();
          if (trTxt) {
            translations.push({
              lang: getXmlNodeAttr(ch, 'xml:lang') || getXmlNodeAttr(ch, 'lang') || '',
              text: trTxt
            });
          }
          continue;
        }
        if (role === 'x-roman') {
          var rmTxt = collectXmlText(ch).replace(/\s+/g, ' ').trim();
          if (rmTxt) romans.push(rmTxt);
          continue;
        }
        if (role === 'x-bg') {
          var bgStart = parseTtmlTimeMs(getXmlNodeAttr(ch, 'begin'));
          var bgEnd = parseTtmlTimeMs(getXmlNodeAttr(ch, 'end'));
          var nested = extractTtmlInlineContent(
            ch,
            Number.isFinite(bgStart) ? bgStart : fallbackStartMs,
            Number.isFinite(bgEnd) ? bgEnd : fallbackEndMs
          );
          var bgWords = nested.words;
          var bgText = bgWords.map(function (w) { return w.text; }).join('').trim();
          if (!bgText) {
            bgText = collectXmlText(ch).replace(/\s+/g, ' ').trim();
          }
          if (bgText) {
            if (!bgWords.length && Number.isFinite(bgStart)) {
              var bgSafeEnd = Number.isFinite(bgEnd) && bgEnd > bgStart ? bgEnd : bgStart + 1200;
              bgWords = [{
                startMs: bgStart,
                durMs: Math.max(1, bgSafeEnd - bgStart),
                endMs: bgSafeEnd,
                text: bgText
              }];
            }
            var maxBgWordEnd = -Infinity;
            for (var bwIdx = 0; bwIdx < bgWords.length; bwIdx++) {
              if (Number.isFinite(bgWords[bwIdx].endMs) && bgWords[bwIdx].endMs > maxBgWordEnd) {
                maxBgWordEnd = bgWords[bwIdx].endMs;
              }
            }
            var finalBgStart = Number.isFinite(bgStart)
              ? bgStart
              : (bgWords.length ? bgWords[0].startMs : fallbackStartMs);
            var finalBgEnd = Number.isFinite(bgEnd)
              ? bgEnd
              : (bgWords.length ? bgWords[bgWords.length - 1].endMs : fallbackEndMs);
            if (maxBgWordEnd > finalBgEnd) finalBgEnd = maxBgWordEnd;
            bgVocals.push({
              startMs: finalBgStart,
              endMs: Math.max(finalBgStart + 1, finalBgEnd),
              text: bgText,
              words: bgWords,
              translation: pickPreferredTtmlTranslation(nested.translations),
              roman: nested.romans.join(' ').trim()
            });
          }
          continue;
        }

        function hasChildSpan(el) {
          var sub = getXmlChildren(el);
          for (var si = 0; si < sub.length; si++) {
            var sCh = sub[si];
            if (!sCh || (sCh.type !== 'el' && sCh.nodeType !== 1)) continue;
            if (getXmlTagLocal(sCh) === 'span' || hasChildSpan(sCh)) return true;
          }
          return false;
        }

        var wStart = parseTtmlTimeMs(getXmlNodeAttr(ch, 'begin'));
        var wEnd = parseTtmlTimeMs(getXmlNodeAttr(ch, 'end'));
        if (Number.isFinite(wStart) && !hasChildSpan(ch)) {
          var wText = collectXmlText(ch);
          if (wText) {
            if (pendingPrefix) {
              wText = pendingPrefix + wText;
              pendingPrefix = '';
            }
            var safeWEnd = (Number.isFinite(wEnd) && wEnd > wStart) ? wEnd : (wStart + 250);
            words.push({
              startMs: wStart,
              durMs: Math.max(1, safeWEnd - wStart),
              endMs: safeWEnd,
              text: wText
            });
          }
        } else {
          walkChildSpans(ch);
        }
      }
    }

    walkChildSpans(containerNode);
    if (pendingPrefix && words.length > 0) {
      words[words.length - 1].text += pendingPrefix;
    }
    return {
      words: words,
      translations: translations,
      romans: romans,
      bgVocals: bgVocals
    };
  }

  function parseTtml(xmlStr) {
    if (!xmlStr || typeof xmlStr !== 'string') return null;
    var rootNode = null;
    if (typeof DOMParser === 'function') {
      try {
        var doc = new DOMParser().parseFromString(xmlStr, 'application/xml');
        if (doc && doc.documentElement && doc.documentElement.nodeName !== 'parsererror') {
          rootNode = doc.documentElement;
        }
      } catch (e) {}
    }
    if (!rootNode) {
      rootNode = parseXmlSimpleTree(xmlStr);
    }

    var agents = Object.create(null);
    var agentOrder = [];
    var agentEls = collectXmlElementsByLocal(rootNode, 'agent');
    for (var ai = 0; ai < agentEls.length; ai++) {
      var id = getXmlNodeAttr(agentEls[ai], 'xml:id') || getXmlNodeAttr(agentEls[ai], 'id');
      if (id) {
        agents[id] = { id: id, type: getXmlNodeAttr(agentEls[ai], 'type') || 'person' };
        if (agentOrder.indexOf(id) === -1) agentOrder.push(id);
      }
    }

    var pEls = collectXmlElementsByLocal(rootNode, 'p');
    var rawLines = [];
    var seenLineAgents = [];
    var hasBgVocals = false;
    var hasRoman = false;

    for (var pi = 0; pi < pEls.length; pi++) {
      var pEl = pEls[pi];
      var startMs = parseTtmlTimeMs(getXmlNodeAttr(pEl, 'begin'));
      var endMs = parseTtmlTimeMs(getXmlNodeAttr(pEl, 'end'));
      var agent = getXmlNodeAttr(pEl, 'ttm:agent') || getXmlNodeAttr(pEl, 'agent') || '';
      var pRole = getXmlNodeAttr(pEl, 'ttm:role');
      if (agent && agent !== 'v1000' && seenLineAgents.indexOf(agent) === -1) {
        seenLineAgents.push(agent);
      }
      var content = extractTtmlInlineContent(pEl, startMs, endMs);
      var words = content.words;
      if (!Number.isFinite(startMs)) {
        if (words.length > 0) startMs = words[0].startMs;
        else if (content.bgVocals.length > 0) startMs = content.bgVocals[0].startMs;
        else continue;
      }
      if (!Number.isFinite(endMs) || endMs <= startMs) {
        if (words.length > 0) endMs = words[words.length - 1].endMs;
        else if (content.bgVocals.length > 0) endMs = content.bgVocals[content.bgVocals.length - 1].endMs;
        else endMs = startMs + 2000;
      }
      var mainText = words.length > 0
        ? words.map(function (w) { return w.text; }).join('').trim()
        : collectDirectVocalText(pEl).replace(/\s+/g, ' ').trim();
      var translation = pickPreferredTtmlTranslation(content.translations);
      var roman = content.romans.join(' ').trim();
      var bgVocals = content.bgVocals.slice();

      if (pRole === 'x-bg') {
        var standaloneBgText = mainText || collectDirectVocalText(pEl).replace(/\s+/g, ' ').trim();
        var standaloneBgWords = words;
        if (!standaloneBgWords.length && standaloneBgText) {
          standaloneBgWords = [{
            startMs: startMs,
            durMs: Math.max(1, endMs - startMs),
            endMs: endMs,
            text: standaloneBgText
          }];
        }
        if (standaloneBgText || standaloneBgWords.length) {
          bgVocals.unshift({
            startMs: startMs,
            endMs: Math.max(startMs + 1, endMs),
            text: standaloneBgText,
            words: standaloneBgWords,
            translation: translation,
            roman: roman
          });
        }
        mainText = '';
        words = [];
        translation = '';
        roman = '';
      }

      var maxBgEndMs = 0;
      for (var bi = 0; bi < bgVocals.length; bi++) {
        if (Number.isFinite(bgVocals[bi].endMs) && bgVocals[bi].endMs > maxBgEndMs) {
          maxBgEndMs = bgVocals[bi].endMs;
        }
      }
      if (maxBgEndMs > endMs) {
        endMs = maxBgEndMs;
      }

      if (!mainText && !bgVocals.length) continue;
      if (bgVocals.length > 0) hasBgVocals = true;
      if (roman || bgVocals.some(function (b) { return Boolean(b.roman); })) hasRoman = true;

      rawLines.push({
        startMs: startMs,
        durMs: Math.max(1, endMs - startMs),
        endMs: endMs,
        agent: agent,
        isDuet: false,
        text: mainText,
        words: words,
        translation: translation,
        roman: roman,
        bgVocals: bgVocals
      });
    }

    if (!rawLines.length) return null;

    var primaryAgent = '';
    for (var ao = 0; ao < agentOrder.length; ao++) {
      var candId = agentOrder[ao];
      if (candId === 'v1' || (agents[candId] && agents[candId].type === 'person')) {
        primaryAgent = candId;
        break;
      }
    }
    if (!primaryAgent) primaryAgent = agentOrder[0] || seenLineAgents[0] || 'v1';

    var hasDuet = false;
    var multiAgents = seenLineAgents.length >= 2 || agentOrder.length >= 2;
    for (var li = 0; li < rawLines.length; li++) {
      var ln = rawLines[li];
      var isSecondary = Boolean(
        ln.agent &&
        ln.agent !== primaryAgent &&
        ln.agent !== 'v1000' &&
        (multiAgents || /^v[2-9]$/i.test(ln.agent) || (agents[ln.agent] && agents[ln.agent].type === 'other'))
      );
      ln.isDuet = isSecondary;
      if (isSecondary) hasDuet = true;
    }

    rawLines.sort(function (a, b) {
      return a.startMs - b.startMs;
    });

    var hasOverlap = false;
    var maxPrevEnd = -Infinity;
    for (var oi = 0; oi < rawLines.length; oi++) {
      if (oi > 0 && rawLines[oi].startMs < maxPrevEnd - 20) {
        hasOverlap = true;
        break;
      }
      if (rawLines[oi].endMs > maxPrevEnd) {
        maxPrevEnd = rawLines[oi].endMs;
      }
    }

    return {
      lines: rawLines,
      agents: agents,
      primaryAgent: primaryAgent,
      hasDuet: hasDuet,
      hasOverlap: hasOverlap,
      hasBgVocals: hasBgVocals,
      hasRoman: hasRoman
    };
  }

  function parseRomaLrc(rawRoma, rawYroma) {
    var result = [];
    if (rawYroma && typeof rawYroma === 'string') {
      var yLines = rawYroma.split(/\r\n|\r|\n/);
      var headerRe = /^\s*\[(\d+),(\d+)\]\s*/;
      var stripTokRe = /\(\d+,\d+,\d+\)/g;
      for (var i = 0; i < yLines.length; i++) {
        var line = yLines[i].trim();
        if (!line || line.charAt(0) === '{') continue;
        var hm = headerRe.exec(line);
        if (!hm) continue;
        var st = parseInt(hm[1], 10);
        var txt = line.slice(hm[0].length).replace(stripTokRe, '').trim();
        if (Number.isFinite(st) && txt) {
          result.push({ startMs: st, text: txt });
        }
      }
    }
    if (!result.length && rawRoma && typeof rawRoma === 'string') {
      var lLines = rawRoma.split(/\r\n|\r|\n/);
      var tagRe = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
      for (var j = 0; j < lLines.length; j++) {
        var row = lLines[j].trim();
        if (!row || row.charAt(0) === '{') continue;
        tagRe.lastIndex = 0;
        var times = [];
        var lastTagEnd = 0;
        var tm;
        while ((tm = tagRe.exec(row)) !== null) {
          var min = parseInt(tm[1], 10);
          var sec = parseInt(tm[2], 10);
          var fracStr = tm[3] || '0';
          var fracMs = fracStr.length === 1 ? parseInt(fracStr, 10) * 100 : (fracStr.length === 2 ? parseInt(fracStr, 10) * 10 : parseInt(fracStr.slice(0, 3), 10));
          if (Number.isFinite(min) && Number.isFinite(sec)) {
            times.push((min * 60 + sec) * 1000 + (Number.isFinite(fracMs) ? fracMs : 0));
          }
          lastTagEnd = tagRe.lastIndex;
        }
        var content = row.slice(lastTagEnd).trim();
        if (times.length && content) {
          for (var t = 0; t < times.length; t++) {
            result.push({ startMs: times[t], text: content });
          }
        }
      }
    }
    result.sort(function (a, b) {
      return a.startMs - b.startMs;
    });
    return result;
  }

  function isVinylGlassEnabled() {
    var cfg = peekConfig();
    return !cfg || cfg.vinylGlass !== false;
  }

  function isVinylPlayerOpen() {
    if (!isVinylGlassEnabled()) return false;
    if (document.body.classList.contains('rnp-lyric-page-open') ||
        document.body.classList.contains('md3e-stage-keepalive-hidden')) {
      return false;
    }
    var htmlVinyl = Boolean(
      typeof document !== 'undefined' &&
      document.documentElement &&
      document.documentElement.classList &&
      document.documentElement.classList.contains('vinyl-mode')
    );
    return htmlVinyl || document.body.classList.contains('vinyl-mode') || document.body.classList.contains('md3e-vinyl-open');
  }

  function isLiveClockActive() {
    return Boolean(hasNativeProgress && (nowMs() - lastNativeProgressPerf) < 1800);
  }

  function hasClockGraceAuthority() {
    return Boolean(hasNativeProgress && (isLiveClockActive() || !isPlaybackRunning()));
  }

  function withSuppressedLyricObserver(fn) {
    var prev = isApplyingClockClass;
    isApplyingClockClass = true;
    try {
      return fn();
    } finally {
      drainOwnLyricMutations();
      isApplyingClockClass = prev;
    }
  }

  function isReduxPlayingCode(code) {
    return Number(code) === 2;
  }

  function isPlaybackRunning() {
    if (reduxPlaying === false && (nowMs() - lastReduxStatePerf) < 1200) {
      return false;
    }
    if (nativePlaying !== null) {
      if (nativePlaying === false && reduxPlaying === true && (nowMs() - lastNativeStatePerf) > 1500) {
        return true;
      }
      return nativePlaying;
    }
    if (reduxPlaying !== null) return reduxPlaying;
    return document.body.classList.contains('md3e-is-playing') || document.body.classList.contains('md3e-demo-playing');
  }

  function getCurrentTimeMs() {
    if (!isPlaybackRunning()) return clockBaseMs;
    var tNow = nowMs();
    if (seekConfirmPending && tNow < seekConfirmUntilPerf && (tNow - clockBasePerf) < 400) {
      return clockBaseMs;
    }
    var elapsed = Math.max(0, tNow - clockBasePerf);
    if (hasNativeProgress) {
      elapsed = Math.min(1100, elapsed);
    }
    return clockBaseMs + elapsed;
  }

  function getTrackDurationSec() {
    if (MD3E.MotionEngine && typeof MD3E.MotionEngine.getReduxStore === 'function') {
      try {
        var store = MD3E.MotionEngine.getReduxStore(document.body);
        var playing = store && typeof store.getState === 'function' ? store.getState().playing : null;
        var durMs = playing && playing.curTrack ? Number(playing.curTrack.duration) : 0;
        if (Number.isFinite(durMs) && durMs > 0) return durMs / 1000;
      } catch (e) {}
    }
    return 0;
  }

  function cancelWordTimerOnly() {
    if (wordTimerId !== null) {
      clearTimeout(wordTimerId);
      wordTimerId = null;
    }
  }

  function syncFreeStartTime() {
    var hasReduxState = false;
    if (MD3E.MotionEngine && typeof MD3E.MotionEngine.getReduxStore === 'function') {
      try {
        var store = MD3E.MotionEngine.getReduxStore(document.body);
        var playing = store && typeof store.getState === 'function' ? store.getState().playing : null;
        var st = playing && playing.freeTrialInfo ? Number(playing.freeTrialInfo.start) : 0;
        freeStartTimeMs = Number.isFinite(st) && st > 0 ? st * 1000 : 0;
        if (playing && typeof playing.playingState === 'number') {
          reduxPlaying = isReduxPlayingCode(playing.playingState);
          hasReduxState = true;
        }
      } catch (e) {}
    }
    return hasReduxState;
  }

  function isTtmlStageActive() {
    return Boolean(ttmlMountEl && ttmlMountEl.isConnected !== false);
  }

  function getLineTimeMs() {
    if (isTtmlStageActive()) {
      return getCurrentTimeMs() + freeStartTimeMs + ttmlUserOffsetMs + TTML_LINE_LEAD_MS;
    }
    return getCurrentTimeMs() + freeStartTimeMs + activeUserOffsetMs + LINE_LEAD_MS;
  }

  function getWordTimeMs() {
    if (isTtmlStageActive()) {
      return getCurrentTimeMs() + freeStartTimeMs + ttmlUserOffsetMs + TTML_WORD_LEAD_MS;
    }
    return getCurrentTimeMs() + freeStartTimeMs + activeUserOffsetMs + WORD_LEAD_MS;
  }

  function getEffectiveTimeMs() {
    return getWordTimeMs();
  }

  function clearAllWordStates(ul) {
    activeFirstUnsungIdx = 0;
    lastWordUpdateTimeMs = -Infinity;
    clearOverlapDuetLines();
    if (!ul || !ul.querySelectorAll) return;
    ul.__md3eLastScrolledLineEl = null;
    withSuppressedLyricObserver(function () {
      var items = ul.querySelectorAll('li.line');
      for (var i = 0; i < items.length; i++) {
        if (items[i].__md3eResetTimer) {
          clearTimeout(items[i].__md3eResetTimer);
          items[i].__md3eResetTimer = null;
        }
        setLineActiveMark(items[i], false);
        if (items[i].__md3eYrcWords) {
          resetWordStates(items[i].__md3eYrcWords);
        }
        if (items[i].__md3eBgWords) {
          resetWordStates(items[i].__md3eBgWords);
        }
      }
    });
  }

  function getWebpackRequire() {
    if (wpRequireCache) return wpRequireCache;
    if (typeof window === 'undefined' || !window.webpackJsonp || typeof window.webpackJsonp.push !== 'function') {
      return null;
    }
    if (!wpProbeInstalled) {
      wpProbeInstalled = true;
      try {
        var probeId = '__md3e_wp_probe_' + Date.now();
        var mods = {};
        mods[probeId] = function (m, e, req) {
          wpRequireCache = req;
          if (!nativeListenersBound || nativeBridgeMode === 'legacy-cmder') {
            setTimeout(initNativeClock, 0);
          }
        };
        window.webpackJsonp.push([[probeId], mods, [[probeId]]]);
      } catch (e) {}
    }
    return wpRequireCache;
  }

  function findInternalAudioHooks() {
    var req = getWebpackRequire();
    var foundBridge = null;
    var pairedBridge = null;
    var foundAudioPlayer = null;
    var foundProgressGetter = null;
    var foundProgressObs = null;
    var cmder = typeof window !== 'undefined' ? window.legacyNativeCmder : null;
    if (!req || !req.c) {
      return {
        bridge: null,
        audioPlayer: null,
        progressGetter: null,
        progressObs: null
      };
    }

    try {
      var keys = Object.keys(req.c);
      for (var i = 0; i < keys.length; i++) {
        var mod = req.c[keys[i]];
        var exp = mod && mod.exports;
        if (!exp || typeof exp !== 'object') continue;
        var candidates = exp.default && typeof exp.default === 'object' ? [exp, exp.default] : [exp];
        for (var c = 0; c < candidates.length; c++) {
          var cand = candidates[c];
          var hasCandBridge = Boolean(
            cand.Bridge && typeof cand.Bridge === 'object' &&
            typeof cand.Bridge.appendRegisterCall === 'function' && cand.Bridge !== cmder
          );
          var hasCandAudioPlayer = Boolean(
            cand.AudioPlayer && typeof cand.AudioPlayer === 'object' &&
            typeof cand.AudioPlayer.subscribePlayStatus === 'function'
          );
          if (hasCandBridge && hasCandAudioPlayer && !pairedBridge) {
            pairedBridge = cand.Bridge;
          }
          if (!foundBridge && hasCandBridge) {
            foundBridge = cand.Bridge;
          }
          if (!foundAudioPlayer && hasCandAudioPlayer) {
            foundAudioPlayer = cand.AudioPlayer;
          }
          if (!foundProgressGetter) {
            try {
              var propKeys = Object.keys(cand);
              var obsCount = 0;
              var zeroArgFns = [];
              for (var pk = 0; pk < propKeys.length; pk++) {
                var pv;
                try { pv = cand[propKeys[pk]]; } catch (ep) { continue; }
                if (pv && typeof pv === 'object' && typeof pv.subscribe === 'function' && typeof pv.pipe === 'function') {
                  obsCount++;
                } else if (typeof pv === 'function' && pv.length === 0) {
                  var fnStr = '';
                  try { fnStr = Function.prototype.toString.call(pv); } catch (e0) {}
                  if (fnStr && fnStr.length < 72) zeroArgFns.push(pv);
                }
              }
              if (obsCount >= 2 && zeroArgFns.length > 0) {
                for (var fi = 0; fi < zeroArgFns.length; fi++) {
                  try {
                    var snap = zeroArgFns[fi]();
                    if (snap && typeof snap === 'object' && typeof snap.current === 'number' &&
                        'cacheProgress' in snap && 'playId' in snap) {
                      foundProgressGetter = zeroArgFns[fi];
                      if (cand.e && typeof cand.e === 'object' && typeof cand.e.subscribe === 'function' && typeof cand.e.pipe === 'function') {
                        foundProgressObs = cand.e;
                      }
                      break;
                    }
                  } catch (e1) {}
                }
              }
            } catch (e2) {}
          }
        }
        if (pairedBridge && foundAudioPlayer && foundProgressGetter) break;
      }
    } catch (e) {}
    return {
      bridge: pairedBridge || foundBridge,
      audioPlayer: foundAudioPlayer,
      progressGetter: foundProgressGetter,
      progressObs: foundProgressObs
    };
  }

  function pollLiveProgressGetter(tNow, force) {
    if (!progressGetter) return;
    var nowT = typeof tNow === 'number' ? tNow : nowMs();
    if (!force && hasNativeProgress && !trackSwitchPending && (nowT - lastNativeProgressPerf) <= 250) return;
    try {
      var snap = progressGetter();
      if (!snap || typeof snap !== 'object') return;
      var cur = Number(snap.current);
      if (!Number.isFinite(cur) || cur < 0) return;
      var curMs = cur * 1000;
      var pid = snap.playId ? String(snap.playId) : '';
      if (force || !hasNativeProgress || trackSwitchPending || Math.abs(curMs - lastRawProgressMs) > 2 || (pid && pid !== activePlayId)) {
        handleProgressEvent(pid, cur, { fromPoll: true, source: 'poll', forcePoll: Boolean(force) });
      }
    } catch (e) {}
  }

  function handleProgressEvent(playId, progressSec, opts) {
    var sec = Number(progressSec);
    if (!Number.isFinite(sec) || sec < 0) return;
    var pid = playId ? String(playId) : '';
    var prevPid = activePlayId;
    var targetMs = sec * 1000;
    var tNow = nowMs();

    if (opts && (opts.source === 'obs' || opts.source === 'poll') && !opts.forcePoll) {
      if (lastBridgeProgressPerf > 0 && (tNow - lastBridgeProgressPerf) < 1200 &&
          !trackSwitchPending && (!pid || !prevPid || pid === prevPid)) {
        return;
      }
    } else if (opts && opts.source === 'bridge') {
      lastBridgeProgressPerf = tNow;
    }

    var isColdInit = Boolean(!hasNativeProgress && !trackSwitchPending && !prevPid);
    var inStaleWindow = Boolean(lastTrackChangePerf > 0 && (tNow - lastTrackChangePerf) < 1800);
    if (trackSwitchPending && !inStaleWindow) {
      trackSwitchPending = false;
      stalePlayId = '';
    }
    var pidJump = Boolean(pid && prevPid && pid !== prevPid && (trackSwitchPending || lastRawProgressMs < 0 || Math.abs(targetMs - lastRawProgressMs) > 2500 || (lastRawProgressMs > 3000 && targetMs < 2500)));
    var isRealTrackSwitch = Boolean(trackSwitchPending || pidJump);
    var isNewTrack = Boolean(isColdInit || isRealTrackSwitch);
    if (trackSwitchPending && inStaleWindow && stalePlayId && pid === stalePlayId && targetMs > 2500) {
      return;
    }
    if (!isNewTrack && !seekConfirmPending && pendingSeekTargetMs < 0 && hasNativeProgress && pid === prevPid && Math.abs(targetMs - lastRawProgressMs) < 0.5 && (tNow - lastNativeProgressPerf) < 25) {
      return;
    }

    var isPostSeekConfirm = false;
    if (isNewTrack) {
      pendingSeekTargetMs = -1;
      preSeekProgressMs = -1;
      pendingSeekUntilPerf = 0;
      seekConfirmPending = false;
      seekConfirmUntilPerf = 0;
    } else {
      if (pendingSeekTargetMs >= 0 && tNow < pendingSeekUntilPerf) {
        if (Math.abs(targetMs - pendingSeekTargetMs) <= 2000) {
          pendingSeekTargetMs = -1;
          preSeekProgressMs = -1;
          pendingSeekUntilPerf = 0;
          isPostSeekConfirm = true;
        } else if (preSeekProgressMs < 0 || Math.abs(targetMs - preSeekProgressMs) <= 2200) {
          return;
        } else {
          pendingSeekTargetMs = -1;
          preSeekProgressMs = -1;
          pendingSeekUntilPerf = 0;
          isPostSeekConfirm = true;
        }
      } else if (pendingSeekTargetMs >= 0 && tNow >= pendingSeekUntilPerf) {
        pendingSeekTargetMs = -1;
        preSeekProgressMs = -1;
        pendingSeekUntilPerf = 0;
      }
      if (seekConfirmPending) {
        if (tNow < seekConfirmUntilPerf) {
          isPostSeekConfirm = true;
        }
        seekConfirmPending = false;
        seekConfirmUntilPerf = 0;
      }
    }

    if (isColdInit) {
      if (reduxPlaying === null) {
        syncFreeStartTime();
      }
      var coldPaused = Boolean(
        reduxPlaying === false ||
        nativePlaying === false ||
        (opts && opts.fromPoll && !isPlaybackRunning())
      );
      if (coldPaused) {
        activePlayId = pid;
        lastPlayIdChangePerf = tNow;
        clockBaseMs = targetMs;
        clockBasePerf = tNow;
        lastRawProgressMs = targetMs;
        lastNativeProgressPerf = tNow;
        hasNativeProgress = true;
        if (isVinylPlayerOpen()) {
          var pausedUl = getLiveLyricUl();
          if (pausedUl) {
            syncActiveLineFromClock(pausedUl, { timeMs: getLineTimeMs(), checkStray: true });
            if (activeLineEl && parsedYrcCache.length > 0 && activeYrcSig &&
                activeLineEl.__md3eYrcBlockedSig !== activeYrcSig &&
                (!activeLineEl.__md3eYrcWords || activeLineEl.__md3eYrcSig !== activeYrcSig)) {
              withSuppressedLyricObserver(function () {
                hydrateSingleLine(activeLineEl, activeYrcSig, activeYrcOffsetMs, buildLiveUsedMap(pausedUl, activeYrcSig), 0, activeYrcLrcOffsetMs);
              });
            }
            if (activeLineEl && activeLineEl.__md3eYrcWords && activeWords !== activeLineEl.__md3eYrcWords) {
              bindActiveWords(activeLineEl.__md3eYrcWords);
            }
            if (activeWords && activeWords.length > 0) {
              lastWordTickPerf = tNow;
              forceWordTick = false;
              updateWordsForCurrentLine(getWordTimeMs());
            }
          }
        }
        stopWordLoop();
        return;
      }
    }

    var prevEstMs = getCurrentTimeMs();
    var rawDeltaMs = lastRawProgressMs >= 0 ? (targetMs - lastRawProgressMs) : 0;
    var estDriftMs = targetMs - prevEstMs;
    var isRestart = Boolean(!isNewTrack && hasNativeProgress && lastRawProgressMs > 3000 && targetMs < 1500);
    var wallElapsedMs = lastNativeProgressPerf > 0 ? Math.max(0, tNow - lastNativeProgressPerf) : 0;
    var isSeekJump = Boolean(
      !isNewTrack && hasNativeProgress && lastRawProgressMs >= 0 &&
      (rawDeltaMs < -450 ||
       rawDeltaMs > Math.max(1200, wallElapsedMs + 900))
    );
    var forceSeekResync = Boolean(isSeekJump || isPostSeekConfirm);

    if (!isNewTrack && reduxPlaying === false && (!pid || pid === prevPid)) {
      var hasAuthoritativeRedux = false;
      if ((tNow - lastReduxStatePerf) >= 600) {
        hasAuthoritativeRedux = syncFreeStartTime();
      }
      var withinGracePause = (tNow - lastReduxStatePerf) < 600;
      var pausedForwardCap = Math.max(1200, wallElapsedMs + 420);
      if (reduxPlaying === false &&
          (withinGracePause || hasAuthoritativeRedux || forceSeekResync || rawDeltaMs <= 30 || rawDeltaMs > pausedForwardCap)) {
        var pausedJump = Boolean(Math.abs(rawDeltaMs) > 180 || isPostSeekConfirm);
        clockBaseMs = targetMs;
        clockBasePerf = tNow;
        lastRawProgressMs = targetMs;
        lastNativeProgressPerf = tNow;
        hasNativeProgress = true;
        if (pausedJump && isVinylPlayerOpen()) {
          var pausedJumpUl = getLiveLyricUl();
          if (pausedJumpUl) {
            pausedJumpUl.__md3eClockIdx = -1;
            pausedJumpUl.__md3eCheckStrayCurrent = true;
            clearAllWordStates(pausedJumpUl);
            syncActiveLineFromClock(pausedJumpUl, { timeMs: getLineTimeMs(), isSeek: true, checkStray: true });
            var hasPausedBg = Boolean(activeLineEl && activeLineEl.__md3eBgWords && activeLineEl.__md3eBgWords.length > 0);
            if ((activeWords && activeWords.length > 0) || hasPausedBg || activeOverlapLineEls.length > 0 || isTtmlStageActive()) {
              lastWordTickPerf = tNow;
              forceWordTick = false;
              updateWordsForCurrentLine(getWordTimeMs(), true);
            }
          }
        }
        return;
      }
    }

    if (isNewTrack) {
      if ((pid && pid !== stalePlayId) || targetMs <= 2500 || !stalePlayId || !inStaleWindow) {
        trackSwitchPending = false;
        stalePlayId = '';
      }
      activePlayId = pid || prevPid;
      lastPlayIdChangePerf = tNow;
      clockBaseMs = targetMs;
      clockBasePerf = tNow;
      lastRawProgressMs = targetMs;
      lastNativeProgressPerf = tNow;
      hasNativeProgress = true;
      nativePlaying = true;
      lastNativeStatePerf = tNow;
      if (reduxPlaying === false) reduxPlaying = true;
    } else {
      if (pid) activePlayId = pid;
      if (reduxPlaying === false && (tNow - lastReduxStatePerf) >= 600 &&
          !forceSeekResync && lastRawProgressMs >= 0 && rawDeltaMs > 30 && rawDeltaMs <= Math.max(1200, wallElapsedMs + 420)) {
        reduxPlaying = true;
        nativePlaying = true;
        lastNativeStatePerf = tNow;
      } else if (reduxPlaying !== false && (rawDeltaMs > 2 || isRestart)) {
        nativePlaying = true;
        lastNativeStatePerf = tNow;
      }
      var estMs = prevEstMs;
      var drift = estDriftMs;
      if (!isNewTrack && isSeekJump && !isPostSeekConfirm && Math.abs(rawDeltaMs) > 1500) {
        preSeekProgressMs = lastRawProgressMs;
        pendingSeekTargetMs = targetMs;
        pendingSeekUntilPerf = tNow + 450;
      }
      lastRawProgressMs = targetMs;
      lastNativeProgressPerf = tNow;
      hasNativeProgress = true;
      if (isRestart || forceSeekResync || drift > 0 || drift <= -350) {
        clockBaseMs = targetMs;
      } else {
        clockBaseMs = estMs + drift * 0.25;
      }
      clockBasePerf = tNow;
    }

    if (isVinylPlayerOpen()) {
      var liveUl = getLiveLyricUl();
      if (isNewTrack || isRestart || forceSeekResync) {
        if (isSeekJump) {
          userScrollActive = false;
          setBackBtnVisible(false);
        }
        lastWordUpdateTimeMs = -Infinity;
        activeFirstUnsungIdx = 0;
        activeLineAllSung = false;
        if (liveUl) {
          liveUl.__md3eClockIdx = -1;
          liveUl.__md3eCheckStrayCurrent = true;
          if (isNewTrack || isRestart || isSeekJump || estDriftMs < -40) {
            clearAllWordStates(liveUl);
          }
        }
        activeLineActivatedPerf = tNow;
        cancelWordTimerOnly();
      }

      if (!isNewTrack && !isRestart && !forceSeekResync && (wordRafId !== null || wordTimerId !== null) && (tNow - lastWordTickPerf) < 60) {
        forceWordTick = true;
      } else if (liveUl) {
        syncActiveLineFromClock(liveUl, { timeMs: getLineTimeMs(), checkStray: true, isSeek: forceSeekResync });
        if (activeLineEl && !(activeLineEl.classList && activeLineEl.classList.contains('md3e-ttml-line')) &&
            parsedYrcCache.length > 0 && activeYrcSig &&
            activeLineEl.__md3eYrcBlockedSig !== activeYrcSig &&
            (!activeLineEl.__md3eYrcWords || activeLineEl.__md3eYrcSig !== activeYrcSig)) {
          withSuppressedLyricObserver(function () {
            hydrateSingleLine(activeLineEl, activeYrcSig, activeYrcOffsetMs, buildLiveUsedMap(liveUl, activeYrcSig), 0, activeYrcLrcOffsetMs);
          });
        }
        if (activeLineEl && activeLineEl.__md3eYrcWords && activeWords !== activeLineEl.__md3eYrcWords) {
          bindActiveWords(activeLineEl.__md3eYrcWords);
        }
        var hasActiveBg = Boolean(activeLineEl && activeLineEl.__md3eBgWords && activeLineEl.__md3eBgWords.length > 0);
        if ((activeWords && activeWords.length > 0) || hasActiveBg || activeOverlapLineEls.length > 0 || isTtmlStageActive()) {
          lastWordTickPerf = tNow;
          forceWordTick = false;
          updateWordsForCurrentLine(getWordTimeMs(), forceSeekResync);
        }
      }
    }
    ensureWordLoop();
  }

  // NCM's Seek payload is (playId, seekId, code, posSec) where code 0 means
  // success. Ignore failed seeks, and never mistake `code` for a position: a
  // missing posSec used to fall through to 0 and snap the lyric clock back to
  // the start of the track.
  function handleSeekCallback(playId, seekId, code, posSec) {
    if (code !== undefined && code !== null && Number(code) !== 0) return;
    handleSeekEvent(playId, posSec);
  }

  function handleSeekEvent(playId, posSec) {
    var pid = playId ? String(playId) : '';
    var tNow = nowMs();
    if (pid && stalePlayId && pid === stalePlayId && lastTrackChangePerf > 0 && (tNow - lastTrackChangePerf) < 1800) {
      return;
    }
    if (posSec === undefined || posSec === null) {
      seekConfirmPending = true;
      seekConfirmUntilPerf = tNow + 1200;
      lastWordUpdateTimeMs = -Infinity;
      activeFirstUnsungIdx = 0;
      activeLineAllSung = false;
      cancelWordTimerOnly();
      return;
    }
    var sec = Number(posSec);
    if (!Number.isFinite(sec) || sec < 0) return;
    var trackDurSec = getTrackDurationSec();
    if (trackDurSec > 0 && sec > trackDurSec + 5 && (sec / 1000) <= trackDurSec + 5) {
      sec = sec / 1000;
    }
    if (pid) activePlayId = pid;
    preSeekProgressMs = lastRawProgressMs >= 0 ? lastRawProgressMs : -1;
    clockBaseMs = sec * 1000;
    lastRawProgressMs = clockBaseMs;
    clockBasePerf = tNow;
    lastNativeProgressPerf = clockBasePerf;
    hasNativeProgress = true;
    pendingSeekTargetMs = clockBaseMs;
    pendingSeekUntilPerf = clockBasePerf + 650;
    seekConfirmPending = true;
    seekConfirmUntilPerf = clockBasePerf + 1500;
    userScrollActive = false;
    setBackBtnVisible(false);
    var ul = getLiveLyricUl();
    clearAllWordStates(ul);
    if (ul) {
      ul.__md3eClockIdx = -1;
      ul.__md3eCheckStrayCurrent = true;
      syncActiveLineFromClock(ul, { timeMs: getLineTimeMs(), isSeek: true, checkStray: true });
    }
    var hasBgSeek = Boolean(activeLineEl && activeLineEl.__md3eBgWords && activeLineEl.__md3eBgWords.length > 0);
    if ((activeWords && activeWords.length > 0) || hasBgSeek || activeOverlapLineEls.length > 0 || isTtmlStageActive()) {
      forceWordTick = false;
      lastWordTickPerf = clockBasePerf;
      updateWordsForCurrentLine(getWordTimeMs(), true);
    }
    cancelWordTimerOnly();
    ensureWordLoop();
  }

  function handlePlayStateEvent(playId, stateCode) {
    if (stateCode === undefined || stateCode === null || stateCode === '') return;
    var code = Number(stateCode);
    // Ignore payloads whose state cannot be parsed as a finite number: the
    // pause branch below would otherwise latch nativePlaying to false forever.
    if (!Number.isFinite(code)) return;
    var pid = playId ? String(playId) : '';
    var wasRunning = isPlaybackRunning();
    var tNow = nowMs();
    lastNativeStatePerf = tNow;
    if (code === 1) {
      if (pid) activePlayId = pid;
      if (!wasRunning) {
        clockBasePerf = tNow;
        if (hasNativeProgress) lastNativeProgressPerf = tNow;
        syncFreeStartTime();
      }
      nativePlaying = true;
    } else if (!activePlayId || !pid || pid === activePlayId) {
      if (wasRunning) {
        clockBaseMs = getCurrentTimeMs();
        clockBasePerf = tNow;
      }
      nativePlaying = false;
    }
    ensureWordLoop();
  }

  // On NCM 3.x, LegacyHacker wraps window.channel.registerCall with a SINGLE
  // 'websdk' slot per event. Both NCM's internal Bridge (Nt) and the separate
  // window.legacyNativeCmder (OrpheusCommand) tag callbacks with _from='websdk'.
  // Calling legacyNativeCmder.appendRegisterCall on an event whose own
  // registerCallMap slot is empty calls window.channel.registerCall and
  // OVERWRITES NCM's Nt listener — permanently freezing NCM's progress bar and
  // dropping audioplayer.onSeek (leaving loadingSeekDuration stuck non-zero so
  // the next track starts in the middle).
  // Therefore on NCM 3.x, only append to legacyNativeCmder events that already
  // have a non-empty Array in registerCallMap (append pushes in-place without
  // re-calling window.channel.registerCall).
  function isNcmV3Host() {
    if (typeof window === 'undefined') return false;
    if (window.webpackJsonp) return true;
    try {
      if (window.channel && window.channel.registerCall && window.channel.registerCall.__HACKED__) {
        return true;
      }
    } catch (e) {}
    return false;
  }

  function getCmderRegisterCallMap(cmder) {
    if (!cmder || typeof cmder !== 'object') return null;
    try {
      var adapter = cmder._envAdapter || cmder._Adapter;
      if (adapter && adapter.registerCallMap && typeof adapter.registerCallMap === 'object') {
        return adapter.registerCallMap;
      }
    } catch (e) {}
    return null;
  }

  function canSafelyAppendLegacyEvent(cmder, evt) {
    if (!cmder || typeof cmder.appendRegisterCall !== 'function') return false;
    var map = getCmderRegisterCallMap(cmder);
    if (!map) return false;
    var existing = map['audioplayer.on' + evt];
    return Array.isArray(existing) && existing.length > 0;
  }

  function bindLegacyCmder(cmder, onlyExisting) {
    if (!cmder || typeof cmder.appendRegisterCall !== 'function') return false;
    var strictExisting = Boolean(onlyExisting || isNcmV3Host());
    var boundAny = false;
    try {
      if (!cmderBoundEvents.PlayProgress && (!strictExisting || canSafelyAppendLegacyEvent(cmder, 'PlayProgress'))) {
        cmder.appendRegisterCall('PlayProgress', 'audioplayer', function (playId, progressSec) {
          try {
            handleProgressEvent(playId, progressSec, { source: 'bridge' });
          } catch (e) {}
        });
        cmderBoundEvents.PlayProgress = true;
        boundAny = true;
      }
      if (!cmderBoundEvents.Seek && (!strictExisting || canSafelyAppendLegacyEvent(cmder, 'Seek'))) {
        cmder.appendRegisterCall('Seek', 'audioplayer', function (playId, seekId, code, posSec) {
          try {
            handleSeekCallback(playId, seekId, code, posSec);
          } catch (e) {}
        });
        cmderBoundEvents.Seek = true;
        boundAny = true;
      }
      if (!cmderBoundEvents.PlayState && (!strictExisting || canSafelyAppendLegacyEvent(cmder, 'PlayState'))) {
        cmder.appendRegisterCall('PlayState', 'audioplayer', function (playId, resumeOrPauseId, stateCode) {
          try {
            handlePlayStateEvent(playId, stateCode);
          } catch (e) {}
        });
        cmderBoundEvents.PlayState = true;
        boundAny = true;
      }
    } catch (e) {}
    if (cmderBoundEvents.PlayProgress && cmderBoundEvents.Seek && cmderBoundEvents.PlayState) {
      cmderFallbackBound = true;
    }
    return boundAny;
  }

  function getLegacyCmder() {
    try {
      var cmder = (typeof window !== 'undefined' && window.legacyNativeCmder) ||
        (typeof legacyNativeCmder !== 'undefined' ? legacyNativeCmder : null);
      return cmder && typeof cmder.appendRegisterCall === 'function' ? cmder : null;
    } catch (e) { return null; }
  }

  // If the internal bridge stays silent because another plugin already moved an
  // audioplayer event onto legacyNativeCmder, safely append ONLY to events
  // already owned by legacyNativeCmder's registerCallMap array so we never
  // overwrite NCM's own Nt websdk callback slot.
  function scheduleBridgeFallbackCheck() {
    if (cmderFallbackBound || bridgeFallbackTimer !== null) return;
    if (nativeBridgeMode !== 'internal-bridge') return;
    if (!isPlaybackRunning() || isLiveClockActive()) return;
    bridgeFallbackTimer = setTimeout(function () {
      bridgeFallbackTimer = null;
      if (cmderFallbackBound || nativeBridgeMode !== 'internal-bridge') return;
      if (!isPlaybackRunning() || isLiveClockActive()) return;
      bindLegacyCmder(getLegacyCmder(), true);
    }, 1500);
    if (bridgeFallbackTimer && typeof bridgeFallbackTimer.unref === 'function') bridgeFallbackTimer.unref();
  }

  function initNativeClock() {
    if (!startedAtPerf) startedAtPerf = nowMs();
    var cmder = getLegacyCmder();
    var v3Host = isNcmV3Host();

    var hooks = null;
    if (!nativeListenersBound || !progressGetter || (nativeBridgeMode === 'legacy-cmder' && !hasNativeProgress)) {
      hooks = findInternalAudioHooks();
      if (hooks.progressGetter && !progressGetter) {
        progressGetter = hooks.progressGetter;
      }
      if (hooks.progressObs && !progressObsSub) {
        try {
          progressObsSub = hooks.progressObs.subscribe(function (ev) {
            try {
              if (ev && typeof ev.current === 'number') {
                handleProgressEvent(ev.playId, ev.current, { source: 'obs' });
              }
            } catch (e) {}
          });
        } catch (e) {}
      }
    }

    if (!nativeListenersBound || (nativeBridgeMode === 'legacy-cmder' && !hasNativeProgress)) {
      if (!hooks) hooks = findInternalAudioHooks();
      if (hooks.bridge) {
        nativeListenersBound = true;
        nativeBridgeMode = 'internal-bridge';
        if (bridgeRetryTimer !== null) {
          clearTimeout(bridgeRetryTimer);
          bridgeRetryTimer = null;
        }
        try {
          hooks.bridge.appendRegisterCall('PlayProgress', 'audioplayer', function (playId, progressSec) {
            try {
              handleProgressEvent(playId, progressSec, { source: 'bridge' });
            } catch (e) {}
          });
          hooks.bridge.appendRegisterCall('Seek', 'audioplayer', function (playId, seekId, code, posSec) {
            try {
              handleSeekCallback(playId, seekId, code, posSec);
            } catch (e) {}
          });
          hooks.bridge.appendRegisterCall('PlayState', 'audioplayer', function (playId, resumeOrPauseId, stateCode) {
            try {
              handlePlayStateEvent(playId, stateCode);
            } catch (e) {}
          });
        } catch (e) {}
      } else if (hooks.audioPlayer) {
        nativeListenersBound = true;
        nativeBridgeMode = 'audio-player';
        if (bridgeRetryTimer !== null) {
          clearTimeout(bridgeRetryTimer);
          bridgeRetryTimer = null;
        }
        try {
          hooks.audioPlayer.subscribePlayStatus({
            type: 'playprogress',
            callback: function (ev) {
              try {
                if (ev) handleProgressEvent(ev.playId, ev.current, { source: 'bridge' });
              } catch (e) {}
            }
          });
          hooks.audioPlayer.subscribePlayStatus({
            type: 'seek',
            callback: function (ev) {
              try {
                if (ev) handleSeekEvent(ev.playId, ev.position);
              } catch (e) {}
            }
          });
          hooks.audioPlayer.subscribePlayStatus({
            type: 'playstate',
            callback: function (ev) {
              try {
                if (ev) handlePlayStateEvent(ev.playId, ev.state);
              } catch (e) {}
            }
          });
        } catch (e) {}
      } else if (hooks.progressGetter || hooks.progressObs) {
        nativeListenersBound = true;
        nativeBridgeMode = 'progress-stream';
        if (bridgeRetryTimer !== null) {
          clearTimeout(bridgeRetryTimer);
          bridgeRetryTimer = null;
        }
      } else if (v3Host) {
        if (cmder && canSafelyAppendLegacyEvent(cmder, 'PlayProgress')) {
          bindLegacyCmder(cmder, true);
        }
        if ((nowMs() - startedAtPerf) < 12000 && bridgeRetryTimer === null) {
          bridgeRetryTimer = setTimeout(function () {
            bridgeRetryTimer = null;
            initNativeClock();
          }, 400);
          if (bridgeRetryTimer && typeof bridgeRetryTimer.unref === 'function') bridgeRetryTimer.unref();
        }
      } else if (!nativeListenersBound && cmder && typeof cmder.appendRegisterCall === 'function') {
        nativeListenersBound = true;
        nativeBridgeMode = 'legacy-cmder';
        bindLegacyCmder(cmder, false);
      }
    }

    // The internal bridge can register without error yet stay silent on NCM
    // 3.1.44. While playback is running and progress is stale, give it a 1.5 s
    // grace period and then append the legacy cmder as a safety net.
    if (nativeBridgeMode === 'internal-bridge' && !cmderFallbackBound) {
      scheduleBridgeFallbackCheck();
    }

    if (!seekListenerBound && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      seekListenerBound = true;
      window.addEventListener('md3e:lyric-seek', function (ev) {
        if (!ev || !ev.detail) return;
        var sec = Number(ev.detail.time);
        if (!Number.isFinite(sec) || sec < 0) return;
        preSeekProgressMs = lastRawProgressMs >= 0 ? lastRawProgressMs : -1;
        clockBaseMs = Math.max(0, sec * 1000 - freeStartTimeMs);
        lastRawProgressMs = clockBaseMs;
        clockBasePerf = nowMs();
        lastNativeProgressPerf = clockBasePerf;
        hasNativeProgress = true;
        pendingSeekTargetMs = clockBaseMs;
        pendingSeekUntilPerf = clockBasePerf + 650;
        seekConfirmPending = true;
        seekConfirmUntilPerf = clockBasePerf + 1500;
        userScrollActive = false;
        setBackBtnVisible(false);
        var ul = getLiveLyricUl();
        clearAllWordStates(ul);
        if (ul) {
          ul.__md3eClockIdx = -1;
          ul.__md3eCheckStrayCurrent = true;
          syncActiveLineFromClock(ul, { timeMs: getLineTimeMs(), isSeek: true, checkStray: true });
        }
        var hasBgSeek = Boolean(activeLineEl && activeLineEl.__md3eBgWords && activeLineEl.__md3eBgWords.length > 0);
        if ((activeWords && activeWords.length > 0) || hasBgSeek || activeOverlapLineEls.length > 0 || isTtmlStageActive()) {
          forceWordTick = false;
          lastWordTickPerf = clockBasePerf;
          updateWordsForCurrentLine(getWordTimeMs(), true);
        }
        cancelWordTimerOnly();
        ensureWordLoop();
      });
    }
  }

  function normalizeText(str) {
    return String(str || '')
      .replace(/[\s\u200b\u3000.,!?;:'"()\[\]{}\-—–~·•，。！？；：「」『』（）【】《》、…]+/g, '')
      .toLowerCase();
  }

  var baseAnchorIdx = -1;

  function normalizeOffsetToMs(raw) {
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw === 0) return 0;
    return Math.abs(raw) <= 20 ? Math.round(raw * 1000) : Math.round(raw);
  }

  function readAnchorLineMs(ul, anchorIdx) {
    if (!ul || typeof ul.querySelectorAll !== 'function') return { idx: -1, ms: NaN };
    var items = ul.querySelectorAll('li.line[data-time]');
    if (!items || !items.length) return { idx: -1, ms: NaN };
    if (anchorIdx >= 0 && anchorIdx < items.length) {
      var s0 = parseFloat(items[anchorIdx].getAttribute('data-time'));
      return { idx: anchorIdx, ms: Number.isFinite(s0) ? (s0 * 1000) : NaN };
    }
    var limit = Math.min(items.length, 6);
    for (var i = 0; i < limit; i++) {
      var s = parseFloat(items[i].getAttribute('data-time'));
      if (Number.isFinite(s) && s >= 2.0) {
        return { idx: i, ms: s * 1000 };
      }
    }
    var fallback = parseFloat(items[0].getAttribute('data-time'));
    return { idx: 0, ms: Number.isFinite(fallback) ? (fallback * 1000) : NaN };
  }

  function getLyricSourceData(ul) {
    var rawYrc = '';
    var offsetMs = 0;
    var lrcOffsetMs = 0;
    var userDeltaMs = 0;

    if (MD3E.MotionEngine && typeof MD3E.MotionEngine.getReduxStore === 'function') {
      try {
        var store = MD3E.MotionEngine.getReduxStore(ul || document.body);
        var state = store && typeof store.getState === 'function' ? store.getState() : null;
        var asyncLyric = state && state['async:lyric'];
        if (asyncLyric) {
          if (asyncLyric.yrcInfo && typeof asyncLyric.yrcInfo.yrc === 'string') {
            rawYrc = asyncLyric.yrcInfo.yrc;
          }
          var curUsed = asyncLyric.currentUsedLyric || '';
          var rawOff = normalizeOffsetToMs(asyncLyric.offset);
          var lyricIdentity = (lastTrackId || '') + '|' + rawYrc.length + ':' + rawYrc.slice(0, 32) + '|' + curUsed;
          if (lyricIdentity !== baseLyricKey) {
            baseLyricKey = lyricIdentity;
            baseLyricOffsetMs = (curUsed === 'lrc') ? rawOff : 0;
            baseFirstDataTimeMs = NaN;
            baseAnchorIdx = -1;
          }
          var anchor = readAnchorLineMs(ul, baseAnchorIdx);
          if (!Number.isFinite(baseFirstDataTimeMs) && Number.isFinite(anchor.ms)) {
            baseAnchorIdx = anchor.idx;
            baseFirstDataTimeMs = anchor.ms;
          }
          userDeltaMs = (curUsed === 'lrc') ? (rawOff - baseLyricOffsetMs) : rawOff;
          ttmlUserOffsetMs = Number.isFinite(userDeltaMs) ? userDeltaMs : 0;
          var domDeltaMs = (Number.isFinite(anchor.ms) && Number.isFinite(baseFirstDataTimeMs))
            ? (anchor.ms - baseFirstDataTimeMs)
            : NaN;

          if (userDeltaMs !== 0 && Number.isFinite(domDeltaMs) && Math.abs(domDeltaMs + userDeltaMs) < 180) {
            activeUserOffsetMs = 0;
            offsetMs = userDeltaMs;
            lrcOffsetMs = rawOff;
          } else if (userDeltaMs !== 0 && Number.isFinite(domDeltaMs) && Math.abs(domDeltaMs - userDeltaMs) < 180) {
            activeUserOffsetMs = 0;
            offsetMs = -userDeltaMs;
            lrcOffsetMs = baseLyricOffsetMs - userDeltaMs;
          } else if (curUsed === 'yrc') {
            activeUserOffsetMs = 0;
            offsetMs = rawOff;
            lrcOffsetMs = 0;
          } else {
            activeUserOffsetMs = userDeltaMs;
            offsetMs = 0;
            lrcOffsetMs = baseLyricOffsetMs;
          }
          lastAppliedRawOffsetMs = rawOff;
        }
      } catch (e) {}
    }

    if (!rawYrc && typeof window !== 'undefined' && typeof window.__MD3E_DEMO_YRC__ === 'string') {
      rawYrc = window.__MD3E_DEMO_YRC__;
    }

    return { rawYrc: rawYrc, offsetMs: offsetMs, lrcOffsetMs: lrcOffsetMs, userDeltaMs: userDeltaMs };
  }

  function isMd3eOwnedNode(node) {
    return Boolean(
      node && node.classList && (
        node.classList.contains('md3e-yrc-line') ||
        node.classList.contains('md3e-yrc-word') ||
        node.classList.contains('md3e-yrc-clip') ||
        node.classList.contains('md3e-yrc-fill') ||
        node.classList.contains('md3e-lyric-back-btn') ||
        node.classList.contains('md3e-ttml-stage') ||
        node.classList.contains('md3e-ttml-line') ||
        node.classList.contains('md3e-ttml-trans') ||
        node.classList.contains('md3e-roma-line') ||
        node.classList.contains('md3e-bg-vocal-line') ||
        node.classList.contains('md3e-bg-vocal-trans') ||
        node.classList.contains('md3e-bg-vocal-roma')
      )
    );
  }

  function hasNonMd3eNode(list) {
    if (!list || !list.length) return false;
    for (var i = 0; i < list.length; i++) {
      if (!isMd3eOwnedNode(list[i])) return true;
    }
    return false;
  }

  function setLineHasYrcMark(li, on) {
    if (!li) return;
    var flag = Boolean(on);
    if (flag && typeof li.querySelector === 'function' && !li.querySelector('.md3e-yrc-line')) {
      flag = false;
    }
    if (li.classList) {
      if (li.classList.contains('md3e-has-yrc') !== flag) {
        li.classList.toggle('md3e-has-yrc', flag);
      }
    }
    if (flag) {
      if (typeof li.setAttribute === 'function' && (typeof li.getAttribute !== 'function' || li.getAttribute('data-md3e-has-yrc') !== '1')) {
        li.setAttribute('data-md3e-has-yrc', '1');
      }
    } else if (typeof li.removeAttribute === 'function' && (typeof li.getAttribute !== 'function' || li.getAttribute('data-md3e-has-yrc') !== null)) {
      li.removeAttribute('data-md3e-has-yrc');
    }
  }

  function stripYrcFromUl(ul) {
    if (!ul) return;
    if (hydrateBatchTimer !== null) {
      clearTimeout(hydrateBatchTimer);
      hydrateBatchTimer = null;
    }
    withSuppressedLyricObserver(function () {
      var items = ul.querySelectorAll('li.line.md3e-has-yrc, li.line[data-md3e-has-yrc="1"]');
      for (var i = 0; i < items.length; i++) {
        var li = items[i];
        if (li.classList && li.classList.contains('md3e-ttml-line')) continue;
        if (li.__md3eYrcWords) {
          resetWordStates(li.__md3eYrcWords);
        }
        setLineHasYrcMark(li, false);
        li.__md3eYrcWords = null;
        li.__md3eYrcStartMs = undefined;
        li.__md3eYrcIdx = undefined;
        li.__md3eYrcSig = '';
        li.__md3eYrcLineKey = '';
        li.__md3eYrcBlockedSig = '';
        var host = li.querySelector('.md3e-yrc-line');
        if (host && host.parentNode === li) {
          li.removeChild(host);
        }
      }
      ul.__md3eLineEntriesSig = '';
      ul.__md3eEntriesDirty = true;
      ul.__md3eYrcUsedMap = null;
      ul.__md3eHydratedSig = '';
      ul.__md3eHydratedCount = 0;
    });
  }

  function computeTextSimilarity(a, b) {
    if (!a || !b) return 1;
    if (a === b) return 1;
    if (a.indexOf(b) !== -1 || b.indexOf(a) !== -1) return 0.9;
    var minLen = Math.min(a.length, b.length);
    if (minLen <= 0) return 0;
    var freq = Object.create(null);
    for (var i = 0; i < a.length; i++) {
      var ch = a.charAt(i);
      freq[ch] = (freq[ch] || 0) + 1;
    }
    var common = 0;
    for (var j = 0; j < b.length; j++) {
      var ch2 = b.charAt(j);
      if (freq[ch2] > 0) {
        freq[ch2]--;
        common++;
      }
    }
    return common / minLen;
  }

  function findBestYrcMatch(yrcLines, liMs, liTextNorm, usedMap, minPreferredIdx, lrcOffsetMs) {
    var best = null;
    var bestIdx = -1;
    var bestScore = Infinity;
    var shiftedLiMs = lrcOffsetMs ? (liMs + lrcOffsetMs) : liMs;

    // Pass 1: timestamp window +/- 1800ms with strict text-compatibility rejection (prevents metadata/stale-DOM theft)
    for (var i = 0; i < yrcLines.length; i++) {
      if (usedMap && usedMap[i]) continue;
      var yl = yrcLines[i];
      var diff = lrcOffsetMs
        ? Math.min(Math.abs(yl.startMs - liMs), Math.abs(yl.startMs - shiftedLiMs))
        : Math.abs(yl.startMs - liMs);
      if (diff > 1800) continue;
      var score = diff;
      if (liTextNorm && yl.text) {
        var ylNorm = normalizeText(yl.text);
        if (ylNorm) {
          var sim = computeTextSimilarity(liTextNorm, ylNorm);
          if (liTextNorm.length >= 2 && ylNorm.length >= 2 && sim < 0.35) {
            continue;
          }
          if (sim >= 1) {
            score -= 1400;
          } else if (sim >= 0.75) {
            score -= 900;
          } else if (sim >= 0.35) {
            score -= 350;
          }
        }
      }
      if (typeof minPreferredIdx === 'number' && i >= minPreferredIdx) {
        score -= 180;
      }
      if (score < bestScore) {
        bestScore = score;
        best = yl;
        bestIdx = i;
      }
    }

    // Pass 2: wider +/- 3000ms fallback for matching lyric text when LRC & YRC drift apart
    if (!best && liTextNorm && liTextNorm.length >= 2) {
      var bestExactDiff = Infinity;
      for (var j = 0; j < yrcLines.length; j++) {
        if (usedMap && usedMap[j]) continue;
        var yl2 = yrcLines[j];
        var d2 = lrcOffsetMs
          ? Math.min(Math.abs(yl2.startMs - liMs), Math.abs(yl2.startMs - shiftedLiMs))
          : Math.abs(yl2.startMs - liMs);
        if (d2 > 3000) continue;
        var ylNorm2 = normalizeText(yl2.text);
        if (ylNorm2 && (ylNorm2 === liTextNorm || (ylNorm2.length >= 2 && computeTextSimilarity(liTextNorm, ylNorm2) >= 0.85)) && d2 < bestExactDiff) {
          bestExactDiff = d2;
          best = yl2;
          bestIdx = j;
        }
      }
    }

    if (best && usedMap && bestIdx >= 0) {
      usedMap[bestIdx] = true;
    }
    return best ? { line: best, index: bestIdx } : null;
  }

  function getLineContentKey(li, sig) {
    if (!li) return '';
    var sec = parseFloat(li.getAttribute('data-time'));
    var liMsStr = Number.isFinite(sec) ? String(Math.round(sec * 1000)) : 'na';
    var firstP = li.querySelector('p');
    var liTextNorm = normalizeText(firstP ? firstP.textContent : '');
    return sig + '|' + liMsStr + '|' + liTextNorm;
  }

  function buildLiveUsedMap(ul, sig) {
    var usedMap = Object.create(null);
    if (!ul || !sig) return usedMap;
    var items = ul.querySelectorAll('li.line[data-time]');
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (item.__md3eYrcSig === sig && typeof item.__md3eYrcIdx === 'number') {
        if (!item.__md3eYrcLineKey || item.__md3eYrcLineKey === getLineContentKey(item, sig)) {
          usedMap[item.__md3eYrcIdx] = true;
        }
      }
    }
    ul.__md3eYrcUsedMap = usedMap;
    return usedMap;
  }

  function hydrateSingleLine(li, sig, offsetMs, usedMap, minPreferredIdx, lrcOffsetMs) {
    if (!li) return { hydrated: false, nextMinIdx: minPreferredIdx };
    if (li.classList && li.classList.contains('md3e-ttml-line')) {
      return { hydrated: false, nextMinIdx: minPreferredIdx };
    }
    var sec = parseFloat(li.getAttribute('data-time'));
    if (!Number.isFinite(sec)) return { hydrated: false, nextMinIdx: minPreferredIdx };
    var liMs = sec * 1000;
    var firstP = li.querySelector('p');
    var liTextNorm = normalizeText(firstP ? firstP.textContent : '');
    var lineKey = sig + '|' + Math.round(liMs) + '|' + liTextNorm;

    if (li.__md3eYrcLineKey === lineKey && li.querySelector('.md3e-yrc-line')) {
      if ((!li.classList.contains('md3e-has-yrc') || (typeof li.getAttribute === 'function' && li.getAttribute('data-md3e-has-yrc') !== '1')) &&
          li.__md3eYrcBlockedSig !== sig) {
        setLineHasYrcMark(li, true);
      }
      var existingIdx = typeof li.__md3eYrcIdx === 'number' ? li.__md3eYrcIdx + 1 : minPreferredIdx;
      return { hydrated: false, nextMinIdx: Math.max(minPreferredIdx, existingIdx) };
    }

    var found = findBestYrcMatch(parsedYrcCache, liMs, liTextNorm, usedMap, minPreferredIdx, lrcOffsetMs || 0);
    if (!found) {
      if (li.classList.contains('md3e-has-yrc') || (typeof li.getAttribute === 'function' && li.getAttribute('data-md3e-has-yrc') === '1')) {
        setLineHasYrcMark(li, false);
        li.__md3eYrcWords = null;
        li.__md3eYrcStartMs = undefined;
        li.__md3eYrcIdx = undefined;
        li.__md3eYrcSig = '';
        li.__md3eYrcLineKey = '';
        var staleHost = li.querySelector('.md3e-yrc-line');
        if (staleHost && staleHost.parentNode === li) li.removeChild(staleHost);
        if (li.parentElement) li.parentElement.__md3eEntriesDirty = true;
      }
      return { hydrated: false, nextMinIdx: minPreferredIdx };
    }

    var match = found.line;
    var nextMinIdx = found.index + 1 > minPreferredIdx ? found.index + 1 : minPreferredIdx;

    var oldHost = li.querySelector('.md3e-yrc-line');
    if (oldHost && oldHost.parentNode === li) li.removeChild(oldHost);

    var host = document.createElement('div');
    host.className = 'md3e-yrc-line';
    host.setAttribute('aria-hidden', 'true');

    var frag = typeof document.createDocumentFragment === 'function' ? document.createDocumentFragment() : null;
    var targetContainer = frag || host;
    var wordObjs = [];
    for (var w = 0; w < match.words.length; w++) {
      var wd = match.words[w];
      var span = document.createElement('span');
      span.className = 'md3e-yrc-word';
      span.setAttribute('data-text', wd.text);
      span.textContent = wd.text;
      targetContainer.appendChild(span);
      wordObjs.push({
        el: span,
        text: wd.text,
        startMs: wd.startMs - offsetMs,
        durMs: wd.durMs,
        endMs: wd.endMs - offsetMs,
        state: 0,
        lastP: -1,
        lastMpStr: '',
        lastLong: false,
        clipEl: null,
        fillEl: null,
        clipAnim: null,
        fillAnim: null,
        waapiActive: false
      });
    }
    if (frag) host.appendChild(frag);

    li.appendChild(host);
    setLineHasYrcMark(li, true);
    li.__md3eYrcBlockedSig = '';
    li.__md3eYrcWords = wordObjs;
    var rawAnchorMs = (match.words.length > 0 && Math.abs(match.words[0].startMs - match.startMs) > 350)
      ? (match.words[0].startMs - offsetMs)
      : (match.startMs - offsetMs);
    var lineBaseStartMs = match.startMs - offsetMs;
    var curLineNowMs = getLineTimeMs();
    var anchorStartMs = (li === activeLineEl && rawAnchorMs > curLineNowMs && lineBaseStartMs <= curLineNowMs)
      ? lineBaseStartMs
      : rawAnchorMs;
    li.__md3eYrcStartMs = anchorStartMs;
    li.__md3eYrcIdx = found.index;
    li.__md3eYrcSig = sig;
    li.__md3eYrcLineKey = lineKey;
    if (li === activeLineEl) {
      bindActiveWords(wordObjs);
      forceWordTick = true;
    }
    if (li.parentElement) li.parentElement.__md3eEntriesDirty = true;
    return { hydrated: true, nextMinIdx: nextMinIdx };
  }

  function hydrateYrcLines(ul) {
    if (!ul || !isVinylGlassEnabled()) return 0;
    if (ul.classList && ul.classList.contains('md3e-ttml-stage')) {
      return ul.querySelectorAll('li.line').length;
    }
    var src = getLyricSourceData(ul);
    var rawYrc = src.rawYrc;
    var offsetMs = src.offsetMs;
    var lrcOffsetMs = src.lrcOffsetMs || 0;

    if (!rawYrc) {
      if (!isVinylPlayerOpen()) return 0;
      if (lastYrcSignature !== '') {
        lastYrcSignature = '';
        activeYrcSig = '';
        activeYrcOffsetMs = 0;
        activeYrcLrcOffsetMs = 0;
        parsedYrcCache = [];
        activeLineEl = null;
        activeWords = null;
        lastRawProgressMs = -1;
      }
      stripYrcFromUl(ul);
      return 0;
    }

    var sig = rawYrc.length + ':' + rawYrc.slice(0, 64) + '|' + offsetMs + '|' + lrcOffsetMs;
    if (sig !== lastYrcSignature) {
      var prevSig = lastYrcSignature;
      lastYrcSignature = sig;
      parsedYrcCache = parseYrc(rawYrc);
      activeLineEl = null;
      activeWords = null;
      if (prevSig !== '') {
        var maxEndMs = parsedYrcCache.length > 0 ? parsedYrcCache[parsedYrcCache.length - 1].endMs : 0;
        var curClockMs = getCurrentTimeMs();
        if (!isPlaybackRunning() || (maxEndMs > 0 && curClockMs > maxEndMs + 5000)) {
          hasNativeProgress = false;
          lastNativeProgressPerf = 0;
          lastRawProgressMs = -1;
          clockBaseMs = 0;
          clockBasePerf = nowMs();
        }
      }
      stripYrcFromUl(ul);
    }

    if (!parsedYrcCache.length) {
      activeYrcSig = '';
      activeYrcOffsetMs = 0;
      activeYrcLrcOffsetMs = 0;
      stripYrcFromUl(ul);
      return 0;
    }

    activeYrcSig = sig;
    activeYrcOffsetMs = offsetMs;
    activeYrcLrcOffsetMs = lrcOffsetMs;
    if (hydrateBatchTimer !== null) {
      clearTimeout(hydrateBatchTimer);
      hydrateBatchTimer = null;
    }

    var items = ul.querySelectorAll('li.line[data-time]');
    if (ul.__md3eHydratedSig === sig && ul.__md3eHydratedCount === items.length && items.length > 0 &&
        (!activeLineEl || activeLineEl.isConnected === false || activeLineEl.__md3eYrcSig === sig || activeLineEl.__md3eYrcBlockedSig === sig)) {
      return items.length;
    }
    var usedMap = buildLiveUsedMap(ul, sig);
    var minPreferredIdx = 0;
    var hydratedCount = 0;
    var alreadyHydratedCount = Object.keys(usedMap).length;

    if (items.length <= 24) {
      for (var i = 0; i < items.length; i++) {
        var r = hydrateSingleLine(items[i], sig, offsetMs, usedMap, minPreferredIdx, lrcOffsetMs);
        minPreferredIdx = r.nextMinIdx;
        if (r.hydrated) hydratedCount++;
      }
      ul.__md3eHydratedSig = sig;
      ul.__md3eHydratedCount = items.length;
    } else {
      var centerIdx = -1;
      var lineTimeMs = getLineTimeMs();
      for (var ci = 0; ci < items.length; ci++) {
        if (items[ci].classList && items[ci].classList.contains('current')) {
          centerIdx = ci;
          break;
        }
      }
      if (centerIdx === -1) {
        centerIdx = 0;
        for (var ti = 0; ti < items.length; ti++) {
          var lSec = parseFloat(items[ti].getAttribute('data-time'));
          if (Number.isFinite(lSec) && lSec * 1000 <= lineTimeMs) {
            centerIdx = ti;
          } else if (Number.isFinite(lSec)) {
            break;
          }
        }
      }

      var winStart = Math.max(0, centerIdx - 10);
      var winEnd = Math.min(items.length - 1, centerIdx + 14);
      var minPrefWin = 0;
      for (var p = 0; p < winStart; p++) {
        if (items[p].__md3eYrcSig === sig && typeof items[p].__md3eYrcIdx === 'number') {
          minPrefWin = Math.max(minPrefWin, items[p].__md3eYrcIdx + 1);
        }
      }
      for (var wi = winStart; wi <= winEnd; wi++) {
        var wr = hydrateSingleLine(items[wi], sig, offsetMs, usedMap, minPrefWin, lrcOffsetMs);
        minPrefWin = wr.nextMinIdx;
        if (wr.hydrated) hydratedCount++;
      }

      var remaining = [];
      for (var ri = 0; ri < items.length; ri++) {
        if (ri >= winStart && ri <= winEnd) continue;
        if (items[ri].__md3eYrcSig !== sig || !items[ri].querySelector('.md3e-yrc-line')) {
          remaining.push(ri);
        }
      }
      if (remaining.length > 0) {
        var cursor = 0;
        var processBatch = function () {
          hydrateBatchTimer = null;
          if (!isVinylGlassEnabled() || ul.isConnected === false || observedLyricUl !== ul || activeYrcSig !== sig) return;
          var anchorBefore = (!userScrollActive && !ul.__md3eIsGliding && activeLineEl && activeLineEl.isConnected !== false && typeof activeLineEl.getBoundingClientRect === 'function')
            ? activeLineEl.getBoundingClientRect().top
            : null;
          var endCursor = Math.min(remaining.length, cursor + 20);
          var batchHydrated = 0;
          withSuppressedLyricObserver(function () {
            for (; cursor < endCursor; cursor++) {
              var idx = remaining[cursor];
              var br = hydrateSingleLine(items[idx], sig, offsetMs, usedMap, 0, lrcOffsetMs);
              if (br.hydrated) batchHydrated++;
            }
          });
          if (batchHydrated > 0) {
            ul.__md3eLineEntriesSig = '';
            ul.__md3eEntriesDirty = true;
            if (anchorBefore !== null && activeLineEl && activeLineEl.isConnected !== false) {
              var anchorAfter = activeLineEl.getBoundingClientRect().top;
              var drift = anchorAfter - anchorBefore;
              if (Math.abs(drift) >= 0.5) {
                setUlScrollTop(ul, Math.max(0, Math.round((ul.scrollTop || 0) + drift)));
              }
            }
            if (ul.scrollHeight > 0) ul.__md3eLastScrollHeight = ul.scrollHeight;
          }
          if (cursor < remaining.length) {
            hydrateBatchTimer = setTimeout(processBatch, 24);
            if (hydrateBatchTimer && typeof hydrateBatchTimer.unref === 'function') hydrateBatchTimer.unref();
          } else {
            ul.__md3eHydratedSig = sig;
            ul.__md3eHydratedCount = items.length;
          }
        };
        hydrateBatchTimer = setTimeout(processBatch, 24);
        if (hydrateBatchTimer && typeof hydrateBatchTimer.unref === 'function') hydrateBatchTimer.unref();
      } else {
        ul.__md3eHydratedSig = sig;
        ul.__md3eHydratedCount = items.length;
      }
    }

    if (hydratedCount > 0) {
      ul.__md3eLineEntriesSig = '';
      ul.__md3eEntriesDirty = true;
    }
    return hydratedCount + alreadyHydratedCount;
  }

  function stopWaapiAnim(w) {
    if (!w) return;
    if (w.clipAnim) {
      try { if (typeof w.clipAnim.cancel === 'function') w.clipAnim.cancel(); } catch (e) {}
      w.clipAnim = null;
    }
    if (w.fillAnim) {
      try { if (typeof w.fillAnim.cancel === 'function') w.fillAnim.cancel(); } catch (e) {}
      w.fillAnim = null;
    }
    w.waapiActive = false;
    if (w.el && w.el.classList) {
      w.el.classList.remove('md3e-waapi-sweep');
    }
  }

  function detachWaapiSweep(w) {
    if (!w) return;
    stopWaapiAnim(w);
    if (w.clipEl && w.clipEl.parentNode === w.el && typeof w.el.removeChild === 'function') {
      try { w.el.removeChild(w.clipEl); } catch (e) {}
    }
    w.clipEl = null;
    w.fillEl = null;
  }

  function ensureWordWaapiSpans(w) {
    if (!w || !w.el || typeof w.el.animate !== 'function' ||
        typeof document === 'undefined' || typeof document.createElement !== 'function') {
      return false;
    }
    if (w.clipEl && w.fillEl && w.clipEl.parentNode === w.el) {
      return true;
    }
    var clipEl = document.createElement('span');
    clipEl.className = 'md3e-yrc-clip';
    if (typeof clipEl.setAttribute === 'function') {
      clipEl.setAttribute('aria-hidden', 'true');
    }
    var fillEl = document.createElement('span');
    fillEl.className = 'md3e-yrc-fill';
    fillEl.textContent = w.text != null ? w.text : (w.el.getAttribute ? (w.el.getAttribute('data-text') || '') : '');
    if (typeof clipEl.appendChild !== 'function' || typeof w.el.appendChild !== 'function' ||
        typeof clipEl.animate !== 'function' || typeof fillEl.animate !== 'function') {
      return false;
    }
    clipEl.appendChild(fillEl);
    w.el.appendChild(clipEl);
    w.clipEl = clipEl;
    w.fillEl = fillEl;
    return true;
  }

  function prepareLineWaapiSpans(words) {
    if (!words || !words.length) return;
    for (var k = 0; k < words.length; k++) {
      var wk = words[k];
      if (wk && !wk.cachedW && wk.el && typeof wk.el.offsetWidth === 'number' && wk.el.offsetWidth > 0) {
        wk.cachedW = wk.el.offsetWidth;
      }
    }
    for (var i = 0; i < words.length; i++) {
      ensureWordWaapiSpans(words[i]);
    }
  }

  function bindActiveWords(words) {
    activeWords = (words && words.length > 0) ? words : null;
    activeFirstUnsungIdx = 0;
    activeLineAllSung = false;
    lastWordUpdateTimeMs = -Infinity;
    if (activeWords) {
      prepareLineWaapiSpans(activeWords);
    }
  }

  function pauseActiveWaapiSweeps() {
    if (!activeWords || !activeWords.length) return;
    for (var i = 0; i < activeWords.length; i++) {
      var w = activeWords[i];
      if (w.waapiActive && w.clipAnim && w.fillAnim) {
        try {
          if (typeof w.clipAnim.pause === 'function') w.clipAnim.pause();
          if (typeof w.fillAnim.pause === 'function') w.fillAnim.pause();
        } catch (e) {}
      }
    }
  }

  function syncWaapiSweep(w, elapsedMs, running, forceSync) {
    if (!ensureWordWaapiSpans(w)) {
      return false;
    }
    var dur = Math.max(16, w.durMs);
    var clampedElapsed = Math.max(0, Math.min(dur, elapsedMs));

    if (!w.waapiActive || !w.clipAnim || !w.fillAnim) {
      stopWaapiAnim(w);
      var opts = { duration: dur, easing: 'linear', fill: 'forwards' };
      var wordW = (w.cachedW > 0) ? w.cachedW : ((w.el && typeof w.el.offsetWidth === 'number' && w.el.offsetWidth > 0) ? (w.cachedW = w.el.offsetWidth) : 0);
      var clipStart = wordW > 0 ? ('translate3d(-' + Math.round(wordW + 20) + 'px, 0, 0)') : 'translate3d(-100%, 0, 0)';
      var fillStart = wordW > 0 ? ('translate3d(' + Math.round(wordW + 20) + 'px, 0, 0)') : 'translate3d(100%, 0, 0)';
      var clipAnim = w.clipEl.animate(
        [{ transform: clipStart }, { transform: 'translate3d(0%, 0, 0)' }],
        opts
      );
      var fillAnim = w.fillEl.animate(
        [{ transform: fillStart }, { transform: 'translate3d(0%, 0, 0)' }],
        opts
      );
      if (!clipAnim || !fillAnim) {
        stopWaapiAnim(w);
        return false;
      }
      try {
        if (!running) {
          if (typeof clipAnim.pause === 'function') clipAnim.pause();
          if (typeof fillAnim.pause === 'function') fillAnim.pause();
        }
        clipAnim.currentTime = clampedElapsed;
        fillAnim.currentTime = clampedElapsed;
      } catch (e) {}
      w.clipAnim = clipAnim;
      w.fillAnim = fillAnim;
      w.waapiActive = true;
      if (w.el.classList) w.el.classList.add('md3e-waapi-sweep');
      return true;
    }

    try {
      if (!running) {
        if (typeof w.clipAnim.pause === 'function') w.clipAnim.pause();
        if (typeof w.fillAnim.pause === 'function') w.fillAnim.pause();
        if (forceSync || (typeof w.clipAnim.currentTime === 'number' && Math.abs(w.clipAnim.currentTime - clampedElapsed) > 2)) {
          w.clipAnim.currentTime = clampedElapsed;
          w.fillAnim.currentTime = clampedElapsed;
        }
      } else {
        if (w.clipAnim.playState === 'paused') {
          if (typeof w.clipAnim.play === 'function') w.clipAnim.play();
          if (typeof w.fillAnim.play === 'function') w.fillAnim.play();
        }
        if (typeof w.clipAnim.currentTime === 'number') {
          var waapiDrift = clampedElapsed - w.clipAnim.currentTime;
          if (forceSync || waapiDrift > 75 || waapiDrift < -90) {
            w.clipAnim.currentTime = clampedElapsed;
            w.fillAnim.currentTime = clampedElapsed;
          }
        }
      }
    } catch (e) {}
    return true;
  }

  function resetWordStates(words) {
    activeLineAllSung = false;
    if (words === activeWords) {
      activeFirstUnsungIdx = 0;
      lastWordUpdateTimeMs = -Infinity;
    }
    if (!words) return;
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      w.cachedW = 0;
      if (w.waapiActive || w.clipEl || w.clipAnim || w.fillAnim) {
        detachWaapiSweep(w);
      }
      if (w.state !== 0 || w.lastP !== -1 || w.lastLong || w.lastMpStr) {
        w.state = 0;
        w.lastP = -1;
        w.lastMpStr = '';
        w.lastLong = false;
        w.el.classList.remove('is-singing', 'is-sung', 'is-long-hold', 'md3e-waapi-sweep');
        w.el.style.removeProperty('--md3e-mp');
        w.el.style.transform = '';
      }
    }
  }

  function sweepWordArray(words, tMs, running, isPerf, cfg, opts) {
    var startIdx = (opts && opts.startIdx > 0 && opts.startIdx <= words.length) ? opts.startIdx : 0;
    if (startIdx > 0 && (words[0].state !== 2 || words[startIdx - 1].state !== 2)) {
      startIdx = 0;
    }
    var allowPulse = Boolean(opts && opts.pulseAudio && cfg && cfg.bgAudioReactive && MD3E.BgManager && typeof MD3E.BgManager.pulseAudioImpulse === 'function');
    var forceWordSync = Boolean(opts && opts.forceSync);
    var allSung = true;
    var anySinging = false;
    var allWaapi = true;
    var nextStartMs = Infinity;
    var nextEventMs = Infinity;
    var nextFirstUnsungIdx = startIdx;

    for (var i = startIdx; i < words.length; i++) {
      var w = words[i];
      if (tMs < w.startMs) {
        allSung = false;
        if (w.startMs < nextStartMs) nextStartMs = w.startMs;
        if (w.startMs < nextEventMs) nextEventMs = w.startMs;
        if (w.waapiActive || w.clipAnim || w.fillAnim) {
          stopWaapiAnim(w);
        }
        if (w.state !== 0 || w.lastP !== -1 || w.lastLong || w.lastMpStr) {
          w.state = 0;
          w.lastP = -1;
          w.lastMpStr = '';
          w.lastLong = false;
          w.el.classList.remove('is-singing', 'is-sung', 'is-long-hold', 'md3e-waapi-sweep');
          w.el.style.removeProperty('--md3e-mp');
          w.el.style.transform = '';
        }
      } else if (tMs >= w.endMs) {
        if (w.waapiActive || w.clipAnim || w.fillAnim) {
          stopWaapiAnim(w);
        }
        if (w.state !== 2) {
          w.state = 2;
          w.lastP = 1;
          w.lastMpStr = '';
          w.lastLong = false;
          w.el.classList.remove('is-singing', 'is-long-hold', 'md3e-waapi-sweep');
          w.el.classList.add('is-sung');
          w.el.style.removeProperty('--md3e-mp');
          w.el.style.transform = '';
        }
        if (i === nextFirstUnsungIdx) {
          nextFirstUnsungIdx++;
        }
      } else {
        allSung = false;
        anySinging = true;
        var p = Math.min(1, Math.max(0, (tMs - w.startMs) / w.durMs));
        var wasNotSinging = w.state === 0;
        var usedWaapi = syncWaapiSweep(w, tMs - w.startMs, running, forceWordSync);
        if (usedWaapi) {
          w.lastP = p;
          if (w.state !== 1) {
            w.state = 1;
            w.el.classList.remove('is-sung', 'is-long-hold');
            w.el.classList.add('is-singing');
            if (wasNotSinging && allowPulse) {
              MD3E.BgManager.pulseAudioImpulse(w.durMs >= 650 ? 0.65 : 0.42);
            }
          }
          if (w.lastMpStr) {
            w.lastMpStr = '';
            w.el.style.removeProperty('--md3e-mp');
          }
          if (w.endMs < nextEventMs) nextEventMs = w.endMs;
          continue;
        }
        allWaapi = false;
        var wordMinDelta = isPerf ? (w.durMs < 420 ? 0.045 : 0.028) : 0.022;
        if (w.state === 1 && Math.abs(p - w.lastP) < wordMinDelta) continue;
        w.lastP = p;
        if (w.state !== 1) {
          w.state = 1;
          w.el.classList.remove('is-sung', 'is-long-hold');
          w.el.classList.add('is-singing');
          if (wasNotSinging && allowPulse) {
            MD3E.BgManager.pulseAudioImpulse(w.durMs >= 650 ? 0.65 : 0.42);
          }
        }
        var mpStr = isPerf ? ((Math.round((86 - p * 86) * 2) / 2) + '%') : ((86 - p * 86).toFixed(1) + '%');
        if (mpStr !== w.lastMpStr) {
          w.lastMpStr = mpStr;
          w.el.style.setProperty('--md3e-mp', mpStr);
        }
      }
    }

    return {
      allSung: allSung,
      anySinging: anySinging,
      nextStartMs: nextStartMs,
      allWaapi: anySinging && allWaapi,
      nextEventMs: nextEventMs,
      nextFirstUnsungIdx: nextFirstUnsungIdx
    };
  }

  function clearOverlapDuetLines() {
    for (var i = 0; i < activeOverlapLineEls.length; i++) {
      var el = activeOverlapLineEls[i];
      if (!el) continue;
      if (el.classList) el.classList.remove('md3e-duet-overlap');
      if (typeof el.removeAttribute === 'function') el.removeAttribute('data-md3e-overlap');
      if (el.__md3eYrcWords && el !== activeLineEl) resetWordStates(el.__md3eYrcWords);
      if (el.__md3eBgWords && el !== activeLineEl) resetWordStates(el.__md3eBgWords);
    }
    activeOverlapLineEls = [];
  }

  function sweepOverlapDuetLines(tMs, running, isPerf, cfg, forceSync) {
    var emptyOv = { anyActive: false, allSung: true, anySinging: false, allWaapi: true, nextStartMs: Infinity, nextEventMs: Infinity };
    var ul = (activeLineEl && activeLineEl.parentElement) || ttmlMountEl;
    if (!ul || !ul.classList || !ul.classList.contains('md3e-ttml-stage') ||
        !activeTtmlData || (!activeTtmlData.hasDuet && !activeTtmlData.hasOverlap && !activeTtmlData.hasBgVocals) ||
        (activeTtmlData.hasDuet && !activeTtmlData.hasOverlap && !activeTtmlData.hasBgVocals && cfg && cfg.lyricDuetAlign === false)) {
      if (activeOverlapLineEls.length) clearOverlapDuetLines();
      return emptyOv;
    }
    var entries = getLineEntries(ul);
    var idx = typeof ul.__md3eClockIdx === 'number' ? ul.__md3eClockIdx : -1;
    if (!entries.length || idx < 0) {
      if (activeOverlapLineEls.length) clearOverlapDuetLines();
      return emptyOv;
    }
    var nextOverlaps = [];
    var scanFrom = Math.max(0, idx - 8);
    var scanTo = Math.min(entries.length - 1, idx + 4);
    for (var s = scanFrom; s <= scanTo; s++) {
      var adj = entries[s];
      if (!adj || !adj.el || adj.el === activeLineEl) continue;
      var adjEnd = Number(adj.el.__md3eLineEndMs) || 0;
      if (adj.el.__md3eBgWords && adj.el.__md3eBgWords.length > 0) {
        var lastBgEnd = adj.el.__md3eBgWords[adj.el.__md3eBgWords.length - 1].endMs;
        if (lastBgEnd > adjEnd) adjEnd = lastBgEnd;
      }
      if (adj.el.__md3eYrcWords && adj.el.__md3eYrcWords.length > 0) {
        var lastMainEnd = adj.el.__md3eYrcWords[adj.el.__md3eYrcWords.length - 1].endMs;
        if (lastMainEnd > adjEnd) adjEnd = lastMainEnd;
      }
      if (adj.startMs <= tMs + 40 && adjEnd > tMs - 60 && (adj.el.__md3eYrcWords || adj.el.__md3eBgWords)) {
        nextOverlaps.push(adj.el);
      }
    }
    for (var p = 0; p < activeOverlapLineEls.length; p++) {
      var oldEl = activeOverlapLineEls[p];
      if (nextOverlaps.indexOf(oldEl) === -1) {
        if (oldEl.classList) oldEl.classList.remove('md3e-duet-overlap');
        if (typeof oldEl.removeAttribute === 'function') oldEl.removeAttribute('data-md3e-overlap');
        if (oldEl !== activeLineEl) {
          if (oldEl.__md3eYrcWords) resetWordStates(oldEl.__md3eYrcWords);
          if (oldEl.__md3eBgWords) resetWordStates(oldEl.__md3eBgWords);
        }
      }
    }
    var ovAllSung = true;
    var ovAnySinging = false;
    var ovAllWaapi = true;
    var ovNextStartMs = Infinity;
    var ovNextEventMs = Infinity;
    for (var n = 0; n < nextOverlaps.length; n++) {
      var ovEl = nextOverlaps[n];
      var isNewlyAdded = activeOverlapLineEls.indexOf(ovEl) === -1;
      if (ovEl.classList && !ovEl.classList.contains('md3e-duet-overlap')) {
        ovEl.classList.add('md3e-duet-overlap');
      }
      if (typeof ovEl.setAttribute === 'function' && ovEl.getAttribute('data-md3e-overlap') !== '1') {
        ovEl.setAttribute('data-md3e-overlap', '1');
      }
      if (isNewlyAdded) {
        if (ovEl.__md3eYrcWords) prepareLineWaapiSpans(ovEl.__md3eYrcWords);
        if (ovEl.__md3eBgWords) prepareLineWaapiSpans(ovEl.__md3eBgWords);
      }
      if (ovEl.__md3eYrcWords) {
        var ovMainRes = sweepWordArray(ovEl.__md3eYrcWords, tMs, running, isPerf, cfg, { startIdx: 0, pulseAudio: false, forceSync: Boolean(forceSync) });
        if (!ovMainRes.allSung) ovAllSung = false;
        if (ovMainRes.anySinging) ovAnySinging = true;
        if (!ovMainRes.allWaapi) ovAllWaapi = false;
        if (ovMainRes.nextStartMs < ovNextStartMs) ovNextStartMs = ovMainRes.nextStartMs;
        if (ovMainRes.nextEventMs < ovNextEventMs) ovNextEventMs = ovMainRes.nextEventMs;
      }
      if (ovEl.__md3eBgWords && (!cfg || cfg.lyricBgVocals !== false)) {
        var ovBgRes = sweepWordArray(ovEl.__md3eBgWords, tMs, running, isPerf, cfg, { startIdx: 0, pulseAudio: false, forceSync: Boolean(forceSync) });
        if (!ovBgRes.allSung) ovAllSung = false;
        if (ovBgRes.anySinging) ovAnySinging = true;
        if (!ovBgRes.allWaapi) ovAllWaapi = false;
        if (ovBgRes.nextStartMs < ovNextStartMs) ovNextStartMs = ovBgRes.nextStartMs;
        if (ovBgRes.nextEventMs < ovNextEventMs) ovNextEventMs = ovBgRes.nextEventMs;
      }
    }
    activeOverlapLineEls = nextOverlaps;
    if (ul.__md3eOverlapClamped && nextOverlaps.length === 0 && !userScrollActive && activeLineEl && ul.clientHeight > 40) {
      ul.__md3eOverlapClamped = false;
      var recenterTop = getLineCenterScrollTop(ul, activeLineEl);
      if (Math.abs((ul.scrollTop || 0) - recenterTop) > 6) {
        if (typeof ul.__md3eGlideTo === 'function') ul.__md3eGlideTo(recenterTop, 520);
        else setUlScrollTop(ul, recenterTop);
      }
    }
    return {
      anyActive: nextOverlaps.length > 0,
      allSung: ovAllSung,
      anySinging: ovAnySinging,
      allWaapi: ovAllWaapi,
      nextStartMs: ovNextStartMs,
      nextEventMs: ovNextEventMs
    };
  }

  function updateWordsForCurrentLine(tMs, forceSync) {
    var cfg = peekConfig();
    var hasMain = Boolean(activeWords && activeWords.length);
    var hasBg = Boolean(activeLineEl && activeLineEl.__md3eBgWords && activeLineEl.__md3eBgWords.length > 0 && (!cfg || cfg.lyricBgVocals !== false));
    var ttmlOn = isTtmlStageActive();
    if (!hasMain && !hasBg && !ttmlOn) {
      return { allSung: false, anySinging: false, nextStartMs: Infinity, allWaapi: false, nextEventMs: Infinity };
    }
    var running = isPlaybackRunning();
    if (forceSync) {
      activeFirstUnsungIdx = 0;
      activeLineAllSung = false;
    } else if (tMs < lastWordUpdateTimeMs) {
      if (running && (lastWordUpdateTimeMs - tMs) < 450) {
        tMs = lastWordUpdateTimeMs;
      } else {
        activeFirstUnsungIdx = 0;
        activeLineAllSung = false;
      }
    }
    lastWordUpdateTimeMs = tMs;
    var isPerf = (!cfg || cfg.perfBoost !== false);

    if (activeLineAllSung && hasMain && !hasBg && tMs >= activeWords[activeWords.length - 1].endMs) {
      var fastOv = sweepOverlapDuetLines(tMs, running, isPerf, cfg, forceSync);
      if (!fastOv.anyActive || fastOv.allSung) {
        return { allSung: true, anySinging: false, nextStartMs: Infinity, allWaapi: false, nextEventMs: Infinity };
      }
      activeLineAllSung = false;
      return {
        allSung: false,
        anySinging: fastOv.anySinging,
        nextStartMs: fastOv.nextStartMs,
        allWaapi: fastOv.allWaapi,
        nextEventMs: fastOv.nextEventMs
      };
    }

    var res = hasMain
      ? sweepWordArray(activeWords, tMs, running, isPerf, cfg, {
          startIdx: activeFirstUnsungIdx,
          pulseAudio: Boolean(cfg && cfg.bgAudioReactive && cfg.motionIntensity !== 'reduced'),
          forceSync: Boolean(forceSync)
        })
      : { allSung: true, anySinging: false, nextStartMs: Infinity, nextFirstUnsungIdx: 0, allWaapi: true, nextEventMs: Infinity };
    activeFirstUnsungIdx = res.nextFirstUnsungIdx;
    activeLineAllSung = res.allSung;

    if (hasBg) {
      var bgRes = sweepWordArray(activeLineEl.__md3eBgWords, tMs, running, isPerf, cfg, {
        startIdx: 0,
        pulseAudio: false,
        forceSync: Boolean(forceSync)
      });
      if (!bgRes.allSung) {
        res.allSung = false;
        activeLineAllSung = false;
        if (bgRes.anySinging) res.anySinging = true;
        if (!bgRes.allWaapi) res.allWaapi = false;
        if (bgRes.nextStartMs < res.nextStartMs) res.nextStartMs = bgRes.nextStartMs;
        if (bgRes.nextEventMs < res.nextEventMs) res.nextEventMs = bgRes.nextEventMs;
      }
    }

    var ovRes = sweepOverlapDuetLines(tMs, running, isPerf, cfg, forceSync);
    if (ovRes.anyActive && !ovRes.allSung) {
      res.allSung = false;
      activeLineAllSung = false;
      if (ovRes.anySinging) res.anySinging = true;
      if (!ovRes.allWaapi) res.allWaapi = false;
      if (ovRes.nextStartMs < res.nextStartMs) res.nextStartMs = ovRes.nextStartMs;
      if (ovRes.nextEventMs < res.nextEventMs) res.nextEventMs = ovRes.nextEventMs;
    }

    return {
      allSung: res.allSung,
      anySinging: res.anySinging,
      nextStartMs: res.nextStartMs,
      allWaapi: res.allWaapi,
      nextEventMs: res.nextEventMs
    };
  }

  function getLineEntries(ul) {
    if (!ul) return [];
    if (!ul.__md3eEntriesDirty && ul.__md3eLineEntries && ul.children && ul.children.length === ul.__md3eCachedChildCount) {
      return ul.__md3eLineEntries;
    }
    var lines = ul.querySelectorAll('li.line, .lyric-line');
    var firstDt = lines.length ? (lines[0].getAttribute('data-time') || '') : '';
    var lastDt = lines.length ? (lines[lines.length - 1].getAttribute('data-time') || '') : '';
    var yrcCount = ul.querySelectorAll('li.line.md3e-has-yrc').length;
    var sig = lines.length + '|' + firstDt + '|' + lastDt + '|' + yrcCount;
    if (!ul.__md3eEntriesDirty && ul.__md3eLineEntriesSig === sig && ul.__md3eLineEntries) {
      return ul.__md3eLineEntries;
    }
    var entries = [];
    var prevMs = -Infinity;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var sec = parseFloat(line.getAttribute('data-time'));
      var ms = Number.isFinite(line.__md3eYrcStartMs) ? line.__md3eYrcStartMs : (Number.isFinite(sec) ? sec * 1000 : NaN);
      if (Number.isFinite(ms)) {
        if (ms < prevMs) ms = prevMs;
        prevMs = ms;
        entries.push({ el: line, startMs: ms, idx: i });
      }
    }
    ul.__md3eLineNodes = lines;
    ul.__md3eLineEntries = entries;
    ul.__md3eLineEntriesSig = sig;
    ul.__md3eCachedChildCount = ul.children ? ul.children.length : -1;
    ul.__md3eEntriesDirty = false;
    return entries;
  }

  function drainOwnLyricMutations() {
    if (lyricObserver && typeof lyricObserver.takeRecords === 'function') {
      try { lyricObserver.takeRecords(); } catch (e) {}
    }
  }

  function setLineActiveMark(el, on) {
    if (!el) return;
    if (el.classList) {
      el.classList.toggle('md3e-active', Boolean(on));
    }
    if (on) {
      if (typeof el.setAttribute === 'function') el.setAttribute('data-md3e-active', '1');
    } else if (typeof el.removeAttribute === 'function') {
      el.removeAttribute('data-md3e-active');
    }
  }

  function applyNearClassesForRange(lines, activeIdx, fromIdx, toIdx) {
    var start = Math.max(0, fromIdx);
    var end = Math.min(lines.length - 1, toIdx);
    for (var j = start; j <= end; j++) {
      var el = lines[j];
      var dist = activeIdx === -1 ? 99 : Math.abs(j - activeIdx);
      el.classList.toggle('md3e-near-1', dist === 1);
      el.classList.toggle('md3e-near-2', dist === 2);
      el.classList.toggle('md3e-near-3', dist === 3);
      el.classList.toggle('md3e-near-4', dist === 4);
      el.classList.toggle('md3e-near-5', dist === 5);
      el.classList.toggle('md3e-near-6', dist === 6);
      el.classList.toggle('md3e-past', activeIdx !== -1 && j < activeIdx);
      if (dist >= 1 && dist <= 6) {
        var nearStr = String(dist);
        if (typeof el.setAttribute === 'function' && (typeof el.getAttribute !== 'function' || el.getAttribute('data-md3e-near') !== nearStr)) {
          el.setAttribute('data-md3e-near', nearStr);
        }
      } else if (typeof el.removeAttribute === 'function') {
        if (typeof el.getAttribute !== 'function' || el.getAttribute('data-md3e-near') !== null) {
          el.removeAttribute('data-md3e-near');
        }
      }
    }
  }

  function updateLineFocusClasses(ul, preferredActiveEl) {
    if (!ul) return;
    var lines = (!ul.__md3eEntriesDirty && ul.__md3eLineNodes && ul.children && ul.children.length === ul.__md3eCachedChildCount)
      ? ul.__md3eLineNodes
      : ul.querySelectorAll('li.line, .lyric-line');
    var activeIdx = -1;
    var nextActiveEl = null;
    var isClockDriven = Boolean(
      (isLiveClockActive() || hasClockGraceAuthority()) &&
      ul.classList && ul.classList.contains('md3e-clock-driven')
    );

    if (preferredActiveEl) {
      for (var pIdx = 0; pIdx < lines.length; pIdx++) {
        if (lines[pIdx] === preferredActiveEl) {
          activeIdx = pIdx;
          nextActiveEl = preferredActiveEl;
          break;
        }
      }
    }
    // Prioritize clock-authoritative .md3e-active / data-md3e-active when clock-driven, then .current, then .selected
    if (!nextActiveEl && isClockDriven) {
      for (var c = 0; c < lines.length; c++) {
        if (lines[c].classList.contains('md3e-active') ||
            (typeof lines[c].getAttribute === 'function' && lines[c].getAttribute('data-md3e-active') === '1')) {
          activeIdx = c;
          nextActiveEl = lines[c];
          break;
        }
      }
    }
    if (!nextActiveEl) {
      for (var i = 0; i < lines.length; i++) {
        if (lines[i].classList.contains('current')) {
          activeIdx = i;
          nextActiveEl = lines[i];
          break;
        }
      }
    }
    if (!nextActiveEl) {
      for (var s = 0; s < lines.length; s++) {
        if (lines[s].classList.contains('selected')) {
          activeIdx = s;
          nextActiveEl = lines[s];
          break;
        }
      }
    }

    if (nextActiveEl) {
      withSuppressedLyricObserver(function () {
        for (var k = 0; k < lines.length; k++) {
          if (lines[k] !== nextActiveEl && lines[k].classList &&
              (lines[k].classList.contains('md3e-active') ||
               (typeof lines[k].getAttribute === 'function' && lines[k].getAttribute('data-md3e-active') === '1'))) {
            setLineActiveMark(lines[k], false);
          }
        }
        if ((nextActiveEl.classList && !nextActiveEl.classList.contains('md3e-active')) ||
            (typeof nextActiveEl.setAttribute === 'function' && nextActiveEl.getAttribute('data-md3e-active') !== '1')) {
          setLineActiveMark(nextActiveEl, true);
        }
        if (nextActiveEl.__md3eYrcWords && activeYrcSig && nextActiveEl.__md3eYrcSig === activeYrcSig &&
            nextActiveEl.__md3eYrcBlockedSig !== activeYrcSig) {
          if (typeof nextActiveEl.querySelector === 'function' && !nextActiveEl.querySelector('.md3e-yrc-line')) {
            nextActiveEl.__md3eYrcWords = null;
            nextActiveEl.__md3eYrcSig = '';
            nextActiveEl.__md3eYrcLineKey = '';
            setLineHasYrcMark(nextActiveEl, false);
          } else {
            setLineHasYrcMark(nextActiveEl, true);
          }
        }
      });
    }

    var prevIdx = typeof ul.__md3eLastActiveIdx === 'number' ? ul.__md3eLastActiveIdx : -99;
    var nearLost = Boolean(
      (activeIdx > 0 && lines[activeIdx - 1] && lines[activeIdx - 1].classList && !lines[activeIdx - 1].classList.contains('md3e-near-1')) ||
      (activeIdx >= 0 && activeIdx + 1 < lines.length && lines[activeIdx + 1] && lines[activeIdx + 1].classList && !lines[activeIdx + 1].classList.contains('md3e-near-1'))
    );
    if (prevIdx !== activeIdx || ul.__md3eLastLineCount !== lines.length || nearLost) {
      withSuppressedLyricObserver(function () {
        if (nearLost || ul.__md3eLastLineCount !== lines.length || prevIdx < 0 || activeIdx < 0 || Math.abs(prevIdx - activeIdx) > 12) {
          applyNearClassesForRange(lines, activeIdx, 0, lines.length - 1);
        } else {
          applyNearClassesForRange(lines, activeIdx, prevIdx - 6, prevIdx + 6);
          applyNearClassesForRange(lines, activeIdx, activeIdx - 6, activeIdx + 6);
        }
      });
      ul.__md3eLastActiveIdx = activeIdx;
      ul.__md3eLastLineCount = lines.length;
    }

    if (nextActiveEl !== activeLineEl) {
      var prevLineEl = activeLineEl;
      if (nextActiveEl && nextActiveEl.__md3eResetTimer) {
        clearTimeout(nextActiveEl.__md3eResetTimer);
        nextActiveEl.__md3eResetTimer = null;
      }
      var isTtmlMultiLayerStage = Boolean(
        ul && ul.classList && ul.classList.contains('md3e-ttml-stage') &&
        activeTtmlData && (activeTtmlData.hasDuet || activeTtmlData.hasOverlap || activeTtmlData.hasBgVocals)
      );
      var nextStartMs = (nextActiveEl && typeof nextActiveEl.getAttribute === 'function')
        ? (parseFloat(nextActiveEl.getAttribute('data-time')) * 1000)
        : NaN;
      var overlapCutoffMs = isFinite(nextStartMs) ? (nextStartMs + 120) : (getWordTimeMs() + 120);
      var keepPrevAsOverlap = Boolean(
        isTtmlMultiLayerStage &&
        prevLineEl && Number(prevLineEl.__md3eLineEndMs) > overlapCutoffMs &&
        (prevLineEl.__md3eYrcWords || prevLineEl.__md3eBgWords)
      );
      if (keepPrevAsOverlap) {
        if (prevLineEl.classList) prevLineEl.classList.add('md3e-duet-overlap');
        if (typeof prevLineEl.setAttribute === 'function') prevLineEl.setAttribute('data-md3e-overlap', '1');
        if (activeOverlapLineEls.indexOf(prevLineEl) === -1) activeOverlapLineEls.push(prevLineEl);
      } else if (prevLineEl && (prevLineEl.__md3eYrcWords || prevLineEl.__md3eBgWords)) {
        var leavingWords = prevLineEl.__md3eYrcWords;
        if (leavingWords) {
          for (var lw = 0; lw < leavingWords.length; lw++) {
            var lWord = leavingWords[lw];
            if (lWord.waapiActive || lWord.clipAnim || lWord.fillAnim) {
              stopWaapiAnim(lWord);
            }
            if (lWord.state !== 0 || lWord.lastP !== -1 || lWord.lastLong || lWord.lastMpStr) {
              lWord.state = 0;
              lWord.lastP = -1;
              lWord.lastMpStr = '';
              lWord.lastLong = false;
              lWord.el.classList.remove('is-singing', 'is-sung', 'is-long-hold', 'md3e-waapi-sweep');
              lWord.el.style.removeProperty('--md3e-mp');
              lWord.el.style.transform = '';
            }
          }
        }
        if (prevLineEl.__md3eBgWords) {
          resetWordStates(prevLineEl.__md3eBgWords);
        }
        (function (leavingEl) {
          if (leavingEl.__md3eResetTimer) {
            clearTimeout(leavingEl.__md3eResetTimer);
            leavingEl.__md3eResetTimer = null;
          }
          var resetTimer = setTimeout(function () {
            if (leavingEl) leavingEl.__md3eResetTimer = null;
            if (leavingEl && leavingEl !== activeLineEl && activeOverlapLineEls.indexOf(leavingEl) === -1) {
              if (leavingEl.__md3eYrcWords) resetWordStates(leavingEl.__md3eYrcWords);
              if (leavingEl.__md3eBgWords) resetWordStates(leavingEl.__md3eBgWords);
            }
          }, 700);
          leavingEl.__md3eResetTimer = resetTimer;
          if (resetTimer && typeof resetTimer.unref === 'function') resetTimer.unref();
        })(prevLineEl);
      }
      activeLineEl = nextActiveEl;
      activeLineActivatedPerf = nowMs();
      activeLineAllSung = false;
      activeFirstUnsungIdx = 0;
      lastWordUpdateTimeMs = -Infinity;
      forceWordTick = true;
      if (activeLineEl && parsedYrcCache.length > 0 && activeYrcSig && activeLineEl.__md3eYrcBlockedSig !== activeYrcSig) {
        var needsFocusHydrate = !activeLineEl.__md3eYrcWords || activeLineEl.__md3eYrcSig !== activeYrcSig ||
          (activeLineEl.__md3eYrcLineKey && activeLineEl.__md3eYrcLineKey !== getLineContentKey(activeLineEl, activeYrcSig));
        if (needsFocusHydrate) {
          var focusHydrateRes = withSuppressedLyricObserver(function () {
            return hydrateSingleLine(activeLineEl, activeYrcSig, activeYrcOffsetMs, buildLiveUsedMap(ul, activeYrcSig), 0, activeYrcLrcOffsetMs);
          });
          if (focusHydrateRes && focusHydrateRes.hydrated) {
            lastFocusHydratedActive = true;
          }
        }
      }
      bindActiveWords(activeLineEl && activeLineEl.__md3eYrcWords);

      if (activeLineEl) {
        var tNow = nowMs();
        if (!hasNativeProgress || (isPlaybackRunning() && (tNow - lastNativeProgressPerf) > 3000)) {
          var fallbackMs = (activeWords && activeWords.length > 0 && Number.isFinite(activeWords[0].startMs))
            ? activeWords[0].startMs
            : (Number.isFinite(activeLineEl.__md3eYrcStartMs)
              ? activeLineEl.__md3eYrcStartMs
              : parseFloat(activeLineEl.getAttribute('data-time')) * 1000);
          if (Number.isFinite(fallbackMs)) {
            var userOffMs = isTtmlStageActive() ? ttmlUserOffsetMs : activeUserOffsetMs;
            clockBaseMs = Math.max(0, fallbackMs - freeStartTimeMs - userOffMs);
            clockBasePerf = tNow;
          }
        }
        if (activeWords && activeWords.length > 0) {
          updateWordsForCurrentLine(getWordTimeMs());
        }
      }
    } else if (activeLineEl && activeLineEl.__md3eYrcWords && activeWords !== activeLineEl.__md3eYrcWords) {
      bindActiveWords(activeLineEl.__md3eYrcWords);
      updateWordsForCurrentLine(getWordTimeMs());
    }
  }

  function syncActiveLineFromClock(ul, opts) {
    if (!ul) return false;
    var hasExplicitTime = opts && Number.isFinite(opts.timeMs);
    if (!hasExplicitTime && !isLiveClockActive()) {
      if (!hasClockGraceAuthority() && ul.classList && ul.classList.contains('md3e-clock-driven')) {
        ul.classList.remove('md3e-clock-driven');
      }
      return false;
    }

    var entries = getLineEntries(ul);
    if (!entries.length) return false;

    var tMs = hasExplicitTime ? opts.timeMs : getLineTimeMs();
    var targetIdx = -1;
    var curIdx = typeof ul.__md3eClockIdx === 'number' ? ul.__md3eClockIdx : -1;

    if (curIdx >= 0 && curIdx < entries.length && entries[curIdx].startMs <= tMs &&
        (curIdx + 1 >= entries.length || entries[curIdx + 1].startMs > tMs)) {
      targetIdx = curIdx;
    } else {
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].startMs <= tMs) targetIdx = i;
        else break;
      }
    }

    if (targetIdx < 0) {
      if (opts && opts.isSeek) {
        isApplyingClockClass = true;
        try {
          for (var z = 0; z < entries.length; z++) {
            var zEl = entries[z].el;
            if (zEl && zEl.classList) {
              zEl.classList.remove('current', 'selected', 'md3e-past', 'md3e-duet-overlap');
              for (var zn = 1; zn <= 6; zn++) zEl.classList.remove('md3e-near-' + zn);
            }
            setLineActiveMark(zEl, false);
            if (zEl && typeof zEl.removeAttribute === 'function') {
              zEl.removeAttribute('data-md3e-near');
              zEl.removeAttribute('data-md3e-overlap');
            }
          }
          clearOverlapDuetLines();
          activeLineEl = null;
          activeWords = null;
          ul.__md3eClockIdx = -1;
          ul.__md3eLastScrolledLineEl = null;
          ul.__md3eLastActiveIdx = -1;
        } finally {
          drainOwnLyricMutations();
          isApplyingClockClass = false;
        }
        if (!userScrollActive && (ul.clientHeight > 40)) {
          if (typeof ul.__md3eGlideTo === 'function') ul.__md3eGlideTo(0, 420);
          else setUlScrollTop(ul, 0);
        }
      }
      if (!hasClockGraceAuthority() && ul.classList && ul.classList.contains('md3e-clock-driven')) {
        ul.classList.remove('md3e-clock-driven');
      }
      return false;
    }
    var effectiveCurIdx = (curIdx >= 0 && curIdx < entries.length) ? curIdx : -1;
    if (effectiveCurIdx === -1 && activeLineEl && activeLineEl.isConnected !== false) {
      for (var ei = 0; ei < entries.length; ei++) {
        if (entries[ei].el === activeLineEl) {
          effectiveCurIdx = ei;
          break;
        }
      }
    }
    curIdx = effectiveCurIdx;
    // Monotonic forward hysteresis: prevent clock extrapolation/packet jitter vs next progress packet from snapping back 1-2 lines
    if ((!opts || !opts.isSeek) && isPlaybackRunning() && curIdx > 0 && curIdx < entries.length &&
        targetIdx < curIdx && (curIdx - targetIdx) <= 2 &&
        ((entries[curIdx].startMs - tMs) < 900 || (activeLineActivatedPerf > 0 && (nowMs() - activeLineActivatedPerf) < 750))) {
      targetIdx = curIdx;
    }

    var targetEl = entries[targetIdx].el;
    ul.__md3eClockIdx = targetIdx;
    if (ul.classList && !ul.classList.contains('md3e-clock-driven')) {
      ul.classList.add('md3e-clock-driven');
    }

    var shouldCheckStray = Boolean((opts && opts.checkStray) || ul.__md3eCheckStrayCurrent);
    var hasStrayCurrent = false;
    if (shouldCheckStray) {
      ul.__md3eCheckStrayCurrent = false;
      for (var c = 0; c < entries.length; c++) {
        if (entries[c].el !== targetEl && entries[c].el.classList &&
            (entries[c].el.classList.contains('current') || entries[c].el.classList.contains('md3e-active') ||
             (typeof entries[c].el.getAttribute === 'function' && entries[c].el.getAttribute('data-md3e-active') === '1'))) {
          hasStrayCurrent = true;
          break;
        }
      }
    }
    var supportsActiveAttr = typeof targetEl.setAttribute === 'function' && typeof targetEl.removeAttribute === 'function' && typeof targetEl.getAttribute === 'function';
    var hasActiveAttr = !supportsActiveAttr || targetEl.getAttribute('data-md3e-active') === '1';
    var needYrcMarkRepair = Boolean(
      targetEl.__md3eYrcWords && activeYrcSig &&
      targetEl.__md3eYrcSig === activeYrcSig &&
      targetEl.__md3eYrcBlockedSig !== activeYrcSig &&
      (!targetEl.classList.contains('md3e-has-yrc') || (supportsActiveAttr && targetEl.getAttribute('data-md3e-has-yrc') !== '1'))
    );
    var needWordRebind = Boolean(targetEl.__md3eYrcWords && activeWords !== targetEl.__md3eYrcWords);
    var isNewActiveLine = Boolean(targetEl !== activeLineEl);
    var needLineChange = Boolean(
      isNewActiveLine ||
      !targetEl.classList.contains('current') ||
      !targetEl.classList.contains('md3e-active') ||
      !hasActiveAttr ||
      needYrcMarkRepair ||
      hasStrayCurrent ||
      needWordRebind
    );
    var needScroll = Boolean(
      !userScrollActive &&
      (isNewActiveLine || (opts && opts.isSeek) || ul.__md3eLastScrolledLineEl !== targetEl) &&
      (ul.clientHeight > 40)
    );

    if (needLineChange || needScroll) {
      // Pre-compute scroll target BEFORE mutating .current / .md3e-active / .md3e-near-* classes (avoids forced sync layout flush)
      var scrollOverlaps = null;
      var isTtmlMultiLayer = Boolean(
        ul.classList && ul.classList.contains('md3e-ttml-stage') &&
        activeTtmlData && (activeTtmlData.hasDuet || activeTtmlData.hasOverlap || activeTtmlData.hasBgVocals)
      );
      if (needScroll && isTtmlMultiLayer) {
        var tWord = getWordTimeMs();
        var targetStartMs = (entries[targetIdx] && isFinite(entries[targetIdx].startMs)) ? entries[targetIdx].startMs : tWord;
        var sFrom = Math.max(0, targetIdx - 8);
        for (var so = sFrom; so < targetIdx; so++) {
          var adjOv = entries[so];
          if (!adjOv || !adjOv.el) continue;
          var adjOvEnd = Number(adjOv.el.__md3eLineEndMs) || 0;
          if (adjOv.el.__md3eBgWords && adjOv.el.__md3eBgWords.length > 0) {
            var ovBgEnd = adjOv.el.__md3eBgWords[adjOv.el.__md3eBgWords.length - 1].endMs;
            if (ovBgEnd > adjOvEnd) adjOvEnd = ovBgEnd;
          }
          if (adjOv.el.__md3eYrcWords && adjOv.el.__md3eYrcWords.length > 0) {
            var ovMainEnd = adjOv.el.__md3eYrcWords[adjOv.el.__md3eYrcWords.length - 1].endMs;
            if (ovMainEnd > adjOvEnd) adjOvEnd = ovMainEnd;
          }
          if (adjOv.startMs <= tWord + 40 && adjOvEnd > Math.max(tWord - 60, targetStartMs + 120) && (adjOv.el.__md3eYrcWords || adjOv.el.__md3eBgWords)) {
            if (!scrollOverlaps) scrollOverlaps = [];
            scrollOverlaps.push(adjOv.el);
          }
        }
      }
      var scrollTargetTop = needScroll ? getLineCenterScrollTop(ul, targetEl, scrollOverlaps) : null;
      if (needLineChange) {
        var prevActiveEl = activeLineEl;
        isApplyingClockClass = true;
        try {
          if (hasStrayCurrent || isNewActiveLine) {
            for (var j = 0; j < entries.length; j++) {
              if (entries[j].el !== targetEl && entries[j].el.classList) {
                entries[j].el.classList.remove('current');
                setLineActiveMark(entries[j].el, false);
                if (!userScrollActive) entries[j].el.classList.remove('selected');
              }
            }
          } else if (prevActiveEl && prevActiveEl !== targetEl && prevActiveEl.classList) {
            prevActiveEl.classList.remove('current');
            setLineActiveMark(prevActiveEl, false);
            if (!userScrollActive) prevActiveEl.classList.remove('selected');
          }
          targetEl.classList.add('current');
          setLineActiveMark(targetEl, true);
          lastFocusHydratedActive = false;
          updateLineFocusClasses(ul, targetEl);
          if (isNewActiveLine || needWordRebind) {
            forceWordTick = true;
          }
        } finally {
          drainOwnLyricMutations();
          isApplyingClockClass = false;
        }
      }

      if (needScroll && lastFocusHydratedActive) {
        lastFocusHydratedActive = false;
        scrollTargetTop = getLineCenterScrollTop(ul, targetEl, scrollOverlaps);
        if (ul.scrollHeight > 0) ul.__md3eLastScrollHeight = ul.scrollHeight;
      }

      if (scrollTargetTop !== null) {
        var isTrackSwitchFirstSnap = Boolean(ul.__md3eLastScrolledLineEl === null && lastTrackChangePerf > 0 && (nowMs() - lastTrackChangePerf) < 800);
        ul.__md3eLastScrolledLineEl = targetEl;
        if ((opts && opts.instant) || (nowMs() - vinylOpenedAt) < 400 || isTrackSwitchFirstSnap) {
          if (typeof ul.__md3eCancelScroll === 'function') ul.__md3eCancelScroll();
          setUlScrollTop(ul, scrollTargetTop);
        } else if (typeof ul.__md3eGlideTo === 'function') {
          ul.__md3eGlideTo(scrollTargetTop, 620);
        } else {
          setUlScrollTop(ul, scrollTargetTop);
        }
      }
      return true;
    }
    if (!userScrollActive && (ul.clientHeight > 40) && opts && opts.instant) {
      recenterActiveLineInstant(ul, 4, true);
    }
    return false;
  }

  function isVinylOpeningState() {
    if (MD3E.MotionEngine && typeof MD3E.MotionEngine.getReduxStore === 'function') {
      try {
        var store = MD3E.MotionEngine.getReduxStore(document.body);
        var vp = store && typeof store.getState === 'function' ? store.getState()['page:vinylPage'] : null;
        if (vp && vp.pageState === 'opening') return true;
      } catch (e) {}
    }
    return false;
  }

  function setBackBtnVisible(show) {
    if (!backBtnEl || !backBtnEl.classList) return;
    var next = Boolean(show);
    if (backBtnEl.__md3eVisible === next) return;
    backBtnEl.__md3eVisible = next;
    backBtnEl.classList.toggle('is-visible', next);
  }

  function ensureBackToPlayingBtn(ul) {
    var host = ul && ul.parentElement;
    if (!host || typeof host.querySelector !== 'function') return null;
    if (backBtnEl && backBtnEl.parentElement === host && backBtnEl.isConnected !== false) {
      return backBtnEl;
    }
    var btn = host.querySelector('.md3e-lyric-back-btn');
    if (!btn && typeof document.createElement === 'function') {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'md3e-lyric-back-btn';
      btn.setAttribute('aria-label', MD3E.I18n ? MD3E.I18n.t('lyric.backAria') : '回到正在播放的歌詞');
      btn.textContent = MD3E.I18n ? MD3E.I18n.t('lyric.backBtn') : '↺ 回到正在播放';
      btn.addEventListener('click', function (ev) {
        if (ev) {
          ev.stopPropagation();
          ev.preventDefault();
        }
        scrollBackToPlaying(findLyricUl() || ul);
      });
      host.appendChild(btn);
    }
    backBtnEl = btn;
    return btn;
  }

  function findTargetActiveLine(ul) {
    if (!ul) return null;
    var lines = ul.querySelectorAll('li.line, .lyric-line');
    if (!lines.length) return null;

    var curEl = null;
    var curIdx = -1;
    for (var i = 0; i < lines.length; i++) {
      if (lines[i].classList.contains('current') || lines[i].classList.contains('selected')) {
        curEl = lines[i];
        curIdx = i;
        break;
      }
    }

    if (hasNativeProgress) {
      var curMs = getEffectiveTimeMs();
      var timeIdx = -1;
      for (var j = 0; j < lines.length; j++) {
        var sec = parseFloat(lines[j].getAttribute('data-time'));
        if (Number.isFinite(sec) && sec * 1000 <= curMs) {
          timeIdx = j;
        }
      }
      if (timeIdx !== -1 && (curIdx === -1 || Math.abs(timeIdx - curIdx) > 1)) {
        return lines[timeIdx];
      }
    }
    return curEl || lines[0];
  }

  function refreshLocale() {
    if (!backBtnEl) return;
    backBtnEl.setAttribute('aria-label', MD3E.I18n ? MD3E.I18n.t('lyric.backAria') : '回到正在播放的歌詞');
    backBtnEl.textContent = MD3E.I18n ? MD3E.I18n.t('lyric.backBtn') : '↺ 回到正在播放';
  }

  function getElementUlBounds(ul, el) {
    if (!ul || !el) return { top: 0, bottom: 0, height: 0, ulHeight: 0 };
    var ulH = ul.clientHeight || 0;
    var elH = el.offsetHeight || 0;
    if (ulH > 40 && elH > 0) {
      var ulAncestors = null;
      if (ul.offsetParent) {
        ulAncestors = [];
        var up = ul.offsetParent;
        var upOff = typeof ul.offsetTop === 'number' ? ul.offsetTop : 0;
        var uh = 0;
        while (up && uh < 6) {
          ulAncestors.push({ el: up, top: upOff });
          upOff += (typeof up.offsetTop === 'number' ? up.offsetTop : 0);
          up = up.offsetParent;
          uh++;
        }
      }
      var topLayout = 0;
      var node = el;
      var reachedUl = false;
      var hops = 0;
      while (node && node !== ul && hops < 12) {
        topLayout += (node.offsetTop || 0);
        if (node.offsetParent === ul) {
          reachedUl = true;
          break;
        }
        if (ulAncestors && node.offsetParent) {
          for (var ai = 0; ai < ulAncestors.length; ai++) {
            if (node.offsetParent === ulAncestors[ai].el) {
              topLayout -= ulAncestors[ai].top;
              reachedUl = true;
              break;
            }
          }
          if (reachedUl) break;
        }
        node = node.offsetParent;
        hops++;
      }
      if (reachedUl) {
        return {
          top: topLayout,
          bottom: topLayout + elH,
          height: elH,
          ulHeight: ulH
        };
      }
    }
    if (typeof ul.getBoundingClientRect === 'function' && typeof el.getBoundingClientRect === 'function') {
      var ulRect = ul.getBoundingClientRect();
      var elRect = el.getBoundingClientRect();
      if (ulRect && elRect && ulRect.height > 40 && elRect.height > 0) {
        var topPos = (ul.scrollTop || 0) + (elRect.top - ulRect.top);
        return {
          top: topPos,
          bottom: (ul.scrollTop || 0) + (elRect.bottom - ulRect.top),
          height: elRect.height,
          ulHeight: ulRect.height
        };
      }
    }
    var relTop = (el.offsetParent && el.offsetParent === ul.offsetParent && typeof ul.offsetTop === 'number')
      ? (el.offsetTop - ul.offsetTop)
      : (el.offsetTop || 0);
    var h = el.offsetHeight || 0;
    return {
      top: relTop,
      bottom: relTop + h,
      height: h,
      ulHeight: ul.clientHeight || 0
    };
  }

  function getLineCenterScrollTop(ul, line, overlapEls) {
    if (!ul || !line) return 0;
    var lineB = getElementUlBounds(ul, line);
    var baseTop = Math.max(0, Math.round(lineB.top + lineB.height / 2 - lineB.ulHeight * ACTIVE_LINE_ANCHOR_RATIO));
    if (overlapEls && overlapEls.length > 0 && lineB.ulHeight > 40) {
      var minOvTop = Infinity;
      for (var i = 0; i < overlapEls.length; i++) {
        var ov = overlapEls[i];
        if (!ov || ov === line || ov.isConnected === false) continue;
        var ovB = getElementUlBounds(ul, ov);
        if (ovB.top < lineB.top && ovB.top < minOvTop) {
          minOvTop = ovB.top;
        }
      }
      if (minOvTop < lineB.top) {
        var topSafeMargin = Math.max(28, Math.round(lineB.ulHeight * 0.14));
        var maxScrollForOv = Math.max(0, Math.round(minOvTop - topSafeMargin));
        var minScrollForTarget = Math.max(0, Math.round(lineB.bottom - lineB.ulHeight * 0.82));
        if (baseTop > maxScrollForOv) {
          ul.__md3eOverlapClamped = true;
          return Math.max(minScrollForTarget, maxScrollForOv);
        }
      }
    }
    ul.__md3eOverlapClamped = false;
    return baseTop;
  }

  function recenterActiveLineInstant(ul, thresholdPx, allowInterruptGlide) {
    if (!ul || userScrollActive || !(ul.clientHeight > 40)) return false;
    if (!allowInterruptGlide && ul.__md3eIsGliding) return false;
    var line = (activeLineEl && activeLineEl.parentElement === ul && activeLineEl.isConnected !== false)
      ? activeLineEl
      : findTargetActiveLine(ul);
    if (!line) return false;
    var targetTop = getLineCenterScrollTop(ul, line, activeOverlapLineEls);
    var minDelta = typeof thresholdPx === 'number' ? thresholdPx : 4;
    if (Math.abs((ul.scrollTop || 0) - targetTop) > minDelta) {
      if (typeof ul.__md3eCancelScroll === 'function') ul.__md3eCancelScroll();
      setUlScrollTop(ul, targetTop);
      ul.__md3eLastScrolledLineEl = line;
      return true;
    }
    return false;
  }

  function updateBackToPlayingBtn(ul) {
    if (!ul) return;
    ensureBackToPlayingBtn(ul);
    if (!backBtnEl) return;
    if (!(ul.clientHeight > 40) || !isVinylPlayerOpen()) {
      setBackBtnVisible(false);
      return;
    }
    var targetLine = activeLineEl && activeLineEl.parentElement === ul ? activeLineEl : findTargetActiveLine(ul);
    if (!targetLine) {
      setBackBtnVisible(false);
      return;
    }
    var targetTop = getLineCenterScrollTop(ul, targetLine);
    var dist = Math.abs(ul.scrollTop - targetTop);
    if (userScrollActive && dist > 90) {
      setBackBtnVisible(true);
    } else if (dist <= 45 && (nowMs() - userScrollStartedAt) > 250) {
      userScrollActive = false;
      setBackBtnVisible(false);
    } else if (dist <= 45) {
      setBackBtnVisible(false);
    }
  }

  function snapToActiveLine(ul) {
    if (!ul || !(ul.clientHeight > 40)) return;
    if (typeof ul.__md3eCancelScroll === 'function') {
      ul.__md3eCancelScroll();
    }
    var line = findTargetActiveLine(ul);
    if (!line) return;
    setUlScrollTop(ul, getLineCenterScrollTop(ul, line));
  }

  function scrollBackToPlaying(ul) {
    var targetUl = ul || findLyricUl();
    if (!targetUl) return;
    userScrollActive = false;
    setBackBtnVisible(false);

    if (!targetUl.classList || !targetUl.classList.contains('md3e-ttml-stage')) {
      var mountedTtml = syncExternalLyricSources(targetUl);
      if (mountedTtml) targetUl = mountedTtml;
    }

    var selected = targetUl.querySelectorAll('.line.selected, .lyric-line.selected');
    for (var i = 0; i < selected.length; i++) {
      selected[i].classList.remove('selected');
    }
    if (targetUl.parentElement && typeof targetUl.parentElement.querySelector === 'function') {
      var timeline = targetUl.parentElement.querySelector('[class*="ScrollableLyricDisplayContainer_"]');
      if (timeline && timeline.style) timeline.style.display = 'none';
    }

    syncActiveLineFromClock(targetUl, { instant: false });
    var line = (activeLineEl && activeLineEl.parentElement === targetUl) ? activeLineEl : findTargetActiveLine(targetUl);
    if (!line) return;
    var targetTop = getLineCenterScrollTop(targetUl, line);
    if (typeof targetUl.__md3eGlideTo === 'function' && (targetUl.clientHeight > 40)) {
      targetUl.__md3eGlideTo(targetTop, 420, true);
    } else {
      setUlScrollTop(targetUl, targetTop);
    }
  }

  function patchSmoothScroll(ul) {
    if (!ul || !isVinylGlassEnabled() || ul.__md3eScrollPatched) return;
    ul.__md3eScrollPatched = true;
    ensureBackToPlayingBtn(ul);

    if (nativeScrollTopDesc && nativeScrollTopDesc.get && nativeScrollTopDesc.set &&
        typeof Element !== 'undefined' && ul instanceof Element && !ul.__md3eScrollTopGuarded) {
      try {
        ul.__md3eNativeScrollTopGet = nativeScrollTopDesc.get;
        ul.__md3eNativeScrollTopSet = nativeScrollTopDesc.set;
        ul.__md3eScrollTopGuarded = true;
        Object.defineProperty(ul, 'scrollTop', {
          configurable: true,
          get: function () {
            return nativeScrollTopDesc.get.call(this);
          },
          set: function (v) {
            if (!userScrollActive && isVinylPlayerOpen() && (isLiveClockActive() || (nowMs() - vinylOpenedAt) < 1200)) {
              return;
            }
            nativeScrollTopDesc.set.call(this, v);
          }
        });
      } catch (e) {}
    }

    ul.__md3eHasOwnScrollTo = Object.prototype.hasOwnProperty.call(ul, 'scrollTo');
    ul.__md3eOrigScrollTo = ul.scrollTo;
    var nativeScrollTo = typeof ul.scrollTo === 'function' ? ul.scrollTo.bind(ul) : null;
    var scrollRaf = null;
    var scrollCurrentTop = ul.scrollTop || 0;
    var scrollTargetTop = ul.scrollTop || 0;
    var scrollVelocity = 0;
    var scrollOmega = 9.2;
    var lastScrollPerf = 0;
    var lastWrittenScrollTop = -1;
    ul.__md3eIsGliding = false;

    function cancelScrollGlide() {
      if (scrollRaf !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(scrollRaf);
        scrollRaf = null;
      }
      ul.__md3eIsGliding = false;
      scrollVelocity = 0;
      lastWrittenScrollTop = -1;
    }

    function stepSpringScroll() {
      scrollRaf = null;
      var tNow = nowMs();
      var dt = Math.min(0.032, Math.max(0.001, (tNow - lastScrollPerf) / 1000));
      lastScrollPerf = tNow;

      var diff = scrollCurrentTop - scrollTargetTop;
      var exp = Math.exp(-scrollOmega * dt);
      var vDiff = scrollVelocity + scrollOmega * diff;
      var nextDiff = (diff + vDiff * dt) * exp;
      scrollVelocity = (scrollVelocity - scrollOmega * vDiff * dt) * exp;
      scrollCurrentTop = scrollTargetTop + nextDiff;
      var nextRounded = Math.round(scrollCurrentTop);
      if (nextRounded !== lastWrittenScrollTop) {
        setUlScrollTop(ul, nextRounded);
        lastWrittenScrollTop = nextRounded;
      }

      if (Math.abs(nextDiff) < 0.6 && Math.abs(scrollVelocity) < 8) {
        if (lastWrittenScrollTop !== Math.round(scrollTargetTop)) {
          setUlScrollTop(ul, scrollTargetTop);
        }
        lastWrittenScrollTop = -1;
        scrollVelocity = 0;
        ul.__md3eIsGliding = false;
      } else if (typeof requestAnimationFrame === 'function') {
        ul.__md3eIsGliding = true;
        scrollRaf = requestAnimationFrame(stepSpringScroll);
      } else {
        ul.__md3eIsGliding = false;
      }
    }

    function glideTo(toTop, durationMs, forceSmooth) {
      var cfg = peekConfig();
      var fromTop = ul.scrollTop;
      var delta = toTop - fromTop;
      var absDelta = Math.abs(delta);
      var isOpeningWindow = (nowMs() - vinylOpenedAt) < 550 || isVinylOpeningState();
      var isLargeJump = !ul.__md3eIsGliding && Math.abs(delta) > Math.max(1100, (ul.clientHeight || 500) * 2.2);
      if ((!forceSmooth && (isOpeningWindow || isLargeJump)) || (cfg && cfg.motionIntensity === 'reduced') || typeof requestAnimationFrame !== 'function') {
        cancelScrollGlide();
        setUlScrollTop(ul, toTop);
        scrollCurrentTop = toTop;
        scrollTargetTop = toTop;
        return;
      }
      if (absDelta < 4 && scrollRaf === null) {
        cancelScrollGlide();
        setUlScrollTop(ul, toTop);
        scrollCurrentTop = toTop;
        scrollTargetTop = toTop;
        return;
      }

      var baseOmega = forceSmooth ? 11.2 : ((durationMs && durationMs < 400) ? 10.6 : 9.6);
      var distBoost = absDelta > 160 ? Math.min(2.6, (absDelta - 160) * 0.008) : 0;
      scrollOmega = Math.min(13.2, baseOmega + distBoost);
      scrollTargetTop = toTop;
      ul.__md3eLastGlideAt = nowMs();
      if (scrollRaf === null) {
        scrollCurrentTop = fromTop;
        scrollVelocity = 0;
        lastScrollPerf = nowMs();
        ul.__md3eIsGliding = true;
        scrollRaf = requestAnimationFrame(stepSpringScroll);
      }
    }

    var lyricScrollBlurTimer = null;
    function markLyricScrolling() {
      if (ul.classList && !ul.classList.contains('md3e-lyric-scrolling')) {
        ul.classList.add('md3e-lyric-scrolling');
      }
      if (lyricScrollBlurTimer !== null) {
        clearTimeout(lyricScrollBlurTimer);
      }
      lyricScrollBlurTimer = setTimeout(function () {
        lyricScrollBlurTimer = null;
        if (ul.classList) ul.classList.remove('md3e-lyric-scrolling');
      }, 180);
      if (lyricScrollBlurTimer && typeof lyricScrollBlurTimer.unref === 'function') {
        lyricScrollBlurTimer.unref();
      }
    }

    function onUserScrollGesture(ev) {
      if (ev && ev.target && ev.target.closest &&
          ev.target.closest('[class*="LyricOperatorContainer_"], .md3e-lyric-back-btn')) {
        return;
      }
      cancelScrollGlide();
      userScrollActive = true;
      userScrollStartedAt = nowMs();
      ul.__md3eLastScrolledLineEl = null;
      markLyricScrolling();
      updateBackToPlayingBtn(ul);
    }

    function clearScrollBlurTimer() {
      if (lyricScrollBlurTimer !== null) {
        clearTimeout(lyricScrollBlurTimer);
        lyricScrollBlurTimer = null;
      }
    }

    function onPointerDown(ev) {
      if (!ev || typeof ev.offsetX !== 'number' || !(ul.clientWidth > 0) || ev.offsetX < ul.clientWidth) {
        return;
      }
      onUserScrollGesture(ev);
    }

    function onScroll() {
      if (userScrollActive) {
        markLyricScrolling();
      }
      if (!userScrollActive && (!backBtnEl || !backBtnEl.__md3eVisible)) return;
      var tNow = nowMs();
      if (backBtnEl && backBtnEl.__md3eVisible && (tNow - lastScrollBtnCheckPerf) < 50) return;
      lastScrollBtnCheckPerf = tNow;
      updateBackToPlayingBtn(ul);
    }

    ul.__md3eCancelScroll = cancelScrollGlide;
    ul.__md3eClearScrollBlurTimer = clearScrollBlurTimer;
    ul.__md3eGlideTo = glideTo;
    ul.__md3eScrollHandlers = {
      wheel: onUserScrollGesture,
      pointerdown: onPointerDown,
      touchstart: onUserScrollGesture,
      scroll: onScroll
    };
    ul.addEventListener('wheel', onUserScrollGesture, { passive: true });
    ul.addEventListener('pointerdown', onPointerDown, { passive: true });
    ul.addEventListener('touchstart', onUserScrollGesture, { passive: true });
    ul.addEventListener('scroll', onScroll, { passive: true });

    ul.scrollTo = function (arg1, arg2) {
      var targetTop = null;
      if (arg1 && typeof arg1 === 'object' && typeof arg1.top === 'number') {
        targetTop = arg1.top;
      } else if (typeof arg1 === 'number' && typeof arg2 === 'number') {
        targetTop = arg2;
      }
      if (targetTop !== null) {
        if (userScrollActive) return;
        if (isLiveClockActive() ||
            (typeof arg1 === 'number' && (nowMs() - vinylOpenedAt) < 1200) ||
            (ul.classList && ul.classList.contains('md3e-clock-driven') && activeLineEl && activeLineEl.isConnected !== false)) {
          if ((nowMs() - vinylOpenedAt) < 1100) {
            recenterActiveLineInstant(ul, 4);
          } else if (ul.__md3eLastScrolledLineEl !== activeLineEl && activeLineEl && !ul.__md3eIsGliding) {
            var desiredTop = getLineCenterScrollTop(ul, activeLineEl);
            if (Math.abs((ul.scrollTop || 0) - desiredTop) > 14) {
              ul.__md3eLastScrolledLineEl = activeLineEl;
              recenterActiveLineInstant(ul, 24);
            }
          }
          return;
        }
        if (arg1 && typeof arg1 === 'object' && arg1.behavior === 'smooth') {
          glideTo(targetTop, 620);
          return;
        }
      }

      cancelScrollGlide();
      if (nativeScrollTo) {
        if (arguments.length >= 2) {
          nativeScrollTo(arg1, arg2);
        } else {
          nativeScrollTo(arg1);
        }
      } else if (targetTop !== null) {
        setUlScrollTop(ul, targetTop);
      }
    };
  }

  function stopWordLoop() {
    if (wordRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(wordRafId);
    }
    wordRafId = null;
    if (wordTimerId !== null) {
      clearTimeout(wordTimerId);
      wordTimerId = null;
    }
    pauseActiveWaapiSweeps();
  }

  function tickWordProgress() {
    wordRafId = null;
    wordTimerId = null;
    if (typeof document !== 'undefined' && document.hidden === true) return;
    var cfg = peekConfig();
    var tNow = nowMs();
    lastWordLoopTickPerf = tNow;
    if (!hasNativeProgress || (tNow - lastNativeProgressPerf) >= 100) {
      pollLiveProgressGetter(tNow);
    }
    var ul = getLiveLyricUl();
    if (!ul || !isVinylPlayerOpen() || (cfg && !cfg.vinylGlass) || !isPlaybackRunning()) {
      return;
    }

    var isPerf = (!cfg || cfg.perfBoost !== false);
    var isUnfocused = (typeof document !== 'undefined' && document.body && document.body.classList && document.body.classList.contains('md3e-window-unfocused')) ||
      (typeof document !== 'undefined' && typeof document.hasFocus === 'function' && !document.hasFocus());

    try {
      if ((tNow - lastSelfHealPerf) >= 500) {
        lastSelfHealPerf = tNow;
        if (ul.isConnected === false) {
          var freshUl = findLyricUl();
          if (freshUl) {
            ul = freshUl;
            restoreLyricInstant(ul);
          } else {
            attachRootLyricMountObserver();
          }
        } else if (ul.classList && !ul.classList.contains('md3e-lyric-positioned')) {
          markUlPositioned(ul);
        }
        if (parsedYrcCache.length > 0 && activeYrcSig && ul.__md3eHydratedSig !== activeYrcSig && !hydrateBatchTimer) {
          hydrateYrcLines(ul);
        }
        if (ul.scrollHeight > 0) {
          var inPostGlideCooldown = Boolean(
            ul.__md3eIsGliding ||
            (ul.__md3eLastGlideAt > 0 && (tNow - ul.__md3eLastGlideAt) < 900) ||
            (activeLineActivatedPerf > 0 && (tNow - activeLineActivatedPerf) < 900)
          );
          if (ul.__md3eLastScrollHeight > 0 &&
              Math.abs(ul.scrollHeight - ul.__md3eLastScrollHeight) > 36 &&
              !userScrollActive && !inPostGlideCooldown && activeLineEl) {
            ul.__md3eEntriesDirty = true;
            var recenterTop = getLineCenterScrollTop(ul, activeLineEl);
            if (Math.abs((ul.scrollTop || 0) - recenterTop) > 28) {
              if (isPlaybackRunning() && typeof ul.__md3eGlideTo === 'function') {
                ul.__md3eGlideTo(recenterTop, 340, false);
              } else {
                recenterActiveLineInstant(ul, 28, false);
              }
            }
          }
          ul.__md3eLastScrollHeight = ul.scrollHeight;
        }
        var isTtmlActiveLine = Boolean(activeLineEl && activeLineEl.classList && activeLineEl.classList.contains('md3e-ttml-line'));
        if (activeLineEl && !isTtmlActiveLine && parsedYrcCache.length > 0 && activeYrcSig && activeLineEl.__md3eYrcBlockedSig !== activeYrcSig &&
            activeLineEl.__md3eYrcLineKey && activeLineEl.__md3eYrcLineKey !== getLineContentKey(activeLineEl, activeYrcSig)) {
          withSuppressedLyricObserver(function () {
            hydrateSingleLine(activeLineEl, activeYrcSig, activeYrcOffsetMs, buildLiveUsedMap(ul, activeYrcSig), 0, activeYrcLrcOffsetMs);
          });
        }
      }
      if (isLiveClockActive()) {
        syncActiveLineFromClock(ul);
      } else if (!hasClockGraceAuthority() && ul.classList && ul.classList.contains('md3e-clock-driven')) {
        ul.classList.remove('md3e-clock-driven');
      }
      if (!activeLineEl || activeLineEl.isConnected === false ||
          (!activeLineEl.classList.contains('current') && !activeLineEl.classList.contains('md3e-active')) ||
          !activeLineEl.classList.contains('md3e-active') ||
          (typeof activeLineEl.setAttribute === 'function' && activeLineEl.getAttribute('data-md3e-active') !== '1')) {
        updateLineFocusClasses(ul);
      }
      var isTtmlLineNow = Boolean(activeLineEl && activeLineEl.classList && activeLineEl.classList.contains('md3e-ttml-line'));
      if (activeLineEl && !isTtmlLineNow && parsedYrcCache.length > 0 && activeYrcSig && activeLineEl.__md3eYrcBlockedSig !== activeYrcSig) {
        if (activeLineEl.__md3eYrcWords &&
            typeof activeLineEl.querySelector === 'function' && !activeLineEl.querySelector('.md3e-yrc-line')) {
          activeLineEl.__md3eYrcWords = null;
          activeLineEl.__md3eYrcSig = '';
          activeLineEl.__md3eYrcLineKey = '';
          setLineHasYrcMark(activeLineEl, false);
          activeWords = null;
        }
        if (!activeLineEl.__md3eYrcWords || activeLineEl.__md3eYrcSig !== activeYrcSig) {
          withSuppressedLyricObserver(function () {
            hydrateSingleLine(activeLineEl, activeYrcSig, activeYrcOffsetMs, buildLiveUsedMap(ul, activeYrcSig), 0, activeYrcLrcOffsetMs);
          });
        } else if (activeLineEl.__md3eYrcWords && activeLineEl.classList &&
            (!activeLineEl.classList.contains('md3e-has-yrc') || (typeof activeLineEl.getAttribute === 'function' && activeLineEl.getAttribute('data-md3e-has-yrc') !== '1'))) {
          var prevAppYrc = isApplyingClockClass;
          isApplyingClockClass = true;
          try {
            setLineHasYrcMark(activeLineEl, true);
          } finally {
            drainOwnLyricMutations();
            isApplyingClockClass = prevAppYrc;
          }
        }
      }
      if (activeLineEl && !activeLineEl.__md3eYrcWords && activeWords) {
        activeWords = null;
      }
      if (activeLineEl && activeLineEl.__md3eYrcWords && activeLineEl.classList.contains('md3e-has-yrc') && activeWords !== activeLineEl.__md3eYrcWords) {
        bindActiveWords(activeLineEl.__md3eYrcWords);
        forceWordTick = true;
      }
      lastWordTickResult = null;
      var hasBgActive = Boolean(activeLineEl && activeLineEl.__md3eBgWords && activeLineEl.__md3eBgWords.length > 0 && (!cfg || cfg.lyricBgVocals !== false));
      var hasOverlapActive = activeOverlapLineEls.length > 0;
      if ((!cfg || cfg.motionIntensity !== 'reduced') && ((activeLineEl && activeWords && activeWords.length > 0) || hasBgActive || hasOverlapActive || isTtmlStageActive())) {
        var wordTimeMs = getWordTimeMs();
        var wordIntervalMs = isPerf ? (isUnfocused ? 72 : 38) : 15;
        if (forceWordTick || (tNow - lastWordTickPerf) >= wordIntervalMs) {
          lastWordTickPerf = tNow;
          forceWordTick = false;
          lastWordTickResult = updateWordsForCurrentLine(wordTimeMs);
        }
        // Zero-grey safeguard: if NCM YRC timestamps lag >1.5s ahead after >1.2s active (skip TTML authoritative lines)
        if (!isTtmlLineNow && activeWords && activeWords.length > 0) {
          var isStuckGreyLive = isLiveClockActive() && activeLineActivatedPerf > 0 && (tNow - activeLineActivatedPerf) > 1200 &&
            activeWords[0].state === 0 && wordTimeMs < activeWords[0].startMs - 1500;
          var isStuckGreyUnclocked = !isLiveClockActive() && activeLineActivatedPerf > 0 && (tNow - activeLineActivatedPerf) > 1800 &&
            activeWords[0].state === 0;
          if (activeLineEl.classList && activeLineEl.classList.contains('md3e-has-yrc') &&
              (isStuckGreyLive || isStuckGreyUnclocked)) {
            resetWordStates(activeWords);
            setLineHasYrcMark(activeLineEl, false);
            activeLineEl.__md3eYrcBlockedSig = activeYrcSig;
            activeWords = null;
          }
        }
      }
    } catch (e) {}
    if (isPlaybackRunning() && isVinylPlayerOpen()) {
      var hasSweepingWords = Boolean((activeLineEl && activeWords && activeWords.length > 0) || (activeLineEl && activeLineEl.__md3eBgWords && activeLineEl.__md3eBgWords.length > 0 && (!cfg || cfg.lyricBgVocals !== false)) || activeOverlapLineEls.length > 0);
      var activelySweepingYrc = Boolean((!cfg || cfg.motionIntensity !== 'reduced') && hasSweepingWords && !activeLineAllSung);
      if (!activelySweepingYrc) {
        var idleWaitMs = 140;
        if (ul && ul.__md3eLineEntries && typeof ul.__md3eClockIdx === 'number' &&
            ul.__md3eClockIdx >= 0 && ul.__md3eClockIdx + 1 < ul.__md3eLineEntries.length) {
          var untilNextLine = ul.__md3eLineEntries[ul.__md3eClockIdx + 1].startMs - getLineTimeMs();
          if (Number.isFinite(untilNextLine)) {
            idleWaitMs = Math.min(200, Math.max(80, Math.round(untilNextLine - 50)));
          }
        }
        wordTimerId = setTimeout(tickWordProgress, idleWaitMs);
        if (wordTimerId && typeof wordTimerId.unref === 'function') wordTimerId.unref();
      } else if (isPerf && lastWordTickResult && lastWordTickResult.allWaapi) {
        var untilEvent = Number.isFinite(lastWordTickResult.nextEventMs)
          ? (lastWordTickResult.nextEventMs - getWordTimeMs())
          : 120;
        var waapiWaitMs = Math.min(isUnfocused ? 200 : 160, Math.max(24, Math.round(untilEvent)));
        wordTimerId = setTimeout(function () {
          wordTimerId = null;
          forceWordTick = true;
          if (typeof requestAnimationFrame === 'function') {
            wordRafId = requestAnimationFrame(tickWordProgress);
          } else {
            tickWordProgress();
          }
        }, waapiWaitMs);
        if (wordTimerId && typeof wordTimerId.unref === 'function') wordTimerId.unref();
      } else if (isPerf && lastWordTickResult && !lastWordTickResult.anySinging &&
          lastWordTickResult.nextStartMs < Infinity && (lastWordTickResult.nextStartMs - getWordTimeMs()) > 85) {
        var gapMs = Math.min(180, Math.max(36, Math.round(lastWordTickResult.nextStartMs - getWordTimeMs() - 40)));
        wordTimerId = setTimeout(tickWordProgress, gapMs);
        if (wordTimerId && typeof wordTimerId.unref === 'function') wordTimerId.unref();
      } else if (isPerf && typeof setTimeout === 'function') {
        var nextDelayMs = isUnfocused ? 64 : 32;
        wordTimerId = setTimeout(function () {
          wordTimerId = null;
          if (typeof requestAnimationFrame === 'function') {
            wordRafId = requestAnimationFrame(tickWordProgress);
          } else {
            tickWordProgress();
          }
        }, nextDelayMs);
        if (wordTimerId && typeof wordTimerId.unref === 'function') wordTimerId.unref();
      } else if (typeof requestAnimationFrame === 'function') {
        wordRafId = requestAnimationFrame(tickWordProgress);
      }
    }
  }

  function ensureWordLoop() {
    var cfg = peekConfig();
    var ul = getLiveLyricUl();
    var isHidden = typeof document !== 'undefined' && document.hidden === true;
    var hasWork = Boolean(hasNativeProgress || trackSwitchPending || progressGetter || parsedYrcCache.length > 0 || ttmlMountEl || (activeLineEl && activeWords && activeWords.length > 0));
    var shouldRun = Boolean(
      !isHidden &&
      ul &&
      isVinylPlayerOpen() &&
      (!cfg || cfg.vinylGlass) &&
      hasWork &&
      isPlaybackRunning() &&
      typeof requestAnimationFrame === 'function'
    );

    if (!shouldRun) {
      stopWordLoop();
      return;
    }
    if (wordRafId === null && wordTimerId === null) {
      wordRafId = requestAnimationFrame(tickWordProgress);
    }
  }

  function putLimitedCache(map, key, val) {
    if (!map) return;
    if (map.has(key)) map.delete(key);
    if (map.size >= MAX_LYRIC_NET_CACHE) {
      var oldest = map.keys().next().value;
      map.delete(oldest);
    }
    map.set(key, val);
  }

  function getCurrentSongId(ul) {
    if (MD3E.MotionEngine && typeof MD3E.MotionEngine.getReduxStore === 'function') {
      try {
        var store = MD3E.MotionEngine.getReduxStore(ul || document.body);
        var st = store && typeof store.getState === 'function' ? store.getState() : null;
        var pl = st && st.playing;
        var tid = (pl && pl.curTrack && pl.curTrack.id) || (pl && pl.resourceTrackId) || '';
        if (tid) return String(tid);
      } catch (e) {}
    }
    return lastTrackId ? String(lastTrackId) : '';
  }

  function getReduxRomajiLines(ul) {
    if (!MD3E.MotionEngine || typeof MD3E.MotionEngine.getReduxStore !== 'function') return null;
    try {
      var store = MD3E.MotionEngine.getReduxStore(ul || document.body);
      var st = store && typeof store.getState === 'function' ? store.getState() : null;
      var al = st && st['async:lyric'];
      if (!al) return null;
      var rawRoma = (al.romaInfo && typeof al.romaInfo.roma === 'string' && al.romaInfo.roma) ||
        (al.romalrc && typeof al.romalrc.lyric === 'string' && al.romalrc.lyric) ||
        (al.roma && typeof al.roma.lyric === 'string' && al.roma.lyric) ||
        (typeof al.roma === 'string' ? al.roma : '') ||
        (al.yrcInfo && typeof al.yrcInfo.roma === 'string' && al.yrcInfo.roma) ||
        (al.lrcInfo && typeof al.lrcInfo.roma === 'string' && al.lrcInfo.roma) ||
        (al.lyricInfo && typeof al.lyricInfo.roma === 'string' && al.lyricInfo.roma);
      var rawYroma = (al.yromalrc && typeof al.yromalrc.lyric === 'string' && al.yromalrc.lyric) ||
        (al.romaInfo && typeof al.romaInfo.yroma === 'string' && al.romaInfo.yroma) ||
        (al.yrcInfo && typeof al.yrcInfo.yroma === 'string' && al.yrcInfo.yroma) || '';
      if (!rawRoma && !rawYroma) return null;
      var parsed = parseRomaLrc(rawRoma, rawYroma);
      return parsed.length ? parsed : null;
    } catch (e) {}
    return null;
  }

  function findMatchingRomajiText(romaLines, targetMs, usedRomaMap) {
    if (!romaLines || !romaLines.length || !Number.isFinite(targetMs)) return '';
    var bestIdx = -1;
    var bestDiff = Infinity;
    for (var i = 0; i < romaLines.length; i++) {
      if (usedRomaMap && usedRomaMap[i]) continue;
      var diff = Math.abs(romaLines[i].startMs - targetMs);
      if (diff <= 2200 && diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    if (bestIdx !== -1) {
      if (usedRomaMap) usedRomaMap[bestIdx] = true;
      return romaLines[bestIdx].text || '';
    }
    return '';
  }

  function stripRomajiFromUl(ul) {
    if (!ul || typeof ul.querySelectorAll !== 'function') return;
    withSuppressedLyricObserver(function () {
      var nodes = ul.querySelectorAll('.md3e-roma-line');
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i] && nodes[i].parentNode) {
          nodes[i].parentNode.removeChild(nodes[i]);
        }
      }
      ul.__md3eRomaSig = '';
    });
  }

  function hydrateRomajiLines(ul, romaLines) {
    if (!ul || typeof ul.querySelectorAll !== 'function' || (ul.classList && ul.classList.contains('md3e-ttml-stage'))) return;
    var cfg = peekConfig();
    if (!cfg || !cfg.lyricRomaji || !romaLines || !romaLines.length) {
      stripRomajiFromUl(ul);
      return;
    }
    var lines = ul.querySelectorAll('li.line[data-time]');
    var sig = (activeRomaSongId || '') + '|' + romaLines.length + '|' + lines.length;
    if (ul.__md3eRomaSig === sig) return;
    ul.__md3eRomaSig = sig;
    withSuppressedLyricObserver(function () {
      var usedMap = Object.create(null);
      for (var i = 0; i < lines.length; i++) {
        var li = lines[i];
        var oldRoma = li.querySelector('.md3e-roma-line');
        if (oldRoma && oldRoma.parentNode === li) li.removeChild(oldRoma);
        var sec = parseFloat(li.getAttribute('data-time'));
        if (!Number.isFinite(sec)) continue;
        var txt = findMatchingRomajiText(romaLines, sec * 1000, usedMap);
        if (!txt) continue;
        var p = document.createElement('p');
        p.className = 'md3e-roma-line';
        p.textContent = txt;
        li.appendChild(p);
      }
      ul.__md3eEntriesDirty = true;
    });
  }

  function unmountTtmlStage() {
    clearOverlapDuetLines();
    if (ttmlMountEl) {
      var lines = typeof ttmlMountEl.querySelectorAll === 'function' ? ttmlMountEl.querySelectorAll('li.line') : [];
      for (var i = 0; i < lines.length; i++) {
        if (lines[i].__md3eYrcWords) resetWordStates(lines[i].__md3eYrcWords);
        if (lines[i].__md3eBgWords) resetWordStates(lines[i].__md3eBgWords);
      }
      if (ttmlMountEl.parentNode) {
        ttmlMountEl.parentNode.removeChild(ttmlMountEl);
      }
    }
    if (ttmlNativeHostEl && ttmlNativeHostEl.classList) {
      ttmlNativeHostEl.classList.remove('md3e-ttml-active');
    }
    if (observedLyricUl && observedLyricUl === ttmlMountEl) {
      observedLyricUl = null;
      activeLineEl = null;
      activeWords = null;
    }
    ttmlMountEl = null;
    ttmlNativeHostEl = null;
    activeTtmlSignature = '';
  }

  function buildWordSpansInto(container, rawWords) {
    var wordObjs = [];
    for (var w = 0; w < rawWords.length; w++) {
      var wd = rawWords[w];
      var span = document.createElement('span');
      span.className = 'md3e-yrc-word';
      span.setAttribute('data-text', wd.text);
      span.textContent = wd.text;
      container.appendChild(span);
      wordObjs.push({
        el: span,
        text: wd.text,
        startMs: wd.startMs,
        durMs: wd.durMs,
        endMs: wd.endMs,
        state: 0,
        lastP: -1,
        lastMpStr: '',
        lastLong: false,
        clipEl: null,
        fillEl: null,
        clipAnim: null,
        fillAnim: null,
        waapiActive: false
      });
    }
    return wordObjs;
  }

  function ensureTtmlStage(nativeUl, ttmlData, romaLines, songId) {
    if (!nativeUl || !nativeUl.parentElement || !ttmlData || !ttmlData.lines || !ttmlData.lines.length || typeof document.createElement !== 'function') {
      unmountTtmlStage();
      return null;
    }
    var host = nativeUl.parentElement;
    var romaCount = romaLines ? romaLines.length : 0;
    var sig = (songId || '') + '|' + ttmlData.lines.length + '|' + romaCount;
    if (ttmlMountEl && ttmlMountEl.parentElement === host && activeTtmlSignature === sig) {
      if (host.classList && !host.classList.contains('md3e-ttml-active')) {
        host.classList.add('md3e-ttml-active');
      }
      return ttmlMountEl;
    }

    unmountTtmlStage();
    var ul = document.createElement('ul');
    ul.className = 'lyric md3e-ttml-stage md3e-clock-driven md3e-lyric-positioned';
    ul.setAttribute('data-md3e-positioned', '1');
    if (nativeUl.style && nativeUl.style.paddingTop) ul.style.paddingTop = nativeUl.style.paddingTop;
    if (nativeUl.style && nativeUl.style.paddingBottom) ul.style.paddingBottom = nativeUl.style.paddingBottom;

    var usedRomaMap = Object.create(null);
    var frag = typeof document.createDocumentFragment === 'function' ? document.createDocumentFragment() : null;
    var rootTarget = frag || ul;

    for (var i = 0; i < ttmlData.lines.length; i++) {
      var lineData = ttmlData.lines[i];
      var li = document.createElement('li');
      li.className = 'line md3e-ttml-line' + (lineData.isDuet ? ' is-duet' : '');
      li.setAttribute('data-time', (lineData.startMs / 1000).toFixed(3));
      li.__md3eYrcStartMs = lineData.startMs;
      li.__md3eLineEndMs = lineData.endMs;

      if (lineData.words && lineData.words.length > 0) {
        var wordHost = document.createElement('div');
        wordHost.className = 'md3e-yrc-line';
        li.__md3eYrcWords = buildWordSpansInto(wordHost, lineData.words);
        li.appendChild(wordHost);
        setLineHasYrcMark(li, true);
      } else if (lineData.text) {
        var mainP = document.createElement('p');
        mainP.textContent = lineData.text;
        li.appendChild(mainP);
      }

      var romaTxt = lineData.roman || (romaLines && romaLines.length ? findMatchingRomajiText(romaLines, lineData.startMs, usedRomaMap) : '');
      if (romaTxt) {
        var romaP = document.createElement('p');
        romaP.className = 'md3e-roma-line';
        romaP.textContent = romaTxt;
        li.appendChild(romaP);
      }

      if (lineData.translation) {
        var transP = document.createElement('p');
        transP.className = 'md3e-ttml-trans';
        transP.textContent = lineData.translation;
        li.appendChild(transP);
      }

      if (lineData.bgVocals && lineData.bgVocals.length > 0) {
        var allBgWords = [];
        for (var b = 0; b < lineData.bgVocals.length; b++) {
          var bg = lineData.bgVocals[b];
          var bgWrap = document.createElement('div');
          bgWrap.className = 'md3e-bg-vocal-line';
          if (bg.words && bg.words.length > 0) {
            var builtBgWords = buildWordSpansInto(bgWrap, bg.words);
            for (var bw = 0; bw < builtBgWords.length; bw++) {
              allBgWords.push(builtBgWords[bw]);
            }
          } else {
            bgWrap.textContent = bg.text || '';
          }
          if (bg.roman) {
            var bgRoma = document.createElement('p');
            bgRoma.className = 'md3e-roma-line md3e-bg-vocal-roma';
            bgRoma.textContent = bg.roman;
            bgWrap.appendChild(bgRoma);
          }
          if (bg.translation) {
            var bgTrans = document.createElement('p');
            bgTrans.className = 'md3e-bg-vocal-trans';
            bgTrans.textContent = bg.translation;
            bgWrap.appendChild(bgTrans);
          }
          li.appendChild(bgWrap);
        }
        if (allBgWords.length > 0) {
          li.__md3eBgWords = allBgWords;
        }
      }

      rootTarget.appendChild(li);
    }

    if (frag) ul.appendChild(frag);
    if (host.classList) host.classList.add('md3e-ttml-active');
    if (nativeUl.nextSibling) {
      host.insertBefore(ul, nativeUl.nextSibling);
    } else {
      host.appendChild(ul);
    }
    ensureUlVerticalPadding(ul);

    ttmlMountEl = ul;
    ttmlNativeHostEl = host;
    activeTtmlData = ttmlData;
    activeTtmlSongId = songId || '';
    activeTtmlSignature = sig;
    return ul;
  }

  function fetchAmllTtmlForTrack(songId) {
    if (!songId || !/^\d+$/.test(songId) || typeof fetch !== 'function') return;
    if (ttmlCache && ttmlCache.has(songId)) return;
    if (pendingTtmlFetchId === songId) return;
    pendingTtmlFetchId = songId;

    var timer = null;
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    if (controller) {
      timer = setTimeout(function () {
        try { controller.abort(); } catch (e) {}
      }, 6500);
      if (timer && typeof timer.unref === 'function') timer.unref();
    }

    var opts = controller ? { signal: controller.signal } : {};
    fetch(AMLL_TTML_BASE + songId + '.ttml', opts)
      .then(function (resp) {
        if (!resp || !resp.ok) return null;
        return resp.text();
      })
      .then(function (xmlStr) {
        var parsed = xmlStr ? parseTtml(xmlStr) : null;
        putLimitedCache(ttmlCache, songId, parsed);
        if (pendingTtmlFetchId === songId) pendingTtmlFetchId = '';
        if (parsed && getCurrentSongId() === songId) {
          var cfg = peekConfig();
          if (cfg && cfg.lyricAmllTtml && cfg.vinylGlass !== false && isVinylPlayerOpen()) {
            var natUl = findNativeLyricUl();
            if (natUl) {
              var trackRoma = activeRomaSongId === songId ? activeRomaLines : null;
              var mounted = ensureTtmlStage(natUl, parsed, trackRoma, songId);
              if (mounted) restoreLyricInstant(mounted);
            }
          }
        }
      })
      .catch(function () {
        putLimitedCache(ttmlCache, songId, null);
        if (pendingTtmlFetchId === songId) pendingTtmlFetchId = '';
      })
      .then(function () {
        if (timer !== null) clearTimeout(timer);
      });
  }

  function fetchRomajiForTrack(songId) {
    if (!songId || !/^\d+$/.test(songId) || typeof fetch !== 'function') return;
    if (romaCache && romaCache.has(songId)) return;
    if (pendingRomaFetchId === songId) return;
    pendingRomaFetchId = songId;

    var primaryUrl = 'https://music.163.com/api/song/lyric?id=' + encodeURIComponent(songId) + '&lv=1&tv=1&rv=1&yv=1';
    var fallbackUrl = '/api/song/lyric/v1?id=' + encodeURIComponent(songId) + '&lv=1&tv=1&rv=1&yv=1';

    function fetchJsonSafe(url, opts) {
      return fetch(url, opts || {}).then(function (resp) {
        if (!resp || !resp.ok) return null;
        return resp.json();
      }).catch(function () {
        return null;
      });
    }

    fetchJsonSafe(primaryUrl)
      .then(function (data) {
        if (data && (data.romalrc || data.yromalrc)) return data;
        return fetchJsonSafe(fallbackUrl, { credentials: 'same-origin' });
      })
      .then(function (data) {
        var rawRoma = data && data.romalrc ? data.romalrc.lyric : '';
        var rawYroma = data && data.yromalrc ? data.yromalrc.lyric : '';
        var parsed = parseRomaLrc(rawRoma, rawYroma);
        var val = parsed.length ? parsed : null;
        putLimitedCache(romaCache, songId, val);
        if (pendingRomaFetchId === songId) pendingRomaFetchId = '';
        if (val && getCurrentSongId() === songId) {
          activeRomaLines = val;
          activeRomaSongId = songId;
          var cfg = peekConfig();
          if (cfg && cfg.lyricRomaji && cfg.vinylGlass !== false && isVinylPlayerOpen()) {
            var natUl = findNativeLyricUl();
            if (natUl) {
              syncExternalLyricSources(natUl);
              var curUl = findLyricUl();
              if (curUl) recenterActiveLineInstant(curUl, 6, true);
            }
          }
        }
      })
      .catch(function () {
        putLimitedCache(romaCache, songId, null);
        if (pendingRomaFetchId === songId) pendingRomaFetchId = '';
      });
  }

  function syncExternalLyricSources(nativeUl) {
    if (!isVinylGlassEnabled()) return null;
    var cfg = peekConfig();
    var targetNative = nativeUl || findNativeLyricUl();
    var songId = getCurrentSongId(targetNative);
    var romaLines = null;

    if (cfg && cfg.lyricRomaji) {
      romaLines = getReduxRomajiLines(targetNative);
      if (romaLines && romaLines.length) {
        activeRomaLines = romaLines;
        activeRomaSongId = songId;
      } else if (songId && romaCache && romaCache.has(songId)) {
        romaLines = romaCache.get(songId);
        activeRomaLines = romaLines;
        activeRomaSongId = songId;
      } else if (songId && /^\d+$/.test(songId)) {
        fetchRomajiForTrack(songId);
      }
    } else {
      romaLines = null;
    }

    if (cfg && cfg.lyricAmllTtml && cfg.vinylGlass !== false && isVinylPlayerOpen() && targetNative) {
      if (songId && ttmlCache && ttmlCache.has(songId)) {
        var cachedTtml = ttmlCache.get(songId);
        if (cachedTtml && cachedTtml.lines && cachedTtml.lines.length) {
          ensureTtmlStage(targetNative, cachedTtml, romaLines, songId);
          return ttmlMountEl;
        }
      } else if (songId && /^\d+$/.test(songId)) {
        fetchAmllTtmlForTrack(songId);
      }
    }

    unmountTtmlStage();
    if (targetNative) {
      if (cfg && cfg.lyricRomaji && romaLines && romaLines.length) {
        hydrateRomajiLines(targetNative, romaLines);
      } else {
        stripRomajiFromUl(targetNative);
      }
    }
    return null;
  }

  function onStageOptionsChange() {
    if (!isVinylGlassEnabled()) {
      unmountTtmlStage();
      return;
    }
    var natUl = findNativeLyricUl();
    if (natUl) {
      syncExternalLyricSources(natUl);
      var activeUl = findLyricUl();
      if (activeUl && isVinylPlayerOpen()) {
        restoreLyricInstant(activeUl);
      }
    } else {
      unmountTtmlStage();
    }
  }

  function getActiveSourceInfo() {
    if (ttmlMountEl && ttmlMountEl.isConnected !== false && activeTtmlData) {
      return {
        source: 'ttml',
        hasDuet: Boolean(activeTtmlData.hasDuet),
        hasBgVocals: Boolean(activeTtmlData.hasBgVocals),
        hasRoman: Boolean(activeTtmlData.hasRoman || (activeRomaLines && activeRomaLines.length))
      };
    }
    if (parsedYrcCache && parsedYrcCache.length > 0) {
      return {
        source: 'yrc',
        hasDuet: false,
        hasBgVocals: false,
        hasRoman: Boolean(activeRomaLines && activeRomaLines.length)
      };
    }
    return {
      source: 'lrc',
      hasDuet: false,
      hasBgVocals: false,
      hasRoman: Boolean(activeRomaLines && activeRomaLines.length)
    };
  }

  function findNativeLyricUl() {
    var rec = document.getElementById('mod_pc_lyric_record');
    if (rec && (!rec.classList || !rec.classList.contains('md3e-ttml-stage'))) {
      return rec;
    }
    return document.querySelector(
      '[class*="LyricDisplayInnerContainer_"] ul.lyric:not(.md3e-ttml-stage), ' +
      '[class*="LyricDisplayInnerContainer_"] .lyric:not(.md3e-ttml-stage), ' +
      '[class*="LyricDefaultPageContainer_"] .lyric:not(.md3e-ttml-stage)'
    );
  }

  function findLyricUl() {
    if (ttmlMountEl && ttmlMountEl.isConnected !== false) {
      return ttmlMountEl;
    }
    return findNativeLyricUl();
  }

  function getLiveLyricUl() {
    return (observedLyricUl && observedLyricUl.isConnected !== false) ? observedLyricUl : findLyricUl();
  }

  function cancelVinylOpenTasks() {
    if (settleTimer1 !== null) {
      clearTimeout(settleTimer1);
      settleTimer1 = null;
    }
    if (positionSafetyTimer !== null) {
      clearTimeout(positionSafetyTimer);
      positionSafetyTimer = null;
    }
    if (noTransitionTimer !== null) {
      clearTimeout(noTransitionTimer);
      noTransitionTimer = null;
    }
    if (openingSnapRaf !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(openingSnapRaf);
      openingSnapRaf = null;
    }
    if (openingSnapRaf2 !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(openingSnapRaf2);
      openingSnapRaf2 = null;
    }
    if (vinylMountWatchRaf !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(vinylMountWatchRaf);
      vinylMountWatchRaf = null;
    }
    if (observedLyricUl && observedLyricUl.classList) {
      observedLyricUl.classList.remove('md3e-no-transition');
    }
  }

  function onVinylClosing() {
    cancelVinylOpenTasks();
    stopWordLoop();
  }

  function watchForLyricMount() {
    if (vinylMountWatchRaf !== null || typeof requestAnimationFrame !== 'function') return;
    vinylMountWatchStart = nowMs();
    var stepWatch = function () {
      vinylMountWatchRaf = null;
      if (!isVinylPlayerOpen()) return;
      var ul = findLyricUl();
      if (ul && ul.querySelectorAll('li.line').length > 0) {
        attachTrackAreaObserver();
        restoreLyricInstant(ul);
        return;
      }
      if ((nowMs() - vinylMountWatchStart) < 1500) {
        vinylMountWatchRaf = requestAnimationFrame(stepWatch);
      } else if (ul) {
        markUlPositioned(ul);
      }
    };
    vinylMountWatchRaf = requestAnimationFrame(stepWatch);
  }

  function attachRootLyricMountObserver() {
    if (!isVinylGlassEnabled()) return;
    if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return;
    var vinylContainer = document.querySelector('[class*="VinylPageContainer_"]') ||
      document.getElementById('page_pc_songplay') ||
      document.getElementById('vinyl-page-container');
    var target = vinylContainer || document.body;
    if (!target) return;
    if (rootLyricMountObserver && rootLyricMountTarget === target && target.isConnected !== false) {
      return;
    }
    if (!rootLyricMountObserver) {
      rootLyricMountObserver = new MutationObserver(function () {
        if (rootLyricMountTarget === document.body) {
          var nextVinyl = document.querySelector('[class*="VinylPageContainer_"]') ||
            document.getElementById('page_pc_songplay') ||
            document.getElementById('vinyl-page-container');
          if (nextVinyl && nextVinyl !== rootLyricMountTarget) {
            rootLyricMountTarget = nextVinyl;
            rootLyricMountObserver.disconnect();
            rootLyricMountObserver.observe(nextVinyl, { childList: true, subtree: true });
          }
        }
        if (observedLyricUl && observedLyricUl.isConnected !== false &&
            observedLyricUl.classList && observedLyricUl.classList.contains('md3e-lyric-positioned')) {
          return;
        }
        var ul = findLyricUl();
        if (ul && !ul.classList.contains('md3e-lyric-positioned') && ul.querySelectorAll('li.line').length > 0) {
          restoreLyricInstant(ul);
        }
      });
    } else {
      rootLyricMountObserver.disconnect();
    }
    rootLyricMountTarget = target;
    rootLyricMountObserver.observe(target, { childList: true, subtree: true });
  }

  function disconnectRootLyricMountObserver() {
    if (rootLyricMountObserver && typeof rootLyricMountObserver.disconnect === 'function') {
      rootLyricMountObserver.disconnect();
    }
    rootLyricMountTarget = null;
  }

  function ensureUlVerticalPadding(ul) {
    if (ul && ul.style && !ul.style.paddingTop && ul.clientHeight > 80 && typeof ul.getBoundingClientRect === 'function') {
      var halfH = Math.round(ul.clientHeight / 2);
      ul.style.paddingTop = Math.max(0, halfH - 20) + 'px';
      ul.style.paddingBottom = halfH + 'px';
      ul.__md3eInjectedPadding = true;
      ul.__md3eLastPaddingKey = ul.style.paddingTop + '|' + ul.style.paddingBottom;
    }
  }

  function restoreLyricInstant(ul) {
    if (!ul || !isVinylGlassEnabled()) return;
    cancelVinylOpenTasks();
    initNativeClock();
    syncFreeStartTime();
    vinylOpenedAt = nowMs();
    userScrollActive = false;
    setBackBtnVisible(false);

    if (!ul.classList || !ul.classList.contains('md3e-ttml-stage')) {
      var mountedTtml = syncExternalLyricSources(ul);
      if (mountedTtml) ul = mountedTtml;
    }

    var isSameHydratedUl = Boolean(
      ul === observedLyricUl &&
      ul.isConnected !== false &&
      activeYrcSig &&
      ul.__md3eHydratedSig === activeYrcSig &&
      ul.querySelectorAll('li.line').length > 0
    );

    if (!isSameHydratedUl) {
      ul.__md3eEntriesDirty = true;
      ul.__md3eCheckStrayCurrent = true;
    }
    if (ul.classList) ul.classList.add('md3e-no-transition');
    ensureUlVerticalPadding(ul);

    attachLyricObserver(ul);
    if (ul.isConnected !== false) {
      disconnectRootLyricMountObserver();
    }
    patchSmoothScroll(ul);
    ensureBackToPlayingBtn(ul);
    hydrateYrcLines(ul);

    var synced = syncActiveLineFromClock(ul, { instant: true, checkStray: !isSameHydratedUl });
    if (!synced) {
      updateLineFocusClasses(ul);
      snapToActiveLine(ul);
    }
    if (activeLineEl && activeLineEl.__md3eYrcWords && activeWords !== activeLineEl.__md3eYrcWords) {
      activeWords = activeLineEl.__md3eYrcWords;
    }
    if (activeWords && activeWords.length > 0) {
      forceWordTick = true;
      updateWordsForCurrentLine(getWordTimeMs());
    }
    if (ul.scrollHeight > 0) {
      ul.__md3eLastScrollHeight = ul.scrollHeight;
    }
    ensureWordLoop();

    if (ul.clientHeight > 40) {
      markUlPositioned(ul);
    } else {
      positionSafetyTimer = setTimeout(function () {
        positionSafetyTimer = null;
        var curUl = getLiveLyricUl() || ul;
        if (!curUl) return;
        if (curUl.clientHeight > 40 && !userScrollActive && isVinylPlayerOpen()) {
          if (!syncActiveLineFromClock(curUl, { instant: true, checkStray: true })) {
            updateLineFocusClasses(curUl);
            snapToActiveLine(curUl);
          }
        }
        markUlPositioned(curUl);
      }, 120);
      if (positionSafetyTimer && typeof positionSafetyTimer.unref === 'function') {
        positionSafetyTimer.unref();
      }
    }

    if (typeof requestAnimationFrame === 'function') {
      openingSnapRaf = requestAnimationFrame(function () {
        openingSnapRaf = null;
        var curUl = findLyricUl() || ul;
        if (curUl && curUl.clientHeight > 40 && !userScrollActive && isVinylPlayerOpen()) {
          if (!syncActiveLineFromClock(curUl, { instant: true, checkStray: !isSameHydratedUl })) {
            updateLineFocusClasses(curUl);
            snapToActiveLine(curUl);
          }
        }
        if (curUl && (curUl.clientHeight > 40 || !curUl.querySelectorAll('li.line').length)) {
          markUlPositioned(curUl);
        }
      });
    } else {
      markUlPositioned(ul);
    }

    noTransitionTimer = setTimeout(function () {
      noTransitionTimer = null;
      var curUl = getLiveLyricUl() || ul;
      if (curUl && curUl.classList) curUl.classList.remove('md3e-no-transition');
      if (ul && ul !== curUl && ul.classList) ul.classList.remove('md3e-no-transition');
    }, 340);
    if (noTransitionTimer && typeof noTransitionTimer.unref === 'function') {
      noTransitionTimer.unref();
    }
  }

  function scheduleOperatorRecenter() {
    userScrollActive = false;
    setBackBtnVisible(false);

    var curStage = getLiveLyricUl();
    if (!curStage || !curStage.classList || !curStage.classList.contains('md3e-ttml-stage')) {
      syncExternalLyricSources(curStage || findNativeLyricUl());
    }
    for (var i = 0; i < operatorRecenterTimers.length; i++) {
      clearTimeout(operatorRecenterTimers[i]);
    }
    operatorRecenterTimers = [];
    var recenterNow = function () {
      var curUl = getLiveLyricUl();
      if (!curUl || !isVinylPlayerOpen()) return;
      var prevRawOff = lastAppliedRawOffsetMs;
      var prevUserOff = activeUserOffsetMs;
      getLyricSourceData(curUl);
      if (lastAppliedRawOffsetMs !== prevRawOff || activeUserOffsetMs !== prevUserOff) {
        onLyricDataChange();
      }
      if (userScrollActive) return;
      curUl.__md3eEntriesDirty = true;
      if (isLiveClockActive()) {
        syncActiveLineFromClock(curUl, { instant: true, checkStray: true });
      }
      recenterActiveLineInstant(curUl, 10, true);
      if (curUl.scrollHeight > 0) curUl.__md3eLastScrollHeight = curUl.scrollHeight;
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(recenterNow);
    }
    var delays = [100, 260];
    for (var d = 0; d < delays.length; d++) {
      var tid = setTimeout(recenterNow, delays[d]);
      if (tid && typeof tid.unref === 'function') tid.unref();
      operatorRecenterTimers.push(tid);
    }
  }

  function attachTrackAreaObserver() {
    if (!isVinylGlassEnabled()) return;
    if (!observedTrackArea || !observedTrackArea.isConnected) {
      var area = document.querySelector('[class*="TrackDisplayContainer_"] .area');
      if (area && area !== observedTrackArea && typeof MutationObserver !== 'undefined') {
        observedTrackArea = area;
        if (!trackAreaObserver) {
          trackAreaObserver = new MutationObserver(function () {
            if (observedLyricUl && observedLyricUl.isConnected !== false) return;
            var ul = findLyricUl();
            if (ul && (ul !== observedLyricUl || (observedLyricUl && !observedLyricUl.isConnected))) {
              restoreLyricInstant(ul);
            }
          });
        } else {
          trackAreaObserver.disconnect();
        }
        trackAreaObserver.observe(area, { childList: true, subtree: true });
      }
    }

    if (!tabDelegationBound && document && typeof document.addEventListener === 'function') {
      tabDelegationBound = true;
      document.addEventListener('click', function (ev) {
        if (!ev || !ev.target || !ev.target.closest) return;
        if (isVinylPlayerOpen() && ev.target.closest(
          '[class*="LyricOperatorContainer_"], [class*="LyricSetting"], [class*="FontSize"]'
        )) {
          scheduleOperatorRecenter();
          return;
        }
        if (isVinylPlayerOpen() && ev.target.closest('.cmd-popover-wrapper') &&
            document.querySelector('[class*="VinylPageContainer_"] [class*="LyricOperatorContainer_"]')) {
          scheduleOperatorRecenter();
          return;
        }
        var tab = ev.target.closest('[class*="TrackDisplayContainer_"] .tab-group .tab, #demo-tab-lyrics');
        if (!tab) return;
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(function () {
            if (!isVinylGlassEnabled()) return;
            var ul = findLyricUl();
            if (ul && (ul !== observedLyricUl || (observedLyricUl && !observedLyricUl.isConnected))) {
              restoreLyricInstant(ul);
            }
          });
        }
      }, true);
    }
  }

  function attachLyricObserver(ul) {
    if (!ul || !isVinylGlassEnabled() || ul === observedLyricUl) return;
    observedLyricUl = ul;
    activeLineEl = null;
    activeWords = null;

    if (!lyricObserver) {
      lyricObserver = new MutationObserver(function (mutations) {
        if (isApplyingClockClass) return;
        var hasUlChildList = false;
        var hasInnerLineChildList = false;
        var hasLineClass = false;
        var hasDataTime = false;
        for (var i = 0; i < mutations.length; i++) {
          var m = mutations[i];
          var t = m.target;
          if (t && isMd3eOwnedNode(t)) continue;
          if (t && t.closest && t.closest('.md3e-yrc-line')) continue;
          if (m.type === 'childList') {
            if (hasNonMd3eNode(m.addedNodes) || hasNonMd3eNode(m.removedNodes)) {
              if (t === ul) {
                hasUlChildList = true;
              } else {
                hasInnerLineChildList = true;
              }
            }
          } else if (m.type === 'attributes' && t && t.classList &&
              (t.classList.contains('line') || t.classList.contains('lyric-line'))) {
            if (m.attributeName === 'data-time') {
              hasDataTime = true;
            } else if (m.attributeName === 'class') {
              hasLineClass = true;
            }
          }
        }
        if (hasUlChildList || hasDataTime) {
          ul.__md3eLineEntriesSig = '';
          ul.__md3eEntriesDirty = true;
          ul.__md3eCheckStrayCurrent = true;
          if (!activeLineEl || activeLineEl.isConnected === false) {
            ul.__md3eClockIdx = -1;
            activeLineEl = null;
            activeWords = null;
          }
          ul.__md3eYrcUsedMap = null;
          ul.__md3eHydratedSig = '';
          ul.__md3eHydratedCount = 0;
          if (hasUlChildList && !userScrollActive && isVinylPlayerOpen() && typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(function () {
              var curUl = getLiveLyricUl();
              if (curUl && !userScrollActive && isVinylPlayerOpen()) {
                if (!curUl.__md3eIsGliding && activeLineEl && activeLineEl.isConnected !== false) {
                  var driftTop = getLineCenterScrollTop(curUl, activeLineEl);
                  if (Math.abs((curUl.scrollTop || 0) - driftTop) > 24) {
                    if (typeof curUl.__md3eGlideTo === 'function') {
                      curUl.__md3eGlideTo(driftTop, 340, false);
                    } else {
                      recenterActiveLineInstant(curUl, 24, true);
                    }
                  }
                }
                if (curUl.scrollHeight > 0) curUl.__md3eLastScrollHeight = curUl.scrollHeight;
              }
            });
          }
          scheduleScan();
          return;
        }
        if (hasInnerLineChildList && activeLineEl && !(activeLineEl.classList && activeLineEl.classList.contains('md3e-ttml-line')) &&
            parsedYrcCache.length > 0 && activeYrcSig && activeLineEl.__md3eYrcBlockedSig !== activeYrcSig &&
            activeLineEl.__md3eYrcWords && typeof activeLineEl.querySelector === 'function' && !activeLineEl.querySelector('.md3e-yrc-line')) {
          var prevInnerApp = isApplyingClockClass;
          isApplyingClockClass = true;
          try {
            activeLineEl.__md3eYrcWords = null;
            activeLineEl.__md3eYrcSig = '';
            activeLineEl.__md3eYrcLineKey = '';
            hydrateSingleLine(activeLineEl, activeYrcSig, activeYrcOffsetMs, buildLiveUsedMap(ul, activeYrcSig), 0, activeYrcLrcOffsetMs);
            if (activeLineEl.__md3eYrcWords) {
              bindActiveWords(activeLineEl.__md3eYrcWords);
              forceWordTick = true;
              updateWordsForCurrentLine(getWordTimeMs(), true);
            }
          } finally {
            drainOwnLyricMutations();
            isApplyingClockClass = prevInnerApp;
          }
        }
        if (hasLineClass) {
          ul.__md3eCheckStrayCurrent = true;
          var pausedFrozen = Boolean(!isLiveClockActive() && hasNativeProgress && !isPlaybackRunning());
          if (isLiveClockActive() || pausedFrozen || hasClockGraceAuthority()) {
            var repairOpts = { instant: false, checkStray: true };
            if (!isLiveClockActive()) repairOpts.timeMs = getLineTimeMs();
            syncActiveLineFromClock(ul, repairOpts);
            if (activeLineEl && activeLineEl.__md3eYrcWords && activeWords !== activeLineEl.__md3eYrcWords) {
              bindActiveWords(activeLineEl.__md3eYrcWords);
              forceWordTick = true;
            }
            if (activeWords && activeWords.length > 0) {
              updateWordsForCurrentLine(getWordTimeMs(), pausedFrozen);
            }
            return;
          }
          scheduleScan();
        }
      });
    } else {
      lyricObserver.disconnect();
    }

    lyricObserver.observe(ul, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'data-time']
    });

    ul.__md3eLastScrollHeight = ul.scrollHeight || 0;
    ul.__md3eLastPaddingKey = ul.style ? ((ul.style.paddingTop || '') + '|' + (ul.style.paddingBottom || '')) : '';
    if (typeof MutationObserver !== 'undefined') {
      if (!ulStyleObserver) {
        ulStyleObserver = new MutationObserver(function () {
          var curUl = getLiveLyricUl();
          if (!curUl) return;
          var nextPaddingKey = curUl.style ? ((curUl.style.paddingTop || '') + '|' + (curUl.style.paddingBottom || '')) : '';
          if (nextPaddingKey !== curUl.__md3eLastPaddingKey) {
            curUl.__md3eLastPaddingKey = nextPaddingKey;
            if (!userScrollActive && isVinylPlayerOpen()) {
              recenterActiveLineInstant(curUl, 4);
            }
          }
        });
      } else {
        ulStyleObserver.disconnect();
      }
      ulStyleObserver.observe(ul, {
        childList: false,
        subtree: false,
        attributes: true,
        attributeFilter: ['style']
      });
    }

    if (typeof ResizeObserver === 'function') {
      if (!ulResizeObserver) {
        ulResizeObserver = new ResizeObserver(function () {
          var curUl = getLiveLyricUl();
          if (!curUl || userScrollActive || !isVinylPlayerOpen()) return;
          recenterActiveLineInstant(curUl, 12);
        });
      } else {
        ulResizeObserver.disconnect();
      }
      ulResizeObserver.observe(ul);
    }
  }

  function scanNow() {
    initNativeClock();
    if (!isVinylGlassEnabled()) {
      stopWordLoop();
      return;
    }
    attachRootLyricMountObserver();
    attachTrackAreaObserver();
    syncFreeStartTime();
    var nativeUl = findNativeLyricUl();
    if (nativeUl) syncExternalLyricSources(nativeUl);
    var ul = findLyricUl();
    if (!ul) {
      observedLyricUl = null;
      activeLineEl = null;
      activeWords = null;
      setBackBtnVisible(false);
      stopWordLoop();
      return;
    }
    var isNewMount = ul !== observedLyricUl;
    if ((isNewMount || (ul.classList && !ul.classList.contains('md3e-lyric-positioned'))) && isVinylPlayerOpen()) {
      restoreLyricInstant(ul);
      return;
    }
    attachLyricObserver(ul);
    patchSmoothScroll(ul);
    hydrateYrcLines(ul);
    var syncOpts = { instant: false };
    if (!isLiveClockActive() && hasNativeProgress && !isPlaybackRunning()) {
      // Paused: the live clock is cold, so re-apply the frozen position. This
      // runs from the lyric MutationObserver (pause re-renders clear our
      // classes), not from a polling loop.
      syncOpts.timeMs = getLineTimeMs();
    }
    if (!syncActiveLineFromClock(ul, syncOpts)) {
      updateLineFocusClasses(ul);
    }
    if (syncOpts.timeMs !== undefined) {
      // A paused re-render can also rebuild the per-word nodes; re-apply their
      // frozen state so the highlighted word does not reset to the line start.
      updateWordsForCurrentLine(getWordTimeMs(), true);
    }
    if (!ul.querySelectorAll('li.line').length) {
      markUlPositioned(ul);
    }
    ensureWordLoop();
  }

  function scheduleScan() {
    if (scanTimer !== null) return;
    scanTimer = setTimeout(function () {
      scanTimer = null;
      scanNow();
    }, 32);
    if (scanTimer && typeof scanTimer.unref === 'function') scanTimer.unref();
  }

  function prepareForVinylOpen() {
    if (!isVinylGlassEnabled()) return;
    attachRootLyricMountObserver();
    initNativeClock();
    syncFreeStartTime();
    var nativeUl = findNativeLyricUl();
    if (nativeUl) syncExternalLyricSources(nativeUl);
    var ul = findLyricUl();
    if (ul && ul.querySelectorAll('li.line').length > 0) {
      attachTrackAreaObserver();
      restoreLyricInstant(ul);
    } else {
      vinylOpenedAt = nowMs();
      if (ul) attachLyricObserver(ul);
      watchForLyricMount();
    }
  }

  function onVinylOpening() {
    if (!isVinylGlassEnabled()) return;
    initNativeClock();
    syncFreeStartTime();
    attachRootLyricMountObserver();
    if (vinylMountWatchRaf !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(vinylMountWatchRaf);
      vinylMountWatchRaf = null;
    }
    var ul = findLyricUl();
    if (ul && ul === observedLyricUl && ul.isConnected !== false &&
        ul.classList && ul.classList.contains('md3e-lyric-positioned') &&
        activeYrcSig && ul.__md3eHydratedSig === activeYrcSig &&
        (nowMs() - vinylOpenedAt) < 350 && (wordRafId !== null || wordTimerId !== null)) {
      ensureWordLoop();
      return;
    }
    if (ul && ul.querySelectorAll('li.line').length > 0) {
      attachTrackAreaObserver();
      restoreLyricInstant(ul);
    } else {
      vinylOpenedAt = nowMs();
      if (ul) attachLyricObserver(ul);
      watchForLyricMount();
    }
  }

  function onTrackChange(trackId) {
    var tid = trackId ? String(trackId) : '';
    if (tid && tid === lastTrackId) return;
    lastTrackId = tid;
    lastTrackChangePerf = nowMs();
    stalePlayId = activePlayId;
    trackSwitchPending = true;
    userScrollActive = false;
    setBackBtnVisible(false);

    clockBaseMs = 0;
    clockBasePerf = nowMs();
    lastRawProgressMs = -1;
    preSeekProgressMs = -1;
    pendingSeekTargetMs = -1;
    pendingSeekUntilPerf = 0;
    seekConfirmPending = false;
    seekConfirmUntilPerf = 0;
    hasNativeProgress = false;
    lastNativeProgressPerf = 0;
    baseLyricKey = '';
    baseLyricOffsetMs = 0;
    baseFirstDataTimeMs = NaN;
    baseAnchorIdx = -1;
    activeUserOffsetMs = 0;
    ttmlUserOffsetMs = 0;
    freeStartTimeMs = 0;
    syncFreeStartTime();
    lastAppliedRawOffsetMs = 0;
    activeLineEl = null;
    activeWords = null;
    activeLineAllSung = false;
    activeFirstUnsungIdx = 0;
    lastWordUpdateTimeMs = -Infinity;
    forceWordTick = true;
    activeLineActivatedPerf = 0;
    activeTtmlData = null;
    activeTtmlSongId = '';
    activeTtmlSignature = '';
    activeRomaLines = null;
    activeRomaSongId = '';
    unmountTtmlStage();

    if (hydrateBatchTimer !== null) {
      clearTimeout(hydrateBatchTimer);
      hydrateBatchTimer = null;
    }
    if (onLyricDataRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(onLyricDataRafId);
      onLyricDataRafId = null;
    }
    if (onLyricDataSettleTimer !== null) {
      clearTimeout(onLyricDataSettleTimer);
      onLyricDataSettleTimer = null;
    }

    if (!isVinylGlassEnabled()) return;
    if (isVinylPlayerOpen()) {
      attachRootLyricMountObserver();
    }
    var ul = getLiveLyricUl();
    if (ul) {
      ul.__md3eLineEntriesSig = '';
      ul.__md3eEntriesDirty = true;
      ul.__md3eCheckStrayCurrent = true;
      ul.__md3eClockIdx = -1;
      ul.__md3eYrcUsedMap = null;
      ul.__md3eHydratedSig = '';
      ul.__md3eHydratedCount = 0;
      ul.__md3eLastScrolledLineEl = null;
      if (ul.classList) ul.classList.remove('md3e-clock-driven');
      markUlPositioned(ul);
    }
    ensureWordLoop();
  }

  function runPostLyricCommitSync() {
    if (!isVinylGlassEnabled()) return;
    var nextUl = findLyricUl();
    if (!nextUl) return;
    attachTrackAreaObserver();
    attachLyricObserver(nextUl);
    patchSmoothScroll(nextUl);
    ensureUlVerticalPadding(nextUl);
    nextUl.__md3eLineEntriesSig = '';
    nextUl.__md3eEntriesDirty = true;
    nextUl.__md3eCheckStrayCurrent = true;
    nextUl.__md3eClockIdx = -1;
    var prevRawOff = lastAppliedRawOffsetMs;
    var prevUserOff = activeUserOffsetMs;
    hydrateYrcLines(nextUl);
    var postOffsetChanged = (lastAppliedRawOffsetMs !== prevRawOff || activeUserOffsetMs !== prevUserOff);
    if (postOffsetChanged) {
      clearAllWordStates(nextUl);
      activeLineAllSung = false;
    }
    var isRecentTrackSwitch = Boolean(trackSwitchPending || (lastTrackChangePerf > 0 && (nowMs() - lastTrackChangePerf) < 1500));
    if (isLiveClockActive()) {
      syncActiveLineFromClock(nextUl, {
        instant: isVinylPlayerOpen() && ((nowMs() - vinylOpenedAt) < 500 || isRecentTrackSwitch),
        isSeek: postOffsetChanged,
        checkStray: true
      });
    } else {
      updateLineFocusClasses(nextUl);
    }
    if (activeLineEl && activeLineEl.__md3eYrcWords && activeWords !== activeLineEl.__md3eYrcWords) {
      activeWords = activeLineEl.__md3eYrcWords;
    }
    if (activeWords && activeWords.length > 0) {
      forceWordTick = true;
      updateWordsForCurrentLine(getWordTimeMs());
    }
    if (!userScrollActive && isVinylPlayerOpen()) {
      recenterActiveLineInstant(nextUl, isRecentTrackSwitch ? 4 : 16, isRecentTrackSwitch);
      if (nextUl.scrollHeight > 0) nextUl.__md3eLastScrollHeight = nextUl.scrollHeight;
    }
    markUlPositioned(nextUl);
    ensureWordLoop();
  }

  function onLyricDataChange() {
    if (!isVinylGlassEnabled()) return;
    var nativeUl = findNativeLyricUl();
    if (nativeUl) syncExternalLyricSources(nativeUl);
    var ul = findLyricUl();
    if (!ul) return;
    attachLyricObserver(ul);
    patchSmoothScroll(ul);
    ensureUlVerticalPadding(ul);
    ul.__md3eLineEntriesSig = '';
    ul.__md3eEntriesDirty = true;
    ul.__md3eCheckStrayCurrent = true;
    ul.__md3eClockIdx = -1;
    ul.__md3eYrcUsedMap = null;
    ul.__md3eHydratedSig = '';
    ul.__md3eHydratedCount = 0;
    if (activeLineEl && activeLineEl.isConnected === false) {
      activeLineEl = null;
      activeWords = null;
    }
    var prevRawOff = lastAppliedRawOffsetMs;
    var prevUserOff = activeUserOffsetMs;
    var hydratedTotal = hydrateYrcLines(ul);
    var offsetChanged = (lastAppliedRawOffsetMs !== prevRawOff || activeUserOffsetMs !== prevUserOff);
    if (offsetChanged) {
      clearAllWordStates(ul);
      activeLineAllSung = false;
      forceWordTick = true;
    }
    var isRecentTrackSwitch = Boolean(trackSwitchPending || (lastTrackChangePerf > 0 && (nowMs() - lastTrackChangePerf) < 1500));
    var synced = false;
    if (isLiveClockActive()) {
      synced = syncActiveLineFromClock(ul, {
        instant: isVinylPlayerOpen() && ((nowMs() - vinylOpenedAt) < 400 || isRecentTrackSwitch),
        isSeek: offsetChanged,
        checkStray: true
      });
    }
    if (!synced) {
      updateLineFocusClasses(ul);
    }
    if (activeWords && activeWords.length > 0) {
      forceWordTick = offsetChanged;
      lastWordTickPerf = nowMs();
      updateWordsForCurrentLine(getWordTimeMs());
    }
    if (!userScrollActive && isVinylPlayerOpen() && (isRecentTrackSwitch || !synced)) {
      recenterActiveLineInstant(ul, 4, true);
      if (ul.scrollHeight > 0) ul.__md3eLastScrollHeight = ul.scrollHeight;
    }
    markUlPositioned(ul);

    // Schedule post-React commit pass whenever DOM lines aren't hydrated yet, within track-switch settle window, or offset changed
    var shouldPostSync = offsetChanged || isRecentTrackSwitch || (hydratedTotal === 0 && parsedYrcCache.length > 0);
    if (shouldPostSync && typeof requestAnimationFrame === 'function') {
      if (onLyricDataRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(onLyricDataRafId);
      }
      onLyricDataRafId = requestAnimationFrame(function () {
        onLyricDataRafId = null;
        runPostLyricCommitSync();
      });
    }
    if (shouldPostSync) {
      if (onLyricDataSettleTimer !== null) {
        clearTimeout(onLyricDataSettleTimer);
        onLyricDataSettleTimer = null;
      }
      onLyricDataSettleTimer = setTimeout(function () {
        onLyricDataSettleTimer = null;
        runPostLyricCommitSync();
      }, 160);
      if (onLyricDataSettleTimer && typeof onLyricDataSettleTimer.unref === 'function') {
        onLyricDataSettleTimer.unref();
      }
    }
    ensureWordLoop();
  }

  function onPlayingStateChange(val) {
    var nextPlaying = null;
    if (typeof val === 'boolean') {
      nextPlaying = val;
    } else if (typeof val === 'number' && Number.isFinite(val)) {
      nextPlaying = isReduxPlayingCode(val);
    }
    if (nextPlaying !== null) {
      var tNow = nowMs();
      lastReduxStatePerf = tNow;
      var wasRunning = isPlaybackRunning();
      reduxPlaying = nextPlaying;
      if (!nextPlaying) {
        if (wasRunning) {
          clockBaseMs = getCurrentTimeMs();
        }
        clockBasePerf = tNow;
        nativePlaying = false;
        lastNativeStatePerf = tNow;
        pauseActiveWaapiSweeps();
        stopWordLoop();
        return;
      }
      if (!wasRunning) {
        clockBasePerf = tNow;
        if (hasNativeProgress) lastNativeProgressPerf = tNow;
        syncFreeStartTime();
      }
      nativePlaying = true;
      lastNativeStatePerf = tNow;
      forceWordTick = true;
      scheduleBridgeFallbackCheck();
    }
    ensureWordLoop();
  }

  function clearVisibilityResumeTasks() {
    if (visibilityResumeRaf !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(visibilityResumeRaf);
    }
    visibilityResumeRaf = null;
    if (visibilityResumeTimer !== null) {
      clearTimeout(visibilityResumeTimer);
      visibilityResumeTimer = null;
    }
  }

  function resyncAfterVisibilityWake() {
    if (typeof document !== 'undefined' && document.hidden === true) return;
    if (!isVinylPlayerOpen()) return;
    var tNow = nowMs();
    syncFreeStartTime();
    pollLiveProgressGetter(tNow, true);
    var ul = getLiveLyricUl() || findLyricUl();
    if (!ul) {
      scanNow();
      return;
    }
    if (typeof ul.__md3eCancelScroll === 'function') ul.__md3eCancelScroll();
    ul.__md3eEntriesDirty = true;
    ul.__md3eCheckStrayCurrent = true;
    ul.__md3eLastScrolledLineEl = null;
    var synced = syncActiveLineFromClock(ul, { instant: true, checkStray: true });
    if (!synced) {
      updateLineFocusClasses(ul);
      if (ul.clientHeight > 40) snapToActiveLine(ul);
    }
    var hasBgWake = Boolean(activeLineEl && activeLineEl.__md3eBgWords && activeLineEl.__md3eBgWords.length > 0);
    if ((activeWords && activeWords.length > 0) || hasBgWake || activeOverlapLineEls.length > 0 || isTtmlStageActive()) {
      activeLineAllSung = false;
      forceWordTick = false;
      lastWordTickPerf = tNow;
      updateWordsForCurrentLine(getWordTimeMs(), true);
    }
    lastWordLoopTickPerf = tNow;
    stopWordLoop();
    ensureWordLoop();
  }

  function onVisibilityChange(hidden) {
    clearVisibilityResumeTasks();
    if (hidden) {
      if (observedLyricUl && typeof observedLyricUl.__md3eCancelScroll === 'function') {
        observedLyricUl.__md3eCancelScroll();
      }
      stopWordLoop();
      return;
    }
    if (!isVinylPlayerOpen()) return;
    resyncAfterVisibilityWake();
    if (typeof requestAnimationFrame === 'function') {
      visibilityResumeRaf = requestAnimationFrame(function () {
        visibilityResumeRaf = null;
        resyncAfterVisibilityWake();
      });
    }
    visibilityResumeTimer = setTimeout(function () {
      visibilityResumeTimer = null;
      resyncAfterVisibilityWake();
    }, 160);
    if (visibilityResumeTimer && typeof visibilityResumeTimer.unref === 'function') {
      visibilityResumeTimer.unref();
    }
  }

  function onWindowFocus() {
    if (typeof document !== 'undefined' && document.hidden === true) return;
    if (!isVinylPlayerOpen()) return;
    var tNow = nowMs();
    var ulAlive = Boolean(observedLyricUl && observedLyricUl.isConnected !== false);
    var loopStalled = Boolean(
      isPlaybackRunning() && (
        (wordRafId === null && wordTimerId === null) ||
        (lastWordLoopTickPerf > 0 && (tNow - lastWordLoopTickPerf) > 1500)
      )
    );
    if (!ulAlive || loopStalled) {
      resyncAfterVisibilityWake();
      return;
    }
    pollLiveProgressGetter(tNow, false);
    ensureWordLoop();
  }

  function teardownLyricUl(ul) {
    if (!ul) return;
    if (typeof ul.__md3eCancelScroll === 'function') ul.__md3eCancelScroll();
    if (typeof ul.__md3eClearScrollBlurTimer === 'function') ul.__md3eClearScrollBlurTimer();
    if (ul.__md3eScrollHandlers && typeof ul.removeEventListener === 'function') {
      ul.removeEventListener('wheel', ul.__md3eScrollHandlers.wheel);
      ul.removeEventListener('pointerdown', ul.__md3eScrollHandlers.pointerdown);
      ul.removeEventListener('touchstart', ul.__md3eScrollHandlers.touchstart);
      ul.removeEventListener('scroll', ul.__md3eScrollHandlers.scroll);
    }
    if (ul.__md3eScrollPatched) {
      if (ul.__md3eHasOwnScrollTo) {
        ul.scrollTo = ul.__md3eOrigScrollTo;
      } else {
        try {
          delete ul.scrollTo;
        } catch (e) {
          ul.scrollTo = ul.__md3eOrigScrollTo;
        }
      }
    }
    if (ul.__md3eScrollTopGuarded) {
      try {
        delete ul.scrollTop;
      } catch (e) {}
      ul.__md3eScrollTopGuarded = false;
    }
    ul.__md3eScrollPatched = false;
    ul.__md3eScrollHandlers = null;
    ul.__md3eOrigScrollTo = undefined;
    ul.__md3eHasOwnScrollTo = false;
    ul.__md3eIsGliding = false;
    ul.__md3eLastScrolledLineEl = null;
    stripYrcFromUl(ul);
    stripRomajiFromUl(ul);
    if (typeof ul.querySelectorAll === 'function') {
      var allLines = ul.querySelectorAll('li.line, .lyric-line');
      for (var liIdx = 0; liIdx < allLines.length; liIdx++) {
        var lEl = allLines[liIdx];
        if (lEl.__md3eResetTimer) {
          clearTimeout(lEl.__md3eResetTimer);
          lEl.__md3eResetTimer = null;
        }
        if (lEl.classList) {
          lEl.classList.remove('md3e-active', 'md3e-past', 'md3e-duet-overlap', 'md3e-has-yrc');
          for (var nr = 1; nr <= 6; nr++) lEl.classList.remove('md3e-near-' + nr);
        }
        if (typeof lEl.removeAttribute === 'function') {
          lEl.removeAttribute('data-md3e-active');
          lEl.removeAttribute('data-md3e-near');
          lEl.removeAttribute('data-md3e-overlap');
          lEl.removeAttribute('data-md3e-has-yrc');
        }
      }
    }
    if (ul.classList) {
      ul.classList.remove('md3e-clock-driven', 'md3e-lyric-positioned', 'md3e-no-transition', 'md3e-lyric-scrolling');
    }
    if (typeof ul.removeAttribute === 'function') {
      ul.removeAttribute('data-md3e-positioned');
    }
    if (ul.__md3eInjectedPadding && ul.style) {
      ul.style.paddingTop = '';
      ul.style.paddingBottom = '';
      ul.__md3eInjectedPadding = false;
      ul.__md3eLastPaddingKey = '';
    }
    if (ul.parentElement && typeof ul.parentElement.querySelector === 'function') {
      var btn = ul.parentElement.querySelector('.md3e-lyric-back-btn');
      if (btn && btn.parentNode && typeof btn.parentNode.removeChild === 'function') {
        btn.parentNode.removeChild(btn);
      }
    }
  }

  function onVinylGlassChange(enabled) {
    clearVisibilityResumeTasks();
    if (enabled === false) {
      stopWordLoop();
      cancelVinylOpenTasks();
      if (hydrateBatchTimer !== null) {
        clearTimeout(hydrateBatchTimer);
        hydrateBatchTimer = null;
      }
      if (onLyricDataRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(onLyricDataRafId);
        onLyricDataRafId = null;
      }
      if (onLyricDataSettleTimer !== null) {
        clearTimeout(onLyricDataSettleTimer);
        onLyricDataSettleTimer = null;
      }
      if (scanTimer !== null) {
        clearTimeout(scanTimer);
        scanTimer = null;
      }
      for (var opIdx = 0; opIdx < operatorRecenterTimers.length; opIdx++) {
        clearTimeout(operatorRecenterTimers[opIdx]);
      }
      operatorRecenterTimers = [];
      unmountTtmlStage();
      if (lyricObserver) {
        lyricObserver.disconnect();
      }
      if (ulStyleObserver) {
        ulStyleObserver.disconnect();
      }
      if (ulResizeObserver) {
        ulResizeObserver.disconnect();
      }
      disconnectRootLyricMountObserver();
      if (trackAreaObserver) {
        trackAreaObserver.disconnect();
      }
      observedTrackArea = null;
      var prevObserved = observedLyricUl;
      var nativeUl = findNativeLyricUl();
      if (prevObserved) teardownLyricUl(prevObserved);
      if (nativeUl && nativeUl !== prevObserved) teardownLyricUl(nativeUl);
      if (backBtnEl && backBtnEl.parentNode && typeof backBtnEl.parentNode.removeChild === 'function') {
        backBtnEl.parentNode.removeChild(backBtnEl);
      }
      setBackBtnVisible(false);
      backBtnEl = null;
      observedLyricUl = null;
      activeLineEl = null;
      activeWords = null;
      activeOverlapLineEls = [];
      return;
    }
    if (isVinylPlayerOpen()) {
      scanNow();
    }
  }

  function start() {
    if (started) return;
    started = true;
    startedAtPerf = nowMs();
    initNativeClock();
    if (isVinylGlassEnabled()) {
      attachRootLyricMountObserver();
      scanNow();
    }
    setInterval(function () {
      if (!nativeListenersBound) {
        initNativeClock();
      }
      // Re-arm safe bridge fallback from the heartbeat; only binds events
      // already owned by legacyNativeCmder so NCM's internal Nt is never clobbered.
      if (!cmderFallbackBound) scheduleBridgeFallbackCheck();
      if ((typeof document !== 'undefined' && document.hidden === true) || !isVinylPlayerOpen()) return;
      var tNow = nowMs();
      var liveUl = findLyricUl();
      var ulAlive = Boolean(observedLyricUl && observedLyricUl.isConnected !== false);
      var ulReplaced = Boolean(liveUl && liveUl !== observedLyricUl);
      var ulPositioned = Boolean(ulAlive && !ulReplaced && observedLyricUl.classList && observedLyricUl.classList.contains('md3e-lyric-positioned'));
      pollLiveProgressGetter(tNow);
      if (!ulAlive || ulReplaced || !ulPositioned || (activeLineEl && activeLineEl.isConnected === false)) {
        scanNow();
      } else if (isPlaybackRunning()) {
        var loopStalled = Boolean(
          (wordRafId === null && wordTimerId === null) ||
          (lastWordLoopTickPerf > 0 && (tNow - lastWordLoopTickPerf) > 2500)
        );
        if (loopStalled) {
          stopWordLoop();
          ensureWordLoop();
        }
      }
    }, 1500);
  }

    return {
    start: start,
    scanNow: scanNow,
    prepareForVinylOpen: prepareForVinylOpen,
    onVinylOpening: onVinylOpening,
    onVinylClosing: onVinylClosing,
    onTrackChange: onTrackChange,
    onLyricDataChange: onLyricDataChange,
    onPlayingStateChange: onPlayingStateChange,
    onVisibilityChange: onVisibilityChange,
    onWindowFocus: onWindowFocus,
    onVinylGlassChange: onVinylGlassChange,
    restoreLyricInstant: restoreLyricInstant,
    snapToActiveLine: snapToActiveLine,
    scrollBackToPlaying: scrollBackToPlaying,
    syncActiveLineFromClock: syncActiveLineFromClock,
    isLiveClockActive: isLiveClockActive,
    isPlaybackRunning: isPlaybackRunning,
    getNativeBridgeMode: function () { return nativeBridgeMode; },
    refreshLocale: refreshLocale,
    parseYrc: parseYrc,
    parseTtml: parseTtml,
    parseRomaLrc: parseRomaLrc,
    onStageOptionsChange: onStageOptionsChange,
    getActiveSourceInfo: getActiveSourceInfo,
    getCurrentTimeMs: getCurrentTimeMs,
    _ensureTtmlStage: ensureTtmlStage,
    _hydrateSingleLine: hydrateSingleLine
  };
})();

  // === context-menu.js ===
/* ==========================================================================
   Context Menu Engine — MD3E Animated Frosted Glass Replacement for winhelper.popupMenu
   ========================================================================== */

MD3E.ContextMenu = (function () {
  var started = false;
  var hookTimer = null;
  var closeTimer = null;
  var subCloseTimer = null;
  var rootEl = null;
  var activeSubEl = null;
  var activeSubParentItem = null;
  var lastX = 0;
  var lastY = 0;
  var hasPointerPos = false;
  var lastPointerTarget = null;
  var activeTriggerAnchor = null;
  var activeTriggerPoint = null;
  var suppressedTrigger = null;
  var suppressedPoint = null;
  var suppressedUntil = 0;

  /**
   * Parse and sanitize NCM native popupMenu JSON payload, skipping hidden items
   * and collapsing leading/trailing/consecutive separators.
   */
  function parseMenuContent(raw) {
    var list = [];
    if (typeof raw === 'string') {
      try {
        list = JSON.parse(raw);
      } catch (e) {
        return [];
      }
    } else if (Array.isArray(raw)) {
      list = raw;
    }
    if (!Array.isArray(list)) return [];

    var clean = [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item || typeof item !== 'object') continue;
      if (item.menu === false) continue;

      if (item.separator) {
        if (clean.length === 0 || clean[clean.length - 1].separator) continue;
        clean.push({ separator: true });
        continue;
      }

      var copy = {};
      var keys = Object.keys(item);
      for (var k = 0; k < keys.length; k++) {
        copy[keys[k]] = item[keys[k]];
      }
      if (Array.isArray(item.children) && item.children.length > 0) {
        copy.children = parseMenuContent(item.children);
      } else {
        copy.children = null;
      }
      clean.push(copy);
    }

    while (clean.length > 0 && clean[clean.length - 1].separator) {
      clean.pop();
    }
    return clean;
  }

  /**
   * Dispatch clicked menu item back to NCM's Redux async:action/doAction saga
   * (matching 73.chunk.139f742 menuClick subscriber) and optional test hook.
   */
  function executeMenuAction(menuId) {
    if (menuId === undefined || menuId === null || menuId === '') return;

    if (typeof window.__MD3E_ON_MENU_CLICK__ === 'function') {
      try {
        window.__MD3E_ON_MENU_CLICK__(menuId);
      } catch (e) {}
    }

    var store = MD3E.MotionEngine && typeof MD3E.MotionEngine.getReduxStore === 'function'
      ? MD3E.MotionEngine.getReduxStore()
      : null;

    if (!store || typeof store.dispatch !== 'function') return;

    var idStr = String(menuId);
    var actionPayload = {
      data: {},
      actionId: null,
      isMenuTrigger: true
    };

    if (idStr.indexOf('menuPayload') !== -1) {
      try {
        var parsed = JSON.parse(idStr);
        actionPayload.actionId = parsed.actionId;
        var mp = parsed.menuPayload || {};
        if (mp.actionData) {
          actionPayload.data = mp.actionData;
          delete mp.actionData;
        }
        actionPayload.data.menuPayload = mp;
      } catch (e) {
        actionPayload.actionId = idStr;
      }
    } else {
      actionPayload.actionId = idStr;
    }

    if (actionPayload.actionId === 'favorite' && typeof document.querySelector === 'function') {
      try {
        actionPayload.originEventCurrentTarget = document.querySelector('#cell_common_right_button_option' + actionPayload.actionId);
      } catch (e) {}
    }

    try {
      store.dispatch({
        type: 'async:action/doAction',
        payload: actionPayload
      });
    } catch (e) {}
  }

  function hasAnyIcon(items) {
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it.separator && (it.image_path || it.checked)) return true;
    }
    return false;
  }

  function sanitizeIconUrl(rawUrl) {
    return String(rawUrl || '').replace(/["'()\\\r\n]/g, '').trim();
  }

  function clearSubmenuTimer() {
    if (subCloseTimer !== null) {
      clearTimeout(subCloseTimer);
      subCloseTimer = null;
    }
  }

  function closeSubmenu() {
    clearSubmenuTimer();
    if (activeSubParentItem) {
      activeSubParentItem.classList.remove('is-active');
      activeSubParentItem = null;
    }
    if (activeSubEl && activeSubEl.parentNode) {
      activeSubEl.parentNode.removeChild(activeSubEl);
    }
    activeSubEl = null;
  }

  function scheduleSubmenuClose() {
    clearSubmenuTimer();
    subCloseTimer = setTimeout(function () {
      closeSubmenu();
    }, 90);
  }

  function buildMenuList(items, isSubmenu) {
    var box = document.createElement('div');
    box.className = isSubmenu ? 'md3e-ctx-submenu' : 'md3e-ctx-menu';
    box.setAttribute('role', 'menu');

    var scroll = document.createElement('div');
    scroll.className = 'md3e-ctx-scroll';
    box.appendChild(scroll);

    var showIcons = hasAnyIcon(items);

    for (var i = 0; i < items.length; i++) {
      (function (item) {
        if (item.separator) {
          var div = document.createElement('div');
          div.className = 'md3e-ctx-divider';
          scroll.appendChild(div);
          return;
        }

        var hasChildren = Array.isArray(item.children) && item.children.length > 0;
        var row = document.createElement('div');
        row.className = 'md3e-ctx-item';
        row.setAttribute('role', 'menuitem');
        if (item.enable === false) row.classList.add('is-disabled');
        if (hasChildren) row.classList.add('has-children');
        if (item.checked) row.classList.add('is-checked');

        if (showIcons) {
          var iconWrap = document.createElement('span');
          iconWrap.className = 'md3e-ctx-icon';
          if (item.checked) {
            iconWrap.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 8.5 6.5 12 13 4.5"></polyline></svg>';
          } else if (item.image_path) {
            var safeUrl = sanitizeIconUrl(item.image_path);
            if (safeUrl) {
              var maskSpan = document.createElement('span');
              maskSpan.className = 'md3e-ctx-icon-mask';
              maskSpan.style.webkitMaskImage = 'url("' + safeUrl + '")';
              maskSpan.style.maskImage = 'url("' + safeUrl + '")';
              iconWrap.appendChild(maskSpan);
            }
          }
          row.appendChild(iconWrap);
        }

        var label = document.createElement('span');
        label.className = 'md3e-ctx-label';
        label.textContent = item.text || '';
        row.appendChild(label);

        if (hasChildren) {
          var arrow = document.createElement('span');
          arrow.className = 'md3e-ctx-arrow';
          arrow.textContent = '›';
          row.appendChild(arrow);
        }

        if (!isSubmenu) {
          row.addEventListener('mouseenter', function () {
            if (hasChildren && item.enable !== false) {
              openSubmenu(item.children, row);
            } else {
              scheduleSubmenuClose();
            }
          });
        }

        if (!hasChildren && item.enable !== false) {
          row.addEventListener('click', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            var mid = item.menu_id !== undefined && item.menu_id !== null ? item.menu_id : item.action_id;
            closeMenu();
            executeMenuAction(mid);
          });
        } else if (hasChildren && item.enable !== false) {
          row.addEventListener('click', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            openSubmenu(item.children, row);
          });
        }

        scroll.appendChild(row);
      })(items[i]);
    }

    return box;
  }

  function openSubmenu(children, anchorRow) {
    clearSubmenuTimer();
    if (!rootEl || !anchorRow || !children || !children.length) return;
    if (activeSubParentItem === anchorRow && activeSubEl) return;

    closeSubmenu();
    activeSubParentItem = anchorRow;
    anchorRow.classList.add('is-active');

    var sub = buildMenuList(children, true);
    sub.addEventListener('mouseenter', clearSubmenuTimer);
    sub.addEventListener('mouseleave', scheduleSubmenuClose);
    rootEl.appendChild(sub);
    activeSubEl = sub;

    var aRect = anchorRow.getBoundingClientRect();
    var sRect = sub.getBoundingClientRect();
    var pMenu = anchorRow.closest ? anchorRow.closest('.md3e-ctx-menu') : null;
    var pLeft = pMenu && pMenu.style.left ? parseFloat(pMenu.style.left) : aRect.left;
    var pWidth = pMenu && pMenu.offsetWidth ? pMenu.offsetWidth : aRect.width;
    var pRight = pLeft + pWidth;
    var sw = sub.offsetWidth || sRect.width;
    var sh = sub.offsetHeight || sRect.height;
    var vw = window.innerWidth || 1280;
    var vh = window.innerHeight || 720;
    var pad = 12;

    var ox = 'left';
    var left = pRight + 6;
    if (left + sw + pad > vw) {
      left = Math.max(pad, pLeft - sw - 6);
      ox = 'right';
    }

    var oy = 'top';
    var top = aRect.top - 6;
    var maxBottom = aRect.top > vh - 180 ? vh - 96 : vh - pad;
    if (top + sh > maxBottom) {
      top = Math.max(pad, maxBottom - sh);
      oy = 'bottom';
    }
    top = Math.max(pad, top);

    sub.style.left = Math.round(left) + 'px';
    sub.style.top = Math.round(top) + 'px';
    sub.style.transformOrigin = ox + ' ' + oy;

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () {
        if (activeSubEl === sub) sub.classList.add('is-open');
      });
    } else {
      sub.classList.add('is-open');
    }
  }

  function closeMenu(immediate) {
    clearSubmenuTimer();
    if (closeTimer !== null) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }

    var targetRoot = rootEl;
    activeTriggerAnchor = null;
    activeTriggerPoint = null;
    if (!targetRoot) {
      activeSubEl = null;
      activeSubParentItem = null;
      return;
    }

    if (immediate) {
      if (targetRoot.parentNode) targetRoot.parentNode.removeChild(targetRoot);
      rootEl = null;
      activeSubEl = null;
      activeSubParentItem = null;
      return;
    }

    var panels = targetRoot.querySelectorAll('.md3e-ctx-menu, .md3e-ctx-submenu');
    for (var i = 0; i < panels.length; i++) {
      panels[i].classList.remove('is-open');
      panels[i].classList.add('is-closing');
    }

    rootEl = null;
    activeSubEl = null;
    activeSubParentItem = null;

    closeTimer = setTimeout(function () {
      closeTimer = null;
      if (targetRoot.parentNode) {
        targetRoot.parentNode.removeChild(targetRoot);
      }
    }, 160);
  }

  function findTriggerAnchor(el) {
    if (!el || !el.closest) return el || null;
    return el.closest('button, [role="button"], [data-testid], .cmd-button, [class*="More"], [class*="Action"]') || el;
  }

  function isMatchingTrigger(el, x, y, anchor, pt) {
    if (anchor && el) {
      if (anchor === el || (anchor.contains && anchor.contains(el))) return true;
      if (findTriggerAnchor(el) === anchor) return true;
    }
    if (pt && typeof x === 'number' && typeof y === 'number') {
      var dx = x - pt.x;
      var dy = y - pt.y;
      if (Math.sqrt(dx * dx + dy * dy) <= 20) return true;
    }
    return false;
  }

  function openMenu(items, x, y) {
    if (!Array.isArray(items) || !items.length || !document.body) return;
    closeMenu(true);

    var container = document.createElement('div');
    container.id = 'md3e-ctx-root';
    container.className = 'md3e-ctx-root';

    var menu = buildMenuList(items, false);
    container.appendChild(menu);
    document.body.appendChild(container);
    rootEl = container;

    var vw = window.innerWidth || 1280;
    var vh = window.innerHeight || 720;
    var px = typeof x === 'number' && Number.isFinite(x) ? x : Math.round(vw / 2);
    var py = typeof y === 'number' && Number.isFinite(y) ? y : Math.round(vh / 2);
    activeTriggerAnchor = findTriggerAnchor(lastPointerTarget);
    activeTriggerPoint = { x: px, y: py };

    var rect = menu.getBoundingClientRect();
    var mw = menu.offsetWidth || rect.width;
    var mh = menu.offsetHeight || rect.height;
    var pad = 12;

    var ox = 'left';
    var left = px;
    if (px + mw + pad <= vw) {
      left = Math.max(pad, px);
      ox = 'left';
    } else {
      left = Math.max(pad, px - mw);
      ox = 'right';
    }

    var oy = 'top';
    var top = py + 4;
    if (py + mh + pad <= vh) {
      top = Math.max(pad, py + 4);
      oy = 'top';
    } else {
      var ceilingY = py >= vh - 104 ? Math.min(py - 8, vh - 98) : py - 4;
      top = Math.max(pad, ceilingY - mh);
      oy = 'bottom';
    }

    menu.style.left = Math.round(left) + 'px';
    menu.style.top = Math.round(top) + 'px';
    menu.style.transformOrigin = ox + ' ' + oy;

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () {
        if (rootEl === container) menu.classList.add('is-open');
      });
    } else {
      menu.classList.add('is-open');
    }
  }

  function hasPushMenuPrefix(items) {
    for (var i = 0; i < items.length; i++) {
      var mid = items[i] && items[i].menu_id ? String(items[i].menu_id) : '';
      if (mid.indexOf('push_') === 0) return true;
    }
    return false;
  }

  function hasActionSink() {
    var hasRedux = Boolean(MD3E.MotionEngine && typeof MD3E.MotionEngine.getReduxStore === 'function' && MD3E.MotionEngine.getReduxStore());
    return hasRedux || typeof window.__MD3E_ON_MENU_CLICK__ === 'function';
  }

  function hookChannelPopupMenu() {
    if (typeof window === 'undefined' || !window.channel || typeof window.channel.call !== 'function') {
      return false;
    }
    if (window.channel.__md3ePopupMenuHooked) return true;

    var origCall = window.channel.call;
    window.channel.__md3ePopupMenuHooked = true;
    window.channel.call = function (name, cb, args) {
      if (name === 'winhelper.popupMenu') {
        var list = Array.isArray(args) ? args : [];
        var payload = list[0];
        var appMode = list[1];
        var isMainMode = (appMode === undefined || appMode === null || appMode === 0 || appMode === '0');
        if (isMainMode && payload && typeof payload.content === 'string') {
          var items = parseMenuContent(payload.content);
          if (items.length > 0 && !hasPushMenuPrefix(items) && hasActionSink()) {
            var vw = window.innerWidth || 1280;
            var vh = window.innerHeight || 720;
            var x = hasPointerPos ? lastX : Math.round(vw / 2);
            var y = hasPointerPos ? lastY : Math.round(vh / 2);
            if (Date.now() < suppressedUntil && isMatchingTrigger(lastPointerTarget, x, y, suppressedTrigger, suppressedPoint)) {
              if (typeof cb === 'function') {
                try {
                  cb();
                } catch (e) {}
              }
              return;
            }
            openMenu(items, x, y);
            if (typeof cb === 'function') {
              try {
                cb();
              } catch (e) {}
            }
            return;
          }
        }
      }
      return origCall.apply(window.channel, arguments);
    };
    return true;
  }

  function bindGlobalListeners() {
    function recordPointer(ev) {
      if (ev && ev.target) lastPointerTarget = ev.target;
      if (typeof ev.clientX === 'number' && typeof ev.clientY === 'number') {
        lastX = ev.clientX;
        lastY = ev.clientY;
        hasPointerPos = true;
      }
    }

    document.addEventListener('mousedown', function (ev) {
      recordPointer(ev);
      if (rootEl && ev.target && !rootEl.contains(ev.target)) {
        if (ev.button === 0 && isMatchingTrigger(ev.target, ev.clientX, ev.clientY, activeTriggerAnchor, activeTriggerPoint)) {
          suppressedTrigger = activeTriggerAnchor;
          suppressedPoint = activeTriggerPoint;
          suppressedUntil = Date.now() + 450;
        }
        closeMenu();
      }
    }, true);

    document.addEventListener('click', function (ev) {
      if (ev.button !== 0 || Date.now() >= suppressedUntil) return;
      if (isMatchingTrigger(ev.target, ev.clientX, ev.clientY, suppressedTrigger, suppressedPoint)) {
        if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
        ev.stopPropagation();
        ev.preventDefault();
        suppressedUntil = 0;
        suppressedTrigger = null;
        suppressedPoint = null;
      }
    }, true);

    document.addEventListener('contextmenu', function (ev) {
      recordPointer(ev);
    }, true);

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && rootEl) {
        closeMenu();
      }
    }, true);

    document.addEventListener('wheel', function (ev) {
      if (!rootEl || !ev.target || !ev.target.closest) return;
      if (!ev.target.closest('.md3e-ctx-menu, .md3e-ctx-submenu')) {
        closeMenu();
      }
    }, { passive: true, capture: true });

    window.addEventListener('blur', function () {
      if (rootEl) closeMenu(true);
    });

    window.addEventListener('resize', function () {
      if (rootEl) closeMenu(true);
    }, { passive: true });
  }

  function start() {
    if (started) return;
    started = true;
    bindGlobalListeners();
    if (!hookChannelPopupMenu()) {
      var attempts = 0;
      hookTimer = setInterval(function () {
        attempts++;
        if (hookChannelPopupMenu() || attempts >= 25) {
          clearInterval(hookTimer);
          hookTimer = null;
        }
      }, 400);
    }
  }

  return {
    start: start,
    openMenu: openMenu,
    closeMenu: closeMenu,
    isOpen: function () { return Boolean(rootEl); },
    parseMenuContent: parseMenuContent,
    executeMenuAction: executeMenuAction
  };
})();

  // === studio-ui.js ===
/* ==========================================================================
   MD3E Expressive Glass Control Center — Drawer, Nav Trigger, Quick Config & Toast
   ========================================================================== */

MD3E.StudioUI = (function () {
  var activeTab = 'bg';
  var panelEl = null;
  var btnEl = null;
  var quickConfigEl = null;
  var toastEl = null;
  var toastTimer = null;
  var conflictDetected = false;
  var isSelfConfigWrite = false;
  var navObsAttached = false;
  var fileInputEl = null;
  var importInputEl = null;
  var REPO_URL = 'https://github.com/nicochanyo/betterncm-md3e-glass-theme';
  var ISSUES_URL = 'https://github.com/nicochanyo/betterncm-md3e-glass-theme/issues';

  function openExternalUrl(url) {
    if (!url) return;
    try {
      if (typeof betterncm !== 'undefined' && betterncm && betterncm.ncm && typeof betterncm.ncm.openUrl === 'function') {
        betterncm.ncm.openUrl(url);
        return;
      }
    } catch (e) {}
    try {
      if (typeof window !== 'undefined' && typeof window.open === 'function') {
        window.open(url, '_blank', 'noopener');
      }
    } catch (e) {}
  }

  function t(key, params) {
    return (MD3E.I18n && typeof MD3E.I18n.t === 'function') ? MD3E.I18n.t(key, params) : String(key);
  }

  function setConfigFromUi(patch) {
    isSelfConfigWrite = true;
    try {
      MD3E.Config.set(patch);
    } finally {
      isSelfConfigWrite = false;
    }
  }

  var PALETTE_ICON_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"/>' +
    '<circle cx="13.5" cy="6.5" r=".8" fill="currentColor"/>' +
    '<circle cx="17.5" cy="10.5" r=".8" fill="currentColor"/>' +
    '<circle cx="6.5" cy="12.5" r=".8" fill="currentColor"/>' +
    '<circle cx="8.5" cy="7.5" r=".8" fill="currentColor"/>' +
    '</svg>';

  var RESET_ICON_SVG =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/>' +
    '<path d="M3 3v5h5"/>' +
    '</svg>';

  var RESET_SM_ICON_SVG =
    '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/>' +
    '<path d="M3 3v5h5"/>' +
    '</svg>';

  var SECTION_RESET_MAP = {
    'bg-source': { labelKey: 'section.bg-source', keys: ['bgMode', 'bgCustomId', 'bgUrl'] },
    'bg-aurora': { labelKey: 'section.bg-aurora', keys: ['auroraDynamic', 'auroraBrightness', 'auroraContrast', 'auroraSpeed', 'auroraFps'] },
    'bg-player': { labelKey: 'section.bg-player', keys: ['playerCustomBg', 'playerBgMode', 'playerBgBrightness', 'playerBgContrast', 'playerBgScrim'] },
    'bg-blur-scrim': { labelKey: 'section.bg-blur-scrim', keys: ['bgBlur', 'bgScrimOpacity', 'bgScrimStyle', 'bgBrightness', 'bgSaturate'] },
    'bg-display': { labelKey: 'section.bg-display', keys: ['bgFit', 'bgPosition', 'bgParallax', 'bgKenBurns'] },
    'color-appearance': { labelKey: 'section.color-appearance', keys: ['themeAppearance'] },
    'color-theme': { labelKey: 'section.color-theme', keys: ['colorSource', 'colorScheme'] },
    'color-presets': { labelKey: 'section.color-presets', keys: ['presetId', 'customSeedHex'] },
    'color-system': { labelKey: 'section.color-system', keys: ['nativeMenuTint'] },
    'glass-quality': { labelKey: 'section.glass-quality', keys: ['glassQuality'] },
    'glass-material': { labelKey: 'section.glass-material', keys: ['glassBlur', 'glassOpacity', 'glassRim', 'glassTint'] },
    'glass-sidebar': { labelKey: 'section.glass-sidebar', keys: ['sidebarCustomOpacity', 'sidebarOpacity', 'sidebarBrightness'] },
    'glass-corner': { labelKey: 'section.glass-corner', keys: ['cornerStyle'] },
    'glass-layout': { labelKey: 'section.glass-layout', keys: ['perfBoost', 'floatingPlaybar', 'vinylGlass', 'lyricBlur', 'lyricShadow', 'lyricAmllTtml', 'lyricDuetAlign', 'lyricBgVocals', 'lyricRomaji', 'filmGrain', 'hideLogo'] },
    'motion-intensity': { labelKey: 'section.motion-intensity', keys: ['motionIntensity'] },
    'motion-effects': { labelKey: 'section.motion-effects', keys: ['enableFlowProgress', 'enableShapeMorph', 'enableSlidingPill', 'enableGlare', 'enableRipple'] }
  };

  var CLOSE_ICON_SVG =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">' +
    '<path d="M18 6L6 18M6 6l12 12"/>' +
    '</svg>';

  var WARN_ICON_SVG =
    '<svg class="md3e-banner-warn-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    '<circle cx="12" cy="12" r="10"/>' +
    '<line x1="12" y1="8" x2="12" y2="12"/>' +
    '<line x1="12" y1="16" x2="12.01" y2="16"/>' +
    '</svg>';

  function showToast(message) {
    if (!toastEl || !document.body.contains(toastEl)) {
      toastEl = document.getElementById('md3e-toast');
      if (!toastEl) {
        toastEl = document.createElement('div');
        toastEl.id = 'md3e-toast';
        document.body.appendChild(toastEl);
      }
    }
    toastEl.textContent = message;
    toastEl.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.remove('is-visible');
    }, 2400);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function calcSliderPct(val, min, max) {
    var span = Number(max) - Number(min);
    if (!span || span <= 0) return '0';
    var pct = ((Number(val) - Number(min)) / span) * 100;
    pct = Math.min(100, Math.max(0, pct));
    return pct.toFixed(1);
  }

  function makeSlider(id, label, min, max, step, val, unit) {
    var pct = calcSliderPct(val, min, max);
    return (
      '<div class="md3e-slider-row">' +
        '<div class="md3e-slider-head">' +
          '<span>' + escapeHtml(label) + '</span>' +
          '<span class="md3e-slider-val" data-val-for="' + id + '">' + val + (unit || '') + '</span>' +
        '</div>' +
        '<input class="md3e-range" type="range" data-cfg="' + id + '" data-unit="' + (unit || '') + '" min="' + min + '" max="' + max + '" step="' + (step || 1) + '" value="' + val + '" style="--md3e-pct:' + pct + '%">' +
      '</div>'
    );
  }

  function makeSwitch(id, label, desc, checked) {
    return (
      '<div class="md3e-switch-row">' +
        '<div>' +
          '<div class="md3e-switch-label">' + escapeHtml(label) + '</div>' +
          (desc ? '<div class="md3e-switch-desc">' + escapeHtml(desc) + '</div>' : '') +
        '</div>' +
        '<input class="md3e-switch" type="checkbox" data-cfg="' + id + '"' + (checked ? ' checked' : '') + '>' +
      '</div>'
    );
  }

  function makeSegGroup(key, options, current) {
    return (
      '<div class="md3e-seg-row">' +
        options.map(function (opt) {
          var cls = 'md3e-seg-btn' + (opt.value === current ? ' is-active' : '');
          return '<button type="button" class="' + cls + '" data-seg="' + key + '" data-value="' + opt.value + '">' + escapeHtml(opt.label) + '</button>';
        }).join('') +
      '</div>'
    );
  }

  function makeCardTitle(title, sectionId) {
    var resetBtn = sectionId
      ? '<button type="button" class="md3e-section-reset" data-reset-section="' + sectionId + '" title="' + escapeHtml(t('section.resetTitle', { name: title })) + '">' + RESET_SM_ICON_SVG + '<span>' + escapeHtml(t('section.reset')) + '</span></button>'
      : '';
    return '<div class="md3e-card-title"><span>' + escapeHtml(title) + '</span>' + resetBtn + '</div>';
  }

  function syncConditionalSections() {
    if (!panelEl) return;
    var cfg = MD3E.Config.get();
    var customPanel = panelEl.querySelector('#md3e-bg-custom-panel');
    var urlPanel = panelEl.querySelector('#md3e-bg-url-panel');
    var customColorRow = panelEl.querySelector('#md3e-custom-color-row');
    var auroraMotionWrap = panelEl.querySelector('#md3e-aurora-motion-wrap');
    if (customPanel) customPanel.classList.toggle('is-hidden', cfg.bgMode !== 'custom');
    if (urlPanel) urlPanel.classList.toggle('is-hidden', cfg.bgMode !== 'url');
    if (customColorRow) customColorRow.classList.toggle('is-active', cfg.colorSource === 'custom');
    if (auroraMotionWrap) auroraMotionWrap.classList.toggle('is-disabled', !cfg.auroraDynamic);
  }

  function openWallpaperPicker() {
    if (!fileInputEl) {
      fileInputEl = document.createElement('input');
      fileInputEl.type = 'file';
      fileInputEl.accept = 'image/*';
      fileInputEl.style.display = 'none';
      document.body.appendChild(fileInputEl);
      fileInputEl.addEventListener('change', function () {
        if (fileInputEl.files && fileInputEl.files.length) {
          handleFiles(fileInputEl.files);
          fileInputEl.value = '';
        }
      });
    }
    fileInputEl.click();
  }

  function updatePreviewBox() {
    if (!panelEl || !panelEl.classList.contains('is-open')) return;
    var previewImg = panelEl.querySelector('.md3e-bg-preview-img');
    var previewScrim = panelEl.querySelector('.md3e-bg-preview-scrim');
    var previewChip = panelEl.querySelector('#md3e-preview-status');
    if (!previewImg || !previewScrim) return;

    var cfg = MD3E.Config.get();
    var url = MD3E.BgManager.getCurrentUrl();
    if (url) {
      previewImg.style.backgroundImage = 'url("' + url.replace(/"/g, '\\"') + '")';
      previewImg.style.filter = '';
    } else {
      previewImg.style.backgroundImage =
        'radial-gradient(circle at 25% 30%, rgba(var(--md3e-primary-rgb), 0.72), transparent 60%),' +
        'radial-gradient(circle at 80% 75%, rgba(var(--md3e-tertiary-rgb), 0.60), transparent 60%)';
      var aurBriRatio = ((cfg.auroraBrightness != null ? cfg.auroraBrightness : 100) / 100).toFixed(2);
      var aurConRatio = ((cfg.auroraContrast != null ? cfg.auroraContrast : 100) / 100).toFixed(2);
      previewImg.style.filter = 'brightness(' + aurBriRatio + ') contrast(' + aurConRatio + ')';
    }

    var alpha = (cfg.bgScrimOpacity / 100).toFixed(2);
    if (cfg.bgScrimStyle === 'solid') {
      previewScrim.style.background = 'rgba(6, 8, 14, ' + alpha + ')';
    } else if (cfg.bgScrimStyle === 'tonal') {
      previewScrim.style.background = 'linear-gradient(145deg, rgba(var(--md3e-surface-lowest-rgb), ' + alpha + '), rgba(var(--md3e-primary-container-rgb), ' + alpha + '))';
    } else {
      previewScrim.style.background = 'radial-gradient(ellipse at center, rgba(6,8,14,' + (cfg.bgScrimOpacity * 0.55 / 100).toFixed(2) + ') 0%, rgba(6,8,14,' + Math.min(0.95, cfg.bgScrimOpacity * 1.25 / 100).toFixed(2) + ') 100%)';
    }

    if (previewChip) {
      if (url) {
        previewChip.textContent = t('bg.previewStatusImage', { blur: cfg.bgBlur, scrim: cfg.bgScrimOpacity });
      } else {
        var aurBri = cfg.auroraBrightness != null ? cfg.auroraBrightness : 100;
        var aurSpd = cfg.auroraSpeed != null ? cfg.auroraSpeed : 100;
        var aurFps = cfg.auroraFps != null ? cfg.auroraFps : 24;
        var detail = cfg.auroraDynamic ? (aurSpd + '% · ' + aurFps + ' FPS') : t('bg.previewStatic');
        previewChip.textContent = t('bg.previewStatusAurora', { brightness: aurBri, detail: detail });
      }
    }
  }

  async function renderGallery() {
    if (!panelEl) return;
    var grid = panelEl.querySelector('#md3e-gallery-grid');
    if (!grid) return;
    var cfg = MD3E.Config.get();
    var gallery = MD3E.BgManager.loadGalleryMeta();
    if (!gallery.length) {
      grid.innerHTML = '<div class="md3e-gallery-empty">' + escapeHtml(t('bg.galleryEmpty')) + '</div>';
      return;
    }

    grid.innerHTML = '';
    for (var i = 0; i < gallery.length; i++) {
      (function (item) {
        var el = document.createElement('div');
        el.className = 'md3e-gallery-item' + (cfg.bgMode === 'custom' && cfg.bgCustomId === item.id ? ' is-active' : '');
        el.title = item.name;
        var del = document.createElement('button');
        del.type = 'button';
        del.className = 'md3e-gallery-del';
        del.textContent = '×';
        del.title = t('bg.removeImgTitle');
        del.addEventListener('click', async function (ev) {
          ev.stopPropagation();
          var remaining = await MD3E.BgManager.removeWallpaper(item.id);
          if (MD3E.Config.get().bgCustomId === item.id) {
            MD3E.Config.set({
              bgCustomId: remaining.length ? remaining[0].id : '',
              bgMode: remaining.length ? 'custom' : 'aurora'
            });
          }
          await renderGallery();
          syncConditionalSections();
          updatePreviewBox();
          showToast(t('toast.removedImg'));
        });
        el.appendChild(del);

        el.addEventListener('click', function () {
          MD3E.Config.set({ bgMode: 'custom', bgCustomId: item.id });
          renderGallery();
          updatePreviewBox();
        });

        grid.appendChild(el);
        MD3E.BgManager.resolveWallpaperBlobUrl(item).then(function (blobUrl) {
          if (blobUrl) el.style.backgroundImage = 'url("' + blobUrl + '")';
        });
      })(gallery[i]);
    }
  }

  function renderPanelContent() {
    if (!panelEl) return;
    var cfg = MD3E.Config.get();

    var conflictHtml = conflictDetected
      ? '<div class="md3e-banner-warn">' + WARN_ICON_SVG + '<div>' + t('studio.conflictBanner') + '</div></div>'
      : '';

    var presetHtml = MD3E.ColorEngine.PRESETS.map(function (p) {
      var active = cfg.colorSource === 'preset' && cfg.presetId === p.id;
      return (
        '<button type="button" class="md3e-preset-card' + (active ? ' is-active' : '') + '" data-preset="' + p.id + '">' +
          '<span class="md3e-preset-swatch" style="background:linear-gradient(135deg,' + p.hex + ',' + p.tertiaryHex + ')"></span>' +
          '<span class="md3e-preset-name">' + escapeHtml(t('preset.' + p.id)) + '</span>' +
        '</button>'
      );
    }).join('');

    var html =
      '<div class="md3e-studio-header">' +
        '<div class="md3e-studio-brand">' +
          '<div class="md3e-studio-logo">' + PALETTE_ICON_SVG + '</div>' +
          '<div>' +
            '<div class="md3e-studio-title">' + escapeHtml(t('studio.title')) + '</div>' +
            '<div class="md3e-studio-subtitle">' + escapeHtml(t('studio.subtitle')) + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="md3e-studio-header-actions">' +
          '<button type="button" class="md3e-icon-btn" id="md3e-reset-btn" title="' + escapeHtml(t('studio.resetAll')) + '">' + RESET_ICON_SVG + '</button>' +
          '<button type="button" class="md3e-icon-btn" id="md3e-close-btn" title="' + escapeHtml(t('studio.close')) + '">' + CLOSE_ICON_SVG + '</button>' +
        '</div>' +
      '</div>' +

      '<div class="md3e-studio-tabs">' +
        '<button type="button" class="md3e-tab-btn' + (activeTab === 'bg' ? ' is-active' : '') + '" data-tab="bg">' + escapeHtml(t('tab.bg')) + '</button>' +
        '<button type="button" class="md3e-tab-btn' + (activeTab === 'color' ? ' is-active' : '') + '" data-tab="color">' + escapeHtml(t('tab.color')) + '</button>' +
        '<button type="button" class="md3e-tab-btn' + (activeTab === 'glass' ? ' is-active' : '') + '" data-tab="glass">' + escapeHtml(t('tab.glass')) + '</button>' +
        '<button type="button" class="md3e-tab-btn' + (activeTab === 'motion' ? ' is-active' : '') + '" data-tab="motion">' + escapeHtml(t('tab.motion')) + '</button>' +
      '</div>' +

      '<div class="md3e-studio-body">' +
        conflictHtml +

        /* ---------------- TAB 1 ---------------- */
        '<div class="md3e-tab-pane' + (activeTab === 'bg' ? ' is-active' : '') + '" data-pane="bg">' +
          '<div class="md3e-bg-preview-box">' +
            '<div class="md3e-bg-preview-img"></div>' +
            '<div class="md3e-bg-preview-scrim"></div>' +
            '<div class="md3e-bg-preview-mock">' +
              '<span class="md3e-bg-preview-chip">' + escapeHtml(t('bg.previewChip')) + '</span>' +
              '<span class="md3e-bg-preview-chip" id="md3e-preview-status"></span>' +
            '</div>' +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.bg-source'), 'bg-source') +
            makeSegGroup('bgMode', [
              { value: 'custom', label: t('bg.modeCustom') },
              { value: 'cover', label: t('bg.modeCover') },
              { value: 'aurora', label: t('bg.modeAurora') },
              { value: 'url', label: t('bg.modeUrl') }
            ], cfg.bgMode) +
            '<div class="md3e-subpanel" id="md3e-bg-custom-panel">' +
              '<div class="md3e-dropzone" id="md3e-dropzone">' +
                '<div class="md3e-dropzone-title">' + escapeHtml(t('bg.dropzoneTitle')) + '</div>' +
                '<div class="md3e-dropzone-hint">' + escapeHtml(t('bg.dropzoneHint')) + '</div>' +
              '</div>' +
              '<div class="md3e-gallery-grid" id="md3e-gallery-grid"></div>' +
            '</div>' +
            '<div class="md3e-subpanel" id="md3e-bg-url-panel">' +
              '<div class="md3e-input-row">' +
                '<input class="md3e-input" id="md3e-url-input" type="text" placeholder="' + escapeHtml(t('bg.urlPlaceholder')) + '" value="' + escapeHtml(cfg.bgUrl) + '">' +
                '<button type="button" class="md3e-btn md3e-btn-primary" id="md3e-url-apply">' + escapeHtml(t('bg.apply')) + '</button>' +
              '</div>' +
            '</div>' +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.bg-aurora'), 'bg-aurora') +
            '<div class="md3e-switch-list" style="margin-bottom:8px;">' +
              makeSwitch('auroraDynamic', t('bg.auroraDynamic'), t('bg.auroraDynamicDesc'), cfg.auroraDynamic) +
            '</div>' +
            makeSlider('auroraBrightness', t('bg.auroraBrightness'), 40, 160, 1, cfg.auroraBrightness, '%') +
            makeSlider('auroraContrast', t('bg.auroraContrast'), 50, 160, 1, cfg.auroraContrast != null ? cfg.auroraContrast : 100, '%') +
            '<div class="md3e-slider-group" id="md3e-aurora-motion-wrap">' +
              makeSlider('auroraSpeed', t('bg.auroraSpeed'), 20, 300, 10, cfg.auroraSpeed, '%') +
              makeSlider('auroraFps', t('bg.auroraFps'), 10, 60, 1, cfg.auroraFps, ' FPS') +
            '</div>' +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.bg-player'), 'bg-player') +
            '<div class="md3e-switch-list" style="margin-bottom:10px;">' +
              makeSwitch('playerCustomBg', t('bg.playerCustomBg'), t('bg.playerCustomBgDesc'), cfg.playerCustomBg !== false) +
            '</div>' +
            '<div class="md3e-field-block" style="margin-top:0;">' +
              '<div class="md3e-field-label" style="margin-top:0;">' + escapeHtml(t('bg.playerBgMode')) + '</div>' +
              makeSegGroup('playerBgMode', [
                { value: 'cover-mesh', label: t('bg.playerCoverMesh') },
                { value: 'theme-bg', label: t('bg.playerThemeBg') }
              ], cfg.playerBgMode) +
            '</div>' +
            makeSlider('playerBgBrightness', t('bg.playerBgBrightness'), 40, 160, 1, cfg.playerBgBrightness, '%') +
            makeSlider('playerBgContrast', t('bg.playerBgContrast'), 50, 160, 1, cfg.playerBgContrast != null ? cfg.playerBgContrast : 100, '%') +
            makeSlider('playerBgScrim', t('bg.playerBgScrim'), 0, 85, 1, cfg.playerBgScrim, '%') +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.bg-blur-scrim'), 'bg-blur-scrim') +
            makeSlider('bgBlur', t('bg.blurRadius'), 0, 60, 1, cfg.bgBlur, 'px') +
            makeSlider('bgScrimOpacity', t('bg.scrimOpacity'), 0, 90, 1, cfg.bgScrimOpacity, '%') +
            '<div class="md3e-field-block">' +
              '<div class="md3e-field-label">' + escapeHtml(t('bg.scrimStyle')) + '</div>' +
              makeSegGroup('bgScrimStyle', [
                { value: 'vignette', label: t('bg.scrimVignette') },
                { value: 'tonal', label: t('bg.scrimTonal') },
                { value: 'solid', label: t('bg.scrimSolid') }
              ], cfg.bgScrimStyle) +
            '</div>' +
            makeSlider('bgBrightness', t('bg.brightness'), 30, 130, 1, cfg.bgBrightness, '%') +
            makeSlider('bgSaturate', t('bg.saturate'), 50, 180, 1, cfg.bgSaturate, '%') +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.bg-display'), 'bg-display') +
            '<div class="md3e-field-block">' +
              '<div class="md3e-field-label">' + escapeHtml(t('bg.fit')) + '</div>' +
              makeSegGroup('bgFit', [
                { value: 'cover', label: t('bg.fitCover') },
                { value: 'contain', label: t('bg.fitContain') }
              ], cfg.bgFit) +
            '</div>' +
            '<div class="md3e-field-block">' +
              '<div class="md3e-field-label">' + escapeHtml(t('bg.position')) + '</div>' +
              makeSegGroup('bgPosition', [
                { value: 'top', label: t('bg.posTop') },
                { value: 'center', label: t('bg.posCenter') },
                { value: 'bottom', label: t('bg.posBottom') }
              ], cfg.bgPosition) +
            '</div>' +
            '<div class="md3e-switch-list">' +
              makeSwitch('bgParallax', t('bg.parallax'), t('bg.parallaxDesc'), cfg.bgParallax) +
              makeSwitch('bgKenBurns', t('bg.kenBurns'), t('bg.kenBurnsDesc'), cfg.bgKenBurns) +
            '</div>' +
          '</div>' +
        '</div>' +

        /* ---------------- TAB 2 ---------------- */
        '<div class="md3e-tab-pane' + (activeTab === 'color' ? ' is-active' : '') + '" data-pane="color">' +
          '<div class="md3e-card">' +
            makeCardTitle(t('section.color-appearance'), 'color-appearance') +
            makeSegGroup('themeAppearance', [
              { value: 'auto', label: t('color.modeAuto') },
              { value: 'dark', label: t('color.modeDark') },
              { value: 'light', label: t('color.modeLight') }
            ], cfg.themeAppearance) +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.color-theme'), 'color-theme') +
            '<div class="md3e-field-block" style="margin-top:0;">' +
              '<div class="md3e-field-label" style="margin-top:0;">' + escapeHtml(t('color.source')) + '</div>' +
              makeSegGroup('colorSource', [
                { value: 'cover', label: t('color.sourceCover') },
                { value: 'wallpaper', label: t('color.sourceWallpaper') },
                { value: 'preset', label: t('color.sourcePreset') },
                { value: 'custom', label: t('color.sourceCustom') }
              ], cfg.colorSource) +
            '</div>' +
            '<div class="md3e-field-block">' +
              '<div class="md3e-field-label">' + escapeHtml(t('color.scheme')) + '</div>' +
              makeSegGroup('colorScheme', [
                { value: 'expressive', label: t('color.schemeExpressive') },
                { value: 'vibrant', label: t('color.schemeVibrant') },
                { value: 'tonal-spot', label: t('color.schemeTonal') },
                { value: 'fidelity', label: t('color.schemeFidelity') }
              ], cfg.colorScheme) +
            '</div>' +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.color-presets'), 'color-presets') +
            '<div class="md3e-preset-grid">' + presetHtml + '</div>' +
            '<div class="md3e-color-picker-row" id="md3e-custom-color-row">' +
              '<span class="md3e-color-picker-label">' + escapeHtml(t('color.customSeed')) + '</span>' +
              '<div class="md3e-color-picker-controls">' +
                '<input type="color" class="md3e-color-input" id="md3e-custom-color" value="' + escapeHtml(cfg.customSeedHex) + '">' +
                '<span class="md3e-color-hex" id="md3e-custom-color-hex">' + escapeHtml(cfg.customSeedHex) + '</span>' +
              '</div>' +
            '</div>' +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.color-system'), 'color-system') +
            '<div class="md3e-switch-list">' +
              makeSwitch('nativeMenuTint', t('color.nativeMenuTint'), t('color.nativeMenuTintDesc'), cfg.nativeMenuTint) +
            '</div>' +
          '</div>' +
        '</div>' +

        /* ---------------- TAB 3 ---------------- */
        '<div class="md3e-tab-pane' + (activeTab === 'glass' ? ' is-active' : '') + '" data-pane="glass">' +
          '<div class="md3e-card">' +
            makeCardTitle(t('section.glass-quality'), 'glass-quality') +
            makeSegGroup('glassQuality', [
              { value: 'ultra-fast', label: t('glass.qualityFast') },
              { value: 'balanced', label: t('glass.qualityBalanced') },
              { value: 'deep-frost', label: t('glass.qualityDeep') }
            ], cfg.glassQuality) +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.glass-material'), 'glass-material') +
            makeSlider('glassBlur', t('glass.blur'), 0, 28, 1, cfg.glassBlur, 'px') +
            makeSlider('glassOpacity', t('glass.opacity'), 10, 92, 1, cfg.glassOpacity, '%') +
            makeSlider('glassRim', t('glass.rim'), 0, 100, 1, cfg.glassRim, '%') +
            makeSlider('glassTint', t('glass.tint'), 0, 50, 1, cfg.glassTint, '%') +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.glass-sidebar'), 'glass-sidebar') +
            makeSlider('sidebarCustomOpacity', t('glass.sidebarCustomOpacity'), 0, 85, 1, cfg.sidebarCustomOpacity, '%') +
            makeSlider('sidebarOpacity', t('glass.sidebarOpacity'), 0, 80, 1, cfg.sidebarOpacity, '%') +
            makeSlider('sidebarBrightness', t('glass.sidebarBrightness'), 50, 150, 1, cfg.sidebarBrightness, '%') +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.glass-corner'), 'glass-corner') +
            makeSegGroup('cornerStyle', [
              { value: 'compact', label: t('glass.cornerCompact') },
              { value: 'expressive', label: t('glass.cornerExpressive') },
              { value: 'ultra', label: t('glass.cornerUltra') }
            ], cfg.cornerStyle) +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.glass-layout'), 'glass-layout') +
            '<div class="md3e-switch-list">' +
              makeSwitch('perfBoost', t('glass.perfBoost'), t('glass.perfBoostDesc'), cfg.perfBoost) +
              makeSwitch('floatingPlaybar', t('glass.floatingPlaybar'), t('glass.floatingPlaybarDesc'), cfg.floatingPlaybar) +
              makeSwitch('vinylGlass', t('glass.vinylGlass'), t('glass.vinylGlassDesc'), cfg.vinylGlass) +
              makeSwitch('lyricBlur', t('glass.lyricBlur'), t('glass.lyricBlurDesc'), cfg.lyricBlur) +
              makeSwitch('lyricShadow', t('glass.lyricShadow'), t('glass.lyricShadowDesc'), cfg.lyricShadow !== false) +
              makeSwitch('lyricAmllTtml', t('stagePanel.amllTtml'), t('stagePanel.amllTtmlDesc'), cfg.lyricAmllTtml) +
              makeSwitch('lyricDuetAlign', t('stagePanel.duetAlign'), t('stagePanel.duetAlignDesc'), cfg.lyricDuetAlign !== false) +
              makeSwitch('lyricBgVocals', t('stagePanel.bgVocals'), t('stagePanel.bgVocalsDesc'), cfg.lyricBgVocals !== false) +
              makeSwitch('lyricRomaji', t('stagePanel.romaji'), t('stagePanel.romajiDesc'), cfg.lyricRomaji) +
              makeSwitch('filmGrain', t('glass.filmGrain'), t('glass.filmGrainDesc'), cfg.filmGrain) +
              makeSwitch('hideLogo', t('glass.hideLogo'), t('glass.hideLogoDesc'), cfg.hideLogo) +
            '</div>' +
          '</div>' +
        '</div>' +

        /* ---------------- TAB 4 ---------------- */
        '<div class="md3e-tab-pane' + (activeTab === 'motion' ? ' is-active' : '') + '" data-pane="motion">' +
          '<div class="md3e-card">' +
            makeCardTitle(t('section.motion-intensity'), 'motion-intensity') +
            makeSegGroup('motionIntensity', [
              { value: 'expressive', label: t('motion.intensityExpressive') },
              { value: 'balanced', label: t('motion.intensityBalanced') },
              { value: 'reduced', label: t('motion.intensityReduced') }
            ], cfg.motionIntensity) +
          '</div>' +

          '<div class="md3e-card">' +
            makeCardTitle(t('section.motion-effects'), 'motion-effects') +
            '<div class="md3e-switch-list">' +
              makeSwitch('enableFlowProgress', t('motion.flowProgress'), t('motion.flowProgressDesc'), cfg.enableFlowProgress) +
              makeSwitch('enableShapeMorph', t('motion.shapeMorph'), t('motion.shapeMorphDesc'), cfg.enableShapeMorph) +
              makeSwitch('enableSlidingPill', t('motion.slidingPill'), t('motion.slidingPillDesc'), cfg.enableSlidingPill) +
              makeSwitch('enableGlare', t('motion.glare'), t('motion.glareDesc'), cfg.enableGlare) +
              makeSwitch('enableRipple', t('motion.ripple'), t('motion.rippleDesc'), cfg.enableRipple) +
            '</div>' +
          '</div>' +

          '<div class="md3e-card">' +
            '<div class="md3e-card-title"><span>' + escapeHtml(t('section.config-mgmt')) + '</span></div>' +
            '<div class="md3e-action-row">' +
              '<button type="button" class="md3e-btn" id="md3e-export-btn">' + escapeHtml(t('motion.exportBtn')) + '</button>' +
              '<button type="button" class="md3e-btn" id="md3e-import-btn">' + escapeHtml(t('motion.importBtn')) + '</button>' +
            '</div>' +
            '<div class="md3e-export-path-hint" id="md3e-export-path-hint" style="display:none;margin-top:8px;font-size:11px;line-height:1.45;opacity:0.78;word-break:break-all;user-select:text;"></div>' +
          '</div>' +
        '</div>' +
      '</div>';

    panelEl.innerHTML = html;
    bindPanelEvents();
    syncConditionalSections();
    updatePreviewBox();
    renderGallery();
  }

  async function handleFiles(fileList) {
    if (!fileList || !fileList.length) return;
    var file = fileList[0];
    if (!file.type || !file.type.startsWith('image/')) {
      showToast(t('toast.selectImageFile'));
      return;
    }
    try {
      var res = await MD3E.BgManager.saveWallpaperFile(file);
      MD3E.Config.set({
        bgMode: 'custom',
        bgCustomId: res.item.id
      });
      if (panelEl) {
        panelEl.querySelectorAll('[data-seg="bgMode"]').forEach(function (b) {
          b.classList.toggle('is-active', b.getAttribute('data-value') === 'custom');
        });
      }
      syncConditionalSections();
      await renderGallery();
      updatePreviewBox();
      showToast(t('toast.appliedLocalBg'));
    } catch (e) {
      console.error('[MD3E] Wallpaper upload error:', e);
      showToast(t('toast.bgLoadFailed'));
    }
  }

  function bindPanelEvents() {
    if (!panelEl) return;

    // Close & Reset
    var closeBtn = panelEl.querySelector('#md3e-close-btn');
    if (closeBtn) closeBtn.addEventListener('click', function () { togglePanel(false); });

    var resetBtn = panelEl.querySelector('#md3e-reset-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        MD3E.Config.reset();
        renderPanelContent();
        showToast(t('toast.resetAll'));
      });
    }

    // Per-section reset buttons
    panelEl.querySelectorAll('[data-reset-section]').forEach(function (secBtn) {
      secBtn.addEventListener('click', function () {
        var secId = secBtn.getAttribute('data-reset-section');
        var entry = SECTION_RESET_MAP[secId];
        if (!entry) return;
        var bodyEl = panelEl.querySelector('.md3e-studio-body');
        var prevScroll = bodyEl ? bodyEl.scrollTop : 0;
        MD3E.Config.resetKeys(entry.keys);
        renderPanelContent();
        var nextBodyEl = panelEl.querySelector('.md3e-studio-body');
        if (nextBodyEl) nextBodyEl.scrollTop = prevScroll;
        showToast(t('toast.resetSection', { name: t(entry.labelKey) }));
      });
    });

    // Tabs
    panelEl.querySelectorAll('[data-tab]').forEach(function (tabBtn) {
      tabBtn.addEventListener('click', function () {
        activeTab = tabBtn.getAttribute('data-tab');
        panelEl.querySelectorAll('[data-tab]').forEach(function (b) {
          b.classList.toggle('is-active', b.getAttribute('data-tab') === activeTab);
        });
        panelEl.querySelectorAll('[data-pane]').forEach(function (p) {
          p.classList.toggle('is-active', p.getAttribute('data-pane') === activeTab);
        });
        if (activeTab === 'bg') {
          updatePreviewBox();
        }
      });
    });

    // Segmented controls
    panelEl.querySelectorAll('[data-seg]').forEach(function (segBtn) {
      segBtn.addEventListener('click', function () {
        var key = segBtn.getAttribute('data-seg');
        var value = segBtn.getAttribute('data-value');
        var patch = {};
        patch[key] = value;
        if (key === 'playerBgMode') {
          patch.playerCustomBg = true;
          var playerCustomSw = panelEl.querySelector('.md3e-switch[data-cfg="playerCustomBg"]');
          if (playerCustomSw) playerCustomSw.checked = true;
        }
        setConfigFromUi(patch);
        panelEl.querySelectorAll('[data-seg="' + key + '"]').forEach(function (b) {
          b.classList.toggle('is-active', b.getAttribute('data-value') === value);
        });
        if (key === 'colorSource') {
          panelEl.querySelectorAll('[data-preset]').forEach(function (c) {
            c.classList.toggle('is-active', value === 'preset' && c.getAttribute('data-preset') === MD3E.Config.get().presetId);
          });
        }
        syncConditionalSections();
        updatePreviewBox();
        renderGallery();
      });
    });

    // Range sliders
    panelEl.querySelectorAll('.md3e-range[data-cfg]').forEach(function (range) {
      range.addEventListener('input', function () {
        var key = range.getAttribute('data-cfg');
        var unit = range.getAttribute('data-unit') || '';
        var num = Number(range.value);
        range.style.setProperty('--md3e-pct', calcSliderPct(num, Number(range.min), Number(range.max)) + '%');
        var valEl = panelEl.querySelector('[data-val-for="' + key + '"]');
        if (valEl) valEl.textContent = num + unit;
        var patch = {};
        patch[key] = num;
        setConfigFromUi(patch);
        updatePreviewBox();
      });
    });

    // Switches
    panelEl.querySelectorAll('.md3e-switch[data-cfg]').forEach(function (sw) {
      sw.addEventListener('change', function () {
        var key = sw.getAttribute('data-cfg');
        var patch = {};
        patch[key] = Boolean(sw.checked);
        setConfigFromUi(patch);
        syncConditionalSections();
        updatePreviewBox();
      });
    });

    // Presets
    panelEl.querySelectorAll('[data-preset]').forEach(function (card) {
      card.addEventListener('click', function () {
        var id = card.getAttribute('data-preset');
        setConfigFromUi({ colorSource: 'preset', presetId: id });
        panelEl.querySelectorAll('[data-preset]').forEach(function (c) {
          c.classList.toggle('is-active', c.getAttribute('data-preset') === id);
        });
        panelEl.querySelectorAll('[data-seg="colorSource"]').forEach(function (b) {
          b.classList.toggle('is-active', b.getAttribute('data-value') === 'preset');
        });
        syncConditionalSections();
      });
    });

    // Custom color picker
    var colorPicker = panelEl.querySelector('#md3e-custom-color');
    var colorHexEl = panelEl.querySelector('#md3e-custom-color-hex');
    if (colorPicker) {
      colorPicker.addEventListener('input', function () {
        setConfigFromUi({ colorSource: 'custom', customSeedHex: colorPicker.value });
        if (colorHexEl) colorHexEl.textContent = colorPicker.value;
        panelEl.querySelectorAll('[data-seg="colorSource"]').forEach(function (b) {
          b.classList.toggle('is-active', b.getAttribute('data-value') === 'custom');
        });
        panelEl.querySelectorAll('[data-preset]').forEach(function (c) {
          c.classList.remove('is-active');
        });
        syncConditionalSections();
      });
    }

    // URL wallpaper
    var urlApply = panelEl.querySelector('#md3e-url-apply');
    var urlInput = panelEl.querySelector('#md3e-url-input');
    if (urlApply && urlInput) {
      urlApply.addEventListener('click', function () {
        var u = urlInput.value.trim();
        if (!u) {
          showToast(t('toast.invalidUrl'));
          return;
        }
        setConfigFromUi({ bgMode: 'url', bgUrl: u });
        panelEl.querySelectorAll('[data-seg="bgMode"]').forEach(function (b) {
          b.classList.toggle('is-active', b.getAttribute('data-value') === 'url');
        });
        syncConditionalSections();
        updatePreviewBox();
        showToast(t('toast.appliedUrl'));
      });
    }

    // Dropzone & file input
    var dz = panelEl.querySelector('#md3e-dropzone');
    if (dz) {
      dz.addEventListener('click', openWallpaperPicker);

      dz.addEventListener('dragover', function (ev) {
        ev.preventDefault();
        dz.classList.add('is-dragover');
      });
      dz.addEventListener('dragleave', function () {
        dz.classList.remove('is-dragover');
      });
      dz.addEventListener('drop', function (ev) {
        ev.preventDefault();
        dz.classList.remove('is-dragover');
        if (ev.dataTransfer && ev.dataTransfer.files) {
          handleFiles(ev.dataTransfer.files);
        }
      });
    }

    // Export / Import JSON
    var exportBtn = panelEl.querySelector('#md3e-export-btn');
    if (exportBtn) {
      exportBtn.addEventListener('click', function () {
        var json = MD3E.Config.exportJson();
        exportConfigFile('md3e-glass-config.json', json);
      });
    }

    var importBtn = panelEl.querySelector('#md3e-import-btn');
    if (importBtn) {
      importBtn.addEventListener('click', function () {
        if (!importInputEl) {
          importInputEl = document.createElement('input');
          importInputEl.type = 'file';
          importInputEl.accept = '.json,application/json';
          importInputEl.style.display = 'none';
          document.body.appendChild(importInputEl);
          importInputEl.addEventListener('change', function () {
            var f = importInputEl.files && importInputEl.files[0];
            if (!f) return;
            var reader = new FileReader();
            reader.onload = function () {
              try {
                MD3E.Config.importJson(String(reader.result || '{}'));
                renderPanelContent();
                showToast(t('toast.imported'));
              } catch (e) {
                showToast(t('toast.importFailed'));
              }
            };
            reader.readAsText(f);
            importInputEl.value = '';
          });
        }
        importInputEl.click();
      });
    }
  }

  function showExportPathHint(savedPath) {
    if (!panelEl || !savedPath) return;
    var hintEl = panelEl.querySelector('#md3e-export-path-hint');
    if (!hintEl) return;
    hintEl.textContent = t('motion.exportPathHint', { path: savedPath });
    hintEl.style.display = 'block';
  }

  async function exportConfigFile(filename, text) {
    // 1. Native Save As dialog (Chromium 86+): lets the user choose exact directory & filename
    if (typeof window.showSaveFilePicker === 'function') {
      try {
        var handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{
            description: 'JSON Config',
            accept: { 'application/json': ['.json'] }
          }]
        });
        var writable = await handle.createWritable();
        await writable.write(text);
        await writable.close();
        var pickedName = (handle && handle.name) ? handle.name : filename;
        showExportPathHint(pickedName);
        showToast(t('toast.exportedFile', { filename: pickedName }));
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
    }

    // 2. BetterNCM native filesystem write: guaranteed real file on disk with visible full path
    var bncm = (typeof betterncm !== 'undefined' && betterncm) || window.betterncm;
    if (bncm && bncm.fs && typeof bncm.fs.writeFile === 'function') {
      try {
        var relDir = 'md3e-glass-theme';
        var relPath = relDir + '/' + filename;
        if (typeof bncm.fs.exists === 'function' && typeof bncm.fs.mkdir === 'function') {
          var dirExists = await bncm.fs.exists(relDir);
          if (!dirExists) {
            await bncm.fs.mkdir(relDir);
          }
        }
        await bncm.fs.writeFile(relPath, text);
        var fullPath = relPath;
        if (bncm.app && typeof bncm.app.getDataPath === 'function') {
          try {
            var baseDir = await bncm.app.getDataPath();
            if (baseDir) {
              var cleanBase = String(baseDir).replace(/[\\/]+$/, '');
              fullPath = cleanBase + '\\' + relDir + '\\' + filename;
            }
          } catch (dpErr) {}
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).catch(function () {});
        }
        showExportPathHint(fullPath);
        showToast(t('toast.exportedPath', { path: fullPath }));
        return;
      } catch (fsErr) {}
    }

    // 3. Fallback: mounted anchor download + clipboard copy
    downloadText(filename, text);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(function () {});
    }
  }

  function downloadText(filename, text) {
    var blob = new Blob([text], { type: 'application/json' });
    var a = document.createElement('a');
    var url = URL.createObjectURL(blob);
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      if (a.parentNode) a.parentNode.removeChild(a);
      URL.revokeObjectURL(url);
    }, 2000);
    showExportPathHint(filename);
    showToast(t('toast.exportedFile', { filename: filename }));
  }

  function ensurePanel() {
    if (!panelEl || !document.body.contains(panelEl)) {
      panelEl = document.getElementById('md3e-studio-panel');
      if (!panelEl) {
        panelEl = document.createElement('aside');
        panelEl.id = 'md3e-studio-panel';
        panelEl.className = 'md3e-glare-target';
        document.body.appendChild(panelEl);
      }
      renderPanelContent();
    }
    return panelEl;
  }

  function syncControlsFromConfig() {
    if (!panelEl || !MD3E.Config) return;
    var cfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
    panelEl.querySelectorAll('.md3e-switch[data-cfg]').forEach(function (sw) {
      var key = sw.getAttribute('data-cfg');
      sw.checked = Boolean(cfg[key]);
    });
    panelEl.querySelectorAll('[data-seg]').forEach(function (btn) {
      var key = btn.getAttribute('data-seg');
      var val = btn.getAttribute('data-value');
      btn.classList.toggle('is-active', String(cfg[key]) === String(val));
    });
    panelEl.querySelectorAll('.md3e-range[data-cfg]').forEach(function (range) {
      var key = range.getAttribute('data-cfg');
      if (document.activeElement === range || cfg[key] == null) return;
      var num = Number(cfg[key]);
      var unit = range.getAttribute('data-unit') || '';
      range.value = String(num);
      range.style.setProperty('--md3e-pct', calcSliderPct(num, Number(range.min), Number(range.max)) + '%');
      var valEl = panelEl.querySelector('[data-val-for="' + key + '"]');
      if (valEl) valEl.textContent = num + unit;
    });
    syncConditionalSections();
  }

  function togglePanel(forceOpen) {
    var panel = ensurePanel();
    var willOpen = typeof forceOpen === 'boolean' ? forceOpen : !panel.classList.contains('is-open');
    panel.classList.toggle('is-open', willOpen);
    if (btnEl) btnEl.classList.toggle('is-active', willOpen);
    if (willOpen) {
      syncControlsFromConfig();
      updatePreviewBox();
      renderGallery();
    }
  }

  function injectHeaderButton() {
    var nav = document.querySelector('#page_pc_main_nav');
    if (!nav) return false;
    var iconBar = nav.querySelector('[class*="IconBar_"]') || nav;
    var divider = iconBar.querySelector('[class*="Divider_"]');
    var winOps = iconBar.querySelector('[class*="WindowOpBarContainer_"]');
    var anchor = (divider && divider.parentElement === iconBar) ? divider : ((winOps && winOps.parentElement === iconBar) ? winOps : null);

    var wrap = document.getElementById('md3e-studio-btn-wrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'md3e-studio-btn-wrap';
      wrap.addEventListener('mousedown', function (e) { e.stopPropagation(); });
      wrap.addEventListener('dblclick', function (e) { e.stopPropagation(); });

      btnEl = document.createElement('button');
      btnEl.id = 'md3e-studio-btn';
      btnEl.type = 'button';
      btnEl.title = t('studio.navTooltip');
      btnEl.innerHTML = PALETTE_ICON_SVG;
      btnEl.addEventListener('click', function (e) {
        e.stopPropagation();
        togglePanel();
      });
      wrap.appendChild(btnEl);
    } else {
      btnEl = document.getElementById('md3e-studio-btn');
    }

    if (wrap.parentElement !== iconBar || (anchor && wrap.nextElementSibling !== anchor)) {
      iconBar.insertBefore(wrap, anchor);
    }
    if (!navObsAttached && typeof MutationObserver !== 'undefined') {
      navObsAttached = true;
      var navDebounce = null;
      var navObs = new MutationObserver(function (mutations) {
        if (document.getElementById('md3e-studio-btn-wrap')) return;
        for (var i = 0; i < mutations.length; i++) {
          var tNode = mutations[i].target;
          if (!tNode || !tNode.closest || !tNode.closest('#md3e-studio-btn-wrap')) {
            if (navDebounce === null) {
              navDebounce = setTimeout(function () {
                navDebounce = null;
                injectHeaderButton();
              }, 120);
            }
            return;
          }
        }
      });
      navObs.observe(nav, { childList: true, subtree: true });
    }
    return true;
  }

  function renderQuickConfigView(box) {
    if (!box) return;
    var cfg = MD3E.Config.get();
    var locales = (MD3E.I18n && MD3E.I18n.LOCALES) ? MD3E.I18n.LOCALES : [
      { id: 'zh-TW', label: '繁體中文' },
      { id: 'zh-CN', label: '简体中文' },
      { id: 'en', label: 'English' }
    ];
    var langButtons = locales.map(function (loc) {
      var active = cfg.language === loc.id;
      var style = active
        ? 'padding:10px 20px;border-radius:12px;border:1px solid rgb(var(--md3e-primary-rgb));background:rgb(var(--md3e-primary-rgb));color:var(--md3e-on-primary);font-size:15px;font-weight:600;cursor:pointer;line-height:1.3;'
        : 'padding:10px 20px;border-radius:12px;border:1px solid rgba(var(--md3e-specular-rgb),.20);background:rgba(var(--md3e-specular-rgb),.08);color:inherit;font-size:15px;font-weight:600;cursor:pointer;line-height:1.3;';
      return '<button type="button" data-qc-lang="' + loc.id + '" style="' + style + '">' + escapeHtml(loc.label) + '</button>';
    }).join('');

    box.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:18px;margin-bottom:22px;padding-bottom:18px;border-bottom:1px solid rgba(var(--md3e-specular-rgb),.12);">' +
        '<div style="min-width:0;">' +
          '<div style="font-size:22px;font-weight:700;line-height:1.3;">' + escapeHtml(t('qc.title')) + '</div>' +
          '<div style="font-size:14.5px;opacity:.78;margin-top:6px;line-height:1.5;">' + escapeHtml(t('qc.subtitle')) + '</div>' +
        '</div>' +
        '<button type="button" id="md3e-qc-open" style="padding:11px 22px;border-radius:12px;border:none;background:rgb(var(--md3e-primary-rgb));color:var(--md3e-on-primary);font-size:15px;font-weight:600;cursor:pointer;white-space:nowrap;flex-shrink:0;">' + escapeHtml(t('qc.openBtn')) + '</button>' +
      '</div>' +
      '<div style="padding:18px 20px;border-radius:16px;background:rgba(var(--md3e-specular-rgb),.05);border:1px solid rgba(var(--md3e-specular-rgb),.10);">' +
        '<div style="font-size:16px;font-weight:600;line-height:1.4;">' + escapeHtml(t('qc.langTitle')) + '</div>' +
        '<div style="font-size:14px;opacity:.74;margin-top:4px;margin-bottom:14px;line-height:1.45;">' + escapeHtml(t('qc.langDesc')) + '</div>' +
        '<div style="display:flex;gap:10px;flex-wrap:wrap;">' + langButtons + '</div>' +
      '</div>' +
      '<div style="margin-top:14px;padding:18px 20px;border-radius:16px;background:rgba(var(--md3e-specular-rgb),.05);border:1px solid rgba(var(--md3e-specular-rgb),.10);">' +
        '<div style="font-size:16px;font-weight:600;line-height:1.4;">' + escapeHtml(t('qc.linksTitle')) + '</div>' +
        '<div style="font-size:14px;opacity:.74;margin-top:4px;margin-bottom:14px;line-height:1.45;">' + escapeHtml(t('qc.linksDesc')) + '</div>' +
        '<div style="display:flex;gap:10px;flex-wrap:wrap;">' +
          '<button type="button" id="md3e-qc-repo" style="padding:10px 18px;border-radius:12px;border:1px solid rgba(var(--md3e-specular-rgb),.20);background:rgba(var(--md3e-specular-rgb),.08);color:inherit;font-size:14.5px;font-weight:600;cursor:pointer;line-height:1.3;">' + escapeHtml(t('qc.repoBtn')) + '</button>' +
          '<button type="button" id="md3e-qc-issues" style="padding:10px 18px;border-radius:12px;border:1px solid rgba(var(--md3e-primary-rgb),.45);background:rgba(var(--md3e-primary-rgb),.16);color:inherit;font-size:14.5px;font-weight:600;cursor:pointer;line-height:1.3;">' + escapeHtml(t('qc.issuesBtn')) + '</button>' +
        '</div>' +
      '</div>';

    var openBtn = box.querySelector('#md3e-qc-open');
    if (openBtn) {
      openBtn.addEventListener('click', function () {
        togglePanel(true);
      });
    }
    var repoBtn = box.querySelector('#md3e-qc-repo');
    if (repoBtn) {
      repoBtn.addEventListener('click', function () {
        openExternalUrl(REPO_URL);
      });
    }
    var issuesBtn = box.querySelector('#md3e-qc-issues');
    if (issuesBtn) {
      issuesBtn.addEventListener('click', function () {
        openExternalUrl(ISSUES_URL);
      });
    }
    var langBtns = box.querySelectorAll('[data-qc-lang]');
    for (var i = 0; i < langBtns.length; i++) {
      langBtns[i].addEventListener('click', function () {
        var nextLang = this.getAttribute('data-qc-lang');
        MD3E.Config.set({ language: nextLang });
        renderQuickConfigView(box);
      });
    }
  }

  function createQuickConfigView() {
    var box = document.createElement('div');
    box.className = 'md3e-qc-root';
    box.style.cssText = 'padding:26px 28px;font-family:"Segoe UI Variable Text","Segoe UI","Microsoft JhengHei",sans-serif;color:inherit;max-width:660px;font-size:15px;';
    quickConfigEl = box;
    renderQuickConfigView(box);
    return box;
  }

  function refreshLocale() {
    if (btnEl) {
      btnEl.title = t('studio.navTooltip');
    }
    if (quickConfigEl && quickConfigEl.isConnected !== false) {
      renderQuickConfigView(quickConfigEl);
    }
    if (panelEl) {
      var bodyEl = panelEl.querySelector('.md3e-studio-body');
      var prevScroll = bodyEl ? bodyEl.scrollTop : 0;
      renderPanelContent();
      var nextBodyEl = panelEl.querySelector('.md3e-studio-body');
      if (nextBodyEl) nextBodyEl.scrollTop = prevScroll;
    }
  }

  function start(opts) {
    conflictDetected = Boolean(opts && opts.hasMaterialYouConflict);

    // Lazy Control Center panel construction; inject header trigger cleanly when nav mounts
    if (!injectHeaderButton()) {
      var retry = setInterval(function () {
        if (injectHeaderButton()) clearInterval(retry);
      }, 250);
    }

    if (MD3E.Config && typeof MD3E.Config.subscribe === 'function') {
      MD3E.Config.subscribe(function () {
        if (isSelfConfigWrite) return;
        if (panelEl && panelEl.classList.contains('is-open')) {
          syncControlsFromConfig();
        }
      });
    }

    // Keyboard shortcuts & outside click
    window.addEventListener('keydown', function (ev) {
      if (ev.ctrlKey && ev.shiftKey && (ev.key === 'M' || ev.key === 'm')) {
        ev.preventDefault();
        togglePanel();
      } else if (ev.key === 'Escape' && panelEl && panelEl.classList.contains('is-open')) {
        togglePanel(false);
      }
    });

    document.addEventListener('mousedown', function (ev) {
      if (!panelEl || !panelEl.classList.contains('is-open')) return;
      if (panelEl.contains(ev.target)) return;
      if (btnEl && btnEl.contains(ev.target)) return;
      togglePanel(false);
    });

    // Clipboard image paste while Control Center is open
    window.addEventListener('paste', function (ev) {
      if (!panelEl || !panelEl.classList.contains('is-open')) return;
      var items = ev.clipboardData && ev.clipboardData.items;
      if (!items) return;
      for (var i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.indexOf('image/') === 0) {
          var blob = items[i].getAsFile();
          if (blob) handleFiles([blob]);
          break;
        }
      }
    });
  }

  return {
    start: start,
    togglePanel: togglePanel,
    updatePreviewBox: updatePreviewBox,
    showToast: showToast,
    createQuickConfigView: createQuickConfigView,
    refreshLocale: refreshLocale,
    setConflictDetected: function (flag) {
      if (Boolean(flag) !== conflictDetected) {
        conflictDetected = Boolean(flag);
        if (panelEl) renderPanelContent();
      }
    }
  };
})();

  // === main.js ===
/* ==========================================================================
   Main Entrypoint — Orchestrates MD3E Glass Theme Lifecycle & Compatibility
   ========================================================================== */

(function bootstrapMd3eGlass() {
  var cssBundle = "/* --- 00-tokens.css --- */\n/* ==========================================================================\n   MD3E Expressive Glass — Design Tokens & Physics Curves (Chromium 91 Safe)\n   ========================================================================== */\n\n@property --colorSecondary1_1 {\n  syntax: '<color>';\n  inherits: true;\n  initial-value: rgb(168, 140, 255);\n}\n\n@property --colorSecondary1_2 {\n  syntax: '<color>';\n  inherits: true;\n  initial-value: rgb(168, 140, 255);\n}\n\n:root,\nhtml.md3e-glass-active {\n  /* MD3E Expressive Spring & Effects Easing */\n  --md3e-ease-spring-fast: cubic-bezier(0.38, 1.28, 0.28, 1);\n  --md3e-ease-spring: cubic-bezier(0.34, 1.32, 0.26, 1);\n  --md3e-ease-spring-slow: cubic-bezier(0.28, 1.22, 0.22, 1);\n  --md3e-ease-effects: cubic-bezier(0.2, 0, 0, 1);\n  --md3e-ease-standard: cubic-bezier(0.2, 0, 0, 1);\n  --md3e-vinyl-motion-dur: 320ms;\n  --md3e-vinyl-motion-ease: ease;\n\n  /* Corner Radii (scaled dynamically by cornerStyle class) */\n  --md3e-radius-scale: 1;\n  --md3e-radius-xs: calc(8px * var(--md3e-radius-scale));\n  --md3e-radius-sm: calc(12px * var(--md3e-radius-scale));\n  --md3e-radius-md: calc(16px * var(--md3e-radius-scale));\n  --md3e-radius-lg: calc(22px * var(--md3e-radius-scale));\n  --md3e-radius-xl: calc(28px * var(--md3e-radius-scale));\n  --md3e-radius-pill: 9999px;\n\n  /* Dynamic MD3E Palette Defaults (overridden by color-engine.js) */\n  --md3e-primary-rgb: 168, 140, 255;\n  --md3e-primary: rgb(var(--md3e-primary-rgb));\n  --md3e-on-primary-rgb: 26, 16, 56;\n  --md3e-on-primary: rgb(var(--md3e-on-primary-rgb));\n  --md3e-primary-container-rgb: 74, 52, 138;\n  --md3e-primary-container: rgb(var(--md3e-primary-container-rgb));\n  --md3e-on-primary-container-rgb: 238, 228, 255;\n  --md3e-on-primary-container: rgb(var(--md3e-on-primary-container-rgb));\n\n  --md3e-secondary-rgb: 204, 188, 240;\n  --md3e-secondary: rgb(var(--md3e-secondary-rgb));\n  --md3e-tertiary-rgb: 247, 138, 198;\n  --md3e-tertiary: rgb(var(--md3e-tertiary-rgb));\n\n  --md3e-surface-rgb: 22, 20, 34;\n  --md3e-surface-lowest-rgb: 14, 12, 22;\n  --md3e-surface-high-rgb: 36, 33, 54;\n  --md3e-on-surface-rgb: 242, 239, 250;\n  --md3e-on-surface: rgb(var(--md3e-on-surface-rgb));\n  --md3e-on-surface-muted-rgb: 196, 190, 214;\n\n  /* Glassmorphism Parameters (live updated by config) */\n  --md3e-glass-blur: 10px;\n  --md3e-glass-blur-sm: 14px;\n  --md3e-glass-blur-md: 18px;\n  --md3e-glass-blur-lg: 24px;\n  --md3e-glass-blur-xl: 26px;\n  --md3e-glass-alpha: 0.52;\n  --md3e-glass-alpha-high: 0.68;\n  --md3e-glass-alpha-low: 0.30;\n  --md3e-glass-saturate: 1.15;\n  --md3e-glass-border-alpha: 0.032;\n  --md3e-glass-specular-alpha: 0.045;\n  --md3e-glass-tint-alpha: 0.16;\n  --md3e-specular-rgb: 255, 255, 255;\n\n  /* Background & Scrim Parameters */\n  --md3e-bg-blur: 14px;\n  --md3e-bg-brightness: 0.88;\n  --md3e-bg-saturate: 1.15;\n  --md3e-bg-overscale: 1.09;\n  --md3e-bg-fit: cover;\n  --md3e-bg-pos: center center;\n  --md3e-scrim-opacity: 0.46;\n  --md3e-scrim-rgb: 6, 8, 14;\n\n  /* Derived Glass Composite Surfaces */\n  --md3e-glass-bg: rgba(var(--md3e-surface-rgb), var(--md3e-glass-alpha));\n  --md3e-glass-bg-high: rgba(var(--md3e-surface-high-rgb), var(--md3e-glass-alpha-high));\n  --md3e-glass-bg-low: rgba(var(--md3e-surface-rgb), var(--md3e-glass-alpha-low));\n  --md3e-glass-border: 1px solid rgba(var(--md3e-specular-rgb), var(--md3e-glass-border-alpha));\n  --md3e-glass-highlight: inset 0 1px 0 rgba(var(--md3e-specular-rgb), var(--md3e-glass-specular-alpha));\n  --md3e-glass-shadow: 0 8px 22px -8px rgba(0, 0, 0, 0.30), 0 2px 8px -2px rgba(0, 0, 0, 0.16);\n  --md3e-glass-shadow-float: 0 14px 34px -10px rgba(0, 0, 0, 0.40), 0 0 24px -6px rgba(var(--md3e-primary-rgb), 0.26);\n\n  --md3e-bottombar-clearance: 108px;\n}\n\nhtml.md3e-glass-active body.md3e-corner-compact {\n  --md3e-radius-scale: 0.72;\n}\n\nhtml.md3e-glass-active body.md3e-corner-expressive {\n  --md3e-radius-scale: 1;\n}\n\nhtml.md3e-glass-active body.md3e-corner-ultra {\n  --md3e-radius-scale: 1.28;\n}\n\nhtml.md3e-glass-active body.md3e-light {\n  --md3e-specular-rgb: 255, 255, 255;\n  --md3e-glass-shadow: 0 10px 30px -8px rgba(18, 22, 36, 0.16), 0 2px 10px -2px rgba(18, 22, 36, 0.08);\n  --md3e-glass-shadow-float: 0 16px 38px -10px rgba(18, 22, 36, 0.22), 0 0 26px -6px rgba(var(--md3e-primary-rgb), 0.28);\n}\n\n\n/* --- 01-background.css --- */\n/* ==========================================================================\n   01 — Custom Wallpaper Stage, Blur, Dark Overlay Scrim & MD3E Aurora Mesh\n   ========================================================================== */\n\n#md3e-bg-stage {\n  position: fixed;\n  inset: 0;\n  z-index: 0;\n  pointer-events: none;\n  overflow: hidden;\n  contain: strict;\n  transform: translate3d(0, 0, 0);\n  background: rgb(var(--md3e-surface-lowest-rgb));\n  transition: background-color 420ms var(--md3e-ease-effects);\n}\n\n#md3e-bg-aurora {\n  position: absolute;\n  inset: -6%;\n  pointer-events: none;\n  opacity: 0.96;\n  filter: var(--md3e-aurora-filter, brightness(var(--md3e-aurora-brightness, 1)));\n  transition: filter 220ms var(--md3e-ease-effects);\n}\n\n.md3e-fluid-canvas {\n  position: absolute;\n  inset: 0;\n  width: 100%;\n  height: 100%;\n  display: block;\n  pointer-events: none;\n  z-index: 1;\n}\n\n#md3e-bg-aurora.is-webgl-fluid {\n  filter: none !important;\n}\n\n#md3e-bg-aurora.is-webgl-fluid .md3e-aurora-layer,\n#md3e-bg-aurora.is-webgl-fluid .md3e-aurora-orb {\n  display: none !important;\n}\n\n.md3e-aurora-layer {\n  position: absolute;\n  inset: 0;\n  pointer-events: none;\n  opacity: 0;\n  transition: opacity 560ms var(--md3e-ease-effects);\n}\n\n.md3e-aurora-layer.is-a {\n  background:\n    radial-gradient(ellipse 68% 58% at 18% 20%, rgba(var(--md3e-primary-rgb), 0.56) 0%, rgba(var(--md3e-primary-rgb), 0) 70%),\n    radial-gradient(ellipse 60% 54% at 86% 24%, rgba(var(--md3e-tertiary-rgb), 0.44) 0%, rgba(var(--md3e-tertiary-rgb), 0) 72%),\n    radial-gradient(ellipse 70% 56% at 52% 90%, rgba(var(--md3e-secondary-rgb), 0.36) 0%, rgba(var(--md3e-secondary-rgb), 0) 72%);\n}\n\n.md3e-aurora-layer.is-active {\n  opacity: 1;\n}\n\nbody.md3e-aurora-dynamic .md3e-aurora-layer.is-active {\n  opacity: 0;\n}\n\n.md3e-aurora-orb {\n  position: absolute;\n  pointer-events: none;\n  opacity: 0.92;\n  background-size: 100% 100% !important;\n  background-repeat: no-repeat !important;\n  transform: translate3d(0, 0, 0) scale(1);\n  transition: opacity 460ms var(--md3e-ease-effects);\n}\n\n#md3e-bg-aurora.is-orb-swapping .md3e-aurora-orb {\n  opacity: 0 !important;\n  transition: opacity 220ms ease !important;\n}\n\nbody:not(.md3e-aurora-dynamic) #md3e-bg-aurora .md3e-aurora-orb {\n  display: none !important;\n}\n\nbody.md3e-aurora-dynamic .md3e-aurora-orb {\n  will-change: transform;\n}\n\n.md3e-aurora-orb.is-1 {\n  width: 104%;\n  height: 84%;\n  top: -18%;\n  left: -20%;\n  background: radial-gradient(\n    ellipse closest-side at 50% 50%,\n    rgba(var(--md3e-primary-rgb), 0.64) 0%,\n    rgba(var(--md3e-primary-rgb), 0.32) 36%,\n    rgba(var(--md3e-primary-rgb), 0.09) 70%,\n    rgba(var(--md3e-primary-rgb), 0) 100%\n  );\n}\n\n.md3e-aurora-orb.is-2 {\n  width: 96%;\n  height: 82%;\n  top: -16%;\n  right: -20%;\n  background: radial-gradient(\n    ellipse closest-side at 50% 50%,\n    rgba(var(--md3e-tertiary-rgb), 0.56) 0%,\n    rgba(var(--md3e-tertiary-rgb), 0.26) 36%,\n    rgba(var(--md3e-tertiary-rgb), 0.07) 70%,\n    rgba(var(--md3e-tertiary-rgb), 0) 100%\n  );\n}\n\n.md3e-aurora-orb.is-3 {\n  width: 108%;\n  height: 82%;\n  bottom: -22%;\n  left: -2%;\n  background: radial-gradient(\n    ellipse closest-side at 50% 50%,\n    rgba(var(--md3e-secondary-rgb), 0.50) 0%,\n    rgba(var(--md3e-secondary-rgb), 0.22) 36%,\n    rgba(var(--md3e-secondary-rgb), 0.06) 70%,\n    rgba(var(--md3e-secondary-rgb), 0) 100%\n  );\n}\n\n.md3e-aurora-orb.is-gpu-scaled {\n  width: 160px;\n  height: 128px;\n  margin-left: -80px;\n  margin-top: -64px;\n  right: auto;\n  bottom: auto;\n  transform-origin: center center;\n  background-size: 100% 100%;\n  background-repeat: no-repeat;\n}\n\n.md3e-aurora-orb.is-1.is-gpu-scaled {\n  left: 32%;\n  top: 24%;\n}\n\n.md3e-aurora-orb.is-2.is-gpu-scaled {\n  left: 72%;\n  top: 25%;\n}\n\n.md3e-aurora-orb.is-3.is-gpu-scaled {\n  left: 52%;\n  top: 81%;\n}\n\nbody.md3e-light #md3e-bg-aurora .md3e-aurora-orb {\n  opacity: 0.58;\n}\n\n/* Stop rendering aurora mesh completely when a wallpaper image is active */\nbody.md3e-has-wallpaper #md3e-bg-aurora {\n  display: none !important;\n  animation: none !important;\n}\n\n.md3e-bg-layer {\n  position: absolute;\n  inset: 0;\n  z-index: 0;\n  background-position: var(--md3e-bg-pos);\n  background-size: var(--md3e-bg-fit);\n  background-repeat: no-repeat;\n  opacity: 0;\n  transition: opacity 540ms var(--md3e-ease-effects), filter 220ms var(--md3e-ease-effects);\n  filter: blur(var(--md3e-bg-blur)) brightness(var(--md3e-bg-brightness)) saturate(var(--md3e-bg-saturate));\n  transform: scale(var(--md3e-bg-overscale));\n}\n\n.md3e-bg-layer.is-active {\n  opacity: 1;\n}\n\n.md3e-bg-layer.is-baked {\n  filter: none !important;\n  transform: translate3d(0, 0, 0);\n  backface-visibility: hidden;\n  transition: opacity 540ms var(--md3e-ease-effects);\n  will-change: auto;\n}\n\nbody.md3e-bg-kenburns .md3e-bg-layer.is-active {\n  animation: md3e-kenburns 32s ease-in-out infinite alternate;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost.md3e-bg-kenburns .md3e-bg-layer.is-active {\n  animation-timing-function: steps(384, end);\n}\n\n/* Cull underlying stage & KenBurns GPU work once full-screen Vinyl player settles (keep visible during open/close transitions) */\nbody.md3e-glass-theme.md3e-vinyl-settled:not(.md3e-vinyl-transitioning):not(.rnp-lyric-page-open) #md3e-bg-stage {\n  visibility: hidden !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-settled:not(.md3e-vinyl-transitioning):not(.rnp-lyric-page-open) #md3e-bg-stage .md3e-bg-layer {\n  animation-play-state: paused !important;\n}\n\n/* Dark / Tonal / Vignette Overlay Mask (Scrim) */\n#md3e-bg-scrim {\n  position: absolute;\n  inset: 0;\n  z-index: 2;\n  pointer-events: none;\n  transition: background 280ms var(--md3e-ease-effects), opacity 280ms var(--md3e-ease-effects);\n}\n\n#md3e-bg-scrim.scrim-solid {\n  background: rgba(var(--md3e-scrim-rgb), var(--md3e-scrim-opacity));\n}\n\n#md3e-bg-scrim.scrim-tonal {\n  background: linear-gradient(\n    145deg,\n    rgba(var(--md3e-surface-lowest-rgb), calc(var(--md3e-scrim-opacity) * 0.88)) 0%,\n    rgba(var(--md3e-surface-rgb), var(--md3e-scrim-opacity)) 55%,\n    rgba(var(--md3e-primary-container-rgb), calc(var(--md3e-scrim-opacity) * 0.72)) 100%\n  );\n}\n\n#md3e-bg-scrim.scrim-vignette {\n  background: radial-gradient(\n    ellipse at 54% 46%,\n    rgba(var(--md3e-scrim-rgb), calc(var(--md3e-scrim-opacity) * 0.58)) 0%,\n    rgba(var(--md3e-scrim-rgb), var(--md3e-scrim-opacity)) 64%,\n    rgba(var(--md3e-scrim-rgb), calc(var(--md3e-scrim-opacity) * 1.32)) 100%\n  );\n}\n\nbody.md3e-light #md3e-bg-scrim.scrim-vignette {\n  background: radial-gradient(\n    ellipse at 52% 46%,\n    rgba(var(--md3e-scrim-rgb), calc(var(--md3e-scrim-opacity) * 0.92)) 0%,\n    rgba(var(--md3e-scrim-rgb), var(--md3e-scrim-opacity)) 64%,\n    rgba(var(--md3e-scrim-rgb), calc(var(--md3e-scrim-opacity) * 1.14)) 100%\n  );\n}\n\n/* 1:1 Screen-Pixel Interleaved Gradient Noise (IGN) Anti-Banding Dither Overlay */\n#md3e-bg-dither {\n  position: absolute;\n  inset: 0;\n  z-index: 3;\n  pointer-events: none;\n  background-repeat: repeat;\n  background-size: 128px 128px;\n}\n\nbody:not(.md3e-has-wallpaper) #md3e-bg-aurora.is-webgl-fluid ~ #md3e-bg-dither {\n  display: none !important;\n}\n\n/* Lightweight CSS Micro-Dot Grain (no SVG filter or blend-mode compositing overhead) */\n#md3e-bg-grain {\n  position: absolute;\n  inset: 0;\n  z-index: 4;\n  pointer-events: none;\n  opacity: 0;\n  transition: opacity 280ms ease;\n  background-image: radial-gradient(rgba(255, 255, 255, 0.35) 0.5px, transparent 0.5px);\n  background-size: 4px 4px;\n}\n\nbody.md3e-grain-enabled #md3e-bg-grain {\n  opacity: 0.04;\n}\n\nbody.md3e-glass-theme:not(.md3e-grain-enabled) #md3e-bg-grain {\n  display: none;\n}\n\n\n/* --- 02-glass-shell.css --- */\n/* ==========================================================================\n   02 — Glassmorphic NCM v3 App Shell, Sidebar, Header Bar & BetterNCM Mgr\n   ========================================================================== */\n\nhtml.md3e-glass-active,\nhtml.md3e-glass-active body.md3e-glass-theme {\n  background: transparent !important;\n  color: var(--md3e-on-surface) !important;\n  isolation: isolate;\n}\n\n/* Keep an opaque backing & neutral isolation when native Vinyl player is open with vinylGlass OFF */\nhtml.md3e-glass-active body.md3e-glass-theme:not(.md3e-vinyl-glass).md3e-vinyl-open:not(.rnp-lyric-page-open),\nhtml.md3e-glass-active body.md3e-glass-theme:not(.md3e-vinyl-glass).vinyl-mode:not(.rnp-lyric-page-open) {\n  background: rgb(var(--md3e-surface-lowest-rgb)) !important;\n  isolation: auto;\n}\n\nhtml.md3e-glass-active #root {\n  position: relative;\n  z-index: 1;\n  background: transparent !important;\n}\n\n/* Strip opaque backgrounds strictly from NCM v3 root layout wrappers */\nbody.md3e-glass-theme div[class*=\"AppEle_\"],\nbody.md3e-glass-theme div[class*=\"AppEle_\"] > div:first-child,\nbody.md3e-glass-theme .RightContainer_r8p6pvv,\nbody.md3e-glass-theme .right-container-mask,\nbody.md3e-glass-theme div[class*=\"StyledComp_\"],\nbody.md3e-glass-theme div[class*=\"StyledComp_\"] > .before,\nbody.md3e-glass-theme div[class*=\"StyledBackground_\"],\nbody.md3e-glass-theme div[class*=\"StyledBackground_\"] > .before,\nbody.md3e-glass-theme .RightContainer_r8p6pvv > .scrollCss_s18cj33p,\nbody.md3e-glass-theme .RightContainer_r8p6pvv div[class*=\"ScrollContainer_\"],\nbody.md3e-glass-theme main.right-container,\nbody.md3e-glass-theme .KeepAliveWrapper_kut5be8,\nbody.md3e-glass-theme .ka-wrapper,\nbody.md3e-glass-theme .ka-content,\nbody.md3e-glass-theme .ka-content > .scrollCss_s18cj33p,\nbody.md3e-glass-theme div[class*=\"Container_c1t4g\"] {\n  background: transparent !important;\n  background-color: transparent !important;\n  background-image: none !important;\n}\n\n/* Isolate MD3E Glass from NCM built-in skin background & transparent-glass masks */\nbody.md3e-glass-theme div[class*=\"StyledBackground_\"],\nbody.md3e-glass-theme div[class*=\"StyledBackground_\"] > .before {\n  display: none !important;\n}\n\nhtml.md3e-glass-active.transparent-glass-window [class*=\"Container_c1udi5wp\"],\nhtml.md3e-glass-active.transparent-glass-window [class*=\"AppEle_\"] > div[class*=\"should-hide-under-vinyl-mode\"] {\n  background: transparent !important;\n}\n\nhtml.md3e-glass-active.transparent-glass-window.minibar-glass-blur #page_pc_main_tab,\nhtml.md3e-glass-active.transparent-glass-window.minibar-glass-blur .main-content-glass-mask {\n  -webkit-mask-image: none !important;\n  mask-image: none !important;\n}\n\n/* Clear extra bottom padding for floating playbar while keeping full-bleed scroll behind it */\nbody.md3e-glass-theme.md3e-has-minibar.md3e-floating-playbar:not(.apb-active):not(.mq-playing) .KeepAliveWrapper_kut5be8 .scrollCss_s18cj33p,\nbody.md3e-glass-theme.md3e-has-minibar.md3e-floating-playbar:not(.apb-active):not(.mq-playing) .ka-content > .scrollCss_s18cj33p {\n  padding-bottom: var(--md3e-bottombar-clearance) !important;\n  box-sizing: border-box !important;\n}\n\n/* Hint compositor scrolling layer without layout containment (avoids trapping fixed StyledStickyOper_) */\nbody.md3e-glass-theme .KeepAliveWrapper_kut5be8 .scrollCss_s18cj33p,\nbody.md3e-glass-theme .ka-content > .scrollCss_s18cj33p,\nbody.md3e-glass-theme .RightContainer_r8p6pvv > .scrollCss_s18cj33p {\n  will-change: scroll-position;\n  contain: style;\n}\n\n/* --------------------------------------------------------------------------\n   Frosted Glass Left Navigation Sidebar (Strictly scoped to left sidebar)\n   -------------------------------------------------------------------------- */\nbody.md3e-glass-theme [class*=\"AppEle_\"] > div[class*=\"should-hide-under-vinyl-mode\"][class*=\"Container_\"] {\n  min-width: 224px !important;\n}\n\nbody.md3e-glass-theme [class*=\"AppEle_\"] > div[class*=\"should-hide-under-vinyl-mode\"] > [class*=\"ContentContainer_\"],\nbody.md3e-glass-theme #page_pc_main_tab.md3e-demo-sidebar {\n  background-color: rgba(var(--md3e-surface-high-rgb), var(--md3e-sidebar-alpha, 0)) !important;\n  background-image: linear-gradient(\n    180deg,\n    var(--md3e-sidebar-lift, rgba(255, 255, 255, 0)) 0%,\n    var(--md3e-sidebar-lift, rgba(255, 255, 255, 0)) 100%\n  ) !important;\n  border-right: 1px solid rgba(var(--md3e-specular-rgb), 0.06) !important;\n  box-shadow: none !important;\n  transition: background-color 420ms var(--md3e-ease-effects) !important;\n}\n\n/* Deep-frost mode only: enable live backdrop-filter on sidebar when tinted */\nbody.md3e-glass-theme.md3e-glass-deep-frost.md3e-sidebar-tinted [class*=\"AppEle_\"] > div[class*=\"should-hide-under-vinyl-mode\"] > [class*=\"ContentContainer_\"],\nbody.md3e-glass-theme.md3e-glass-deep-frost.md3e-sidebar-tinted #page_pc_main_tab.md3e-demo-sidebar {\n  -webkit-backdrop-filter: blur(var(--md3e-glass-blur)) saturate(var(--md3e-glass-saturate)) !important;\n  backdrop-filter: blur(var(--md3e-glass-blur)) saturate(var(--md3e-glass-saturate)) !important;\n}\n\n/* Custom/image background frosted glass sidebar (enabled in Balanced & Deep-Frost when custom opacity > 0) */\nbody.md3e-glass-theme.md3e-bg-image.md3e-sidebar-glass:not(.md3e-glass-ultra-fast) [class*=\"AppEle_\"] > div[class*=\"should-hide-under-vinyl-mode\"] > [class*=\"ContentContainer_\"],\nbody.md3e-glass-theme.md3e-bg-image.md3e-sidebar-glass:not(.md3e-glass-ultra-fast) #page_pc_main_tab.md3e-demo-sidebar {\n  -webkit-backdrop-filter: blur(var(--md3e-glass-blur-md)) saturate(1.35) !important;\n  backdrop-filter: blur(var(--md3e-glass-blur-md)) saturate(1.35) !important;\n  border-right: 1px solid rgba(var(--md3e-specular-rgb), 0.10) !important;\n  box-shadow: inset -1px 0 0 rgba(var(--md3e-specular-rgb), 0.05) !important;\n}\n\nbody.md3e-glass-theme.md3e-light [class*=\"AppEle_\"] > div[class*=\"should-hide-under-vinyl-mode\"] > [class*=\"ContentContainer_\"],\nbody.md3e-glass-theme.md3e-light #page_pc_main_tab.md3e-demo-sidebar {\n  background-color: rgba(255, 255, 255, var(--md3e-sidebar-alpha, 0)) !important;\n  background-image: linear-gradient(\n    180deg,\n    var(--md3e-sidebar-lift, rgba(255, 255, 255, 0)) 0%,\n    var(--md3e-sidebar-lift, rgba(255, 255, 255, 0)) 100%\n  ) !important;\n  border-right: 1px solid rgba(15, 23, 42, 0.06) !important;\n}\n\nbody.md3e-glass-theme.md3e-light.md3e-bg-image.md3e-sidebar-glass:not(.md3e-glass-ultra-fast) [class*=\"AppEle_\"] > div[class*=\"should-hide-under-vinyl-mode\"] > [class*=\"ContentContainer_\"],\nbody.md3e-glass-theme.md3e-light.md3e-bg-image.md3e-sidebar-glass:not(.md3e-glass-ultra-fast) #page_pc_main_tab.md3e-demo-sidebar {\n  -webkit-backdrop-filter: blur(var(--md3e-glass-blur-md)) saturate(1.45) !important;\n  backdrop-filter: blur(var(--md3e-glass-blur-md)) saturate(1.45) !important;\n  border-right: 1px solid rgba(15, 23, 42, 0.08) !important;\n  box-shadow: inset -1px 0 0 rgba(255, 255, 255, 0.45) !important;\n}\n\n/* Pre-baked frosted glass sidebar for static wallpapers under Balanced + Perf-Boost (zero live backdrop-filter cost) */\nbody.md3e-glass-theme.md3e-perf-boost.md3e-bg-image.md3e-sidebar-glass.md3e-sidebar-baked:not(.md3e-glass-deep-frost):not(.md3e-glass-ultra-fast) [class*=\"AppEle_\"] > div[class*=\"should-hide-under-vinyl-mode\"] > [class*=\"ContentContainer_\"],\nbody.md3e-glass-theme.md3e-perf-boost.md3e-bg-image.md3e-sidebar-glass.md3e-sidebar-baked:not(.md3e-glass-deep-frost):not(.md3e-glass-ultra-fast) #page_pc_main_tab.md3e-demo-sidebar {\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  background-color: transparent !important;\n  background-image:\n    linear-gradient(180deg, rgba(var(--md3e-surface-high-rgb), var(--md3e-sidebar-alpha, 0.24)) 0%, rgba(var(--md3e-surface-high-rgb), var(--md3e-sidebar-alpha, 0.24)) 100%),\n    linear-gradient(180deg, var(--md3e-sidebar-lift, rgba(255, 255, 255, 0)) 0%, var(--md3e-sidebar-lift, rgba(255, 255, 255, 0)) 100%),\n    var(--md3e-sidebar-frost-img) !important;\n  background-size: 100% 100%, 100% 100%, 100% 100% !important;\n  background-position: 0 0, 0 0, 0 0 !important;\n  background-repeat: no-repeat !important;\n}\n\nbody.md3e-glass-theme.md3e-light.md3e-perf-boost.md3e-bg-image.md3e-sidebar-glass.md3e-sidebar-baked:not(.md3e-glass-deep-frost):not(.md3e-glass-ultra-fast) [class*=\"AppEle_\"] > div[class*=\"should-hide-under-vinyl-mode\"] > [class*=\"ContentContainer_\"],\nbody.md3e-glass-theme.md3e-light.md3e-perf-boost.md3e-bg-image.md3e-sidebar-glass.md3e-sidebar-baked:not(.md3e-glass-deep-frost):not(.md3e-glass-ultra-fast) #page_pc_main_tab.md3e-demo-sidebar {\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  background-color: transparent !important;\n  background-image:\n    linear-gradient(180deg, rgba(255, 255, 255, var(--md3e-sidebar-alpha, 0.24)) 0%, rgba(255, 255, 255, var(--md3e-sidebar-alpha, 0.24)) 100%),\n    linear-gradient(180deg, var(--md3e-sidebar-lift, rgba(255, 255, 255, 0)) 0%, var(--md3e-sidebar-lift, rgba(255, 255, 255, 0)) 100%),\n    var(--md3e-sidebar-frost-img) !important;\n  background-size: 100% 100%, 100% 100%, 100% 100% !important;\n  background-position: 0 0, 0 0, 0 0 !important;\n  background-repeat: no-repeat !important;\n}\n\nbody.md3e-glass-theme .LeftScrollContainer_lriil8u {\n  background: transparent !important;\n  position: relative;\n  overflow-x: hidden !important;\n}\n\nbody.md3e-glass-theme .LeftScrollContainer_lriil8u > .draggable {\n  padding-left: 16px !important;\n  padding-right: 16px !important;\n  box-sizing: border-box !important;\n}\n\nbody.md3e-glass-theme .LeftScrollContainer_lriil8u > .draggable > .content {\n  padding-right: 0 !important;\n  box-sizing: border-box !important;\n}\n\nbody.md3e-glass-theme [class*=\"BackContainer_\"] {\n  background: transparent !important;\n}\n\n/* Optional hide NCM Logo / Title */\nbody.md3e-glass-theme.md3e-hide-logo [class*=\"BackContainer_\"] .cmd-icon-logo,\nbody.md3e-glass-theme.md3e-hide-logo [class*=\"BackContainer_\"] .cmd-icon-title {\n  opacity: 0 !important;\n  pointer-events: none !important;\n}\n\n/* Sidebar sliding pill indicator (positioned relative to LeftScrollContainer) */\n.md3e-nav-indicator {\n  position: absolute;\n  left: 0;\n  top: 0;\n  border-radius: var(--md3e-radius-pill);\n  background-color: rgba(var(--md3e-primary-rgb), 0.24);\n  background-image: linear-gradient(\n    135deg,\n    rgba(255, 255, 255, 0.14) 0%,\n    rgba(255, 255, 255, 0) 100%\n  );\n  border: none;\n  box-shadow: 0 4px 16px -3px rgba(var(--md3e-primary-rgb), 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.22);\n  pointer-events: none;\n  z-index: 0;\n  opacity: 0;\n  transition:\n    transform 380ms var(--md3e-ease-spring),\n    width 320ms var(--md3e-ease-spring),\n    height 280ms var(--md3e-ease-spring),\n    background-color 480ms var(--md3e-ease-effects),\n    box-shadow 480ms var(--md3e-ease-effects),\n    opacity 180ms var(--md3e-ease-effects);\n}\n\n/* Expressive Pill Sidebar Items (Strictly scoped to LeftScrollContainer) */\nbody.md3e-glass-theme .LeftScrollContainer_lriil8u [class*=\"ItemContainer_\"]:not([class*=\"NavItemContainer_\"]) {\n  position: relative;\n  z-index: 1;\n  contain: layout style;\n  border-radius: var(--md3e-radius-pill) !important;\n  transition:\n    transform 240ms var(--md3e-ease-spring-fast),\n    background-color 480ms var(--md3e-ease-effects),\n    box-shadow 480ms var(--md3e-ease-effects),\n    color 420ms var(--md3e-ease-effects) !important;\n}\n\nbody.md3e-glass-theme .LeftScrollContainer_lriil8u [class*=\"ItemContainer_\"]:not([class*=\"NavItemContainer_\"]):hover:not(.selected) {\n  background: rgba(var(--md3e-specular-rgb), 0.10) !important;\n  transform: none !important;\n}\n\nbody.md3e-glass-theme.md3e-light .LeftScrollContainer_lriil8u [class*=\"ItemContainer_\"]:not([class*=\"NavItemContainer_\"]):hover:not(.selected) {\n  background: rgba(18, 22, 36, 0.06) !important;\n}\n\nbody.md3e-glass-theme .LeftScrollContainer_lriil8u [class*=\"ItemContainer_\"]:not([class*=\"NavItemContainer_\"]):active {\n  transform: scale(0.97) !important;\n}\n\nbody.md3e-glass-theme .LeftScrollContainer_lriil8u [class*=\"ItemContainer_\"].selected:not([class*=\"NavItemContainer_\"]) {\n  background-color: rgba(var(--md3e-primary-rgb), 0.84) !important;\n  background-image: linear-gradient(\n    135deg,\n    rgba(255, 255, 255, 0.16) 0%,\n    rgba(255, 255, 255, 0) 100%\n  ) !important;\n  border: none !important;\n  box-shadow: 0 6px 18px -5px rgba(var(--md3e-primary-rgb), 0.54), inset 0 1px 0 rgba(255, 255, 255, 0.24) !important;\n}\n\nbody.md3e-glass-theme.md3e-sliding-pill-ready .LeftScrollContainer_lriil8u [class*=\"ItemContainer_\"].selected:not([class*=\"NavItemContainer_\"]) {\n  background-color: rgba(var(--md3e-primary-rgb), 0.72) !important;\n  background-image: linear-gradient(\n    135deg,\n    rgba(255, 255, 255, 0.14) 0%,\n    rgba(255, 255, 255, 0) 100%\n  ) !important;\n}\n\nbody.md3e-glass-theme .LeftScrollContainer_lriil8u [class*=\"ItemContainer_\"].selected:not([class*=\"NavItemContainer_\"]),\nbody.md3e-glass-theme .LeftScrollContainer_lriil8u [class*=\"ItemContainer_\"].selected:not([class*=\"NavItemContainer_\"]) [class*=\"Title_\"],\nbody.md3e-glass-theme .LeftScrollContainer_lriil8u [class*=\"ItemContainer_\"].selected:not([class*=\"NavItemContainer_\"]) [class*=\"IconWrapper_\"],\nbody.md3e-glass-theme .LeftScrollContainer_lriil8u [class*=\"ItemContainer_\"].selected:not([class*=\"NavItemContainer_\"]) svg {\n  color: var(--md3e-on-primary) !important;\n  fill: currentColor !important;\n  font-weight: 600 !important;\n}\n\nbody.md3e-glass-theme .LeftScrollContainer_lriil8u .mine-area .text,\nbody.md3e-glass-theme .LeftScrollContainer_lriil8u p[class*=\"TitleContent_\"],\nbody.md3e-glass-theme .LeftScrollContainer_lriil8u [class*=\"TitleContainer_\"] {\n  color: rgba(var(--md3e-on-surface-muted-rgb), 0.85) !important;\n  letter-spacing: 0.03em;\n}\n\nbody.md3e-glass-theme .LeftScrollContainer_lriil8u [class*=\"PlayListItemContent_\"] {\n  min-width: 0 !important;\n  contain: layout style;\n}\n\nbody.md3e-glass-theme .LeftScrollContainer_lriil8u [class*=\"PlayListItemContent_\"] .background {\n  border-radius: var(--md3e-radius-pill) !important;\n  transition:\n    background-color 480ms var(--md3e-ease-effects),\n    box-shadow 480ms var(--md3e-ease-effects),\n    color 420ms var(--md3e-ease-effects),\n    transform 220ms var(--md3e-ease-spring-fast) !important;\n}\n\nbody.md3e-glass-theme .LeftScrollContainer_lriil8u [class*=\"PlayListItemContent_\"]:hover .background {\n  background: rgba(var(--md3e-specular-rgb), 0.09) !important;\n  transform: none !important;\n}\n\nbody.md3e-glass-theme.md3e-light .LeftScrollContainer_lriil8u [class*=\"PlayListItemContent_\"]:hover .background {\n  background: rgba(18, 22, 36, 0.06) !important;\n}\n\nbody.md3e-glass-theme .LeftScrollContainer_lriil8u [class*=\"PlayListItemContent_\"].selected .background {\n  background-color: rgba(var(--md3e-primary-rgb), 0.84) !important;\n  background-image: linear-gradient(\n    135deg,\n    rgba(255, 255, 255, 0.16) 0%,\n    rgba(255, 255, 255, 0) 100%\n  ) !important;\n  border: none !important;\n  box-shadow: 0 6px 18px -5px rgba(var(--md3e-primary-rgb), 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.24) !important;\n  color: var(--md3e-on-primary) !important;\n  font-weight: 600 !important;\n}\n\nbody.md3e-glass-theme .LeftScrollContainer_lriil8u [class*=\"PlayListItemContent_\"].selected .background,\nbody.md3e-glass-theme .LeftScrollContainer_lriil8u [class*=\"PlayListItemContent_\"].selected .main,\nbody.md3e-glass-theme .LeftScrollContainer_lriil8u [class*=\"PlayListItemContent_\"].selected .stick-svg,\nbody.md3e-glass-theme .LeftScrollContainer_lriil8u [class*=\"PlayListItemContent_\"].selected .stick-svg svg {\n  color: var(--md3e-on-primary) !important;\n}\n\n/* --------------------------------------------------------------------------\n   Seamless Transparent Top Navigation Bar (#page_pc_main_nav) & BetterNCM Fix\n   -------------------------------------------------------------------------- */\nbody.md3e-glass-theme #page_pc_main_nav,\nbody.md3e-glass-theme.md3e-glass-ultra-fast #page_pc_main_nav,\nbody.md3e-glass-theme.md3e-glass-deep-frost #page_pc_main_nav {\n  background: transparent !important;\n  background-color: transparent !important;\n  background-image: none !important;\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  border-bottom: none !important;\n  box-shadow: none !important;\n  box-sizing: border-box !important;\n  width: 100% !important;\n  max-width: 100% !important;\n  padding-right: 26px !important;\n  overflow: visible !important;\n  z-index: 60 !important;\n}\n\n/* Override BetterNCM framework.css fixed IconBar/MiniModeIconBar widths so icons never wrap or clip */\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"HeaderRow_\"] {\n  grid-template-columns: 32px 8px minmax(110px, 258px) 8px 36px minmax(8px, 1fr) auto 24px min-content !important;\n  width: 100% !important;\n  max-width: 100% !important;\n  min-width: 0 !important;\n  box-sizing: border-box !important;\n}\n\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"IconBar_\"] {\n  width: auto !important;\n  min-width: 0 !important;\n  display: inline-flex !important;\n  align-items: center !important;\n  justify-content: flex-end !important;\n  gap: 12px !important;\n  flex-wrap: nowrap !important;\n  flex-shrink: 0 !important;\n  overflow: visible !important;\n  -webkit-app-region: no-drag;\n}\n\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"MiniModeIconBar_\"] {\n  width: auto !important;\n  min-width: 0 !important;\n  display: inline-flex !important;\n  align-items: center !important;\n  gap: 12px !important;\n  flex-wrap: nowrap !important;\n  flex-shrink: 0 !important;\n  margin: 0 !important;\n  padding: 0 !important;\n}\n\nbody.md3e-glass-theme #page_pc_main_nav div[class*=\"BadgeWrapper_\"] {\n  display: inline-flex !important;\n  align-items: center !important;\n  flex-wrap: nowrap !important;\n  gap: 12px !important;\n  width: auto !important;\n  height: 20px !important;\n  margin: 0 !important;\n  padding: 0 !important;\n  position: relative !important;\n  flex-shrink: 0 !important;\n  overflow: visible !important;\n}\n\nbody.md3e-glass-theme #page_pc_main_nav [title=\"BetterNCM\"] {\n  position: static !important;\n  display: inline-flex !important;\n  align-items: center !important;\n  justify-content: center !important;\n  width: 20px !important;\n  height: 20px !important;\n  margin: 0 !important;\n  flex-shrink: 0 !important;\n}\n\nbody.md3e-glass-theme #page_pc_main_nav [title=\"BetterNCM\"] svg {\n  width: 20px !important;\n  height: 20px !important;\n}\n\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"Divider_\"] {\n  display: block !important;\n  height: 14px !important;\n  margin: 0 2px !important;\n  flex-shrink: 0 !important;\n}\n\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"WindowOpBarContainer_\"] {\n  width: auto !important;\n  display: inline-flex !important;\n  align-items: center !important;\n  gap: 12px !important;\n  flex-wrap: nowrap !important;\n  flex-shrink: 0 !important;\n  margin: 0 !important;\n  -webkit-app-region: no-drag;\n}\n\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"HistoryIconBackground_\"],\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"listening\"] {\n  background-color: rgba(var(--md3e-specular-rgb), 0.08) !important;\n  border: none !important;\n  border-radius: var(--md3e-radius-pill) !important;\n  color: var(--md3e-on-surface) !important;\n  flex-shrink: 0 !important;\n  box-sizing: border-box !important;\n  transition: transform 240ms var(--md3e-ease-spring-fast), background-color 180ms ease !important;\n  -webkit-app-region: no-drag;\n}\n\nbody.md3e-glass-theme.md3e-light #page_pc_main_nav [class*=\"HistoryIconBackground_\"],\nbody.md3e-glass-theme.md3e-light #page_pc_main_nav [class*=\"listening\"] {\n  background-color: rgba(255, 255, 255, 0.56) !important;\n  box-shadow: 0 2px 10px -4px rgba(18, 22, 36, 0.12) !important;\n}\n\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"HistoryIconBackground_\"]:hover:not(.disable),\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"listening\"]:hover {\n  background-color: rgba(var(--md3e-specular-rgb), 0.14) !important;\n  border: none !important;\n  transform: scale(1.08) !important;\n}\n\nbody.md3e-glass-theme.md3e-light #page_pc_main_nav [class*=\"HistoryIconBackground_\"]:hover:not(.disable),\nbody.md3e-glass-theme.md3e-light #page_pc_main_nav [class*=\"listening\"]:hover {\n  background-color: rgba(255, 255, 255, 0.78) !important;\n}\n\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"HistoryIconBackground_\"]:active,\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"listening\"]:active {\n  transform: scale(0.92) !important;\n}\n\n/* Search Pill */\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"SearchWrapper_\"],\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"DomWarpper_\"],\nbody.md3e-glass-theme #page_pc_main_nav .searchbox:not([class*=\"cmd-input-wrapper\"]) {\n  width: 100% !important;\n  max-width: 100% !important;\n  min-width: 0 !important;\n  box-sizing: border-box !important;\n  background: transparent !important;\n  background-image: none !important;\n  border: none !important;\n  box-shadow: none !important;\n  -webkit-app-region: no-drag;\n}\n\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"SearchWrapper_\"]::before,\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"SearchWrapper_\"]::after,\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"DomWarpper_\"]::before,\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"DomWarpper_\"]::after,\nbody.md3e-glass-theme #page_pc_main_nav .searchbox::before,\nbody.md3e-glass-theme #page_pc_main_nav .searchbox::after,\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"cmd-input-wrapper\"]::before,\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"cmd-input-wrapper\"]::after,\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"listening\"]::before,\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"listening\"]::after {\n  display: none !important;\n  content: none !important;\n  border: none !important;\n}\n\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"SearchWrapper_\"] [class*=\"cmd-input-wrapper\"],\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"DomWarpper_\"] [class*=\"cmd-input-wrapper\"] {\n  width: 100% !important;\n  max-width: 100% !important;\n  min-width: 0 !important;\n  box-sizing: border-box !important;\n  background-color: rgba(var(--md3e-specular-rgb), 0.08) !important;\n  background-image: none !important;\n  border: none !important;\n  border-radius: var(--md3e-radius-pill) !important;\n  box-shadow: none !important;\n  transition: background-color 200ms var(--md3e-ease-effects) !important;\n}\n\nbody.md3e-glass-theme.md3e-light #page_pc_main_nav [class*=\"SearchWrapper_\"] [class*=\"cmd-input-wrapper\"],\nbody.md3e-glass-theme.md3e-light #page_pc_main_nav [class*=\"DomWarpper_\"] [class*=\"cmd-input-wrapper\"] {\n  background-color: rgba(255, 255, 255, 0.62) !important;\n  box-shadow: 0 2px 10px -4px rgba(18, 22, 36, 0.10) !important;\n}\n\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"SearchWrapper_\"] [class*=\"cmd-input-wrapper\"]:focus-within,\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"DomWarpper_\"] [class*=\"cmd-input-wrapper\"]:focus-within {\n  background-color: rgba(var(--md3e-surface-high-rgb), 0.65) !important;\n  border: none !important;\n  box-shadow: 0 0 0 2px rgba(var(--md3e-primary-rgb), 0.24), 0 8px 20px -6px rgba(var(--md3e-primary-rgb), 0.28) !important;\n}\n\nbody.md3e-glass-theme.md3e-light #page_pc_main_nav [class*=\"SearchWrapper_\"] [class*=\"cmd-input-wrapper\"]:focus-within,\nbody.md3e-glass-theme.md3e-light #page_pc_main_nav [class*=\"DomWarpper_\"] [class*=\"cmd-input-wrapper\"]:focus-within {\n  background-color: rgba(255, 255, 255, 0.86) !important;\n}\n\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"SearchWrapper_\"] input.cmd-input {\n  min-width: 0 !important;\n  width: 100% !important;\n  color: var(--md3e-on-surface) !important;\n}\n\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"SearchWrapper_\"] input.cmd-input::placeholder {\n  color: rgba(var(--md3e-on-surface-muted-rgb), 0.55) !important;\n}\n\n/* User Profile Pill */\nbody.md3e-glass-theme #page_pc_main_nav [class^=\"Bar_\"]:not([class*=\"IconBar_\"]):not([class*=\"SearchWrapper_\"]) {\n  background-color: rgba(var(--md3e-specular-rgb), 0.08) !important;\n  border: none !important;\n  border-radius: var(--md3e-radius-pill) !important;\n  padding: 0 12px 0 6px !important;\n  white-space: nowrap !important;\n  -webkit-app-region: no-drag;\n  transition: transform 240ms var(--md3e-ease-spring-fast), background-color 180ms ease !important;\n}\n\nbody.md3e-glass-theme.md3e-light #page_pc_main_nav [class^=\"Bar_\"]:not([class*=\"IconBar_\"]):not([class*=\"SearchWrapper_\"]) {\n  background-color: rgba(255, 255, 255, 0.56) !important;\n  box-shadow: 0 2px 10px -4px rgba(18, 22, 36, 0.12) !important;\n}\n\nbody.md3e-glass-theme #page_pc_main_nav [class^=\"Bar_\"]:not([class*=\"IconBar_\"]):not([class*=\"SearchWrapper_\"]) [class*=\"Name_\"] {\n  white-space: nowrap !important;\n}\n\nbody.md3e-glass-theme #page_pc_main_nav [class^=\"Bar_\"]:not([class*=\"IconBar_\"]):not([class*=\"SearchWrapper_\"]):hover {\n  background-color: rgba(var(--md3e-specular-rgb), 0.14) !important;\n  border: none !important;\n}\n\nbody.md3e-glass-theme.md3e-light #page_pc_main_nav [class^=\"Bar_\"]:not([class*=\"IconBar_\"]):not([class*=\"SearchWrapper_\"]):hover {\n  background-color: rgba(255, 255, 255, 0.78) !important;\n}\n\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"IconBar_\"] .cmd-icon,\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"WindowOpBarContainer_\"] .cmd-icon {\n  color: rgba(var(--md3e-on-surface-rgb), 0.85) !important;\n  transition: transform 200ms var(--md3e-ease-spring-fast), color 160ms ease !important;\n}\n\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"IconBar_\"] .cmd-icon:hover,\nbody.md3e-glass-theme #page_pc_main_nav [class*=\"WindowOpBarContainer_\"] .cmd-icon:hover {\n  color: var(--md3e-primary) !important;\n  transform: scale(1.14);\n}\n\nbody.md3e-glass-theme #page_pc_main_nav .cmd-icon-close:hover {\n  color: #ff6b81 !important;\n}\n\n/* Responsive Narrow/Minimum Window Header Compacting (prevents search/voice/avatar overlap & close-button overflow) */\n@media (max-width: 1180px) {\n  body.md3e-glass-theme #page_pc_main_nav,\n  body.md3e-glass-theme.md3e-glass-ultra-fast #page_pc_main_nav,\n  body.md3e-glass-theme.md3e-glass-deep-frost #page_pc_main_nav {\n    padding-right: 18px !important;\n  }\n\n  body.md3e-glass-theme #page_pc_main_nav [class*=\"HeaderRow_\"] {\n    grid-template-columns: 30px 6px minmax(96px, 210px) 6px 32px minmax(8px, 1fr) auto 22px min-content !important;\n  }\n\n  body.md3e-glass-theme #page_pc_main_nav [class*=\"IconBar_\"],\n  body.md3e-glass-theme #page_pc_main_nav [class*=\"MiniModeIconBar_\"],\n  body.md3e-glass-theme #page_pc_main_nav div[class*=\"BadgeWrapper_\"],\n  body.md3e-glass-theme #page_pc_main_nav [class*=\"WindowOpBarContainer_\"] {\n    gap: 8px !important;\n  }\n\n  body.md3e-glass-theme #page_pc_main_nav [class^=\"Bar_\"]:not([class*=\"IconBar_\"]):not([class*=\"SearchWrapper_\"]) {\n    padding: 0 10px 0 6px !important;\n  }\n\n  body.md3e-glass-theme #page_pc_main_nav [class*=\"listening\"] {\n    width: 32px !important;\n    height: 32px !important;\n  }\n}\n\n@media (max-width: 1120px) {\n  body.md3e-glass-theme [class*=\"AppEle_\"] > div[class*=\"should-hide-under-vinyl-mode\"][class*=\"Container_\"] {\n    min-width: 200px !important;\n  }\n}\n\n@media (max-width: 1060px) {\n  body.md3e-glass-theme #page_pc_main_nav,\n  body.md3e-glass-theme.md3e-glass-ultra-fast #page_pc_main_nav,\n  body.md3e-glass-theme.md3e-glass-deep-frost #page_pc_main_nav {\n    padding-right: 16px !important;\n  }\n\n  body.md3e-glass-theme #page_pc_main_nav [class*=\"HeaderRow_\"] {\n    grid-template-columns: 28px 6px minmax(88px, 172px) 6px 32px minmax(8px, 1fr) auto 20px min-content !important;\n  }\n\n  body.md3e-glass-theme #page_pc_main_nav [class*=\"IconBar_\"],\n  body.md3e-glass-theme #page_pc_main_nav [class*=\"MiniModeIconBar_\"],\n  body.md3e-glass-theme #page_pc_main_nav div[class*=\"BadgeWrapper_\"],\n  body.md3e-glass-theme #page_pc_main_nav [class*=\"WindowOpBarContainer_\"] {\n    gap: 7px !important;\n  }\n\n  body.md3e-glass-theme #page_pc_main_nav [class^=\"Bar_\"]:not([class*=\"IconBar_\"]):not([class*=\"SearchWrapper_\"]) {\n    padding: 0 8px 0 4px !important;\n  }\n}\n\n/* --------------------------------------------------------------------------\n   BetterNCM Manager Frosted Glass View\n   -------------------------------------------------------------------------- */\nbody.md3e-glass-theme section.better-ncm-manager.ncmm-show {\n  background: linear-gradient(\n    145deg,\n    rgba(var(--md3e-surface-rgb), calc(var(--md3e-glass-alpha) + 0.18)) 0%,\n    rgba(var(--md3e-surface-lowest-rgb), calc(var(--md3e-glass-alpha) + 0.22)) 100%\n  ) !important;\n  -webkit-backdrop-filter: blur(var(--md3e-glass-blur-sm)) saturate(var(--md3e-glass-saturate)) !important;\n  backdrop-filter: blur(var(--md3e-glass-blur-sm)) saturate(var(--md3e-glass-saturate)) !important;\n  border-radius: var(--md3e-radius-xl) !important;\n  border: var(--md3e-glass-border) !important;\n  box-shadow: var(--md3e-glass-shadow-float) !important;\n  margin: 12px 16px 0 0 !important;\n}\n\nbody.md3e-glass-theme .bncm-mgr .loaded-plugins-list {\n  border-right: 1px solid rgba(var(--md3e-specular-rgb), 0.05);\n}\n\nbody.md3e-glass-theme .bncm-mgr .plugin-btn {\n  border-radius: var(--md3e-radius-pill) !important;\n  padding: 10px 14px !important;\n  transition: transform 220ms var(--md3e-ease-spring-fast), background-color 180ms ease !important;\n}\n\nbody.md3e-glass-theme .bncm-mgr .plugin-btn:not(.plugin-btn-disabled):hover {\n  background: rgba(var(--md3e-specular-rgb), 0.12) !important;\n  transform: none !important;\n}\n\nbody.md3e-glass-theme .bncm-mgr .plugin-btn.selected {\n  background-color: rgba(var(--md3e-primary-rgb), 0.82) !important;\n  background-image: linear-gradient(135deg, rgba(255, 255, 255, 0.14) 0%, rgba(0, 0, 0, 0.10) 100%) !important;\n  color: var(--md3e-on-primary) !important;\n  font-weight: 600;\n}\n\n/* Cull occluded main-shell view, left sidebar & top nav while settled inside full-screen Music Stage (un-cull immediately on transition) */\nbody.md3e-glass-theme.md3e-vinyl-settled.md3e-vinyl-glass:not(.md3e-vinyl-transitioning):not(.rnp-lyric-page-open) .KeepAliveWrapper_kut5be8,\nbody.md3e-glass-theme.md3e-vinyl-settled.md3e-vinyl-glass:not(.md3e-vinyl-transitioning):not(.rnp-lyric-page-open) [class*=\"AppEle_\"] > div[class*=\"should-hide-under-vinyl-mode\"],\nbody.md3e-glass-theme.md3e-vinyl-settled.md3e-vinyl-glass:not(.md3e-vinyl-transitioning):not(.rnp-lyric-page-open) #page_pc_main_tab.md3e-demo-sidebar,\nbody.md3e-glass-theme.md3e-vinyl-settled.md3e-vinyl-glass:not(.md3e-vinyl-transitioning):not(.rnp-lyric-page-open) #page_pc_main_nav {\n  visibility: hidden !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost .LeftScrollContainer_lriil8u [class*=\"ItemContainer_\"]:not([class*=\"NavItemContainer_\"]),\nbody.md3e-glass-theme.md3e-perf-boost .LeftScrollContainer_lriil8u [class*=\"PlayListItemContent_\"] .background {\n  transition: background-color 140ms ease, transform 180ms ease !important;\n}\n\n\n/* --- 03-glass-playbar.css --- */\n/* ==========================================================================\n   03 — Unified Persistent Top-Layer Floating Glass Playbar\n   ========================================================================== */\n\n/* Keep ONE single main footer floating above VinylPageContainer (990) & below Portals/Popovers (1030+) */\nhtml.md3e-glass-active:not(.vinyl-mode):not(.vinyl-mainpage-hidden) body.md3e-glass-theme:not(.md3e-has-minibar):not(.vinyl-mode):not(.md3e-vinyl-open):not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer),\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-vinyl-glass:not(.md3e-has-minibar):not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer) {\n  position: fixed !important;\n  z-index: 998 !important;\n  visibility: hidden !important;\n  pointer-events: none !important;\n  background: transparent !important;\n  background-color: transparent !important;\n  background-image: none !important;\n  border: none !important;\n  box-shadow: none !important;\n  overflow: visible !important;\n  transition: color var(--md3e-vinyl-motion-dur, 320ms) var(--md3e-vinyl-motion-ease, ease);\n}\n\nhtml.md3e-glass-active:not(.vinyl-mode):not(.vinyl-mainpage-hidden) body.md3e-glass-theme.md3e-floating-playbar:not(.md3e-has-minibar):not(.vinyl-mode):not(.md3e-vinyl-open):not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer),\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-vinyl-glass.md3e-floating-playbar:not(.md3e-has-minibar):not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer) {\n  bottom: -104px;\n  left: 16px !important;\n  right: 16px !important;\n  width: auto !important;\n  border-radius: var(--md3e-radius-xl) !important;\n}\n\nhtml.md3e-glass-active:not(.vinyl-mode):not(.vinyl-mainpage-hidden) body.md3e-glass-theme:not(.md3e-floating-playbar):not(.md3e-has-minibar):not(.vinyl-mode):not(.md3e-vinyl-open):not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer),\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-vinyl-glass:not(.md3e-floating-playbar):not(.md3e-has-minibar):not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer) {\n  bottom: -88px;\n  left: 0 !important;\n  right: 0 !important;\n  width: 100% !important;\n  border-radius: var(--md3e-radius-lg) var(--md3e-radius-lg) 0 0 !important;\n}\n\nhtml.md3e-glass-active:not(.vinyl-mode):not(.vinyl-mainpage-hidden) body.md3e-glass-theme.md3e-has-minibar:not(.vinyl-mode):not(.md3e-vinyl-open):not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer),\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar:not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer),\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar:not(.rnp-lyric-page-open):not(.apb-active) footer.should-hide-under-vinyl-mode,\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar.vinyl-mode:not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer),\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar.md3e-vinyl-open:not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer),\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar.vinyl-mode:not(.rnp-lyric-page-open):not(.apb-active) footer.should-hide-under-vinyl-mode,\nhtml.md3e-glass-active .vinyl-mode body.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar:not(.rnp-lyric-page-open):not(.apb-active) footer.should-hide-under-vinyl-mode,\nhtml.md3e-glass-active .vinyl-mainpage-hidden body.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar:not(.rnp-lyric-page-open):not(.apb-active) footer.should-hide-under-vinyl-mode {\n  position: fixed !important;\n  z-index: 998 !important;\n  content-visibility: visible !important;\n  display: block !important;\n  visibility: visible !important;\n  opacity: 1 !important;\n  transform: none !important;\n  pointer-events: auto !important;\n  background: transparent !important;\n  background-color: transparent !important;\n  background-image: none !important;\n  border: none !important;\n  box-shadow: none !important;\n  overflow: visible !important;\n  transition: color var(--md3e-vinyl-motion-dur, 320ms) var(--md3e-vinyl-motion-ease, ease);\n}\n\n/* Keep hidden .page-footer in layout aligned with unified footer so its anchored popovers (Sound Quality, etc.) open at exact coordinates */\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.apb-active) [class*=\"VinylPageContainer_\"] .page-footer {\n  display: block !important;\n  position: fixed !important;\n  bottom: 14px !important;\n  left: 16px !important;\n  right: 16px !important;\n  width: auto !important;\n  height: 76px !important;\n  z-index: 1 !important;\n  opacity: 0 !important;\n  visibility: hidden !important;\n  pointer-events: none !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.md3e-floating-playbar):not(.rnp-lyric-page-open):not(.apb-active) [class*=\"VinylPageContainer_\"] .page-footer {\n  bottom: 0 !important;\n  left: 0 !important;\n  right: 0 !important;\n  width: 100% !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.apb-active) [class*=\"VinylPageContainer_\"] .page-footer * {\n  pointer-events: none !important;\n}\n\n/* Clipped frosted glass pill layer (eliminates square corner dark artifacts; never targets native .page-footer or vinyl stage when vinylGlass is off) */\nhtml.md3e-glass-active:not(.vinyl-mode):not(.vinyl-mainpage-hidden) body.md3e-glass-theme.md3e-has-minibar:not(.vinyl-mode):not(.md3e-vinyl-open):not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer)::before,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar:not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer)::before {\n  content: \"\";\n  position: absolute;\n  inset: 0;\n  border-radius: inherit;\n  overflow: hidden;\n  contain: layout paint style;\n  transform: translate3d(0, 0, 0);\n  backface-visibility: hidden;\n  pointer-events: none;\n  z-index: -1;\n  background-color: rgba(var(--md3e-surface-rgb), var(--md3e-glass-alpha-high));\n  background-image: linear-gradient(\n    180deg,\n    rgba(255, 255, 255, 0.06) 0%,\n    rgba(255, 255, 255, 0) 100%\n  );\n  -webkit-backdrop-filter: blur(var(--md3e-glass-blur-md)) saturate(1.45);\n  backdrop-filter: blur(var(--md3e-glass-blur-md)) saturate(1.45);\n  border: 1px solid rgba(var(--md3e-specular-rgb), var(--md3e-glass-border-alpha));\n  box-shadow: inset 0 1px 0 rgba(var(--md3e-specular-rgb), 0.16), var(--md3e-glass-shadow-float);\n  transition: background-color var(--md3e-vinyl-motion-dur, 320ms) var(--md3e-vinyl-motion-ease, ease), border-color var(--md3e-vinyl-motion-dur, 320ms) var(--md3e-vinyl-motion-ease, ease), box-shadow var(--md3e-vinyl-motion-dur, 320ms) var(--md3e-vinyl-motion-ease, ease);\n}\n\nbody.md3e-glass-theme.md3e-light.md3e-has-minibar:not(.vinyl-mode):not(.md3e-vinyl-open):not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer)::before {\n  background-color: rgba(255, 255, 255, 0.72);\n  background-image: linear-gradient(\n    135deg,\n    rgba(255, 255, 255, 0.35) 0%,\n    rgba(255, 255, 255, 0.05) 100%\n  );\n  border: 1px solid rgba(255, 255, 255, 0.55);\n}\n\nhtml.md3e-glass-active:not(.vinyl-mode):not(.vinyl-mainpage-hidden) body.md3e-glass-theme.md3e-glass-ultra-fast.md3e-has-minibar:not(.vinyl-mode):not(.md3e-vinyl-open):not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer)::before,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-glass-ultra-fast.md3e-has-minibar:not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer)::before {\n  -webkit-backdrop-filter: none;\n  backdrop-filter: none;\n  background-color: rgba(var(--md3e-surface-high-rgb), calc(var(--md3e-glass-alpha) + 0.28));\n}\n\nbody.md3e-glass-theme.md3e-light.md3e-glass-ultra-fast.md3e-has-minibar:not(.vinyl-mode):not(.md3e-vinyl-open):not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer)::before {\n  background-color: rgba(255, 255, 255, 0.86);\n}\n\nhtml.md3e-glass-active:not(.vinyl-mode):not(.vinyl-mainpage-hidden) body.md3e-glass-theme.md3e-glass-deep-frost.md3e-has-minibar:not(.vinyl-mode):not(.md3e-vinyl-open):not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer)::before,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-glass-deep-frost.md3e-has-minibar:not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer)::before {\n  -webkit-backdrop-filter: blur(var(--md3e-glass-blur-sm)) saturate(var(--md3e-glass-saturate));\n  backdrop-filter: blur(var(--md3e-glass-blur-sm)) saturate(var(--md3e-glass-saturate));\n}\n\n/* Perf-Boost (Balanced) main-page playbar: retain live frosted blur, strip saturate() & simplify shadow */\nbody.md3e-glass-theme.md3e-perf-boost.md3e-has-minibar:not(.md3e-glass-deep-frost):not(.md3e-glass-ultra-fast):not(.md3e-vinyl-open):not(.vinyl-mode):not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer)::before {\n  -webkit-backdrop-filter: blur(var(--md3e-glass-blur-md));\n  backdrop-filter: blur(var(--md3e-glass-blur-md));\n  box-shadow: inset 0 1px 0 rgba(var(--md3e-specular-rgb), 0.14), 0 8px 18px -6px rgba(0, 0, 0, 0.34);\n}\n\n/* Smooth ambient blend inside Player View (melts into song stage instead of darkening; gated on vinylGlass) */\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar.md3e-vinyl-open:not(.rnp-lyric-page-open):not(.apb-active) footer::before,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar.vinyl-mode:not(.rnp-lyric-page-open):not(.apb-active) footer::before,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-light.md3e-has-minibar.md3e-vinyl-open:not(.rnp-lyric-page-open):not(.apb-active) footer::before,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-light.md3e-has-minibar.vinyl-mode:not(.rnp-lyric-page-open):not(.apb-active) footer::before {\n  background-color: rgba(var(--md3e-primary-rgb), 0.08);\n  background-image: linear-gradient(\n    180deg,\n    rgba(255, 255, 255, 0.06) 0%,\n    rgba(255, 255, 255, 0) 100%\n  );\n  -webkit-backdrop-filter: blur(14px) saturate(1.24);\n  backdrop-filter: blur(14px) saturate(1.24);\n  border: 1px solid rgba(255, 255, 255, 0.07);\n  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 10px 28px -14px rgba(0, 0, 0, 0.24), 0 0 18px -8px rgba(var(--md3e-primary-rgb), 0.24);\n}\n\n/* Balanced + Perf-Boost inside Player View sits over pre-blurred ambient mesh: omit redundant live blur pass */\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-perf-boost.md3e-has-minibar.md3e-vinyl-open:not(.md3e-glass-deep-frost):not(.md3e-glass-ultra-fast):not(.rnp-lyric-page-open):not(.apb-active) footer::before,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-perf-boost.md3e-has-minibar.vinyl-mode:not(.md3e-glass-deep-frost):not(.md3e-glass-ultra-fast):not(.rnp-lyric-page-open):not(.apb-active) footer::before,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-light.md3e-perf-boost.md3e-has-minibar.md3e-vinyl-open:not(.md3e-glass-deep-frost):not(.md3e-glass-ultra-fast):not(.rnp-lyric-page-open):not(.apb-active) footer::before,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-light.md3e-perf-boost.md3e-has-minibar.vinyl-mode:not(.md3e-glass-deep-frost):not(.md3e-glass-ultra-fast):not(.rnp-lyric-page-open):not(.apb-active) footer::before {\n  -webkit-backdrop-filter: none;\n  backdrop-filter: none;\n  background-color: rgba(var(--md3e-primary-rgb), 0.11);\n  background-image: linear-gradient(\n    180deg,\n    rgba(255, 255, 255, 0.10) 0%,\n    rgba(var(--md3e-surface-high-rgb), 0.14) 55%,\n    rgba(var(--md3e-surface-rgb), 0.22) 100%\n  );\n  border: 1px solid rgba(255, 255, 255, 0.09);\n  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.18), 0 10px 28px -14px rgba(0, 0, 0, 0.26), 0 0 18px -8px rgba(var(--md3e-primary-rgb), 0.24);\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-glass-ultra-fast.md3e-has-minibar.md3e-vinyl-open:not(.rnp-lyric-page-open):not(.apb-active) footer::before,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-glass-ultra-fast.md3e-has-minibar.vinyl-mode:not(.rnp-lyric-page-open):not(.apb-active) footer::before {\n  -webkit-backdrop-filter: none;\n  backdrop-filter: none;\n  background-color: rgba(var(--md3e-primary-container-rgb), 0.26);\n}\n\n/* Native special-bg themes run full-viewport 60FPS WebGL/Canvas; disable live footer backdrop-filter to prevent per-frame readback */\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar.md3e-player-native-bg-yield.md3e-vinyl-open:not(.rnp-lyric-page-open):not(.apb-active) footer::before,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar.md3e-player-native-bg-yield.vinyl-mode:not(.rnp-lyric-page-open):not(.apb-active) footer::before,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-light.md3e-has-minibar.md3e-player-native-bg-yield.md3e-vinyl-open:not(.rnp-lyric-page-open):not(.apb-active) footer::before,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-light.md3e-has-minibar.md3e-player-native-bg-yield.vinyl-mode:not(.rnp-lyric-page-open):not(.apb-active) footer::before {\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  background-color: rgba(16, 18, 28, 0.36) !important;\n  background-image: linear-gradient(\n    180deg,\n    rgba(255, 255, 255, 0.14) 0%,\n    rgba(255, 255, 255, 0.03) 100%\n  ) !important;\n  border: 1px solid rgba(255, 255, 255, 0.14) !important;\n  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.20), 0 8px 20px -10px rgba(0, 0, 0, 0.28) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar.md3e-vinyl-open:not(.rnp-lyric-page-open):not(.apb-active) footer,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar.vinyl-mode:not(.rnp-lyric-page-open):not(.apb-active) footer,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-light.md3e-has-minibar.md3e-vinyl-open:not(.rnp-lyric-page-open):not(.apb-active) footer,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-light.md3e-has-minibar.vinyl-mode:not(.rnp-lyric-page-open):not(.apb-active) footer {\n  --colorBlack1: rgba(255, 255, 255, 0.96) !important;\n  --colorBlack2: rgba(255, 255, 255, 0.88) !important;\n  --colorBlack3: rgba(255, 255, 255, 0.78) !important;\n  --colorBlack4: rgba(255, 255, 255, 0.68) !important;\n  --colorBlack5: rgba(255, 255, 255, 0.56) !important;\n  --colorBlack6: rgba(255, 255, 255, 0.44) !important;\n  --colorBlack7: rgba(255, 255, 255, 0.34) !important;\n  --colorBlack8: rgba(255, 255, 255, 0.22) !important;\n  --colorBlack9: rgba(255, 255, 255, 0.14) !important;\n  --colorBlack10: rgba(255, 255, 255, 0.08) !important;\n  --colorBlack11: rgba(255, 255, 255, 0.05) !important;\n  --colorBlack12: rgba(255, 255, 255, 0.06) !important;\n  --colorFunction1: rgba(255, 255, 255, 0.68) !important;\n  --colorFunction7: rgba(255, 255, 255, 0.86) !important;\n  --colorFunction8: rgba(255, 255, 255, 0.96) !important;\n  --md3e-on-surface-rgb: 255, 255, 255;\n  --md3e-on-surface: rgba(255, 255, 255, 0.95);\n  --md3e-on-surface-muted-rgb: 226, 230, 244;\n  color: rgba(255, 255, 255, 0.94) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar.md3e-vinyl-open:not(.rnp-lyric-page-open):not(.apb-active) footer button:not(#btn_pc_minibar_play):not([data-testid=\"tid_playbar_play_btn\"]):not(.md3e-play-fab) .cmd-icon,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar.vinyl-mode:not(.rnp-lyric-page-open):not(.apb-active) footer button:not(#btn_pc_minibar_play):not([data-testid=\"tid_playbar_play_btn\"]):not(.md3e-play-fab) .cmd-icon {\n  color: rgba(255, 255, 255, 0.90) !important;\n}\n\n/* Strip opaque backgrounds from ALL NCM v3 inner playbar wrappers */\nbody.md3e-glass-theme:not(.apb-active) footer > div,\nbody.md3e-glass-theme:not(.apb-active) footer > div > div,\nbody.md3e-glass-theme:not(.apb-active) footer [class*=\"DefaultBarWrapper_\"],\nbody.md3e-glass-theme:not(.apb-active) footer .default-bar-wrapper,\nbody.md3e-glass-theme:not(.apb-active) footer [class*=\"RowGap_\"],\nbody.md3e-glass-theme:not(.apb-active) footer [class*=\"ColumnGap_\"],\nbody.md3e-glass-theme:not(.apb-active) footer [class*=\"Container_\"]:not([class*=\"StyledSliderContainer_\"]):not([class*=\"SpaceContainer_\"]),\nbody.md3e-glass-theme:not(.apb-active) footer #page_pc_mini_bar,\nbody.md3e-glass-theme:not(.apb-active) footer .side,\nbody.md3e-glass-theme:not(.apb-active) footer .left,\nbody.md3e-glass-theme:not(.apb-active) footer .middle,\nbody.md3e-glass-theme:not(.apb-active) footer .right {\n  background: transparent !important;\n  background-color: transparent !important;\n  background-image: none !important;\n  box-shadow: none !important;\n  border: none !important;\n}\n\n/* Floating Detached Pill Mode */\nhtml.md3e-glass-active:not(.vinyl-mode):not(.vinyl-mainpage-hidden) body.md3e-glass-theme.md3e-has-minibar.md3e-floating-playbar:not(.vinyl-mode):not(.md3e-vinyl-open):not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar.md3e-floating-playbar:not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar.md3e-floating-playbar:not(.rnp-lyric-page-open):not(.apb-active) footer.should-hide-under-vinyl-mode,\n.vinyl-mode body.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar.md3e-floating-playbar:not(.rnp-lyric-page-open):not(.apb-active) footer.should-hide-under-vinyl-mode,\n.vinyl-mainpage-hidden body.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar.md3e-floating-playbar:not(.rnp-lyric-page-open):not(.apb-active) footer.should-hide-under-vinyl-mode {\n  bottom: 14px;\n  left: 16px !important;\n  right: 16px !important;\n  width: auto !important;\n  height: 76px !important;\n  border-radius: var(--md3e-radius-xl) !important;\n}\n\n/* Docked Glass Mode */\nhtml.md3e-glass-active:not(.vinyl-mode):not(.vinyl-mainpage-hidden) body.md3e-glass-theme.md3e-has-minibar:not(.md3e-floating-playbar):not(.vinyl-mode):not(.md3e-vinyl-open):not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar:not(.md3e-floating-playbar):not(.rnp-lyric-page-open):not(.apb-active) footer:not(.page-footer),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar:not(.md3e-floating-playbar):not(.rnp-lyric-page-open):not(.apb-active) footer.should-hide-under-vinyl-mode,\n.vinyl-mode body.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar:not(.md3e-floating-playbar):not(.rnp-lyric-page-open):not(.apb-active) footer.should-hide-under-vinyl-mode,\n.vinyl-mainpage-hidden body.md3e-glass-theme.md3e-vinyl-glass.md3e-has-minibar:not(.md3e-floating-playbar):not(.rnp-lyric-page-open):not(.apb-active) footer.should-hide-under-vinyl-mode {\n  bottom: 0;\n  left: 0 !important;\n  right: 0 !important;\n  width: 100% !important;\n  border-radius: var(--md3e-radius-lg) var(--md3e-radius-lg) 0 0 !important;\n}\n\n/* First-Play Smooth Entrance (uses bottom + child fade-in; zero transform/opacity on footer backdrop root) */\nbody.md3e-glass-theme.md3e-has-minibar.md3e-floating-playbar:not(.rnp-lyric-page-open):not(.apb-active) footer.md3e-playbar-entering {\n  animation: md3e-playbar-rise 520ms cubic-bezier(0.22, 1, 0.36, 1) both;\n}\n\nbody.md3e-glass-theme.md3e-has-minibar:not(.md3e-floating-playbar):not(.rnp-lyric-page-open):not(.apb-active) footer.md3e-playbar-entering {\n  animation: md3e-playbar-rise-docked 460ms cubic-bezier(0.22, 1, 0.36, 1) both;\n}\n\nbody.md3e-glass-theme.md3e-has-minibar:not(.rnp-lyric-page-open):not(.apb-active) footer.md3e-playbar-entering #page_pc_mini_bar {\n  animation: md3e-fade-in 300ms 40ms var(--md3e-ease-effects) both;\n}\n\n/* Circular placeholder & smooth cover image fade-in (prevents broken-icon / empty-box flash on first play) */\nbody.md3e-glass-theme:not(.apb-active) footer .miniVinylWrapper,\nbody.md3e-glass-theme:not(.apb-active) footer [class*=\"vinylImgCls_\"] {\n  background-color: rgba(var(--md3e-surface-high-rgb), 0.55) !important;\n  border-radius: 50% !important;\n  overflow: hidden !important;\n  contain: layout paint style;\n}\n\nbody.md3e-glass-theme footer #page_pc_mini_bar img {\n  transition: opacity 220ms ease;\n}\n\nbody.md3e-glass-theme footer #page_pc_mini_bar img.md3e-img-pending {\n  opacity: 0 !important;\n}\n\n/* Preserve NCM's circular spinning vinyl disc inside playbar */\nbody.md3e-glass-theme.md3e-is-playing footer:not(.page-footer) #page_pc_mini_bar img {\n  box-shadow: 0 4px 14px -2px rgba(var(--md3e-primary-rgb), 0.45);\n}\n\n/* Strip invisible clipped shadow on spinning disc inside overflow:hidden wrapper under perf-boost */\nbody.md3e-glass-theme.md3e-perf-boost.md3e-is-playing footer:not(.page-footer) #page_pc_mini_bar img {\n  box-shadow: none !important;\n}\n\n/* Keep playbar CD disc spinning while playing inside Vinyl Stage (overrides NCM's hidden-minibar pause; gated on vinylGlass) */\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-is-playing.md3e-vinyl-open:not(.md3e-page-hidden) footer .miniVinylWrapper,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-is-playing.md3e-vinyl-open:not(.md3e-page-hidden) footer [class*=\"vinylImgCls_\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-is-playing.md3e-vinyl-open:not(.md3e-page-hidden) footer .miniVinylWrapper *,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-is-playing.vinyl-mode:not(.md3e-page-hidden) footer .miniVinylWrapper,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-is-playing.vinyl-mode:not(.md3e-page-hidden) footer [class*=\"vinylImgCls_\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-is-playing.vinyl-mode:not(.md3e-page-hidden) footer .miniVinylWrapper * {\n  animation-play-state: running !important;\n}\n\n/* Classic Transparent Flanking Controls (Prev / Next / Mode / Heart) */\nbody.md3e-glass-theme footer .middle .btns button:not(#btn_pc_minibar_play):not([data-testid=\"tid_playbar_play_btn\"]):not(.md3e-play-fab) {\n  background: transparent !important;\n  background-image: none !important;\n  box-shadow: none !important;\n  border: none !important;\n}\n\n/* Classic Clean Circular Play / Pause Button (Strictly center button only, crisp white icon) */\nbody.md3e-glass-theme footer #btn_pc_minibar_play,\nbody.md3e-glass-theme footer [data-testid=\"tid_playbar_play_btn\"],\nbody.md3e-glass-theme footer .md3e-play-fab,\nbody.md3e-glass-theme.md3e-is-playing footer #btn_pc_minibar_play,\nbody.md3e-glass-theme.md3e-is-playing footer [data-testid=\"tid_playbar_play_btn\"],\nbody.md3e-glass-theme.md3e-is-playing footer .md3e-play-fab {\n  background-color: rgba(var(--md3e-primary-rgb), 0.90) !important;\n  background-image: linear-gradient(\n    135deg,\n    rgba(255, 255, 255, 0.16) 0%,\n    rgba(0, 0, 0, 0.10) 100%\n  ) !important;\n  color: #ffffff !important;\n  border: none !important;\n  border-radius: 50% !important;\n  box-shadow: 0 5px 16px -3px rgba(var(--md3e-primary-rgb), 0.58), 0 0 12px -2px rgba(var(--md3e-primary-rgb), 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.28) !important;\n  transition:\n    background-color 480ms var(--md3e-ease-effects),\n    box-shadow 480ms var(--md3e-ease-effects) !important;\n}\n\nbody.md3e-glass-theme:not(.apb-active) footer #btn_pc_minibar_play,\nbody.md3e-glass-theme:not(.apb-active) footer [data-testid=\"tid_playbar_play_btn\"],\nbody.md3e-glass-theme:not(.apb-active) footer .md3e-play-fab {\n  transition:\n    background-color 480ms var(--md3e-ease-effects),\n    box-shadow 480ms var(--md3e-ease-effects),\n    transform 240ms var(--md3e-ease-spring) !important;\n}\n\nbody.md3e-glass-theme footer #btn_pc_minibar_play:hover,\nbody.md3e-glass-theme footer [data-testid=\"tid_playbar_play_btn\"]:hover,\nbody.md3e-glass-theme footer .md3e-play-fab:hover {\n  background-color: rgba(var(--md3e-primary-rgb), 0.98) !important;\n  background-image: linear-gradient(\n    135deg,\n    rgba(255, 255, 255, 0.24) 0%,\n    rgba(0, 0, 0, 0.06) 100%\n  ) !important;\n  color: #ffffff !important;\n}\n\nbody.md3e-glass-theme:not(.apb-active) footer #btn_pc_minibar_play:hover,\nbody.md3e-glass-theme:not(.apb-active) footer [data-testid=\"tid_playbar_play_btn\"]:hover,\nbody.md3e-glass-theme:not(.apb-active) footer .md3e-play-fab:hover {\n  transform: scale(1.07) !important;\n}\n\nbody.md3e-glass-theme footer #btn_pc_minibar_play,\nbody.md3e-glass-theme footer #btn_pc_minibar_play:hover,\nbody.md3e-glass-theme footer #btn_pc_minibar_play .cmd-icon,\nbody.md3e-glass-theme footer #btn_pc_minibar_play:hover .cmd-icon,\nbody.md3e-glass-theme footer #btn_pc_minibar_play .cmd-assignedColor-icon,\nbody.md3e-glass-theme footer #btn_pc_minibar_play:hover .cmd-assignedColor-icon,\nbody.md3e-glass-theme footer #btn_pc_minibar_play .icon,\nbody.md3e-glass-theme footer #btn_pc_minibar_play:hover .icon,\nbody.md3e-glass-theme footer #btn_pc_minibar_play svg,\nbody.md3e-glass-theme footer #btn_pc_minibar_play:hover svg,\nbody.md3e-glass-theme footer [data-testid=\"tid_playbar_play_btn\"],\nbody.md3e-glass-theme footer [data-testid=\"tid_playbar_play_btn\"]:hover,\nbody.md3e-glass-theme footer [data-testid=\"tid_playbar_play_btn\"] .cmd-icon,\nbody.md3e-glass-theme footer [data-testid=\"tid_playbar_play_btn\"]:hover .cmd-icon,\nbody.md3e-glass-theme footer [data-testid=\"tid_playbar_play_btn\"] svg,\nbody.md3e-glass-theme footer [data-testid=\"tid_playbar_play_btn\"]:hover svg,\nbody.md3e-glass-theme footer .md3e-play-fab,\nbody.md3e-glass-theme footer .md3e-play-fab:hover,\nbody.md3e-glass-theme footer .md3e-play-fab .cmd-icon,\nbody.md3e-glass-theme footer .md3e-play-fab:hover .cmd-icon,\nbody.md3e-glass-theme footer .md3e-play-fab .cmd-assignedColor-icon,\nbody.md3e-glass-theme footer .md3e-play-fab:hover .cmd-assignedColor-icon,\nbody.md3e-glass-theme footer .md3e-play-fab .icon,\nbody.md3e-glass-theme footer .md3e-play-fab:hover .icon,\nbody.md3e-glass-theme footer .md3e-play-fab svg,\nbody.md3e-glass-theme footer .md3e-play-fab:hover svg {\n  --ic272p3-2: #ffffff !important;\n  color: #ffffff !important;\n  opacity: 1 !important;\n  visibility: visible !important;\n}\n\nbody.md3e-glass-theme:not(.apb-active) footer #btn_pc_minibar_play:active,\nbody.md3e-glass-theme:not(.apb-active) footer [data-testid=\"tid_playbar_play_btn\"]:active,\nbody.md3e-glass-theme:not(.apb-active) footer .md3e-play-fab:active {\n  transform: scale(0.92) !important;\n}\n\n/* Secondary Playbar Control Icons */\nbody.md3e-glass-theme:not(.apb-active) footer .cmd-icon {\n  transition: transform 200ms var(--md3e-ease-spring-fast), color 160ms ease !important;\n}\n\nbody.md3e-glass-theme:not(.apb-active) footer button:not(.md3e-play-fab):not(#btn_pc_minibar_play):not([data-testid=\"tid_playbar_play_btn\"]):hover .cmd-icon {\n  transform: scale(1.12);\n  color: var(--md3e-primary) !important;\n}\n\nbody.md3e-glass-theme.apb-active footer .cmd-icon {\n  transition: color 160ms ease !important;\n}\n\nbody.md3e-glass-theme.apb-active footer button:not(.md3e-play-fab):not(#btn_pc_minibar_play):not([data-testid=\"tid_playbar_play_btn\"]):hover .cmd-icon {\n  color: var(--md3e-primary) !important;\n}\n\nbody.md3e-glass-theme.apb-active footer .cmd-button:active {\n  transform: none !important;\n}\n\n/* --------------------------------------------------------------------------\n   Progress Slider & Glowing Flowing-Light Track\n   -------------------------------------------------------------------------- */\nbody.md3e-glass-theme.md3e-floating-playbar:not(.apb-active) footer [class*=\"SpaceContainer_\"] {\n  position: absolute !important;\n  top: 0 !important;\n  left: calc(var(--md3e-radius-xl) + 4px) !important;\n  right: calc(var(--md3e-radius-xl) + 4px) !important;\n  width: auto !important;\n  height: 0 !important;\n  padding: 0 !important;\n  margin: 0 !important;\n  overflow: visible !important;\n  visibility: visible !important;\n  opacity: 1 !important;\n  z-index: 12 !important;\n}\n\nbody.md3e-glass-theme:not(.md3e-floating-playbar):not(.apb-active) footer [class*=\"SpaceContainer_\"] {\n  position: absolute !important;\n  top: 0 !important;\n  left: 0 !important;\n  right: 0 !important;\n  width: 100% !important;\n  height: 0 !important;\n  padding: 0 !important;\n  margin: 0 !important;\n  overflow: visible !important;\n  visibility: visible !important;\n  opacity: 1 !important;\n  z-index: 12 !important;\n}\n\nbody.md3e-glass-theme:not(.apb-active) footer [class*=\"StyledSliderContainer_\"],\nbody.md3e-glass-theme:not(.apb-active) footer .slider-default {\n  position: absolute !important;\n  left: 0 !important;\n  right: 0 !important;\n  width: 100% !important;\n  margin: 0 !important;\n  padding: 0 !important;\n  background: transparent !important;\n  background-color: transparent !important;\n  border-radius: var(--md3e-radius-pill) !important;\n  overflow: visible !important;\n  visibility: visible !important;\n  opacity: 1 !important;\n  cursor: pointer !important;\n  z-index: 12 !important;\n  transition: height 180ms var(--md3e-ease-spring-fast), top 180ms var(--md3e-ease-spring-fast) !important;\n}\n\nbody.md3e-glass-theme:not(.apb-active) footer [class*=\"StyledSliderContainer_\"]:not(:hover):not(.dragging),\nbody.md3e-glass-theme:not(.apb-active) footer .slider-default:not(:hover):not(.dragging) {\n  height: 3px !important;\n  top: 0 !important;\n}\n\nbody.md3e-glass-theme:not(.apb-active) footer [class*=\"StyledSliderContainer_\"]:hover,\nbody.md3e-glass-theme:not(.apb-active) footer .slider-default:hover,\nbody.md3e-glass-theme:not(.apb-active) footer [class*=\"StyledSliderContainer_\"].dragging,\nbody.md3e-glass-theme:not(.apb-active) footer .slider-default.dragging {\n  height: 6px !important;\n  top: -1px !important;\n}\n\nbody.md3e-glass-theme:not(.apb-active) footer [class*=\"StyledSliderContainer_\"]::before,\nbody.md3e-glass-theme:not(.apb-active) footer .slider-default::before {\n  height: 100% !important;\n  background: rgba(var(--md3e-specular-rgb), 0.16) !important;\n  border-radius: var(--md3e-radius-pill) !important;\n}\n\nbody.md3e-glass-theme.md3e-light:not(.vinyl-mode):not(.md3e-vinyl-open):not(.apb-active) footer [class*=\"StyledSliderContainer_\"]::before,\nbody.md3e-glass-theme.md3e-light:not(.vinyl-mode):not(.md3e-vinyl-open):not(.apb-active) footer .slider-default::before {\n  background: rgba(18, 22, 36, 0.12) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.apb-active) footer [class*=\"StyledSliderContainer_\"]::before,\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.apb-active) footer [class*=\"StyledSliderContainer_\"]::before,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.apb-active) footer .slider-default::before,\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.apb-active) footer .slider-default::before {\n  background: rgba(255, 255, 255, 0.18) !important;\n}\n\nbody.md3e-glass-theme:not(.apb-active) footer [class*=\"StyledSliderContainer_\"] .cache,\nbody.md3e-glass-theme:not(.apb-active) footer .slider-default .cache {\n  display: none !important;\n}\n\nbody.md3e-glass-theme:not(.apb-active) footer [class*=\"StyledSliderContainer_\"] .track,\nbody.md3e-glass-theme:not(.apb-active) footer .slider-default .track {\n  position: relative;\n  height: 100% !important;\n  min-height: 3px !important;\n  overflow: hidden !important;\n  visibility: visible !important;\n  opacity: 1 !important;\n  contain: layout paint style;\n  border-radius: var(--md3e-radius-pill) !important;\n  background-color: rgb(var(--md3e-primary-rgb)) !important;\n  background-image: linear-gradient(\n    90deg,\n    rgba(255, 255, 255, 0.06) 0%,\n    rgba(255, 255, 255, 0.34) 100%\n  ) !important;\n  box-shadow: 0 0 10px rgba(var(--md3e-primary-rgb), 0.85), 0 0 22px rgba(var(--md3e-primary-rgb), 0.44) !important;\n  transition: background-color 480ms var(--md3e-ease-effects), box-shadow 480ms var(--md3e-ease-effects) !important;\n}\n\n/* Flowing-Light Beam sweeping smoothly inside the glowing track */\n.md3e-flow-beam {\n  position: absolute;\n  top: 0;\n  bottom: 0;\n  left: 0;\n  width: 54%;\n  border-radius: var(--md3e-radius-pill);\n  background: linear-gradient(\n    90deg,\n    rgba(255, 255, 255, 0) 0%,\n    rgba(255, 255, 255, 0.38) 24%,\n    rgba(255, 255, 255, 1) 50%,\n    rgba(255, 255, 255, 0.38) 76%,\n    rgba(255, 255, 255, 0) 100%\n  );\n  opacity: 0;\n  pointer-events: none;\n  transition: opacity 240ms ease;\n}\n\nbody.md3e-glass-theme.md3e-flow-enabled.md3e-is-playing:not(.apb-active) .md3e-flow-beam {\n  opacity: 1;\n  animation: md3e-flow-sweep 2.0s linear infinite;\n}\n\nbody.md3e-glass-theme.md3e-flow-enabled.md3e-is-playing:not(.md3e-page-hidden):not(.apb-active) .md3e-flow-beam {\n  will-change: transform;\n}\n\nbody.md3e-glass-theme.apb-active .md3e-flow-beam {\n  display: none !important;\n  animation: none !important;\n  will-change: auto !important;\n}\n\n/* Leading-edge luminous spark at progress head while playing */\nbody.md3e-glass-theme.md3e-flow-enabled.md3e-is-playing:not(.apb-active) footer:not(.page-footer) [class*=\"StyledSliderContainer_\"] .track::after,\nbody.md3e-glass-theme.md3e-flow-enabled.md3e-is-playing:not(.apb-active) footer:not(.page-footer) .slider-default .track::after {\n  content: \"\";\n  position: absolute;\n  right: 0;\n  top: 0;\n  bottom: 0;\n  width: 7px;\n  border-radius: 50%;\n  background: #ffffff;\n  box-shadow: 0 0 10px 2px rgba(255, 255, 255, 0.96), 0 0 18px 3px rgba(var(--md3e-primary-rgb), 0.94);\n  pointer-events: none;\n}\n\nbody.md3e-glass-theme:not(.apb-active) footer [class*=\"StyledSliderContainer_\"] .thumb,\nbody.md3e-glass-theme:not(.apb-active) footer .slider-default .thumb {\n  background: #ffffff !important;\n  border: 2.5px solid rgb(var(--md3e-primary-rgb)) !important;\n  box-shadow: 0 0 10px rgba(var(--md3e-primary-rgb), 0.72) !important;\n  transition:\n    border-color 480ms var(--md3e-ease-effects),\n    box-shadow 480ms var(--md3e-ease-effects),\n    transform 180ms var(--md3e-ease-spring),\n    opacity 140ms ease !important;\n}\n\nbody.md3e-glass-theme:not(.apb-active) footer [class*=\"StyledSliderContainer_\"]:not(:hover):not(.dragging) .thumb,\nbody.md3e-glass-theme:not(.apb-active) footer .slider-default:not(:hover):not(.dragging) .thumb {\n  opacity: 0 !important;\n  transform: translate(-50%, -50%) scale(0.2) !important;\n}\n\nbody.md3e-glass-theme:not(.apb-active) footer [class*=\"StyledSliderContainer_\"]:hover .thumb,\nbody.md3e-glass-theme:not(.apb-active) footer .slider-default:hover .thumb,\nbody.md3e-glass-theme:not(.apb-active) footer [class*=\"StyledSliderContainer_\"].dragging .thumb,\nbody.md3e-glass-theme:not(.apb-active) footer .slider-default.dragging .thumb {\n  display: block !important;\n  opacity: 1 !important;\n  width: 15px !important;\n  height: 15px !important;\n  top: 50% !important;\n  transform: translate(-50%, -50%) scale(1) !important;\n}\n\nbody.md3e-glass-theme:not(.apb-active) footer:not(.page-footer) .curtime-thumb .cmd-button {\n  background: rgba(var(--md3e-surface-high-rgb), 0.92) !important;\n  -webkit-backdrop-filter: blur(10px) !important;\n  backdrop-filter: blur(10px) !important;\n  color: var(--md3e-on-surface) !important;\n  border: var(--md3e-glass-border) !important;\n  border-radius: var(--md3e-radius-pill) !important;\n  padding: 4px 12px !important;\n  box-shadow: var(--md3e-glass-shadow) !important;\n}\n\nbody.md3e-glass-theme:not(.apb-active) footer:not(.page-footer) [class*=\"MinibarHoverMask_\"] {\n  display: none !important;\n  opacity: 0 !important;\n  pointer-events: none !important;\n}\n\n/* Volume Glass Tooltip */\nbody.md3e-glass-theme [class*=\"volumnTooltipCss_\"] {\n  z-index: 1090 !important;\n  background: rgba(var(--md3e-surface-high-rgb), 0.90) !important;\n  -webkit-backdrop-filter: blur(var(--md3e-glass-blur)) !important;\n  backdrop-filter: blur(var(--md3e-glass-blur)) !important;\n  border: var(--md3e-glass-border) !important;\n  border-radius: var(--md3e-radius-md) !important;\n  box-shadow: var(--md3e-glass-highlight), var(--md3e-glass-shadow-float) !important;\n}\n\nbody.md3e-glass-theme .cmd-popover-wrapper [class*=\"volumnTooltipCss_\"] {\n  background: transparent !important;\n  background-color: transparent !important;\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  border: none !important;\n  box-shadow: none !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost:not(.apb-active) footer [class*=\"StyledSliderContainer_\"] .track,\nbody.md3e-glass-theme.md3e-perf-boost:not(.apb-active) footer .slider-default .track {\n  box-shadow: 0 0 8px rgba(var(--md3e-primary-rgb), 0.78) !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost.md3e-flow-enabled.md3e-is-playing:not(.apb-active) footer:not(.page-footer) [class*=\"StyledSliderContainer_\"] .track::after,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-flow-enabled.md3e-is-playing:not(.apb-active) footer:not(.page-footer) .slider-default .track::after {\n  box-shadow: 0 0 8px 1px rgba(255, 255, 255, 0.90) !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost.md3e-flow-enabled.md3e-is-playing:not(.apb-active) .md3e-flow-beam {\n  animation: md3e-flow-sweep 3.6s steps(36, end) infinite;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost.md3e-window-unfocused.md3e-flow-enabled.md3e-is-playing .md3e-flow-beam {\n  animation-play-state: paused !important;\n}\n\nbody.md3e-glass-theme.md3e-page-hidden .md3e-flow-beam {\n  animation-play-state: paused !important;\n}\n\n/* Complete isolation for native Vinyl player footer when Unified Player Glass (vinylGlass) is OFF */\nbody.md3e-glass-theme:not(.md3e-vinyl-glass) [class*=\"VinylPageContainer_\"] footer::before,\nbody.md3e-glass-theme:not(.md3e-vinyl-glass) [class*=\"VinylPageContainer_\"] .page-footer::before,\nhtml.vinyl-mode body.md3e-glass-theme:not(.md3e-vinyl-glass) footer::before,\nbody.md3e-glass-theme:not(.md3e-vinyl-glass).vinyl-mode footer::before,\nbody.md3e-glass-theme:not(.md3e-vinyl-glass).md3e-vinyl-open footer::before {\n  content: none !important;\n  display: none !important;\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n}\n\nbody.md3e-glass-theme:not(.md3e-vinyl-glass):not(.rnp-lyric-page-open) [class*=\"VinylPageContainer_\"] .page-footer .md3e-flow-beam,\nbody.md3e-glass-theme:not(.md3e-vinyl-glass) [class*=\"VinylPageContainer_\"] .page-footer .md3e-flow-beam,\nbody.md3e-glass-theme:not(.md3e-vinyl-glass) [class*=\"VinylPageContainer_\"] .page-footer .track::after {\n  display: none !important;\n  animation: none !important;\n  content: none !important;\n}\n\n/* Eliminate Chromium 91 backdrop-filter:blur(120px) flicker over scrolling lyrics/buttons on native Vinyl playbar when vinylGlass is OFF */\nbody.md3e-glass-theme:not(.md3e-vinyl-glass):not(.rnp-lyric-page-open) [class*=\"VinylPageContainer_\"] [class*=\"VinylPageBarWrapper_\"] {\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n}\n\n/* Pause redundant playbar mini-disc spin & flow beam over full-viewport 60FPS native special themes */\nbody.md3e-glass-theme.md3e-player-native-bg-yield.md3e-vinyl-open:not(.rnp-lyric-page-open) footer .miniVinylWrapper,\nbody.md3e-glass-theme.md3e-player-native-bg-yield.md3e-vinyl-open:not(.rnp-lyric-page-open) footer [class*=\"vinylImgCls_\"],\nbody.md3e-glass-theme.md3e-player-native-bg-yield.md3e-vinyl-open:not(.rnp-lyric-page-open) footer .miniVinylWrapper *,\nbody.md3e-glass-theme.md3e-player-native-bg-yield.vinyl-mode:not(.rnp-lyric-page-open) footer .miniVinylWrapper,\nbody.md3e-glass-theme.md3e-player-native-bg-yield.vinyl-mode:not(.rnp-lyric-page-open) footer [class*=\"vinylImgCls_\"],\nbody.md3e-glass-theme.md3e-player-native-bg-yield.vinyl-mode:not(.rnp-lyric-page-open) footer .miniVinylWrapper *,\nbody.md3e-glass-theme.md3e-player-native-bg-yield.md3e-vinyl-open:not(.rnp-lyric-page-open) footer .md3e-flow-beam,\nbody.md3e-glass-theme.md3e-player-native-bg-yield.vinyl-mode:not(.rnp-lyric-page-open) footer .md3e-flow-beam {\n  animation-play-state: paused !important;\n  will-change: auto !important;\n}\n\n\n/* --- 04-glass-content.css --- */\n/* ==========================================================================\n   04 — Glass Cards, Track Tables, Comment Grid, Modals, Chips & Scrollbars\n   (Zero backdrop-filter on repeating scroll items for rock-solid 60 FPS)\n   ========================================================================== */\n\n/* Buttons & Interactive Pills */\nbody.md3e-glass-theme .cmd-button {\n  border-radius: var(--md3e-radius-pill) !important;\n  transition:\n    transform 220ms var(--md3e-ease-spring-fast),\n    background-color 480ms var(--md3e-ease-effects),\n    border-color 420ms var(--md3e-ease-effects),\n    color 420ms var(--md3e-ease-effects),\n    box-shadow 480ms var(--md3e-ease-effects) !important;\n}\n\nbody.md3e-glass-theme .cmd-button:not([data-testid*=\"searchbox\"]):not(.prefix-icon):active {\n  transform: scale(0.95) !important;\n}\n\n/* Isolate native Vinyl player buttons when Unified Player Glass (vinylGlass) is OFF */\nbody.md3e-glass-theme:not(.md3e-vinyl-glass) [class*=\"VinylPageContainer_\"] .page-footer .cmd-button,\nbody.md3e-glass-theme:not(.md3e-vinyl-glass) [class*=\"VinylPageContainer_\"] .page-header .cmd-button,\nbody.md3e-glass-theme:not(.md3e-vinyl-glass) [class*=\"VinylPageContainer_\"] .ButtonWrapper_b9k7ons.cmd-button-surface-pri {\n  transition: none !important;\n}\n\nbody.md3e-glass-theme:not(.md3e-vinyl-glass) [class*=\"VinylPageContainer_\"] .page-footer .cmd-button.unfold-button {\n  border-radius: 8px !important;\n}\n\nbody.md3e-glass-theme:not(.md3e-vinyl-glass) [class*=\"VinylPageContainer_\"] .page-footer .cmd-button:not([data-testid*=\"searchbox\"]):not(.prefix-icon):active,\nbody.md3e-glass-theme:not(.md3e-vinyl-glass) [class*=\"VinylPageContainer_\"] .page-header .cmd-button:not([data-testid*=\"searchbox\"]):not(.prefix-icon):active {\n  transform: none !important;\n}\n\n/* Smooth Color Transition for NCM Native Primary Gradient Buttons (No background override so transparent icon buttons stay untouched) */\nbody.md3e-glass-theme .ButtonWrapper_b9k7ons.cmd-button-surface-pri {\n  transition:\n    --colorSecondary1_1 480ms var(--md3e-ease-effects),\n    --colorSecondary1_2 480ms var(--md3e-ease-effects),\n    transform 220ms var(--md3e-ease-spring-fast),\n    background-color 480ms var(--md3e-ease-effects),\n    border-color 420ms var(--md3e-ease-effects),\n    color 420ms var(--md3e-ease-effects),\n    box-shadow 480ms var(--md3e-ease-effects) !important;\n}\n\n/* --------------------------------------------------------------------------\n   Translucent Borderless Glass Cards (Exact O(1) NCM v3 selectors, clean clip)\n   -------------------------------------------------------------------------- */\nbody.md3e-glass-theme .containerCls_c1ii1sfs,\nbody.md3e-glass-theme .containerCls_c1l5x0a1 {\n  background: transparent !important;\n  border: none !important;\n  border-radius: 0 !important;\n  box-shadow: none !important;\n  transform: none !important;\n}\n\nbody.md3e-glass-theme .StyledRankCard_sb4p4u0,\nbody.md3e-glass-theme .StyledRankCard_s1spz76m,\nbody.md3e-glass-theme .containerCls_c1t4iqps,\nbody.md3e-glass-theme .CardWrapper_c1b16vo,\nbody.md3e-glass-theme .CardWrapper_cd5xsai,\nbody.md3e-glass-theme .CardWrapper_c1uukv92.cmd-card:not(.playlist-card):not(.frcard):not(.simplecard),\nbody.md3e-glass-theme .CardWrapper_c106x6oq,\nbody.md3e-glass-theme .md3e-demo-card {\n  position: relative;\n  background: linear-gradient(\n    145deg,\n    rgba(var(--md3e-surface-high-rgb), calc(var(--md3e-glass-alpha) * 0.44)) 0%,\n    rgba(var(--md3e-surface-rgb), calc(var(--md3e-glass-alpha) * 0.28)) 100%\n  ) !important;\n  border: none !important;\n  border-radius: 12px !important;\n  box-shadow: 0 5px 16px -4px rgba(0, 0, 0, 0.26), inset 0 1px 0 rgba(var(--md3e-specular-rgb), 0.035) !important;\n  overflow: hidden !important;\n  box-sizing: border-box !important;\n  contain: layout paint style;\n  transition:\n    transform 260ms var(--md3e-ease-spring),\n    background 180ms var(--md3e-ease-effects) !important;\n}\n\nbody.md3e-glass-theme .StyledRankCard_sb4p4u0:hover,\nbody.md3e-glass-theme .StyledRankCard_s1spz76m:hover,\nbody.md3e-glass-theme .containerCls_c1t4iqps:hover,\nbody.md3e-glass-theme .CardWrapper_c1b16vo:hover,\nbody.md3e-glass-theme .CardWrapper_cd5xsai:hover,\nbody.md3e-glass-theme .CardWrapper_c1uukv92.cmd-card:not(.playlist-card):not(.frcard):not(.simplecard):hover,\nbody.md3e-glass-theme .md3e-demo-card:hover {\n  background: linear-gradient(\n    145deg,\n    rgba(var(--md3e-surface-high-rgb), calc(var(--md3e-glass-alpha) * 0.62)) 0%,\n    rgba(var(--md3e-surface-rgb), calc(var(--md3e-glass-alpha) * 0.42)) 100%\n  ) !important;\n  transform: translateY(-2px) !important;\n  box-shadow: var(--md3e-glass-shadow-float) !important;\n}\n\nbody.md3e-glass-theme .CardWrapper_c106x6oq:hover {\n  background: linear-gradient(\n    145deg,\n    rgba(var(--md3e-surface-high-rgb), calc(var(--md3e-glass-alpha) * 0.60)) 0%,\n    rgba(var(--md3e-surface-rgb), calc(var(--md3e-glass-alpha) * 0.40)) 100%\n  ) !important;\n}\n\n/* Featured Discover Hero Cards & Native Playlist Cards (Preserve colored strip + clean 12px outer clip, zero double shadows) */\nbody.md3e-glass-theme [class*=\"GridCarouselWrapper_\"] {\n  padding-top: 6px !important;\n  padding-bottom: 6px !important;\n}\n\nbody.md3e-glass-theme [class*=\"GridCarouselWrapper_\"] .content {\n  padding-top: 4px !important;\n  padding-bottom: 6px !important;\n  margin-top: 0 !important;\n  margin-bottom: 0 !important;\n}\n\nbody.md3e-glass-theme [class*=\"StyledScrollContainer_\"],\nbody.md3e-glass-theme [class*=\"InnerScrollContainer_\"] {\n  padding-top: 6px !important;\n}\n\nbody.md3e-glass-theme .CardWrapper_c9y033y,\nbody.md3e-glass-theme .CardWrapper_c1joonit {\n  border-radius: 12px !important;\n  overflow: hidden !important;\n  background: transparent !important;\n  border: none !important;\n  box-shadow: none !important;\n  contain: layout paint style;\n  transition: transform 260ms var(--md3e-ease-spring) !important;\n}\n\nbody.md3e-glass-theme .CardWrapper_c9y033y:hover,\nbody.md3e-glass-theme .CardWrapper_c1joonit:hover {\n  transform: translateY(-2px) !important;\n}\n\nbody.md3e-glass-theme .CardWrapper_c9y033y .playlist-card.frcard,\nbody.md3e-glass-theme .CardWrapper_c1joonit .playlist-card.frcard {\n  border-radius: 12px !important;\n  overflow: hidden !important;\n  border: none !important;\n  box-shadow: none !important;\n}\n\nbody.md3e-glass-theme .CardWrapper_c9y033y .playlist-card.frcard .cmd-card-body .name,\nbody.md3e-glass-theme .CardWrapper_c9y033y .playlist-card.frcard .cmd-card-body .footer .name,\nbody.md3e-glass-theme .CardWrapper_c1joonit .playlist-card.frcard .cmd-card-body .name,\nbody.md3e-glass-theme .CardWrapper_c1joonit .playlist-card.frcard .cmd-card-body .footer .name {\n  color: rgba(255, 255, 255, 0.96) !important;\n}\n\nbody.md3e-glass-theme .CardWrapper_c9y033y .playlist-card.simplecard,\nbody.md3e-glass-theme .CardWrapper_c1joonit .playlist-card.simplecard {\n  background: transparent !important;\n  border: none !important;\n  box-shadow: none !important;\n}\n\nbody.md3e-glass-theme .CardWrapper_c9y033y .playlist-card.simplecard:hover,\nbody.md3e-glass-theme .CardWrapper_c1joonit .playlist-card.simplecard:hover {\n  background: transparent !important;\n  box-shadow: none !important;\n}\n\nbody.md3e-glass-theme .CardWrapper_c9y033y .playlist-card.simplecard .cover-wrapper,\nbody.md3e-glass-theme .CardWrapper_c9y033y .playlist-card.simplecard .cover-img,\nbody.md3e-glass-theme .CardWrapper_c1joonit .playlist-card.simplecard .cover-wrapper,\nbody.md3e-glass-theme .CardWrapper_c1joonit .playlist-card.simplecard .cover-img {\n  border-radius: 10px !important;\n  overflow: hidden !important;\n}\n\nbody.md3e-glass-theme .CardWrapper_c1uukv92.cmd-card.playlist-card .cover-wrapper,\nbody.md3e-glass-theme .CardWrapper_c9y033y .playlist-card .cover-wrapper,\nbody.md3e-glass-theme .CardWrapper_c1joonit .playlist-card .cover-wrapper {\n  overflow: hidden !important;\n}\n\nbody.md3e-glass-theme .CardWrapper_c1uukv92.cmd-card.playlist-card.frcard .cover-wrapper img {\n  border-radius: 0 !important;\n}\n\n/* Cover Art Smooth Zoom inside Standalone Cards (Exclude playlist/frcard/simplecard so hover masks stay 100% aligned) */\nbody.md3e-glass-theme .CardWrapper_c1b16vo img,\nbody.md3e-glass-theme .CardWrapper_cd5xsai img,\nbody.md3e-glass-theme .CardWrapper_c1uukv92.cmd-card:not(.playlist-card):not(.frcard):not(.simplecard) img,\nbody.md3e-glass-theme .CoverImg_demo img {\n  border-radius: 10px !important;\n  overflow: hidden;\n  transition: transform 300ms var(--md3e-ease-spring) !important;\n}\n\nbody.md3e-glass-theme .CardWrapper_c1b16vo:hover img,\nbody.md3e-glass-theme .CardWrapper_cd5xsai:hover img,\nbody.md3e-glass-theme .CardWrapper_c1uukv92.cmd-card:not(.playlist-card):not(.frcard):not(.simplecard):hover img,\nbody.md3e-glass-theme .md3e-demo-card:hover .CoverImg_demo img {\n  transform: scale(1.05) !important;\n}\n\n/* --------------------------------------------------------------------------\n   Track Table Rows (Crisp Tonal Glass, O(1) selectors, no layout jitter)\n   -------------------------------------------------------------------------- */\nbody.md3e-glass-theme .tbody .tr {\n  position: relative;\n  border-radius: var(--md3e-radius-sm) !important;\n  margin: 0 !important;\n  padding: 0 6px !important;\n  box-sizing: border-box !important;\n  contain: paint style;\n  border: none !important;\n  transition: background-color 180ms var(--md3e-ease-effects) !important;\n}\n\nbody.md3e-glass-theme .tbody .tr td,\nbody.md3e-glass-theme .tbody .tr .MetaCardWrapper_m5gg9e7 {\n  background: transparent !important;\n  box-shadow: none !important;\n  border-radius: 0 !important;\n}\n\nbody.md3e-glass-theme .tbody .tr:hover {\n  background: rgba(var(--md3e-specular-rgb), 0.08) !important;\n  border: none !important;\n}\n\nbody.md3e-glass-theme .tbody .tr.selected {\n  background: rgba(var(--md3e-primary-rgb), 0.16) !important;\n  border: none !important;\n  box-shadow: none !important;\n}\n\nbody.md3e-glass-theme.md3e-light .tbody .tr.selected {\n  background: rgba(var(--md3e-primary-rgb), 0.14) !important;\n}\n\n/* --------------------------------------------------------------------------\n   Cross-Page Glass Adaptation (Harmonious Floating Sticky Headers, Feed, Comments)\n   -------------------------------------------------------------------------- */\nbody.md3e-glass-theme .Mask_mp3nchl,\nbody.md3e-glass-theme div[class*=\"StyledStickyMask_\"] {\n  display: none !important;\n  background: transparent !important;\n  background-color: transparent !important;\n  pointer-events: none !important;\n}\n\nbody.md3e-glass-theme div[class*=\"StyledStickyOper_\"] {\n  left: max(calc(var(--svzrh3b-1, 224px) + 18px), 242px) !important;\n  right: 26px !important;\n  margin-top: 4px !important;\n  padding: 14px 22px !important;\n  contain: layout paint style;\n  border-radius: 18px !important;\n  background: linear-gradient(\n    135deg,\n    rgba(var(--md3e-surface-high-rgb), 0.36) 0%,\n    rgba(var(--md3e-surface-rgb), 0.24) 55%,\n    rgba(var(--md3e-primary-container-rgb), 0.22) 100%\n  ) !important;\n  -webkit-backdrop-filter: blur(var(--md3e-glass-blur-md)) saturate(1.45) !important;\n  backdrop-filter: blur(var(--md3e-glass-blur-md)) saturate(1.45) !important;\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.11) !important;\n  box-shadow:\n    inset 0 1px 0 rgba(var(--md3e-specular-rgb), 0.12),\n    0 10px 28px -12px rgba(0, 0, 0, 0.26) !important;\n}\n\nbody.md3e-glass-theme div[class*=\"SortHeader_\"] {\n  border-radius: 14px !important;\n  background: linear-gradient(\n    135deg,\n    rgba(var(--md3e-surface-high-rgb), 0.36) 0%,\n    rgba(var(--md3e-surface-rgb), 0.24) 55%,\n    rgba(var(--md3e-primary-container-rgb), 0.22) 100%\n  ) !important;\n  -webkit-backdrop-filter: blur(var(--md3e-glass-blur-md)) saturate(1.45) !important;\n  backdrop-filter: blur(var(--md3e-glass-blur-md)) saturate(1.45) !important;\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.11) !important;\n  box-shadow:\n    inset 0 1px 0 rgba(var(--md3e-specular-rgb), 0.12),\n    0 8px 22px -12px rgba(0, 0, 0, 0.24) !important;\n}\n\nbody.md3e-glass-theme.md3e-light div[class*=\"StyledStickyOper_\"],\nbody.md3e-glass-theme.md3e-light div[class*=\"SortHeader_\"] {\n  background: linear-gradient(\n    135deg,\n    rgba(255, 255, 255, 0.56) 0%,\n    rgba(248, 250, 255, 0.42) 100%\n  ) !important;\n  border: 1px solid rgba(255, 255, 255, 0.62) !important;\n  box-shadow:\n    inset 0 1px 0 rgba(255, 255, 255, 0.80),\n    0 8px 24px -10px rgba(18, 22, 36, 0.10) !important;\n}\n\nbody.md3e-glass-theme.md3e-glass-ultra-fast div[class*=\"StyledStickyOper_\"],\nbody.md3e-glass-theme.md3e-glass-ultra-fast div[class*=\"SortHeader_\"] {\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  background: rgba(var(--md3e-surface-high-rgb), 0.86) !important;\n}\n\nbody.md3e-glass-theme.md3e-light.md3e-glass-ultra-fast div[class*=\"StyledStickyOper_\"],\nbody.md3e-glass-theme.md3e-light.md3e-glass-ultra-fast div[class*=\"SortHeader_\"] {\n  background: rgba(255, 255, 255, 0.90) !important;\n}\n\nbody.md3e-glass-theme div[class*=\"StyledStickyOper_\"]::after {\n  display: none !important;\n}\n\nbody.md3e-glass-theme .StyledDescription_s1ie3m3c {\n  background: rgba(var(--md3e-surface-high-rgb), calc(var(--md3e-glass-alpha) * 0.48)) !important;\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.08) !important;\n  box-shadow: 0 8px 24px -10px rgba(0, 0, 0, 0.28) !important;\n}\n\nbody.md3e-glass-theme .EventCardWrapper_e11gtqbl:not([style*=\"--e11gtqbl-2: none\"]):not([style*=\"--e11gtqbl-2:none\"]),\nbody.md3e-glass-theme .EventCardWrapper_ehko6um,\nbody.md3e-glass-theme .AdvertisementCardWrapper_a1feapy3,\nbody.md3e-glass-theme .DraftsEnterWrapper_dwsr2gh,\nbody.md3e-glass-theme .EventCardWrapper_demo {\n  background: rgba(var(--md3e-surface-high-rgb), calc(var(--md3e-glass-alpha) * 0.42)) !important;\n  border: none !important;\n  border-radius: 14px !important;\n  overflow: hidden !important;\n  box-sizing: border-box !important;\n  contain: layout paint style;\n  box-shadow: 0 6px 20px -10px rgba(0, 0, 0, 0.28) !important;\n  transition: background-color 180ms ease !important;\n}\n\nbody.md3e-glass-theme .EventCardWrapper_e11gtqbl[style*=\"--e11gtqbl-2: none\"],\nbody.md3e-glass-theme .EventCardWrapper_e11gtqbl[style*=\"--e11gtqbl-2:none\"] {\n  background: transparent !important;\n  box-shadow: none !important;\n  border-radius: 0 !important;\n}\n\nbody.md3e-glass-theme .RelayEventCardWrapper_r1jtmjqg,\nbody.md3e-glass-theme .RelayEventCardWrapper_rherx5l {\n  background: rgba(var(--md3e-specular-rgb), 0.06) !important;\n  border: none !important;\n  border-radius: 12px !important;\n  overflow: hidden !important;\n  box-sizing: border-box !important;\n  contain: layout paint style;\n  box-shadow: none !important;\n}\n\nbody.md3e-glass-theme .StyledHeader_skpxc05,\nbody.md3e-glass-theme .StyledHeader_s1all3kk,\nbody.md3e-glass-theme .StyledHeader_s1tajyra,\nbody.md3e-glass-theme .StyledHeader_s1n04k7d {\n  background: rgba(var(--md3e-surface-high-rgb), calc(var(--md3e-glass-alpha) * 0.42)) !important;\n  border: none !important;\n  border-radius: 12px 12px 0 0 !important;\n  overflow: hidden !important;\n  box-shadow: none !important;\n}\n\nbody.md3e-glass-theme .RecentListenContainer_r1w1uh6y,\nbody.md3e-glass-theme [class*=\"AlbumWrapper_\"] .item-content,\nbody.md3e-glass-theme .SongCardContainer_sjzhikc,\nbody.md3e-glass-theme .IncludeSongCardContainer_i1ky83x,\nbody.md3e-glass-theme .RcmdCardContainer_r19tcxbq,\nbody.md3e-glass-theme .CollectCardContainer_c163p56w {\n  background: rgba(var(--md3e-surface-high-rgb), calc(var(--md3e-glass-alpha) * 0.42)) !important;\n  border: none !important;\n  border-radius: 14px !important;\n  box-sizing: border-box !important;\n  box-shadow: 0 6px 20px -10px rgba(0, 0, 0, 0.28) !important;\n  transition: background-color 180ms ease !important;\n}\n\nbody.md3e-glass-theme .RelayEventCardWrapper_r1jtmjqg .relay-card,\nbody.md3e-glass-theme .EnlargeWrapper_et246xs {\n  background: rgba(var(--md3e-specular-rgb), 0.05) !important;\n  border: none !important;\n  border-radius: 12px !important;\n}\n\nbody.md3e-glass-theme [class*=\"PictureListWrapper_\"] .border,\nbody.md3e-glass-theme [class*=\"SingleImage_\"] .border,\nbody.md3e-glass-theme [class*=\"EnlargeWrapper_\"] .border {\n  box-shadow: none !important;\n}\n\nbody.md3e-glass-theme [class*=\"TabsWrapper_\"] .cmd-tabs-bar {\n  border-bottom: none !important;\n}\n\nbody.md3e-glass-theme [class*=\"TabsWrapper_\"] .cmd-tabs-tab {\n  border-radius: var(--md3e-radius-pill) !important;\n  border: none !important;\n}\n\nbody.md3e-glass-theme div[class*=\"CommentTextAreaWrapper_\"] {\n  background: linear-gradient(\n    155deg,\n    rgba(var(--md3e-surface-high-rgb), 0.72) 0%,\n    rgba(var(--md3e-surface-rgb), 0.64) 100%\n  ) !important;\n  -webkit-backdrop-filter: blur(var(--md3e-glass-blur-md)) saturate(1.65) !important;\n  backdrop-filter: blur(var(--md3e-glass-blur-md)) saturate(1.65) !important;\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.14) !important;\n  border-radius: 16px !important;\n  box-shadow:\n    inset 0 1px 0 rgba(var(--md3e-specular-rgb), 0.12),\n    0 10px 28px -10px rgba(0, 0, 0, 0.36) !important;\n  z-index: 10 !important;\n}\n\nbody.md3e-glass-theme.md3e-light div[class*=\"CommentTextAreaWrapper_\"] {\n  background: rgba(250, 252, 255, 0.78) !important;\n  border: 1px solid rgba(18, 22, 36, 0.10) !important;\n  box-shadow: 0 8px 24px -10px rgba(18, 22, 36, 0.16) !important;\n}\n\nbody.md3e-glass-theme.md3e-glass-ultra-fast div[class*=\"CommentTextAreaWrapper_\"] {\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  background: rgba(var(--md3e-surface-high-rgb), 0.92) !important;\n}\n\nbody.md3e-glass-theme.md3e-light.md3e-glass-ultra-fast div[class*=\"CommentTextAreaWrapper_\"] {\n  background: rgba(255, 255, 255, 0.94) !important;\n}\n\nbody.md3e-glass-theme [class*=\"TextAreaWrapper_\"].cmd-input-textarea-wrapper {\n  background: rgba(var(--md3e-surface-high-rgb), calc(var(--md3e-glass-alpha) * 0.56)) !important;\n  -webkit-backdrop-filter: blur(var(--md3e-glass-blur-sm)) saturate(1.4);\n  backdrop-filter: blur(var(--md3e-glass-blur-sm)) saturate(1.4);\n  border: none !important;\n  border-radius: 14px !important;\n  box-shadow: inset 0 0 0 1px rgba(var(--md3e-specular-rgb), 0.14) !important;\n}\n\nbody.md3e-glass-theme .cmd-modal [class*=\"TextAreaWrapper_\"].cmd-input-textarea-wrapper,\nbody.md3e-glass-theme .cmd-modal-content [class*=\"TextAreaWrapper_\"].cmd-input-textarea-wrapper {\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n}\n\nbody.md3e-glass-theme div[class*=\"CommentTextAreaWrapper_\"] [class*=\"TextAreaWrapper_\"].cmd-input-textarea-wrapper {\n  background: transparent !important;\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  box-shadow: none !important;\n}\n\nbody.md3e-glass-theme [class*=\"TextAreaWrapper_\"].cmd-input-textarea-wrapper:focus-within,\nbody.md3e-glass-theme [class*=\"TextAreaWrapper_\"].cmd-input-textarea-wrapper-focus {\n  background: rgba(var(--md3e-surface-high-rgb), calc(var(--md3e-glass-alpha) * 0.64)) !important;\n  border: none !important;\n  box-shadow: inset 0 0 0 1.5px rgba(var(--md3e-primary-rgb), 0.50) !important;\n}\n\nbody.md3e-glass-theme div[class*=\"CommentTextAreaWrapper_\"] [class*=\"TextAreaWrapper_\"].cmd-input-textarea-wrapper:focus-within,\nbody.md3e-glass-theme div[class*=\"CommentTextAreaWrapper_\"] [class*=\"TextAreaWrapper_\"].cmd-input-textarea-wrapper-focus {\n  background: transparent !important;\n}\n\n/* Comment Section Headings & Transparent Divider Rows (Global: covers Main-View, Playlist/Album & CommentAreaContainer; never touches playbar comment badge) */\nbody.md3e-glass-theme [class*=\"CommentAreaContainer_\"] .comment-count:not(button):not([role=\"button\"]),\nbody.md3e-glass-theme [class*=\"CommentListContainer_\"] .comment-count:not(button):not([role=\"button\"]),\nbody.md3e-glass-theme [class*=\"CommentListWrapper_\"] .comment-count:not(button):not([role=\"button\"]),\nbody.md3e-glass-theme [class*=\"CommentTabContainer_\"] .comment-count:not(button):not([role=\"button\"]),\nbody.md3e-glass-theme .RightContainer_r8p6pvv .KeepAliveWrapper_kut5be8 .comment-count:not(.def):not(button):not([role=\"button\"]) {\n  display: block !important;\n  margin-top: 24px !important;\n  margin-bottom: 14px !important;\n  padding-top: 4px !important;\n  padding-bottom: 4px !important;\n  line-height: 1.4 !important;\n}\n\nbody.md3e-glass-theme [class*=\"CommentAreaContainer_\"] .comment-count:not(button):not([role=\"button\"]):first-child,\nbody.md3e-glass-theme [class*=\"CommentListContainer_\"] .comment-count:not(button):not([role=\"button\"]):first-child,\nbody.md3e-glass-theme [class*=\"CommentListWrapper_\"] .comment-count:not(button):not([role=\"button\"]):first-child,\nbody.md3e-glass-theme [class*=\"CommentTabContainer_\"] .comment-count:not(button):not([role=\"button\"]):first-child,\nbody.md3e-glass-theme .RightContainer_r8p6pvv .KeepAliveWrapper_kut5be8 .comment-count:not(.def):not(button):not([role=\"button\"]):first-child {\n  margin-top: 8px !important;\n}\n\nbody.md3e-glass-theme .RightContainer_r8p6pvv .KeepAliveWrapper_kut5be8 [class*=\"ButtonWrapper_\"] .comment-count,\nbody.md3e-glass-theme [class*=\"CommentAreaContainer_\"] [class*=\"ButtonWrapper_\"] .comment-count,\nbody.md3e-glass-theme [class*=\"CommentListContainer_\"] [class*=\"ButtonWrapper_\"] .comment-count,\nbody.md3e-glass-theme [class*=\"CommentListWrapper_\"] [class*=\"ButtonWrapper_\"] .comment-count,\nbody.md3e-glass-theme [class*=\"CommentTabContainer_\"] [class*=\"ButtonWrapper_\"] .comment-count {\n  display: inline !important;\n  margin: 0 !important;\n  padding-top: 0 !important;\n  padding-bottom: 0 !important;\n}\n\nbody.md3e-glass-theme .CommentCardWrapper_ck1ls5x,\nbody.md3e-glass-theme .CommentCardWrapper_demo {\n  background: transparent !important;\n  background-color: transparent !important;\n  border: none !important;\n  border-bottom: 1px solid rgba(var(--md3e-specular-rgb), 0.08) !important;\n  border-radius: 0 !important;\n  margin: 0 !important;\n  padding: 20px 4px !important;\n  contain: layout style;\n  content-visibility: auto;\n  contain-intrinsic-size: 0 112px;\n  box-shadow: none !important;\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  transition: none !important;\n}\n\nbody.md3e-glass-theme .CommentCardWrapper_ck1ls5x:hover,\nbody.md3e-glass-theme .CommentCardWrapper_demo:hover {\n  background: transparent !important;\n  background-color: transparent !important;\n  border: none !important;\n  border-bottom: 1px solid rgba(var(--md3e-specular-rgb), 0.08) !important;\n  box-shadow: none !important;\n}\n\nbody.md3e-glass-theme .CommentCardWrapper_ck1ls5x > :first-child img,\nbody.md3e-glass-theme .CommentCardWrapper_demo > :first-child img {\n  border: none !important;\n  border-radius: 50% !important;\n}\n\nbody.md3e-glass-theme .CommentCardWrapper_ck1ls5x .typography .nickname,\nbody.md3e-glass-theme .CommentCardWrapper_demo .typography .nickname {\n  color: rgb(var(--md3e-primary-rgb)) !important;\n  font-weight: 600 !important;\n}\n\nbody.md3e-glass-theme .CommentCardWrapper_ck1ls5x .typography .comment-content,\nbody.md3e-glass-theme .CommentCardWrapper_demo .typography .comment-content {\n  color: var(--md3e-on-surface) !important;\n  line-height: 1.65 !important;\n}\n\nbody.md3e-glass-theme .CommentCardWrapper_ck1ls5x .typography .replay,\nbody.md3e-glass-theme .CommentCardWrapper_demo .typography .replay {\n  background: rgba(var(--md3e-specular-rgb), 0.05) !important;\n  border-left: 2px solid rgba(var(--md3e-primary-rgb), 0.65) !important;\n  border-radius: 0 10px 10px 0 !important;\n  padding: 8px 12px !important;\n  margin: 10px 0 8px !important;\n  color: rgba(var(--md3e-on-surface-muted-rgb), 0.90) !important;\n}\n\n/* Category Chips */\nbody.md3e-glass-theme [class*=\"StyledCategorysEntrance_\"] .item {\n  border-radius: var(--md3e-radius-pill) !important;\n  background: rgba(var(--md3e-surface-high-rgb), calc(var(--md3e-glass-alpha) * 0.55)) !important;\n  border: none !important;\n  color: var(--md3e-on-surface) !important;\n  transition:\n    transform 240ms var(--md3e-ease-spring-fast),\n    background-color 180ms ease,\n    color 180ms ease !important;\n}\n\nbody.md3e-glass-theme [class*=\"StyledCategorysEntrance_\"] .item:hover {\n  background: rgba(var(--md3e-primary-rgb), 0.24) !important;\n  border: none !important;\n  color: var(--md3e-primary) !important;\n  transform: translateY(-2px);\n}\n\nbody.md3e-glass-theme [class*=\"StyledCategorysEntrance_\"] .item:active {\n  transform: scale(0.95) !important;\n}\n\n/* --------------------------------------------------------------------------\n   Floating Modals, Popovers, Dropdowns & Scrollbars (Macro Backdrop Blur OK)\n   -------------------------------------------------------------------------- */\nbody.md3e-glass-theme .cmd-portal,\nbody.md3e-glass-theme [class*=\"PortalWrapper_\"] {\n  z-index: 1080 !important;\n}\n\nbody.md3e-glass-theme .cmd-popover,\nbody.md3e-glass-theme .cmd-popover-content,\nbody.md3e-glass-theme .cmd-tooltip,\nbody.md3e-glass-theme .cmd-modal,\nbody.md3e-glass-theme [class*=\"PopoverContainer_\"],\nbody.md3e-glass-theme [class*=\"TooltipWrapper_\"],\nbody.md3e-glass-theme [class*=\"Container_c1d7bo6p\"],\nbody.md3e-glass-theme [class*=\"TrackSoundQualityContainer_t1dpsd2w\"] {\n  background: transparent !important;\n  background-color: transparent !important;\n  background-image: none !important;\n  border: none !important;\n  box-shadow: none !important;\n}\n\nbody.md3e-glass-theme [class*=\"PopoverWrapper_\"].cmd-popover-wrapper,\nbody.md3e-glass-theme [class*=\"DropdownWrapper_\"] .cmd-dropdown,\nbody.md3e-glass-theme .cmd-popover-wrapper,\nbody.md3e-glass-theme .cmd-tooltip-wrapper {\n  z-index: 1090 !important;\n}\n\nbody.md3e-glass-theme .cmd-modal-mask,\nbody.md3e-glass-theme .cmd-modal-wrap,\nbody.md3e-glass-theme [class*=\"ModalWrapper_\"] .cmd-modal-mask,\nbody.md3e-glass-theme [class*=\"ModalWrapper_\"] .cmd-modal-wrap {\n  z-index: 1085 !important;\n}\n\n/* Direct Chromium-91-safe frosted blur directly on popup/modal/dropdown surface */\nbody.md3e-glass-theme [class*=\"StyledOverlayDescription_\"],\nbody.md3e-glass-theme .cmd-modal-content,\nbody.md3e-glass-theme .cmd-popover-wrapper,\nbody.md3e-glass-theme [class*=\"PopoverWrapper_\"].cmd-popover-wrapper,\nbody.md3e-glass-theme .cmd-dropdown-menu,\nbody.md3e-glass-theme [class*=\"DropdownWrapper_\"] .cmd-dropdown,\nbody.md3e-glass-theme div[class*=\"StyledMenu_\"],\nbody.md3e-glass-theme .MenuContainer_mofvt3d,\nbody.md3e-glass-theme [class*=\"SelectPopoverWrapper_\"] .cmd-select-option-list {\n  background: linear-gradient(\n    155deg,\n    rgba(var(--md3e-surface-high-rgb), 0.68) 0%,\n    rgba(var(--md3e-surface-rgb), 0.60) 45%,\n    rgba(var(--md3e-surface-lowest-rgb), 0.72) 100%\n  ) !important;\n  -webkit-backdrop-filter: blur(var(--md3e-glass-blur-lg)) saturate(1.75) !important;\n  backdrop-filter: blur(var(--md3e-glass-blur-lg)) saturate(1.75) !important;\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.16) !important;\n  border-radius: 14px !important;\n  overflow: hidden !important;\n  contain: layout paint style;\n  box-shadow:\n    inset 0 1px 0 rgba(var(--md3e-specular-rgb), 0.14),\n    var(--md3e-glass-shadow-float) !important;\n  color: var(--md3e-on-surface) !important;\n}\n\nbody.md3e-glass-theme .cmd-tooltip-inner {\n  background: linear-gradient(\n    155deg,\n    rgba(var(--md3e-surface-high-rgb), 0.94) 0%,\n    rgba(var(--md3e-surface-rgb), 0.92) 100%\n  ) !important;\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.16) !important;\n  border-radius: 10px !important;\n  contain: layout paint style;\n  box-shadow:\n    inset 0 1px 0 rgba(var(--md3e-specular-rgb), 0.14),\n    var(--md3e-glass-shadow-float) !important;\n  color: var(--md3e-on-surface) !important;\n}\n\nbody.md3e-glass-theme.md3e-glass-ultra-fast [class*=\"StyledOverlayDescription_\"],\nbody.md3e-glass-theme.md3e-glass-ultra-fast .cmd-modal-content,\nbody.md3e-glass-theme.md3e-glass-ultra-fast .cmd-popover-wrapper,\nbody.md3e-glass-theme.md3e-glass-ultra-fast [class*=\"PopoverWrapper_\"].cmd-popover-wrapper,\nbody.md3e-glass-theme.md3e-glass-ultra-fast .cmd-dropdown-menu,\nbody.md3e-glass-theme.md3e-glass-ultra-fast [class*=\"DropdownWrapper_\"] .cmd-dropdown,\nbody.md3e-glass-theme.md3e-glass-ultra-fast div[class*=\"StyledMenu_\"],\nbody.md3e-glass-theme.md3e-glass-ultra-fast .MenuContainer_mofvt3d,\nbody.md3e-glass-theme.md3e-glass-ultra-fast [class*=\"SelectPopoverWrapper_\"] .cmd-select-option-list {\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  background: rgba(var(--md3e-surface-high-rgb), 0.92) !important;\n}\n\n/* Avoid double glass stacking when .cmd-dropdown-menu or select option list sits inside an outer blurred host */\nbody.md3e-glass-theme div[class*=\"StyledMenu_\"] .cmd-dropdown-menu,\nbody.md3e-glass-theme [class*=\"DropdownWrapper_\"] .cmd-dropdown .cmd-dropdown-menu,\nbody.md3e-glass-theme .cmd-popover-wrapper .cmd-dropdown-menu,\nbody.md3e-glass-theme [class*=\"PopoverWrapper_\"].cmd-popover-wrapper .cmd-select-option-list,\nbody.md3e-glass-theme.md3e-light div[class*=\"StyledMenu_\"] .cmd-dropdown-menu,\nbody.md3e-glass-theme.md3e-light [class*=\"DropdownWrapper_\"] .cmd-dropdown .cmd-dropdown-menu,\nbody.md3e-glass-theme.md3e-light .cmd-popover-wrapper .cmd-dropdown-menu,\nbody.md3e-glass-theme.md3e-light [class*=\"PopoverWrapper_\"].cmd-popover-wrapper .cmd-select-option-list {\n  background: transparent !important;\n  background-color: transparent !important;\n  background-image: none !important;\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  border: none !important;\n  box-shadow: none !important;\n}\n\nbody.md3e-glass-theme .cmd-popover-icon-arrow,\nbody.md3e-glass-theme .cmd-tooltip-icon-arrow {\n  display: none !important;\n}\n\nbody.md3e-glass-theme .cmd-dropdown-item,\nbody.md3e-glass-theme .cmd-select-option,\nbody.md3e-glass-theme .MenuContainer_mofvt3d .container {\n  margin: 2px 6px !important;\n  padding: 6px 10px !important;\n  border-radius: 10px !important;\n  color: var(--md3e-on-surface) !important;\n  transition: background-color 140ms ease, color 140ms ease !important;\n}\n\nbody.md3e-glass-theme .cmd-dropdown-item:hover:not(.cmd-dropdown-item-disabled),\nbody.md3e-glass-theme .cmd-select-option:hover,\nbody.md3e-glass-theme .cmd-select-option-selected,\nbody.md3e-glass-theme .MenuContainer_mofvt3d .container:hover {\n  background: rgba(var(--md3e-primary-rgb), 0.18) !important;\n  color: var(--md3e-on-surface) !important;\n}\n\nbody.md3e-glass-theme .cmd-dropdown-divider {\n  background: rgba(var(--md3e-specular-rgb), 0.10) !important;\n  margin: 5px 10px !important;\n}\n\nbody.md3e-glass-theme .CardWrapper_c1ml921j {\n  background: rgba(255, 255, 255, 0.06) !important;\n  border: none !important;\n  border-radius: 10px !important;\n  box-shadow: none !important;\n}\n\nbody.md3e-glass-theme .cmd-popover-content > div,\nbody.md3e-glass-theme .cmd-modal-body {\n  background: transparent !important;\n  background-color: transparent !important;\n}\n\n/* --------------------------------------------------------------------------\n   Right-Side Slide-Out Drawers (SideSheet: Play Queue, Private Messages, Player Mode)\n   -------------------------------------------------------------------------- */\nbody.md3e-glass-theme [class*=\"SideSheetWrapper_\"] .cmd-sidesheet {\n  z-index: 1088 !important;\n}\n\nbody.md3e-glass-theme [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-inner {\n  z-index: 1 !important;\n  overflow: hidden !important;\n  contain: layout paint style;\n  transform: translate3d(0, 0, 0);\n  backface-visibility: hidden;\n  border-radius: var(--md3e-radius-xl) !important;\n  background: linear-gradient(\n    165deg,\n    rgba(var(--md3e-surface-high-rgb), 0.66) 0%,\n    rgba(var(--md3e-surface-rgb), 0.56) 48%,\n    rgba(var(--md3e-surface-lowest-rgb), 0.70) 100%\n  ) !important;\n  -webkit-backdrop-filter: blur(var(--md3e-glass-blur-sm)) saturate(1.38) !important;\n  backdrop-filter: blur(var(--md3e-glass-blur-sm)) saturate(1.38) !important;\n  border-top: 1px solid rgba(var(--md3e-specular-rgb), 0.16) !important;\n  border-left: 1px solid rgba(var(--md3e-specular-rgb), 0.20) !important;\n  border-bottom: 1px solid rgba(var(--md3e-specular-rgb), 0.10) !important;\n  border-right: none !important;\n  box-shadow:\n    inset 1px 1px 0 rgba(var(--md3e-specular-rgb), 0.14),\n    -10px 0 24px -12px rgba(0, 0, 0, 0.34) !important;\n  --colorFunction17: transparent !important;\n}\n\nbody.md3e-glass-theme [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-right .cmd-sidesheet-inner {\n  border-radius: 22px 0 0 22px !important;\n  right: 0;\n}\n\nbody.md3e-glass-theme.md3e-light [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-inner {\n  background: linear-gradient(\n    165deg,\n    rgba(255, 255, 255, 0.78) 0%,\n    rgba(246, 248, 255, 0.70) 100%\n  ) !important;\n  border-top: 1px solid rgba(18, 22, 36, 0.08) !important;\n  border-left: 1px solid rgba(18, 22, 36, 0.12) !important;\n  border-bottom: 1px solid rgba(18, 22, 36, 0.06) !important;\n  border-right: none !important;\n  box-shadow:\n    inset 1px 1px 0 rgba(255, 255, 255, 0.8),\n    -16px 0 42px -12px rgba(18, 22, 36, 0.18) !important;\n}\n\nbody.md3e-glass-theme.md3e-glass-ultra-fast [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-inner {\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  background: rgba(var(--md3e-surface-high-rgb), 0.92) !important;\n}\n\nbody.md3e-glass-theme.md3e-light.md3e-glass-ultra-fast [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-inner {\n  background: rgba(255, 255, 255, 0.94) !important;\n}\n\n/* Vinyl Music Stage: Flush-Docked Luminous Ambient Glass SideSheet (Dark & Light Mode Unified) */\nbody.md3e-glass-theme.md3e-vinyl-open:not(.rnp-lyric-page-open) [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-inner,\nbody.md3e-glass-theme.vinyl-mode:not(.rnp-lyric-page-open) [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-inner,\nbody.md3e-glass-theme.md3e-light.md3e-vinyl-open:not(.rnp-lyric-page-open) [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-inner,\nbody.md3e-glass-theme.md3e-light.vinyl-mode:not(.rnp-lyric-page-open) [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-inner {\n  background-color: rgba(var(--md3e-primary-rgb), 0.08) !important;\n  background-image: linear-gradient(\n    180deg,\n    rgba(255, 255, 255, 0.06) 0%,\n    rgba(255, 255, 255, 0.01) 100%\n  ) !important;\n  -webkit-backdrop-filter: blur(14px) saturate(1.24) !important;\n  backdrop-filter: blur(14px) saturate(1.24) !important;\n  border-top: 1px solid rgba(255, 255, 255, 0.08) !important;\n  border-left: 1px solid rgba(255, 255, 255, 0.08) !important;\n  border-bottom: 1px solid rgba(255, 255, 255, 0.07) !important;\n  border-right: none !important;\n  box-shadow: -8px 0 22px -14px rgba(0, 0, 0, 0.18) !important;\n  --colorFunction17: transparent !important;\n  --colorBlack1: rgba(255, 255, 255, 0.96) !important;\n  --colorBlack2: rgba(255, 255, 255, 0.88) !important;\n  --colorBlack3: rgba(255, 255, 255, 0.78) !important;\n  --colorBlack4: rgba(255, 255, 255, 0.68) !important;\n  --colorBlack5: rgba(255, 255, 255, 0.56) !important;\n  --colorBlack6: rgba(255, 255, 255, 0.44) !important;\n  --colorBlack7: rgba(255, 255, 255, 0.34) !important;\n  --colorBlack8: rgba(255, 255, 255, 0.22) !important;\n  --colorBlack9: rgba(255, 255, 255, 0.14) !important;\n  --colorBlack10: rgba(255, 255, 255, 0.08) !important;\n  --colorBlack11: rgba(255, 255, 255, 0.05) !important;\n  --colorBlack12: rgba(255, 255, 255, 0.06) !important;\n  --colorFunction1: rgba(255, 255, 255, 0.68) !important;\n  --colorFunction7: rgba(255, 255, 255, 0.86) !important;\n  --colorFunction8: rgba(255, 255, 255, 0.96) !important;\n  --md3e-on-surface-rgb: 255, 255, 255;\n  --md3e-on-surface: rgba(255, 255, 255, 0.95);\n  --md3e-on-surface-muted-rgb: 226, 230, 244;\n  color: rgba(255, 255, 255, 0.94) !important;\n}\n\nbody.md3e-glass-theme.md3e-glass-ultra-fast.md3e-vinyl-open:not(.rnp-lyric-page-open) [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-inner,\nbody.md3e-glass-theme.md3e-glass-ultra-fast.vinyl-mode:not(.rnp-lyric-page-open) [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-inner,\nbody.md3e-glass-theme.md3e-light.md3e-glass-ultra-fast.md3e-vinyl-open:not(.rnp-lyric-page-open) [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-inner,\nbody.md3e-glass-theme.md3e-light.md3e-glass-ultra-fast.vinyl-mode:not(.rnp-lyric-page-open) [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-inner {\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  background-color: rgba(var(--md3e-surface-rgb), 0.82) !important;\n  background-image: linear-gradient(\n    165deg,\n    rgba(var(--md3e-primary-container-rgb), 0.42) 0%,\n    rgba(var(--md3e-surface-rgb), 0.82) 100%\n  ) !important;\n}\n\n/* Vinyl Stage (Balanced + Perf-Boost): Pseudo-frosted translucent glass over pre-blurred Vinyl bg */\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-open:not(.md3e-glass-deep-frost):not(.md3e-glass-ultra-fast):not(.rnp-lyric-page-open) [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-inner,\nbody.md3e-glass-theme.md3e-perf-boost.vinyl-mode:not(.md3e-glass-deep-frost):not(.md3e-glass-ultra-fast):not(.rnp-lyric-page-open) [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-inner,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light.md3e-vinyl-open:not(.md3e-glass-deep-frost):not(.md3e-glass-ultra-fast):not(.rnp-lyric-page-open) [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-inner,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light.vinyl-mode:not(.md3e-glass-deep-frost):not(.md3e-glass-ultra-fast):not(.rnp-lyric-page-open) [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-inner {\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  background-color: rgba(var(--md3e-surface-lowest-rgb), 0.68) !important;\n  background-image: linear-gradient(\n    165deg,\n    rgba(var(--md3e-primary-rgb), 0.14) 0%,\n    rgba(255, 255, 255, 0.05) 38%,\n    rgba(var(--md3e-surface-lowest-rgb), 0.78) 100%\n  ) !important;\n  border-left: 1px solid rgba(255, 255, 255, 0.14) !important;\n}\n\n/* Native special-bg themes: disable live SideSheet backdrop-filter over 60FPS WebGL/Canvas regardless of deep-frost/perfBoost */\nbody.md3e-glass-theme.md3e-player-native-bg-yield.md3e-vinyl-open:not(.rnp-lyric-page-open) [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-inner,\nbody.md3e-glass-theme.md3e-player-native-bg-yield.vinyl-mode:not(.rnp-lyric-page-open) [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-inner,\nbody.md3e-glass-theme.md3e-light.md3e-player-native-bg-yield.md3e-vinyl-open:not(.rnp-lyric-page-open) [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-inner,\nbody.md3e-glass-theme.md3e-light.md3e-player-native-bg-yield.vinyl-mode:not(.rnp-lyric-page-open) [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-inner {\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  background-color: rgba(16, 18, 28, 0.72) !important;\n  background-image: linear-gradient(\n    165deg,\n    rgba(255, 255, 255, 0.12) 0%,\n    rgba(255, 255, 255, 0.04) 38%,\n    rgba(16, 18, 28, 0.82) 100%\n  ) !important;\n  border-left: 1px solid rgba(255, 255, 255, 0.14) !important;\n}\n\nbody.md3e-glass-theme [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-content {\n  border-radius: inherit !important;\n  overflow: hidden !important;\n}\n\nbody.md3e-glass-theme [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-content,\nbody.md3e-glass-theme [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-body,\nbody.md3e-glass-theme [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-body > div,\nbody.md3e-glass-theme [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-header,\nbody.md3e-glass-theme [class*=\"SideSheetWrapper_\"] .cmd-sidesheet-footer,\nbody.md3e-glass-theme #page_pc_playlist,\nbody.md3e-glass-theme .CurPlayingListTrackWrapper_cnkt7y4,\nbody.md3e-glass-theme .CurPlayingListTrackWrapper_cnkt7y4 .ReactVirtualized__Grid,\nbody.md3e-glass-theme .CurPlayingListTrackWrapper_cnkt7y4 .tbody {\n  background: transparent !important;\n  background-color: transparent !important;\n  background-image: none !important;\n}\n\n/* Play Queue Drawer */\nbody.md3e-glass-theme .HeaderWrapper_h35th7g {\n  padding-bottom: 4px !important;\n  border-bottom: 1px solid rgba(var(--md3e-specular-rgb), 0.10) !important;\n}\n\nbody.md3e-glass-theme .HeaderWrapper_h35th7g .right .icon {\n  padding: 4px 10px !important;\n  border-radius: var(--md3e-radius-pill) !important;\n  transition: background-color 180ms ease !important;\n}\n\nbody.md3e-glass-theme .HeaderWrapper_h35th7g .right .icon:hover {\n  background: rgba(var(--md3e-specular-rgb), 0.10) !important;\n}\n\nbody.md3e-glass-theme [class*=\"RcmdWrapper_rm1har6\"] .sep {\n  display: none !important;\n}\n\nbody.md3e-glass-theme [class*=\"RcmdWrapper_rm1har6\"] .content {\n  margin: 10px 14px 8px !important;\n  padding: 10px 14px !important;\n  border-radius: 14px !important;\n  background: rgba(var(--md3e-specular-rgb), 0.07) !important;\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.08) !important;\n}\n\nbody.md3e-glass-theme .CurPlayingListTrackWrapper_cnkt7y4 {\n  overflow-y: overlay !important;\n  contain: layout style;\n}\n\nbody.md3e-glass-theme .CurPlayingListTrackWrapper_cnkt7y4 .tbody .tr {\n  left: 10px !important;\n  width: calc(100% - 10px) !important;\n  border-radius: 14px 0 0 14px !important;\n  padding-right: 16px !important;\n  box-sizing: border-box !important;\n  transition: background-color 160ms ease !important;\n}\n\nbody.md3e-glass-theme .CurPlayingListTrackWrapper_cnkt7y4 .tbody .tr:hover {\n  background: rgba(var(--md3e-specular-rgb), 0.11) !important;\n}\n\nbody.md3e-glass-theme.md3e-light .CurPlayingListTrackWrapper_cnkt7y4 .tbody .tr:hover {\n  background: rgba(18, 22, 36, 0.06) !important;\n}\n\nbody.md3e-glass-theme .CurPlayingListTrackWrapper_cnkt7y4 .tbody .tr.selected,\nbody.md3e-glass-theme .CurPlayingListTrackWrapper_cnkt7y4 .tbody .tr.playing,\nbody.md3e-glass-theme .CurPlayingListTrackWrapper_cnkt7y4 .tbody .tr.active {\n  background: linear-gradient(\n    90deg,\n    rgba(var(--md3e-primary-rgb), 0.26) 0%,\n    rgba(var(--md3e-primary-rgb), 0.10) 100%\n  ) !important;\n  box-shadow: none !important;\n}\n\nbody.md3e-glass-theme .CurPlayingListTrackWrapper_cnkt7y4 .tbody .tr img {\n  border-radius: 8px !important;\n}\n\n/* Vinyl Stage Internal Refinements for Play Queue Drawer */\nbody.md3e-glass-theme.md3e-vinyl-open:not(.rnp-lyric-page-open) .HeaderWrapper_h35th7g,\nbody.md3e-glass-theme.vinyl-mode:not(.rnp-lyric-page-open) .HeaderWrapper_h35th7g {\n  border-bottom: 1px solid rgba(255, 255, 255, 0.08) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-open:not(.rnp-lyric-page-open) .HeaderWrapper_h35th7g .right .icon:hover,\nbody.md3e-glass-theme.vinyl-mode:not(.rnp-lyric-page-open) .HeaderWrapper_h35th7g .right .icon:hover {\n  background: rgba(255, 255, 255, 0.12) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-open:not(.rnp-lyric-page-open) [class*=\"RcmdWrapper_rm1har6\"] .content,\nbody.md3e-glass-theme.vinyl-mode:not(.rnp-lyric-page-open) [class*=\"RcmdWrapper_rm1har6\"] .content {\n  background: rgba(255, 255, 255, 0.08) !important;\n  border: 1px solid rgba(255, 255, 255, 0.10) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-open:not(.rnp-lyric-page-open) .CurPlayingListTrackWrapper_cnkt7y4::-webkit-scrollbar-thumb,\nbody.md3e-glass-theme.vinyl-mode:not(.rnp-lyric-page-open) .CurPlayingListTrackWrapper_cnkt7y4::-webkit-scrollbar-thumb {\n  background: rgba(255, 255, 255, 0.22);\n}\n\nbody.md3e-glass-theme.md3e-vinyl-open:not(.rnp-lyric-page-open) .CurPlayingListTrackWrapper_cnkt7y4::-webkit-scrollbar-thumb:hover,\nbody.md3e-glass-theme.vinyl-mode:not(.rnp-lyric-page-open) .CurPlayingListTrackWrapper_cnkt7y4::-webkit-scrollbar-thumb:hover {\n  background: rgba(255, 255, 255, 0.42);\n}\n\nbody.md3e-glass-theme.md3e-vinyl-open:not(.rnp-lyric-page-open) .CurPlayingListTrackWrapper_cnkt7y4 .tbody .tr:hover,\nbody.md3e-glass-theme.vinyl-mode:not(.rnp-lyric-page-open) .CurPlayingListTrackWrapper_cnkt7y4 .tbody .tr:hover,\nbody.md3e-glass-theme.md3e-light.md3e-vinyl-open:not(.rnp-lyric-page-open) .CurPlayingListTrackWrapper_cnkt7y4 .tbody .tr:hover,\nbody.md3e-glass-theme.md3e-light.vinyl-mode:not(.rnp-lyric-page-open) .CurPlayingListTrackWrapper_cnkt7y4 .tbody .tr:hover {\n  background: rgba(255, 255, 255, 0.12) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-open:not(.rnp-lyric-page-open) .CurPlayingListTrackWrapper_cnkt7y4 .tbody .tr.selected,\nbody.md3e-glass-theme.md3e-vinyl-open:not(.rnp-lyric-page-open) .CurPlayingListTrackWrapper_cnkt7y4 .tbody .tr.playing,\nbody.md3e-glass-theme.md3e-vinyl-open:not(.rnp-lyric-page-open) .CurPlayingListTrackWrapper_cnkt7y4 .tbody .tr.active,\nbody.md3e-glass-theme.md3e-vinyl-open:not(.rnp-lyric-page-open) .CurPlayingListTrackWrapper_cnkt7y4 .tbody .tr[class*=\"playing\"],\nbody.md3e-glass-theme.vinyl-mode:not(.rnp-lyric-page-open) .CurPlayingListTrackWrapper_cnkt7y4 .tbody .tr.selected,\nbody.md3e-glass-theme.vinyl-mode:not(.rnp-lyric-page-open) .CurPlayingListTrackWrapper_cnkt7y4 .tbody .tr.playing,\nbody.md3e-glass-theme.vinyl-mode:not(.rnp-lyric-page-open) .CurPlayingListTrackWrapper_cnkt7y4 .tbody .tr.active,\nbody.md3e-glass-theme.vinyl-mode:not(.rnp-lyric-page-open) .CurPlayingListTrackWrapper_cnkt7y4 .tbody .tr[class*=\"playing\"] {\n  background: linear-gradient(\n    90deg,\n    rgba(var(--md3e-primary-rgb), 0.26) 0%,\n    rgba(255, 255, 255, 0.06) 100%\n  ) !important;\n  box-shadow: inset 1px 0 0 rgba(255, 255, 255, 0.10), inset 0 1px 0 rgba(255, 255, 255, 0.08), inset 0 -1px 0 rgba(255, 255, 255, 0.08) !important;\n}\n\n/* Message Center Drawer */\nbody.md3e-glass-theme [class*=\"MessageWrapper_\"],\nbody.md3e-glass-theme.transparent-glass-window [class*=\"MessageWrapper_\"],\n.transparent-glass-window body.md3e-glass-theme [class*=\"MessageWrapper_\"] {\n  background: transparent !important;\n  background-color: transparent !important;\n}\n\nbody.md3e-glass-theme [class*=\"MessageWrapper_\"] .sroll-container {\n  overflow-y: overlay !important;\n  contain: layout style;\n}\n\nbody.md3e-glass-theme [class*=\"MessageWrapper_\"] .header {\n  border-bottom: 1px solid rgba(var(--md3e-specular-rgb), 0.08) !important;\n  padding-bottom: 8px !important;\n}\n\nbody.md3e-glass-theme [class*=\"MessageWrapper_\"] .header .cmd-tabs-tab-active {\n  color: rgb(var(--md3e-primary-rgb)) !important;\n  font-weight: 600 !important;\n}\n\nbody.md3e-glass-theme [class*=\"MessageWrapper_\"] .header .cmd-tabs-ink-bar {\n  background: rgb(var(--md3e-primary-rgb)) !important;\n  border-radius: 999px !important;\n}\n\nbody.md3e-glass-theme [class*=\"MessageWrapper_\"] .header .read-all {\n  padding: 4px 10px !important;\n  border-radius: var(--md3e-radius-pill) !important;\n  transition: background-color 180ms ease, color 180ms ease !important;\n}\n\nbody.md3e-glass-theme [class*=\"MessageWrapper_\"] .header .read-all:hover {\n  background: rgba(var(--md3e-specular-rgb), 0.10) !important;\n  color: var(--md3e-on-surface) !important;\n}\n\nbody.md3e-glass-theme [class*=\"PrivateItemWrapper_\"],\nbody.md3e-glass-theme [class*=\"CommentItemWrapper_\"],\nbody.md3e-glass-theme [class*=\"ForwardItemWrapper_\"],\nbody.md3e-glass-theme [class*=\"NoticeItemWrapper_\"] {\n  margin: 4px 0 4px 10px !important;\n  padding: 10px 16px 10px 12px !important;\n  border-radius: 14px 0 0 14px !important;\n  border-bottom: none !important;\n  background: rgba(var(--md3e-specular-rgb), 0.03) !important;\n  transition: background-color 180ms ease !important;\n}\n\nbody.md3e-glass-theme [class*=\"PrivateItemWrapper_\"]:hover,\nbody.md3e-glass-theme [class*=\"CommentItemWrapper_\"]:hover,\nbody.md3e-glass-theme [class*=\"ForwardItemWrapper_\"]:hover,\nbody.md3e-glass-theme [class*=\"NoticeItemWrapper_\"]:hover {\n  background: rgba(var(--md3e-specular-rgb), 0.09) !important;\n}\n\nbody.md3e-glass-theme [class*=\"TalkWrapper_\"] {\n  background: transparent !important;\n}\n\n/* Player Mode Switcher Drawer & MD3E Shield Banner */\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] {\n  background: transparent !important;\n  background-color: transparent !important;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .line {\n  background: rgba(var(--md3e-specular-rgb), 0.10) !important;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .modes .mode {\n  padding: 8px 10px !important;\n  border-radius: 14px !important;\n  transition: background-color 180ms ease !important;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .modes .mode:hover {\n  background: rgba(var(--md3e-specular-rgb), 0.09) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-open:not(.rnp-lyric-page-open) [class*=\"ModeSwitcherSideContainer_\"] .line,\nbody.md3e-glass-theme.vinyl-mode:not(.rnp-lyric-page-open) [class*=\"ModeSwitcherSideContainer_\"] .line {\n  background: rgba(255, 255, 255, 0.10) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-open:not(.rnp-lyric-page-open) [class*=\"ModeSwitcherSideContainer_\"] .modes .mode:hover,\nbody.md3e-glass-theme.vinyl-mode:not(.rnp-lyric-page-open) [class*=\"ModeSwitcherSideContainer_\"] .modes .mode:hover {\n  background: rgba(255, 255, 255, 0.11) !important;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] [class*=\"Header_h1ftwja3\"] a,\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .anchor .cmd-anchor-link {\n  border-radius: var(--md3e-radius-pill) !important;\n}\n\nbody.md3e-glass-theme [class*=\"EffectCardContainer_\"] .cover {\n  border-radius: 12px !important;\n  overflow: hidden !important;\n}\n\nbody.md3e-glass-theme [class*=\"EffectCardContainer_\"] .cover .selected {\n  border-color: rgb(var(--md3e-primary-rgb)) !important;\n  box-shadow: 0 0 0 2px rgba(var(--md3e-primary-rgb), 0.35) !important;\n}\n\n/* Native-blended MD3E Stage & Backdrop Section inside Player Mode Drawer */\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-stage,\nbody.md3e-glass-theme #page_pc_songplay_style_card_choose .md3e-drawer-stage {\n  grid-column: 1 / -1;\n  width: 100%;\n  flex-shrink: 0;\n  box-sizing: border-box;\n  padding: 2px 0 14px;\n  margin: 0 0 14px;\n  border-bottom: 1px solid rgba(255, 255, 255, 0.09);\n  color: rgba(255, 255, 255, 0.88);\n  font-size: 12px;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-stage.is-panel-direct,\nbody.md3e-glass-theme #page_pc_songplay_style_card_choose .md3e-drawer-stage.is-panel-direct {\n  padding-left: 18px;\n  padding-right: 18px;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-stage.is-collapsed,\nbody.md3e-glass-theme #page_pc_songplay_style_card_choose .md3e-drawer-stage.is-collapsed {\n  padding-bottom: 10px;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-stage-head {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  margin-bottom: 10px;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-stage.is-collapsed .md3e-drawer-stage-head {\n  margin-bottom: 0;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-stage-title-wrap {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  min-width: 0;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-stage-title {\n  font-size: 13px;\n  font-weight: 600;\n  color: rgba(255, 255, 255, 0.92);\n  white-space: nowrap;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-stage-badge {\n  display: none;\n  font-size: 10.5px;\n  line-height: 1.2;\n  padding: 2px 7px;\n  border-radius: 999px;\n  background: rgba(var(--md3e-primary-rgb), 0.20);\n  color: rgba(255, 255, 255, 0.88);\n  white-space: nowrap;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-stage-badge.is-visible {\n  display: inline-flex;\n  align-items: center;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-stage-fold {\n  height: 24px;\n  padding: 0 9px;\n  border-radius: 999px;\n  border: 1px solid rgba(255, 255, 255, 0.12);\n  background: rgba(255, 255, 255, 0.05);\n  color: rgba(255, 255, 255, 0.72);\n  font-size: 11px;\n  cursor: pointer;\n  transition: background-color 160ms ease, color 160ms ease, border-color 160ms ease;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-stage-fold:hover {\n  background: rgba(255, 255, 255, 0.12);\n  color: #ffffff;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-stage.is-collapsed .md3e-drawer-stage-body {\n  display: none;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-group.is-separated,\nbody.md3e-glass-theme #page_pc_songplay_style_card_choose .md3e-drawer-group.is-separated {\n  margin-top: 10px;\n  padding-top: 10px;\n  border-top: 1px solid rgba(255, 255, 255, 0.08);\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-row-label {\n  font-size: 11px;\n  color: rgba(255, 255, 255, 0.56);\n  margin: 0 0 6px;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-seg {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  margin-bottom: 0;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-seg .md3e-drawer-pill {\n  flex: 1 1 0;\n  min-width: 0;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-chips {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 6px;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-pill {\n  height: 28px;\n  padding: 0 10px;\n  border-radius: 999px;\n  border: 1px solid rgba(255, 255, 255, 0.13);\n  background: rgba(255, 255, 255, 0.06);\n  color: rgba(255, 255, 255, 0.76);\n  font-size: 12px;\n  line-height: 1;\n  cursor: pointer;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  gap: 4px;\n  white-space: nowrap;\n  transition: background-color 160ms ease, border-color 160ms ease, color 160ms ease;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-pill:hover {\n  background: rgba(255, 255, 255, 0.12);\n  color: #ffffff;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-pill.is-active {\n  background: rgba(var(--md3e-primary-rgb), 0.26);\n  border-color: rgba(var(--md3e-primary-rgb), 0.68);\n  color: #ffffff;\n  font-weight: 600;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-pill.is-yield {\n  border-style: dashed;\n  border-color: rgba(var(--md3e-primary-rgb), 0.56);\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-slider-row {\n  display: none;\n  align-items: center;\n  gap: 8px;\n  margin-top: 10px;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-slider-row.is-visible {\n  display: flex;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-slider-label {\n  font-size: 11px;\n  color: rgba(255, 255, 255, 0.64);\n  white-space: nowrap;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-range {\n  flex: 1 1 auto;\n  height: 4px;\n  -webkit-appearance: none;\n  appearance: none;\n  border-radius: 999px;\n  background: rgba(255, 255, 255, 0.18);\n  outline: none;\n  cursor: pointer;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-range::-webkit-slider-thumb {\n  -webkit-appearance: none;\n  appearance: none;\n  width: 12px;\n  height: 12px;\n  border-radius: 50%;\n  background: #ffffff;\n  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.45);\n  cursor: pointer;\n}\n\nbody.md3e-glass-theme [class*=\"ModeSwitcherSideContainer_\"] .md3e-drawer-slider-val {\n  font-size: 11px;\n  color: rgba(255, 255, 255, 0.82);\n  min-width: 34px;\n  text-align: right;\n  font-variant-numeric: tabular-nums;\n}\n\n/* --------------------------------------------------------------------------\n   MD3E Expressive Glass Context Menu (Replaces Opaque Win32 winhelper.popupMenu)\n   -------------------------------------------------------------------------- */\n.md3e-ctx-root {\n  position: fixed;\n  inset: 0;\n  z-index: 2147483000;\n  pointer-events: none;\n}\n\n.md3e-ctx-menu,\n.md3e-ctx-submenu {\n  position: fixed;\n  z-index: 1;\n  pointer-events: auto;\n  min-width: 188px;\n  max-width: 268px;\n  border-radius: 14px;\n  overflow: hidden;\n  contain: layout paint style;\n  color: var(--md3e-on-surface);\n  background: linear-gradient(\n    155deg,\n    rgba(var(--md3e-surface-high-rgb), 0.68) 0%,\n    rgba(var(--md3e-surface-rgb), 0.58) 45%,\n    rgba(var(--md3e-surface-lowest-rgb), 0.72) 100%\n  );\n  -webkit-backdrop-filter: blur(var(--md3e-glass-blur-lg)) saturate(1.75);\n  backdrop-filter: blur(var(--md3e-glass-blur-lg)) saturate(1.75);\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.16);\n  box-shadow:\n    inset 0 1px 0 rgba(var(--md3e-specular-rgb), 0.15),\n    var(--md3e-glass-shadow-float);\n  margin-top: 8px;\n  transition: margin-top 200ms var(--md3e-ease-spring-fast), opacity 130ms ease;\n}\n\n.md3e-ctx-menu.is-open,\n.md3e-ctx-submenu.is-open {\n  margin-top: 0;\n}\n\n.md3e-ctx-menu.is-closing,\n.md3e-ctx-submenu.is-closing {\n  opacity: 0;\n  margin-top: 4px;\n  transition: opacity 130ms ease, margin-top 130ms ease;\n  pointer-events: none;\n}\n\nbody.md3e-glass-theme.md3e-light .md3e-ctx-menu,\nbody.md3e-glass-theme.md3e-light .md3e-ctx-submenu {\n  background: rgba(248, 250, 255, 0.78);\n  border: 1px solid rgba(18, 22, 36, 0.10);\n  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.75), 0 16px 38px -12px rgba(18, 22, 36, 0.20);\n}\n\nbody.md3e-glass-theme.md3e-glass-ultra-fast .md3e-ctx-menu,\nbody.md3e-glass-theme.md3e-glass-ultra-fast .md3e-ctx-submenu {\n  -webkit-backdrop-filter: none;\n  backdrop-filter: none;\n  background: rgba(var(--md3e-surface-high-rgb), 0.92);\n}\n\nbody.md3e-glass-theme.md3e-light.md3e-glass-ultra-fast .md3e-ctx-menu,\nbody.md3e-glass-theme.md3e-light.md3e-glass-ultra-fast .md3e-ctx-submenu {\n  background: rgba(255, 255, 255, 0.94);\n}\n\n.md3e-ctx-scroll {\n  max-height: calc(100vh - 28px);\n  overflow-y: auto;\n  overflow-x: hidden;\n  padding: 6px;\n  box-sizing: border-box;\n  opacity: 0;\n  transition: opacity 140ms var(--md3e-ease-effects);\n}\n\n.md3e-ctx-menu.is-open > .md3e-ctx-scroll,\n.md3e-ctx-submenu.is-open > .md3e-ctx-scroll {\n  opacity: 1;\n}\n\n.md3e-ctx-menu.is-closing > .md3e-ctx-scroll,\n.md3e-ctx-submenu.is-closing > .md3e-ctx-scroll {\n  opacity: 0;\n  transition: opacity 120ms ease;\n}\n\n.md3e-ctx-item {\n  display: flex;\n  align-items: center;\n  gap: 10px;\n  min-height: 34px;\n  padding: 6px 10px;\n  border-radius: 10px;\n  font-size: 13.5px;\n  line-height: 1.35;\n  cursor: pointer;\n  user-select: none;\n  color: var(--md3e-on-surface);\n  transition:\n    background-color 140ms ease,\n    color 140ms ease,\n    transform 180ms var(--md3e-ease-spring-fast);\n}\n\n.md3e-ctx-item:hover:not(.is-disabled),\n.md3e-ctx-item.is-active:not(.is-disabled) {\n  background: rgba(var(--md3e-primary-rgb), 0.18);\n  color: var(--md3e-on-surface);\n}\n\n.md3e-ctx-item:active:not(.is-disabled) {\n  transform: scale(0.98);\n}\n\n.md3e-ctx-item.is-disabled {\n  opacity: 0.36;\n  cursor: not-allowed;\n  pointer-events: none;\n}\n\n.md3e-ctx-icon {\n  width: 18px;\n  height: 18px;\n  flex-shrink: 0;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  opacity: 0.84;\n}\n\n.md3e-ctx-icon-mask {\n  width: 17px;\n  height: 17px;\n  display: block;\n  background-color: currentColor;\n  -webkit-mask-size: contain;\n  mask-size: contain;\n  -webkit-mask-repeat: no-repeat;\n  mask-repeat: no-repeat;\n  -webkit-mask-position: center;\n  mask-position: center;\n}\n\n.md3e-ctx-label {\n  flex: 1;\n  min-width: 0;\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n}\n\n.md3e-ctx-arrow {\n  flex-shrink: 0;\n  font-size: 14px;\n  opacity: 0.56;\n  margin-left: 6px;\n}\n\n.md3e-ctx-divider {\n  height: 1px;\n  margin: 5px 10px;\n  background: rgba(var(--md3e-specular-rgb), 0.10);\n}\n\nbody.md3e-glass-theme.md3e-light .md3e-ctx-divider {\n  background: rgba(18, 22, 36, 0.08);\n}\n\n/* Expressive Pill Scrollbars */\nbody.md3e-glass-theme ::-webkit-scrollbar {\n  width: 7px;\n  height: 7px;\n}\n\nbody.md3e-glass-theme ::-webkit-scrollbar-track {\n  background: transparent;\n}\n\nbody.md3e-glass-theme ::-webkit-scrollbar-thumb {\n  background: rgba(var(--md3e-on-surface-muted-rgb), 0.28);\n  border-radius: var(--md3e-radius-pill);\n  transition: background-color 180ms ease;\n}\n\nbody.md3e-glass-theme ::-webkit-scrollbar-thumb:hover {\n  background: rgba(var(--md3e-primary-rgb), 0.65);\n}\n\n/* --------------------------------------------------------------------------\n   Light Mode Luminous White Glass Surfaces (Prevents dark blocks & faint hovers)\n   -------------------------------------------------------------------------- */\nbody.md3e-glass-theme.md3e-light .StyledRankCard_sb4p4u0,\nbody.md3e-glass-theme.md3e-light .StyledRankCard_s1spz76m,\nbody.md3e-glass-theme.md3e-light .containerCls_c1t4iqps,\nbody.md3e-glass-theme.md3e-light .CardWrapper_c1b16vo,\nbody.md3e-glass-theme.md3e-light .CardWrapper_cd5xsai,\nbody.md3e-glass-theme.md3e-light .CardWrapper_c1uukv92.cmd-card:not(.playlist-card):not(.frcard):not(.simplecard),\nbody.md3e-glass-theme.md3e-light .CardWrapper_c106x6oq,\nbody.md3e-glass-theme.md3e-light .md3e-demo-card,\nbody.md3e-glass-theme.md3e-light .EventCardWrapper_e11gtqbl:not([style*=\"--e11gtqbl-2: none\"]):not([style*=\"--e11gtqbl-2:none\"]),\nbody.md3e-glass-theme.md3e-light .EventCardWrapper_ehko6um,\nbody.md3e-glass-theme.md3e-light .AdvertisementCardWrapper_a1feapy3,\nbody.md3e-glass-theme.md3e-light .DraftsEnterWrapper_dwsr2gh,\nbody.md3e-glass-theme.md3e-light .EventCardWrapper_demo,\nbody.md3e-glass-theme.md3e-light .StyledHeader_skpxc05,\nbody.md3e-glass-theme.md3e-light .StyledHeader_s1all3kk,\nbody.md3e-glass-theme.md3e-light .StyledHeader_s1tajyra,\nbody.md3e-glass-theme.md3e-light .StyledHeader_s1n04k7d,\nbody.md3e-glass-theme.md3e-light .RecentListenContainer_r1w1uh6y,\nbody.md3e-glass-theme.md3e-light [class*=\"AlbumWrapper_\"] .item-content,\nbody.md3e-glass-theme.md3e-light .SongCardContainer_sjzhikc,\nbody.md3e-glass-theme.md3e-light .IncludeSongCardContainer_i1ky83x,\nbody.md3e-glass-theme.md3e-light .RcmdCardContainer_r19tcxbq,\nbody.md3e-glass-theme.md3e-light .CollectCardContainer_c163p56w,\nbody.md3e-glass-theme.md3e-light [class*=\"TextAreaWrapper_\"].cmd-input-textarea-wrapper,\nbody.md3e-glass-theme.md3e-light [class*=\"StyledCategorysEntrance_\"] .item {\n  background: rgba(255, 255, 255, 0.54) !important;\n  box-shadow: 0 4px 16px -6px rgba(18, 22, 36, 0.10) !important;\n}\n\nbody.md3e-glass-theme.md3e-light .CommentCardWrapper_ck1ls5x,\nbody.md3e-glass-theme.md3e-light .CommentCardWrapper_demo,\nbody.md3e-glass-theme.md3e-light .CommentCardWrapper_ck1ls5x:hover,\nbody.md3e-glass-theme.md3e-light .CommentCardWrapper_demo:hover {\n  background: transparent !important;\n  background-color: transparent !important;\n  border-bottom: 1px solid rgba(18, 22, 36, 0.09) !important;\n  box-shadow: none !important;\n}\n\nbody.md3e-glass-theme.md3e-light .RelayEventCardWrapper_r1jtmjqg,\nbody.md3e-glass-theme.md3e-light .RelayEventCardWrapper_rherx5l {\n  background: rgba(18, 22, 36, 0.045) !important;\n  box-shadow: none !important;\n}\n\nbody.md3e-glass-theme.md3e-light .StyledRankCard_sb4p4u0:hover,\nbody.md3e-glass-theme.md3e-light .StyledRankCard_s1spz76m:hover,\nbody.md3e-glass-theme.md3e-light .containerCls_c1t4iqps:hover,\nbody.md3e-glass-theme.md3e-light .CardWrapper_c1b16vo:hover,\nbody.md3e-glass-theme.md3e-light .CardWrapper_cd5xsai:hover,\nbody.md3e-glass-theme.md3e-light .CardWrapper_c1uukv92.cmd-card:not(.playlist-card):not(.frcard):not(.simplecard):hover,\nbody.md3e-glass-theme.md3e-light .CardWrapper_c106x6oq:hover,\nbody.md3e-glass-theme.md3e-light .md3e-demo-card:hover {\n  background: rgba(255, 255, 255, 0.74) !important;\n}\n\nbody.md3e-glass-theme.md3e-light .tbody .tr:hover {\n  background: rgba(18, 22, 36, 0.05) !important;\n}\n\nbody.md3e-glass-theme.md3e-light [class*=\"StyledOverlayDescription_\"],\nbody.md3e-glass-theme.md3e-light .cmd-modal-content,\nbody.md3e-glass-theme.md3e-light .cmd-popover-wrapper,\nbody.md3e-glass-theme.md3e-light [class*=\"PopoverWrapper_\"].cmd-popover-wrapper,\nbody.md3e-glass-theme.md3e-light .cmd-dropdown-menu,\nbody.md3e-glass-theme.md3e-light [class*=\"DropdownWrapper_\"] .cmd-dropdown,\nbody.md3e-glass-theme.md3e-light div[class*=\"StyledMenu_\"],\nbody.md3e-glass-theme.md3e-light .MenuContainer_mofvt3d,\nbody.md3e-glass-theme.md3e-light [class*=\"SelectPopoverWrapper_\"] .cmd-select-option-list {\n  background: rgba(248, 250, 255, 0.78) !important;\n  border: 1px solid rgba(18, 22, 36, 0.10) !important;\n  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.75), 0 16px 38px -12px rgba(18, 22, 36, 0.20) !important;\n}\n\nbody.md3e-glass-theme.md3e-light .cmd-tooltip-inner {\n  background: rgba(250, 252, 255, 0.94) !important;\n  border: 1px solid rgba(18, 22, 36, 0.10) !important;\n  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.75), 0 12px 28px -10px rgba(18, 22, 36, 0.18) !important;\n}\n\nbody.md3e-glass-theme.md3e-light.md3e-glass-ultra-fast [class*=\"StyledOverlayDescription_\"],\nbody.md3e-glass-theme.md3e-light.md3e-glass-ultra-fast .cmd-modal-content,\nbody.md3e-glass-theme.md3e-light.md3e-glass-ultra-fast .cmd-popover-wrapper,\nbody.md3e-glass-theme.md3e-light.md3e-glass-ultra-fast [class*=\"PopoverWrapper_\"].cmd-popover-wrapper,\nbody.md3e-glass-theme.md3e-light.md3e-glass-ultra-fast .cmd-dropdown-menu,\nbody.md3e-glass-theme.md3e-light.md3e-glass-ultra-fast .cmd-tooltip-inner,\nbody.md3e-glass-theme.md3e-light.md3e-glass-ultra-fast [class*=\"DropdownWrapper_\"] .cmd-dropdown,\nbody.md3e-glass-theme.md3e-light.md3e-glass-ultra-fast div[class*=\"StyledMenu_\"],\nbody.md3e-glass-theme.md3e-light.md3e-glass-ultra-fast .MenuContainer_mofvt3d,\nbody.md3e-glass-theme.md3e-light.md3e-glass-ultra-fast [class*=\"SelectPopoverWrapper_\"] .cmd-select-option-list {\n  background: rgba(255, 255, 255, 0.94) !important;\n}\n\nbody.md3e-glass-theme.md3e-light .StyledDescription_s1ie3m3c {\n  background: rgba(255, 255, 255, 0.62) !important;\n}\n\nbody.md3e-glass-theme.md3e-light .CardWrapper_c1ml921j {\n  background: rgba(18, 22, 36, 0.05) !important;\n}\n\n/* --------------------------------------------------------------------------\n   Performance Boost (md3e-perf-boost): Strip NCM Native Blur Badges & Offscreen Culling\n   -------------------------------------------------------------------------- */\nbody.md3e-glass-theme.md3e-perf-boost .TagWrapper_tjhc9wr,\nbody.md3e-glass-theme.md3e-perf-boost .DurationContainer_d14gg4u7 .duration-count,\nbody.md3e-glass-theme.md3e-perf-boost .StyledPlaylistCardTag_s1j7ajwe .free,\nbody.md3e-glass-theme.md3e-perf-boost .RecentListenCardContainer_r1b6smzd .tag,\nbody.md3e-glass-theme.md3e-perf-boost .HoverMask_h179ovi1,\nbody.md3e-glass-theme.md3e-perf-boost .tagTypeStyle_t1j6qcc8,\nbody.md3e-glass-theme.md3e-perf-boost .ButtonWrapper_b9k7ons.cmd-button-surface-dark,\nbody.md3e-glass-theme.md3e-perf-boost .MvBox_mlda33c .bottom,\nbody.md3e-glass-theme.md3e-perf-boost .CardContainer_c1whb5ih .circle1 .circle2 .circle3::before {\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost .StyledRankCard_sb4p4u0,\nbody.md3e-glass-theme.md3e-perf-boost .StyledRankCard_s1spz76m,\nbody.md3e-glass-theme.md3e-perf-boost .containerCls_c1t4iqps,\nbody.md3e-glass-theme.md3e-perf-boost .CardWrapper_c1b16vo,\nbody.md3e-glass-theme.md3e-perf-boost .CardWrapper_cd5xsai,\nbody.md3e-glass-theme.md3e-perf-boost .CardWrapper_c1uukv92.cmd-card:not(.playlist-card):not(.frcard):not(.simplecard),\nbody.md3e-glass-theme.md3e-perf-boost .CardWrapper_c106x6oq,\nbody.md3e-glass-theme.md3e-perf-boost .EventCardWrapper_e11gtqbl:not([style*=\"--e11gtqbl-2: none\"]):not([style*=\"--e11gtqbl-2:none\"]),\nbody.md3e-glass-theme.md3e-perf-boost .EventCardWrapper_ehko6um,\nbody.md3e-glass-theme.md3e-perf-boost .SongCardContainer_sjzhikc,\nbody.md3e-glass-theme.md3e-perf-boost .IncludeSongCardContainer_i1ky83x,\nbody.md3e-glass-theme.md3e-perf-boost .RecentListenContainer_r1w1uh6y,\nbody.md3e-glass-theme.md3e-perf-boost .md3e-demo-card {\n  background: rgba(var(--md3e-surface-high-rgb), calc(var(--md3e-glass-alpha) * 0.38)) !important;\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.06) !important;\n  box-shadow: none !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .StyledRankCard_sb4p4u0,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .StyledRankCard_s1spz76m,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .containerCls_c1t4iqps,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .CardWrapper_c1b16vo,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .CardWrapper_cd5xsai,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .CardWrapper_c1uukv92.cmd-card:not(.playlist-card):not(.frcard):not(.simplecard),\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .CardWrapper_c106x6oq,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .EventCardWrapper_e11gtqbl:not([style*=\"--e11gtqbl-2: none\"]):not([style*=\"--e11gtqbl-2:none\"]),\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .EventCardWrapper_ehko6um,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .SongCardContainer_sjzhikc,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .IncludeSongCardContainer_i1ky83x,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .RecentListenContainer_r1w1uh6y,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .md3e-demo-card {\n  background: rgba(255, 255, 255, 0.56) !important;\n  border: 1px solid rgba(18, 22, 36, 0.07) !important;\n  box-shadow: none !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost .StyledRankCard_sb4p4u0:hover,\nbody.md3e-glass-theme.md3e-perf-boost .StyledRankCard_s1spz76m:hover,\nbody.md3e-glass-theme.md3e-perf-boost .containerCls_c1t4iqps:hover,\nbody.md3e-glass-theme.md3e-perf-boost .CardWrapper_c1b16vo:hover,\nbody.md3e-glass-theme.md3e-perf-boost .CardWrapper_cd5xsai:hover,\nbody.md3e-glass-theme.md3e-perf-boost .CardWrapper_c1uukv92.cmd-card:not(.playlist-card):not(.frcard):not(.simplecard):hover,\nbody.md3e-glass-theme.md3e-perf-boost .md3e-demo-card:hover {\n  background: rgba(var(--md3e-surface-high-rgb), calc(var(--md3e-glass-alpha) * 0.56)) !important;\n  box-shadow:\n    0 10px 22px -6px rgba(0, 0, 0, 0.36),\n    0 0 16px -4px rgba(var(--md3e-primary-rgb), 0.26),\n    inset 0 1px 0 rgba(var(--md3e-specular-rgb), 0.08) !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost .CardWrapper_c106x6oq:hover {\n  background: rgba(var(--md3e-surface-high-rgb), calc(var(--md3e-glass-alpha) * 0.54)) !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .StyledRankCard_sb4p4u0:hover,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .StyledRankCard_s1spz76m:hover,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .containerCls_c1t4iqps:hover,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .CardWrapper_c1b16vo:hover,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .CardWrapper_cd5xsai:hover,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .CardWrapper_c1uukv92.cmd-card:not(.playlist-card):not(.frcard):not(.simplecard):hover,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .CardWrapper_c106x6oq:hover,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .md3e-demo-card:hover {\n  background: rgba(255, 255, 255, 0.74) !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost:not(.md3e-glass-ultra-fast) div[class*=\"SortHeader_\"],\nbody.md3e-glass-theme.md3e-perf-boost:not(.md3e-glass-ultra-fast) div[class*=\"CommentTextAreaWrapper_\"],\nbody.md3e-glass-theme.md3e-perf-boost:not(.md3e-glass-ultra-fast) [class*=\"TextAreaWrapper_\"].cmd-input-textarea-wrapper {\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost:not(.md3e-glass-deep-frost):not(.md3e-glass-ultra-fast) div[class*=\"StyledStickyOper_\"] {\n  -webkit-backdrop-filter: blur(var(--md3e-glass-blur-md)) !important;\n  backdrop-filter: blur(var(--md3e-glass-blur-md)) !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost.md3e-scrolling .tbody .tr,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-scrolling .StyledRankCard_sb4p4u0,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-scrolling .StyledRankCard_s1spz76m,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-scrolling .containerCls_c1t4iqps,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-scrolling .CardWrapper_c1b16vo,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-scrolling .CardWrapper_cd5xsai,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-scrolling .CardWrapper_c1uukv92.cmd-card:not(.playlist-card):not(.frcard):not(.simplecard),\nbody.md3e-glass-theme.md3e-perf-boost.md3e-scrolling .CardWrapper_c9y033y,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-scrolling .CardWrapper_c1joonit {\n  pointer-events: none !important;\n  transition: none !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost:not(.md3e-light) div[class*=\"CommentTextAreaWrapper_\"],\nbody.md3e-glass-theme.md3e-perf-boost:not(.md3e-light) div[class*=\"SortHeader_\"] {\n  background: linear-gradient(\n    155deg,\n    rgba(var(--md3e-surface-high-rgb), 0.86) 0%,\n    rgba(var(--md3e-surface-rgb), 0.80) 100%\n  ) !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light div[class*=\"CommentTextAreaWrapper_\"],\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light div[class*=\"SortHeader_\"] {\n  background: rgba(250, 252, 255, 0.88) !important;\n}\n\nbody.md3e-glass-theme .cmd-sidesheet.cmd-sidesheet-hidden .cmd-sidesheet-inner,\nbody.md3e-glass-theme .cmd-popover-wrapper:not(.cmd-popover-wrapper-show) {\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost .tbody .tr {\n  transition: background-color 120ms ease !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost .cmd-button:not(.ButtonWrapper_b9k7ons) {\n  transition: transform 180ms ease, background-color 160ms ease !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost:not(.md3e-vinyl-glass) [class*=\"VinylPageContainer_\"] .page-footer .cmd-button:not(.ButtonWrapper_b9k7ons),\nbody.md3e-glass-theme.md3e-perf-boost:not(.md3e-vinyl-glass) [class*=\"VinylPageContainer_\"] .page-header .cmd-button:not(.ButtonWrapper_b9k7ons) {\n  transition: none !important;\n}\n\n/* Strip card/slab styling from SortHeader_ inside modals (e.g. 收藏到歌单 默认排序 | 常用优先 bar) */\nbody.md3e-glass-theme .cmd-modal [class*=\"SortHeader_\"],\nbody.md3e-glass-theme .cmd-modal-content [class*=\"SortHeader_\"],\nbody.md3e-glass-theme.md3e-light .cmd-modal [class*=\"SortHeader_\"],\nbody.md3e-glass-theme.md3e-light .cmd-modal-content [class*=\"SortHeader_\"],\nbody.md3e-glass-theme.md3e-perf-boost .cmd-modal [class*=\"SortHeader_\"],\nbody.md3e-glass-theme.md3e-perf-boost .cmd-modal-content [class*=\"SortHeader_\"],\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .cmd-modal [class*=\"SortHeader_\"],\nbody.md3e-glass-theme.md3e-perf-boost.md3e-light .cmd-modal-content [class*=\"SortHeader_\"],\nbody.md3e-glass-theme.md3e-glass-ultra-fast .cmd-modal [class*=\"SortHeader_\"],\nbody.md3e-glass-theme.md3e-glass-ultra-fast .cmd-modal-content [class*=\"SortHeader_\"] {\n  background: transparent !important;\n  background-color: transparent !important;\n  background-image: none !important;\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  border: none !important;\n  border-radius: 0 !important;\n  box-shadow: none !important;\n}\n\n\n/* --- 05-vinyl-stage.css --- */\n/* ==========================================================================\n   05 — Zero-Flicker Apple Music Ambient Now-Playing & Lyrics Stage\n   ========================================================================== */\n\n/* Keep stage container strictly below unified footer (998) in ALL player background modes (except under AdvancedPlayBar where native VinylPageContainer_ owns .page-footer and must slide above main footer) */\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.apb-active) #page_pc_songplay,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.apb-active) #vinyl-page-container,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.apb-active) .VinylPageContainer_v1ep2mqc,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.apb-active) [class*=\"VinylPageContainer_\"] {\n  z-index: 990 !important;\n  isolation: isolate;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass.apb-active:not(.rnp-lyric-page-open) #page_pc_songplay,\nbody.md3e-glass-theme.md3e-vinyl-glass.apb-active:not(.rnp-lyric-page-open) #vinyl-page-container,\nbody.md3e-glass-theme.md3e-vinyl-glass.apb-active:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc,\nbody.md3e-glass-theme.md3e-vinyl-glass.apb-active:not(.rnp-lyric-page-open) [class*=\"VinylPageContainer_\"] {\n  isolation: isolate;\n}\n\n/* Opaque base surface when MD3E player backdrop slides up/down with the player stage */\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-player-bg-native):not(.md3e-player-native-bg-yield) #page_pc_songplay,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-player-bg-native):not(.md3e-player-native-bg-yield) #vinyl-page-container,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-player-bg-native):not(.md3e-player-native-bg-yield) .VinylPageContainer_v1ep2mqc,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-player-bg-native):not(.md3e-player-native-bg-yield) [class*=\"VinylPageContainer_\"] {\n  background: rgb(var(--md3e-surface-lowest-rgb)) !important;\n}\n\nbody:not(.md3e-vinyl-glass) #md3e-player-bg,\nbody.md3e-player-bg-native #md3e-player-bg,\nbody.md3e-player-native-bg-yield #md3e-player-bg {\n  display: none !important;\n  opacity: 0 !important;\n  visibility: hidden !important;\n}\n\n/* Keep-Alive Stage Takeover for Special/Artist & Native Themes (WAAPI GPU-composited slide, zero WebGL unmount/reload) */\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-stage-keepalive-animating [class*=\"VinylPageContainer_\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-stage-keepalive-animating #vinyl-page-container {\n  transition: none !important;\n  will-change: transform !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-stage-keepalive-hidden [class*=\"VinylPageContainer_\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-stage-keepalive-hidden #vinyl-page-container {\n  pointer-events: none !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-stage-keepalive-parked [class*=\"VinylPageContainer_\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-stage-keepalive-parked #vinyl-page-container {\n  transform: translate3d(0, 100%, 0) !important;\n  visibility: hidden !important;\n  pointer-events: none !important;\n}\n\n/* Guarantee main shell, sidebar & header stay visible and interactive while Keep-Alive stage is collapsed or sliding */\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-stage-keepalive-hidden [class*=\"AppEle_\"] > div[class*=\"should-hide-under-vinyl-mode\"],\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-stage-keepalive-hidden .KeepAliveWrapper_kut5be8,\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-stage-keepalive-hidden #page_pc_main_tab,\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-stage-keepalive-hidden #page_pc_main_nav,\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-stage-keepalive-animating [class*=\"AppEle_\"] > div[class*=\"should-hide-under-vinyl-mode\"],\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-stage-keepalive-animating .KeepAliveWrapper_kut5be8,\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-stage-keepalive-animating #page_pc_main_tab,\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-stage-keepalive-animating #page_pc_main_nav {\n  content-visibility: visible !important;\n  visibility: visible !important;\n  opacity: 1 !important;\n  pointer-events: auto !important;\n}\n\n/* Zero-flicker ambient blurred cover backdrop */\n#md3e-player-bg {\n  position: absolute;\n  inset: 0;\n  z-index: 0;\n  pointer-events: none;\n  overflow: hidden;\n  contain: strict;\n  background: rgb(var(--md3e-surface-lowest-rgb));\n  transition: opacity 280ms var(--md3e-ease-effects), background-color 360ms var(--md3e-ease-effects);\n}\n\n.md3e-player-bg-layer {\n  position: absolute;\n  inset: 0;\n  z-index: 0;\n  background-size: cover;\n  background-position: center;\n  background-repeat: no-repeat;\n  opacity: 0;\n  filter: var(--md3e-player-bg-filter, brightness(var(--md3e-player-bg-brightness, 1)));\n  transition: opacity 640ms var(--md3e-ease-effects), filter 220ms var(--md3e-ease-effects);\n}\n\n.md3e-player-bg-layer.is-active {\n  opacity: 1;\n}\n\n#md3e-player-bg-aurora {\n  position: absolute;\n  inset: -6%;\n  z-index: 2;\n  pointer-events: none;\n  opacity: 0.86;\n  filter: var(--md3e-player-bg-filter, brightness(var(--md3e-player-bg-brightness, 1)));\n  transition: opacity 460ms var(--md3e-ease-effects), filter 220ms var(--md3e-ease-effects);\n}\n\n#md3e-player-bg-aurora.is-orb-swapping {\n  opacity: 0 !important;\n  transition: opacity 220ms ease !important;\n}\n\n#md3e-player-bg-aurora .md3e-aurora-orb {\n  background-size: 100% 100% !important;\n  background-repeat: no-repeat !important;\n}\n\nbody:not(.md3e-aurora-dynamic) #md3e-player-bg-aurora .md3e-aurora-orb {\n  will-change: auto;\n}\n\n#md3e-player-bg-aurora .md3e-aurora-orb.is-1 {\n  width: 104%;\n  height: 84%;\n  top: -18%;\n  left: -20%;\n  background: radial-gradient(\n    ellipse closest-side at 50% 50%,\n    rgba(var(--md3e-primary-rgb), 0.62) 0%,\n    rgba(var(--md3e-primary-rgb), 0.30) 36%,\n    rgba(var(--md3e-primary-rgb), 0.08) 70%,\n    rgba(var(--md3e-primary-rgb), 0) 100%\n  );\n}\n\n#md3e-player-bg-aurora .md3e-aurora-orb.is-2 {\n  width: 96%;\n  height: 82%;\n  top: -16%;\n  right: -20%;\n  background: radial-gradient(\n    ellipse closest-side at 50% 50%,\n    rgba(var(--md3e-tertiary-rgb), 0.54) 0%,\n    rgba(var(--md3e-tertiary-rgb), 0.25) 36%,\n    rgba(var(--md3e-tertiary-rgb), 0.07) 70%,\n    rgba(var(--md3e-tertiary-rgb), 0) 100%\n  );\n}\n\n#md3e-player-bg-aurora .md3e-aurora-orb.is-3 {\n  width: 108%;\n  height: 82%;\n  bottom: -22%;\n  left: -2%;\n  background: radial-gradient(\n    ellipse closest-side at 50% 50%,\n    rgba(var(--md3e-secondary-rgb), 0.46) 0%,\n    rgba(var(--md3e-secondary-rgb), 0.20) 36%,\n    rgba(var(--md3e-secondary-rgb), 0.05) 70%,\n    rgba(var(--md3e-secondary-rgb), 0) 100%\n  );\n}\n\n#md3e-player-bg-aurora .md3e-aurora-orb.is-gpu-scaled {\n  width: 160px;\n  height: 128px;\n  margin-left: -80px;\n  margin-top: -64px;\n  right: auto;\n  bottom: auto;\n  transform-origin: center center;\n  background-size: 100% 100%;\n  background-repeat: no-repeat;\n}\n\n#md3e-player-bg-aurora .md3e-aurora-orb.is-1.is-gpu-scaled {\n  left: 32%;\n  top: 24%;\n}\n\n#md3e-player-bg-aurora .md3e-aurora-orb.is-2.is-gpu-scaled {\n  left: 72%;\n  top: 25%;\n}\n\n#md3e-player-bg-aurora .md3e-aurora-orb.is-3.is-gpu-scaled {\n  left: 52%;\n  top: 81%;\n}\n\n.md3e-player-bg-scrim {\n  position: absolute;\n  inset: 0;\n  z-index: 3;\n  pointer-events: none;\n  background: radial-gradient(\n    ellipse at 32% 45%,\n    rgba(0, 0, 0, var(--md3e-player-scrim-inner, 0.14)) 0%,\n    rgba(0, 0, 0, var(--md3e-player-scrim-outer, 0.42)) 100%\n  );\n  transition: background 220ms var(--md3e-ease-effects);\n}\n\n#md3e-player-bg .md3e-bg-dither {\n  position: absolute;\n  inset: 0;\n  z-index: 4;\n  pointer-events: none;\n  background-repeat: repeat;\n  background-size: 128px 128px;\n}\n\n#md3e-player-fluid {\n  display: none;\n}\n\n#md3e-player-bg.is-webgl-fluid #md3e-player-fluid {\n  display: block;\n}\n\n#md3e-player-bg.is-webgl-fluid .md3e-player-bg-layer,\n#md3e-player-bg.is-webgl-fluid #md3e-player-bg-aurora,\n#md3e-player-bg.is-webgl-fluid .md3e-player-bg-scrim,\n#md3e-player-bg.is-webgl-fluid .md3e-bg-dither {\n  display: none !important;\n}\n\n#md3e-player-bg.is-cover-mesh .md3e-player-bg-layer {\n  inset: -4%;\n  transform-origin: center center;\n  transform: translate3d(0, 0, 0) scale(1.06);\n  transition: opacity 680ms var(--md3e-ease-effects), filter 220ms var(--md3e-ease-effects);\n}\n\n#md3e-player-bg.is-cover-mesh #md3e-player-bg-aurora {\n  display: none !important;\n}\n\n#md3e-player-bg.is-cover-mesh .md3e-player-bg-scrim {\n  background: transparent !important;\n}\n\n/* Neutralize NCM v3 flickering native cover canvas/bg layers inside VinylPage when MD3E player backdrop is active */\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-player-bg-native):not(.md3e-player-native-bg-yield) .VinylPageContainer_v1ep2mqc [class*=\"CoverBackgroundContainer_\"],\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-player-bg-native):not(.md3e-player-native-bg-yield) .VinylPageContainer_v1ep2mqc [class*=\"CoverBackgroundContainer_\"] > .mask,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-player-bg-native):not(.md3e-player-native-bg-yield) [class*=\"VinylPageContainer_\"] [class*=\"CoverBackgroundContainer_\"],\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-player-bg-native):not(.md3e-player-native-bg-yield) [class*=\"VinylPageContainer_\"] [class*=\"CoverBackgroundContainer_\"] > .mask,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-player-bg-native):not(.md3e-player-native-bg-yield) #page_pc_songplay [class*=\"CoverBackgroundContainer_\"],\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-player-bg-native):not(.md3e-player-native-bg-yield) #page_pc_songplay [class*=\"CoverBackgroundContainer_\"] > .mask {\n  background: transparent !important;\n  background-image: none !important;\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-player-bg-native):not(.md3e-player-native-bg-yield) .VinylPageContainer_v1ep2mqc [class*=\"CoverBackgroundContainer_\"] > canvas,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-player-bg-native):not(.md3e-player-native-bg-yield) .VinylPageContainer_v1ep2mqc [class*=\"CoverBackgroundContainer_\"] > img[class*=\"bg\"],\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-player-bg-native):not(.md3e-player-native-bg-yield) [class*=\"VinylPageContainer_\"] [class*=\"CoverBackgroundContainer_\"] > canvas,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-player-bg-native):not(.md3e-player-native-bg-yield) [class*=\"VinylPageContainer_\"] [class*=\"CoverBackgroundContainer_\"] > img[class*=\"bg\"],\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-player-bg-native):not(.md3e-player-native-bg-yield) #page_pc_songplay [class*=\"CoverBackgroundContainer_\"] > canvas,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-player-bg-native):not(.md3e-player-native-bg-yield) #page_pc_songplay [class*=\"CoverBackgroundContainer_\"] > img[class*=\"bg\"] {\n  opacity: 0 !important;\n  visibility: hidden !important;\n  pointer-events: none !important;\n}\n\n/* Keep stage content above #md3e-player-bg and keep .page-header controls above stage without overriding native position */\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .page-header,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"VinylPageContainer_\"] .page-header,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #page_pc_songplay .page-header {\n  z-index: 50 !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*=\"ClassicPageContainer_\"],\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*=\"CommentTabContainer_\"],\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"VinylPageContainer_\"] [class*=\"ClassicPageContainer_\"],\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"VinylPageContainer_\"] [class*=\"CommentTabContainer_\"] {\n  position: relative;\n  z-index: 2;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"VinylPageContainer_\"] [class*=\"VinylPageLayoutContainer_\"],\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"VinylPageContainer_\"] [class*=\"CoverPageContainer_\"],\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"VinylPageContainer_\"] [class*=\"LyricEffectPageContainer_\"] {\n  z-index: 2;\n}\n\n/* Minimalist Top Controls (Lock circular minimize button shape on hover/active) */\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .page-header {\n  background: transparent !important;\n  border: none !important;\n  box-shadow: none !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .page-header .cmd-button {\n  background: rgba(255, 255, 255, 0.09) !important;\n  border: none !important;\n  border-radius: var(--md3e-radius-pill) !important;\n  color: rgba(255, 255, 255, 0.92) !important;\n  transition: background-color 240ms var(--md3e-ease-effects), transform 200ms var(--md3e-ease-spring-fast) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .page-header .cmd-button:hover {\n  background: rgba(255, 255, 255, 0.16) !important;\n  border: none !important;\n  border-radius: var(--md3e-radius-pill) !important;\n}\n\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .page-header .left .close-btn,\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .page-header .left .close-btn:hover,\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .page-header .left .close-btn:active,\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .page-header .left .close button[data-testid=\"tid_vinyl_unfold_btn\"],\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .page-header .left .close button[data-testid=\"tid_vinyl_unfold_btn\"]:hover,\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .page-header .left .close button[data-testid=\"tid_vinyl_unfold_btn\"]:active {\n  width: 36px !important;\n  height: 36px !important;\n  padding: 0 !important;\n  border-radius: 50% !important;\n  border: none !important;\n  display: inline-flex !important;\n  align-items: center !important;\n  justify-content: center !important;\n}\n\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .page-header .left .close-btn,\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .page-header .left .close button[data-testid=\"tid_vinyl_unfold_btn\"] {\n  background: rgba(255, 255, 255, 0.10) !important;\n}\n\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .page-header .left .close-btn:hover,\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .page-header .left .close button[data-testid=\"tid_vinyl_unfold_btn\"]:hover {\n  background: rgba(255, 255, 255, 0.18) !important;\n  transform: scale(1.06) !important;\n}\n\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .page-header .left .close-btn:active,\nhtml.md3e-glass-active body.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .page-header .left .close button[data-testid=\"tid_vinyl_unfold_btn\"]:active {\n  transform: scale(0.94) !important;\n}\n\n/* Give Player Mode pill comfortable spacing before the vertical-line divider */\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .page-header [class*=\"DidplayModeEntryStyle\"] {\n  padding: 0 14px !important;\n  height: 34px !important;\n  width: auto !important;\n  min-width: 118px !important;\n  gap: 6px !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .page-header .right .vertical-line {\n  margin-left: 2px !important;\n  margin-right: 14px !important;\n  height: 16px !important;\n  background-color: rgba(255, 255, 255, 0.22) !important;\n}\n\n/* Safe inner bottom clearance above floating playbar (never alters 100vh stage/comment translation) */\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-floating-playbar:not(.rnp-lyric-page-open):not(.apb-active) .VinylPageContainer_v1ep2mqc [class*=\"VinylPageLayoutContainer_\"] .display {\n  padding-bottom: 112px !important;\n  box-sizing: border-box !important;\n  overflow: visible !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-floating-playbar:not(.rnp-lyric-page-open):not(.apb-active) .VinylPageContainer_v1ep2mqc [class*=\"TrackDisplayContainer_\"] .area {\n  padding-bottom: 36px !important;\n  box-sizing: border-box !important;\n  overflow: visible !important;\n}\n\n/* --------------------------------------------------------------------------\n   Apple Music Rounded-Square Cover Artwork Stage (Replaces NCM \"唱片封面\" Mode)\n   -------------------------------------------------------------------------- */\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .vinyl.md3e-am-active > *:not(.md3e-am-cover-stage),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*=\"VinylCoverContainer_\"].md3e-am-active > *:not(.md3e-am-cover-stage),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"VinylPageContainer_\"] .vinyl.md3e-am-active > *:not(.md3e-am-cover-stage),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"VinylPageContainer_\"] [class*=\"VinylCoverContainer_\"].md3e-am-active > *:not(.md3e-am-cover-stage),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #page_pc_songplay .vinyl.md3e-am-active > *:not(.md3e-am-cover-stage) {\n  display: none !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"VinylPageContainer_\"] [class*=\"VinylCoverContainer_\"].md3e-am-active,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #page_pc_songplay [class*=\"VinylCoverContainer_\"].md3e-am-active {\n  display: flex !important;\n  align-items: center !important;\n  justify-content: center !important;\n  width: 100% !important;\n  height: 100% !important;\n  max-width: none !important;\n  margin: 0 !important;\n  padding: 0 !important;\n  transform: none !important;\n}\n\nbody:not(.md3e-am-cover-active) .md3e-am-cover-stage,\nbody:not(.md3e-am-player-on) .md3e-am-cover-stage,\nbody:not(.md3e-vinyl-glass) .md3e-am-cover-stage,\n.vinyl:not(.md3e-am-active) > .md3e-am-cover-stage,\n[class*=\"VinylCoverContainer_\"]:not(.md3e-am-active) > .md3e-am-cover-stage {\n  display: none !important;\n  pointer-events: none !important;\n}\n\n.md3e-am-cover-stage {\n  position: relative;\n  width: 100%;\n  height: 100%;\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  contain: layout style;\n}\n\n.md3e-am-cover-glow {\n  position: absolute;\n  width: min(400px, 36vw);\n  height: min(400px, 36vw);\n  border-radius: 50%;\n  background: radial-gradient(circle, rgba(var(--md3e-primary-rgb), 0.34) 0%, rgba(var(--md3e-primary-rgb), 0) 72%);\n  pointer-events: none;\n  z-index: 0;\n  transition: transform 90ms linear, opacity 120ms linear;\n}\n\nbody.md3e-audio-reactive.md3e-is-playing .md3e-am-cover-glow {\n  transition: none;\n  will-change: transform, opacity;\n  transform: scale(calc(1 + var(--md3e-audio-pulse, 0) * 0.24));\n  opacity: calc(0.75 + var(--md3e-audio-pulse, 0) * 0.35);\n}\n\n.md3e-am-cover-frame {\n  position: relative;\n  z-index: 1;\n  width: min(350px, 31vw);\n  height: min(350px, 31vw);\n  border-radius: 18px;\n  overflow: hidden;\n  cursor: pointer;\n  background: rgba(var(--md3e-surface-high-rgb), 0.4);\n  box-shadow:\n    0 18px 34px -10px rgba(0, 0, 0, 0.56),\n    0 6px 18px -6px rgba(var(--md3e-primary-rgb), 0.24),\n    inset 0 1px 0 rgba(255, 255, 255, 0.22);\n  transform: scale(0.91);\n  transition: transform 520ms var(--md3e-ease-spring);\n}\n\nbody.md3e-is-playing .md3e-am-cover-frame {\n  transform: scale(1);\n}\n\n.md3e-am-cover-frame:hover {\n  transform: scale(1.025);\n}\n\nbody.md3e-glass-theme.md3e-perf-boost:not(.md3e-glass-deep-frost) .md3e-am-cover-frame {\n  box-shadow:\n    0 14px 24px -10px rgba(0, 0, 0, 0.50),\n    inset 0 1px 0 rgba(255, 255, 255, 0.20);\n}\n\n.md3e-am-cover-img {\n  width: 100%;\n  height: 100%;\n  object-fit: cover;\n  display: block;\n  transition: opacity 320ms ease;\n}\n\n/* --------------------------------------------------------------------------\n   Apple Music Track Header & Luminous Lyrics Typography\n   -------------------------------------------------------------------------- */\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*=\"TrackTitleContainer_\"] .title,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #page_pc_songplay [class*=\"TrackTitleContainer_\"] .title {\n  color: #ffffff !important;\n  font-weight: 700 !important;\n  letter-spacing: -0.015em;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*=\"TrackTitleContainer_\"] .info-line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*=\"TrackTitleContainer_\"] .alias {\n  color: rgba(255, 255, 255, 0.68) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .tab-group {\n  background: rgba(255, 255, 255, 0.08) !important;\n  border: none !important;\n  border-radius: var(--md3e-radius-pill) !important;\n  padding: 3px !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .tab-group .tab {\n  border-radius: var(--md3e-radius-pill) !important;\n  color: rgba(255, 255, 255, 0.62) !important;\n  transition: background-color 200ms ease, color 200ms ease !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .tab-group .tab.active {\n  background: rgba(255, 255, 255, 0.18) !important;\n  color: #ffffff !important;\n  font-weight: 600;\n}\n\n/* Lyrics Lines: Zero-Clip Glow Halo, Zero-Reflow Smooth Scale & Gated Depth-of-Field */\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"],\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"],\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"NoLyricContainer_\"] {\n  color: rgba(255, 255, 255, 0.45) !important;\n  overflow: visible !important;\n}\n\n/* Horizontal 26px buffer prevents text-shadow clipping; constant 10%/86% vertical fade mask stops NCM React edge-mask flicker */\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric {\n  padding-left: 26px !important;\n  padding-right: 54px !important;\n  margin-left: -26px !important;\n  margin-right: 0 !important;\n  box-sizing: border-box !important;\n  -webkit-mask-image: linear-gradient(180deg, transparent 0%, #000 10%, #000 86%, transparent 100%) !important;\n  mask-image: linear-gradient(180deg, transparent 0%, #000 10%, #000 86%, transparent 100%) !important;\n}\n\n/* Synchronous pre-paint guard: keeps brand-new unpositioned ul invisible for 0ms while metrics compute before first paint */\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric:not(.md3e-lyric-positioned):not([data-md3e-positioned=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric:not(.md3e-lyric-positioned):not([data-md3e-positioned=\"1\"]) {\n  visibility: hidden !important;\n}\n\n/* Float right-side LyricOperatorContainer out of flex flow so hover icons never narrow .lyric or wrap lines */\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] [class*=\"LyricOperatorContainer_\"] {\n  position: absolute !important;\n  top: 0 !important;\n  right: 4px !important;\n  height: 100% !important;\n  z-index: 6 !important;\n  padding: 10px 0 80px !important;\n}\n\n/* Floating \"回到正在播放\" button revealed on manual lyric scroll */\n.md3e-lyric-back-btn {\n  position: absolute;\n  right: 56px;\n  bottom: 18px;\n  z-index: 12;\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  padding: 7px 14px;\n  border-radius: var(--md3e-radius-pill);\n  background: rgba(var(--md3e-surface-high-rgb), 0.52);\n  -webkit-backdrop-filter: none;\n  backdrop-filter: none;\n  border: 1px solid rgba(255, 255, 255, 0.18);\n  color: #ffffff;\n  font-size: 12.5px;\n  font-weight: 600;\n  line-height: 1.2;\n  cursor: pointer;\n  box-shadow: 0 8px 22px -8px rgba(0, 0, 0, 0.42);\n  opacity: 0;\n  visibility: hidden;\n  pointer-events: none;\n  transform: translate3d(0, 8px, 0);\n  transition:\n    opacity 200ms var(--md3e-ease-effects),\n    transform 240ms var(--md3e-ease-spring-fast),\n    background-color 160ms ease,\n    visibility 0s linear 200ms;\n}\n\n.md3e-lyric-back-btn.is-visible {\n  opacity: 1;\n  visibility: visible;\n  pointer-events: auto;\n  -webkit-backdrop-filter: blur(14px) saturate(1.4);\n  backdrop-filter: blur(14px) saturate(1.4);\n  transform: translate3d(0, 0, 0);\n  transition-delay: 0s, 0s, 0s, 0s;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost:not(.md3e-glass-deep-frost):not(.md3e-glass-ultra-fast) .md3e-lyric-back-btn.is-visible {\n  background: linear-gradient(\n    155deg,\n    rgba(var(--md3e-surface-high-rgb), 0.78) 0%,\n    rgba(var(--md3e-surface-rgb), 0.68) 100%\n  );\n  -webkit-backdrop-filter: none;\n  backdrop-filter: none;\n  box-shadow:\n    inset 0 1px 0 rgba(255, 255, 255, 0.22),\n    0 8px 22px -8px rgba(0, 0, 0, 0.44);\n}\n\n.md3e-lyric-back-btn:hover {\n  background: rgba(var(--md3e-primary-rgb), 0.36);\n}\n\n.md3e-lyric-back-btn:active {\n  transform: scale(0.95);\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] [class*=\"LyricOperatorContainer_\"] .part .icon {\n  background: rgba(255, 255, 255, 0.08) !important;\n  border-color: rgba(255, 255, 255, 0.16) !important;\n  transition: background-color 180ms ease, border-color 180ms ease, transform 200ms var(--md3e-ease-spring-fast) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] [class*=\"LyricOperatorContainer_\"] .part .icon:hover,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] [class*=\"LyricOperatorContainer_\"] .part .icon.enabled {\n  background: rgba(var(--md3e-primary-rgb), 0.24) !important;\n  border-color: rgba(var(--md3e-primary-rgb), 0.56) !important;\n}\n\n/* Hide native .lyric only when our sibling .md3e-ttml-stage is active */\n.md3e-ttml-active > ul.lyric:not(.md3e-ttml-stage),\n.md3e-ttml-active > .lyric:not(.md3e-ttml-stage) {\n  display: none !important;\n}\n\n.md3e-ttml-stage {\n  list-style: none !important;\n  width: auto !important;\n  height: 100% !important;\n  overflow-x: visible !important;\n  overflow-y: auto !important;\n  scrollbar-width: none !important;\n  margin-top: 0 !important;\n  margin-bottom: 0 !important;\n  box-sizing: border-box !important;\n}\n\n.md3e-ttml-stage::-webkit-scrollbar {\n  display: none !important;\n  width: 0 !important;\n  height: 0 !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric.md3e-ttml-stage .line.md3e-ttml-line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric.md3e-ttml-stage .line.md3e-ttml-line {\n  display: flex !important;\n  flex-direction: column !important;\n  align-items: flex-start !important;\n  text-align: left !important;\n}\n\n/* Base inactive/offscreen lines stay unblurred (2D transform keeps 100+ lines off GPU layer promotion) */\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric-line {\n  font-size: calc(var(--l1o4576w-5, 24px) * 1.26) !important;\n  font-weight: 700 !important;\n  line-height: 1.46 !important;\n  margin: 18px 0 !important;\n  color: rgba(255, 255, 255, 0.92) !important;\n  opacity: 0.15 !important;\n  filter: none;\n  contain: layout style;\n  transform-origin: left center !important;\n  transform: scale(0.76) !important;\n  cursor: pointer !important;\n  transition:\n    transform 460ms cubic-bezier(0.22, 1, 0.36, 1),\n    opacity 380ms cubic-bezier(0.22, 1, 0.36, 1) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric.md3e-no-transition .line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric.md3e-no-transition .lyric-line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric.md3e-no-transition .md3e-yrc-word {\n  transition: none !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .md3e-ttml-stage .line .md3e-ttml-trans {\n  font-size: 0.66em !important;\n  font-weight: 500 !important;\n  line-height: 1.45 !important;\n  margin: 5px 0 0 !important;\n  opacity: 0.78;\n}\n\n/* Romaji / Romanization line */\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .md3e-roma-line {\n  font-size: 0.56em !important;\n  font-weight: 500 !important;\n  line-height: 1.4 !important;\n  margin: 3px 0 0 !important;\n  opacity: 0.74 !important;\n  letter-spacing: 0.01em;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-romaji-on) .md3e-roma-line {\n  display: none !important;\n}\n\n/* Apple Music Duet (Right-aligned secondary vocalist) & Background Vocals (x-bg small text) */\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-duet-on:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric.md3e-ttml-stage .line.is-duet,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-duet-on:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric.md3e-ttml-stage .line.is-duet,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-duet-on:not(.rnp-lyric-page-open) .md3e-ttml-stage .line.is-duet {\n  align-items: flex-end !important;\n  text-align: right !important;\n  transform-origin: right center !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-duet-on:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric.md3e-ttml-stage .line.is-duet .md3e-yrc-line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-duet-on:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric.md3e-ttml-stage .line.is-duet .md3e-bg-vocal-line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-duet-on:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric.md3e-ttml-stage .line.is-duet .md3e-yrc-line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-duet-on:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric.md3e-ttml-stage .line.is-duet .md3e-bg-vocal-line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-duet-on:not(.rnp-lyric-page-open) .md3e-ttml-stage .line.is-duet .md3e-yrc-line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-duet-on:not(.rnp-lyric-page-open) .md3e-ttml-stage .line.is-duet .md3e-bg-vocal-line {\n  text-align: right !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .md3e-bg-vocal-line {\n  font-size: 0.62em !important;\n  font-weight: 600 !important;\n  line-height: 1.4 !important;\n  margin-top: 5px !important;\n  opacity: 0.86;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-bg-vocal-line .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-bg-vocal-line .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-bg-vocal-line .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-bg-vocal-line .md3e-yrc-word {\n  color: rgba(255, 255, 255, 0.52);\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-bg-vocal-line .md3e-yrc-word.is-sung,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-bg-vocal-line .md3e-yrc-word.is-sung,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-bg-vocal-line .md3e-yrc-word.is-sung,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-bg-vocal-line .md3e-yrc-word.is-sung {\n  color: #ffffff;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .md3e-bg-vocal-trans {\n  font-size: 0.78em !important;\n  font-weight: 500 !important;\n  line-height: 1.38 !important;\n  margin: 2px 0 0 !important;\n  opacity: 0.66;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-bg-vocals-on) .md3e-bg-vocal-line {\n  display: none !important;\n}\n\n/* Gate uniform soft blur strictly to open Vinyl stage + visible near 1..6 lines; keep non-active scale uniform at 0.76 */\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric .line.md3e-near-6,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric .line[data-md3e-near=\"6\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric .line.md3e-near-6,\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric .line[data-md3e-near=\"6\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric-line.md3e-near-6,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric-line[data-md3e-near=\"6\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric-line.md3e-near-6,\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric-line[data-md3e-near=\"6\"] {\n  opacity: 0.14 !important;\n  filter: blur(1.5px);\n  transform: scale(0.76) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric .line.md3e-near-5,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric .line[data-md3e-near=\"5\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric .line.md3e-near-5,\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric .line[data-md3e-near=\"5\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric-line.md3e-near-5,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric-line[data-md3e-near=\"5\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric-line.md3e-near-5,\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric-line[data-md3e-near=\"5\"] {\n  opacity: 0.16 !important;\n  filter: blur(1.5px);\n  transform: scale(0.76) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric .line.md3e-near-4,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric .line[data-md3e-near=\"4\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric .line.md3e-near-4,\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric .line[data-md3e-near=\"4\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric-line.md3e-near-4,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric-line[data-md3e-near=\"4\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric-line.md3e-near-4,\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric-line[data-md3e-near=\"4\"] {\n  opacity: 0.19 !important;\n  filter: blur(1.5px);\n  transform: scale(0.76) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric .line.md3e-near-3,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric .line[data-md3e-near=\"3\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric .line.md3e-near-3,\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric .line[data-md3e-near=\"3\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric-line.md3e-near-3,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric-line[data-md3e-near=\"3\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric-line.md3e-near-3,\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric-line[data-md3e-near=\"3\"] {\n  opacity: 0.24 !important;\n  filter: blur(1.5px);\n  transform: scale(0.76) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric .line.md3e-near-2,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric .line[data-md3e-near=\"2\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric .line.md3e-near-2,\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric .line[data-md3e-near=\"2\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric-line.md3e-near-2,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric-line[data-md3e-near=\"2\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric-line.md3e-near-2,\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric-line[data-md3e-near=\"2\"] {\n  opacity: 0.31 !important;\n  filter: blur(1.5px);\n  transform: scale(0.76) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric .line.md3e-near-1,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric .line[data-md3e-near=\"1\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric .line.md3e-near-1,\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric .line[data-md3e-near=\"1\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric-line.md3e-near-1,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric-line[data-md3e-near=\"1\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric-line.md3e-near-1,\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric-line[data-md3e-near=\"1\"] {\n  opacity: 0.40 !important;\n  filter: blur(1.5px);\n  transform: scale(0.76) !important;\n}\n\n/* Zero-RenderSurface glyph-atlas soft blur for Balanced + Perf-Boost (eliminates 12 offscreen blur surfaces) */\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass.md3e-vinyl-open:not(.md3e-glass-deep-frost):not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric:not(:hover):not(.md3e-lyric-scrolling) .line.md3e-near-1:not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not(.selected),\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass.md3e-vinyl-open:not(.md3e-glass-deep-frost):not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric:not(:hover):not(.md3e-lyric-scrolling) .line.md3e-near-2:not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not(.selected),\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass.md3e-vinyl-open:not(.md3e-glass-deep-frost):not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric:not(:hover):not(.md3e-lyric-scrolling) .line.md3e-near-3:not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not(.selected),\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass.md3e-vinyl-open:not(.md3e-glass-deep-frost):not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric:not(:hover):not(.md3e-lyric-scrolling) .line.md3e-near-4:not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not(.selected),\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass.md3e-vinyl-open:not(.md3e-glass-deep-frost):not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric:not(:hover):not(.md3e-lyric-scrolling) .line.md3e-near-5:not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not(.selected),\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass.md3e-vinyl-open:not(.md3e-glass-deep-frost):not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric:not(:hover):not(.md3e-lyric-scrolling) .line.md3e-near-6:not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not(.selected),\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass.md3e-vinyl-open:not(.md3e-glass-deep-frost):not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric:not(:hover):not(.md3e-lyric-scrolling) .line[data-md3e-near]:not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not(.selected),\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass.vinyl-mode:not(.md3e-glass-deep-frost):not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric:not(:hover):not(.md3e-lyric-scrolling) .line.md3e-near-1:not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not(.selected),\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass.vinyl-mode:not(.md3e-glass-deep-frost):not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric:not(:hover):not(.md3e-lyric-scrolling) .line.md3e-near-2:not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not(.selected),\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass.vinyl-mode:not(.md3e-glass-deep-frost):not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric:not(:hover):not(.md3e-lyric-scrolling) .line.md3e-near-3:not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not(.selected),\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass.vinyl-mode:not(.md3e-glass-deep-frost):not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric:not(:hover):not(.md3e-lyric-scrolling) .line.md3e-near-4:not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not(.selected),\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass.vinyl-mode:not(.md3e-glass-deep-frost):not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric:not(:hover):not(.md3e-lyric-scrolling) .line.md3e-near-5:not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not(.selected),\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass.vinyl-mode:not(.md3e-glass-deep-frost):not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric:not(:hover):not(.md3e-lyric-scrolling) .line.md3e-near-6:not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not(.selected),\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass.vinyl-mode:not(.md3e-glass-deep-frost):not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric:not(:hover):not(.md3e-lyric-scrolling) .line[data-md3e-near]:not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not(.selected) {\n  filter: none !important;\n  color: transparent !important;\n  text-shadow: 0 0 3.8px rgba(255, 255, 255, 0.94) !important;\n  will-change: auto;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.current,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.selected,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.md3e-active,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line[data-md3e-active=\"1\"],\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.current,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.selected,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.md3e-active,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line[data-md3e-active=\"1\"],\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.current,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.selected,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.md3e-active,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line[data-md3e-active=\"1\"],\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric-line.active,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric-line.current,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric-line.md3e-active,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric-line[data-md3e-active=\"1\"] {\n  opacity: 1 !important;\n  filter: none !important;\n  color: #ffffff !important;\n  text-shadow: none !important;\n  transform: scale(1) translate3d(0, -3px, 0) !important;\n  will-change: transform, opacity;\n}\n\n/* Keep active overlapping duet lines and ongoing x-bg backing vocals crisp (beating .md3e-near-1..6 and perf-boost blur) */\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line.md3e-duet-overlap,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line[data-md3e-overlap=\"1\"],\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line.md3e-duet-overlap,\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line[data-md3e-overlap=\"1\"],\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line.md3e-duet-overlap,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line[data-md3e-overlap=\"1\"],\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line.md3e-duet-overlap,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line[data-md3e-overlap=\"1\"],\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric.md3e-ttml-stage .line.md3e-duet-overlap,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric.md3e-ttml-stage .line[data-md3e-overlap=\"1\"],\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric.md3e-ttml-stage .line.md3e-duet-overlap,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric.md3e-ttml-stage .line[data-md3e-overlap=\"1\"],\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .md3e-ttml-stage .line.md3e-duet-overlap,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .md3e-ttml-stage .line[data-md3e-overlap=\"1\"] {\n  opacity: 1 !important;\n  filter: none !important;\n  color: rgba(255, 255, 255, 0.96) !important;\n  text-shadow: none !important;\n  transform: scale(1) translate3d(0, -3px, 0) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line.md3e-duet-overlap > p,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line[data-md3e-overlap=\"1\"] > p,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-bg-vocal-line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-bg-vocal-line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-bg-vocal-trans,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-bg-vocal-trans,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-bg-vocal-roma,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-bg-vocal-roma {\n  color: #ffffff !important;\n  filter: none !important;\n  text-shadow: none !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-bg-vocal-line .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-bg-vocal-line .md3e-yrc-word {\n  filter: none !important;\n}\n\n/* Clock authority: prevent premature NCM React .current toggle from causing 1-frame scale bounce */\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record.md3e-clock-driven .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric.md3e-clock-driven .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric.md3e-clock-driven .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric.md3e-clock-driven .lyric-line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric.md3e-clock-driven .lyric-line.active:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]) {\n  opacity: 0.34 !important;\n  transform: scale(0.76) !important;\n  will-change: auto !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) #mod_pc_lyric_record.md3e-clock-driven .line.current[data-md3e-near=\"1\"]:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) #mod_pc_lyric_record.md3e-clock-driven .line.current[data-md3e-near=\"1\"]:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]) {\n  opacity: 0.40 !important;\n  filter: blur(1.5px) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-vinyl-open:not(.rnp-lyric-page-open) #mod_pc_lyric_record.md3e-clock-driven .line.current[data-md3e-near=\"2\"]:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass.vinyl-mode:not(.rnp-lyric-page-open) #mod_pc_lyric_record.md3e-clock-driven .line.current[data-md3e-near=\"2\"]:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]) {\n  opacity: 0.31 !important;\n  filter: blur(1.5px) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record.md3e-clock-driven .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not([class*=\"md3e-near-\"]):not([data-md3e-near]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric.md3e-clock-driven .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not([class*=\"md3e-near-\"]):not([data-md3e-near]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric.md3e-clock-driven .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not([class*=\"md3e-near-\"]):not([data-md3e-near]) {\n  opacity: 0.15 !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) #mod_pc_lyric_record.md3e-clock-driven:not(:hover):not(.md3e-lyric-scrolling) .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"])[data-md3e-near],\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric.md3e-clock-driven:not(:hover):not(.md3e-lyric-scrolling) .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"])[data-md3e-near],\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric.md3e-clock-driven:not(:hover):not(.md3e-lyric-scrolling) .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"])[data-md3e-near] {\n  filter: none !important;\n  color: transparent !important;\n  text-shadow: 0 0 3.8px rgba(255, 255, 255, 0.94) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric:hover .line:not(.current):not(.selected):not(.md3e-active):not([data-md3e-active=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric:hover .line:not(.current):not(.selected):not(.md3e-active):not([data-md3e-active=\"1\"]) {\n  filter: none !important;\n  color: rgba(255, 255, 255, 0.92) !important;\n  text-shadow: none !important;\n  opacity: 0.60 !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line:not(.current):not(.selected):not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):hover,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line:not(.current):not(.selected):not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):hover,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric-line:not(.active):not(.current):not(.selected):not(.md3e-active):not([data-md3e-active=\"1\"]):hover {\n  filter: none !important;\n  color: rgba(255, 255, 255, 0.92) !important;\n  text-shadow: none !important;\n  opacity: 0.90 !important;\n  transform: scale(0.82) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric.md3e-lyric-scrolling .line:not(.current):not(.selected):not(.md3e-active):not([data-md3e-active=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric.md3e-lyric-scrolling .lyric-line:not(.active):not(.current):not(.md3e-active):not([data-md3e-active=\"1\"]) {\n  filter: none !important;\n  color: rgba(255, 255, 255, 0.88) !important;\n  text-shadow: none !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-motion-reduced:not(.rnp-lyric-page-open) .lyric .line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-motion-reduced:not(.rnp-lyric-page-open) .lyric-line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-blur-off:not(.rnp-lyric-page-open) .lyric .line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-blur-off:not(.rnp-lyric-page-open) .lyric-line {\n  filter: none !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-motion-reduced:not(.rnp-lyric-page-open) .lyric .line.current .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-motion-reduced:not(.rnp-lyric-page-open) .lyric .line.selected .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-motion-reduced:not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-motion-reduced:not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-motion-reduced:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-motion-reduced:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-yrc-word {\n  color: #ffffff !important;\n  transform: none !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.current:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.selected:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.md3e-active:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line[data-md3e-active=\"1\"]:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.current:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.selected:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.md3e-active:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line[data-md3e-active=\"1\"]:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.current:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.selected:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.md3e-active:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line[data-md3e-active=\"1\"]:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric-line.active:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric-line.current:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric-line.md3e-active:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric-line[data-md3e-active=\"1\"]:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]) {\n  color: #ffffff !important;\n  text-shadow:\n    0 2px 6px rgba(0, 0, 0, 0.32),\n    0 0 18px rgba(255, 255, 255, 0.42),\n    0 0 32px rgba(var(--md3e-primary-rgb), 0.32) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.current > p,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.selected > p,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.md3e-active > p,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line[data-md3e-active=\"1\"] > p,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.current > p,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.selected > p,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.md3e-active > p,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line[data-md3e-active=\"1\"] > p,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.current > p,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.md3e-active > p,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line[data-md3e-active=\"1\"] > p {\n  color: #ffffff !important;\n}\n\n/* Translation & romaji of the active line stay readable without competing with the main lyric */\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.current > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.selected > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.md3e-active > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line[data-md3e-active=\"1\"] > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.current > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.selected > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.md3e-active > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line[data-md3e-active=\"1\"] > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.current > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.md3e-active > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line[data-md3e-active=\"1\"] > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line.md3e-active .md3e-ttml-trans,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line[data-md3e-active=\"1\"] .md3e-ttml-trans,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line.md3e-duet-overlap .md3e-ttml-trans,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line[data-md3e-overlap=\"1\"] .md3e-ttml-trans {\n  color: rgba(255, 255, 255, 0.86) !important;\n  opacity: 0.70 !important;\n  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.28) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.current .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.selected .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.md3e-active .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line[data-md3e-active=\"1\"] .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.current .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.selected .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.md3e-active .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line[data-md3e-active=\"1\"] .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.current .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.selected .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.md3e-active .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line[data-md3e-active=\"1\"] .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line.md3e-active .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line[data-md3e-active=\"1\"] .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line.md3e-duet-overlap .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line[data-md3e-overlap=\"1\"] .md3e-roma-line {\n  opacity: 0.60 !important;\n  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.28) !important;\n}\n\n/* Prevent premature NCM .current from flashing black shadow, active color, or opacity on upcoming line's p / romaji / non-YRC text */\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record.md3e-clock-driven .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric.md3e-clock-driven .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric.md3e-clock-driven .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]) {\n  color: rgba(255, 255, 255, 0.92) !important;\n  text-shadow: none !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record.md3e-clock-driven .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]) > p,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric.md3e-clock-driven .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]) > p,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric.md3e-clock-driven .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]) > p,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record.md3e-clock-driven .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]) .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric.md3e-clock-driven .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]) .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric.md3e-clock-driven .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]) .md3e-roma-line {\n  color: inherit !important;\n  text-shadow: inherit !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) #mod_pc_lyric_record.md3e-clock-driven .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]) > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric.md3e-clock-driven .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]) > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric.md3e-clock-driven .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]) > p:not(:first-of-type) {\n  opacity: 0.78 !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) #mod_pc_lyric_record.md3e-clock-driven:not(:hover):not(.md3e-lyric-scrolling) .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"])[data-md3e-near]:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric.md3e-clock-driven:not(:hover):not(.md3e-lyric-scrolling) .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"])[data-md3e-near]:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric.md3e-clock-driven:not(:hover):not(.md3e-lyric-scrolling) .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"])[data-md3e-near]:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]) {\n  color: transparent !important;\n  text-shadow: 0 0 3.8px rgba(255, 255, 255, 0.94) !important;\n}\n\n/* Background-vocal small text & word sweep retain a subtle legibility shadow */\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line.md3e-active .md3e-bg-vocal-trans,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line[data-md3e-active=\"1\"] .md3e-bg-vocal-trans,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line.md3e-duet-overlap .md3e-bg-vocal-trans,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line[data-md3e-overlap=\"1\"] .md3e-bg-vocal-trans,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line.md3e-active .md3e-bg-vocal-roma,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line[data-md3e-active=\"1\"] .md3e-bg-vocal-roma,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line.md3e-duet-overlap .md3e-bg-vocal-roma,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line[data-md3e-overlap=\"1\"] .md3e-bg-vocal-roma {\n  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.28) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line.md3e-active .md3e-bg-vocal-line .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line[data-md3e-active=\"1\"] .md3e-bg-vocal-line .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line.md3e-duet-overlap .md3e-bg-vocal-line .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line[data-md3e-overlap=\"1\"] .md3e-bg-vocal-line .md3e-yrc-word {\n  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.24) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line.md3e-active .md3e-bg-vocal-line .md3e-yrc-word.is-sung,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line[data-md3e-active=\"1\"] .md3e-bg-vocal-line .md3e-yrc-word.is-sung,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line.md3e-duet-overlap .md3e-bg-vocal-line .md3e-yrc-word.is-sung,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line[data-md3e-overlap=\"1\"] .md3e-bg-vocal-line .md3e-yrc-word.is-sung,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line.md3e-active .md3e-bg-vocal-line .md3e-yrc-word.is-singing::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line[data-md3e-active=\"1\"] .md3e-bg-vocal-line .md3e-yrc-word.is-singing::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line.md3e-duet-overlap .md3e-bg-vocal-line .md3e-yrc-word.is-singing::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line[data-md3e-overlap=\"1\"] .md3e-bg-vocal-line .md3e-yrc-word.is-singing::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line.md3e-active .md3e-bg-vocal-line .md3e-yrc-word.is-sung::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line[data-md3e-active=\"1\"] .md3e-bg-vocal-line .md3e-yrc-word.is-sung::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line.md3e-duet-overlap .md3e-bg-vocal-line .md3e-yrc-word.is-sung::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line[data-md3e-overlap=\"1\"] .md3e-bg-vocal-line .md3e-yrc-word.is-sung::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line.md3e-active .md3e-bg-vocal-line .md3e-yrc-fill,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line[data-md3e-active=\"1\"] .md3e-bg-vocal-line .md3e-yrc-fill,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line.md3e-duet-overlap .md3e-bg-vocal-line .md3e-yrc-fill,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open):not(.md3e-lyric-shadow-off) .lyric .line[data-md3e-overlap=\"1\"] .md3e-bg-vocal-line .md3e-yrc-fill {\n  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.30), 0 0 8px rgba(255, 255, 255, 0.30) !important;\n}\n\n/* Word-by-Word (YRC) Two-Layer Masked Glow & Monotonic Zero-Bounce Float-Up */\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-has-yrc,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-has-yrc=\"1\"] {\n  display: flex !important;\n  flex-direction: column !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-has-yrc:not(.md3e-ttml-line) > p:first-of-type,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-has-yrc=\"1\"]:not(.md3e-ttml-line) > p:first-of-type {\n  display: none !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .md3e-yrc-line {\n  order: -1;\n  display: block;\n  line-height: 1.46;\n  overflow: visible;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .md3e-yrc-word {\n  position: relative;\n  display: inline-block;\n  white-space: pre-wrap;\n  color: inherit;\n  transition: transform 500ms cubic-bezier(0.16, 1, 0.3, 1);\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.current .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.selected .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-yrc-word {\n  color: rgba(255, 255, 255, 0.50);\n  transform: none;\n  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.24);\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric.md3e-clock-driven .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]) .md3e-yrc-word {\n  color: inherit;\n  text-shadow: inherit !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.current .md3e-yrc-word.is-sung,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.selected .md3e-yrc-word.is-sung,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-yrc-word.is-sung,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-yrc-word.is-sung,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-yrc-word.is-sung,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-yrc-word.is-sung {\n  color: #ffffff;\n  text-shadow:\n    0 2px 6px rgba(0, 0, 0, 0.34),\n    0 0 12px rgba(255, 255, 255, 0.42),\n    0 0 20px rgba(var(--md3e-primary-rgb), 0.28);\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.current .md3e-yrc-word.is-singing::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.current .md3e-yrc-word.is-sung::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.selected .md3e-yrc-word.is-singing::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.selected .md3e-yrc-word.is-sung::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-yrc-word.is-singing::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-yrc-word.is-sung::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-yrc-word.is-singing::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-yrc-word.is-sung::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-yrc-word.is-singing::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-yrc-word.is-sung::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-yrc-word.is-singing::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-yrc-word.is-sung::after {\n  content: attr(data-text);\n  position: absolute;\n  left: 0;\n  top: 0;\n  padding: 6px 4px;\n  margin: -6px -4px;\n  white-space: pre-wrap;\n  pointer-events: none;\n  color: #ffffff;\n  text-shadow:\n    0 2px 6px rgba(0, 0, 0, 0.34),\n    0 0 12px rgba(255, 255, 255, 0.42),\n    0 0 20px rgba(var(--md3e-primary-rgb), 0.28);\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.current .md3e-yrc-word.is-singing,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.selected .md3e-yrc-word.is-singing,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-yrc-word.is-singing,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-yrc-word.is-singing,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-yrc-word.is-singing,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-yrc-word.is-singing {\n  will-change: transform;\n  transform: translate3d(0, -3.6px, 0);\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.current .md3e-yrc-word.is-sung,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.selected .md3e-yrc-word.is-sung,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-yrc-word.is-sung,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-yrc-word.is-sung,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-yrc-word.is-sung,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-yrc-word.is-sung {\n  transform: translateY(-3.6px);\n  transition: transform 500ms cubic-bezier(0.16, 1, 0.3, 1);\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.current .md3e-yrc-word.is-singing.is-long-hold,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.selected .md3e-yrc-word.is-singing.is-long-hold,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-yrc-word.is-singing.is-long-hold,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-yrc-word.is-singing.is-long-hold,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-yrc-word.is-singing.is-long-hold,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-yrc-word.is-singing.is-long-hold {\n  transform: translate3d(0, -3.6px, 0);\n  transition: transform 500ms cubic-bezier(0.16, 1, 0.3, 1);\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.current .md3e-yrc-word.is-singing::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.selected .md3e-yrc-word.is-singing::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-yrc-word.is-singing::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-yrc-word.is-singing::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-yrc-word.is-singing::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-yrc-word.is-singing::after {\n  contain: style;\n  -webkit-mask-image: linear-gradient(\n    90deg,\n    #000000 0%,\n    #000000 42%,\n    transparent 58%,\n    transparent 100%\n  );\n  mask-image: linear-gradient(\n    90deg,\n    #000000 0%,\n    #000000 42%,\n    transparent 58%,\n    transparent 100%\n  );\n  -webkit-mask-size: 240% 100%;\n  mask-size: 240% 100%;\n  -webkit-mask-repeat: no-repeat;\n  mask-repeat: no-repeat;\n  -webkit-mask-position: var(--md3e-mp, 86%) 0;\n  mask-position: var(--md3e-mp, 86%) 0;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.current .md3e-yrc-word.is-sung::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.selected .md3e-yrc-word.is-sung::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-yrc-word.is-sung::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-yrc-word.is-sung::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-yrc-word.is-sung::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-yrc-word.is-sung::after {\n  -webkit-mask-image: none;\n  mask-image: none;\n  -webkit-mask-size: auto;\n  mask-size: auto;\n  -webkit-mask-position: 0 0;\n  mask-position: 0 0;\n}\n\n/* Zero-Paint Compositor-Thread WAAPI Counter-Translating Word Sweep */\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .md3e-yrc-clip {\n  position: absolute;\n  left: -14px;\n  right: -20px;\n  top: -16px;\n  bottom: -16px;\n  overflow: hidden;\n  pointer-events: none;\n  visibility: hidden;\n  -webkit-mask-image: linear-gradient(90deg, #000000 0%, #000000 calc(100% - 16px), transparent 100%);\n  mask-image: linear-gradient(90deg, #000000 0%, #000000 calc(100% - 16px), transparent 100%);\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .md3e-yrc-fill {\n  display: block;\n  width: 100%;\n  height: 100%;\n  padding: 16px 20px 16px 14px;\n  box-sizing: border-box;\n  white-space: pre-wrap;\n  color: #ffffff;\n  text-shadow:\n    0 2px 6px rgba(0, 0, 0, 0.34),\n    0 0 12px rgba(255, 255, 255, 0.42),\n    0 0 20px rgba(var(--md3e-primary-rgb), 0.28);\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.current .md3e-yrc-word.is-singing.md3e-waapi-sweep > .md3e-yrc-clip,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.selected .md3e-yrc-word.is-singing.md3e-waapi-sweep > .md3e-yrc-clip,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-yrc-word.is-singing.md3e-waapi-sweep > .md3e-yrc-clip,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-yrc-word.is-singing.md3e-waapi-sweep > .md3e-yrc-clip,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-yrc-word.is-singing.md3e-waapi-sweep > .md3e-yrc-clip,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-yrc-word.is-singing.md3e-waapi-sweep > .md3e-yrc-clip {\n  visibility: visible;\n  will-change: transform;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.current .md3e-yrc-word.is-singing.md3e-waapi-sweep > .md3e-yrc-clip > .md3e-yrc-fill,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.selected .md3e-yrc-word.is-singing.md3e-waapi-sweep > .md3e-yrc-clip > .md3e-yrc-fill,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-yrc-word.is-singing.md3e-waapi-sweep > .md3e-yrc-clip > .md3e-yrc-fill,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-yrc-word.is-singing.md3e-waapi-sweep > .md3e-yrc-clip > .md3e-yrc-fill,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-yrc-word.is-singing.md3e-waapi-sweep > .md3e-yrc-clip > .md3e-yrc-fill,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-yrc-word.is-singing.md3e-waapi-sweep > .md3e-yrc-clip > .md3e-yrc-fill {\n  will-change: transform;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric.md3e-clock-driven .line.current:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]) .md3e-yrc-word > .md3e-yrc-clip {\n  visibility: hidden;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.current .md3e-yrc-word.is-singing.md3e-waapi-sweep::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.selected .md3e-yrc-word.is-singing.md3e-waapi-sweep::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-yrc-word.is-singing.md3e-waapi-sweep::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-yrc-word.is-singing.md3e-waapi-sweep::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-yrc-word.is-singing.md3e-waapi-sweep::after,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-yrc-word.is-singing.md3e-waapi-sweep::after {\n  content: none !important;\n  display: none !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.md3e-is-playing):not(.rnp-lyric-page-open) .lyric .line .md3e-yrc-word.is-singing,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.md3e-is-playing):not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] {\n  will-change: auto !important;\n}\n\n/* Balanced + Perf-Boost: Seamless continuous-glow YRC sweep, zero .is-sung::after duplicates & collapsed compositor surfaces */\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.current,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.selected,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.md3e-active,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) #mod_pc_lyric_record .line[data-md3e-active=\"1\"],\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.current,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.selected,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.md3e-active,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line[data-md3e-active=\"1\"],\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.current,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.selected,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.md3e-active,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line[data-md3e-active=\"1\"],\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric-line.active,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric-line.current,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric-line.md3e-active,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric-line[data-md3e-active=\"1\"] {\n  will-change: auto !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line .md3e-yrc-word {\n  transition: transform 460ms cubic-bezier(0.16, 1, 0.3, 1);\n}\n\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line.current .md3e-yrc-word.is-sung::after,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line.selected .md3e-yrc-word.is-sung::after,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-yrc-word.is-sung::after,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-yrc-word.is-sung::after,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-yrc-word.is-sung::after,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-yrc-word.is-sung::after {\n  content: none !important;\n  display: none !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line.current .md3e-yrc-word.is-singing,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line.selected .md3e-yrc-word.is-singing,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-yrc-word.is-singing,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-yrc-word.is-singing,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-yrc-word.is-singing,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-yrc-word.is-singing {\n  will-change: auto;\n  transform: translateY(-3.6px);\n}\n\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line.current .md3e-yrc-word.is-singing.is-long-hold,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line.selected .md3e-yrc-word.is-singing.is-long-hold,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-yrc-word.is-singing.is-long-hold,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-yrc-word.is-singing.is-long-hold,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-yrc-word.is-singing.is-long-hold,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-yrc-word.is-singing.is-long-hold {\n  transform: translateY(-3.6px);\n  transition: transform 460ms cubic-bezier(0.16, 1, 0.3, 1);\n}\n\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line.current .md3e-yrc-word.is-singing::after,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line.selected .md3e-yrc-word.is-singing::after,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-yrc-word.is-singing::after,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-yrc-word.is-singing::after,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-yrc-word.is-singing::after,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-yrc-word.is-singing::after {\n  padding: 5px 4px;\n  margin: -5px -4px;\n  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.34), 0 0 12px rgba(255, 255, 255, 0.42);\n}\n\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .md3e-yrc-fill {\n  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.34), 0 0 12px rgba(255, 255, 255, 0.42);\n}\n\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line.current .md3e-yrc-word.is-sung,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line.selected .md3e-yrc-word.is-sung,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-yrc-word.is-sung,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-yrc-word.is-sung,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-yrc-word.is-sung,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-yrc-word.is-sung {\n  color: #ffffff;\n  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.34), 0 0 12px rgba(255, 255, 255, 0.42);\n}\n\n/* Disable active lyric shadow & glow (main + small text) when user switches Lyric Shadow off */\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.current:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.selected:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.md3e-active:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line[data-md3e-active=\"1\"]:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.current:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.selected:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.md3e-active:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line[data-md3e-active=\"1\"]:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.current:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.selected:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.md3e-active:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line[data-md3e-active=\"1\"]:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric-line.active:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric-line.current:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric-line.md3e-active:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric-line[data-md3e-active=\"1\"]:not(.md3e-has-yrc):not([data-md3e-has-yrc=\"1\"]),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.current > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.selected > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.md3e-active > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line[data-md3e-active=\"1\"] > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.current > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.selected > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.md3e-active > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line[data-md3e-active=\"1\"] > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.current > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.md3e-active > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line[data-md3e-active=\"1\"] > p:not(:first-of-type),\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line.md3e-active .md3e-ttml-trans,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line[data-md3e-active=\"1\"] .md3e-ttml-trans,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line.md3e-duet-overlap .md3e-ttml-trans,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line[data-md3e-overlap=\"1\"] .md3e-ttml-trans,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.current .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.selected .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line.md3e-active .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) #mod_pc_lyric_record .line[data-md3e-active=\"1\"] .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.current .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.selected .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line.md3e-active .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDisplayInnerContainer_\"] .lyric .line[data-md3e-active=\"1\"] .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.current .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.selected .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line.md3e-active .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) [class*=\"LyricDefaultPageContainer_\"] .lyric .line[data-md3e-active=\"1\"] .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line.md3e-active .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line[data-md3e-active=\"1\"] .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line.md3e-duet-overlap .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric.md3e-ttml-stage .line[data-md3e-overlap=\"1\"] .md3e-roma-line,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-bg-vocal-trans,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-bg-vocal-trans,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-bg-vocal-trans,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-bg-vocal-trans,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-bg-vocal-roma,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-bg-vocal-roma,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-bg-vocal-roma,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-bg-vocal-roma,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric .line.current .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric .line.selected .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-yrc-word,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric .line.current .md3e-yrc-word::after,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric .line.selected .md3e-yrc-word::after,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric .line.md3e-active .md3e-yrc-word::after,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric .line[data-md3e-active=\"1\"] .md3e-yrc-word::after,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric .line.md3e-duet-overlap .md3e-yrc-word::after,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .lyric .line[data-md3e-overlap=\"1\"] .md3e-yrc-word::after,\nbody.md3e-glass-theme.md3e-vinyl-glass.md3e-lyric-shadow-off:not(.rnp-lyric-page-open) .md3e-yrc-fill {\n  text-shadow: none !important;\n}\n\n/* Beautified Comment View, Track Pill & Similar/Wiki Sub-Tab Glass Cards inside Player Stage */\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*=\"TrackInfoContainer_\"] {\n  background: rgba(255, 255, 255, 0.10) !important;\n  -webkit-backdrop-filter: blur(14px) saturate(var(--md3e-glass-saturate)) !important;\n  backdrop-filter: blur(14px) saturate(var(--md3e-glass-saturate)) !important;\n  border: none !important;\n  border-radius: var(--md3e-radius-pill) !important;\n  box-shadow: 0 8px 24px -10px rgba(0, 0, 0, 0.34) !important;\n  transition: background-color 180ms ease, transform 220ms var(--md3e-ease-spring-fast) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*=\"TrackInfoContainer_\"]:hover {\n  background: rgba(255, 255, 255, 0.16) !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.md3e-glass-ultra-fast):not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*=\"TrackInfoContainer_\"] {\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  background: rgba(255, 255, 255, 0.13) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*=\"CommentAreaContainer_\"] {\n  padding: 0 72px 156px 72px !important;\n  gap: 6px !important;\n  box-sizing: border-box !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*=\"CommentAreaContainer_\"] .comment-count {\n  display: block !important;\n  color: rgba(255, 255, 255, 0.94) !important;\n  font-weight: 700 !important;\n  letter-spacing: 0.01em;\n  margin-top: 24px !important;\n  margin-bottom: 16px !important;\n  padding-top: 4px !important;\n  padding-bottom: 4px !important;\n  line-height: 1.4 !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*=\"CommentAreaContainer_\"] .comment-count:first-child {\n  margin-top: 6px !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .CommentCardWrapper_ck1ls5x,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .CommentCardWrapper_demo {\n  background: transparent !important;\n  background-color: transparent !important;\n  border: none !important;\n  border-bottom: 1px solid rgba(255, 255, 255, 0.09) !important;\n  border-radius: 0 !important;\n  padding: 20px 4px !important;\n  margin: 0 !important;\n  content-visibility: auto;\n  contain-intrinsic-size: 0 112px;\n  box-shadow: none !important;\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  transition: none !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .CommentCardWrapper_ck1ls5x:hover,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .CommentCardWrapper_demo:hover {\n  background: transparent !important;\n  background-color: transparent !important;\n  border: none !important;\n  border-bottom: 1px solid rgba(255, 255, 255, 0.09) !important;\n  box-shadow: none !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .CommentCardWrapper_ck1ls5x > :first-child img,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .CommentCardWrapper_demo > :first-child img {\n  border: none !important;\n  border-radius: 50% !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .CommentCardWrapper_ck1ls5x .typography .nickname,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .CommentCardWrapper_demo .typography .nickname {\n  color: rgba(255, 255, 255, 0.92) !important;\n  font-weight: 600 !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .CommentCardWrapper_ck1ls5x .typography .nickname:hover,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .CommentCardWrapper_demo .typography .nickname:hover {\n  color: rgb(var(--md3e-primary-rgb)) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .CommentCardWrapper_ck1ls5x .typography .comment-content,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .CommentCardWrapper_demo .typography .comment-content {\n  color: rgba(255, 255, 255, 0.94) !important;\n  line-height: 1.65 !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .CommentCardWrapper_ck1ls5x .typography .replay,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .CommentCardWrapper_demo .typography .replay {\n  background: rgba(255, 255, 255, 0.05) !important;\n  border-left: 2px solid rgba(var(--md3e-primary-rgb), 0.72) !important;\n  border-radius: 0 8px 8px 0 !important;\n  padding: 8px 12px !important;\n  margin: 10px 0 8px !important;\n  color: rgba(255, 255, 255, 0.76) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .CommentCardWrapper_ck1ls5x .typography .footer .text.time,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .CommentCardWrapper_demo .typography .footer .text.time {\n  color: rgba(255, 255, 255, 0.56) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .CommentCardWrapper_ck1ls5x .typography .footer .comment-operation .icon:hover,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .CommentCardWrapper_demo .typography .footer .comment-operation .icon:hover {\n  color: rgb(var(--md3e-primary-rgb)) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*=\"CommentAreaContainer_\"] .publish {\n  bottom: 108px !important;\n  z-index: 5 !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*=\"CommentAreaContainer_\"] .publish button,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [data-testid=\"tid_vinyl_publish_comment_btn\"] {\n  background: rgba(255, 255, 255, 0.14) !important;\n  -webkit-backdrop-filter: blur(20px) saturate(var(--md3e-glass-saturate)) !important;\n  backdrop-filter: blur(20px) saturate(var(--md3e-glass-saturate)) !important;\n  color: rgba(255, 255, 255, 0.94) !important;\n  border: none !important;\n  border-radius: var(--md3e-radius-pill) !important;\n  box-shadow: 0 8px 24px -8px rgba(0, 0, 0, 0.36) !important;\n  transition: background-color 180ms ease, transform 220ms var(--md3e-ease-spring) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*=\"CommentAreaContainer_\"] .publish button:hover,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [data-testid=\"tid_vinyl_publish_comment_btn\"]:hover {\n  background: rgba(255, 255, 255, 0.22) !important;\n  transform: scale(1.03) !important;\n  filter: none !important;\n}\n\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*=\"CommentAreaContainer_\"] .publish button,\nbody.md3e-glass-theme.md3e-perf-boost.md3e-vinyl-glass:not(.md3e-glass-deep-frost):not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [data-testid=\"tid_vinyl_publish_comment_btn\"] {\n  background: linear-gradient(155deg, rgba(255, 255, 255, 0.22) 0%, rgba(255, 255, 255, 0.14) 100%) !important;\n  border: 1px solid rgba(255, 255, 255, 0.20) !important;\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*=\"ScrollableTabContainer_\"] {\n  padding-top: 6px !important;\n  padding-right: 26px !important;\n  box-sizing: border-box !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*=\"SimilarSongsCardContainer_\"],\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .IncludeSongCardContainer_i1ky83x,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*=\"BaiKeCardContainer_\"],\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .CollectCardContainer_c163p56w,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .RcmdCardContainer_r19tcxbq,\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc .SongCardContainer_sjzhikc {\n  flex-shrink: 0 !important;\n  overflow: visible !important;\n  background: rgba(255, 255, 255, 0.07) !important;\n  border: none !important;\n  border-radius: 18px !important;\n  box-shadow: 0 8px 24px -12px rgba(0, 0, 0, 0.30) !important;\n}\n\nbody.md3e-glass-theme.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*=\"SimilarSongsCardContainer_\"] {\n  margin-bottom: 28px !important;\n}\n\n/* Offload offscreen lyric blur surfaces & nested YRC clip masks over full-viewport 60FPS native special themes */\nbody.md3e-glass-theme.md3e-player-native-bg-yield.md3e-vinyl-glass.md3e-vinyl-open:not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric:not(:hover):not(.md3e-lyric-scrolling) .line[data-md3e-near]:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not(.selected),\nbody.md3e-glass-theme.md3e-player-native-bg-yield.md3e-vinyl-glass.md3e-vinyl-open:not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric:not(:hover):not(.md3e-lyric-scrolling) .line[class*=\"md3e-near-\"]:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not(.selected),\nbody.md3e-glass-theme.md3e-player-native-bg-yield.md3e-vinyl-glass.vinyl-mode:not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric:not(:hover):not(.md3e-lyric-scrolling) .line[data-md3e-near]:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not(.selected),\nbody.md3e-glass-theme.md3e-player-native-bg-yield.md3e-vinyl-glass.vinyl-mode:not(.md3e-lyric-blur-off):not(.md3e-motion-reduced):not(.rnp-lyric-page-open) .lyric:not(:hover):not(.md3e-lyric-scrolling) .line[class*=\"md3e-near-\"]:not(.md3e-active):not([data-md3e-active=\"1\"]):not(.md3e-duet-overlap):not([data-md3e-overlap=\"1\"]):not(.selected) {\n  filter: none !important;\n  color: transparent !important;\n  text-shadow: 0 0 3.8px rgba(255, 255, 255, 0.94) !important;\n  will-change: auto !important;\n}\n\nbody.md3e-glass-theme.md3e-player-native-bg-yield.md3e-vinyl-glass:not(.rnp-lyric-page-open) .md3e-yrc-clip {\n  -webkit-mask-image: none !important;\n  mask-image: none !important;\n}\n\n/* Native special-bg themes: disable live backdrop-filter on remaining floating player widgets regardless of quality setting */\nbody.md3e-glass-theme.md3e-player-native-bg-yield.md3e-vinyl-glass:not(.rnp-lyric-page-open) .md3e-lyric-back-btn.is-visible {\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  background: linear-gradient(\n    155deg,\n    rgba(24, 28, 42, 0.78) 0%,\n    rgba(14, 16, 26, 0.70) 100%\n  ) !important;\n  box-shadow:\n    inset 0 1px 0 rgba(255, 255, 255, 0.22),\n    0 8px 22px -8px rgba(0, 0, 0, 0.44) !important;\n}\n\nbody.md3e-glass-theme.md3e-player-native-bg-yield.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*=\"TrackInfoContainer_\"],\nbody.md3e-glass-theme.md3e-player-native-bg-yield.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"VinylPageContainer_\"] [class*=\"TrackInfoContainer_\"] {\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  background: rgba(16, 18, 28, 0.56) !important;\n}\n\nbody.md3e-glass-theme.md3e-player-native-bg-yield.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [class*=\"CommentAreaContainer_\"] .publish button,\nbody.md3e-glass-theme.md3e-player-native-bg-yield.md3e-vinyl-glass:not(.rnp-lyric-page-open) .VinylPageContainer_v1ep2mqc [data-testid=\"tid_vinyl_publish_comment_btn\"],\nbody.md3e-glass-theme.md3e-player-native-bg-yield.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"VinylPageContainer_\"] [class*=\"CommentAreaContainer_\"] .publish button,\nbody.md3e-glass-theme.md3e-player-native-bg-yield.md3e-vinyl-glass:not(.rnp-lyric-page-open) [class*=\"VinylPageContainer_\"] [data-testid=\"tid_vinyl_publish_comment_btn\"] {\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  background: linear-gradient(155deg, rgba(255, 255, 255, 0.22) 0%, rgba(255, 255, 255, 0.14) 100%) !important;\n  border: 1px solid rgba(255, 255, 255, 0.20) !important;\n}\n\n\n/* --- 06-animations.css --- */\n/* ==========================================================================\n   06 — MD3E Expressive Keyframes, Ripple, Cursor Glare & Motion Tiers\n   ========================================================================== */\n\n@keyframes md3e-aurora-drift-1 {\n  0% { transform: translate3d(-2%, -2%, 0) scale(1); }\n  100% { transform: translate3d(3%, 2%, 0) scale(1.06); }\n}\n\n@keyframes md3e-kenburns {\n  0% { transform: scale(var(--md3e-bg-overscale)); }\n  100% { transform: translate3d(-1%, -0.8%, 0) scale(calc(var(--md3e-bg-overscale) + 0.05)); }\n}\n\n@keyframes md3e-flow-sweep {\n  0% { transform: translate3d(-120%, 0, 0); }\n  100% { transform: translate3d(260%, 0, 0); }\n}\n\n@keyframes md3e-card-enter {\n  0% {\n    opacity: 0;\n    transform: translate3d(0, 14px, 0) scale(0.96);\n  }\n  100% {\n    opacity: 1;\n    transform: translate3d(0, 0, 0) scale(1);\n  }\n}\n\n@keyframes md3e-fade-in {\n  0% { opacity: 0; }\n  100% { opacity: 1; }\n}\n\n@keyframes md3e-pop-in {\n  0% {\n    margin-top: 8px;\n  }\n  100% {\n    margin-top: 0;\n  }\n}\n\n@keyframes md3e-pop-out {\n  0% {\n    opacity: 1;\n    margin-top: 0;\n  }\n  100% {\n    opacity: 0;\n    margin-top: 4px;\n  }\n}\n\n@keyframes md3e-modal-in {\n  0% {\n    margin-top: 16px;\n  }\n  100% {\n    margin-top: 0;\n  }\n}\n\n@keyframes md3e-modal-out {\n  0% {\n    opacity: 1;\n    margin-top: 0;\n  }\n  100% {\n    opacity: 0;\n    margin-top: 8px;\n  }\n}\n\n@keyframes md3e-sheet-in-right {\n  0% {\n    transform: translate3d(100%, 0, 0);\n  }\n  100% {\n    transform: translate3d(0, 0, 0);\n  }\n}\n\n@keyframes md3e-sheet-out-right {\n  0% {\n    transform: translate3d(0, 0, 0);\n  }\n  100% {\n    transform: translate3d(100%, 0, 0);\n  }\n}\n\n@keyframes md3e-playbar-rise {\n  0% {\n    bottom: -96px;\n  }\n  100% {\n    bottom: 14px;\n  }\n}\n\n@keyframes md3e-playbar-rise-docked {\n  0% {\n    bottom: -84px;\n  }\n  100% {\n    bottom: 0;\n  }\n}\n\n@keyframes md3e-tip-in {\n  0% {\n    opacity: 0;\n    transform: scale(0.94);\n  }\n  100% {\n    opacity: 1;\n    transform: scale(1);\n  }\n}\n\n/* --------------------------------------------------------------------------\n   Unified Expressive Overlay Entrance & Exit Motion (Zero transform/opacity Backdrop Root)\n   -------------------------------------------------------------------------- */\nbody.md3e-glass-theme .cmd-popover-animation-show {\n  animation: md3e-pop-in 220ms var(--md3e-ease-spring-fast) !important;\n}\n\nbody.md3e-glass-theme .cmd-popover-animation-show .cmd-popover-content > * {\n  animation: md3e-fade-in 150ms var(--md3e-ease-effects) both;\n}\n\nbody.md3e-glass-theme .cmd-popover-animation-hide {\n  animation: md3e-pop-out 160ms var(--md3e-ease-effects) both !important;\n}\n\nbody.md3e-glass-theme .cmd-dropdown .cmd-dropdown-wrapper-show,\nbody.md3e-glass-theme div[class*=\"StyledMenu_\"],\nbody.md3e-glass-theme .MenuContainer_mofvt3d,\nbody.md3e-glass-theme [class*=\"SelectPopoverWrapper_\"] .cmd-select-option-list {\n  animation: md3e-pop-in 220ms var(--md3e-ease-spring-fast);\n}\n\nbody.md3e-glass-theme .cmd-modal-content-animate-show {\n  animation: md3e-modal-in 240ms var(--md3e-ease-spring) !important;\n}\n\nbody.md3e-glass-theme .cmd-modal-content-animate-show > * {\n  animation: md3e-fade-in 170ms var(--md3e-ease-effects) both;\n}\n\nbody.md3e-glass-theme .cmd-modal-content-animate-hide {\n  animation: md3e-modal-out 170ms var(--md3e-ease-effects) both !important;\n}\n\nbody.md3e-glass-theme .cmd-sidesheet-animation-content_show_right {\n  animation: md3e-sheet-in-right 240ms cubic-bezier(0.22, 1, 0.36, 1) both !important;\n}\n\nbody.md3e-glass-theme .cmd-sidesheet-animation-content_hide_right {\n  animation: md3e-sheet-out-right 180ms cubic-bezier(0.4, 0, 1, 1) both !important;\n}\n\nbody.md3e-glass-theme .cmd-tooltip-animation-show {\n  animation: md3e-tip-in 160ms var(--md3e-ease-effects) both !important;\n}\n\n/* Disable tooltip scale/opacity compositor animation over native Vinyl playbar when vinylGlass is OFF */\nbody.md3e-glass-theme:not(.md3e-vinyl-glass).md3e-vinyl-open .cmd-tooltip-animation-show,\nbody.md3e-glass-theme:not(.md3e-vinyl-glass).vinyl-mode .cmd-tooltip-animation-show {\n  animation: none !important;\n}\n\n/* --------------------------------------------------------------------------\n   Delegated MD3E Spring Ripple\n   -------------------------------------------------------------------------- */\n.md3e-ripple-host {\n  position: absolute;\n  inset: 0;\n  overflow: hidden;\n  border-radius: inherit;\n  pointer-events: none;\n  z-index: 2;\n}\n\n.md3e-ripple {\n  position: absolute;\n  border-radius: 50%;\n  pointer-events: none;\n  background: radial-gradient(\n    circle,\n    rgba(var(--md3e-primary-rgb), 0.34) 0%,\n    rgba(var(--md3e-specular-rgb), 0.20) 55%,\n    rgba(var(--md3e-specular-rgb), 0) 100%\n  );\n  transform: scale(0);\n  opacity: 0.9;\n  will-change: transform, opacity;\n}\n\n/* --------------------------------------------------------------------------\n   Cursor Specular Glare Overlay (Studio Drawer / Playbar only)\n   -------------------------------------------------------------------------- */\nbody.md3e-glare-enabled .md3e-glare-target {\n  position: relative;\n}\n\nbody.md3e-glare-enabled .md3e-glare-target::after {\n  content: \"\";\n  position: absolute;\n  inset: 0;\n  border-radius: inherit;\n  pointer-events: none;\n  z-index: 3;\n  opacity: 0;\n  background: radial-gradient(\n    240px circle at var(--md3e-mx, 50%) var(--md3e-my, 50%),\n    rgba(var(--md3e-specular-rgb), 0.22),\n    rgba(var(--md3e-primary-rgb), 0.10) 40%,\n    transparent 72%\n  );\n  transition: opacity 220ms ease;\n}\n\nbody.md3e-glare-enabled .md3e-glare-target:hover::after {\n  opacity: 1;\n}\n\nbody.md3e-glare-enabled.apb-active footer.md3e-glare-target::after,\nhtml.vinyl-mode body.md3e-glare-enabled:not(.md3e-vinyl-glass) footer.md3e-glare-target::after,\nbody.md3e-glare-enabled:not(.md3e-vinyl-glass).vinyl-mode footer.md3e-glare-target::after,\nbody.md3e-glare-enabled:not(.md3e-vinyl-glass).md3e-vinyl-open footer.md3e-glare-target::after,\nbody.md3e-glare-enabled:not(.md3e-vinyl-glass) [class*=\"VinylPageContainer_\"] .md3e-glare-target::after {\n  display: none !important;\n}\n\n/* --------------------------------------------------------------------------\n   Motion Intensity Tiers (Balanced / Reduced)\n   -------------------------------------------------------------------------- */\nbody.md3e-motion-reduced *,\nbody.md3e-motion-reduced *::before,\nbody.md3e-motion-reduced *::after {\n  animation-duration: 0.01ms !important;\n  animation-iteration-count: 1 !important;\n  transition-duration: 120ms !important;\n}\n\nbody.md3e-motion-reduced #md3e-bg-aurora {\n  animation: none !important;\n}\n\nbody.md3e-motion-reduced .md3e-glare-target::after {\n  display: none !important;\n}\n\nbody.md3e-glass-theme.md3e-page-hidden *,\nbody.md3e-glass-theme.md3e-page-hidden *::before,\nbody.md3e-glass-theme.md3e-page-hidden *::after {\n  animation-play-state: paused !important;\n}\n\n\n/* --- 07-studio-ui.css --- */\n/* ==========================================================================\n   07 — MD3E Expressive Glass Control Center, Header Trigger & Toast\n   ========================================================================== */\n\n/* Header Trigger Button Container */\n#md3e-studio-btn-wrap {\n  display: inline-flex !important;\n  align-items: center;\n  justify-content: center;\n  width: 26px;\n  height: 26px;\n  margin: 0;\n  -webkit-app-region: no-drag;\n  flex-shrink: 0;\n  position: relative;\n  z-index: 99;\n}\n\n#md3e-studio-btn {\n  width: 26px;\n  height: 26px;\n  border-radius: 8px;\n  border: 1px solid transparent;\n  background: transparent;\n  color: var(--md3e-on-surface);\n  opacity: 0.82;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  cursor: pointer;\n  padding: 0;\n  outline: none;\n  transition:\n    background-color 180ms ease,\n    border-color 180ms ease,\n    color 180ms ease,\n    opacity 180ms ease,\n    transform 200ms var(--md3e-ease-spring-fast);\n}\n\n#md3e-studio-btn:hover {\n  background: rgba(var(--md3e-specular-rgb), 0.10);\n  opacity: 1;\n}\n\n#md3e-studio-btn:active {\n  transform: scale(0.94);\n}\n\n#md3e-studio-btn.is-active {\n  background: rgba(var(--md3e-primary-rgb), 0.18);\n  border-color: rgba(var(--md3e-primary-rgb), 0.36);\n  color: rgb(var(--md3e-primary-rgb));\n  opacity: 1;\n}\n\n#md3e-studio-btn svg {\n  width: 15px;\n  height: 15px;\n  display: block;\n}\n\n/* Floating Control Center Panel */\n#md3e-studio-panel {\n  position: fixed;\n  top: 62px;\n  right: 16px;\n  width: 416px;\n  max-width: calc(100vw - 32px);\n  max-height: calc(100vh - 110px);\n  z-index: 99999;\n  display: flex;\n  flex-direction: column;\n  border-radius: 20px;\n  background: linear-gradient(\n    155deg,\n    rgba(var(--md3e-surface-high-rgb), 0.80) 0%,\n    rgba(var(--md3e-surface-rgb), 0.74) 58%,\n    rgba(var(--md3e-surface-lowest-rgb), 0.82) 100%\n  );\n  -webkit-backdrop-filter: blur(24px) saturate(1.42);\n  backdrop-filter: blur(24px) saturate(1.42);\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.14);\n  box-shadow:\n    inset 0 1px 0 rgba(var(--md3e-specular-rgb), 0.18),\n    0 20px 52px -12px rgba(0, 0, 0, 0.50);\n  color: var(--md3e-on-surface);\n  font-family: \"Segoe UI Variable Text\", \"Segoe UI\", \"Microsoft YaHei UI\", \"Microsoft JhengHei\", system-ui, sans-serif;\n  overflow: hidden;\n  contain: layout paint style;\n  -webkit-app-region: no-drag;\n  opacity: 0;\n  pointer-events: none;\n  transform: translate3d(0, -8px, 0) scale(0.97);\n  transform-origin: top right;\n  transition: opacity 200ms var(--md3e-ease-effects), transform 280ms var(--md3e-ease-spring);\n}\n\n#md3e-studio-panel:not(.is-open) {\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n}\n\n#md3e-studio-panel * {\n  box-sizing: border-box;\n}\n\n#md3e-studio-panel.is-open {\n  opacity: 1;\n  pointer-events: auto;\n  transform: translate3d(0, 0, 0) scale(1);\n}\n\n/* Vinyl Stage Ambient Adaptation (Dark) */\nbody:not(.md3e-light).md3e-vinyl-open #md3e-studio-panel,\nbody:not(.md3e-light).vinyl-mode #md3e-studio-panel {\n  background:\n    linear-gradient(180deg, rgba(255, 255, 255, 0.06) 0%, rgba(255, 255, 255, 0.015) 100%),\n    linear-gradient(155deg, rgba(var(--md3e-surface-high-rgb), 0.66) 0%, rgba(var(--md3e-surface-rgb), 0.58) 100%);\n  -webkit-backdrop-filter: blur(20px) saturate(1.32);\n  backdrop-filter: blur(20px) saturate(1.32);\n  border-color: rgba(255, 255, 255, 0.15);\n  box-shadow:\n    inset 0 1px 0 rgba(255, 255, 255, 0.16),\n    0 22px 54px -14px rgba(0, 0, 0, 0.44);\n}\n\n/* Header */\n.md3e-studio-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  padding: 14px 16px 12px;\n  border-bottom: 1px solid rgba(var(--md3e-specular-rgb), 0.08);\n  flex-shrink: 0;\n}\n\n.md3e-studio-brand {\n  display: flex;\n  align-items: center;\n  gap: 10px;\n}\n\n.md3e-studio-logo {\n  width: 32px;\n  height: 32px;\n  border-radius: 10px;\n  background: rgba(var(--md3e-primary-rgb), 0.14);\n  border: 1px solid rgba(var(--md3e-primary-rgb), 0.24);\n  color: rgb(var(--md3e-primary-rgb));\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  flex-shrink: 0;\n}\n\n.md3e-studio-logo svg {\n  width: 17px;\n  height: 17px;\n  display: block;\n}\n\n.md3e-studio-title {\n  font-size: 15px;\n  font-weight: 600;\n  letter-spacing: 0.01em;\n  line-height: 1.25;\n}\n\n.md3e-studio-subtitle {\n  font-size: 11px;\n  color: rgba(var(--md3e-on-surface-muted-rgb), 0.72);\n  margin-top: 2px;\n}\n\n.md3e-studio-header-actions {\n  display: flex;\n  align-items: center;\n  gap: 4px;\n}\n\n.md3e-icon-btn {\n  width: 28px;\n  height: 28px;\n  border-radius: 8px;\n  border: 1px solid transparent;\n  background: transparent;\n  color: rgba(var(--md3e-on-surface-rgb), 0.82);\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  cursor: pointer;\n  padding: 0;\n  transition: transform 200ms var(--md3e-ease-spring-fast), background-color 160ms ease, color 160ms ease;\n}\n\n.md3e-icon-btn:hover {\n  background: rgba(var(--md3e-specular-rgb), 0.09);\n  color: var(--md3e-on-surface);\n}\n\n.md3e-icon-btn:active {\n  transform: scale(0.92);\n}\n\n/* Inset Segmented Tabs */\n.md3e-studio-tabs {\n  display: grid;\n  grid-template-columns: repeat(4, 1fr);\n  gap: 4px;\n  margin: 10px 16px 2px;\n  padding: 3px;\n  border-radius: 12px;\n  background: rgba(var(--md3e-specular-rgb), 0.06);\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.08);\n  flex-shrink: 0;\n}\n\n.md3e-tab-btn {\n  border: 1px solid transparent;\n  background: transparent;\n  color: rgba(var(--md3e-on-surface-muted-rgb), 0.84);\n  font-size: 12px;\n  font-weight: 500;\n  padding: 6px 6px;\n  border-radius: 9px;\n  cursor: pointer;\n  transition:\n    background-color 180ms ease,\n    border-color 180ms ease,\n    color 180ms ease,\n    box-shadow 180ms ease;\n}\n\n.md3e-tab-btn:hover:not(.is-active) {\n  background: rgba(var(--md3e-specular-rgb), 0.06);\n  color: var(--md3e-on-surface);\n}\n\n.md3e-tab-btn.is-active {\n  background: rgba(var(--md3e-specular-rgb), 0.14);\n  color: var(--md3e-on-surface);\n  font-weight: 600;\n  border-color: rgba(var(--md3e-specular-rgb), 0.12);\n  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.18);\n}\n\n/* Scrollable Body */\n.md3e-studio-body {\n  padding: 12px 16px 16px;\n  overflow-y: auto;\n  overflow-x: hidden;\n  flex: 1;\n}\n\n.md3e-studio-body::-webkit-scrollbar {\n  width: 6px;\n}\n\n.md3e-studio-body::-webkit-scrollbar-thumb {\n  border-radius: 999px;\n  background: rgba(var(--md3e-specular-rgb), 0.16);\n}\n\n.md3e-studio-body::-webkit-scrollbar-thumb:hover {\n  background: rgba(var(--md3e-specular-rgb), 0.28);\n}\n\n.md3e-tab-pane {\n  display: none;\n}\n\n.md3e-tab-pane.is-active {\n  display: block;\n  animation: md3e-card-enter 260ms var(--md3e-ease-spring) both;\n}\n\n/* Conflict Warning Banner */\n.md3e-banner-warn {\n  display: flex;\n  align-items: flex-start;\n  gap: 9px;\n  padding: 10px 12px;\n  margin-bottom: 10px;\n  border-radius: 12px;\n  background: rgba(245, 158, 11, 0.12);\n  border: 1px solid rgba(245, 158, 11, 0.30);\n  font-size: 12px;\n  line-height: 1.5;\n  color: var(--md3e-on-surface);\n}\n\n.md3e-banner-warn-icon {\n  flex-shrink: 0;\n  margin-top: 2px;\n  color: #f59e0b;\n}\n\n/* Section Card */\n.md3e-card {\n  background: rgba(var(--md3e-specular-rgb), 0.045);\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.09);\n  border-radius: 14px;\n  padding: 13px 14px;\n  margin-bottom: 10px;\n}\n\n.md3e-card:last-child {\n  margin-bottom: 0;\n}\n\n.md3e-card-title {\n  font-size: 12px;\n  font-weight: 600;\n  letter-spacing: 0.02em;\n  color: rgba(var(--md3e-on-surface-rgb), 0.78);\n  margin-bottom: 10px;\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n}\n\n.md3e-section-reset {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  padding: 2px 8px;\n  border-radius: 6px;\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.10);\n  background: rgba(var(--md3e-specular-rgb), 0.04);\n  color: rgba(var(--md3e-on-surface-muted-rgb), 0.80);\n  font-size: 11px;\n  font-weight: 500;\n  line-height: 1.4;\n  cursor: pointer;\n  flex-shrink: 0;\n  transition: background-color 160ms ease, border-color 160ms ease, color 160ms ease, transform 160ms var(--md3e-ease-spring-fast);\n}\n\n.md3e-section-reset:hover {\n  background: rgba(var(--md3e-specular-rgb), 0.11);\n  border-color: rgba(var(--md3e-specular-rgb), 0.20);\n  color: var(--md3e-on-surface);\n}\n\n.md3e-section-reset:active {\n  transform: scale(0.94);\n}\n\n.md3e-slider-group {\n  margin-top: 11px;\n  transition: opacity 180ms ease;\n}\n\n.md3e-slider-group.is-disabled {\n  opacity: 0.45;\n  pointer-events: none;\n}\n\n.md3e-subpanel {\n  margin-top: 10px;\n}\n\n.md3e-subpanel.is-hidden {\n  display: none;\n}\n\n.md3e-field-block {\n  margin: 10px 0 11px;\n}\n\n.md3e-field-block:last-child {\n  margin-bottom: 0;\n}\n\n.md3e-field-label {\n  font-size: 12px;\n  color: rgba(var(--md3e-on-surface-muted-rgb), 0.82);\n  margin-bottom: 6px;\n}\n\n/* Live Wallpaper + Scrim Preview Box */\n.md3e-bg-preview-box {\n  position: relative;\n  height: 108px;\n  border-radius: 14px;\n  overflow: hidden;\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.14);\n  margin-bottom: 10px;\n  background: rgb(var(--md3e-surface-lowest-rgb));\n}\n\n.md3e-bg-preview-img {\n  position: absolute;\n  inset: 0;\n  background-size: cover;\n  background-position: center;\n  filter: blur(var(--md3e-bg-blur)) brightness(var(--md3e-bg-brightness)) saturate(var(--md3e-bg-saturate));\n  transform: scale(1.12);\n}\n\n.md3e-bg-preview-scrim {\n  position: absolute;\n  inset: 0;\n}\n\n.md3e-bg-preview-mock {\n  position: relative;\n  z-index: 2;\n  height: 100%;\n  padding: 10px;\n  display: flex;\n  align-items: flex-end;\n  justify-content: space-between;\n}\n\n.md3e-bg-preview-chip {\n  padding: 4px 10px;\n  border-radius: 999px;\n  background: rgba(var(--md3e-surface-high-rgb), 0.68);\n  -webkit-backdrop-filter: blur(12px);\n  backdrop-filter: blur(12px);\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.16);\n  font-size: 11px;\n  font-weight: 500;\n  color: var(--md3e-on-surface);\n}\n\n/* Dropzone & Gallery */\n.md3e-dropzone {\n  border: 1px dashed rgba(var(--md3e-primary-rgb), 0.38);\n  border-radius: 11px;\n  padding: 13px 12px;\n  text-align: center;\n  cursor: pointer;\n  background: rgba(var(--md3e-primary-rgb), 0.05);\n  transition: background-color 180ms ease, border-color 180ms ease;\n}\n\n.md3e-dropzone:hover,\n.md3e-dropzone.is-dragover {\n  background: rgba(var(--md3e-primary-rgb), 0.12);\n  border-color: rgba(var(--md3e-primary-rgb), 0.68);\n}\n\n.md3e-dropzone-title {\n  font-size: 12.5px;\n  font-weight: 600;\n}\n\n.md3e-dropzone-hint {\n  font-size: 11px;\n  color: rgba(var(--md3e-on-surface-muted-rgb), 0.76);\n  margin-top: 3px;\n}\n\n.md3e-gallery-grid {\n  display: grid;\n  grid-template-columns: repeat(3, 1fr);\n  gap: 8px;\n  margin-top: 8px;\n}\n\n.md3e-gallery-empty {\n  grid-column: 1 / -1;\n  font-size: 11.5px;\n  color: rgba(var(--md3e-on-surface-muted-rgb), 0.70);\n  padding: 2px 0;\n}\n\n.md3e-gallery-item {\n  position: relative;\n  height: 58px;\n  border-radius: 9px;\n  overflow: hidden;\n  border: 1.5px solid rgba(var(--md3e-specular-rgb), 0.14);\n  cursor: pointer;\n  background-size: cover;\n  background-position: center;\n  transition: transform 200ms var(--md3e-ease-spring-fast), border-color 180ms ease, box-shadow 180ms ease;\n}\n\n.md3e-gallery-item:hover {\n  transform: scale(1.03);\n}\n\n.md3e-gallery-item.is-active {\n  border-color: rgb(var(--md3e-primary-rgb));\n  box-shadow: 0 0 0 2px rgba(var(--md3e-primary-rgb), 0.28);\n}\n\n.md3e-gallery-del {\n  position: absolute;\n  top: 4px;\n  right: 4px;\n  width: 18px;\n  height: 18px;\n  border-radius: 50%;\n  border: none;\n  background: rgba(0, 0, 0, 0.64);\n  color: #fff;\n  font-size: 11px;\n  line-height: 18px;\n  text-align: center;\n  cursor: pointer;\n  opacity: 0;\n  transition: opacity 160ms ease, background-color 160ms ease;\n}\n\n.md3e-gallery-item:hover .md3e-gallery-del {\n  opacity: 1;\n}\n\n.md3e-gallery-del:hover {\n  background: #dc2626;\n}\n\n/* Compact Segmented Control */\n.md3e-seg-row {\n  display: flex;\n  gap: 3px;\n  padding: 3px;\n  border-radius: 10px;\n  background: rgba(var(--md3e-specular-rgb), 0.045);\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.07);\n}\n\n.md3e-seg-btn {\n  flex: 1;\n  min-width: 0;\n  padding: 6px 8px;\n  border-radius: 7px;\n  border: 1px solid transparent;\n  background: transparent;\n  color: rgba(var(--md3e-on-surface-muted-rgb), 0.86);\n  font-size: 12px;\n  font-weight: 500;\n  cursor: pointer;\n  text-align: center;\n  white-space: nowrap;\n  transition: background-color 160ms ease, border-color 160ms ease, color 160ms ease;\n}\n\n.md3e-seg-btn:hover:not(.is-active) {\n  background: rgba(var(--md3e-specular-rgb), 0.07);\n  color: var(--md3e-on-surface);\n}\n\n.md3e-seg-btn.is-active {\n  background: rgba(var(--md3e-primary-rgb), 0.20);\n  border-color: rgba(var(--md3e-primary-rgb), 0.38);\n  color: var(--md3e-on-surface);\n  font-weight: 600;\n}\n\n/* Sleek Range Slider */\n.md3e-slider-row {\n  margin-bottom: 11px;\n}\n\n.md3e-slider-row:last-child {\n  margin-bottom: 0;\n}\n\n.md3e-slider-head {\n  display: flex;\n  justify-content: space-between;\n  align-items: center;\n  font-size: 12.5px;\n  margin-bottom: 6px;\n}\n\n.md3e-slider-val {\n  font-size: 11px;\n  font-weight: 600;\n  padding: 2px 7px;\n  border-radius: 6px;\n  background: rgba(var(--md3e-specular-rgb), 0.08);\n  color: rgba(var(--md3e-on-surface-rgb), 0.92);\n  font-variant-numeric: tabular-nums;\n}\n\n.md3e-range {\n  -webkit-appearance: none;\n  appearance: none;\n  width: 100%;\n  height: 4px;\n  border-radius: 999px;\n  background: linear-gradient(\n    to right,\n    rgb(var(--md3e-primary-rgb)) 0%,\n    rgb(var(--md3e-primary-rgb)) var(--md3e-pct, 50%),\n    rgba(var(--md3e-specular-rgb), 0.16) var(--md3e-pct, 50%),\n    rgba(var(--md3e-specular-rgb), 0.16) 100%\n  );\n  outline: none;\n  cursor: pointer;\n}\n\n.md3e-range::-webkit-slider-thumb {\n  -webkit-appearance: none;\n  appearance: none;\n  width: 14px;\n  height: 14px;\n  border-radius: 50%;\n  background: #ffffff;\n  border: 2px solid rgb(var(--md3e-primary-rgb));\n  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);\n  cursor: pointer;\n  transition: transform 180ms var(--md3e-ease-spring);\n}\n\n.md3e-range::-webkit-slider-thumb:hover {\n  transform: scale(1.16);\n}\n\n/* Hairline-Divided Switch Rows */\n.md3e-switch-list {\n  display: flex;\n  flex-direction: column;\n}\n\n.md3e-switch-row {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  padding: 8px 0;\n  gap: 12px;\n}\n\n.md3e-switch-row + .md3e-switch-row {\n  border-top: 1px solid rgba(var(--md3e-specular-rgb), 0.07);\n}\n\n.md3e-switch-row:first-child {\n  padding-top: 2px;\n}\n\n.md3e-switch-row:last-child {\n  padding-bottom: 2px;\n}\n\n.md3e-switch-label {\n  font-size: 12.5px;\n  font-weight: 500;\n}\n\n.md3e-switch-desc {\n  font-size: 11px;\n  color: rgba(var(--md3e-on-surface-muted-rgb), 0.72);\n  margin-top: 2px;\n  line-height: 1.35;\n}\n\n.md3e-switch {\n  -webkit-appearance: none;\n  appearance: none;\n  position: relative;\n  width: 38px;\n  height: 22px;\n  border-radius: 999px;\n  background: rgba(var(--md3e-specular-rgb), 0.16);\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.18);\n  cursor: pointer;\n  flex-shrink: 0;\n  outline: none;\n  transition: background-color 180ms ease, border-color 180ms ease;\n}\n\n.md3e-switch::after {\n  content: \"\";\n  position: absolute;\n  top: 2px;\n  left: 2px;\n  width: 16px;\n  height: 16px;\n  border-radius: 50%;\n  background: rgba(var(--md3e-on-surface-rgb), 0.90);\n  transition: transform 240ms var(--md3e-ease-spring), background-color 180ms ease;\n}\n\n.md3e-switch:checked {\n  background: rgb(var(--md3e-primary-rgb));\n  border-color: rgb(var(--md3e-primary-rgb));\n}\n\n.md3e-switch:checked::after {\n  transform: translateX(16px);\n  background: var(--md3e-on-primary);\n}\n\n/* Preset Color Grid & Custom Color Row */\n.md3e-preset-grid {\n  display: grid;\n  grid-template-columns: repeat(4, 1fr);\n  gap: 7px;\n}\n\n.md3e-preset-card {\n  position: relative;\n  border-radius: 10px;\n  padding: 8px 6px;\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.10);\n  background: rgba(var(--md3e-specular-rgb), 0.04);\n  cursor: pointer;\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  gap: 6px;\n  transition: transform 200ms var(--md3e-ease-spring-fast), border-color 160ms ease, background-color 160ms ease;\n}\n\n.md3e-preset-card:hover {\n  transform: translateY(-1px);\n  background: rgba(var(--md3e-specular-rgb), 0.09);\n}\n\n.md3e-preset-card.is-active {\n  border-color: rgba(var(--md3e-primary-rgb), 0.65);\n  background: rgba(var(--md3e-primary-rgb), 0.16);\n}\n\n.md3e-preset-swatch {\n  width: 24px;\n  height: 24px;\n  border-radius: 50%;\n  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.35);\n}\n\n.md3e-preset-name {\n  font-size: 11px;\n  font-weight: 500;\n  text-align: center;\n  color: var(--md3e-on-surface);\n}\n\n.md3e-color-picker-row {\n  margin-top: 10px;\n  padding: 8px 10px;\n  border-radius: 10px;\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.08);\n  background: rgba(var(--md3e-specular-rgb), 0.035);\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  transition: border-color 180ms ease, background-color 180ms ease;\n}\n\n.md3e-color-picker-row.is-active {\n  border-color: rgba(var(--md3e-primary-rgb), 0.45);\n  background: rgba(var(--md3e-primary-rgb), 0.10);\n}\n\n.md3e-color-picker-label {\n  font-size: 12px;\n  font-weight: 500;\n}\n\n.md3e-color-picker-controls {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n}\n\n.md3e-color-input {\n  width: 28px;\n  height: 22px;\n  padding: 0;\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.22);\n  border-radius: 6px;\n  background: transparent;\n  cursor: pointer;\n  overflow: hidden;\n}\n\n.md3e-color-input::-webkit-color-swatch-wrapper {\n  padding: 0;\n}\n\n.md3e-color-input::-webkit-color-swatch {\n  border: none;\n  border-radius: 5px;\n}\n\n.md3e-color-hex {\n  font-size: 11.5px;\n  color: rgba(var(--md3e-on-surface-muted-rgb), 0.82);\n  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;\n}\n\n/* Text Input & Action Buttons */\n.md3e-input-row {\n  display: flex;\n  gap: 6px;\n}\n\n.md3e-action-row {\n  display: grid;\n  grid-template-columns: repeat(2, 1fr);\n  gap: 8px;\n}\n\n.md3e-input {\n  flex: 1;\n  min-width: 0;\n  padding: 7px 11px;\n  border-radius: 9px;\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.14);\n  background: rgba(var(--md3e-surface-lowest-rgb), 0.42);\n  color: var(--md3e-on-surface);\n  font-size: 12px;\n  outline: none;\n  transition: border-color 160ms ease;\n}\n\n.md3e-input:focus {\n  border-color: rgba(var(--md3e-primary-rgb), 0.72);\n}\n\n.md3e-btn {\n  padding: 7px 14px;\n  border-radius: 9px;\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.14);\n  background: rgba(var(--md3e-specular-rgb), 0.08);\n  color: var(--md3e-on-surface);\n  font-size: 12px;\n  font-weight: 500;\n  cursor: pointer;\n  text-align: center;\n  white-space: nowrap;\n  transition: transform 180ms var(--md3e-ease-spring-fast), background-color 160ms ease, border-color 160ms ease;\n}\n\n.md3e-btn:hover {\n  background: rgba(var(--md3e-specular-rgb), 0.14);\n}\n\n.md3e-btn:active {\n  transform: scale(0.96);\n}\n\n.md3e-btn-primary {\n  background: rgb(var(--md3e-primary-rgb));\n  color: var(--md3e-on-primary);\n  border-color: transparent;\n  font-weight: 600;\n}\n\n.md3e-btn-primary:hover {\n  background: rgba(var(--md3e-primary-rgb), 0.88);\n}\n\n/* Floating Glass Toast */\n#md3e-toast {\n  position: fixed;\n  left: 50%;\n  bottom: 108px;\n  transform: translate3d(-50%, 10px, 0) scale(0.96);\n  z-index: 100000;\n  padding: 9px 18px;\n  border-radius: 999px;\n  background: rgba(var(--md3e-surface-high-rgb), 0.86);\n  -webkit-backdrop-filter: blur(18px) saturate(1.4);\n  backdrop-filter: blur(18px) saturate(1.4);\n  border: 1px solid rgba(var(--md3e-specular-rgb), 0.18);\n  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.36);\n  color: var(--md3e-on-surface);\n  font-size: 12.5px;\n  font-weight: 500;\n  pointer-events: none;\n  opacity: 0;\n  transition: opacity 180ms ease, transform 240ms var(--md3e-ease-spring), visibility 0ms linear 180ms;\n}\n\n#md3e-toast.is-visible {\n  visibility: visible;\n  opacity: 1;\n  transform: translate3d(-50%, 0, 0) scale(1);\n  transition: opacity 180ms ease, transform 240ms var(--md3e-ease-spring), visibility 0ms;\n}\n\n#md3e-toast:not(.is-visible) {\n  visibility: hidden;\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n}\n\n/* Light Mode Parity */\nbody.md3e-light #md3e-studio-panel {\n  background: linear-gradient(\n    155deg,\n    rgba(var(--md3e-surface-high-rgb), 0.88) 0%,\n    rgba(var(--md3e-surface-rgb), 0.84) 60%,\n    rgba(var(--md3e-surface-lowest-rgb), 0.90) 100%\n  );\n  border-color: rgba(15, 23, 42, 0.12);\n  box-shadow:\n    inset 0 1px 0 rgba(255, 255, 255, 0.80),\n    0 20px 48px -12px rgba(15, 23, 42, 0.22);\n}\n\nbody.md3e-light .md3e-studio-header {\n  border-bottom-color: rgba(15, 23, 42, 0.08);\n}\n\nbody.md3e-light .md3e-studio-tabs {\n  background: rgba(15, 23, 42, 0.05);\n  border-color: rgba(15, 23, 42, 0.07);\n}\n\nbody.md3e-light .md3e-tab-btn.is-active {\n  background: rgba(255, 255, 255, 0.86);\n  border-color: rgba(15, 23, 42, 0.08);\n  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.10);\n}\n\nbody.md3e-light .md3e-card {\n  background: rgba(255, 255, 255, 0.44);\n  border-color: rgba(15, 23, 42, 0.08);\n}\n\nbody.md3e-light .md3e-section-reset {\n  border-color: rgba(15, 23, 42, 0.10);\n  background: rgba(15, 23, 42, 0.04);\n  color: rgba(15, 23, 42, 0.68);\n}\n\nbody.md3e-light .md3e-section-reset:hover {\n  border-color: rgba(15, 23, 42, 0.18);\n  background: rgba(15, 23, 42, 0.09);\n  color: rgba(15, 23, 42, 0.94);\n}\n\nbody.md3e-light .md3e-bg-preview-box {\n  border-color: rgba(15, 23, 42, 0.12);\n}\n\nbody.md3e-light .md3e-bg-preview-chip {\n  background: rgba(255, 255, 255, 0.78);\n  border-color: rgba(15, 23, 42, 0.10);\n}\n\nbody.md3e-light .md3e-seg-row {\n  background: rgba(15, 23, 42, 0.045);\n  border-color: rgba(15, 23, 42, 0.07);\n}\n\nbody.md3e-light .md3e-seg-btn.is-active {\n  background: rgba(var(--md3e-primary-rgb), 0.14);\n  border-color: rgba(var(--md3e-primary-rgb), 0.34);\n}\n\nbody.md3e-light .md3e-input {\n  background: rgba(255, 255, 255, 0.72);\n  border-color: rgba(15, 23, 42, 0.14);\n}\n\nbody.md3e-light .md3e-slider-val {\n  background: rgba(15, 23, 42, 0.06);\n}\n\nbody.md3e-light .md3e-range {\n  background: linear-gradient(\n    to right,\n    rgb(var(--md3e-primary-rgb)) 0%,\n    rgb(var(--md3e-primary-rgb)) var(--md3e-pct, 50%),\n    rgba(15, 23, 42, 0.14) var(--md3e-pct, 50%),\n    rgba(15, 23, 42, 0.14) 100%\n  );\n}\n\nbody.md3e-light .md3e-switch:not(:checked) {\n  background: rgba(15, 23, 42, 0.16);\n  border-color: rgba(15, 23, 42, 0.14);\n}\n\nbody.md3e-light .md3e-switch:checked {\n  background: rgb(var(--md3e-primary-rgb));\n  border-color: rgb(var(--md3e-primary-rgb));\n}\n\nbody.md3e-light .md3e-switch::after {\n  background: #ffffff;\n  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.22);\n}\n\nbody.md3e-light .md3e-switch:checked::after {\n  background: var(--md3e-on-primary);\n}\n\nbody.md3e-light .md3e-preset-card:not(.is-active) {\n  background: rgba(255, 255, 255, 0.42);\n  border-color: rgba(15, 23, 42, 0.08);\n}\n\nbody.md3e-light .md3e-color-picker-row:not(.is-active) {\n  background: rgba(255, 255, 255, 0.42);\n  border-color: rgba(15, 23, 42, 0.08);\n}\n\nbody.md3e-light .md3e-btn {\n  background: rgba(15, 23, 42, 0.06);\n  border-color: rgba(15, 23, 42, 0.12);\n}\n\nbody.md3e-light .md3e-btn-primary {\n  background: rgb(var(--md3e-primary-rgb));\n  border-color: transparent;\n}\n\nbody.md3e-light #md3e-toast {\n  background: rgba(255, 255, 255, 0.90);\n  border-color: rgba(15, 23, 42, 0.12);\n  box-shadow: 0 10px 28px rgba(15, 23, 42, 0.16);\n}\n\n/* Perf-Boost (Balanced) iGPU blur tuning & strip nested header double-blur */\nbody.md3e-perf-boost:not(.md3e-glass-deep-frost):not(.md3e-glass-ultra-fast) #md3e-studio-panel {\n  -webkit-backdrop-filter: blur(12px) saturate(1.36);\n  backdrop-filter: blur(12px) saturate(1.36);\n}\n\nbody.md3e-perf-boost.md3e-vinyl-open:not(.md3e-glass-deep-frost):not(.md3e-glass-ultra-fast) #md3e-studio-panel,\nbody.md3e-perf-boost.vinyl-mode:not(.md3e-glass-deep-frost):not(.md3e-glass-ultra-fast) #md3e-studio-panel {\n  -webkit-backdrop-filter: none;\n  backdrop-filter: none;\n  background: linear-gradient(\n    160deg,\n    rgba(var(--md3e-surface-high-rgb), 0.88) 0%,\n    rgba(var(--md3e-surface-rgb), 0.82) 55%,\n    rgba(var(--md3e-surface-lowest-rgb), 0.90) 100%\n  );\n}\n\n/* Native special-bg themes: disable live Control Center backdrop-filter over 60FPS WebGL/Canvas */\nbody.md3e-player-native-bg-yield.md3e-vinyl-open #md3e-studio-panel,\nbody.md3e-player-native-bg-yield.vinyl-mode #md3e-studio-panel {\n  -webkit-backdrop-filter: none !important;\n  backdrop-filter: none !important;\n  background: linear-gradient(\n    160deg,\n    rgba(var(--md3e-surface-high-rgb), 0.90) 0%,\n    rgba(var(--md3e-surface-rgb), 0.86) 55%,\n    rgba(var(--md3e-surface-lowest-rgb), 0.92) 100%\n  ) !important;\n}\n\nbody.md3e-light.md3e-player-native-bg-yield.md3e-vinyl-open #md3e-studio-panel,\nbody.md3e-light.md3e-player-native-bg-yield.vinyl-mode #md3e-studio-panel {\n  background: linear-gradient(\n    160deg,\n    rgba(248, 250, 255, 0.94) 0%,\n    rgba(240, 244, 252, 0.92) 100%\n  ) !important;\n}\n\nbody.md3e-perf-boost:not(.md3e-glass-deep-frost):not(.md3e-glass-ultra-fast) .md3e-studio-header,\nbody.md3e-perf-boost:not(.md3e-glass-deep-frost):not(.md3e-glass-ultra-fast) .md3e-bg-preview-chip {\n  -webkit-backdrop-filter: none;\n  backdrop-filter: none;\n}\n\nbody.md3e-perf-boost:not(.md3e-glass-deep-frost):not(.md3e-glass-ultra-fast) #md3e-toast {\n  -webkit-backdrop-filter: blur(10px) saturate(1.32);\n  backdrop-filter: blur(10px) saturate(1.32);\n}\n\n/* Ultra-Fast Glass Mode (Zero Backdrop Blur) */\nbody.md3e-glass-ultra-fast #md3e-studio-panel {\n  -webkit-backdrop-filter: none;\n  backdrop-filter: none;\n  background: rgba(var(--md3e-surface-rgb), 0.94);\n}\n\nbody.md3e-glass-ultra-fast .md3e-bg-preview-chip,\nbody.md3e-glass-ultra-fast #md3e-toast {\n  -webkit-backdrop-filter: none;\n  backdrop-filter: none;\n  background: rgba(var(--md3e-surface-high-rgb), 0.94);\n}\n\nbody.md3e-light.md3e-glass-ultra-fast #md3e-studio-panel,\nbody.md3e-light.md3e-glass-ultra-fast #md3e-toast {\n  background: rgba(248, 250, 255, 0.96);\n}\n";
  var lastWallpaperRgb = null;
  var lastMenuSyncKey = '';
  var lastMenuSyncRgb = null;
  var lastAppliedCoverRgb = null;
  var lastAppliedPalette = null;
  var nativeSkinTimer = null;
  var coverPaletteTimer = null;
  var lastNativeSkinCallAt = 0;
  var applyRafId = null;
  var applyFallbackTimer = null;

  function setExclusiveBodyClass(target, candidates) {
    var cl = document.body && document.body.classList;
    if (!cl) return;
    for (var i = 0; i < candidates.length; i++) {
      var c = candidates[i];
      if (c === target) {
        if (!cl.contains(c)) cl.add(c);
      } else if (cl.contains(c)) {
        cl.remove(c);
      }
    }
  }

  function toggleBodyClassIfNeeded(cls, next) {
    var cl = document.body && document.body.classList;
    if (!cl) return;
    var flag = Boolean(next);
    if (cl.contains(cls) !== flag) {
      cl.toggle(cls, flag);
    }
  }

  function rgbDist(a, b) {
    if (!a || !b) return Infinity;
    var dr = a[0] - b[0];
    var dg = a[1] - b[1];
    var db = a[2] - b[2];
    return Math.sqrt(dr * dr + dg * dg + db * db);
  }

  function scheduleIdle(fn, timeoutMs) {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(fn, { timeout: timeoutMs || 200 });
    } else {
      setTimeout(fn, Math.min(120, timeoutMs || 100));
    }
  }

  function injectCoreCss() {
    var style = document.getElementById('md3e-glass-core-css');
    if (!style) {
      style = document.createElement('style');
      style.id = 'md3e-glass-core-css';
      document.head.appendChild(style);
    }
    if (style.textContent !== cssBundle) {
      style.textContent = cssBundle;
    }
    document.documentElement.classList.add('md3e-glass-active');
    if (document.body) {
      document.body.classList.add('md3e-glass-theme');
    }
  }

  function detectEcosystemFlags() {
    // AdvancedPlayBar always injects #apb-style even when its bar is disabled;
    // prefer its explicit barEnabled state when available before falling back to DOM probes.
    var apbState = window.__advancedPlayBar && window.__advancedPlayBar.state;
    var apbStyleEl = document.getElementById('apb-style');
    var apb = apbState
      ? Boolean(apbState.barEnabled)
      : Boolean(
          (apbStyleEl && apbStyleEl.textContent && apbStyleEl.textContent.trim()) ||
          document.querySelector('.apb-blur-host') ||
          (typeof loadedPlugins !== 'undefined' && (loadedPlugins['advanced-playbar'] || loadedPlugins.AdvancedPlayBar))
        );
    document.body.classList.toggle('apb-active', apb);

    var rnp = Boolean(
      document.body.classList.contains('refined-now-playing') ||
      document.body.classList.contains('rnp-lyric-page-open') ||
      document.getElementById('rnp-view') ||
      (typeof loadedPlugins !== 'undefined' && loadedPlugins.RefinedNowPlayingNext)
    );
    document.body.classList.toggle('md3e-rnp-present', rnp);

    var hasMdu = Boolean(
      document.getElementById('md-theme-setting-btn') ||
      document.body.classList.contains('material-you-theme') ||
      (typeof loadedPlugins !== 'undefined' && loadedPlugins['material-u-theme-ncmv3'])
    );
    return { apb: apb, rnp: rnp, hasMaterialYouConflict: hasMdu };
  }

  function resolveSeedAndMode(cfg) {
    var tracker = MD3E.CoverTracker.getState();
    var mode = cfg.themeAppearance === 'auto' ? tracker.nativeMode : cfg.themeAppearance;
    var seedRgb = null;
    var customTertiary = null;
    var coverAccents = null;

    if (cfg.colorSource === 'cover' && tracker.coverRgb) {
      seedRgb = tracker.coverRgb;
      coverAccents = tracker.coverAccents || null;
    } else if (cfg.colorSource === 'wallpaper' && lastWallpaperRgb) {
      seedRgb = lastWallpaperRgb;
    } else if (cfg.colorSource === 'custom') {
      seedRgb = MD3E.ColorEngine.hexToRgb(cfg.customSeedHex);
    } else {
      var preset = MD3E.ColorEngine.getPresetById(cfg.presetId);
      seedRgb = MD3E.ColorEngine.hexToRgb(preset.hex);
      customTertiary = MD3E.ColorEngine.hexToRgb(preset.tertiaryHex);
    }

    return { seedRgb: seedRgb, customTertiary: customTertiary, coverAccents: coverAccents, mode: mode };
  }

  function syncNativeSkinPacket(palette, cfg) {
    if (!cfg.nativeMenuTint || !cfg.playerCustomBg) return;
    try {
      var curTheme = typeof localStorage !== 'undefined' && localStorage.getItem('currentTheme');
      if (curTheme && curTheme !== 'dark' && curTheme !== 'light' && curTheme !== 'red') return;
    } catch (e) {}
    if (typeof channel === 'undefined' || !channel || typeof channel.call !== 'function') return;
    var key = palette.mode + ':' + palette.primary.join(',');
    if (key === lastMenuSyncKey) return;
    if (lastMenuSyncRgb && lastMenuSyncKey.indexOf(palette.mode + ':') === 0 && rgbDist(palette.primary, lastMenuSyncRgb) < 12) {
      return;
    }
    if (nativeSkinTimer) clearTimeout(nativeSkinTimer);
    nativeSkinTimer = setTimeout(function () {
      nativeSkinTimer = null;
      if (key === lastMenuSyncKey) return;
      lastMenuSyncKey = key;
      lastMenuSyncRgb = palette.primary.slice();
      lastNativeSkinCallAt = Date.now();
      try {
        var hsl = MD3E.ColorEngine.rgbToHsl(palette.primary);
        var packet = palette.mode === 'dark' ? 'dark' : 'common';
        channel.call('app.loadSkinPackets', function () {}, ['common', packet, {
          btn_color: {
            h: Math.round(hsl[0]),
            s: Math.round(hsl[1]),
            l: Math.round(hsl[2])
          }
        }]);
      } catch (e) {}
    }, 2000);
  }

  function applyBodyConfigFlags(cfg) {
    setExclusiveBodyClass('md3e-corner-' + cfg.cornerStyle, [
      'md3e-corner-compact', 'md3e-corner-expressive', 'md3e-corner-ultra'
    ]);
    setExclusiveBodyClass('md3e-glass-' + cfg.glassQuality, [
      'md3e-glass-ultra-fast', 'md3e-glass-balanced', 'md3e-glass-deep-frost'
    ]);
    toggleBodyClassIfNeeded('md3e-perf-boost', cfg.perfBoost);
    toggleBodyClassIfNeeded('md3e-floating-playbar', cfg.floatingPlaybar);
    toggleBodyClassIfNeeded('md3e-vinyl-glass', cfg.vinylGlass);
    toggleBodyClassIfNeeded('md3e-grain-enabled', cfg.filmGrain);
    toggleBodyClassIfNeeded('md3e-hide-logo', cfg.hideLogo);
    var isImageBg = Boolean(cfg.bgMode && cfg.bgMode !== 'aurora');
    var activeSidebarOpacity = isImageBg
      ? (cfg.sidebarCustomOpacity != null ? Number(cfg.sidebarCustomOpacity) : 24)
      : (cfg.sidebarOpacity || 0);
    toggleBodyClassIfNeeded('md3e-bg-image', isImageBg);
    toggleBodyClassIfNeeded('md3e-sidebar-glass', isImageBg && activeSidebarOpacity > 0);
    toggleBodyClassIfNeeded('md3e-sidebar-tinted', activeSidebarOpacity > 0 || (cfg.sidebarBrightness != null ? cfg.sidebarBrightness : 100) !== 100);
    toggleBodyClassIfNeeded('md3e-lyric-blur-off', cfg.lyricBlur === false);
    toggleBodyClassIfNeeded('md3e-lyric-shadow-off', cfg.lyricShadow === false);
    toggleBodyClassIfNeeded('md3e-aurora-dynamic', Boolean(cfg.auroraDynamic) && cfg.motionIntensity !== 'reduced');
    toggleBodyClassIfNeeded('md3e-player-bg-native', cfg.playerCustomBg === false);
    toggleBodyClassIfNeeded('md3e-audio-reactive', Boolean(cfg.bgAudioReactive) && cfg.motionIntensity !== 'reduced');
    toggleBodyClassIfNeeded('md3e-lyric-duet-on', cfg.lyricDuetAlign !== false);
    toggleBodyClassIfNeeded('md3e-lyric-bg-vocals-on', cfg.lyricBgVocals !== false);
    toggleBodyClassIfNeeded('md3e-lyric-romaji-on', Boolean(cfg.lyricRomaji));
  }

  function applyPaletteOnly(cfg, tracker) {
    var curCfg = cfg || (MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get());
    var resolved = resolveSeedAndMode(curCfg);
    var palette = MD3E.ColorEngine.generatePalette(resolved.seedRgb, curCfg.colorScheme, resolved.mode, resolved.customTertiary, resolved.coverAccents);
    lastAppliedPalette = palette;
    MD3E.ColorEngine.applyPalette(palette, curCfg);
    MD3E.BgManager.syncAuroraPalette(palette);
    MD3E.StudioUI.updatePreviewBox();
    syncNativeSkinPacket(palette, curCfg);
    if (curCfg.colorSource === 'cover' && tracker && tracker.coverRgb) {
      lastAppliedCoverRgb = tracker.coverRgb.slice();
    }
    return palette;
  }

  function applyAllThemeState() {
    var cfg = MD3E.Config.get();
    var tracker = MD3E.CoverTracker.getState();

    applyBodyConfigFlags(cfg);
    var palette = applyPaletteOnly(cfg, tracker);
    MD3E.BgManager.syncFromConfig(cfg, tracker.highResCover);
    MD3E.BgManager.syncPlayerStageBackground(tracker.highResCover, cfg, tracker.coverImgEl);
    if (typeof MD3E.BgManager.syncAudioReactive === 'function') {
      MD3E.BgManager.syncAudioReactive(cfg);
    }
    MD3E.MotionEngine.syncBodyClasses(cfg);
    MD3E.MotionEngine.syncAppleMusicPlayer(tracker.highResCover);
    return palette;
  }

  function onTrackCoverChanged(payload) {
    var cfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
    var tracker = MD3E.CoverTracker.getState();
    var coverUrl = (payload && payload.highResUrl) || tracker.highResCover;
    var thumbImg = (payload && payload.imgEl) || tracker.coverImgEl;

    if (!(payload && payload.paletteOnly)) {
      MD3E.BgManager.syncPlayerStageBackground(coverUrl, cfg, thumbImg);
      MD3E.MotionEngine.syncAppleMusicPlayer(coverUrl);
      if (cfg.bgMode === 'cover') {
        MD3E.BgManager.syncFromConfig(cfg, coverUrl);
      }
    }

    var nextRgb = payload && payload.dominantRgb;
    if (cfg.colorSource === 'cover' && nextRgb && rgbDist(nextRgb, lastAppliedCoverRgb) > 8) {
      if (coverPaletteTimer !== null) clearTimeout(coverPaletteTimer);
      coverPaletteTimer = setTimeout(function () {
        coverPaletteTimer = null;
        var latestCfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
        if (latestCfg.colorSource !== 'cover') return;
        applyPaletteOnly(latestCfg, MD3E.CoverTracker.getState());
      }, 360);
    }
  }

  function scheduleApplyThemeState() {
    if (typeof requestAnimationFrame === 'function') {
      if (applyRafId !== null) return;
      applyRafId = requestAnimationFrame(function () {
        applyRafId = null;
        applyAllThemeState();
      });
    } else {
      if (applyFallbackTimer !== null) return;
      applyFallbackTimer = setTimeout(function () {
        applyFallbackTimer = null;
        applyAllThemeState();
      }, 0);
    }
  }

  function init() {
    injectCoreCss();
    MD3E.BgManager.ensureStage();

    var initCfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
    applyBodyConfigFlags(initCfg);
    MD3E.BgManager.applyVisualFilters(initCfg);

    MD3E.CoverTracker.start({
      onCoverChange: onTrackCoverChanged,
      onPlayStateChange: function (isPlaying) {
        if (!document.body.classList.contains('md3e-has-minibar') &&
            MD3E.MotionEngine && typeof MD3E.MotionEngine.syncPlaybarAndFab === 'function') {
          MD3E.MotionEngine.syncPlaybarAndFab();
        }
        if (MD3E.LyricEngine && typeof MD3E.LyricEngine.onPlayingStateChange === 'function') {
          MD3E.LyricEngine.onPlayingStateChange(Boolean(isPlaying));
        }
        if (MD3E.BgManager && typeof MD3E.BgManager.onPlayStateChange === 'function') {
          MD3E.BgManager.onPlayStateChange(Boolean(isPlaying));
        }
      },
      onNativeModeChange: function () {
        var cfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
        if (cfg.themeAppearance === 'auto') {
          applyPaletteOnly(cfg, MD3E.CoverTracker.getState());
        }
      },
      onNativeStyleChange: function () {
        if (Date.now() - lastNativeSkinCallAt < 1500) return;
        scheduleApplyThemeState();
      }
    });

    MD3E.BgManager.setOnWallpaperColor(function (rgb) {
      lastWallpaperRgb = rgb;
      var cfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
      if (cfg.colorSource === 'wallpaper') {
        applyPaletteOnly(cfg, MD3E.CoverTracker.getState());
      }
    });

    applyPaletteOnly(initCfg, MD3E.CoverTracker.getState());

    var KEY_GROUP_AURORA = { auroraDynamic: 1, auroraSpeed: 1, auroraFps: 1, auroraBrightness: 1, auroraContrast: 1, playerCustomBg: 1, playerBgMode: 1, playerBgBrightness: 1, playerBgContrast: 1, playerBgScrim: 1, bgAudioReactive: 1, bgAudioIntensity: 1 };
    var KEY_GROUP_STAGE_LYRIC = { lyricAmllTtml: 1, lyricDuetAlign: 1, lyricBgVocals: 1, lyricRomaji: 1 };
    var KEY_GROUP_MOTION = { enableRipple: 1, enableGlare: 1, enableSlidingPill: 1, enableFlowProgress: 1, enableShapeMorph: 1 };
    var KEY_GROUP_FLAGS = { lyricBlur: 1, lyricShadow: 1, filmGrain: 1, hideLogo: 1, floatingPlaybar: 1 };
    var KEY_GROUP_WP = { bgBlur: 1, bgScrimOpacity: 1, bgScrimStyle: 1, bgBrightness: 1, bgSaturate: 1, bgFit: 1, bgPosition: 1, bgKenBurns: 1, bgParallax: 1 };
    var KEY_GROUP_GLASS = { glassBlur: 1, glassOpacity: 1, glassRim: 1, glassTint: 1, glassQuality: 1, cornerStyle: 1, sidebarOpacity: 1, sidebarBrightness: 1, sidebarCustomOpacity: 1, perfBoost: 1 };

    function keysSubsetOf(keys, allowMap) {
      if (!Array.isArray(keys) || !keys.length) return false;
      for (var i = 0; i < keys.length; i++) {
        if (!allowMap[keys[i]]) return false;
      }
      return true;
    }

    MD3E.Config.subscribe(function (cfg, changedKeys) {
      var remaining = Array.isArray(changedKeys) ? changedKeys.slice() : [];
      var langIdx = remaining.indexOf('language');
      if (langIdx !== -1) {
        if (MD3E.StudioUI && typeof MD3E.StudioUI.refreshLocale === 'function') MD3E.StudioUI.refreshLocale();
        if (MD3E.LyricEngine && typeof MD3E.LyricEngine.refreshLocale === 'function') MD3E.LyricEngine.refreshLocale();
        if (MD3E.MotionEngine && typeof MD3E.MotionEngine.refreshLocale === 'function') MD3E.MotionEngine.refreshLocale();
        remaining.splice(langIdx, 1);
        if (!remaining.length) return;
      }

      if (keysSubsetOf(remaining, KEY_GROUP_AURORA)) {
        applyBodyConfigFlags(cfg);
        MD3E.BgManager.applyVisualFilters(cfg);
        if (remaining.indexOf('playerCustomBg') !== -1 || remaining.indexOf('playerBgMode') !== -1) {
          var trCur = MD3E.CoverTracker.getState();
          MD3E.BgManager.syncPlayerStageBackground(trCur.highResCover, cfg, trCur.coverImgEl);
        }
        if (remaining.indexOf('bgAudioReactive') !== -1 && typeof MD3E.BgManager.syncAudioReactive === 'function') {
          MD3E.BgManager.syncAudioReactive(cfg);
        }
        MD3E.BgManager.syncAuroraAnimationState();
        MD3E.StudioUI.updatePreviewBox();
        return;
      }

      if (keysSubsetOf(remaining, KEY_GROUP_STAGE_LYRIC)) {
        applyBodyConfigFlags(cfg);
        if (MD3E.LyricEngine && typeof MD3E.LyricEngine.onStageOptionsChange === 'function') {
          MD3E.LyricEngine.onStageOptionsChange(cfg);
        }
        return;
      }

      if (keysSubsetOf(remaining, KEY_GROUP_MOTION)) {
        MD3E.MotionEngine.syncBodyClasses(cfg);
        return;
      }

      if (keysSubsetOf(remaining, KEY_GROUP_FLAGS)) {
        applyBodyConfigFlags(cfg);
        if (remaining.indexOf('floatingPlaybar') !== -1) {
          MD3E.MotionEngine.syncBodyClasses(cfg);
        }
        return;
      }

      if (keysSubsetOf(remaining, KEY_GROUP_WP)) {
        MD3E.BgManager.applyVisualFilters(cfg);
        MD3E.StudioUI.updatePreviewBox();
        return;
      }

      if (keysSubsetOf(remaining, KEY_GROUP_GLASS)) {
        applyBodyConfigFlags(cfg);
        if (lastAppliedPalette) {
          MD3E.ColorEngine.applyPalette(lastAppliedPalette, cfg);
        } else {
          applyPaletteOnly(cfg, MD3E.CoverTracker.getState());
        }
        MD3E.BgManager.applyVisualFilters(cfg);
        if (remaining.indexOf('glassQuality') !== -1 || remaining.indexOf('perfBoost') !== -1 ||
            remaining.indexOf('sidebarOpacity') !== -1 || remaining.indexOf('sidebarBrightness') !== -1 ||
            remaining.indexOf('sidebarCustomOpacity') !== -1) {
          MD3E.StudioUI.updatePreviewBox();
        }
        return;
      }

      if (remaining.indexOf('appleMusicPlayer') !== -1 || remaining.indexOf('vinylGlass') !== -1) {
        applyBodyConfigFlags(cfg);
        MD3E.MotionEngine.syncBodyClasses(cfg);
        MD3E.MotionEngine.syncAppleMusicPlayer(MD3E.CoverTracker.getState().highResCover);
        if (remaining.indexOf('vinylGlass') !== -1) {
          if (typeof MD3E.MotionEngine.syncPlaybarAndFab === 'function') MD3E.MotionEngine.syncPlaybarAndFab();
          if (MD3E.LyricEngine && typeof MD3E.LyricEngine.onVinylGlassChange === 'function') {
            MD3E.LyricEngine.onVinylGlassChange(cfg.vinylGlass);
          }
        }
      }

      scheduleApplyThemeState();
    });

    MD3E.MotionEngine.start();
    if (MD3E.LyricEngine) MD3E.LyricEngine.start();

    scheduleIdle(function () {
      MD3E.BgManager.initParallax();
      var curCfg = MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
      var tracker = MD3E.CoverTracker.getState();
      MD3E.BgManager.syncFromConfig(curCfg, tracker.highResCover);
      if (MD3E.ContextMenu) MD3E.ContextMenu.start();
      var flags = detectEcosystemFlags();
      MD3E.StudioUI.start(flags);
      var lateEcoTimer = setTimeout(detectEcosystemFlags, 1500);
      if (lateEcoTimer && typeof lateEcoTimer.unref === 'function') lateEcoTimer.unref();
    }, 180);

    function syncVisibilityState() {
      var isHidden = Boolean(document.hidden);
      toggleBodyClassIfNeeded('md3e-page-hidden', isHidden);
      if (!isHidden && MD3E.MotionEngine && typeof MD3E.MotionEngine.detectVinylOpen === 'function') {
        MD3E.MotionEngine.detectVinylOpen();
      }
      if (MD3E.LyricEngine && typeof MD3E.LyricEngine.onVisibilityChange === 'function') {
        MD3E.LyricEngine.onVisibilityChange(isHidden);
      }
      if (MD3E.BgManager && typeof MD3E.BgManager.syncAuroraAnimationState === 'function') {
        MD3E.BgManager.syncAuroraAnimationState();
      }
    }
    syncVisibilityState();
    document.addEventListener('visibilitychange', syncVisibilityState);

    function syncWindowFocusState() {
      var isUnfocused = typeof document.hasFocus === 'function' ? !document.hasFocus() : false;
      toggleBodyClassIfNeeded('md3e-window-unfocused', isUnfocused);
    }
    syncWindowFocusState();
    window.addEventListener('blur', function () {
      toggleBodyClassIfNeeded('md3e-window-unfocused', true);
      if (MD3E.BgManager && typeof MD3E.BgManager.onWindowFocusChange === 'function') {
        MD3E.BgManager.onWindowFocusChange(false);
      }
    }, { passive: true });
    window.addEventListener('focus', function () {
      toggleBodyClassIfNeeded('md3e-window-unfocused', false);
      if (MD3E.BgManager && typeof MD3E.BgManager.onWindowFocusChange === 'function') {
        MD3E.BgManager.onWindowFocusChange(true);
      }
      if (!document.hidden) {
        if (MD3E.MotionEngine && typeof MD3E.MotionEngine.detectVinylOpen === 'function') {
          MD3E.MotionEngine.detectVinylOpen();
        }
        if (MD3E.LyricEngine) {
          if (typeof MD3E.LyricEngine.onWindowFocus === 'function') {
            MD3E.LyricEngine.onWindowFocus();
          } else if (typeof MD3E.LyricEngine.onVisibilityChange === 'function') {
            MD3E.LyricEngine.onVisibilityChange(false);
          }
        }
      }
    }, { passive: true });

    setInterval(function () {
      if (document.hidden) return;
      var nextFlags = detectEcosystemFlags();
      MD3E.StudioUI.setConflictDetected(nextFlags.hasMaterialYouConflict);
    }, 24000);

    try {
      if (typeof plugin !== 'undefined' && plugin && typeof plugin.onConfig === 'function') {
        plugin.onConfig(function () {
          return MD3E.StudioUI.createQuickConfigView();
        });
      }
    } catch (e) {}

    window.__MD3E_GLASS__ = {
      version: "1.0.13",
      Config: MD3E.Config,
      I18n: MD3E.I18n,
      ColorEngine: MD3E.ColorEngine,
      BgManager: MD3E.BgManager,
      CoverTracker: MD3E.CoverTracker,
      MotionEngine: MD3E.MotionEngine,
      LyricEngine: MD3E.LyricEngine,
      ContextMenu: MD3E.ContextMenu,
      StudioUI: MD3E.StudioUI,
      refresh: applyAllThemeState
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

})();
