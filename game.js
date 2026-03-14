/* ─────────────────────────────────────────────────────────────────────────────
   game.js — Chess client
   Handles: board rendering · piece selection · move validation (chess.js) ·
            drag & click · socket sync · timers · move list · captured pieces
   ───────────────────────────────────────────────────────────────────────────── */

'use strict';

// ── Piece image map (lichess cburnett set, open assets) ─────────────────────
const PIECE_IMGS = {};
['wK','wQ','wR','wB','wN','wP','bK','bQ','bR','bB','bN','bP'].forEach(p => {
  PIECE_IMGS[p] = `https://lichess1.org/assets/piece/cburnett/${p}.svg`;
});

const pieceKey = (type, color) => (color === 'w' ? 'w' : 'b') + type.toUpperCase();
const FILES = ['a','b','c','d','e','f','g','h'];
const PIECE_SYMBOLS = { p:'♟', n:'♞', b:'♝', r:'♜', q:'♛', k:'♚', P:'♙', N:'♘', B:'♗', R:'♖', Q:'♕', K:'♔' };
const PIECE_VALUES  = { p:1, n:3, b:3, r:5, q:9, k:0 };

// ── State ────────────────────────────────────────────────────────────────────
const state = {
  chess: new Chess(),
  myColor: 'spectator',
  flipped: false,
  selected: null,         // square algebraic, e.g. "e2"
  legalMoves: [],         // from selected square
  lastMove: null,         // { from, to }
  timers: { white: 0, black: 0 },
  timerInterval: null,
  gameStatus: 'waiting',
  moves: [],
  pendingPromotion: null, // { from, to }
  gameId: location.pathname.split('/').pop().toUpperCase()
};

// ── DOM refs ─────────────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);
const boardEl       = $('board');
const clockWhite    = $('clock-white');
const clockBlack    = $('clock-black');
const cardWhite     = $('card-white');
const cardBlack     = $('card-black');
const moveListEl    = $('move-list');
const statusWhite   = $('status-white');
const statusBlack   = $('status-black');
const capByWhite    = $('captured-by-white');
const capByBlack    = $('captured-by-black');
const drawBanner    = $('draw-banner');
const overlayWait   = $('overlay-waiting');
const overlayGO     = $('overlay-gameover');

// ── Socket ───────────────────────────────────────────────────────────────────
const socket = io();

// ── Init ──────────────────────────────────────────────────────────────────────
(function init() {
  buildBoard();
  setupCoords();
  renderBoard();
  setupUI();

  // Game code display
  $('game-code-display').textContent = `GAME: ${state.gameId}`;

  // Share link
  const link = location.href;
  $('overlay-link').textContent = link;

  // Join
  socket.emit('join-game', { gameId: state.gameId });
})();

// ── Socket events ─────────────────────────────────────────────────────────────

socket.on('joined', ({ color, fen, timers, moves, status, timeControl }) => {
  state.myColor = color;
  state.timers  = timers;
  state.moves   = moves || [];
  state.gameStatus = status;

  if (color === 'black') {
    state.flipped = true;
    rebuildBoard();
  }

  state.chess.load(fen);
  renderBoard();
  renderMoveList();
  updatePlayerCards();
  updateClocks(timers);

  if (status === 'playing') {
    overlayWait.classList.add('hidden');
    startLocalTimer();
  } else if (status === 'ended') {
    overlayWait.classList.add('hidden');
  }
});

socket.on('player-joined', ({ color, status }) => {
  if (color !== state.myColor) updatePlayerCards();
});

socket.on('game-start', ({ fen, timers, turn }) => {
  overlayWait.classList.add('hidden');
  state.timers = timers;
  state.chess.load(fen);
  state.gameStatus = 'playing';
  renderBoard();
  updatePlayerCards();
  updateClocks(timers);
  startLocalTimer();
});

socket.on('move-made', ({ move, fen, timers, moves, turn, inCheck }) => {
  state.chess.load(fen);
  state.lastMove = { from: move.from, to: move.to };
  state.timers   = timers;
  state.moves    = moves;
  state.selected = null;
  state.legalMoves = [];

  renderBoard();
  renderMoveList();
  updateClocks(timers, true); // reset local countdown from server value
  updateCaptured();
  updatePlayerCards();
});

socket.on('timer-tick', (timers) => {
  state.timers = timers;
  updateClocks(timers);
});

socket.on('invalid-move', () => {
  state.selected = null; state.legalMoves = [];
  renderBoard();
});

socket.on('game-over', ({ winner, reason }) => {
  state.gameStatus = 'ended';
  clearLocalTimer();
  showGameOver(winner, reason);
});

socket.on('draw-offered', () => {
  drawBanner.classList.remove('hidden');
});

socket.on('draw-declined', () => {
  showToast('Draw declined.');
});

socket.on('error', ({ message }) => {
  alert(message);
});

// ── Board construction ────────────────────────────────────────────────────────

function buildBoard() {
  boardEl.innerHTML = '';
  const order = state.flipped
    ? [0,1,2,3,4,5,6,7].map(r => 7-r)
    : [7,6,5,4,3,2,1,0];

  for (const rankIdx of order) {
    for (let fileIdx = state.flipped ? 7 : 0;
             state.flipped ? fileIdx >= 0 : fileIdx < 8;
             state.flipped ? fileIdx-- : fileIdx++) {
      const file  = FILES[fileIdx];
      const rank  = rankIdx + 1;
      const sq    = `${file}${rank}`;
      const isLight = (fileIdx + rankIdx) % 2 !== 0;

      const div = document.createElement('div');
      div.className = `sq ${isLight ? 'light' : 'dark'}`;
      div.dataset.sq = sq;

      // Coordinate labels on edge squares
      if (fileIdx === (state.flipped ? 7 : 0)) {
        const r = document.createElement('span');
        r.className = 'coord-rank'; r.textContent = rank;
        div.appendChild(r);
      }
      if (rankIdx === (state.flipped ? 7 : 0)) {
        const f = document.createElement('span');
        f.className = 'coord-file'; f.textContent = file;
        div.appendChild(f);
      }

      div.addEventListener('click', onSquareClick);
      boardEl.appendChild(div);
    }
  }
}

function rebuildBoard() {
  buildBoard();
}

function setupCoords() { /* handled inline in buildBoard */ }

// ── Render board from chess.js state ─────────────────────────────────────────

function renderBoard() {
  const board = state.chess.board(); // 8×8 array [rank7..rank0]

  document.querySelectorAll('.sq').forEach(sq => {
    const name = sq.dataset.sq;
    const fileIdx = FILES.indexOf(name[0]);
    const rankIdx = parseInt(name[1]) - 1;

    // Clear highlights & pieces
    sq.classList.remove('selected','legal-move','legal-capture','last-move','in-check');
    const existing = sq.querySelector('.piece');
    if (existing) existing.remove();

    // Last move highlight
    if (state.lastMove && (name === state.lastMove.from || name === state.lastMove.to)) {
      sq.classList.add('last-move');
    }

    // Piece
    const piece = board[7 - rankIdx][fileIdx];
    if (piece) {
      const img = document.createElement('div');
      img.className = 'piece';
      img.style.backgroundImage = `url(${PIECE_IMGS[pieceKey(piece.type, piece.color)]})`;
      sq.appendChild(img);

      // Check highlight
      if (piece.type === 'k' && state.chess.inCheck() && piece.color === state.chess.turn()) {
        sq.classList.add('in-check');
      }
    }

    // Selected
    if (state.selected === name) sq.classList.add('selected');

    // Legal move dots
    const legal = state.legalMoves.find(m => m.to === name);
    if (legal) {
      sq.classList.add(piece ? 'legal-capture' : 'legal-move');
    }
  });
}

// ── Click handling ─────────────────────────────────────────────────────────────

function onSquareClick(e) {
  if (state.gameStatus !== 'playing') return;
  if (state.myColor === 'spectator') return;
  if (state.chess.turn() !== state.myColor[0]) return; // not our turn

  const sq = e.currentTarget.dataset.sq;
  const piece = state.chess.get(sq);

  if (state.selected) {
    // Check if clicking a legal destination
    const move = state.legalMoves.find(m => m.to === sq);
    if (move) {
      // Promotion?
      if (move.flags.includes('p')) {
        state.pendingPromotion = { from: state.selected, to: sq };
        showPromotionModal();
        return;
      }
      sendMove({ from: state.selected, to: sq });
      return;
    }
    // Clicking own piece → switch selection
    if (piece && piece.color === state.myColor[0]) {
      selectSquare(sq);
      return;
    }
    // Clicking empty / opponent without legal move → deselect
    state.selected = null; state.legalMoves = [];
    renderBoard();
    return;
  }

  // No selection yet
  if (piece && piece.color === state.myColor[0]) {
    selectSquare(sq);
  }
}

function selectSquare(sq) {
  state.selected = sq;
  state.legalMoves = state.chess.moves({ square: sq, verbose: true });
  renderBoard();
}

function sendMove(move) {
  state.selected = null; state.legalMoves = [];
  socket.emit('move', { move });
}

// ── Promotion modal ───────────────────────────────────────────────────────────

function showPromotionModal() {
  // Build modal
  let modal = $('promo-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'promo-modal';
    modal.className = 'promo-modal';
    modal.innerHTML = `
      <div class="promo-box">
        <h3>Promote pawn to:</h3>
        <div class="promo-choices">
          ${['q','r','b','n'].map(p => {
            const key = pieceKey(p, state.myColor[0]);
            return `<div class="promo-piece" data-piece="${p}">
              <img src="${PIECE_IMGS[key]}" />
            </div>`;
          }).join('')}
        </div>
      </div>`;
    document.body.appendChild(modal);
    modal.querySelectorAll('.promo-piece').forEach(el => {
      el.addEventListener('click', () => {
        const { from, to } = state.pendingPromotion;
        state.pendingPromotion = null;
        modal.classList.add('hidden');
        sendMove({ from, to, promotion: el.dataset.piece });
      });
    });
  }
  modal.classList.remove('hidden');
}

// ── Move list ─────────────────────────────────────────────────────────────────

function renderMoveList() {
  moveListEl.innerHTML = '';
  const moves = state.moves;
  for (let i = 0; i < moves.length; i += 2) {
    const row = document.createElement('div');
    row.className = 'move-row';

    const num = document.createElement('span');
    num.className = 'move-num';
    num.textContent = Math.floor(i / 2) + 1;
    row.appendChild(num);

    const white = document.createElement('span');
    white.className = 'move-san' + (i === moves.length - 1 ? ' current' : '');
    white.textContent = moves[i];
    row.appendChild(white);

    if (moves[i + 1] !== undefined) {
      const black = document.createElement('span');
      black.className = 'move-san' + (i + 1 === moves.length - 1 ? ' current' : '');
      black.textContent = moves[i + 1];
      row.appendChild(black);
    }

    moveListEl.appendChild(row);
  }
  moveListEl.scrollTop = moveListEl.scrollHeight;
}

// ── Clocks ─────────────────────────────────────────────────────────────────────

function updateClocks(timers, reset) {
  if (reset) clearLocalTimer(), state.timers = timers, startLocalTimer();
  renderClock('white', timers.white);
  renderClock('black', timers.black);
}

function renderClock(color, ms) {
  const el = color === 'white' ? clockWhite : clockBlack;
  const active = state.chess.turn() === color[0] && state.gameStatus === 'playing';
  const secs = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  el.textContent = `${m}:${String(s).padStart(2,'0')}`;
  el.classList.toggle('active', active);
  el.classList.toggle('low', ms < 30000 && active);
}

// Local countdown between server ticks
function startLocalTimer() {
  clearLocalTimer();
  if (state.gameStatus !== 'playing') return;
  let lastTick = Date.now();
  state.timerInterval = setInterval(() => {
    const now = Date.now();
    const delta = now - lastTick;
    lastTick = now;
    const turn = state.chess.turn() === 'w' ? 'white' : 'black';
    state.timers[turn] = Math.max(0, state.timers[turn] - delta);
    renderClock('white', state.timers.white);
    renderClock('black', state.timers.black);
  }, 100);
}

function clearLocalTimer() {
  if (state.timerInterval) { clearInterval(state.timerInterval); state.timerInterval = null; }
}

// ── Player cards ──────────────────────────────────────────────────────────────

function updatePlayerCards() {
  const turn = state.chess.turn();
  cardWhite.classList.toggle('active', turn === 'w' && state.gameStatus === 'playing');
  cardBlack.classList.toggle('active', turn === 'b' && state.gameStatus === 'playing');

  const isMe = color => state.myColor === color;
  statusWhite.textContent = isMe('white') ? 'You' : 'Opponent';
  statusBlack.textContent = isMe('black') ? 'You' : 'Opponent';
}

// ── Captured pieces & material ────────────────────────────────────────────────

function updateCaptured() {
  const board = state.chess.board();
  const onBoard = { w: {}, b: {} };
  ['p','n','b','r','q'].forEach(t => { onBoard.w[t] = 0; onBoard.b[t] = 0; });

  board.forEach(row => row.forEach(sq => {
    if (sq) onBoard[sq.color][sq.type] = (onBoard[sq.color][sq.type] || 0) + 1;
  }));

  const initial = { p:8, n:2, b:2, r:2, q:1 };
  const captured = { w: {}, b: {} }; // w = captured by white (black pieces gone)
  ['p','n','b','r','q'].forEach(t => {
    captured.w[t] = initial[t] - (onBoard.b[t] || 0); // black pieces black lost = captured by white
    captured.b[t] = initial[t] - (onBoard.w[t] || 0);
  });

  capByWhite.textContent = buildCapStr(captured.w, 'b');
  capByBlack.textContent = buildCapStr(captured.b, 'w');
}

function buildCapStr(captured, color) {
  let str = '';
  ['q','r','b','n','p'].forEach(t => {
    const sym = color === 'w' ? PIECE_SYMBOLS[t.toUpperCase()] : PIECE_SYMBOLS[t];
    for (let i = 0; i < (captured[t] || 0); i++) str += sym;
  });
  return str;
}

// ── Game Over overlay ─────────────────────────────────────────────────────────

const REASON_TEXT = {
  'checkmate':     'by checkmate',
  'resignation':   'by resignation',
  'timeout':       'on time',
  'disconnect':    'opponent disconnected',
  'stalemate':     'Stalemate',
  'repetition':    'Threefold repetition',
  'insufficient':  'Insufficient material',
  'fifty-move':    '50-move rule',
  'draw-agreement':'Draw agreed'
};

function showGameOver(winner, reason) {
  clearLocalTimer();
  overlayGO.classList.remove('hidden');

  const icon  = $('go-icon');
  const title = $('go-title');
  const sub   = $('go-reason');

  if (winner) {
    const isMe = winner === state.myColor;
    icon.textContent  = isMe ? '🏆' : '😔';
    title.textContent = winner.charAt(0).toUpperCase() + winner.slice(1) + ' wins!';
    sub.textContent   = REASON_TEXT[reason] || reason;
  } else {
    icon.textContent  = '🤝';
    title.textContent = 'Draw!';
    sub.textContent   = REASON_TEXT[reason] || reason;
  }
}

// ── UI setup ──────────────────────────────────────────────────────────────────

function setupUI() {
  // Copy link buttons
  [$('overlay-copy'), $('topbar-copy')].forEach(btn => {
    btn && btn.addEventListener('click', () => {
      navigator.clipboard.writeText(location.href).then(() => {
        const orig = btn.textContent;
        btn.textContent = '✓ Copied';
        btn.classList.add('copied');
        setTimeout(() => { btn.textContent = orig; btn.classList.remove('copied'); }, 2000);
      });
    });
  });

  // Resign
  $('btn-resign').addEventListener('click', () => {
    if (state.gameStatus !== 'playing' || state.myColor === 'spectator') return;
    if (confirm('Resign this game?')) socket.emit('resign');
  });

  // Offer draw
  $('btn-draw').addEventListener('click', () => {
    if (state.gameStatus !== 'playing' || state.myColor === 'spectator') return;
    socket.emit('offer-draw');
    showToast('Draw offered.');
  });

  // Flip board
  $('btn-flip').addEventListener('click', () => {
    state.flipped = !state.flipped;
    rebuildBoard();
    renderBoard();
  });

  // Draw banner
  $('draw-accept').addEventListener('click', () => {
    drawBanner.classList.add('hidden');
    socket.emit('respond-draw', { accept: true });
  });
  $('draw-decline').addEventListener('click', () => {
    drawBanner.classList.add('hidden');
    socket.emit('respond-draw', { accept: false });
  });

  // Rematch (reloads to home for new game)
  $('go-rematch').addEventListener('click', () => { location.href = '/'; });
}

// ── Toast notification ────────────────────────────────────────────────────────

function showToast(msg) {
  let t = document.querySelector('.toast');
  if (!t) {
    t = document.createElement('div');
    t.className = 'toast';
    t.style.cssText = `position:fixed;bottom:24px;left:50%;transform:translateX(-50%);
      background:#1e1e1e;border:1px solid #444;border-radius:8px;padding:10px 20px;
      font-family:'JetBrains Mono',monospace;font-size:0.8rem;color:#ccc;
      z-index:999;transition:opacity 0.3s;pointer-events:none;`;
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.style.opacity = '1';
  setTimeout(() => { t.style.opacity = '0'; }, 2500);
}
