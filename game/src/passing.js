// Short passing, charged through balls, passing triangle detection, and tackles.

import { PASS_TUNING, PITCH, PLAYER_TUNING, clamp, hypot2 } from './config.js';
import { kickBall } from './physics.js';
import { pushMatchEvent, recordPassStat } from './state.js';

export function findBestPassTarget(passer, teammates, aimX, aimY) {
  const aimDx = aimX - passer.x;
  const aimDy = aimY - passer.y;
  const aimLen = hypot2(aimDx, aimDy) || 1;
  const aimNx = aimDx / aimLen;
  const aimNy = aimDy / aimLen;

  let best = null;
  let bestScore = Infinity;

  for (const mate of teammates) {
    if (mate.id === passer.id || mate.isKeeper) continue;
    const dx = mate.x - passer.x;
    const dy = mate.y - passer.y;
    const dist = hypot2(dx, dy);
    if (dist < 28) continue;
    const dot = clamp((dx * aimNx + dy * aimNy) / dist, -1, 1);
    const angle = Math.acos(dot);
    if (angle > PASS_TUNING.assistAngleRad + 0.35) continue;
    // Favor close angular alignment to the aim line, with mild distance tie-breaker
    const score = angle * 420 + dist * 0.24;
    if (score < bestScore) {
      bestScore = score;
      best = mate;
    }
  }
  return best;
}

export function computeThroughBallPoint(passer, aimX, aimY, holdSeconds) {
  const ratio = clamp(
    (holdSeconds - PASS_TUNING.throughHoldThreshold) /
      (PASS_TUNING.maxThroughHold - PASS_TUNING.throughHoldThreshold),
    0,
    1,
  );
  const dx = aimX - passer.x;
  const dy = aimY - passer.y;
  const dist = hypot2(dx, dy) || 1;
  const nx = dx / dist;
  const ny = dy / dist;

  const baseDist = clamp(dist, 95, 360);
  const leadExtra = PASS_TUNING.throughMinLead + ratio * (PASS_TUNING.throughMaxLead - PASS_TUNING.throughMinLead);
  const targetX = clamp(passer.x + nx * (baseDist + leadExtra * 0.65), PITCH.left + 26, PITCH.right - 26);
  const targetY = clamp(passer.y + ny * (baseDist + leadExtra * 0.65), PITCH.top + 26, PITCH.bottom - 26);
  const speed = PASS_TUNING.throughMinSpeed + ratio * (PASS_TUNING.throughMaxSpeed - PASS_TUNING.throughMinSpeed);

  return { x: targetX, y: targetY, ratio, speed, nx, ny };
}

export function executeShortPass(passer, teammates, ball, aimX, aimY, state) {
  const target = findBestPassTarget(passer, teammates, aimX, aimY);
  let dirX;
  let dirY;
  let passSpeed = PASS_TUNING.shortPassSpeed;

  if (target) {
    // Lead the teammate gently based on their current velocity
    const dist = hypot2(target.x - passer.x, target.y - passer.y);
    const travelTime = clamp(dist / passSpeed, 0.12, 0.55);
    const leadX = target.x + target.vx * travelTime * 0.45;
    const leadY = target.y + target.vy * travelTime * 0.45;
    const dx = leadX - passer.x;
    const dy = leadY - passer.y;
    const len = hypot2(dx, dy) || 1;
    dirX = dx / len;
    dirY = dy / len;
    passSpeed = clamp(dist * 1.45 + 215, 395, 560);
  } else {
    const dx = aimX - passer.x;
    const dy = aimY - passer.y;
    const len = hypot2(dx, dy) || 1;
    dirX = dx / len;
    dirY = dy / len;
  }

  passer.facing = Math.atan2(dirY, dirX);
  passer.pickupCooldown = PLAYER_TUNING.pickupCooldown + 0.08;
  kickBall(ball, dirX * passSpeed, dirY * passSpeed, 14, passer, 'pass');
  recordPassStat(state, passer.team);
  pushMatchEvent(state, 'kick', { kind: 'pass', power: 0.45 });
  return target;
}

export function executeThroughBall(passer, ball, aimX, aimY, holdSeconds, state) {
  const plan = computeThroughBallPoint(passer, aimX, aimY, holdSeconds);
  const dx = plan.x - passer.x;
  const dy = plan.y - passer.y;
  const len = hypot2(dx, dy) || 1;
  const nx = dx / len;
  const ny = dy / len;

  passer.facing = Math.atan2(ny, nx);
  passer.pickupCooldown = PLAYER_TUNING.pickupCooldown + 0.1;
  // Slight zip loft so a driven through ball glides visibly with a glowing trail
  const loft = 28 + plan.ratio * 42;
  kickBall(ball, nx * plan.speed, ny * plan.speed, loft, passer, 'through');
  recordPassStat(state, passer.team);
  pushMatchEvent(state, 'kick', { kind: 'through', power: 0.65 + plan.ratio * 0.25 });
  return plan;
}

export function executeDefensiveTackle(defender, ball, players, state) {
  if (defender.tackleCooldown > 0) return false;
  const dx = ball.x - defender.x;
  const dy = ball.y - defender.y;
  const dist = hypot2(dx, dy) || 1;
  const nx = dx / dist;
  const ny = dy / dist;

  defender.tackleCooldown = PLAYER_TUNING.tackleCooldown;
  defender.tackleFlash = 0.24;
  defender.stamina = Math.max(0, defender.stamina - PLAYER_TUNING.tackleStaminaCost);
  defender.vx += nx * 175;
  defender.vy += ny * 175;
  defender.facing = Math.atan2(ny, nx);

  if (dist <= PLAYER_TUNING.tackleReach + ball.r && ball.z < 20) {
    if (ball.ownerId) {
      const prevOwner = players.find((p) => p.id === ball.ownerId);
      if (prevOwner && prevOwner.team !== defender.team) {
        prevOwner.pickupCooldown = 0.55;
      }
    }
    ball.ownerId = defender.id;
    ball.lastTouchTeam = defender.team;
    ball.lastTouchPlayer = { team: defender.team, number: defender.number, role: defender.role };
    ball.vx = nx * 110;
    ball.vy = ny * 110;
    ball.vz = 0;
    pushMatchEvent(state, 'tackle');
    return true;
  }
  return false;
}

export function computePassingTriangle(players, team) {
  const outfield = players.filter((p) => p.team === team && !p.isKeeper);
  if (outfield.length < 3) return null;
  return outfield.slice(0, 3).map((p) => ({ x: p.x, y: p.y, id: p.id }));
}
