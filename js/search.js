/* ============================================================
   Rádio Player Online — busca (Radio Browser) e tela de busca
   Parte do app (ver "Mapa dos arquivos" no README). Os arquivos de js/
   compartilham o escopo global e são carregados em ordem pelo index.html.
   ============================================================ */
"use strict";


// ============================================================
// Busca (API Radio Browser + filtros)
// ============================================================
function readFilters() {
    return {
        country: filterCountry ? filterCountry.value.trim() : "",
        tag: filterTag ? filterTag.value.trim() : "",
        language: filterLanguage ? filterLanguage.value.trim() : ""
    };
}
function persistFilters() {
    try {
        localStorage.setItem(LS.filters, JSON.stringify(readFilters()));
    } catch (_) {}
}
function restoreFilters() {
    try {
        const f = JSON.parse(localStorage.getItem(LS.filters)) || {};
        if (f.country && filterCountry) filterCountry.value = f.country;
        if (f.tag && filterTag) filterTag.value = f.tag;
        if (f.language && filterLanguage) filterLanguage.value = f.language;
        if (f.country || f.tag || f.language) setFiltersOpen(true);
    } catch (_) {}
}
function setFiltersOpen(open) {
    searchFilters.classList.toggle("hidden-section", !open);
    toggleFiltersButton.setAttribute("aria-expanded", String(open));
}

const SEARCH_TIMEOUT = 6000; // servidor que não responde nesse tempo: vai pro próximo

async function searchStations() {
    const term = searchInput.value.trim();
    const f = readFilters();
    persistFilters();

    if (!term && !f.country && !f.tag && !f.language) {
        emptyState(searchResults, "Digite um nome ou use os filtros avançados.");
        return;
    }
    emptyState(searchResults, "Buscando…");

    if (searchAbort) searchAbort.abort();
    const search = (searchAbort = new AbortController());

    const params = new URLSearchParams({
        limit: "40",
        hidebroken: "true",
        order: "clickcount",
        reverse: "true"
    });
    if (term) params.set("name", term);
    if (f.country) params.set("countrycode", f.country);
    if (f.tag) params.set("tag", f.tag.toLowerCase());
    if (f.language) params.set("language", f.language.toLowerCase());

    for (let i = 0; i < API_URLS.length; i++) {
        const attempt = new AbortController();
        const cancel = () => attempt.abort();
        search.signal.addEventListener("abort", cancel);
        const timer = setTimeout(cancel, SEARCH_TIMEOUT);
        try {
            const res = await fetch(`${API_URLS[i]}?${params.toString()}`, {
                headers: { Accept: "application/json" },
                signal: attempt.signal
            });
            if (!res.ok) throw new Error("HTTP " + res.status);
            const stations = await res.json();
            if (!Array.isArray(stations)) throw new Error("Resposta inválida");
            renderSearchResults(stations);
            return;
        } catch (err) {
            if (search.signal.aborted) return; // outra busca começou
            if (i === API_URLS.length - 1) {
                emptyState(searchResults, "Não foi possível buscar agora. Verifique a conexão e tente de novo.");
                showToast("Falha na busca: " + (err.name === "AbortError" ? "servidor sem resposta" : err.message), 4000);
            }
        } finally {
            clearTimeout(timer);
            search.signal.removeEventListener("abort", cancel);
        }
    }
}

// ============================================================
// Tela de busca
// ============================================================
function openSearch() {
    searchScreen.hidden = false;
    document.body.style.overflow = "hidden";
    pushOverlayState("search");
    // Só abre o teclado se ainda não há resultados pra ver.
    if (!searchResults.children.length) searchInput.focus();
}

function closeSearch(fromHistory) {
    if (searchScreen.hidden) return;
    searchScreen.hidden = true;
    document.body.style.overflow = "";
    searchInput.blur();
    if (!fromHistory) popOverlayState("search");
}
