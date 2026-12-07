// Keyboard and mouse input state with logical canvas coordinate projection.

import { VIEWPORT, clamp } from './config.js';

export function createInputController(canvas) {
  const keys = new Set();

  const state = {
    moveX: 0,
    moveY: 0,
    sprint: false,
    mouseX: VIEWPORT.width * 0.62,
    mouseY: VIEWPORT.height * 0.5,
    leftHeld: false,
    leftHoldTime: 0,
    rightHeld: false,
    rightHoldTime: 0,
    leftReleasedDuration: 0,
    rightReleasedDuration: 0,
    switchPressed: false,
    pausePressed: false,
    restartPressed: false,
    mutePressed: false,
    pickHomePressed: false,
    pickAwayPressed: false,
    confirmPressed: false,
    clickPoint: null,
    anyInteraction: false,
  };

  function mapClientToLogical(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return { x: state.mouseX, y: state.mouseY };
    }
    const x = ((clientX - rect.left) / rect.width) * VIEWPORT.width;
    const y = ((clientY - rect.top) / rect.height) * VIEWPORT.height;
    return {
      x: clamp(x, 0, VIEWPORT.width),
      y: clamp(y, 0, VIEWPORT.height),
    };
  }

  function recomputeAxes() {
    let x = 0;
    let y = 0;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) y -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) y += 1;
    state.moveX = x;
    state.moveY = y;
    state.sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
  }

  function onKeyDown(event) {
    const code = event.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      event.preventDefault();
    }

    if (!event.repeat) {
      state.anyInteraction = true;
      if (code === 'KeyQ' || code === 'Space') state.switchPressed = true;
      if (code === 'KeyP' || code === 'Escape') state.pausePressed = true;
      if (code === 'KeyR') state.restartPressed = true;
      if (code === 'KeyM') state.mutePressed = true;
      if (code === 'Digit1') state.pickHomePressed = true;
      if (code === 'Digit2') state.pickAwayPressed = true;
      if (code === 'Enter') state.confirmPressed = true;
    }

    keys.add(code);
    recomputeAxes();
  }

  function onKeyUp(event) {
    keys.delete(event.code);
    recomputeAxes();
  }

  function onMouseMove(event) {
    const pos = mapClientToLogical(event.clientX, event.clientY);
    state.mouseX = pos.x;
    state.mouseY = pos.y;
  }

  function onMouseDown(event) {
    const pos = mapClientToLogical(event.clientX, event.clientY);
    state.mouseX = pos.x;
    state.mouseY = pos.y;
    state.anyInteraction = true;

    if (event.button === 0) {
      state.leftHeld = true;
      state.leftHoldTime = 0;
      state.clickPoint = { x: pos.x, y: pos.y };
    } else if (event.button === 2) {
      state.rightHeld = true;
      state.rightHoldTime = 0;
    }
  }

  function onMouseUp(event) {
    const pos = mapClientToLogical(event.clientX, event.clientY);
    state.mouseX = pos.x;
    state.mouseY = pos.y;

    if (event.button === 0 && state.leftHeld) {
      state.leftReleasedDuration = Math.max(0.01, state.leftHoldTime);
      state.leftHeld = false;
      state.leftHoldTime = 0;
    } else if (event.button === 2 && state.rightHeld) {
      state.rightReleasedDuration = Math.max(0.01, state.rightHoldTime);
      state.rightHeld = false;
      state.rightHoldTime = 0;
    }
  }

  function onContextMenu(event) {
    event.preventDefault();
  }

  function onBlur() {
    keys.clear();
    state.leftHeld = false;
    state.rightHeld = false;
    state.leftHoldTime = 0;
    state.rightHoldTime = 0;
    recomputeAxes();
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);
  canvas.addEventListener('contextmenu', onContextMenu);

  return {
    state,
    stepTimers(dt) {
      if (state.leftHeld) state.leftHoldTime += dt;
      if (state.rightHeld) state.rightHoldTime += dt;
    },
    clearTransientTriggers() {
      state.leftReleasedDuration = 0;
      state.rightReleasedDuration = 0;
      state.switchPressed = false;
      state.pausePressed = false;
      state.restartPressed = false;
      state.mutePressed = false;
      state.pickHomePressed = false;
      state.pickAwayPressed = false;
      state.confirmPressed = false;
      state.clickPoint = null;
    },
  };
}
