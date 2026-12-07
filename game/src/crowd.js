// Four-sided animated mini-stadium crowd, goal celebrations, gasps, and confetti.

import { PITCH, TEAMS, VIEWPORT, createRng } from './config.js';

const HOME_COLORS = ['#EF4444', '#DC2626', '#F8FAFC', '#FCA5A5', '#FACC15'];
const AWAY_COLORS = ['#2563EB', '#1D4ED8', '#FACC15', '#93C5FD', '#F8FAFC'];
const NEUTRAL_COLORS = ['#F59E0B', '#E2E8F0', '#94A3B8', '#38BDF8', '#FB7185'];

function pickFanColor(section, rng) {
  const roll = rng();
  if (section === 'home') {
    if (roll < 0.78) return HOME_COLORS[Math.floor(rng() * HOME_COLORS.length)];
    return NEUTRAL_COLORS[Math.floor(rng() * NEUTRAL_COLORS.length)];
  }
  if (section === 'away') {
    if (roll < 0.78) return AWAY_COLORS[Math.floor(rng() * AWAY_COLORS.length)];
    return NEUTRAL_COLORS[Math.floor(rng() * NEUTRAL_COLORS.length)];
  }
  return NEUTRAL_COLORS[Math.floor(rng() * NEUTRAL_COLORS.length)];
}

export function createCrowd(seed = 20261207) {
  const rng = createRng(seed ^ 0x51a9c3);
  const fans = [];

  // North stand (top, split cleanly around top-center scoreboard)
  const northRows = [22, 42, 62, 82];
  for (let row = 0; row < northRows.length; row += 1) {
    const y = northRows[row];
    for (let x = 36; x <= VIEWPORT.width - 36; x += 21) {
      // Leave clean space behind the top-center broadcast scoreboard
      if (x > 395 && x < 885 && y < 78) continue;
      const section = x < VIEWPORT.width / 2 ? 'home' : 'away';
      fans.push({
        x: x + (rng() - 0.5) * 6,
        y: y + (rng() - 0.5) * 4,
        r: 4.5 + rng() * 1.4,
        color: pickFanColor(section, rng),
        section,
        phase: rng() * Math.PI * 2,
        jumpAmp: 0.75 + rng() * 0.55,
        stand: 'north',
        row,
      });
    }
  }

  // South stand (bottom, above thin control strip)
  const southRows = [726, 744, 762];
  for (let row = 0; row < southRows.length; row += 1) {
    const y = southRows[row];
    for (let x = 36; x <= VIEWPORT.width - 36; x += 21) {
      const section = x < VIEWPORT.width / 2 ? 'home' : 'away';
      fans.push({
        x: x + (rng() - 0.5) * 6,
        y: y + (rng() - 0.5) * 3.5,
        r: 4.4 + rng() * 1.3,
        color: pickFanColor(section, rng),
        section,
        phase: rng() * Math.PI * 2,
        jumpAmp: 0.75 + rng() * 0.55,
        stand: 'south',
        row,
      });
    }
  }

  // West stand (left side, flanking left goal)
  const westCols = [18, 38, 56];
  for (let col = 0; col < westCols.length; col += 1) {
    const x = westCols[col];
    for (let y = 114; y <= 696; y += 21) {
      if (col === 2 && y > 304 && y < 512) continue;
      fans.push({
        x: x + (rng() - 0.5) * 4,
        y: y + (rng() - 0.5) * 5,
        r: 4.4 + rng() * 1.3,
        color: pickFanColor('home', rng),
        section: 'home',
        phase: rng() * Math.PI * 2,
        jumpAmp: 0.8 + rng() * 0.5,
        stand: 'west',
        row: col,
      });
    }
  }

  // East stand (right side, flanking right goal)
  const eastCols = [1262, 1242, 1224];
  for (let col = 0; col < eastCols.length; col += 1) {
    const x = eastCols[col];
    for (let y = 114; y <= 696; y += 21) {
      if (col === 2 && y > 304 && y < 512) continue;
      fans.push({
        x: x + (rng() - 0.5) * 4,
        y: y + (rng() - 0.5) * 5,
        r: 4.4 + rng() * 1.3,
        color: pickFanColor('away', rng),
        section: 'away',
        phase: rng() * Math.PI * 2,
        jumpAmp: 0.8 + rng() * 0.5,
        stand: 'east',
        row: col,
      });
    }
  }

  return {
    fans,
    time: 0,
    excitement: 0.15,
    celebrationTimer: 0,
    celebratingTeam: null,
    gaspTimer: 0,
    confetti: [],
    flashbulbs: [],
    rng,
  };
}

export function triggerGoalCelebration(crowd, team) {
  crowd.celebrationTimer = 2.4;
  crowd.celebratingTeam = team;
  crowd.excitement = 1.0;

  const palette =
    team === 'home'
      ? [TEAMS.home.primary, TEAMS.home.secondary, TEAMS.home.accent, '#FCA5A5', '#FDE047']
      : [TEAMS.away.primary, TEAMS.away.secondary, TEAMS.away.accent, '#FFFFFF', '#60A5FA'];

  // Burst stadium confetti from all four corners and behind the scored goal
  const origins = [
    { x: PITCH.left + 30, y: PITCH.top + 10 },
    { x: PITCH.right - 30, y: PITCH.top + 10 },
    { x: PITCH.cx - 220, y: 88 },
    { x: PITCH.cx + 220, y: 88 },
    { x: team === 'home' ? PITCH.right - 10 : PITCH.left + 10, y: PITCH.cy },
  ];

  for (let i = 0; i < 140; i += 1) {
    const origin = origins[i % origins.length];
    const angle = crowd.rng() * Math.PI * 2;
    const speed = 75 + crowd.rng() * 290;
    crowd.confetti.push({
      x: origin.x + (crowd.rng() - 0.5) * 90,
      y: origin.y + (crowd.rng() - 0.5) * 50,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 90,
      w: 5 + crowd.rng() * 6,
      h: 3 + crowd.rng() * 4,
      rot: crowd.rng() * Math.PI * 2,
      vrot: (crowd.rng() - 0.5) * 11,
      color: palette[Math.floor(crowd.rng() * palette.length)],
      life: 1.6 + crowd.rng() * 1.4,
      maxLife: 3.0,
    });
  }

  for (let i = 0; i < 18; i += 1) {
    const fan = crowd.fans[Math.floor(crowd.rng() * crowd.fans.length)];
    crowd.flashbulbs.push({
      x: fan.x,
      y: fan.y,
      life: 0.25 + crowd.rng() * 0.35,
      maxLife: 0.6,
    });
  }
}

export function triggerCrowdGasp(crowd) {
  crowd.gaspTimer = 0.95;
  crowd.excitement = Math.max(crowd.excitement, 0.85);
}

export function updateCrowd(crowd, ball, dt) {
  crowd.time += dt;
  if (crowd.celebrationTimer > 0) {
    crowd.celebrationTimer = Math.max(0, crowd.celebrationTimer - dt);
  }
  if (crowd.gaspTimer > 0) {
    crowd.gaspTimer = Math.max(0, crowd.gaspTimer - dt);
  }

  // Excitement rises smoothly when ball enters either penalty area or travels fast
  const nearLeftGoal = ball.x < PITCH.left + PITCH.penaltyDepth + 40;
  const nearRightGoal = ball.x > PITCH.right - PITCH.penaltyDepth - 40;
  const targetExcitement =
    crowd.celebrationTimer > 0
      ? 1.0
      : nearLeftGoal || nearRightGoal || ball.z > 14
        ? 0.68
        : 0.18;
  crowd.excitement += (targetExcitement - crowd.excitement) * Math.min(1, dt * 3.5);

  for (let i = crowd.confetti.length - 1; i >= 0; i -= 1) {
    const c = crowd.confetti[i];
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.vy += 175 * dt;
    c.vx *= 0.975;
    c.rot += c.vrot * dt;
    c.life -= dt;
    if (c.life <= 0) {
      crowd.confetti.splice(i, 1);
    }
  }

  for (let i = crowd.flashbulbs.length - 1; i >= 0; i -= 1) {
    crowd.flashbulbs[i].life -= dt;
    if (crowd.flashbulbs[i].life <= 0) {
      crowd.flashbulbs.splice(i, 1);
    }
  }
}
