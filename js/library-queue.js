/* ============================================================
   Rádio Player Online — Minha biblioteca: fila, buffer e favoritas
   Parte do app (ver "Mapa dos arquivos" no README). Os arquivos de js/
   compartilham o escopo global e são carregados em ordem pelo index.html.
   ============================================================ */
"use strict";


// ============================================================
// Minha biblioteca (Jellyfin) — fila de reprodução
// ============================================================
function trackToStation(item) {
    const J = window.Jellyfin;
    noteFavorites([item]);
    return {
        kind: "track",
        itemId: item.Id,
        stationuuid: "jf-" + item.Id,
        name: item.Name || "Sem título",
        artist: item.AlbumArtist || (item.Artists || []).join(", "),
        album: item.Album || "",
        url_resolved: J.streamUrl(item),
        favicon: J.imageUrl(item, 600),
        duration: item.RunTimeTicks ? item.RunTimeTicks / 1e7 : 0
    };
}

function shuffled(list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

// Mesma música em mais de um álbum (coletânea, deluxe, remaster) tem id
// diferente no Jellyfin — compara artista + título "limpos".
function trackKey(item) {
    const norm = (t) =>
        String(t || "")
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/[([][^)\]]*(remaster|deluxe|edition|edicao|mono|stereo|version|versao|bonus)[^)\]]*[)\]]/g, "")
            .replace(/\s-\s.*(remaster|edition|version|mono|stereo).*$/, "")
            .replace(/[^a-z0-9]+/g, " ")
            .trim();
    // Título sem letras latinas (japonês, por ex.) vira vazio — usa o original.
    const key = (t) => norm(t) || String(t || "").toLowerCase();
    const artist = (item.Artists && item.Artists[0]) || item.AlbumArtist || "";
    return key(artist) + "|" + key(item.Name);
}

// Tira faixas repetidas: sempre pelo id; com byKey, também pela música.
function uniqueTracks(list, { byKey = false } = {}) {
    const seen = new Set();
    return (list || []).filter((i) => {
        const keys = byKey ? [i.Id, trackKey(i)] : [i.Id];
        if (keys.some((k) => seen.has(k))) return false;
        keys.forEach((k) => seen.add(k));
        return true;
    });
}

function isAudioItem(i) {
    return !!i && !!i.Id && (i.Type === "Audio" || i.MediaType === "Audio");
}

function playQueue(items, start = 0, { shuffle = false, refill = null, label = "" } = {}) {
    const list = uniqueTracks((items || []).filter(isAudioItem));
    if (!list.length) {
        showToast("Nada para tocar aqui.");
        return;
    }
    queue = { items: shuffle ? shuffled(list) : list, index: -1, refill, label };
    playQueueIndex(shuffle ? 0 : Math.max(0, Math.min(start, list.length - 1)));
}

function playQueueIndex(i) {
    if (i < 0 || i >= queue.items.length) return;
    queue.index = i;
    const item = queue.items[i];
    rememberPlayed(item.Id);
    const station = trackToStation(item);
    // Já baixada inteira pelo buffer: toca da memória, sem depender da
    // rede nesse momento. Senão, pede ao servidor como sempre.
    if (prefetch && prefetch.itemId === item.Id && prefetch.blobUrl) {
        station.url_resolved = prefetch.blobUrl;
        clearTimeout(prefetch.timer);
        prefetch = null;
    } else {
        cancelPrefetch();
    }
    const oldBlob = playingBlobUrl;
    playingBlobUrl = station.url_resolved.startsWith("blob:") ? station.url_resolved : "";
    playStream(station);
    if (oldBlob && oldBlob !== playingBlobUrl) URL.revokeObjectURL(oldBlob);
}

function refreshQueueStatus() {
    if (!queue.items.length) {
        queueStatus.textContent = "";
        return;
    }
    const next = queue.items[queue.index + 1];
    const ready = !!next && !!prefetch && prefetch.itemId === next.Id && !!prefetch.blobUrl;
    queueStatus.textContent = `Faixa ${queue.index + 1} de ${queue.items.length}` + (ready ? " · próxima pronta ✓" : "");
}

// ---------- Buffer: a próxima faixa baixada inteira ----------
// Enquanto uma faixa toca, a seguinte vem inteira pra memória (FLAC de
// 20–30 MB cabe tranquilo). Assim a troca não depende da rede naquele
// instante — o Tailscale às vezes oscila e uma conexão nova fica
// pendurada. Não passa pelo cache HTTP do Chrome (no-store). Se não
// ficar pronta a tempo, a troca pede ao servidor como antes; um erro de
// verdade continua aparecendo normalmente.
const PREFETCH_DELAY = 8000; // deixa a faixa atual encher o buffer dela primeiro
const PREFETCH_STALL = 20000; // 20 s sem receber nada: aborta e tenta de novo
const PREFETCH_TRIES = 3;

function cancelPrefetch() {
    if (!prefetch) return;
    clearTimeout(prefetch.timer);
    if (prefetch.ctrl) prefetch.ctrl.abort();
    if (prefetch.blobUrl && prefetch.blobUrl !== playingBlobUrl) URL.revokeObjectURL(prefetch.blobUrl);
    prefetch = null;
}

function schedulePrefetch() {
    const next = queue.items[queue.index + 1];
    if (!next || !window.Jellyfin) {
        cancelPrefetch();
        return;
    }
    if (prefetch && prefetch.itemId === next.Id) return;
    cancelPrefetch();
    const p = { itemId: next.Id, ctrl: null, blobUrl: "", timer: 0 };
    prefetch = p;
    p.timer = setTimeout(() => downloadPrefetch(p, next, 1), PREFETCH_DELAY);
}

async function downloadPrefetch(p, item, attempt) {
    if (prefetch !== p) return;
    const ctrl = new AbortController();
    p.ctrl = ctrl;
    let watchdog = setTimeout(() => ctrl.abort(), PREFETCH_STALL);
    try {
        const res = await fetch(window.Jellyfin.streamUrl(item), { cache: "no-store", signal: ctrl.signal });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const reader = res.body.getReader();
        const chunks = [];
        for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            chunks.push(value);
            clearTimeout(watchdog);
            watchdog = setTimeout(() => ctrl.abort(), PREFETCH_STALL);
        }
        if (prefetch !== p) return;
        p.ctrl = null;
        p.blobUrl = URL.createObjectURL(new Blob(chunks, { type: res.headers.get("Content-Type") || "audio/flac" }));
        refreshQueueStatus();
    } catch (err) {
        if (prefetch !== p) return; // cancelado (pulou de faixa, trocou a fila…)
        p.ctrl = null;
        console.warn(`Buffer: "${item.Name}" falhou (tentativa ${attempt}):`, err.name === "AbortError" ? "travou sem receber dados" : err.message);
        if (attempt < PREFETCH_TRIES) p.timer = setTimeout(() => downloadPrefetch(p, item, attempt + 1), 5000);
    } finally {
        clearTimeout(watchdog);
    }
}

// Últimas faixas tocadas — o "Tocar tudo no aleatório" evita repeti-las.
const PLAYED_MAX = 400;
function loadPlayed() {
    try {
        const a = JSON.parse(localStorage.getItem(LS.played));
        return Array.isArray(a) ? a : [];
    } catch (_) {
        return [];
    }
}

function rememberPlayed(id) {
    const list = loadPlayed().filter((x) => x !== id);
    list.push(id);
    try {
        localStorage.setItem(LS.played, JSON.stringify(list.slice(-PLAYED_MAX)));
    } catch (_) {}
}

// Sorteia a biblioteca toda: busca mais que o necessário, tira repetidas
// e as que tocaram há pouco, e toca um lote. Acabou o lote, para.
async function shuffleAll({ refill = null, label = "" } = {}) {
    showToast("Sorteando músicas…");
    try {
        const res = await window.Jellyfin.randomTracks(400);
        const all = uniqueTracks(((res && res.Items) || []).filter(isAudioItem), { byKey: true });
        const order = loadPlayed();
        const played = new Set(order);
        let fresh = all.filter((i) => !played.has(i.Id));
        // Biblioteca pequena (quase tudo já tocou): completa com as tocadas há mais tempo.
        if (fresh.length < 50) {
            const old = all.filter((i) => played.has(i.Id)).sort((a, b) => order.indexOf(a.Id) - order.indexOf(b.Id));
            fresh = fresh.concat(old);
        }
        playQueue(fresh.slice(0, 150), 0, { refill, label });
    } catch (err) {
        showToast(err.message || "Erro ao carregar.", 4000);
    }
}

// ---------- Modo Carro: atalhos da biblioteca ----------
// Aleatório e Favoritas não acabam: no fim da fila, sorteia de novo.
function carShuffle() {
    return shuffleAll({ refill: carShuffle, label: "Aleatório" });
}

async function carFavorites() {
    showToast("Carregando favoritas…");
    try {
        const res = await window.Jellyfin.favoriteTracks();
        const items = ((res && res.Items) || []).filter(isAudioItem);
        if (!items.length) {
            showToast("Nenhuma música favorita ainda — toque no ♡ de uma música para marcar.", 4500);
            return;
        }
        playQueue(items, 0, { shuffle: true, refill: carFavorites, label: "Favoritas" });
    } catch (err) {
        showToast(err.message || "Erro ao carregar.", 4000);
    }
}

// Mix parecido com a música atual, sem repetir ela no começo.
async function carMix() {
    if (!isTrack(currentStation)) return;
    const seed = currentStation;
    showToast("Montando mix…");
    try {
        const res = await window.Jellyfin.instantMix(seed.itemId);
        const items = ((res && res.Items) || []).filter((i) => i.Id !== seed.itemId);
        playQueue(items, 0, { label: "Mix: " + seed.name });
    } catch (err) {
        showToast(err.message || "Erro ao carregar.", 4000);
    }
}

function refillQueue() {
    const refill = queue.refill;
    if (!refill) return false;
    const before = queue.items;
    // Não conseguiu montar outra (sem rede, sem favoritas): para, como no fim normal.
    Promise.resolve(refill()).then(() => {
        if (queue.items === before && audioPlayer.ended) stopStream();
    });
    return true;
}

// ---------- Favoritos (❤ do Jellyfin) ----------
function noteFavorites(items) {
    (items || []).forEach((i) => {
        if (i && i.Id && i.UserData) favState.set(i.Id, !!i.UserData.IsFavorite);
    });
}

function setFavGlyph(btn, on) {
    btn.textContent = on ? "❤" : "♡";
    btn.classList.toggle("is-fav", on);
    btn.setAttribute("aria-pressed", String(on));
    const label = on ? "Remover das favoritas" : "Adicionar às favoritas";
    btn.title = label;
    btn.setAttribute("aria-label", label);
}

function refreshFavUI() {
    const id = isTrack(currentStation) ? currentStation.itemId : null;
    const on = !!id && !!favState.get(id);
    setFavGlyph(trackFavButton, on);
    setFavGlyph(carFavButton, on);
    document.querySelectorAll("[data-fav-id]").forEach((b) => setFavGlyph(b, !!favState.get(b.dataset.favId)));
}

async function toggleFavorite(itemId) {
    if (!itemId || !window.Jellyfin) return;
    const on = !favState.get(itemId);
    favState.set(itemId, on);
    refreshFavUI();
    try {
        await window.Jellyfin.setFavorite(itemId, on);
        delete libHomeCache.favorites;
        showToast(on ? "❤ Adicionada às favoritas." : "Removida das favoritas.");
        const view = libStack[libStack.length - 1];
        if (!libraryScreen.hidden && view && view.type === "home" && view.tab === "favorites") {
            view.scroll = libraryBody.scrollTop;
            renderLibraryView();
        }
    } catch (err) {
        favState.set(itemId, !on);
        refreshFavUI();
        showToast(err.message || "Não foi possível salvar o favorito.", 4000);
    }
}

function queueStep(delta) {
    if (!queue.items.length) return;
    const next = queue.index + delta;
    if (next >= queue.items.length) {
        if (!refillQueue()) showToast("Fim da fila.");
        return;
    }
    playQueueIndex(Math.max(0, next));
}

// Como num player comum: no meio da música, "anterior" volta ao começo dela.
function queuePrev() {
    if (audioPlayer.currentTime > 3 || queue.index <= 0) {
        audioPlayer.currentTime = 0;
        updateTrackProgress();
        return;
    }
    playQueueIndex(queue.index - 1);
}

function onTrackEnded() {
    if (queue.index < queue.items.length - 1) {
        playQueueIndex(queue.index + 1);
    } else if (!refillQueue()) {
        stopStream();
        showToast("Fim da fila. 🎵");
    }
}

function toggleTrackPause() {
    // Esperando pra reconectar: tocar no botão tenta na hora.
    if (retryTimer) reconnectNow();
    else if (audioPlayer.paused) audioPlayer.play().catch((err) => handlePlayError(currentStation, err));
    else audioPlayer.pause();
}

