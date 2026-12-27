/* Atualiza lib/hls.min.js: node ferramentas/atualizar-hls.js
   Procura no npm a versão estável mais nova com pelo menos 14 dias (tempo de
   descobrirem problemas nela), confere a assinatura do pacote, troca o arquivo
   e sobe a versão do app. Não muda nada se já estiver em dia. Versão 2.x em
   diante fica de fora: pode exigir mudança no código do player.
   Roda todo mês em .github/workflows/atualizar-hls.yml. Sem dependências. */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib = require("zlib");

const ROOT = path.join(__dirname, "..");
const MIN_AGE_DAYS = 14;
const MAJOR = 1;
const file = (p) => path.join(ROOT, p);

const parts = (v) => v.split(".").map(Number);
function newer(a, b) {
    const [x, y] = [parts(a), parts(b)];
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
    return false;
}

async function get(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    return res;
}

// Lê arquivos de um .tar (blocos de 512 bytes: cabeçalho + conteúdo).
function untar(tar, wanted) {
    const out = {};
    for (let pos = 0; pos + 512 <= tar.length && tar[pos]; ) {
        const field = (from, len) => tar.toString("utf8", pos + from, pos + from + len).split("\0")[0];
        const size = parseInt(field(124, 12), 8) || 0;
        const name = field(0, 100);
        if (wanted.includes(name)) out[name] = tar.subarray(pos + 512, pos + 512 + size);
        pos += 512 + Math.ceil(size / 512) * 512;
    }
    wanted.forEach((n) => {
        if (!out[n]) throw new Error("o pacote não tem " + n);
    });
    return out;
}

function replaceOnce(p, from, to) {
    const text = fs.readFileSync(file(p), "utf8");
    if (text.split(from).length !== 2) throw new Error(`${p}: esperava "${from}" uma vez`);
    fs.writeFileSync(file(p), text.replace(from, to));
}

// Sobe o último número da versão do app nos quatro lugares em que aparece.
function bumpApp() {
    const old = /radio-player-v(\d+\.\d+\.\d+)'/.exec(fs.readFileSync(file("sw.js"), "utf8"))[1];
    const [a, b, c] = parts(old);
    const next = `${a}.${b}.${c + 1}`;
    replaceOnce("sw.js", `Online v${old}`, `Online v${next}`);
    replaceOnce("sw.js", `radio-player-v${old}'`, `radio-player-v${next}'`);
    replaceOnce("index.html", `about-version">v${old}<`, `about-version">v${next}<`);
    replaceOnce("README.md", `— v${old}`, `— v${next}`);
    return next;
}

(async () => {
    const info = file("lib/hls.json");
    const current = fs.existsSync(info) ? JSON.parse(fs.readFileSync(info, "utf8")).version : "";
    const pkg = await (await get("https://registry.npmjs.org/hls.js")).json();
    const limit = Date.now() - MIN_AGE_DAYS * 86400000;
    const latest = Object.keys(pkg.versions)
        .filter((v) => /^\d+\.\d+\.\d+$/.test(v) && parts(v)[0] === MAJOR)
        .filter((v) => !pkg.versions[v].deprecated && Date.parse(pkg.time[v]) < limit)
        .reduce((best, v) => (!best || newer(v, best) ? v : best), "");
    if (!latest) throw new Error("nenhuma versão encontrada");
    if (current && !newer(latest, current)) {
        console.log(`hls.js ${current} já está em dia.`);
        return;
    }

    const { tarball, integrity } = pkg.versions[latest].dist;
    const tgz = Buffer.from(await (await get(tarball)).arrayBuffer());
    const hash = "sha512-" + crypto.createHash("sha512").update(tgz).digest("base64");
    if (hash !== integrity) throw new Error("a assinatura do pacote não confere");
    const files = untar(zlib.gunzipSync(tgz), ["package/dist/hls.min.js", "package/LICENSE"]);

    // O mapa de depuração não vem junto; sem esta linha o navegador não o procura.
    const code = files["package/dist/hls.min.js"].toString("utf8").replace(/\n?\/\/# sourceMappingURL=.*\s*$/, "\n");
    fs.writeFileSync(file("lib/hls.min.js"), code);
    fs.writeFileSync(file("lib/hls-LICENSE.txt"), files["package/LICENSE"]);
    fs.writeFileSync(info, JSON.stringify({ version: latest }) + "\n");
    const app = current ? bumpApp() : "";
    console.log(`hls.js ${current || "(nenhuma)"} -> ${latest}` + (app ? `; app v${app}` : ""));
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `versao=${latest}\nanterior=${current}\n`);
})().catch((err) => {
    console.error("Não atualizou:", err.message);
    process.exit(1);
});
