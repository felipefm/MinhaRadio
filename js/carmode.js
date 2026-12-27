/* ============================================================
   Rádio Player Online — Modo Carro
   Parte do app (ver "Mapa dos arquivos" no README). Os arquivos de js/
   compartilham o escopo global e são carregados em ordem pelo index.html.
   ============================================================ */
"use strict";

// ============================================================
// Modo Carro
// ============================================================
function updateCarModeUI() {
    if (!carModeScreen || carModeScreen.hidden) return;
    const state = playerBar.dataset.state;
    carModeScreen.dataset.state = state;
    const isBusy = state === "playing" || state === "loading";

    const track = isTrack(currentStation);
    carModeScreen.classList.toggle("is-track", track);

    if (currentStation) {
        carStationName.textContent = currentStation.name || "Sem nome";
        carStationSub.textContent = playerSubtitle(currentStation) || "";
    } else if (lastStation) {
        // Parado: o ▶ retoma a última.
        carStationName.textContent = lastStation.name || "Sem nome";
        carStationSub.textContent = playerSubtitle(lastStation) || "";
    } else {
        carStationName.textContent = "Nenhuma rádio selecionada";
        carStationSub.textContent = "Toque em um preset abaixo";
    }

    const live = track ? "Biblioteca" : "Ao vivo";
    carStatusLabel.textContent =
        state === "playing" ? live : state === "loading" ? "Carregando…" : state === "paused" ? "Pausado" : "Parado";
    carPlayButton.disabled = !currentStation && !lastStation;
    // Faixa: o botão grande pausa/retoma; rádio: para/reconecta.
    const glyph = isBusy ? (track ? "❚❚" : "■") : "▶";
    carPlayButton.textContent = glyph;
    carPlayButton.setAttribute("aria-label", isBusy ? (track ? "Pausar" : "Parar") : "Tocar");
    carPrevButton.setAttribute("aria-label", track ? "Faixa anterior" : "Estação anterior");
    carNextButton.setAttribute("aria-label", track ? "Próxima faixa" : "Próxima estação");

    // Começou a tocar outra coisa (faixa <-> rádio): mostra a lista dela.
    const kind = currentStation ? (track ? "library" : "radio") : "";
    if (kind && kind !== carLastKind && libraryReady()) setCarSource(kind);
    carLastKind = kind || carLastKind;
    carMixButton.disabled = !track;

    refreshCarPresetActive();
    renderCarQueue();
    updateTrackProgress();
}

function libraryReady() {
    return !!(window.Jellyfin && window.Jellyfin.isConfigured());
}

// Rádios (presets) ou Biblioteca (fila de músicas) no fim da tela.
function setCarSource(source) {
    carSource = libraryReady() && source === "library" ? "library" : "radio";
    carSourceTabs.hidden = !libraryReady();
    carSourceTabs.querySelectorAll("[data-source]").forEach((b) => {
        const on = b.dataset.source === carSource;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-pressed", String(on));
    });
    carRadioPanel.hidden = carSource !== "radio";
    carLibraryPanel.hidden = carSource !== "library";
    if (carSource === "library") renderCarQueue(true);
}

// Fila no Modo Carro. Só redesenha se a fila mudou; senão, só marca a atual.
function renderCarQueue(force) {
    if (carModeScreen.hidden || carLibraryPanel.hidden) return;
    const index = isTrack(currentStation) ? queue.index : -1;
    const pos = queue.items.length && index > -1 ? ` · ${index + 1} de ${queue.items.length}` : "";
    carQueueTitle.textContent = (queue.label || "Fila") + pos + (queue.refill ? " · sem fim" : "");
    carShuffleButton.classList.toggle("is-active", queue.label === "Aleatório");
    carFavoritesButton.classList.toggle("is-active", queue.label === "Favoritas");

    if (force || !carQueueRendered || carQueueRendered.items !== queue.items) {
        carQueueList.innerHTML = "";
        carQueueRendered = { items: queue.items, index: -2 };
        if (!queue.items.length) {
            emptyState(carQueueList, "Toque em 🔀 Aleatório ou ❤ Favoritas para começar.");
            return;
        }
        const frag = document.createDocumentFragment();
        queue.items.forEach((item, i) => {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "car-queue-row";
            const num = document.createElement("span");
            num.className = "car-queue-row__num";
            num.textContent = String(i + 1);
            const text = document.createElement("span");
            text.className = "car-queue-row__text";
            const t = document.createElement("b");
            t.textContent = item.Name || "Sem título";
            const sub = document.createElement("span");
            sub.textContent = [item.AlbumArtist || (item.Artists || []).join(", "), formatDuration(item.RunTimeTicks)]
                .filter(Boolean)
                .join(" · ");
            text.append(t, sub);
            b.append(num, text);
            b.addEventListener("click", () => playQueueIndex(i));
            frag.appendChild(b);
        });
        carQueueList.appendChild(frag);
    }
    if (carQueueRendered.index === index) return;
    carQueueRendered.index = index;
    const rows = carQueueList.children;
    for (let i = 0; i < rows.length; i++) {
        rows[i].classList.toggle("is-active", i === index);
        rows[i].classList.toggle("is-played", index > -1 && i < index);
    }
    if (rows[index]) rows[index].scrollIntoView({ block: "nearest" });
}

function setArtImage(el, url) {
    if (!el) return;
    if (url) {
        el.src = url;
        el.hidden = false;
    } else {
        el.removeAttribute("src");
        el.hidden = true;
    }
}

// Atualiza a capa nos dois lugares e esconde o equalizador animado
// enquanto ela estiver visível (ele só faz sentido como indicador de
// "tocando" quando não há capa pra mostrar).
function applyArt(url) {
    setArtImage(carArt, url);
    setArtImage(nowPlayingArt, url);
    playerBar.classList.toggle("has-art", !!url);
    carModeScreen.classList.toggle("has-art", !!url);
}

// Letreiro: só anima quando o texto não cabe no espaço disponível.
// `el` é o "visor" (overflow:hidden); por dentro ele ganha uma faixa
// (.marquee__track) que é a parte realmente medida e animada.
function setMarqueeText(el, text) {
    if (!el) return;
    let track = el.querySelector(".marquee__track");
    if (!track) {
        track = document.createElement("span");
        track.className = "marquee__track";
        el.textContent = "";
        el.appendChild(track);
    }
    track.classList.remove("is-scrolling");
    track.style.removeProperty("--marquee-shift");
    track.style.removeProperty("--marquee-duration");
    const oldClone = track.querySelector(".marquee__clone");
    if (oldClone) oldClone.remove();
    track.textContent = text || "";
    if (!text) return;

    requestAnimationFrame(() => {
        if (track.textContent !== text) return; // texto já mudou de novo
        const mainWidth = track.scrollWidth;
        if (mainWidth <= el.clientWidth + 1) return;

        const gap = 48;
        const clone = document.createElement("span");
        clone.className = "marquee__clone";
        clone.setAttribute("aria-hidden", "true");
        clone.style.paddingLeft = gap + "px";
        clone.textContent = text;
        track.appendChild(clone);

        const shift = mainWidth + gap;
        const speed = 45; // px por segundo — ritmo confortável de leitura
        const duration = Math.max(6, shift / speed);
        track.style.setProperty("--marquee-shift", `-${shift}px`);
        track.style.setProperty("--marquee-duration", `${duration}s`);
        track.classList.add("is-scrolling");
    });
}

function clearNowPlaying() {
    nowPlayingToken++;
    applyArt(null);
    if (carTrackInfo) {
        carTrackInfo.hidden = true;
        setMarqueeText(carTrackInfo, "");
    }
    if (currentStation) setMarqueeText(nowPlayingSub, playerSubtitle(currentStation) || "");
}

// Busca "tocando agora" (artista/faixa/capa) via o Worker do metadado ICY,
// com fallback pra busca de capa na iTunes. Atualiza tanto a barra fixa do
// player quanto o Modo Carro, estando ele aberto ou não. Opcional: some de
// volta ao comportamento atual se NOWPLAYING_WORKER_URL não estiver
// configurado ou a estação não enviar metadado.
async function refreshNowPlaying(station) {
    if (!NOWPLAYING_WORKER_URL || !station || !station.url_resolved) return;
    const token = ++nowPlayingToken;

    let data = null;
    try {
        const res = await fetch(NOWPLAYING_WORKER_URL + "?url=" + encodeURIComponent(station.url_resolved));
        if (res.ok) data = await res.json();
    } catch (_) {
        // metadado é um extra — falha aqui nunca deve afetar o player
    }
    if (token !== nowPlayingToken) return;

    if (!data || !data.title) {
        applyArt(null);
        if (carTrackInfo) {
            carTrackInfo.hidden = true;
            setMarqueeText(carTrackInfo, "");
        }
        if (currentStation === station) {
            setMarqueeText(nowPlayingSub, stationDetails(station) || "");
            setStationMediaMetadata(station);
        }
        return;
    }

    let art = data.art || null;
    if (!art) {
        try {
            const term = encodeURIComponent([data.artist, data.title].filter(Boolean).join(" "));
            const r2 = await fetch(`https://itunes.apple.com/search?term=${term}&media=music&limit=1`);
            const j2 = await r2.json();
            const hit = j2 && j2.results && j2.results[0];
            if (hit && hit.artworkUrl100) art = hit.artworkUrl100.replace("100x100", "600x600");
        } catch (_) {}
    }
    if (token !== nowPlayingToken) return;

    // A capa (e o espaço que ela ocupa) precisa estar definida ANTES de
    // medir o letreiro — senão a medição roda com um layout mais largo do
    // que o real, e o texto nunca entra em scroll quando devia.
    applyArt(art);

    const label = data.artist ? `${data.artist} — ${data.title}` : data.title;
    if (carTrackInfo) {
        carTrackInfo.hidden = false;
        setMarqueeText(carTrackInfo, label);
    }
    if (currentStation === station) {
        setMarqueeText(nowPlayingSub, label);
        setMediaMetadata({
            title: data.title,
            artist: data.artist || station.name,
            album: data.artist ? station.name : "",
            art: art || station.favicon
        });
    }
}

