// Power-arc shooting: charge curve, stamina accuracy penalty, rising ball velocity.

import { GOAL, PITCH, PLAYER_TUNING, SHOT_TUNING, clamp, hypot2 } from './config.js';
import { kickBall } from './physics.js';
import { pushMatchEvent, recordShotStat } from './state.js';

export function createShotCharge() {
  return {
    active: false,
    playerId: null,
    charge: 0, // 0..1
    aimAngle: 0,
    spreadRad: SHOT_TUNING.baseSpreadRad,
  };
}

export function computeShotSpread(stamina, charge) {
  let spread = SHOT_TUNING.baseSpreadRad;
  if (stamina < PLAYER_TUNING.lowStaminaThreshold) {
    const fatigue = 1 - stamina / PLAYER_TUNING.lowStaminaThreshold;
    spread += SHOT_TUNING.lowStaminaSpreadBonus * (0.4 + 0.6 * fatigue);
  }
  if (charge > SHOT_TUNING.sweetSpotMax) {
    const over = (charge - SHOT_TUNING.sweetSpotMax) / (1 - SHOT_TUNING.sweetSpotMax);
    spread += SHOT_TUNING.overchargeSpreadBonus * over;
  }
  return spread;
}

export function updateShotCharge(shotCharge, player, aimX, aimY, isHoldingRight, dt) {
  if (!isHoldingRight || !player) {
    shotCharge.active = false;
    shotCharge.playerId = null;
    shotCharge.charge = 0;
    return;
  }
  shotCharge.active = true;
  shotCharge.playerId = player.id;
  shotCharge.charge = clamp(shotCharge.charge + dt / SHOT_TUNING.maxChargeTime, 0, 1);
  shotCharge.aimAngle = Math.atan2(aimY - player.y, aimX - player.x);
  shotCharge.spreadRad = computeShotSpread(player.stamina, shotCharge.charge);
}

function isShotOnTarget(shooter, dirX, dirY) {
  const goalX = shooter.team === 'home' ? PITCH.right : PITCH.left;
  const goingTowardGoal = shooter.team === 'home' ? dirX > 0.15 : dirX < -0.15;
  if (!goingTowardGoal) return false;
  const t = (goalX - shooter.x) / dirX;
  if (t < 0 || t > 1200) return false;
  const projectedY = shooter.y + dirY * t;
  return projectedY >= GOAL.top - 12 && projectedY <= GOAL.bottom + 12;
}

export function firePowerShot(shooter, ball, aimX, aimY, chargeRatio, state) {
  const power = clamp(chargeRatio, 0.12, 1);
  const dx = aimX - shooter.x;
  const dy = aimY - shooter.y;
  const baseAngle = Math.atan2(dy, dx);
  const spread = computeShotSpread(shooter.stamina, power);
  const jitter = (state.rng() * 2 - 1) * spread;
  const finalAngle = baseAngle + jitter;

  const dirX = Math.cos(finalAngle);
  const dirY = Math.sin(finalAngle);

  // Sweet spot gets crisp top-corner velocity; overcharge lifts higher (crossbar drama!)
  const speed = SHOT_TUNING.minPowerSpeed + power * (SHOT_TUNING.maxPowerSpeed - SHOT_TUNING.minPowerSpeed);
  let loftVz = SHOT_TUNING.minLoftVz + Math.pow(power, 1.35) * (SHOT_TUNING.maxLoftVz - SHOT_TUNING.minLoftVz);
  if (power > SHOT_TUNING.sweetSpotMax) {
    loftVz += (power - SHOT_TUNING.sweetSpotMax) * 180;
  }

  shooter.facing = finalAngle;
  shooter.pickupCooldown = PLAYER_TUNING.pickupCooldown + 0.14;
  shooter.stamina = Math.max(0, shooter.stamina - (6 + power * 10));

  kickBall(ball, dirX * speed, dirY * speed, loftVz, shooter, 'shot');

  const onTarget = isShotOnTarget(shooter, dirX, dirY);
  recordShotStat(state, shooter.team, onTarget);
  pushMatchEvent(state, 'kick', { kind: 'shot', power, onTarget });
  return { speed, loftVz, power, onTarget };
}

export function computeAiShotTarget(shooter, state) {
  const targetX = shooter.team === 'home' ? PITCH.right + 12 : PITCH.left - 12;
  // Aim toward upper or lower corner rather than straight at keeper
  const cornerSign = state.rng() < 0.5 ? -1 : 1;
  const targetY = PITCH.cy + cornerSign * (34 + state.rng() * 34);
  const dist = hypot2(targetX - shooter.x, targetY - shooter.y);
  const power = clamp(0.45 + (dist / 420) * 0.42 + (state.rng() - 0.5) * 0.12, 0.38, 0.94);
  return { targetX, targetY, power };
}
