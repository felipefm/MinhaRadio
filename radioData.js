/**
 * RadioAnalytics - Módulo para rastreamento de estatísticas de rádios
 * Funcionalidades: Contagem de clicks e tempo de escuta por estação
 */

class RadioAnalytics {
    constructor() {
        this.dbName = 'radioAnalyticsDB';
        this.dbVersion = 1;
        this.db = null;
        this.currentSession = null;
        this.saveTimer = 0;
        this.isEnabled = true;
        
        this.init();
    }

    async init() {
        try {
            await this.initDB();
            console.log('RadioAnalytics: Inicializado com sucesso');
        } catch (error) {
            console.error('RadioAnalytics: Erro na inicialização:', error);
            this.isEnabled = false;
        }
    }

    initDB() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(this.dbName, this.dbVersion);
            
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
                this.db = request.result;
                resolve();
            };
            
            request.onupgradeneeded = (event) => {
                const db = event.target.result;
                
                if (!db.objectStoreNames.contains('analytics')) {
                    const store = db.createObjectStore('analytics', { keyPath: 'stationId' });
                    store.createIndex('name', 'name', { unique: false });
                    store.createIndex('clicks', 'clicks', { unique: false });
                    store.createIndex('totalTime', 'totalTime', { unique: false });
                }
            };
        });
    }

    // Lê e grava na mesma transação: duas atualizações ao mesmo tempo (fim da
    // sessão + clique na mesma rádio) entram em fila em vez de uma apagar a outra.
    updateStation(station, { clicks = 0, seconds = 0, session = null }) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['analytics'], 'readwrite');
            const store = transaction.objectStore('analytics');
            const request = store.get(station.stationuuid);

            request.onsuccess = () => {
                const existing = request.result;
                const now = new Date().toISOString();
                const data = {
                    ...existing,
                    stationId: station.stationuuid,
                    name: station.name,
                    url: station.url_resolved,
                    clicks: (existing?.clicks || 0) + clicks,
                    totalTime: (existing?.totalTime || 0) + seconds,
                    lastPlayed: now,
                    firstPlayed: existing?.firstPlayed || now
                };
                // Tirada do Top, mas voltou a ser ouvida por mais de 1 min
                // (numa sessão começada depois disso): volta pra lista.
                if (data.hiddenAt && session && session.startedAt > data.hiddenAt && session.total > 60) {
                    delete data.hiddenAt;
                }
                store.put(data);
            };
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error);
        });
    }

    // Tira (ou devolve) uma rádio do "Top mais ouvidas" sem apagar os dados dela
    setHiddenFromTop(stationId, hidden) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['analytics'], 'readwrite');
            const store = transaction.objectStore('analytics');
            const request = store.get(stationId);

            request.onsuccess = () => {
                const data = request.result;
                if (!data) return;
                if (hidden) data.hiddenAt = Date.now();
                else delete data.hiddenAt;
                store.put(data);
            };
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error);
        });
    }

    // Registra um click na rádio
    async recordClick(station) {
        if (!this.isEnabled || !station) return;

        try {
            await this.updateStation(station, { clicks: 1 });
        } catch (error) {
            console.error('RadioAnalytics: Erro ao registrar click:', error);
        }
    }

    // Inicia sessão de escuta
    startListeningSession(station) {
        if (!this.isEnabled || !station) return;

        this.endListeningSession();
        this.currentSession = { station, startedAt: Date.now(), savedAt: Date.now(), total: 0, counted: false };
        // Grava aos poucos: fechar o app não perde o que já foi ouvido.
        this.saveTimer = setInterval(() => this.saveSession(), 30000);
    }

    // Soma o tempo ouvido desde a última gravação
    async saveSession(session = this.currentSession) {
        if (!this.isEnabled || !session) return;

        const seconds = Math.floor((Date.now() - session.savedAt) / 1000);
        // Só conta se ouviu por mais de 5 segundos
        if (seconds < 1 || (!session.counted && seconds <= 5)) return;
        session.savedAt += seconds * 1000;
        session.total += seconds;
        session.counted = true;

        try {
            await this.updateStation(session.station, { seconds, session });
        } catch (error) {
            console.error('RadioAnalytics: Erro ao gravar tempo:', error);
        }
    }

    // Finaliza sessão e registra tempo
    async endListeningSession() {
        const session = this.currentSession;
        clearInterval(this.saveTimer);
        this.currentSession = null;
        await this.saveSession(session);
    }

    async getStationData(stationId) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['analytics'], 'readonly');
            const store = transaction.objectStore('analytics');
            const request = store.get(stationId);
            
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    async saveStationData(data) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['analytics'], 'readwrite');
            const store = transaction.objectStore('analytics');
            const request = store.put(data);
            
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }

    // Obtém top rádios por clicks
    async getTopByClicks(limit = 10) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['analytics'], 'readonly');
            const store = transaction.objectStore('analytics');
            const index = store.index('clicks');
            const request = index.openCursor(null, 'prev');
            
            const results = [];
            request.onsuccess = (event) => {
                const cursor = event.target.result;
                if (cursor && results.length < limit) {
                    results.push(cursor.value);
                    cursor.continue();
                } else {
                    resolve(results);
                }
            };
            request.onerror = () => reject(request.error);
        });
    }

    // Obtém top rádios por tempo (sem as tiradas do Top, a não ser com includeHidden)
    async getTopByTime(limit = 10, { includeHidden = false } = {}) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['analytics'], 'readonly');
            const store = transaction.objectStore('analytics');
            const index = store.index('totalTime');
            const request = index.openCursor(null, 'prev');
            
            const results = [];
            request.onsuccess = (event) => {
                const cursor = event.target.result;
                if (cursor && results.length < limit) {
                    if (includeHidden || !cursor.value.hiddenAt) results.push(cursor.value);
                    cursor.continue();
                } else {
                    resolve(results);
                }
            };
            request.onerror = () => reject(request.error);
        });
    }

    // Formata tempo em formato legível
    formatTime(seconds) {
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        const secs = seconds % 60;
        
        if (hours > 0) {
            return `${hours}h ${minutes}m ${secs}s`;
        } else if (minutes > 0) {
            return `${minutes}m ${secs}s`;
        } else {
            return `${secs}s`;
        }
    }

    // Exporta dados para JSON
    async exportData() {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['analytics'], 'readonly');
            const store = transaction.objectStore('analytics');
            const request = store.getAll();
            
            request.onsuccess = () => {
                const data = {
                    exportDate: new Date().toISOString(),
                    totalStations: request.result.length,
                    stations: request.result
                };
                resolve(data);
            };
            request.onerror = () => reject(request.error);
        });
    }

    // Limpa todos os dados
    async clearAllData() {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(['analytics'], 'readwrite');
            const store = transaction.objectStore('analytics');
            const request = store.clear();
            
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }

    // Desabilita/habilita o módulo
    setEnabled(enabled) {
        if (!enabled) this.endListeningSession();
        this.isEnabled = enabled;
    }
}

// Instância global
window.radioData = new RadioAnalytics();

// App fechado ou em segundo plano (o Android pode encerrá-lo sem avisar).
window.addEventListener('pagehide', () => window.radioData.saveSession());
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') window.radioData.saveSession();
});
