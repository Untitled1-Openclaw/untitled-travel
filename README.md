# Untitled Travel

A real-time collaborative travel planning board. Drag-and-drop cards for hotels, destinations, day trips, restaurants, notes, and transport across a timeline of days.

## Features

- **Live collaboration** — WebSocket-based sync, all connected clients update in real-time
- **Drag & drop** — move cards between days and reorder freely
- **Card types** — hotel, destination, daytrip, restaurant, note, transport
- **Image uploads** — attach photos to cards
- **History** — undo/redo with full mutation history
- **Responsive** — works on desktop and mobile

## Tech

- Vanilla HTML/CSS/JS frontend (no framework, no build step)
- Node.js HTTP server + WebSocket (`ws`)
- File-based JSON storage (no database)

## Quick Start

```bash
npm install
npm start
```

Server runs on port 3579 by default. Set `TRAVEL_PORT` to override.

## Configuration

| Env Var | Default | Description |
|---------|---------|-------------|
| `TRAVEL_PORT` | `3579` | HTTP/WS port |
| `TRAVEL_DATA_FILE` | `./data/board.json` | Board state file |

## Project Structure

```
├── index.html       # Main UI
├── app.js           # Frontend logic
├── styles.css       # Styling
├── server.js        # HTTP + WebSocket server
├── travel-cli.js    # CLI tool for board management
├── package.json
├── nginx-location.conf      # Nginx reverse proxy config
└── install-nginx-travel.py  # Nginx setup helper
```

## License

MIT
