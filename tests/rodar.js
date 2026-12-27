/* Roda os testes: node tests/rodar.js
   Sobe um servidor local, abre o app de verdade no Edge/Chrome invisível
   (áudio e rede simulados por simulador.js) e mostra o resultado aqui.
   Sem dependências. Para ver no navegador: node tests/rodar.js --abrir */
"use strict";
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const ROOT = path.join(__dirname, "..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".md": "text/plain" };
const BROWSERS = [
    process.env.NAVEGADOR,
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium"
];

let child = null;
let profile = "";

function finish(code) {
    if (child) child.kill();
    server.close();
    setTimeout(() => {
        try {
            if (profile) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
        } catch (_) {}
        process.exit(code);
    }, 800);
}

// O index.html do app com o simulador antes de tudo e sem scripts externos.
function appHtml() {
    return fs
        .readFileSync(path.join(ROOT, "index.html"), "utf8")
        .replace(/<script[^>]*src=['"]https?:[^>]*><\/script>/g, "")
        .replace("<head>", '<head><script src="/tests/simulador.js"></script>');
}

const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (req.method === "POST" && url.pathname === "/__resultado__") {
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
            res.end();
            const results = JSON.parse(body);
            results.forEach((r) => console.log(`${r.ok ? "  ok   " : " FALHOU"} ${r.name}${r.ok ? "" : "\n          " + r.error}`));
            const bad = results.filter((r) => !r.ok).length;
            console.log(`\n${results.length - bad} passaram, ${bad} falharam (de ${results.length}).`);
            if (!process.argv.includes("--abrir")) finish(bad ? 1 : 0);
        });
        return;
    }
    res.setHeader("Cache-Control", "no-store");
    if (url.pathname === "/__app__.html") {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end(appHtml());
        return;
    }
    const file = path.normalize(path.join(ROOT, decodeURIComponent(url.pathname)));
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.statusCode = 404;
        res.end();
        return;
    }
    res.setHeader("Content-Type", (TYPES[path.extname(file)] || "application/octet-stream") + "; charset=utf-8");
    fs.createReadStream(file).pipe(res);
});

server.listen(process.argv.includes("--abrir") ? 8123 : 0, "127.0.0.1", () => {
    const page = `http://127.0.0.1:${server.address().port}/tests/testes.html`;
    if (process.argv.includes("--abrir")) {
        console.log("Abra no navegador: " + page);
        return;
    }
    const exe = BROWSERS.find((b) => b && fs.existsSync(b));
    if (!exe) {
        console.error("Edge/Chrome não encontrado. Use: node tests/rodar.js --abrir");
        finish(2);
        return;
    }
    profile = fs.mkdtempSync(path.join(os.tmpdir(), "radio-testes-"));
    child = spawn(exe, ["--headless=new", "--disable-gpu", "--no-first-run", "--window-size=900,900", "--user-data-dir=" + profile, page], { stdio: "ignore" });
    setTimeout(() => {
        console.error("Os testes não terminaram em 2 minutos.");
        finish(2);
    }, 120000).unref();
});
