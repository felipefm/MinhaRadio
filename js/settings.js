/* ============================================================
   Rádio Player Online — tema, cor, configurações e PWA
   Parte do app (ver "Mapa dos arquivos" no README). Os arquivos de js/
   compartilham o escopo global e são carregados em ordem pelo index.html.
   ============================================================ */
"use strict";

// ============================================================
// Tema / cor
// ============================================================
function applyTheme(theme) {
    const dark = theme === "dark";
    document.body.classList.toggle("dark-theme", dark);
    themeToggleButton.textContent = dark ? "☀️" : "🌙";
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#0b1220" : "#0f172a");
}
function toggleTheme() {
    const next = document.body.classList.contains("dark-theme") ? "light" : "dark";
    applyTheme(next);
    try {
        localStorage.setItem(LS.theme, next);
    } catch (_) {}
}
function initTheme() {
    let saved = null;
    try {
        saved = localStorage.getItem(LS.theme);
    } catch (_) {}
    const prefersDark = window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches;
    applyTheme(saved || (prefersDark ? "dark" : "light"));
    if (window.matchMedia) {
        matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
            let s = null;
            try {
                s = localStorage.getItem(LS.theme);
            } catch (_) {}
            if (!s) applyTheme(e.matches ? "dark" : "light");
        });
    }
}

function applyTitleColor(color) {
    ["blue", "green", "purple", "red", "orange"].forEach((x) =>
        document.body.classList.toggle("title-color-" + x, x === color)
    );
    titleColorChips.querySelectorAll(".chip").forEach((ch) =>
        ch.classList.toggle("is-active", ch.dataset.color === color)
    );
}
function initTitleColor() {
    let c = "default";
    try {
        c = localStorage.getItem(LS.color) || "default";
    } catch (_) {}
    applyTitleColor(c);
}

// ============================================================
// Sheet de configurações
// ============================================================
function openSheet(sheet) {
    sheet.hidden = false;
    document.body.style.overflow = "hidden";
}
function closeSheet(sheet) {
    sheet.hidden = true;
    document.body.style.overflow = "";
}

// ============================================================
// PWA
// ============================================================
function registerServiceWorker() {
    if ("serviceWorker" in navigator) {
        window.addEventListener("load", () => {
            navigator.serviceWorker.register("./sw.js").catch((err) => console.warn("SW falhou:", err));
        });
    }
}

