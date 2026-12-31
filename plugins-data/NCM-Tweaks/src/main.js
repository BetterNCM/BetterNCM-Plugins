(function (root) {
    if (root.__ncmTweaks) return;
    var NS = root.NcmTweaks;
    if (!NS || !NS.settings || !NS.telemetry || !NS.ui || !NS.panel) {
        console.error("[ncm-tweaks] modules missing, check manifest injects");
        return;
    }

    var settings = NS.settings;
    var telemetry = NS.telemetry;
    var ui = NS.ui;

    telemetry.install();
    settings.syncNative();

    var bootInit = root.__ncmTweaksBoot || {};
    var api = {
        version: settings.version,
        tier: root.__ncmTweaksTier || null,
        _hijackMain: false,
        _hijackMini: false,
        _cashierBlocked: bootInit._cashierBlocked || 0,
        _sendVipBlocked: bootInit._sendVipBlocked || 0,
        _appLogSuppressed: bootInit._appLogSuppressed || 0,
        _statisBlocked: bootInit._statisBlocked || 0,
        _apiBlocked: bootInit._apiBlocked || 0,
        _pmLazy: false,
        _pmHydrated: false,
        settings: settings.get,
        update: settings.update,
        onChange: settings.onChange,
        nativeStatus: settings.nativeStatus,
        debug: function () {
            var native = settings.nativeStatus();
            var boot = root.__ncmTweaksBoot || {};
            return {
                version: settings.version,
                tier: root.__ncmTweaksTier || null,
                settings: settings.get(),
                earlyBootstrap: root.__ncmTweaksEarlyHook === true,
                hijackMain: api._hijackMain,
                hijackMini: api._hijackMini,
                cashierBlocked: api._cashierBlocked,
                sendVipBlocked: api._sendVipBlocked,
                dawnSkipped: !!boot.dawn,
                logStackSkipped: !!boot.logStack,
                wapmFpsSkipped: !!boot.wapmFps,
                wapmUploadSkipped: !!boot.wapmUpload,
                appLogSuppressed: api._appLogSuppressed,
                statisBlocked: api._statisBlocked,
                apiBlocked: api._apiBlocked,
                pmLazy: api._pmLazy,
                pmHydrated: api._pmHydrated,
                native: native,
                telemetry: telemetry.stats(native)
            };
        }
    };

    var FLAG_KEYS = [
        "fixLyricTiming",
        "blockTelemetry",
        "blockPromoPopups",
        "blockPushToasts",
        "optimizePerf",
        "optimizeStorage",
        "hideHomeBanners",
        "hidePetIcon"
    ];

    function syncFlags(s) {
        var early = root.__ncmTweaksEarly;
        FLAG_KEYS.forEach(function (key) {
            api[key] = s[key];
            if (early) early[key] = s[key];
        });
        api.hideFollowRedDot = s.cleanSidebar && (s.hideSidebarFollowing || s.hideSidebarRedDots);
        if (early) early.hideFollowRedDot = api.hideFollowRedDot;
        root.__ncmTweaksBlockTelemetry = s.blockTelemetry;
    }

    syncFlags(settings.get());
    root.__ncmTweaks = api;

    // BetterNCM mounts PluginMarket eagerly on boot even while its overlay is hidden;
    // defer ReactDOM.render and its network fetches until the overlay actually opens.
    function installLazyPluginMarket(plugins) {
        var pm = plugins && plugins.PluginMarket;
        if (!pm || !Array.isArray(pm.injects) || pm.injects.length === 0) return;
        pm.injects.forEach(function (inj) {
            if (!inj || inj.__ntLazyWrapped || inj.configViewElement) return;
            if (typeof inj._getConfigElement !== "function") return;
            inj.__ntLazyWrapped = true;
            var origGet = inj._getConfigElement;
            var placeholder = null;
            var realEl = null;
            var mounted = false;
            var observer = null;
            var mountObserver = null;

            function stopObservers() {
                if (observer) {
                    observer.disconnect();
                    observer = null;
                }
                if (mountObserver) {
                    mountObserver.disconnect();
                    mountObserver = null;
                }
                document.removeEventListener("click", onManagerClick, true);
            }

            function hydrate() {
                if (mounted) return realEl;
                mounted = true;
                api._pmHydrated = true;
                stopObservers();
                realEl = origGet.call(inj);
                if (realEl && placeholder && realEl !== placeholder) {
                    if (placeholder.parentNode) {
                        placeholder.parentNode.replaceChild(realEl, placeholder);
                    }
                    if (inj.configViewElement === placeholder) {
                        inj.configViewElement = realEl;
                    }
                }
                placeholder = null;
                return realEl;
            }

            function onManagerClick(e) {
                if (e.target && e.target.closest && e.target.closest('[title="BetterNCM"]')) {
                    setTimeout(hydrate, 0);
                }
            }

            function watchManager(mgr) {
                if (mounted || !mgr || observer) return;
                if (mountObserver) {
                    mountObserver.disconnect();
                    mountObserver = null;
                }
                if (mgr.classList.contains("ncmm-show")) return hydrate();
                observer = new MutationObserver(function () {
                    if (mgr.classList.contains("ncmm-show")) hydrate();
                });
                observer.observe(mgr, { attributes: true, attributeFilter: ["class"] });
            }

            inj._getConfigElement = function () {
                if (mounted) return realEl;
                var mgr = document.querySelector("section.better-ncm-manager");
                if (!api.optimizePerf || (mgr && mgr.classList.contains("ncmm-show"))) {
                    return hydrate();
                }
                if (!placeholder) {
                    placeholder = document.createElement("div");
                    placeholder.setAttribute("data-nt-lazy-pm", "1");
                    api._pmLazy = true;
                    if (mgr) {
                        watchManager(mgr);
                    } else {
                        // BetterNCM may request the panel before inserting the manager.
                        document.addEventListener("click", onManagerClick, true);
                        var container = document.body || document.documentElement;
                        if (container) {
                            mountObserver = new MutationObserver(function () {
                                var found = document.querySelector("section.better-ncm-manager");
                                if (found) watchManager(found);
                            });
                            mountObserver.observe(container, { childList: true, subtree: true });
                        }
                    }
                }
                return placeholder;
            };
        });
    }

    settings.onChange(function (next) {
        syncFlags(next);
        ui.apply(next);
    });

    function applyUi() {
        ui.apply(settings.get());
    }
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", applyUi, { once: true });
    } else {
        applyUi();
    }

    installLazyPluginMarket(root.loadedPlugins);

    var host = (typeof plugin !== "undefined" && plugin) ||
        (root.loadedPlugins && root.loadedPlugins["ncm-tweaks"]);
    if (host && typeof host.onAllPluginsLoaded === "function") {
        host.onAllPluginsLoaded(function (plugins) {
            installLazyPluginMarket(plugins || root.loadedPlugins);
        });
    }
    if (host && typeof host.onConfig === "function") {
        // A panel keeps its settings listener even when BetterNCM detaches it;
        // refresh capability state on reopen in case late native install settled.
        var panel;
        host.onConfig(function () {
            if (!panel) panel = NS.panel.build(api);
            else if (typeof panel._ntRefreshCaps === "function") panel._ntRefreshCaps();
            return panel;
        });
    }
})(window);
