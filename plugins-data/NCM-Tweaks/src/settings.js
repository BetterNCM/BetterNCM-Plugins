(function (root) {
    // Persistent settings store and bridge to the native plugin.
    var NS = (root.NcmTweaks = root.NcmTweaks || {});
    var STORAGE_KEY = "ncm-tweaks:settings";
    var VERSION = "0.4.3";

    var DEFAULT_LANG = (root.navigator && /^en/i.test(root.navigator.language || "")) ? "en" : "zh";

    var DEFAULTS = {
        lang: DEFAULT_LANG,
        fixLyricTiming: true,
        blockP2P: true,
        optimizePerf: true,
        optimizeStorage: true,
        blockTelemetry: true,
        blockPromoPopups: true,
        blockPushToasts: true,
        disableBarBlur: false,
        hideHomeBanners: false,
        hidePetIcon: false,
        cleanSidebar: false,
        hideSidebarPodcasts: true,
        hideSidebarFollowing: true,
        hideSidebarRoam: false,
        hideSidebarRedDots: true
    };

    var keys = Object.keys(DEFAULTS);
    var state = Object.assign({}, DEFAULTS);
    var listeners = [];

    function applyPatch(patch) {
        if (!patch || typeof patch !== "object") return false;
        var changed = false;
        keys.forEach(function (key) {
            var value = patch[key];
            var valid = key === "lang" ? value === "en" || value === "zh" : typeof value === "boolean";
            if (valid && value !== state[key]) {
                state[key] = value;
                changed = true;
            }
        });
        return changed;
    }

    try {
        applyPatch(JSON.parse(localStorage.getItem(STORAGE_KEY)));
    } catch (err) {
        // Storage may be unavailable or contain invalid JSON.
    }

    function clone() {
        return Object.assign({}, state);
    }

    function save() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        } catch (err) {
            // Ignore storage quota errors.
        }
    }

    function callNative(cmd) {
        try {
            var bridge = root.betterncm_native && root.betterncm_native.native_plugin;
            if (bridge && typeof bridge.call === "function") {
                var raw = bridge.call("ncm_tweaks.control", [cmd]);
                if (typeof raw === "string" && raw.charAt(0) === "{") {
                    return JSON.parse(raw);
                }
            }
        } catch (err) {
            // Native plugin not loaded or unavailable in this environment.
        }
        return null;
    }

    function disabledMask() {
        // Match FeatureBit in the native plugin.
        return (state.fixLyricTiming ? 0 : 1) |
            (state.blockTelemetry ? 0 : 2) |
            (state.blockPromoPopups ? 0 : 4) |
            (state.blockPushToasts ? 0 : 8) |
            (state.blockP2P ? 0 : 16) |
            (state.optimizePerf ? 0 : 32) |
            (state.optimizeStorage ? 0 : 64);
    }

    function syncNative() {
        return callNative("set:" + disabledMask());
    }

    function update(patch) {
        var before = disabledMask();
        if (!applyPatch(patch)) return;
        save();
        // Each native set persists the mask in the registry, even if it hasn't changed.
        if (before !== disabledMask()) syncNative();
        var snap = clone();
        listeners.slice().forEach(function (fn) {
            try { fn(snap); } catch (err) {}
        });
    }

    function onChange(fn) {
        listeners.push(fn);
        return function () {
            var idx = listeners.indexOf(fn);
            if (idx !== -1) listeners.splice(idx, 1);
        };
    }

    NS.settings = {
        version: VERSION,
        get: clone,
        value: function (k) { return state[k]; },
        update: update,
        onChange: onChange,
        nativeStatus: function () { return callNative("status"); },
        syncNative: syncNative
    };
})(window);
