// Deterministic ?shot= staging scenes for cover, strike, goal, and full-time screenshots.

import { PITCH } from './config.js';
import { triggerGoalCelebration } from './crowd.js';
import { triggerNetImpact } from './physics.js';
import { PHASES } from './state.js';

function setPlayerPose(players, id, x, y, facing, stamina = 82, extra = {}) {
  const player = players.find((p) => p.id === id);
  if (!player) return;
  player.x = x;
  player.y = y;
  player.vx = extra.vx ?? 0;
  player.vy = extra.vy ?? 0;
  player.facing = facing;
  player.stamina = stamina;
  player.diveTimer = extra.diveTimer ?? 0;
  player.diveDirX = extra.diveDirX ?? 0;
  player.diveDirY = extra.diveDirY ?? 0;
  player.sprinting = extra.sprinting ?? false;
}

export function stageCoverBackdrop(world) {
  const { players, ball, input } = world;
  // Attractive open-play passing triangle with through ball streaking from #7 toward #9
  setPlayerPose(players, 'home-gk', PITCH.left + 32, PITCH.cy + 4, 0, 100);
  setPlayerPose(players, 'home-def', 430, 468, -0.35, 84);
  setPlayerPose(players, 'home-wng', 600, 260, 0.62, 68, { sprinting: true });
  setPlayerPose(players, 'home-str', 796, 444, -0.22, 46);

  setPlayerPose(players, 'away-gk', PITCH.right - 30, PITCH.cy - 6, Math.PI, 100);
  setPlayerPose(players, 'away-def', 876, 385, 2.8, 76);
  setPlayerPose(players, 'away-wng', 705, 538, 2.55, 62);
  setPlayerPose(players, 'away-str', 540, 380, 2.95, 34);

  // Ball mid-flight right along the #7 -> #9 triangle edge with glowing cyan trail
  ball.ownerId = null;
  ball.x = 718;
  ball.y = 366;
  ball.z = 8;
  ball.vx = 365;
  ball.vy = 328;
  ball.vz = 14;
  ball.shotType = 'through';
  ball.lastTouchTeam = 'home';
  ball.trail = [];
  for (let i = 14; i >= 1; i -= 1) {
    const t = i / 14;
    ball.trail.push({
      x: 718 - t * (718 - 614),
      y: 366 - t * (366 - 274),
      z: Math.max(0, 8 * (1 - t * 0.7)),
      type: 'through',
      speed: 485,
    });
  }

  input.mouseX = 796;
  input.mouseY = 444;
  world.activePlayerId = 'home-str';
}

export function applyStagedShot(world, shotName) {
  const { state, players, ball, nets, crowd, input } = world;

  if (shotName === 'cover') {
    state.phase = PHASES.PLAY;
    state.half = 1;
    state.clockRemaining = 72;
    state.score.home = 1;
    state.score.away = 1;
    state.stats.home = { shots: 4, shotsOnTarget: 3, passes: 14, possessionTicks: 320 };
    state.stats.away = { shots: 3, shotsOnTarget: 2, passes: 11, possessionTicks: 260 };
    stageCoverBackdrop(world);
    crowd.excitement = 0.48;
    return { name: 'cover', freezeSimulation: true, forcedShotArc: null };
  }

  if (shotName === 'strike') {
    state.phase = PHASES.PLAY;
    state.half = 2;
    state.clockRemaining = 44;
    state.score.home = 1;
    state.score.away = 1;
    state.stats.home = { shots: 7, shotsOnTarget: 5, passes: 23, possessionTicks: 540 };
    state.stats.away = { shots: 5, shotsOnTarget: 3, passes: 19, possessionTicks: 460 };

    setPlayerPose(players, 'home-gk', PITCH.left + 32, PITCH.cy, 0, 100);
    setPlayerPose(players, 'home-def', 625, 452, -0.1, 79);
    setPlayerPose(players, 'home-wng', 875, 224, 0.45, 64);
    setPlayerPose(players, 'home-str', 852, 438, -0.34, 48);

    // Diving keeper stretching toward top-right corner
    setPlayerPose(players, 'away-gk', PITCH.right - 36, PITCH.cy - 26, -1.32, 100, {
      diveTimer: 0.34,
      diveDirX: 0.16,
      diveDirY: -0.98,
    });
    setPlayerPose(players, 'away-def', 964, 472, 2.75, 52);
    setPlayerPose(players, 'away-wng', 825, 560, 2.2, 62);
    setPlayerPose(players, 'away-str', 670, 326, 0.25, 70);

    // Rising thunderbolt arcing visibly with separate shadow on grass
    ball.ownerId = null;
    ball.x = 1044;
    ball.y = 382;
    ball.z = 48;
    ball.vx = 680;
    ball.vy = -195;
    ball.vz = 62;
    ball.shotType = 'shot';
    ball.lastTouchTeam = 'home';
    ball.trail = [];
    for (let i = 16; i >= 1; i -= 1) {
      const frac = i / 16;
      ball.trail.push({
        x: 1044 - frac * (1044 - 870),
        y: 382 + frac * (434 - 382),
        z: Math.max(0, 48 * (1 - frac * 0.92)),
        type: 'shot',
        speed: 740,
      });
    }

    input.mouseX = PITCH.right;
    input.mouseY = 342;
    world.activePlayerId = 'home-str';
    crowd.excitement = 0.88;

    return {
      name: 'strike',
      freezeSimulation: true,
      forcedShotArc: {
        x: 852,
        y: 438,
        charge: 0.84,
        aimAngle: -0.34,
        spreadRad: 0.055,
      },
    };
  }

  if (shotName === 'goal') {
    state.phase = PHASES.GOAL;
    state.phaseTimer = 1.3;
    state.half = 1;
    state.clockRemaining = 53;
    state.score.home = 1;
    state.score.away = 0;
    state.bannerText = 'GOL!';
    state.bannerSubtext = 'ELANG MERAH #9';
    state.bannerTeam = 'home';
    state.bannerTimer = 1.3;

    setPlayerPose(players, 'home-gk', PITCH.left + 44, PITCH.cy, 0, 100);
    setPlayerPose(players, 'home-def', 665, 420, 0, 88);
    setPlayerPose(players, 'home-wng', 960, 265, 0.55, 76);
    setPlayerPose(players, 'home-str', 975, 445, -0.25, 62);

    setPlayerPose(players, 'away-gk', PITCH.right - 34, PITCH.cy + 36, 1.45, 100, {
      diveTimer: 0.22,
      diveDirX: 0.1,
      diveDirY: 0.99,
    });
    setPlayerPose(players, 'away-def', 1020, 504, 2.8, 56);
    setPlayerPose(players, 'away-wng', 865, 540, 0.1, 68);
    setPlayerPose(players, 'away-str', 715, 315, 0.1, 74);

    // Ball bulging the back right net
    ball.ownerId = null;
    ball.x = PITCH.right + 36;
    ball.y = 374;
    ball.z = 16;
    ball.vx = 180;
    ball.vy = -12;
    ball.shotType = 'shot';
    ball.trail = [];
    for (let i = 10; i >= 1; i -= 1) {
      ball.trail.push({
        x: ball.x - i * 14,
        y: ball.y + i * 3.8,
        z: 16 + i * 0.5,
        type: 'shot',
        speed: 620,
      });
    }

    triggerNetImpact(nets, 'right', 374, 1.85);
    nets.right.bulge = 78;
    nets.right.shake = 0.95;

    triggerGoalCelebration(crowd, 'home');
    // Advance confetti a fraction of a second so it fills the stadium dramatically
    for (let step = 0; step < 18; step += 1) {
      for (const c of crowd.confetti) {
        c.x += c.vx * (1 / 60);
        c.y += c.vy * (1 / 60);
        c.vy += 175 * (1 / 60);
        c.rot += c.vrot * (1 / 60);
      }
    }
    crowd.time = 0.42;
    world.activePlayerId = 'home-str';
    return { name: 'goal', freezeSimulation: true, forcedShotArc: null };
  }

  if (shotName === 'fulltime') {
    state.phase = PHASES.FULLTIME;
    state.half = 2;
    state.clockRemaining = 0;
    state.score.home = 3;
    state.score.away = 2;
    state.stats.home = { shots: 11, shotsOnTarget: 7, passes: 38, possessionTicks: 5400 };
    state.stats.away = { shots: 8, shotsOnTarget: 5, passes: 31, possessionTicks: 4600 };
    setPlayerPose(players, 'home-gk', PITCH.left + 44, PITCH.cy, 0, 100);
    setPlayerPose(players, 'home-def', 238, 285, 0.2, 58);
    setPlayerPose(players, 'home-wng', 265, 535, -0.3, 44);
    setPlayerPose(players, 'home-str', 1010, 268, 0.6, 38);
    setPlayerPose(players, 'away-gk', PITCH.right - 42, PITCH.cy, Math.PI, 100);
    setPlayerPose(players, 'away-def', 1035, 530, 2.7, 42);
    setPlayerPose(players, 'away-wng', 990, 390, 3.0, 48);
    setPlayerPose(players, 'away-str', 250, 412, -0.1, 35);
    ball.ownerId = null;
    ball.x = PITCH.cx;
    ball.y = PITCH.cy;
    ball.z = 0;
    ball.trail = [];
    crowd.celebrationTimer = 1.4;
    crowd.celebratingTeam = 'home';
    return { name: 'fulltime', freezeSimulation: true, forcedShotArc: null };
  }

  return null;
}
