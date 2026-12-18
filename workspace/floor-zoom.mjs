// The floor keeps its responsive fit transform. Apply magnification on top of it.
export function bindFloorZoom(view, onChange) {
  const floor = view.querySelector('.fp-floor');
  if (!floor) return { change() {}, dispose() {} };
  const minZoom = 0.5, maxZoom = 4;
  const wheelSensitivity = Math.log(1.1) / 120;
  const maxWheelDelta = Math.log(1.12);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let zoom = 1, left = 0, top = 0;
  let wheelTarget = null, wheelFrame = 0, lastWheelFrame = 0;
  let gestureStart = 0, pinch = null;
  let drag = null, suppressClick = false;
  const camera = floor.animate([{scale:'1',translate:'0px 0px'}], {duration:1,fill:'both'});
  camera.pause();

  function draw() {
    const xRange = view.clientWidth * (1 - zoom);
    const yRange = view.clientHeight * (1 - zoom);
    left = zoom < 1 ? xRange / 2 : Math.max(xRange, Math.min(0, left));
    top = zoom < 1 ? yRange / 2 : Math.max(yRange, Math.min(0, top));
    camera.effect.setKeyframes([{scale:String(zoom),translate:left + 'px ' + top + 'px'}]);
    camera.currentTime = 1;
  }

  const clampZoom = value => Math.max(minZoom, Math.min(maxZoom, value));

  function magnify(value, point) {
    const next = clampZoom(value);
    if (next === zoom) return false;
    const rect = view.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    const x = point ? (point.clientX - rect.left) * view.clientWidth / rect.width : view.clientWidth / 2;
    const y = point ? (point.clientY - rect.top) * view.clientHeight / rect.height : view.clientHeight / 2;
    left = x - (x - left) * next / zoom;
    top = y - (y - top) * next / zoom;
    zoom = next;
    view.toggleAttribute('data-floor-zoomed', zoom > 1);
    draw();
    onChange?.(zoom);
    return true;
  }

  function stopWheelAnimation() {
    if (wheelFrame) cancelAnimationFrame(wheelFrame);
    wheelFrame = 0;
    lastWheelFrame = 0;
    wheelTarget = null;
  }

  function animateWheel(now) {
    const target = wheelTarget;
    const elapsed = lastWheelFrame ? now - lastWheelFrame : 16;
    const remaining = (target.zoom - zoom) * Math.exp(-elapsed / 42);
    lastWheelFrame = now;
    if (Math.abs(remaining) < 0.0005) {
      stopWheelAnimation();
      magnify(target.zoom, target);
    } else if (magnify(target.zoom - remaining, target)) {
      wheelFrame = requestAnimationFrame(animateWheel);
    } else {
      stopWheelAnimation();
    }
  }

  function change(direction) {
    stopWheelAnimation();
    const next = direction === 0 ? 1 : Math.round((zoom + direction * 0.25) * 100) / 100;
    magnify(next);
  }

  function wheel(event) {
    // Read the units first. Some browsers use compatibility deltas otherwise.
    if (view.querySelector('.fp-room.dragging')) {
      event.preventDefault();
      return;
    }
    const mode = event.deltaMode;
    const delta = event.deltaY;
    if (!delta || !Number.isFinite(delta) || gestureStart || pinch || drag?.moving) return;
    // A browser can keep sending wheel events to its previous scroll target.
    const bounds = view.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX >= bounds.right ||
        event.clientY < bounds.top || event.clientY >= bounds.bottom) return;
    const units = mode === 1 ? 16 : mode === 2 ? view.clientHeight : 1;
    const sensitivity = event.ctrlKey ? 0.012 : wheelSensitivity;
    // Large mouse-wheel packets still contribute one bounded zoom change.
    const step = Math.max(-maxWheelDelta, Math.min(maxWheelDelta, -delta * units * sensitivity));
    const currentTarget = wheelTarget?.zoom ?? zoom;
    const next = clampZoom(currentTarget * Math.exp(step));
    if (next !== currentTarget || wheelTarget || event.ctrlKey) event.preventDefault();
    if (next === currentTarget) return;

    if (reduceMotion.matches) {
      stopWheelAnimation();
      magnify(next, event);
      return;
    }
    wheelTarget = { zoom: next, clientX: event.clientX, clientY: event.clientY };
    if (!wheelFrame) wheelFrame = requestAnimationFrame(animateWheel);
  }

  function gesture(event) {
    event.preventDefault();
    if (pinch) return;
    if (event.type === 'gesturestart') {
      stopWheelAnimation();
      if (drag) end({pointerId:drag.id,type:'pointercancel'});
      gestureStart = zoom;
    }
    if (event.type === 'gesturechange' && gestureStart) magnify(gestureStart * event.scale, event);
    if (event.type === 'gestureend') gestureStart = 0;
  }

  function touch(event) {
    if (event.touches.length !== 2) {
      if (pinch) { pinch = null; suppressClick = true; }
      return;
    }
    if (gestureStart) return;
    const [a,b] = Array.from(event.touches);
    const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    if (!distance) return;
    if (event.cancelable) event.preventDefault();
    if (!pinch) {
      stopWheelAnimation();
      if (drag) end({pointerId:drag.id,type:'pointercancel'});
      pinch = { zoom, distance };
    }
    magnify(pinch.zoom * distance / pinch.distance, {
      clientX: (a.clientX + b.clientX) / 2,
      clientY: (a.clientY + b.clientY) / 2,
    });
  }

  function start(event) {
    if (!event.isPrimary) return;
    suppressClick = false;
    if (view.closest('.editing')) { stopWheelAnimation(); return; }
    if (event.button !== 0 || zoom <= 1 || gestureStart || pinch ||
        event.target.closest('.fp-tools,.fp-size,.fp-add,.fp-confirm,[role=dialog]')) return;
    stopWheelAnimation();
    drag = {id:event.pointerId, x:event.clientX, y:event.clientY, left, top, moving:false};
  }
  function move(event) {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.moving && Math.hypot(dx,dy) < 5) return;
    const bounds = view.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    if (!drag.moving) {
      drag.moving = true;
      view.setPointerCapture(event.pointerId);
      view.setAttribute('data-floor-panning','');
    }
    left = drag.left + dx * view.clientWidth / bounds.width;
    top = drag.top + dy * view.clientHeight / bounds.height;
    event.preventDefault();
    draw();
  }
  function end(event) {
    if (event.type === "lostpointercapture" && event.target !== view) return;
    if (!drag || drag.id !== event.pointerId) return;
    suppressClick = drag.moving && event.type === 'pointerup';
    drag = null;
    view.removeAttribute('data-floor-panning');
    if (view.hasPointerCapture(event.pointerId)) view.releasePointerCapture(event.pointerId);
  }
  function click(event) {
    if (!suppressClick || !event.detail) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  const nativeDrag = event => { if (drag) event.preventDefault(); };
  const pointerEvents = {dragstart:nativeDrag, pointerdown:start, pointermove:move, pointerup:end, pointercancel:end, lostpointercapture:end, click};
  for (const [type, handler] of Object.entries(pointerEvents)) view.addEventListener(type, handler, true);
  view.addEventListener('wheel', wheel, {passive:false});
  const gestures = ['gesturestart','gesturechange','gestureend'];
  gestures.forEach(type => view.addEventListener(type, gesture, {passive:false}));
  const touches = ['touchstart','touchmove','touchend','touchcancel'];
  touches.forEach(type => view.addEventListener(type, touch, {passive:false}));
  const resize = new ResizeObserver(draw);
  resize.observe(view);
  return {
    change,
    dispose() {
      stopWheelAnimation();
      for (const [type, handler] of Object.entries(pointerEvents)) view.removeEventListener(type, handler, true);
      view.removeAttribute('data-floor-zoomed');
      view.removeAttribute('data-floor-panning');
      resize.disconnect();
      view.removeEventListener('wheel', wheel);
      gestures.forEach(type => view.removeEventListener(type, gesture));
      touches.forEach(type => view.removeEventListener(type, touch));
      camera.cancel();
    },
  };
}
