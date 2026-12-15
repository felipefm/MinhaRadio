/* ============================================================
   Rádio Player Online — descanso de tela e ouvintes
   Parte do app (ver "Mapa dos arquivos" no README). Os arquivos de js/
   compartilham o escopo global e são carregados em ordem pelo index.html.
   ============================================================ */
"use strict";

// ============================================================
// Descanso de tela (screensaver.js)
// ============================================================
function screensaverStyle() {
    const S = window.RadioScreensaver;
    let id = "";
    try {
        id = localStorage.getItem(LS.screensaverStyle) || "";
    } catch (_) {}
    return S && S.styles.some((st) => st.id === id) ? id : S ? S.defaultStyle : "";
}


function openScreensaver() {
    const S = window.RadioScreensaver;
    if (!S || S.isOpen) return;
    const provider = {
        info() {
            const st = currentStation;
            const radioTrack = carTrackInfo && !carTrackInfo.hidden ? carTrackInfo.textContent : "";
            return {
                title: st ? st.name : "Nada tocando",
                subtitle: st ? radioTrack || playerSubtitle(st) : "",
                art: nowPlayingArt && !nowPlayingArt.hidden ? nowPlayingArt.src : "",
                isTrack: isTrack(st),
                playing: playerBar.dataset.state === "playing"
            };
        },
        trackKey: () => (isTrack(currentStation) ? currentStation.itemId : ""),
        currentTime: () => audioPlayer.currentTime || 0,
        // Arquivo da faixa pra análise: da memória (buffer) ou do servidor.
        async audioData() {
            if (!isTrack(currentStation)) return null;
            const url = currentStation.url_resolved;
            const res = await fetch(url, url.startsWith("blob:") ? {} : { cache: "no-store" });
            if (!res.ok) throw new Error("HTTP " + res.status);
            return res.arrayBuffer();
        }
    };
    S.open(provider, {
        style: screensaverStyle(),
        onClose: (fromHistory) => {
            // O history.back() daqui dispara um popstate que não deve fechar
            // o que estava por baixo (Modo Carro, biblioteca…).
            if (!fromHistory && history.state && history.state.overlay === "screensaver") {
                ignoreNextPop = true;
                history.back();
            }
            const st = playerBar.dataset.state;
            if (window.RadioWakeLock && st !== "playing" && st !== "loading") window.RadioWakeLock.release();
        }
    });
    pushOverlayState("screensaver");
    if (window.RadioWakeLock) window.RadioWakeLock.request();
}

function renderScreensaverSetting() {
    const S = window.RadioScreensaver;
    screensaverSetting.innerHTML = "";
    const p = document.createElement("p");
    p.textContent =
        "Abra pelo 🌌 no Modo Carro ou no painel do player (▴). Toque na tela para sair. Barras: nas músicas da biblioteca seguem a música; nas rádios, é uma animação. Suave: relógio grande e o que toca, com fundo calmo — não baixa nada a mais.";
    screensaverSetting.appendChild(p);
    if (!S) return;
    const chips = document.createElement("div");
    chips.className = "chips";
    chips.setAttribute("role", "group");
    chips.setAttribute("aria-label", "Estilo do descanso de tela");
    const current = screensaverStyle();
    S.styles.forEach(({ id, label }) => {
        const c = document.createElement("button");
        c.type = "button";
        c.className = "chip" + (current === id ? " is-active" : "");
        c.textContent = label;
        c.addEventListener("click", () => {
            try {
                localStorage.setItem(LS.screensaverStyle, id);
            } catch (_) {}
            renderScreensaverSetting();
        });
        chips.appendChild(c);
    });
    const hint = document.createElement("p");
    hint.textContent =
        "Barras: pra seguir a música, o app analisa o arquivo da faixa à parte — se ela ainda não estiver na memória (buffer), baixa de novo, gastando mais dados.";
    screensaverSetting.append(chips, hint);
}

// ============================================================
// Ouvintes (presence.js) — contador anônimo
// ============================================================
function initPresence() {
    if (!window.RadioPresence) return;
    window.RadioPresence.init({
        url: PRESENCE_WORKER_URL,
        getState: () => {
            const st = currentStation;
            if (!st) return { playing: false };
            return {
                playing: playerBar.dataset.state === "playing",
                label: isTrack(st) ? "Minha biblioteca" : st.name || "Rádio",
                kind: isTrack(st) ? "track" : "radio"
            };
        }
    });
}

function timeAgo(ms) {
    const min = Math.max(0, Math.round(ms / 60000));
    if (min < 1) return "agora";
    if (min < 60) return `há ${min} min`;
    const h = Math.floor(min / 60);
    return `há ${h} h ${String(min % 60).padStart(2, "0")} min`;
}

async function showPresenceStatus(box) {
    box.innerHTML = "";
    emptyState(box, "Carregando…");
    try {
        const data = await window.RadioPresence.status();
        box.innerHTML = "";
        const now = data.now || Date.now();
        const h = document.createElement("strong");
        const others = data.listening.filter((l) => !l.mine).length;
        h.textContent = `Ouvindo agora: ${data.listening.length}` + (data.listening.length ? ` (${others} de outras pessoas)` : "");
        box.appendChild(h);
        const ul = document.createElement("ul");
        ul.className = "presence-list";
        data.listening.forEach((l) => {
            const li = document.createElement("li");
            const where = [l.city, l.country].filter(Boolean).join(", ");
            li.textContent =
                `${l.kind === "track" ? "🎵" : "📻"} ${l.label} — ${[l.device, where].filter(Boolean).join(" · ")}` +
                ` · ${timeAgo(now - l.since)}` +
                (l.mine ? " (seu)" : "");
            ul.appendChild(li);
        });
        box.appendChild(ul);
        const used = (data.days || []).filter((d) => d.total);
        const h2 = document.createElement("strong");
        h2.textContent = "Aparelhos por dia (últimos 14)";
        box.appendChild(h2);
        if (!used.length) {
            const p = document.createElement("p");
            p.textContent = "Nenhum uso registrado ainda.";
            box.appendChild(p);
        } else {
            const ul2 = document.createElement("ul");
            ul2.className = "presence-list";
            used.forEach((d) => {
                const li = document.createElement("li");
                const [y, m, dd] = d.day.split("-");
                const others = d.total - d.mine;
                li.textContent = `${dd}/${m}/${y}: ${d.total} aparelho(s) — ${d.mine} seu(s), ${others} de outras pessoas`;
                ul2.appendChild(li);
            });
            box.appendChild(ul2);
        }
    } catch (err) {
        emptyState(box, err.message || "Não foi possível carregar.");
    }
}

function askPresenceToken() {
    const wrap = document.createElement("div");
    const intro = document.createElement("p");
    intro.style.margin = "0";
    intro.textContent =
        "A chave do painel é a READ_TOKEN que você definiu no Worker. Com ela, este aparelho mostra quem está ouvindo e passa a contar como seu.";
    const input = modalInput("password", "", "", "off");
    wrap.append(intro, modalField("Chave do painel", input));
    const modal = buildModal({
        title: "Painel de ouvintes",
        body: wrap,
        actions: [
            { label: "Cancelar", variant: "ghost", value: null },
            {
                label: "Salvar",
                variant: "primary",
                onClick: (close) => {
                    if (!input.value.trim()) return;
                    window.RadioPresence.setToken(input.value);
                    close("__done__");
                    renderPresenceSetting();
                }
            }
        ]
    });
    input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") modal.actionsEl.lastElementChild.click();
    });
    setTimeout(() => input.focus(), 40);
}

function renderPresenceSetting() {
    const P = window.RadioPresence;
    presenceSetting.innerHTML = "";
    const p = document.createElement("p");
    if (!P || !P.configured) {
        p.textContent = "Contador de ouvintes não configurado neste app (ver README).";
        presenceSetting.appendChild(p);
        return;
    }
    p.textContent =
        "Enquanto toca, o app manda a cada 2 minutos um sinal anônimo pra contar quantas pessoas estão ouvindo: um código aleatório deste aparelho, o nome da rádio (nas músicas da biblioteca, só \"Minha biblioteca\") e o tipo de aparelho. A Cloudflare acrescenta país e cidade aproximados. Nada de nome, e-mail ou IP guardado.";
    const chips = document.createElement("div");
    chips.className = "chips";
    chips.setAttribute("role", "group");
    chips.setAttribute("aria-label", "Sinal anônimo");
    [
        [true, "Enviar sinal"],
        [false, "Não enviar"]
    ].forEach(([value, label]) => {
        const c = document.createElement("button");
        c.type = "button";
        c.className = "chip" + (P.enabled === value ? " is-active" : "");
        c.textContent = label;
        c.addEventListener("click", () => {
            P.setEnabled(value);
            renderPresenceSetting();
        });
        chips.appendChild(c);
    });
    presenceSetting.append(p, chips);

    if (!P.hasToken) {
        presenceSetting.appendChild(libraryButton("Tenho a chave do painel", askPresenceToken, "ghost"));
        return;
    }
    const box = document.createElement("div");
    box.className = "presence-box";
    const row = document.createElement("div");
    row.className = "chips";
    row.append(
        libraryButton("👥 Ver quem está ouvindo", () => showPresenceStatus(box), "ghost"),
        libraryButton(
            "Remover chave",
            () => {
                P.setToken("");
                renderPresenceSetting();
            },
            "ghost"
        )
    );
    presenceSetting.append(row, box);
}
