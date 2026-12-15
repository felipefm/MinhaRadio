/* ============================================================
   Rádio Player Online — player, sleep timer e volume
   Parte do app (ver "Mapa dos arquivos" no README). Os arquivos de js/
   compartilham o escopo global e são carregados em ordem pelo index.html.
   ============================================================ */
"use strict";

// ============================================================
// Player
// ============================================================
function setPlayerState(state) {
    playerBar.dataset.state = state;
    setMediaPlaybackState(state);
    if (window.RadioPresence) window.RadioPresence.notify();

    if (isTrack(currentStation)) {
        // Faixa da biblioteca: capa e nomes já vêm do Jellyfin, sem
        // consultar o Worker de "tocando agora".
        clearInterval(nowPlayingPollTimer);
        nowPlayingPollTimer = 0;
        nowPlayingToken++;
        applyArt(currentStation.favicon || null);
        if (carTrackInfo) carTrackInfo.hidden = true;
    } else if (state === "playing" && currentStation) {
        refreshNowPlaying(currentStation);
        clearInterval(nowPlayingPollTimer);
        nowPlayingPollTimer = setInterval(() => {
            if (playerBar.dataset.state === "playing" && currentStation) refreshNowPlaying(currentStation);
        }, 20000);
    } else {
        clearInterval(nowPlayingPollTimer);
        nowPlayingPollTimer = 0;
        clearNowPlaying();
    }

    updateCarModeUI();
}

// Rádio: ▶ e ■. Faixa da biblioteca: ▶/❚❚ (pausa de verdade) e ⏭; o
// "parar" e o "anterior" ficam no painel expandido (queueRow).
function updatePlayButtons(isPlaying) {
    const track = isTrack(currentStation);
    playerBar.classList.toggle("is-track", track);
    queueRow.hidden = !track;
    trackFavButton.hidden = !track;
    refreshFavUI();
    if (track) {
        const playing = !audioPlayer.paused;
        playButton.disabled = false;
        playButton.textContent = playing ? "❚❚" : "▶";
        playButton.setAttribute("aria-label", playing ? "Pausar" : "Tocar");
        stopButton.disabled = queue.index >= queue.items.length - 1 && !queue.refill;
        stopButton.textContent = "⏭";
        stopButton.setAttribute("aria-label", "Próxima faixa");
        refreshQueueStatus();
        return;
    }
    playButton.disabled = !currentStation || isPlaying;
    playButton.textContent = "▶";
    playButton.setAttribute("aria-label", "Tocar");
    stopButton.disabled = !currentStation;
    stopButton.textContent = "■";
    stopButton.setAttribute("aria-label", "Parar");
}

function markPlayingItems() {
    const uuid = currentStation && playerBar.dataset.state !== "idle" ? currentStation.stationuuid : null;
    document.querySelectorAll(".station-item").forEach((item) => {
        item.classList.toggle("is-playing", !!uuid && item.dataset.stationuuid === uuid);
    });
    // Top Rádios: destaca a que está tocando, como o preset do Modo Carro.
    document.querySelectorAll(".top-radio-btn").forEach((b) => {
        b.classList.toggle("is-active", !!uuid && b.dataset.stationuuid === uuid);
    });
}

// Monta a lista de URLs a tentar, priorizando HTTPS numa página HTTPS
// (evita o bloqueio de conteúdo misto do navegador).
function streamCandidates(station) {
    const out = [];
    const add = (u) => {
        if (u && typeof u === "string" && !out.includes(u)) out.push(u);
    };
    add(preferHttps(station.url_resolved));
    add(preferHttps(station.url));
    add(station.url_resolved);
    add(station.url);
    return out;
}

function playStream(station) {
    if (!station || !station.url_resolved) {
        showToast("URL da estação indisponível.");
        return;
    }
    stopStream(true);
    currentStation = station;
    lastStation = station;
    // Faixas da biblioteca ficam fora das estatísticas, recentes e
    // presets — esses são das rádios.
    const track = isTrack(station);
    if (track) setTrackMediaMetadata(station);
    else setStationMediaMetadata(station);
    const token = ++playToken;
    streamSettling = true;
    if (!track && window.radioData) window.radioData.recordClick(station);

    nowPlaying.textContent = `Carregando: ${station.name}…`;
    setMarqueeText(nowPlayingSub, playerSubtitle(station));
    setPlayerState("loading");
    updatePlayButtons(false);

    const candidates = streamCandidates(station);

    const onPlaying = () => {
        if (token !== playToken || currentStation !== station) return;
        streamSettling = false;
        nowPlaying.textContent = station.name;
        setMarqueeText(nowPlayingSub, playerSubtitle(station));
        setPlayerState("playing");
        updatePlayButtons(true);
        document.title = `▶ ${station.name} · Rádio Player`;
        if (window.RadioWakeLock) window.RadioWakeLock.request();
        markPlayingItems();
        if (track) {
            schedulePrefetch();
            return;
        }
        if (window.radioData) window.radioData.startListeningSession(station);
        recordRecent(station);
        setTimeout(updateTopRadios, 1200);
    };

    const attempt = (i) => {
        if (token !== playToken) return;
        const url = candidates[i];

        const fail = (err) => {
            if (token !== playToken) return;
            if (currentHls) {
                try {
                    currentHls.destroy();
                } catch (_) {}
                currentHls = null;
            }
            if (i + 1 < candidates.length) {
                console.warn(
                    `Rádio "${station.name}": ${url} falhou (${err && err.message}); tentando alternativa.`
                );
                attempt(i + 1);
            } else {
                streamSettling = false;
                handlePlayError(station, err);
            }
        };

        if (url.includes(".m3u8")) {
            if (window.Hls && Hls.isSupported()) {
                currentHls = new Hls();
                currentHls.loadSource(url);
                currentHls.attachMedia(audioPlayer);
                currentHls.on(Hls.Events.MANIFEST_PARSED, () => {
                    audioPlayer.play().then(onPlaying).catch(fail);
                });
                currentHls.on(Hls.Events.ERROR, (evt, data) => {
                    if (data && data.fatal) fail(new Error(data.details || data.type || "HLS"));
                });
            } else if (audioPlayer.canPlayType("application/vnd.apple.mpegurl")) {
                audioPlayer.src = url;
                audioPlayer.play().then(onPlaying).catch(fail);
            } else {
                streamSettling = false;
                showToast("Este navegador não suporta esta rádio (HLS).", 4000);
                stopStream();
            }
        } else {
            audioPlayer.src = url;
            audioPlayer.load();
            audioPlayer.play().then(onPlaying).catch(fail);
        }
    };

    attempt(0);
}

function handlePlayError(station, error) {
    console.error("Erro ao tocar", station && station.name, error);
    let msg = `Não foi possível tocar "${station.name}".`;
    if (error && error.name === "NotAllowedError") {
        msg = "Toque no ▶ para iniciar o áudio.";
    } else if (isTrack(station)) {
        // Lido antes do stopStream, que zera o audioPlayer.error.
        reportTrackError(station, mediaErrorDetail(error));
        stopStream();
        setPlayerState("idle");
        return;
    } else if (station.url_resolved && station.url_resolved.startsWith("http:") && location.protocol === "https:") {
        msg += " A rádio usa HTTP e pode estar sendo bloqueada pelo navegador.";
    } else {
        msg += " Pode estar fora do ar ou sem conexão.";
    }
    showToast(msg, 4500);
    stopStream();
    setPlayerState("idle");
}

// Faixa que não tocou: se o servidor responde, o problema é o arquivo
// (formato ou etiquetas com defeito) — avisa qual, sem tocar outra coisa
// no lugar, pra que ele seja corrigido no servidor.
// Motivo técnico que o navegador dá pra recusa (ex.: "código 4:
// DEMUXER_ERROR_COULD_NOT_OPEN…"), pra diagnosticar o arquivo.
function mediaErrorDetail(error) {
    const me = audioPlayer.error;
    const parts = [];
    if (me) parts.push(`código ${me.code}` + (me.message ? `: ${me.message}` : ""));
    if (error && error.name && error.message && error.message !== "audio") parts.push(`${error.name}: ${error.message}`);
    return parts.join(" | ");
}

async function reportTrackError(station, detail) {
    const where = [station.artist, station.album].filter(Boolean).join(" — ");
    const name = `"${station.name}"` + (where ? ` (${where})` : "");
    const reachable = window.Jellyfin ? await window.Jellyfin.isReachable() : false;
    if (detail) console.error("Detalhe do erro de mídia:", station.name, detail);
    showToast(
        reachable
            ? `${name} não tocou: o arquivo não é suportado (formato ou etiquetas com defeito). Corrija no servidor.` +
              (detail ? ` Detalhe: ${detail}` : "")
            : `${name} não tocou: não consegui falar com o servidor. O Tailscale está ligado?`,
        detail ? 15000 : 7000
    );
}

function stopStream(silent) {
    streamSettling = false;
    if (window.radioData) window.radioData.endListeningSession();
    try {
        audioPlayer.pause();
    } catch (_) {}
    if (currentHls) {
        try {
            currentHls.destroy();
        } catch (_) {}
        currentHls = null;
    }
    audioPlayer.removeAttribute("src");
    try {
        audioPlayer.load();
    } catch (_) {}
    if (window.RadioWakeLock) window.RadioWakeLock.release();

    currentStation = null;
    updatePlayButtons(false);
    updateTrackProgress();
    markPlayingItems();
    document.title = "Rádio Player Online";

    if (!silent) {
        cancelSleepTimer(false);
        nowPlaying.textContent = "Nenhuma rádio tocando";
        setMarqueeText(nowPlayingSub, "");
        setPlayerState("idle");
    }
}

// ============================================================
// Sleep timer
// ============================================================
function setSleepTimer(minutes) {
    cancelSleepTimer(true);
    sleepChips.querySelectorAll(".chip").forEach((c) => c.classList.toggle("is-active", Number(c.dataset.min) === minutes));
    if (!minutes) {
        sleepStatus.textContent = "";
        return;
    }
    sleepState.minutes = minutes;
    sleepState.deadline = Date.now() + minutes * 60000;
    sleepState.tickId = setInterval(updateSleepStatus, 1000);
    updateSleepStatus();
    showToast(`Sleep timer: desliga em ${minutes} min.`);
}

function updateSleepStatus() {
    const left = sleepState.deadline - Date.now();
    if (left <= 0) {
        triggerSleep();
        return;
    }
    const m = Math.floor(left / 60000);
    const s = Math.floor((left % 60000) / 1000);
    sleepStatus.textContent = `⏱️ ${m}:${String(s).padStart(2, "0")}`;
}

function triggerSleep() {
    clearInterval(sleepState.tickId);
    sleepState.tickId = 0;
    sleepStatus.textContent = "";

    const startVol = audioPlayer.volume;
    const steps = 20;
    let n = 0;
    sleepState.fadeId = setInterval(() => {
        n++;
        audioPlayer.volume = Math.max(0, startVol * (1 - n / steps));
        if (n >= steps) {
            clearInterval(sleepState.fadeId);
            sleepState.fadeId = 0;
            stopStream();
            audioPlayer.volume = startVol;
            isMuted = false;
            updateVolumeUI();
            showToast("Sleep timer: rádio desligada. 😴", 4000);
        }
    }, 200);

    sleepChips.querySelectorAll(".chip").forEach((c) => c.classList.toggle("is-active", Number(c.dataset.min) === 0));
}

function cancelSleepTimer(silent) {
    if (sleepState.tickId) clearInterval(sleepState.tickId);
    if (sleepState.fadeId) clearInterval(sleepState.fadeId);
    sleepState = { deadline: 0, tickId: 0, fadeId: 0, minutes: 0 };
    if (sleepStatus) sleepStatus.textContent = "";
    if (!silent && sleepChips) {
        sleepChips.querySelectorAll(".chip").forEach((c) => c.classList.toggle("is-active", Number(c.dataset.min) === 0));
    }
}

// ============================================================
// Volume
// ============================================================
function updateVolumeUI() {
    const v = Math.round(audioPlayer.volume * 100);
    volumeDisplay.textContent = v + "%";
    volumeControl.value = String(audioPlayer.volume);
    muteButton.textContent = v === 0 || isMuted ? "🔇" : v < 50 ? "🔉" : "🔊";
}

function changeVolume(delta) {
    audioPlayer.volume = Math.min(1, Math.max(0, audioPlayer.volume + delta));
    isMuted = audioPlayer.volume === 0;
    updateVolumeUI();
}

