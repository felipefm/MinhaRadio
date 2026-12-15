/* ============================================================
   Rádio Player Online — recentes e estatísticas
   Parte do app (ver "Mapa dos arquivos" no README). Os arquivos de js/
   compartilham o escopo global e são carregados em ordem pelo index.html.
   ============================================================ */
"use strict";

// ============================================================
// Recentes
// ============================================================
function loadRecents() {
    try {
        recents = JSON.parse(localStorage.getItem(LS.recents)) || [];
    } catch (_) {
        recents = [];
    }
    if (!Array.isArray(recents)) recents = [];
}

function recordRecent(station) {
    if (!station || !station.stationuuid) return;
    const entry = {
        stationuuid: station.stationuuid,
        name: station.name,
        url_resolved: station.url_resolved,
        url: station.url || "",
        favicon: station.favicon || "",
        country: station.country || "",
        codec: station.codec || "",
        bitrate: station.bitrate || "",
        playedAt: Date.now()
    };
    recents = recents.filter((r) => r.stationuuid !== station.stationuuid);
    recents.unshift(entry);
    recents = recents.slice(0, 25);
    try {
        localStorage.setItem(LS.recents, JSON.stringify(recents));
    } catch (_) {}
    renderRecents();
}

// ============================================================
// Estatísticas / Top
// ============================================================
async function showAnalytics(type) {
    currentAnalyticsTab = type;
    clicksTab.classList.toggle("is-active", type === "clicks");
    timeTab.classList.toggle("is-active", type === "time");
    if (!window.radioData) {
        emptyState(analyticsResults, "Estatísticas indisponíveis.");
        return;
    }
    try {
        const data =
            type === "clicks"
                ? await window.radioData.getTopByClicks(15)
                : await window.radioData.getTopByTime(15);
        if (!data.length) {
            emptyState(analyticsResults, "Sem dados ainda. Ouça algumas rádios!");
            return;
        }
        analyticsResults.innerHTML = "";
        data.forEach((s, i) => {
            const row = document.createElement("div");
            row.className = "analytics-item";
            const rank = document.createElement("span");
            rank.className = "analytics-rank";
            rank.textContent = i + 1 + ".";
            const nm = document.createElement("span");
            nm.className = "analytics-station-name";
            nm.textContent = s.name;
            const st = document.createElement("span");
            st.className = "analytics-stats";
            st.textContent =
                type === "clicks" ? `${s.clicks} clicks` : window.radioData.formatTime(s.totalTime || 0);
            row.append(rank, nm, st);
            analyticsResults.appendChild(row);
        });
    } catch (_) {
        emptyState(analyticsResults, "Erro ao carregar estatísticas.");
    }
}

async function updateTopRadios() {
    if (!window.radioData || !topRadiosButtons) return;
    try {
        const top = await window.radioData.getTopByTime(8);
        if (!top.length) {
            emptyState(topRadiosButtons, "Nenhuma rádio ouvida ainda.");
            return;
        }
        topRadiosButtons.innerHTML = "";
        top.forEach((r, i) => {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "top-radio-btn";
            b.dataset.stationuuid = r.stationId;
            b.textContent = `${i + 1}. ${r.name.length > 22 ? r.name.slice(0, 22) + "…" : r.name}`;
            b.title = `${r.name} · ${window.radioData.formatTime(r.totalTime || 0)}`;
            b.addEventListener("click", () =>
                playStream({
                    stationuuid: r.stationId,
                    name: r.name,
                    url_resolved: r.url,
                    favicon: "",
                    country: "",
                    codec: "",
                    bitrate: ""
                })
            );
            topRadiosButtons.appendChild(b);
        });
        markPlayingItems();
    } catch (_) {
        emptyState(topRadiosButtons, "Erro ao carregar.");
    }
}

