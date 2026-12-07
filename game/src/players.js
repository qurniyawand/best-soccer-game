// Player entities, formation resets, human controls, stamina, switching, and 4v4 AI.

import { GOAL, KEEPER_TUNING, PITCH, PLAYER_TUNING, TEAMS, clamp, hypot2 } from './config.js';
import { executeDefensiveTackle, executeShortPass, executeThroughBall } from './passing.js';
import { computeAiShotTarget, firePowerShot } from './shooting.js';
import { PHASES, pushMatchEvent, recordPossessionTick } from './state.js';

const HOME_ROSTER = [
  { id: 'home-gk', team: 'home', number: 1, role: 'keeper', isKeeper: true, homeX: PITCH.left + 26, homeY: PITCH.cy },
  { id: 'home-def', team: 'home', number: 4, role: 'defender', isKeeper: false, homeX: PITCH.cx - 240, homeY: PITCH.cy + 12 },
  { id: 'home-wng', team: 'home', number: 7, role: 'winger', isKeeper: false, homeX: PITCH.cx - 125, homeY: PITCH.cy - 155 },
  { id: 'home-str', team: 'home', number: 9, role: 'striker', isKeeper: false, homeX: PITCH.cx - 58, homeY: PITCH.cy + 85 },
];

const AWAY_ROSTER = [
  { id: 'away-gk', team: 'away', number: 1, role: 'keeper', isKeeper: true, homeX: PITCH.right - 26, homeY: PITCH.cy },
  { id: 'away-def', team: 'away', number: 5, role: 'defender', isKeeper: false, homeX: PITCH.cx + 240, homeY: PITCH.cy - 12 },
  { id: 'away-wng', team: 'away', number: 8, role: 'winger', isKeeper: false, homeX: PITCH.cx + 125, homeY: PITCH.cy + 155 },
  { id: 'away-str', team: 'away', number: 10, role: 'striker', isKeeper: false, homeX: PITCH.cx + 58, homeY: PITCH.cy - 85 },
];

export function createPlayers() {
  const specs = [...HOME_ROSTER, ...AWAY_ROSTER];
  return specs.map((spec) => ({
    ...spec,
    x: spec.homeX,
    y: spec.homeY,
    vx: 0,
    vy: 0,
    r: spec.isKeeper ? KEEPER_TUNING.radius : PLAYER_TUNING.radius,
    facing: spec.team === 'home' ? 0 : Math.PI,
    stamina: PLAYER_TUNING.staminaMax,
    sprinting: false,
    pickupCooldown: 0,
    tackleCooldown: 0,
    tackleFlash: 0,
    switchRipple: 0,
    aiDecisionTimer: 0.2,
    diveTimer: 0,
    diveCooldown: 0,
    diveDirX: 0,
    diveDirY: 0,
    catchHoldTimer: 0,
  }));
}

export function resetFormationForKickoff(players, kickoffTeam) {
  for (const p of players) {
    p.x = p.homeX;
    p.y = p.homeY;
    p.vx = 0;
    p.vy = 0;
    p.facing = p.team === 'home' ? 0 : Math.PI;
    p.sprinting = false;
    p.pickupCooldown = 0;
    p.tackleCooldown = 0;
    p.tackleFlash = 0;
    p.diveTimer = 0;
    p.diveCooldown = 0;
    p.catchHoldTimer = 0;
    p.aiDecisionTimer = 0.22;
    p.stamina = Math.min(PLAYER_TUNING.staminaMax, p.stamina + 35);

    if (p.role === 'striker' && p.team === kickoffTeam) {
      p.x = kickoffTeam === 'home' ? PITCH.cx - 26 : PITCH.cx + 26;
      p.y = PITCH.cy;
    } else if (p.role === 'striker' && p.team !== kickoffTeam) {
      p.x = p.team === 'home' ? PITCH.cx - 108 : PITCH.cx + 108;
      p.y = PITCH.cy + (p.team === 'home' ? 35 : -35);
    }
  }
}

export function getActivePlayer(players, activePlayerId, controlledTeam) {
  const found = players.find((p) => p.id === activePlayerId && p.team === controlledTeam && !p.isKeeper);
  if (found) return found;
  return players.find((p) => p.team === controlledTeam && !p.isKeeper) ?? players[0];
}

export function switchToNearestTeammate(players, currentActiveId, controlledTeam, ball, preferDifferent = false) {
  const candidates = players.filter((p) => p.team === controlledTeam && !p.isKeeper);
  if (candidates.length === 0) return currentActiveId;

  const sorted = [...candidates].sort(
    (a, b) => hypot2(a.x - ball.x, a.y - ball.y) - hypot2(b.x - ball.x, b.y - ball.y),
  );

  let chosen = sorted[0];
  if (preferDifferent && chosen.id === currentActiveId && sorted.length > 1) {
    // If current player is already closest, toggle to second-closest so Q/Space always feels responsive
    chosen = sorted[1];
  }
  chosen.switchRipple = 0.4;
  return chosen.id;
}

function movePlayerToward(player, dirX, dirY, wantsSprint, dt) {
  const len = hypot2(dirX, dirY);
  const moving = len > 0.05;
  const nx = moving ? dirX / len : 0;
  const ny = moving ? dirY / len : 0;

  const canSprint = wantsSprint && moving && player.stamina > 2;
  player.sprinting = canSprint;

  if (canSprint) {
    player.stamina = Math.max(0, player.stamina - PLAYER_TUNING.sprintDrainPerSec * dt);
  } else {
    const regen = moving ? PLAYER_TUNING.staminaRegenMove : PLAYER_TUNING.staminaRegenIdle;
    player.stamina = Math.min(PLAYER_TUNING.staminaMax, player.stamina + regen * dt);
  }

  let topSpeed = PLAYER_TUNING.baseSpeed;
  if (canSprint) {
    topSpeed *= PLAYER_TUNING.sprintMultiplier;
  }
  if (player.stamina < PLAYER_TUNING.lowStaminaThreshold) {
    const fatigueRatio = 1 - player.stamina / PLAYER_TUNING.lowStaminaThreshold;
    topSpeed *= 1 - (1 - PLAYER_TUNING.tiredSpeedFactor) * fatigueRatio;
  }
  if (player.hasBall) {
    topSpeed *= 0.92;
  }

  if (moving) {
    player.vx += nx * PLAYER_TUNING.accel * dt;
    player.vy += ny * PLAYER_TUNING.accel * dt;
    const speed = hypot2(player.vx, player.vy);
    if (speed > topSpeed) {
      const scale = topSpeed / speed;
      player.vx *= scale;
      player.vy *= scale;
    }
    player.facing = Math.atan2(ny, nx);
  } else {
    const damp = Math.pow(PLAYER_TUNING.friction, dt * 60);
    player.vx *= damp;
    player.vy *= damp;
    if (hypot2(player.vx, player.vy) < 4) {
      player.vx = 0;
      player.vy = 0;
    }
  }

  player.x = clamp(player.x + player.vx * dt, PITCH.left + player.r + 2, PITCH.right - player.r - 2);
  player.y = clamp(player.y + player.vy * dt, PITCH.top + player.r + 2, PITCH.bottom - player.r - 2);
}

function computeSupportAnchor(player, ball, teamHasBall) {
  const attackDir = TEAMS[player.team].attackDir;
  const ballProgress = clamp((ball.x - PITCH.left) / PITCH.width, 0, 1);
  const attackProgress = attackDir === 1 ? ballProgress : 1 - ballProgress;
  const ballAboveCenter = ball.y < PITCH.cy;

  if (player.role === 'defender') {
    const anchorX =
      attackDir === 1
        ? PITCH.left + 165 + attackProgress * 330
        : PITCH.right - 165 - attackProgress * 330;
    const anchorY = PITCH.cy + (ball.y - PITCH.cy) * 0.45;
    return { x: anchorX, y: clamp(anchorY, PITCH.top + 70, PITCH.bottom - 70) };
  }

  if (player.role === 'winger') {
    const pushX = teamHasBall ? 150 : -55;
    const rawX = ball.x + attackDir * pushX;
    const anchorX = clamp(rawX, PITCH.left + 145, PITCH.right - 145);
    // Offer opposite flank triangle angle so there is always a clean wide pass
    const anchorY = ballAboveCenter ? PITCH.cy + 165 : PITCH.cy - 165;
    return { x: anchorX, y: anchorY };
  }

  // Striker pushes ahead of the ball into space between defender and goal
  const lead = teamHasBall ? 225 : 40;
  const rawX = ball.x + attackDir * lead;
  const anchorX = clamp(rawX, PITCH.left + 150, PITCH.right - 150);
  const anchorY = ballAboveCenter ? PITCH.cy + 70 : PITCH.cy - 70;
  return { x: anchorX, y: clamp(anchorY, PITCH.top + 88, PITCH.bottom - 88) };
}

function runOutfieldAiWithBall(player, players, ball, state, dt) {
  const attackDir = TEAMS[player.team].attackDir;
  const targetGoalX = attackDir === 1 ? PITCH.right : PITCH.left;
  const distToGoal = hypot2(targetGoalX - player.x, PITCH.cy - player.y);

  player.aiDecisionTimer -= dt;

  // Check nearest opponent pressure
  let nearestOppDist = Infinity;
  let nearestOpp = null;
  for (const other of players) {
    if (other.team === player.team || other.isKeeper) continue;
    const d = hypot2(other.x - player.x, other.y - player.y);
    if (d < nearestOppDist) {
      nearestOppDist = d;
      nearestOpp = other;
    }
  }

  // Shoot when in range of goal
  if (distToGoal < 335 && player.aiDecisionTimer <= 0) {
    const shot = computeAiShotTarget(player, state);
    firePowerShot(player, ball, shot.targetX, shot.targetY, shot.power, state);
    player.aiDecisionTimer = 0.55;
    return;
  }

  // Look for a forward teammate pass under pressure or to shape a move
  if (player.aiDecisionTimer <= 0 && (nearestOppDist < 105 || distToGoal > 360)) {
    const teammates = players.filter((p) => p.team === player.team && !p.isKeeper && p.id !== player.id);
    let bestMate = null;
    let bestGain = -Infinity;
    for (const mate of teammates) {
      const forwardGain = (mate.x - player.x) * attackDir;
      const dist = hypot2(mate.x - player.x, mate.y - player.y);
      if (dist < 75 || dist > 460) continue;
      // Check how open the teammate is
      let minDef = Infinity;
      for (const opp of players) {
        if (opp.team === player.team) continue;
        minDef = Math.min(minDef, hypot2(opp.x - mate.x, opp.y - mate.y));
      }
      const score = forwardGain * 0.9 + minDef * 1.15;
      if (score > bestGain) {
        bestGain = score;
        bestMate = mate;
      }
    }

    if (bestMate && (bestGain > 90 || nearestOppDist < 82)) {
      if ((bestMate.x - player.x) * attackDir > 115 && state.rng() < 0.45) {
        executeThroughBall(player, ball, bestMate.x + attackDir * 70, bestMate.y, 0.46, state);
      } else {
        executeShortPass(player, teammates, ball, bestMate.x, bestMate.y, state);
      }
      player.aiDecisionTimer = 0.52;
      return;
    }
    player.aiDecisionTimer = 0.34;
  }

  // Drive toward goal, weaving away from pressing defender
  let steerX = targetGoalX - player.x;
  let steerY = (PITCH.cy + (player.y > PITCH.cy ? -35 : 35)) - player.y;
  if (nearestOpp && nearestOppDist < 130) {
    steerX += (player.x - nearestOpp.x) * 1.4;
    steerY += (player.y - nearestOpp.y) * 1.8;
  }
  const wantsSprint = player.stamina > 38 && distToGoal > 180;
  movePlayerToward(player, steerX, steerY, wantsSprint, dt);
}

function runOutfieldAiOffBall(player, players, ball, state, isClosestPresser, teamHasBall, dt) {
  if (isClosestPresser && !teamHasBall) {
    // Press the ball carrier / chase loose ball
    const leadX = ball.x + ball.vx * 0.16;
    const leadY = ball.y + ball.vy * 0.16;
    const dx = leadX - player.x;
    const dy = leadY - player.y;
    const dist = hypot2(dx, dy);
    const wantsSprint = dist > 52 && player.stamina > 30;
    movePlayerToward(player, dx, dy, wantsSprint, dt);

    if (dist < PLAYER_TUNING.tackleReach && ball.ownerId && player.tackleCooldown <= 0 && ball.z < 18) {
      const owner = players.find((p) => p.id === ball.ownerId);
      if (owner && owner.team !== player.team && state.rng() < 0.12) {
        executeDefensiveTackle(player, ball, players, state);
      }
    }
    return;
  }

  const anchor = computeSupportAnchor(player, ball, teamHasBall);

  // When defending and not pressing ball, shade toward nearest unmarked opponent near our anchor
  if (!teamHasBall) {
    let closestOpp = null;
    let bestD = Infinity;
    for (const opp of players) {
      if (opp.team === player.team || opp.isKeeper || opp.id === ball.ownerId) continue;
      const d = hypot2(opp.x - anchor.x, opp.y - anchor.y);
      if (d < bestD) {
        bestD = d;
        closestOpp = opp;
      }
    }
    if (closestOpp && bestD < 260) {
      const ownGoalX = player.team === 'home' ? PITCH.left : PITCH.right;
      anchor.x = closestOpp.x * 0.72 + ownGoalX * 0.28;
      anchor.y = closestOpp.y * 0.78 + PITCH.cy * 0.22;
    }
  }

  const dx = anchor.x - player.x;
  const dy = anchor.y - player.y;
  const dist = hypot2(dx, dy);
  if (dist > 14) {
    movePlayerToward(player, dx, dy, dist > 165 && player.stamina > 52, dt);
  } else {
    movePlayerToward(player, 0, 0, false, dt);
    player.facing = Math.atan2(ball.y - player.y, ball.x - player.x);
  }
}

function separateOverlappingPlayers(players) {
  for (let i = 0; i < players.length; i += 1) {
    for (let j = i + 1; j < players.length; j += 1) {
      const a = players[i];
      const b = players[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = hypot2(dx, dy);
      const minDist = a.r + b.r + 1;
      if (dist > 0.001 && dist < minDist) {
        const push = (minDist - dist) * 0.5;
        const nx = dx / dist;
        const ny = dy / dist;
        a.x = clamp(a.x - nx * push, PITCH.left + a.r, PITCH.right - a.r);
        a.y = clamp(a.y - ny * push, PITCH.top + a.r, PITCH.bottom - a.r);
        b.x = clamp(b.x + nx * push, PITCH.left + b.r, PITCH.right - b.r);
        b.y = clamp(b.y + ny * push, PITCH.top + b.r, PITCH.bottom - b.r);
      }
    }
  }
}

export function updateOutfieldPlayers(players, ball, state, input, activePlayerId, dt) {
  let nextActiveId = activePlayerId;

  for (const p of players) {
    p.hasBall = ball.ownerId === p.id;
    if (p.pickupCooldown > 0) p.pickupCooldown = Math.max(0, p.pickupCooldown - dt);
    if (p.tackleCooldown > 0) p.tackleCooldown = Math.max(0, p.tackleCooldown - dt);
    if (p.tackleFlash > 0) p.tackleFlash = Math.max(0, p.tackleFlash - dt);
    if (p.switchRipple > 0) p.switchRipple = Math.max(0, p.switchRipple - dt);
  }

  if (state.phase !== PHASES.PLAY) {
    // Allow subtle settling during goal/kickoff/halftime without active chasing
    for (const p of players) {
      if (p.isKeeper) continue;
      p.vx *= 0.85;
      p.vy *= 0.85;
      p.sprinting = false;
    }
    return nextActiveId;
  }

  const owner = players.find((p) => p.id === ball.ownerId) ?? null;
  if (owner) {
    recordPossessionTick(state, owner.team);
  }

  // Determine closest outfield presser per team
  const closestByTeam = { home: null, away: null };
  for (const teamId of ['home', 'away']) {
    let best = null;
    let bestDist = Infinity;
    for (const p of players) {
      if (p.team !== teamId || p.isKeeper) continue;
      const d = hypot2(p.x - ball.x, p.y - ball.y);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    closestByTeam[teamId] = best ? best.id : null;
  }

  const activePlayer = getActivePlayer(players, nextActiveId, state.controlledTeam);

  for (const p of players) {
    if (p.isKeeper) continue;

    if (p.id === activePlayer.id && state.userHasInteracted) {
      movePlayerToward(p, input.moveX, input.moveY, input.sprint, dt);
      if (p.hasBall && hypot2(input.mouseX - p.x, input.mouseY - p.y) > 8) {
        p.facing = Math.atan2(input.mouseY - p.y, input.mouseX - p.x);
      }
    } else {
      const teamHasBall = owner !== null && owner.team === p.team;
      if (p.hasBall) {
        runOutfieldAiWithBall(p, players, ball, state, dt);
      } else {
        const isPresser = closestByTeam[p.team] === p.id;
        runOutfieldAiOffBall(p, players, ball, state, isPresser, teamHasBall, dt);
      }
    }
  }

  separateOverlappingPlayers(players);

  // Ball pickup / control magnet when ball is low enough to trap
  if (!ball.ownerId && ball.z < 20) {
    let bestPicker = null;
    let bestDist = Infinity;
    for (const p of players) {
      if (p.isKeeper || p.pickupCooldown > 0) continue;
      const d = hypot2(ball.x - p.x, ball.y - p.y);
      if (d <= PLAYER_TUNING.dribbleReach && d < bestDist) {
        bestDist = d;
        bestPicker = p;
      }
    }
    if (bestPicker) {
      ball.ownerId = bestPicker.id;
      ball.lastTouchTeam = bestPicker.team;
      ball.lastTouchPlayer = {
        team: bestPicker.team,
        number: bestPicker.number,
        role: bestPicker.role,
      };
      ball.shotType = 'none';
      ball.vz = 0;
      ball.z = 0;
      if (bestPicker.team === state.controlledTeam && bestPicker.id !== nextActiveId) {
        nextActiveId = bestPicker.id;
        bestPicker.switchRipple = 0.32;
      }
      pushMatchEvent(state, 'trap');
    }
  }

  // Keep dribbled ball smoothly positioned ahead of carrier's feet
  const currentOwner = players.find((p) => p.id === ball.ownerId);
  if (currentOwner && !currentOwner.isKeeper) {
    const holdX = clamp(
      currentOwner.x + Math.cos(currentOwner.facing) * PLAYER_TUNING.dribbleHoldOffset,
      PITCH.left + ball.r + 2,
      PITCH.right - ball.r - 2,
    );
    const holdY = clamp(
      currentOwner.y + Math.sin(currentOwner.facing) * PLAYER_TUNING.dribbleHoldOffset,
      PITCH.top + ball.r + 2,
      PITCH.bottom - ball.r - 2,
    );
    ball.x += (holdX - ball.x) * Math.min(1, dt * 22);
    ball.y += (holdY - ball.y) * Math.min(1, dt * 22);
    ball.vx = currentOwner.vx;
    ball.vy = currentOwner.vy;
    ball.z = 0;
    ball.vz = 0;
  }

  return nextActiveId;
}
