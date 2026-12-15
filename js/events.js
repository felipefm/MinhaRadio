/* ============================================================
   Rádio Player Online — eventos
   Parte do app (ver "Mapa dos arquivos" no README). Os arquivos de js/
   compartilham o escopo global e são carregados em ordem pelo index.html.
   ============================================================ */
"use strict";

// ============================================================
// Eventos
// ============================================================
function wireEvents() {
    searchOpenButton.addEventListener("click", openSearch);
    searchCloseButton.addEventListener("click", () => closeSearch());
    window.addEventListener("popstate", (e) => {
        const st = e.state;
        if (ignoreNextPop) {
            ignoreNextPop = false;
            return;
        }
        if (window.RadioScreensaver && window.RadioScreensaver.isOpen) {
            window.RadioScreensaver.close(true);
            return;
        }
        if (!libraryScreen.hidden && st && st.overlay === "library") {
            libraryGoTo(st.depth);
            return;
        }
        closeSearch(true);
        exitCarMode(true);
        closeLibrary(true);
    });

    // Minha biblioteca
    libraryOpenButton.addEventListener("click", openLibrary);
    libraryBackButton.addEventListener("click", () => history.back());
    librarySearchButton.addEventListener("click", searchLibrary);
    librarySearchInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") searchLibrary();
    });
    libraryTabs.addEventListener("click", (e) => {
        const tab = e.target.closest(".tab");
        const view = libStack[0];
        if (!tab || !view || view.tab === tab.dataset.tab) return;
        view.tab = tab.dataset.tab;
        view.scroll = 0;
        renderLibraryView();
    });
    libraryShuffleAllButton.addEventListener("click", shuffleAll);
    libraryMoreButton.addEventListener("click", loadMoreLibrary);
    queuePrevButton.addEventListener("click", queuePrev);
    queueStopButton.addEventListener("click", () => stopStream());
    searchButton.addEventListener("click", searchStations);
    searchInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") searchStations();
    });
    toggleFiltersButton.addEventListener("click", () =>
        setFiltersOpen(searchFilters.classList.contains("hidden-section"))
    );
    [filterCountry, filterTag, filterLanguage].forEach((f) => f && f.addEventListener("change", persistFilters));
    clearFiltersButton.addEventListener("click", () => {
        filterCountry.value = "";
        filterTag.value = "";
        filterLanguage.value = "";
        persistFilters();
        showToast("Filtros limpos.");
    });

    manualAddButton.addEventListener("click", () => {
        const name = manualName.value.trim();
        const url = manualUrl.value.trim();
        if (!name || !url) {
            showToast("Preencha nome e URL.");
            return;
        }
        if (!isValidHttpUrl(url)) {
            showToast("URL inválida. Use http:// ou https://");
            return;
        }
        const station = {
            stationuuid: "manual-" + Date.now() + "-" + Math.random().toString(36).slice(2, 9),
            name,
            url_resolved: url,
            favicon: "",
            country: "",
            codec: "",
            bitrate: ""
        };
        playStream(station);
        addToFavorites(station);
        manualName.value = "";
        manualUrl.value = "";
    });

    manageCategoriesButton.addEventListener("click", openCategoryManager);

    exportFavoritesButton.addEventListener("click", () => {
        if (!Object.keys(favorites).length) {
            showToast("Nada para exportar.");
            return;
        }
        downloadJson(favorites, "radio_favoritos.json");
        showToast("Favoritos exportados.");
    });
    importFavoritesButton.addEventListener("click", () => importFile.click());
    importFile.addEventListener("change", (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async () => {
            try {
                const data = JSON.parse(reader.result);
                if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Formato inválido.");
                if (Object.keys(favorites).length) {
                    const ok = await confirmDialog("Isso substitui seus favoritos atuais. Continuar?", {
                        title: "Importar favoritos",
                        okLabel: "Substituir",
                        danger: true
                    });
                    if (!ok) {
                        importFile.value = "";
                        return;
                    }
                }
                favorites = data;
                persistFavorites();
                renderFavorites();
                showToast("Favoritos importados.");
            } catch (err) {
                showToast("Erro ao importar: " + err.message, 4000);
            } finally {
                importFile.value = "";
            }
        };
        reader.onerror = () => {
            showToast("Erro ao ler o arquivo.");
            importFile.value = "";
        };
        reader.readAsText(file);
    });

    clearRecentsButton.addEventListener("click", async () => {
        if (!recents.length) return;
        const ok = await confirmDialog("Limpar o histórico de rádios recentes?", {
            title: "Limpar histórico",
            okLabel: "Limpar",
            danger: true
        });
        if (!ok) return;
        recents = [];
        try {
            localStorage.removeItem(LS.recents);
        } catch (_) {}
        renderRecents();
    });

    // Player
    playButton.addEventListener("click", () => {
        if (!currentStation) {
            showToast("Selecione uma rádio para tocar.");
            return;
        }
        if (isTrack(currentStation)) {
            toggleTrackPause();
            return;
        }
        if (
            currentStation.url_resolved.includes(".m3u8") &&
            !currentHls &&
            window.Hls &&
            Hls.isSupported()
        ) {
            playStream(currentStation);
            return;
        }
        audioPlayer
            .play()
            .then(() => {
                setPlayerState("playing");
                updatePlayButtons(true);
                markPlayingItems();
                if (window.radioData) window.radioData.startListeningSession(currentStation);
                if (window.RadioWakeLock) window.RadioWakeLock.request();
            })
            .catch((err) => handlePlayError(currentStation, err));
    });
    stopButton.addEventListener("click", () => (isTrack(currentStation) ? queueStep(1) : stopStream()));

    // Modo Carro
    carModeButton.addEventListener("click", enterCarMode);
    carExitButton.addEventListener("click", () => exitCarMode());
    carScreensaverButton.addEventListener("click", (e) => {
        e.stopPropagation();
        openScreensaver();
    });
    screensaverButton.addEventListener("click", openScreensaver);
    carModeScreen.addEventListener("click", requestCarFullscreen);
    carPlayButton.addEventListener("click", () => {
        if (isTrack(currentStation)) {
            toggleTrackPause();
            return;
        }
        const state = playerBar.dataset.state;
        if (state === "playing" || state === "loading") stopStream();
        else if (currentStation) playStream(currentStation);
    });
    carPrevButton.addEventListener("click", () => (isTrack(currentStation) ? queuePrev() : carStep(-1)));
    carNextButton.addEventListener("click", () => (isTrack(currentStation) ? queueStep(1) : carStep(1)));
    carSourceTabs.addEventListener("click", (e) => {
        const b = e.target.closest("[data-source]");
        if (b) setCarSource(b.dataset.source);
    });
    carShuffleButton.addEventListener("click", carShuffle);
    carFavoritesButton.addEventListener("click", carFavorites);
    carMixButton.addEventListener("click", carMix);
    carArt.addEventListener("error", () => {
        carArt.hidden = true;
    });
    document.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        if (window.RadioScreensaver && window.RadioScreensaver.isOpen) window.RadioScreensaver.close();
        else if (carModeScreen && !carModeScreen.hidden) exitCarMode();
        else if (!searchScreen.hidden && settingsSheet.hidden) closeSearch();
        else if (!libraryScreen.hidden && settingsSheet.hidden && !modalRoot.children.length) history.back();
    });

    trackFavButton.addEventListener("click", () => isTrack(currentStation) && toggleFavorite(currentStation.itemId));
    carFavButton.addEventListener("click", () => isTrack(currentStation) && toggleFavorite(currentStation.itemId));
    wireSeek(trackSeek, trackElapsed);
    wireSeek(carSeek, carElapsed);
    watchPlayerHeight();

    playerExpandButton.addEventListener("click", () => {
        const nowHidden = playerPanel.classList.toggle("hidden-section");
        playerExpandButton.setAttribute("aria-expanded", String(!nowHidden));
    });

    audioPlayer.addEventListener("playing", () => {
        if (!currentStation) return;
        setPlayerState("playing");
        updatePlayButtons(true);
        markPlayingItems();
        if (window.RadioWakeLock) window.RadioWakeLock.request();
    });
    audioPlayer.addEventListener("waiting", () => {
        if (currentStation && playerBar.dataset.state === "playing") setPlayerState("loading");
    });
    // Pausa de faixa da biblioteca, venha de onde vier (botão, notificação,
    // fone desconectado). A pausa que o próprio stopStream faz ao trocar
    // de faixa chega aqui com o <audio> já tocando a próxima — ignorada.
    audioPlayer.addEventListener("pause", () => {
        if (!isTrack(currentStation) || !audioPlayer.paused || audioPlayer.ended) return;
        setPlayerState("paused");
        updatePlayButtons(false);
        if (window.RadioWakeLock) window.RadioWakeLock.release();
    });
    audioPlayer.addEventListener("timeupdate", updateTrackProgress);
    audioPlayer.addEventListener("ended", () => (isTrack(currentStation) ? onTrackEnded() : stopStream()));
    audioPlayer.addEventListener("error", () => {
        if (currentStation && !currentHls && !streamSettling) handlePlayError(currentStation, new Error("audio"));
    });
    audioPlayer.addEventListener("volumechange", () => {
        try {
            localStorage.setItem(LS.volume, String(audioPlayer.volume));
        } catch (_) {}
    });

    volumeControl.addEventListener("input", () => {
        audioPlayer.volume = parseFloat(volumeControl.value);
        isMuted = audioPlayer.volume === 0;
        updateVolumeUI();
    });
    muteButton.addEventListener("click", () => {
        if (isMuted || audioPlayer.volume === 0) {
            audioPlayer.volume = lastVolume || 1;
            isMuted = false;
        } else {
            lastVolume = audioPlayer.volume;
            audioPlayer.volume = 0;
            isMuted = true;
        }
        updateVolumeUI();
    });
    volumeUp.addEventListener("click", () => changeVolume(0.1));
    volumeDown.addEventListener("click", () => changeVolume(-0.1));

    sleepChips.addEventListener("click", (e) => {
        const chip = e.target.closest(".chip");
        if (!chip) return;
        const min = Number(chip.dataset.min);
        if (min && !currentStation) {
            showToast("Toque uma rádio antes de definir o timer.");
            return;
        }
        setSleepTimer(min);
    });

    // Estatísticas
    clicksTab.addEventListener("click", () => showAnalytics("clicks"));
    timeTab.addEventListener("click", () => showAnalytics("time"));
    exportAnalyticsButton.addEventListener("click", async () => {
        if (!window.radioData) return;
        try {
            downloadJson(await window.radioData.exportData(), "radio_estatisticas.json");
            showToast("Estatísticas exportadas.");
        } catch (_) {
            showToast("Erro ao exportar.");
        }
    });
    clearAnalyticsButton.addEventListener("click", async () => {
        if (!window.radioData) return;
        const ok = await confirmDialog("Apagar todas as estatísticas de uso?", {
            title: "Limpar dados",
            okLabel: "Apagar",
            danger: true
        });
        if (!ok) return;
        try {
            await window.radioData.clearAllData();
            showAnalytics(currentAnalyticsTab);
            updateTopRadios();
            showToast("Estatísticas apagadas.");
        } catch (_) {
            showToast("Erro ao limpar.");
        }
    });

    // Seções sanfonadas
    document.querySelectorAll(".card__toggle").forEach((btn) => {
        const target = document.getElementById(btn.dataset.target);
        if (!target) return;
        btn.addEventListener("click", () => {
            const hidden = target.classList.toggle("hidden-section");
            btn.setAttribute("aria-expanded", String(!hidden));
            if (!hidden && btn.dataset.target === "analyticsContent") showAnalytics(currentAnalyticsTab);
            if (!hidden && btn.dataset.target === "recentsContent") renderRecents();
        });
    });

    // Tema / cor / configurações
    themeToggleButton.addEventListener("click", toggleTheme);
    if (themeToggleButton2) themeToggleButton2.addEventListener("click", toggleTheme);
    titleColorChips.addEventListener("click", (e) => {
        const chip = e.target.closest(".chip");
        if (!chip) return;
        applyTitleColor(chip.dataset.color);
        try {
            localStorage.setItem(LS.color, chip.dataset.color);
        } catch (_) {}
    });
    settingsButton.addEventListener("click", () => openSheet(settingsSheet));
    settingsSheet.querySelectorAll("[data-close-sheet]").forEach((el) =>
        el.addEventListener("click", () => closeSheet(settingsSheet))
    );
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !settingsSheet.hidden) closeSheet(settingsSheet);
    });

    // Atalho: barra de espaço = play/stop
    document.addEventListener("keydown", (e) => {
        if (e.code !== "Space") return;
        const tag = (document.activeElement && document.activeElement.tagName) || "";
        if (/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(tag)) return;
        if (!currentStation) return;
        e.preventDefault();
        if (playerBar.dataset.state === "playing" && !isTrack(currentStation)) stopStream();
        else playButton.click();
    });

    // Instalação PWA
    window.addEventListener("beforeinstallprompt", (e) => {
        e.preventDefault();
        deferredPrompt = e;
        installInstructions.hidden = false;
    });
    installAppButton.addEventListener("click", async () => {
        if (!deferredPrompt) return;
        installInstructions.hidden = true;
        deferredPrompt.prompt();
        await deferredPrompt.userChoice;
        deferredPrompt = null;
    });
    window.addEventListener("appinstalled", () => {
        installInstructions.hidden = true;
        deferredPrompt = null;
    });
}

