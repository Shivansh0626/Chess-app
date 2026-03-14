# ♟ Chess App — Real-Time Multiplayer

> One link. No login. Real-time chess in the browser.

## Quick Start (Local)

```bash
npm install
npm start
# Open http://localhost:3000
```

## Deploy to Render.com (Free + WebSocket support)

1. Push this folder to a GitHub repo
2. Go to render.com → New → Web Service
3. Connect your repo
4. Set:
   - Build Command: `npm install`
   - Start Command: `node server.js`
   - Environment: Node
5. Click Deploy

Your app will be live at `https://your-app.onrender.com`

## Deploy to Railway.app

```bash
npm install -g @railway/cli
railway login
railway init
railway up
```

## How It Works

1. Player A hits **Create Game** → server generates a unique 8-char game ID
2. Link is auto-generated: `yourdomain.com/game/ABCD1234`
3. Player A shares link → Player B opens it
4. Both players are connected via Socket.IO WebSocket
5. Moves are validated server-side (chess.js) and synced in real-time
6. Timers run server-side to prevent cheating

## Features

- ♟ Full chess rules (chess.js validation)
- ⚡ Real-time moves via Socket.IO
- ⏱ Configurable timers (1/3/5/10/15/30 min)
- 🔗 Shareable game links
- 👁 Spectator mode
- 📱 Mobile responsive
- 🎨 Dark theme, chess.com-style board

## Tech Stack

| Layer    | Tech                     |
|----------|--------------------------|
| Frontend | HTML5, CSS3, Vanilla JS  |
| Chess    | chess.js (move validation)|
| Realtime | Socket.IO                |
| Backend  | Node.js + Express        |
| Deploy   | Render / Railway / Fly.io |

## File Structure

```
chess-app/
├── server.js          # Backend: Express + Socket.IO
├── package.json
├── README.md
└── public/
    └── index.html     # Frontend: board, UI, game logic
```
