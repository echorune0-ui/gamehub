// Deine Live-URL von Render (ohne "/" am Ende)
const RENDER_SERVER_URL = "https://gamehub-feg1.onrender.com";
let socket = null;
let loadTimeout = null;

// Falls dein server.js andere Socket-Event-Namen benutzt, hier anpassen:
const DUODASH_EVENTS = {
    join: "joinGame",
    drawCard: "drawCard",
    playCard: "playCard",
    passTurn: "passTurn",
    state: "gameState",
    error: "gameError"
};

const CARD_COLORS = [
    { name: "Rot", hex: "#ef4444" },
    { name: "Blau", hex: "#3b82f6" },
    { name: "Grün", hex: "#22c55e" },
    { name: "Gelb", hex: "#eab308" }
];

const CARD_VALUES = ["1", "2", "3", "4", "5", "6", "7", "+2", "Reverse", "Skip"];

let duoState = {
    roomId: "lobby-1",
    connected: false,
    statusText: "Verbinde mit Server...",
    myTurn: true,
    opponentCardsCount: 7,
    topCard: { color: "Blau", hex: "#3b82f6", value: "5" },
    hand: []
};

function createDeckCard() {
    const colorObj = CARD_COLORS[Math.floor(Math.random() * CARD_COLORS.length)];
    const value = CARD_VALUES[Math.floor(Math.random() * CARD_VALUES.length)];
    return {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        color: colorObj.name,
        hex: colorObj.hex,
        value
    };
}

function initLocalDuoDashFallback() {
    duoState.topCard = createDeckCard();
    duoState.hand = Array.from({ length: 7 }, () => createDeckCard());
    duoState.myTurn = true;
    duoState.opponentCardsCount = 7;
}

function canPlayCard(card) {
    if (!duoState.topCard) return true;
    return card.color === duoState.topCard.color || card.value === duoState.topCard.value;
}

function ensureDuoDashContainer() {
    if (!gameFrameContainer) return null;
    let board = document.getElementById("duodash-board");
    if (!board) {
        board = document.createElement("div");
        board.id = "duodash-board";
        board.style.cssText = "width:100%;max-width:760px;margin:0 auto;padding:16px;display:flex;flex-direction:column;gap:16px;color:#fff;";
        gameFrameContainer.innerHTML = "";
        gameFrameContainer.appendChild(board);
    }
    return board;
}

function renderDuoDashBoard() {
    const board = ensureDuoDashContainer();
    if (!board) return;

    const connBadgeColor = duoState.connected ? "#22c55e" : "#f59e0b";
    const connText = duoState.connected ? "Online (Render)" : "Lokaler Modus / Wartet";

    board.innerHTML = `
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;background:rgba(255,255,255,0.06);padding:12px 16px;border-radius:12px;border:1px solid rgba(255,255,255,0.12);">
            <div style="display:flex;align-items:center;gap:8px;">
                <span style="width:10px;height:10px;border-radius:50%;background:${connBadgeColor};display:inline-block;"></span>
                <strong>DuoDash</strong>
                <span style="font-size:12px;opacity:0.8;">${connText}</span>
            </div>
            <div style="font-size:13px;">Gegnerkarten: <strong>${duoState.opponentCardsCount}</strong></div>
            <div style="font-size:13px;color:${duoState.myTurn ? "#86efac" : "#fde047"};font-weight:600;">
                ${duoState.myTurn ? "Du bist am Zug" : "Gegner ist am Zug"}
            </div>
        </div>

        <div style="font-size:13px;opacity:0.85;text-align:center;">${duoState.statusText}</div>

        <div style="display:flex;justify-content:center;align-items:center;gap:24px;padding:16px;background:rgba(0,0,0,0.25);border-radius:14px;">
            <button id="dd-draw-btn" type="button" style="width:88px;height:124px;border-radius:12px;border:2px solid rgba(255,255,255,0.25);background:linear-gradient(135deg,#312e81,#1e1b4b);color:#fff;cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;font-weight:600;">
                <span>+ Karte</span>
                <span style="font-size:11px;opacity:0.75;">Ziehen</span>
            </button>

            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;">
                <span style="font-size:12px;opacity:0.75;">Ablagestapel</span>
                <div style="width:92px;height:128px;border-radius:12px;background:${duoState.topCard.hex};color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;box-shadow:0 8px 20px rgba(0,0,0,0.35);border:2px solid rgba(255,255,255,0.35);">
                    <span style="font-size:11px;text-transform:uppercase;opacity:0.9;">${duoState.topCard.color}</span>
                    <span style="font-size:26px;font-weight:800;margin-top:4px;">${duoState.topCard.value}</span>
                </div>
            </div>

            <button id="dd-pass-btn" type="button" style="padding:10px 14px;border-radius:10px;border:1px solid rgba(255,255,255,0.2);background:rgba(255,255,255,0.1);color:#fff;cursor:pointer;font-size:13px;">
                Zug beenden
            </button>
        </div>

        <div>
            <div style="font-size:13px;margin-bottom:8px;opacity:0.85;">Deine Handkarten (${duoState.hand.length}):</div>
            <div id="dd-hand" style="display:flex;flex-wrap:wrap;gap:10px;justify-content:center;"></div>
        </div>
    `;

    const handContainer = document.getElementById("dd-hand");
    duoState.hand.forEach((card) => {
        const playable = duoState.myTurn && canPlayCard(card);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.style.cssText = `
            width:78px;height:110px;border-radius:10px;border:2px solid ${playable ? "#fff" : "rgba(255,255,255,0.2)"};
            background:${card.hex};color:#fff;cursor:pointer;display:flex;flex-direction:column;
            align-items:center;justify-content:center;gap:4px;opacity:${duoState.myTurn ? "1" : "0.65"};
            transform:${playable ? "translateY(-4px)" : "none"};transition:transform 0.15s ease;
            box-shadow:0 4px 12px rgba(0,0,0,0.3);
        `;
        btn.innerHTML = `
            <span style="font-size:10px;text-transform:uppercase;opacity:0.9;">${card.color}</span>
            <span style="font-size:20px;font-weight:700;">${card.value}</span>
        `;
        btn.addEventListener("click", () => handlePlayCard(card));
        handContainer.appendChild(btn);
    });

    document.getElementById("dd-draw-btn").addEventListener("click", handleDrawCard);
    document.getElementById("dd-pass-btn").addEventListener("click", handlePassTurn);
}

function handleDrawCard() {
    if (!duoState.myTurn) {
        duoState.statusText = "Warte, bis du am Zug bist.";
        renderDuoDashBoard();
        return;
    }

    const drawn = createDeckCard();
    duoState.hand.push(drawn);
    duoState.statusText = `Du hast ${drawn.color} ${drawn.value} gezogen.`;

    if (socket && duoState.connected) {
        socket.emit(DUODASH_EVENTS.drawCard, { roomId: duoState.roomId, card: drawn });
    }

    renderDuoDashBoard();
}

function handlePlayCard(card) {
    if (!duoState.myTurn) {
        duoState.statusText = "Du bist gerade nicht am Zug.";
        renderDuoDashBoard();
        return;
    }

    if (!canPlayCard(card)) {
        duoState.statusText = `Karte ${card.color} ${card.value} passt nicht auf ${duoState.topCard.color} ${duoState.topCard.value}.`;
        renderDuoDashBoard();
        return;
    }

    duoState.hand = duoState.hand.filter((c) => c.id !== card.id);
    duoState.topCard = card;

    if (duoState.hand.length === 0) {
        duoState.statusText = "Sieg! Du hast alle Karten abgelegt. Neue Runde startet...";
        setTimeout(() => {
            initLocalDuoDashFallback();
            duoState.statusText = "Neue Runde gestartet!";
            renderDuoDashBoard();
        }, 1500);
    } else {
        duoState.myTurn = false;
        duoState.statusText = `Du hast ${card.color} ${card.value} gespielt.`;
        setTimeout(() => {
            if (!duoState.connected) {
                duoState.myTurn = true;
                duoState.statusText = "Gegner hat gepasst – du bist wieder am Zug!";
                renderDuoDashBoard();
            }
        }, 900);
    }

    if (socket && duoState.connected) {
        socket.emit(DUODASH_EVENTS.playCard, { roomId: duoState.roomId, card });
    }

    renderDuoDashBoard();
}

function handlePassTurn() {
    duoState.myTurn = !duoState.myTurn;
    duoState.statusText = duoState.myTurn ? "Du bist am Zug." : "Zug beendet – warte auf Gegner.";

    if (socket && duoState.connected) {
        socket.emit(DUODASH_EVENTS.passTurn, { roomId: duoState.roomId });
    }

    renderDuoDashBoard();
}

function connectMultiplayerServer(game) {
    if (typeof io === "undefined") {
        console.warn("Socket.io-Client ist nicht geladen. Stelle sicher, dass socket.io.min.js in index.html eingebunden ist.");
        duoState.connected = false;
        duoState.statusText = "Lokaler Spielmodus aktiv (Socket.io nicht geladen).";
        renderDuoDashBoard();
        return;
    }

    if (socket) {
        socket.disconnect();
    }

    duoState.connected = false;
    duoState.statusText = "Verbinde mit Render-Server...";
    renderDuoDashBoard();

    socket = io(RENDER_SERVER_URL, {
        transports: ["websocket", "polling"]
    });

    socket.on("connect", () => {
        console.log("Verbunden mit Render-Server:", socket.id);
        duoState.connected = true;
        duoState.statusText = `Verbunden mit Server (${socket.id.slice(0, 6)}) – bereit zum Spielen!`;
        socket.emit(DUODASH_EVENTS.join, { game: game.title, roomId: duoState.roomId });
        renderDuoDashBoard();
    });

    socket.on(DUODASH_EVENTS.state, (serverState) => {
        if (!serverState || typeof serverState !== "object") return;
        duoState = {
            ...duoState,
            ...serverState,
            connected: true
        };
        renderDuoDashBoard();
    });

    socket.on(DUODASH_EVENTS.error, (msg) => {
        duoState.statusText = typeof msg === "string" ? msg : (msg?.message || "Server-Hinweis");
        renderDuoDashBoard();
    });

    socket.on("disconnect", () => {
        duoState.connected = false;
        duoState.statusText = "Verbindung unterbrochen – lokaler Modus aktiv.";
        renderDuoDashBoard();
    });

    socket.on("connect_error", (err) => {
        console.error("Verbindungsfehler zum Server:", err.message);
        duoState.connected = false;
        duoState.statusText = "Server gerade nicht erreichbar – lokaler Modus aktiv.";
        renderDuoDashBoard();
    });
}

// Spiele-Datenbank (nur DuoDash)
const games = [
    {
        id: 0,
        title: "DuoDash",
        genre: "Arcade",
        popular: true,
        description: "Schnelles Multiplayer-Kartenspiel für zwei Spieler – spiele Karten aus, kontere Züge und sichere dir den Sieg.",
        icon: "layers",
        gradient: "linear-gradient(135deg, #6366f1, #ec4899)"
    }
];

// DOM-Elemente
const popularGrid = document.getElementById("popular-games-grid");
const allGamesGrid = document.getElementById("all-games-grid");
const searchInput = document.getElementById("search-input");
const clearSearchBtn = document.getElementById("clear-search");
const filterButtons = document.querySelectorAll(".filter-btn");
const noResultsBox = document.getElementById("no-results");
const themeToggleBtn = document.getElementById("theme-toggle");
const scrollTopBtn = document.getElementById("scroll-top-btn");

// Modal-Elemente
const gameModal = document.getElementById("game-modal");
const closeModalBtn = document.getElementById("close-modal");
const modalBackdrop = document.querySelector(".modal-backdrop");
const gameLoader = document.getElementById("game-loader");
const gameFrameContainer = document.getElementById("game-frame-container");

let currentCategory = "Alle";
let currentSearch = "";

// 1. Spielekarte als HTML erzeugen
function createGameCard(game) {
    const card = document.createElement("article");
    card.className = "game-card";
    card.innerHTML = `
        <div class="card-thumb" style="background: ${game.gradient};">
            ${game.popular ? `<span class="popular-badge"><i data-lucide="flame"></i> Beliebt</span>` : ""}
            <i data-lucide="${game.icon}"></i>
        </div>
        <div class="card-body">
            <span class="badge">${game.genre}</span>
            <h3 class="card-title">${game.title}</h3>
            <p class="card-desc">${game.description}</p>
            <button class="play-btn" data-id="${game.id}">
                <i data-lucide="play"></i>
                <span>Spielen</span>
            </button>
        </div>
    `;

    card.querySelector(".play-btn").addEventListener("click", () => openGame(game));
    return card;
}

// 2. Beliebte Spiele rendern
function renderPopularGames() {
    if (!popularGrid) return;
    popularGrid.innerHTML = "";
    const popularGames = games.filter(g => g.popular);
    popularGames.forEach(game => popularGrid.appendChild(createGameCard(game)));
}

// 3. Gefilterte Spiele rendern (Suche + Kategorie)
function renderFilteredGames() {
    if (!allGamesGrid) return;
    allGamesGrid.innerHTML = "";

    const filtered = games.filter(game => {
        const matchesCategory = currentCategory === "Alle" || game.genre === currentCategory;
        const matchesSearch = game.title.toLowerCase().includes(currentSearch.toLowerCase());
        return matchesCategory && matchesSearch;
    });

    if (filtered.length === 0) {
        if (noResultsBox) noResultsBox.classList.remove("hidden");
    } else {
        if (noResultsBox) noResultsBox.classList.add("hidden");
        filtered.forEach(game => allGamesGrid.appendChild(createGameCard(game)));
    }

    if (window.lucide) {
        lucide.createIcons();
    }
}

// 4. Suchfunktion
if (searchInput) {
    searchInput.addEventListener("input", (e) => {
        currentSearch = e.target.value.trim();
        if (clearSearchBtn) clearSearchBtn.classList.toggle("hidden", currentSearch === "");
        renderFilteredGames();
    });
}

if (clearSearchBtn) {
    clearSearchBtn.addEventListener("click", () => {
        if (searchInput) searchInput.value = "";
        currentSearch = "";
        clearSearchBtn.classList.add("hidden");
        renderFilteredGames();
        if (searchInput) searchInput.focus();
    });
}

// 5. Kategorien-Filter
filterButtons.forEach(btn => {
    btn.addEventListener("click", () => {
        filterButtons.forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        currentCategory = btn.dataset.category;
        renderFilteredGames();
    });
});

// 6. Spiel öffnen mit Ladeanimation und Server-Verbindung
function openGame(game) {
    const titleEl = document.getElementById("modal-title");
    const genreEl = document.getElementById("modal-genre");
    if (titleEl) titleEl.textContent = game.title;
    if (genreEl) genreEl.textContent = game.genre;

    initLocalDuoDashFallback();
    renderDuoDashBoard();

    if (gameModal) gameModal.classList.remove("hidden");
    if (gameLoader) gameLoader.classList.remove("hidden");
    if (gameFrameContainer) gameFrameContainer.classList.add("hidden");
    document.body.style.overflow = "hidden";

    connectMultiplayerServer(game);

    if (window.lucide) {
        lucide.createIcons();
    }

    clearTimeout(loadTimeout);
    loadTimeout = setTimeout(() => {
        if (gameLoader) gameLoader.classList.add("hidden");
        if (gameFrameContainer) gameFrameContainer.classList.remove("hidden");
    }, 600);
}

function closeGame() {
    clearTimeout(loadTimeout);
    if (gameModal) gameModal.classList.add("hidden");
    document.body.style.overflow = "";
}

if (closeModalBtn) closeModalBtn.addEventListener("click", closeGame);
if (modalBackdrop) modalBackdrop.addEventListener("click", closeGame);
document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && gameModal && !gameModal.classList.contains("hidden")) {
        closeGame();
    }
});

// 7. Dark-/Light-Mode mit Speicherung im Browser
const savedTheme = localStorage.getItem("gamehub-theme") || "dark";
document.documentElement.setAttribute("data-theme", savedTheme);

if (themeToggleBtn) {
    themeToggleBtn.addEventListener("click", () => {
        const current = document.documentElement.getAttribute("data-theme");
        const next = current === "dark" ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", next);
        localStorage.setItem("gamehub-theme", next);
    });
}

// 8. Scroll-to-Top-Button
window.addEventListener("scroll", () => {
    if (!scrollTopBtn) return;
    if (window.scrollY > 350) {
        scrollTopBtn.classList.add("visible");
    } else {
        scrollTopBtn.classList.remove("visible");
    }
});

if (scrollTopBtn) {
    scrollTopBtn.addEventListener("click", () => {
        window.scrollTo({ top: 0, behavior: "smooth" });
    });
}

// 9. Sanfte Übergänge beim Scrollen (IntersectionObserver)
const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
        if (entry.isIntersecting) {
            entry.target.classList.add("active");
        }
    });
}, { threshold: 0.1 });

document.querySelectorAll(".reveal").forEach(el => observer.observe(el));

// Initialisierung beim Laden der Seite
renderPopularGames();
renderFilteredGames();
