/* ============================================================
   Rádio Player Online — Minha biblioteca: tela
   Parte do app (ver "Mapa dos arquivos" no README). Os arquivos de js/
   compartilham o escopo global e são carregados em ordem pelo index.html.
   ============================================================ */
"use strict";

// ============================================================
// Minha biblioteca — tela (navegação em pilha, como pastas)
// Cada nível entra no histórico, então o "voltar" do Android sobe um
// nível; no topo, fecha a tela.
// ============================================================
const LIB_TABS = {
    playlists: { label: "Playlists", load: (start) => window.Jellyfin.playlists({ start }) },
    albums: { label: "Álbuns", load: (start) => window.Jellyfin.albums({ start }) },
    artists: { label: "Artistas", load: (start) => window.Jellyfin.artists({ start }) },
    favorites: { label: "Favoritas", load: (start) => window.Jellyfin.favoriteTracks({ start }) }
};

function openLibrary() {
    if (!window.Jellyfin || !window.Jellyfin.isConfigured()) {
        openSheet(settingsSheet);
        return;
    }
    libraryScreen.hidden = false;
    document.body.style.overflow = "hidden";
    libStack = [{ type: "home", tab: "playlists" }];
    pushLibraryState();
    renderLibraryView();
}

function closeLibrary(fromHistory) {
    if (libraryScreen.hidden) return;
    libraryScreen.hidden = true;
    document.body.style.overflow = "";
    librarySearchInput.blur();
    libToken++;
    if (!fromHistory) {
        const depth = history.state && history.state.overlay === "library" ? history.state.depth : 0;
        if (depth) history.go(-depth);
    }
    libStack = [];
}

function pushLibraryState() {
    try {
        history.pushState({ overlay: "library", depth: libStack.length }, "");
    } catch (_) {}
}

function libraryPush(view) {
    const cur = libStack[libStack.length - 1];
    if (cur) cur.scroll = libraryBody.scrollTop;
    libStack.push(view);
    pushLibraryState();
    renderLibraryView();
}

// Chamado pelo popstate: volta pro nível guardado no histórico.
function libraryGoTo(depth) {
    libStack = libStack.slice(0, Math.max(1, depth));
    renderLibraryView();
}

function loadLibraryView(view, start = 0) {
    const J = window.Jellyfin;
    switch (view.type) {
        case "home":
            return LIB_TABS[view.tab].load(start);
        case "album":
            return J.albumTracks(view.item.Id);
        case "playlist":
            return J.playlistTracks(view.item.Id);
        case "artist":
            return J.artistAlbums(view.item.Id);
        case "mix":
            return J.instantMix(view.item.Id);
        case "search":
            return J.search(view.term);
    }
    return Promise.resolve(null);
}

function libraryError(err) {
    emptyState(libraryList, (err && err.message) || "Erro ao carregar.");
    if (err && err.kind === "auth") {
        showToast(err.message, 4500);
    }
}

async function renderLibraryView() {
    const view = libStack[libStack.length - 1];
    if (!view) return;
    const token = ++libToken;
    const isHome = view.type === "home";

    libraryHome.hidden = !isHome;
    libraryTitle.textContent = isHome ? "Minha biblioteca" : view.title;
    libraryActions.hidden = true;
    libraryActions.innerHTML = "";
    libraryMoreButton.hidden = true;
    if (isHome) {
        libraryTabs.querySelectorAll(".tab").forEach((t) => t.classList.toggle("is-active", t.dataset.tab === view.tab));
    }

    // Dados ficam guardados: voltar um nível não busca tudo de novo.
    let data = isHome ? libHomeCache[view.tab] : view.data;
    if (!data) {
        emptyState(libraryList, "Carregando…");
        try {
            const res = await loadLibraryView(view);
            let items = (res && res.Items) || [];
            // Mix: a lista mostrada é exatamente a fila que vai tocar.
            if (view.type === "mix") items = uniqueTracks(items.filter(isAudioItem), { byKey: true });
            noteFavorites(items);
            data = { items, total: (res && res.TotalRecordCount) || items.length };
        } catch (err) {
            if (token === libToken) libraryError(err);
            return;
        }
        if (isHome) libHomeCache[view.tab] = data;
        else view.data = data;
    }
    if (token !== libToken) return;

    drawLibraryView(view, data);
    libraryBody.scrollTop = view.scroll || 0;
    if (view.autoplay) {
        view.autoplay = false;
        playQueue(data.items);
    }
}

async function loadMoreLibrary() {
    const view = libStack[libStack.length - 1];
    if (!view || view.type !== "home") return;
    const data = libHomeCache[view.tab];
    if (!data) return;
    libraryMoreButton.disabled = true;
    try {
        const res = await loadLibraryView(view, data.items.length);
        noteFavorites((res && res.Items) || []);
        data.items = data.items.concat((res && res.Items) || []);
        data.total = (res && res.TotalRecordCount) || data.total;
        const keep = libraryBody.scrollTop;
        drawLibraryView(view, data);
        libraryBody.scrollTop = keep;
    } catch (err) {
        showToast(err.message || "Erro ao carregar.", 4000);
    } finally {
        libraryMoreButton.disabled = false;
    }
}

function libraryButton(label, onClick, variant = "secondary") {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn btn--sm btn--" + variant;
    b.textContent = label;
    b.addEventListener("click", onClick);
    return b;
}

function formatDuration(ticks) {
    if (!ticks) return "";
    const s = Math.round(ticks / 1e7);
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

// Linha de lista no mesmo visual das rádios (.station-item), pra que o
// destaque de "tocando agora" (markPlayingItems) funcione igual.
function buildLibraryRow({ uuid, title, subtitle, art, placeholder = "🎵", onClick, action }) {
    const item = document.createElement("div");
    item.className = "station-item library-row";
    if (uuid) item.dataset.stationuuid = uuid;

    const main = document.createElement("button");
    main.type = "button";
    main.className = "station-main";

    const ph = () => {
        const s = document.createElement("span");
        s.className = "station-favicon-ph" + (/^\d+$/.test(placeholder) ? " is-number" : "");
        s.textContent = placeholder;
        return s;
    };
    let artEl;
    if (art) {
        artEl = document.createElement("img");
        artEl.className = "station-favicon";
        artEl.alt = "";
        artEl.loading = "lazy";
        artEl.src = art;
        artEl.addEventListener("error", () => artEl.replaceWith(ph()));
    } else {
        artEl = ph();
    }

    const text = document.createElement("div");
    text.className = "station-text";
    const nm = document.createElement("span");
    nm.className = "station-name";
    nm.textContent = title || "Sem título";
    const dt = document.createElement("span");
    dt.className = "station-details";
    dt.textContent = subtitle || "";
    text.append(nm, dt);

    main.append(artEl, text);
    main.addEventListener("click", onClick);
    item.appendChild(main);

    if (action) {
        const actions = document.createElement("div");
        actions.className = "station-actions";
        const b = iconButton(action.glyph, action.title, action.favId ? "fav-btn" : "", action.onClick);
        if (action.favId) {
            b.dataset.favId = action.favId;
            setFavGlyph(b, !!favState.get(action.favId));
        }
        actions.appendChild(b);
        item.appendChild(actions);
    }
    return item;
}

function openLibraryItem(item) {
    const kind = { MusicAlbum: "album", Playlist: "playlist", MusicArtist: "artist" }[item.Type];
    if (kind) libraryPush({ type: kind, item, title: item.Name || "Sem título" });
}

// Toca um álbum/playlist direto da lista, sem abrir.
async function quickPlay(item) {
    try {
        const res =
            item.Type === "Playlist"
                ? await window.Jellyfin.playlistTracks(item.Id)
                : await window.Jellyfin.albumTracks(item.Id);
        playQueue((res && res.Items) || []);
    } catch (err) {
        showToast(err.message || "Erro ao carregar.", 4000);
    }
}

// Mix parecido / do artista: abre a lista montada e já começa a tocar.
function openMix(item) {
    libraryPush({ type: "mix", item, title: "Mix: " + (item.Name || "Sem título"), autoplay: true });
}

function itemSubtitle(item) {
    switch (item.Type) {
        case "MusicAlbum":
            return [item.AlbumArtist, item.ProductionYear].filter(Boolean).join(" · ") || "Álbum";
        case "Playlist":
            return "Playlist";
        case "MusicArtist":
            return "Artista";
        case "Audio":
            return [item.AlbumArtist || (item.Artists || []).join(", "), formatDuration(item.RunTimeTicks)]
                .filter(Boolean)
                .join(" · ");
    }
    return "";
}

function drawLibraryView(view, data) {
    const J = window.Jellyfin;
    const items = data.items;
    const tracks = items.filter((i) => i.Type === "Audio");

    // Ações do topo nas telas de detalhe.
    if (view.type === "album" || view.type === "playlist") {
        libraryActions.append(
            libraryButton("▶ Tocar", () => playQueue(tracks), "primary"),
            libraryButton("🔀 Aleatório", () => playQueue(tracks, 0, { shuffle: true })),
            libraryButton("🎲 Mix parecido", () => openMix(view.item))
        );
        libraryActions.hidden = false;
    } else if (view.type === "artist") {
        libraryActions.append(libraryButton("🎲 Mix do artista", () => openMix(view.item), "primary"));
        libraryActions.hidden = false;
    } else if ((view.type === "mix" || (view.type === "home" && view.tab === "favorites")) && tracks.length) {
        libraryActions.append(
            libraryButton("▶ Tocar", () => playQueue(tracks), "primary"),
            libraryButton("🔀 Aleatório", () => playQueue(tracks, 0, { shuffle: true }))
        );
        libraryActions.hidden = false;
    }

    if (!items.length) {
        const msg =
            view.type === "search"
                ? "Nada encontrado para essa busca."
                : view.type === "home" && view.tab === "favorites"
                  ? "Nenhuma música favorita ainda. Toque no ♡ de uma música para adicionar."
                  : view.type === "home"
                    ? `Nenhum item em ${LIB_TABS[view.tab].label.toLowerCase()}.`
                  : "Vazio.";
        emptyState(libraryList, msg);
        return;
    }

    libraryList.innerHTML = "";
    const frag = document.createDocumentFragment();
    items.forEach((item) => {
        if (item.Type === "Audio") {
            const idx = tracks.indexOf(item);
            const num = view.type === "album" && item.IndexNumber ? String(item.IndexNumber) : "🎵";
            frag.appendChild(
                buildLibraryRow({
                    uuid: "jf-" + item.Id,
                    title: item.Name,
                    subtitle: itemSubtitle(item),
                    art: view.type === "album" ? "" : J.imageUrl(item, 96),
                    placeholder: num,
                    onClick: () => playQueue(tracks, idx),
                    action: { glyph: "♡", title: "Favoritar", favId: item.Id, onClick: () => toggleFavorite(item.Id) }
                })
            );
            return;
        }
        const playable = item.Type === "MusicAlbum" || item.Type === "Playlist";
        frag.appendChild(
            buildLibraryRow({
                title: item.Name,
                subtitle: itemSubtitle(item),
                art: J.imageUrl(item, 96),
                placeholder: item.Type === "MusicArtist" ? "🎤" : item.Type === "Playlist" ? "📃" : "💿",
                onClick: () => openLibraryItem(item),
                action: playable ? { glyph: "▶", title: "Tocar", onClick: () => quickPlay(item) } : null
            })
        );
    });
    libraryList.appendChild(frag);
    libraryMoreButton.hidden = !(view.type === "home" && items.length < data.total);
    markPlayingItems();
}

function searchLibrary() {
    const term = librarySearchInput.value.trim();
    if (!term) return;
    librarySearchInput.blur();
    libraryPush({ type: "search", term, title: `Busca: ${term}` });
}

