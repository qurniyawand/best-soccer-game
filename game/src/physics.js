// Ball 3D kinematics (x, y, z height), bounces, goal posts, crossbar, nets, and restarts.

import { GOAL, PHYSICS, PITCH, clamp, hypot2 } from './config.js';
import { PHASES, pushMatchEvent, recordGoal, triggerCrossbarCallout } from './state.js';

export function createBall() {
  return {
    x: PITCH.cx,
    y: PITCH.cy,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    r: PHYSICS.ballRadius,
    spinAngle: 0,
    ownerId: null,
    lastTouchTeam: null,
    lastTouchPlayer: null,
    shotType: 'none', // 'none' | 'pass' | 'through' | 'shot'
    trail: [],
    bounceRipples: [],
    crossbarSparks: [],
  };
}

export function createNetState() {
  return {
    left: { bulge: 0, velocity: 0, impactY: PITCH.cy, shake: 0 },
    right: { bulge: 0, velocity: 0, impactY: PITCH.cy, shake: 0 },
  };
}

export function resetBallAt(ball, x, y) {
  ball.x = x;
  ball.y = y;
  ball.z = 0;
  ball.vx = 0;
  ball.vy = 0;
  ball.vz = 0;
  ball.ownerId = null;
  ball.shotType = 'none';
  ball.trail = [];
}

export function kickBall(ball, vx, vy, vz, player, shotType) {
  const speed = hypot2(vx, vy);
  if (speed > PHYSICS.maxBallSpeed) {
    const scale = PHYSICS.maxBallSpeed / speed;
    vx *= scale;
    vy *= scale;
  }
  ball.vx = vx;
  ball.vy = vy;
  ball.vz = vz;
  ball.ownerId = null;
  ball.lastTouchTeam = player.team;
  ball.lastTouchPlayer = { team: player.team, number: player.number, role: player.role };
  ball.shotType = shotType;
}

export function triggerNetImpact(nets, side, impactY, strength = 1) {
  const net = nets[side];
  net.impactY = clamp(impactY, GOAL.top + 14, GOAL.bottom - 14);
  net.velocity += 240 * strength;
  net.shake = Math.max(net.shake, 1.0 * strength);
}

function updateNetSpring(net, dt) {
  const stiffness = 135;
  const damping = 7.5;
  const accel = -stiffness * net.bulge - damping * net.velocity;
  net.velocity += accel * dt;
  net.bulge += net.velocity * dt;
  if (Math.abs(net.bulge) < 0.05 && Math.abs(net.velocity) < 0.05) {
    net.bulge = 0;
    net.velocity = 0;
  }
  net.shake = Math.max(0, net.shake - dt * 1.45);
}

function spawnCrossbarSparks(ball, x, y, z) {
  for (let i = 0; i < 12; i += 1) {
    const angle = (Math.PI * 2 * i) / 12 + (i % 2) * 0.14;
    const speed = 75 + (i % 4) * 35;
    ball.crossbarSparks.push({
      x,
      y: y - z * 0.65,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 0.36 + (i % 3) * 0.08,
      maxLife: 0.52,
    });
  }
}

function resolveGoalPostCollision(ball, postX, postY, state) {
  if (ball.z > GOAL.crossbarHeight + ball.r) return false;
  const dx = ball.x - postX;
  const dy = ball.y - postY;
  const dist = hypot2(dx, dy);
  const minDist = ball.r + GOAL.postRadius;
  if (dist > 0.0001 && dist < minDist) {
    const nx = dx / dist;
    const ny = dy / dist;
    ball.x = postX + nx * minDist;
    ball.y = postY + ny * minDist;
    const vn = ball.vx * nx + ball.vy * ny;
    if (vn < 0) {
      ball.vx -= (1 + PHYSICS.crossbarRestitution) * vn * nx;
      ball.vy -= (1 + PHYSICS.crossbarRestitution) * vn * ny;
      spawnCrossbarSparks(ball, postX, postY, Math.min(ball.z, GOAL.crossbarHeight * 0.6));
      pushMatchEvent(state, 'post');
    }
    return true;
  }
  return false;
}

function checkCrossbarAndGoal(ball, prevX, state, nets) {
  const insideY = ball.y > GOAL.top + ball.r * 0.35 && ball.y < GOAL.bottom - ball.r * 0.35;
  if (!insideY) return false;

  // Left goal (home defends left, away scores on left)
  const crossedLeftLine = prevX >= PITCH.left - ball.r && ball.x < PITCH.left + ball.r;
  if (crossedLeftLine && ball.vx < -20) {
    const nearBar =
      ball.z >= GOAL.crossbarHeight - ball.r * 1.15 &&
      ball.z <= GOAL.crossbarHeight + ball.r * 1.25;
    if (nearBar) {
      ball.x = PITCH.left + ball.r + 1;
      ball.vx = Math.abs(ball.vx) * PHYSICS.crossbarRestitution;
      ball.vz = Math.max(85, Math.abs(ball.vz) * 0.6 + 60);
      ball.vy += (ball.y - PITCH.cy) * 0.7;
      spawnCrossbarSparks(ball, PITCH.left, ball.y, GOAL.crossbarHeight);
      triggerCrossbarCallout(state);
      return true;
    }
  }

  // Right goal (away defends right, home scores on right)
  const crossedRightLine = prevX <= PITCH.right + ball.r && ball.x > PITCH.right - ball.r;
  if (crossedRightLine && ball.vx > 20) {
    const nearBar =
      ball.z >= GOAL.crossbarHeight - ball.r * 1.15 &&
      ball.z <= GOAL.crossbarHeight + ball.r * 1.25;
    if (nearBar) {
      ball.x = PITCH.right - ball.r - 1;
      ball.vx = -Math.abs(ball.vx) * PHYSICS.crossbarRestitution;
      ball.vz = Math.max(85, Math.abs(ball.vz) * 0.6 + 60);
      ball.vy += (ball.y - PITCH.cy) * 0.7;
      spawnCrossbarSparks(ball, PITCH.right, ball.y, GOAL.crossbarHeight);
      triggerCrossbarCallout(state);
      return true;
    }
  }

  // Whole ball completely over goal line beneath the crossbar
  const underBar = ball.z <= GOAL.crossbarHeight - ball.r * 0.35;
  if (state.phase === PHASES.PLAY && underBar) {
    if (ball.x + ball.r < PITCH.left) {
      triggerNetImpact(nets, 'left', ball.y, clamp(Math.abs(ball.vx) / 360, 0.75, 1.8));
      const scorer =
        ball.lastTouchPlayer && ball.lastTouchPlayer.team === 'away'
          ? ball.lastTouchPlayer
          : { number: 10, role: 'striker' };
      recordGoal(state, 'away', scorer.number, scorer.role);
      return true;
    }
    if (ball.x - ball.r > PITCH.right) {
      triggerNetImpact(nets, 'right', ball.y, clamp(Math.abs(ball.vx) / 360, 0.75, 1.8));
      const scorer =
        ball.lastTouchPlayer && ball.lastTouchPlayer.team === 'home'
          ? ball.lastTouchPlayer
          : { number: 9, role: 'striker' };
      recordGoal(state, 'home', scorer.number, scorer.role);
      return true;
    }
  }
  return false;
}

function confineBallInNet(ball, side, nets) {
  const minY = GOAL.top + ball.r;
  const maxY = GOAL.bottom - ball.r;
  if (ball.y < minY) {
    ball.y = minY;
    ball.vy = Math.abs(ball.vy) * 0.32;
  } else if (ball.y > maxY) {
    ball.y = maxY;
    ball.vy = -Math.abs(ball.vy) * 0.32;
  }

  if (side === 'left') {
    const backX = PITCH.left - GOAL.depth + ball.r + 3;
    if (ball.x < backX) {
      ball.x = backX;
      if (Math.abs(ball.vx) > 25) {
        triggerNetImpact(nets, 'left', ball.y, clamp(Math.abs(ball.vx) / 320, 0.4, 1.5));
      }
      ball.vx = Math.abs(ball.vx) * 0.18;
      ball.vy *= 0.45;
    }
  } else {
    const backX = PITCH.right + GOAL.depth - ball.r - 3;
    if (ball.x > backX) {
      ball.x = backX;
      if (Math.abs(ball.vx) > 25) {
        triggerNetImpact(nets, 'right', ball.y, clamp(Math.abs(ball.vx) / 320, 0.4, 1.5));
      }
      ball.vx = -Math.abs(ball.vx) * 0.18;
      ball.vy *= 0.45;
    }
  }
  ball.vx *= 0.92;
  ball.vy *= 0.92;
}

function resolvePitchBounds(ball, state) {
  const insideGoalMouth = ball.y > GOAL.top + ball.r * 0.4 && ball.y < GOAL.bottom - ball.r * 0.4;

  // Top & bottom touchlines: soft mini-stadium rebound cushion keeps 4v4 flow brisk
  if (ball.y - ball.r < PITCH.top) {
    ball.y = PITCH.top + ball.r;
    ball.vy = Math.abs(ball.vy) * PHYSICS.wallRestitution;
    ball.vx *= 0.92;
  } else if (ball.y + ball.r > PITCH.bottom) {
    ball.y = PITCH.bottom - ball.r;
    ball.vy = -Math.abs(ball.vy) * PHYSICS.wallRestitution;
    ball.vx *= 0.92;
  }

  // Left endline outside goal or sailing over the crossbar
  if (ball.x - ball.r < PITCH.left && (!insideGoalMouth || ball.z > GOAL.crossbarHeight - ball.r * 0.35)) {
    if (insideGoalMouth && ball.z > GOAL.crossbarHeight) {
      // Sailed over the bar -> goal kick reset for home keeper
      ball.x = PITCH.left + 42;
      ball.y = PITCH.cy;
      ball.z = 0;
      ball.vx = 95;
      ball.vy = (state.rng() - 0.5) * 60;
      ball.vz = 0;
      ball.shotType = 'none';
      state.calloutText = 'OVER THE BAR!';
      state.calloutTimer = 1.1;
      return;
    }
    ball.x = PITCH.left + ball.r;
    ball.vx = Math.abs(ball.vx) * PHYSICS.wallRestitution;
    ball.vy *= 0.92;
  }

  // Right endline outside goal or sailing over the crossbar
  if (ball.x + ball.r > PITCH.right && (!insideGoalMouth || ball.z > GOAL.crossbarHeight - ball.r * 0.35)) {
    if (insideGoalMouth && ball.z > GOAL.crossbarHeight) {
      ball.x = PITCH.right - 42;
      ball.y = PITCH.cy;
      ball.z = 0;
      ball.vx = -95;
      ball.vy = (state.rng() - 0.5) * 60;
      ball.vz = 0;
      ball.shotType = 'none';
      state.calloutText = 'OVER THE BAR!';
      state.calloutTimer = 1.1;
      return;
    }
    ball.x = PITCH.right - ball.r;
    ball.vx = -Math.abs(ball.vx) * PHYSICS.wallRestitution;
    ball.vy *= 0.92;
  }
}

export function stepBallPhysics(ball, state, nets, dt) {
  updateNetSpring(nets.left, dt);
  updateNetSpring(nets.right, dt);

  for (let i = ball.bounceRipples.length - 1; i >= 0; i -= 1) {
    ball.bounceRipples[i].life -= dt;
    if (ball.bounceRipples[i].life <= 0) {
      ball.bounceRipples.splice(i, 1);
    }
  }
  for (let i = ball.crossbarSparks.length - 1; i >= 0; i -= 1) {
    const s = ball.crossbarSparks[i];
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.vx *= 0.92;
    s.vy *= 0.92;
    s.life -= dt;
    if (s.life <= 0) {
      ball.crossbarSparks.splice(i, 1);
    }
  }

  const prevX = ball.x;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;

  // Vertical motion (height above grass)
  if (ball.z > 0 || ball.vz > 0) {
    ball.z += ball.vz * dt;
    ball.vz -= PHYSICS.gravity * dt;
    if (ball.z <= 0) {
      ball.z = 0;
      if (Math.abs(ball.vz) > 48) {
        ball.vz = -ball.vz * PHYSICS.bounceRestitution;
        ball.vx *= 0.92;
        ball.vy *= 0.92;
        ball.bounceRipples.push({ x: ball.x, y: ball.y, life: 0.34, maxLife: 0.34 });
      } else {
        ball.vz = 0;
      }
    }
  }

  // Friction / aerodynamic drag
  const drag = ball.z > 1 ? PHYSICS.airDrag : PHYSICS.groundFriction;
  const frameFactor = Math.pow(drag, dt * 60);
  ball.vx *= frameFactor;
  ball.vy *= frameFactor;

  const speed = hypot2(ball.vx, ball.vy);
  if (speed < 5 && ball.z === 0) {
    ball.vx = 0;
    ball.vy = 0;
    if (ball.shotType !== 'none') ball.shotType = 'none';
  }
  ball.spinAngle += (speed * dt) / Math.max(ball.r, 1);

  // Goal posts (all 4 corners of the two goal mouths)
  resolveGoalPostCollision(ball, PITCH.left, GOAL.top, state);
  resolveGoalPostCollision(ball, PITCH.left, GOAL.bottom, state);
  resolveGoalPostCollision(ball, PITCH.right, GOAL.top, state);
  resolveGoalPostCollision(ball, PITCH.right, GOAL.bottom, state);

  // Crossbar and whole-ball goal detection
  const scoredOrBar = checkCrossbarAndGoal(ball, prevX, state, nets);

  // Net containment during goal celebration or after crossing line
  if (ball.x < PITCH.left && ball.y > GOAL.top && ball.y < GOAL.bottom && ball.z <= GOAL.crossbarHeight) {
    confineBallInNet(ball, 'left', nets);
  } else if (ball.x > PITCH.right && ball.y > GOAL.top && ball.y < GOAL.bottom && ball.z <= GOAL.crossbarHeight) {
    confineBallInNet(ball, 'right', nets);
  } else if (!scoredOrBar && state.phase === PHASES.PLAY) {
    resolvePitchBounds(ball, state);
  }

  // Motion trail for fast balls, through balls, and rising shots
  if (speed > 210 || ball.z > 6) {
    ball.trail.push({
      x: ball.x,
      y: ball.y,
      z: ball.z,
      type: ball.shotType,
      speed,
    });
    if (ball.trail.length > PHYSICS.trailMaxPoints) {
      ball.trail.shift();
    }
  } else if (ball.trail.length > 0) {
    ball.trail.shift();
  }
}
