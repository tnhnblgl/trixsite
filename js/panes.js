/* The past as panes of glass that stand one behind the other. One curve carries them
   all: straight it is a row, bent it is a ring, and with no length it is one picture. */
(function (T) {
  'use strict';
  const { mix, smooth } = T.land;

  const LENS = 1.9;       // a pane of height 2 at depth 0 fills the screen
  const HIGHER = 0.33;    // a tall picture is cut above its middle, where the ship is

  T.Panes = function (G, memory) {
    const { gl } = G;
    const FLOATS = 3 + 3 + 3 + 4;
    const data = new Float32Array((memory.MANY + 1) * FLOATS);
    const mesh = G.mesh(data, [3, 3, 3, 4], gl.DYNAMIC_DRAW);
    gl.bindVertexArray(mesh.array);
    for (let i = 0; i < 4; i++) gl.vertexAttribDivisor(i, 1);
    gl.bindVertexArray(null);

    const glass = G.program(`
      layout(location = 0) in vec3 a;     // its middle
      layout(location = 1) in vec3 b;     // from there to its right edge
      layout(location = 2) in vec3 c;     // and to the upper one
      layout(location = 3) in vec4 d;     // cell or -1 for the present, heat, how far gone, light
      uniform vec4 uLens;
      uniform vec2 uGrid;
      uniform float uPicture;             // how wide the pictures are, by their height
      out vec2 v, uv;
      out float vDeep;
      flat out vec4 f;
      flat out vec2 shape;                // width and height of this pane
      void main() {
        v = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2. - 1.;
        vec3 p = a + b * v.x + c * v.y;
        p.z += ${LENS};
        float wide = length(b) / length(c);
        shape = vec2(wide, 1.);
        // A pane of another shape shows a part of the picture.
        vec2 part = wide > uPicture ? vec2(1., uPicture / wide) : vec2(wide / uPicture, 1.);
        uv = .5 + v * .5 * part;
        uv.y += (1. - part.y) * ${HIGHER};
        if (d.x >= 0.) uv = (vec2(mod(d.x, uGrid.x), floor(d.x / uGrid.x)) + mix(vec2(.004), vec2(.996), uv)) / uGrid;
        f = d;
        vDeep = p.z;
        gl_Position = vec4(p.x * uLens.x + p.z * uLens.z, p.y * uLens.y + p.z * uLens.w, p.z * 1.01 - .2, p.z);
      }`, `
      uniform sampler2D uPast, uLive;
      uniform float uRim;
      in vec2 v, uv;
      in float vDeep;
      flat in vec4 f;
      flat in vec2 shape;
      out vec4 colour;
      float dice(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      ${T.UNFILM}
      void main() {
        // Round corners, and how far it is to the edge.
        vec2 q = abs(v) * shape - shape + .055;
        float off = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .055;
        if (off > 0.) discard;
        // The oldest one falls apart, square by square.
        vec2 cell = floor((v * .5 + .5) * shape * 14.);
        float gone = f.z * 1.12 - dice(cell + f.x) - .06;
        if (gone > 0.) discard;

        vec3 c = light(f.x < 0. ? texture(uLive, uv).rgb : texture(uPast, uv).rgb);
        c *= gl_FrontFacing ? 1. : .42;
        float px = max(fwidth(off), 1e-5);
        float rim = smoothstep(-2.2, -.6, off / px) * uRim;
        float glow = exp(off * 16.) * uRim;
        vec3 ink = mix(vec3(.012, .26, 1.05), vec3(.02, .72, 1.05), f.w);
        ink = mix(ink, vec3(1., .42, .10) * 1.8, f.y);
        float far = exp(-max(vDeep - 3., 0.) * .22);
        c = c * (1. - .5 * rim) * mix(.62 + f.y * .7, 1. - .14 * uRim, f.w);
        c += ink * (rim * (.55 + 1.1 * f.w + 1.2 * f.y) + glow * mix(.10, .14, f.w));
        c += ink * smoothstep(-.12, .02, gone) * step(.001, f.z) * 1.6;
        colour = vec4(c * far, 1.);
      }`);
    const nothing = G.program(null, `
      uniform vec4 uLens;
      uniform vec3 uGlow;                 // where, and how much
      in vec2 at;
      out vec4 colour;
      void main() {
        vec2 v = (at * 2. - 1. - uGlow.xy) * vec2(uLens.y / uLens.x, 1.);
        vec3 c = vec3(.0012, .0015, .0026);
        c += vec3(.0008, .0062, .030) * exp(-dot(v, v) * 1.1) * uGlow.z;
        colour = vec4(c, 1.);
      }`);

    /* turn: about the upright axis, then the sideways one, then the one into the screen. */
    function rotate(v, turn) {
      let [x, y, z] = v;
      let c = Math.cos(turn[0]), s = Math.sin(turn[0]);
      [x, z] = [x * c + z * s, z * c - x * s];
      c = Math.cos(turn[1]); s = Math.sin(turn[1]);
      [y, z] = [y * c - z * s, z * c + y * s];
      c = Math.cos(turn[2]); s = Math.sin(turn[2]);
      return [x * c - y * s, y * c + x * s, z];
    }

    const blend = (a, b, k) => {
      const m = {};
      for (const key in a) m[key] = Array.isArray(a[key]) ? a[key].map((v, i) => mix(v, b[key][i], k)) : mix(a[key], b[key], k);
      return m;
    };

    const P = { LENS, HIGHER, picture: 1.6 };       // picture: how wide the pictures are, by their height

    /* The shapes the past can take. at: where the present is. half: half its height.
       long: how far the oldest is behind it. bend: 0 a row, 1 a ring. side: how the panes
       stand on the curve, 0 across it. wide: their width by their height. */
    P.shape = (more) => ({ at: [0, 0, 0], turn: [0, 0, 0], half: 1, long: 0, bend: 0, side: 0, wide: P.picture, ...more });

    /* Draws them on this stage. from, to: two shapes, k: how far it is from one to the
       other. trail: how much later the oldest one moves, or, below 0, the newest.
       live: the picture of now, or front: the small picture to show in its place. */
    P.draw = (stage, { from, to, k, trail = 0.5, live, front = -1, aspect, shift = [0, 0], rim = 1, glow = [0, 0, 1], lit = 0, time = 0 }) => {
      const lens = [LENS / aspect, LENS, shift[0], shift[1]];
      const past = memory.past();
      const list = [{ cell: -1, age: -0.02, heat: 0, energy: 1 }, ...past].map((s) => {
        const age = Math.max(s.age, 0) / memory.SECONDS;
        const late = Math.abs(trail);
        const own = smooth(0, 1, Math.min(Math.max(k * (1 + late) - late * (trail < 0 ? 1 - age : age), 0), 1));
        const m = blend(from, to, own);
        const length = m.long * age, curve = m.bend * Math.PI * 2 / Math.max(m.long, 0.001);
        const angle = curve * length;
        // Along the curve, which starts at the present and runs away from the viewer.
        const p = Math.abs(curve) < 1e-4 ? [0, 0, length] : [(1 - Math.cos(angle)) / curve, 0, Math.sin(angle) / curve];
        const face = angle + m.side;
        const middle = rotate(p, m.turn).map((v, i) => v + m.at[i]);
        middle[2] += s.cell < 0 ? -0.004 : age * 0.02;
        const right = rotate([Math.cos(face) * m.half * m.wide, 0, -Math.sin(face) * m.half * m.wide], m.turn);
        const up = rotate([0, m.half, 0], m.turn);
        const old = smooth(0.955, 1.01, age);
        return { p: [...middle, ...right, ...up, s.cell < 0 ? front : s.cell, s.heat, m.long > 0.05 ? old : 0, Math.max(s.cell < 0 ? 1 : 0, Math.exp(-age * 9) * 0.8, lit)], z: middle[2] };
      }).sort((a, b) => a.z - b.z);
      list.forEach((s, i) => data.set(s.p, i * FLOATS));
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);

      stage.begin();
      G.use(glass, { uLens: lens, uGrid: memory.grid, uPast: memory.texture, uLive: live, uPicture: P.picture, uRim: rim });
      gl.bindVertexArray(mesh.array);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, list.length);
      G.fill(nothing, { uLens: lens, uGlow: glow });
      stage.end({ light: 1, split: 0, veil: 0, time });
    };

    /* The shape that lies exactly on this rectangle of the page. */
    P.onto = (box, width, height, shift = [0, 0]) => {
      const half = box.height / height;
      const x = ((box.left + box.width / 2) / width * 2 - 1 - shift[0]) * (width / height);
      const y = -((box.top + box.height / 2) / height * 2 - 1) - shift[1];
      return P.shape({ at: [x, y, 0], half, wide: box.width / box.height });
    };
    return P;
  };
})(window.Trix = window.Trix || {});
