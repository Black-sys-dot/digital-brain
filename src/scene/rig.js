// Camera rig: orbit, fly and walk with one smoothed state, plus cinematic flights.
import * as THREE from 'three';

const ease = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const UP = new THREE.Vector3(0, 1, 0);

export function createRig(camera, el, { calm }) {
  const now = { t: new THREE.Vector3(0, 2, 0), r: 300, th: 0.5, ph: 1.35, fov: 45 };
  const want = { ...now, t: now.t.clone() };
  const keys = new Set();
  let flight = null, drag = null, room = null, player = null, aiming = 0, shift = 0, wantShift = 0, lastTouch = -1e9;
  const right = new THREE.Vector3(), fwd = new THREE.Vector3();

  const rig = {
    now, onTap: null, onUserMove: null, autoSpin: true,
    get busy() { return !!flight; },
    get lastTouch() { return lastTouch; },
    get inRoom() { return !!room; },
    get locked() { return document.pointerLockElement === el; },
    /** Turns the player's head towards something. */
    aim(th, ph, fov) { want.th = now.th + Math.atan2(Math.sin(th - now.th), Math.cos(th - now.th)); want.ph = ph; want.fov = fov; aiming = 1; rig.touch(); },
    zoom(fov) { want.fov = fov; rig.touch(); },
    set panelShift(px) { wantShift = px; },
    keys,
    flyTo(to, seconds = 2.2) {
      room = to.room || null; player = to.player || null; aiming = 0;
      const from = { ...now, t: now.t.clone() };
      let dth = ((to.th - from.th) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
      if (dth < -Math.PI) dth += Math.PI * 2;
      const dist = from.t.distanceTo(to.t);
      flight = { from, to: { fov: 45, ...to }, dth, at: 0, len: calm ? 0.01 : seconds, arc: room || player || from.r < 1 ? 0 : clamp(dist * 0.35, 0, 26) };
    },
    touch() { lastTouch = performance.now(); },
    update(dt) {
      if (flight) {
        flight.at = Math.min(1, flight.at + dt / flight.len);
        const k = ease(flight.at), { from, to } = flight;
        now.t.lerpVectors(from.t, to.t, k);
        now.r = Math.exp(lerp(Math.log(from.r), Math.log(to.r), k)) + Math.sin(k * Math.PI) * flight.arc;
        now.th = from.th + flight.dth * k;
        now.ph = lerp(from.ph, to.ph, k);
        now.fov = lerp(from.fov, to.fov, k);
        Object.assign(want, now, { t: want.t.copy(now.t) });
        if (flight.at >= 1) flight = null;
      } else if (player) {
        if (player.steer(dt, keys, now.th)) rig.touch();
        now.t.copy(player.eye); want.t.copy(now.t);
        aiming = Math.max(0, aiming - dt); if (aiming) rig.touch();
        const k = 1 - Math.exp(-dt * (aiming ? 6 : 30));
        now.th += (want.th - now.th) * k; now.ph += (want.ph - now.ph) * k; now.fov += (want.fov - now.fov) * (1 - Math.exp(-dt * 6));
      } else {
        fwd.set(-Math.sin(now.th), 0, -Math.cos(now.th));
        right.crossVectors(fwd, UP);
        const speed = (room ? 7 : clamp(now.r * 0.7, 14, 90)) * dt * (keys.has('shift') ? 2.2 : 1);
        const f = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
        const s = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
        const u = (keys.has('e') ? 1 : 0) - (keys.has('q') ? 1 : 0);
        if (f || s || u) {
          want.t.addScaledVector(fwd, f * speed).addScaledVector(right, s * speed);
          want.t.y += u * speed * 0.7;
          rig.touch();
        }
        if (room) want.t.clamp(room.min, room.max);
        else {
          if (want.t.length() > 130) want.t.setLength(130);
          if (rig.autoSpin && !calm && !drag && performance.now() - lastTouch > 3500) want.th += dt * 0.035;
        }
        const k = 1 - Math.exp(-dt * 9);
        now.t.lerp(want.t, k);
        now.r += (want.r - now.r) * k;
        now.th += (want.th - now.th) * k;
        now.ph += (want.ph - now.ph) * k;
        now.fov += (want.fov - now.fov) * k;
      }
      shift += (wantShift - shift) * (1 - Math.exp(-dt * 6));
      const sp = Math.sin(now.ph);
      camera.position.set(now.t.x + now.r * sp * Math.sin(now.th), now.t.y + now.r * Math.cos(now.ph), now.t.z + now.r * sp * Math.cos(now.th));
      camera.fov = now.fov;
      camera.lookAt(now.t);
      const w = el.clientWidth, h = el.clientHeight;
      camera.aspect = w / h;
      if (Math.abs(shift) > 0.5) camera.setViewOffset(w, h, shift, 0, w, h);
      else if (camera.view?.enabled) camera.clearViewOffset();
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    },
  };

  el.addEventListener('pointerdown', (e) => {
    if (!rig.locked) el.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, pan: e.button !== 0 || e.shiftKey, button: e.button };
    rig.touch();
  });
  el.addEventListener('pointermove', (e) => {
    if (rig.locked) {
      if (!player || flight) return;
      want.th -= clamp(e.movementX, -150, 150) * 0.0021; want.ph = clamp(want.ph - clamp(e.movementY, -150, 150) * 0.0021, 0.3, 2.8); aiming = 0; rig.touch();
      return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4 && !drag.moved) return;
    if (!drag.moved) rig.onUserMove?.();
    drag.moved = true; if (player && flight) return; flight = null; aiming = 0; rig.touch();
    const inside = room || player;
    if (drag.pan && !inside) {
      const k = (2 * now.r * Math.tan((now.fov * Math.PI) / 360)) / el.clientHeight;
      right.setFromMatrixColumn(camera.matrixWorld, 0); fwd.setFromMatrixColumn(camera.matrixWorld, 1);
      want.t.addScaledVector(right, -dx * k).addScaledVector(fwd, dy * k);
    } else {
      const k = inside ? 0.0028 : 0.0052;
      want.th += dx * k * (inside ? 1 : -1);
      want.ph = clamp(want.ph + dy * k * (inside ? 1 : -1), player ? 0.3 : room ? 0.9 : 0.15, player ? 2.8 : room ? 2.2 : 2.75);
    }
  });
  const up = (e) => {
    if (drag && !drag.moved && drag.button === 0 && e.type === 'pointerup') rig.onTap?.(e);
    drag = null;
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('wheel', (e) => {
    e.preventDefault(); if (player) return; flight = null; rig.touch(); rig.onUserMove?.();
    if (room) want.t.addScaledVector(camera.getWorldDirection(fwd).setY(0).normalize(), -Math.sign(e.deltaY) * 1.2);
    else want.r = clamp(want.r * Math.exp(clamp(e.deltaY, -120, 120) * 0.0014), 7, 420);
  }, { passive: false });
  return rig;
}
