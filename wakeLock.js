/**
 * Screen Wake Lock — mantém a tela ligada ENQUANTO uma rádio está tocando.
 * v3.0: o lock só é solicitado pelo player (request/release), não mais no load.
 * Exposto em window.RadioWakeLock.
 */
(function () {
    "use strict";

    let wakeLock = null;
    let wanted = false;
    let pending = false; // pedido em andamento: um segundo criaria uma trava órfã

    async function request() {
        wanted = true;
        if (!("wakeLock" in navigator) || wakeLock || pending) return;
        pending = true;
        try {
            const lock = await navigator.wakeLock.request("screen");
            if (!wanted) {
                // Parou enquanto o pedido estava no ar.
                lock.release().catch(() => {});
                return;
            }
            wakeLock = lock;
            lock.addEventListener("release", () => {
                if (wakeLock === lock) wakeLock = null;
            });
        } catch (err) {
            console.warn("Wake Lock indisponível:", err && err.message);
        } finally {
            pending = false;
        }
    }

    function release() {
        wanted = false;
        if (wakeLock) {
            wakeLock.release().catch(() => {});
            wakeLock = null;
        }
    }

    // Reobtém o lock ao voltar para a aba, se ainda estivermos tocando.
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && wanted && !wakeLock) request();
    });

    window.RadioWakeLock = { request, release };
})();
