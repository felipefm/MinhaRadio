"use strict";
/* Cada teste abre o app do zero (armazenamento limpo) num iframe.
   `a.g("expr")` lê/roda algo no escopo do app; `a.T` é o simulador. */
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function eq(got, want, what = "valor") {
    const a = JSON.stringify(got);
    const b = JSON.stringify(want);
    if (a !== b) throw new Error(`${what}: esperava ${b}, veio ${a}`);
}
function ok(v, what) {
    if (!v) throw new Error(what);
}
async function until(fn, what, ms = 2500) {
    const end = Date.now() + ms;
    for (;;) {
        const v = await fn();
        if (v) return v;
        if (Date.now() > end) throw new Error("não aconteceu: " + what);
        await wait(10);
    }
}

let frame = null;
async function app({ storage = {}, keep = false } = {}) {
    if (frame) frame.remove();
    if (!keep) {
        localStorage.clear();
        await new Promise((r) => {
            const d = indexedDB.deleteDatabase("radioAnalyticsDB");
            d.onsuccess = d.onerror = r;
        });
    }
    Object.entries(storage).forEach(([k, v]) => localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)));
    frame = document.createElement("iframe");
    const loaded = new Promise((r) => (frame.onload = r));
    frame.src = "/__app__.html";
    document.getElementById("stage").appendChild(frame);
    await loaded;
    const w = frame.contentWindow;
    await until(() => w.radioData && w.radioData.db, "IndexedDB pronto");
    const a = {
        w,
        T: w.T,
        g: (s) => w.eval(s),
        $: (id) => w.document.getElementById(id),
        all: (s) => [...w.document.querySelectorAll(s)],
        state: () => a.$("playerBar").dataset.state,
        toast: () => a.$("toastMessage").textContent,
        play: async (st) => {
            w.__st = st;
            w.eval("playStream(__st)");
            await until(() => a.state() === "playing", "tocar " + st.name);
            await wait(20);
        },
        stat: (id) => w.radioData.getStationData(id),
        modal: async (label) => (await until(() => a.all(".modal button").find((b) => b.textContent.includes(label)), "botão " + label)).click(),
        importFile: (obj) => {
            const dt = new w.DataTransfer();
            dt.items.add(new w.File([JSON.stringify(obj)], "x.json"));
            a.$("importFile").files = dt.files;
            a.$("importFile").dispatchEvent(new w.Event("change"));
        }
    };
    return a;
}
const R = (n, extra) => ({ stationuuid: "r" + n, name: "Rádio " + n, url_resolved: `https://r${n}/a`, url: "", favicon: "", country: "Brasil", codec: "MP3", bitrate: 128, ...extra });
const names = (a, sel) => a.all(sel).map((e) => e.textContent);

// ===================== Comportamento que já funciona =====================
test("abre sem erros e com versão igual em todo lugar", async () => {
    const a = await app();
    eq(a.T.errors, [], "erros");
    const [sw, html, md] = await Promise.all(["/sw.js", "/index.html", "/README.md"].map((u) => fetch(u).then((r) => r.text())));
    const v = /radio-player-v([\d.]+)'/.exec(sw)[1];
    ok(sw.includes("Online v" + v) && html.includes(`about-version">v${v}<`) && md.split("\n")[0].includes("v" + v), "versões diferentes");
});
test("todo script do index.html está no cache offline e existe", async () => {
    const [sw, html] = await Promise.all(["/sw.js", "/index.html"].map((u) => fetch(u).then((r) => r.text())));
    const assets = [...sw.matchAll(/'\.\/([^']+)'/g)].map((m) => m[1]);
    for (const m of html.matchAll(/<script src="([^":]+)"/g)) ok(assets.includes(m[1]), "fora do sw.js: " + m[1]);
    for (const f of assets) ok((await fetch("/" + f)).ok, "não existe: " + f);
});
test("tocar rádio: tela, recentes, clique e trava de tela", async () => {
    const a = await app();
    await a.play(R(1));
    eq(a.$("nowPlaying").textContent, "Rádio 1");
    eq(a.$("stopButton").disabled, false, "parar desativado");
    eq(names(a, "#recentsList .station-name"), ["Rádio 1"]);
    eq((await a.stat("r1")).clicks, 1);
    ok(a.T.locks >= 1, "tela não ficou ligada");
});
test("parar rádio volta ao estado parado", async () => {
    const a = await app();
    await a.play(R(1));
    a.$("stopButton").click();
    eq(a.state(), "idle");
    eq(a.T.state.src, "");
    eq(a.$("nowPlaying").textContent, "Nenhuma rádio tocando");
});
test("URL principal falha: usa a alternativa", async () => {
    const a = await app();
    a.T.audio["https://r1/a"] = "fail";
    await a.play(R(1, { url: "https://r1/b" }));
    eq(a.T.plays, ["https://r1/a", "https://r1/b"]);
});
test("rádio fora do ar: avisa e para, sem ficar tentando", async () => {
    const a = await app();
    a.T.speed = 100;
    a.T.audio["https://r1/a"] = "fail";
    a.w.__st = R(1);
    a.g("playStream(__st)");
    await until(() => a.state() === "idle", "parar");
    await wait(150);
    ok(a.toast().includes("Não foi possível tocar"), a.toast());
    eq(a.T.plays.length, 1, "tentativas");
});
test("trocar de rádio soma o tempo na anterior", async () => {
    const a = await app();
    await a.play(R(1));
    a.T.skew = 100000;
    await a.play(R(2));
    await until(async () => (await a.stat("r1")).totalTime >= 100, "tempo gravado");
    eq((await a.stat("r1")).clicks, 1);
});
test("menos de 5 segundos não conta tempo", async () => {
    const a = await app();
    await a.play(R(1));
    a.T.skew = 3000;
    a.$("stopButton").click();
    await wait(50);
    eq((await a.stat("r1")).totalTime, 0);
});
test("Top e presets do carro em ordem de tempo", async () => {
    const a = await app();
    for (const [n, t] of [[1, 50], [2, 500]])
        await a.w.radioData.saveStationData({ stationId: "r" + n, name: "Rádio " + n, url: `https://r${n}/a`, clicks: 1, totalTime: t });
    await a.g("updateTopRadios()");
    eq(names(a, ".top-radio-btn"), ["1. Rádio 2", "2. Rádio 1"]);
    a.$("carModeButton").click();
    await until(() => a.all(".car-preset").length === 2, "presets");
    a.$("carNextButton").click();
    await until(() => a.$("nowPlaying").textContent === "Rádio 2", "tocar preset");
    a.$("carNextButton").click();
    await until(() => a.$("nowPlaying").textContent === "Rádio 1", "próximo preset");
});
test("busca: servidor caído passa para o próximo", async () => {
    const a = await app();
    a.T.routes.push([/fi1\.api/, () => [R(1), R(2)]]);
    a.$("searchOpenButton").click();
    a.$("searchInput").value = "rock";
    a.$("searchButton").click();
    await until(() => a.all("#searchResults .station-item").length === 2, "resultados");
    ok(a.T.fetches.some((f) => f.url.includes("de1.api")), "não tentou o primeiro");
});
const hang = (url, o) =>
    new Promise((_, no) => o.signal.addEventListener("abort", () => no(new DOMException("simulado", "AbortError"))));
test("busca: servidor que não responde passa para o próximo", async () => {
    const a = await app();
    a.T.speed = 100;
    a.T.routes.push([/de1\.api/, hang], [/fi1\.api/, () => [R(1)]]);
    a.$("searchInput").value = "rock";
    a.$("searchButton").click();
    await until(() => a.all("#searchResults .station-item").length === 1, "resultados");
});
test("busca: uma nova busca cancela a anterior", async () => {
    const a = await app();
    a.T.routes.push([/name=velha/, hang], [/name=nova/, () => [R(2)]]);
    for (const t of ["velha", "nova"]) {
        a.$("searchInput").value = t;
        a.$("searchButton").click();
    }
    await until(() => a.all("#searchResults .station-item").length === 1, "resultados");
    await wait(50);
    eq(names(a, "#searchResults .station-name"), ["Rádio 2"]);
    eq(a.T.fetches.filter((f) => f.url.includes("velha")).length, 1, "tentativas da antiga");
});
test("busca: todos caídos mostra aviso; 'voltar' fecha a tela", async () => {
    const a = await app();
    a.$("searchOpenButton").click();
    a.$("searchInput").value = "rock";
    a.$("searchButton").click();
    await until(() => a.$("searchResults").textContent.includes("Não foi possível buscar"), "aviso");
    a.w.history.back();
    await until(() => a.$("searchScreen").hidden, "fechar");
});
test("favoritos: adicionar, mover, renomear, excluir e recarregar", async () => {
    let a = await app();
    a.w.__st = R(1);
    await a.g("addToFavorites(__st)");
    eq(a.g("Object.keys(favorites)"), ["Geral"]);
    a.g("moveStation('r1','Geral','Rock')");
    a.g("renameCategory('Rock')");
    (await until(() => a.all(".modal input")[0], "campo")).value = "Metal";
    await a.modal("Salvar");
    await until(() => a.g("!!favorites.Metal"), "renomear");
    a = await app({ keep: true });
    eq(a.g("favorites.Metal.length"), 1);
    a.g("deleteCategory('Metal')");
    await a.modal("Excluir");
    await until(() => a.g("!favorites.Metal"), "excluir");
});
test("importar favoritos válidos substitui os atuais", async () => {
    const a = await app({ storage: { radioFavorites: { Velha: [R(1)] } } });
    a.importFile({ Nova: [R(2), R(3)], Vazia: [] });
    await a.modal("Substituir");
    await until(() => a.g("!!favorites.Nova"), "importar");
    eq(a.g("Object.keys(favorites)"), ["Nova", "Vazia"]);
    eq(a.g("favorites.Nova.length"), 2);
});
test("tema, volume e mudo são lembrados", async () => {
    let a = await app({ storage: { radioTheme: "light" } });
    a.$("themeToggleButton").click();
    a.$("volumeDown").click();
    await wait(30);
    a = await app({ keep: true });
    ok(a.w.document.body.classList.contains("dark-theme"), "tema");
    eq(a.$("volumeDisplay").textContent, "90%");
    a.$("muteButton").click();
    eq(a.$("volumeDisplay").textContent, "0%");
    a.$("muteButton").click();
    eq(a.$("volumeDisplay").textContent, "90%");
});
test("sleep timer desliga e devolve o volume", async () => {
    const a = await app();
    await a.play(R(1));
    a.g("setSleepTimer(15)");
    a.T.skew = 16 * 60000;
    await until(() => a.state() === "idle", "desligar", 7000);
    eq(a.g("audioPlayer.volume"), 1);
});
test("carro + descanso de tela: 'voltar' fecha um de cada vez", async () => {
    const a = await app();
    a.$("carModeButton").click();
    a.$("carScreensaverButton").click();
    ok(a.w.RadioScreensaver.isOpen, "descanso abriu");
    await wait(50);
    a.w.history.back();
    await until(() => !a.w.RadioScreensaver.isOpen, "fechar descanso");
    eq(a.$("carModeScreen").hidden, false, "carro fechou junto");
    a.w.history.back();
    await until(() => a.$("carModeScreen").hidden, "fechar carro");
});
test("notificação/volante: parar e tocar retoma a última rádio", async () => {
    const a = await app();
    await a.play(R(1));
    a.T.media.pause();
    eq(a.state(), "idle");
    a.T.media.play();
    await until(() => a.state() === "playing", "retomar");
    eq(a.$("nowPlaying").textContent, "Rádio 1");
});
test("ouvintes: envia sinal ao tocar e avisa ao parar", async () => {
    const a = await app();
    a.T.speed = 50;
    await a.play(R(1));
    const ping = await until(() => a.T.fetches.find((f) => f.url.endsWith("/ping")), "ping");
    eq(JSON.parse(ping.body).label, "Rádio 1");
    a.$("stopButton").click();
    await until(() => a.T.beacons.some((b) => b.url.endsWith("/bye")), "bye");
});

// ---------- Biblioteca ----------
const JF = { radioJellyfin: { server: "https://jellyfin", token: "t", userId: "u", userName: "eu", deviceId: "d", quality: "original" } };
const song = (n) => ({ Id: "m" + n, Name: "Música " + n, Type: "Audio", Artists: ["Banda"], AlbumArtist: "Banda", Album: "Disco", RunTimeTicks: 2e9, UserData: { IsFavorite: false } });
async function library() {
    const a = await app({ storage: JF });
    a.T.routes.push(
        [/jellyfin\/Items\?.*SortBy=Random/, () => ({ Items: [1, 1, 2, 3].map(song) })],
        [/jellyfin\/Items\?.*Playlist/, () => ({ Items: [{ Id: "p1", Name: "Lista", Type: "Playlist" }], TotalRecordCount: 1 })],
        [/jellyfin\/Playlists/, () => ({ Items: [1, 2, 3].map(song) })],
        [/jellyfin\/UserFavoriteItems/, () => new Response(null, { status: 204 })],
        [/jellyfin\/System/, () => ({})]
    );
    a.queue = async () => {
        a.w.__q = [1, 2, 3].map(song);
        a.g("playQueue(__q)");
        await until(() => a.state() === "playing", "tocar fila");
        await wait(20);
    };
    return a;
}
test("biblioteca: abrir playlist, tocar e 'voltar' um nível", async () => {
    const a = await library();
    a.$("libraryOpenButton").click();
    (await until(() => a.all("#libraryList .station-main")[0], "lista")).click();
    await until(() => a.all("#libraryList .station-item").length === 3, "faixas");
    a.all("#libraryList .station-main")[1].click();
    await until(() => a.$("nowPlaying").textContent === "Música 2", "tocar");
    a.w.history.back();
    await until(() => a.$("libraryTitle").textContent === "Minha biblioteca", "voltar");
});
test("fila: próxima, anterior, fim da faixa e fim da fila", async () => {
    const a = await library();
    await a.queue();
    a.$("stopButton").click();
    await until(() => a.$("nowPlaying").textContent === "Música 2", "próxima");
    a.$("queuePrevButton").click();
    await until(() => a.$("nowPlaying").textContent === "Música 1", "anterior");
    a.g("playQueueIndex(2)");
    await until(() => a.$("nowPlaying").textContent === "Música 3", "última");
    a.T.drop("ended");
    await until(() => a.state() === "idle", "fim da fila");
    eq(await a.stat("jf-m1"), undefined, "faixa nas estatísticas");
});
test("faixa: pausar e retomar no mesmo ponto", async () => {
    const a = await library();
    await a.queue();
    a.T.state.time = 42;
    a.$("playButton").click();
    await until(() => a.state() === "paused", "pausar");
    a.$("playButton").click();
    await until(() => a.state() === "playing", "retomar");
    eq(a.T.state.time, 42);
});
test("próxima faixa é baixada antes e toca da memória", async () => {
    const a = await library();
    a.T.routes.push([/jellyfin\/Audio\/m2/, () => new Response("audio")]);
    a.T.speed = 100;
    await a.queue();
    await until(() => a.$("queueStatus").textContent.includes("pronta"), "buffer");
    a.T.drop("ended");
    await until(() => a.$("nowPlaying").textContent === "Música 2", "trocar");
    ok(a.T.state.src.startsWith("blob:"), "não usou a memória");
});
test("aleatório não repete faixa; favoritar envia ao servidor", async () => {
    const a = await library();
    await a.g("shuffleAll()");
    eq(a.g("queue.items.length"), 3);
    await until(() => a.state() === "playing", "tocar");
    a.$("trackFavButton").click();
    await until(() => a.T.fetches.some((f) => f.url.includes("UserFavoriteItems") && f.method === "POST"), "favoritar");
});
test("faixa com arquivo ruim: mostra o erro do arquivo", async () => {
    const a = await library();
    a.w.__q = [song(1)];
    const url = a.g("window.Jellyfin.streamUrl(__q[0])");
    a.T.audio[url] = "fail";
    a.g("playQueue(__q)");
    await until(() => a.toast().includes("não é suportado"), "aviso");
    eq(a.state(), "idle");
});

// ===================== Bugs =====================
test("bug 1: parar carregando não toca a URL alternativa", async () => {
    const a = await app();
    a.T.audio["https://r1/a"] = "hang";
    a.w.__st = R(1, { url: "https://r1/b" });
    a.g("playStream(__st)");
    a.$("stopButton").click();
    await wait(80);
    eq(a.T.plays, ["https://r1/a"]);
    eq(a.T.state.paused, true, "pausado");
    ok(!a.toast().includes("Não foi possível"), "erro falso: " + a.toast());
});
test("bug 1: pausar faixa carregando pausa, e retomar funciona", async () => {
    const a = await library();
    a.w.__q = [1, 2].map(song);
    const url = a.g("window.Jellyfin.streamUrl(__q[0])");
    a.T.audio[url] = "hang";
    a.g("playQueue(__q)");
    a.$("playButton").click();
    await wait(80);
    eq(a.state(), "paused");
    ok(!a.toast().includes("não tocou"), "erro falso: " + a.toast());
    a.T.audio[url] = "ok";
    a.$("playButton").click();
    await until(() => a.state() === "playing", "retomar");
    await until(() => a.$("nowPlaying").textContent === "Música 1", "nome da faixa");
});
test("bug 2: importar o arquivo de estatísticas não apaga os favoritos", async () => {
    let a = await app({ storage: { radioFavorites: { Minha: [R(1)] } } });
    a.importFile({ exportDate: "2026-12-27", totalStations: 1, stations: [{ stationId: "x" }] });
    await wait(80);
    const b = a.all(".modal button").find((x) => x.textContent.includes("Substituir"));
    if (b) b.click();
    await until(() => a.toast().includes("Erro ao importar"), "aviso");
    a = await app({ keep: true });
    eq(a.T.errors, [], "erros ao reabrir");
    eq(names(a, ".fav-category__label"), ["Minha"]);
});
test("bug 2: app já estragado por uma importação ruim volta a abrir", async () => {
    const a = await app({ storage: { radioFavorites: { exportDate: "2026", Boa: [R(1)] } } });
    eq(a.T.errors, [], "erros");
    eq(names(a, ".fav-category__label"), ["Boa"]);
});
test("bug 3: parar libera a tela", async () => {
    const a = await app();
    await a.play(R(1));
    await wait(30);
    a.$("stopButton").click();
    await wait(50);
    eq(a.T.locks, 0, "travas ativas");
});
test("bug 4: fechar o app não perde o tempo ouvido", async () => {
    let a = await app();
    await a.play(R(1));
    a.T.skew = 100000;
    a.w.dispatchEvent(new a.w.Event("pagehide"));
    await wait(50);
    a = await app({ keep: true });
    ok((await a.stat("r1")).totalTime >= 100, "tempo perdido");
});
test("bug 5: tocar de novo a mesma rádio mantém o tempo", async () => {
    const a = await app();
    await a.play(R(1));
    a.T.skew = 3600000;
    await a.play(R(1));
    await wait(50);
    const s = await a.stat("r1");
    ok(s.totalTime >= 3600, "tempo: " + s.totalTime);
    eq(s.clicks, 2);
});
test("bug 6: ▶ retoma a última rádio depois de parar (barra e carro)", async () => {
    const a = await app();
    eq(a.$("playButton").disabled, true, "▶ sem nada tocado antes");
    await a.play(R(1));
    a.$("stopButton").click();
    a.$("playButton").click();
    await until(() => a.state() === "playing", "retomar na barra");
    a.$("carModeButton").click();
    a.$("carPlayButton").click();
    eq(a.state(), "idle");
    a.$("carPlayButton").click();
    await until(() => a.state() === "playing", "retomar no carro");
});
test("bug 6: áudio bloqueado pelo navegador deixa o ▶ utilizável", async () => {
    const a = await app();
    a.T.audio["https://r1/a"] = "blocked";
    a.w.__st = R(1);
    a.g("playStream(__st)");
    await until(() => a.toast().includes("Toque no ▶"), "aviso");
    a.T.audio["https://r1/a"] = "ok";
    a.$("playButton").click();
    await until(() => a.state() === "playing", "tocar");
});
// ===================== Tirar do Top =====================
async function withTop(count) {
    const a = await app();
    for (let n = 1; n <= count; n++)
        await a.w.radioData.saveStationData({ stationId: "r" + n, name: "Rádio " + n, url: `https://r${n}/a`, clicks: 1, totalTime: 10000 - n });
    await a.g("updateTopRadios()");
    a.top = () => a.all(".top-radio-btn").map((b) => b.dataset.stationuuid);
    return a;
}
test("Top: ✎ tira a rádio, a próxima sobe e Desfazer devolve", async () => {
    const a = await withTop(9);
    eq(a.top().length, 8);
    a.$("topEditButton").click();
    a.all(".top-radio-btn")[1].click();
    await until(() => !a.top().includes("r2"), "sair");
    ok(a.top().includes("r9"), "a 9ª não subiu");
    eq(a.T.plays, [], "tocou ao editar");
    eq(a.g("carPresets.some(p => p.stationuuid === 'r2')"), false, "preset do carro");
    a.$("toastAction").click();
    await until(() => a.top()[1] === "r2", "desfazer");
    a.$("topEditButton").click();
    a.all(".top-radio-btn")[0].click();
    await until(() => a.state() === "playing", "tocar fora da edição");
});
test("Top: ocultada continua nas estatísticas e após reabrir", async () => {
    let a = await withTop(2);
    await a.g("hideFromTop('r1', 'Rádio 1')");
    a = await app({ keep: true });
    await a.g("updateTopRadios()");
    eq(names(a, ".top-radio-btn"), ["1. Rádio 2"]);
    await a.g("showAnalytics('time')");
    eq(names(a, ".analytics-station-name"), ["Rádio 1", "Rádio 2"]);
});
test("Top: rádio que falha oferece 'Tirar do Top'; fora do Top, não", async () => {
    const a = await withTop(2);
    a.T.audio["https://r1/a"] = a.T.audio["https://r5/a"] = "fail";
    a.all(".top-radio-btn")[0].click();
    await until(() => a.toast().includes("Não foi possível tocar"), "aviso");
    eq(a.$("toastAction").textContent, "Tirar do Top");
    a.$("toastAction").click();
    await until(() => a.top().join() === "r2", "sair");
    a.w.__st = R(5);
    a.g("playStream(__st)");
    await until(() => a.toast().includes("Rádio 5"), "aviso 2");
    eq(a.$("toastAction").hidden, true, "botão fora do Top");
});
test("Top: queda de conexão não oferece tirar uma rádio boa", async () => {
    const a = await withTop(2);
    a.T.speed = 100;
    a.all(".top-radio-btn")[0].click();
    await until(() => a.state() === "playing", "tocar");
    a.T.audio["https://r1/a"] = "fail";
    a.T.drop("error");
    a.T.skew = 6 * 60000;
    await until(() => a.state() === "idle", "desistir");
    eq(a.$("toastAction").hidden, true, "botão");
});
test("Top: ocultada volta se for ouvida mais de 1 min depois", async () => {
    const a = await withTop(2);
    const listen = async (sec) => {
        await a.play(R(1));
        a.T.skew += sec * 1000;
        a.$("stopButton").click();
        await wait(40);
        await a.g("updateTopRadios()");
    };
    await a.play(R(1));
    a.T.skew += 100;
    await a.g("hideFromTop('r1', 'Rádio 1')");
    a.T.skew += 90000;
    a.$("stopButton").click(); // sessão que já estava aberta não conta
    await wait(40);
    await a.g("updateTopRadios()");
    eq(a.top(), ["r2"]);
    await listen(30);
    eq(a.top(), ["r2"], "30 s");
    await listen(90);
    eq(a.top(), ["r1", "r2"], "90 s");
});
test("Top: tirar todas esconde o ✎", async () => {
    const a = await withTop(1);
    a.$("topEditButton").click();
    a.all(".top-radio-btn")[0].click();
    await until(() => a.$("topEditButton").hidden, "esconder");
    a.$("toastAction").click();
    await until(() => a.top().length === 1 && a.$("topEditButton").textContent === "✎", "voltar normal");
});

// ===================== HLS (com o lib/hls.min.js de verdade) =====================
// Transmissão de exemplo feita aqui: 3 pedaços de ~4 s de AAC em silêncio.
function sampleHls() {
    const silence = [0x21, 0x00, 0x49, 0x90, 0x02, 0x19, 0x00, 0x23, 0x80];
    const len = 7 + silence.length;
    const frame = [0xff, 0xf1, 0x50, 0x80 | (len >> 11), (len >> 3) & 0xff, ((len & 7) << 5) | 0x1f, 0xfc, ...silence];
    const FRAMES = 172;
    const bytes = new Uint8Array(FRAMES * len);
    for (let i = 0; i < FRAMES; i++) bytes.set(frame, i * len);
    const dur = ((FRAMES * 1024) / 44100).toFixed(3);
    let list = "#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:4\n#EXT-X-MEDIA-SEQUENCE:0\n";
    for (let i = 0; i < 3; i++) list += `#EXTINF:${dur},\n${URL.createObjectURL(new Blob([bytes], { type: "audio/aac" }))}\n`;
    return URL.createObjectURL(new Blob([list + "#EXT-X-ENDLIST\n"], { type: "application/vnd.apple.mpegurl" })) + "#radio.m3u8";
}
test("hls.js de verdade: baixa, converte e toca uma transmissão", async () => {
    await new Promise((yes, no) => {
        const s = document.createElement("script");
        s.src = "/lib/hls.min.js";
        s.onload = yes;
        s.onerror = () => no(new Error("lib/hls.min.js não carregou"));
        document.head.appendChild(s);
    });
    eq(Hls.version, (await (await fetch("/lib/hls.json")).json()).version, "versão");
    ok(Hls.isSupported(), "navegador sem suporte");
    const audio = document.createElement("audio");
    audio.muted = true;
    document.body.appendChild(audio);
    const hls = new Hls();
    let fatal = "";
    hls.on(Hls.Events.ERROR, (e, d) => d.fatal && (fatal = d.details));
    hls.loadSource(sampleHls());
    hls.attachMedia(audio);
    await new Promise((r) => hls.on(Hls.Events.MANIFEST_PARSED, r));
    audio.play().catch((e) => (fatal = e.message));
    await until(() => fatal || audio.currentTime > 0.5, "o áudio andar", 8000);
    eq(fatal, "", "erro");
    ok(audio.duration > 11 && audio.duration < 13, "duração " + audio.duration);
    hls.destroy();
    audio.remove();
});
const hlsScripts = (a) => a.all('script[src*="hls.min.js"]').length;
test("rádio HLS: carrega o hls.js só na hora de tocar", async () => {
    const a = await app();
    await a.play(R(1));
    eq([hlsScripts(a), !!a.w.Hls], [0, false], "carregou sem precisar");
    await a.play(R(2, { url_resolved: sampleHls() }));
    ok(a.g("!!currentHls"), "não usou o hls.js");
    await a.play(R(3));
    ok(!a.g("currentHls"), "hls.js ficou ligado");
    await a.play(R(4, { url_resolved: sampleHls() }));
    eq(hlsScripts(a), 1, "scripts");
});
test("rádio HLS: parar enquanto o hls.js carrega não toca depois", async () => {
    const a = await app();
    a.w.__st = R(1, { url_resolved: sampleHls() });
    a.g("playStream(__st)");
    a.$("stopButton").click();
    await until(() => a.w.Hls, "carregar");
    await wait(80);
    eq([a.state(), a.T.plays.length, a.g("!!currentHls")], ["idle", 0, false]);
});
test("rádio HLS: hls.js não carregou avisa, e a próxima tentativa funciona", async () => {
    const a = await app();
    const head = a.w.document.head;
    head.appendChild = (s) => {
        delete head.appendChild;
        s.src = "/nao-existe.js";
        return head.appendChild(s);
    };
    const st = R(1, { url_resolved: sampleHls() });
    a.w.__st = st;
    a.g("playStream(__st)");
    await until(() => a.toast().includes("Não foi possível tocar"), "aviso");
    eq(a.state(), "idle");
    await a.play(st);
});

async function icy(bytes) {
    const { default: worker } = await import("/cloudflare-worker/nowplaying.js");
    const n = Math.ceil(bytes.length / 16);
    const b = new Uint8Array(16 + 1 + n * 16 + 8);
    b[16] = n;
    b.set(bytes, 17);
    const real = window.fetch;
    window.fetch = async () => new Response(b, { headers: { "icy-metaint": "16" } });
    try {
        return await (await worker.fetch(new Request("https://w/?url=https://x/"))).json();
    } finally {
        window.fetch = real;
    }
}
const latin1 = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const utf8 = (s) => new TextEncoder().encode(s);
test("bug 7: música com apóstrofo", async () => {
    const d = await icy(utf8("StreamTitle='Guns N' Roses - Don't Cry';StreamUrl='https://x/a.jpg';"));
    eq([d.artist, d.title, d.art], ["Guns N' Roses", "Don't Cry", "https://x/a.jpg"]);
});
test("bug 7: acentos em Latin-1 e em UTF-8", async () => {
    for (const enc of [latin1, utf8]) {
        const d = await icy(enc("StreamTitle='Legião Urbana - Índios';"));
        eq([d.artist, d.title], ["Legião Urbana", "Índios"]);
    }
    eq((await icy(utf8("StreamTitle='';"))).title, null);
});

// ===================== Reconexão =====================
test("reconexão: rádio que cai volta sozinha, sem contar outro clique", async () => {
    for (const how of ["error", "ended"]) {
        const a = await app();
        a.T.speed = 50;
        await a.play(R(1));
        a.T.drop(how);
        eq(a.state(), "loading", how);
        ok(a.$("nowPlaying").textContent.includes("Reconectando"), "texto");
        await until(() => a.state() === "playing", "voltar após " + how);
        eq((await a.stat("r1")).clicks, 1, "cliques");
    }
});
test("reconexão: insiste enquanto a rede está fora", async () => {
    const a = await app();
    a.T.speed = 100;
    await a.play(R(1));
    a.T.audio["https://r1/a"] = "fail";
    a.T.drop("error");
    await until(() => a.T.plays.length >= 4, "várias tentativas");
    a.T.audio["https://r1/a"] = "ok";
    await until(() => a.state() === "playing", "voltar");
});
test("reconexão: travada carregando também reconecta", async () => {
    const a = await app();
    await a.play(R(1));
    a.T.speed = 200;
    a.T.drop("waiting");
    await until(() => a.T.plays.length === 2 && a.state() === "playing", "reconectar");
});
test("reconexão: tentativa pendurada não trava as próximas", async () => {
    const a = await app();
    a.T.speed = 200;
    await a.play(R(1));
    a.T.audio["https://r1/a"] = "hang";
    a.T.drop("error");
    await until(() => a.T.plays.length >= 3, "nova tentativa");
    a.T.audio["https://r1/a"] = "ok";
    await until(() => a.state() === "playing", "voltar");
});
test("reconexão: parar cancela", async () => {
    const a = await app();
    a.T.speed = 20;
    await a.play(R(1));
    a.T.drop("error");
    a.$("stopButton").click();
    await wait(200);
    eq(a.T.plays.length, 1, "tentativas");
    eq(a.state(), "idle");
    eq(a.T.locks, 0, "travas ativas");
});
test("reconexão: desiste depois do limite e avisa", async () => {
    const a = await app();
    a.T.speed = 100;
    await a.play(R(1));
    a.T.audio["https://r1/a"] = "fail";
    a.T.drop("error");
    a.T.skew = 6 * 60000;
    await until(() => a.state() === "idle", "desistir");
    ok(a.toast().includes("Não foi possível tocar"), a.toast());
});
test("reconexão: quando a internet volta, tenta na hora", async () => {
    const a = await app();
    await a.play(R(1));
    a.T.drop("error");
    a.w.dispatchEvent(new a.w.Event("online"));
    await until(() => a.state() === "playing", "voltar", 500);
});
test("reconexão: faixa da biblioteca volta no mesmo ponto", async () => {
    const a = await library();
    a.T.speed = 50;
    await a.queue();
    a.T.state.time = 77;
    a.T.drop("error", 2);
    await until(() => a.T.plays.length === 2 && a.state() === "playing", "voltar");
    eq(a.T.state.time, 77);
    eq(a.$("nowPlaying").textContent, "Música 1");
});
test("reconexão: botões de faixa durante a espera não dão erro falso", async () => {
    for (const press of [(a) => a.$("playButton").click(), (a) => a.T.media.play()]) {
        const a = await library();
        await a.queue();
        a.T.state.time = 77;
        a.T.drop("error", 2);
        press(a);
        await until(() => a.state() === "playing", "tentar na hora", 500);
        ok(!a.toast().includes("não tocou"), a.toast());
        eq(a.T.state.time, 77);
    }
    const a = await library();
    await a.queue();
    a.T.drop("error", 2);
    a.T.media.pause();
    eq(a.state(), "idle");
});
test("arquivo com fim (não ao vivo) termina normalmente", async () => {
    const a = await app();
    await a.play(R(1, { url_resolved: "https://jellyfin-nao/arquivo.mp3" }));
    a.T.drop("ended");
    eq(a.state(), "idle");
});

(async () => {
    const results = [];
    const realFetch = window.fetch.bind(window);
    const q = new URLSearchParams(location.search);
    const part = Number(q.get("parte") || 0);
    const of = Number(q.get("de") || 1);
    for (const [i, [name, fn]] of tests.entries()) {
        if (i % of !== part) continue;
        const r = { i, name, ok: true };
        try {
            await fn();
        } catch (e) {
            r.ok = false;
            r.error = e.message;
        }
        results.push(r);
        const li = document.createElement("li");
        li.className = r.ok ? "ok" : "bad";
        li.textContent = name + (r.ok ? "" : " — " + r.error);
        document.getElementById("out").appendChild(li);
    }
    await realFetch("/__resultado__?parte=" + part, { method: "POST", body: JSON.stringify(results) });
})();
