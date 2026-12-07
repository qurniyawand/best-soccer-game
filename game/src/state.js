// Deterministic match state machine, clock, scoreboard, stats, and event queue.

import { MATCH_RULES, PITCH, createRng } from './config.js';

export const PHASES = {
  START: 'start',
  KICKOFF: 'kickoff',
  PLAY: 'play',
  GOAL: 'goal',
  HALFTIME: 'halftime',
  FULLTIME: 'fulltime',
  PAUSED: 'paused',
};

export function createMatchState(seed = MATCH_RULES.defaultSeed, controlledTeam = 'home') {
  return {
    seed,
    rng: createRng(seed),
    phase: PHASES.START,
    phaseBeforePause: PHASES.PLAY,
    phaseTimer: 0,
    elapsedTime: 0,
    idleStartTimer: 0,
    userHasInteracted: false,
    half: 1, // 1 = 1st Half, 2 = 2nd Half, 3 = Golden Goal
    clockRemaining: MATCH_RULES.halfDuration,
    controlledTeam,
    kickoffTeam: 'home',
    score: {
      home: 0,
      away: 0,
    },
    stats: {
      home: { shots: 0, shotsOnTarget: 0, passes: 0, possessionTicks: 0 },
      away: { shots: 0, shotsOnTarget: 0, passes: 0, possessionTicks: 0 },
    },
    lastScorer: null,
    bannerText: '',
    bannerSubtext: '',
    bannerTeam: null,
    bannerTimer: 0,
    calloutText: '',
    calloutTimer: 0,
    slowMoTimer: 0,
    cameraShake: 0,
    restartInfo: null, // { type: 'throw' | 'corner' | 'goalkick', team, x, y, timer }
    events: [],
  };
}

export function pushMatchEvent(state, type, payload = {}) {
  state.events.push({ type, ...payload });
}

export function drainMatchEvents(state) {
  if (state.events.length === 0) return [];
  const items = state.events;
  state.events = [];
  return items;
}

export function startNewMatch(state, controlledTeam = state.controlledTeam, seed = state.seed) {
  state.seed = seed;
  state.rng = createRng(seed);
  state.controlledTeam = controlledTeam;
  state.phase = PHASES.KICKOFF;
  state.phaseBeforePause = PHASES.PLAY;
  state.phaseTimer = MATCH_RULES.kickoffHoldDuration;
  state.idleStartTimer = 0;
  state.half = 1;
  state.clockRemaining = MATCH_RULES.halfDuration;
  state.kickoffTeam = 'home';
  state.score.home = 0;
  state.score.away = 0;
  state.stats.home = { shots: 0, shotsOnTarget: 0, passes: 0, possessionTicks: 0 };
  state.stats.away = { shots: 0, shotsOnTarget: 0, passes: 0, possessionTicks: 0 };
  state.lastScorer = null;
  state.bannerText = 'KICK OFF';
  state.bannerSubtext = '1ST HALF';
  state.bannerTeam = null;
  state.bannerTimer = MATCH_RULES.kickoffHoldDuration;
  state.calloutText = '';
  state.calloutTimer = 0;
  state.slowMoTimer = 0;
  state.cameraShake = 0;
  state.restartInfo = null;
  pushMatchEvent(state, 'whistle', { kind: 'kickoff' });
}

export function togglePauseState(state) {
  if (state.phase === PHASES.PAUSED) {
    state.phase = state.phaseBeforePause;
    return false;
  }
  if (
    state.phase === PHASES.PLAY ||
    state.phase === PHASES.KICKOFF ||
    state.phase === PHASES.GOAL ||
    state.phase === PHASES.HALFTIME
  ) {
    state.phaseBeforePause = state.phase;
    state.phase = PHASES.PAUSED;
    return true;
  }
  return false;
}

export function recordGoal(state, scoringTeam, scorerNumber, scorerRole) {
  if (state.phase !== PHASES.PLAY) return;
  state.score[scoringTeam] += 1;
  state.lastScorer = { team: scoringTeam, number: scorerNumber, role: scorerRole };
  state.kickoffTeam = scoringTeam === 'home' ? 'away' : 'home';
  state.phase = PHASES.GOAL;
  state.phaseTimer = MATCH_RULES.goalCelebrationDuration;
  state.slowMoTimer = MATCH_RULES.goalSlowMoDuration;
  state.cameraShake = 11;
  state.bannerText = 'GOL!';
  state.bannerSubtext = `${scoringTeam === 'home' ? 'ELANG MERAH' : 'SAMUDRA BIRU'} #${scorerNumber}`;
  state.bannerTeam = scoringTeam;
  state.bannerTimer = MATCH_RULES.goalCelebrationDuration;
  pushMatchEvent(state, 'goal', { team: scoringTeam, number: scorerNumber });
}

export function triggerCrossbarCallout(state) {
  state.calloutText = 'OFF THE BAR!';
  state.calloutTimer = 1.45;
  state.cameraShake = Math.max(state.cameraShake, 7);
  pushMatchEvent(state, 'crossbar');
}

export function recordShotStat(state, team, onTarget) {
  state.stats[team].shots += 1;
  if (onTarget) {
    state.stats[team].shotsOnTarget += 1;
  }
}

export function recordPassStat(state, team) {
  state.stats[team].passes += 1;
}

export function recordPossessionTick(state, team) {
  if (team === 'home' || team === 'away') {
    state.stats[team].possessionTicks += 1;
  }
}

export function getPossessionPercent(state) {
  const total = state.stats.home.possessionTicks + state.stats.away.possessionTicks;
  if (total <= 0) return { home: 50, away: 50 };
  const homePct = Math.round((state.stats.home.possessionTicks / total) * 100);
  return { home: homePct, away: 100 - homePct };
}

export function getHalfLabel(half) {
  if (half === 1) return '1ST HALF';
  if (half === 2) return '2ND HALF';
  return 'GOLDEN GOAL';
}

export function formatMatchClock(seconds) {
  const safe = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function updateMatchState(state, dt, onResetPositions) {
  state.elapsedTime += dt;
  if (state.bannerTimer > 0) state.bannerTimer = Math.max(0, state.bannerTimer - dt);
  if (state.calloutTimer > 0) state.calloutTimer = Math.max(0, state.calloutTimer - dt);
  if (state.slowMoTimer > 0) state.slowMoTimer = Math.max(0, state.slowMoTimer - dt);
  if (state.cameraShake > 0) state.cameraShake = Math.max(0, state.cameraShake - dt * 26);

  if (state.phase === PHASES.START) {
    state.idleStartTimer += dt;
    if (!state.userHasInteracted && state.idleStartTimer >= MATCH_RULES.autoStartDelay) {
      startNewMatch(state, state.controlledTeam, state.seed);
      onResetPositions(state.kickoffTeam);
    }
    return;
  }

  if (state.phase === PHASES.PAUSED || state.phase === PHASES.FULLTIME) {
    return;
  }

  if (state.phase === PHASES.KICKOFF) {
    state.phaseTimer -= dt;
    if (state.phaseTimer <= 0) {
      state.phase = PHASES.PLAY;
      state.phaseTimer = 0;
    }
    return;
  }

  if (state.phase === PHASES.GOAL) {
    state.phaseTimer -= dt;
    if (state.phaseTimer <= 0) {
      if (state.half === 3) {
        state.phase = PHASES.FULLTIME;
        state.bannerText = 'FULL-TIME';
        state.bannerSubtext = 'GOLDEN GOAL WINNER';
        state.bannerTimer = 0;
        pushMatchEvent(state, 'whistle', { kind: 'fulltime' });
        return;
      }
      state.phase = PHASES.KICKOFF;
      state.phaseTimer = MATCH_RULES.kickoffHoldDuration;
      state.bannerText = 'KICK OFF';
      state.bannerSubtext = getHalfLabel(state.half);
      state.bannerTeam = null;
      state.bannerTimer = MATCH_RULES.kickoffHoldDuration;
      onResetPositions(state.kickoffTeam);
      pushMatchEvent(state, 'whistle', { kind: 'kickoff' });
    }
    return;
  }

  if (state.phase === PHASES.HALFTIME) {
    state.phaseTimer -= dt;
    if (state.phaseTimer <= 0) {
      state.half = 2;
      state.clockRemaining = MATCH_RULES.halfDuration;
      state.kickoffTeam = 'away';
      state.phase = PHASES.KICKOFF;
      state.phaseTimer = MATCH_RULES.kickoffHoldDuration;
      state.bannerText = '2ND HALF';
      state.bannerSubtext = 'KICK OFF';
      state.bannerTeam = null;
      state.bannerTimer = MATCH_RULES.kickoffHoldDuration;
      onResetPositions(state.kickoffTeam);
      pushMatchEvent(state, 'whistle', { kind: 'kickoff' });
    }
    return;
  }

  if (state.phase === PHASES.PLAY) {
    if (state.restartInfo) {
      state.restartInfo.timer -= dt;
      if (state.restartInfo.timer <= 0) {
        state.restartInfo = null;
      }
    }

    state.clockRemaining -= dt;
    if (state.clockRemaining <= 0) {
      state.clockRemaining = 0;
      if (state.half === 1) {
        state.phase = PHASES.HALFTIME;
        state.phaseTimer = MATCH_RULES.halftimeDuration;
        state.bannerText = 'HALF-TIME';
        state.bannerSubtext = `${state.score.home} - ${state.score.away}`;
        state.bannerTeam = null;
        state.bannerTimer = MATCH_RULES.halftimeDuration;
        pushMatchEvent(state, 'whistle', { kind: 'halftime' });
      } else if (state.half === 2) {
        if (state.score.home === state.score.away) {
          state.half = 3;
          state.clockRemaining = MATCH_RULES.goldenGoalDuration;
          state.kickoffTeam = 'home';
          state.phase = PHASES.KICKOFF;
          state.phaseTimer = MATCH_RULES.kickoffHoldDuration + 0.5;
          state.bannerText = 'GOLDEN GOAL';
          state.bannerSubtext = 'NEXT GOAL WINS';
          state.bannerTeam = null;
          state.bannerTimer = 1.6;
          onResetPositions(state.kickoffTeam);
          pushMatchEvent(state, 'whistle', { kind: 'kickoff' });
        } else {
          state.phase = PHASES.FULLTIME;
          state.bannerText = 'FULL-TIME';
          state.bannerSubtext = `${state.score.home} - ${state.score.away}`;
          state.bannerTeam = null;
          pushMatchEvent(state, 'whistle', { kind: 'fulltime' });
        }
      } else {
        state.phase = PHASES.FULLTIME;
        state.bannerText = 'FULL-TIME';
        state.bannerSubtext = 'MATCH DRAWN';
        state.bannerTeam = null;
        pushMatchEvent(state, 'whistle', { kind: 'fulltime' });
      }
    }
  }
}

export function getEffectiveTimeScale(state) {
  if (state.slowMoTimer > 0 && state.phase === PHASES.GOAL) {
    return MATCH_RULES.goalSlowMoScale;
  }
  return 1;
}

export function getPitchCenter() {
  return { x: PITCH.cx, y: PITCH.cy };
}
