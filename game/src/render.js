// 2D Canvas broadcast renderer: stadium, pitch, goals, nets, players, ball, HUD, overlays.

import { GOAL, PITCH, SHOT_TUNING, TEAMS, VIEWPORT, clamp, hypot2 } from './config.js';
import { computePassingTriangle, computeThroughBallPoint, findBestPassTarget } from './passing.js';
import { PHASES, formatMatchClock, getHalfLabel, getPossessionPercent } from './state.js';

export const UI_RECTS = {
  kickoffButton: { x: 480, y: 500, w: 320, h: 52 },
  pickHomeButton: { x: 404, y: 294, w: 222, h: 48 },
  pickAwayButton: { x: 654, y: 294, w: 222, h: 48 },
  rematchButton: { x: 490, y: 556, w: 300, h: 52 },
  resumeButton: { x: 500, y: 422, w: 280, h: 48 },
  pauseRestartButton: { x: 500, y: 484, w: 280, h: 44 },
};

export function pointInRect(px, py, rect) {
  return px >= rect.x && px <= rect.x + rect.w && py >= rect.y && py <= rect.y + rect.h;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawStadiumBase(ctx) {
  // Deep stadium bowl background
  const bg = ctx.createRadialGradient(PITCH.cx, PITCH.cy, 220, PITCH.cx, PITCH.cy, 820);
  bg.addColorStop(0, '#16243A');
  bg.addColorStop(1, '#080E1A');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, VIEWPORT.width, VIEWPORT.height);

  // Tiered stand decks around all 4 sides
  ctx.fillStyle = '#0F1A2E';
  ctx.fillRect(0, 0, VIEWPORT.width, PITCH.top - 14);
  ctx.fillRect(0, PITCH.bottom + 14, VIEWPORT.width, VIEWPORT.height - (PITCH.bottom + 14));
  ctx.fillRect(0, PITCH.top - 14, PITCH.left - 14, PITCH.height + 28);
  ctx.fillRect(PITCH.right + 14, PITCH.top - 14, VIEWPORT.width - (PITCH.right + 14), PITCH.height + 28);

  // Subtle tier lines on stands
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  for (const y of [32, 52, 72, 92, 718, 736, 754]) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(VIEWPORT.width, y);
    ctx.stroke();
  }
  for (const x of [28, 48, 1232, 1252]) {
    ctx.beginPath();
    ctx.moveTo(x, PITCH.top - 14);
    ctx.lineTo(x, PITCH.bottom + 14);
    ctx.stroke();
  }

  // Stadium pitch apron & perimeter hoarding boards
  ctx.fillStyle = '#13592C';
  ctx.fillRect(PITCH.left - 14, PITCH.top - 14, PITCH.width + 28, PITCH.height + 28);

  // Colored LED perimeter boards along top and bottom touchlines with original stadium branding
  const boardCount = 12;
  const segW = PITCH.width / boardCount;
  const boardTexts = ['ELANG MERAH', 'BOLA KILAT', 'MINI STADIUM', '4v4 ARENA', 'BOLA KILAT', 'SAMUDRA BIRU'];
  ctx.save();
  ctx.font = '800 6.5px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < boardCount; i += 1) {
    const bx = PITCH.left + i * segW;
    const isHomeSide = i < boardCount / 2;
    ctx.fillStyle = i % 2 === 0 ? (isHomeSide ? '#991B1B' : '#1E40AF') : '#0F172A';
    ctx.fillRect(bx, PITCH.top - 14, segW - 2, 9);
    ctx.fillRect(bx, PITCH.bottom + 5, segW - 2, 9);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.75)' : 'rgba(250,204,21,0.72)';
    const label = boardTexts[i % boardTexts.length];
    ctx.fillText(label, bx + segW / 2, PITCH.top - 9.5);
    ctx.fillText(label, bx + segW / 2, PITCH.bottom + 9.5);
  }
  ctx.restore();

  // Four corner stadium floodlight towers & soft diagonal light cones
  const corners = [
    { x: 16, y: 16, tx: 220, ty: 190 },
    { x: VIEWPORT.width - 16, y: 16, tx: VIEWPORT.width - 220, ty: 190 },
    { x: 16, y: VIEWPORT.height - 34, tx: 220, ty: VIEWPORT.height - 200 },
    { x: VIEWPORT.width - 16, y: VIEWPORT.height - 34, tx: VIEWPORT.width - 220, ty: VIEWPORT.height - 200 },
  ];
  for (const fl of corners) {
    const cone = ctx.createRadialGradient(fl.x, fl.y, 4, fl.x, fl.y, 260);
    cone.addColorStop(0, 'rgba(254, 249, 195, 0.34)');
    cone.addColorStop(0.28, 'rgba(254, 249, 195, 0.1)');
    cone.addColorStop(1, 'rgba(254, 249, 195, 0)');
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.arc(fl.x, fl.y, 260, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FEF9C3';
    ctx.beginPath();
    ctx.arc(fl.x, fl.y, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawCrowd(ctx, crowd) {
  const celebrating = crowd.celebrationTimer > 0;
  const gasping = crowd.gaspTimer > 0;

  for (const fan of crowd.fans) {
    let bounce = Math.sin(crowd.time * (2.6 + crowd.excitement * 4.5) + fan.phase) * (1.1 + crowd.excitement * 1.9);
    let scale = 1;

    if (celebrating) {
      const teamBonus = fan.section === crowd.celebratingTeam ? 1.55 : 0.85;
      const wave = Math.abs(Math.sin(crowd.time * 12.5 + fan.phase + fan.x * 0.015));
      bounce = -wave * 7.5 * fan.jumpAmp * teamBonus;
      scale = 1 + wave * 0.18;
    } else if (gasping) {
      bounce = -Math.sin((crowd.gaspTimer / 0.95) * Math.PI) * 4.2;
    }

    const drawX = fan.stand === 'west' ? fan.x - bounce * 0.45 : fan.stand === 'east' ? fan.x + bounce * 0.45 : fan.x;
    const drawY = fan.stand === 'north' || fan.stand === 'south' ? fan.y + bounce : fan.y + bounce * 0.55;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.arc(drawX, drawY + 2.2, fan.r * scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = fan.color;
    ctx.beginPath();
    ctx.arc(drawX, drawY, fan.r * scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.beginPath();
    ctx.arc(drawX - fan.r * 0.25, drawY - fan.r * 0.25, fan.r * 0.35, 0, Math.PI * 2);
    ctx.fill();
  }

  // Stadium camera flashbulbs during dramatic moments
  for (const flash of crowd.flashbulbs) {
    const alpha = clamp(flash.life / flash.maxLife, 0, 1);
    const grad = ctx.createRadialGradient(flash.x, flash.y, 1, flash.x, flash.y, 18);
    grad.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(flash.x, flash.y, 18, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPitch(ctx) {
  // Alternating mowed grass stripes
  const stripeW = PITCH.width / PITCH.stripes;
  for (let i = 0; i < PITCH.stripes; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? '#249144' : '#1E803C';
    ctx.fillRect(PITCH.left + i * stripeW, PITCH.top, stripeW + 0.5, PITCH.height);
  }

  // Subtle floodlight illumination glow across center pitch
  const light = ctx.createRadialGradient(PITCH.cx, PITCH.cy, 60, PITCH.cx, PITCH.cy, 640);
  light.addColorStop(0, 'rgba(255, 255, 230, 0.08)');
  light.addColorStop(0.7, 'rgba(255, 255, 255, 0.0)');
  light.addColorStop(1, 'rgba(0, 20, 10, 0.16)');
  ctx.fillStyle = light;
  ctx.fillRect(PITCH.left, PITCH.top, PITCH.width, PITCH.height);

  // White chalk markings
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.lineWidth = 2.6;

  // Outer pitch lines
  ctx.strokeRect(PITCH.left, PITCH.top, PITCH.width, PITCH.height);

  // Halfway line
  ctx.beginPath();
  ctx.moveTo(PITCH.cx, PITCH.top);
  ctx.lineTo(PITCH.cx, PITCH.bottom);
  ctx.stroke();

  // Center circle & spot
  ctx.beginPath();
  ctx.arc(PITCH.cx, PITCH.cy, PITCH.centerCircleRadius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(PITCH.cx, PITCH.cy, 5, 0, Math.PI * 2);
  ctx.fill();

  // Penalty boxes & 6-yard goal boxes
  const penTop = PITCH.cy - PITCH.penaltyHeight / 2;
  const goalBoxTop = PITCH.cy - PITCH.goalBoxHeight / 2;

  // Left boxes
  ctx.strokeRect(PITCH.left, penTop, PITCH.penaltyDepth, PITCH.penaltyHeight);
  ctx.strokeRect(PITCH.left, goalBoxTop, PITCH.goalBoxDepth, PITCH.goalBoxHeight);
  ctx.beginPath();
  ctx.arc(PITCH.left + PITCH.penaltySpotOffset, PITCH.cy, 3.8, 0, Math.PI * 2);
  ctx.fill();

  // Left penalty arc (outside box)
  const arcHalfAngle = Math.acos((PITCH.penaltyDepth - PITCH.penaltySpotOffset) / PITCH.penaltyArcRadius);
  ctx.beginPath();
  ctx.arc(PITCH.left + PITCH.penaltySpotOffset, PITCH.cy, PITCH.penaltyArcRadius, -arcHalfAngle, arcHalfAngle);
  ctx.stroke();

  // Right boxes
  ctx.strokeRect(PITCH.right - PITCH.penaltyDepth, penTop, PITCH.penaltyDepth, PITCH.penaltyHeight);
  ctx.strokeRect(PITCH.right - PITCH.goalBoxDepth, goalBoxTop, PITCH.goalBoxDepth, PITCH.goalBoxHeight);
  ctx.beginPath();
  ctx.arc(PITCH.right - PITCH.penaltySpotOffset, PITCH.cy, 3.8, 0, Math.PI * 2);
  ctx.fill();

  // Right penalty arc
  ctx.beginPath();
  ctx.arc(
    PITCH.right - PITCH.penaltySpotOffset,
    PITCH.cy,
    PITCH.penaltyArcRadius,
    Math.PI - arcHalfAngle,
    Math.PI + arcHalfAngle,
  );
  ctx.stroke();

  // Four corner arcs
  const r = PITCH.cornerArcRadius;
  ctx.beginPath();
  ctx.arc(PITCH.left, PITCH.top, r, 0, Math.PI / 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(PITCH.right, PITCH.top, r, Math.PI / 2, Math.PI);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(PITCH.right, PITCH.bottom, r, Math.PI, Math.PI * 1.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(PITCH.left, PITCH.bottom, r, Math.PI * 1.5, Math.PI * 2);
  ctx.stroke();
}

function drawGoalNet(ctx, side, netState, time) {
  const isLeft = side === 'left';
  const lineX = isLeft ? PITCH.left : PITCH.right;
  const dir = isLeft ? -1 : 1;
  const baseBackX = lineX + dir * GOAL.depth;
  const shakeJitter = netState.shake > 0 ? Math.sin(time * 52) * netState.shake * 3.2 : 0;
  const bulgePeak = clamp(netState.bulge * 0.22, -8, 22) + shakeJitter;

  // Goal interior turf shadow
  ctx.fillStyle = 'rgba(8, 24, 16, 0.45)';
  ctx.beginPath();
  ctx.moveTo(lineX, GOAL.top);
  ctx.lineTo(baseBackX, GOAL.top + 6);
  ctx.quadraticCurveTo(baseBackX + dir * bulgePeak, netState.impactY, baseBackX, GOAL.bottom - 6);
  ctx.lineTo(lineX, GOAL.bottom);
  ctx.closePath();
  ctx.fill();

  // Animated mesh netting lines (vertical & horizontal with bulge curve)
  ctx.strokeStyle = 'rgba(236, 244, 255, 0.62)';
  ctx.lineWidth = 1.25;

  const hRows = 11;
  for (let i = 1; i < hRows; i += 1) {
    const t = i / hRows;
    const y = GOAL.top + t * GOAL.openingHeight;
    const distFromImpact = Math.abs(y - netState.impactY);
    const localBulge = bulgePeak * Math.exp(-(distFromImpact * distFromImpact) / 2600);
    ctx.beginPath();
    ctx.moveTo(lineX, y);
    ctx.lineTo(baseBackX + dir * localBulge, y);
    ctx.stroke();
  }

  const vCols = 5;
  for (let c = 1; c <= vCols; c += 1) {
    const frac = c / vCols;
    const colX = lineX + dir * GOAL.depth * frac;
    ctx.beginPath();
    for (let step = 0; step <= 14; step += 1) {
      const y = GOAL.top + (step / 14) * GOAL.openingHeight;
      const distFromImpact = Math.abs(y - netState.impactY);
      const localBulge = bulgePeak * frac * Math.exp(-(distFromImpact * distFromImpact) / 2600);
      const px = colX + dir * localBulge;
      if (step === 0) ctx.moveTo(px, y);
      else ctx.lineTo(px, y);
    }
    ctx.stroke();
  }

  // Outer net frame & stanchions
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.9)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(lineX, GOAL.top);
  ctx.lineTo(baseBackX, GOAL.top + 5);
  ctx.quadraticCurveTo(baseBackX + dir * bulgePeak, netState.impactY, baseBackX, GOAL.bottom - 5);
  ctx.lineTo(lineX, GOAL.bottom);
  ctx.stroke();

  // Crossbar shadow & luminous white crossbar + posts
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(lineX + dir * 2, GOAL.top);
  ctx.lineTo(lineX + dir * 2, GOAL.bottom);
  ctx.stroke();

  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 5.2;
  ctx.beginPath();
  ctx.moveTo(lineX, GOAL.top);
  ctx.lineTo(lineX, GOAL.bottom);
  ctx.stroke();

  // Goalpost caps
  for (const py of [GOAL.top, GOAL.bottom]) {
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(lineX, py, GOAL.postRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

function drawTacticalPassingTriangle(ctx, players, ball, activePlayer, input, state, shotStage) {
  if (shotStage === 'strike') return;

  const showTriangle =
    shotStage === 'cover' ||
    state.phase === PHASES.START ||
    (state.phase === PHASES.PLAY &&
      (ball.ownerId === activePlayer.id || ball.lastTouchTeam === state.controlledTeam));

  if (!showTriangle) return;

  const triangle = computePassingTriangle(players, state.controlledTeam);
  if (!triangle) return;

  ctx.save();
  ctx.setLineDash([7, 7]);
  ctx.lineWidth = shotStage === 'cover' ? 2.2 : 1.7;
  ctx.strokeStyle =
    state.controlledTeam === 'home'
      ? 'rgba(254, 240, 138, 0.55)'
      : 'rgba(125, 211, 252, 0.55)';
  ctx.beginPath();
  ctx.moveTo(triangle[0].x, triangle[0].y);
  ctx.lineTo(triangle[1].x, triangle[1].y);
  ctx.lineTo(triangle[2].x, triangle[2].y);
  ctx.closePath();
  ctx.stroke();

  // Subtle fill inside the passing triangle so the shape reads clearly
  ctx.fillStyle =
    state.controlledTeam === 'home'
      ? 'rgba(250, 204, 21, 0.06)'
      : 'rgba(56, 189, 248, 0.06)';
  ctx.fill();
  ctx.restore();

  // Highlight the teammate currently targeted by mouse aim
  if (ball.ownerId === activePlayer.id || shotStage === 'cover') {
    const teammates = players.filter((p) => p.team === activePlayer.team && !p.isKeeper);
    const target = findBestPassTarget(activePlayer, teammates, input.mouseX, input.mouseY);
    if (target) {
      ctx.save();
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(target.x, target.y, target.r + 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
}

function drawAimAndChargeGuides(ctx, activePlayer, ball, input, shotCharge, state, forcedShotArc = null) {
  if (state.phase !== PHASES.PLAY && !forcedShotArc) return;

  // Draw mouse aim line when active player has the ball
  if (activePlayer && ball.ownerId === activePlayer.id && !shotCharge.active) {
    const dx = input.mouseX - activePlayer.x;
    const dy = input.mouseY - activePlayer.y;
    const dist = hypot2(dx, dy);
    if (dist > 26) {
      const clampedDist = Math.min(dist, 160);
      const nx = dx / dist;
      const ny = dy / dist;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      ctx.moveTo(activePlayer.x + nx * 24, activePlayer.y + ny * 24);
      ctx.lineTo(activePlayer.x + nx * clampedDist, activePlayer.y + ny * clampedDist);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Charged through-ball preview trail
  if (activePlayer && ball.ownerId === activePlayer.id && input.leftHeld && input.leftHoldTime >= 0.14) {
    const plan = computeThroughBallPoint(activePlayer, input.mouseX, input.mouseY, input.leftHoldTime);
    ctx.save();
    const grad = ctx.createLinearGradient(activePlayer.x, activePlayer.y, plan.x, plan.y);
    grad.addColorStop(0, 'rgba(56, 189, 248, 0.15)');
    grad.addColorStop(1, 'rgba(56, 189, 248, 0.92)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 4;
    ctx.setLineDash([10, 6]);
    ctx.beginPath();
    ctx.moveTo(activePlayer.x, activePlayer.y);
    ctx.lineTo(plan.x, plan.y);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(plan.x, plan.y, 11 + plan.ratio * 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Power-arc shooting gauge (either active hold or staged strike shot)
  const arcSource = forcedShotArc ?? (shotCharge.active && activePlayer ? {
    x: activePlayer.x,
    y: activePlayer.y,
    charge: shotCharge.charge,
    aimAngle: shotCharge.aimAngle,
    spreadRad: shotCharge.spreadRad,
  } : null);

  if (arcSource && arcSource.charge > 0.02) {
    const { x, y, charge, aimAngle, spreadRad } = arcSource;
    const radius = 40;
    const maxSpan = 1.48;
    const filledSpan = maxSpan * clamp(charge, 0, 1);

    ctx.save();
    // Accuracy cone wedge showing stamina/overcharge effect
    ctx.fillStyle = 'rgba(251, 146, 60, 0.16)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, 132, aimAngle - spreadRad, aimAngle + spreadRad);
    ctx.closePath();
    ctx.fill();

    // Background arc track
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.lineWidth = 11;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(x, y, radius, aimAngle - maxSpan / 2, aimAngle + maxSpan / 2);
    ctx.stroke();

    // Glowing power fill (green -> gold -> orange-red)
    const arcColor =
      charge < 0.5
        ? '#22C55E'
        : charge <= SHOT_TUNING.sweetSpotMax
          ? '#FACC15'
          : '#F97316';
    ctx.shadowColor = arcColor;
    ctx.shadowBlur = 18;
    ctx.strokeStyle = arcColor;
    ctx.lineWidth = 7.5;
    ctx.beginPath();
    ctx.arc(x, y, radius, aimAngle - filledSpan / 2, aimAngle + filledSpan / 2);
    ctx.stroke();

    // Aim needle arrow at tip of arc
    const tipX = x + Math.cos(aimAngle) * (radius + 15);
    const tipY = y + Math.sin(aimAngle) * (radius + 15);
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(tipX, tipY, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawPlayer(ctx, player, isActive, time) {
  const team = TEAMS[player.team];
  const isDiving = player.isKeeper && player.diveTimer > 0;

  ctx.save();

  // Switch ripple ring
  if (player.switchRipple > 0) {
    const progress = 1 - player.switchRipple / 0.4;
    ctx.strokeStyle = `rgba(250, 204, 21, ${(1 - progress) * 0.9})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(player.x, player.y, player.r + 6 + progress * 18, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Active player bright control ring + pulsing triangle marker
  if (isActive) {
    const pulse = 1 + Math.sin(time * 7) * 0.08;
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(player.x, player.y, (player.r + 6.5) * pulse, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#FACC15';
    ctx.beginPath();
    ctx.moveTo(player.x, player.y - player.r - 17);
    ctx.lineTo(player.x - 6, player.y - player.r - 25);
    ctx.lineTo(player.x + 6, player.y - player.r - 25);
    ctx.closePath();
    ctx.fill();
  }

  // Tackle lunge ring
  if (player.tackleFlash > 0) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(player.x, player.y, player.r + 11, player.facing - 0.8, player.facing + 0.8);
    ctx.stroke();
  }

  if (isDiving) {
    // Stretched athletic diving keeper pose with turf motion streaks
    const diveAngle = Math.atan2(player.diveDirY, player.diveDirX);
    ctx.translate(player.x, player.y);
    ctx.rotate(diveAngle);

    // Dynamic dive motion streaks trailing behind boots
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    for (const oy of [-7, 0, 7]) {
      ctx.beginPath();
      ctx.moveTo(-26, oy);
      ctx.lineTo(-42 - (oy === 0 ? 8 : 0), oy);
      ctx.stroke();
    }

    // Shadow on grass beneath diving body
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    ctx.beginPath();
    ctx.ellipse(-2, 7, 30, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    // Stretched torso pill
    drawRoundedRect(ctx, -23, -11.5, 46, 23, 11.5);
    ctx.fillStyle = team.keeperPrimary;
    ctx.fill();
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Outstretched goalkeeper gloves at front of dive
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(25, -7, 6.5, 0, Math.PI * 2);
    ctx.arc(25, 7, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = team.primary;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Number on torso
    ctx.rotate(-diveAngle);
    ctx.fillStyle = '#0F172A';
    ctx.font = '800 12px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(player.number), 0, 0.5);
    ctx.restore();
    return;
  }

  // Drop shadow on grass
  ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
  ctx.beginPath();
  ctx.ellipse(player.x + 2, player.y + 6, player.r * 0.96, player.r * 0.72, 0, 0, Math.PI * 2);
  ctx.fill();

  // Facing direction chevron tick outside disc
  const tickDist = player.r + 3.5;
  const tx = player.x + Math.cos(player.facing) * tickDist;
  const ty = player.y + Math.sin(player.facing) * tickDist;
  ctx.fillStyle = isActive ? '#FACC15' : '#FFFFFF';
  ctx.beginPath();
  ctx.arc(tx, ty, 3.6, 0, Math.PI * 2);
  ctx.fill();

  // Player shirt disc
  ctx.save();
  ctx.beginPath();
  ctx.arc(player.x, player.y, player.r, 0, Math.PI * 2);
  ctx.clip();

  ctx.fillStyle = player.isKeeper ? team.keeperPrimary : team.primary;
  ctx.fillRect(player.x - player.r, player.y - player.r, player.r * 2, player.r * 2);

  // Distinct original kit stripe pattern per team
  if (!player.isKeeper) {
    if (player.team === 'home') {
      // Elang Merah: crisp white diagonal sash
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.beginPath();
      ctx.moveTo(player.x - player.r - 4, player.y + 8);
      ctx.lineTo(player.x + player.r + 4, player.y - 12);
      ctx.lineTo(player.x + player.r + 4, player.y - 3);
      ctx.lineTo(player.x - player.r - 4, player.y + 17);
      ctx.closePath();
      ctx.fill();
    } else {
      // Samudra Biru: bold gold shoulder/chest chevron band
      ctx.fillStyle = 'rgba(250, 204, 21, 0.34)';
      ctx.fillRect(player.x - player.r, player.y - player.r, player.r * 2, 7);
      ctx.fillRect(player.x - player.r, player.y + player.r - 6, player.r * 2, 6);
    }
  } else {
    // Keeper dark collar stripe
    ctx.fillStyle = 'rgba(15, 23, 42, 0.3)';
    ctx.fillRect(player.x - player.r, player.y - player.r, player.r * 2, 7);
  }
  ctx.restore();

  // Crisp outer rim
  ctx.strokeStyle = player.isKeeper ? '#0F172A' : team.secondary;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(player.x, player.y, player.r, 0, Math.PI * 2);
  ctx.stroke();

  // Readable shirt number
  ctx.fillStyle = player.isKeeper ? '#0F172A' : '#FFFFFF';
  ctx.font = '800 13px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(player.number), player.x, player.y + 0.5);

  // Thin stamina bar underneath outfield players
  if (!player.isKeeper) {
    const barW = 28;
    const barH = 4;
    const bx = player.x - barW / 2;
    const by = player.y + player.r + 5;
    const ratio = clamp(player.stamina / 100, 0, 1);

    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);

    ctx.fillStyle = ratio > 0.45 ? '#22C55E' : ratio > 0.25 ? '#FACC15' : '#EF4444';
    ctx.fillRect(bx, by, barW * ratio, barH);
  }

  ctx.restore();
}

function drawBall(ctx, ball) {
  // Grass bounce ripples
  for (const r of ball.bounceRipples) {
    const t = 1 - r.life / r.maxLife;
    ctx.strokeStyle = `rgba(255, 255, 255, ${(1 - t) * 0.55})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(r.x, r.y, 7 + t * 18, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Motion trail (tapered luminous ribbon on fast passes, through balls, and rising shots)
  if (ball.trail.length > 1) {
    for (let i = 1; i < ball.trail.length; i += 1) {
      const prev = ball.trail[i - 1];
      const curr = ball.trail[i];
      const t = i / ball.trail.length;
      const py0 = prev.y - prev.z * 0.92;
      const py1 = curr.y - curr.z * 0.92;
      const color =
        curr.type === 'through'
          ? `rgba(56, 189, 248, ${t * 0.72})`
          : curr.type === 'shot'
            ? `rgba(251, 146, 60, ${t * 0.78})`
            : `rgba(255, 255, 255, ${t * 0.58})`;
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.5, ball.r * 1.45 * t);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(prev.x, py0);
      ctx.lineTo(curr.x, py1);
      ctx.stroke();
    }
  }

  // Separate shadow on the grass offset proportionally by ball height z
  const heightRatio = clamp(ball.z / 75, 0, 1.3);
  const shadowScale = clamp(1 - heightRatio * 0.3, 0.56, 1);
  const shadowX = ball.x + ball.z * 0.24;
  const shadowY = ball.y + 4 + ball.z * 0.14;
  ctx.fillStyle = `rgba(0, 0, 0, ${clamp(0.46 - heightRatio * 0.12, 0.24, 0.46)})`;
  ctx.beginPath();
  ctx.ellipse(shadowX, shadowY, ball.r * 1.12 * shadowScale, ball.r * 0.74 * shadowScale, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle vertical lift tether when ball is high in flight so height reads at a glance
  const drawX = ball.x;
  const drawY = ball.y - ball.z * 0.92;
  if (ball.z > 18) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1.3;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(shadowX, shadowY);
    ctx.lineTo(drawX, drawY + ball.r);
    ctx.stroke();
    ctx.restore();
  }
  const drawR = ball.r * (1 + clamp(ball.z / 82, 0, 0.72));

  ctx.save();
  ctx.translate(drawX, drawY);

  // Crisp bright white sphere with subtle shading
  const grad = ctx.createRadialGradient(-drawR * 0.3, -drawR * 0.3, drawR * 0.15, 0, 0, drawR);
  grad.addColorStop(0, '#FFFFFF');
  grad.addColorStop(0.75, '#F1F5F9');
  grad.addColorStop(1, '#CBD5E1');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, drawR, 0, Math.PI * 2);
  ctx.fill();

  // Rotating dark pentagon accents so spin & velocity pop at a glance
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, drawR, 0, Math.PI * 2);
  ctx.clip();
  ctx.rotate(ball.spinAngle);
  ctx.fillStyle = '#0F172A';
  for (let i = 0; i < 3; i += 1) {
    const a = (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * drawR * 0.62, Math.sin(a) * drawR * 0.62, drawR * 0.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, drawR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Crossbar / post metallic impact sparks
  for (const s of ball.crossbarSparks) {
    const alpha = clamp(s.life / s.maxLife, 0, 1);
    ctx.fillStyle = `rgba(254, 240, 138, ${alpha})`;
    ctx.beginPath();
    ctx.arc(s.x, s.y, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawConfetti(ctx, crowd) {
  for (const c of crowd.confetti) {
    const alpha = clamp(c.life / 0.6, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(c.x, c.y);
    ctx.rotate(c.rot);
    ctx.fillStyle = c.color;
    ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
    ctx.restore();
  }
}

function drawScoreboard(ctx, state) {
  const barW = 540;
  const barH = 66;
  const barX = (VIEWPORT.width - barW) / 2;
  const barY = 12;

  ctx.save();
  // Broadcast dark-glass housing
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 16;
  drawRoundedRect(ctx, barX, barY, barW, barH, 12);
  ctx.fillStyle = 'rgba(9, 15, 28, 0.94)';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Team colour ribbons on left and right edges
  drawRoundedRect(ctx, barX + 4, barY + 4, 9, barH - 8, 4);
  ctx.fillStyle = TEAMS.home.primary;
  ctx.fill();

  drawRoundedRect(ctx, barX + barW - 13, barY + 4, 9, barH - 8, 4);
  ctx.fillStyle = TEAMS.away.primary;
  ctx.fill();

  // Team names
  ctx.textBaseline = 'middle';
  ctx.font = '800 15px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(TEAMS.home.name, barX + 22, barY + 25);

  ctx.font = '700 10px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = state.controlledTeam === 'home' ? '#FACC15' : '#94A3B8';
  ctx.fillText(state.controlledTeam === 'home' ? 'YOU · RED/WHITE' : 'CPU · RED/WHITE', barX + 22, barY + 45);

  ctx.font = '800 15px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(TEAMS.away.name, barX + barW - 22, barY + 25);

  ctx.font = '700 10px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = state.controlledTeam === 'away' ? '#FACC15' : '#94A3B8';
  ctx.fillText(state.controlledTeam === 'away' ? 'YOU · BLUE/GOLD' : 'CPU · BLUE/GOLD', barX + barW - 22, barY + 45);

  // Center score + big clock pod
  const podW = 216;
  const podX = VIEWPORT.width / 2 - podW / 2;
  drawRoundedRect(ctx, podX, barY + 5, podW, barH - 10, 9);
  ctx.fillStyle = '#142038';
  ctx.fill();

  // Score numbers
  ctx.textAlign = 'center';
  ctx.font = '900 28px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(String(state.score.home), podX + 34, barY + 34);
  ctx.fillStyle = '#64748B';
  ctx.font = '800 20px system-ui, -apple-system, sans-serif';
  ctx.fillText('-', podX + 57, barY + 33);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 28px system-ui, -apple-system, sans-serif';
  ctx.fillText(String(state.score.away), podX + 80, barY + 34);

  // Divider between score and big clock
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(podX + 106, barY + 12);
  ctx.lineTo(podX + 106, barY + barH - 12);
  ctx.stroke();

  // Big Match Clock + Half label
  ctx.fillStyle = state.half === 3 ? '#FACC15' : '#38BDF8';
  ctx.font = '900 23px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(formatMatchClock(state.clockRemaining), podX + 160, barY + 26);

  ctx.fillStyle = state.half === 3 ? '#FDE047' : '#CBD5E1';
  ctx.font = '800 10px system-ui, -apple-system, sans-serif';
  ctx.fillText(getHalfLabel(state.half), podX + 160, barY + 47);

  ctx.restore();
}

function drawBottomControlsStrip(ctx, muted) {
  const stripY = 770;
  const stripH = 28;
  ctx.save();
  ctx.fillStyle = 'rgba(8, 14, 26, 0.9)';
  ctx.fillRect(0, stripY, VIEWPORT.width, stripH);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.beginPath();
  ctx.moveTo(0, stripY);
  ctx.lineTo(VIEWPORT.width, stripY);
  ctx.stroke();

  // Compact stamina bar legend on left side of strip
  ctx.font = '800 10.5px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#94A3B8';
  ctx.fillText('STAMINA', 28, stripY + stripH / 2 + 0.5);
  const lx = 86;
  const ly = stripY + stripH / 2 - 3.5;
  ctx.fillStyle = '#22C55E';
  ctx.fillRect(lx, ly, 16, 7);
  ctx.fillStyle = '#FACC15';
  ctx.fillRect(lx + 18, ly, 12, 7);
  ctx.fillStyle = '#EF4444';
  ctx.fillRect(lx + 32, ly, 10, 7);

  ctx.font = '700 11.5px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#CBD5E1';
  const soundLabel = muted ? 'M: Muted' : 'M: Sound On';
  ctx.fillText(
    `WASD / Arrows: Move   ·   Shift: Sprint   ·   Q / Space: Switch   ·   LMB: Pass / Hold Through   ·   RMB Hold: Power Shot   ·   P: Pause   ·   ${soundLabel}`,
    VIEWPORT.width / 2 + 48,
    stripY + stripH / 2 + 0.5,
  );
  ctx.restore();
}

function drawBanners(ctx, state) {
  if (state.phase === PHASES.GOAL) {
    const team = state.bannerTeam ? TEAMS[state.bannerTeam] : TEAMS.home;
    const w = 440;
    const h = 112;
    const x = VIEWPORT.width / 2 - w / 2;
    const y = 136;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
    ctx.shadowBlur = 24;
    drawRoundedRect(ctx, x, y, w, h, 16);
    const grad = ctx.createLinearGradient(x, y, x + w, y + h);
    grad.addColorStop(0, team.dark);
    grad.addColorStop(0.5, team.primary);
    grad.addColorStop(1, team.dark);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 56px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('GOL!', VIEWPORT.width / 2, y + 46);

    ctx.font = '800 16px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#FEF08A';
    ctx.fillText(state.bannerSubtext, VIEWPORT.width / 2, y + 89);
    ctx.restore();
    return;
  }

  if (state.bannerTimer > 0 && state.bannerText && state.phase !== PHASES.START && state.phase !== PHASES.FULLTIME) {
    const w = 320;
    const h = 68;
    const x = VIEWPORT.width / 2 - w / 2;
    const y = 142;

    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, 12);
    ctx.fillStyle = 'rgba(9, 15, 28, 0.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.8)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 26px system-ui, -apple-system, sans-serif';
    ctx.fillText(state.bannerText, VIEWPORT.width / 2, y + 26);

    ctx.fillStyle = '#FACC15';
    ctx.font = '700 13px system-ui, -apple-system, sans-serif';
    ctx.fillText(state.bannerSubtext, VIEWPORT.width / 2, y + 51);
    ctx.restore();
  }

  if (state.calloutTimer > 0 && state.calloutText) {
    const w = 210;
    const h = 36;
    const x = VIEWPORT.width / 2 - w / 2;
    const y = 104;
    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, 18);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.fill();
    ctx.strokeStyle = '#F97316';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#FEF08A';
    ctx.font = '800 15px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(state.calloutText, VIEWPORT.width / 2, y + h / 2 + 0.5);
    ctx.restore();
  }
}

function drawStartOverlay(ctx, state) {
  ctx.save();
  ctx.fillStyle = 'rgba(6, 12, 24, 0.48)';
  ctx.fillRect(0, 0, VIEWPORT.width, VIEWPORT.height);

  const cardW = 540;
  const cardH = 382;
  const cardX = VIEWPORT.width / 2 - cardW / 2;
  const cardY = 200;

  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 32;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 18);
  ctx.fillStyle = 'rgba(10, 18, 34, 0.94)';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Title & subtitle
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FACC15';
  ctx.font = '800 12px system-ui, -apple-system, sans-serif';
  ctx.fillText('4v4 MINI STADIUM SOCCER · 2 × 90s + GOLDEN GOAL', VIEWPORT.width / 2, cardY + 30);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 44px system-ui, -apple-system, sans-serif';
  ctx.fillText('BOLA KILAT', VIEWPORT.width / 2, cardY + 68);

  // Team side selector buttons
  const drawTeamCard = (rect, team, keyLabel, selected) => {
    drawRoundedRect(ctx, rect.x, rect.y, rect.w, rect.h, 10);
    ctx.fillStyle = selected ? team.primary : 'rgba(30, 41, 59, 0.85)';
    ctx.fill();
    ctx.strokeStyle = selected ? '#FACC15' : 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = selected ? 2.5 : 1.5;
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 15px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`[${keyLabel}] ${team.name}`, rect.x + rect.w / 2, rect.y + 19);

    ctx.fillStyle = selected ? '#FEF08A' : '#CBD5E1';
    ctx.font = '700 11px system-ui, -apple-system, sans-serif';
    ctx.fillText(selected ? 'SELECTED SIDE' : 'CLICK TO PLAY', rect.x + rect.w / 2, rect.y + 36);
  };

  drawTeamCard(UI_RECTS.pickHomeButton, TEAMS.home, '1', state.controlledTeam === 'home');
  drawTeamCard(UI_RECTS.pickAwayButton, TEAMS.away, '2', state.controlledTeam === 'away');

  // Compact controls grid
  const controlsY = 368;
  const rows = [
    ['WASD / Arrows', 'Move active player'],
    ['Shift', 'Sprint (uses stamina)'],
    ['Q / Space', 'Switch nearest teammate'],
    ['Left Click / Hold', 'Short pass / Through ball'],
    ['Right Click Hold', 'Power-arc rising shot'],
  ];
  ctx.font = '700 13px system-ui, -apple-system, sans-serif';
  for (let i = 0; i < rows.length; i += 1) {
    const ry = controlsY + i * 22;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#FACC15';
    ctx.fillText(rows[i][0], VIEWPORT.width / 2 - 14, ry);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#E2E8F0';
    ctx.fillText(rows[i][1], VIEWPORT.width / 2 + 12, ry);
  }

  // Click to Kick Off button
  const btn = UI_RECTS.kickoffButton;
  drawRoundedRect(ctx, btn.x, btn.y, btn.w, btn.h, 12);
  const btnGrad = ctx.createLinearGradient(btn.x, btn.y, btn.x, btn.y + btn.h);
  btnGrad.addColorStop(0, '#22C55E');
  btnGrad.addColorStop(1, '#15803D');
  ctx.fillStyle = btnGrad;
  ctx.fill();
  ctx.strokeStyle = '#86EFAC';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 18px system-ui, -apple-system, sans-serif';
  ctx.fillText('CLICK TO KICK OFF', btn.x + btn.w / 2, btn.y + btn.h / 2 + 1);
  ctx.restore();
}

function drawPauseOverlay(ctx) {
  ctx.save();
  ctx.fillStyle = 'rgba(6, 12, 24, 0.58)';
  ctx.fillRect(0, 0, VIEWPORT.width, VIEWPORT.height);

  const w = 360;
  const h = 230;
  const x = VIEWPORT.width / 2 - w / 2;
  const y = 326;
  drawRoundedRect(ctx, x, y, w, h, 16);
  ctx.fillStyle = 'rgba(10, 18, 34, 0.96)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.6)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 32px system-ui, -apple-system, sans-serif';
  ctx.fillText('PAUSED', VIEWPORT.width / 2, y + 48);

  const res = UI_RECTS.resumeButton;
  drawRoundedRect(ctx, res.x, res.y, res.w, res.h, 10);
  ctx.fillStyle = '#22C55E';
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 16px system-ui, -apple-system, sans-serif';
  ctx.fillText('RESUME (P / ESC)', res.x + res.w / 2, res.y + res.h / 2 + 1);

  const rst = UI_RECTS.pauseRestartButton;
  drawRoundedRect(ctx, rst.x, rst.y, rst.w, rst.h, 10);
  ctx.fillStyle = '#334155';
  ctx.fill();
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '800 14px system-ui, -apple-system, sans-serif';
  ctx.fillText('RESTART MATCH (R)', rst.x + rst.w / 2, rst.y + rst.h / 2 + 1);
  ctx.restore();
}

function drawFullTimeOverlay(ctx, state) {
  const possession = getPossessionPercent(state);
  const winner =
    state.score.home > state.score.away
      ? `${TEAMS.home.name} WIN!`
      : state.score.away > state.score.home
        ? `${TEAMS.away.name} WIN!`
        : 'MATCH DRAWN';

  ctx.save();
  ctx.fillStyle = 'rgba(6, 12, 24, 0.5)';
  ctx.fillRect(0, 0, VIEWPORT.width, VIEWPORT.height);

  const cardW = 620;
  const cardH = 472;
  const cardX = VIEWPORT.width / 2 - cardW / 2;
  const cardY = 166;

  ctx.shadowColor = 'rgba(0, 0, 0, 0.7)';
  ctx.shadowBlur = 32;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 20);
  ctx.fillStyle = 'rgba(10, 18, 34, 0.96)';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.65)';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FACC15';
  ctx.font = '800 13px system-ui, -apple-system, sans-serif';
  ctx.fillText('BOLA KILAT · FINAL RESULT', VIEWPORT.width / 2, cardY + 32);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 38px system-ui, -apple-system, sans-serif';
  ctx.fillText('FULL-TIME', VIEWPORT.width / 2, cardY + 68);

  // Scoreboard summary row
  const scoreY = cardY + 132;
  drawRoundedRect(ctx, cardX + 34, scoreY - 36, cardW - 68, 72, 14);
  ctx.fillStyle = '#142038';
  ctx.fill();

  ctx.font = '800 17px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#FCA5A5';
  ctx.textAlign = 'right';
  ctx.fillText(TEAMS.home.name, VIEWPORT.width / 2 - 78, scoreY);

  ctx.fillStyle = '#93C5FD';
  ctx.textAlign = 'left';
  ctx.fillText(TEAMS.away.name, VIEWPORT.width / 2 + 78, scoreY);

  ctx.textAlign = 'center';
  ctx.font = '900 40px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(`${state.score.home}  -  ${state.score.away}`, VIEWPORT.width / 2, scoreY + 2);

  // Winner ribbon
  ctx.fillStyle = '#FDE047';
  ctx.font = '800 15px system-ui, -apple-system, sans-serif';
  ctx.fillText(winner, VIEWPORT.width / 2, cardY + 190);

  // Match stats with comparative horizontal bars
  const statRows = [
    { label: 'SHOTS', home: state.stats.home.shots, away: state.stats.away.shots, suffix: '' },
    { label: 'ON TARGET', home: state.stats.home.shotsOnTarget, away: state.stats.away.shotsOnTarget, suffix: '' },
    { label: 'PASSES', home: state.stats.home.passes, away: state.stats.away.passes, suffix: '' },
    { label: 'POSSESSION', home: possession.home, away: possession.away, suffix: '%' },
  ];

  const barWidth = 420;
  const barLeft = VIEWPORT.width / 2 - barWidth / 2;

  for (let i = 0; i < statRows.length; i += 1) {
    const row = statRows[i];
    const ry = cardY + 230 + i * 38;
    const total = Math.max(1, row.home + row.away);
    const homeFrac = row.home / total;

    ctx.font = '800 14px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(`${row.home}${row.suffix}`, barLeft, ry);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#94A3B8';
    ctx.font = '700 12px system-ui, -apple-system, sans-serif';
    ctx.fillText(row.label, VIEWPORT.width / 2, ry);

    ctx.font = '800 14px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(`${row.away}${row.suffix}`, barLeft + barWidth, ry);

    const trackY = ry + 12;
    drawRoundedRect(ctx, barLeft, trackY, barWidth, 7, 4);
    ctx.fillStyle = '#1E293B';
    ctx.fill();

    if (homeFrac > 0) {
      drawRoundedRect(ctx, barLeft, trackY, Math.max(6, barWidth * homeFrac - 2), 7, 4);
      ctx.fillStyle = TEAMS.home.primary;
      ctx.fill();
    }
    if (homeFrac < 1) {
      const awayW = Math.max(6, barWidth * (1 - homeFrac) - 2);
      drawRoundedRect(ctx, barLeft + barWidth - awayW, trackY, awayW, 7, 4);
      ctx.fillStyle = TEAMS.away.primary;
      ctx.fill();
    }
  }

  // Rematch CTA button
  const btn = UI_RECTS.rematchButton;
  drawRoundedRect(ctx, btn.x, btn.y, btn.w, btn.h, 12);
  const grad = ctx.createLinearGradient(btn.x, btn.y, btn.x, btn.y + btn.h);
  grad.addColorStop(0, '#22C55E');
  grad.addColorStop(1, '#15803D');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = '#86EFAC';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 18px system-ui, -apple-system, sans-serif';
  ctx.fillText('REMATCH (R)', btn.x + btn.w / 2, btn.y + btn.h / 2 + 1);
  ctx.restore();
}

export function renderFrame(ctx, world) {
  const { state, players, ball, nets, crowd, input, shotCharge, activePlayerId, muted, stagedShot } = world;

  ctx.save();
  if (state.cameraShake > 0.2) {
    const sx = Math.sin(state.elapsedTime * 70) * state.cameraShake * 0.65;
    const sy = Math.cos(state.elapsedTime * 61) * state.cameraShake * 0.55;
    ctx.translate(sx, sy);
  }

  drawStadiumBase(ctx);
  drawCrowd(ctx, crowd);
  drawPitch(ctx);

  const activePlayer = players.find((p) => p.id === activePlayerId) ?? players[0];
  drawTacticalPassingTriangle(ctx, players, ball, activePlayer, input, state, stagedShot?.name ?? null);
  drawAimAndChargeGuides(ctx, activePlayer, ball, input, shotCharge, state, stagedShot?.forcedShotArc ?? null);

  drawGoalNet(ctx, 'left', nets.left, state.elapsedTime);
  drawGoalNet(ctx, 'right', nets.right, state.elapsedTime);

  // Draw players sorted by Y for natural overlap
  const sortedPlayers = [...players].sort((a, b) => a.y - b.y);
  for (const player of sortedPlayers) {
    drawPlayer(ctx, player, player.id === activePlayerId, state.elapsedTime);
  }

  drawBall(ctx, ball);
  drawConfetti(ctx, crowd);
  ctx.restore();

  // Fixed broadcast HUD & overlays (never affected by pitch camera shake)
  drawScoreboard(ctx, state);
  drawBottomControlsStrip(ctx, muted);
  drawBanners(ctx, state);

  if (state.phase === PHASES.START) {
    drawStartOverlay(ctx, state);
  } else if (state.phase === PHASES.PAUSED) {
    drawPauseOverlay(ctx);
  } else if (state.phase === PHASES.FULLTIME) {
    drawFullTimeOverlay(ctx, state);
  }
}
