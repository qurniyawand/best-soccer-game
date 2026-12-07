// Goalkeeper positioning, shot prediction, athletic diving, saves, and distribution.

import { GOAL, KEEPER_TUNING, PITCH, PLAYER_TUNING, clamp, hypot2 } from './config.js';
import { kickBall } from './physics.js';
import { PHASES, pushMatchEvent, recordPassStat } from './state.js';

function predictGoalLineIntercept(keeper, ball) {
  const isHome = keeper.team === 'home';
  const goalLineX = isHome ? PITCH.left + 20 : PITCH.right - 20;
  const approaching = isHome ? ball.vx < -170 : ball.vx > 170;
  if (!approaching) return null;

  const t = (goalLineX - ball.x) / ball.vx;
  if (t <= 0 || t > 0.85) return null;

  const interceptY = ball.y + ball.vy * t;
  if (interceptY < GOAL.top - 26 || interceptY > GOAL.bottom + 26) return null;

  return {
    x: goalLineX,
    y: clamp(interceptY, GOAL.top + 12, GOAL.bottom - 12),
    timeToImpact: t,
  };
}

function distributeAfterSave(keeper, players, ball, state) {
  const teammates = players.filter((p) => p.team === keeper.team && !p.isKeeper);
  let target = teammates[0];
  let bestScore = -Infinity;

  for (const mate of teammates) {
    let minOpp = Infinity;
    for (const opp of players) {
      if (opp.team === keeper.team) continue;
      minOpp = Math.min(minOpp, hypot2(opp.x - mate.x, opp.y - mate.y));
    }
    const dist = hypot2(mate.x - keeper.x, mate.y - keeper.y);
    const score = minOpp * 1.4 - Math.abs(dist - 250) * 0.35;
    if (score > bestScore) {
      bestScore = score;
      target = mate;
    }
  }

  const destX = target ? target.x : PITCH.cx;
  const destY = target ? target.y : PITCH.cy;
  const dx = destX - keeper.x;
  const dy = destY - keeper.y;
  const len = hypot2(dx, dy) || 1;
  const speed = clamp(len * 1.25 + 195, 410, 560);

  keeper.facing = Math.atan2(dy, dx);
  keeper.pickupCooldown = 0.45;
  kickBall(ball, (dx / len) * speed, (dy / len) * speed, 34, keeper, 'pass');
  recordPassStat(state, keeper.team);
  pushMatchEvent(state, 'kick', { kind: 'pass', power: 0.55 });
}

export function updateGoalkeepers(players, ball, state, dt) {
  for (const keeper of players) {
    if (!keeper.isKeeper) continue;

    if (keeper.diveCooldown > 0) keeper.diveCooldown = Math.max(0, keeper.diveCooldown - dt);
    if (keeper.pickupCooldown > 0) keeper.pickupCooldown = Math.max(0, keeper.pickupCooldown - dt);

    if (state.phase !== PHASES.PLAY) {
      if (keeper.diveTimer > 0) {
        keeper.diveTimer = Math.max(0, keeper.diveTimer - dt);
      }
      continue;
    }

    const isHome = keeper.team === 'home';
    const goalLineX = isHome ? PITCH.left : PITCH.right;
    const forwardSign = isHome ? 1 : -1;

    // Holding ball after a clean catch -> briefly step up and distribute
    if (ball.ownerId === keeper.id) {
      keeper.catchHoldTimer -= dt;
      keeper.vx *= 0.8;
      keeper.vy *= 0.8;
      keeper.facing = isHome ? 0 : Math.PI;
      ball.x = keeper.x + forwardSign * 18;
      ball.y = keeper.y;
      ball.vx = 0;
      ball.vy = 0;
      ball.z = 6;
      ball.vz = 0;
      if (keeper.catchHoldTimer <= 0) {
        distributeAfterSave(keeper, players, ball, state);
      }
      continue;
    }

    // Active dive motion
    if (keeper.diveTimer > 0) {
      keeper.diveTimer = Math.max(0, keeper.diveTimer - dt);
      const decay = 0.45 + 0.55 * (keeper.diveTimer / KEEPER_TUNING.diveDuration);
      keeper.vx = keeper.diveDirX * KEEPER_TUNING.diveSpeed * decay;
      keeper.vy = keeper.diveDirY * KEEPER_TUNING.diveSpeed * decay;
      keeper.x = clamp(keeper.x + keeper.vx * dt, PITCH.left + 12, PITCH.right - 12);
      keeper.y = clamp(keeper.y + keeper.vy * dt, GOAL.top - 10, GOAL.bottom + 10);
    } else {
      // Check for incoming shot that requires a dive
      const threat = predictGoalLineIntercept(keeper, ball);
      if (threat && keeper.diveCooldown <= 0 && Math.abs(threat.y - keeper.y) > 14) {
        const dx = threat.x - keeper.x;
        const dy = threat.y - keeper.y;
        const len = hypot2(dx, dy) || 1;
        keeper.diveDirX = dx / len;
        keeper.diveDirY = dy / len;
        keeper.diveTimer = KEEPER_TUNING.diveDuration;
        keeper.diveCooldown = KEEPER_TUNING.diveCooldown;
        keeper.facing = Math.atan2(dy, dx);
      } else {
        // Arc positioning across the goal mouth to narrow the shooter's angle
        const distBall = hypot2(ball.x - goalLineX, ball.y - PITCH.cy);
        const advance = clamp(18 + (1 - clamp(distBall / 520, 0, 1)) * KEEPER_TUNING.boxAdvanceMax, 18, 56);
        const targetX = goalLineX + forwardSign * advance;
        const angleWeight = clamp((ball.y - PITCH.cy) / (PITCH.height * 0.48), -1, 1);
        const targetY = clamp(PITCH.cy + angleWeight * (GOAL.openingHeight * 0.43), GOAL.top + 18, GOAL.bottom - 18);

        const dx = targetX - keeper.x;
        const dy = targetY - keeper.y;
        const dist = hypot2(dx, dy);
        if (dist > 3) {
          const step = Math.min(dist, KEEPER_TUNING.patrolSpeed * dt);
          keeper.vx = (dx / dist) * (step / dt);
          keeper.vy = (dy / dist) * (step / dt);
          keeper.x += (dx / dist) * step;
          keeper.y += (dy / dist) * step;
        } else {
          keeper.vx = 0;
          keeper.vy = 0;
        }
        keeper.facing = Math.atan2(ball.y - keeper.y, ball.x - keeper.x);
      }
    }

    // Save / intercept check
    if (keeper.pickupCooldown <= 0 && !ball.ownerId && ball.z <= GOAL.crossbarHeight - 3) {
      const reach = keeper.diveTimer > 0 ? KEEPER_TUNING.saveReach + 10 : KEEPER_TUNING.saveReach;
      const dist = hypot2(ball.x - keeper.x, ball.y - keeper.y);
      if (dist <= reach) {
        const ballSpeed = hypot2(ball.vx, ball.vy);
        if (ballSpeed > 520 || ball.z > 24) {
          // Dramatic parry clear wide away from danger
          const parryY = ball.y < PITCH.cy ? -0.68 : 0.68;
          const parryX = forwardSign * 0.74;
          kickBall(ball, parryX * 360, parryY * 320, 48, keeper, 'pass');
          keeper.pickupCooldown = 0.38;
          state.calloutText = 'BIG SAVE!';
          state.calloutTimer = 1.05;
          pushMatchEvent(state, 'save', { kind: 'parry', team: keeper.team });
        } else {
          // Clean catch & brief hold before distributing
          ball.ownerId = keeper.id;
          ball.lastTouchTeam = keeper.team;
          ball.lastTouchPlayer = { team: keeper.team, number: keeper.number, role: 'keeper' };
          ball.shotType = 'none';
          keeper.catchHoldTimer = KEEPER_TUNING.catchHoldDuration;
          keeper.stamina = PLAYER_TUNING.staminaMax;
          pushMatchEvent(state, 'save', { kind: 'catch', team: keeper.team });
        }
      }
    }
  }
}
