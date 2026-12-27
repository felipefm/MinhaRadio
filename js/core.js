/* ============================================================
   Rádio Player Online — base: refs do DOM, estado, utilidades, modais e histórico de telas
   Parte do app (ver "Mapa dos arquivos" no README). Os arquivos de js/
   compartilham o escopo global e são carregados em ordem pelo index.html.
   ============================================================ */
"use strict";

const $ = (id) => document.getElementById(id);

// ---------- Refs DOM ----------
const themeToggleButton = $("themeToggleButton");
const themeToggleButton2 = $("themeToggleButton2");
const settingsButton = $("settingsButton");
const settingsSheet = $("settingsSheet");
const titleColorChips = $("titleColorChips");

const searchOpenButton = $("searchOpenButton");
const searchCloseButton = $("searchCloseButton");
const searchScreen = $("searchScreen");
const searchInput = $("searchInput");
const searchButton = $("searchButton");
const toggleFiltersButton = $("toggleFiltersButton");
const searchFilters = $("searchFilters");
const filterCountry = $("filterCountry");
const filterTag = $("filterTag");
const filterLanguage = $("filterLanguage");
const clearFiltersButton = $("clearFiltersButton");
const searchResults = $("searchResults");

const manualName = $("manualName");
const manualUrl = $("manualUrl");
const manualAddButton = $("manualAddButton");

const manageCategoriesButton = $("manageCategoriesButton");
const favoritesList = $("favoritesList");
const exportFavoritesButton = $("exportFavoritesButton");
const importFavoritesButton = $("importFavoritesButton");
const importFile = $("importFile");

const recentsList = $("recentsList");
const clearRecentsButton = $("clearRecentsButton");

const topRadiosButtons = $("topRadiosButtons");
const topEditButton = $("topEditButton");
const clicksTab = $("clicksTab");
const timeTab = $("timeTab");
const analyticsResults = $("analyticsResults");
const exportAnalyticsButton = $("exportAnalyticsButton");
const clearAnalyticsButton = $("clearAnalyticsButton");

const installInstructions = $("installInstructions");
const installAppButton = $("installAppButton");

const playerBar = $("playerBar");
const playerPanel = $("playerPanel");
const playerExpandButton = $("playerExpandButton");
const nowPlaying = $("nowPlaying");
const nowPlayingSub = $("nowPlayingSub");
const nowPlayingArt = $("nowPlayingArt");
const playButton = $("playButton");
const stopButton = $("stopButton");
const audioPlayer = $("audioPlayer");
const muteButton = $("muteButton");
const volumeControl = $("volumeControl");
const volumeUp = $("volumeUp");
const volumeDown = $("volumeDown");
const volumeDisplay = $("volumeDisplay");
const sleepChips = $("sleepChips");
const sleepStatus = $("sleepStatus");

const toastNotification = $("toastNotification");
const toastMessage = $("toastMessage");
const toastAction = $("toastAction");
const modalRoot = $("modalRoot");

const carModeButton = $("carModeButton");
const carModeScreen = $("carModeScreen");
const carExitButton = $("carExitButton");
const carClock = $("carClock");
const carStatusLabel = $("carStatusLabel");
const carStationName = $("carStationName");
const carStationSub = $("carStationSub");
const carPlayButton = $("carPlayButton");
const carPrevButton = $("carPrevButton");
const carNextButton = $("carNextButton");
const carPresetGrid = $("carPresetGrid");
const carArt = $("carArt");
const carTrackInfo = $("carTrackInfo");

const libraryOpenButton = $("libraryOpenButton");
const libraryScreen = $("libraryScreen");
const libraryBackButton = $("libraryBackButton");
const libraryTitle = $("libraryTitle");
const libraryBody = libraryScreen.querySelector(".search-screen__body");
const libraryHome = $("libraryHome");
const librarySearchInput = $("librarySearchInput");
const librarySearchButton = $("librarySearchButton");
const libraryShuffleAllButton = $("libraryShuffleAllButton");
const libraryTabs = $("libraryTabs");
const libraryActions = $("libraryActions");
const libraryList = $("libraryList");
const libraryMoreButton = $("libraryMoreButton");
const jellyfinSetting = $("jellyfinSetting");
const screensaverSetting = $("screensaverSetting");
const presenceSetting = $("presenceSetting");
const screensaverButton = $("screensaverButton");
const carScreensaverButton = $("carScreensaverButton");
const queueRow = $("queueRow");
const queuePrevButton = $("queuePrevButton");
const queueStopButton = $("queueStopButton");
const queueStatus = $("queueStatus");
const trackSeek = $("trackSeek");
const trackElapsed = $("trackElapsed");
const trackDuration = $("trackDuration");
const trackFavButton = $("trackFavButton");
const carSeek = $("carSeek");
const carElapsed = $("carElapsed");
const carDuration = $("carDuration");
const carFavButton = $("carFavButton");
const carSourceTabs = $("carSourceTabs");
const carRadioPanel = $("carRadioPanel");
const carLibraryPanel = $("carLibraryPanel");
const carShuffleButton = $("carShuffleButton");
const carFavoritesButton = $("carFavoritesButton");
const carMixButton = $("carMixButton");
const carQueueTitle = $("carQueueTitle");
const carQueueList = $("carQueueList");

// ---------- Estado ----------
const LS = {
    fav: "radioFavorites",
    order: "categoryOrder",
    theme: "radioTheme",
    color: "radioTitleColor",
    recents: "radioRecents",
    filters: "radioSearchFilters",
    volume: "radioVolume",
    played: "radioJellyfinPlayed",
    screensaverStyle: "radioScreensaverStyle"
};

// Tentados em ordem. Lista oficial: https://all.api.radio-browser.info/json/servers
const API_URLS = [
    "https://de1.api.radio-browser.info/json/stations/search",
    "https://fi1.api.radio-browser.info/json/stations/search",
    "https://all.api.radio-browser.info/json/stations/search"
];

// URL do Worker de "tocando agora" (cloudflare-worker/nowplaying.js).
// Deixe em branco para desativar a exibição de capa/faixa no Modo Carro.
const NOWPLAYING_WORKER_URL = "https://radio-nowplaying.felipefm-suporte.workers.dev/";

// URL do Worker do contador de ouvintes (cloudflare-worker/presence).
// Em branco: o app não manda sinal nenhum e a seção some.
const PRESENCE_WORKER_URL = "https://radio-presence.felipefm-suporte.workers.dev";

let favorites = {};
let categoryOrder = [];
let recents = [];
const openCategories = new Set();

let currentStation = null;
// Última rádio tocada — o "play" vindo do volante/notificação retoma ela
// mesmo depois de um stop (que zera currentStation).
let lastStation = null;
let currentHls = null;
let playToken = 0;
let streamSettling = false;
let lastVolume = 1;
let isMuted = false;
let deferredPrompt = null;
let searchAbort = null;
let currentAnalyticsTab = "clicks";
let topRadios = []; // as que estão no "Top mais ouvidas"
let topEditing = false; // ✎ ligado: tocar numa rádio tira ela da lista
let dragData = null;

let sleepState = { deadline: 0, tickId: 0, fadeId: 0, minutes: 0 };

let carPresets = [];
let carClockTimer = 0;
let nowPlayingPollTimer = 0;
let nowPlayingToken = 0;

// Minha biblioteca (Jellyfin). Uma faixa toca pelo mesmo caminho de uma
// rádio: vira um objeto "estação" com kind: "track" (ver trackToStation).
// refill: quando a fila acaba, monta outra (aleatório/favoritas do
// Modo Carro, pra música não parar no meio da estrada).
let queue = { items: [], index: -1, refill: null, label: "" };
// Modo Carro: o que aparece no lugar dos presets ("radio" | "library").
let carSource = "radio";
let carLastKind = "";
let carQueueRendered = null;
let libStack = [];
let libToken = 0;
const libHomeCache = {};
let positionStateSet = false;
// Buffer da próxima faixa (ver schedulePrefetch) e a faixa que está
// tocando a partir da memória, pra liberar quando trocar.
let prefetch = null;
let playingBlobUrl = "";
// ❤ do Jellyfin por id de faixa — compartilhado entre listas, player e
// Modo Carro, pra que marcar num lugar apareça em todos.
const favState = new Map();
// Enquanto o dedo arrasta a barra de tempo, o timeupdate não mexe nela.
let seekDragging = false;

// ============================================================
// Utilidades
// ============================================================
let toastTimer;
// `action` (opcional): { label, onClick } — um botão dentro do aviso.
function showToast(message, ms = 3000, action = null) {
    if (!toastNotification || !toastMessage) return;
    toastMessage.textContent = message;
    toastNotification.classList.toggle("toast--action", !!action);
    toastAction.hidden = !action;
    toastAction.textContent = action ? action.label : "";
    toastAction.onclick = action
        ? (e) => {
              e.stopPropagation();
              clearTimeout(toastTimer);
              toastNotification.classList.remove("show");
              action.onClick();
          }
        : null;
    toastNotification.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastNotification.classList.remove("show"), ms);
}

function emptyState(container, message) {
    if (!container) return;
    container.innerHTML = "";
    const p = document.createElement("p");
    p.className = "empty-state";
    p.textContent = message;
    container.appendChild(p);
}

function downloadJson(obj, filename) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Em página HTTPS, converte http:// -> https:// (evita bloqueio de conteúdo misto)
function preferHttps(url) {
    return url && location.protocol === "https:" && url.startsWith("http://")
        ? "https://" + url.slice(7)
        : url;
}

function isTrack(st) {
    return !!st && st.kind === "track";
}

// Segunda linha do player/Modo Carro: detalhes da rádio, ou artista — álbum.
function playerSubtitle(st) {
    if (!st) return "";
    return isTrack(st) ? [st.artist, st.album].filter(Boolean).join(" — ") : stationDetails(st);
}

function isValidHttpUrl(str) {
    try {
        const u = new URL(str);
        return u.protocol === "http:" || u.protocol === "https:";
    } catch (_) {
        return false;
    }
}

// ============================================================
// Modais in-app (substituem alert / confirm / prompt)
// ============================================================
function buildModal({ title, body, actions, onClose }) {
    const overlay = document.createElement("div");
    overlay.className = "modal";
    overlay.innerHTML = '<div class="modal__backdrop"></div><div class="modal__panel" role="dialog" aria-modal="true"></div>';
    const panel = overlay.querySelector(".modal__panel");

    if (title) {
        const h = document.createElement("h2");
        h.className = "modal__title";
        h.textContent = title;
        panel.appendChild(h);
    }
    if (body != null) {
        const b = document.createElement("div");
        b.className = "modal__body";
        if (typeof body === "string") b.textContent = body;
        else b.appendChild(body);
        panel.appendChild(b);
    }
    const actionsEl = document.createElement("div");
    actionsEl.className = "modal__actions";
    panel.appendChild(actionsEl);

    function close(result) {
        overlay.remove();
        document.removeEventListener("keydown", onKey);
        if (typeof onClose === "function") onClose(result);
    }
    function onKey(e) {
        if (e.key === "Escape" && overlay === modalRoot.lastElementChild) close(undefined);
    }

    (actions || []).forEach((a) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "btn btn--sm btn--" + (a.variant || "secondary");
        btn.textContent = a.label;
        btn.addEventListener("click", () => (a.onClick ? a.onClick(close) : close(a.value)));
        actionsEl.appendChild(btn);
    });

    overlay.querySelector(".modal__backdrop").addEventListener("click", () => close(undefined));
    document.addEventListener("keydown", onKey);
    modalRoot.appendChild(overlay);
    return { overlay, panel, actionsEl, close };
}

function confirmDialog(message, opts = {}) {
    const { title = "Confirmar", okLabel = "Confirmar", danger = false } = opts;
    return new Promise((resolve) => {
        buildModal({
            title,
            body: message,
            actions: [
                { label: "Cancelar", variant: "ghost", value: false },
                { label: okLabel, variant: danger ? "danger" : "primary", value: true }
            ],
            onClose: (r) => resolve(r === true)
        });
    });
}

function promptDialog(message, opts = {}) {
    const { title = "", defaultValue = "", placeholder = "", okLabel = "OK" } = opts;
    return new Promise((resolve) => {
        const wrap = document.createElement("div");
        const p = document.createElement("p");
        p.style.margin = "0";
        p.textContent = message;
        const input = document.createElement("input");
        input.className = "input";
        input.type = "text";
        input.value = defaultValue;
        input.placeholder = placeholder;
        wrap.append(p, input);

        const modal = buildModal({
            title,
            body: wrap,
            actions: [
                { label: "Cancelar", variant: "ghost", onClick: (close) => close(null) },
                { label: okLabel, variant: "primary", onClick: (close) => close(input.value) }
            ],
            onClose: (r) => resolve(r === undefined || r === null ? null : r)
        });
        input.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                modal.close(input.value);
            }
        });
        setTimeout(() => {
            input.focus();
            input.select();
        }, 40);
    });
}

// Seletor de categoria (com opção de criar nova)
function pickCategory(opts = {}) {
    const { exclude = [], title = "Escolher categoria", message = "" } = opts;
    const cats = getSortedCategoryNames().filter((c) => !exclude.includes(c));
    return new Promise((resolve) => {
        const wrap = document.createElement("div");
        if (message) {
            const p = document.createElement("p");
            p.style.margin = "0 0 4px";
            p.textContent = message;
            wrap.appendChild(p);
        }
        const list = document.createElement("div");
        list.className = "modal__choices";
        let settled = false;
        const finish = (v) => {
            settled = true;
            modal.close("__done__");
            resolve(v);
        };
        cats.forEach((c) => {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "modal__choice";
            b.textContent = c;
            b.addEventListener("click", () => finish(c));
            list.appendChild(b);
        });
        const nb = document.createElement("button");
        nb.type = "button";
        nb.className = "modal__choice";
        nb.textContent = "➕ Nova categoria…";
        nb.addEventListener("click", async () => {
            const name = await promptDialog("Nome da nova categoria:", {
                title: "Nova categoria",
                okLabel: "Criar",
                placeholder: "Ex.: Rock, Notícias, Podcasts…"
            });
            if (name && name.trim()) finish(name.trim());
        });
        list.appendChild(nb);
        wrap.appendChild(list);

        const modal = buildModal({
            title,
            body: wrap,
            actions: [{ label: "Cancelar", variant: "ghost", value: null }],
            onClose: () => {
                if (!settled) resolve(null);
            }
        });
    });
}


// Telas sobrepostas (busca, Modo Carro) entram no histórico, pra que o
// "voltar" do Android feche a tela em vez de sair do app.
let ignoreNextPop = false;

function pushOverlayState(name) {
    try {
        history.pushState({ overlay: name }, "");
    } catch (_) {}
}

function popOverlayState(name) {
    if (history.state && history.state.overlay === name) history.back();
}
