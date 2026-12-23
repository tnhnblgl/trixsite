/* The flight: where the ship is, what falls from the sky, and what the camera sees.
   It knows nothing about drawing. Units are metres and seconds, more or less. */
(function (T) {
  'use strict';
  const { centre, width, height, mix, smooth } = T.land;

  const SPEED = 46;
  const FALL = 0.95;      // seconds from the sky to the ground
  const TUNNEL = 118;     // where the first tunnel ends
  const AGAIN = 2600;     // how far it is from one tunnel to the next
  const MOST = 4;         // how many craters glow at the same time

  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

  T.Flight = function () {
    const f = {
      time: 0, z: 0, slow: 1, speed: SPEED,
      side: 0, up: 0, sideV: 0, upV: 0, spin: 0, spinning: 0,
      pointer: null,        // [-1…1, -1…1] while somebody steers
      idle: 99,             // seconds since they last did
      hits: [], falls: [],
      shake: 0, flash: 0, glare: 0,
      energy: 0, heat: 0,   // how much is going on, and how much of it is fire
      calm: 0,              // 1: nearly standing still, and nothing falls near
      past: [],             // what the ship did a moment ago, newest first
      onHit: null,
    };
    let kick = 1.6;         // more speed than usual, at the start
    let wanted = [0, 0];

    /* Lets something fall. It lands at x, z. */
    f.call = (x, z, power = 1) => {
      const y = height(x, z);
      const from = [x + (x > centre(z) ? 46 : -46) + 14 * Math.sin(z), y + 118, z + 66];
      f.falls.push({ at: [x, y, z], from, age: 0, power, seed: (z * 7.13) % 1 });
    };

    /* The next one the ship meets without anybody's help. */
    f.surprise = (power = 1) => {
      const z = f.z + SPEED * FALL + 46;
      const right = Math.sin(f.time * 3.7) > 0 ? 1 : -1;
      f.call(centre(z) + right * 9, z, power);
    };

    function land(fall) {
      const [x, y, z] = fall.at;
      f.hits.unshift({ x, y, z, age: 0, power: fall.power, seed: fall.seed, near: 0 });
      f.hits.length = Math.min(f.hits.length, MOST);
      const far = Math.hypot(x - f.x, z - f.z);
      const near = clamp(1.25 - far / 130, 0.12, 1) * fall.power;
      f.hits[0].near = near;
      f.shake = Math.max(f.shake, near);
      f.flash = Math.max(f.flash, near);
      if (near > 0.45) f.slow = 0.16;
      if (f.onHit) f.onHit(fall, near);
    }

    f.roll = () => { if (!f.spinning) f.spinning = 1; };

    f.step = (real) => {
      f.slow = mix(f.slow, 1, 1 - Math.exp(-real * 1.5));
      const dt = real * f.slow;
      f.time += dt;
      f.idle += real;
      kick *= Math.exp(-dt * 0.55);
      f.speed = SPEED * (1 + kick) * (1 - 0.78 * f.calm);
      f.z += f.speed * dt;

      // Nobody steers: it finds its own way, and enjoys itself.
      const t = f.time;
      const alone = smooth(1.6, 3.2, f.idle);
      const own = [0.55 * Math.sin(t * 0.83) + 0.28 * Math.sin(t * 1.71 + 1), 0.35 * Math.sin(t * 0.97 + 2)];
      const hand = f.pointer || own;
      const quick = 1 - Math.exp(-real * 9);
      wanted = [0, 1].map((i) => mix(wanted[i], mix(hand[i], own[i], alone), quick));

      const room = Math.min(width(f.z, -1), width(f.z, 1)) - 2.5;
      const side = wanted[0] * room, up = wanted[1] * 3.4;
      f.sideV += ((side - f.side) * 26 - f.sideV * 7.4) * dt;
      f.upV += ((up - f.up) * 26 - f.upV * 8) * dt;
      f.side += f.sideV * dt;
      f.up += f.upV * dt;
      if (f.spinning) {
        f.spinning = Math.max(f.spinning - dt * 1.35, 0);
        const p = 1 - f.spinning;
        f.spin = f.spinning ? Math.PI * 2 * (p * p * (3 - 2 * p)) * (f.sideV > 0 ? -1 : 1) : 0;
      }

      f.x = centre(f.z) + f.side;
      f.y = 6.2 + f.up;
      const bend = (centre(f.z + 9) - 2 * centre(f.z) + centre(f.z - 9)) / 81;
      const turn = clamp(-f.sideV * 0.05 - bend * f.speed * f.speed * 0.045, -1.15, 1.15);
      f.past.unshift({ time: t, z: f.z, side: f.side, y: f.y, turn: turn + f.spin, rise: f.upV });
      if (f.past.length > 90) f.past.pop();

      f.falls.forEach((fall) => { fall.age += dt / FALL; });
      f.falls.filter((fall) => fall.age >= 1).forEach(land);
      f.falls = f.falls.filter((fall) => fall.age < 1);
      f.hits.forEach((hit) => { hit.age += dt; });
      f.hits = f.hits.filter((hit) => hit.age < 9 && hit.z > f.z - 130);

      f.shake *= Math.exp(-real * 2.6);
      f.flash *= Math.exp(-dt * 7);
      const out = f.z - roof()[1];
      f.glare = out > 0 ? Math.exp(-out / 62) : 0;
      f.heat = f.hits.reduce((most, h) => Math.max(most, h.near * Math.exp(-h.age * 1.25)), 0);
      const busy = Math.abs(f.sideV) / 55 + 0.12 * Math.sin(f.z * 0.05) + (f.z < roof()[1] && f.z > roof()[0] ? 0.16 : 0);
      f.energy = Math.max(clamp(busy, 0, 0.45), f.heat);
    };

    /* The tunnel in front of the ship, or the one it is in: from where to where. */
    function roof() {
      const n = Math.floor((f.z + AGAIN - TUNNEL - 60) / AGAIN);
      return n <= 0 ? [-400, TUNNEL] : [n * AGAIN - 190, n * AGAIN + TUNNEL];
    }

    /* The ship as it was this many seconds ago. */
    function before(seconds) {
      const when = f.time - seconds;
      for (let i = 0; i < f.past.length; i++) {
        const p = f.past[i];
        if (p.time > when) continue;
        const n = f.past[i - 1];
        if (!n) return p;
        const k = (when - p.time) / (n.time - p.time || 1);
        return { z: mix(p.z, n.z, k), side: mix(p.side, n.side, k), y: mix(p.y, n.y, k), turn: mix(p.turn, n.turn, k), rise: mix(p.rise, n.rise, k) };
      }
      return f.past[f.past.length - 1];
    }

    /* Everything a picture of this moment needs. aspect: width by height.
       shift: where the road ends on the screen, from the middle, -1…1. */
    f.look = (aspect, shift) => {
      const lens = aspect > 1 ? 1.32 : 1.32 * mix(1, aspect, 0.45);
      const calm = before(0.16);
      const tall = smooth(1.1, 0.6, aspect);      // upright, there is only room for it far up
      const eyeZ = f.z - mix(11.5, 15.5, tall) - (f.speed - SPEED) * 0.035;
      const eye = [centre(eyeZ) + calm.side * 0.62, mix(10.6, 8.7, tall) + (calm.y - 6.2) * 0.55, eyeZ];
      const aimZ = f.z + 46;
      const aim = [mix(centre(aimZ), centre(f.z + 16), 0.35) + calm.side * 0.42, 6.4 + (calm.y - 6.2) * 0.2, aimZ];
      const s = f.shake * f.shake * 1.1, w = performance.now() / 1000;
      const jolt = (n) => s * (Math.sin(w * 47 + n * 9) + Math.sin(w * 71 + n * 5)) * 0.5;
      eye[0] += jolt(1); eye[1] += jolt(2);
      const forward = unit([aim[0] - eye[0] + jolt(3) * 2, aim[1] - eye[1] + jolt(4) * 2, aim[2] - eye[2]]);
      const lean = calm.turn * 0.2 * (f.spinning ? 0.3 : 1) + jolt(5) * 0.05;
      const flat = unit(cross([0, 1, 0], forward));
      const head = cross(forward, flat);
      const c = Math.cos(lean), n = Math.sin(lean);
      const right = flat.map((v, i) => v * c + head[i] * n);
      const top = head.map((v, i) => v * c - flat[i] * n);
      // On a narrow screen the sign comes along through the bends, or it would leave the picture.
      const room = Math.max(aspect / lens - 0.2, 0.1), away = forward[0] / forward[2];

      return {
        time: f.time, eye, right, top, forward,
        sign: [tall * (away - room * Math.tanh(away / room)), 0.155, 0.142, 0],
        lens: [lens / aspect, lens, shift[0], shift[1]],
        ship: [0, 1, 2].map(slice), wake: wake(), hits: f.hits, falls: f.falls, roof: roof(),
        flash: f.flash, glare: f.glare, drive: (f.speed - SPEED) / SPEED,
      };
    };

    /* The slices follow one another through a turn: 0 is the last one, 2 the first. */
    function slice(i) {
      const p = before([0.085, 0.042, 0][i]);
      const gap = (0.1 + 0.05 * Math.sin(f.time * 2.1 + i) + 0.35 * Math.min(f.shake, 1)) * (i - 1);
      const z = f.z + gap;
      const slope = (centre(z + 2) - centre(z - 2)) / 4;
      const forward = unit([slope + f.sideV * 0.012, p.rise * 0.02, 1]);
      const flat = unit(cross([0, 1, 0], forward));
      const head = cross(forward, flat);
      const c = Math.cos(p.turn), n = Math.sin(p.turn);
      const right = flat.map((v, k) => v * c + head[k] * n);
      const top = head.map((v, k) => v * c - flat[k] * n);
      return { at: [centre(z) + p.side, p.y, z], axes: [...right, ...top, ...forward] };
    }

    /* Where its two back corners have been. */
    function wake() {
      const points = [];
      for (let i = 0; i < 40; i++) {
        const z = before(i * 0.016).z, p = before(0.085 + i * 0.016);
        const slope = (centre(z + 2) - centre(z - 2)) / 4;
        points.push([centre(z) + p.side, p.y, z, Math.cos(p.turn), Math.sin(p.turn), slope]);
      }
      return points;
    }

    f.FALL = FALL;
    return f;
  };
})(window.Trix = window.Trix || {});
