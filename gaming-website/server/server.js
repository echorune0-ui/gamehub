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
    idx = (idx + lobby.direction + len) % len;
  }
  return idx;
}

function advanceTurn(lobby, steps = 1) {
  lobby.turnIndex = getNextIndex(lobby, lobby.turnIndex, steps);
  lobby.hasDrawnThisTurn = false;
  lobby.drawnCardId = null;
}

function checkWin(lobby, player) {
  if (player.hand.length === 0) {
    lobby.status = "finished";
    lobby.winner = player.name;
    lobby.lastAction = `${player.name} hat die Runde gewonnen!`;
    return true;
  }
  return false;
}

function broadcastLobby(lobby) {
  const topCard = getTopCard(lobby);
  const activeColor = getEffectiveColor(topCard);
  const len = lobby.players.length;

  const orderPreview = lobby.players.map((p, idx) => ({
    id: p.id,
    name: p.name,
    cardCount: p.hand.length,
    connected: p.connected,
    unoCalled: p.unoCalled,
    isHost: p.id === lobby.hostId,
    isCurrentTurn: lobby.status === "playing" && idx === lobby.turnIndex
  }));

  const nextIndex = len > 0 ? getNextIndex(lobby, lobby.turnIndex, 1) : -1;
  const afterNextIndex = len > 0 ? getNextIndex(lobby, lobby.turnIndex, 2) : -1;

  for (const player of lobby.players) {
    if (!player.socketId) continue;

    const publicState = {
      code: lobby.code,
      isPrivate: lobby.isPrivate,
      maxPlayers: lobby.maxPlayers,
      status: lobby.status,
      rules: lobby.rules,
      direction: lobby.direction,
      activeColor,
      activeColorLabel: COLOR_LABELS[activeColor] || activeColor,
      topCard,
      deckCount: lobby.deck.length,
      pendingDraw: lobby.pendingDraw,
      winner: lobby.winner,
      lastAction: lobby.lastAction,
      hostId: lobby.hostId,
      myId: player.id,
      myName: player.name,
      myHand: player.hand,
      hasDrawnThisTurn: player.id === lobby.players[lobby.turnIndex]?.id ? lobby.hasDrawnThisTurn : false,
      drawnCardId: player.id === lobby.players[lobby.turnIndex]?.id ? lobby.drawnCardId : null,
      players: orderPreview,
      turnOrder: orderPreview,
      currentTurnPlayer: lobby.status === "playing" ? lobby.players[lobby.turnIndex]?.name || null : null,
      nextPlayer: lobby.status === "playing" && nextIndex >= 0 ? lobby.players[nextIndex]?.name || null : null,
      afterNextPlayer: lobby.status === "playing" && afterNextIndex >= 0 ? lobby.players[afterNextIndex]?.name || null : null
    };

    io.to(player.socketId).emit("lobby:state", publicState);
  }
}

function getPublicLobbiesList() {
  const list = [];
  for (const lobby of lobbies.values()) {
    if (!lobby.isPrivate && lobby.status === "waiting" && lobby.players.length < lobby.maxPlayers) {
      list.push({
        code: lobby.code,
        hostName: lobby.players.find((p) => p.id === lobby.hostId)?.name || "Host",
        playerCount: lobby.players.length,
        maxPlayers: lobby.maxPlayers,
        rules: lobby.rules
      });
    }
  }
  return list;
}

function broadcastPublicLobbies() {
  io.emit("lobbies:publicList", getPublicLobbiesList());
}

function validateName(name) {
  if (typeof name !== "string") return "Bitte einen Namen eingeben.";
  const trimmed = name.trim();
  if (trimmed.length < 2 || trimmed.length > 16) {
    return "Der Name muss zwischen 2 und 16 Zeichen lang sein.";
  }
  return null;
}

io.on("connection", (socket) => {
  socket.emit("lobbies:publicList", getPublicLobbiesList());

  socket.on("lobby:getPublic", () => {
    socket.emit("lobbies:publicList", getPublicLobbiesList());
  });

  socket.on("lobby:create", ({ name, isPrivate, maxPlayers, rules }) => {
    const nameErr = validateName(name);
    if (nameErr) return socket.emit("error:msg", nameErr);

    const cleanName = name.trim();
    const limit = [2, 3, 4].includes(Number(maxPlayers)) ? Number(maxPlayers) : 4;
    const code = generateCode();
    const playerId = `p_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const lobby = {
      code,
      isPrivate: Boolean(isPrivate),
      maxPlayers: limit,
      status: "waiting",
      hostId: playerId,
      rules: { ...defaultRules(), ...(rules || {}) },
      deck: [],
      discard: [],
      direction: 1,
      turnIndex: 0,
      hasDrawnThisTurn: false,
      drawnCardId: null,
      pendingDraw: null,
      winner: null,
      lastAction: `${cleanName} hat die Lobby erstellt.`,
      players: [
        {
          id: playerId,
          socketId: socket.id,
          name: cleanName,
          hand: [],
          connected: true,
          unoCalled: false
        }
      ]
    };

    lobbies.set(code, lobby);
    socket.data.lobbyCode = code;
    socket.data.playerId = playerId;

    socket.emit("lobby:joined", { code, playerId, name: cleanName });
    broadcastLobby(lobby);
    broadcastPublicLobbies();
  });

  socket.on("lobby:join", ({ code, name }) => {
    const nameErr = validateName(name);
    if (nameErr) return socket.emit("error:msg", nameErr);

    const cleanCode = String(code || "").trim().toUpperCase();
    const cleanName = name.trim();
    const lobby = lobbies.get(cleanCode);

    if (!lobby) {
      return socket.emit("error:msg", "Lobby wurde nicht gefunden.");
    }
    if (lobby.status !== "waiting") {
      return socket.emit("error:msg", "Das Spiel in dieser Lobby läuft bereits.");
    }
    if (lobby.players.length >= lobby.maxPlayers) {
      return socket.emit("error:msg", "Diese Lobby ist bereits voll.");
    }

    const nameTaken = lobby.players.some(
      (p) => p.name.toLowerCase() === cleanName.toLowerCase()
    );
    if (nameTaken) {
      return socket.emit("error:msg", "Dieser Spielername ist in der Lobby bereits vergeben.");
    }

    const playerId = `p_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    lobby.players.push({
      id: playerId,
      socketId: socket.id,
      name: cleanName,
      hand: [],
      connected: true,
      unoCalled: false
    });

    lobby.lastAction = `${cleanName} ist der Lobby beigetreten.`;
    socket.data.lobbyCode = cleanCode;
    socket.data.playerId = playerId;

    socket.emit("lobby:joined", { code: cleanCode, playerId, name: cleanName });
    broadcastLobby(lobby);
    broadcastPublicLobbies();
  });

  socket.on("lobby:reconnect", ({ code, playerId }) => {
    const cleanCode = String(code || "").trim().toUpperCase();
    const lobby = lobbies.get(cleanCode);
    if (!lobby) return socket.emit("reconnect:failed");

    const player = lobby.players.find((p) => p.id === playerId);
    if (!player) return socket.emit("reconnect:failed");

    player.socketId = socket.id;
    player.connected = true;
    lobby.lastAction = `${player.name} ist wieder verbunden.`;
    socket.data.lobbyCode = cleanCode;
    socket.data.playerId = player.id;

    socket.emit("lobby:joined", { code: cleanCode, playerId: player.id, name: player.name });
    broadcastLobby(lobby);
  });

  socket.on("lobby:updateRules", (newRules) => {
    const lobby = lobbies.get(socket.data.lobbyCode);
    if (!lobby) return;
    if (lobby.hostId !== socket.data.playerId) {
      return socket.emit("error:msg", "Nur der Host kann die Regeln ändern.");
    }
    if (lobby.status !== "waiting") {
      return socket.emit("error:msg", "Regeln können nach Spielstart nicht mehr geändert werden.");
    }

    lobby.rules = { ...lobby.rules, ...newRules };
    lobby.lastAction = "Der Host hat die Hausregeln aktualisiert.";
    broadcastLobby(lobby);
    broadcastPublicLobbies();
  });

  socket.on("game:start", () => {
    const lobby = lobbies.get(socket.data.lobbyCode);
    if (!lobby) return;
    if (lobby.hostId !== socket.data.playerId) {
      return socket.emit("error:msg", "Nur der Host kann das Spiel starten.");
    }
    if (lobby.players.length < 2) {
      return socket.emit("error:msg", "Mindestens 2 Spieler werden zum Starten benötigt.");
    }

    lobby.deck = createDeck();
    lobby.discard = [];
    lobby.direction = 1;
    lobby.turnIndex = 0;
    lobby.hasDrawnThisTurn = false;
    lobby.drawnCardId = null;
    lobby.pendingDraw = null;
    lobby.winner = null;
    lobby.status = "playing";

    for (const p of lobby.players) {
      p.hand = drawCardsFromDeck(lobby, 7);
      p.unoCalled = false;
    }

    let firstCard = lobby.deck.pop();
    while (firstCard && firstCard.type === "wild4" && lobby.deck.length > 0) {
      lobby.deck.unshift(firstCard);
      firstCard = lobby.deck.pop();
    }
    if (firstCard.color === "wild") {
      firstCard.chosenColor = COLORS[Math.floor(Math.random() * COLORS.length)];
    }
    lobby.discard.push(firstCard);

    lobby.lastAction = `Spiel gestartet! ${lobby.players[0].name} beginnt.`;
    broadcastLobby(lobby);
    broadcastPublicLobbies();
  });

  socket.on("game:playCard", ({ cardId, chosenColor }) => {
    const lobby = lobbies.get(socket.data.lobbyCode);
    if (!lobby || lobby.status !== "playing") return;

    const playerIndex = lobby.players.findIndex((p) => p.id === socket.data.playerId);
    if (playerIndex === -1) return;
    const player = lobby.players[playerIndex];

    const cardIndex = player.hand.findIndex((c) => c.id === cardId);
    if (cardIndex === -1) return socket.emit("error:msg", "Karte nicht auf der Hand.");
    const card = player.hand[cardIndex];

    const topCard = getTopCard(lobby);
    const activeColor = getEffectiveColor(topCard);
    const isMyTurn = playerIndex === lobby.turnIndex;

    if (!isMyTurn) {
      if (
        lobby.rules.jumpIn &&
        !lobby.pendingDraw &&
        card.color !== "wild" &&
        card.color === topCard.color &&
        card.type === topCard.type &&
        card.value === topCard.value
      ) {
        lobby.turnIndex = playerIndex;
        lobby.hasDrawnThisTurn = false;
        lobby.drawnCardId = null;
        lobby.lastAction = `${player.name} springt mit einer identischen Karte ein!`;
      } else {
        return socket.emit("error:msg", "Du bist gerade nicht an der Reihe.");
      }
    }

    if (lobby.hasDrawnThisTurn && lobby.drawnCardId && lobby.drawnCardId !== card.id) {
      return socket.emit("error:msg", "Nach dem Ziehen darfst du nur die gezogene Karte spielen oder passen.");
    }

    if (lobby.pendingDraw && lobby.pendingDraw.count > 0) {
      if (!canStackCard(card, lobby.pendingDraw, lobby.rules)) {
        return socket.emit("error:msg", "Diese Karte kann nicht auf den aktiven Straf-Stapel gelegt werden.");
      }
    } else if (!canPlayCard(card, topCard, activeColor, lobby.pendingDraw)) {
      return socket.emit("error:msg", "Diese Karte passt aktuell nicht auf den Ablagestapel.");
    }

    if (card.color === "wild") {
      if (!COLORS.includes(chosenColor)) {
        return socket.emit("error:msg", "Bitte wähle eine gültige Farbe für den Joker.");
      }
      card.chosenColor = chosenColor;
    } else {
      delete card.chosenColor;
    }

    player.hand.splice(cardIndex, 1);
    lobby.discard.push(card);
    lobby.hasDrawnThisTurn = false;
    lobby.drawnCardId = null;

    if (player.hand.length > 1) {
      player.unoCalled = false;
    } else if (player.hand.length === 1 && !player.unoCalled) {
      setTimeout(() => {
        const currentLobby = lobbies.get(lobby.code);
        const targetPlayer = currentLobby?.players.find((p) => p.id === player.id);
        if (currentLobby && currentLobby.status === "playing" && targetPlayer && targetPlayer.hand.length === 1 && !targetPlayer.unoCalled) {
          const penalty = drawCardsFromDeck(currentLobby, 2);
          targetPlayer.hand.push(...penalty);
          currentLobby.lastAction = `${targetPlayer.name} hat UNO vergessen und zieht 2 Strafkarten!`;
          broadcastLobby(currentLobby);
        }
      }, 3000);
    }

    if (checkWin(lobby, player)) {
      broadcastLobby(lobby);
      return;
    }

    let stepsToAdvance = 1;
    let actionText = `${player.name} legt ${COLOR_LABELS[getEffectiveColor(card)]} ${card.label}.`;

    if (card.type === "reverse") {
      if (lobby.players.length === 2) {
        stepsToAdvance = 2;
        actionText = `${player.name} spielt Richtungswechsel (nächster Spieler setzt aus).`;
      } else {
        lobby.direction *= -1;
        actionText = `${player.name} wechselt die Spielrichtung!`;
      }
    } else if (card.type === "skip") {
      stepsToAdvance = 2;
      const skippedIdx = getNextIndex(lobby, lobby.turnIndex, 1);
      actionText = `${player.name} setzt ${lobby.players[skippedIdx].name} aus!`;
    } else if (card.type === "draw2") {
      const canStack = lobby.rules.stackPlus2 || (lobby.pendingDraw?.type === "wild4" && lobby.rules.stackPlus2OnPlus4);
      if (canStack) {
        const prevCount = lobby.pendingDraw?.count || 0;
        lobby.pendingDraw = { count: prevCount + 2, type: "draw2" };
        actionText = `${player.name} legt +2! Stapel liegt jetzt bei +${lobby.pendingDraw.count}.`;
      } else {
        const victimIdx = getNextIndex(lobby, lobby.turnIndex, 1);
        const victim = lobby.players[victimIdx];
        victim.hand.push(...drawCardsFromDeck(lobby, 2));
        stepsToAdvance = 2;
        actionText = `${player.name} legt +2 – ${victim.name} zieht 2 Karten und setzt aus.`;
      }
    } else if (card.type === "wild4") {
      const canStack = lobby.rules.stackPlus4;
      if (canStack) {
        const prevCount = lobby.pendingDraw?.count || 0;
        lobby.pendingDraw = { count: prevCount + 4, type: "wild4" };
        actionText = `${player.name} wählt ${COLOR_LABELS[chosenColor]} und legt +4! Stapel: +${lobby.pendingDraw.count}.`;
      } else {
        const victimIdx = getNextIndex(lobby, lobby.turnIndex, 1);
        const victim = lobby.players[victimIdx];
        victim.hand.push(...drawCardsFromDeck(lobby, 4));
        stepsToAdvance = 2;
        actionText = `${player.name} wählt ${COLOR_LABELS[chosenColor]} (+4) – ${victim.name} zieht 4 Karten und setzt aus.`;
      }
    } else if (card.type === "wild") {
      actionText = `${player.name} wählt ${COLOR_LABELS[chosenColor]}.`;
    }

    if (lobby.rules.sevenZero && card.type === "number" && (card.value === 7 || card.value === 0)) {
      if (card.value === 7 && lobby.players.length > 1) {
        const targetIdx = getNextIndex(lobby, lobby.turnIndex, 1);
        const target = lobby.players[targetIdx];
        const tempHand = player.hand;
        player.hand = target.hand;
        target.hand = tempHand;
        actionText = `${player.name} spielt eine 7 und tauscht die Karten mit ${target.name}!`;
      } else if (card.value === 0 && lobby.players.length > 1) {
        const oldHands = lobby.players.map((p) => p.hand);
        for (let i = 0; i < lobby.players.length; i++) {
          const nextIdx = (i + lobby.direction + lobby.players.length) % lobby.players.length;
          lobby.players[nextIdx].hand = oldHands[i];
        }
        actionText = `${player.name} spielt eine 0 – alle Hände wandern in Spielrichtung weiter!`;
      }
    }

    lobby.lastAction = actionText;
    advanceTurn(lobby, stepsToAdvance);
    broadcastLobby(lobby);
  });

  socket.on("game:drawCard", () => {
    const lobby = lobbies.get(socket.data.lobbyCode);
    if (!lobby || lobby.status !== "playing") return;

    const playerIndex = lobby.players.findIndex((p) => p.id === socket.data.playerId);
    if (playerIndex !== lobby.turnIndex) {
      return socket.emit("error:msg", "Du bist gerade nicht an der Reihe.");
    }

    const player = lobby.players[playerIndex];

    if (lobby.pendingDraw && lobby.pendingDraw.count > 0) {
      const count = lobby.pendingDraw.count;
      player.hand.push(...drawCardsFromDeck(lobby, count));
      lobby.pendingDraw = null;
      player.unoCalled = false;
      lobby.lastAction = `${player.name} zieht ${count} Strafkarten.`;
      advanceTurn(lobby, 1);
      return broadcastLobby(lobby);
    }

    if (lobby.hasDrawnThisTurn) {
      return socket.emit("error:msg", "Du hast in diesem Zug bereits eine Karte gezogen.");
    }

    const drawn = drawCardsFromDeck(lobby, 1);
    if (drawn.length > 0) {
      player.hand.push(drawn[0]);
      player.unoCalled = false;
      const topCard = getTopCard(lobby);
      const activeColor = getEffectiveColor(topCard);

      if (lobby.rules.playDrawnCard && canPlayCard(drawn[0], topCard, activeColor, null)) {
        lobby.hasDrawnThisTurn = true;
        lobby.drawnCardId = drawn[0].id;
        lobby.lastAction = `${player.name} hat eine Karte gezogen und kann sie direkt spielen oder passen.`;
      } else {
        lobby.lastAction = `${player.name} hat eine Karte gezogen.`;
        advanceTurn(lobby, 1);
      }
    }

    broadcastLobby(lobby);
  });

  socket.on("game:passTurn", () => {
    const lobby = lobbies.get(socket.data.lobbyCode);
    if (!lobby || lobby.status !== "playing") return;

    const playerIndex = lobby.players.findIndex((p) => p.id === socket.data.playerId);
    if (playerIndex !== lobby.turnIndex || !lobby.hasDrawnThisTurn) {
      return socket.emit("error:msg", "Du kannst aktuell nicht passen.");
    }

    const player = lobby.players[playerIndex];
    lobby.lastAction = `${player.name} passt.`;
    advanceTurn(lobby, 1);
    broadcastLobby(lobby);
  });

  socket.on("game:callUno", () => {
    const lobby = lobbies.get(socket.data.lobbyCode);
    if (!lobby || lobby.status !== "playing") return;

    const player = lobby.players.find((p) => p.id === socket.data.playerId);
    if (!player) return;

    if (player.hand.length <= 2) {
      player.unoCalled = true;
      lobby.lastAction = `${player.name} ruft UNO!`;
      broadcastLobby(lobby);
    } else {
      socket.emit("error:msg", "UNO kannst du erst ab 2 oder weniger Karten melden.");
    }
  });

  socket.on("game:restart", () => {
    const lobby = lobbies.get(socket.data.lobbyCode);
    if (!lobby) return;
    if (lobby.hostId !== socket.data.playerId) {
      return socket.emit("error:msg", "Nur der Host kann eine neue Runde starten.");
    }
    lobby.status = "waiting";
    lobby.winner = null;
    lobby.pendingDraw = null;
    lobby.lastAction = "Lobby bereit für eine neue Runde.";
    broadcastLobby(lobby);
    broadcastPublicLobbies();
  });

  socket.on("lobby:leave", () => {
    handleDisconnectOrLeave(socket, true);
  });

  socket.on("disconnect", () => {
    handleDisconnectOrLeave(socket, false);
  });

  function handleDisconnectOrLeave(sock, explicitLeave) {
    const code = sock.data.lobbyCode;
    const playerId = sock.data.playerId;
    if (!code || !playerId) return;

    const lobby = lobbies.get(code);
    if (!lobby) return;

    const idx = lobby.players.findIndex((p) => p.id === playerId);
    if (idx === -1) return;

    const player = lobby.players[idx];

    if (lobby.status === "waiting" || explicitLeave) {
      lobby.discard.push(...player.hand);
      lobby.players.splice(idx, 1);
      lobby.lastAction = `${player.name} hat die Runde verlassen.`;

      if (lobby.players.length === 0) {
        lobbies.delete(code);
        broadcastPublicLobbies();
        return;
      }

      if (lobby.hostId === playerId) {
        lobby.hostId = lobby.players[0].id;
      }

      if (lobby.status === "playing" && lobby.players.length < 2) {
        lobby.status = "finished";
        lobby.winner = lobby.players[0].name;
        lobby.lastAction = `${lobby.players[0].name} gewinnt, da alle anderen Spieler gegangen sind.`;
      } else if (lobby.turnIndex >= lobby.players.length) {
        lobby.turnIndex = 0;
      }

      broadcastLobby(lobby);
      broadcastPublicLobbies();
    } else {
      player.connected = false;
      lobby.lastAction = `${player.name} hat kurz die Verbindung verloren.`;
      broadcastLobby(lobby);
    }
  }
});

server.listen(PORT, () => {
  console.log(`DuoDash Multiplayer Server läuft auf Port ${PORT}`);
});
