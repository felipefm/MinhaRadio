/* ============================================================
   Rádio Player Online — Media Session (notificação, tela de bloqueio, Bluetooth)
   Parte do app (ver "Mapa dos arquivos" no README). Os arquivos de js/
   compartilham o escopo global e são carregados em ordem pelo index.html.
   ============================================================ */
"use strict";

// ============================================================
// Media Session — o que aparece na notificação, na tela de bloqueio e,
// via Bluetooth (AVRCP), no painel do carro. Também recebe os botões
// de mídia do volante/central: play, stop e próxima/anterior.
// Feito para o Chrome do Android; em outros navegadores o suporte varia
// e a ausência da API é simplesmente ignorada.
// ============================================================
const hasMediaSession = "mediaSession" in navigator && typeof window.MediaMetadata === "function";
const APP_ICON_URL = new URL("icons/icon-512x512.png", location.href).href;

function setMediaMetadata({ title, artist, album, art }) {
    if (!hasMediaSession) return;
    const artwork = [];
    if (art) artwork.push({ src: preferHttps(art) });
    artwork.push({ src: APP_ICON_URL, sizes: "512x512", type: "image/png" });
    try {
        navigator.mediaSession.metadata = new MediaMetadata({
            title: title || "",
            artist: artist || "",
            album: album || "",
            artwork
        });
    } catch (_) {}
}

function setStationMediaMetadata(station) {
    if (!station) return;
    setMediaMetadata({
        title: station.name || "Rádio",
        artist: stationDetails(station) || "Rádio ao vivo",
        art: station.favicon
    });
}

function setTrackMediaMetadata(track) {
    setMediaMetadata({ title: track.name, artist: track.artist, album: track.album, art: track.favicon });
}

function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const ss = String(s % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

function trackDurationSec() {
    if (!isTrack(currentStation)) return 0;
    return isFinite(audioPlayer.duration) && audioPlayer.duration > 0
        ? audioPlayer.duration
        : currentStation.duration || 0;
}

// Barra de tempo arrastável (player e Modo Carro) + posição na
// notificação do Android. Só pra faixas; rádio ao vivo não tem.
function updateTrackProgress() {
    const dur = trackDurationSec();
    const pos = Math.min(audioPlayer.currentTime || 0, dur);
    const durLabel = formatTime(dur);
    [
        [trackSeek, trackElapsed, trackDuration],
        [carSeek, carElapsed, carDuration]
    ].forEach(([seek, elapsed, total]) => {
        if (!seek) return;
        seek.max = String(Math.floor(dur));
        total.textContent = durLabel;
        if (seekDragging) return;
        seek.value = String(Math.floor(pos));
        seek.style.setProperty("--seek-pct", dur ? (pos / dur) * 100 + "%" : "0%");
        elapsed.textContent = formatTime(pos);
    });

    if (!hasMediaSession || !navigator.mediaSession.setPositionState) return;
    try {
        if (dur) {
            navigator.mediaSession.setPositionState({ duration: dur, position: pos, playbackRate: 1 });
            positionStateSet = true;
        } else if (positionStateSet) {
            navigator.mediaSession.setPositionState();
            positionStateSet = false;
        }
    } catch (_) {}
}

function setMediaPlaybackState(state) {
    if (!hasMediaSession) return;
    try {
        navigator.mediaSession.playbackState =
            state === "playing" || state === "loading" ? "playing" : currentStation ? "paused" : "none";
    } catch (_) {}
}

// Próxima/anterior seguem os presets do Modo Carro (mais ouvidas por
// tempo), carregando-os se o Modo Carro ainda não foi aberto.
async function mediaStep(delta) {
    if (!carPresets.length) await loadCarPresets();
    carStep(delta);
}

// Arrastar mostra o tempo; soltar pula pra ele.
function wireSeek(seek, elapsed) {
    if (!seek) return;
    seek.addEventListener("input", () => {
        seekDragging = true;
        const dur = trackDurationSec();
        elapsed.textContent = formatTime(+seek.value);
        seek.style.setProperty("--seek-pct", dur ? (+seek.value / dur) * 100 + "%" : "0%");
    });
    seek.addEventListener("change", () => {
        seekDragging = false;
        if (isTrack(currentStation) && trackDurationSec()) audioPlayer.currentTime = +seek.value;
        updateTrackProgress();
    });
}

// Altura real do player (cresce com a barra de tempo e o painel aberto):
// as telas usam isso no espaço do fim, pra nada ficar escondido atrás dele.
function watchPlayerHeight() {
    const apply = () => document.documentElement.style.setProperty("--player-live", playerBar.offsetHeight + "px");
    apply();
    if (window.ResizeObserver) new ResizeObserver(apply).observe(playerBar);
    else window.addEventListener("resize", apply);
}

function wireMediaSession() {
    if (!hasMediaSession) return;
    const handlers = {
        // Rádio ao vivo: "pausar" é parar; "tocar" reconecta no ao vivo.
        // Faixa da biblioteca: pausa e retoma de onde parou.
        play: () => {
            if (isTrack(currentStation)) {
                audioPlayer.play().catch((err) => handlePlayError(currentStation, err));
                return;
            }
            const st = currentStation || lastStation;
            if (st) playStream(st);
        },
        pause: () => (isTrack(currentStation) ? audioPlayer.pause() : stopStream()),
        stop: () => stopStream(),
        nexttrack: () => (isTrack(currentStation) ? queueStep(1) : mediaStep(1)),
        previoustrack: () => (isTrack(currentStation) ? queuePrev() : mediaStep(-1)),
        seekto: (d) => {
            if (!isTrack(currentStation) || !d || d.seekTime == null) return;
            audioPlayer.currentTime = d.seekTime;
            updateTrackProgress();
        }
    };
    Object.keys(handlers).forEach((action) => {
        try {
            navigator.mediaSession.setActionHandler(action, handlers[action]);
        } catch (_) {
            // ação não suportada neste navegador
        }
    });
}

function refreshCarPresetActive() {
    const uuid = currentStation ? currentStation.stationuuid : null;
    carPresetGrid.querySelectorAll(".car-preset").forEach((el) => {
        el.classList.toggle("is-active", !!uuid && el.dataset.stationuuid === uuid);
    });
}

function buildCarPresetTile(station, index) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "car-preset";
    b.dataset.stationuuid = station.stationuuid;

    const num = document.createElement("span");
    num.className = "car-preset__num";
    num.textContent = "#" + (index + 1);

    const name = document.createElement("b");
    name.textContent = station.name || "Sem nome";

    const time = document.createElement("span");
    time.textContent = station._timeLabel || "";

    b.append(num, name, time);
    b.addEventListener("click", () => playCarPreset(index));
    return b;
}

function renderCarPresets() {
    carPresetGrid.innerHTML = "";
    if (!carPresets.length) {
        emptyState(carPresetGrid, "Ouça algumas rádios para elas aparecerem aqui.");
        return;
    }
    const frag = document.createDocumentFragment();
    carPresets.forEach((st, i) => frag.appendChild(buildCarPresetTile(st, i)));
    carPresetGrid.appendChild(frag);
    refreshCarPresetActive();
}

async function loadCarPresets() {
    if (!window.radioData) {
        carPresets = [];
        renderCarPresets();
        return;
    }
    try {
        const top = await window.radioData.getTopByTime(8);
        carPresets = top.map((r) => ({
            stationuuid: r.stationId,
            name: r.name,
            url_resolved: r.url,
            favicon: "",
            country: "",
            codec: "",
            bitrate: "",
            _timeLabel: window.radioData.formatTime(r.totalTime || 0)
        }));
    } catch (_) {
        carPresets = [];
    }
    renderCarPresets();
}

function playCarPreset(index) {
    if (index < 0 || index >= carPresets.length) return;
    playStream(carPresets[index]);
}

function carStep(delta) {
    if (!carPresets.length) return;
    const cur = currentStation ? carPresets.findIndex((p) => p.stationuuid === currentStation.stationuuid) : -1;
    const next = cur > -1 ? (cur + delta + carPresets.length) % carPresets.length : 0;
    playCarPreset(next);
}

function tickCarClock() {
    const d = new Date();
    carClock.textContent = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}

// Tela cheia de verdade (esconde as barras de status e de navegação do
// Android). Precisa de um toque do usuário — por isso é pedida ao abrir o
// Modo Carro e de novo a cada toque nele, caso o sistema tenha saído da
// tela cheia (ao alternar pro GPS, por exemplo). Não funciona no iPhone:
// o Safari não permite tela cheia fora de vídeos. No computador (mouse,
// sem toque) não entra em tela cheia — fica só a tela do Modo Carro.
const carFullscreenWanted = !!(window.matchMedia && matchMedia("(pointer: coarse)").matches);

function requestCarFullscreen() {
    const el = document.documentElement;
    if (!carFullscreenWanted || carModeScreen.hidden || document.fullscreenElement || !el.requestFullscreen) return;
    el.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
}

function leaveFullscreen() {
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
}

function enterCarMode() {
    carModeScreen.hidden = false;
    document.body.style.overflow = "hidden";
    requestCarFullscreen();
    pushOverlayState("car");
    carQueueRendered = null;
    carLastKind = "";
    setCarSource(isTrack(currentStation) ? "library" : "radio");
    updateCarModeUI();
    loadCarPresets();
    tickCarClock();
    clearInterval(carClockTimer);
    carClockTimer = setInterval(tickCarClock, 15000);
}

function exitCarMode(fromHistory) {
    if (carModeScreen.hidden) return;
    carModeScreen.hidden = true;
    document.body.style.overflow = "";
    leaveFullscreen();
    if (!fromHistory) popOverlayState("car");
    clearInterval(carClockTimer);
    carClockTimer = 0;
}

