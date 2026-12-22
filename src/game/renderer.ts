import {
  BALL_RADIUS,
  CENTER_CIRCLE_R,
  GOAL_BOTTOM,
  GOAL_DEPTH,
  GOAL_TOP,
  GOAL_WIDTH,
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
  POST_RADIUS,
  SIX_YARD_H,
  SIX_YARD_W,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './constants';
import type { SoccerEngine } from './engine';
import type { NetNode, Player, TeamDef } from './types';

interface CrowdDot {
  x: number;
  y: number;
  color: string;
  phase: number;
  size: number;
}

export class SoccerRenderer {
  private pitchCache: HTMLCanvasElement | null = null;
  private lightCache: HTMLCanvasElement | null = null;
  private cachedLightKey = '';
  private cachedKey = '';
  private crowd: CrowdDot[] = [];

  private roundedRectPath(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  private ensurePitchCache(engine: SoccerEngine): void {
    const key = `${engine.config.stadiumTime}_${engine.homeTeam.id}_${engine.awayTeam.id}`;
    if (this.pitchCache && this.cachedKey === key) return;
    this.cachedKey = key;

    const canvas = document.createElement('canvas');
    canvas.width = WORLD_WIDTH;
    canvas.height = WORLD_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isNight = engine.config.stadiumTime === 'NIGHT';

    // Outer stadium apron
    const bgGrad = ctx.createRadialGradient(
      PITCH_CENTER_X,
      PITCH_CENTER_Y,
      200,
      PITCH_CENTER_X,
      PITCH_CENTER_Y,
      WORLD_WIDTH * 0.62
    );
    if (isNight) {
      bgGrad.addColorStop(0, '#0f2318');
      bgGrad.addColorStop(0.65, '#0b131c');
      bgGrad.addColorStop(1, '#060a0f');
    } else {
      bgGrad.addColorStop(0, '#2a4d2c');
      bgGrad.addColorStop(0.65, '#1d2b36');
      bgGrad.addColorStop(1, '#121b22');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    // Concrete stadium tiers
    ctx.fillStyle = isNight ? '#111a26' : '#2c3947';
    ctx.fillRect(20, 12, WORLD_WIDTH - 40, WORLD_HEIGHT - 24);
    ctx.strokeStyle = isNight ? 'rgba(148,163,184,0.14)' : 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 2;
    for (let r = 0; r < 5; r++) {
      const pad = 28 + r * 14;
      ctx.strokeRect(pad, pad * 0.62, WORLD_WIDTH - pad * 2, WORLD_HEIGHT - pad * 1.24);
    }

    // Track/runoff surrounding pitch
    ctx.fillStyle = isNight ? '#162920' : '#2e5d31';
    ctx.fillRect(PITCH_LEFT - 66, PITCH_TOP - 52, PITCH_WIDTH + 132, PITCH_HEIGHT + 104);

    // Subtle dark rubber apron outside grass
    ctx.strokeStyle = isNight ? '#1f2937' : '#334155';
    ctx.lineWidth = 10;
    ctx.strokeRect(PITCH_LEFT - 66, PITCH_TOP - 52, PITCH_WIDTH + 132, PITCH_HEIGHT + 104);

    // Digital advertising boards (top & bottom)
    this.drawAdBoards(ctx, PITCH_TOP - 46, PITCH_LEFT - 10, PITCH_WIDTH + 20, isNight);
    this.drawAdBoards(ctx, PITCH_BOTTOM + 28, PITCH_LEFT - 10, PITCH_WIDTH + 20, isNight);

    // Mowed grass stripes (14 alternating bands)
    const numStripes = 14;
    const stripeW = PITCH_WIDTH / numStripes;
    for (let i = 0; i < numStripes; i++) {
      const even = i % 2 === 0;
      if (isNight) {
        ctx.fillStyle = even ? '#1f6a3b' : '#1b5d33';
      } else {
        ctx.fillStyle = even ? '#348c42' : '#2d7c3a';
      }
      ctx.fillRect(PITCH_LEFT + i * stripeW, PITCH_TOP, stripeW + 1, PITCH_HEIGHT);
    }

    // Subtle horizontal cross-cut lawn sheen
    const numH = 8;
    const stripeH = PITCH_HEIGHT / numH;
    for (let i = 0; i < numH; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.025)';
      ctx.fillRect(PITCH_LEFT, PITCH_TOP + i * stripeH, PITCH_WIDTH, stripeH);
    }

    // Subtle organic turf grain noise
    for (let i = 0; i < 4200; i++) {
      const gx = PITCH_LEFT + Math.random() * PITCH_WIDTH;
      const gy = PITCH_TOP + Math.random() * PITCH_HEIGHT;
      ctx.fillStyle =
        Math.random() > 0.5
          ? 'rgba(255,255,255,0.032)'
          : 'rgba(0,0,0,0.045)';
      ctx.fillRect(gx, gy, 2, 1.5);
    }

    // Technical area / dugout boxes
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(PITCH_CENTER_X - 210, PITCH_TOP - 22, 130, 18);
    ctx.strokeRect(PITCH_CENTER_X + 80, PITCH_TOP - 22, 130, 18);

    // Pitch markings
    this.drawPitchMarkings(ctx, isNight);

    // Pre-generate animated spectator dots around perimeter stands
    this.buildCrowd(engine.homeTeam, engine.awayTeam, isNight);

    this.pitchCache = canvas;
  }

  private drawAdBoards(
    ctx: CanvasRenderingContext2D,
    y: number,
    x: number,
    w: number,
    isNight: boolean
  ): void {
    const labels = ['PITCH MASTER', 'DERBY 2026', 'STRIKER FC', 'CHAMPIONS', 'WORLD TOUR', 'K-LEAGUE'];
    const colors = isNight
      ? ['#0f172a', '#1e293b', '#0c4a6e', '#7f1d1d', '#0f172a', '#14532d']
      : ['#1e293b', '#0369a1', '#991b1b', '#0f172a', '#166534', '#1e293b'];
    const boardW = w / labels.length;
    ctx.save();
    ctx.font = '700 10px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    labels.forEach((txt, i) => {
      const bx = x + i * boardW;
      ctx.fillStyle = colors[i % colors.length];
      ctx.fillRect(bx, y, boardW - 2, 17);
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, y, boardW - 2, 17);
      ctx.fillStyle = isNight ? 'rgba(241,245,249,0.85)' : 'rgba(255,255,255,0.92)';
      ctx.fillText(txt, bx + boardW / 2, y + 9);
    });
    ctx.restore();
  }

  private drawPitchMarkings(ctx: CanvasRenderingContext2D, isNight: boolean): void {
    ctx.save();
    ctx.strokeStyle = isNight ? 'rgba(248, 250, 252, 0.84)' : 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Outer boundary
    ctx.strokeRect(PITCH_LEFT, PITCH_TOP, PITCH_WIDTH, PITCH_HEIGHT);

    // Halfway line
    ctx.beginPath();
    ctx.moveTo(PITCH_CENTER_X, PITCH_TOP);
    ctx.lineTo(PITCH_CENTER_X, PITCH_BOTTOM);
    ctx.stroke();

    // Center circle & spot
    ctx.beginPath();
    ctx.arc(PITCH_CENTER_X, PITCH_CENTER_Y, CENTER_CIRCLE_R, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(PITCH_CENTER_X, PITCH_CENTER_Y, 5.5, 0, Math.PI * 2);
    ctx.fill();

    // Left penalty box + 6-yard box + spot + D arc
    ctx.strokeRect(PITCH_LEFT, PITCH_CENTER_Y - PENALTY_BOX_H / 2, PENALTY_BOX_W, PENALTY_BOX_H);
    ctx.strokeRect(PITCH_LEFT, PITCH_CENTER_Y - SIX_YARD_H / 2, SIX_YARD_W, SIX_YARD_H);
    ctx.beginPath();
    ctx.arc(PITCH_LEFT + PENALTY_SPOT_DIST, PITCH_CENTER_Y, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(PITCH_LEFT + PENALTY_SPOT_DIST, PITCH_CENTER_Y, 96, -0.78, 0.78);
    ctx.stroke();

    // Right penalty box + 6-yard box + spot + D arc
    ctx.strokeRect(
      PITCH_RIGHT - PENALTY_BOX_W,
      PITCH_CENTER_Y - PENALTY_BOX_H / 2,
      PENALTY_BOX_W,
      PENALTY_BOX_H
    );
    ctx.strokeRect(
      PITCH_RIGHT - SIX_YARD_W,
      PITCH_CENTER_Y - SIX_YARD_H / 2,
      SIX_YARD_W,
      SIX_YARD_H
    );
    ctx.beginPath();
    ctx.arc(PITCH_RIGHT - PENALTY_SPOT_DIST, PITCH_CENTER_Y, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(
      PITCH_RIGHT - PENALTY_SPOT_DIST,
      PITCH_CENTER_Y,
      96,
      Math.PI - 0.78,
      Math.PI + 0.78
    );
    ctx.stroke();

    // Corner arcs
    const cr = 18;
    ctx.beginPath();
    ctx.arc(PITCH_LEFT, PITCH_TOP, cr, 0, Math.PI * 0.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(PITCH_RIGHT, PITCH_TOP, cr, Math.PI * 0.5, Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(PITCH_RIGHT, PITCH_BOTTOM, cr, Math.PI, Math.PI * 1.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(PITCH_LEFT, PITCH_BOTTOM, cr, Math.PI * 1.5, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  private buildCrowd(home: TeamDef, away: TeamDef, isNight: boolean): void {
    const dots: CrowdDot[] = [];
    const palette = [
      home.primary,
      home.secondary,
      away.primary,
      away.secondary,
      isNight ? '#475569' : '#94a3b8',
      isNight ? '#334155' : '#cbd5e1',
      '#f59e0b',
    ];
    // Top & bottom stands
    for (let x = 60; x < WORLD_WIDTH - 60; x += 17) {
      for (let row = 0; row < 3; row++) {
        const ty = 22 + row * 19 + (Math.random() - 0.5) * 5;
        const by = WORLD_HEIGHT - 22 - row * 19 + (Math.random() - 0.5) * 5;
        dots.push({
          x: x + (Math.random() - 0.5) * 6,
          y: ty,
          color: palette[Math.floor(Math.random() * palette.length)],
          phase: Math.random() * Math.PI * 2,
          size: 3.4 + Math.random() * 1.4,
        });
        dots.push({
          x: x + (Math.random() - 0.5) * 6,
          y: by,
          color: palette[Math.floor(Math.random() * palette.length)],
          phase: Math.random() * Math.PI * 2,
          size: 3.4 + Math.random() * 1.4,
        });
      }
    }
    // Left & right end stands
    for (let y = 90; y < WORLD_HEIGHT - 90; y += 19) {
      for (let col = 0; col < 3; col++) {
        dots.push({
          x: 34 + col * 19 + (Math.random() - 0.5) * 4,
          y: y + (Math.random() - 0.5) * 6,
          color: Math.random() < 0.65 ? home.primary : palette[Math.floor(Math.random() * palette.length)],
          phase: Math.random() * Math.PI * 2,
          size: 3.5 + Math.random() * 1.4,
        });
        dots.push({
          x: WORLD_WIDTH - 34 - col * 19 + (Math.random() - 0.5) * 4,
          y: y + (Math.random() - 0.5) * 6,
          color: Math.random() < 0.65 ? away.primary : palette[Math.floor(Math.random() * palette.length)],
          phase: Math.random() * Math.PI * 2,
          size: 3.5 + Math.random() * 1.4,
        });
      }
    }
    this.crowd = dots;
  }

  public render(
    ctx: CanvasRenderingContext2D,
    engine: SoccerEngine,
    viewW: number,
    viewH: number
  ): void {
    if (!Number.isFinite(viewW) || !Number.isFinite(viewH) || viewW <= 0 || viewH <= 0) {
      return;
    }
    this.ensurePitchCache(engine);

    const isNight = engine.config.stadiumTime === 'NIGHT';
    ctx.save();
    ctx.fillStyle = isNight ? '#060a0f' : '#121b22';
    ctx.fillRect(0, 0, viewW, viewH);

    // Compute broadcast zoom so full pitch fits comfortably on any viewport
    const fitScale = Math.min(viewW / (PITCH_WIDTH + 170), viewH / (PITCH_HEIGHT + 145));
    const zoom = Math.max(0.1, fitScale * (viewW < 820 ? 1.16 : 1.09) * engine.camZoom);

    const shakeX = (Math.random() - 0.5) * engine.shakeAmount;
    const shakeY = (Math.random() - 0.5) * engine.shakeAmount;

    ctx.translate(viewW / 2 + shakeX, viewH / 2 + shakeY);
    ctx.scale(zoom, zoom);
    ctx.translate(-engine.camX, -engine.camY);

    // Cached stadium & pitch background
    if (this.pitchCache) {
      ctx.drawImage(this.pitchCache, 0, 0);
    }

    // Animated crowd spectators (fast fillRect batching for crisp 60fps!)
    const nearBox =
      engine.ball.x < PITCH_LEFT + 340 || engine.ball.x > PITCH_RIGHT - 340;
    const hasActiveRun = engine.phase === 'PLAYING' && engine.players.some((pl) => pl.isMakingRun);
    const excitement =
      engine.phase === 'GOAL' ? 6.4 : nearBox ? 2.8 : hasActiveRun ? 1.5 : 0.9;
    const crowdFreq =
      engine.phase === 'GOAL' ? 16 : nearBox ? 7.2 : hasActiveRun ? 4.4 : 2.8;
    for (let i = 0; i < this.crowd.length; i++) {
      const c = this.crowd[i];
      const bounce = Math.sin(engine.time * crowdFreq + c.phase + c.x * 0.015) * excitement;
      const d = c.size * 1.85;
      ctx.fillStyle = c.color;
      ctx.fillRect(c.x - c.size, c.y + bounce - c.size, d, d);
    }

    // Sparkling stadium camera flashes in the stands (zero per-frame gradient alloc)
    for (let i = 0; i < engine.cameraFlashes.length; i++) {
      const fl = engine.cameraFlashes[i];
      if (fl.life < 0) continue;
      const t = fl.life / fl.maxLife;
      const a = Math.sin(t * Math.PI);
      if (a <= 0.05) continue;
      ctx.fillStyle = `rgba(255, 255, 255, ${(a * 0.35).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(fl.x, fl.y, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255, 255, 255, ${a.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(fl.x, fl.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle LED pulse along ad boards during goal celebration
    if (engine.phase === 'GOAL' && engine.goalBanner) {
      const pulse = 0.45 + Math.sin(engine.time * 22) * 0.35;
      const teamColor =
        engine.goalBanner.side === 'home' ? engine.homeTeam.primary : engine.awayTeam.primary;
      ctx.save();
      ctx.fillStyle = teamColor;
      ctx.globalAlpha = pulse;
      ctx.fillRect(PITCH_LEFT - 10, PITCH_TOP - 46, PITCH_WIDTH + 20, 17);
      ctx.fillRect(PITCH_LEFT - 10, PITCH_BOTTOM + 28, PITCH_WIDTH + 20, 17);
      ctx.restore();
    }

    // Fading grass skid marks from slide tackles
    for (const m of engine.turfMarks) {
      ctx.save();
      ctx.strokeStyle = `rgba(38, 66, 26, ${m.alpha})`;
      ctx.lineWidth = m.width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(m.x1, m.y1);
      ctx.lineTo(m.x2, m.y2);
      ctx.stroke();
      ctx.restore();
    }

    // Expanding shockwave rings on big shots / tackles / posts / goals
    for (const sw of engine.shockwaves) {
      ctx.save();
      ctx.strokeStyle = sw.color;
      ctx.globalAlpha = Math.max(0, sw.alpha);
      ctx.lineWidth = sw.lineWidth;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Animated waving supporter banners in stadium stands
    const flagPositions = [
      { x: PITCH_LEFT + 140, y: 40, color: engine.homeTeam.primary },
      { x: PITCH_LEFT + 380, y: 36, color: engine.homeTeam.secondary },
      { x: PITCH_RIGHT - 380, y: 36, color: engine.awayTeam.primary },
      { x: PITCH_RIGHT - 140, y: 40, color: engine.awayTeam.secondary },
      { x: PITCH_LEFT + 220, y: WORLD_HEIGHT - 44, color: engine.homeTeam.primary },
      { x: PITCH_RIGHT - 220, y: WORLD_HEIGHT - 44, color: engine.awayTeam.primary },
    ];
    const waveSpeed = engine.phase === 'GOAL' ? 14 : 4.2;
    for (const f of flagPositions) {
      const w = Math.sin(engine.time * waveSpeed + f.x * 0.05) * 6;
      ctx.save();
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(f.x, f.y + 10);
      ctx.lineTo(f.x + w * 0.35, f.y - 16);
      ctx.stroke();
      ctx.fillStyle = f.color;
      ctx.beginPath();
      ctx.moveTo(f.x + w * 0.35, f.y - 16);
      ctx.lineTo(f.x + 18 + w, f.y - 10);
      ctx.lineTo(f.x + w * 0.35, f.y - 3);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Corner flags (swaying softly)
    this.drawCornerFlags(ctx, engine.time);

    // Draw set-piece / penalty aiming guides on turf
    this.drawTacticalGuides(ctx, engine);

    // Draw goal nets behind/around goals
    this.drawGoal(ctx, 'left', engine.leftNet);
    this.drawGoal(ctx, 'right', engine.rightNet);

    // Draw players sorted by Y for natural 2.5D overlap
    const sortedPlayers = [...engine.players].sort((a, b) => a.y - b.y);
    for (const p of sortedPlayers) {
      this.drawPlayerGroundIndicator(ctx, engine, p);
    }
    for (const p of sortedPlayers) {
      this.drawPlayer(ctx, engine, p);
    }

    // Draw ball trail & ball
    this.drawBall(ctx, engine);

    // Draw particles (turf, dust, goal confetti)
    this.drawParticles(ctx, engine);

    // Stadium lighting atmosphere (floodlight shimmer or warm afternoon sunbeams)
    if (isNight) {
      this.drawFloodlights(ctx, engine.time);
    } else {
      this.drawSunbeams(ctx, engine.time);
    }

    ctx.restore();

    // Goal flash overlay
    if (engine.goalFlash > 0) {
      ctx.fillStyle = `rgba(255, 255, 255, ${engine.goalFlash * 0.28})`;
      ctx.fillRect(0, 0, viewW, viewH);
    }

    // Broadcast Minimap Radar (only during active match states)
    if (
      engine.phase === 'PLAYING' ||
      engine.phase === 'KICKOFF' ||
      engine.phase === 'SET_PIECE'
    ) {
      this.drawMinimap(ctx, engine, viewW, viewH);
    }
  }

  private drawCornerFlags(ctx: CanvasRenderingContext2D, time: number): void {
    const corners = [
      { x: PITCH_LEFT, y: PITCH_TOP },
      { x: PITCH_RIGHT, y: PITCH_TOP },
      { x: PITCH_LEFT, y: PITCH_BOTTOM },
      { x: PITCH_RIGHT, y: PITCH_BOTTOM },
    ];
    for (const c of corners) {
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(c.x, c.y);
      ctx.lineTo(c.x, c.y - 20);
      ctx.stroke();

      const sway = Math.sin(time * 4.2 + c.x) * 3;
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(c.x, c.y - 20);
      ctx.lineTo(c.x + 12 + sway, c.y - 16);
      ctx.lineTo(c.x, c.y - 10);
      ctx.closePath();
      ctx.fill();
    }
  }

  private drawGoal(ctx: CanvasRenderingContext2D, side: 'left' | 'right', nodes: NetNode[]): void {
    const gx = side === 'left' ? PITCH_LEFT : PITCH_RIGHT;
    const dir = side === 'left' ? -1 : 1;
    const backX = gx + dir * GOAL_DEPTH;

    // Ground net shadow
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(side === 'left' ? backX : gx, GOAL_TOP, GOAL_DEPTH, GOAL_WIDTH);

    // Draw dynamic spring-mesh net lines
    ctx.save();
    ctx.strokeStyle = 'rgba(241, 245, 249, 0.56)';
    ctx.lineWidth = 1.25;

    const getPos = (r: number, c: number) => {
      const n = nodes[r * 4 + c];
      const baseX = gx + (c / 3) * dir * GOAL_DEPTH;
      const baseY = GOAL_TOP + (r / 6) * GOAL_WIDTH;
      return { x: baseX + n.ox, y: baseY + n.oy };
    };

    // Horizontal net cords
    for (let r = 0; r < 7; r++) {
      ctx.beginPath();
      for (let c = 0; c < 4; c++) {
        const pt = getPos(r, c);
        if (c === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.stroke();
    }

    // Vertical net cords
    for (let c = 0; c < 4; c++) {
      ctx.beginPath();
      for (let r = 0; r < 7; r++) {
        const pt = getPos(r, c);
        if (r === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.stroke();
    }

    // Steel stanchions & frame
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(gx, GOAL_TOP);
    ctx.lineTo(backX, GOAL_TOP);
    ctx.lineTo(backX, GOAL_BOTTOM);
    ctx.lineTo(gx, GOAL_BOTTOM);
    ctx.stroke();

    // Front crossbar highlight
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(gx, GOAL_TOP);
    ctx.lineTo(gx, GOAL_BOTTOM);
    ctx.stroke();

    // Posts
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    [GOAL_TOP, GOAL_BOTTOM].forEach((py) => {
      ctx.beginPath();
      ctx.arc(gx, py, POST_RADIUS, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });

    ctx.restore();
  }

  private drawTacticalGuides(ctx: CanvasRenderingContext2D, engine: SoccerEngine): void {
    const mySide = engine.remoteMode ? engine.localSide : 'home';
    // Set piece aiming dashed arrow
    if (engine.phase === 'SET_PIECE' && engine.setPiece) {
      const sp = engine.setPiece;
      const isHuman = engine.remoteMode
        ? sp.side === mySide
        : sp.side === 'home' || (sp.side === 'away' && engine.config.mode === '2P');
      if (isHuman) {
        ctx.save();
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.moveTo(sp.x, sp.y);
        ctx.lineTo(sp.x + Math.cos(sp.aimAngle) * 145, sp.y + Math.sin(sp.aimAngle) * 145);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(sp.x + Math.cos(sp.aimAngle) * 145, sp.y + Math.sin(sp.aimAngle) * 145, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Penalty shootout aiming target inside goal!
    if (engine.phase === 'PENALTIES' && engine.penalty && engine.penalty.subPhase === 'AIM') {
      const pk = engine.penalty;
      const showAim = engine.remoteMode
        ? pk.turnSide === mySide
        : pk.turnSide === 'home' || engine.config.mode === '2P';
      if (showAim) {
        const targetY = PITCH_CENTER_Y + pk.aimX * (GOAL_WIDTH * 0.44);
        const goalX = PITCH_RIGHT;
        ctx.save();
        ctx.strokeStyle = 'rgba(163, 230, 53, 0.55)';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([7, 7]);
        ctx.beginPath();
        ctx.moveTo(engine.ball.x, engine.ball.y);
        ctx.lineTo(goalX, targetY);
        ctx.stroke();
        ctx.setLineDash([]);

        // Crosshair ring
        ctx.strokeStyle = '#a3e635';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(goalX - 6, targetY, 14, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#a3e635';
        ctx.beginPath();
        ctx.arc(goalX - 6, targetY, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  private drawPlayerGroundIndicator(
    ctx: CanvasRenderingContext2D,
    engine: SoccerEngine,
    p: Player
  ): void {
    const mySide = engine.remoteMode ? engine.localSide : 'home';
    const myControlId = mySide === 'home' ? engine.homeControlId : engine.awayControlId;
    const oppControlId = mySide === 'home' ? engine.awayControlId : engine.homeControlId;
    const isMyActive = engine.phase !== 'TITLE' && p.id === myControlId;
    const isOppActive =
      engine.phase !== 'TITLE' &&
      engine.config.mode === '2P' &&
      p.id === oppControlId;
    const isPassTarget = engine.phase === 'PLAYING' && p.id === engine.passTargetId;
    const isSecondPress = engine.phase === 'PLAYING' && p.id === engine.secondPressId;

    // AI Automatic Penetration Run indicator (glowing lane, flowing chevrons & open-space target ring!)
    if (
      engine.phase === 'PLAYING' &&
      p.isMakingRun &&
      p.side === mySide &&
      p.runTargetX !== undefined &&
      p.runTargetY !== undefined
    ) {
      const rdx = p.runTargetX - p.x;
      const rdy = p.runTargetY - p.y;
      const rd = Math.hypot(rdx, rdy);
      const ang = Math.atan2(rdy, rdx);
      const drawLen = Math.min(rd, 155);
      const endX = p.x + Math.cos(ang) * drawLen;
      const endY = p.y + Math.sin(ang) * drawLen;
      const pulse = 0.65 + Math.sin(engine.time * 12) * 0.3;

      ctx.save();
      // Subtle glow ring under the sprinting runner
      ctx.strokeStyle = `rgba(163, 230, 53, ${pulse * 0.55})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(p.x, p.y + 4, 18 + Math.sin(engine.time * 10) * 2, 0, Math.PI * 2);
      ctx.stroke();

      // Animated dashed penetration lane toward open space
      ctx.strokeStyle = `rgba(163, 230, 53, ${pulse * 0.62})`;
      ctx.lineWidth = 2.6;
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -engine.time * 52;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y + 2);
      ctx.lineTo(endX, endY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Target open-space landing ring
      if (rd > 45) {
        ctx.strokeStyle = `rgba(190, 242, 100, ${pulse * 0.7})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(endX, endY, 7 + Math.sin(engine.time * 9) * 2.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Flowing double sprint chevron along the run line!
      const flow = ((engine.time * 56) % Math.max(30, drawLen - 22)) + 24;
      ctx.translate(p.x + Math.cos(ang) * Math.min(flow, Math.max(24, drawLen - 8)), p.y + Math.sin(ang) * Math.min(flow, Math.max(24, drawLen - 8)));
      ctx.rotate(ang);
      ctx.strokeStyle = `rgba(217, 249, 157, ${pulse})`;
      ctx.lineWidth = 2.8;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const ox of [-5, 4]) {
        ctx.beginPath();
        ctx.moveTo(ox - 5, -6);
        ctx.lineTo(ox + 2, 0);
        ctx.lineTo(ox - 5, 6);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Crisp Passing Lane Guide Beam connecting active ball-carrier to locked pass target
    if (isPassTarget) {
      const passer = engine.getControlledPlayer(mySide);
      if (passer && passer.hasBall) {
        ctx.save();
        ctx.strokeStyle = p.isMakingRun
          ? 'rgba(163, 230, 53, 0.55)'
          : 'rgba(255, 255, 255, 0.32)';
        ctx.lineWidth = p.isMakingRun ? 2.5 : 1.8;
        ctx.setLineDash([6, 8]);
        ctx.beginPath();
        ctx.moveTo(passer.x, passer.y + 4);
        ctx.lineTo(p.x, p.y + 4);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      ctx.save();
      ctx.strokeStyle = p.isMakingRun
        ? 'rgba(163, 230, 53, 0.9)'
        : 'rgba(255, 255, 255, 0.8)';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(p.x, p.y + 4, 21, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (isSecondPress) {
      ctx.save();
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(p.x, p.y + 4, 20, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (isMyActive || isOppActive) {
      const color = isMyActive ? '#a3e635' : '#38bdf8';
      ctx.save();
      // Ground direction ring
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + 4, 20, 16, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Forward direction triangle tip
      const tx = p.x + Math.cos(p.angle) * 26;
      const ty = p.y + 4 + Math.sin(p.angle) * 21;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(tx, ty, 3.2, 0, Math.PI * 2);
      ctx.fill();

      // Power charge arc right around player feet!
      const charge = p.side === 'home' ? engine.charge1 : engine.charge2;
      if (charge.active && charge.playerId === p.id) {
        const arcColor =
          charge.amount < 0.55
            ? '#4ade80'
            : charge.amount < 0.88
            ? '#facc15'
            : '#ef4444';
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.65)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(p.x, p.y + 4, 28, Math.PI * 0.72, Math.PI * 2.28);
        ctx.stroke();

        ctx.strokeStyle = arcColor;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(
          p.x,
          p.y + 4,
          28,
          Math.PI * 0.72,
          Math.PI * 0.72 + Math.PI * 1.56 * charge.amount
        );
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawPlayer(ctx: CanvasRenderingContext2D, engine: SoccerEngine, p: Player): void {
    const team = p.side === 'home' ? engine.homeTeam : engine.awayTeam;
    const isGK = p.index === 0;
    const primary = isGK ? team.gkColor : team.primary;
    const secondary = isGK ? team.gkShorts : team.secondary;
    const shorts = isGK ? team.gkShorts : team.shorts;
    const isSliding = p.tackleTimer > 0 && p.tackleType === 'SLIDE';
    const isDiving = isGK && p.diveTimer > 0;

    ctx.save();
    ctx.translate(p.x, p.y);

    // Ground soft shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    ctx.beginPath();
    if (isSliding || isDiving) {
      ctx.ellipse(0, 9, 24, 9, isSliding ? p.angle : 0, 0, Math.PI * 2);
    } else {
      ctx.ellipse(2, 10, 14, 7.5, 0, 0, Math.PI * 2);
    }
    ctx.fill();

    // Rotate sprite subtly with facing angle
    if (isSliding) {
      ctx.rotate(p.angle);
      // Stretched slide tackle body
      ctx.fillStyle = shorts;
      ctx.fillRect(-16, -6, 16, 12);
      ctx.fillStyle = primary;
      ctx.fillRect(-2, -8, 16, 16);
      // Boots extended forward
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(20, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
      // Head
      ctx.fillStyle = p.spec.skin;
      ctx.beginPath();
      ctx.arc(-15, 0, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = p.spec.hair;
      ctx.beginPath();
      ctx.arc(-16, 0, 6.2, Math.PI * 0.4, Math.PI * 1.6);
      ctx.fill();
      ctx.restore();
      return;
    }

    if (isDiving) {
      ctx.translate(0, -4);
      ctx.rotate(p.diveDirY * 1.1);
    }

    const spd = Math.hypot(p.vx, p.vy);
    const legSwing = spd > 18 ? Math.sin(p.stridePhase) * 6 : 0;
    const isCelebrating =
      engine.phase === 'GOAL' && engine.goalBanner?.side === p.side;
    const jumpHop =
      p.jumpTimer && p.jumpTimer > 0
        ? Math.sin((p.jumpTimer / 0.42) * Math.PI) * 19
        : 0;
    const celebrateHop = isCelebrating
      ? Math.abs(Math.sin(engine.time * 12 + p.index)) * 8
      : 0;
    const idleBreath = spd <= 18 && !isCelebrating && jumpHop === 0 ? Math.sin(engine.time * 3.2 + p.index) * 0.9 : 0;

    // Sprint speed lines behind high-speed runners!
    if ((p.isSprinting || p.isMakingRun) && spd > 210 && !isSliding && !isDiving) {
      ctx.save();
      ctx.rotate(p.angle);
      ctx.strokeStyle = p.isMakingRun
        ? 'rgba(163, 230, 53, 0.55)'
        : 'rgba(255, 255, 255, 0.32)';
      ctx.lineWidth = 1.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-14, -7);
      ctx.lineTo(-27, -7);
      ctx.moveTo(-16, 0);
      ctx.lineTo(-32, 0);
      ctx.moveTo(-14, 7);
      ctx.lineTo(-26, 7);
      ctx.stroke();
      ctx.restore();
    }

    ctx.translate(0, -celebrateHop - jumpHop + idleBreath);

    // Animated running legs / cleats
    ctx.fillStyle = shorts;
    ctx.fillRect(-7, 2, 6, 7);
    ctx.fillRect(1, 2, 6, 7);

    // Left & right socks + boots
    ctx.fillStyle = p.spec.skin;
    ctx.fillRect(-6, 7 + legSwing * 0.4, 4, 4);
    ctx.fillRect(2, 7 - legSwing * 0.4, 4, 4);
    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.ellipse(-4, 11 + legSwing * 0.55, 4, 2.6, 0, 0, Math.PI * 2);
    ctx.ellipse(4, 11 - legSwing * 0.55, 4, 2.6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Arms (outstretched gloves if GK diving, raised triumphantly on goals!)
    if (isGK) {
      ctx.fillStyle = '#f8fafc'; // white keeper gloves
      const armReach = isDiving ? 20 : 14;
      ctx.beginPath();
      ctx.arc(-armReach, isCelebrating ? -14 : -2, 4.2, 0, Math.PI * 2);
      ctx.arc(armReach, isCelebrating ? -14 : -2, 4.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (isCelebrating) {
      ctx.fillStyle = p.spec.skin;
      ctx.beginPath();
      ctx.arc(-13, -14, 3.8, 0, Math.PI * 2);
      ctx.arc(13, -14, 3.8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const armSwing = -legSwing * 0.45;
      ctx.fillStyle = p.spec.skin;
      ctx.beginPath();
      ctx.arc(-13, -1 + armSwing, 3.6, 0, Math.PI * 2);
      ctx.arc(13, -1 - armSwing, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Torso / Jersey with authentic kit pattern
    ctx.save();
    this.roundedRectPath(ctx, -11.5, -10, 23, 17, 6);
    ctx.clip();

    ctx.fillStyle = primary;
    ctx.fillRect(-12, -10, 24, 18);

    if (!isGK) {
      if (team.pattern === 'stripes') {
        ctx.fillStyle = secondary;
        ctx.fillRect(-6, -10, 4, 18);
        ctx.fillRect(2, -10, 4, 18);
      } else if (team.pattern === 'sash') {
        ctx.strokeStyle = secondary;
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(-12, 8);
        ctx.lineTo(12, -10);
        ctx.stroke();
      } else if (team.pattern === 'half') {
        ctx.fillStyle = secondary;
        ctx.fillRect(0, -10, 13, 18);
      }
    }

    // Jersey highlight/flash on GK save
    if (p.flashTimer > 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fillRect(-12, -10, 24, 18);
    }
    ctx.restore();

    // Jersey outline
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1.4;
    this.roundedRectPath(ctx, -11.5, -10, 23, 17, 6);
    ctx.stroke();

    // Back jersey number
    ctx.font = '800 9.5px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const isLightJersey =
      primary.toLowerCase() === '#f8fafc' ||
      primary.toLowerCase() === '#ffffff' ||
      primary.toLowerCase() === '#eab308' ||
      primary.toLowerCase() === '#f59e0b';
    ctx.fillStyle = isLightJersey ? '#0f172a' : '#f8fafc';
    ctx.fillText(String(p.spec.number), 0, -1);

    // Head
    ctx.fillStyle = p.spec.skin;
    ctx.beginPath();
    ctx.arc(0, -15, 7.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Hair cap oriented slightly with movement
    ctx.fillStyle = p.spec.hair;
    ctx.beginPath();
    ctx.arc(0, -16.8, 6.4, Math.PI * 0.92, Math.PI * 2.08);
    ctx.fill();

    ctx.restore();

    // Floating FIFA chevron indicator above controlled player
    const mySide = engine.remoteMode ? engine.localSide : 'home';
    const myControlId = mySide === 'home' ? engine.homeControlId : engine.awayControlId;
    const oppControlId = mySide === 'home' ? engine.awayControlId : engine.homeControlId;
    const isMyActive = engine.phase !== 'TITLE' && p.id === myControlId;
    const isOppActive =
      engine.phase !== 'TITLE' &&
      engine.config.mode === '2P' &&
      p.id === oppControlId;

    if (isMyActive || isOppActive) {
      const bob = Math.sin(engine.time * 6.5) * 2.2;
      const color = isMyActive ? '#a3e635' : '#38bdf8';
      ctx.save();
      ctx.fillStyle = color;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 29 + bob);
      ctx.lineTo(p.x - 6.5, p.y - 39 + bob);
      ctx.lineTo(p.x + 6.5, p.y - 39 + bob);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Thin stamina bar beneath active player when below 92%
      if (p.stamina < 92) {
        const bw = 28;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
        ctx.fillRect(p.x - bw / 2, p.y + 18, bw, 3.5);
        ctx.fillStyle = p.stamina < 25 ? '#ef4444' : p.stamina < 55 ? '#facc15' : '#4ade80';
        ctx.fillRect(p.x - bw / 2, p.y + 18, bw * (p.stamina / 100), 3.5);
      }
      ctx.restore();
    }
  }

  private drawBall(ctx: CanvasRenderingContext2D, engine: SoccerEngine): void {
    const b = engine.ball;

    // Vivid motion ribbon trail on power & finesse shots
    if (b.trail.length > 1) {
      ctx.save();
      for (let i = 1; i < b.trail.length; i++) {
        const prev = b.trail[i - 1];
        const curr = b.trail[i];
        const frac = i / b.trail.length;
        ctx.strokeStyle = curr.color ?? '#ffffff';
        ctx.globalAlpha = Math.max(0, curr.alpha * (b.shotActive ? 0.55 : 0.28));
        ctx.lineWidth = BALL_RADIUS * 1.45 * frac;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y - prev.z * 0.8);
        ctx.lineTo(curr.x, curr.y - curr.z * 0.8);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Aerial cross / lofted pass timing ring on the grass for easy header timing!
    if (!b.ownerId && !b.shotActive && b.z >= 14) {
      const sweetSpot = b.z <= 76;
      ctx.save();
      ctx.strokeStyle = sweetSpot
        ? 'rgba(253, 224, 71, 0.78)'
        : 'rgba(255, 255, 255, 0.42)';
      ctx.lineWidth = sweetSpot ? 2.4 : 1.6;
      ctx.beginPath();
      ctx.ellipse(b.x, b.y + 3, 14 + b.z * 0.08, 8.5 + b.z * 0.05, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Height-projected ground shadow
    const shadowScale = Math.max(0.45, 1 - b.z / 260);
    const shadowAlpha = Math.max(0.14, 0.42 - b.z / 300);
    ctx.fillStyle = `rgba(0, 0, 0, ${shadowAlpha})`;
    ctx.beginPath();
    ctx.ellipse(
      b.x + b.z * 0.14,
      b.y + 3 + b.z * 0.08,
      BALL_RADIUS * 1.18 * shadowScale,
      BALL_RADIUS * 0.72 * shadowScale,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();

    // Actual ball scaled slightly bigger when airborne (perspective!)
    const visualScale = 1 + Math.min(0.48, b.z / 240);
    const r = BALL_RADIUS * visualScale;
    const drawY = b.y - b.z * 0.85;

    ctx.save();
    ctx.translate(b.x, drawY);
    ctx.rotate(b.rollAngle);

    // Classic match ball gradient
    const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.75, '#f1f5f9');
    g.addColorStop(1, '#94a3b8');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    // Rotating pentagon seam panels
    ctx.fillStyle = '#0f172a';
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r * 0.56, Math.sin(a) * r * 0.56, r * 0.28, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D, engine: SoccerEngine): void {
    for (const pt of engine.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pt.alpha);
      ctx.translate(pt.x, pt.y - pt.z * 0.7);
      ctx.rotate(pt.rot);
      ctx.fillStyle = pt.color;
      if (pt.kind === 'CONFETTI') {
        ctx.fillRect(-pt.size / 2, -pt.size / 3, pt.size, pt.size * 0.65);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, pt.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private ensureLightCache(isNight: boolean): void {
    const key = isNight ? 'NIGHT' : 'DAY';
    if (this.lightCache && this.cachedLightKey === key) return;
    this.cachedLightKey = key;

    const canvas = document.createElement('canvas');
    canvas.width = WORLD_WIDTH;
    canvas.height = WORLD_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (isNight) {
      const corners = [
        { x: PITCH_LEFT - 40, y: PITCH_TOP - 40 },
        { x: PITCH_RIGHT + 40, y: PITCH_TOP - 40 },
        { x: PITCH_LEFT - 40, y: PITCH_BOTTOM + 40 },
        { x: PITCH_RIGHT + 40, y: PITCH_BOTTOM + 40 },
      ];
      for (const c of corners) {
        const grad = ctx.createRadialGradient(c.x, c.y, 10, c.x, c.y, 480);
        grad.addColorStop(0, 'rgba(255, 250, 230, 0.16)');
        grad.addColorStop(1, 'rgba(255, 250, 230, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(c.x - 480, c.y - 480, 960, 960);
      }
    } else {
      const grad = ctx.createLinearGradient(PITCH_LEFT, PITCH_TOP, PITCH_RIGHT, PITCH_BOTTOM);
      grad.addColorStop(0, 'rgba(255, 245, 200, 0.11)');
      grad.addColorStop(0.45, 'rgba(255, 245, 200, 0.03)');
      grad.addColorStop(1, 'rgba(255, 245, 200, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(PITCH_LEFT - 60, PITCH_TOP - 60, PITCH_WIDTH + 120, PITCH_HEIGHT + 120);
    }

    this.lightCache = canvas;
  }

  private drawFloodlights(ctx: CanvasRenderingContext2D, time: number): void {
    this.ensureLightCache(true);
    if (!this.lightCache) return;
    ctx.save();
    ctx.globalAlpha = 0.85 + Math.sin(time * 1.4) * 0.15;
    ctx.drawImage(this.lightCache, 0, 0);
    ctx.restore();
  }

  private drawSunbeams(ctx: CanvasRenderingContext2D, time: number): void {
    this.ensureLightCache(false);
    if (!this.lightCache) return;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.88 + Math.sin(time * 0.4) * 0.12;
    ctx.drawImage(this.lightCache, 0, 0);
    ctx.restore();
  }

  private drawMinimap(
    ctx: CanvasRenderingContext2D,
    engine: SoccerEngine,
    viewW: number,
    viewH: number
  ): void {
    const mw = viewW < 640 ? 132 : 178;
    const mh = mw * (PITCH_HEIGHT / PITCH_WIDTH);
    const mx = (viewW - mw) / 2;
    const my = viewH - mh - (viewW < 640 ? 10 : 16);

    ctx.save();
    ctx.fillStyle = 'rgba(7, 13, 20, 0.68)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 1.2;
    this.roundedRectPath(ctx, mx, my, mw, mh, 6);
    ctx.fill();
    ctx.stroke();

    // Inner field markings
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(mx + mw / 2, my + 2);
    ctx.lineTo(mx + mw / 2, my + mh - 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(mx + mw / 2, my + mh / 2, mh * 0.15, 0, Math.PI * 2);
    ctx.stroke();

    const toX = (wx: number) => mx + ((wx - PITCH_LEFT) / PITCH_WIDTH) * mw;
    const toY = (wy: number) => my + ((wy - PITCH_TOP) / PITCH_HEIGHT) * mh;

    const myControlId =
      engine.remoteMode && engine.localSide === 'away'
        ? engine.awayControlId
        : engine.homeControlId;
    for (const p of engine.players) {
      const team = p.side === 'home' ? engine.homeTeam : engine.awayTeam;
      ctx.fillStyle = p.index === 0 ? team.gkColor : team.primary;
      const isMine = p.id === myControlId;
      const r = isMine ? 4 : 2.8;
      ctx.beginPath();
      ctx.arc(toX(p.x), toY(p.y), r, 0, Math.PI * 2);
      ctx.fill();
      if (isMine) {
        ctx.strokeStyle = '#a3e635';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }

    // Ball dot
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(toX(engine.ball.x), toY(engine.ball.y), 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
