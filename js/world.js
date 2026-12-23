/* Draws one moment of the flight. Everything in it is made of slices: the land is
   cut every four metres, and the sign on the horizon is the logo. */
(function (T) {
  'use strict';

  const GAP = 4;
  const NEAR = 0.3, FAR = 900;

  const VIEW = `
    uniform vec3 uEye;
    uniform mat3 uAxes;       // right, up, forward
    uniform vec4 uLens;       // focal length both ways, and where the road ends
    vec4 project(vec3 v) {
      return vec4(v.x * uLens.x + v.z * uLens.z, v.y * uLens.y + v.z * uLens.w,
        v.z * ${((FAR + NEAR) / (FAR - NEAR)).toFixed(6)} - ${((2 * FAR * NEAR) / (FAR - NEAR)).toFixed(6)}, v.z);
    }
    vec4 see(vec3 p) { return project((p - uEye) * uAxes); }`;

  const AIR = `
    uniform vec3 uSign;       // the way to the sign on the horizon
    uniform vec4 uBlast;      // the way to the last crater, and how bright it is
    vec3 air(vec3 d) {
      float up = max(d.y, 0.), near = max(dot(d, uSign), 0.);
      vec3 c = mix(vec3(.0085, .030, .118), vec3(.0009, .0017, .0055), 1. - exp(-up * 6.5));
      c += vec3(.006, .085, .40) * pow(near, 22.) * exp(-up * 2.2);
      c += vec3(.02, .36, .62) * pow(near, 210.);
      return c + vec3(1., .30, .055) * uBlast.w * pow(max(dot(d, uBlast.xyz), 0.), 26.);
    }`;

  T.World = function (G) {
    const { gl } = G;

    const noise = G.texture(T.land.SIDE, T.land.SIDE, gl.R32F, gl.NEAREST);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, T.land.SIDE, T.land.SIDE, gl.RED, gl.FLOAT, T.land.lattice);

    /* ------------------------------------------------------------ the slices */

    const slices = G.program(`
      ${VIEW} ${T.land.GLSL}
      uniform float uFirst, uCols, uTall, uSide;
      uniform vec2 uAim, uRoof;
      uniform vec4 uHit[4];           // x, z, age, power
      out float vTop;
      out vec3 vAt;
      out vec4 vLit;                  // the wave, the embers, how much of the face shows, the way across
      flat out float vKey;

      float roof(vec2 p) {
        float inside = smoothstep(uRoof.x, uRoof.x + 60., p.y) * (1. - smoothstep(uRoof.y - 26., uRoof.y, p.y));
        float q = (p.x - centre(p.y)) / 25.;
        return 21. + 3.5 * noise(p * .09 + 77.) - 17. * q * q + (1. - inside) * 190.;
      }
      float shape(vec2 p) {
        if (uSide > 0.) return roof(p);
        float h = height(p);
        float inside = smoothstep(uRoof.x, uRoof.x + 60., p.y) * (1. - smoothstep(uRoof.y - 40., uRoof.y + 20., p.y));
        return h + inside * 26. * smoothstep(17., 40., abs(p.x - centre(p.y)));
      }
      void main() {
        float n = uFirst + float(gl_InstanceID), z = n * ${GAP}.;
        float far = z - uEye.z, half_ = far * uAim.y + 26.;
        float grid = exp2(ceil(log2(2. * half_ / (uCols - 1.))));
        float x = (floor((uEye.x + far * uAim.x) / grid) + float(gl_VertexID >> 1) - floor(uCols * .5)) * grid;
        vec2 p = vec2(x, z);
        float h = shape(p), before = shape(p - vec2(0., ${GAP}.));

        float wave = 0., ember = 0.;
        for (int i = 0; i < 4; i++) {
          vec4 hit = uHit[i];
          if (hit.w <= 0.) continue;
          float r = distance(p, hit.xy), front = 74. * hit.z * (1. - .07 * hit.z);
          float w = exp(-pow((r - front) / (4.5 + hit.z * 4.), 2.)) * exp(-hit.z * .85) * hit.w;
          wave += w;
          ember += exp(-r * r / 420.) * exp(-hit.z * .5) * hit.w;
          if (uSide < 0.) h += w * 8. - 8. * exp(-r * r / 90.) * smoothstep(0., .1, hit.z) * hit.w;
        }

        // How many pixels of this slice look out from behind the one in front of it.
        float seen = ((h - uEye.y) / far - (before - uEye.y) / max(far - ${GAP}., 1.)) * uLens.y * uTall * -uSide;
        float y = (gl_VertexID & 1) == 1 ? h : (uSide > 0. ? 260. : -70.);
        vTop = abs(y - h);
        vAt = vec3(x, y, z);
        vLit = vec4(wave, ember, seen, abs(x - centre(z)));
        vKey = mod(n, 12.) < .5 ? 1. : 0.;
        gl_Position = far < 1.2 ? vec4(0., 0., 2., 1.) : see(vAt);
      }`, `
      ${AIR}
      uniform vec3 uEye, uShip;
      uniform float uTime, uLine, uSide;
      in float vTop;
      in vec3 vAt;
      in vec4 vLit;
      flat in float vKey;
      out vec4 colour;
      void main() {
        vec3 to = vAt - uEye;
        float far = length(to);
        vec3 d = to / far;
        float edge = vTop / max(length(vec2(dFdx(vTop), dFdy(vTop))), 1e-6);

        // Blue at the bottom of the canyon, cyan where the light of the sign reaches.
        float high = smoothstep(-2., 46., vAt.y);
        vec3 ink = mix(vec3(.010, .125, .95), vec3(.012, .66, 1.05), high * .85 + .15 * sin(vAt.x * .021 + vAt.z * .013));
        float run = pow(.5 + .5 * sin(vAt.x * .055 * (vLit.w > 0. ? 1. : -1.) - uTime * 2.6 + vAt.z * .37), 14.);
        float power = .62 + vKey * 1.5 + run * 1.5;

        // What the falling things did to it.
        float wave = min(vLit.x, 1.6), ember = min(vLit.y, 1.4);
        vec3 hot = mix(vec3(1., .20, .03), vec3(1., .62, .26), clamp(wave * .8, 0., 1.));
        ink = mix(ink * power, hot * (1.2 + 7. * wave + 1.6 * ember), clamp(wave * 1.5 + ember * .85, 0., 1.));

        // The light of the ship on the ground below it.
        vec3 s = vAt - uShip;
        ink += vec3(.02, .75, 1.) * exp(-dot(s, s) / 46.) * 2.2;

        float thin = smoothstep(.4, 3.2, vLit.z);
        float line = (1. - smoothstep(uLine, uLine + 1.2, edge)) * thin;
        vec3 body = ink / (1. + .42 * max(ink.r, max(ink.g, ink.b)));
        float glow = exp(-vTop * 1.05) * .17 * mix(.55, 1., thin) + exp(-vTop * .24) * .020;
        vec3 face = vec3(.0008, .0019, .0064) + vec3(1., .24, .045) * ember * exp(-vTop * .12) * .075;
        vec3 c = face + ink * line * 1.4 + body * glow;

        vec3 flat_ = normalize(vec3(d.x, max(d.y, .0), d.z));
        float haze = 1. - exp(-pow(far / 215., 1.7));
        c = mix(c, air(flat_), clamp(haze, 0., 1.));
        colour = vec4(c, 1.);
      }`);

    /* --------------------------------------------------- the sky and the sign */

    const sky = G.program(null, `
      ${AIR}
      uniform mat3 uAxes;
      uniform vec4 uLens;
      uniform float uTime, uHide;
      in vec2 at;
      out vec4 colour;
      float dice(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
      void main() {
        vec2 v = (at * 2. - 1. - uLens.zw) / uLens.xy;
        vec3 d = normalize(uAxes * vec3(v, 1.));
        vec3 c = air(d);
        if (d.y > .02) {
          vec2 g = d.xz / (d.y + .35) * 58.;
          vec2 cell = floor(g);
          float lot = dice(cell);
          if (lot > .955) {
            vec2 m = fract(g) - .5 - .3 * (vec2(dice(cell + 7.), dice(cell + 3.)) - .5);
            float s = exp(-dot(m, m) * 160.) * (lot - .955) * 22.;
            c += vec3(.55, .78, 1.) * s * (.7 + .3 * sin(uTime * 2. + lot * 900.)) * smoothstep(.03, .3, d.y);
          }
        }
        colour = vec4(c * uHide, 1.);
      }`);

    /* The logo, far away: along, up, edge (0 in the middle, 1 on the outline), slice. */
    const sign = [];
    T.logo.forEach((points, slice) => {
      const mx = points.reduce((a, p) => a + p[0], 0) / points.length;
      points.forEach((p, i) => {
        const n = points[(i + 1) % points.length];
        sign.push(p[0], -p[1], 1, slice, n[0], -n[1], 1, slice, mx, 0, 0, slice);
      });
    });
    const signMesh = G.mesh(new Float32Array(sign), [4]);
    const signs = G.program(`
      ${VIEW}
      layout(location = 0) in vec4 a;
      uniform vec4 uPlace;            // the way to it, sideways and up; its size; how far its slices are apart
      out vec3 v;
      flat out int slice;
      void main() {
        vec2 p = a.xy * uPlace.z + uPlace.xy;
        slice = int(a.w);
        p.x += (a.w - 1.) * uPlace.w;
        v = vec3(a.xy, a.z);
        vec4 q = project(vec3(p, 1.) * uAxes);
        gl_Position = vec4(q.xy, q.w * .99999, q.w);
      }`, `
      uniform vec3 uTint[3];
      uniform float uTime, uHide;
      in vec3 v;
      flat in int slice;
      out vec4 colour;
      void main() {
        float rim = pow(v.z, 7.), beam = .72 + .28 * sin(v.y * 34. + uTime * 1.4 + float(slice) * 2.);
        vec3 tint = uTint[slice];
        vec3 c = tint * (.92 + .5 * beam * (1. - v.z)) + (tint + .16) * rim * .9;
        colour = vec4(c * uHide * (1.1 + .1 * sin(uTime * .9 + float(slice))), 1.);
      }`);

    /* ------------------------------------------------------------- the ship */

    /* Wedges: an outline, and the same outline a little further in, above and below. */
    const hull = [];
    T.logo.forEach((points, slice) => {
      const n = points.length;
      const inner = points.map((p, i) => {
        const a = points[(i + n - 1) % n], b = points[(i + 1) % n];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return [p[0] - (b[1] - a[1]) / l * 0.066, p[1] + (b[0] - a[0]) / l * 0.066];
      });
      const mx = points.reduce((s, p) => s + p[0], 0) / n;
      const put = (p, y, edge) => hull.push(p[1] * 0.86, y, p[0], edge, slice);
      for (const up of [1, -1]) {
        const t = up > 0 ? 0.085 : -0.075, spine = up > 0 ? 0.15 : -0.12;
        points.forEach((p, i) => {
          const j = (i + 1) % n;
          put(p, 0, 1); put(points[j], 0, 1); put(inner[i], t, 0);
          put(inner[i], t, 0); put(points[j], 0, 1); put(inner[j], t, 0);
          put(inner[i], t, 0); put(inner[j], t, 0); put([mx, 0], spine, -1);
        });
      }
    });
    const hullMesh = G.mesh(new Float32Array(hull), [3, 2]);
    const ship = G.program(`
      ${VIEW}
      layout(location = 0) in vec3 a;
      layout(location = 1) in vec2 b;
      uniform vec3 uAt[3];
      uniform mat3 uTurn[3];
      uniform float uSize;
      out vec3 vAt, vIn;
      out float vEdge;
      flat out int slice;
      void main() {
        slice = int(b.y);
        vIn = a;
        vEdge = b.x;
        vAt = uAt[slice] + uTurn[slice] * a * uSize;
        gl_Position = see(vAt);
      }`, `
      ${AIR}
      uniform vec3 uEye, uTint[3];
      uniform float uTime, uDrive;
      in vec3 vAt, vIn;
      in float vEdge;
      flat in int slice;
      out vec4 colour;
      void main() {
        vec3 v = normalize(uEye - vAt), n = normalize(cross(dFdx(vAt), dFdy(vAt)));
        if (dot(n, v) < 0.) n = -n;
        float grazing = pow(1. - max(dot(n, v), 0.), 4.);
        vec3 r = reflect(-v, n);
        vec3 tint = uTint[slice];
        vec3 c = vec3(.0025, .0055, .016) + air(normalize(vec3(r.x, abs(r.y) * .6, r.z))) * (.55 + 1.6 * grazing);
        float px = fwidth(vEdge);
        float rim = smoothstep(1. - max(px * 2.2, .10), 1., vEdge);
        float fill = smoothstep(-1., .2, vEdge);
        c += tint * (.10 + .34 * fill * fill + (n.y > 0. ? .10 : 0.));
        c += (tint * 2.4 + .16) * rim;
        // Its back burns.
        c += (tint + vec3(.03, .30, .42)) * smoothstep(-.88, -1.03, vIn.z) * (1.5 + 5. * uDrive);
        colour = vec4(c, 1.);
      }`);

    /* The light it leaves behind: two ribbons, made anew for every picture. */
    const LONG = 40;
    const ribbon = new Float32Array(LONG * 2 * 2 * 5);
    const ribbonMesh = G.mesh(ribbon, [3, 2], gl.DYNAMIC_DRAW);
    const ribbons = G.program(`
      ${VIEW}
      layout(location = 0) in vec3 a;
      layout(location = 1) in vec2 b;
      out vec2 v;
      void main() { v = b; gl_Position = see(a); }`, `
      in vec2 v;
      out vec4 colour;
      void main() {
        float w = 1. - abs(v.y), fade = pow(1. - v.x, 1.8);
        vec3 c = mix(vec3(.004, .12, .95), vec3(.06, .85, 1.1), fade) * fade * (w * .5 + pow(w, 6.) * 2.2);
        colour = vec4(c, 1.);
      }`);

    /* ------------------------------------------------- things that fall */

    const glow = G.program(`
      ${VIEW}
      uniform vec3 uFrom, uTo;        // the end of the tail, and the head
      uniform vec2 uWide;
      out vec2 v;
      void main() {
        vec4 a = see(uFrom), b = see(uTo);
        vec2 way = normalize((b.xy / b.w - a.xy / a.w) * vec2(uLens.y / uLens.x, 1.) + 1e-5), side = vec2(-way.y, way.x);
        float e = float(gl_VertexID >> 1), s = float(gl_VertexID & 1) * 2. - 1.;
        vec4 p = mix(a, b, e);
        vec2 off = side * s * mix(uWide.x, uWide.y, e) + way * (e * 2. - 1.) * mix(0., uWide.y, e);
        v = vec2(s, e * 2. - 1.);
        gl_Position = p + vec4(off * vec2(uLens.x / uLens.y, 1.) * uLens.y, 0., 0.);
      }`, `
      uniform vec4 uHeat;
      in vec2 v;
      out vec4 colour;
      void main() {
        float along = v.y * .5 + .5, w = 1. - abs(v.x);
        float tail = pow(along, 3.) * pow(max(w, 0.), 2.5);
        vec2 h = vec2(v.x, (along - .93) * 9.);
        float head = exp(-dot(h, h) * 5.);
        colour = vec4(uHeat.rgb * (tail * 1.4 + head * 6.) * uHeat.a, 1.);
      }`);

    const sparks = G.program(`
      ${VIEW}
      uniform vec4 uFrom;             // where, and how long ago
      uniform float uPower, uSeed;
      out vec2 v;
      out float vHeat;
      float dice(float n) { return fract(sin(n * 127.1 + uSeed * 311.7) * 43758.5453); }
      vec3 where(vec3 s, float t) { return uFrom.xyz + s * (1. - exp(-t * .9)) / .9 - vec3(0., 15. * t * t, 0.); }
      void main() {
        float n = float(gl_InstanceID), t = uFrom.w;
        float a = dice(n) * 6.2832, lift = pow(dice(n + .31), .7), fast = mix(12., 78., pow(dice(n + .62), 2.2)) * uPower;
        vec3 speed = vec3(cos(a) * (1. - lift * .72), .28 + lift * 1.05, sin(a) * (1. - lift * .72)) * fast;
        float life = mix(.7, 2.7, dice(n + .93)), age = t / life;
        vHeat = max(1. - age, 0.);
        vec4 p = see(where(speed, t));
        vHeat *= smoothstep(3., 16., p.w);      // those that fly into the lens fade
        vec4 q = see(where(speed, max(t - .06, 0.)));
        vec2 way = p.xy / p.w - q.xy / q.w;
        way *= vec2(uLens.y / uLens.x, 1.);
        float l = max(length(way), .0001);
        way /= l;
        vec2 side = vec2(-way.y, way.x);
        vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2. - 1.;
        float size = mix(.03, .11, pow(dice(n + .17), 2.)) * uLens.y;
        vec2 off = side * c.x * size + way * c.y * (size + l * p.w * .62);
        v = c;
        gl_Position = age >= 1. || p.w < 1. ? vec4(0., 0., 2., 1.) : p + vec4(off * vec2(uLens.x / uLens.y, 1.), 0., 0.);
      }`, `
      in vec2 v;
      in float vHeat;
      out vec4 colour;
      void main() {
        float w = (1. - abs(v.x)) * (1. - v.y * v.y) * (.35 + .65 * smoothstep(-1., 1., v.y));
        vec3 c = mix(vec3(1., .12, .015), vec3(1., .66, .30), vHeat * vHeat);
        colour = vec4(c * w * w * vHeat * 13., 1.);
      }`);

    /* What hangs in the air. It stays where it is; the ship is what moves. */
    const dust = G.program(`
      ${VIEW}
      uniform float uFast;
      out vec2 v;
      out float vNear;
      float dice(float n) { return fract(sin(n * 91.7) * 43758.5453); }
      void main() {
        float n = float(gl_InstanceID);
        vec3 box = vec3(64., 30., 110.), p = vec3(dice(n), dice(n + .37), dice(n + .71)) * box;
        p = mod(p - uEye, box) + uEye - vec3(box.xy * .5, 0.) + vec3(0., 9., 0.);
        p.xy = mod(p.xy - uEye.xy + box.xy * .5, box.xy) + uEye.xy - box.xy * .5;
        vec4 a = see(p), b = see(p + vec3(0., 0., .5 + 2.2 * uFast));
        vec2 way = (b.xy / b.w - a.xy / a.w) * vec2(uLens.y / uLens.x, 1.);
        float l = max(length(way), 1e-5);
        way /= l;
        vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2. - 1.;
        float size = .022 * uLens.y;
        vec2 off = vec2(-way.y, way.x) * c.x * size + way * c.y * (size + l * a.w * .5);
        v = c;
        vNear = smoothstep(2., 12., a.w) * (1. - smoothstep(50., 105., a.w));
        gl_Position = a.w < 1.5 ? vec4(0., 0., 2., 1.) : a + vec4(off * vec2(uLens.x / uLens.y, 1.), 0., 0.);
      }`, `
      in vec2 v;
      in float vNear;
      out vec4 colour;
      void main() {
        float w = (1. - v.x * v.x) * (1. - v.y * v.y);
        colour = vec4(vec3(.10, .52, .95) * w * vNear * 1.1, 1.);
      }`);

    /* The first instant of an impact, and the light of the ship's drive. */
    const bursts = G.program(`
      ${VIEW}
      uniform vec4 uFrom;             // where, and how big
      out vec2 v;
      void main() {
        v = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2. - 1.;
        gl_Position = see(uFrom.xyz) + vec4(v * uFrom.w * uLens.xy, 0., 0.);
      }`, `
      uniform vec4 uHeat;
      in vec2 v;
      out vec4 colour;
      void main() {
        float r = dot(v, v);
        float c = exp(-r * 9.) * 1.6 + exp(-r * 60.) * 3.;
        colour = vec4(uHeat.rgb * uHeat.a * c * smoothstep(1., .4, r), 1.);
      }`);

    /* ------------------------------------------------------------- one picture */

    const W = {};

    const add = (on) => {
      if (on) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); }
      else { gl.disable(gl.BLEND); gl.depthMask(true); }
    };

    /* options: slices, columns, sparks, dust: how many of them. */
    W.draw = (stage, s, options = {}) => {
      const count = options.slices || 108;
      const cols = options.columns || 385;
      const axes = [...s.right, ...s.top, ...s.forward];
      const place = s.sign;
      const signWay = [place[0], place[1], 1];
      const l = Math.hypot(...signWay);
      const hit = s.hits[0];
      const blast = [0, 0, 1, 0];
      if (hit) {
        const v = [hit.x - s.eye[0], hit.y + 3 - s.eye[1], hit.z - s.eye[2]], far = Math.hypot(...v);
        blast.splice(0, 4, v[0] / far, v[1] / far, v[2] / far, Math.exp(-hit.age * 2.1) * hit.power * 1.5);
      }
      const hits = new Float32Array(16);
      s.hits.forEach((h, i) => hits.set([h.x, h.z, h.age, h.power], i * 4));
      const all = {
        uEye: s.eye, uAxes: axes, uLens: s.lens, uSign: signWay.map((v) => v / l), uBlast: blast, uTime: s.time,
        uTint: T.tints, uHide: 1 - (s.dark || 0),
      };

      stage.begin();

      if (s.ship) {
        G.use(ship, { ...all, uAt: s.ship.flatMap((p) => p.at), uTurn: s.ship.flatMap((p) => p.axes), uSize: s.size || 1.95, uDrive: s.drive });
        gl.bindVertexArray(hullMesh.array);
        gl.drawArrays(gl.TRIANGLES, 0, hullMesh.count);
      }

      // From the nearest to the farthest, so that little is painted over.
      const slope = s.forward[0] / s.forward[2];
      const reach = 1 / s.lens[0] * (1 + Math.abs(s.lens[2])) * 1.08 + Math.abs(slope) * 0.2;
      for (const side of s.eye[2] < s.roof[1] + 4 && s.eye[2] + count * GAP > s.roof[0] ? [-1, 1] : [-1]) {
        G.copies(slices, {
          ...all, uNoise: noise, uFirst: Math.ceil((s.eye[2] + 1.2) / GAP), uCols: cols, uTall: stage.height / 2, uSide: side,
          uAim: [slope - s.lens[2] / s.lens[0], reach], uRoof: s.roof, uHit: hits, uShip: s.ship ? s.ship[1].at : [0, -999, 0],
          uLine: Math.max(stage.height / 720, 0.7),
        }, gl.TRIANGLE_STRIP, cols * 2, side > 0 ? Math.min(count, 60) : count);
      }

      G.fill(sky, all);
      G.use(signs, { ...all, uPlace: place });
      gl.bindVertexArray(signMesh.array);
      gl.drawArrays(gl.TRIANGLES, 0, signMesh.count);
      add(true);
      G.copies(dust, { ...all, uFast: s.drive }, gl.TRIANGLE_STRIP, 4, options.dust || 150);

      if (s.ship) {
        let i = 0;
        for (const corner of [-1, 1]) {
          s.wake.forEach((p, k) => {
            for (const edge of [-1, 1]) {
              const across = corner * 1.62 + edge * 0.075;
              ribbon.set([p[0] + across * p[3], p[1] + across * p[4], p[2] - 1.7 - across * p[5], k / (LONG - 1), edge], i);
              i += 5;
            }
          });
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, ribbonMesh.buffer);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, ribbon);
        G.use(ribbons, all);
        gl.bindVertexArray(ribbonMesh.array);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, LONG * 2);
        gl.drawArrays(gl.TRIANGLE_STRIP, LONG * 2, LONG * 2);
        const back = s.ship[0], f = back.axes.slice(6);
        G.copies(bursts, { ...all, uFrom: [...back.at.map((v, k) => v - f[k] * 2.05), 1.7 + s.drive], uHeat: [0.02, 0.5, 0.95, 0.5 + s.drive * 0.8] }, gl.TRIANGLE_STRIP, 4, 1);
      }

      for (const fall of s.falls) {
        const e = fall.age, from = Math.max(e - 0.34, 0);
        const where = (k) => fall.at.map((v, i) => T.land.mix(fall.from[i], v, k * (0.55 + 0.45 * k)));
        G.copies(glow, { ...all, uFrom: where(from), uTo: where(e), uWide: [0.15, 1.5 * fall.power], uHeat: [1, 0.42, 0.13, 1.2 + 3 * e] }, gl.TRIANGLE_STRIP, 4, 1);
      }
      for (const h of s.hits) {
        if (h.age > 2.8) continue;
        const y = h.y + 1;
        G.copies(sparks, { ...all, uFrom: [h.x, y, h.z, h.age], uPower: h.power, uSeed: h.seed }, gl.TRIANGLE_STRIP, 4, options.sparks || 420);
        const b = Math.exp(-h.age * 5.5);
        if (b > 0.01) G.copies(bursts, { ...all, uFrom: [h.x, y + 1, h.z, 14 + h.age * 46], uHeat: [1, 0.47, 0.17, b * 2.6 * h.power] }, gl.TRIANGLE_STRIP, 4, 1);
      }
      add(false);
      stage.end({ light: 1.25 + s.glare * 2.4 + s.flash * 0.5, split: 0.004 + s.flash * 0.022, time: s.time });
    };

    return W;
  };
})(window.Trix = window.Trix || {});
