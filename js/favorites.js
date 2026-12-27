/* ============================================================
   Rádio Player Online — favoritos, categorias, listas de estações e arrastar-e-soltar
   Parte do app (ver "Mapa dos arquivos" no README). Os arquivos de js/
   compartilham o escopo global e são carregados em ordem pelo index.html.
   ============================================================ */
"use strict";

// ============================================================
// Favoritos / categorias
// ============================================================
function loadFavorites() {
    let raw = null;
    try {
        raw = JSON.parse(localStorage.getItem(LS.fav));
    } catch (_) {}

    if (Array.isArray(raw)) {
        favorites = raw.length ? { Geral: raw } : {};
        persistFavorites();
    } else if (raw && typeof raw === "object") {
        // Só categorias de verdade: um dado estranho aqui impedia o app de abrir.
        favorites = Object.fromEntries(Object.entries(raw).filter(([, list]) => Array.isArray(list)));
    } else {
        favorites = {};
    }

    try {
        categoryOrder = JSON.parse(localStorage.getItem(LS.order)) || [];
    } catch (_) {
        categoryOrder = [];
    }
    if (!Array.isArray(categoryOrder)) categoryOrder = [];
}

// Arquivo importado: { categoria: [estações] }. Qualquer outra coisa (como o
// arquivo de estatísticas) é recusada com um erro, sem tocar nos favoritos.
function checkFavoritesFile(data) {
    const lists = data && typeof data === "object" && !Array.isArray(data) ? Object.values(data) : [];
    const valid =
        lists.length &&
        lists.every((list) => Array.isArray(list) && list.every((s) => s && s.stationuuid && s.url_resolved));
    if (!valid) throw new Error("este arquivo não é de favoritos.");
}

function syncCategoryOrder() {
    const cats = Object.keys(favorites);
    categoryOrder = categoryOrder.filter((c) => cats.includes(c));
    cats.forEach((c) => {
        if (!categoryOrder.includes(c)) categoryOrder.push(c);
    });
    try {
        localStorage.setItem(LS.order, JSON.stringify(categoryOrder));
    } catch (_) {}
}

function getSortedCategoryNames() {
    syncCategoryOrder();
    return [...categoryOrder];
}

function persistFavorites() {
    try {
        localStorage.setItem(LS.fav, JSON.stringify(favorites));
    } catch (_) {
        showToast("Não foi possível salvar os favoritos.");
    }
    syncCategoryOrder();
}

function isFavorited(uuid) {
    return Object.values(favorites).some(
        (list) => Array.isArray(list) && list.some((s) => s.stationuuid === uuid)
    );
}

async function addToFavorites(station) {
    if (isFavorited(station.stationuuid)) {
        showToast(`"${station.name}" já está nos favoritos.`);
        return;
    }
    let category;
    const cats = getSortedCategoryNames();
    if (!cats.length) {
        category = "Geral";
    } else {
        category = await pickCategory({
            title: "Adicionar aos favoritos",
            message: `Em qual categoria colocar "${station.name}"?`
        });
        if (!category) return;
    }
    if (!favorites[category]) favorites[category] = [];
    favorites[category].push(station);
    openCategories.add(category);
    persistFavorites();
    renderFavorites();
    showToast(`"${station.name}" adicionada em "${category}". ⭐`);
}

function removeFromFavorites(uuid, category) {
    const list = favorites[category];
    if (!Array.isArray(list)) return;
    const i = list.findIndex((s) => s.stationuuid === uuid);
    if (i < 0) return;
    const [removed] = list.splice(i, 1);
    persistFavorites();
    renderFavorites();
    showToast(`"${removed.name}" removida de "${category}".`);
}

async function moveViaDialog(station, fromCategory) {
    const target = await pickCategory({
        exclude: [fromCategory],
        title: "Mover rádio",
        message: `Mover "${station.name}" para:`
    });
    if (!target) return;
    moveStation(station.stationuuid, fromCategory, target);
}

function moveStation(uuid, fromCategory, toCategory, insertIndex) {
    const from = favorites[fromCategory];
    if (!Array.isArray(from)) return;
    const i = from.findIndex((s) => s.stationuuid === uuid);
    if (i < 0) return;
    const [st] = from.splice(i, 1);
    if (!favorites[toCategory]) favorites[toCategory] = [];
    const dest = favorites[toCategory];
    if (insertIndex == null || insertIndex < 0 || insertIndex > dest.length) dest.push(st);
    else dest.splice(insertIndex, 0, st);
    openCategories.add(toCategory);
    persistFavorites();
    renderFavorites();
    showToast(
        fromCategory === toCategory
            ? `"${st.name}" reordenada.`
            : `"${st.name}" movida para "${toCategory}".`
    );
}

// ----- gerência de categorias -----
function categoryMenu(category) {
    const order = getSortedCategoryNames();
    const idx = order.indexOf(category);
    const wrap = document.createElement("div");
    const list = document.createElement("div");
    list.className = "modal__choices";
    const add = (label, fn) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "modal__choice";
        b.textContent = label;
        b.addEventListener("click", () => {
            modal.close("__done__");
            fn();
        });
        list.appendChild(b);
    };
    add("✏️ Renomear", () => renameCategory(category));
    if (idx > 0) add("⬆️ Mover para cima", () => reorderCategory(category, -1));
    if (idx < order.length - 1) add("⬇️ Mover para baixo", () => reorderCategory(category, 1));
    add("🗑️ Excluir categoria", () => deleteCategory(category));
    wrap.appendChild(list);
    const modal = buildModal({
        title: `Categoria "${category}"`,
        body: wrap,
        actions: [{ label: "Fechar", variant: "ghost", value: null }]
    });
}

async function renameCategory(category) {
    const name = await promptDialog("Novo nome da categoria:", {
        title: "Renomear categoria",
        defaultValue: category,
        okLabel: "Salvar"
    });
    if (name === null) return;
    const trimmed = name.trim();
    if (!trimmed || trimmed === category) return;
    if (favorites[trimmed]) {
        showToast("Já existe uma categoria com esse nome.");
        return;
    }
    const rebuilt = {};
    getSortedCategoryNames().forEach((c) => {
        rebuilt[c === category ? trimmed : c] = favorites[c];
    });
    favorites = rebuilt;
    categoryOrder = categoryOrder.map((c) => (c === category ? trimmed : c));
    if (openCategories.delete(category)) openCategories.add(trimmed);
    persistFavorites();
    renderFavorites();
    showToast(`Categoria renomeada para "${trimmed}".`);
}

function reorderCategory(category, dir) {
    const order = getSortedCategoryNames();
    const i = order.indexOf(category);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= order.length) return;
    order.splice(j, 0, order.splice(i, 1)[0]);
    categoryOrder = order;
    try {
        localStorage.setItem(LS.order, JSON.stringify(categoryOrder));
    } catch (_) {}
    renderFavorites();
}

async function deleteCategory(category) {
    const count = (favorites[category] || []).length;
    const ok = await confirmDialog(
        count
            ? `Excluir "${category}" e as ${count} rádio(s) dentro dela?`
            : `Excluir a categoria vazia "${category}"?`,
        { title: "Excluir categoria", okLabel: "Excluir", danger: true }
    );
    if (!ok) return;
    delete favorites[category];
    openCategories.delete(category);
    persistFavorites();
    renderFavorites();
    showToast(`Categoria "${category}" excluída.`);
}

async function createCategory() {
    const name = await promptDialog("Nome da nova categoria:", {
        title: "Nova categoria",
        okLabel: "Criar",
        placeholder: "Ex.: Rock, Notícias, Podcasts…"
    });
    if (name === null) return;
    const trimmed = name.trim();
    if (!trimmed) return;
    if (favorites[trimmed]) {
        showToast("Essa categoria já existe.");
        return;
    }
    favorites[trimmed] = [];
    openCategories.add(trimmed);
    persistFavorites();
    renderFavorites();
    showToast(`Categoria "${trimmed}" criada.`);
}

function openCategoryManager() {
    const cats = getSortedCategoryNames();
    const wrap = document.createElement("div");
    const list = document.createElement("div");
    list.className = "modal__choices";
    if (!cats.length) {
        const p = document.createElement("p");
        p.style.margin = "0";
        p.textContent = "Nenhuma categoria ainda. Crie a primeira:";
        wrap.appendChild(p);
    }
    cats.forEach((c) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "modal__choice";
        b.textContent = `${c}  ·  ${(favorites[c] || []).length} rádio(s)`;
        b.addEventListener("click", () => {
            modal.close("__done__");
            categoryMenu(c);
        });
        list.appendChild(b);
    });
    const nb = document.createElement("button");
    nb.type = "button";
    nb.className = "modal__choice";
    nb.textContent = "➕ Nova categoria";
    nb.addEventListener("click", () => {
        modal.close("__done__");
        createCategory();
    });
    list.appendChild(nb);
    wrap.appendChild(list);
    const modal = buildModal({
        title: "Gerenciar categorias",
        body: wrap,
        actions: [{ label: "Fechar", variant: "ghost", value: null }]
    });
}

// ============================================================
// Renderização de estações
// ============================================================
function stationDetails(s) {
    const parts = [];
    if (s.country && String(s.country).trim() && s.country !== "N/A") parts.push(String(s.country).trim());
    const codec = s.codec && String(s.codec).trim() && s.codec !== "N/A" ? String(s.codec).trim() : "";
    const bitrate =
        s.bitrate && String(s.bitrate).trim() && String(s.bitrate) !== "0" && s.bitrate !== "N/A"
            ? String(s.bitrate).trim()
            : "";
    if (codec) parts.push(bitrate ? `${codec} · ${bitrate}kbps` : codec);
    return parts.join("  •  ");
}

function iconButton(glyph, title, extraClass, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "icon-btn " + (extraClass || "");
    b.title = title;
    b.setAttribute("aria-label", title);
    b.textContent = glyph;
    b.addEventListener("click", (e) => {
        e.stopPropagation();
        onClick();
    });
    return b;
}

function buildStationItem(station, type, category) {
    const item = document.createElement("div");
    item.className = "station-item";
    item.dataset.stationuuid = station.stationuuid;
    if (category) item.dataset.category = category;

    const main = document.createElement("button");
    main.type = "button";
    main.className = "station-main";

    let favEl;
    if (station.favicon) {
        favEl = document.createElement("img");
        favEl.className = "station-favicon";
        favEl.alt = "";
        favEl.loading = "lazy";
        favEl.referrerPolicy = "no-referrer";
        favEl.src = preferHttps(station.favicon);
        favEl.addEventListener("error", () => {
            const ph = document.createElement("span");
            ph.className = "station-favicon-ph";
            ph.textContent = "🎵";
            favEl.replaceWith(ph);
        });
    } else {
        favEl = document.createElement("span");
        favEl.className = "station-favicon-ph";
        favEl.textContent = "🎵";
    }

    const text = document.createElement("div");
    text.className = "station-text";
    const nm = document.createElement("span");
    nm.className = "station-name";
    nm.textContent = station.name || "Sem nome";
    const dt = document.createElement("span");
    dt.className = "station-details";
    dt.textContent = stationDetails(station);
    text.append(nm, dt);

    main.append(favEl, text);
    main.addEventListener("click", () => playStream(station));
    item.appendChild(main);

    const actions = document.createElement("div");
    actions.className = "station-actions";

    if (type === "favorites") {
        actions.appendChild(
            iconButton("↔", "Mover para outra categoria", "act-move", () => moveViaDialog(station, category))
        );
        actions.appendChild(
            iconButton("🗑", "Remover dos favoritos", "act-remove", () =>
                removeFromFavorites(station.stationuuid, category)
            )
        );
        item.draggable = true;
        setupStationDrag(item, station, category);
    } else {
        const fav = isFavorited(station.stationuuid);
        const b = iconButton(
            fav ? "★" : "☆",
            fav ? "Já nos favoritos" : "Adicionar aos favoritos",
            "act-fav",
            () => addToFavorites(station)
        );
        if (fav) b.classList.add("is-fav");
        actions.appendChild(b);
    }
    item.appendChild(actions);
    return item;
}

function renderSearchResults(stations) {
    const valid = (stations || []).filter((s) => s && s.stationuuid && s.name && s.url_resolved);
    if (!valid.length) {
        emptyState(searchResults, "Nenhuma estação encontrada. Tente outro termo ou filtro.");
        return;
    }
    searchResults.innerHTML = "";
    const frag = document.createDocumentFragment();
    valid.forEach((s) => frag.appendChild(buildStationItem(s, "search")));
    searchResults.appendChild(frag);
    markPlayingItems();
}

function renderRecents() {
    if (!recentsList) return;
    if (!recents.length) {
        emptyState(recentsList, "Nenhuma rádio tocada ainda.");
        return;
    }
    recentsList.innerHTML = "";
    const frag = document.createDocumentFragment();
    recents.forEach((s) => frag.appendChild(buildStationItem(s, "recents")));
    recentsList.appendChild(frag);
    markPlayingItems();
}

function refreshFavStates() {
    [searchResults, recentsList].forEach((container) => {
        if (!container) return;
        container.querySelectorAll(".station-item").forEach((item) => {
            const b = item.querySelector(".act-fav");
            if (!b) return;
            const fav = isFavorited(item.dataset.stationuuid);
            b.textContent = fav ? "★" : "☆";
            b.classList.toggle("is-fav", fav);
            b.title = fav ? "Já nos favoritos" : "Adicionar aos favoritos";
            b.setAttribute("aria-label", b.title);
        });
    });
}

function renderFavorites() {
    favoritesList.innerHTML = "";
    const cats = getSortedCategoryNames();
    if (!cats.length) {
        emptyState(favoritesList, "Nenhuma rádio favorita ainda. Busque acima e toque na estrela.");
        refreshFavStates();
        return;
    }
    const frag = document.createDocumentFragment();
    cats.forEach((c) => frag.appendChild(buildCategoryBlock(c)));
    favoritesList.appendChild(frag);
    markPlayingItems();
    refreshFavStates();
}

function buildCategoryBlock(category) {
    const stations = favorites[category] || [];
    const isOpen = openCategories.has(category);

    const block = document.createElement("div");
    block.className = "fav-category" + (stations.length ? "" : " fav-category--empty") + (isOpen ? " is-open" : "");
    block.dataset.categoryName = category;

    const header = document.createElement("div");
    header.className = "fav-category__header";

    const handle = document.createElement("span");
    handle.className = "fav-category__handle";
    handle.textContent = "⋮⋮";
    handle.title = "Arrastar para reordenar";
    header.appendChild(handle);

    const nameBtn = document.createElement("button");
    nameBtn.type = "button";
    nameBtn.className = "fav-category__name";
    nameBtn.setAttribute("aria-expanded", isOpen ? "true" : "false");
    const chev = document.createElement("span");
    chev.className = "fav-category__chev";
    chev.setAttribute("aria-hidden", "true");
    chev.textContent = "▸";
    const label = document.createElement("span");
    label.className = "fav-category__label";
    label.textContent = category;
    const count = document.createElement("span");
    count.className = "fav-category__count";
    count.textContent = String(stations.length);
    nameBtn.append(chev, label, count);
    header.appendChild(nameBtn);

    header.appendChild(iconButton("⋯", "Opções da categoria", "", () => categoryMenu(category)));

    const body = document.createElement("div");
    body.className = "fav-category__body" + (isOpen ? "" : " hidden-section");
    if (!stations.length) {
        const hint = document.createElement("p");
        hint.className = "fav-category__empty-hint";
        hint.textContent = "Categoria vazia — mova rádios para cá ou exclua nas opções (⋯).";
        body.appendChild(hint);
    } else {
        stations.forEach((st) => body.appendChild(buildStationItem(st, "favorites", category)));
    }

    nameBtn.addEventListener("click", () => {
        const open = block.classList.toggle("is-open");
        body.classList.toggle("hidden-section", !open);
        nameBtn.setAttribute("aria-expanded", open ? "true" : "false");
        if (open) openCategories.add(category);
        else openCategories.delete(category);
    });

    setupCategoryDrag(block, header, category);
    block.append(header, body);
    return block;
}

// ============================================================
// Drag & drop (desktop)
// ============================================================
function isBefore(e, el) {
    const r = el.getBoundingClientRect();
    return e.clientY < r.top + r.height / 2;
}
function clearDragMarkers() {
    document
        .querySelectorAll(".drag-over-top, .drag-over-bottom")
        .forEach((el) => el.classList.remove("drag-over-top", "drag-over-bottom"));
}

function setupStationDrag(item, station, category) {
    item.addEventListener("dragstart", (e) => {
        dragData = { kind: "station", uuid: station.stationuuid, from: category };
        e.dataTransfer.effectAllowed = "move";
        try {
            e.dataTransfer.setData("text/plain", station.stationuuid);
        } catch (_) {}
        item.classList.add("dragging");
    });
    item.addEventListener("dragend", () => {
        item.classList.remove("dragging");
        clearDragMarkers();
        dragData = null;
    });
    item.addEventListener("dragover", (e) => {
        if (!dragData || dragData.kind !== "station") return;
        e.preventDefault();
        const before = isBefore(e, item);
        item.classList.toggle("drag-over-top", before);
        item.classList.toggle("drag-over-bottom", !before);
    });
    item.addEventListener("dragleave", () => {
        item.classList.remove("drag-over-top", "drag-over-bottom");
    });
    item.addEventListener("drop", (e) => {
        if (!dragData || dragData.kind !== "station") return;
        e.preventDefault();
        e.stopPropagation();
        const d = dragData;
        const targetCat = item.dataset.category;
        const before = isBefore(e, item);
        const targetList = favorites[targetCat] || [];
        let idx = targetList.findIndex((s) => s.stationuuid === item.dataset.stationuuid);
        if (idx < 0) idx = targetList.length;
        else if (!before) idx += 1;
        if (d.from === targetCat) {
            const cur = targetList.findIndex((s) => s.stationuuid === d.uuid);
            if (cur > -1 && cur < idx) idx -= 1;
        }
        clearDragMarkers();
        moveStation(d.uuid, d.from, targetCat, idx);
    });
}

function setupCategoryDrag(block, header, category) {
    header.draggable = true;
    header.addEventListener("dragstart", (e) => {
        dragData = { kind: "category", category };
        e.dataTransfer.effectAllowed = "move";
        try {
            e.dataTransfer.setData("text/plain", category);
        } catch (_) {}
        block.classList.add("dragging");
    });
    header.addEventListener("dragend", () => {
        block.classList.remove("dragging");
        clearDragMarkers();
        dragData = null;
    });
    block.addEventListener("dragover", (e) => {
        if (!dragData || dragData.kind !== "category") return;
        e.preventDefault();
        const before = isBefore(e, block);
        block.classList.toggle("drag-over-top", before);
        block.classList.toggle("drag-over-bottom", !before);
    });
    block.addEventListener("dragleave", () => {
        block.classList.remove("drag-over-top", "drag-over-bottom");
    });
    block.addEventListener("drop", (e) => {
        if (!dragData || dragData.kind !== "category") return;
        e.preventDefault();
        const dragged = dragData.category;
        const before = isBefore(e, block);
        clearDragMarkers();
        dragData = null;
        if (dragged === category) return;
        const order = getSortedCategoryNames();
        order.splice(order.indexOf(dragged), 1);
        let ti = order.indexOf(category);
        if (!before) ti += 1;
        order.splice(ti, 0, dragged);
        categoryOrder = order;
        try {
            localStorage.setItem(LS.order, JSON.stringify(categoryOrder));
        } catch (_) {}
        renderFavorites();
    });
}
