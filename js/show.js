/* What moves behind the page: the flight at the top, the last 15 seconds of it while
   you read how Trix works, and the flight again behind the two bars and at the end. It
   draws only while one of these can be seen, and only as finely as the graphics card
   can do with ease. */
(function (T) {
  'use strict';
  const { mix, smooth, centre } = T.land;
  const $ = (s) => document.querySelector(s);
  const root = document.documentElement;
  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);

  /* From the best picture to the cheapest one. */
  const LEVELS = [
    { area: 3.7e6, samples: 4, slices: 108, columns: 385, sparks: 420 },
    { area: 2.1e6, samples: 4, slices: 108, columns: 385, sparks: 420 },
    { area: 1.4e6, samples: 4, slices: 104, columns: 321, sparks: 360 },
    { area: 0.95e6, samples: 4, slices: 96, columns: 257, sparks: 300 },
    { area: 0.6e6, samples: 2, slices: 88, columns: 225, sparks: 220 },
    { area: 0.36e6, samples: 2, slices: 76, columns: 161, sparks: 140 },
  ];

  T.show = function () {
    const canvas = $('#show');
    const G = T.openGL(canvas);
    if (!G) return null;
    const { gl } = G;
    const lens = T.Lens(G), main = T.Stage(G, lens), little = T.Stage(G, lens);
    const world = T.World(G), memory = T.Memory(G), panes = T.Panes(G, memory);
    const flight = T.Flight(), recorder = T.Recorder();
    const hero = $('.hero'), story = $('.story'), end = $('.end'), figure = $('.window');
    const pin = $('.pin'), bars = $('.meters');
    const picture = figure.querySelector('img'), yours = $('#yours'), articles = [...document.querySelectorAll('.story article')];
    const page = yours.getContext('2d', { alpha: false });
    const spot = T.SPOT;                 // where the newest clip is in the picture of the window

    const weak = /Intel|Mali|Adreno|PowerVR|Apple GPU/i.test(name());
    let level = weak ? 3 : 2;
    let live = null, wide = true, aspect = 1.6, shift = [0, 0], at = {}, width = 1, height = 1;
    let handle = 0, last = 0, q = -1, cut = null, look = null, next = 4.1, called = -99;
    const seen = new Set();

    function name() {
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      return info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
    }

    /* ---------------------------------------------------------------- sizes */

    function measure() {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      aspect = width / height;
      wide = width > 860 && aspect > 1;
      shift = wide ? [0.25, 0.05] : [0, 0.4];
      const k = Math.min(devicePixelRatio || 1, 2, Math.sqrt((weak ? 2.4e6 : 3.7e6) / (width * height)));
      const w = 2 * Math.round(width * k / 2), h = 2 * Math.round(height * k / 2);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      memory.size(aspect, wide ? 36864 : 20000);
      panes.picture = aspect;
      const top = scrollY, box = (e) => e.getBoundingClientRect();
      at = { story: box(story).top + top, end: box(end).top + top, turn: story.offsetHeight / LONG };
      const f = { left: figure.offsetLeft, top: figure.offsetTop - figure.offsetHeight / 2, width: figure.offsetWidth, height: figure.offsetHeight };
      at.spot = { left: f.left + f.width * spot[0], top: f.top + f.height * spot[1], width: f.width * spot[2], height: f.height * spot[3] };
      Object.assign(yours.style, { left: `${spot[0] * 100}%`, top: `${spot[1] * 100}%`, width: `${spot[2] * 100}%`, height: `${spot[3] * 100}%` });
    }

    function fit(stage, area, samples) {
      const k = Math.min(1, Math.sqrt(area / (canvas.width * canvas.height)));
      stage.size(2 * Math.round(canvas.width * k / 2), 2 * Math.round(canvas.height * k / 2), Math.min(samples, G.samples));
    }

    /* ---------------------------------------------------- how much it costs */

    const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    let asked = null, costs = [], beats = [], ups = 0;
    function begin() {
      if (!timer || asked) return false;
      asked = gl.createQuery();
      gl.beginQuery(timer.TIME_ELAPSED_EXT, asked);
      return true;
    }
    function judge(beat) {
      if (asked && gl.getQueryParameter(asked, gl.QUERY_RESULT_AVAILABLE)) {
        if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) costs.push(gl.getQueryParameter(asked, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(asked);
        asked = null;
      }
      beats.push(beat);
      if (beats.length < 40) return;
      const middle = (list) => list.sort((a, b) => a - b)[list.length >> 1];
      const beat_ = middle(beats), cost = costs.length > 8 ? middle(costs) : null;
      beats = [];
      costs = [];
      if ((cost !== null && cost > 7.5) || beat_ > 23) level = Math.min(level + 1, LEVELS.length - 1);
      else if (cost !== null && level > 0 && ups < 5 && cost * LEVELS[level - 1].area / LEVELS[level].area < 5) { level--; ups++; }
    }

    /* ------------------------------------------------------- what is to see */

    /* How far the story is, in heights of the window: 0 where it takes the whole of it. */
    const LONG = 5.6;                    // and how long it is, as in style.css
    const story_ = () => (scrollY - at.story) / at.turn;
    /* Where the newest clip is on the screen: it goes when the story goes. */
    const spot_ = () => ({ ...at.spot, top: at.spot.top - Math.max(0, scrollY + height - at.story - at.turn * LONG) });

    function tick(now) {
      handle = requestAnimationFrame(tick);
      if (!G.ready()) { last = now; return; }
      const beat = now - last, real = clamp(beat / 1000, 0, 0.05);
      last = now;
      root.classList.add('live');
      canvas.classList.add('on');
      judge(beat);
      const measured = begin();
      if (cut) film(real);
      else if (scrollY + innerHeight > at.end + 2) arrive(real, now);
      else {
        const to = story_();
        q += (to - q) * (Math.abs(to - q) > 2 ? 1 : 1 - Math.exp(-real * 11));
        if (Math.abs(to - q) < 0.0005) q = to;
        q > COVERED ? pass(real) : q > -0.5 ? tell(real) : fly(real, now);
        hero.style.setProperty('--gone', smooth(-0.86, -0.56, q).toFixed(3));
      }
      if (measured) gl.endQuery(timer.TIME_ELAPSED_EXT);
    }

    function step(real) {
      const calm = scrollY + innerHeight > at.end ? 1 : 0;
      flight.calm += (calm - flight.calm) * (1 - Math.exp(-real * 1.6));
      flight.step(real);
      if (flight.time > next && !calm) {
        flight.surprise();
        next = flight.time + 9 + 4 * Math.sin(flight.time);
      }
    }

    function fly(real, now) {
      step(real);
      const l = LEVELS[level];
      fit(main, l.area, l.samples);
      main.keep = () => memory.keep(main, real, flight.energy, flight.heat);
      look = flight.look(aspect, shift);
      world.draw(main, look, l);
      G.into(null);
      main.show();
      recorder.frame(canvas, now);
      const show = smooth(-0.62, -0.9, q);
      if (show > 0) memory.strip(-1, 1, -1, 2 * clamp(66 / height, 0.06, 0.1), show);
    }

    /* The picture of now, for the pane in front. */
    function present(area, l) {
      fit(little, area, l.samples);
      little.keep = null;
      world.draw(little, look, l);
      copy(little);
    }
    function copy(stage) {
      if (!live || live.width !== stage.width || live.height !== stage.height) {
        G.free(live);
        live = G.target(stage.width, stage.height, gl.RGBA8);
      }
      G.into(live);
      stage.show();
    }

    const shapes = () => {
      const pane = wide ? aspect : 1.5;
      return wide ? {
        full: panes.shape(),
        loaf: panes.shape({ at: [0.36, 0, 1.0], turn: [0.68, -0.2, 0], half: 0.52, long: 5.4, wide: pane }),
        ring: panes.shape({ at: [0.38, -0.22, 1.55], turn: [-0.42, -0.5, -0.03], half: 0.34, long: 7.6, bend: 1, wide: pane }),
        row: panes.shape({ at: [0.22, -0.34, 0.5], turn: [1.12, -0.16, 0.06], half: 0.4, long: 10, wide: pane }),
      } : {
        full: panes.shape(),
        loaf: panes.shape({ at: [-0.06, 0.38, 0.9], turn: [0.62, -0.24, 0], half: 0.3, long: 4.4, wide: pane }),
        ring: panes.shape({ at: [-0.42, 0.3, 1.7], turn: [-0.42, -0.6, -0.03], half: 0.24, long: 5.4, bend: 1, wide: pane }),
        row: panes.shape({ at: [-0.12, 0.26, 0.5], turn: [1.05, -0.2, 0.06], half: 0.26, long: 7, wide: pane }),
      };
    };

    function tell(real) {
      step(real);
      const l = LEVELS[level], s = shapes();
      look = flight.look(aspect, shift);
      const near = q < -0.12;
      fit(little, near ? l.area : 0.5e6, l.samples);
      little.keep = () => memory.keep(little, real, flight.energy, flight.heat, !near);
      world.draw(little, look, l);
      copy(little);

      const home = panes.onto(spot_(), width, height);
      const legs = [
        [-0.5, 0.45, s.full, s.loaf, -0.4], [1.15, 1.85, s.loaf, s.ring, 0.5],
        [2.35, 2.95, s.ring, s.row, 0.6], [3.15, 3.75, s.row, home, 0.6],
      ];
      const leg = legs.filter((g) => q >= g[0]).pop() || legs[0];
      const k = clamp((q - leg[0]) / (leg[1] - leg[0]), 0, 1);
      const flat = smooth(3.55, 3.8, q);
      fit(main, l.area, l.samples);
      main.keep = null;
      panes.draw(main, {
        from: leg[2], to: leg[3], k, trail: leg[4], live: live.texture, aspect, time: flight.time,
        rim: smooth(-0.5, -0.1, q) * (1 - flat), glow: [wide ? 0.35 : 0, wide ? 0 : 0.35, smooth(-0.5, 0.2, q)],
      });
      G.into(null);
      main.show();
      words(flat);
    }

    /* After the story the page is solid, but for two bars, and there the flight goes on. */
    const COVERED = 5;
    function pass(real) {
      step(real);
      const l = LEVELS[level];
      fit(main, l.area, l.samples);
      main.keep = () => memory.keep(main, real, flight.energy, flight.heat);
      look = flight.look(aspect, shift);
      world.draw(main, look, l);
      G.into(null);
      main.show();
      words(1);
    }

    /* The texts beside it, and the window at the end. */
    const turns = [[0.1, 1.2], [1.4, 2.4], [2.55, 3.25], [3.6, 99]];
    function words(flat) {
      articles.forEach((a, i) => {
        const [from, to] = turns[i];
        const o = smooth(from - 0.18, from + 0.1, q) * (1 - smooth(to - 0.1, to + 0.12, q));
        a.style.opacity = o;
        a.style.visibility = o > 0.01 ? 'visible' : 'hidden';
        const y = (1 - smooth(from - 0.18, from + 0.16, q)) * 60 - smooth(to - 0.1, to + 0.16, q) * 60;
        a.style.transform = wide ? `translateY(calc(-50% + ${y.toFixed(1)}px))` : `translateY(${(y * 0.5).toFixed(1)}px)`;
      });
      const o = smooth(3.68, 3.95, q);
      figure.style.opacity = o;
      figure.style.visibility = o > 0 ? 'visible' : 'hidden';
      yours.style.opacity = flat > 0.98 ? 1 : 0;
      pin.style.backgroundColor = `rgba(5, 6, 10, ${smooth(COVERED - 0.5, COVERED - 0.05, q).toFixed(3)})`;
      if (o > 0 && q < COVERED + 1) mine();
    }

    /* Your own flight goes on where Trix shows the newest clip. */
    function mine() {
      const k = canvas.width / width, b = spot_();
      const w = Math.round(b.width * k), h = Math.round(b.height * k);
      if (yours.width !== w || yours.height !== h) { yours.width = w; yours.height = h; }
      if (q <= COVERED) return page.drawImage(canvas, b.left * k, b.top * k, b.width * k, b.height * k, 0, 0, w, h);
      const part = Math.min(canvas.width / w, canvas.height / h);
      page.drawImage(canvas, (canvas.width - w * part) / 2, (canvas.height - h * part) * (0.5 - panes.HIGHER), w * part, h * part, 0, 0, w, h);
    }

    function arrive(real, now) {
      step(real);
      q = 99;
      const l = LEVELS[level], e = clamp((scrollY + innerHeight - at.end) / innerHeight, 0, 1);
      fit(main, l.area, l.samples);
      main.keep = () => memory.keep(main, real, flight.energy, flight.heat);
      const s = flight.look(aspect, wide ? [0.36, 0.0] : [0, 0.42]);
      const k = smooth(0, 1, e);
      s.sign = wide ? [mix(0, 0.02, k), mix(0.155, 0.255, k), mix(0.142, 0.31, k), 0.012 + 0.012 * Math.sin(flight.time * 1.3)] : [s.sign[0], mix(0.155, 0.22, k), mix(0.142, 0.17, k), 0.006];
      world.draw(main, look = s, l);
      G.into(null);
      main.show(mix(0.25, 1, k));
      recorder.frame(canvas, now);       // the key works here as well
    }

    /* ------------------------------------------------------------- the key */

    const dialog = $('#clip'), video = $('#film'), key = $('#key'), word = $('#word');
    const notes = new Audio('sound/clip.wav');
    notes.volume = 0.55;
    let link = null;

    async function press() {
      if (cut || !look || !handle || (q > -0.5 && q < 99)) return;
      cut = { t: 0, clip: null, bare: false, ended: false };
      notes.currentTime = 0;
      notes.play().catch(() => {});
      key.classList.add('down');
      setTimeout(() => key.classList.remove('down'), 170);
      copy(main);
      root.classList.add('busy');
      video.style.setProperty('--aspect', aspect.toFixed(4));
      $('.card').style.setProperty('--aspect', aspect.toFixed(4));
      dialog.classList.remove('landed', 'bare');
      dialog.showModal();
      const mine_ = cut;
      let clip = null;
      try { clip = recorder.failed ? null : await recorder.clip(); } catch { /* the small pictures will do */ }
      if (cut !== mine_) return;
      cut.bare = $('#clip-save').hidden = $('#clip-how').hidden = !clip;
      dialog.classList.toggle('bare', !clip);
      if (clip) {
        if (link) URL.revokeObjectURL(link);
        link = URL.createObjectURL(clip.blob);
        video.src = link;
        const d = new Date(), two = (n) => String(n).padStart(2, '0');
        const long = Math.floor(clip.seconds);           // as the player counts
        $('#clip-save').href = link;
        $('#clip-save').download = `Trix ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}.mp4`;
        $('#clip-facts').textContent = `${clip.width} × ${clip.height} · ${Math.round((clip.frames - 1) / clip.seconds)} fps · 0:${two(long)} · ${(clip.blob.size / 1e6).toFixed(1)} MB`;
        $('#clip-who').textContent = !clip.hardware ? 'your browser' : wide ? 'your graphics card' : 'your device';
        $('#clip-long').textContent = long > 1 ? `${Math.min(long, 15)} seconds` : 'second';
      } else {
        $('#clip-facts').textContent = 'This browser cannot make videos, so these are small pictures. Trix makes real ones, of your games.';
      }
      cut.clip = clip;
    }

    /* Time stands still, the last 15 seconds come out of it and close into one clip. */
    function film(real) {
      cut.t += real;
      const t = cut.t, l = LEVELS[level], s = shapes();
      const home = panes.onto(video.getBoundingClientRect(), width, height);
      const out = { ...s.loaf, at: wide ? [-0.12, 0.02, 1.35] : [-0.06, 0.05, 1.1], turn: [s.loaf.turn[0] + 0.12 * t, s.loaf.turn[1], 0] };
      const closing = t > 1.25;
      fit(main, l.area, l.samples);
      main.keep = null;
      panes.draw(main, {
        from: closing ? out : s.full, to: closing ? home : out,
        k: closing ? clamp((t - 1.25) / 0.7, 0, 1) : clamp((t - 0.1) / 0.85, 0, 1), trail: closing ? 0.7 : -0.4,
        live: live.texture, front: cut.bare && t > 2.2 ? memory.play(t - 2.2) : -1,
        aspect, time: flight.time, rim: smooth(0.1, 0.4, t), lit: 0.35 * smooth(0.1, 0.5, t),
        glow: [0, 0, smooth(0.1, 0.8, t)],
      });
      G.into(null);
      main.show(1 + 1.6 * Math.exp(-t * 14));
      if (t > 1.98 && cut.clip && !cut.ended) {
        cut.ended = true;
        dialog.classList.add('landed');
        video.play().catch(() => {});
        setTimeout(() => { if (cut && cut.ended) sleep(); }, 450);
      } else if (t > 1.98) dialog.classList.add('landed');
    }

    function fly_on() {
      cut = null;
      video.pause();
      dialog.classList.remove('landed');
      root.classList.remove('busy');
      called = -99;
      next = flight.time + 5;
      wake();
    }
    dialog.addEventListener('close', fly_on);
    $('#clip-close').addEventListener('click', () => dialog.close());
    key.addEventListener('click', press);

    /* The word beside the key: what just happened can still be had. */
    let said = '';
    const say = (text, hot) => {
      if (said === text) return;
      said = text;
      word.innerHTML = text;
      key.classList.toggle('hot', hot);
    };
    flight.onHit = (fall, near) => {
      if (near < 0.35 || q > -0.5) return;
      $('#title').classList.remove('hit');
      void $('#title').offsetWidth;
      $('#title').classList.add('hit');
      setTimeout(() => { if (!cut) say('Did you see that?<br>You can still have it.', true); }, 700);
      clearTimeout(say.later);
      say.later = setTimeout(() => say('It is about to be gone.<br>One key keeps it.', true), 9000);
      say.gone = setTimeout(() => { if (flight.heat < 0.02) say('Gone. But the next one<br>is already on its way.', false); }, 15800);
    };

    /* ------------------------------------------------------------- steering */

    const steer = (e) => {
      const x = (e.clientX / width) * 2 - 1 - shift[0], y = (e.clientY / height) * 2 - 1 + shift[1];
      flight.pointer = [clamp(x * (wide ? 1.7 : 1.3), -1, 1), clamp(-(y - 0.25) * 1.5, -1, 1)];
      flight.idle = 0;
    };
    hero.addEventListener('pointermove', steer, { passive: true });
    hero.addEventListener('pointerdown', (e) => { steer(e); called = performance.now(); }, { passive: true });
    hero.addEventListener('click', (e) => {
      if (!look || cut || e.target.closest('a, button')) return;
      // Where on the ground that is when it lands, not where it is now.
      const v = [((e.clientX / width) * 2 - 1 - look.lens[2]) / look.lens[0], (1 - (e.clientY / height) * 2 - look.lens[3]) / look.lens[1]];
      const d = [0, 1, 2].map((i) => look.right[i] * v[0] + look.top[i] * v[1] + look.forward[i]);
      const far = d[1] < -0.02 ? clamp((2 - look.eye[1]) / d[1], 22, 170) : 170;
      const go = flight.speed * flight.FALL * 0.95;
      const z = look.eye[2] + d[2] * far + go;
      const x = look.eye[0] + d[0] * far + centre(z) - centre(z - go);
      flight.call(x, z);
      next = Math.max(next, flight.time + 9);
    });
    const held = new Set();
    addEventListener('keydown', (e) => {
      if (e.key === 'F10' && e.altKey) { e.preventDefault(); if (!e.repeat) press(); }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { held.add(e.key); turn(); }
    });
    addEventListener('keyup', (e) => { if (e.key === 'F10' || e.key === 'Alt') e.preventDefault(); held.delete(e.key); });
    function turn() {
      if (!held.size || !handle) return;
      flight.pointer = [held.has('ArrowLeft') ? -0.95 : 0.95, 0];
      flight.idle = 0;
      requestAnimationFrame(turn);
    }

    /* ------------------------------------------------------ on and off again */

    function wake() {
      if (handle || !seen.size || document.hidden || (cut && cut.ended)) return;
      last = performance.now();
      handle = requestAnimationFrame(tick);
    }
    function sleep() {
      cancelAnimationFrame(handle);
      handle = 0;
    }
    const eye = new IntersectionObserver((list) => {
      list.forEach((e) => (e.isIntersecting ? seen.add(e.target) : seen.delete(e.target)));
      seen.size ? wake() : sleep();
    });
    document.addEventListener('visibilitychange', () => (document.hidden ? sleep() : wake()));
    new ResizeObserver(() => { measure(); wake(); }).observe(document.body);
    addEventListener('resize', measure);
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      sleep();
      eye.disconnect();
      if (dialog.open) dialog.close();
      root.classList.remove('live');
      root.classList.add('still');
    });
    root.classList.add('live');
    measure();
    [hero, story, bars, end].forEach((s) => eye.observe(s));
    return { flight, recorder, press, state: () => ({ level, q, cut: !!cut, width: canvas.width, height: canvas.height, scene: [main.width, main.height] }) };
  };
})(window.Trix = window.Trix || {});
