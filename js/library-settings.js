/* ============================================================
   Rádio Player Online — Minha biblioteca: conexão (Configurações)
   Parte do app (ver "Mapa dos arquivos" no README). Os arquivos de js/
   compartilham o escopo global e são carregados em ordem pelo index.html.
   ============================================================ */
"use strict";

// ============================================================
// Minha biblioteca — conexão (Configurações)
// ============================================================
function renderJellyfinSetting() {
    const J = window.Jellyfin;
    const connected = !!J && J.isConfigured();
    libraryOpenButton.hidden = !connected;
    jellyfinSetting.innerHTML = "";
    if (!J) return;

    const p = document.createElement("p");
    if (!connected) {
        p.textContent = "Ouça as músicas do seu servidor Jellyfin aqui no app, junto com as rádios.";
        jellyfinSetting.append(p, libraryButton("Conectar servidor", openJellyfinLogin, "ghost"));
        return;
    }

    let host = J.server;
    try {
        host = new URL(J.server).host;
    } catch (_) {}
    p.textContent = `Conectado como ${J.userName} em ${host}.`;

    const chips = document.createElement("div");
    chips.className = "chips";
    chips.setAttribute("role", "group");
    chips.setAttribute("aria-label", "Qualidade do áudio");
    [
        ["original", "Qualidade original"],
        ["data", "Economizar dados"]
    ].forEach(([q, label]) => {
        const c = document.createElement("button");
        c.type = "button";
        c.className = "chip" + (J.quality === q ? " is-active" : "");
        c.textContent = label;
        c.addEventListener("click", () => {
            J.setQuality(q);
            renderJellyfinSetting();
            showToast(q === "data" ? "MP3 192 kbps a partir da próxima faixa." : "Arquivo original a partir da próxima faixa.");
        });
        chips.appendChild(c);
    });

    const disconnect = libraryButton(
        "Desconectar",
        async () => {
            const ok = await confirmDialog("Desconectar do Jellyfin? O botão 🎵 some até você conectar de novo.", {
                title: "Minha biblioteca",
                okLabel: "Desconectar",
                danger: true
            });
            if (!ok) return;
            if (isTrack(lastStation)) lastStation = null;
            if (isTrack(currentStation)) stopStream();
            else updatePlayButtons(playerBar.dataset.state === "playing");
            queue = { items: [], index: -1 };
            cancelPrefetch();
            Object.keys(libHomeCache).forEach((k) => delete libHomeCache[k]);
            await J.logout();
            renderJellyfinSetting();
            showToast("Jellyfin desconectado.");
        },
        "ghost"
    );
    jellyfinSetting.append(p, chips, disconnect);
}

function modalField(label, input) {
    const l = document.createElement("label");
    l.className = "modal__field";
    const s = document.createElement("span");
    s.textContent = label;
    l.append(s, input);
    return l;
}

function modalInput(type, value, placeholder, autocomplete) {
    const i = document.createElement("input");
    i.className = "input";
    i.type = type;
    i.value = value || "";
    i.placeholder = placeholder || "";
    if (autocomplete) i.autocomplete = autocomplete;
    i.autocapitalize = "off";
    i.spellcheck = false;
    return i;
}

function openJellyfinLogin() {
    const J = window.Jellyfin;
    const wrap = document.createElement("div");
    const intro = document.createElement("p");
    intro.style.margin = "0";
    intro.textContent =
        "Use o endereço https do Tailscale Serve (o celular precisa estar com o Tailscale ligado). A senha não fica salva — só a sessão.";

    const server = modalInput("url", J.server, "https://servidor.tailnet.ts.net", "url");
    server.inputMode = "url";
    const user = modalInput("text", J.userName, "", "username");
    const pass = modalInput("password", "", "", "current-password");

    const error = document.createElement("p");
    error.className = "modal__error";
    error.hidden = true;

    wrap.append(
        intro,
        modalField("Endereço do servidor", server),
        modalField("Usuário", user),
        modalField("Senha", pass),
        error
    );

    let busy = false;
    const submit = async (close) => {
        if (busy) return;
        if (!server.value.trim() || !user.value.trim()) {
            error.textContent = "Preencha o endereço e o usuário.";
            error.hidden = false;
            return;
        }
        busy = true;
        error.hidden = true;
        const btn = modal.actionsEl.lastElementChild;
        btn.disabled = true;
        btn.textContent = "Conectando…";
        try {
            await J.login({
                server: server.value,
                username: user.value.trim(),
                password: pass.value
            });
            close("__done__");
            Object.keys(libHomeCache).forEach((k) => delete libHomeCache[k]);
            renderJellyfinSetting();
            showToast(`Conectado! Toque no 🎵 lá em cima para abrir sua biblioteca.`, 4500);
        } catch (err) {
            error.textContent = err.message || "Não foi possível conectar.";
            error.hidden = false;
            btn.disabled = false;
            btn.textContent = "Conectar";
        } finally {
            busy = false;
        }
    };

    const modal = buildModal({
        title: "Conectar ao Jellyfin",
        body: wrap,
        actions: [
            { label: "Cancelar", variant: "ghost", value: null },
            { label: "Conectar", variant: "primary", onClick: submit }
        ]
    });
    [server, user, pass].forEach((i) =>
        i.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                submit(modal.close);
            }
        })
    );
    setTimeout(() => (server.value ? (user.value ? pass : user) : server).focus(), 40);
}

