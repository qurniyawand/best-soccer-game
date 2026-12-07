// Core configuration, stadium geometry, team identities, and deterministic PRNG.

export const VIEWPORT = {
  width: 1280,
  height: 800,
};

export const PITCH = {
  left: 118,
  right: 1162,
  top: 112,
  bottom: 704,
  width: 1044,
  height: 592,
  cx: 640,
  cy: 408,
  stripes: 12,
  centerCircleRadius: 84,
  penaltyDepth: 156,
  penaltyHeight: 344,
  goalBoxDepth: 54,
  goalBoxHeight: 216,
  penaltySpotOffset: 112,
  penaltyArcRadius: 68,
  cornerArcRadius: 22,
};

export const GOAL = {
  openingHeight: 172,
  top: PITCH.cy - 86,
  bottom: PITCH.cy + 86,
  depth: 48,
  postRadius: 6,
  crossbarHeight: 54,
};

export const TEAMS = {
  home: {
    id: 'home',
    name: 'ELANG MERAH',
    shortName: 'ELG',
    primary: '#D92626',
    secondary: '#FFFFFF',
    accent: '#FACC15',
    dark: '#7F1D1D',
    keeperPrimary: '#F59E0B',
    keeperSecondary: '#1E293B',
    attackDir: 1,
  },
  away: {
    id: 'away',
    name: 'SAMUDRA BIRU',
    shortName: 'SMD',
    primary: '#1D63ED',
    secondary: '#FACC15',
    accent: '#38BDF8',
    dark: '#1E3A8A',
    keeperPrimary: '#10B981',
    keeperSecondary: '#0F172A',
    attackDir: -1,
  },
};

export const MATCH_RULES = {
  fixedDt: 1 / 60,
  halfDuration: 90,
  goldenGoalDuration: 60,
  autoStartDelay: 3.0,
  kickoffHoldDuration: 0.45,
  goalCelebrationDuration: 1.45,
  goalSlowMoDuration: 0.42,
  goalSlowMoScale: 0.34,
  halftimeDuration: 1.35,
  defaultSeed: 20261212,
};

export const PHYSICS = {
  ballRadius: 9,
  gravity: 470,
  groundFriction: 0.9835,
  airDrag: 0.996,
  bounceRestitution: 0.56,
  wallRestitution: 0.62,
  crossbarRestitution: 0.72,
  maxBallSpeed: 880,
  trailMaxPoints: 22,
};

export const PLAYER_TUNING = {
  radius: 17,
  baseSpeed: 212,
  sprintMultiplier: 1.38,
  tiredSpeedFactor: 0.68,
  accel: 1380,
  friction: 0.84,
  staminaMax: 100,
  sprintDrainPerSec: 34,
  tackleStaminaCost: 14,
  staminaRegenIdle: 24,
  staminaRegenMove: 11,
  lowStaminaThreshold: 25,
  dribbleReach: 29,
  dribbleHoldOffset: 22,
  tackleReach: 38,
  tackleCooldown: 0.55,
  pickupCooldown: 0.18,
};

export const PASS_TUNING = {
  throughHoldThreshold: 0.17,
  maxThroughHold: 0.85,
  shortPassSpeed: 475,
  throughMinSpeed: 460,
  throughMaxSpeed: 690,
  throughMinLead: 45,
  throughMaxLead: 195,
  assistAngleRad: 0.65,
};

export const SHOT_TUNING = {
  maxChargeTime: 0.78,
  minPowerSpeed: 440,
  maxPowerSpeed: 845,
  minLoftVz: 65,
  maxLoftVz: 255,
  sweetSpotMin: 0.62,
  sweetSpotMax: 0.88,
  baseSpreadRad: 0.04,
  lowStaminaSpreadBonus: 0.16,
  overchargeSpreadBonus: 0.11,
};

export const KEEPER_TUNING = {
  radius: 18,
  patrolSpeed: 248,
  diveSpeed: 465,
  diveDuration: 0.44,
  diveCooldown: 0.62,
  catchHoldDuration: 0.52,
  boxAdvanceMax: 48,
  saveReach: 38,
};

export function createRng(seed) {
  let state = (seed >>> 0) || 1;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

export function hypot2(dx, dy) {
  return Math.sqrt(dx * dx + dy * dy);
}
