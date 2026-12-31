(function (root) {
    // Fixes BetterNCM's header alignment and overlay navigation, plus UI and sidebar cleanup toggles.
    var NS = (root.NcmTweaks = root.NcmTweaks || {});
    var STYLE_ID = "ncm-tweaks-style";

    var CSS = [
        // Avoid !important except where BetterNCM's own stylesheet forces gap:5px!important or user explicitly hides elements,
        // so NCM 3.x themes (MD3E-Expressive-Glass, MaterialYouThemeNCMv3) can override cleanly.
        "body [class^=IconBar_]{width:auto;gap:14px}",
        "body [class^=MiniModeIconBar_]{width:auto;align-items:center;gap:14px!important}",
        "body [class^=MiniModeIconBar_]>*:not(:last-child){margin-right:0}",
        "body [class^=WindowOpBarContainer_]{width:auto;align-items:center;gap:14px!important}",
        "body [class^=WindowOpBarContainer_]::before{content:\"\";width:1px;height:14px;background:var(--colorBlack9,rgba(255,255,255,.18));align-self:center}",
        "body [class^=MiniModeIconBar_]>[data-nt-bncm-wrap=\"1\"]{display:inline-flex;align-items:center;gap:14px;width:auto}",
        "body [data-nt-bncm-wrap=\"1\"] .cmd-badge-rightTop{left:18px;right:auto}",
        "body.ncm-tweaks-hide-pet [data-nt-role=\"pet\"]{display:none!important}",
        "body.ncm-tweaks-hide-home-banners [data-log*=\"PC_HOMEPAGE_BANNER_BLOCK\"]{display:none!important}",
        "body.ncm-tweaks-hide-podcasts #left_nav_audio,body.ncm-tweaks-hide-podcasts #left_nav_myAudio{display:none!important}",
        "body.ncm-tweaks-hide-following #left_nav_community{display:none!important}",
        "body.ncm-tweaks-hide-roam #left_nav_privateFm{display:none!important}",
        "body.ncm-tweaks-hide-sidebar-dots [data-testid=\"tid_left_scroll_container\"] .cmd-badge-dot{display:none!important}",
        "body.ncm-tweaks-no-bar-blur .vinyl-page-bar-wrapper,body.ncm-tweaks-no-bar-blur [class*=VinylPageBarWrapper_]{backdrop-filter:none;-webkit-backdrop-filter:none}",
        // Pause hidden Listen Together dots when not waiting so Chromium stops compositing at 60 FPS at idle.
        "body.ncm-tweaks-opt-perf [class*=VinylCoverContainer_]:not(.a-waiting):not(.z-waiting) .mask-waiting .d1,body.ncm-tweaks-opt-perf [class*=VinylCoverContainer_]:not(.a-waiting):not(.z-waiting) .mask-waiting .d2,body.ncm-tweaks-opt-perf [class*=VinylCoverContainer_]:not(.a-waiting):not(.z-waiting) .mask-waiting .d3,body.ncm-tweaks-opt-perf [class*=TogetherHeadContainer_]:not(.a-waiting):not(.z-waiting) .mask-waiting .d1,body.ncm-tweaks-opt-perf [class*=TogetherHeadContainer_]:not(.a-waiting):not(.z-waiting) .mask-waiting .d2,body.ncm-tweaks-opt-perf [class*=TogetherHeadContainer_]:not(.a-waiting):not(.z-waiting) .mask-waiting .d3,body.ncm-tweaks-opt-perf [class*=Container_].together-head:not(.a-waiting):not(.z-waiting) .mask-waiting .d1,body.ncm-tweaks-opt-perf [class*=Container_].together-head:not(.a-waiting):not(.z-waiting) .mask-waiting .d2,body.ncm-tweaks-opt-perf [class*=Container_].together-head:not(.a-waiting):not(.z-waiting) .mask-waiting .d3{animation-play-state:paused}",
        // Drop heavy backdrop-filter readbacks on tiny tags, opaque-surface buttons outside Vinyl, and no-op brightness(1) at rest.
        "body.ncm-tweaks-opt-perf .cmd-tag,body.ncm-tweaks-opt-perf [class*=TagWrapper_],body.ncm-tweaks-opt-perf [class*=StyledPlaylistCardTag_] .free,body.ncm-tweaks-opt-perf [class*=DurationContainer_] .duration-count,body.ncm-tweaks-opt-perf [class*=tagTypeStyle_][class*=tagTypeStyle_],body.ncm-tweaks-opt-perf .main-content-glass-mask .cmd-button-surface-dark,body.ncm-tweaks-opt-perf .cmd-portal .cmd-button-surface-dark,body.ncm-tweaks-opt-perf #page_pc_mini_bar .cmd-button-surface-dark{backdrop-filter:none;-webkit-backdrop-filter:none}",
        "body.ncm-tweaks-opt-perf .cmd-button:not(:hover):not(:active){filter:none}",
        // Skip layout/paint on off-screen unvirtualized comment cards in Vinyl's comment panel (leave CellMeasurer-virtualized pages visible).
        "body.ncm-tweaks-opt-perf [data-testid=\"tid_vinyl_commentarea\"] [class*=CommentCardWrapper_]{content-visibility:auto;contain-intrinsic-size:1px 108px}",
        // Match 3-row track carousel skeleton height to TrackCardWrapper (84px) so Home and Choice don't jump on scroll.
        "body [class*=trackListItemCls_]{grid-auto-rows:84px;align-items:center}",
        // Fix NCM's .new-home-style TrackCardWrapper shrinking .cover-img to 50px while leaving the inner img inline at 64px,
        // align hover mask radii and VoiceCardWrapper tapable height, and keep resized audiobook covers from squashing.
        "body .new-home-style [class*=TrackCardWrapper_] .tapable .card .cover .cover-img>img{width:100%!important;height:100%!important;object-fit:cover}",
        "body .new-home-style [class*=TrackCardWrapper_][class*=TrackCardWrapper_][class*=TrackCardWrapper_] .tapable .card .cover .cover-mask{border-radius:6px}",
        "body .new-home-style [class*=VoiceCardWrapper_][class*=VoiceCardWrapper_][class*=VoiceCardWrapper_] .tapable{height:72px}",
        "body .new-home-style [class*=VoiceCardWrapper_][class*=VoiceCardWrapper_][class*=VoiceCardWrapper_] .cover .cover-mask{border-radius:6px}",
        "body .new-home-style [class*=StyledCard_] .img{object-fit:cover}",
        // Skip off-hover backdrop-filter layers on card overlays (opacity:0 at rest) and pause scrolling titles while paused.
        "body.ncm-tweaks-opt-perf [class^=HoverMask_],body.ncm-tweaks-opt-perf [class*=\" HoverMask_\"]{backdrop-filter:none;-webkit-backdrop-filter:none}",
        "body.ncm-tweaks-opt-perf [class*=CardWrapper_]:hover [class^=HoverMask_],body.ncm-tweaks-opt-perf [class*=CardWrapper_]:hover [class*=\" HoverMask_\"]{backdrop-filter:blur(15px);-webkit-backdrop-filter:blur(15px)}",
        "body.ncm-tweaks-opt-perf.ncm-tweaks-paused [class*=MarqueeWrapper_] .marquee{animation-play-state:paused}"
    ].join("\n");

    var observedBar = null;
    var barObserver = null;
    var bootObs = null;
    var tagRaf = 0;
    var navHooked = false;
    var navHandler = null;
    var playStoreBound = false;
    var routerHistoryBound = false;
    var isPlaying = false;
    var offscreenEnabled = false;
    var offscreenCtrls = new Set();
    var offscreenTimers = [];
    var offscreenRaf = 0;

    function findScrollRoot(el) {
        var cur = el && el.parentElement;
        while (cur && cur !== document.body && cur !== document.documentElement) {
            var oy = root.getComputedStyle(cur).overflowY;
            if (oy === "auto" || oy === "scroll" || oy === "overlay") return cur;
            cur = cur.parentElement;
        }
        return null;
    }

    function revealSection(el) {
        if (!el || el.getAttribute("data-nt-offscreen") !== "1") return;
        el.style.removeProperty("content-visibility");
        el.style.removeProperty("contain-intrinsic-size");
        el.removeAttribute("data-nt-offscreen");
    }

    // Scoped strictly to Home and Choice Vertical Zones whose GridCarousel containerRef sits on the outer list itself
    // (Choice Featured/VIP/Playlist Plaza place carousel refs on child/descendant sections).
    var HOME_OFFSCREEN_SELECTOR = "#page_pc_home > .new-home-style, #page_pc_music_rcmd_zone.new-home-style > div";

    // Keep visible Home/Choice sections free of containment (so carousel arrows and theme shadows never clip)
    // and skip layout/style on off-screen sections so KeepAlive tab switches don't re-style the entire page.
    function attachHomeOffscreen(list) {
        if (!list || typeof IntersectionObserver !== "function") return;
        var scroller = findScrollRoot(list);
        if (list._ntOffscreen) {
            if (list._ntOffscreen.scroller === scroller && (!scroller || scroller.isConnected)) return;
            var prev = list._ntOffscreen;
            prev.io.disconnect();
            prev.mo.disconnect();
            offscreenCtrls.delete(prev);
            delete list._ntOffscreen;
        }
        var observed = new WeakSet();
        var pending = new Set();

        var io = new IntersectionObserver(function (entries) {
            if (!offscreenEnabled) return;
            if (scroller && !scroller.isConnected) return;
            for (var i = 0; i < entries.length; i++) {
                var ent = entries[i];
                var el = ent.target;
                // KeepAlive detaches the subtree while caching it, and BetterNCM's overlay hides the main pane with display:none;
                // preserve pre-detach/pre-overlay visibility in both cases so returning doesn't flash.
                if (!el.isConnected) {
                    pending.delete(el);
                    continue;
                }
                if (ent.rootBounds && (ent.rootBounds.width === 0 || ent.rootBounds.height === 0)) continue;
                if (ent.isIntersecting) {
                    pending.delete(el);
                    revealSection(el);
                } else if (el.getAttribute("data-nt-offscreen") !== "1") {
                    var h = Math.round(ent.boundingClientRect.height);
                    if (h >= 40 && el.style.display !== "none") {
                        pending.delete(el);
                        el.setAttribute("data-nt-offscreen", "1");
                        el.style.containIntrinsicSize = "1px " + h + "px";
                        el.style.contentVisibility = "hidden";
                    } else {
                        // Section mounted off-screen before its async content gave it height; re-probe on subsequent scans.
                        pending.add(el);
                    }
                }
            }
        }, { root: scroller, rootMargin: "400px 0px" });

        function observeChild(child) {
            if (!child || child.nodeType !== 1 || observed.has(child)) return;
            observed.add(child);
            io.observe(child);
        }

        for (var i = 0; i < list.children.length; i++) {
            observeChild(list.children[i]);
        }

        var mo = new MutationObserver(function (mutations) {
            for (var i = 0; i < mutations.length; i++) {
                var added = mutations[i].addedNodes;
                for (var j = 0; j < added.length; j++) {
                    observeChild(added[j]);
                }
            }
        });
        mo.observe(list, { childList: true });

        var ctrl = { list: list, scroller: scroller, io: io, mo: mo, pending: pending };
        list._ntOffscreen = ctrl;
        offscreenCtrls.add(ctrl);
    }

    function detachOffscreenCtrl(ctrl) {
        ctrl.io.disconnect();
        ctrl.mo.disconnect();
        if (ctrl.pending) ctrl.pending.clear();
        if (ctrl.list) delete ctrl.list._ntOffscreen;
        offscreenCtrls.delete(ctrl);
    }

    function revealAllOffscreen() {
        var hidden = document.querySelectorAll('[data-nt-offscreen="1"]');
        for (var i = 0; i < hidden.length; i++) {
            revealSection(hidden[i]);
        }
    }

    function scheduleRevealOffscreen() {
        clearHomeScanTimers();
        if (offscreenEnabled) return;
        revealAllOffscreen();
        offscreenRaf = requestAnimationFrame(function () {
            offscreenRaf = 0;
            if (!offscreenEnabled) revealAllOffscreen();
        });
        offscreenTimers.push(setTimeout(function () { if (!offscreenEnabled) revealAllOffscreen(); }, 250));
        offscreenTimers.push(setTimeout(function () { if (!offscreenEnabled) revealAllOffscreen(); }, 1000));
    }

    function scanHomeOffscreen() {
        if (!offscreenEnabled) return;
        offscreenCtrls.forEach(function (ctrl) {
            if (!ctrl.list || !ctrl.list.isConnected) {
                detachOffscreenCtrl(ctrl);
                return;
            }
            if (ctrl.pending && ctrl.pending.size) {
                ctrl.pending.forEach(function (el) {
                    if (!el.isConnected) {
                        ctrl.pending.delete(el);
                    } else if (el.getAttribute("data-nt-offscreen") !== "1") {
                        ctrl.io.unobserve(el);
                        ctrl.io.observe(el);
                    } else {
                        ctrl.pending.delete(el);
                    }
                });
            }
        });
        var lists = document.querySelectorAll(HOME_OFFSCREEN_SELECTOR);
        for (var i = 0; i < lists.length; i++) {
            attachHomeOffscreen(lists[i]);
        }
    }

    function clearHomeScanTimers() {
        if (offscreenRaf) {
            cancelAnimationFrame(offscreenRaf);
            offscreenRaf = 0;
        }
        while (offscreenTimers.length) {
            clearTimeout(offscreenTimers.pop());
        }
    }

    function scheduleHomeScan() {
        clearHomeScanTimers();
        if (!offscreenEnabled) return;
        scanHomeOffscreen();
        offscreenRaf = requestAnimationFrame(function () {
            offscreenRaf = 0;
            scanHomeOffscreen();
        });
        offscreenTimers.push(setTimeout(scanHomeOffscreen, 250));
        offscreenTimers.push(setTimeout(scanHomeOffscreen, 1000));
        offscreenTimers.push(setTimeout(scanHomeOffscreen, 2500));
        offscreenTimers.push(setTimeout(scanHomeOffscreen, 5000));
    }

    function teardownHomeOffscreen() {
        clearHomeScanTimers();
        offscreenCtrls.forEach(function (ctrl) {
            var children = ctrl.list && ctrl.list.children;
            if (children) {
                for (var i = 0; i < children.length; i++) {
                    revealSection(children[i]);
                }
            }
            detachOffscreenCtrl(ctrl);
        });
        revealAllOffscreen();
    }

    function closeBetterNcmOverlay() {
        var mgr = document.querySelector("section.better-ncm-manager.ncmm-show");
        if (!mgr) return;
        mgr.classList.remove("ncmm-show");
        var main = mgr.previousElementSibling;
        if (main && main.style && main.style.display === "none") {
            main.style.removeProperty("display");
        }
    }

    // BetterNCM only listens to hashchange, so NCM 3.x History API navigation leaves it stuck open.
    function hookNavigation() {
        if (navHooked) return;
        navHooked = true;
        function onNavigate() {
            closeBetterNcmOverlay();
            if (offscreenEnabled) scheduleHomeScan();
            else scheduleRevealOffscreen();
            if (observedBar && !observedBar.isConnected) {
                if (barObserver) {
                    barObserver.disconnect();
                    barObserver = null;
                }
                observedBar = null;
                watchUntilBarMounts();
            }
        }
        navHandler = onNavigate;
        if (root.history) {
            ["pushState", "replaceState"].forEach(function (method) {
                if (typeof root.history[method] !== "function") return;
                var orig = root.history[method];
                root.history[method] = function () {
                    var res = orig.apply(this, arguments);
                    onNavigate();
                    return res;
                };
            });
        }
        root.addEventListener("popstate", onNavigate);
        document.addEventListener("visibilitychange", function () {
            if (!document.hidden && offscreenEnabled) scheduleHomeScan();
        });
        document.addEventListener("click", function (e) {
            var target = e.target;
            if (!target || !target.closest) return;
            if (target.closest('[data-testid="tid_header_back_btn"],[data-testid="tid_left_scroll_container"],[id^="left_nav_"]')) {
                onNavigate();
            }
        }, true);
    }

    function ensureStyle() {
        if (!document.head || document.getElementById(STYLE_ID)) return;
        var style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = CSS;
        document.head.appendChild(style);
    }

    function setPlaying(next) {
        isPlaying = !!next;
        if (document.body) {
            // Fail open: only add ncm-tweaks-paused once Redux playback state is bound.
            document.body.classList.toggle("ncm-tweaks-paused", playStoreBound && !isPlaying);
        }
    }

    function bindAppContext() {
        if (playStoreBound && routerHistoryBound) return;
        try {
            var rootEl = document.getElementById("root");
            if (!rootEl) return;
            var key = Object.keys(rootEl).find(function (k) { return k.indexOf("__reactContainere$") === 0; });
            if (!key) return;
            // React 16 assigns __reactContainere$* once to the initial empty HostRoot and swaps stateNode.current on commits.
            var start = (rootEl[key] && rootEl[key].stateNode && rootEl[key].stateNode.current) || rootEl[key];
            // Bounded BFS over top-level providers under #root to bind Redux store and React Router's createMemoryHistory.
            var queue = [start];
            var visited = 0;
            while (queue.length && visited < 80 && (!playStoreBound || !routerHistoryBound)) {
                var fiber = queue.shift();
                visited++;
                var props = fiber && fiber.memoizedProps;
                if (!playStoreBound && props && props.store && typeof props.store.getState === "function" && typeof props.store.subscribe === "function") {
                    // Redux playingState: 2 = Playing, 1 = Pause, 0 = Stop, -1 = End.
                    playStoreBound = true;
                    var store = props.store;
                    var sync = function () {
                        var st = store.getState();
                        var next = !!(st && st.playing && st.playing.playingState === 2);
                        setPlaying(next);
                    };
                    sync();
                    store.subscribe(sync);
                }
                if (!routerHistoryBound && navHandler && props && props.history && typeof props.history.listen === "function") {
                    routerHistoryBound = true;
                    props.history.listen(navHandler);
                }
                if (fiber && fiber.child) queue.push(fiber.child);
                if (fiber && fiber.sibling) queue.push(fiber.sibling);
            }
        } catch (err) {}
    }

    // Tag header wrappers directly because CEF 91 lacks CSS :has().
    // Pet entry renders EggFlashWrap_ before first visit, PetEntryIconWrap_/mini-pet-noundeline while generating, and mini-pet after.
    var PET_SELECTOR = '[aria-label="mini-pet"],[aria-label="mini-pet-noundeline"],[class*="EggFlashWrap_"],[class*="PetEntryIconWrap_"]';

    function tagHeaderItems(bar) {
        if (!bar) return;
        var miniBar = bar.querySelector("[class^=MiniModeIconBar_]");
        if (!miniBar) return;

        for (var i = 0; i < miniBar.children.length; i++) {
            var child = miniBar.children[i];
            var isPet = child.matches(PET_SELECTOR) || !!child.querySelector(PET_SELECTOR);
            if (isPet) {
                if (child.getAttribute("data-nt-role") !== "pet") child.setAttribute("data-nt-role", "pet");
            } else if (child.hasAttribute("data-nt-role")) {
                child.removeAttribute("data-nt-role");
            }

            var hasBncm = !!child.querySelector('[title="BetterNCM"]');
            if (hasBncm) {
                if (child.getAttribute("data-nt-bncm-wrap") !== "1") child.setAttribute("data-nt-bncm-wrap", "1");
            } else if (child.hasAttribute("data-nt-bncm-wrap")) {
                child.removeAttribute("data-nt-bncm-wrap");
            }
        }
    }

    function bindBarObserver(bar) {
        if (!bar || bar === observedBar) return;
        if (barObserver) barObserver.disconnect();
        observedBar = bar;
        tagHeaderItems(bar);
        barObserver = new MutationObserver(function () {
            if (tagRaf) return;
            tagRaf = requestAnimationFrame(function () {
                tagRaf = 0;
                if (observedBar && observedBar.isConnected) tagHeaderItems(observedBar);
            });
        });
        // Scoped only to the top-right IconBar so playback and lyric ticks never trigger it.
        barObserver.observe(bar, { childList: true, subtree: true });
    }

    function watchUntilBarMounts() {
        if (observedBar && !observedBar.isConnected) {
            if (barObserver) {
                barObserver.disconnect();
                barObserver = null;
            }
            observedBar = null;
        }
        var bar = document.querySelector("[class^=IconBar_]");
        if (bar) {
            if (bootObs) {
                bootObs.disconnect();
                bootObs = null;
            }
            bindBarObserver(bar);
            bindAppContext();
            if (offscreenEnabled) scheduleHomeScan();
            return;
        }
        if (bootObs) return;
        bindAppContext();
        var rootNode = document.getElementById("page_pc_main_nav") || document.body || document.documentElement;
        if (!rootNode) return;
        bootObs = new MutationObserver(watchUntilBarMounts);
        bootObs.observe(rootNode, { childList: true, subtree: true });
    }

    function apply(s) {
        hookNavigation();
        ensureStyle();
        if (document.body) {
            var sidebarOn = !!s.cleanSidebar;
            document.body.classList.toggle("ncm-tweaks-paused", playStoreBound && !isPlaying);
            document.body.classList.toggle("ncm-tweaks-hide-pet", !!s.hidePetIcon);
            document.body.classList.toggle("ncm-tweaks-hide-home-banners", !!s.hideHomeBanners);
            document.body.classList.toggle("ncm-tweaks-hide-podcasts", sidebarOn && !!s.hideSidebarPodcasts);
            document.body.classList.toggle("ncm-tweaks-hide-following", sidebarOn && !!s.hideSidebarFollowing);
            document.body.classList.toggle("ncm-tweaks-hide-roam", sidebarOn && !!s.hideSidebarRoam);
            document.body.classList.toggle("ncm-tweaks-hide-sidebar-dots", sidebarOn && !!s.hideSidebarRedDots);
            document.body.classList.toggle("ncm-tweaks-no-bar-blur", !!s.disableBarBlur);
            document.body.classList.toggle("ncm-tweaks-opt-perf", !!s.optimizePerf);
        }
        var nextOffscreen = !!s.optimizePerf;
        if (nextOffscreen !== offscreenEnabled) {
            offscreenEnabled = nextOffscreen;
            if (offscreenEnabled) scheduleHomeScan();
            else teardownHomeOffscreen();
        } else if (offscreenEnabled) {
            scheduleHomeScan();
        }
        watchUntilBarMounts();
    }

    NS.ui = { apply: apply };
})(window);
