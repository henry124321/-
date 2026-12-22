import type {
  ChargeState,
  FormationId,
  GamePhase,
  GoalEvent,
  InputState,
  PenaltyState,
  SetPieceState,
  Side,
  StadiumTime,
  TeamMatchStats,
} from './types';

export type RoomStatus = 'WAITING' | 'READY' | 'PLAYING' | 'FINISHED';

export interface RoomSettings {
  homeTeamId: string;
  awayTeamId: string;
  durationSeconds: number;
  formation: FormationId;
  stadiumTime: StadiumTime;
}

export interface RoomPlayerInfo {
  side: Side;
  name: string;
  teamId: string;
  ready: boolean;
  connected: boolean;
}

export interface RoomStatePayload {
  roomCode: string;
  status: RoomStatus;
  settings: RoomSettings;
  players: {
    home: RoomPlayerInfo | null;
    away: RoomPlayerInfo | null;
  };
  youSide: Side;
  isQuickMatch?: boolean;
}

export interface SerializedPlayer {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number;     // angle
  st: number;    // stamina
  sp: number;    // stridePhase
  sr: boolean;   // isSprinting
  hb: boolean;   // hasBall
  tt: number;    // tackleTimer
  ty: 'NONE' | 'STAND' | 'SLIDE';
  dt: number;    // diveTimer
  dd: number;    // diveDirY
  jt?: number;   // jumpTimer
  ft: number;    // flashTimer
  mr: boolean;   // isMakingRun
  rx?: number;   // runTargetX
  ry?: number;   // runTargetY
}

export interface NetEvent {
  kind:
    | 'KICK'
    | 'BOUNCE'
    | 'TACKLE'
    | 'POST'
    | 'NET'
    | 'WHISTLE'
    | 'GOAL'
    | 'SAVE'
    | 'SHOCKWAVE'
    | 'TURF';
  power?: number;
  slide?: boolean;
  whistle?: 'SHORT' | 'DOUBLE' | 'LONG';
  x?: number;
  y?: number;
  color?: string;
  radius?: number;
  count?: number;
}

export interface MatchSnapshotPayload {
  t: number; // engine.time
  phase: GamePhase;
  half: 1 | 2;
  elapsed: number;
  added: number;
  hs: number; // homeScore
  as: number; // awayScore
  hc: string; // homeControlId
  ac: string; // awayControlId
  pt: string | null; // passTargetId
  sp: string | null; // secondPressId
  c1: ChargeState;
  c2: ChargeState;
  ball: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    spin: number;
    roll: number;
    ownerId: string | null;
    shotActive: boolean;
    isFinesse: boolean;
    passTargetId: string | null;
  };
  players: SerializedPlayer[];
  stats: { home: TeamMatchStats; away: TeamMatchStats };
  goalBanner: GoalEvent | null;
  goalLog: GoalEvent[];
  noticeText: string | null;
  setPiece: SetPieceState | null;
  penalty: PenaltyState | null;
  winner: Side | 'DRAW' | null;
  goalFlash: number;
  shake: number;
  events: NetEvent[];
}

export type ClientToServerMsg =
  | { type: 'create_room'; name: string; teamId: string; settings?: Partial<RoomSettings> }
  | { type: 'join_room'; roomCode: string; name: string; teamId: string }
  | { type: 'quick_match'; name: string; teamId: string }
  | { type: 'cancel_quick_match' }
  | { type: 'leave_room' }
  | { type: 'update_team'; teamId: string }
  | { type: 'update_settings'; settings: Partial<RoomSettings> }
  | { type: 'set_ready'; ready: boolean }
  | { type: 'start_match' }
  | { type: 'start_second_half' }
  | { type: 'request_rematch' }
  | { type: 'skip_set_piece' }
  | { type: 'input'; input: InputState }
  | { type: 'ping'; ts: number };

export type ServerToClientMsg =
  | { type: 'room_state'; room: RoomStatePayload }
  | { type: 'room_error'; message: string }
  | { type: 'queue_status'; waiting: boolean; count: number }
  | { type: 'match_snapshot'; snap: MatchSnapshotPayload }
  | { type: 'opponent_left'; message: string }
  | { type: 'pong'; ts: number };
