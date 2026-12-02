// Deine Live-URL von Render (ohne "/" am Ende)
const RENDER_SERVER_URL = "https://gamehub-feg1.onrender.com";
let socket = null;
let loadTimeout = null;
let isExpandedModal = false;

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

function loadSocketIoClientIfNeeded() {
    return new Promise((resolve) => {
        if (typeof io !== "undefined") {
            resolve(true);
            return;
        }

        const existingScript = document.querySelector('script[data-duodash-socketio="true"]');
        if (existingScript) {
            existingScript.addEventListener("load", () => resolve(typeof io !== "undefined"), { once: true });
            existingScript.addEventListener("error", () => resolve(false), { once: true });
            return;
        }

        const script = document.createElement("script");
        script.src = "https://cdn.socket.io/4.7.5/socket.io.min.js";
        script.async = true;
        script.dataset.duodashSocketio = "true";
        script.onload = () => resolve(typeof io !== "undefined");
        script.onerror = () => resolve(false);
        document.head.appendChild(script);
    });
}

function applyModalSize() {
    const modal = document.getElementById("game-modal");
    if (!modal) return;

    const dialog =
        modal.querySelector(".modal-content, .modal-dialog, .modal-box, .modal-card") ||
        modal.firstElementChild;

    if (!dialog || dialog === modalBackdrop) return;

    modal.style.overflowY = "auto";

    if (isExpandedModal) {
        dialog.style.width = "96vw";
        dialog.style.maxWidth = "1280px";
        dialog.style.height = "92vh";
        dialog.style.maxHeight = "92vh";
        dialog.style.overflowY = "auto";
    } else {
        dialog.style.width = "92vw";
        dialog.style.maxWidth = "960px";
        dialog.style.height = "auto";
        dialog.style.maxHeight = "88vh";
        dialog.style.overflowY = "auto";
    }

    const expandBtn = document.getElementById("dd-expand-btn");
    if (expandBtn) {
        expandBtn.textContent = isExpandedModal ? "Verkleinern" : "Groß machen";
    }
}

function toggleModalSize() {
    isExpandedModal = !isExpandedModal;
    applyModalSize();

    if (isExpandedModal && document.documentElement.requestFullscreen && !document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
    } else if (!isExpandedModal && document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
    }
}

function ensureDuoDashContainer() {
    if (!gameFrameContainer) return null;
    gameFrameContainer.style.width = "100%";
    gameFrameContainer.style.maxHeight = "none";
    gameFrameContainer.style.overflow = "visible";

    let board = document.getElementById("duodash-board");
    if (!board) {
        board = document.createElement("div");
        board.id = "duodash-board";
        board.style.cssText = "width:100%;max-width:1040px;margin:0 auto;padding:16px 20px 28px;display:flex;flex-direction:column;gap:18px;color:#fff;box-sizing:border-box;";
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
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;background:rgba(255,255,255,0.06);padding:12px 16px;border-radius:12px;border:1px solid rgba(255,255,255,0.12);">
            <div style="display:flex;align-items:center;gap:8px;">
                <span style="width:10px;height:10px;border-radius:50%;background:${connBadgeColor};display:inline-block;"></span>
                <strong>DuoDash</strong>
                <span style="font-size:12px;opacity:0.8;">${connText}</span>
            </div>
            <div style="font-size:13px;">Gegnerkarten: <strong>${duoState.opponentCardsCount}</strong></div>
            <div style="font-size:13px;color:${duoState.myTurn ? "#86efac" : "#fde047"};font-weight:600;">
                ${duoState.myTurn ? "Du bist am Zug" : "Gegner ist am Zug"}
            </div>
            <button id="dd-expand-btn" type="button" style="padding:7px 12px;border-radius:8px;border:1px solid rgba(255,255,255,0.25);background:rgba(99,102,241,0.28);color:#fff;cursor:pointer;font-size:12px;font-weight:600;">
                ${isExpandedModal ? "Verkleinern" : "Groß machen"}
            </button>
        </div>

        <div style="font-size:13px;opacity:0.85;text-align:center;">${duoState.statusText}</div>

        <div style="display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:28px;padding:18px;background:rgba(0,0,0,0.25);border-radius:14px;">
            <button id="dd-draw-btn" type="button" style="width:92px;height:128px;border-radius:12px;border:2px solid rgba(255,255,255,0.25);background:linear-gradient(135deg,#312e81,#1e1b4b);color:#fff;cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;font-weight:600;">
                <span>+ Karte</span>
                <span style="font-size:11px;opacity:0.75;">Ziehen</span>
            </button>

            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;">
                <span style="font-size:12px;opacity:0.75;">Ablagestapel</span>
                <div style="width:96px;height:132px;border-radius:12px;background:${duoState.topCard.hex};color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;box-shadow:0 8px 20px rgba(0,0,0,0.35);border:2px solid rgba(255,255,255,0.35);">
                    <span style="font-size:11px;text-transform:uppercase;opacity:0.9;">${duoState.topCard.color}</span>
                    <span style="font-size:26px;font-weight:800;margin-top:4px;">${duoState.topCard.value}</span>
                </div>
            </div>

            <button id="dd-pass-btn" type="button" style="padding:10px 14px;border-radius:10px;border:1px solid rgba(255,255,255,0.2);background:rgba(255,255,255,0.1);color:#fff;cursor:pointer;font-size:13px;">
                Zug beenden
            </button>
        </div>

        <div>
            <div style="font-size:13px;margin-bottom:10px;opacity:0.85;">Deine Handkarten (${duoState.hand.length}):</div>
            <div id="dd-hand" style="display:flex;flex-wrap:wrap;gap:12px;justify-content:center;padding-bottom:8px;"></div>
        </div>
    `;

    const handContainer = document.getElementById("dd-hand");
    duoState.hand.forEach((card) => {
        const playable = duoState.myTurn && canPlayCard(card);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.style.cssText = `
            width:82px;height:114px;border-radius:10px;border:2px solid ${playable ? "#fff" : "rgba(255,255,255,0.2)"};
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

    document.getElementById("dd-expand-btn").addEventListener("click", toggleModalSize);
    document.getElementById("dd-draw-btn").addEventListener("click", handleDrawCard);
    document.getElementById("dd-pass-btn").addEventListener("click", handlePassTurn);
    applyModalSize();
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

async function connectMultiplayerServer(game) {
    duoState.connected = false;
    duoState.statusText = "Lade Multiplayer-Client...";
    renderDuoDashBoard();

    const loaded = await loadSocketIoClientIfNeeded();
    if (!loaded || typeof io === "undefined") {
        console.warn("Socket.io-Client konnte nicht geladen werden.");
        duoState.connected = false;
        duoState.statusText = "Lokaler Spielmodus aktiv (Socket.io nicht erreichbar).";
        renderDuoDashBoard();
        return;
    }

    if (socket) {
        socket.disconnect();
    }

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
const allGamesGrid = document.getElementById("all-
