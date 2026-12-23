/* What a picture goes through before anyone sees it: soft edges, the glow of what
   is bright, and the colours of film. */
(function (T) {
  'use strict';

  const FILM = `
    vec3 film(vec3 c) {
      float most = max(c.r, max(c.g, c.b));
      c = mix(c, vec3(most), smoothstep(1.3, 9., most) * .62);
      c = clamp(c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14), 0., 1.);
      return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
    }`;

  /* And back: the light a finished picture was made of. */
  T.UNFILM = `
    vec3 light(vec3 c) {
      c = min(mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c)), .985);
      vec3 b = .59 * c - .03, a = 2.43 * c - 2.51;
      return max((-b - sqrt(max(b * b - .56 * a * c, 0.))) / (2. * a), 0.);
    }`;

  /* The programs. One set is enough for every stage. */
  T.Lens = function (G) {
    const down = G.program(null, `
      uniform sampler2D uFrom;
      uniform vec2 uStep;
      in vec2 at;
      out vec4 colour;
      void main() {
        vec3 c = texture(uFrom, at).rgb * 4.;
        c += texture(uFrom, at + uStep).rgb + texture(uFrom, at - uStep).rgb;
        c += texture(uFrom, at + uStep * vec2(1., -1.)).rgb + texture(uFrom, at - uStep * vec2(1., -1.)).rgb;
        colour = vec4(min(c / 8., 40.), 1.);
      }`);
    const up = G.program(null, `
      uniform sampler2D uFrom;
      uniform vec2 uStep;
      uniform float uMuch;
      in vec2 at;
      out vec4 colour;
      void main() {
        vec3 c = texture(uFrom, at + vec2(uStep.x * 2., 0.)).rgb + texture(uFrom, at - vec2(uStep.x * 2., 0.)).rgb;
        c += texture(uFrom, at + vec2(0., uStep.y * 2.)).rgb + texture(uFrom, at - vec2(0., uStep.y * 2.)).rgb;
        c += 2. * (texture(uFrom, at + uStep).rgb + texture(uFrom, at - uStep).rgb);
        c += 2. * (texture(uFrom, at + uStep * vec2(1., -1.)).rgb + texture(uFrom, at - uStep * vec2(1., -1.)).rgb);
        colour = vec4(c / 12. * uMuch, 1.);
      }`);
    const streak = G.program(null, `
      uniform sampler2D uFrom;
      uniform float uStep, uCut;
      in vec2 at;
      out vec4 colour;
      void main() {
        vec3 c = vec3(0.);
        float all = 0.;
        for (int i = -4; i <= 4; i++) {
          float w = exp(-float(i * i) * .11);
          c += max(texture(uFrom, at + vec2(float(i) * uStep, 0.)).rgb - uCut, 0.) * w;
          all += w;
        }
        colour = vec4(c / all, 1.);
      }`);
    const finish = G.program(null, `
      uniform sampler2D uScene, uGlow, uStreak;
      uniform float uLight, uTime, uSplit, uDim, uVeil;
      in vec2 at;
      out vec4 colour;
      float dice(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
      ${FILM}
      void main() {
        vec2 m = at - .5;
        vec2 split = m * dot(m, m) * uSplit;
        vec3 c = vec3(texture(uScene, at - split).r, texture(uScene, at).g, texture(uScene, at + split).b);
        c = c * .93 + texture(uGlow, at).rgb * .115 + texture(uStreak, at).rgb * vec3(.32, .5, .72);
        c *= uLight * (1. - dot(m, m) * uVeil);
        c = film(c) * uDim;
        colour = vec4(c + (dice(gl_FragCoord.xy) + dice(gl_FragCoord.xy + 9.) - 1.) * .011, 1.);
      }`);

    /* The same for a small copy: the picture is there already, a little blurred. */
    const small = G.program(null, `
      uniform sampler2D uScene, uGlow;
      uniform float uLight;
      in vec2 at;
      out vec4 colour;
      ${FILM}
      void main() {
        vec2 m = at - .5;
        vec3 c = texture(uScene, at).rgb + texture(uGlow, at).rgb * .22;
        colour = vec4(film(c * uLight * (1. - dot(m, m) * .85)), 1.);
      }`);
    return { down, up, streak, finish, small };
  };

  T.Stage = function (G, lens) {
    const { gl } = G;
    let scene, plain, chain = [], wide = [], long = null, last = {};
    const S = { width: 0, height: 0, samples: 0, keep: null };

    S.size = (width, height, samples = G.samples) => {
      if (S.width === width && S.height === height && S.samples === samples) return;
      [scene, plain, ...chain, ...wide].forEach(G.free);
      Object.assign(S, { width, height, samples });
      scene = G.target(width, height, gl.R11F_G11F_B10F, samples);
      plain = G.target(width, height, gl.R11F_G11F_B10F);
      chain = [];
      for (let i = 1, w = width, h = height; i <= 6; i++) {
        w = Math.max(w >> 1, 2);
        h = Math.max(h >> 1, 2);
        chain.push(G.target(w, h, gl.R11F_G11F_B10F));
      }
      wide = [0, 1].map(() => G.target(chain[2].width, chain[2].height, gl.R11F_G11F_B10F));
    };

    S.begin = () => {
      G.into(scene);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.clear(gl.DEPTH_BUFFER_BIT);
    };

    /* light: how long the film was exposed. split: how far the colours fall apart. */
    S.end = ({ light, split, time, veil = 0.85 }) => {
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, scene.frame);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, plain.frame);
      gl.blitFramebuffer(0, 0, S.width, S.height, 0, 0, S.width, S.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);

      let from = plain;
      for (const t of chain) {
        G.into(t);
        G.fill(lens.down, { uFrom: from.texture, uStep: [1 / from.width, 1 / from.height] });
        from = t;
      }
      last = { uLight: light, uTime: (time * 60) % 61, uSplit: split, uVeil: veil };
      if (S.keep) S.keep();            // the small copies are still clean here

      long = chain[2];
      [1.5, 5, 13].forEach((step, i) => {
        const t = wide[i % 2];
        G.into(t);
        G.fill(lens.streak, { uFrom: long.texture, uStep: step / t.width, uCut: i ? 0 : 0.85 });
        long = t;
      });
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = chain.length - 1; i > 0; i--) {
        G.into(chain[i - 1]);
        G.fill(lens.up, { uFrom: chain[i].texture, uStep: [0.5 / chain[i].width, 0.5 / chain[i].height], uMuch: 0.9 });
      }
      gl.disable(gl.BLEND);
    };

    /* Fills whatever is being drawn into with the finished picture. */
    S.show = (dim = 1) => G.fill(lens.finish, { uScene: plain.texture, uGlow: chain[0].texture, uStreak: long.texture, uDim: dim, ...last });

    /* The same as a small copy, for S.keep. half: from the half size, not the quarter. */
    S.copy = (half) => G.fill(lens.small, { uScene: chain[half ? 0 : 1].texture, uGlow: chain[3].texture, uLight: last.uLight });
    return S;
  };
})(window.Trix = window.Trix || {});
