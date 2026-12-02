const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3001;
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

// Eigene, urheberrechtsfreie Farben & Symbole (UNO-ähnliches Spielprinzip)
const COLORS = ["rot", "blau", "gruen", "gelb"];
const COLOR_LABELS = {
  rot: "Rubinrot",
  blau: "Saphirblau",
  gruen: "Smaragdgrün",
  gelb: "Sonnengelb"
};

const lobbies = new Map();

function createDeck() {
  const deck = [];
  let uid = 1;

  for (const color of COLORS) {
    deck.push({ id: `c_${uid++}`, color, type: "number", value: 0, label: "0" });
    for (let v = 1; v <= 9; v++) {
      deck.push({ id: `c_${uid++}`, color, type: "number", value: v, label: String(v) });
      deck.push({ id: `c_${uid++}`, color, type: "number", value: v, label: String(v) });
    }
    for (let i = 0; i < 2; i++) {
      deck.push({ id: `c_${uid++}`, color, type: "skip", value: null, label: "⊘" });
      deck.push({ id: `c_${uid++}`, color, type: "reverse", value: null, label: "⇄" });
      deck.push({ id: `c_${uid++}`, color, type: "draw2", value: null, label: "+2" });
    }
  }

  for (let i = 0; i < 4; i++) {
    deck.push({ id: `c_${uid++}`, color: "wild", type: "wild", value: null, label: "★" });
    deck.push({ id: `c_${uid++}`, color: "wild", type: "wild4", value: null, label: "+4" });
  }

  return shuffle(deck);
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function generateCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return lobbies.has(code) ? generateCode() : code;
}

function defaultRules() {
  return {
    stackPlus2: true,
    stackPlus4: false,
    stackPlus2OnPlus4: false,
    jumpIn: false,
    sevenZero: false,
    playDrawnCard: true
  };
}

function drawCardsFromDeck(lobby, count) {
  const drawn = [];
  for (let i = 0; i < count; i++) {
    if (lobby.deck.length === 0) {
      if (lobby.discard.length <= 1) break;
      const topCard = lobby.discard.pop();
      const recycled = lobby.discard.map((c) => ({
        ...c,
        chosenColor: undefined
      }));
      lobby.deck = shuffle(recycled);
      lobby.discard = [topCard];
    }
    if (lobby.deck.length > 0) {
      drawn.push(lobby.deck.pop());
    }
  }
  return drawn;
}

function getTopCard(lobby) {
  return lobby.discard[lobby.discard.length - 1] || null;
}

function getEffectiveColor(card) {
  if (!card) return "rot";
  return card.color === "wild" ? (card.chosenColor || "rot") : card.color;
}

function canPlayCard(card, topCard, activeColor, pendingDraw) {
  if (!card || !topCard) return false;
  if (pendingDraw && pendingDraw.count > 0) {
    return false;
  }
  if (card.color === "wild") return true;
  if (card.color === activeColor) return true;
  if (topCard.type === "number" && card.type === "number" && card.value === topCard.value) {
    return true;
  }
  if (topCard.type !== "number" && card.type === topCard.type) {
    return true;
  }
  return false;
}

function canStackCard(card, pendingDraw, rules) {
  if (!pendingDraw || pendingDraw.count <= 0) return false;
  if (pendingDraw.type === "draw2") {
    return card.type === "draw2" && rules.stackPlus2;
  }
  if (pendingDraw.type === "wild4") {
    if (card.type === "wild4" && rules.stackPlus4) return true;
    if (card.type === "draw2" && rules.stackPlus2OnPlus4) return true;
    return false;
  }
  return false;
}

function getNextIndex(lobby, fromIndex, steps = 1) {
  const len = lobby.players.length;
  if (len === 0) return 0;
  let idx = fromIndex;
  for (let s = 0; s < steps; s++) {
    idx = (