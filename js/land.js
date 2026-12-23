/* The shape of the canyon. The ship has to know it as well as the graphics card
   does, so everything is here twice: once to calculate with, once to draw with. */
(function (T) {
  'use strict';

  const SIDE = 256;
  const lattice = new Float32Array(SIDE * SIDE);
  let seed = 20261223;
  for (let i = 0; i < lattice.length; i++) {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    lattice[i] = ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1;
  }

  const mix = (a, b, f) => a + (b - a) * f;
  const smooth = (a, b, v) => {
    const f = Math.min(Math.max((v - a) / (b - a), 0), 1);
    return f * f * (3 - 2 * f);
  };

  function noise(x, y) {
    const i = Math.floor(x), j = Math.floor(y);
    let f = x - i, g = y - j;
    f = f * f * (3 - 2 * f);
    g = g * g * (3 - 2 * g);
    const at = (a, b) => lattice[(b & 255) * SIDE + (a & 255)];
    return mix(mix(at(i, j), at(i + 1, j), f), mix(at(i, j + 1), at(i + 1, j + 1), f), g);
  }

  /* Where the middle of the canyon is, this far down the road. */
  const centre = (z) => 34 * Math.sin(z * 0.0047) + 15 * Math.sin(z * 0.0131 + 1.7);

  /* Half its width, on the left (-1) or on the right (1). */
  const width = (z, side) => 14 + 6 * noise(z * 0.017, side < 0 ? 11.5 : 47.5);

  function height(x, z) {
    const dx = x - centre(z), q = Math.abs(dx);
    const big = noise(x * 0.0105, z * 0.0105);
    const mid = noise(x * 0.037 + 9, z * 0.037 + 9);
    const fine = noise(x * 0.13 + 31, z * 0.13 + 31);
    const edge = width(z, dx);
    const wall = smooth(edge, edge + 30, q);
    const land = 24 + 20 * big + 8 * mid + smooth(70, 240, q) * (26 * big + 22);
    const h = mix(1.1 * mid + 0.5 * fine, land, wall);
    const k = Math.floor(h / 7), f = h / 7 - k;
    return mix(h, (k + smooth(0.55, 1, f)) * 7, 0.75 * wall) + fine * 1.2 * wall;
  }

  T.land = {
    SIDE, lattice, noise, centre, width, height, mix, smooth,
    GLSL: `
      uniform sampler2D uNoise;
      float noise(vec2 p) {
        vec2 b = floor(p), f = p - b;
        f = f * f * (3. - 2. * f);
        ivec2 i = ivec2(b) & 255, j = (i + 1) & 255;
        return mix(
          mix(texelFetch(uNoise, i, 0).r, texelFetch(uNoise, ivec2(j.x, i.y), 0).r, f.x),
          mix(texelFetch(uNoise, ivec2(i.x, j.y), 0).r, texelFetch(uNoise, j, 0).r, f.x), f.y);
      }
      float centre(float z) { return 34. * sin(z * .0047) + 15. * sin(z * .0131 + 1.7); }
      float height(vec2 p) {
        float dx = p.x - centre(p.y), q = abs(dx);
        float big = noise(p * .0105), mid = noise(p * .037 + 9.), fine = noise(p * .13 + 31.);
        float edge = 14. + 6. * noise(vec2(p.y * .017, dx < 0. ? 11.5 : 47.5));
        float wall = smoothstep(edge, edge + 30., q);
        float land = 24. + 20. * big + 8. * mid + smoothstep(70., 240., q) * (26. * big + 22.);
        float h = mix(1.1 * mid + .5 * fine, land, wall);
        float k = floor(h / 7.), f = h / 7. - k;
        return mix(h, (k + smoothstep(.55, 1., f)) * 7., .75 * wall) + fine * 1.2 * wall;
      }`,
  };
})(window.Trix = window.Trix || {});
