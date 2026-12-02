// Deine Live-URL von Render (ohne "/" am Ende)
const RENDER_SERVER_URL = "https://gamehub-feg1.onrender.com";
let socket = null;

function connectMultiplayerServer(game) {
    if (typeof io === "undefined") {
        console.warn("Socket.io-Client ist nicht geladen. Stelle sicher, dass socket.io.min.js in index.html eingebunden ist.");
        return;
    }

    if (socket) {
        socket.disconnect();
    }

    socket = io(RENDER_SERVER_URL, {
        transports: ["websocket", "polling"]
    });

    socket.on("connect", () => {
        console.log("Verbunden mit Render-Server:", socket.id);
        socket.emit("joinGame", { game: game.title });
    });

    socket.on("connect_error", (err) => {
        console.error("Verbindungsfehler zum Server:", err.message);
    });
}

// Spiele-Datenbank (aktuell nur DuoDash)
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
    popularGrid.innerHTML = "";
    const popularGames = games.filter(g => g.popular);
    popularGames.forEach(game => popularGrid.appendChild(createGameCard(game)));
}

// 3. Gefilterte Spiele rendern (Suche + Kategorie)
function renderFilteredGames() {
    allGamesGrid.innerHTML = "";

    const filtered = games.filter(game => {
        const matchesCategory = currentCategory === "Alle" || game.genre === currentCategory;
        const matchesSearch = game.title.toLowerCase().includes(currentSearch.toLowerCase());
        return matchesCategory && matchesSearch;
    });

    if (filtered.length === 0) {
        noResultsBox.classList.remove("hidden");
    } else {
        noResultsBox.classList.add("hidden");
        filtered.forEach(game => allGamesGrid.appendChild(createGameCard(game)));
    }

    // Icons neu initialisieren
    if (window.lucide) {
        lucide.createIcons();
    }
}

// 4. Suchfunktion
searchInput.addEventListener("input", (e) => {
    currentSearch = e.target.value.trim();
    clearSearchBtn.classList.toggle("hidden", currentSearch === "");
    renderFilteredGames();
});

clearSearchBtn.addEventListener("click", () => {
    searchInput.value = "";
    currentSearch = "";
    clearSearchBtn.classList.add("hidden");
    renderFilteredGames();
    searchInput.focus();
});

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
let loadTimeout;
function openGame(game) {
    document.getElementById("modal-title").textContent = game.title;
    document.getElementById("modal-genre").textContent = game.genre;
    document.getElementById("demo-game-name").textContent = game.title;
    document.getElementById("demo-game-desc").textContent = game.description;

    gameModal.classList.remove("hidden");
    gameLoader.classList.remove("hidden");
    gameFrameContainer.classList.add("hidden");
    document.body.style.overflow = "hidden";

    connectMultiplayerServer(game);

    if (window.lucide) {
        lucide.createIcons();
    }

    // Simuliert kurze Ladezeit beim Öffnen des Spiels
    clearTimeout(loadTimeout);
    loadTimeout = setTimeout(() => {
        gameLoader.classList.add("hidden");
        gameFrameContainer.classList.remove("hidden");
    }, 900);
}

function closeGame() {
    clearTimeout(loadTimeout);
    gameModal.classList.add("hidden");
    document.body.style.overflow = "";
}

closeModalBtn.addEventListener("click", closeGame);
modalBackdrop.addEventListener("click", closeGame);
document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !gameModal.classList.contains("hidden")) {
        closeGame();
    }
});

// 7. Dark-/Light-Mode mit Speicherung im Browser
const savedTheme = localStorage.getItem("gamehub-theme") || "dark";
document.documentElement.setAttribute("data-theme", savedTheme);

themeToggleBtn.addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme");
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("gamehub-theme", next);
});

// 8. Scroll-to-Top-Button
window.addEventListener("scroll", () => {
    if (window.scrollY > 350) {
        scrollTopBtn.classList.add("visible");
    } else {
        scrollTopBtn.classList.remove("visible");
    }
});

scrollTopBtn.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
});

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
