const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { Chess } = require('chess.js');
const crypto = require('crypto');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

app.use(express.static(path.join(__dirname, 'public')));

const games = new Map();

function createGame(gameId, timeControl = 300) {
  return {
    id: gameId,
    chess: new Chess(),
    players: { white: null, black: null },
    spectators: [],
    timers: { white: timeControl, black: timeControl },
    lastMoveTime: null,
    started: false,
    timeControl,
    moveHistory: []
  };
}

function getGameState(game) {
  return {
    fen: game.chess.fen(),
    turn: game.chess.turn(),
    timers: game.timers,
    moveHistory: game.moveHistory,
    isCheck: game.chess.isCheck(),
    isCheckmate: game.chess.isCheckmate(),
    isStalemate: game.chess.isStalemate(),
    isDraw: game.chess.isDraw(),
    isGameOver: game.chess.isGameOver(),
    started: game.started
  };
}

app.get('/api/create', (req, res) => {
  const gameId = crypto.randomBytes(4).toString('hex').toUpperCase();
  const timeControl = parseInt(req.query.time) || 300;
  games.set(gameId, createGame(gameId, timeControl));
  res.json({ gameId });
});

app.get('/game/*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

setInterval(() => {
  games.forEach((game, gameId) => {
    if (!game.started || game.chess.isGameOver()) return;
    const now = Date.now();
    if (!game.lastMoveTime) return;
    const elapsed = (now - game.lastMoveTime) / 1000;
    const turn = game.chess.turn() === 'w' ? 'white' : 'black';
    game.timers[turn] = Math.max(0, game.timers[turn] - elapsed);
    game.lastMoveTime = now;
    io.to(gameId).emit('timerUpdate', game.timers);
    if (game.timers[turn] <= 0) {
      io.to(gameId).emit('gameOver', { reason: 'timeout', winner: turn === 'white' ? 'black' : 'white' });
      game.started = false;
    }
  });
}, 1000);

io.on('connection', (socket) => {
  let currentGameId = null;
  let playerColor = null;

  socket.on('joinGame', ({ gameId }) => {
    let game = games.get(gameId);
    if (!game) { socket.emit('error', { message: 'Game not found.' }); return; }
    currentGameId = gameId;
    socket.join(gameId);
    if (!game.players.white) { game.players.white = socket.id; playerColor = 'white'; }
    else if (!game.players.black) { game.players.black = socket.id; playerColor = 'black'; }
    else { playerColor = 'spectator'; game.spectators.push(socket.id); }
    socket.emit('assigned', { color: playerColor, gameId });
    socket.emit('gameState', getGameState(game));
    if (game.players.white && game.players.black && !game.started) {
      game.started = true;
      game.lastMoveTime = Date.now();
      io.to(gameId).emit('gameStart', { message: 'Game started!' });
      io.to(gameId).emit('gameState', getGameState(game));
    }
  });

  socket.on('move', ({ from, to, promotion }) => {
    const game = games.get(currentGameId);
    if (!game || !game.started) return;
    const turn = game.chess.turn();
    const expectedPlayer = turn === 'w' ? game.players.white : game.players.black;
    if (socket.id !== expectedPlayer) return;
    try {
      const move = game.chess.move({ from, to, promotion: promotion || 'q' });
      if (!move) return;
      game.moveHistory.push(move.san);
      game.lastMoveTime = Date.now();
      const state = getGameState(game);
      io.to(currentGameId).emit('gameState', state);
      io.to(currentGameId).emit('moveMade', { from, to, san: move.san });
      if (state.isGameOver) {
        let winner = null;
        if (state.isCheckmate) winner = turn === 'w' ? 'white' : 'black';
        io.to(currentGameId).emit('gameOver', { reason: state.isCheckmate ? 'checkmate' : 'draw', winner });
        game.started = false;
      }
    } catch (e) { socket.emit('invalidMove'); }
  });

  socket.on('resign', () => {
    const game = games.get(currentGameId);
    if (!game) return;
    const winner = playerColor === 'white' ? 'black' : 'white';
    io.to(currentGameId).emit('gameOver', { reason: 'resignation', winner });
    game.started = false;
  });

  socket.on('disconnect', () => {
    const game = games.get(currentGameId);
    if (!game) return;
    if (game.players.white === socket.id) game.players.white = null;
    if (game.players.black === socket.id) game.players.black = null;
    if (game.started) { io.to(currentGameId).emit('playerDisconnected', { color: playerColor }); game.started = false; }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Chess server running on port ${PORT}`));
