import type { Difficulty, FormationId } from './types';

// Authentic broadcast pitch world dimensions
export const PITCH_WIDTH = 1440;
export const PITCH_HEIGHT = 900;
export const PITCH_MARGIN_X = 160;
export const PITCH_MARGIN_Y = 130;

export const WORLD_WIDTH = PITCH_WIDTH + PITCH_MARGIN_X * 2;
export const WORLD_HEIGHT = PITCH_HEIGHT + PITCH_MARGIN_Y * 2;

export const PITCH_LEFT = PITCH_MARGIN_X;
export const PITCH_RIGHT = PITCH_MARGIN_X + PITCH_WIDTH;
export const PITCH_TOP = PITCH_MARGIN_Y;
export const PITCH_BOTTOM = PITCH_MARGIN_Y + PITCH_HEIGHT;
export const PITCH_CENTER_X = PITCH_MARGIN_X + PITCH_WIDTH / 2;
export const PITCH_CENTER_Y = PITCH_MARGIN_Y + PITCH_HEIGHT / 2;

export const GOAL_WIDTH = 218;
export const GOAL_DEPTH = 60;
export const GOAL_HEIGHT_Z = 60; // crossbar height
export const GOAL_TOP = PITCH_CENTER_Y - GOAL_WIDTH / 2;
export const GOAL_BOTTOM = PITCH_CENTER_Y + GOAL_WIDTH / 2;
export const POST_RADIUS = 6;

export const PENALTY_BOX_W = 216;
export const PENALTY_BOX_H = 486;
export const SIX_YARD_W = 78;
export const SIX_YARD_H = 264;
export const PENALTY_SPOT_DIST = 148;
export const CENTER_CIRCLE_R = 112;

export const PLAYER_RADIUS = 15;
export const GK_RADIUS = 15.5;
export const BALL_RADIUS = 7.5;

// Physics constants
export const GRAVITY = 940;
export const BALL_GROUND_FRICTION = 0.982; // per 1/60 frame
export const BALL_AIR_DRAG = 0.995;
export const BALL_BOUNCE_RESTITUTION = 0.62;
export const DRIBBLE_OFFSET = 21;
export const SPRINT_DRIBBLE_OFFSET = 25;

// Difficulty tuning parameters (balanced for satisfying attacking play!)
export const DIFFICULTY_TUNING: Record<
  Difficulty,
  {
    label: string;
    speedScale: number;
    reaction: number;       // 0..1 lower = slower decisions
    passError: number;      // radians scatter
    shotError: number;      // vertical spread error
    tackleRange: number;
    tackleAggression: number;
    gkSkill: number;        // 0..1
    gkReactionDelay: number;// seconds before GK reacts to a shot
    shootDecision: number;  // probability eagerness
  }
> = {
  ROOKIE: {
    label: '루키',
    speedScale: 0.76,
    reaction: 0.42,
    passError: 0.17,
    shotError: 0.25,
    tackleRange: 26,
    tackleAggression: 0.3,
    gkSkill: 0.48,
    gkReactionDelay: 0.18,
    shootDecision: 0.52,
  },
  SEMI_PRO: {
    label: '세미프로',
    speedScale: 0.87,
    reaction: 0.64,
    passError: 0.1,
    shotError: 0.15,
    tackleRange: 32,
    tackleAggression: 0.48,
    gkSkill: 0.64,
    gkReactionDelay: 0.11,
    shootDecision: 0.7,
  },
  WORLD_CLASS: {
    label: '월드클래스',
    speedScale: 0.96,
    reaction: 0.82,
    passError: 0.05,
    shotError: 0.09,
    tackleRange: 37,
    tackleAggression: 0.68,
    gkSkill: 0.66,
    gkReactionDelay: 0.1,
    shootDecision: 0.85,
  },
  LEGEND: {
    label: '레전드',
    speedScale: 1.03,
    reaction: 0.95,
    passError: 0.025,
    shotError: 0.05,
    tackleRange: 40,
    tackleAggression: 0.84,
    gkSkill: 0.71,
    gkReactionDelay: 0.09,
    shootDecision: 0.94,
  },
};

// Normalized formation anchors for attacking LEFT -> RIGHT (x in 0..1, y in 0..1)
// Index 0 = GK, 1..6 = outfield
export const FORMATIONS: Record<FormationId, Array<{ x: number; y: number }>> = {
  '2-3-1': [
    { x: 0.035, y: 0.5 },  // GK
    { x: 0.18, y: 0.32 },  // LCB
    { x: 0.18, y: 0.68 },  // RCB
    { x: 0.38, y: 0.18 },  // LM
    { x: 0.34, y: 0.5 },   // CM
    { x: 0.38, y: 0.82 },  // RM
    { x: 0.46, y: 0.5 },   // ST
  ],
  '3-2-1': [
    { x: 0.035, y: 0.5 },  // GK
    { x: 0.19, y: 0.22 },  // LB
    { x: 0.15, y: 0.5 },   // CB
    { x: 0.19, y: 0.78 },  // RB
    { x: 0.36, y: 0.33 },  // CM
    { x: 0.36, y: 0.67 },  // CM
    { x: 0.465, y: 0.5 },  // ST
  ],
  '2-2-2': [
    { x: 0.035, y: 0.5 },  // GK
    { x: 0.19, y: 0.31 },  // LCB
    { x: 0.19, y: 0.69 },  // RCB
    { x: 0.35, y: 0.26 },  // LM
    { x: 0.35, y: 0.74 },  // RM
    { x: 0.46, y: 0.34 },  // LS
    { x: 0.46, y: 0.66 },  // RS
  ],
};
