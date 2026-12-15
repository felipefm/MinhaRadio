/* ============================================================
   Rádio Player Online — inicialização
   Parte do app (ver "Mapa dos arquivos" no README). Os arquivos de js/
   compartilham o escopo global e são carregados em ordem pelo index.html.
   ============================================================ */
"use strict";

// ============================================================
// Init
// ============================================================
function initApp() {
    loadFavorites();
    loadRecents();
    initTheme();
    initTitleColor();
    restoreFilters();

    try {
        const v = parseFloat(localStorage.getItem(LS.volume));
        if (!isNaN(v)) audioPlayer.volume = Math.min(1, Math.max(0, v));
    } catch (_) {}

    wireEvents();
    wireMediaSession();
    renderJellyfinSetting();
    renderScreensaverSetting();
    initPresence();
    renderPresenceSetting();
    renderFavorites();
    renderRecents();
    updateVolumeUI();
    updatePlayButtons(false);
    emptyState(topRadiosButtons, "Nenhuma rádio ouvida ainda.");
    registerServiceWorker();

    // Aguarda o IndexedDB de estatísticas ficar pronto (radioData.js)
    let tries = 0;
    const waitStats = setInterval(() => {
        tries++;
        if (window.radioData && window.radioData.db) {
            clearInterval(waitStats);
            showAnalytics("clicks");
            updateTopRadios();
        } else if (tries > 25) {
            clearInterval(waitStats);
        }
    }, 400);
    setInterval(() => {
        if (window.radioData && window.radioData.db) updateTopRadios();
    }, 60000);
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initApp);
} else {
    initApp();
}
