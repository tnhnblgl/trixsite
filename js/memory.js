/* The last 15 seconds as small pictures, eight for every second. They are what the
   page draws the past with; the clip itself is made from the full pictures. */
(function (T) {
  'use strict';

  const SECONDS = 15;
  const EACH = 1 / 8;
  const MANY = SECONDS / EACH + 2;       // one on its way in, one on its way out

  T.Memory = function (G) {
    const { gl } = G;
    const M = { SECONDS, MANY, texture: null, grid: [1, 1], slots: [], newest: -1, cell: [0, 0], aspect: 1 };
    let sheet = null, since = 1e9;

    M.size = (aspect, area) => {
      if (Math.abs(aspect - M.aspect) < 0.01 && sheet) return;
      G.free(sheet);
      const width = 4 * Math.round(Math.sqrt(area * aspect) / 4), height = Math.round(width / aspect);
      const across = Math.max(1, Math.floor(4096 / width));
      const down = Math.ceil(MANY / across);
      sheet = G.target(across * width, down * height, gl.RGBA8);
      Object.assign(M, { aspect, texture: sheet.texture, grid: [across, down], cell: [width, height], newest: -1, slots: [] });
      since = 1e9;
    };

    /* Keeps the picture on this stage if it is time for the next one. energy: how much
       is going on in it, 0…1, and whether it glows like fire. */
    M.keep = (stage, dt, energy, heat, half) => {
      M.slots.forEach((s) => { s.age += dt; });
      since += dt;
      const top = M.slots[M.newest];
      if (top) { top.energy = Math.max(top.energy, energy); top.heat = Math.max(top.heat, heat); }
      if (since < EACH) return;
      since = since > EACH * 3 ? 0 : since - EACH;
      M.newest = (M.newest + 1) % MANY;
      M.slots[M.newest] = { cell: M.newest, age: since, energy, heat };
      const x = M.newest % M.grid[0], y = Math.floor(M.newest / M.grid[0]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, sheet.frame);
      gl.viewport(x * M.cell[0], y * M.cell[1], M.cell[0], M.cell[1]);
      stage.copy(half);
    };

    /* From the newest to the oldest. */
    M.past = () => M.slots.filter((s) => s && s.age < SECONDS + EACH).sort((a, b) => a.age - b.age);

    /* The one to show after so many seconds, when they play from the oldest on, again and again. */
    M.play = (seconds) => {
      const past = M.past();
      return past.length ? past[past.length - 1 - Math.floor(Math.max(seconds, 0) / EACH) % past.length].cell : -1;
    };

    /* ------------------------------------------------- the strip in the hero */

    const strip = G.program(`
      layout(location = 0) in vec4 a;     // left, right, top, bottom, in the picture
      layout(location = 1) in vec4 b;     // cell, heat, age, 0
      uniform vec2 uGrid;
      out vec2 v, uv;
      flat out vec3 f;
      void main() {
        vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
        v = c;
        f = b.yzw;
        vec2 part = vec2(.5 + (c.x - .5) * .16, .12 + c.y * .66);
        uv = (vec2(mod(b.x, uGrid.x), floor(b.x / uGrid.x)) + part) / uGrid;
        gl_Position = vec4(mix(a.xw, a.yz, c), 0., 1.);
      }`, `
      uniform sampler2D uFrom;
      uniform float uShow;
      in vec2 v, uv;
      flat in vec3 f;
      out vec4 colour;
      void main() {
        vec3 c = texture(uFrom, uv).rgb;
        vec3 edge = mix(vec3(.24, .55, 1.), vec3(1., .72, .36), f.x);
        float top = smoothstep(1. - 3. * fwidth(v.y), 1. - 1.5 * fwidth(v.y), v.y);
        c = c * mix(.95, 1.35, f.x) + edge * (top * .8 + pow(v.y, 3.) * .10);
        float old = smoothstep(1., .82, f.y);
        colour = vec4(c, 1.) * uShow * old;
      }`);
    const bars = new Float32Array(MANY * 8);
    const barMesh = G.mesh(bars, [4, 4], gl.DYNAMIC_DRAW);
    gl.bindVertexArray(barMesh.array);
    gl.vertexAttribDivisor(0, 1);
    gl.vertexAttribDivisor(1, 1);
    gl.bindVertexArray(null);

    /* left, right and bottom, and how high a slice can be: all in -1…1 of the screen. */
    M.strip = (left, right, bottom, high, show) => {
      const past = M.past();
      const step = (right - left) * EACH / SECONDS;
      past.forEach((s, i) => {
        const r = right - (s.age / SECONDS) * (right - left);
        const grow = Math.min(s.age / 0.25, 1);
        const tall = high * (0.42 + 0.58 * s.energy) * (0.3 + 0.7 * grow * (2 - grow));
        bars.set([Math.max(r - step * 0.74, left), Math.max(r, left), bottom + tall, bottom, s.cell, s.heat, s.age / SECONDS, 0], i * 8);
      });
      gl.bindBuffer(gl.ARRAY_BUFFER, barMesh.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, bars);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      G.use(strip, { uFrom: M.texture, uGrid: M.grid, uShow: show });
      gl.bindVertexArray(barMesh.array);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, past.length);
      gl.disable(gl.BLEND);
    };
    return M;
  };
})(window.Trix = window.Trix || {});
