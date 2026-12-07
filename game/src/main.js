// Bootstrap, fixed-timestep simulation loop, input wiring, and DOM status sync.

import { createAudioEngine } from './audio.js';
import { MATCH_RULES, PASS_TUNING, VIEWPORT } from './config.js';
import { createCrowd, triggerCrowdGasp, triggerGoalCelebration, updateCrowd } from './crowd.js';
import { createInputController } from './input.js';
import { updateGoalkeepers } from './keeper.js';
import { executeDefensiveTackle, executeShortPass, executeThroughBall } from './passing.js';
import { createBall, createNetState, resetBallAt, stepBallPhysics } from './physics.js';
import {
  createPlayers,
  getActivePlayer,
  resetFormationForKickoff,
  switchToNearestTeammate,
  updateOutfieldPlayers,
} from './players.js';
import { UI_RECTS, pointInRect, renderFrame } from './render.js';
import { createShotCharge, firePowerShot, updateShotCharge } from './shooting.js';
import { applyStagedShot, stageCoverBackdrop } from './shots.js';
import {
  PHASES,
  createMatchState,
  drainMatchEvents,
  formatMatchClock,
  getEffectiveTimeScale,
  getHalfLabel,
  getPossessionPercent,
  startNewMatch,
  togglePauseState,
  updateMatchState,
} from './state.js';

function createGameWorld() {
  const params = new URLSearchParams(window.location.search);
  const seedParam = Number(params.get('seed'));
  const seed = Number.isFinite(seedParam) && seedParam > 0 ? seedParam : MATCH_RULES.defaultSeed;
  const shotParam = params.get('shot');

  const state = createMatchState(seed, 'home');
  const players = createPlayers();
  const ball = createBall();
  const nets = createNetState();
  const crowd = createCrowd(seed);
  const shotCharge = createShotCharge();

  return {
    state,
    players,
    ball,
    nets,
    crowd,
    shotCharge,
    activePlayerId: 'home-str',
    muted: false,
    stagedShot: null,
    shotParam,
  };
}

function resetPositions(world, kickoffTeam) {
  resetFormationForKickoff(world.players, kickoffTeam);
  resetBallAt(world.ball, 640, 408);
  world.activePlayerId = switchToNearestTeammate(
    world.players,
    world.activePlayerId,
    world.state.controlledTeam,
    world.ball,
    false,
  );
  world.shotCharge.active = false;
  world.shotCharge.charge = 0;
}

function syncAccessibleStatus(domStatus, world) {
  if (!domStatus) return;
  const { state } = world;
  const phaseLabel =
    state.phase === PHASES.FULLTIME
      ? 'Full-Time'
      : state.phase === PHASES.START
        ? 'Start'
        : state.phase === PHASES.PAUSED
          ? 'Paused'
          : getHalfLabel(state.half);

  const poss = getPossessionPercent(state);
  const summary =
    `Bola Kilat | ${phaseLabel} | ` +
    `Elang Merah ${state.score.home} - ${state.score.away} Samudra Biru | ` +
    `Clock ${formatMatchClock(state.clockRemaining)} | ` +
    `Shots ${state.stats.home.shots}-${state.stats.away.shots} | ` +
    `Passes ${state.stats.home.passes}-${state.stats.away.passes} | ` +
    `Possession ${poss.home}%-${poss.away}%`;

  if (domStatus.textContent !== summary) {
    domStatus.textContent = summary;
  }
}

function handleOverlayInteractions(world, input, audio) {
  const { state } = world;

  if (input.anyInteraction) {
    state.userHasInteracted = true;
    audio.unlock();
  }

  if (input.mutePressed) {
    world.muted = audio.toggleMute();
  }

  if (state.phase === PHASES.START) {
    if (input.pickHomePressed) {
      state.controlledTeam = 'home';
      state.idleStartTimer = 0;
    }
    if (input.pickAwayPressed) {
      state.controlledTeam = 'away';
      state.idleStartTimer = 0;
    }
    if (input.clickPoint) {
      const { x, y } = input.clickPoint;
      if (pointInRect(x, y, UI_RECTS.pickHomeButton)) {
        state.controlledTeam = 'home';
        state.idleStartTimer = 0;
        return;
      }
      if (pointInRect(x, y, UI_RECTS.pickAwayButton)) {
        state.controlledTeam = 'away';
        state.idleStartTimer = 0;
        return;
      }
      if (pointInRect(x, y, UI_RECTS.kickoffButton)) {
        startNewMatch(state, state.controlledTeam, state.seed);
        resetPositions(world, state.kickoffTeam);
        return;
      }
    }
    if (input.confirmPressed) {
      startNewMatch(state, state.controlledTeam, state.seed);
      resetPositions(world, state.kickoffTeam);
    }
    return;
  }

  if (state.phase === PHASES.FULLTIME) {
    const clickedRematch = input.clickPoint && pointInRect(input.clickPoint.x, input.clickPoint.y, UI_RECTS.rematchButton);
    if (input.restartPressed || input.confirmPressed || clickedRematch) {
      startNewMatch(state, state.controlledTeam, state.seed + 1);
      resetPositions(world, state.kickoffTeam);
    }
    return;
  }

  if (input.pausePressed) {
    togglePauseState(state);
    return;
  }

  if (state.phase === PHASES.PAUSED) {
    if (input.clickPoint && pointInRect(input.clickPoint.x, input.clickPoint.y, UI_RECTS.resumeButton)) {
      togglePauseState(state);
      return;
    }
    if (
      input.restartPressed ||
      (input.clickPoint && pointInRect(input.clickPoint.x, input.clickPoint.y, UI_RECTS.pauseRestartButton))
    ) {
      startNewMatch(state, state.controlledTeam, state.seed + 1);
      resetPositions(world, state.kickoffTeam);
    }
  }
}

function handleActivePlayerActions(world, input, dt) {
  const { state, players, ball, shotCharge } = world;
  if (state.phase !== PHASES.PLAY) {
    shotCharge.active = false;
    shotCharge.charge = 0;
    return;
  }

  if (input.switchPressed) {
    world.activePlayerId = switchToNearestTeammate(
      players,
      world.activePlayerId,
      state.controlledTeam,
      ball,
      true,
    );
  }

  const activePlayer = getActivePlayer(players, world.activePlayerId, state.controlledTeam);
  const hasBall = ball.ownerId === activePlayer.id;

  // Right-click power-arc shot charge & release
  if (hasBall && input.rightHeld) {
    updateShotCharge(shotCharge, activePlayer, input.mouseX, input.mouseY, true, dt);
  } else if (input.rightReleasedDuration > 0 && hasBall) {
    const power = Math.max(0.18, shotCharge.charge);
    firePowerShot(activePlayer, ball, input.mouseX, input.mouseY, power, state);
    updateShotCharge(shotCharge, null, 0, 0, false, dt);
  } else {
    updateShotCharge(shotCharge, null, 0, 0, false, dt);
  }

  // Left-click tap (short pass / tackle) or hold (through ball)
  if (input.leftReleasedDuration > 0) {
    if (hasBall) {
      if (input.leftReleasedDuration >= PASS_TUNING.throughHoldThreshold) {
        executeThroughBall(activePlayer, ball, input.mouseX, input.mouseY, input.leftReleasedDuration, state);
      } else {
        const teammates = players.filter((p) => p.team === activePlayer.team);
        const receiver = executeShortPass(activePlayer, teammates, ball, input.mouseX, input.mouseY, state);
        if (receiver && !receiver.isKeeper) {
          world.activePlayerId = receiver.id;
          receiver.switchRipple = 0.32;
        }
      }
    } else {
      executeDefensiveTackle(activePlayer, ball, players, state);
    }
  }
}

function stepSimulation(world, inputCtrl, audio, dt) {
  const input = inputCtrl.state;
  inputCtrl.stepTimers(dt);
  handleOverlayInteractions(world, input, audio);

  if (world.stagedShot?.freezeSimulation) {
    inputCtrl.clearTransientTriggers();
    return;
  }

  const timeScale = getEffectiveTimeScale(world.state);
  const simDt = dt * timeScale;

  if (world.state.phase !== PHASES.PAUSED) {
    handleActivePlayerActions(world, input, simDt);
    updateMatchState(world.state, dt, (kickoffTeam) => resetPositions(world, kickoffTeam));

    if (world.state.phase === PHASES.PLAY || world.state.phase === PHASES.GOAL) {
      world.activePlayerId = updateOutfieldPlayers(
        world.players,
        world.ball,
        world.state,
        input,
        world.activePlayerId,
        simDt,
      );
      updateGoalkeepers(world.players, world.ball, world.state, simDt);
      if (!world.ball.ownerId) {
        stepBallPhysics(world.ball, world.state, world.nets, simDt);
      }
    }
    updateCrowd(world.crowd, world.ball, dt);
  }

  const events = drainMatchEvents(world.state);
  for (const ev of events) {
    if (ev.type === 'goal') {
      triggerGoalCelebration(world.crowd, ev.team);
    } else if (ev.type === 'crossbar') {
      triggerCrowdGasp(world.crowd);
    }
    audio.handleMatchEvent(ev);
  }

  inputCtrl.clearTransientTriggers();
}

function configureCanvasScale(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = VIEWPORT.width * dpr;
  canvas.height = VIEWPORT.height * dpr;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

function bootstrap() {
  const canvas = document.getElementById('pitch-canvas');
  const domStatus = document.getElementById('match-status');
  const ctx = configureCanvasScale(canvas);
  const audio = createAudioEngine();
  const inputCtrl = createInputController(canvas);
  const world = createGameWorld();
  world.input = inputCtrl.state;

  if (world.shotParam) {
    world.stagedShot = applyStagedShot(world, world.shotParam);
  } else {
    stageCoverBackdrop(world);
  }

  syncAccessibleStatus(domStatus, world);
  renderFrame(ctx, world);

  window.addEventListener('resize', () => {
    configureCanvasScale(canvas);
  });

  let lastTimestamp = performance.now();
  let accumulator = 0;

  function advanceTo(now) {
    const rawDelta = Math.min(0.1, Math.max(0, (now - lastTimestamp) / 1000));
    if (rawDelta <= 0) return;
    lastTimestamp = now;
    accumulator += rawDelta;

    let steps = 0;
    while (accumulator >= MATCH_RULES.fixedDt && steps < 6) {
      stepSimulation(world, inputCtrl, audio, MATCH_RULES.fixedDt);
      accumulator -= MATCH_RULES.fixedDt;
      steps += 1;
    }

    syncAccessibleStatus(domStatus, world);
    renderFrame(ctx, world);
  }

  function frame(now) {
    advanceTo(now);
    window.requestAnimationFrame(frame);
  }

  // Fallback timer ensures deterministic progression when rAF is throttled (e.g. headless virtual time)
  window.setInterval(() => {
    const now = performance.now();
    if (now - lastTimestamp >= 45) {
      advanceTo(now);
    }
  }, 50);

  window.requestAnimationFrame(frame);
}

bootstrap();
