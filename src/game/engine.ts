import { soccerAudio } from './audio';
import {
  BALL_AIR_DRAG,
  BALL_BOUNCE_RESTITUTION,
  BALL_GROUND_FRICTION,
  BALL_RADIUS,
  CENTER_CIRCLE_R,
  DIFFICULTY_TUNING,
  DRIBBLE_OFFSET,
  FORMATIONS,
  GK_RADIUS,
  GOAL_BOTTOM,
  GOAL_DEPTH,
  GOAL_HEIGHT_Z,
  GOAL_TOP,
  GOAL_WIDTH,
  GRAVITY,
  PENALTY_BOX_H,
  PENALTY_BOX_W,
  PENALTY_SPOT_DIST,
  PITCH_BOTTOM,
  PITCH_CENTER_X,
  PITCH_CENTER_Y,
  PITCH_HEIGHT,
  PITCH_LEFT,
  PITCH_RIGHT,
  PITCH_TOP,
  PITCH_WIDTH,
  PLAYER_RADIUS,
  POST_RADIUS,
  SPRINT_DRIBBLE_OFFSET,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './constants';
import { getTeamById } from './teams';
import type {
  Ball,
  ChargeState,
  GamePhase,
  GoalEvent,
  HudSnapshot,
  InputState,
  MatchConfig,
  NetNode,
  Particle,
  PenaltyState,
  Player,
  SetPieceState,
  Shockwave,
  Side,
  TeamDef,
  TeamMatchStats,
  TurfMark,
} from './types';
import type { MatchSnapshotPayload, NetEvent } from './netTypes';

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function dist(x1: number, y1: number, x2: number, y2: number): number {
  return Math.hypot(x2 - x1, y2 - y1);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function angleDiff(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function createEmptyStats(): TeamMatchStats {
  return {
    goals: 0,
    shots: 0,
    shotsOnTarget: 0,
    passesAttempted: 0,
    passesCompleted: 0,
    tackles: 0,
    corners: 0,
    saves: 0,
    possessionTime: 0,
  };
}

function createEmptyInput(): InputState {
  return {
    up: false,
    down: false,
    left: false,
    right: false,
    sprint: false,
    pass: false,
    shoot: false,
    loft: false,
    through: false,
    skill: false,
  };
}

function createNetMesh(rows = 7, cols = 4): NetNode[] {
  const nodes: NetNode[] = [];
  for (let i = 0; i < rows * cols; i++) {
    nodes.push({ ox: 0, oy: 0, vx: 0, vy: 0 });
  }
  return nodes;
}

export class SoccerEngine {
  public config: MatchConfig;
  public homeTeam: TeamDef;
  public awayTeam: TeamDef;
  public phase: GamePhase = 'TITLE';
  public previousPhase: GamePhase = 'PLAYING';

  public players: Player[] = [];
  public ball: Ball;
  public particles: Particle[] = [];
  public shockwaves: Shockwave[] = [];
  public turfMarks: TurfMark[] = [];
  public cameraFlashes: Array<{ x: number; y: number; life: number; maxLife: number }> = [];

  // Dynamic net displacement meshes (left and right goals)
  public leftNet: NetNode[] = createNetMesh(7, 4);
  public rightNet: NetNode[] = createNetMesh(7, 4);

  // Active controlled player IDs
  public homeControlId = '';
  public awayControlId = '';
  public passTargetId: string | null = null;
  public secondPressId: string | null = null;
  private lastPresserId: Record<Side, string | null> = { home: null, away: null };

  // Input states
  public input1: InputState = createEmptyInput();
  public input2: InputState = createEmptyInput();
  private prevInput1: InputState = createEmptyInput();
  private prevInput2: InputState = createEmptyInput();

  // Action charging for human players
  public charge1: ChargeState = { active: false, kind: 'NONE', amount: 0, playerId: null };
  public charge2: ChargeState = { active: false, kind: 'NONE', amount: 0, playerId: null };

  // Camera state
  public camX = PITCH_CENTER_X;
  public camY = PITCH_CENTER_Y;
  public camZoom = 1;
  public shakeAmount = 0;
  public timeScale = 1;
  public goalFlash = 0;

  // Match clock & scoring
  public elapsedSeconds = 0; // real seconds played
  public half: 1 | 2 = 1;
  public addedMinutes = 0;
  public homeScore = 0;
  public awayScore = 0;
  public kickoffSide: Side = 'home';
  public stats: { home: TeamMatchStats; away: TeamMatchStats } = {
    home: createEmptyStats(),
    away: createEmptyStats(),
  };
  public goalLog: GoalEvent[] = [];
  public goalBanner: GoalEvent | null = null;
  public noticeText: string | null = null;
  public noticeTimer = 0;
  public phaseTimer = 0;
  public winner: Side | 'DRAW' | null = null;

  // Set piece & Penalty state
  public setPiece: SetPieceState | null = null;
  public penalty: PenaltyState | null = null;

  // Animation clock
  public time = 0;

  // AI cooldowns
  private aiThinkTimer = 0;
  private pkQuickMode = false;

  // Online multiplayer sync
  public recordNetEvents = false;
  public pendingNetEvents: NetEvent[] = [];
  public remoteMode = false;
  public localSide: Side = 'home';
  private remoteTargets: Map<string, { x: number; y: number; vx: number; vy: number; a: number }> = new Map();
  private remoteBallTarget: { x: number; y: number; z: number; vx: number; vy: number; vz: number; roll: number } | null = null;
  private remoteSnapAge = 0;

  // Callbacks
  private onMatchEnd?: (result: {
    homeScore: number;
    awayScore: number;
    pkHome?: number;
    pkAway?: number;
    winner: Side | 'DRAW';
  }) => void;

  constructor(
    config: MatchConfig,
    onMatchEnd?: (result: {
      homeScore: number;
      awayScore: number;
      pkHome?: number;
      pkAway?: number;
      winner: Side | 'DRAW';
    }) => void
  ) {
    this.config = { ...config };
    this.homeTeam = getTeamById(config.homeTeamId);
    this.awayTeam = getTeamById(config.awayTeamId);
    this.onMatchEnd = onMatchEnd;
    this.ball = this.createFreshBall();
    this.setupPlayers(true);
    // Start attract mode match on title screen
    this.phase = 'TITLE';
    this.ball.x = PITCH_CENTER_X;
    this.ball.y = PITCH_CENTER_Y;
    this.ball.vx = 180;
    this.ball.vy = -65;
  }

  private createFreshBall(): Ball {
    return {
      x: PITCH_CENTER_X,
      y: PITCH_CENTER_Y,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      spin: 0,
      rollAngle: 0,
      ownerId: null,
      lastTouchSide: 'home',
      lastTouchPlayerId: null,
      shotActive: false,
      isFinesseShot: false,
      shotAge: 0,
      passTargetId: null,
      trail: [],
    };
  }

  public updateConfig(config: MatchConfig): void {
    const teamsChanged =
      config.homeTeamId !== this.config.homeTeamId ||
      config.awayTeamId !== this.config.awayTeamId ||
      config.formation !== this.config.formation;
    this.config = { ...config };
    this.homeTeam = getTeamById(config.homeTeamId);
    this.awayTeam = getTeamById(config.awayTeamId);
    if (teamsChanged && this.phase === 'TITLE') {
      this.setupPlayers(true);
      this.ball = this.createFreshBall();
      this.ball.vx = 150;
      this.ball.vy = -50;
    }
  }

  public getAttackDir(side: Side): 1 | -1 {
    // Half 1: home attacks RIGHT (+1), away attacks LEFT (-1)
    // Half 2: switch ends!
    if (this.half === 1) return side === 'home' ? 1 : -1;
    return side === 'home' ? -1 : 1;
  }

  public getOpponentGoalX(side: Side): number {
    return this.getAttackDir(side) === 1 ? PITCH_RIGHT : PITCH_LEFT;
  }

  public getOwnGoalX(side: Side): number {
    return this.getAttackDir(side) === 1 ? PITCH_LEFT : PITCH_RIGHT;
  }

  private getFormationAnchor(side: Side, index: number): { x: number; y: number } {
    const f = FORMATIONS[this.config.formation] ?? FORMATIONS['2-3-1'];
    const raw = f[index] ?? f[1];
    const dir = this.getAttackDir(side);
    const nx = dir === 1 ? raw.x : 1 - raw.x;
    const ny = dir === 1 ? raw.y : 1 - raw.y;
    return {
      x: PITCH_LEFT + nx * PITCH_WIDTH,
      y: PITCH_TOP + ny * PITCH_HEIGHT,
    };
  }

  private setupPlayers(forKickoff = false): void {
    const list: Player[] = [];
    const sides: Side[] = ['home', 'away'];
    for (const side of sides) {
      const team = side === 'home' ? this.homeTeam : this.awayTeam;
      const dir = this.getAttackDir(side);
      team.players.forEach((spec, idx) => {
        const anchor = this.getFormationAnchor(side, idx);
        let x = anchor.x;
        let y = anchor.y;
        if (forKickoff && idx === 6) {
          // Striker near center spot
          if (side === this.kickoffSide) {
            x = PITCH_CENTER_X - dir * 18;
            y = PITCH_CENTER_Y;
          } else {
            x = PITCH_CENTER_X - dir * (CENTER_CIRCLE_R + 28);
            y = PITCH_CENTER_Y;
          }
        }
        list.push({
          id: `${side}_${idx}`,
          side,
          index: idx,
          spec,
          x,
          y,
          vx: 0,
          vy: 0,
          angle: dir === 1 ? 0 : Math.PI,
          stamina: 100,
          isSprinting: false,
          stridePhase: Math.random() * Math.PI * 2,
          homeX: anchor.x,
          homeY: anchor.y,
          kickCooldown: 0,
          tackleTimer: 0,
          tackleCooldown: 0,
          tackleType: 'NONE',
          tackleDirX: dir,
          tackleDirY: 0,
          stunTimer: 0,
          feintTimer: 0,
          feintCooldown: 0,
          diveTimer: 0,
          diveDirY: 0,
          hasBall: false,
          flashTimer: 0,
        });
      });
    }
    this.players = list;
    this.homeControlId = 'home_6';
    this.awayControlId = 'away_6';
  }

  public startNewMatch(config: MatchConfig): void {
    this.config = { ...config };
    this.homeTeam = getTeamById(config.homeTeamId);
    this.awayTeam = getTeamById(config.awayTeamId);
    this.pkQuickMode = false;
    this.homeScore = 0;
    this.awayScore = 0;
    this.elapsedSeconds = 0;
    this.half = 1;
    this.addedMinutes = 1 + Math.floor(Math.random() * 2);
    this.kickoffSide = 'home';
    this.stats = { home: createEmptyStats(), away: createEmptyStats() };
    this.goalLog = [];
    this.goalBanner = null;
    this.winner = null;
    this.setPiece = null;
    this.penalty = null;
    this.particles = [];
    this.shockwaves = [];
    this.turfMarks = [];
    this.cameraFlashes = [];
    this.timeScale = 1;
    this.goalFlash = 0;
    this.resetCharge(this.charge1);
    this.resetCharge(this.charge2);

    this.setupKickoff('home');
    this.showNotice('전반전 킥오프', 1.5);
    soccerAudio.unlock();
    soccerAudio.playWhistle('SHORT');
    this.emitNetEvent({ kind: 'WHISTLE', whistle: 'SHORT' });
  }

  public startQuickPenalties(config: MatchConfig): void {
    this.config = { ...config };
    this.homeTeam = getTeamById(config.homeTeamId);
    this.awayTeam = getTeamById(config.awayTeamId);
    this.pkQuickMode = true;
    this.homeScore = 0;
    this.awayScore = 0;
    this.elapsedSeconds = 0;
    this.half = 1;
    this.goalLog = [];
    this.goalBanner = null;
    this.winner = null;
    this.setPiece = null;
    this.particles = [];
    this.shockwaves = [];
    this.turfMarks = [];
    this.cameraFlashes = [];
    this.timeScale = 1;
    this.startPenaltyShootout();
    soccerAudio.unlock();
  }

  public returnToTitle(): void {
    this.phase = 'TITLE';
    this.goalBanner = null;
    this.setPiece = null;
    this.penalty = null;
    this.shockwaves = [];
    this.turfMarks = [];
    this.cameraFlashes = [];
    this.half = 1;
    this.timeScale = 1;
    this.setupPlayers(true);
    this.ball = this.createFreshBall();
    this.ball.vx = 175;
    this.ball.vy = -55;
    soccerAudio.setCrowdExcitement(0.15);
  }

  public togglePause(): void {
    if (this.phase === 'PAUSED') {
      this.phase = this.previousPhase;
    } else if (
      this.phase === 'PLAYING' ||
      this.phase === 'KICKOFF' ||
      this.phase === 'SET_PIECE' ||
      this.phase === 'PENALTIES'
    ) {
      this.previousPhase = this.phase;
      this.phase = 'PAUSED';
    }
  }

  public startSecondHalf(): void {
    if (this.phase !== 'HALFTIME') return;
    this.half = 2;
    this.addedMinutes = 1 + Math.floor(Math.random() * 2);
    this.setupKickoff('away');
    this.showNotice('후반전 시작', 1.6);
    soccerAudio.playWhistle('SHORT');
    this.emitNetEvent({ kind: 'WHISTLE', whistle: 'SHORT' });
  }

  public startPenaltyShootout(): void {
    this.half = 1; // home shoots right in PK shootout for intuitive camera!
    this.phase = 'PENALTIES';
    this.setPiece = null;
    this.setupPlayers(false);
    this.penalty = {
      turnSide: 'home',
      kickerSide: 'home',
      round: 1,
      homeResults: [],
      awayResults: [],
      subPhase: 'AIM',
      timer: 0,
      aimX: 0,
      aimPower: 0.65,
      aimDir: 1,
      lastResult: null,
      keeperChoiceX: 0,
      playerKicksFirst: true,
      awaitingInput: true,
    };
    this.setupPenaltyPositions('home');
    this.showNotice('승부차기', 1.8);
    soccerAudio.playWhistle('SHORT');
    this.emitNetEvent({ kind: 'WHISTLE', whistle: 'SHORT' });
  }

  private setupPenaltyPositions(kickerSide: Side): void {
    const goalX = PITCH_RIGHT;
    const spotX = goalX - PENALTY_SPOT_DIST;
    const spotY = PITCH_CENTER_Y;
    const keeperSide: Side = kickerSide === 'home' ? 'away' : 'home';

    for (const p of this.players) {
      p.vx = 0;
      p.vy = 0;
      p.tackleTimer = 0;
      p.diveTimer = 0;
      p.hasBall = false;
      p.kickCooldown = 0;
      if (p.side === keeperSide && p.index === 0) {
        p.x = goalX - 18;
        p.y = spotY;
        p.angle = Math.PI;
      } else if (p.side === kickerSide && p.index === 6) {
        p.x = spotX - 42;
        p.y = spotY;
        p.angle = 0;
      } else {
        // Crowd teammates near center circle watching
        const offset = (p.side === 'home' ? -1 : 1) * (28 + p.index * 4);
        p.x = PITCH_CENTER_X + 180 + offset;
        p.y = PITCH_CENTER_Y + (p.index - 3) * 38;
        p.angle = 0;
      }
    }

    this.ball = this.createFreshBall();
    this.ball.x = spotX;
    this.ball.y = spotY;
    this.camX = goalX - 180;
    this.camY = PITCH_CENTER_Y;
    this.camZoom = 1.24;
  }

  private setupKickoff(side: Side): void {
    this.kickoffSide = side;
    this.phase = 'KICKOFF';
    this.phaseTimer = 0.75;
    this.setPiece = null;
    this.resetCharge(this.charge1);
    this.resetCharge(this.charge2);
    this.ball = this.createFreshBall();
    this.setupPlayers(true);
    this.homeControlId = 'home_6';
    this.awayControlId = 'away_6';
    this.camX = PITCH_CENTER_X;
    this.camY = PITCH_CENTER_Y;
  }

  private resetCharge(c: ChargeState): void {
    c.active = false;
    c.kind = 'NONE';
    c.amount = 0;
    c.playerId = null;
  }

  public showNotice(text: string, duration = 1.4): void {
    this.noticeText = text;
    this.noticeTimer = duration;
  }

  public getMatchMinute(): number {
    const halfDuration = this.config.durationSeconds / 2;
    if (this.half === 1) {
      const m = (this.elapsedSeconds / halfDuration) * 45;
      return Math.min(45 + this.addedMinutes, Math.floor(m));
    }
    const secondElapsed = Math.max(0, this.elapsedSeconds - halfDuration);
    const m = 45 + (secondElapsed / halfDuration) * 45;
    return Math.min(90 + this.addedMinutes, Math.floor(m));
  }

  public getPlayer(id: string | null): Player | undefined {
    if (!id) return undefined;
    return this.players.find((p) => p.id === id);
  }

  public getControlledPlayer(side: Side): Player | undefined {
    const id = side === 'home' ? this.homeControlId : this.awayControlId;
    return this.getPlayer(id);
  }

  private getOwner(): Player | undefined {
    return this.getPlayer(this.ball.ownerId);
  }

  private setBallOwner(p: Player | null): void {
    const prev = this.getOwner();
    if (prev) prev.hasBall = false;
    if (p) {
      this.ball.ownerId = p.id;
      this.ball.passTargetId = null;
      this.ball.shotActive = false;
      this.ball.spin *= 0.25;
      if (this.ball.lastTouchSide === p.side && this.ball.lastTouchPlayerId !== p.id) {
        this.stats[p.side].passesCompleted += 1;
      }
      this.ball.lastTouchSide = p.side;
      this.ball.lastTouchPlayerId = p.id;
      p.hasBall = true;
      // Auto switch human control to receiving player!
      if (p.side === 'home' && p.index !== 0) {
        this.homeControlId = p.id;
      } else if (p.side === 'away' && this.config.mode === '2P' && p.index !== 0) {
        this.awayControlId = p.id;
      }
    } else {
      this.ball.ownerId = null;
    }
  }

  public step(rawDt: number): void {
    const realDt = Math.min(0.04, Math.max(0.001, rawDt));
    this.time += realDt;

    if (this.phase === 'PAUSED' || this.phase === 'HALFTIME' || this.phase === 'GAME_OVER') {
      this.updateParticles(realDt * 0.4);
      this.prevInput1 = { ...this.input1 };
      this.prevInput2 = { ...this.input2 };
      return;
    }

    // Smooth slow-mo recovery (for goals & crossbar)
    this.timeScale = lerp(this.timeScale, 1, realDt * 3.5);
    const dt = realDt * this.timeScale;

    if (this.noticeTimer > 0) {
      this.noticeTimer -= realDt;
      if (this.noticeTimer <= 0) this.noticeText = null;
    }
    if (this.goalFlash > 0) this.goalFlash = Math.max(0, this.goalFlash - realDt * 2.2);
    if (this.shakeAmount > 0) this.shakeAmount = Math.max(0, this.shakeAmount - realDt * 28);

    this.updateNets(dt);
    this.updateParticles(dt);
    this.updateFX(realDt);

    if (this.phase === 'PENALTIES') {
      this.updatePenalties(realDt);
      this.updateCamera(realDt);
      this.prevInput1 = { ...this.input1 };
      this.prevInput2 = { ...this.input2 };
      return;
    }

    if (this.phase === 'GOAL') {
      this.phaseTimer -= realDt;
      this.updateBallPhysics(dt, true);
      this.updatePlayersDuringGoal(dt);
      this.updateCamera(realDt);
      if (this.phaseTimer <= 0) {
        this.goalBanner = null;
        this.setupKickoff(this.kickoffSide);
        soccerAudio.playWhistle('SHORT');
        this.emitNetEvent({ kind: 'WHISTLE', whistle: 'SHORT' });
      }
      this.prevInput1 = { ...this.input1 };
      this.prevInput2 = { ...this.input2 };
      return;
    }

    if (this.phase === 'SET_PIECE') {
      this.updateSetPiece(dt);
      this.updateCamera(realDt);
      this.prevInput1 = { ...this.input1 };
      this.prevInput2 = { ...this.input2 };
      return;
    }

    if (this.phase === 'KICKOFF') {
      this.phaseTimer -= realDt;
      if (this.phaseTimer <= 0) {
        this.phase = 'PLAYING';
      }
      this.updatePlayersMovement(dt, false);
      this.updateBallPhysics(dt, false);
      this.updateCamera(realDt);
      this.prevInput1 = { ...this.input1 };
      this.prevInput2 = { ...this.input2 };
      return;
    }

    // Active play or Title attract mode
    const isAttract = this.phase === 'TITLE';

    if (!isAttract) {
      this.elapsedSeconds += realDt;
      const halfDur = this.config.durationSeconds / 2;
      // Check halftime / fulltime
      if (this.half === 1 && this.elapsedSeconds >= halfDur + 1.8) {
        // Blow whistle when ball isn't screaming toward goal
        const nearGoal =
          Math.abs(this.ball.x - PITCH_LEFT) < 160 || Math.abs(this.ball.x - PITCH_RIGHT) < 160;
        if (!nearGoal || this.elapsedSeconds >= halfDur + 6) {
          this.phase = 'HALFTIME';
          this.resetCharge(this.charge1);
          this.resetCharge(this.charge2);
          soccerAudio.playWhistle('DOUBLE');
          this.emitNetEvent({ kind: 'WHISTLE', whistle: 'DOUBLE' });
          return;
        }
      } else if (this.half === 2 && this.elapsedSeconds >= this.config.durationSeconds + 2.2) {
        const nearGoal =
          Math.abs(this.ball.x - PITCH_LEFT) < 160 || Math.abs(this.ball.x - PITCH_RIGHT) < 160;
        if (!nearGoal || this.elapsedSeconds >= this.config.durationSeconds + 7) {
          this.finishFullTime();
          return;
        }
      }
    }

    // Track possession stats
    if (!isAttract) {
      const owner = this.getOwner();
      const possSide = owner ? owner.side : this.ball.lastTouchSide;
      this.stats[possSide].possessionTime += realDt;
    }

    // Dynamic crowd excitement based on ball proximity to either goal
    const goalDist = Math.min(
      Math.abs(this.ball.x - PITCH_LEFT),
      Math.abs(this.ball.x - PITCH_RIGHT)
    );
    const excitement = clamp(1 - goalDist / 520, 0.08, 0.92);
    soccerAudio.setCrowdExcitement(isAttract ? 0.08 : excitement);

    // Handle player controls & AI
    this.aiThinkTimer -= dt;
    this.secondPressId = null;

    if (!isAttract) {
      this.handleHumanInput('home', this.input1, this.prevInput1, this.charge1, dt);
      if (this.config.mode === '2P') {
        this.handleHumanInput('away', this.input2, this.prevInput2, this.charge2, dt);
      }
    }

    this.updatePassTargetIndicator();
    this.updatePlayersMovement(dt, isAttract);
    this.resolvePlayerCollisions();
    this.updateBallPhysics(dt, false);
    this.checkBallPickupsAndTackles();
    this.updateCamera(realDt);

    this.prevInput1 = { ...this.input1 };
    this.prevInput2 = { ...this.input2 };
  }

  private finishFullTime(): void {
    this.resetCharge(this.charge1);
    this.resetCharge(this.charge2);
    soccerAudio.playWhistle('LONG');
    this.emitNetEvent({ kind: 'WHISTLE', whistle: 'LONG' });

    if (this.homeScore === this.awayScore) {
      // Draw -> Penalty Shootout!
      this.startPenaltyShootout();
      return;
    }

    this.winner = this.homeScore > this.awayScore ? 'home' : 'away';
    this.phase = 'GAME_OVER';
    if (this.onMatchEnd) {
      this.onMatchEnd({
        homeScore: this.homeScore,
        awayScore: this.awayScore,
        winner: this.winner,
      });
    }
  }

  private handleHumanInput(
    side: Side,
    inp: InputState,
    prev: InputState,
    charge: ChargeState,
    dt: number
  ): void {
    let p = this.getControlledPlayer(side);
    if (!p) return;

    const owner = this.getOwner();
    const teamHasBall = owner?.side === side;
    const isPlayerOnBall = owner?.id === p.id;
    const nearLooseBall = !owner && dist(p.x, p.y, this.ball.x, this.ball.y) < 55;

    // Auto-switch off-ball if ball is loose and another outfielder is WAY closer
    if (!teamHasBall && !charge.active && !p.hasBall) {
      const closest = this.findClosestOutfield(side, this.ball.x, this.ball.y);
      if (
        closest &&
        closest.id !== p.id &&
        dist(closest.x, closest.y, this.ball.x, this.ball.y) + 95 <
          dist(p.x, p.y, this.ball.x, this.ball.y)
      ) {
        if (side === 'home') this.homeControlId = closest.id;
        else this.awayControlId = closest.id;
        p = closest;
      }
    }

    // Just-pressed edges
    const passJust = inp.pass && !prev.pass;
    const passReleased = !inp.pass && prev.pass;
    const shootJust = inp.shoot && !prev.shoot;
    const shootReleased = !inp.shoot && prev.shoot;
    const loftJust = inp.loft && !prev.loft;
    const loftReleased = !inp.loft && prev.loft;
    const throughJust = inp.through && !prev.through;
    const throughReleased = !inp.through && prev.through;
    const skillJust = inp.skill && !prev.skill;

    // Switch player when defending (S)
    if (passJust && !isPlayerOnBall && !nearLooseBall && !teamHasBall) {
      const next = this.findSwitchCandidate(side, p.id);
      if (next) {
        if (side === 'home') this.homeControlId = next.id;
        else this.awayControlId = next.id;
      }
      return;
    }

    // Skill move / body feint (Q tap on ball) OR Second-man press (Q hold off ball)
    if (skillJust && isPlayerOnBall && p.feintCooldown <= 0 && p.stunTimer <= 0) {
      p.feintTimer = 0.24;
      p.feintCooldown = 1.1;
      const moveX = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
      const moveY = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
      if (moveX !== 0 || moveY !== 0) {
        p.angle = Math.atan2(moveY, moveX);
      }
      p.vx = Math.cos(p.angle) * 435;
      p.vy = Math.sin(p.angle) * 435;
      this.spawnTurfBurst(p.x, p.y, 9, '#f1f5f9');
      this.spawnShockwave(p.x, p.y, 38, 'rgba(255,255,255,0.5)', 2);
    }
    if (inp.skill && !teamHasBall) {
      const pressMate = this.findClosestOutfield(side, this.ball.x, this.ball.y, p.id);
      if (pressMate) this.secondPressId = pressMate.id;
    }

    // Instant responsive aerial header when the ball is in the air! (Must run BEFORE tackle check when !owner!)
    if (!isPlayerOnBall && p.kickCooldown <= 0 && p.stunTimer <= 0 && p.index !== 0) {
      const ballAir = !owner && this.ball.z >= 14 && this.ball.z <= 88;
      const headReach = p.id === this.ball.passTargetId ? 76 : 58;
      if (ballAir && dist(p.x, p.y, this.ball.x, this.ball.y) < headReach) {
        if (shootJust) {
          this.tryHeader(p, 'SHOT', inp, 0.78);
          return;
        }
        if (passJust) {
          this.tryHeader(p, 'PASS', inp, 0.45);
          return;
        }
        if (throughJust) {
          this.tryHeader(p, 'PASS', inp, 0.7);
          return;
        }
        if (loftJust) {
          this.tryHeader(p, 'CLEAR', inp, 0.75);
          return;
        }
      }
    }

    // Defending tackles when off ball
    if (!isPlayerOnBall && !teamHasBall && p.stunTimer <= 0 && p.tackleCooldown <= 0) {
      if (shootJust) {
        this.performTackle(p, 'STAND');
        return;
      }
      if (loftJust) {
        this.performTackle(p, 'SLIDE');
        return;
      }
    }

    // Can initiate action charge if on ball OR very close to receiving/loose ball
    const canKick = isPlayerOnBall || nearLooseBall;

    if (canKick && p.kickCooldown <= 0 && p.stunTimer <= 0) {
      if (shootJust) {
        charge.active = true;
        charge.kind = inp.skill ? 'FINESSE' : 'SHOT';
        charge.amount = 0.16;
        charge.playerId = p.id;
      } else if (passJust) {
        charge.active = true;
        charge.kind = 'PASS';
        charge.amount = 0.18;
        charge.playerId = p.id;
      } else if (throughJust) {
        charge.active = true;
        charge.kind = 'THROUGH';
        charge.amount = 0.2;
        charge.playerId = p.id;
      } else if (loftJust) {
        charge.active = true;
        charge.kind = 'LOFT';
        charge.amount = 0.18;
        charge.playerId = p.id;
      }
    }

    if (charge.active) {
      if (charge.kind === 'SHOT' || charge.kind === 'FINESSE') {
        charge.amount = Math.min(1, charge.amount + dt * 1.48);
        if (shootReleased || charge.amount >= 1) {
          const isFinesse = charge.kind === 'FINESSE' || inp.skill;
          this.executeShot(p, charge.amount, inp, isFinesse);
          this.resetCharge(charge);
        }
      } else if (charge.kind === 'PASS') {
        charge.amount = Math.min(1, charge.amount + dt * 1.55);
        if (passReleased || charge.amount >= 1) {
          this.executePass(p, charge.amount, inp, 'SHORT');
          this.resetCharge(charge);
        }
      } else if (charge.kind === 'THROUGH') {
        charge.amount = Math.min(1, charge.amount + dt * 1.55);
        if (throughReleased || charge.amount >= 1) {
          this.executePass(p, charge.amount, inp, 'THROUGH');
          this.resetCharge(charge);
        }
      } else if (charge.kind === 'LOFT') {
        charge.amount = Math.min(1, charge.amount + dt * 1.42);
        if (loftReleased || charge.amount >= 1) {
          this.executePass(p, charge.amount, inp, 'LOFT');
          this.resetCharge(charge);
        }
      }
      // Buffered header fire if user started holding shot just before cross arrived!
      if (
        (charge.kind === 'SHOT' || charge.kind === 'FINESSE') &&
        !isPlayerOnBall &&
        !owner &&
        this.ball.z >= 14 &&
        this.ball.z <= 88 &&
        dist(p.x, p.y, this.ball.x, this.ball.y) < (p.id === this.ball.passTargetId ? 66 : 52) &&
        p.kickCooldown <= 0 &&
        p.index !== 0
      ) {
        this.tryHeader(p, 'SHOT', inp, Math.max(0.58, charge.amount));
        this.resetCharge(charge);
        return;
      }
      // Cancel charge if lost ball
      if (!isPlayerOnBall && dist(p.x, p.y, this.ball.x, this.ball.y) > 78) {
        this.resetCharge(charge);
      }
    }
  }

  private performTackle(p: Player, type: 'STAND' | 'SLIDE'): void {
    p.tackleType = type;
    p.tackleTimer = type === 'SLIDE' ? 0.36 : 0.21;
    p.tackleCooldown = type === 'SLIDE' ? 1.0 : 0.48;

    // Predict moving ball position for razor-sharp FIFA-style tackle interception!
    const predLead = type === 'SLIDE' ? 0.16 : 0.11;
    const predX = this.ball.x + this.ball.vx * predLead;
    const predY = this.ball.y + this.ball.vy * predLead;
    const dBall = dist(p.x, p.y, predX, predY);
    const useAngle =
      dBall < 195
        ? Math.atan2(predY - p.y, predX - p.x)
        : p.angle;
    p.tackleDirX = Math.cos(useAngle);
    p.tackleDirY = Math.sin(useAngle);
    p.angle = useAngle;

    const lungeSpeed = type === 'SLIDE' ? 470 : 345;
    p.vx = p.tackleDirX * lungeSpeed;
    p.vy = p.tackleDirY * lungeSpeed;

    soccerAudio.playTackle(type === 'SLIDE');
    this.emitNetEvent({ kind: 'TACKLE', slide: type === 'SLIDE' });
    this.spawnTurfBurst(p.x, p.y, type === 'SLIDE' ? 15 : 7, '#588c44');
    if (type === 'SLIDE') {
      this.spawnShockwave(p.x, p.y, 46, 'rgba(255,255,255,0.42)', 2.2);
    }
  }

  private executePass(
    p: Player,
    power: number,
    inp: InputState,
    kind: 'SHORT' | 'THROUGH' | 'LOFT'
  ): void {
    const dirX = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
    const dirY = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
    const hasDir = dirX !== 0 || dirY !== 0;
    const aimAngle = hasDir ? Math.atan2(dirY, dirX) : p.angle;
    const attDir = this.getAttackDir(p.side);
    const oppGoalX = this.getOpponentGoalX(p.side);

    // Detect attacking wing/final-third cross situation for pinpoint A-key crosses!
    const distToOppGoalX = Math.abs(oppGoalX - p.x);
    const inCrossZone =
      kind === 'LOFT' &&
      distToOppGoalX < 560 &&
      (Math.abs(p.y - PITCH_CENTER_Y) > 135 || distToOppGoalX < 390);

    const target =
      kind === 'LOFT' && inCrossZone
        ? this.findBestCrossTarget(p, aimAngle) ?? this.findBestPassTarget(p, aimAngle, true)
        : this.findBestPassTarget(p, aimAngle, kind === 'THROUGH' || kind === 'LOFT');

    let tx = p.x + Math.cos(aimAngle) * (200 + power * 340);
    let ty = p.y + Math.sin(aimAngle) * (200 + power * 340);
    let targetId: string | null = null;
    let flightT = 0.56;

    if (target) {
      targetId = target.id;
      const isRunner = Boolean(target.isMakingRun);
      if (kind === 'LOFT') {
        const estDist = Math.max(90, dist(this.ball.x, this.ball.y, target.x, target.y));
        flightT = inCrossZone
          ? clamp(estDist / 650, 0.38, 0.68)
          : clamp(estDist / 560, 0.44, 0.88);
        const lead = flightT * (isRunner ? 0.86 : 0.72);
        const crossGoalBias = inCrossZone && isRunner ? attDir * 34 : 0;
        tx = clamp(
          target.x + target.vx * lead + crossGoalBias,
          PITCH_LEFT + 44,
          PITCH_RIGHT - 44
        );
        ty = clamp(target.y + target.vy * lead, PITCH_TOP + 42, PITCH_BOTTOM - 42);
      } else {
        const lead = kind === 'THROUGH' ? (isRunner ? 0.42 : 0.36) + power * 0.28 : 0.16;
        const throughBonusX =
          kind === 'THROUGH' ? attDir * ((isRunner ? 128 : 88) + power * 105) : 0;
        tx = clamp(
          target.x + target.vx * lead + throughBonusX,
          PITCH_LEFT + 34,
          PITCH_RIGHT - 34
        );
        ty = clamp(target.y + target.vy * lead, PITCH_TOP + 34, PITCH_BOTTOM - 34);
      }
    } else if (inCrossZone) {
      // Even without a locked target, whip crosses right into the dangerous box spot!
      tx = clamp(oppGoalX - attDir * (120 + power * 65), PITCH_LEFT + 70, PITCH_RIGHT - 70);
      ty = clamp(PITCH_CENTER_Y + (dirY * 65), GOAL_TOP + 12, GOAL_BOTTOM - 12);
    }

    const dx = tx - this.ball.x;
    const dy = ty - this.ball.y;
    const d = Math.max(40, Math.hypot(dx, dy));
    const nx = dx / d;
    const ny = dy / d;

    const passSkill = p.spec.pass / 100;
    let speed = 510 + power * 320 + passSkill * 85;
    let vz = 16;

    if (kind === 'SHORT') {
      // Laser-accurate crisp ground pass speed tuned to distance!
      speed = clamp(d * 1.62 + 210 + power * 115, 450, 810);
      vz = 10;
    } else if (kind === 'THROUGH') {
      speed = clamp(d * 1.48 + 205 + power * 170, 480, 860);
      vz = 22;
    } else if (kind === 'LOFT') {
      // Exact ballistic arc matching flightT so crosses drop pinpoint onto the runner!
      flightT = inCrossZone
        ? clamp(d / 640, 0.38, 0.72)
        : clamp(d / 550, 0.44, 0.92);
      const targetZ = inCrossZone ? 38 : 8; // Perfect header height in box!
      const startZ = Math.max(this.ball.z, 2);
      vz = clamp(
        (targetZ - startZ + 0.5 * GRAVITY * flightT * flightT) / flightT,
        210,
        465
      );
      const dragComp = 1 / Math.pow(BALL_AIR_DRAG, flightT * 31);
      speed = clamp((d / flightT) * dragComp, 340, 820);
    }

    this.setBallOwner(null);
    this.ball.x = p.x + nx * 18;
    this.ball.y = p.y + ny * 18;
    this.ball.z = Math.max(this.ball.z, 2);
    this.ball.vx = nx * speed;
    this.ball.vy = ny * speed;
    this.ball.vz = vz;
    // Zero unintended sideways spin on LOFT so crosses land dead-on target!
    this.ball.spin = 0;
    this.ball.shotActive = false;
    this.ball.isFinesseShot = false;
    this.ball.passTargetId = targetId;
    this.ball.lastTouchSide = p.side;
    this.ball.lastTouchPlayerId = p.id;
    p.kickCooldown = 0.22;
    p.angle = Math.atan2(ny, nx);

    this.stats[p.side].passesAttempted += 1;
    soccerAudio.playKick(0.35 + power * 0.35);
    this.emitNetEvent({ kind: 'KICK', power: 0.35 + power * 0.35 });
    this.spawnTurfBurst(this.ball.x, this.ball.y, 5, '#68a350');

    // Call out slick penetration through-balls & pinpoint crosses!
    if (
      kind === 'THROUGH' &&
      target?.isMakingRun &&
      this.phase === 'PLAYING' &&
      (p.side === 'home' || this.config.mode === '2P')
    ) {
      this.showNotice('완벽한 침투 스루패스!', 1.0);
      this.spawnShockwave(target.x, target.y, 44, 'rgba(163, 230, 53, 0.72)', 2.2);
    } else if (
      kind === 'LOFT' &&
      inCrossZone &&
      target &&
      this.phase === 'PLAYING' &&
      (p.side === 'home' || this.config.mode === '2P')
    ) {
      this.showNotice('정확한 크로스! D로 헤딩!', 1.05);
      this.spawnShockwave(tx, ty, 42, 'rgba(253, 224, 71, 0.7)', 2.2);
    }

    // Smooth auto-switch immediately to receiver on medium/long passes, through balls, or crosses
    if (
      target &&
      p.side === 'home' &&
      target.index !== 0 &&
      (d > 140 || kind === 'THROUGH' || kind === 'LOFT')
    ) {
      this.homeControlId = target.id;
    } else if (
      target &&
      p.side === 'away' &&
      this.config.mode === '2P' &&
      target.index !== 0 &&
      (d > 140 || kind === 'THROUGH' || kind === 'LOFT')
    ) {
      this.awayControlId = target.id;
    }
  }

  private findBestCrossTarget(passer: Player, aimAngle: number): Player | null {
    const oppGoalX = this.getOpponentGoalX(passer.side);
    const attDir = this.getAttackDir(passer.side);
    let best: Player | null = null;
    let bestScore = -Infinity;

    for (const m of this.players) {
      if (m.side !== passer.side || m.id === passer.id || m.index === 0) continue;
      const d = dist(passer.x, passer.y, m.x, m.y);
      if (d < 95 || d > 760) continue;
      const mDistGoalX = Math.abs(oppGoalX - m.x);
      // Prioritize teammates attacking inside or charging into the box
      if (mDistGoalX > 460) continue;
      const toAngle = Math.atan2(m.y - passer.y, m.x - passer.x);
      const ad = Math.abs(angleDiff(aimAngle, toAngle));
      // Generous wide cone so wing crosses reliably lock onto box strikers
      if (ad > Math.PI * 0.72) continue;

      const inBoxBonus = mDistGoalX < PENALTY_BOX_W + 65 && Math.abs(m.y - PITCH_CENTER_Y) < PENALTY_BOX_H * 0.55 ? 260 : 0;
      const roleBonus = m.spec.role === 'ST' ? 160 : m.spec.role === 'MF' ? 60 : 0;
      const runBonus = m.isMakingRun ? 210 : 0;
      const centralBonus = Math.max(0, 180 - Math.abs(m.y - PITCH_CENTER_Y)) * 0.85;
      const fwdBonus = (m.x - passer.x) * attDir > -60 ? 110 : -80;
      const score = inBoxBonus + roleBonus + runBonus + centralBonus + fwdBonus - ad * 240 - mDistGoalX * 0.35;
      if (score > bestScore) {
        bestScore = score;
        best = m;
      }
    }
    return best;
  }

  private tryHeader(
    p: Player,
    action: 'SHOT' | 'PASS' | 'CLEAR',
    inp: InputState,
    power: number
  ): boolean {
    if (p.index === 0 || p.kickCooldown > 0 || p.stunTimer > 0) return false;
    if (this.ball.ownerId || this.ball.z < 12 || this.ball.z > 90) return false;

    const attDir = this.getAttackDir(p.side);
    const oppGoalX = this.getOpponentGoalX(p.side);
    const shootSkill = p.spec.shoot / 100;

    // Launch visible aerial leap!
    p.jumpTimer = 0.42;
    this.setBallOwner(null);
    this.ball.passTargetId = null;
    this.ball.lastTouchSide = p.side;
    this.ball.lastTouchPlayerId = p.id;
    this.ball.spin = 0;

    if (action === 'SHOT') {
      let aimY = PITCH_CENTER_Y;
      const upDown = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
      if (upDown < 0) aimY = GOAL_TOP + 18 + (1 - shootSkill) * 14;
      else if (upDown > 0) aimY = GOAL_BOTTOM - 18 - (1 - shootSkill) * 14;
      else {
        const oppKeeper = this.players.find((pl) => pl.side !== p.side && pl.index === 0);
        aimY = oppKeeper && oppKeeper.y > PITCH_CENTER_Y ? GOAL_TOP + 24 : GOAL_BOTTOM - 24;
      }
      aimY += (Math.random() - 0.5) * (1 - shootSkill) * 26;

      const dx = oppGoalX - this.ball.x;
      const dy = aimY - this.ball.y;
      const d = Math.max(30, Math.hypot(dx, dy));
      const nx = dx / d;
      const ny = dy / d;
      const speed = clamp((690 + power * 235) * (0.94 + shootSkill * 0.16), 660, 990);

      // Crisp downward/corner header staying dramatically below the crossbar!
      this.ball.vx = nx * speed;
      this.ball.vy = ny * speed;
      this.ball.vz = clamp(25 + (1 - Math.min(1, this.ball.z / 55)) * 70, 18, 95);
      this.ball.shotActive = true;
      this.ball.isFinesseShot = false;
      this.ball.shotAge = 0;
      p.angle = Math.atan2(ny, nx);
      p.kickCooldown = 0.36;

      this.stats[p.side].shots += 1;
      if (aimY >= GOAL_TOP - 8 && aimY <= GOAL_BOTTOM + 8) {
        this.stats[p.side].shotsOnTarget += 1;
      }
      this.shakeAmount = Math.max(this.shakeAmount, 7.5);
      soccerAudio.playKick(0.76);
      this.emitNetEvent({ kind: 'KICK', power: 0.76 });
      this.spawnTurfBurst(p.x, p.y, 8, '#f8fafc');
      this.spawnShockwave(this.ball.x, this.ball.y - this.ball.z * 0.6, 56, 'rgba(255, 255, 255, 0.9)', 2.8);
      if (this.phase === 'PLAYING') {
        this.showNotice('강력한 헤딩 슛!', 0.95);
      }
      return true;
    }

    if (action === 'PASS') {
      const dirX = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
      const dirY = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
      const aimAngle = dirX !== 0 || dirY !== 0 ? Math.atan2(dirY, dirX) : p.angle;
      const mate = this.findBestPassTarget(p, aimAngle, power > 0.55);
      let nx = Math.cos(aimAngle);
      let ny = Math.sin(aimAngle);
      let speed = 420 + power * 180;
      if (mate) {
        const dx = mate.x + mate.vx * 0.16 - this.ball.x;
        const dy = mate.y + mate.vy * 0.16 - this.ball.y;
        const d = Math.max(40, Math.hypot(dx, dy));
        nx = dx / d;
        ny = dy / d;
        speed = clamp(d * 1.48 + 165, 340, 640);
        this.ball.passTargetId = mate.id;
      }
      this.ball.vx = nx * speed;
      this.ball.vy = ny * speed;
      this.ball.vz = 110;
      this.ball.shotActive = false;
      p.angle = Math.atan2(ny, nx);
      p.kickCooldown = 0.3;
      this.stats[p.side].passesAttempted += 1;
      soccerAudio.playKick(0.45);
      this.emitNetEvent({ kind: 'KICK', power: 0.45 });
      this.spawnShockwave(this.ball.x, this.ball.y - this.ball.z * 0.6, 36, 'rgba(163, 230, 53, 0.72)', 2);
      if (this.phase === 'PLAYING' && (p.side === 'home' || this.config.mode === '2P')) {
        this.showNotice('깔끔한 헤딩 패스!', 0.8);
      }
      return true;
    }

    // Defensive clearance header
    const clearY = (p.y >= PITCH_CENTER_Y ? 1 : -1) * 0.35;
    const clen = Math.hypot(attDir, clearY);
    this.ball.vx = (attDir / clen) * 580;
    this.ball.vy = (clearY / clen) * 580;
    this.ball.vz = 250;
    this.ball.shotActive = false;
    p.angle = Math.atan2(this.ball.vy, this.ball.vx);
    p.kickCooldown = 0.34;
    soccerAudio.playKick(0.6);
    this.emitNetEvent({ kind: 'KICK', power: 0.6 });
    this.spawnShockwave(this.ball.x, this.ball.y - this.ball.z * 0.6, 44, 'rgba(255, 255, 255, 0.75)', 2.4);
    if (this.phase === 'PLAYING') {
      this.showNotice('헤딩 클리어링!', 0.85);
    }
    return true;
  }

  private executeShot(
    p: Player,
    power: number,
    inp: InputState,
    isFinesse: boolean
  ): void {
    const goalX = this.getOpponentGoalX(p.side);
    const attDir = this.getAttackDir(p.side);
    const shootSkill = p.spec.shoot / 100;

    // Smart aim between far/near post based on vertical input
    let aimY = PITCH_CENTER_Y;
    const upDown = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
    if (upDown < 0) {
      aimY = GOAL_TOP + 16 + (1 - shootSkill) * 14;
    } else if (upDown > 0) {
      aimY = GOAL_BOTTOM - 16 - (1 - shootSkill) * 14;
    } else {
      // Aim opposite the goalkeeper's current y for rewarding clinical finishes!
      const oppKeeper = this.players.find((pl) => pl.side !== p.side && pl.index === 0);
      if (oppKeeper) {
        aimY = oppKeeper.y > PITCH_CENTER_Y ? GOAL_TOP + 24 : GOAL_BOTTOM - 24;
      }
    }

    // Subtle overcharge scatter
    const overcharge = Math.max(0, power - 0.92) / 0.08;
    const spread = (1 - shootSkill) * 28 + overcharge * 46;
    aimY += (Math.random() - 0.5) * spread;

    const dx = goalX - this.ball.x;
    const dy = aimY - this.ball.y;
    const d = Math.max(40, Math.hypot(dx, dy));
    let nx = dx / d;
    let ny = dy / d;

    // If finesse shot, curve wickedly from outside in!
    let spin = 0;
    if (isFinesse) {
      const curveSign = p.y > PITCH_CENTER_Y ? -1 : 1;
      spin = curveSign * (6.2 + power * 2.8);
      const offsetAngle = -curveSign * 0.16;
      const ca = Math.cos(offsetAngle);
      const sa = Math.sin(offsetAngle);
      const rx = nx * ca - ny * sa;
      const ry = nx * sa + ny * ca;
      nx = rx;
      ny = ry;
    }

    // Faster, punchier shot speeds!
    const baseSpeed = isFinesse ? 790 + power * 300 : 860 + power * 410;
    const speed = baseSpeed * (0.94 + shootSkill * 0.18);
    // Keep normal shots low-to-mid and rockets sailing dramatically under the bar
    const vz = isFinesse
      ? 185 + power * 140
      : 120 + power * 215 + overcharge * 135;

    this.setBallOwner(null);
    this.ball.x = p.x + attDir * 16;
    this.ball.y = p.y + (this.ball.y - p.y) * 0.5;
    this.ball.z = 4;
    this.ball.vx = nx * speed;
    this.ball.vy = ny * speed;
    this.ball.vz = vz;
    this.ball.spin = spin;
    this.ball.shotActive = true;
    this.ball.isFinesseShot = isFinesse;
    this.ball.shotAge = 0;
    this.ball.passTargetId = null;
    this.ball.lastTouchSide = p.side;
    this.ball.lastTouchPlayerId = p.id;
    p.kickCooldown = 0.32;
    p.angle = Math.atan2(ny, nx);

    this.stats[p.side].shots += 1;
    if (aimY >= GOAL_TOP - 6 && aimY <= GOAL_BOTTOM + 6 && overcharge < 0.72) {
      this.stats[p.side].shotsOnTarget += 1;
    }

    const isPowerShot = power >= 0.7 && !isFinesse;
    this.shakeAmount = Math.max(this.shakeAmount, isPowerShot ? 8 : 4 + power * 4);
    soccerAudio.playKick(0.68 + power * 0.32);
    this.emitNetEvent({ kind: 'KICK', power: 0.68 + power * 0.32 });
    this.spawnTurfBurst(this.ball.x, this.ball.y, isPowerShot ? 14 : 9, isFinesse ? '#fde047' : '#f8fafc');
    if (isPowerShot || isFinesse) {
      this.spawnShockwave(
        this.ball.x,
        this.ball.y,
        isFinesse ? 58 : 72,
        isFinesse ? 'rgba(250, 204, 21, 0.8)' : 'rgba(255, 255, 255, 0.85)',
        3
      );
      if (this.phase === 'PLAYING' && d < 520) {
        this.showNotice(isFinesse ? '환상적인 감아차기!' : '대포알 슈팅!', 0.95);
      }
    }
  }

  private findBestPassTarget(
    passer: Player,
    aimAngle: number,
    preferForward: boolean
  ): Player | null {
    const attDir = this.getAttackDir(passer.side);
    let best: Player | null = null;
    let bestScore = -Infinity;

    for (const m of this.players) {
      if (m.side !== passer.side || m.id === passer.id) continue;
      const dx = m.x - passer.x;
      const dy = m.y - passer.y;
      const d = Math.hypot(dx, dy);
      if (d < 42 || d > 820) continue;

      const toAngle = Math.atan2(dy, dx);
      const ad = Math.abs(angleDiff(aimAngle, toAngle));
      // Generous FIFA-style pass cone (~100 deg each side) for super reliable passes!
      if (ad > Math.PI * 0.56) continue;

      const opp = this.findNearestOpponent(passer.side, m.x, m.y);
      const openness = opp ? Math.min(180, dist(m.x, m.y, opp.x, opp.y)) : 180;
      const forwardBonus = preferForward ? (dx * attDir > 0 ? 220 : -140) : 0;
      const runBonus = m.isMakingRun ? (preferForward ? 340 : 120) : 0;
      const score = 1150 - ad * 680 - d * 0.48 + openness * 0.85 + forwardBonus + runBonus;
      if (score > bestScore) {
        bestScore = score;
        best = m;
      }
    }
    return best;
  }

  private updatePassTargetIndicator(): void {
    const side: Side = this.remoteMode ? this.localSide : 'home';
    const inp = side === 'home' ? this.input1 : this.input2;
    const p = this.getControlledPlayer(side);
    if (p && p.hasBall && this.phase === 'PLAYING') {
      const mx = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
      const my = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
      const aimAngle = mx !== 0 || my !== 0 ? Math.atan2(my, mx) : p.angle;
      const target = this.findBestPassTarget(p, aimAngle, false);
      this.passTargetId = target ? target.id : null;
    } else {
      this.passTargetId = null;
    }
  }

  public updateRemotePassTarget(localInp: InputState): void {
    const p = this.getControlledPlayer(this.localSide);
    if (p && p.hasBall && this.phase === 'PLAYING') {
      const mx = (localInp.right ? 1 : 0) - (localInp.left ? 1 : 0);
      const my = (localInp.down ? 1 : 0) - (localInp.up ? 1 : 0);
      const aimAngle = mx !== 0 || my !== 0 ? Math.atan2(my, mx) : p.angle;
      const target = this.findBestPassTarget(p, aimAngle, false);
      this.passTargetId = target ? target.id : null;
    } else {
      this.passTargetId = null;
    }
  }

  private findClosestOutfield(
    side: Side,
    x: number,
    y: number,
    excludeId?: string
  ): Player | null {
    let best: Player | null = null;
    let bestD = Infinity;
    for (const p of this.players) {
      if (p.side !== side || p.index === 0 || p.id === excludeId) continue;
      const d = dist(p.x, p.y, x, y);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  private findSwitchCandidate(side: Side, currentId: string): Player | null {
    const list = this.players
      .filter((p) => p.side === side && p.index !== 0 && p.id !== currentId)
      .sort(
        (a, b) =>
          dist(a.x, a.y, this.ball.x, this.ball.y) -
          dist(b.x, b.y, this.ball.x, this.ball.y)
      );
    return list[0] ?? null;
  }

  private computeDefensivePlan(
    side: Side,
    owner: Player | undefined,
    isAttract: boolean
  ): Map<string, { role: 'PRESS' | 'COVER' | 'MARK' | 'ZONE'; markTarget?: Player }> {
    const plan = new Map<
      string,
      { role: 'PRESS' | 'COVER' | 'MARK' | 'ZONE'; markTarget?: Player }
    >();
    if (owner && owner.side === side) {
      this.lastPresserId[side] = null;
      return plan;
    }

    const attDir = this.getAttackDir(side);
    const ownGoalX = this.getOwnGoalX(side);
    const humanId =
      isAttract || this.phase !== 'PLAYING'
        ? null
        : side === 'home'
        ? this.homeControlId
        : this.config.mode === '2P'
        ? this.awayControlId
        : null;
    const humanPlayer = humanId ? this.players.find((pl) => pl.id === humanId) : undefined;
    const humanPressing = Boolean(
      humanPlayer && dist(humanPlayer.x, humanPlayer.y, this.ball.x, this.ball.y) < 128
    );

    const available = this.players.filter(
      (pl) => pl.side === side && pl.index !== 0 && pl.id !== humanId
    );
    const removeById = (id: string) => {
      const idx = available.findIndex((pl) => pl.id === id);
      if (idx >= 0) available.splice(idx, 1);
    };

    const bx = clamp(this.ball.x + this.ball.vx * 0.12, PITCH_LEFT + 32, PITCH_RIGHT - 32);
    const by = clamp(this.ball.y + this.ball.vy * 0.12, PITCH_TOP + 32, PITCH_BOTTOM - 32);

    // 1. Primary AI presser (skip if human cursor player or active second-press is already pressing!)
    let hasPresser = humanPressing;
    if (this.secondPressId) {
      const sp = available.find((pl) => pl.id === this.secondPressId);
      if (sp) {
        plan.set(sp.id, { role: 'PRESS' });
        removeById(sp.id);
        hasPresser = true;
      }
    }

    if (!hasPresser && available.length > 0) {
      let bestPresser: Player | null = null;
      let bestScore = Infinity;
      const prevId = this.lastPresserId[side];
      for (const def of available) {
        let score = dist(def.x, def.y, bx, by);
        // Prefer defenders already goal-side of the ball
        if ((def.x - this.ball.x) * attDir < 14) score -= 24;
        // Slight hysteresis to avoid flicker between equidistant defenders
        if (def.id === prevId) score -= 34;
        if (score < bestScore) {
          bestScore = score;
          bestPresser = def;
        }
      }
      if (bestPresser) {
        plan.set(bestPresser.id, { role: 'PRESS' });
        this.lastPresserId[side] = bestPresser.id;
        removeById(bestPresser.id);
      }
    } else {
      this.lastPresserId[side] = null;
    }

    // 2. Secondary cover defender sitting goal-side behind the presser to block cutbacks/through-balls
    if (available.length >= 2) {
      const bgx = ownGoalX - this.ball.x;
      const bgy = PITCH_CENTER_Y - this.ball.y;
      const bgd = Math.max(1, Math.hypot(bgx, bgy));
      const coverX = clamp(
        this.ball.x + (bgx / bgd) * 124,
        PITCH_LEFT + 70,
        PITCH_RIGHT - 70
      );
      const coverY = clamp(
        this.ball.y + (bgy / bgd) * 124,
        PITCH_TOP + 54,
        PITCH_BOTTOM - 54
      );

      let bestCover: Player | null = null;
      let bestScore = Infinity;
      for (const def of available) {
        let score = dist(def.x, def.y, coverX, coverY);
        if (def.spec.role === 'DF' || def.spec.role === 'MF') score -= 24;
        if ((def.x - this.ball.x) * attDir < -12) score -= 18;
        if (score < bestScore) {
          bestScore = score;
          bestCover = def;
        }
      }
      if (bestCover) {
        plan.set(bestCover.id, { role: 'COVER' });
        removeById(bestCover.id);
      }
    }

    // 3. Assign remaining off-ball defenders 1-to-1 to opposing attackers (most dangerous first!)
    const opps = this.players
      .filter((o) => o.side !== side && o.index !== 0 && o.id !== owner?.id)
      .sort((a, b) => {
        const aDanger =
          Math.hypot(ownGoalX - a.x, PITCH_CENTER_Y - a.y) - (a.isMakingRun ? 320 : 0);
        const bDanger =
          Math.hypot(ownGoalX - b.x, PITCH_CENTER_Y - b.y) - (b.isMakingRun ? 320 : 0);
        return aDanger - bDanger;
      });

    for (const opp of opps) {
      if (available.length === 0) break;
      const oppDistGoal = Math.hypot(ownGoalX - opp.x, PITCH_CENTER_Y - opp.y);
      let bestDef: Player | null = null;
      let bestCost = Infinity;
      for (const def of available) {
        let cost =
          dist(def.x, def.y, opp.x, opp.y) +
          dist(def.homeX, def.homeY, opp.x, opp.y) * 0.24;
        // Prefer keeping defenders on deep threats and attackers higher
        if (oppDistGoal < 520 && def.spec.role === 'DF') cost -= 48;
        if (oppDistGoal > 560 && def.spec.role === 'ST') cost -= 42;
        if (oppDistGoal > 420 && def.spec.role === 'MF') cost -= 22;
        if (cost < bestCost) {
          bestCost = cost;
          bestDef = def;
        }
      }
      if (bestDef) {
        plan.set(bestDef.id, { role: 'MARK', markTarget: opp });
        removeById(bestDef.id);
      }
    }

    // 4. Fallback zone anchor for any unmatched defender
    for (const def of available) {
      plan.set(def.id, { role: 'ZONE' });
    }

    return plan;
  }

  private pickOpenRunTarget(
    p: Player,
    owner: Player | undefined
  ): { x: number; y: number } | null {
    const attDir = this.getAttackDir(p.side);
    const oppGoalX = this.getOpponentGoalX(p.side);
    const opps = this.players.filter((o) => o.side !== p.side && o.index !== 0);
    const mates = this.players.filter(
      (m) => m.side === p.side && m.id !== p.id && m.index !== 0
    );

    // Opponent's deepest outfield defender x-line for realistic off-the-shoulder runs
    const defLineX =
      opps.length > 0
        ? attDir === 1
          ? Math.max(...opps.map((o) => o.x))
          : Math.min(...opps.map((o) => o.x))
        : oppGoalX - attDir * 240;

    // Anchor forward push relative to both the ball carrier and the defensive line
    const baseRunX =
      attDir === 1
        ? Math.max(this.ball.x + 175, Math.min(defLineX + 125, PITCH_RIGHT - 98))
        : Math.min(this.ball.x - 175, Math.max(defLineX - 125, PITCH_LEFT + 98));
    const deepX = clamp(defLineX + attDir * (145 + Math.random() * 75), PITCH_LEFT + 96, PITCH_RIGHT - 96);
    const pocketX = clamp(baseRunX - attDir * 68, PITCH_LEFT + 110, PITCH_RIGHT - 110);
    const flankY = p.y < PITCH_CENTER_Y ? -1 : 1;

    // Tactical candidate spots tailored by role (behind line, half-space, wide overlap, cutback pocket)
    const candidates: Array<{ x: number; y: number }> =
      p.spec.role === 'ST'
        ? [
            { x: deepX, y: PITCH_CENTER_Y - 125 },
            { x: deepX, y: PITCH_CENTER_Y },
            { x: deepX, y: PITCH_CENTER_Y + 125 },
            { x: baseRunX, y: PITCH_CENTER_Y - 195 },
            { x: baseRunX, y: PITCH_CENTER_Y + 195 },
            { x: pocketX, y: p.y + flankY * 95 },
            { x: clamp(oppGoalX - attDir * 125, PITCH_LEFT + 96, PITCH_RIGHT - 96), y: PITCH_CENTER_Y - 95 },
            { x: clamp(oppGoalX - attDir * 125, PITCH_LEFT + 96, PITCH_RIGHT - 96), y: PITCH_CENTER_Y + 95 },
          ]
        : p.spec.role === 'MF'
        ? [
            { x: baseRunX, y: PITCH_TOP + 92 },
            { x: baseRunX, y: PITCH_BOTTOM - 92 },
            { x: deepX, y: PITCH_CENTER_Y + flankY * 145 },
            { x: pocketX, y: PITCH_CENTER_Y + flankY * 115 },
            { x: pocketX, y: PITCH_CENTER_Y - flankY * 85 },
            { x: baseRunX, y: PITCH_CENTER_Y + flankY * 72 },
          ]
        : [
            // Fullback / wide defender overlap down open touchline
            { x: clamp(this.ball.x + attDir * 210, PITCH_LEFT + 110, PITCH_RIGHT - 110), y: flankY < 0 ? PITCH_TOP + 76 : PITCH_BOTTOM - 76 },
            { x: clamp(this.ball.x + attDir * 155, PITCH_LEFT + 110, PITCH_RIGHT - 110), y: flankY < 0 ? PITCH_TOP + 120 : PITCH_BOTTOM - 120 },
          ];

    const passer = owner && owner.side === p.side ? owner : undefined;
    const segDist = (px: number, py: number, x1: number, y1: number, x2: number, y2: number) => {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const l2 = dx * dx + dy * dy;
      if (l2 < 1) return Math.hypot(px - x1, py - y1);
      const t = clamp(((px - x1) * dx + (py - y1) * dy) / l2, 0, 1);
      return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    };

    let best: { x: number; y: number } | null = null;
    let bestScore = -Infinity;

    for (const raw of candidates) {
      const cx = clamp(raw.x, PITCH_LEFT + 92, PITCH_RIGHT - 92);
      const cy = clamp(raw.y, PITCH_TOP + 68, PITCH_BOTTOM - 68);
      const runDist = dist(p.x, p.y, cx, cy);
      if (runDist < 95 || runDist > 420) continue;

      // 1. Openness from opposing defenders
      let minOppDist = 999;
      for (const o of opps) {
        const d = dist(cx, cy, o.x, o.y);
        if (d < minOppDist) minOppDist = d;
      }

      // 2. Keep clear of teammates and their active run destinations
      let matePenalty = 0;
      for (const m of mates) {
        const dSpot = dist(cx, cy, m.x, m.y);
        if (dSpot < 115) matePenalty += (115 - dSpot) * 1.4;
        if (m.isMakingRun && m.runTargetX !== undefined && m.runTargetY !== undefined) {
          const dRun = dist(cx, cy, m.runTargetX, m.runTargetY);
          if (dRun < 150) matePenalty += (150 - dRun) * 1.8;
        }
      }

      // 3. Passing lane openness from the ball carrier
      let laneScore = 0;
      if (passer) {
        const dPass = dist(passer.x, passer.y, cx, cy);
        if (dPass < 85 || dPass > 560) laneScore -= 140;
        let minLane = 120;
        for (const o of opps) {
          const sd = segDist(o.x, o.y, passer.x, passer.y, cx, cy);
          if (sd < minLane) minLane = sd;
        }
        laneScore += minLane * 1.1;
      }

      // 4. Forward progression & attacking danger
      const forwardGain = (cx - p.x) * attDir;
      const behindLineBonus = clamp((cx - defLineX) * attDir, -80, 150) * 0.9;
      const homeSideBonus = Math.sign(cy - PITCH_CENTER_Y) === Math.sign(p.homeY - PITCH_CENTER_Y) ? 26 : 0;
      const goalDist = Math.hypot(oppGoalX - cx, PITCH_CENTER_Y - cy);
      const boxBonus = goalDist < 360 ? 55 : 0;

      const score =
        Math.min(minOppDist, 230) * 1.85 +
        laneScore +
        forwardGain * 0.48 +
        behindLineBonus +
        boxBonus +
        homeSideBonus -
        matePenalty +
        Math.random() * 28;

      if (score > bestScore) {
        bestScore = score;
        best = { x: cx, y: cy };
      }
    }

    return best;
  }

  private updatePlayersMovement(dt: number, isAttract: boolean): void {
    const owner = this.getOwner();
    const diffTune = DIFFICULTY_TUNING[this.config.difficulty] ?? DIFFICULTY_TUNING.SEMI_PRO;

    // Precompute smart role-based defensive plans (1 presser, 1 cover, 1-to-1 marking, no swarming)
    const homeDefPlan = this.computeDefensivePlan('home', owner, isAttract);
    const awayDefPlan = this.computeDefensivePlan('away', owner, isAttract);

    for (const p of this.players) {
      if (p.kickCooldown > 0) p.kickCooldown -= dt;
      if (p.tackleCooldown > 0) p.tackleCooldown -= dt;
      if (p.feintCooldown > 0) p.feintCooldown -= dt;
      if (p.feintTimer > 0) p.feintTimer -= dt;
      if (p.flashTimer > 0) p.flashTimer -= dt;
      if (p.diveTimer > 0) p.diveTimer -= dt;
      if (p.jumpTimer && p.jumpTimer > 0) p.jumpTimer = Math.max(0, p.jumpTimer - dt);

      if (p.stunTimer > 0) {
        p.stunTimer -= dt;
        p.vx *= Math.pow(0.86, dt * 60);
        p.vy *= Math.pow(0.86, dt * 60);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        this.clampPlayerToWorld(p);
        continue;
      }

      if (p.tackleTimer > 0) {
        p.tackleTimer -= dt;
        // Subtle homing nudge toward ball carrier so tackles lock on crisply!
        const db = dist(p.x, p.y, this.ball.x, this.ball.y);
        if (db < 115 && db > 10) {
          const toBallX = (this.ball.x - p.x) / db;
          const toBallY = (this.ball.y - p.y) / db;
          const spd = Math.hypot(p.vx, p.vy);
          p.vx = lerp(p.vx, toBallX * spd, dt * 8.5);
          p.vy = lerp(p.vy, toBallY * spd, dt * 8.5);
        }
        const drag = p.tackleType === 'SLIDE' ? 0.942 : 0.895;
        p.vx *= Math.pow(drag, dt * 60);
        p.vy *= Math.pow(drag, dt * 60);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.tackleType === 'SLIDE') {
          const prevX = p.x - p.vx * dt;
          const prevY = p.y - p.vy * dt;
          this.turfMarks.push({
            x1: prevX,
            y1: prevY,
            x2: p.x,
            y2: p.y,
            alpha: 0.42,
            width: 8,
          });
          if (this.turfMarks.length > 60) this.turfMarks.shift();
          if (Math.random() < 0.65) {
            this.spawnTurfBurst(p.x, p.y, 2, '#588c44');
          }
        }
        if (p.tackleTimer <= 0) {
          p.stunTimer = p.tackleType === 'SLIDE' ? 0.22 : 0.07;
          p.tackleType = 'NONE';
        }
        this.clampPlayerToWorld(p);
        continue;
      }

      // Determine control source
      const isHumanHome = !isAttract && p.id === this.homeControlId && this.phase === 'PLAYING';
      const isHumanAway =
        !isAttract &&
        this.config.mode === '2P' &&
        p.id === this.awayControlId &&
        this.phase === 'PLAYING';

      const baseSpeed = 196 + (p.spec.pace - 60) * 1.95; // ~196..272
      const dribbleFactor = p.hasBall ? 0.9 : 1.0;

      if (isHumanHome || isHumanAway) {
        const inp = isHumanHome ? this.input1 : this.input2;
        const mx = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        const my = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
        const moving = mx !== 0 || my !== 0;

        p.isSprinting = moving && inp.sprint && p.stamina > 8;
        if (p.isSprinting) {
          p.stamina = Math.max(0, p.stamina - dt * 21);
        } else {
          p.stamina = Math.min(100, p.stamina + dt * (moving ? 9 : 22));
        }

        const sprintMult = p.isSprinting ? 1.29 : p.feintTimer > 0 ? 1.38 : 1.0;
        const staminaMult = p.stamina < 12 ? 0.84 : 1.0;
        const maxSpd = baseSpeed * dribbleFactor * sprintMult * staminaMult;

        if (moving) {
          const len = Math.hypot(mx, my);
          const tvx = (mx / len) * maxSpd;
          const tvy = (my / len) * maxSpd;
          const accel = p.feintTimer > 0 ? 14 : 11.5;
          p.vx = lerp(p.vx, tvx, Math.min(1, accel * dt));
          p.vy = lerp(p.vy, tvy, Math.min(1, accel * dt));
          p.angle = Math.atan2(p.vy, p.vx);
        } else {
          p.vx = lerp(p.vx, 0, Math.min(1, 10.5 * dt));
          p.vy = lerp(p.vy, 0, Math.min(1, 10.5 * dt));
        }
      } else {
        // AI behavior
        const isAiHome = p.side === 'home';
        const aiTune =
          isAttract || (isAiHome && this.config.mode === '1P')
            ? DIFFICULTY_TUNING.SEMI_PRO
            : diffTune;
        const defAssignment =
          p.id === this.secondPressId
            ? { role: 'PRESS' as const }
            : (p.side === 'home' ? homeDefPlan : awayDefPlan).get(p.id);

        if (p.index === 0) {
          this.updateGoalkeeperAI(p, aiTune, dt);
        } else if (this.phase === 'KICKOFF') {
          p.vx *= 0.85;
          p.vy *= 0.85;
        } else {
          this.updateOutfieldAI(p, owner, defAssignment, aiTune, baseSpeed, dt);
        }
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      this.clampPlayerToWorld(p);

      // Update running stride cycle & lively sprint dust puffs (client only)
      const spd = Math.hypot(p.vx, p.vy);
      if (spd > 15) {
        p.stridePhase += (spd / 31) * dt;
        if (!this.recordNetEvents && p.isSprinting && this.particles.length < 160 && Math.random() < 0.22) {
          this.particles.push({
            x: p.x - Math.cos(p.angle) * 10 + (Math.random() - 0.5) * 8,
            y: p.y + 8 + (Math.random() - 0.5) * 5,
            z: 0,
            vx: -p.vx * 0.14 + (Math.random() - 0.5) * 18,
            vy: -p.vy * 0.14 + (Math.random() - 0.5) * 18,
            vz: 22 + Math.random() * 18,
            size: 3.2 + Math.random() * 2.5,
            color: 'rgba(226, 232, 240, 0.7)',
            alpha: 0.5,
            life: 0,
            maxLife: 0.34,
            gravity: 40,
            kind: 'DUST',
            rot: 0,
            vrot: 0,
          });
        }
      }
    }
  }

  private updateGoalkeeperAI(
    gk: Player,
    tune: (typeof DIFFICULTY_TUNING)['SEMI_PRO'],
    dt: number
  ): void {
    const ownGoalX = this.getOwnGoalX(gk.side);
    const attDir = this.getAttackDir(gk.side);

    // If GK holds ball, quickly distribute to a safe teammate
    if (gk.hasBall) {
      gk.vx *= 0.8;
      gk.vy *= 0.8;
      gk.angle = attDir === 1 ? 0 : Math.PI;
      if (gk.kickCooldown <= 0) {
        const mates = this.players.filter((m) => m.side === gk.side && m.index !== 0);
        const safeMate =
          mates.sort((a, b) => a.index - b.index)[Math.floor(Math.random() * 3)] ?? mates[0];
        if (safeMate) {
          const dx = safeMate.x - gk.x;
          const dy = safeMate.y - gk.y;
          const d = Math.max(80, Math.hypot(dx, dy));
          this.setBallOwner(null);
          this.ball.vx = (dx / d) * 580;
          this.ball.vy = (dy / d) * 580;
          this.ball.vz = 180;
          this.ball.passTargetId = safeMate.id;
          this.ball.lastTouchSide = gk.side;
          this.ball.lastTouchPlayerId = gk.id;
          gk.kickCooldown = 0.65;
          soccerAudio.playKick(0.5);
          this.emitNetEvent({ kind: 'KICK', power: 0.5 });
        }
      }
      return;
    }

    // Check incoming shot heading toward our goal with realistic reaction delay!
    const ballApproaching =
      (attDir === 1 && this.ball.vx < -200) || (attDir === -1 && this.ball.vx > 200);
    const distToGoal = Math.abs(this.ball.x - ownGoalX);
    const shotAge = this.ball.shotAge ?? 99;
    const reacted = !this.ball.shotActive || shotAge >= tune.gkReactionDelay;

    if (ballApproaching && distToGoal < 380 && reacted) {
      const timeToLine = (ownGoalX - this.ball.x) / this.ball.vx;
      if (timeToLine > 0 && timeToLine < 0.78) {
        const predY = this.ball.y + this.ball.vy * timeToLine;
        // Keeper struggles slightly with high curve (finesse shots!)
        const curveError = (this.ball.spin || 0) * (1 - tune.gkSkill) * 16;
        const clampedY = clamp(predY + curveError, GOAL_TOP + 20, GOAL_BOTTOM - 20);
        const dy = clampedY - gk.y;
        const diveSpeed = (188 + tune.gkSkill * 215) * (Math.abs(dy) > 32 ? 1.18 : 1);
        gk.vy = clamp(dy * 5.2, -diveSpeed, diveSpeed);
        gk.x = lerp(gk.x, ownGoalX + attDir * 24, dt * 6.5);
        gk.y += gk.vy * dt;
        if (Math.abs(dy) > 30 && distToGoal < 230 && gk.diveTimer <= 0) {
          gk.diveTimer = 0.52;
          gk.diveDirY = dy > 0 ? 1 : -1;
        }
        gk.angle = attDir === 1 ? 0 : Math.PI;
        return;
      }
    }

    // Balanced angle-bisecting positioning (sharper near box, still leaves rewarding corner windows!)
    const targetY = clamp(
      PITCH_CENTER_Y + (this.ball.y - PITCH_CENTER_Y) * 0.48,
      GOAL_TOP + 24,
      GOAL_BOTTOM - 24
    );
    const targetX = ownGoalX + attDir * clamp(distToGoal * 0.075 + 22, 22, 74);
    const spd = 180 + tune.gkSkill * 105;
    gk.vx = clamp((targetX - gk.x) * 4.0, -spd, spd);
    gk.vy = clamp((targetY - gk.y) * 4.2, -spd, spd);
    gk.angle = Math.atan2(this.ball.y - gk.y, this.ball.x - gk.x);
  }

  private updateOutfieldAI(
    p: Player,
    owner: Player | undefined,
    defAssignment: { role: 'PRESS' | 'COVER' | 'MARK' | 'ZONE'; markTarget?: Player } | undefined,
    tune: (typeof DIFFICULTY_TUNING)['SEMI_PRO'],
    baseSpeed: number,
    dt: number
  ): void {
    const attDir = this.getAttackDir(p.side);
    const oppGoalX = this.getOpponentGoalX(p.side);
    const teamHasBall = owner?.side === p.side;
    const aiMaxSpeed = baseSpeed * tune.speedScale * (p.hasBall ? 0.89 : 1);

    // ON BALL AI (Decisive FIFA-style attacking mentality!)
    if (p.hasBall) {
      const distToGoal = Math.hypot(oppGoalX - p.x, PITCH_CENTER_Y - p.y);
      const inAttackThird =
        attDir === 1 ? p.x > PITCH_CENTER_X + 95 : p.x < PITCH_CENTER_X - 95;
      const inFinalBox =
        attDir === 1 ? p.x > PITCH_RIGHT - PENALTY_BOX_W - 60 : p.x < PITCH_LEFT + PENALTY_BOX_W + 60;

      // Measure defenders actually blocking or closing down (not harmlessly chasing from behind)
      const nearestOpp = this.findNearestOpponent(p.side, p.x, p.y);
      const nearestDist = nearestOpp ? dist(p.x, p.y, nearestOpp.x, nearestOpp.y) : 999;
      const oppAhead =
        nearestOpp !== null && (nearestOpp.x - p.x) * attDir > -18;
      const oppBlockingLane =
        nearestOpp !== null &&
        (nearestOpp.x - p.x) * attDir > 12 &&
        (nearestOpp.x - p.x) * attDir < 145 &&
        Math.abs(nearestOpp.y - p.y) < 62;
      const tightPressure = nearestDist < 58 && oppAhead;
      const moderatePressure = nearestDist < 82 && oppAhead;

      // Drive hard with sprint whenever path ahead is open!
      p.isSprinting = (!oppBlockingLane || distToGoal > 300) && p.stamina > 20;
      if (p.isSprinting) p.stamina = Math.max(0, p.stamina - dt * 15);

      // 1. DECISIVE SHOOTING (Top priority inside box & open mid-range chances!)
      if (p.kickCooldown <= 0 && inAttackThird && distToGoal < 455) {
        const openForMidShot = !oppBlockingLane || nearestDist > 68;
        const shotChancePerSec =
          inFinalBox || distToGoal < 285
            ? 8.0 // Shoot clinically inside/around the box!
            : distToGoal < 365
            ? (openForMidShot ? 2.6 : 1.1) * tune.shootDecision
            : openForMidShot
            ? 1.15 * tune.shootDecision
            : 0.15;

        if (Math.random() < shotChancePerSec * dt) {
          const fakeInp = createEmptyInput();
          const oppKeeper = this.players.find((pl) => pl.side !== p.side && pl.index === 0);
          if (oppKeeper) {
            if (oppKeeper.y > PITCH_CENTER_Y + 6) fakeInp.up = true;
            else if (oppKeeper.y < PITCH_CENTER_Y - 6) fakeInp.down = true;
            else if (Math.random() < 0.5) fakeInp.up = true;
            else fakeInp.down = true;
          }
          const power =
            distToGoal < 250
              ? clamp(0.56 + Math.random() * 0.28, 0.45, 0.86)
              : clamp(0.68 + Math.random() * 0.26, 0.58, 0.94);
          const finesse = distToGoal > 210 && Math.random() < 0.42;
          this.executeShot(p, power, fakeInp, finesse);
          this.aiThinkTimer = 0.25;
          return;
        }
      }

      // 2. SMART FORWARD PASSING (Only when runner makes a run, blocked, or truly pressed)
      if (p.kickCooldown <= 0) {
        const runnerMate = this.players.find(
          (m) =>
            m.side === p.side &&
            m.id !== p.id &&
            m.index !== 0 &&
            m.isMakingRun &&
            (m.x - p.x) * attDir > 60 &&
            dist(m.x, m.y, p.x, p.y) < 540
        );

        const wantThroughToRunner =
          Boolean(runnerMate) && Math.random() < (moderatePressure ? 3.2 : 1.5) * dt;
        const wantEscapePass =
          tightPressure && Math.random() < 4.5 * dt;
        const wantProgressPass =
          oppBlockingLane && !inFinalBox && Math.random() < 1.8 * dt;
        const wantBuildUpPass =
          !inAttackThird && !oppBlockingLane && Math.random() < 0.42 * dt;

        if (wantThroughToRunner || wantEscapePass || wantProgressPass || wantBuildUpPass) {
          const allowBackward = tightPressure;
          const bestMate = wantThroughToRunner && runnerMate
            ? runnerMate
            : this.findBestAiPassMate(p, allowBackward);

          if (bestMate) {
            const isForward = (bestMate.x - p.x) * attDir > 40;
            const isThrough = Boolean(bestMate.isMakingRun) || (isForward && (bestMate.x - p.x) * attDir > 110 && Math.random() < 0.55);
            const lead = isThrough ? 0.36 : 0.16;
            const bonusX = isThrough ? attDir * 85 : 0;
            const tx = clamp(bestMate.x + bestMate.vx * lead + bonusX, PITCH_LEFT + 34, PITCH_RIGHT - 34);
            const ty = clamp(bestMate.y + bestMate.vy * lead, PITCH_TOP + 34, PITCH_BOTTOM - 34);
            const dx = tx - p.x;
            const dy = ty - p.y;
            const d = Math.max(40, Math.hypot(dx, dy));
            const angle = Math.atan2(dy, dx) + (Math.random() - 0.5) * tune.passError;
            const passSpd = clamp(d * (isThrough ? 1.48 : 1.55) + 210, 460, 820);
            this.setBallOwner(null);
            this.ball.vx = Math.cos(angle) * passSpd;
            this.ball.vy = Math.sin(angle) * passSpd;
            this.ball.vz = isThrough ? 24 : 12;
            this.ball.passTargetId = bestMate.id;
            this.ball.lastTouchSide = p.side;
            this.ball.lastTouchPlayerId = p.id;
            this.stats[p.side].passesAttempted += 1;
            p.kickCooldown = 0.4;
            soccerAudio.playKick(0.45);
            this.emitNetEvent({ kind: 'KICK', power: 0.45 });
            this.aiThinkTimer = 0.28;
            return;
          }
        }
      }

      // 3. AGGRESSIVE FORWARD DRIBBLING (Attack the penalty box & cut past defenders!)
      let targetX = oppGoalX - attDir * 70;
      let targetY = clamp(
        PITCH_CENTER_Y + (p.y - PITCH_CENTER_Y) * 0.45,
        GOAL_TOP - 32,
        GOAL_BOTTOM + 32
      );
      if (oppBlockingLane && nearestOpp) {
        // Cut diagonally around blocking defender while STILL advancing toward goal!
        const awayY = p.y >= nearestOpp.y ? 1 : -1;
        targetY = clamp(p.y + awayY * 115, PITCH_TOP + 52, PITCH_BOTTOM - 52);
        targetX = p.x + attDir * 240;

        // Occasional slick body feint to beat a defender 1v1
        if (nearestDist < 76 && p.feintCooldown <= 0 && Math.random() < 1.1 * tune.reaction * dt) {
          p.feintTimer = 0.24;
          p.feintCooldown = 2.0;
          const burstAng = Math.atan2(targetY - p.y, targetX - p.x);
          p.angle = burstAng;
          p.vx = Math.cos(burstAng) * 410;
          p.vy = Math.sin(burstAng) * 410;
          this.spawnTurfBurst(p.x, p.y, 7, '#f1f5f9');
          return;
        }
      }

      const dx = targetX - p.x;
      const dy = targetY - p.y;
      const len = Math.max(1, Math.hypot(dx, dy));
      const spd = aiMaxSpeed * (p.isSprinting ? 1.2 : p.feintTimer > 0 ? 1.32 : 1.04);
      p.vx = lerp(p.vx, (dx / len) * spd, dt * 8.8);
      p.vy = lerp(p.vy, (dy / len) * spd, dt * 8.8);
      p.angle = Math.atan2(p.vy, p.vx);
      return;
    }

    // OFF BALL AI
    p.stamina = Math.min(100, p.stamina + dt * 11);
    p.isSprinting = false;

    let targetX = p.homeX;
    let targetY = p.homeY;

    // Shift formation dynamically with ball position
    const ballNormX = (this.ball.x - PITCH_LEFT) / PITCH_WIDTH; // 0..1
    const ballShiftX = (ballNormX - 0.5) * 340;
    const ballShiftY = (this.ball.y - PITCH_CENTER_Y) * 0.42;

    if (teamHasBall) {
      // Automatic AI space-finding penetration runs behind the defense!
      if (p.runCooldown && p.runCooldown > 0) p.runCooldown -= dt;
      if (p.runTimer && p.runTimer > 0) {
        p.runTimer -= dt;
        const arrived =
          p.runTargetX !== undefined &&
          p.runTargetY !== undefined &&
          dist(p.x, p.y, p.runTargetX, p.runTargetY) < 42;
        if (p.runTimer <= 0 || arrived) {
          p.isMakingRun = false;
          p.runCooldown =
            p.spec.role === 'DF'
              ? 3.2 + Math.random() * 1.6
              : 1.25 + Math.random() * 1.05;
        }
      }

      const activeRunners = this.players.filter(
        (m) => m.side === p.side && m.isMakingRun
      ).length;
      const inAttackingPhase =
        (attDir === 1 && this.ball.x > PITCH_LEFT + 190) ||
        (attDir === -1 && this.ball.x < PITCH_RIGHT - 190);
      // Keep at least 1 deepest DF guarding the center when fullback overlaps
      const isDeepestDef =
        p.spec.role === 'DF' &&
        !this.players.some(
          (m) =>
            m.side === p.side &&
            m.index !== 0 &&
            m.id !== p.id &&
            m.spec.role === 'DF' &&
            (m.x - p.x) * attDir < -15
        );
      const canOverlapDf =
        p.spec.role === 'DF' &&
        !isDeepestDef &&
        ((attDir === 1 && this.ball.x > PITCH_CENTER_X - 40) ||
          (attDir === -1 && this.ball.x < PITCH_CENTER_X + 40));

      const canStartRun =
        inAttackingPhase &&
        p.index !== 0 &&
        (p.spec.role !== 'DF' || canOverlapDf) &&
        !p.isMakingRun &&
        (!p.runCooldown || p.runCooldown <= 0) &&
        activeRunners < 3 &&
        Math.hypot(p.x - this.ball.x, p.y - this.ball.y) > 78;

      const runRate = p.spec.role === 'ST' ? 1.7 : p.spec.role === 'MF' ? 1.15 : 0.48;
      if (canStartRun && Math.random() < runRate * dt * 2.2) {
        const spot = this.pickOpenRunTarget(p, owner);
        if (spot) {
          p.isMakingRun = true;
          p.runTimer = 2.0 + Math.random() * 1.1;
          p.runTargetX = spot.x;
          p.runTargetY = spot.y;
          // Lively burst-off turf puff when exploding into space!
          this.spawnTurfBurst(p.x, p.y, 5, '#ecfccb');
        }
      }

      if (p.isMakingRun && p.runTargetX !== undefined && p.runTargetY !== undefined) {
        // Explosive diagonal sprint into genuinely open space behind defense!
        targetX = p.runTargetX;
        targetY = p.runTargetY;
        p.isSprinting = true;
      } else {
        // Dynamic attacking support triangles that actively peel away from defenders
        const pushX = p.spec.role === 'ST' ? 255 : p.spec.role === 'MF' ? 172 : 58;
        targetX = clamp(p.homeX + attDir * pushX + ballShiftX * 0.62, PITCH_LEFT + 70, PITCH_RIGHT - 70);
        targetY = clamp(p.homeY + ballShiftY * 0.68, PITCH_TOP + 55, PITCH_BOTTOM - 55);
        if (p.spec.role === 'ST') {
          targetX = clamp(
            oppGoalX - attDir * 185 + Math.sin(this.time * 1.9 + p.index * 1.7) * 62,
            PITCH_LEFT + 80,
            PITCH_RIGHT - 80
          );
          targetY = clamp(
            p.homeY + ballShiftY * 0.52 + Math.cos(this.time * 1.4 + p.index) * 58,
            PITCH_TOP + 68,
            PITCH_BOTTOM - 68
          );
        }

        // Peel into open passing pockets if an opponent is shadowing this spot
        const nearestOpp = this.findNearestOpponent(p.side, targetX, targetY);
        if (nearestOpp) {
          const nd = dist(targetX, targetY, nearestOpp.x, nearestOpp.y);
          if (nd < 98) {
            const awayX = nd > 1 ? (targetX - nearestOpp.x) / nd : attDir;
            const awayY = nd > 1 ? (targetY - nearestOpp.y) / nd : (p.y < PITCH_CENTER_Y ? -1 : 1);
            const push = (98 - nd) * 0.72;
            targetX = clamp(targetX + awayX * push, PITCH_LEFT + 72, PITCH_RIGHT - 72);
            targetY = clamp(targetY + awayY * push, PITCH_TOP + 56, PITCH_BOTTOM - 56);
          }
        }

        // Maintain lively width & passing triangle separation from teammates
        for (const mate of this.players) {
          if (mate.side !== p.side || mate.id === p.id || mate.index === 0) continue;
          const mdx = targetX - mate.x;
          const mdy = targetY - mate.y;
          const md = Math.hypot(mdx, mdy);
          if (md > 1 && md < 76) {
            const push = (76 - md) * 0.58;
            targetX = clamp(targetX + (mdx / md) * push, PITCH_LEFT + 72, PITCH_RIGHT - 72);
            targetY = clamp(targetY + (mdy / md) * push, PITCH_TOP + 56, PITCH_BOTTOM - 56);
          }
        }
      }

      // Go receive incoming pass crisply!
      if (this.ball.passTargetId === p.id) {
        targetX = this.ball.x + this.ball.vx * 0.16;
        targetY = this.ball.y + this.ball.vy * 0.16;
        p.isSprinting = true;
      }
    } else {
      // Cancel penetration runs immediately on turnover -> quick transition!
      p.isMakingRun = false;
      p.runTimer = 0;

      const ownGoalX = this.getOwnGoalX(p.side);
      const role = defAssignment?.role ?? 'ZONE';
      const bgx = ownGoalX - this.ball.x;
      const bgy = PITCH_CENTER_Y - this.ball.y;
      const bgd = Math.max(1, Math.hypot(bgx, bgy));
      const gux = bgx / bgd;
      const guy = bgy / bgd;
      const db = dist(p.x, p.y, this.ball.x, this.ball.y);
      const clampFromOwnGoal = (x: number, margin: number) =>
        attDir === 1 ? Math.max(ownGoalX + margin, x) : Math.min(ownGoalX - margin, x);

      // Compact zone baseline shifted dynamically toward ball side
      const retreatX = p.spec.role === 'DF' ? -92 : p.spec.role === 'MF' ? -42 : 36;
      const zoneX = clamp(
        clampFromOwnGoal(p.homeX + attDir * retreatX + ballShiftX * 0.72, 72),
        PITCH_LEFT + 60,
        PITCH_RIGHT - 60
      );
      const zoneY = clamp(p.homeY + ballShiftY * 0.76, PITCH_TOP + 50, PITCH_BOTTOM - 50);

      if (role === 'PRESS') {
        // Approach from slightly goal-side when closing down so we stay in front of attacker
        const goalSideBias = db > 68 ? 16 : 0;
        let px = this.ball.x + this.ball.vx * 0.13 + gux * goalSideBias;
        let py = this.ball.y + this.ball.vy * 0.13 + guy * goalSideBias;
        // Offset sandwich angle when second-press is called alongside a close presser
        if (p.id === this.secondPressId && db > 40) {
          px += -guy * 28;
          py += gux * 28;
        }
        targetX = clamp(px, PITCH_LEFT + 44, PITCH_RIGHT - 44);
        targetY = clamp(py, PITCH_TOP + 42, PITCH_BOTTOM - 42);
        p.isSprinting = db > 82;

        // Crisp AI tackle attempt (gives attackers a fair window to dribble/feint past!)
        const feintSlow = owner && owner.feintTimer > 0 ? 0.25 : 0.82;
        if (
          owner &&
          owner.side !== p.side &&
          db < tune.tackleRange + 18 &&
          p.tackleCooldown <= 0 &&
          Math.random() < tune.tackleAggression * feintSlow * dt * 3.8
        ) {
          this.performTackle(p, db > 42 && Math.random() < 0.25 ? 'SLIDE' : 'STAND');
          return;
        }
      } else if (role === 'COVER') {
        // Sit goal-side behind the presser with breathing room so play stays open & dynamic
        const coverDist = 148;
        const cx = this.ball.x + gux * coverDist;
        const cy = lerp(this.ball.y + guy * coverDist, PITCH_CENTER_Y, 0.3);
        targetX = clamp(clampFromOwnGoal(cx, 88), PITCH_LEFT + 60, PITCH_RIGHT - 60);
        targetY = clamp(cy, PITCH_TOP + 50, PITCH_BOTTOM - 50);
        p.isSprinting = dist(p.x, p.y, targetX, targetY) > 105 || bgd < 340;
      } else if (role === 'MARK' && defAssignment?.markTarget) {
        // Natural 1-to-1 goal-side marking with ball-side lane shade & fair attacking space
        const opp = defAssignment.markTarget;
        const oppDistGoal = Math.hypot(ownGoalX - opp.x, PITCH_CENTER_Y - opp.y);
        const oppLead = opp.isMakingRun ? 0.2 : 0.08;
        const oxLead = opp.x + opp.vx * oppLead;
        const oyLead = opp.y + opp.vy * oppLead;

        const ogx = ownGoalX - oxLead;
        const ogy = PITCH_CENTER_Y - oyLead;
        const ogd = Math.max(1, Math.hypot(ogx, ogy));
        const bToOx = this.ball.x - oxLead;
        const bToOy = this.ball.y - oyLead;
        const bToOd = Math.max(1, Math.hypot(bToOx, bToOy));

        const goalOffset = oppDistGoal < 360 ? 46 : oppDistGoal < 680 ? 58 : 72;
        const shadeOffset = oppDistGoal < 360 ? 14 : oppDistGoal < 680 ? 20 : 24;
        let mx = oxLead + (ogx / ogd) * goalOffset + (bToOx / bToOd) * shadeOffset;
        let my = oyLead + (ogy / ogd) * goalOffset + (bToOy / bToOd) * shadeOffset;

        // Keep team block compact if opponent drifts very deep into their own half
        if (oppDistGoal > 760 && !opp.isMakingRun) {
          mx = lerp(mx, zoneX, 0.5);
          my = lerp(my, zoneY, 0.45);
        }

        targetX = clamp(clampFromOwnGoal(mx, 64), PITCH_LEFT + 56, PITCH_RIGHT - 56);
        targetY = clamp(my, PITCH_TOP + 48, PITCH_BOTTOM - 48);
        p.isSprinting =
          opp.isMakingRun || dist(p.x, p.y, targetX, targetY) > 115 || (oppDistGoal < 320 && db < 280);
      } else {
        targetX = zoneX;
        targetY = zoneY;
        p.isSprinting = dist(p.x, p.y, targetX, targetY) > 140;
      }

      // Anti-clump spacing for non-pressers so defenders never swarm the ball or stack up
      if (role !== 'PRESS') {
        const dtb = Math.hypot(targetX - this.ball.x, targetY - this.ball.y);
        if (dtb < 108 && owner && owner.side !== p.side) {
          const pushX = dtb > 1 ? (targetX - this.ball.x) / dtb : gux;
          const pushY = dtb > 1 ? (targetY - this.ball.y) / dtb : guy;
          targetX = clamp(this.ball.x + pushX * 112, PITCH_LEFT + 56, PITCH_RIGHT - 56);
          targetY = clamp(this.ball.y + pushY * 112, PITCH_TOP + 48, PITCH_BOTTOM - 48);
        }
        for (const mate of this.players) {
          if (mate.side !== p.side || mate.id === p.id || mate.index === 0) continue;
          const mdx = targetX - mate.x;
          const mdy = targetY - mate.y;
          const md = Math.hypot(mdx, mdy);
          if (md > 1 && md < 68) {
            const push = (68 - md) * 0.65;
            targetX = clamp(targetX + (mdx / md) * push, PITCH_LEFT + 56, PITCH_RIGHT - 56);
            targetY = clamp(targetY + (mdy / md) * push, PITCH_TOP + 48, PITCH_BOTTOM - 48);
          }
        }
      }
    }

    const dx = targetX - p.x;
    const dy = targetY - p.y;
    const d = Math.hypot(dx, dy);
    if (d > 10) {
      const spd = Math.min(aiMaxSpeed * (p.isSprinting ? 1.15 : 0.96), d * 3.2);
      const accel = owner?.side === p.side ? 6.2 + tune.reaction * 4 : 7.0 + tune.reaction * 4.2;
      p.vx = lerp(p.vx, (dx / d) * spd, dt * accel);
      p.vy = lerp(p.vy, (dy / d) * spd, dt * accel);
      p.angle = Math.atan2(this.ball.y - p.y, this.ball.x - p.x);
      if (d > 78) {
        p.angle = Math.atan2(p.vy, p.vx);
      }
    } else {
      p.vx = lerp(p.vx, 0, dt * 8);
      p.vy = lerp(p.vy, 0, dt * 8);
      p.angle = Math.atan2(this.ball.y - p.y, this.ball.x - p.x);
    }
  }

  private findNearestOpponent(side: Side, x: number, y: number): Player | null {
    let best: Player | null = null;
    let bestD = Infinity;
    for (const o of this.players) {
      if (o.side === side) continue;
      const d = dist(o.x, o.y, x, y);
      if (d < bestD) {
        bestD = d;
        best = o;
      }
    }
    return best;
  }

  private findBestAiPassMate(passer: Player, allowBackward = false): Player | null {
    const attDir = this.getAttackDir(passer.side);
    let best: Player | null = null;
    let bestScore = -Infinity;
    for (const m of this.players) {
      if (m.side !== passer.side || m.id === passer.id || m.index === 0) continue;
      const d = dist(m.x, m.y, passer.x, passer.y);
      if (d < 85 || d > 560) continue;

      const forward = (m.x - passer.x) * attDir;
      // Avoid pointless backward passes unless genuinely trapped under tight pressure
      if (!allowBackward && forward < -45) continue;

      const opp = this.findNearestOpponent(passer.side, m.x, m.y);
      const openness = opp ? Math.min(180, dist(m.x, m.y, opp.x, opp.y)) : 180;
      const runBonus = m.isMakingRun ? 260 : 0;
      const backPenalty = forward < -30 ? -220 : 0;
      const pingPongPenalty =
        !allowBackward && m.id === this.ball.lastTouchPlayerId ? -180 : 0;
      const score =
        openness * 0.9 +
        forward * 1.15 +
        runBonus +
        backPenalty +
        pingPongPenalty -
        d * 0.24;
      if (score > bestScore) {
        bestScore = score;
        best = m;
      }
    }
    return best;
  }

  private clampPlayerToWorld(p: Player): void {
    p.x = clamp(p.x, PITCH_LEFT - 56, PITCH_RIGHT + 56);
    p.y = clamp(p.y, PITCH_TOP - 50, PITCH_BOTTOM + 50);
  }

  private resolvePlayerCollisions(): void {
    const minDist = PLAYER_RADIUS * 2;
    for (let i = 0; i < this.players.length; i++) {
      for (let j = i + 1; j < this.players.length; j++) {
        const a = this.players[i];
        const b = this.players[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d > 0.01 && d < minDist) {
          const push = (minDist - d) * 0.5;
          const nx = dx / d;
          const ny = dy / d;
          a.x -= nx * push;
          a.y -= ny * push;
          b.x += nx * push;
          b.y += ny * push;
        }
      }
    }
  }

  private checkBallPickupsAndTackles(): void {
    const owner = this.getOwner();

    // Check active tackles hitting opponent ball carrier OR loose ground ball
    for (const p of this.players) {
      if (p.tackleTimer <= 0 || p.stunTimer > 0) continue;
      const reach = p.tackleType === 'SLIDE' ? 44 : 38;
      if (dist(p.x, p.y, this.ball.x, this.ball.y) < reach && this.ball.z <= 28) {
        if (owner && owner.side !== p.side) {
          // Successful clean tackle dispossession!
          this.setBallOwner(p);
          p.tackleTimer = 0;
          p.tackleType = 'NONE';
          p.kickCooldown = 0.2;
          owner.stunTimer = 0.52;
          owner.vx = p.tackleDirX * 160;
          owner.vy = p.tackleDirY * 160;
          this.stats[p.side].tackles += 1;
          this.shakeAmount = Math.max(this.shakeAmount, 5.8);
          soccerAudio.playKick(0.42);
          this.emitNetEvent({ kind: 'KICK', power: 0.42 });
          this.spawnTurfBurst(this.ball.x, this.ball.y, 14, '#588c44');
          this.spawnShockwave(this.ball.x, this.ball.y, 52, 'rgba(163, 230, 53, 0.7)', 2.6);
          if (this.phase === 'PLAYING' && (p.side === 'home' || this.config.mode === '2P')) {
            this.showNotice('깔끔한 태클!', 0.9);
          }
          return;
        } else if (!owner && p.kickCooldown <= 0) {
          // Crisp tackle lunge wins a loose ball!
          this.setBallOwner(p);
          p.tackleTimer = 0;
          p.tackleType = 'NONE';
          p.kickCooldown = 0.18;
          this.spawnTurfBurst(this.ball.x, this.ball.y, 8, '#588c44');
          return;
        }
      }
    }

    // If ball is owned, smoothly attach ahead of owner's feet (FIFA dribble magnet!)
    if (owner) {
      const offset = owner.isSprinting ? SPRINT_DRIBBLE_OFFSET : DRIBBLE_OFFSET;
      const bob = Math.sin(owner.stridePhase * 2) * (owner.isSprinting ? 2.5 : 1.2);
      const targetX = owner.x + Math.cos(owner.angle) * (offset + bob);
      const targetY = owner.y + Math.sin(owner.angle) * (offset + bob);
      this.ball.x = lerp(this.ball.x, targetX, 0.58);
      this.ball.y = lerp(this.ball.y, targetY, 0.58);
      this.ball.z = Math.max(0, lerp(this.ball.z, 0, 0.5));
      this.ball.vx = owner.vx;
      this.ball.vy = owner.vy;
      this.ball.vz = 0;
      this.ball.rollAngle += Math.hypot(owner.vx, owner.vy) * 0.0018;
      return;
    }

    // Gentle magnetic trap assist so crisp ground passes stick smoothly to intended receiver!
    if (this.ball.passTargetId && !this.ball.shotActive && this.ball.z <= 28) {
      const receiver = this.getPlayer(this.ball.passTargetId);
      if (receiver && receiver.stunTimer <= 0) {
        const rd = dist(receiver.x, receiver.y, this.ball.x, this.ball.y);
        if (rd < 74 && rd > 6) {
          const pull = 0.22;
          this.ball.x = lerp(this.ball.x, receiver.x, pull);
          this.ball.y = lerp(this.ball.y, receiver.y, pull);
          this.ball.vx *= 0.92;
          this.ball.vy *= 0.92;
        }
      }
    }

    // Loose ball: check AI aerial headers, then pickup / balanced GK save!
    if (!this.ball.shotActive && this.ball.z >= 16 && this.ball.z <= 82) {
      for (const p of this.players) {
        if (p.index === 0 || p.kickCooldown > 0 || p.stunTimer > 0) continue;
        const isHumanCtrl =
          this.phase === 'PLAYING' &&
          ((p.side === 'home' && p.id === this.homeControlId) ||
            (p.side === 'away' && this.config.mode === '2P' && p.id === this.awayControlId));
        if (isHumanCtrl) continue;
        const d = dist(p.x, p.y, this.ball.x, this.ball.y);
        const reach = p.id === this.ball.passTargetId ? 48 : 36;
        if (d < reach) {
          const oppGoalX = this.getOpponentGoalX(p.side);
          const ownGoalX = this.getOwnGoalX(p.side);
          if (Math.hypot(oppGoalX - p.x, PITCH_CENTER_Y - p.y) < 350 && this.ball.passTargetId === p.id) {
            this.tryHeader(p, 'SHOT', createEmptyInput(), 0.72);
            return;
          }
          if (
            this.ball.lastTouchSide !== p.side &&
            Math.hypot(ownGoalX - p.x, PITCH_CENTER_Y - p.y) < 300 &&
            Math.random() < 0.08
          ) {
            this.tryHeader(p, 'CLEAR', createEmptyInput(), 0.75);
            return;
          }
        }
      }
    }

    for (const p of this.players) {
      if (p.kickCooldown > 0 || p.stunTimer > 0) continue;
      const d = dist(p.x, p.y, this.ball.x, this.ball.y);
      const isGK = p.index === 0;
      const isIntendedTarget = p.id === this.ball.passTargetId;
      const ballSpd = Math.hypot(this.ball.vx, this.ball.vy);
      // Balanced GK hitbox: slightly sharper saves while corner rockets & headers still beat keeper!
      const catchRadius = isGK
        ? GK_RADIUS + BALL_RADIUS + (p.diveTimer > 0 ? 12 : 6)
        : PLAYER_RADIUS + BALL_RADIUS + (isIntendedTarget ? 11 : 5);
      const maxHeight = isGK ? (this.ball.shotActive && ballSpd > 850 ? 40 : 49) : 28;

      if (d < catchRadius && this.ball.z <= maxHeight) {
        if (isIntendedTarget && !isGK) {
          this.spawnTurfBurst(this.ball.x, this.ball.y, 4, '#e2e8f0');
        }
        if (isGK && this.ball.shotActive && ballSpd > 380) {
          // Dramatic GK deflection save with exciting rebound chance!
          const attDir = this.getAttackDir(p.side);
          this.ball.vx = attDir * (140 + Math.random() * 140);
          this.ball.vy = (this.ball.y >= p.y ? 1 : -1) * (160 + Math.random() * 150);
          this.ball.vz = 140;
          this.ball.shotActive = false;
          this.ball.isFinesseShot = false;
          this.ball.lastTouchSide = p.side;
          this.ball.lastTouchPlayerId = p.id;
          p.kickCooldown = 0.45;
          p.flashTimer = 0.3;
          this.stats[p.side].saves += 1;
          this.shakeAmount = Math.max(this.shakeAmount, 6.5);
          soccerAudio.playSave();
          this.emitNetEvent({ kind: 'SAVE' });
          this.spawnTurfBurst(this.ball.x, this.ball.y, 12, '#f8fafc');
          this.spawnShockwave(this.ball.x, this.ball.y, 54, 'rgba(56, 189, 248, 0.72)', 2.5);
          this.showNotice(`${p.spec.name} 슈퍼 세이브!`, 1.15);
          return;
        }
        this.setBallOwner(p);
        p.kickCooldown = 0.14;
        return;
      }
    }
  }

  private updateBallPhysics(dt: number, insideGoalOnly: boolean): void {
    const b = this.ball;

    // Track shot flight age (used for realistic GK reaction delay!)
    if (b.shotActive) {
      b.shotAge = (b.shotAge ?? 0) + dt;
    } else {
      b.shotAge = 0;
    }

    // Record vibrant motion trail for shots & lofted passes (client only)
    const speed = Math.hypot(b.vx, b.vy);
    if (!this.recordNetEvents && !b.ownerId && (speed > 400 || b.z > 18)) {
      const trailColor = b.isFinesseShot
        ? '#fde047'
        : b.shotActive
        ? '#ffffff'
        : '#e2e8f0';
      b.trail.push({
        x: b.x,
        y: b.y,
        z: b.z,
        alpha: b.shotActive ? 0.85 : 0.4,
        color: trailColor,
      });
      if (b.trail.length > (b.shotActive ? 14 : 9)) b.trail.shift();
    }
    for (let i = b.trail.length - 1; i >= 0; i--) {
      b.trail[i].alpha -= dt * (b.shotActive ? 2.6 : 3.4);
      if (b.trail[i].alpha <= 0) b.trail.splice(i, 1);
    }

    if (b.ownerId) return;

    // Magnus curve force (spin bends velocity laterally!)
    if (Math.abs(b.spin) > 0.05 && speed > 140) {
      const curveAccel = b.spin * 115;
      const nx = -b.vy / speed;
      const ny = b.vx / speed;
      b.vx += nx * curveAccel * dt;
      b.vy += ny * curveAccel * dt;
      b.spin *= Math.pow(0.975, dt * 60);
    }

    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    b.vz -= GRAVITY * dt;

    if (b.z <= 0) {
      b.z = 0;
      if (Math.abs(b.vz) > 90) {
        const bp = Math.min(1, Math.abs(b.vz) / 480);
        soccerAudio.playBounce(bp);
        this.emitNetEvent({ kind: 'BOUNCE', power: bp });
        b.vz = -b.vz * BALL_BOUNCE_RESTITUTION;
      } else {
        b.vz = 0;
      }
      b.vx *= Math.pow(BALL_GROUND_FRICTION, dt * 60);
      b.vy *= Math.pow(BALL_GROUND_FRICTION, dt * 60);
    } else {
      b.vx *= Math.pow(BALL_AIR_DRAG, dt * 60);
      b.vy *= Math.pow(BALL_AIR_DRAG, dt * 60);
    }

    b.rollAngle += speed * dt * 0.045;

    // Goalposts & Crossbars collision
    this.handleGoalpostCollisions();

    // If inside net after goal celebration, bounce gently inside the net box
    if (insideGoalOnly) {
      this.containBallInNet();
      return;
    }

    // Check Goals!
    const inGoalMouthY = b.y > GOAL_TOP + 2 && b.y < GOAL_BOTTOM - 2;
    const underCrossbar = b.z < GOAL_HEIGHT_Z;

    if (b.x < PITCH_LEFT - BALL_RADIUS * 0.4 && inGoalMouthY && underCrossbar) {
      if (this.phase === 'TITLE') {
        this.rippleNet('left', b.y, b.vx);
        this.setupKickoff('home');
        this.phase = 'TITLE';
        this.ball.vx = 180;
        this.ball.vy = -50;
      } else {
        // Right-attacking team scored on left goal!
        const scoringSide: Side = this.half === 1 ? 'away' : 'home';
        this.triggerGoal(scoringSide, 'left');
      }
      return;
    }
    if (b.x > PITCH_RIGHT + BALL_RADIUS * 0.4 && inGoalMouthY && underCrossbar) {
      if (this.phase === 'TITLE') {
        this.rippleNet('right', b.y, b.vx);
        this.setupKickoff('away');
        this.phase = 'TITLE';
        this.ball.vx = -180;
        this.ball.vy = 50;
      } else {
        const scoringSide: Side = this.half === 1 ? 'home' : 'away';
        this.triggerGoal(scoringSide, 'right');
      }
      return;
    }

    // Out of bounds handling
    if (this.phase === 'TITLE') {
      // Attract mode gently bounces inside pitch
      if (b.x < PITCH_LEFT + 10) {
        b.x = PITCH_LEFT + 10;
        b.vx = Math.abs(b.vx) * 0.78;
      } else if (b.x > PITCH_RIGHT - 10) {
        b.x = PITCH_RIGHT - 10;
        b.vx = -Math.abs(b.vx) * 0.78;
      }
      if (b.y < PITCH_TOP + 10) {
        b.y = PITCH_TOP + 10;
        b.vy = Math.abs(b.vy) * 0.78;
      } else if (b.y > PITCH_BOTTOM - 10) {
        b.y = PITCH_BOTTOM - 10;
        b.vy = -Math.abs(b.vy) * 0.78;
      }
      return;
    }

    // Touchlines -> Throw-in
    if (b.y < PITCH_TOP - 8 || b.y > PITCH_BOTTOM + 8) {
      const awardSide: Side = b.lastTouchSide === 'home' ? 'away' : 'home';
      const throwY = b.y < PITCH_TOP ? PITCH_TOP + 4 : PITCH_BOTTOM - 4;
      const throwX = clamp(b.x, PITCH_LEFT + 60, PITCH_RIGHT - 60);
      this.startSetPiece('THROW_IN', awardSide, throwX, throwY);
      return;
    }

    // Goal lines -> Corner or Goal kick
    if (b.x < PITCH_LEFT - 10 || b.x > PITCH_RIGHT + 10) {
      const crossedLeft = b.x < PITCH_LEFT;
      const defendingSide: Side =
        (crossedLeft && this.half === 1) || (!crossedLeft && this.half === 2)
          ? 'home'
          : 'away';
      const attackingSide: Side = defendingSide === 'home' ? 'away' : 'home';

      if (b.lastTouchSide === defendingSide) {
        // Corner kick!
        const cx = crossedLeft ? PITCH_LEFT + 12 : PITCH_RIGHT - 12;
        const cy = b.y < PITCH_CENTER_Y ? PITCH_TOP + 12 : PITCH_BOTTOM - 12;
        this.stats[attackingSide].corners += 1;
        this.startSetPiece('CORNER', attackingSide, cx, cy);
      } else {
        // Goal kick!
        const gx = crossedLeft ? PITCH_LEFT + 66 : PITCH_RIGHT - 66;
        this.startSetPiece('GOAL_KICK', defendingSide, gx, PITCH_CENTER_Y);
      }
    }
  }

  private handleGoalpostCollisions(): void {
    const b = this.ball;
    const posts = [
      { x: PITCH_LEFT, y: GOAL_TOP },
      { x: PITCH_LEFT, y: GOAL_BOTTOM },
      { x: PITCH_RIGHT, y: GOAL_TOP },
      { x: PITCH_RIGHT, y: GOAL_BOTTOM },
    ];
    for (const post of posts) {
      if (b.z > GOAL_HEIGHT_Z + 8) continue;
      const dx = b.x - post.x;
      const dy = b.y - post.y;
      const d = Math.hypot(dx, dy);
      const minD = POST_RADIUS + BALL_RADIUS;
      if (d < minD && d > 0.01) {
        const nx = dx / d;
        const ny = dy / d;
        b.x = post.x + nx * minD;
        b.y = post.y + ny * minD;
        const dot = b.vx * nx + b.vy * ny;
        if (dot < 0) {
          b.vx = (b.vx - 2 * dot * nx) * 0.78;
          b.vy = (b.vy - 2 * dot * ny) * 0.78;
          this.shakeAmount = 10;
          this.timeScale = 0.45;
          soccerAudio.playPostClang();
          this.emitNetEvent({ kind: 'POST' });
          this.spawnTurfBurst(post.x, post.y, 16, '#fef08a');
          this.spawnShockwave(post.x, post.y, 75, 'rgba(254, 240, 138, 0.9)', 3.5);
          this.showNotice('골대 강타!', 1.15);
        }
      }
    }

    // Crossbar graze bounce
    const onLeftLine = Math.abs(b.x - PITCH_LEFT) < 10;
    const onRightLine = Math.abs(b.x - PITCH_RIGHT) < 10;
    if ((onLeftLine || onRightLine) && b.y > GOAL_TOP && b.y < GOAL_BOTTOM) {
      if (Math.abs(b.z - GOAL_HEIGHT_Z) < 10) {
        b.vx = -b.vx * 0.65;
        b.vz = Math.abs(b.vz) * 0.45 + 70;
        this.shakeAmount = 9.5;
        this.timeScale = 0.45;
        soccerAudio.playPostClang();
        this.emitNetEvent({ kind: 'POST' });
        this.spawnTurfBurst(b.x, b.y, 14, '#fef08a');
        this.spawnShockwave(b.x, b.y, 75, 'rgba(254, 240, 138, 0.9)', 3.5);
        this.showNotice('크로스바 강타!', 1.15);
      }
    }
  }

  private containBallInNet(): void {
    const b = this.ball;
    if (b.x < PITCH_LEFT - GOAL_DEPTH + 10) {
      b.x = PITCH_LEFT - GOAL_DEPTH + 10;
      b.vx = Math.abs(b.vx) * 0.2;
      this.rippleNet('left', b.y, -260);
    }
    if (b.x > PITCH_RIGHT + GOAL_DEPTH - 10) {
      b.x = PITCH_RIGHT + GOAL_DEPTH - 10;
      b.vx = -Math.abs(b.vx) * 0.2;
      this.rippleNet('right', b.y, 260);
    }
    if (b.x < PITCH_LEFT || b.x > PITCH_RIGHT) {
      b.y = clamp(b.y, GOAL_TOP + 8, GOAL_BOTTOM - 8);
      b.vx *= 0.9;
      b.vy *= 0.88;
    }
  }

  private rippleNet(side: 'left' | 'right', hitY: number, velX: number): void {
    const nodes = side === 'left' ? this.leftNet : this.rightNet;
    const ny = clamp((hitY - GOAL_TOP) / GOAL_WIDTH, 0, 1);
    const hitRow = ny * 6;
    const dir = side === 'left' ? -1 : 1;
    const force = clamp(Math.abs(velX) * 0.045, 6, 26);

    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 4; c++) {
        const idx = r * 4 + c;
        const falloff = Math.max(0, 1 - Math.abs(r - hitRow) * 0.35);
        const depthFactor = c / 3;
        nodes[idx].vx += dir * force * falloff * (0.4 + depthFactor * 0.9);
        nodes[idx].vy += (r - hitRow) * 1.4 * falloff;
      }
    }
  }

  private updateNets(dt: number): void {
    const updateOne = (nodes: NetNode[]) => {
      for (const n of nodes) {
        // Spring return force + damping
        n.vx += (-n.ox * 28 - n.vx * 6.5) * dt;
        n.vy += (-n.oy * 28 - n.vy * 6.5) * dt;
        n.ox += n.vx * dt * 5;
        n.oy += n.vy * dt * 5;
        n.ox = clamp(n.ox, -28, 28);
        n.oy = clamp(n.oy, -20, 20);
      }
    };
    updateOne(this.leftNet);
    updateOne(this.rightNet);
  }

  private triggerGoal(scoringSide: Side, netSide: 'left' | 'right'): void {
    if (this.phase === 'GOAL') return;
    this.rippleNet(netSide, this.ball.y, this.ball.vx);
    soccerAudio.playNetSwish();
    soccerAudio.playGoalRoar();
    soccerAudio.setCrowdExcitement(1);

    this.phase = 'GOAL';
    this.phaseTimer = 2.25;
    this.timeScale = 0.42;
    this.goalFlash = 0.85;
    this.shakeAmount = 12;

    if (scoringSide === 'home') {
      this.homeScore += 1;
      this.stats.home.goals += 1;
      this.kickoffSide = 'away';
    } else {
      this.awayScore += 1;
      this.stats.away.goals += 1;
      this.kickoffSide = 'home';
    }

    const scorer = this.getPlayer(this.ball.lastTouchPlayerId);
    const isOwnGoal = scorer ? scorer.side !== scoringSide : false;
    const team = scoringSide === 'home' ? this.homeTeam : this.awayTeam;
    const fallbackPlayer = team.players[6];

    const event: GoalEvent = {
      side: scoringSide,
      scorerName: isOwnGoal ? `${scorer?.spec.name ?? ''} (자책골)` : scorer?.spec.name ?? fallbackPlayer.name,
      scorerNumber: isOwnGoal ? scorer?.spec.number ?? 0 : scorer?.spec.number ?? fallbackPlayer.number,
      minute: this.getMatchMinute(),
      homeScore: this.homeScore,
      awayScore: this.awayScore,
      isOwnGoal,
    };
    this.goalBanner = event;
    this.goalLog.push(event);

    // Goal shockwave + stadium camera flashes + confetti explosion!
    const teamColors = [team.primary, team.secondary, '#fbbf24', '#ffffff'];
    const cx = netSide === 'left' ? PITCH_LEFT - 10 : PITCH_RIGHT + 10;
    this.spawnShockwave(cx, this.ball.y, 165, team.primary, 5);
    this.spawnShockwave(cx, this.ball.y, 110, '#fbbf24', 3.5);
    for (let f = 0; f < 22; f++) {
      const topSide = Math.random() > 0.5;
      this.cameraFlashes.push({
        x: PITCH_LEFT + Math.random() * PITCH_WIDTH,
        y: topSide ? 25 + Math.random() * 55 : WORLD_HEIGHT - 80 + Math.random() * 55,
        life: -Math.random() * 0.9,
        maxLife: 0.22 + Math.random() * 0.16,
      });
    }
    for (let i = 0; i < 95; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 90 + Math.random() * 380;
      this.particles.push({
        x: cx,
        y: this.ball.y,
        z: 10 + Math.random() * 28,
        vx: Math.cos(ang) * spd * 0.72 + (netSide === 'left' ? 140 : -140),
        vy: Math.sin(ang) * spd,
        vz: 200 + Math.random() * 290,
        size: 5 + Math.random() * 6,
        color: teamColors[i % teamColors.length],
        alpha: 1,
        life: 0,
        maxLife: 1.5 + Math.random() * 1.2,
        gravity: 340,
        kind: 'CONFETTI',
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 16,
      });
    }
  }

  private updatePlayersDuringGoal(dt: number): void {
    const scoringSide = this.goalBanner?.side;
    for (const p of this.players) {
      if (p.side === scoringSide && p.index !== 0) {
        // Run toward scorer celebrating
        const target = this.getPlayer(this.ball.lastTouchPlayerId) ?? p;
        const dx = target.x - p.x;
        const dy = target.y - p.y;
        const d = Math.hypot(dx, dy);
        if (d > 48) {
          p.vx = lerp(p.vx, (dx / d) * 180, dt * 6);
          p.vy = lerp(p.vy, (dy / d) * 180, dt * 6);
        } else {
          p.vx *= 0.85;
          p.vy *= 0.85;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.stridePhase += (Math.hypot(p.vx, p.vy) / 32) * dt;
      } else {
        p.vx *= 0.9;
        p.vy *= 0.9;
      }
    }
  }

  private startSetPiece(kind: 'THROW_IN' | 'CORNER' | 'GOAL_KICK', side: Side, x: number, y: number): void {
    this.phase = 'SET_PIECE';
    this.resetCharge(this.charge1);
    this.resetCharge(this.charge2);

    const taker =
      kind === 'GOAL_KICK'
        ? this.players.find((p) => p.side === side && p.index === 0)!
        : this.findClosestOutfield(side, x, y) ?? this.players.find((p) => p.side === side && p.index === 6)!;

    // Position taker and clear opponents away
    this.setBallOwner(null);
    this.ball.x = x;
    this.ball.y = y;
    this.ball.z = 0;
    this.ball.vx = 0;
    this.ball.vy = 0;
    this.ball.vz = 0;
    this.ball.spin = 0;
    this.ball.shotActive = false;

    taker.x = x + (side === 'home' ? -10 : 10);
    taker.y = y + (y < PITCH_CENTER_Y ? -14 : 14);
    taker.vx = 0;
    taker.vy = 0;

    if (side === 'home' && taker.index !== 0) this.homeControlId = taker.id;
    else if (side === 'away' && this.config.mode === '2P' && taker.index !== 0) this.awayControlId = taker.id;

    // Push opponents back slightly
    for (const o of this.players) {
      if (o.side === side) continue;
      const d = dist(o.x, o.y, x, y);
      if (d < 120) {
        const ang = Math.atan2(o.y - y, o.x - x);
        o.x = clamp(x + Math.cos(ang) * 130, PITCH_LEFT + 30, PITCH_RIGHT - 30);
        o.y = clamp(y + Math.sin(ang) * 130, PITCH_TOP + 30, PITCH_BOTTOM - 30);
      }
      o.vx = 0;
      o.vy = 0;
    }

    const attDir = this.getAttackDir(side);
    const defaultAngle =
      kind === 'CORNER'
        ? Math.atan2(PITCH_CENTER_Y - y, (x < PITCH_CENTER_X ? PITCH_LEFT + 140 : PITCH_RIGHT - 140) - x)
        : kind === 'GOAL_KICK'
        ? attDir === 1 ? 0 : Math.PI
        : Math.atan2(PITCH_CENTER_Y - y, 0);

    this.setPiece = {
      kind,
      side,
      x,
      y,
      timer: kind === 'GOAL_KICK' ? 1.1 : 1.5,
      takerId: taker.id,
      aimAngle: defaultAngle,
      power: 0.65,
    };

    const label =
      kind === 'THROW_IN' ? '스로인' : kind === 'CORNER' ? '코너킥' : '골킥';
    this.showNotice(label, 1.3);
    soccerAudio.playWhistle('SHORT');
    this.emitNetEvent({ kind: 'WHISTLE', whistle: 'SHORT' });
  }

  private updateSetPiece(dt: number): void {
    const sp = this.setPiece;
    if (!sp) {
      this.phase = 'PLAYING';
      return;
    }

    const isHuman =
      sp.side === 'home' || (sp.side === 'away' && this.config.mode === '2P');
    const inp = sp.side === 'home' ? this.input1 : this.input2;
    const prev = sp.side === 'home' ? this.prevInput1 : this.prevInput2;

    if (isHuman) {
      const mx = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
      const my = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
      if (mx !== 0 || my !== 0) {
        sp.aimAngle = Math.atan2(my, mx);
      }
      const fire =
        (inp.pass && !prev.pass) ||
        (inp.loft && !prev.loft) ||
        (inp.shoot && !prev.shoot) ||
        (inp.through && !prev.through);
      sp.timer -= dt * 0.4; // generous aim time
      if (fire || sp.timer <= -1.2) {
        this.executeSetPieceKick(sp, inp.loft || sp.kind === 'CORNER' || sp.kind === 'GOAL_KICK');
      }
    } else {
      sp.timer -= dt;
      if (sp.timer <= 0) {
        this.executeSetPieceKick(sp, sp.kind === 'CORNER' || sp.kind === 'GOAL_KICK');
      }
    }
  }

  public skipSetPiece(): void {
    if (this.phase === 'SET_PIECE' && this.setPiece) {
      this.executeSetPieceKick(
        this.setPiece,
        this.setPiece.kind === 'CORNER' || this.setPiece.kind === 'GOAL_KICK'
      );
    }
  }

  private executeSetPieceKick(sp: SetPieceState, loft: boolean): void {
    const taker = this.getPlayer(sp.takerId);
    const speed = sp.kind === 'GOAL_KICK' ? 680 : sp.kind === 'CORNER' ? 620 : 520;
    const vz = loft ? (sp.kind === 'CORNER' ? 350 : 320) : 130;

    this.ball.x = sp.x;
    this.ball.y = sp.y;
    this.ball.z = sp.kind === 'THROW_IN' ? 22 : 4;
    this.ball.vx = Math.cos(sp.aimAngle) * speed;
    this.ball.vy = Math.sin(sp.aimAngle) * speed;
    this.ball.vz = vz;
    this.ball.spin = sp.kind === 'CORNER' ? (sp.y < PITCH_CENTER_Y ? 2.4 : -2.4) : 0;
    this.ball.lastTouchSide = sp.side;
    this.ball.lastTouchPlayerId = sp.takerId;
    if (taker) {
      taker.kickCooldown = 0.35;
      taker.angle = sp.aimAngle;
    }
    this.setPiece = null;
    this.phase = 'PLAYING';
    const kp = sp.kind === 'THROW_IN' ? 0.35 : 0.72;
    soccerAudio.playKick(kp);
    this.emitNetEvent({ kind: 'KICK', power: kp });
  }

  // ===== PENALTY SHOOTOUT =====
  private updatePenalties(dt: number): void {
    const pk = this.penalty;
    if (!pk) return;

    const isHumanHome = pk.turnSide === 'home';
    const isHumanAway = pk.turnSide === 'away' && this.config.mode === '2P';
    const inp = pk.turnSide === 'home' ? this.input1 : this.input2;
    const prev = pk.turnSide === 'home' ? this.prevInput1 : this.prevInput2;
    const keeperInp = pk.turnSide === 'home' ? this.input2 : this.input1;

    const goalX = PITCH_RIGHT;
    const spotX = goalX - PENALTY_SPOT_DIST;
    const kicker = this.players.find((p) => p.side === pk.turnSide && p.index === 6);
    const keeper = this.players.find((p) => p.side !== pk.turnSide && p.index === 0);

    if (pk.subPhase === 'AIM') {
      if (isHumanHome || isHumanAway) {
        // Sweep aiming crosshair left/right (or up/down on pitch) smoothly
        pk.aimX += pk.aimDir * dt * 1.45;
        if (pk.aimX >= 1) {
          pk.aimX = 1;
          pk.aimDir = -1;
        } else if (pk.aimX <= -1) {
          pk.aimX = -1;
          pk.aimDir = 1;
        }
        // Allow manual steer too
        if (inp.up) pk.aimX = clamp(pk.aimX - dt * 2.2, -1, 1);
        if (inp.down) pk.aimX = clamp(pk.aimX + dt * 2.2, -1, 1);

        const shoot =
          (inp.shoot && !prev.shoot) ||
          (inp.pass && !prev.pass) ||
          (inp.loft && !prev.loft);
        if (shoot) {
          pk.subPhase = 'RUNUP';
          pk.timer = 0.42;
          pk.awaitingInput = false;
          // AI keeper decides dive direction
          if (this.config.mode === '1P') {
            pk.keeperChoiceX = (Math.floor(Math.random() * 3) - 1) * 0.78;
          } else {
            pk.keeperChoiceX = keeperInp.up ? -0.8 : keeperInp.down ? 0.8 : 0;
          }
        }
      } else {
        // AI kicking against player GK! Player chooses dive direction (Up/Down)
        pk.timer += dt;
        pk.keeperChoiceX = this.input1.up ? -0.8 : this.input1.down ? 0.8 : pk.keeperChoiceX;
        if (pk.timer >= 1.35) {
          pk.aimX = (Math.floor(Math.random() * 3) - 1) * 0.76 + (Math.random() - 0.5) * 0.25;
          pk.aimX = clamp(pk.aimX, -0.92, 0.92);
          pk.subPhase = 'RUNUP';
          pk.timer = 0.42;
          pk.awaitingInput = false;
        }
      }
      return;
    }

    if (pk.subPhase === 'RUNUP') {
      pk.timer -= dt;
      if (kicker) {
        kicker.x = lerp(kicker.x, spotX - 16, dt * 11);
        kicker.stridePhase += dt * 14;
      }
      if (pk.timer <= 0) {
        pk.subPhase = 'FLIGHT';
        pk.timer = 0.78;
        const targetY = PITCH_CENTER_Y + pk.aimX * (GOAL_WIDTH * 0.44);
        const dx = goalX - spotX;
        const dy = targetY - PITCH_CENTER_Y;
        const d = Math.hypot(dx, dy);
        this.ball.vx = (dx / d) * 690;
        this.ball.vy = (dy / d) * 690;
        this.ball.vz = 155;
        this.ball.shotActive = true;
        soccerAudio.playKick(0.85);
        this.emitNetEvent({ kind: 'KICK', power: 0.85 });

        if (keeper) {
          keeper.diveTimer = 0.6;
          keeper.diveDirY = pk.keeperChoiceX > 0.15 ? 1 : pk.keeperChoiceX < -0.15 ? -1 : 0;
        }
      }
      return;
    }

    if (pk.subPhase === 'FLIGHT') {
      pk.timer -= dt;
      this.ball.x += this.ball.vx * dt;
      this.ball.y += this.ball.vy * dt;
      this.ball.z = Math.max(0, this.ball.z + this.ball.vz * dt);
      this.ball.vz -= GRAVITY * 0.65 * dt;

      if (keeper) {
        const diveTargetY = PITCH_CENTER_Y + pk.keeperChoiceX * (GOAL_WIDTH * 0.42);
        keeper.y = lerp(keeper.y, diveTargetY, dt * 9.5);
      }

      if (this.ball.x >= goalX - 16 && pk.lastResult === null) {
        const keeperMatch = keeper && Math.abs(keeper.y - this.ball.y) < 23;
        if (keeperMatch) {
          pk.lastResult = 'SAVE';
          this.ball.vx = -220;
          this.ball.vy = (Math.random() - 0.5) * 260;
          this.shakeAmount = 8;
          soccerAudio.playSave();
          this.emitNetEvent({ kind: 'SAVE' });
          this.spawnShockwave(this.ball.x, this.ball.y, 58, '#38bdf8', 3);
          this.showNotice('선방!', 1.2);
        } else {
          pk.lastResult = 'GOAL';
          this.rippleNet('right', this.ball.y, 560);
          soccerAudio.playNetSwish();
          soccerAudio.playGoalRoar();
          this.emitNetEvent({ kind: 'NET', y: this.ball.y });
          this.shakeAmount = 10;
          this.goalFlash = 0.65;
          this.spawnShockwave(goalX, this.ball.y, 130, '#a3e635', 4);
          this.showNotice('골!', 1.2);
        }
      }

      if (pk.timer <= 0) {
        const res = pk.lastResult === 'GOAL' ? 'GOAL' : 'MISS';
        if (pk.turnSide === 'home') pk.homeResults.push(res);
        else pk.awayResults.push(res);
        pk.subPhase = 'RESULT';
        pk.timer = 1.1;
      }
      return;
    }

    if (pk.subPhase === 'RESULT') {
      pk.timer -= dt;
      if (pk.timer <= 0) {
        const hGoals = pk.homeResults.filter((r) => r === 'GOAL').length;
        const aGoals = pk.awayResults.filter((r) => r === 'GOAL').length;
        const hTaken = pk.homeResults.length;
        const aTaken = pk.awayResults.length;
        const hLeft = 5 - hTaken;
        const aLeft = 5 - aTaken;

        const decidedEarly =
          (hTaken <= 5 && aTaken <= 5 && (hGoals > aGoals + aLeft || aGoals > hGoals + hLeft));
        const decidedAfter5 = hTaken >= 5 && aTaken === hTaken && hGoals !== aGoals;

        if (decidedEarly || decidedAfter5) {
          this.winner = hGoals > aGoals ? 'home' : 'away';
          this.phase = 'GAME_OVER';
          soccerAudio.playWhistle('LONG');
          this.emitNetEvent({ kind: 'WHISTLE', whistle: 'LONG' });
          if (this.onMatchEnd) {
            this.onMatchEnd({
              homeScore: this.homeScore,
              awayScore: this.awayScore,
              pkHome: hGoals,
              pkAway: aGoals,
              winner: this.winner,
            });
          }
          return;
        }

        // Next turn
        if (pk.turnSide === 'home') {
          pk.turnSide = 'away';
        } else {
          pk.turnSide = 'home';
          pk.round += 1;
        }
        pk.lastResult = null;
        pk.subPhase = 'AIM';
        pk.timer = 0;
        pk.awaitingInput = pk.turnSide === 'home' || this.config.mode === '2P';
        pk.keeperChoiceX = 0;
        this.setupPenaltyPositions(pk.turnSide);
      }
    }
  }

  private updateCamera(realDt: number): void {
    if (this.phase === 'PENALTIES') {
      this.camX = lerp(this.camX, PITCH_RIGHT - 180, realDt * 4.5);
      this.camY = lerp(this.camY, PITCH_CENTER_Y, realDt * 4.5);
      this.camZoom = lerp(this.camZoom, 1.24, realDt * 4);
      return;
    }

    const lookAheadX = this.ball.vx * 0.22;
    const lookAheadY = this.ball.vy * 0.14;
    const targetX = clamp(this.ball.x + lookAheadX, PITCH_LEFT + 300, PITCH_RIGHT - 300);
    const targetY = clamp(this.ball.y + lookAheadY, PITCH_TOP + 220, PITCH_BOTTOM - 220);
    this.camX = lerp(this.camX, targetX, Math.min(1, realDt * 4.8));
    this.camY = lerp(this.camY, targetY, Math.min(1, realDt * 4.8));

    // Subtle broadcast zoom-in near either penalty box!
    const nearBox =
      this.ball.x < PITCH_LEFT + PENALTY_BOX_W + 90 ||
      this.ball.x > PITCH_RIGHT - PENALTY_BOX_W - 90;
    const targetZoom = this.phase === 'GOAL' ? 1.16 : nearBox ? 1.07 : 1.0;
    this.camZoom = lerp(this.camZoom, targetZoom, Math.min(1, realDt * 2.2));
  }

  private spawnTurfBurst(x: number, y: number, count: number, color: string): void {
    if (this.recordNetEvents) {
      if (count >= 4) {
        this.emitNetEvent({ kind: 'TURF', x: Math.round(x), y: Math.round(y), count, color });
      }
      return;
    }
    if (this.particles.length >= 180) return;
    const n = Math.min(count, 180 - this.particles.length);
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 40 + Math.random() * 110;
      this.particles.push({
        x,
        y,
        z: 1,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        vz: 70 + Math.random() * 90,
        size: 2.5 + Math.random() * 2.5,
        color,
        alpha: 0.9,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.22,
        gravity: 420,
        kind: 'TURF',
        rot: 0,
        vrot: 0,
      });
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += dt;
      if (pt.life >= pt.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.z = Math.max(0, pt.z + pt.vz * dt);
      pt.vz -= pt.gravity * dt;
      pt.rot += pt.vrot * dt;
      if (pt.z <= 0) {
        pt.vx *= 0.85;
        pt.vy *= 0.85;
        pt.vz *= -0.35;
      }
      pt.alpha = 1 - pt.life / pt.maxLife;
    }
  }

  private spawnShockwave(
    x: number,
    y: number,
    maxRadius: number,
    color: string,
    lineWidth: number
  ): void {
    if (this.recordNetEvents) {
      this.emitNetEvent({
        kind: 'SHOCKWAVE',
        x: Math.round(x),
        y: Math.round(y),
        radius: maxRadius,
        color,
      });
      return;
    }
    if (this.shockwaves.length >= 24) this.shockwaves.shift();
    this.shockwaves.push({
      x,
      y,
      radius: 8,
      maxRadius,
      alpha: 0.95,
      color,
      lineWidth,
    });
  }

  private updateFX(dt: number): void {
    // Expand and fade shockwave rings
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.radius += (sw.maxRadius - sw.radius) * Math.min(1, dt * 11) + dt * 45;
      sw.alpha -= dt * 2.4;
      if (sw.alpha <= 0 || sw.radius >= sw.maxRadius) {
        this.shockwaves.splice(i, 1);
      }
    }

    // Gently fade grass skid marks
    for (let i = this.turfMarks.length - 1; i >= 0; i--) {
      this.turfMarks[i].alpha -= dt * 0.035;
      if (this.turfMarks[i].alpha <= 0) {
        this.turfMarks.splice(i, 1);
      }
    }

    // Random ambient stadium camera flashes (client only, capped for steady 60fps)
    if (!this.recordNetEvents && this.cameraFlashes.length < 32) {
      const nearBox =
        this.ball.x < PITCH_LEFT + 340 || this.ball.x > PITCH_RIGHT - 340;
      if (this.phase === 'PLAYING' && Math.random() < (nearBox ? 0.22 : 0.05)) {
        const topSide = Math.random() > 0.5;
        this.cameraFlashes.push({
          x: PITCH_LEFT + Math.random() * PITCH_WIDTH,
          y: topSide ? 24 + Math.random() * 58 : WORLD_HEIGHT - 82 + Math.random() * 58,
          life: 0,
          maxLife: 0.2 + Math.random() * 0.14,
        });
      }
    }
    for (let i = this.cameraFlashes.length - 1; i >= 0; i--) {
      const fl = this.cameraFlashes[i];
      fl.life += dt;
      if (fl.life >= fl.maxLife) {
        this.cameraFlashes.splice(i, 1);
      }
    }
  }

  public isQuickPenaltyMode(): boolean {
    return this.pkQuickMode;
  }

  public getHudSnapshot(): HudSnapshot {
    const activeHome = this.getControlledPlayer('home');
    const activeAway = this.config.mode === '2P' ? this.getControlledPlayer('away') : null;

    const setPieceLabel = this.setPiece
      ? this.setPiece.kind === 'THROW_IN'
        ? '스로인'
        : this.setPiece.kind === 'CORNER'
        ? '코너킥'
        : '골킥'
      : null;

    const canSkipSetPiece =
      this.phase === 'SET_PIECE' &&
      this.setPiece !== null &&
      (this.remoteMode
        ? this.setPiece.side === this.localSide
        : this.setPiece.side === 'home' || this.config.mode === '2P');

    const localCharge =
      this.remoteMode && this.localSide === 'away' ? this.charge2 : this.charge1;

    return {
      phase: this.phase,
      mode: this.config.mode,
      homeTeam: this.homeTeam,
      awayTeam: this.awayTeam,
      homeScore: this.homeScore,
      awayScore: this.awayScore,
      matchMinute: this.getMatchMinute(),
      addedMinutes: this.addedMinutes,
      half: this.half,
      setPieceLabel,
      activeHomePlayer: activeHome
        ? {
            name: activeHome.spec.name,
            number: activeHome.spec.number,
            role: activeHome.spec.role,
            stamina: Math.round(activeHome.stamina),
          }
        : null,
      activeAwayPlayer: activeAway
        ? {
            name: activeAway.spec.name,
            number: activeAway.spec.number,
            role: activeAway.spec.role,
            stamina: Math.round(activeAway.stamina),
          }
        : null,
      goalBanner: this.goalBanner,
      noticeText: this.noticeText,
      stats: {
        home: { ...this.stats.home },
        away: { ...this.stats.away },
      },
      penalty: this.penalty ? { ...this.penalty, homeResults: [...this.penalty.homeResults], awayResults: [...this.penalty.awayResults] } : null,
      winner: this.winner,
      muted: soccerAudio.isMuted(),
      stadiumTime: this.config.stadiumTime,
      difficulty: this.config.difficulty,
      controlPreset: this.config.controlPreset,
      isTouchCharging: { ...localCharge },
      goalLog: [...this.goalLog],
      canSkipSetPiece,
    };
  }

  public getWorldBounds() {
    return { width: WORLD_WIDTH, height: WORLD_HEIGHT };
  }

  public emitNetEvent(ev: NetEvent): void {
    if (this.recordNetEvents) {
      this.pendingNetEvents.push(ev);
    }
  }

  public serializeSnapshot(): MatchSnapshotPayload {
    const events = this.pendingNetEvents;
    this.pendingNetEvents = [];
    return {
      t: Number(this.time.toFixed(3)),
      phase: this.phase,
      half: this.half,
      elapsed: Number(this.elapsedSeconds.toFixed(2)),
      added: this.addedMinutes,
      hs: this.homeScore,
      as: this.awayScore,
      hc: this.homeControlId,
      ac: this.awayControlId,
      pt: this.passTargetId,
      sp: this.secondPressId,
      c1: { ...this.charge1 },
      c2: { ...this.charge2 },
      ball: {
        x: Math.round(this.ball.x * 10) / 10,
        y: Math.round(this.ball.y * 10) / 10,
        z: Math.round(this.ball.z * 10) / 10,
        vx: Math.round(this.ball.vx),
        vy: Math.round(this.ball.vy),
        vz: Math.round(this.ball.vz),
        spin: Number(this.ball.spin.toFixed(2)),
        roll: Number(this.ball.rollAngle.toFixed(2)),
        ownerId: this.ball.ownerId,
        shotActive: this.ball.shotActive,
        isFinesse: Boolean(this.ball.isFinesseShot),
        passTargetId: this.ball.passTargetId,
      },
      players: this.players.map((p) => ({
        id: p.id,
        x: Math.round(p.x * 10) / 10,
        y: Math.round(p.y * 10) / 10,
        vx: Math.round(p.vx),
        vy: Math.round(p.vy),
        a: Number(p.angle.toFixed(2)),
        st: Math.round(p.stamina),
        sp: Number(p.stridePhase.toFixed(2)),
        sr: p.isSprinting,
        hb: p.hasBall,
        tt: Number(p.tackleTimer.toFixed(2)),
        ty: p.tackleType,
        dt: Number(p.diveTimer.toFixed(2)),
        dd: p.diveDirY,
        jt: p.jumpTimer && p.jumpTimer > 0 ? Number(p.jumpTimer.toFixed(2)) : undefined,
        ft: Number(p.flashTimer.toFixed(2)),
        mr: Boolean(p.isMakingRun),
        rx: p.runTargetX !== undefined ? Math.round(p.runTargetX) : undefined,
        ry: p.runTargetY !== undefined ? Math.round(p.runTargetY) : undefined,
      })),
      stats: {
        home: { ...this.stats.home },
        away: { ...this.stats.away },
      },
      goalBanner: this.goalBanner,
      goalLog: [...this.goalLog],
      noticeText: this.noticeText,
      setPiece: this.setPiece ? { ...this.setPiece } : null,
      penalty: this.penalty
        ? {
            ...this.penalty,
            homeResults: [...this.penalty.homeResults],
            awayResults: [...this.penalty.awayResults],
          }
        : null,
      winner: this.winner,
      goalFlash: Number(this.goalFlash.toFixed(2)),
      shake: Number(this.shakeAmount.toFixed(1)),
      events,
    };
  }

  public applyServerSnapshot(snap: MatchSnapshotPayload): void {
    const prevPhase = this.phase;
    this.phase = snap.phase;
    this.half = snap.half;
    this.elapsedSeconds = snap.elapsed;
    this.addedMinutes = snap.added;
    this.homeScore = snap.hs;
    this.awayScore = snap.as;
    this.homeControlId = snap.hc;
    this.awayControlId = snap.ac;
    this.passTargetId = snap.pt;
    this.secondPressId = snap.sp;
    this.charge1 = { ...snap.c1 };
    this.charge2 = { ...snap.c2 };
    this.stats = {
      home: { ...snap.stats.home },
      away: { ...snap.stats.away },
    };
    this.goalBanner = snap.goalBanner;
    this.goalLog = [...snap.goalLog];
    this.noticeText = snap.noticeText;
    this.setPiece = snap.setPiece;
    this.penalty = snap.penalty;
    this.winner = snap.winner;

    if (snap.goalFlash > this.goalFlash) this.goalFlash = snap.goalFlash;
    if (snap.shake > this.shakeAmount) this.shakeAmount = snap.shake;

    // Trigger synchronized goal celebration confetti & net ripple when phase transitions to GOAL
    if (prevPhase !== 'GOAL' && snap.phase === 'GOAL' && snap.goalBanner) {
      const netSide: 'left' | 'right' = snap.ball.x < PITCH_CENTER_X ? 'left' : 'right';
      this.rippleNet(netSide, snap.ball.y, snap.ball.vx || (netSide === 'left' ? -450 : 450));
      soccerAudio.playNetSwish();
      soccerAudio.playGoalRoar();
      const team = snap.goalBanner.side === 'home' ? this.homeTeam : this.awayTeam;
      const cx = netSide === 'left' ? PITCH_LEFT - 10 : PITCH_RIGHT + 10;
      this.spawnShockwave(cx, snap.ball.y, 165, team.primary, 5);
      for (let f = 0; f < 20; f++) {
        const topSide = Math.random() > 0.5;
        this.cameraFlashes.push({
          x: PITCH_LEFT + Math.random() * PITCH_WIDTH,
          y: topSide ? 25 + Math.random() * 55 : WORLD_HEIGHT - 80 + Math.random() * 55,
          life: -Math.random() * 0.8,
          maxLife: 0.22 + Math.random() * 0.14,
        });
      }
      const colors = [team.primary, team.secondary, '#fbbf24', '#ffffff'];
      for (let i = 0; i < 85; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 90 + Math.random() * 360;
        this.particles.push({
          x: cx,
          y: snap.ball.y,
          z: 10 + Math.random() * 25,
          vx: Math.cos(ang) * spd * 0.7 + (netSide === 'left' ? 140 : -140),
          vy: Math.sin(ang) * spd,
          vz: 200 + Math.random() * 280,
          size: 5 + Math.random() * 5,
          color: colors[i % colors.length],
          alpha: 1,
          life: 0,
          maxLife: 1.5 + Math.random() * 1.1,
          gravity: 340,
          kind: 'CONFETTI',
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 15,
        });
      }
    }

    if (prevPhase !== 'HALFTIME' && snap.phase === 'HALFTIME') {
      soccerAudio.playWhistle('DOUBLE');
    }
    if (prevPhase !== 'GAME_OVER' && snap.phase === 'GAME_OVER') {
      soccerAudio.playWhistle('LONG');
    }
    if (prevPhase !== 'KICKOFF' && snap.phase === 'KICKOFF') {
      soccerAudio.playWhistle('SHORT');
    }

    // Store smooth interpolation targets for players & ball
    for (const sp of snap.players) {
      const p = this.players.find((pl) => pl.id === sp.id);
      if (!p) continue;
      // Snap instantly on big teleports (kickoff/reset)
      if (Math.hypot(sp.x - p.x, sp.y - p.y) > 220) {
        p.x = sp.x;
        p.y = sp.y;
      }
      this.remoteTargets.set(sp.id, { x: sp.x, y: sp.y, vx: sp.vx, vy: sp.vy, a: sp.a });
      p.stamina = sp.st;
      p.isSprinting = sp.sr;
      p.hasBall = sp.hb;
      p.tackleTimer = sp.tt;
      p.tackleType = sp.ty;
      p.diveTimer = sp.dt;
      p.diveDirY = sp.dd;
      p.jumpTimer = sp.jt ?? 0;
      p.flashTimer = sp.ft;
      p.isMakingRun = sp.mr;
      p.runTargetX = sp.rx;
      p.runTargetY = sp.ry;
      // Snap stride phase only if wildly out of sync or stationary
      if (Math.hypot(sp.vx, sp.vy) < 12) {
        p.stridePhase = sp.sp;
      }
    }

    if (Math.hypot(snap.ball.x - this.ball.x, snap.ball.y - this.ball.y) > 260) {
      this.ball.x = snap.ball.x;
      this.ball.y = snap.ball.y;
      this.ball.z = snap.ball.z;
    }
    this.remoteBallTarget = {
      x: snap.ball.x,
      y: snap.ball.y,
      z: snap.ball.z,
      vx: snap.ball.vx,
      vy: snap.ball.vy,
      vz: snap.ball.vz,
      roll: snap.ball.roll,
    };
    this.remoteSnapAge = 0;
    this.ball.ownerId = snap.ball.ownerId;
    this.ball.shotActive = snap.ball.shotActive;
    this.ball.isFinesseShot = snap.ball.isFinesse;
    this.ball.spin = snap.ball.spin;
    this.ball.passTargetId = snap.ball.passTargetId;

    // Replay discrete server audio & FX events
    for (const ev of snap.events) {
      if (ev.kind === 'KICK') soccerAudio.playKick(ev.power ?? 0.5);
      else if (ev.kind === 'BOUNCE') soccerAudio.playBounce(ev.power ?? 0.4);
      else if (ev.kind === 'TACKLE') soccerAudio.playTackle(Boolean(ev.slide));
      else if (ev.kind === 'POST') soccerAudio.playPostClang();
      else if (ev.kind === 'SAVE') soccerAudio.playSave();
      else if (ev.kind === 'NET') {
        this.rippleNet('right', ev.y ?? PITCH_CENTER_Y, 560);
        soccerAudio.playNetSwish();
        soccerAudio.playGoalRoar();
      } else if (ev.kind === 'WHISTLE') soccerAudio.playWhistle(ev.whistle ?? 'SHORT');
      else if (ev.kind === 'SHOCKWAVE' && ev.x !== undefined && ev.y !== undefined) {
        this.spawnShockwave(ev.x, ev.y, ev.radius ?? 56, ev.color ?? '#ffffff', 2.8);
      } else if (ev.kind === 'TURF' && ev.x !== undefined && ev.y !== undefined) {
        this.spawnTurfBurst(ev.x, ev.y, ev.count ?? 8, ev.color ?? '#588c44');
      }
    }
  }

  public stepRemoteVisuals(rawDt: number): void {
    const dt = Math.min(0.04, Math.max(0.001, rawDt));
    this.time += dt;
    this.remoteSnapAge = Math.min(0.11, this.remoteSnapAge + dt);

    if (this.goalFlash > 0) this.goalFlash = Math.max(0, this.goalFlash - dt * 2.2);
    if (this.shakeAmount > 0) this.shakeAmount = Math.max(0, this.shakeAmount - dt * 28);

    // Frame-rate-independent smoothing + velocity dead-reckoning between server snapshots
    const pk = 1 - Math.exp(-18 * dt);
    const ak = 1 - Math.exp(-20 * dt);
    const lead = this.remoteSnapAge;

    for (const p of this.players) {
      const target = this.remoteTargets.get(p.id);
      if (!target) continue;
      // Predict slightly ahead along velocity so motion never stalls waiting for next packet
      const predX = clamp(target.x + target.vx * lead, PITCH_LEFT - 56, PITCH_RIGHT + 56);
      const predY = clamp(target.y + target.vy * lead, PITCH_TOP - 50, PITCH_BOTTOM + 50);
      const err = Math.hypot(predX - p.x, predY - p.y);
      if (err > 140) {
        p.x = predX;
        p.y = predY;
      } else {
        p.x = lerp(p.x, predX, pk);
        p.y = lerp(p.y, predY, pk);
      }
      p.vx = target.vx;
      p.vy = target.vy;
      p.angle += angleDiff(p.angle, target.a) * ak;

      const spd = Math.hypot(p.vx, p.vy);
      if (spd > 15) {
        p.stridePhase += (spd / 31) * dt;
      }
      if (p.jumpTimer && p.jumpTimer > 0) p.jumpTimer = Math.max(0, p.jumpTimer - dt);

      if (p.tackleTimer > 0 && p.tackleType === 'SLIDE') {
        this.turfMarks.push({
          x1: p.x - p.vx * dt,
          y1: p.y - p.vy * dt,
          x2: p.x,
          y2: p.y,
          alpha: 0.36,
          width: 7,
        });
        if (this.turfMarks.length > 50) this.turfMarks.shift();
      }
    }

    // Smooth ball extrapolation + jitter-free dribble lock to interpolated ball owner
    const owner = this.getOwner();
    if (owner) {
      const offset = owner.isSprinting ? SPRINT_DRIBBLE_OFFSET : DRIBBLE_OFFSET;
      const bob = Math.sin(owner.stridePhase * 2) * (owner.isSprinting ? 2.5 : 1.2);
      const tx = owner.x + Math.cos(owner.angle) * (offset + bob);
      const ty = owner.y + Math.sin(owner.angle) * (offset + bob);
      const ok = 1 - Math.exp(-26 * dt);
      this.ball.x = lerp(this.ball.x, tx, ok);
      this.ball.y = lerp(this.ball.y, ty, ok);
      this.ball.z = Math.max(0, lerp(this.ball.z, 0, ok));
      this.ball.vx = owner.vx;
      this.ball.vy = owner.vy;
      this.ball.vz = 0;
      this.ball.rollAngle += Math.hypot(owner.vx, owner.vy) * dt * 0.045;
    } else if (this.remoteBallTarget) {
      const bt = this.remoteBallTarget;
      const bk = 1 - Math.exp(-22 * dt);
      const predBX = bt.x + bt.vx * lead;
      const predBY = bt.y + bt.vy * lead;
      const predBZ = Math.max(0, bt.z + bt.vz * lead - 0.5 * GRAVITY * lead * lead);
      if (Math.hypot(predBX - this.ball.x, predBY - this.ball.y) > 180) {
        this.ball.x = predBX;
        this.ball.y = predBY;
        this.ball.z = predBZ;
      } else {
        this.ball.x = lerp(this.ball.x, predBX, bk);
        this.ball.y = lerp(this.ball.y, predBY, bk);
        this.ball.z = lerp(this.ball.z, predBZ, bk);
      }
      this.ball.vx = bt.vx;
      this.ball.vy = bt.vy;
      this.ball.vz = bt.vz;
      const spd = Math.hypot(this.ball.vx, this.ball.vy);
      this.ball.rollAngle += spd * dt * 0.045;

      if (spd > 400 || this.ball.z > 18) {
        this.ball.trail.push({
          x: this.ball.x,
          y: this.ball.y,
          z: this.ball.z,
          alpha: this.ball.shotActive ? 0.85 : 0.4,
          color: this.ball.isFinesseShot ? '#fde047' : this.ball.shotActive ? '#ffffff' : '#e2e8f0',
        });
        if (this.ball.trail.length > 13) this.ball.trail.shift();
      }
    }
    for (let i = this.ball.trail.length - 1; i >= 0; i--) {
      this.ball.trail[i].alpha -= dt * 2.8;
      if (this.ball.trail[i].alpha <= 0) this.ball.trail.splice(i, 1);
    }

    this.updateNets(dt);
    this.updateParticles(dt);
    this.updateFX(dt);
    this.updateCamera(dt);

    // Crowd excitement
    const goalDist = Math.min(
      Math.abs(this.ball.x - PITCH_LEFT),
      Math.abs(this.ball.x - PITCH_RIGHT)
    );
    soccerAudio.setCrowdExcitement(clamp(1 - goalDist / 520, 0.08, 0.92));
  }
}
