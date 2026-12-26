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

    var api = {
        version: settings.version,
        _hijackMain: false,
        _hijackMini: false,
        _cashierBlocked: 0,
        _sendVipBlocked: 0,
        _appLogSuppressed: 0,
        _statisBlocked: 0,
        _apiBlocked: 0,
        _pmLazy: false,
        _pmHydrated: false,
        settings: settings.get,
        update: settings.update,
        onChange: settings.onChange,
        debug: function () {
            var native = settings.nativeStatus();
            var boot = root.__ncmTweaksBoot || {};
            return {
                version: settings.version,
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
        api.hideFollowRedDot = s.cleanSidebar && s.hideSidebarFollowing;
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
            var mounted = false;
            var observer = null;

            function hydrate() {
                if (mounted) return;
                mounted = true;
                api._pmHydrated = true;
                if (observer) {
                    observer.disconnect();
                    observer = null;
                }
                document.removeEventListener("click", onManagerClick, true);
                var real = origGet.call(inj);
                if (real && placeholder && real !== placeholder && placeholder.parentNode) {
                    placeholder.parentNode.replaceChild(real, placeholder);
                }
                placeholder = null;
                return real;
            }

            function onManagerClick(e) {
                if (e.target && e.target.closest && e.target.closest('[title="BetterNCM"]')) {
                    setTimeout(hydrate, 0);
                }
            }

            function watchManager(mgr) {
                if (mounted || !mgr) return;
                if (mgr.classList.contains("ncmm-show")) return hydrate();
                observer = new MutationObserver(function () {
                    if (mgr.classList.contains("ncmm-show")) hydrate();
                });
                observer.observe(mgr, { attributes: true, attributeFilter: ["class"] });
            }

            inj._getConfigElement = function () {
                if (mounted) return origGet.call(this);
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
                        requestAnimationFrame(function () {
                            watchManager(document.querySelector("section.better-ncm-manager"));
                        });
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
        // A panel keeps its settings listener even when BetterNCM detaches it.
        var panel;
        host.onConfig(function () {
            if (!panel) panel = NS.panel.build(api);
            return panel;
        });
    }
})(window);
