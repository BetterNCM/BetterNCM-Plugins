/**
 * fp3-ui.js — 配置面板与内嵌诊断
 *
 * 相对 0.1.x：
 *   - 旧版用两个永不停的 setInterval 刷新表格（面板关了也在跑）。
 *     v2 用单个 1s 心跳，且元素脱离文档后自动停止。
 *   - 增加 rack 链路可视化、ObjectURL 占用、.ncm 解密通道状态、日志环浏览。
 *   - 所有开关直接写 `fp3.config.v2`，即时生效（不需要重启插件）。
 *
 * License: GPL-3.0-or-later
 */
(function (g) {
    "use strict";

    if (g.FP3UI && g.FP3UI.version) return;

    var C = g.FP3Core;
    var B = g.FP3Bridge;
    var A = g.FP3Audio;
    if (!C || !B || !A) throw new Error("fp3-ui.js requires core/audio/bridge");

    var VERSION = "1.01";
    // GitHub 仓库地址（作者：FFlollipop）
    var REPO_URL = "https://github.com/FFlollipop/FrontendPlay3";
    var FEEDBACK_URL = REPO_URL + "/issues";
    var root = null;
    var timer = null;
    var refs = {};
    var eventUnsubs = [];

    var CSS = [
        ".fp3-root{--fp3-card:#fff;--fp3-text:#1c1f24;--fp3-muted:#6c7480;--fp3-line:#e5e8ee;--fp3-accent:#0b6cff;--fp3-accent-soft:#edf4ff;--fp3-ok:#1e7f4f;--fp3-warn:#9a6700;box-sizing:border-box;width:100%;max-width:760px;margin:auto;padding:clamp(14px,3vw,28px);display:grid;gap:18px;color:var(--fp3-text);font:14px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI','Microsoft YaHei',sans-serif;color-scheme:light;background:transparent}",
        ".fp3-root *{box-sizing:border-box}.fp3-root [hidden]{display:none!important}",
        ".fp3-hd{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;padding:2px 2px 0}.fp3-hd h2{margin:0;font-size:24px;font-weight:700;letter-spacing:-.02em;line-height:1.25;color:var(--fp3-text)}",
        ".fp3-version{display:inline-block;margin-left:8px;padding:2px 7px;border-radius:7px;background:#eef1f5;color:var(--fp3-muted);font:500 11px/1.4 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;vertical-align:middle;letter-spacing:0}",
        ".fp3-route{padding:5px 10px;border:1px solid #d8e4fb;border-radius:999px;background:var(--fp3-accent-soft);color:#0b5ed7;font-size:12px;font-weight:600;white-space:nowrap}",
        ".fp3-nav{display:flex;gap:3px;padding:4px;border-radius:12px;background:#eceef2}",
        ".fp3-nav button{flex:1;background:transparent;color:var(--fp3-muted);border:0;border-radius:9px;cursor:pointer;padding:8px 6px;font:inherit;font-size:13px;font-weight:500;transition:background .16s ease,color .16s ease,box-shadow .16s ease}",
        ".fp3-nav button:hover{color:var(--fp3-text);background:rgba(255,255,255,.55)}",
        ".fp3-nav button[aria-selected=true]{background:#fff;color:var(--fp3-text);font-weight:600;box-shadow:0 1px 2px rgba(16,24,40,.08),0 0 0 1px rgba(16,24,40,.04)}",
        ".fp3-page{display:grid;gap:12px;min-width:0}",
        ".fp3-sec{min-width:0;padding:0;border:0;border-radius:0;background:transparent;display:flex;flex-direction:column;gap:10px}",
        ".fp3-sec h3,.fp3-sec>summary{position:relative;margin:2px 0 0;padding-left:12px;font-size:15px;font-weight:650;color:var(--fp3-text);line-height:1.4}",
        ".fp3-sec h3:before,.fp3-sec>summary:before{content:'';position:absolute;left:0;top:3px;bottom:3px;width:3px;border-radius:2px;background:var(--fp3-accent)}",
        ".fp3-sec>summary{cursor:pointer;list-style:none;display:flex;align-items:center}",
        ".fp3-sec>summary::-webkit-details-marker{display:none}",
        ".fp3-sec>summary:after{content:'';width:6px;height:6px;margin-left:auto;border-right:1.5px solid var(--fp3-muted);border-bottom:1.5px solid var(--fp3-muted);transform:rotate(45deg);transition:transform .18s ease}",
        ".fp3-sec[open]>summary:after{transform:rotate(-135deg)}",
        ".fp3-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 14px;padding:14px 16px;border:1px solid var(--fp3-line);border-radius:14px;background:var(--fp3-card);box-shadow:0 1px 2px rgba(16,24,40,.03);transition:border-color .16s ease,box-shadow .16s ease}",
        ".fp3-row:hover{border-color:#d7dce6;box-shadow:0 2px 6px rgba(16,24,40,.05)}",
        ".fp3-ico{flex:none;width:26px;height:26px;display:flex;align-items:center;justify-content:center;color:#69717d}",
        ".fp3-ico svg{width:20px;height:20px;display:block;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}",
        ".fp3-copy{flex:1 1 180px;min-width:0;display:grid;gap:2px}",
        ".fp3-copy label{color:var(--fp3-text);font-weight:600;font-size:14px;line-height:1.45;cursor:pointer}",
        ".fp3-hint{font-size:12px;color:var(--fp3-muted);line-height:1.55;overflow-wrap:anywhere}",
        ".fp3-in,.fp3-btn{max-width:100%;min-height:36px;padding:7px 11px;border-radius:10px;border:1px solid #dfe3ea;background:#fff;color:var(--fp3-text);font:inherit;font-size:13px;transition:border-color .16s ease,box-shadow .16s ease,background .16s ease,color .16s ease}",
        ".fp3-in{outline:none}.fp3-in:hover{border-color:#cbd2dd}.fp3-in:focus{border-color:var(--fp3-accent);box-shadow:0 0 0 3px rgba(11,108,255,.12)}",
        ".fp3-in[type=number]{width:96px;text-align:right;font-variant-numeric:tabular-nums}",
        ".fp3-select,.fp3-sec select.fp3-in{appearance:none;-webkit-appearance:none;width:160px;padding-right:32px;cursor:pointer;background-image:url(\"data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2024%2024'%3E%3Cpath%20d='m6%209%206%206%206-6'%20fill='none'%20stroke='%236c7480'%20stroke-width='2'%20stroke-linecap='round'%20stroke-linejoin='round'/%3E%3C/svg%3E\");background-repeat:no-repeat;background-position:right 10px center;background-size:14px}",
        ".fp3-row>.fp3-in,.fp3-row>select,.fp3-row>input[type=checkbox],.fp3-row>.fp3-btn{margin-left:auto;flex:none}",
        ".fp3-btn{align-self:flex-start;font-size:13px;cursor:pointer;white-space:nowrap;font-weight:500}.fp3-btn:hover{background:#f4f6fa;border-color:#cbd2dd}.fp3-btn:active{transform:translateY(1px)}",
        ".fp3-btn[aria-pressed=true]{background:var(--fp3-accent-soft);border-color:#b9d0ff;color:#0b5ed7}",
        ".fp3-root :focus-visible{outline:2px solid var(--fp3-accent);outline-offset:2px}",
        ".fp3-row input[type=checkbox]{appearance:none;-webkit-appearance:none;position:relative;flex:none;width:46px;height:26px;margin:0;border:0;border-radius:999px;background:#d9dde4;cursor:pointer;box-shadow:inset 0 0 0 1px rgba(16,24,40,.06);transition:background .18s ease}",
        ".fp3-row input[type=checkbox]:before{content:'';position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(16,24,40,.25),0 0 0 .5px rgba(16,24,40,.06);transition:transform .18s ease}",
        ".fp3-row input[type=checkbox]:checked{background:var(--fp3-accent)}",
        ".fp3-row input[type=checkbox]:checked:before{transform:translateX(20px)}",
        ".fp3-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:12px 14px;border:1px solid var(--fp3-line);border-radius:14px;background:var(--fp3-card);box-shadow:0 1px 2px rgba(16,24,40,.03)}",
        ".fp3-actions .fp3-hint{flex:1 1 100%}",
        ".fp3-kv{display:grid;grid-template-columns:minmax(92px,26%) minmax(0,1fr);gap:0 14px;padding:4px 16px;border:1px solid var(--fp3-line);border-radius:14px;background:var(--fp3-card);box-shadow:0 1px 2px rgba(16,24,40,.03);font-size:13px;line-height:1.55}",
        ".fp3-kv span{padding:9px 0;border-bottom:1px solid #eef1f5;overflow-wrap:anywhere}",
        ".fp3-kv span:nth-child(odd){color:var(--fp3-muted)}",
        ".fp3-kv span:nth-child(even){color:var(--fp3-text)}",
        ".fp3-kv span:nth-last-child(-n+2){border-bottom:0}",
        ".fp3-log{max-height:240px;overflow:auto;padding:12px 14px;border:1px solid var(--fp3-line);border-radius:12px;background:#f7f8fa;color:#4b5563;font:12px/1.65 Consolas,'Cascadia Mono',ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere}",
        ".fp3-log .e{color:#b42318}.fp3-log .w{color:#8a5a00}.fp3-log .i{color:#2f6f4f}",
        ".fp3-links{display:flex;justify-content:flex-end;align-items:center;gap:4px;flex-wrap:wrap;padding:0 2px}",
        ".fp3-link{min-height:26px;padding:3px 9px;border-color:transparent;background:transparent;color:var(--fp3-muted);font-size:12px}",
        ".fp3-link:hover{border-color:transparent;background:#eef1f5;color:var(--fp3-text)}",
        "@media (max-width:520px){.fp3-root{padding:14px;gap:14px}.fp3-hd h2{font-size:21px}.fp3-row{padding:12px 13px}.fp3-copy{flex-basis:150px}.fp3-in[type=number]{width:84px}.fp3-sec h3,.fp3-sec>summary{font-size:14px}}"
    ].join("\n");

    var SVG_ICONS = {
        volume: "<svg viewBox='0 0 24 24' aria-hidden='true' focusable='false'><path d='M4 10v4h4l5 4V6L8 10H4z'/><path d='M17 9a4 4 0 0 1 0 6'/></svg>",
        cache: "<svg viewBox='0 0 24 24' aria-hidden='true' focusable='false'><path d='M4 7h16'/><path d='M6 7l1 12h10l1-12'/><path d='M9 7V4h6v3'/></svg>",
        clock: "<svg viewBox='0 0 24 24' aria-hidden='true' focusable='false'><circle cx='12' cy='12' r='8'/><path d='M12 8v4l3 2'/></svg>",
        cpu: "<svg viewBox='0 0 24 24' aria-hidden='true' focusable='false'><rect x='6' y='6' width='12' height='12' rx='2'/><path d='M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4'/></svg>",
        shield: "<svg viewBox='0 0 24 24' aria-hidden='true' focusable='false'><path d='M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z'/><path d='M9 12l2 2 4-4'/></svg>",
        activity: "<svg viewBox='0 0 24 24' aria-hidden='true' focusable='false'><path d='M3 12h4l2-7 4 14 2-7h6'/></svg>",
        text: "<svg viewBox='0 0 24 24' aria-hidden='true' focusable='false'><path d='M5 6h14M5 12h9M5 18h12'/></svg>",
        layers: "<svg viewBox='0 0 24 24' aria-hidden='true' focusable='false'><path d='M12 3l9 5-9 5-9-5 9-5z'/><path d='M3 13l9 5 9-5'/></svg>",
        mirror: "<svg viewBox='0 0 24 24' aria-hidden='true' focusable='false'><path d='M12 3v18'/><path d='M8 7H4v10h4M16 7h4v10h-4'/></svg>",
        bug: "<svg viewBox='0 0 24 24' aria-hidden='true' focusable='false'><rect x='8' y='8' width='8' height='10' rx='4'/><path d='M12 8V5M9 5l1.5 3M15 5l-1.5 3M8 11H4M16 11h4M8 15H4M16 15h4M9 18l-2 2M15 18l2 2'/></svg>",
        info: "<svg viewBox='0 0 24 24' aria-hidden='true' focusable='false'><circle cx='12' cy='12' r='9'/><path d='M12 11v5M12 8h.01'/></svg>",
        restore: "<svg viewBox='0 0 24 24' aria-hidden='true' focusable='false'><path d='M4 4v6h6'/><path d='M5.5 14a7 7 0 1 0 1.5-7.5L4 10'/></svg>"
    };

    function iconFor(text) {
        if (text === "启用前端播放") return "volume";
        if (/NCM/.test(text)) return "cache";
        if (/进度刷新|停滞判定|等待歌词窗口/.test(text)) return "clock";
        if (/Worker|分片/.test(text)) return "cpu";
        if (/audioplayer\.stop|切歌时保护|自动恢复/.test(text)) return "shield";
        if (/镜像策略|镜像用低码率/.test(text)) return "layers";
        if (/^模式$/.test(text)) return "text";
        if (/调试日志/.test(text)) return "bug";
        if (/强制恢复|自检/.test(text)) return "restore";
        return "info";
    }

    function el(tag, css, text) {
        var n = document.createElement(tag);
        if (css) n.style.cssText = css;
        if (text != null) n.textContent = text;
        return n;
    }

    function styleOnce() {
        try {
            if (document.getElementById("fp3-style")) return;
            var s = document.createElement("style");
            s.id = "fp3-style";
            s.textContent = CSS;
            document.head.appendChild(s);
        } catch (e) { /* ignore */ }
    }

    var controlId = 0;
    function element(tag, cls, text) {
        var node = el(tag, null, text);
        node.className = cls;
        return node;
    }

    function openExternal(url) {
        try {
            if (g.betterncm && g.betterncm.ncm && typeof g.betterncm.ncm.openUrl === "function") {
                g.betterncm.ncm.openUrl(url);
                return;
            }
        } catch (e) { /* ignore */ }
        try { if (g.open) g.open(url, "_blank"); } catch (e2) { /* ignore */ }
    }

    function linkButton(label, url) {
        var b = element("button", "fp3-btn fp3-link", label);
        b.type = "button";
        b.title = url;
        b.onclick = function () { openExternal(url); };
        return b;
    }

    function row(labelText, control, hint) {
        var wrap = element("div", "fp3-row");
        var icon = element("div", "fp3-ico");
        var iconName = iconFor(labelText);
        if (SVG_ICONS[iconName]) icon.innerHTML = SVG_ICONS[iconName];
        wrap.appendChild(icon);
        var copy = element("div", "fp3-copy");
        var label = el("label", null, labelText);
        control.id = "fp3-setting-" + (++controlId);
        label.htmlFor = control.id;
        copy.appendChild(label);
        if (hint) {
            var description = element("div", "fp3-hint", hint);
            description.id = control.id + "-hint";
            control.setAttribute("aria-describedby", description.id);
            copy.appendChild(description);
        }
        wrap.appendChild(copy);
        wrap.appendChild(control);
        return wrap;
    }

    function checkbox(path, labelText, hint, onChange) {
        var cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = !!C.cfgGet(path, false);
        cb.onchange = function () {
            C.cfgSet(path, cb.checked);
            if (onChange) onChange(cb.checked);
            updateStatusRows();
        };
        return row(labelText, cb, hint);
    }

    function kvGrid() {
        return element("div", "fp3-kv");
    }

    function fillKv(grid, pairs) {
        grid.innerHTML = "";
        for (var i = 0; i < pairs.length; i++) {
            var k = el("span", null, pairs[i][0]);
            var v = el("span", null, String(pairs[i][1]));
            grid.appendChild(k);
            grid.appendChild(v);
        }
    }

    function build() {
        styleOnce();
        var wrap = el("div", null);
        wrap.className = "fp3-root";

        // ---- header ----
        var hd = element("div", "fp3-hd");
        var title = el("h2", null, "FrontendPlay3 设置");
        title.appendChild(element("span", "fp3-version", "v" + VERSION));
        hd.appendChild(title);
        refs.route = element("span", "fp3-route");
        hd.appendChild(refs.route);
        wrap.appendChild(hd);

        var nav = element("div", "fp3-nav");
        nav.setAttribute("role", "tablist");
        nav.setAttribute("aria-label", "FrontendPlay3 设置");
        wrap.appendChild(nav);
        var tabs = [], pages = [];
        function selectPage(index) {
            refs.page = index;
            tabs.forEach(function (tab, i) {
                tab.setAttribute("aria-selected", String(i === index));
                tab.tabIndex = i === index ? 0 : -1;
                pages[i].hidden = i !== index;
            });
            updateStatusRows();
            updateLog();
        }
        ["播放", "桌面歌词", "诊断"].forEach(function (name, i) {
            var tab = el("button", null, name);
            var page = element("div", "fp3-page");
            tab.type = "button";
            tab.id = "fp3-tab-" + i;
            page.id = "fp3-page-" + i;
            tab.setAttribute("role", "tab");
            tab.setAttribute("aria-controls", page.id);
            page.setAttribute("role", "tabpanel");
            page.setAttribute("aria-labelledby", tab.id);
            tab.onclick = function () { selectPage(i); };
            tab.onkeydown = function (event) {
                var next;
                switch (event.key) {
                    case "ArrowLeft": next = (i + tabs.length - 1) % tabs.length; break;
                    case "ArrowRight": next = (i + 1) % tabs.length; break;
                    case "Home": next = 0; break;
                    case "End": next = tabs.length - 1; break;
                    default: return;
                }
                event.preventDefault();
                selectPage(next);
                tabs[next].focus();
            };
            tabs.push(tab);
            pages.push(page);
            nav.appendChild(tab);
            wrap.appendChild(page);
        });

        // ---- 基本 ----
        var sec1 = el("div", null);
        sec1.className = "fp3-sec";
        sec1.appendChild(el("h3", null, "播放设置"));
        sec1.appendChild(checkbox("enabled", "启用前端播放", "启用后声音经 Web Audio 链路输出；杜比/MP4 与失败回退场景仍走原生播放器。禁用时不会接管播放器；若插件以禁用状态启动，之后重新开启建议重启网易云。", function (on) {
            B.setEnabled(on);
            updateStatusRows();
        }));
        sec1.appendChild(checkbox("disableNcmCache", "禁用 NCM 缓存", "开启时清空网易云自身的 .ncm 缓存。", function (on) {
            B.setNcmCacheDisabled(on);
        }));
        var ivInput = document.createElement("input");
        ivInput.type = "number";
        ivInput.min = "30";
        ivInput.max = "1000";
        ivInput.step = "10";
        ivInput.className = "fp3-in";
        ivInput.value = String(C.cfgGet("progressIntervalMs", 100));
        ivInput.onchange = function () {
            var v = Math.max(30, Math.min(1000, Number(ivInput.value) || 100));
            ivInput.value = String(v);
            C.cfgSet("progressIntervalMs", v);
            B.startProgressTimer(v);
        };
        sec1.appendChild(row("进度刷新间隔（毫秒）", ivInput, "可设为 30–1000 毫秒。间隔越短，进度更新越频繁。"));
        pages[0].appendChild(sec1);

        // ---- .ncm / 兼容 ----
        var sec2 = el("details", null);
        sec2.className = "fp3-sec";
        sec2.appendChild(el("summary", null, "高级播放设置"));
        sec2.appendChild(checkbox("ncm.worker", "Worker 解密 .ncm", "在后台解密本地 .ncm 文件，减少对界面响应的影响。"));
        sec2.appendChild(checkbox("ncm.chunkedFallback", "允许主线程分片解密", "Worker 不可用时的降级路径：每 4MB 让出一帧。"));
        sec2.appendChild(checkbox("stopIntercept", "接管 audioplayer.stop", "前端持有音频时 stop 不再透传原生，避免前端继续出声与状态机错位。"));
        sec2.appendChild(checkbox("seekGuard.enabled", "切歌时保护跳转位置", "忽略上一首的跳转请求；新曲目准备好后再应用等待中的跳转。"));
        pages[0].appendChild(sec2);

        // ---- 3.0.0：卡死自愈 ----
        var secW = el("div", null);
        secW.className = "fp3-sec";
        secW.appendChild(el("h3", null, "播放恢复"));
        secW.appendChild(checkbox("watchdog.enabled", "自动恢复卡住的播放", "检测到「应该在播却不前进」时依次尝试：恢复上下文 → 重载 → 重建播放器 → 回退原生。", function (on) {
            var wd = B.watchdog();
            if (!wd) return;
            if (on) wd.start(); else wd.stop();
        }));
        var stallInput = document.createElement("input");
        stallInput.type = "number";
        stallInput.min = "600";
        stallInput.max = "15000";
        stallInput.step = "100";
        stallInput.className = "fp3-in";
        stallInput.value = String(C.cfgGet("watchdog.stallMs", 2600));
        stallInput.onchange = function () {
            var v = Math.max(600, Math.min(15000, Number(stallInput.value) || 2600));
            stallInput.value = String(v);
            C.cfgSet("watchdog.stallMs", v);
        };
        secW.appendChild(row("停滞判定时间（毫秒）", stallInput, "低于 1500 容易把正常缓冲误判成卡死；默认 2600。"));

        var wdBtns = element("div", "fp3-actions");
        var bDiag = el("button", null, "立即自检一次");
        bDiag.className = "fp3-btn";
        bDiag.onclick = function () {
            var wd = B.watchdog();
            var res = wd ? wd.tick() : "no-watchdog";
            bDiag.textContent = "状态: " + res;
            setTimeout(function () { bDiag.textContent = "立即自检一次"; }, 1500);
            updateStatusRows();
        };
        var bForcePlay = el("button", null, "强制恢复播放");
        bForcePlay.className = "fp3-btn";
        refs.recoveryButton = bForcePlay;
        bForcePlay.onclick = function () {
            A.resumeContext("ui");
            var st = B.status();
            var ok = st.temporaryDisabled ? B.restoreFrontend("ui")
                : B.requestPlay(B.state.currentAudioPlayer, B.state.generation, "ui");
            bForcePlay.textContent = ok ? "已提交恢复" : "当前无法恢复";
            updateStatusRows();
            setTimeout(function () { bForcePlay.textContent = "强制恢复播放"; }, 1600);
        };
        wdBtns.appendChild(bDiag);
        wdBtns.appendChild(bForcePlay);
        secW.appendChild(wdBtns);


        // ---- 3.0.0：桌面歌词 ----
        var secL = el("div", null);
        secL.className = "fp3-sec";
        secL.appendChild(el("h3", null, "桌面歌词"));
        var lSel = document.createElement("select");
        lSel.className = "fp3-in fp3-select";
        var LY_MODES = [
            ["off", "关闭"],
            ["probe", "探测（只统计）"],
            ["mirror", "原生歌词（静音时钟）"]
        ];
        var curMode = C.cfgGet("lyrics.mode", "probe");
        for (var mi = 0; mi < LY_MODES.length; mi++) {
            var op = document.createElement("option");
            op.value = LY_MODES[mi][0];
            op.textContent = LY_MODES[mi][1];
            if (LY_MODES[mi][0] === curMode) op.selected = true;
            lSel.appendChild(op);
        }
        lSel.onchange = function () {
            var ly = B.lyrics();
            if (ly && ly.setMode) ly.setMode(lSel.value);
            else C.cfgSet("lyrics.mode", lSel.value);
            updateStatusRows();
        };
        secL.appendChild(row("模式", lSel,
            "探测：只统计命令、不改行为。原生歌词：优先用静音 WAV 时钟驱动原生播放器，"
            + "前端仍输出真实音频；写文件或原生加载失败时自动回退为原曲镜像。"
            + "首次安装默认只探测，不会写 WAV 或启动镜像，需要手动选择后才开启。"));

        // ---- 3.3.0：按需镜像（成本控制的核心） ----
        var mirrorSettings = element("div", "fp3-page");
        refs.mirrorSettings = mirrorSettings;
        secL.appendChild(mirrorSettings);
        var pSel = document.createElement("select");
        pSel.className = "fp3-in fp3-select";
        var POLS = [["on-demand", "按需（推荐）"], ["always", "始终镜像"]];
        var curPol = C.cfgGet("lyrics.mirrorPolicy", "on-demand");
        for (var pi = 0; pi < POLS.length; pi++) {
            var po = document.createElement("option");
            po.value = POLS[pi][0];
            po.textContent = POLS[pi][1];
            if (POLS[pi][0] === curPol) po.selected = true;
            pSel.appendChild(po);
        }
        pSel.onchange = function () {
            var ly = B.lyrics();
            if (ly && ly.setPolicy) ly.setPolicy(pSel.value);
            else C.cfgSet("lyrics.mirrorPolicy", pSel.value);
            updateStatusRows();
        };
        mirrorSettings.appendChild(row("镜像策略", pSel,
            "按需：只有桌面歌词窗口在用的时候才启动镜像，其余时刻完全停止。"
            + "始终：只要开启原生歌词就一直保持镜像。"));

        var lqBox = document.createElement("input");
        lqBox.type = "checkbox";
        lqBox.checked = C.cfgGet("lyrics.lowQuality", true) !== false;
        lqBox.onchange = function () {
            C.cfgSet("lyrics.lowQuality", lqBox.checked);
            updateStatusRows();
        };
        mirrorSettings.appendChild(row("回退镜像用低码率", lqBox,
            "仅在静音时钟失败、回退为原曲镜像时生效：尽量把音质降到 standard（客户端已把 URL 解析好时降不动，状态栏会标出是否生效）。"));

        // 无证据宽限期：从来没收到"歌词窗口在用"的证据时，保守镜像只维持这么久，
        // 到点就释放第二遍解码 —— 这是"既让歌词能用，又不长期双解码"的平衡点。
        var utInput = document.createElement("input");
        utInput.type = "number";
        utInput.min = "0";
        utInput.max = "600";
        utInput.step = "5";
        utInput.className = "fp3-in";
        utInput.value = String(Math.round(Number(C.cfgGet("lyrics.unknownTtlMs", 60000)) / 1000));
        utInput.onchange = function () {
            var sec = Math.max(0, Math.min(600, Number(utInput.value) || 0));
            utInput.value = String(sec);
            C.cfgSet("lyrics.unknownTtlMs", sec * 1000);
            updateStatusRows();
        };
        refs.lyUnknown = utInput;
        mirrorSettings.appendChild(row("等待歌词窗口（秒）", utInput,
            "一直没检测到歌词窗口时，最多先镜像这么久；到点自动停掉以省内存。0 = 不做这件事（一直保守镜像）。"));

        var lyBtns = element("div", "fp3-actions");
        var bPinOn = el("button", null, "强制镜像");
        bPinOn.className = "fp3-btn";
        var bPinOff = el("button", null, "停止镜像");
        bPinOff.className = "fp3-btn";
        var bPinAuto = el("button", null, "跟随自动");
        bPinAuto.className = "fp3-btn";
        var applyPin = function (v) {
            var ly = B.lyrics();
            if (ly && ly.pin) ly.pin(v);
            updateStatusRows();
        };
        bPinOn.onclick = function () { applyPin(true); };
        bPinOff.onclick = function () { applyPin(false); };
        bPinAuto.onclick = function () { applyPin(null); };
        refs.pinButtons = [bPinAuto, bPinOn, bPinOff];
        lyBtns.appendChild(bPinOn);
        lyBtns.appendChild(bPinOff);
        lyBtns.appendChild(bPinAuto);
        mirrorSettings.appendChild(lyBtns);

        var lyWin = element("div", "fp3-hint", "歌词窗口：等待证据");
        mirrorSettings.appendChild(lyWin);
        refs.lyWin = lyWin;

        // 3.1.0：自检——直接告诉你「原生到底有没有在推进度」
        var bLyTest = el("button", null, "桌面歌词自检");
        bLyTest.className = "fp3-btn";
        var lyHealth = element("div", "fp3-hint", "自检未运行");
        bLyTest.onclick = function () {
            var ly = B.lyrics();
            if (!ly || !ly.selfTest) {
                bLyTest.textContent = "lyrics 模块未加载";
                return;
            }
            var writeDone = Promise.resolve(false);
            var out = ly.selfTest(function (data) {
                try {
                    writeDone = C.writeDiag("fp3-lyrics-selftest.json", data, true, { manual: true });
                } catch (e) { writeDone = Promise.resolve(false); }
            });
            var h = out.health || {};
            var ev = h.nativeEvents || {};
            lyHealth.textContent = "判定：" + (out.hint || h.verdict || "?")
                + "（原生 load " + (ev.load || 0) + " / progress " + (ev.progress || 0)
                + " / playState " + (ev.playState || 0) + "）";
            lyHealth.style.color = h.ok ? "var(--fp3-ok)" : "var(--fp3-warn)";
            bLyTest.textContent = "已自检，等待写入…";
            writeDone.then(function (ok) {
                bLyTest.textContent = ok ? "已自检并写入 fp3-lyrics-selftest.json" : "自检完成，写入失败";
            }, function () { bLyTest.textContent = "自检完成，写入失败"; });
            setTimeout(function () { bLyTest.textContent = "桌面歌词自检"; }, 1800);
        };
        var bLyProbe = el("button", null, "导出歌词探测结果");
        bLyProbe.className = "fp3-btn";
        bLyProbe.onclick = function () {
            var ly = B.lyrics();
            var data = ly ? ly.probeSnapshot() : { error: "lyrics-bridge-not-loaded" };
            bLyProbe.disabled = true;
            bLyProbe.textContent = "导出中…";
            try {
                C.writeDiag("fp3-lyrics-probe.json", data, true, { manual: true }).then(function (ok) {
                    var st = C.diagStatus ? C.diagStatus().last : null;
                    bLyProbe.textContent = ok ? "已写入 " + ((st && st.path || "").split(/[\\/]/).pop() || "数据目录")
                        : "写入失败：" + ((st && st.error) || "unknown");
                    bLyProbe.disabled = false;
                    setTimeout(function () { bLyProbe.textContent = "导出歌词探测结果"; }, 2200);
                }, function (e) {
                    bLyProbe.textContent = "写入失败：" + (e && e.message || e);
                    bLyProbe.disabled = false;
                });
            } catch (e) {
                bLyProbe.textContent = "写入失败：" + (e && e.message || e);
                bLyProbe.disabled = false;
            }
        };
        var lyTools = element("div", "fp3-actions");
        lyTools.appendChild(bLyTest);
        lyTools.appendChild(bLyProbe);
        lyTools.appendChild(lyHealth);
        lyTools.appendChild(element("div", "fp3-hint",
            "导出文件包含歌词相关命令，可用于排查歌词停滞。"));
        secL.appendChild(lyTools);
        refs.lyHealth = lyHealth;
        refs.lyTest = bLyTest;
        pages[1].appendChild(secL);

        // ---- 状态 ----
        var sec3 = el("div", null);
        sec3.className = "fp3-sec";
        sec3.appendChild(el("h3", null, "运行状态"));
        var stGrid = kvGrid();
        sec3.appendChild(stGrid);
        refs.status = stGrid;
        pages[2].appendChild(sec3);
        pages[2].appendChild(secW);

        // ---- 诊断 ----
        var sec4 = el("div", null);
        sec4.className = "fp3-sec";
        sec4.appendChild(el("h3", null, "诊断"));
        sec4.appendChild(checkbox("debug", "调试日志", "在控制台显示详细的调试记录。"));
        sec4.appendChild(checkbox("diagnostics", "自动诊断落盘",
            "开启后在加载/出错等节点把诊断写到宿主数据目录；默认关闭。关闭时仍可手动导出文件。"));
        var diagInfo = element("div", "fp3-hint", "数据目录：" + (C.dataDir() || "未获取到宿主数据目录"));
        refs.diagInfo = diagInfo;
        sec4.appendChild(diagInfo);
        var logBox = el("div", null);
        logBox.className = "fp3-log";
        refs.log = logBox;
        sec4.appendChild(logBox);

        var btns = element("div", "fp3-actions");
        var bCopy = el("button", null, "复制诊断 JSON");
        bCopy.className = "fp3-btn";
        bCopy.onclick = async function () {
            var json = JSON.stringify({ bridge: B.status(), log: C.dumpLog() }, null, 2);
            try {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    await navigator.clipboard.writeText(json);
                } else {
                    var ta = document.createElement("textarea");
                    ta.value = json;
                    document.body.appendChild(ta);
                    ta.select();
                    var copied;
                    try { copied = document.execCommand("copy"); } finally { ta.remove(); }
                    if (!copied) throw new Error("copy failed");
                }
                bCopy.textContent = "已复制";
            } catch (e) { bCopy.textContent = "复制失败，可导出文件"; }
            setTimeout(function () { bCopy.textContent = "复制诊断 JSON"; }, 1600);
        };
        var bDump = el("button", null, "导出诊断到文件");
        bDump.className = "fp3-btn";
        bDump.onclick = function () {
            bDump.disabled = true;
            bDump.textContent = "导出中…";
            try {
                C.writeDiag("fp3-diagnostics.json", {
                    time: C.iso(),
                    bridge: B.status(),
                    log: C.dumpLog()
                }, true, { manual: true }).then(function (ok) {
                    var st = C.diagStatus ? C.diagStatus().last : null;
                    bDump.textContent = ok ? "已写入 " + ((st && st.path || "").split(/[\\/]/).pop() || "数据目录")
                        : "写入失败：" + ((st && st.error) || "unknown");
                    bDump.disabled = false;
                    setTimeout(function () { bDump.textContent = "导出诊断到文件"; }, 1800);
                }, function (e) {
                    bDump.textContent = "写入失败：" + (e && e.message || e);
                    bDump.disabled = false;
                });
            } catch (e) {
                bDump.textContent = "写入失败：" + (e && e.message || e);
                bDump.disabled = false;
            }
        };
        var bClear = el("button", null, "清空日志");
        bClear.className = "fp3-btn";
        bClear.onclick = function () { C.clearLog(); updateLog(); };
        btns.appendChild(bCopy);
        btns.appendChild(bDump);
        btns.appendChild(bClear);
        sec4.appendChild(btns);
        pages[2].appendChild(sec4);

        var links = element("div", "fp3-links");
        links.appendChild(linkButton("源码仓库", REPO_URL));
        links.appendChild(linkButton("问题反馈", FEEDBACK_URL));
        wrap.appendChild(links);

        selectPage(0);

        return wrap;
    }

    function updateStatusRows() {
        var s = B.status();
        var route = !s.enabled ? "插件已停用" : s.isDolbyAtm ? "杜比 / MP4 · 原生播放"
            : s.temporaryDisabled ? "原生回退" : s.hasPlayer ? "前端播放" : "等待播放";
        refs.route.textContent = route;
        if (refs.recoveryButton) refs.recoveryButton.textContent = s.canRestoreFrontend ? "恢复前端播放" : "强制恢复播放";
        if (refs.page === 1 && refs.lyWin) {
            try {
                var lys = s.lyrics || {};
                refs.mirrorSettings.hidden = C.cfgGet("lyrics.mode", "probe") !== "mirror";
                var clock = lys.clock || {};
                var pinned = (lys.window || {}).pinned;
                refs.pinButtons.forEach(function (button, index) {
                    button.setAttribute("aria-pressed", String(index === (pinned === true ? 1 : pinned === false ? 2 : 0)));
                });
                if (lys.mirrorReason) {
                    refs.lyWin.textContent = "歌词窗口：" + lys.mirrorReason
                        + (lys.mirroring ? (clock.enabled ? " · 静音时钟" : (clock.fallback ? " · 原曲镜像回退" : "")) : "")
                        + (lys.lowQualityApplied ? "（低码率已生效）" : "");
                }
            } catch (e) { /* ignore */ }
        }
        if (refs.page !== 2 || !refs.status) return;
        if (refs.diagInfo) {
            try {
                var ds = C.diagStatus ? C.diagStatus() : {};
                refs.diagInfo.textContent = "数据目录：" + (ds.dir || "未获取到宿主数据目录")
                    + " · 自动落盘：" + (ds.enabled ? "已开启" : "关闭")
                    + (ds.last && ds.last.error ? " · 最近写入：" + ds.last.error : "");
            } catch (e) { /* ignore */ }
        }
        var a = s.audio || {};
        var rack = (a.rack || []).join(" → ");
        var ly = s.lyrics || {};
        var lh = ly.health || {};
        var lev = lh.nativeEvents || {};
        var lyTxt;
        if (ly.mode === "mirror") {
            // 3.3.0：按需镜像下"没在镜像"是常态，要把原因显示出来，
            // 否则用户会以为歌词又坏了。
            var w = ly.window || {};
            var clock = ly.clock || {};
            var wTxt = w.pinned === true ? "手动开"
                : (w.pinned === false ? "手动关"
                    : (!w.seen ? "窗口状态未知" : (w.open ? "窗口在用" : "窗口已关")));
            var clockTxt = clock.enabled
                ? (clock.phase === "playing" ? "静音时钟播放中"
                    : "静音时钟" + (clock.phase === "loading" ? "加载中" : clock.phase === "ready" ? "已就绪" : "准备中"))
                : (clock.fallback ? "原曲镜像回退（" + clock.fallback + "）" : "原曲镜像中");
            lyTxt = (ly.mirroring ? clockTxt : "未镜像")
                + "（" + wTxt + "）"
                + (ly.mirroring
                    ? (lh.ok ? " 原生在推进" : " 原生未推进：" + (lh.verdict || "?")) + " L" + (lev.load || 0) + "/P" + (lev.progress || 0)
                    : "")
                + (clock.enabled && clock.seconds ? " · 时钟 " + clock.seconds + "s" : "")
                + (ly.lowQualityApplied ? " · 低码率" : "");
        } else {
            lyTxt = ly.mode || "probe";
        }
        var pairs = [
            ["插件版本", s.version],
            ["启用", s.enabled ? "是" : "否"],
            ["播放路径", !s.enabled ? "插件已停用" : s.isDolbyAtm ? "杜比 / MP4 · 原生播放（EQ 不生效）"
                : s.temporaryDisabled ? "原生回退（EQ 不生效）" : s.hasPlayer ? "前端播放" : "等待前端播放器"],
            ["当前曲目", (s.audioId && s.audioId[0]) || "-"],
            ["AudioContext", (a.contextState || "n/a") + (a.sampleRate ? " @" + a.sampleRate + "Hz" : "")],
            ["信号链", rack || "(未建立)"],
            ["播放器", s.hasPlayer ? ("已挂载 readyState=" + s.readyState) : "无"],
            ["桌面歌词", lyTxt],
            [".ncm Worker", s.ncm && s.ncm.workerAvailable ? "可用" : (s.ncm && s.ncm.workerBroken ? "不可用（已降级）" : "未初始化")],
            ["ObjectURL", (a.urls && a.urls.stats) ? (a.urls.stats.live + " 个 / " + Math.round(a.urls.stats.bytes / 1048576) + " MB") : "-"],
            ["rewire 次数", a.rewireCount != null ? a.rewireCount : "-"],
            ["错误", (a.lastRewireError || s.info.lastError || "无")]
        ];
        var snapshot = JSON.stringify(pairs);
        if (refs.statusSnapshot !== snapshot) {
            fillKv(refs.status, pairs);
            refs.statusSnapshot = snapshot;
        }
    }

    function updateLog() {
        if (refs.page !== 2 || !refs.log) return;
        var entries = C.dumpLog();
        var latest = entries[entries.length - 1] || null;
        if (refs.latestLog === latest) return;
        refs.latestLog = latest;
        var tail = entries.slice(-40);
        var html = "";
        for (var i = 0; i < tail.length; i++) {
            var e = tail[i];
            var cls = e.level === "error" ? "e" : (e.level === "warn" ? "w" : "i");
            var t = "";
            try { t = new Date(e.t).toTimeString().slice(0, 8); } catch (e2) { t = ""; }
            var line = t + " [" + e.level + "] " + e.msg;
            if (e.data !== undefined) {
                try { line += " " + (typeof e.data === "string" ? e.data : JSON.stringify(e.data)); } catch (e3) { /* ignore */ }
            }
            html += "<span class='" + cls + "'>" + escapeHtml(line) + "</span>\n";
        }
        refs.log.innerHTML = html || "暂无日志";
        refs.log.scrollTop = refs.log.scrollHeight;
    }

    function escapeHtml(s) {
        return String(s).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    }

    function tick() {
        if (!root) return;
        var attached = false;
        try { attached = !!(root.isConnected || document.body.contains(root)); } catch (e) { attached = true; }
        // BetterNCM 会在切换设置页时短暂移除插件 DOM；继续保留轻量心跳，
        // 重新挂回文档后下一次 tick 即可更新状态。
        if (!attached) return;
        updateStatusRows();
        updateLog();
    }

    function startTimer() {
        stopTimer();
        timer = setInterval(tick, 500);
        var events = ["playState", "buffering", "watchdogState", "nativeFallback", "frontendRestoreStarting", "frontendPlayerAttached", "enabledChanged"];
        for (var i = 0; i < events.length; i++) {
            eventUnsubs.push(C.on(events[i], tick));
        }
    }

    function stopTimer() {
        if (timer) { clearInterval(timer); timer = null; }
        while (eventUnsubs.length) {
            try { eventUnsubs.pop()(); } catch (e) { /* ignore */ }
        }
    }

    function mount(host) {
        stopTimer();
        if (!host) return null;
        host.innerHTML = "";
        refs = {};
        root = build();
        host.appendChild(root);
        startTimer();
        return root;
    }

    function destroy() {
        stopTimer();
        if (root && root.parentNode) {
            try { root.parentNode.removeChild(root); } catch (e) { /* ignore */ }
        }
        root = null;
        refs = {};
    }

    g.FP3UI = {
        version: VERSION,
        mount: mount,
        destroy: destroy,
        stopTimer: stopTimer
    };
})(typeof window !== "undefined" ? window : globalThis);
