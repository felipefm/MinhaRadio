/* Simula o que o teste não pode usar de verdade: áudio, rede, trava de tela.
   Roda antes dos scripts do app, dentro do iframe. Controlado por window.T. */
(function () {
    "use strict";
    const T = (window.T = {
        plays: [], // URLs que o player tentou tocar
        audio: {}, // url -> "ok" (padrão) | "fail" | "hang" | "blocked"
        routes: [], // [regex, (url, opts) => corpo | Response]
        fetches: [],
        locks: 0,
        beacons: [],
        errors: [],
        media: {}, // ações da Media Session
        speed: 1, // acelera setTimeout
        skew: 0 // adianta o relógio (ms)
    });
    window.addEventListener("error", (e) => T.errors.push(e.message));
    window.addEventListener("unhandledrejection", (e) => T.errors.push("promise: " + (e.reason && e.reason.message)));

    const realTimeout = window.setTimeout.bind(window);
    window.setTimeout = (fn, ms, ...a) => realTimeout(fn, (ms || 0) / T.speed, ...a);
    const realNow = Date.now.bind(Date);
    Date.now = () => realNow() + T.skew;

    // ---------- Áudio ----------
    const S = { src: "", paused: true, ended: false, error: null, time: 0, duration: Infinity, pending: null };
    T.state = S;
    const el = () => document.getElementById("audioPlayer");
    const fire = (n) => el().dispatchEvent(new Event(n));
    const err = (name) => new DOMException("simulado", name);
    function abort() {
        const p = S.pending;
        S.pending = null;
        if (p) p.reject(err("AbortError"));
    }
    function reset(src) {
        abort();
        Object.assign(S, { src, ended: false, error: null, time: 0, duration: /jellyfin|blob:/.test(src) ? 200 : Infinity });
    }
    const P = HTMLMediaElement.prototype;
    const prop = (name, get, set) => Object.defineProperty(P, name, { configurable: true, get, set: set || (() => {}) });
    prop("src", () => S.src, (v) => reset(String(v)));
    prop("paused", () => S.paused);
    prop("ended", () => S.ended);
    prop("error", () => S.error);
    prop("duration", () => S.duration);
    prop("currentTime", () => S.time, (v) => (S.time = v));
    P.load = function () {
        abort();
    };
    P.removeAttribute = function (n) {
        if (n === "src") reset("");
        else Element.prototype.removeAttribute.call(this, n);
    };
    P.pause = function () {
        if (S.paused) return;
        S.paused = true;
        abort();
        realTimeout(() => fire("pause"), 0);
    };
    P.play = function () {
        const mode = T.audio[S.src] || "ok";
        T.plays.push(S.src);
        if (mode === "blocked") return Promise.reject(err("NotAllowedError"));
        S.paused = false;
        S.ended = false;
        return new Promise((resolve, reject) => {
            const p = (S.pending = { resolve, reject });
            if (mode === "hang") return;
            realTimeout(() => {
                if (S.pending !== p) return;
                S.pending = null;
                if (mode === "fail") {
                    S.error = { code: 4, message: "simulado" };
                    fire("error");
                    reject(err("NotSupportedError"));
                    return;
                }
                fire("loadedmetadata");
                fire("playing");
                resolve();
            }, 5);
        });
    };
    T.connect = () => {
        // destrava um play() que estava em "hang"
        const p = S.pending;
        S.pending = null;
        fire("loadedmetadata");
        fire("playing");
        p.resolve();
    };
    T.drop = (kind, code) => {
        if (kind === "error") S.error = { code: code || 2, message: "simulado" };
        if (kind === "ended") {
            S.ended = S.paused = true;
            if (S.duration === Infinity) S.duration = 60; // o Chrome faz isso no fim do stream
        }
        fire(kind);
    };

    // ---------- Rede ----------
    window.fetch = async (url, opts = {}) => {
        url = String(url);
        T.fetches.push({ url, method: opts.method || "GET", body: opts.body });
        const r = T.routes.find(([re]) => re.test(url));
        if (!r) throw new TypeError("sem rede (simulado): " + url);
        const out = await r[1](url, opts);
        return out instanceof Response ? out : new Response(JSON.stringify(out));
    };
    T.routes.push([/radio-nowplaying/, () => ({ title: null })], [/radio-presence.*\/ping/, () => new Response(null, { status: 204 })]);
    navigator.sendBeacon = (url, body) => T.beacons.push({ url, body }) > 0;
    if (window.ServiceWorkerContainer) ServiceWorkerContainer.prototype.register = () => Promise.resolve();

    // ---------- Trava de tela, tela cheia, Media Session ----------
    Object.defineProperty(navigator, "wakeLock", {
        value: {
            request: () =>
                new Promise((ok) =>
                    realTimeout(() => {
                        T.locks++;
                        const l = new EventTarget();
                        let on = true;
                        l.release = async () => {
                            if (on) T.locks--;
                            on = false;
                            l.dispatchEvent(new Event("release"));
                        };
                        ok(l);
                    }, 5)
                )
        }
    });
    Element.prototype.requestFullscreen = () => Promise.reject(new Error("simulado"));
    if (window.MediaSession) MediaSession.prototype.setActionHandler = (a, f) => (T.media[a] = f);
})();
