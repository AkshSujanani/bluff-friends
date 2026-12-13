import express from 'express';
import { createServer } from 'node:http';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { Server } from 'socket.io';
import { registerRooms } from './rooms.js';
import type { ClientToServerEvents, ServerToClientEvents } from '../shared/types.js';

const app = express();
const http = createServer(app);
const io = new Server<ClientToServerEvents, ServerToClientEvents>(http, { cors: { origin: false } });

registerRooms(io);

app.get('/healthz', (_req, res) => void res.send('ok'));

const clientDir = path.resolve(process.cwd(), 'dist');
if (existsSync(clientDir)) {
  app.use(express.static(clientDir));
  app.get(/^(?!\/socket\.io).*/, (_req, res) => res.sendFile(path.join(clientDir, 'index.html')));
}

const port = Number(process.env.PORT) || 3001;
http.listen(port, () => console.log(`Bluff server listening on http://localhost:${port}`));
