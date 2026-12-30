(function (root) {
    // Blocks NetEase external telemetry/APM script loads and reporting beacons when enabled.
    var NS = (root.NcmTweaks = root.NcmTweaks || {});
    var settings = NS.settings;

    var BEACON_HOSTS = new Set([
        "apm.music.163.com",
        "netapm.music.163.com",
        "mam.netease.com",
        "crash.163.com",
        "ir.mail.163.com"
    ]);
    var CLIENTLOG_HOST_RE = /^clientlog[^.]*\.music\.163\.com$/;
    var NETEASE_HOST_RE = /(?:^|\.)(?:163\.com|126\.net|163yun\.com|netease\.com)$/;
    var SCRIPT_FILE_RE = /^(?:musicapm|desktopApmSdk|music-corona)[^/]*\.js$/i;
    var BEACON_PATH_RE = /(?:^|\/)(?:weapi|api)\/feedback\/(?:weblog|client\/log)(?:\/|$)|(?:^|\/)api\/clientlog\/(?:encrypt\/)?upload(?:\/|$)|(?:^|\/)bilog(?:\/|$)|(?:^|\/)api\/open\/event\/uploadEvents(?:\/|$)/i;

    var blockedCount = 0;
    var recentBlocked = [];

    function isEnabled() {
        return settings.value("blockTelemetry");
    }

    function extractUrl(input) {
        if (typeof input === "string") return input;
        if (input && typeof input.href === "string") return input.href;
        if (input && typeof input.url === "string") return input.url;
        return "";
    }

    function parseUrl(raw) {
        if (!raw) return null;
        try {
            return new URL(raw, (root.location && root.location.href) || "https://music.163.com/");
        } catch (err) {
            return null;
        }
    }

    function isNetEaseOrigin(parsed) {
        if (parsed.protocol === "orpheus:") return true;
        return NETEASE_HOST_RE.test(parsed.hostname.toLowerCase());
    }

    function isBlockedScriptUrl(raw) {
        var parsed = parseUrl(raw);
        if (!parsed || !isNetEaseOrigin(parsed)) return false;
        return SCRIPT_FILE_RE.test(parsed.pathname.slice(parsed.pathname.lastIndexOf("/") + 1));
    }

    function isBlockedBeaconUrl(raw) {
        var parsed = parseUrl(raw);
        if (!parsed) return false;
        var host = parsed.hostname.toLowerCase();
        if (BEACON_HOSTS.has(host) || CLIENTLOG_HOST_RE.test(host)) return true;
        if (!isNetEaseOrigin(parsed)) return false;
        return BEACON_PATH_RE.test(parsed.pathname || "");
    }

    function recordBlock(url) {
        blockedCount += 1;
        if (recentBlocked.length >= 20) recentBlocked.shift();
        recentBlocked.push(String(url));
    }

    function isTelemetryScript(node) {
        if (!node || node.tagName !== "SCRIPT") return false;
        var src = node.src || (node.getAttribute && node.getAttribute("src")) || "";
        return isBlockedScriptUrl(src);
    }

    function interceptNodeInsert(proto, method) {
        var orig = proto && proto[method];
        if (typeof orig !== "function") return;
        proto[method] = function (node) {
            if (isEnabled() && isTelemetryScript(node)) {
                recordBlock(node.src || node.getAttribute("src"));
                // dispatchEvent also invokes an assigned node.onload handler once.
                setTimeout(function () {
                    try {
                        node.dispatchEvent(new Event("load"));
                    } catch (err) {}
                }, 0);
                return node;
            }
            return orig.apply(this, arguments);
        };
    }

    function installXhr(proto) {
        var open = proto.open;
        var send = proto.send;
        var abort = proto.abort;
        var setHeader = proto.setRequestHeader;
        var blocked = new WeakMap();
        var fields = ["readyState", "status", "statusText", "responseURL", "responseText", "response"];

        function reset(xhr) {
            var request = blocked.get(xhr);
            if (!request) return;
            blocked.delete(xhr);
            if (request.timer) clearTimeout(request.timer);
            fields.forEach(function (key) { delete xhr[key]; });
            return request;
        }

        function expose(xhr, key, value) {
            Object.defineProperty(xhr, key, { configurable: true, value: value });
        }

        proto.open = function (method, url, asyncFlag) {
            reset(this);
            var raw = extractUrl(url);
            if (!isEnabled() || !isBlockedBeaconUrl(raw)) return open.apply(this, arguments);

            var parsed = parseUrl(raw);
            var resolved = parsed ? parsed.href : raw;
            // Reusing a real request for a blocked URL must cancel its pending network activity.
            abort.call(this);
            blocked.set(this, { url: resolved, async: arguments.length < 3 || asyncFlag !== false });
            expose(this, "readyState", 1);
            this.dispatchEvent(new Event("readystatechange"));
        };

        proto.setRequestHeader = function () {
            if (!blocked.has(this)) return setHeader.apply(this, arguments);
        };

        proto.abort = function () {
            var request = reset(this);
            if (!request) return abort.apply(this, arguments);
            if (request.timer) {
                this.dispatchEvent(new Event("abort"));
                if (!blocked.has(this) && this.readyState === 0) this.dispatchEvent(new Event("loadend"));
            }
        };

        proto.send = function () {
            var request = blocked.get(this);
            if (!request) return send.apply(this, arguments);
            if (request.sent) return;
            request.sent = true;
            recordBlock(request.url);
            var xhr = this;
            function finish() {
                request.timer = 0;
                expose(xhr, "readyState", 4);
                expose(xhr, "status", 200);
                expose(xhr, "statusText", "OK");
                expose(xhr, "responseURL", request.url);
                expose(xhr, "responseText", "{}");
                expose(xhr, "response", xhr.responseType === "json" ? {} : "{}");
                // A handler can abort or open another request on this same object.
                for (var type of ["readystatechange", "load", "loadend"]) {
                    if (blocked.get(xhr) !== request) break;
                    xhr.dispatchEvent(new Event(type));
                }
            }
            if (request.async) request.timer = setTimeout(finish, 0);
            else finish();
        };
    }

    function install() {
        // Take over script URL matching and block recording inside the early <head> hook when present.
        root.__ncmTweaksMatchScript = isBlockedScriptUrl;
        root.__ncmTweaksRecordBlock = recordBlock;
        if (!root.__ncmTweaksEarlyHook) {
            [root.HTMLHeadElement, root.HTMLBodyElement, root.HTMLHtmlElement].forEach(function (Ctor) {
                if (!Ctor || !Ctor.prototype) return;
                interceptNodeInsert(Ctor.prototype, "appendChild");
                interceptNodeInsert(Ctor.prototype, "insertBefore");
            });
        }

        if (navigator && typeof navigator.sendBeacon === "function") {
            var origBeacon = navigator.sendBeacon.bind(navigator);
            navigator.sendBeacon = function (url) {
                var raw = extractUrl(url);
                if (isEnabled() && isBlockedBeaconUrl(raw)) {
                    recordBlock(raw);
                    return true;
                }
                return origBeacon.apply(navigator, arguments);
            };
        }

        if (typeof root.fetch === "function") {
            var origFetch = root.fetch.bind(root);
            root.fetch = function (input) {
                var raw = extractUrl(input);
                if (isEnabled() && isBlockedBeaconUrl(raw)) {
                    recordBlock(raw);
                    return Promise.resolve(new Response("{}", {
                        status: 200,
                        headers: { "Content-Type": "application/json" }
                    }));
                }
                return origFetch.apply(root, arguments);
            };
        }

        if (root.XMLHttpRequest) installXhr(root.XMLHttpRequest.prototype);
    }

    NS.telemetry = {
        install: install,
        stats: function (native) {
            var early = Array.isArray(root.__ncmTweaksEarlyBlocked) ? root.__ncmTweaksEarlyBlocked : [];
            var earlyCount = typeof root.__ncmTweaksEarlyBlockedCount === "number"
                ? root.__ncmTweaksEarlyBlockedCount
                : early.length;
            return {
                blockedCount: blockedCount + earlyCount,
                nativeBlockedCount: native && native.ok ? native.biBlockedCount : null,
                nativeBiStorageBlockedCount: native && native.ok ? native.biStorageBlockedCount : null,
                nativeUploadBlockedCount: native && native.ok ? native.biUploadBlockedCount : null,
                nativeApmBlockedCount: native && native.ok ? native.apmBlockedCount : null,
                recent: early.concat(recentBlocked).slice(-20)
            };
        }
    };
})(window);
