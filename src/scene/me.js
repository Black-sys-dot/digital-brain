// Runs the person's life: wandering between favourite spots by themselves, or walking where you steer them.
import * as THREE from 'three';
import { createPerson } from './person.js';

const EYE = 1.5, turn = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

/** spots: { x, z, yaw, pose, time, inside, seat?: { x, z } } in metres. scale turns metres into world units. */
export function createMe({ walk, spots, door, indoors, material, scale, calm }) {
  const body = createPerson(material);
  const p = { x: 1.6, y: 0, z: 1.9 }, eye = new THREE.Vector3();
  let yaw = 0, pose = 'stand', speed = 0, steered = false, plan = [], spot = null, stay = 2, seat = null, vy = 0, air = false, vx = 0, vz = 0, bob = 0, sunk = 0, stride = 0, home = false, stuck = 0;
  p.y = walk.height(p.x, p.z);

  /** In and out always goes over the steps, not around the door post. */
  const route = (to) => (indoors(p) === indoors(to) ? walk.path(p, to) : [...walk.path(p, door), ...walk.path(door, to)]);
  function choose() {
    const options = spots.filter((s) => s !== spot && (!home || s.inside)), total = options.reduce((n, s) => n + s.often, 0);
    let r = Math.random() * total; spot = options.find((s) => (r -= s.often) <= 0) || options[0];
    plan = route(spot); stuck = 0;
  }
  function visit(how) { if (steered) return; stand(); pose = 'stand'; spot = spots.find((s) => s.pose === how) || null; stay = 0; stuck = 0; plan = spot ? route(spot) : []; }
  function sit(s) { seat = { ...s, from: { x: p.x, z: p.z } }; speed = vx = vz = 0; }
  function stand() { if (!seat) return; const back = walk.nearest(seat.from.x, seat.from.z); p.x = back.x; p.z = back.z; seat = null; pose = 'stand'; }

  function wander(dt) {
    if (stay > 0) {
      stay -= dt; speed = 0;
      if (spot) yaw = turn(yaw, spot.yaw, 1 - Math.exp(-dt * 6));
      if (seat) { const k = 1 - Math.exp(-dt * 5); p.x += (seat.x - p.x) * k; p.z += (seat.z - p.z) * k; }
      if (stay <= 0) { stand(); pose = 'stand'; choose(); }
      return;
    }
    const next = plan[0];
    if (!next) {
      const got = spot && Math.hypot(spot.x - p.x, spot.z - p.z) < 0.6;
      if (got) { pose = spot.pose; if (spot.seat) sit(spot.seat); stay = spot.time * (0.7 + Math.random() * 0.8); } else { spot = null; stay = 1; }
      return;
    }
    const dx = next.x - p.x, dz = next.z - p.z, d = Math.hypot(dx, dz);
    if (d < 0.12) { plan.shift(); return; }
    const to = Math.atan2(dx, dz), off = Math.abs(Math.atan2(Math.sin(to - yaw), Math.cos(to - yaw)));
    yaw = turn(yaw, to, 1 - Math.exp(-dt * 8));
    const pace = off > 0.9 ? 0.25 : 1.05, go = Math.min(pace * dt, d), x = p.x, z = p.z; speed += (pace - speed) * (1 - Math.exp(-dt * 6));
    walk.move(p, (dx / d) * go, (dz / d) * go);
    stuck = Math.hypot(p.x - x, p.z - z) < go * 0.2 ? stuck + dt : 0;
    if (stuck > 1.2) { plan = []; spot = null; stay = 0.5; }
  }

  return {
    body, eye, p,
    get yaw() { return yaw; }, get seated() { return !!seat; }, get steered() { return steered; }, get spot() { return spot; }, get pose() { return pose; }, get airborne() { return air; },
    /** Someone is watching the room, so stay in or come back to it. */
    set stayHome(v) { home = v; if (v && !steered && spot && !spot.inside) { stand(); pose = 'stand'; spot = null; stay = 0; choose(); } },
    takeOver() { if (!steered) { stand(); steered = true; plan = []; spot = null; pose = 'stand'; speed = 0; } this.look(); },
    letGo() { if (steered) { stand(); steered = false; stay = 1.5; speed = 0; } },
    sit(s, how) { sit(s); pose = how; yaw = s.yaw ?? yaw; }, stand,
    visit,
    hop(v = 3.1) { if (!seat && !air) { vy = v; air = true; } },
    /** Moves the steered person. th is the camera's angle; the person faces where you look. */
    steer(dt, keys, th) {
      let f = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0), s = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
      if (seat && (f || s)) stand();
      if (!seat) {
        yaw = th + Math.PI;
        const l = Math.hypot(f, s) || 1, top = keys.has('shift') ? 4.1 : 2.1; f /= l; s /= l;
        const k = 1 - Math.exp(-dt * (air ? 2 : 11)), sin = Math.sin(th), cos = Math.cos(th);
        vx += ((-sin * f + cos * s) * top - vx) * k; vz += ((-cos * f - sin * s) * top - vz) * k;
        const x = p.x, z = p.z; walk.move(p, vx * dt, vz * dt);
        speed = dt > 0 ? Math.hypot(p.x - x, p.z - z) / dt : 0;
      } else { const k = 1 - Math.exp(-dt * 6); p.x += (seat.x - p.x) * k; p.z += (seat.z - p.z) * k; }
      this.look(dt);
      return speed > 0.05 || air || Math.abs(sunk - (seat ? 0.38 : 0)) > 0.01;
    },
    look(dt = 0) {
      stride += dt * speed * 4.2; bob += ((calm || air ? 0 : Math.sin(stride * 2) * 0.018 * Math.min(1, speed / 2)) - bob) * (1 - Math.exp(-dt * 14));
      sunk += ((seat ? 0.38 : 0) - sunk) * (1 - Math.exp(-dt * 7));
      eye.set(p.x, p.y + EYE - sunk + bob, p.z).multiplyScalar(scale);
      return eye;
    },
    update(dt, t, camera) {
      if (!steered) wander(dt);
      const floor = walk.height(p.x, p.z);
      if (air) { vy -= 9.8 * dt; p.y += vy * dt; if (p.y <= floor && vy < 0) { p.y = floor; air = false; vy = 0; } } else p.y += (floor - p.y) * (1 - Math.exp(-dt * 13));
      body.root.position.set(p.x, p.y, p.z); body.root.rotation.y = yaw;
      const far = Math.hypot(camera.position.x / scale - p.x, camera.position.y / scale - p.y - 1.4, camera.position.z / scale - p.z);
      body.root.visible = far > 0.75 && far < 60;
      if (body.root.visible) body.update(dt, t, pose, speed);
    },
  };
}
