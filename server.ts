import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import { SoccerEngine } from './src/game/engine';
import type {
  ClientToServerMsg,
  RoomPlayerInfo,
  RoomSettings,
  RoomStatePayload,
  RoomStatus,
  ServerToClientMsg,
} from './src/game/netTypes';
import { TEAMS } from './src/game/teams';
import type { FormationId, InputState, MatchConfig, Side, StadiumTime } from './src/game/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const VALID_TEAM_IDS = new Set(TEAMS.map((t) => t.id));
const VALID_DURATIONS = new Set([120, 180, 300]);
const VALID_FORMATIONS = new Set<FormationId>(['2-3-1', '3-2-1', '2-2-2']);
const VALID_STADIUM_TIMES = new Set<StadiumTime>(['NIGHT', 'DAY']);

interface ClientConn {
  id: string;
  ws: WebSocket;
  name: string;
  teamId: string;
  roomCode: string | null;
  side: Side | null;
  isAlive: boolean;
}

interface RoomPlayerSlot {
  conn: ClientConn;
  info: RoomPlayerInfo;
}

interface Room {
  code: string;
  status: RoomStatus;
  settings: RoomSettings;
  isQuickMatch: boolean;
  players: {
    home: RoomPlayerSlot | null;
    away: RoomPlayerSlot | null;
  };
  engine: SoccerEngine | null;
  loopTimer: NodeJS.Timeout | null;
  tickCount: number;
  rematchVotes: Set<Side>;
  createdAt: number;
}

const rooms = new Map<string, Room>();
const quickQueue: ClientConn[] = [];
let nextConnId = 1;

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return '플레이어';
  const cleaned = raw.replace(/[\r\n\t<>]/g, '').trim().slice(0, 14);
  return cleaned || '플레이어';
}

function sanitizeTeamId(raw: unknown, fallback = 'seoul'): string {
  if (typeof raw === 'string' && VALID_TEAM_IDS.has(raw)) return raw;
  return fallback;
}

function pickDifferentTeamId(avoidId: string): string {
  const other = TEAMS.find((t) => t.id !== avoidId);
  return other ? other.id : 'madrid';
}

function sanitizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

function sanitizeInput(raw: unknown): InputState {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    up: Boolean(obj.up),
    down: Boolean(obj.down),
    left: Boolean(obj.left),
    right: Boolean(obj.right),
    sprint: Boolean(obj.sprint),
    pass: Boolean(obj.pass),
    shoot: Boolean(obj.shoot),
    loft: Boolean(obj.loft),
    through: Boolean(obj.through),
    skill: Boolean(obj.skill),
  };
}

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 40; attempt++) {
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return `PM${Math.floor(100 + Math.random() * 899)}`;
}

function sendJson(ws: WebSocket, msg: ServerToClientMsg): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function buildRoomPayload(room: Room, youSide: Side): RoomStatePayload {
  return {
    roomCode: room.code,
    status: room.status,
    settings: { ...room.settings },
    players: {
      home: room.players.home ? { ...room.players.home.info } : null,
      away: room.players.away ? { ...room.players.away.info } : null,
    },
    youSide,
    isQuickMatch: room.isQuickMatch,
  };
}

function broadcastRoomState(room: Room): void {
  if (room.players.home) {
    sendJson(room.players.home.conn.ws, {
      type: 'room_state',
      room: buildRoomPayload(room, 'home'),
    });
  }
  if (room.players.away) {
    sendJson(room.players.away.conn.ws, {
      type: 'room_state',
      room: buildRoomPayload(room, 'away'),
    });
  }
}

function broadcastQueueStatus(): void {
  pruneQueue();
  const count = quickQueue.length;
  for (const c of quickQueue) {
    sendJson(c.ws, { type: 'queue_status', waiting: true, count });
  }
}

function pruneQueue(): void {
  for (let i = quickQueue.length - 1; i >= 0; i--) {
    const c = quickQueue[i];
    if (c.ws.readyState !== WebSocket.OPEN || c.roomCode !== null) {
      quickQueue.splice(i, 1);
    }
  }
}

function removeFromQueue(conn: ClientConn): void {
  const idx = quickQueue.indexOf(conn);
  if (idx !== -1) {
    quickQueue.splice(idx, 1);
    broadcastQueueStatus();
  }
}

function stopRoomLoop(room: Room): void {
  if (room.loopTimer) {
    clearInterval(room.loopTimer);
    room.loopTimer = null;
  }
}

function disposeRoom(room: Room): void {
  stopRoomLoop(room);
  room.engine = null;
  rooms.delete(room.code);
}

function broadcastSnapshot(room: Room, force = false): void {
  if (!room.engine) return;
  const snap = room.engine.serializeSnapshot();
  const hasEvents = snap.events.length > 0;
  const msg: ServerToClientMsg = { type: 'match_snapshot', snap };
  const raw = JSON.stringify(msg);
  const homeWs = room.players.home?.conn.ws;
  const awayWs = room.players.away?.conn.ws;
  if (
    homeWs &&
    homeWs.readyState === WebSocket.OPEN &&
    (force || hasEvents || homeWs.bufferedAmount < 65536)
  ) {
    homeWs.send(raw);
  }
  if (
    awayWs &&
    awayWs.readyState === WebSocket.OPEN &&
    (force || hasEvents || awayWs.bufferedAmount < 65536)
  ) {
    awayWs.send(raw);
  }
}

function buildEngineConfig(settings: RoomSettings): MatchConfig {
  return {
    mode: '2P', // Both home & away are human-controlled over WebSocket
    homeTeamId: settings.homeTeamId,
    awayTeamId: settings.awayTeamId,
    difficulty: 'SEMI_PRO',
    durationSeconds: settings.durationSeconds,
    formation: settings.formation,
    stadiumTime: settings.stadiumTime,
    controlPreset: 'FIFA',
  };
}

function startRoomMatch(room: Room): void {
  if (!room.players.home || !room.players.away) return;

  stopRoomLoop(room);
  room.rematchVotes.clear();
  room.status = 'PLAYING';
  room.tickCount = 0;

  const engine = new SoccerEngine(buildEngineConfig(room.settings));
  engine.recordNetEvents = true;
  engine.startNewMatch(buildEngineConfig(room.settings));
  room.engine = engine;

  broadcastRoomState(room);
  broadcastSnapshot(room, true);

  // Authoritative fixed-timestep 60Hz physics loop with 30Hz snapshot broadcast
  const FIXED_DT = 1 / 60;
  let lastPhase = engine.phase;
  let lastTime = performance.now();
  let accumulator = 0;

  room.loopTimer = setInterval(() => {
    if (!room.engine) {
      stopRoomLoop(room);
      return;
    }
    const now = performance.now();
    const frameDt = Math.min(0.08, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    accumulator += frameDt;

    let phaseChanged = false;
    let steps = 0;
    while (accumulator >= FIXED_DT && steps < 4) {
      room.engine.step(FIXED_DT);
      accumulator -= FIXED_DT;
      room.tickCount += 1;
      steps += 1;
      if (room.engine.phase !== lastPhase) {
        phaseChanged = true;
        lastPhase = room.engine.phase;
      }
    }

    if (steps === 0) return;

    if (room.engine.phase === 'GAME_OVER' && room.status !== 'FINISHED') {
      room.status = 'FINISHED';
      broadcastRoomState(room);
    }

    // 30Hz smooth snapshot updates (every 2 physics ticks) or immediately on phase transition
    if (phaseChanged || room.tickCount % 2 === 0) {
      broadcastSnapshot(room, phaseChanged);
    }
  }, 15);
}

function createRoomInternal(
  host: ClientConn,
  settingsPatch?: Partial<RoomSettings>,
  isQuickMatch = false
): Room {
  const code = generateRoomCode();
  const homeTeamId = sanitizeTeamId(settingsPatch?.homeTeamId ?? host.teamId, 'seoul');
  const rawAwayTeamId = sanitizeTeamId(settingsPatch?.awayTeamId, pickDifferentTeamId(homeTeamId));
  const awayTeamId = rawAwayTeamId === homeTeamId ? pickDifferentTeamId(homeTeamId) : rawAwayTeamId;
  const durationSeconds =
    typeof settingsPatch?.durationSeconds === 'number' &&
    VALID_DURATIONS.has(settingsPatch.durationSeconds)
      ? settingsPatch.durationSeconds
      : 180;
  const formation: FormationId =
    settingsPatch?.formation && VALID_FORMATIONS.has(settingsPatch.formation)
      ? settingsPatch.formation
      : '2-3-1';
  const stadiumTime: StadiumTime =
    settingsPatch?.stadiumTime && VALID_STADIUM_TIMES.has(settingsPatch.stadiumTime)
      ? settingsPatch.stadiumTime
      : 'NIGHT';

  host.teamId = homeTeamId;
  const room: Room = {
    code,
    status: 'WAITING',
    settings: {
      homeTeamId,
      awayTeamId,
      durationSeconds,
      formation,
      stadiumTime,
    },
    isQuickMatch,
    players: {
      home: {
        conn: host,
        info: {
          side: 'home',
          name: host.name,
          teamId: homeTeamId,
          ready: true,
          connected: true,
        },
      },
      away: null,
    },
    engine: null,
    loopTimer: null,
    tickCount: 0,
    rematchVotes: new Set(),
    createdAt: Date.now(),
  };

  host.roomCode = code;
  host.side = 'home';
  rooms.set(code, room);
  return room;
}

function leaveCurrentRoom(conn: ClientConn): void {
  removeFromQueue(conn);
  if (!conn.roomCode) return;
  const room = rooms.get(conn.roomCode);
  const leavingSide = conn.side;
  conn.roomCode = null;
  conn.side = null;

  if (!room || !leavingSide) return;

  const wasInMatch = room.status === 'PLAYING' || room.status === 'FINISHED';
  const otherSide: Side = leavingSide === 'home' ? 'away' : 'home';
  const otherSlot = room.players[otherSide];

  if (leavingSide === 'home') room.players.home = null;
  else room.players.away = null;

  if (!otherSlot) {
    disposeRoom(room);
    return;
  }

  stopRoomLoop(room);
  room.engine = null;
  room.rematchVotes.clear();

  if (wasInMatch) {
    sendJson(otherSlot.conn.ws, {
      type: 'opponent_left',
      message: '상대방의 연결이 종료되어 경기가 마무리되었습니다.',
    });
    // Reset room back to WAITING with remaining player as home so they can invite again or exit
    if (otherSide === 'away') {
      room.players.home = {
        conn: otherSlot.conn,
        info: { ...otherSlot.info, side: 'home', ready: true },
      };
      room.players.away = null;
      otherSlot.conn.side = 'home';
      room.settings.homeTeamId = otherSlot.info.teamId;
      if (room.settings.awayTeamId === room.settings.homeTeamId) {
        room.settings.awayTeamId = pickDifferentTeamId(room.settings.homeTeamId);
      }
    } else {
      otherSlot.info.ready = true;
    }
    room.status = 'WAITING';
    broadcastRoomState(room);
    return;
  }

  // Waiting / Ready lobby: promote guest if host left
  if (leavingSide === 'home' && room.players.away) {
    const promoted = room.players.away;
    room.players.home = {
      conn: promoted.conn,
      info: { ...promoted.info, side: 'home', ready: true },
    };
    room.players.away = null;
    promoted.conn.side = 'home';
    room.settings.homeTeamId = promoted.info.teamId;
    if (room.settings.awayTeamId === room.settings.homeTeamId) {
      room.settings.awayTeamId = pickDifferentTeamId(room.settings.homeTeamId);
    }
  } else if (room.players.home) {
    room.players.home.info.ready = true;
  }

  room.status = 'WAITING';
  sendJson(otherSlot.conn.ws, {
    type: 'opponent_left',
    message: '상대방이 방을 나갔습니다.',
  });
  broadcastRoomState(room);
}

function tryMatchQueue(): void {
  pruneQueue();
  while (quickQueue.length >= 2) {
    const p1 = quickQueue.shift()!;
    const p2 = quickQueue.shift()!;
    if (p1.ws.readyState !== WebSocket.OPEN || p2.ws.readyState !== WebSocket.OPEN) {
      if (p1.ws.readyState === WebSocket.OPEN) quickQueue.unshift(p1);
      if (p2.ws.readyState === WebSocket.OPEN) quickQueue.unshift(p2);
      break;
    }

    const homeTeamId = sanitizeTeamId(p1.teamId, 'seoul');
    const awayTeamId =
      sanitizeTeamId(p2.teamId, 'madrid') === homeTeamId
        ? pickDifferentTeamId(homeTeamId)
        : sanitizeTeamId(p2.teamId, 'madrid');
    p2.teamId = awayTeamId;

    const room = createRoomInternal(
      p1,
      {
        homeTeamId,
        awayTeamId,
        durationSeconds: 180,
        formation: '2-3-1',
        stadiumTime: 'NIGHT',
      },
      true
    );
    room.players.away = {
      conn: p2,
      info: {
        side: 'away',
        name: p2.name,
        teamId: awayTeamId,
        ready: false,
        connected: true,
      },
    };
    p2.roomCode = room.code;
    p2.side = 'away';
    room.status = 'READY';

    sendJson(p1.ws, { type: 'queue_status', waiting: false, count: quickQueue.length });
    sendJson(p2.ws, { type: 'queue_status', waiting: false, count: quickQueue.length });
    broadcastRoomState(room);
  }
  broadcastQueueStatus();
}

function handleClientMessage(conn: ClientConn, msg: ClientToServerMsg): void {
  if (msg.type === 'ping') {
    sendJson(conn.ws, { type: 'pong', ts: Number(msg.ts) || Date.now() });
    return;
  }

  if (msg.type === 'create_room') {
    leaveCurrentRoom(conn);
    conn.name = sanitizeName(msg.name);
    conn.teamId = sanitizeTeamId(msg.teamId, 'seoul');
    const room = createRoomInternal(conn, msg.settings, false);
    broadcastRoomState(room);
    return;
  }

  if (msg.type === 'join_room') {
    const code = sanitizeRoomCode(msg.roomCode);
    const target = rooms.get(code);
    if (!target) {
      sendJson(conn.ws, { type: 'room_error', message: '존재하지 않는 방 코드입니다.' });
      return;
    }
    if (target.players.home && target.players.away) {
      sendJson(conn.ws, { type: 'room_error', message: '이미 정원이 가득 찬 방입니다.' });
      return;
    }
    if (target.status === 'PLAYING') {
      sendJson(conn.ws, { type: 'room_error', message: '이미 경기가 진행 중인 방입니다.' });
      return;
    }

    leaveCurrentRoom(conn);
    conn.name = sanitizeName(msg.name);
    const wantedTeam = sanitizeTeamId(msg.teamId, 'madrid');
    const homeTeam = target.settings.homeTeamId;
    const assignedTeam = wantedTeam === homeTeam ? pickDifferentTeamId(homeTeam) : wantedTeam;
    conn.teamId = assignedTeam;

    target.players.away = {
      conn,
      info: {
        side: 'away',
        name: conn.name,
        teamId: assignedTeam,
        ready: false,
        connected: true,
      },
    };
    target.settings.awayTeamId = assignedTeam;
    target.status = 'READY';
    conn.roomCode = target.code;
    conn.side = 'away';
    broadcastRoomState(target);
    return;
  }

  if (msg.type === 'quick_match') {
    leaveCurrentRoom(conn);
    conn.name = sanitizeName(msg.name);
    conn.teamId = sanitizeTeamId(msg.teamId, 'seoul');
    pruneQueue();
    if (!quickQueue.includes(conn)) {
      quickQueue.push(conn);
    }
    tryMatchQueue();
    return;
  }

  if (msg.type === 'cancel_quick_match') {
    removeFromQueue(conn);
    sendJson(conn.ws, { type: 'queue_status', waiting: false, count: quickQueue.length });
    return;
  }

  if (msg.type === 'leave_room') {
    leaveCurrentRoom(conn);
    return;
  }

  // Room-scoped actions below
  if (!conn.roomCode || !conn.side) return;
  const room = rooms.get(conn.roomCode);
  if (!room) return;

  if (msg.type === 'update_team' && room.status !== 'PLAYING') {
    const requested = sanitizeTeamId(msg.teamId, conn.teamId);
    const otherSide: Side = conn.side === 'home' ? 'away' : 'home';
    const otherTeamId = room.players[otherSide]?.info.teamId;
    if (otherTeamId && requested === otherTeamId) {
      sendJson(conn.ws, { type: 'room_error', message: '상대와 다른 팀을 선택해 주세요.' });
      return;
    }
    conn.teamId = requested;
    const slot = room.players[conn.side];
    if (slot) slot.info.teamId = requested;
    if (conn.side === 'home') room.settings.homeTeamId = requested;
    else room.settings.awayTeamId = requested;
    broadcastRoomState(room);
    return;
  }

  if (msg.type === 'update_settings' && conn.side === 'home' && room.status !== 'PLAYING') {
    const s = msg.settings;
    if (s.durationSeconds && VALID_DURATIONS.has(s.durationSeconds)) {
      room.settings.durationSeconds = s.durationSeconds;
    }
    if (s.formation && VALID_FORMATIONS.has(s.formation)) {
      room.settings.formation = s.formation;
    }
    if (s.stadiumTime && VALID_STADIUM_TIMES.has(s.stadiumTime)) {
      room.settings.stadiumTime = s.stadiumTime;
    }
    broadcastRoomState(room);
    return;
  }

  if (msg.type === 'set_ready' && room.status !== 'PLAYING') {
    const slot = room.players[conn.side];
    if (slot) {
      slot.info.ready = Boolean(msg.ready);
      broadcastRoomState(room);
    }
    return;
  }

  if (msg.type === 'start_match' && conn.side === 'home' && room.status !== 'PLAYING') {
    if (!room.players.home || !room.players.away) {
      sendJson(conn.ws, { type: 'room_error', message: '상대방이 입장하면 시작할 수 있습니다.' });
      return;
    }
    startRoomMatch(room);
    return;
  }

  if (msg.type === 'start_second_half' && room.engine && room.engine.phase === 'HALFTIME') {
    room.engine.startSecondHalf();
    broadcastSnapshot(room);
    return;
  }

  if (msg.type === 'skip_set_piece' && room.engine && room.engine.phase === 'SET_PIECE') {
    if (room.engine.setPiece?.side === conn.side) {
      room.engine.skipSetPiece();
      broadcastSnapshot(room);
    }
    return;
  }

  if (msg.type === 'request_rematch' && room.players.home && room.players.away) {
    room.rematchVotes.add(conn.side);
    if (room.rematchVotes.size >= 2) {
      startRoomMatch(room);
    } else if (room.engine) {
      room.engine.showNotice(
        `${conn.name}님이 재경기를 요청했습니다!`,
        3.5
      );
      broadcastSnapshot(room);
    }
    return;
  }

  if (msg.type === 'input' && room.engine) {
    const clean = sanitizeInput(msg.input);
    if (conn.side === 'home') {
      room.engine.input1 = clean;
    } else {
      room.engine.input2 = clean;
    }
  }
}

async function bootstrap() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size, waiting: quickQueue.length });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    perMessageDeflate: false,
  });

  wss.on('connection', (ws, req) => {
    // Disable Nagle's algorithm so small real-time packets flush immediately
    if (req.socket && typeof req.socket.setNoDelay === 'function') {
      req.socket.setNoDelay(true);
    }
    const conn: ClientConn = {
      id: `c_${nextConnId++}`,
      ws,
      name: '플레이어',
      teamId: 'seoul',
      roomCode: null,
      side: null,
      isAlive: true,
    };

    ws.on('pong', () => {
      conn.isAlive = true;
    });

    ws.on('message', (data) => {
      try {
        const parsed = JSON.parse(data.toString()) as ClientToServerMsg;
        if (!parsed || typeof parsed.type !== 'string') return;
        handleClientMessage(conn, parsed);
      } catch {
        // Ignore malformed packets safely
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom(conn);
    });

    ws.on('error', () => {
      leaveCurrentRoom(conn);
    });
  });

  // Keepalive heartbeat & stale room cleanup
  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if ((client as WebSocket & { isAlive?: boolean }).isAlive === false) {
        client.terminate();
        continue;
      }
      (client as WebSocket & { isAlive?: boolean }).isAlive = false;
      client.ping();
    }
    // Prune empty abandoned rooms
    for (const room of rooms.values()) {
      if (!room.players.home && !room.players.away) {
        disposeRoom(room);
      }
    }
  }, 30000);

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  const serveStatic = () => {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  };

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    try {
      const { createServer } = await import('vite');
      const vite = await createServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } catch {
      serveStatic();
    }
  } else {
    serveStatic();
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Pitch Master server listening on http://0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
