export type GamePhase =
  | 'TITLE'
  | 'KICKOFF'
  | 'PLAYING'
  | 'GOAL'
  | 'SET_PIECE'
  | 'HALFTIME'
  | 'PENALTIES'
  | 'PAUSED'
  | 'GAME_OVER';

export type GameMode = '1P' | '2P';
export type Difficulty = 'ROOKIE' | 'SEMI_PRO' | 'WORLD_CLASS' | 'LEGEND';
export type FormationId = '2-3-1' | '3-2-1' | '2-2-2';
export type StadiumTime = 'NIGHT' | 'DAY';
export type ControlPreset = 'FIFA' | 'WASD';
export type Side = 'home' | 'away';
export type Role = 'GK' | 'DF' | 'MF' | 'ST';
export type KitPattern = 'solid' | 'stripes' | 'sash' | 'half';
export type SetPieceKind = 'THROW_IN' | 'CORNER' | 'GOAL_KICK';

export interface PlayerSpec {
  name: string;
  number: number;
  role: Role;
  pace: number;    // 60-99
  shoot: number;   // 60-99
  pass: number;    // 60-99
  defend: number;  // 60-99
  skin: string;
  hair: string;
}

export interface TeamDef {
  id: string;
  name: string;
  shortName: string;
  city: string;
  primary: string;
  secondary: string;
  shorts: string;
  socks: string;
  accent: string;
  gkColor: string;
  gkShorts: string;
  pattern: KitPattern;
  ovr: number;
  attack: number;
  midfield: number;
  defense: number;
  players: PlayerSpec[];
}

export interface MatchConfig {
  mode: GameMode;
  homeTeamId: string;
  awayTeamId: string;
  difficulty: Difficulty;
  durationSeconds: number; // real seconds for full match (e.g., 120, 180, 300)
  formation: FormationId;
  stadiumTime: StadiumTime;
  controlPreset: ControlPreset;
}

export interface Player {
  id: string;
  side: Side;
  index: number; // 0 = GK, 1..6 = outfield
  spec: PlayerSpec;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  stamina: number; // 0..100
  isSprinting: boolean;
  stridePhase: number;
  homeX: number;
  homeY: number;
  // Action states
  kickCooldown: number;
  tackleTimer: number;       // > 0 when actively tackling
  tackleCooldown: number;
  tackleType: 'NONE' | 'STAND' | 'SLIDE';
  tackleDirX: number;
  tackleDirY: number;
  stunTimer: number;         // knocked back / slide recovery
  feintTimer: number;        // skill move burst
  feintCooldown: number;
  diveTimer: number;         // GK dive animation
  diveDirY: number;
  jumpTimer?: number;        // Aerial header jump animation
  hasBall: boolean;
  flashTimer: number;
  // Automatic attacking penetration run
  isMakingRun?: boolean;
  runTimer?: number;
  runCooldown?: number;
  runTargetX?: number;
  runTargetY?: number;
}

export interface Ball {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spin: number;     // lateral Magnus spin (rad/s visual + curve force)
  rollAngle: number;
  ownerId: string | null;
  lastTouchSide: Side;
  lastTouchPlayerId: string | null;
  shotActive: boolean;
  isFinesseShot?: boolean;
  shotAge?: number;
  passTargetId: string | null;
  trail: Array<{ x: number; y: number; z: number; alpha: number; color?: string }>;
}

export interface Shockwave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  color: string;
  lineWidth: number;
}

export interface TurfMark {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  alpha: number;
  width: number;
}

export interface NetNode {
  ox: number; // offset from rest
  oy: number;
  vx: number;
  vy: number;
}

export interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  gravity: number;
  kind: 'TURF' | 'DUST' | 'CONFETTI' | 'SPARK';
  rot: number;
  vrot: number;
}

export interface TeamMatchStats {
  goals: number;
  shots: number;
  shotsOnTarget: number;
  passesAttempted: number;
  passesCompleted: number;
  tackles: number;
  corners: number;
  saves: number;
  possessionTime: number;
}

export interface GoalEvent {
  side: Side;
  scorerName: string;
  scorerNumber: number;
  minute: number;
  homeScore: number;
  awayScore: number;
  isOwnGoal?: boolean;
}

export interface ChargeState {
  active: boolean;
  kind: 'NONE' | 'PASS' | 'THROUGH' | 'SHOT' | 'LOFT' | 'FINESSE';
  amount: number; // 0..1
  playerId: string | null;
}

export interface PenaltyState {
  turnSide: Side;          // whose kick this round
  kickerSide: Side;
  round: number;           // 1..5+
  homeResults: Array<'GOAL' | 'MISS'>;
  awayResults: Array<'GOAL' | 'MISS'>;
  subPhase: 'AIM' | 'RUNUP' | 'FLIGHT' | 'RESULT';
  timer: number;
  aimX: number;            // -1..1 across goal mouth
  aimPower: number;        // 0..1
  aimDir: number;          // indicator sweep
  lastResult: 'GOAL' | 'SAVE' | 'POST' | null;
  keeperChoiceX: number;   // -1..1
  playerKicksFirst: boolean;
  awaitingInput: boolean;
}

export interface SetPieceState {
  kind: SetPieceKind;
  side: Side;
  x: number;
  y: number;
  timer: number;
  takerId: string | null;
  aimAngle: number;
  power: number;
}

export interface InputState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  sprint: boolean;
  pass: boolean;      // short pass / switch
  shoot: boolean;     // shoot / stand tackle
  loft: boolean;      // loft pass / cross / slide tackle
  through: boolean;   // through ball
  skill: boolean;     // finesse modifier / skill move / 2nd press
}

export interface HudSnapshot {
  phase: GamePhase;
  mode: GameMode;
  homeTeam: TeamDef;
  awayTeam: TeamDef;
  homeScore: number;
  awayScore: number;
  matchMinute: number;
  addedMinutes: number;
  half: 1 | 2;
  setPieceLabel: string | null;
  activeHomePlayer: { name: string; number: number; role: Role; stamina: number } | null;
  activeAwayPlayer: { name: string; number: number; role: Role; stamina: number } | null;
  goalBanner: GoalEvent | null;
  noticeText: string | null;
  stats: { home: TeamMatchStats; away: TeamMatchStats };
  penalty: PenaltyState | null;
  winner: Side | 'DRAW' | null;
  muted: boolean;
  stadiumTime: StadiumTime;
  difficulty: Difficulty;
  controlPreset: ControlPreset;
  isTouchCharging: ChargeState;
  goalLog: GoalEvent[];
  canSkipSetPiece: boolean;
}

export interface MatchRecord {
  id: string;
  date: string;
  homeTeamId: string;
  awayTeamId: string;
  homeScore: number;
  awayScore: number;
  pkHome?: number;
  pkAway?: number;
  mode: GameMode;
  difficulty: Difficulty;
  result: 'WIN' | 'DRAW' | 'LOSS';
}

export interface SavedPreferences {
  homeTeamId: string;
  awayTeamId: string;
  difficulty: Difficulty;
  durationSeconds: number;
  formation: FormationId;
  stadiumTime: StadiumTime;
  controlPreset: ControlPreset;
  muted: boolean;
}
