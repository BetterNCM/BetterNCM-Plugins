(function (root) {
    var NS = (root.NcmTweaks = root.NcmTweaks || {});
    var panelUid = 0;

    var CSS = `
.ncm-tweaks-config {
    --nt-accent: var(--colorPrimary1, #ff3a3a);
    --nt-accent-soft: var(--colorPrimary8, rgba(255, 58, 58, 0.1));
    --nt-accent-halo: var(--colorPrimary7, rgba(255, 58, 58, 0.12));
    --nt-ink: var(--colorBlack1, #f1f2f5);
    --nt-muted: var(--colorBlack4, rgba(255, 255, 255, 0.7));
    --nt-surface: var(--colorBlack11, rgba(255, 255, 255, 0.06));
    --nt-hover: var(--colorBlack10, rgba(255, 255, 255, 0.1));
    --nt-pressed: var(--colorBlack9, rgba(255, 255, 255, 0.18));
    --nt-outline: var(--colorBlack5, rgba(255, 255, 255, 0.6));
    --nt-divider: var(--colorBlack10, rgba(255, 255, 255, 0.1));
    --nt-badge-border: var(--colorBlack9, rgba(255, 255, 255, 0.25));
    --nt-spring: cubic-bezier(0.38, 1.21, 0.22, 1);
    --nt-ease: cubic-bezier(0.2, 0, 0, 1);
    display: grid;
    gap: 16px;
    width: 100%;
    max-width: 1000px;
    padding: 2px 16px 20px 2px;
    color: var(--nt-ink);
}
.ncm-tweaks-config, .ncm-tweaks-config * { box-sizing: border-box; }
.ncm-tweaks-config .nt-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin: 0 2px;
}
.ncm-tweaks-config .nt-title {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    line-height: 24px;
}
.ncm-tweaks-config .nt-warn {
    padding: 10px 14px;
    border: 1px solid var(--nt-accent);
    border-radius: 12px;
    background: var(--nt-accent-soft);
    color: var(--nt-ink);
    font-size: 12.5px;
    line-height: 18px;
}
.ncm-tweaks-config .nt-warn[data-nt-warn="compat"] {
    border-color: var(--nt-divider);
    background: var(--nt-surface);
}
.ncm-tweaks-config .nt-warn[hidden] { display: none; }
.ncm-tweaks-config .nt-lang {
    display: inline-flex;
    padding: 2px;
    border-radius: 10px;
    background: var(--nt-surface);
    gap: 2px;
}
.ncm-tweaks-config .nt-lang button {
    min-width: 40px;
    height: 26px;
    padding: 0 10px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--nt-muted);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    line-height: 1;
    cursor: pointer;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
    transition: background-color 160ms var(--nt-ease), color 160ms var(--nt-ease);
}
.ncm-tweaks-config .nt-lang button[aria-pressed="true"] {
    background: var(--nt-accent);
    color: #fff;
}
@media (hover: hover) {
    .ncm-tweaks-config .nt-lang button[aria-pressed="false"]:hover {
        background: var(--nt-hover);
        color: var(--nt-ink);
    }
}
.ncm-tweaks-config .nt-lang button:focus-visible {
    outline: 2px solid transparent;
    box-shadow: 0 0 0 2px var(--colorBackground, #13131a), 0 0 0 4px var(--nt-ink);
}
.ncm-tweaks-config .nt-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 400px), 1fr));
    gap: 18px 16px;
    align-items: start;
}
.ncm-tweaks-config section { min-width: 0; }
.ncm-tweaks-config section.nt-span-2 { grid-column: 1 / -1; }
.ncm-tweaks-config .nt-heading {
    margin: 0 4px 6px;
    color: var(--nt-muted);
    font-size: 12.5px;
    font-weight: 600;
    line-height: 18px;
}
.ncm-tweaks-config .nt-group {
    display: grid;
    gap: 2px;
}
.ncm-tweaks-config .nt-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: 59px;
    padding: 10px 16px;
    border-radius: 4px;
    background: var(--nt-surface);
    cursor: pointer;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
    transition: background-color 160ms var(--nt-ease), border-radius 220ms var(--nt-spring);
}
.ncm-tweaks-config .nt-row:first-child {
    border-top-left-radius: 14px;
    border-top-right-radius: 14px;
}
.ncm-tweaks-config .nt-row:last-child,
.ncm-tweaks-config .nt-branch:last-child {
    border-bottom-left-radius: 14px;
    border-bottom-right-radius: 14px;
}
.ncm-tweaks-config .nt-branch {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    min-height: 59px;
    padding: 10px 16px;
    border-radius: 4px;
    background: var(--nt-surface);
    transition: opacity 160ms var(--nt-ease);
}
.ncm-tweaks-config .nt-branch[data-nt-disabled="1"] {
    opacity: 0.45;
}
.ncm-tweaks-config .nt-chip {
    display: inline-flex;
    align-items: center;
    height: 30px;
    padding: 0 12px;
    border: 1px solid var(--nt-divider);
    border-radius: 8px;
    background: transparent;
    color: var(--nt-muted);
    font: inherit;
    font-size: 12.5px;
    font-weight: 500;
    line-height: 1;
    cursor: pointer;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
    transition:
        background-color 160ms var(--nt-ease),
        border-color 160ms var(--nt-ease),
        color 160ms var(--nt-ease),
        transform 160ms var(--nt-spring);
}
.ncm-tweaks-config .nt-chip[aria-pressed="true"] {
    border-color: var(--nt-accent);
    background: var(--nt-accent-soft);
    color: var(--nt-ink);
}
.ncm-tweaks-config .nt-chip:disabled {
    cursor: not-allowed;
}
@media (hover: hover) {
    .ncm-tweaks-config .nt-chip:not(:disabled):hover {
        background: var(--nt-hover);
        color: var(--nt-ink);
    }
    .ncm-tweaks-config .nt-chip[aria-pressed="true"]:not(:disabled):hover {
        background: var(--nt-accent-halo);
    }
}
.ncm-tweaks-config .nt-chip:not(:disabled):active {
    transform: scale(0.96);
}
.ncm-tweaks-config .nt-chip:focus-visible {
    outline: 2px solid transparent;
    box-shadow: 0 0 0 2px var(--colorBackground, #13131a), 0 0 0 4px var(--nt-ink);
}
.ncm-tweaks-config .nt-text {
    display: grid;
    gap: 2px;
    min-width: 0;
}
.ncm-tweaks-config .nt-row[data-nt-cap="unavailable"] {
    cursor: not-allowed;
}
.ncm-tweaks-config .nt-row[data-nt-cap="unavailable"] .nt-label,
.ncm-tweaks-config .nt-row[data-nt-cap="unavailable"] .nt-desc,
.ncm-tweaks-config .nt-row[data-nt-cap="unavailable"] .nt-switch {
    opacity: 0.48;
}
.ncm-tweaks-config .nt-label-line {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
}
.ncm-tweaks-config .nt-label {
    font-size: 14px;
    font-weight: 500;
    line-height: 19px;
}
.ncm-tweaks-config .nt-badge {
    display: inline-flex;
    flex: none;
    align-items: center;
    height: 18px;
    padding: 0 6px;
    border: 1px solid var(--nt-badge-border);
    border-radius: 6px;
    background: transparent;
    color: var(--nt-muted);
    font-size: 11px;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
}
.ncm-tweaks-config .nt-badge[hidden] { display: none; }
.ncm-tweaks-config .nt-desc {
    color: var(--nt-muted);
    font-size: 12px;
    line-height: 17px;
}
.ncm-tweaks-config .nt-switch {
    position: relative;
    flex: none;
    width: 44px;
    height: 26px;
}
.ncm-tweaks-config .nt-switch input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: inherit;
}
.ncm-tweaks-config .nt-track {
    --nt-thumb-x: 11px;
    --nt-thumb-size: 12px;
    --nt-thumb-color: var(--nt-outline);
    --nt-halo: var(--nt-hover);
    position: absolute;
    inset: 0;
    border: 2px solid var(--nt-outline);
    border-radius: 999px;
    background: var(--nt-surface);
    pointer-events: none;
    transition: background-color 180ms var(--nt-ease), border-color 180ms var(--nt-ease);
}
.ncm-tweaks-config .nt-thumb {
    position: absolute;
    top: 50%;
    left: var(--nt-thumb-x);
    width: var(--nt-thumb-size);
    height: var(--nt-thumb-size);
    border-radius: 50%;
    background: var(--nt-thumb-color);
    transform: translate(-50%, -50%);
    transition:
        left 240ms var(--nt-spring),
        width 200ms var(--nt-spring),
        height 200ms var(--nt-spring),
        background-color 180ms var(--nt-ease);
}
.ncm-tweaks-config .nt-thumb::before {
    content: "";
    position: absolute;
    top: 50%;
    left: 50%;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    background: var(--nt-halo);
    opacity: 0;
    transform: translate(-50%, -50%) scale(0.8);
    transition: opacity 140ms var(--nt-ease), transform 180ms var(--nt-spring);
}
.ncm-tweaks-config input:checked + .nt-track {
    --nt-thumb-x: 29px;
    --nt-thumb-size: 18px;
    --nt-thumb-color: #fff;
    --nt-halo: var(--nt-accent-halo);
    border-color: var(--nt-accent);
    background: var(--nt-accent);
}
.ncm-tweaks-config input:focus-visible + .nt-track {
    outline: 2px solid transparent;
    box-shadow: 0 0 0 2px var(--colorBackground, #13131a), 0 0 0 4px var(--nt-ink);
}
.ncm-tweaks-config input:focus-visible + .nt-track .nt-thumb::before {
    opacity: 1;
    transform: translate(-50%, -50%) scale(1);
}
@media (hover: hover) {
    .ncm-tweaks-config .nt-row:not([data-nt-cap="unavailable"]):hover { background: var(--nt-hover); }
    .ncm-tweaks-config .nt-row:not([data-nt-cap="unavailable"]):hover .nt-thumb::before {
        opacity: 1;
        transform: translate(-50%, -50%) scale(1);
    }
    .ncm-tweaks-config .nt-row:not([data-nt-cap="unavailable"]):hover input:not(:checked) + .nt-track {
        --nt-thumb-color: var(--nt-ink);
    }
}
.ncm-tweaks-config .nt-row:not([data-nt-cap="unavailable"]):active {
    background: var(--nt-pressed);
    border-radius: 10px;
}
.ncm-tweaks-config .nt-row:not([data-nt-cap="unavailable"]):active .nt-track { --nt-thumb-size: 21px; }
.ncm-tweaks-config .nt-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin: 2px 4px 0;
    color: var(--nt-muted);
    font-size: 12px;
}
.ncm-tweaks-config .nt-links {
    display: inline-flex;
    align-items: center;
    gap: 12px;
}
.ncm-tweaks-config .nt-link {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--nt-muted);
    font: inherit;
    font-weight: 500;
    cursor: pointer;
    text-decoration: none;
    transition: color 160ms var(--nt-ease);
}
@media (hover: hover) {
    .ncm-tweaks-config .nt-link:hover { color: var(--nt-ink); text-decoration: underline; }
}
.ncm-tweaks-config .nt-link:focus-visible {
    outline: 2px solid var(--nt-ink);
    outline-offset: 2px;
    border-radius: 4px;
}
@media (prefers-reduced-motion: reduce) {
    .ncm-tweaks-config .nt-lang button,
    .ncm-tweaks-config .nt-row,
    .ncm-tweaks-config .nt-branch,
    .ncm-tweaks-config .nt-chip,
    .ncm-tweaks-config .nt-track,
    .ncm-tweaks-config .nt-thumb,
    .ncm-tweaks-config .nt-thumb::before { transition: none; }
}
@media (forced-colors: active) {
    .ncm-tweaks-config .nt-track {
        --nt-thumb-color: CanvasText;
        forced-color-adjust: none;
        border-color: CanvasText;
        background: Canvas;
    }
    .ncm-tweaks-config input:checked + .nt-track {
        --nt-thumb-color: HighlightText;
        border-color: Highlight;
        background: Highlight;
    }
    .ncm-tweaks-config .nt-chip[aria-pressed="true"],
    .ncm-tweaks-config .nt-lang button[aria-pressed="true"] {
        border-color: Highlight;
        background: Highlight;
        color: HighlightText;
    }
    .ncm-tweaks-config input:disabled + .nt-track {
        border-color: GrayText;
        --nt-thumb-color: GrayText;
    }
    .ncm-tweaks-config .nt-badge {
        border-color: CanvasText;
        background: Canvas;
        color: CanvasText;
    }
    .ncm-tweaks-config .nt-row[data-nt-cap="unavailable"] .nt-label,
    .ncm-tweaks-config .nt-row[data-nt-cap="unavailable"] .nt-desc,
    .ncm-tweaks-config .nt-row[data-nt-cap="unavailable"] .nt-switch {
        opacity: 1;
        color: GrayText;
    }
    .ncm-tweaks-config .nt-warn {
        border-color: Highlight;
        background: Canvas;
        color: CanvasText;
    }
    .ncm-tweaks-config .nt-thumb::before { display: none; }
    .ncm-tweaks-config input:focus-visible + .nt-track,
    .ncm-tweaks-config .nt-chip:focus-visible,
    .ncm-tweaks-config .nt-lang button:focus-visible { outline-color: Highlight; }
}
`;

    var TEXT = {
        en: {
            langGroup: "Language",
            branchGroup: "Items to hide",
            secPrivacy: "Privacy & popups",
            secInterface: "Interface",
            secPerformance: "Performance",
            secPlayback: "Playback & network",
            secSidebar: "Sidebar",
            blockTelemetry: ["Block telemetry", "Blocks trackers, usage logs, ad metrics, perf reports, and cleans share links (full effect on restart)."],
            blockPromoPopups: ["Block promo popups", "Stops VIP/ad popups, auto-renewal prompts, and 360 promos; manual checkout works (full effect on restart)."],
            blockPushToasts: ["Block desktop push toasts", "Drops daily song, immersive, and feature toasts; keeps Listen Together."],
            disableBarBlur: ["Remove Now Playing bar flash", "Disables Now Playing bar blur to stop flicker."],
            hideHomeBanners: ["Hide Home & Choice banners", "Hides promo banners on Home and Choice (revisit page after toggling)."],
            hidePetIcon: ["Hide Pet icon", "Hides the desktop pet button in the header (turning off needs restart)."],
            optimizePerf: ["Reduce CPU & render overhead", "Pauses idle animations, cuts scroll and tab-switch lag, mutes routine logs, throttles hidden windows (partly on restart)."],
            optimizeStorage: ["Optimize cache & database", "Sets only webdb.dat to WAL (synchronous=NORMAL) and caps request cache (DB mode switches/reverts on restart)."],
            fixLyricTiming: ["Fix lyric timing", "Syncs lyrics on play, seek, and app reopen."],
            blockP2P: ["Disable P2P upload", "Skips Xunlei P2P proxy to stream direct (on restart)."],
            cleanSidebar: ["Clean up sidebar", "Hides selected sidebar tabs and red notification dots."],
            hideSidebarPodcasts: "Podcasts",
            hideSidebarFollowing: "Following",
            hideSidebarRoam: "Roam",
            hideSidebarRedDots: "Red dots",
            unsupportedNotice: "This NetEase Cloud Music build is not supported yet. Native patches and hijacks are disabled automatically (UI tweaks and web-layer filters still apply).",
            compatNotice: "Compatibility mode (NCM 3.1.0 to 3.1.44): items marked Partial work fully on 3.1.45+.",
            noNativeNotice: "Native module (backend.dll) is not loaded. Native patches are unavailable (UI tweaks and web-layer filters still apply).",
            badgePartial: "Partial",
            badgeUnavailable: "Unavailable",
            descNoNative: "Web and hijack filters only (native module not loaded).",
            descNativePartial: "Web and hijack filters active (some native patches did not match this build).",
            descWebOnly: "Web and UI filters only on this NCM build.",
            descStorageCompat: "Sets webdb.dat to WAL on restart (request cache cap needs 3.1.45+).",
            descStorageNoWal: "Caps local request cache (webdb.dat WAL hook unavailable).",
            descPushCompat: "Drops desktop push toasts; keeps Listen Together (in-app reminders need 3.1.45+).",
            descPromoCompat: "Stops VIP, 360, and cashier popups (auto-renewal and extra ads need 3.1.45+).",
            descPromoCompatNoCooper: "Stops VIP and cashier popups (360 hook unavailable; auto-renewal and extra ads need 3.1.45+).",
            descPromoNative: "Stops native VIP and 360 promos (in-app promo filters need 3.1.15+).",
            descPromoNativeVip: "Stops native VIP upsell popups (in-app promo filters need 3.1.15+).",
            descTelemetryCompat: "Blocks trackers and native usage logs (share-link cleanup needs 3.1.45+).",
            descPerfCompat: "Pauses idle animations, mutes logs, and throttles hidden windows (scroll and tab-switch fixes need 3.1.45+).",
            descLyricWebOnly: "Removes lyric UI delay only (native audio timing hooks unavailable).",
            linkSource: "GitHub",
            linkIssues: "Report an issue"
        },
        zh: {
            langGroup: "界面语言",
            branchGroup: "要隐藏的项目",
            secPrivacy: "隐私与弹窗",
            secInterface: "界面",
            secPerformance: "性能优化",
            secPlayback: "播放与网络",
            secSidebar: "侧边栏",
            blockTelemetry: ["拦截遥测上报", "阻止网页追踪、使用统计、广告埋点与性能上报，并去除分享链接追踪参数（重启后完全生效）。"],
            blockPromoPopups: ["拦截推广弹窗", "屏蔽 VIP/广告弹窗、自动续费页与 360 推广，不影响手动开通（重启后完全生效）。"],
            blockPushToasts: ["拦截桌面推荐通知", "屏蔽日推、功能与沉浸式推荐通知，保留「一起听」邀请。"],
            disableBarBlur: ["修复播放页底栏闪烁", "关闭播放页底部毛玻璃效果以消除画面闪烁。"],
            hideHomeBanners: ["隐藏首页与精选页横幅", "隐藏首页与精选页推广横幅（切换后重新进入页面生效）。"],
            hidePetIcon: ["隐藏宠物图标", "隐藏顶部宠物入口（关闭后需重启恢复）。"],
            optimizePerf: ["降低后台与渲染开销", "暂停不可见待机动画、减轻切页与滚动卡顿、屏蔽冗余日志并恢复窗口遮挡休眠（部分需重启）。"],
            optimizeStorage: ["优化缓存与数据库", "仅对 webdb.dat 启用 WAL（synchronous=NORMAL）并限制本地接口缓存（数据库模式切换与恢复均需重启）。"],
            fixLyricTiming: ["修复歌词同步偏移", "修复播放、拖动进度条及重启后的歌词延迟与错位。"],
            blockP2P: ["禁用 P2P 后台上传", "跳过迅雷 P2P 代理改为直连曲库（需重启）。"],
            cleanSidebar: ["精简左侧边栏", "隐藏勾选的侧边栏入口与红点提醒。"],
            hideSidebarPodcasts: "播客",
            hideSidebarFollowing: "关注",
            hideSidebarRoam: "漫游",
            hideSidebarRedDots: "红点",
            unsupportedNotice: "当前网易云音乐版本尚未适配，原生补丁与劫持规则已自动停用（界面调整与网页层拦截仍生效）。",
            compatNotice: "兼容模式（网易云 3.1.0〜3.1.44）：标为「部分生效」的功能需 3.1.45+ 才完整生效。",
            noNativeNotice: "原生模块（backend.dll）未加载，原生补丁暂不可用（界面调整与网页层拦截仍生效）。",
            badgePartial: "部分生效",
            badgeUnavailable: "暂不可用",
            descNoNative: "仅网页与劫持规则生效（原生模块未加载）。",
            descNativePartial: "网页与劫持规则已生效（部分原生补丁未命中当前版本）。",
            descWebOnly: "当前版本仅网页与界面规则生效。",
            descStorageCompat: "重启后将 webdb.dat 设为 SQLite WAL 模式（本地接口缓存上限需 3.1.45+）。",
            descStorageNoWal: "限制本地接口缓存大小（webdb.dat WAL 补丁未命中）。",
            descPushCompat: "屏蔽桌面推荐通知，保留「一起听」（应用内推广提醒需 3.1.45+）。",
            descPromoCompat: "屏蔽 VIP、360 与收银台弹窗（自动续费与更多推广弹窗需 3.1.45+）。",
            descPromoCompatNoCooper: "屏蔽 VIP 与收银台弹窗（360 补丁未命中；自动续费与更多推广弹窗需 3.1.45+）。",
            descPromoNative: "屏蔽原生 VIP 与 360 推广（应用内推广弹窗需 3.1.15+）。",
            descPromoNativeVip: "屏蔽原生 VIP 推广弹窗（应用内推广弹窗需 3.1.15+）。",
            descTelemetryCompat: "拦截网页追踪与已匹配的原生日志（纯净分享链接需 3.1.45+）。",
            descPerfCompat: "暂停待机动画、屏蔽冗余日志并恢复遮挡休眠（滚动与切页优化需 3.1.45+）。",
            descLyricWebOnly: "仅移除界面歌词节流（原生音频时钟补丁未命中）。",
            linkSource: "GitHub",
            linkIssues: "问题反馈"
        }
    };

    // Match PatchBit in native/backend.cpp.
    var PATCH_AUDIO_STREAM = 0x0f;
    var PATCH_AUDIO_DS = 0x70;
    var PATCH_AUDIO_WASAPI = (1 << 7) | (1 << 8) | (1 << 24);
    var PATCH_BI_ANY = (1 << 9) | (1 << 11) | (1 << 12) | (1 << 13) | (1 << 17) | (1 << 18) | (1 << 22);
    var PATCH_SUBMIT_HINT = 1 << 10;
    var PATCH_COOPER360 = 1 << 14;
    var PATCH_P2P = 1 << 15;
    var PATCH_PERF_NATIVE = (1 << 16) | (1 << 20) | (1 << 21) | (1 << 23);
    var PATCH_WEBDB = 1 << 19;
    var PATCH_ALL = 0x1ffffff;

    function parseHostNcmVersion() {
        try {
            var fn = root.betterncm && root.betterncm.ncm && root.betterncm.ncm.getNCMVersion;
            if (typeof fn !== "function") return null;
            var m = String(fn() || "").match(/^(\d+)\.(\d+)\.(\d+)/);
            return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
        } catch (err) {
            return null;
        }
    }

    function computeCapabilities(native, tier, hostVer) {
        var verUnsupported = !!(hostVer && !(hostVer[0] === 3 && hostVer[1] === 1 && hostVer[2] <= 46));
        var verCompat = !!(hostVer && hostVer[0] === 3 && hostVer[1] === 1 && hostVer[2] < 45);
        var pending = !!(native && native.ok && !native.unsupportedVersion && native.mainReady === false);
        var missingNative = !native || native.ok === false;
        var mode = "full";
        if ((native && native.unsupportedVersion === true) || verUnsupported) {
            mode = "unsupported";
        } else if (missingNative) {
            mode = "noNative";
        } else if (tier === "compat" || verCompat) {
            mode = "compat";
        }

        var hasFullHijacks = mode !== "unsupported" && !verCompat && tier !== "compat";
        var hasCompatHijacks = mode !== "unsupported" && !hasFullHijacks;
        var hasCompatAppHijacks = hasCompatHijacks && !(hostVer && hostVer[0] === 3 && hostVer[1] === 1 && hostVer[2] < 15);
        var hasAppHijacks = hasFullHijacks || hasCompatAppHijacks;
        var hasMask = !!(native && native.ok && !native.unsupportedVersion && !pending && typeof native.patches === "number");
        var patches = hasMask ? (native.patches >>> 0) : ((mode === "unsupported" || missingNative) ? 0 : PATCH_ALL);
        var hasAudio = (patches & PATCH_AUDIO_STREAM) === PATCH_AUDIO_STREAM &&
            ((patches & PATCH_AUDIO_DS) === PATCH_AUDIO_DS || (patches & PATCH_AUDIO_WASAPI) === PATCH_AUDIO_WASAPI);
        var hasP2P = (patches & PATCH_P2P) !== 0;
        var hasWal = (patches & PATCH_WEBDB) !== 0;
        var hasAllPerfNative = (patches & PATCH_PERF_NATIVE) === PATCH_PERF_NATIVE;
        var hasNativeBi = (patches & PATCH_BI_ANY) !== 0;
        var hasHint = (patches & PATCH_SUBMIT_HINT) !== 0;
        var hasCooper = (patches & PATCH_COOPER360) !== 0;

        var items = {
            fixLyricTiming: hasAudio ? "full" : (hasAppHijacks ? "partial" : "unavailable"),
            blockP2P: hasP2P ? "full" : "unavailable",
            optimizeStorage: (hasWal && hasFullHijacks) ? "full" : ((hasWal || hasFullHijacks) ? "partial" : "unavailable"),
            optimizePerf: (hasFullHijacks && hasAllPerfNative) ? "full" : "partial",
            blockTelemetry: (hasFullHijacks && hasNativeBi) ? "full" : "partial",
            blockPromoPopups: (hasFullHijacks && hasHint && hasCooper) ? "full" : ((hasHint || hasCooper || hasAppHijacks) ? "partial" : "unavailable"),
            blockPushToasts: (hasFullHijacks && hasHint) ? "full" : ((hasHint || hasFullHijacks) ? "partial" : "unavailable"),
            disableBarBlur: "full",
            hideHomeBanners: "full",
            hidePetIcon: "full",
            cleanSidebar: "full"
        };

        var descOverrides = {};
        if (items.fixLyricTiming === "partial") {
            descOverrides.fixLyricTiming = "descLyricWebOnly";
        }
        if (items.optimizeStorage === "partial") {
            descOverrides.optimizeStorage = mode === "noNative" ? "descNoNative" : (hasWal ? "descStorageCompat" : "descStorageNoWal");
        }
        if (items.blockPushToasts === "partial") {
            descOverrides.blockPushToasts = mode === "noNative"
                ? "descNoNative"
                : (hasFullHijacks ? "descNativePartial" : "descPushCompat");
        }
        if (items.blockPromoPopups === "partial") {
            if (mode === "noNative") {
                descOverrides.blockPromoPopups = "descNoNative";
            } else if (hasFullHijacks) {
                descOverrides.blockPromoPopups = "descNativePartial";
            } else if (!hasHint && !hasCooper) {
                descOverrides.blockPromoPopups = "descWebOnly";
            } else if (!hasCompatAppHijacks) {
                descOverrides.blockPromoPopups = hasCooper ? "descPromoNative" : "descPromoNativeVip";
            } else {
                descOverrides.blockPromoPopups = hasCooper ? "descPromoCompat" : "descPromoCompatNoCooper";
            }
        }
        if (items.blockTelemetry === "partial") {
            descOverrides.blockTelemetry = mode === "unsupported"
                ? "descWebOnly"
                : (mode === "noNative" ? "descNoNative" : (hasFullHijacks ? "descNativePartial" : "descTelemetryCompat"));
        }
        if (items.optimizePerf === "partial") {
            descOverrides.optimizePerf = mode === "unsupported"
                ? "descWebOnly"
                : (mode === "noNative" ? "descNoNative" : (hasFullHijacks ? "descNativePartial" : "descPerfCompat"));
        }

        return {
            mode: mode,
            pending: pending,
            items: items,
            descOverrides: descOverrides
        };
    }

    var SECTIONS = [
        {
            titleKey: "secPrivacy",
            rows: [
                { key: "blockTelemetry" },
                { key: "blockPromoPopups" },
                { key: "blockPushToasts" }
            ]
        },
        {
            titleKey: "secInterface",
            rows: [
                { key: "disableBarBlur" },
                { key: "hideHomeBanners" },
                { key: "hidePetIcon" }
            ]
        },
        {
            titleKey: "secPerformance",
            rows: [
                { key: "optimizePerf" },
                { key: "optimizeStorage" }
            ]
        },
        {
            titleKey: "secPlayback",
            rows: [
                { key: "fixLyricTiming" },
                { key: "blockP2P" }
            ]
        },
        {
            titleKey: "secSidebar",
            span: 2,
            rows: [
                {
                    key: "cleanSidebar",
                    chips: [
                        "hideSidebarPodcasts",
                        "hideSidebarFollowing",
                        "hideSidebarRoam",
                        "hideSidebarRedDots"
                    ]
                }
            ]
        }
    ];

    function make(tag, cls, text) {
        var el = document.createElement(tag);
        if (cls) el.className = cls;
        if (text) el.textContent = text;
        return el;
    }

    var REPO_URL = "https://github.com/eepytofu/ncm-tweaks";
    var ISSUES_URL = REPO_URL + "/issues";

    function openExternal(url) {
        try {
            if (root.betterncm && root.betterncm.ncm && typeof root.betterncm.ncm.openUrl === "function") {
                root.betterncm.ncm.openUrl(url);
                return;
            }
        } catch (err) {}
        try { root.open(url, "_blank", "noopener"); } catch (err) {}
    }

    function stopSpace(event) {
        // NCM intercepts Space as a playback shortcut.
        if (event.key === " ") event.stopPropagation();
    }

    function switchRow(item, api, uid) {
        var row = make("label", "nt-row");
        var text = row.appendChild(make("span", "nt-text"));
        var labelLine = text.appendChild(make("span", "nt-label-line"));
        var title = labelLine.appendChild(make("span", "nt-label"));
        title.id = "nt-" + uid + "-label-" + item.key;

        var badge = labelLine.appendChild(make("span", "nt-badge"));
        badge.id = "nt-" + uid + "-badge-" + item.key;
        badge.hidden = true;

        var desc = text.appendChild(make("span", "nt-desc"));
        desc.id = "nt-" + uid + "-desc-" + item.key;

        var sw = row.appendChild(make("span", "nt-switch"));
        var input = sw.appendChild(make("input"));
        input.type = "checkbox";
        input.dataset.ntKey = item.key;
        input.setAttribute("role", "switch");
        input.setAttribute("aria-labelledby", title.id);
        input.setAttribute("aria-describedby", desc.id);

        var track = sw.appendChild(make("span", "nt-track"));
        track.setAttribute("aria-hidden", "true");
        track.appendChild(make("span", "nt-thumb"));

        input.onkeydown = stopSpace;
        input.onchange = function () {
            if (input.disabled) return;
            api.update({ [item.key]: input.checked });
        };
        return { el: row, input: input, title: title, badge: badge, desc: desc };
    }

    function chipBranch(parentKey, keys, api) {
        var bar = make("div", "nt-branch");
        bar.setAttribute("role", "group");
        var buttons = {};
        keys.forEach(function (key) {
            var btn = make("button", "nt-chip");
            btn.type = "button";
            btn.dataset.ntKey = key;
            btn.setAttribute("aria-pressed", "false");
            btn.onkeydown = stopSpace;
            btn.onclick = function () {
                if (btn.disabled) return;
                var next = btn.getAttribute("aria-pressed") !== "true";
                api.update({ [key]: next });
            };
            buttons[key] = btn;
            bar.appendChild(btn);
        });
        return { el: bar, parentKey: parentKey, buttons: buttons };
    }

    function build(api) {
        var uid = ++panelUid;
        var el = make("div", "ncm-tweaks-config");
        el.appendChild(make("style", null, CSS));

        var header = el.appendChild(make("div", "nt-header"));
        header.appendChild(make("h2", "nt-title", "NCM Tweaks"));

        var langGroup = header.appendChild(make("div", "nt-lang"));
        langGroup.setAttribute("role", "group");
        var langButtons = {};
        [
            { code: "zh", label: "中文" },
            { code: "en", label: "EN" }
        ].forEach(function (opt) {
            var btn = make("button", null, opt.label);
            btn.type = "button";
            btn.lang = opt.code === "zh" ? "zh-CN" : "en";
            btn.dataset.ntLang = opt.code;
            btn.setAttribute("aria-pressed", "false");
            btn.onkeydown = stopSpace;
            btn.onclick = function () {
                api.update({ lang: opt.code });
            };
            langButtons[opt.code] = btn;
            langGroup.appendChild(btn);
        });

        var warnBanner = el.appendChild(make("div", "nt-warn"));
        warnBanner.setAttribute("role", "status");
        var caps = computeCapabilities(
            typeof api.nativeStatus === "function" ? api.nativeStatus() : null,
            root.__ncmTweaksTier || api.tier || null,
            parseHostNcmVersion()
        );
        var pendingTimer = 0;
        var pendingTries = 0;
        var destroyed = false;

        var grid = el.appendChild(make("div", "nt-grid"));
        var headings = [];
        var rows = {};
        var branches = [];

        SECTIONS.forEach(function (sec, index) {
            var section = grid.appendChild(make("section", sec.span === 2 ? "nt-span-2" : null));
            var heading = section.appendChild(make("h3", "nt-heading"));
            heading.id = "nt-" + uid + "-section-" + index;
            section.setAttribute("aria-labelledby", heading.id);
            headings.push({ el: heading, key: sec.titleKey });

            var group = section.appendChild(make("div", "nt-group"));
            sec.rows.forEach(function (item) {
                var row = switchRow(item, api, uid);
                rows[item.key] = row;
                group.appendChild(row.el);
                if (item.chips) {
                    var branch = chipBranch(item.key, item.chips, api);
                    branches.push(branch);
                    group.appendChild(branch.el);
                }
            });
        });

        var footer = el.appendChild(make("div", "nt-footer"));
        footer.appendChild(make("span", null, "v" + api.version));
        var links = footer.appendChild(make("div", "nt-links"));
        var sourceLink = make("button", "nt-link");
        sourceLink.type = "button";
        sourceLink.dataset.ntLink = "source";
        sourceLink.onkeydown = stopSpace;
        sourceLink.onclick = function () { openExternal(REPO_URL); };
        links.appendChild(sourceLink);

        var issuesLink = make("button", "nt-link");
        issuesLink.type = "button";
        issuesLink.dataset.ntLink = "issues";
        issuesLink.onkeydown = stopSpace;
        issuesLink.onclick = function () { openExternal(ISSUES_URL); };
        links.appendChild(issuesLink);

        function applyCaps(t) {
            warnBanner.dataset.ntWarn = caps.mode === "compat" ? "compat" : "unsupported";
            warnBanner.hidden = caps.mode === "full";
            var nextNotice = caps.mode === "compat"
                ? t.compatNotice
                : (caps.mode === "noNative" ? t.noNativeNotice : t.unsupportedNotice);
            if (warnBanner.textContent !== nextNotice) warnBanner.textContent = nextNotice;
            Object.keys(rows).forEach(function (key) {
                var row = rows[key];
                var state = caps.items[key] || "full";
                var overrideKey = caps.descOverrides && caps.descOverrides[key];
                var nextDesc = (overrideKey && t[overrideKey]) ? t[overrideKey] : t[key][1];
                if (row.desc.textContent !== nextDesc) row.desc.textContent = nextDesc;
                row.el.dataset.ntCap = state;
                row.input.disabled = state === "unavailable";
                if (state === "partial") {
                    row.badge.textContent = t.badgePartial;
                    row.badge.hidden = false;
                    row.input.setAttribute("aria-describedby", row.desc.id + " " + row.badge.id);
                } else if (state === "unavailable") {
                    row.badge.textContent = t.badgeUnavailable;
                    row.badge.hidden = false;
                    row.input.setAttribute("aria-describedby", row.desc.id + " " + row.badge.id);
                } else {
                    row.badge.textContent = "";
                    row.badge.hidden = true;
                    row.input.setAttribute("aria-describedby", row.desc.id);
                }
            });
        }

        function refreshCaps(fromPoll) {
            if (destroyed) return;
            if (!fromPoll) pendingTries = 0;
            if (pendingTimer) {
                clearTimeout(pendingTimer);
                pendingTimer = 0;
            }
            caps = computeCapabilities(
                typeof api.nativeStatus === "function" ? api.nativeStatus() : null,
                root.__ncmTweaksTier || api.tier || null,
                parseHostNcmVersion()
            );
            var lang = (last && last.lang) || api.settings().lang;
            applyCaps(TEXT[lang] || TEXT.zh);
            // Retry up to ~11s to cover native lateInstallThread's 10s scan window.
            if (caps.pending && pendingTries < 45) {
                pendingTries++;
                pendingTimer = setTimeout(function () { refreshCaps(true); }, 250);
            }
        }

        function setLanguage(lang) {
            var t = TEXT[lang];
            el.lang = lang === "zh" ? "zh-CN" : "en";

            langGroup.setAttribute("aria-label", t.langGroup);
            Object.keys(langButtons).forEach(function (code) {
                langButtons[code].setAttribute("aria-pressed", code === lang ? "true" : "false");
            });

            headings.forEach(function (h) {
                h.el.textContent = t[h.key];
            });

            Object.keys(rows).forEach(function (key) {
                var row = rows[key];
                var pair = t[key];
                row.title.textContent = pair[0];
                row.desc.textContent = pair[1];
            });
            applyCaps(t);
            branches.forEach(function (branch) {
                branch.el.setAttribute("aria-label", t.branchGroup);
                Object.keys(branch.buttons).forEach(function (key) {
                    branch.buttons[key].textContent = t[key];
                });
            });
            sourceLink.textContent = t.linkSource;
            issuesLink.textContent = t.linkIssues;
        }

        var last;
        function paint(s) {
            if (!last || s.lang !== last.lang) setLanguage(s.lang);
            Object.keys(rows).forEach(function (key) {
                if (!last || s[key] !== last[key]) rows[key].input.checked = s[key];
            });
            branches.forEach(function (branch) {
                var enabled = s[branch.parentKey];
                branch.el.dataset.ntDisabled = enabled ? "0" : "1";
                Object.keys(branch.buttons).forEach(function (key) {
                    var btn = branch.buttons[key];
                    btn.disabled = !enabled;
                    btn.setAttribute("aria-pressed", s[key] ? "true" : "false");
                });
            });
            last = s;
        }

        paint(api.settings());
        if (caps.pending) refreshCaps();
        var unsub = api.onChange(paint);
        el._ntRefreshCaps = refreshCaps;
        el._ntDestroy = function () {
            destroyed = true;
            if (pendingTimer) {
                clearTimeout(pendingTimer);
                pendingTimer = 0;
            }
            if (typeof unsub === "function") unsub();
        };
        return el;
    }

    NS.panel = { build: build };
})(window);
