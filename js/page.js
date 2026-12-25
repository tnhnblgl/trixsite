/* Everything on the page that is not the flight. */
(function (T) {
  'use strict';
  const $ = (s) => document.querySelector(s), all = (s) => [...document.querySelectorAll(s)];
  const root = document.documentElement;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  /* Where the newest clip is in img/clips.webp: left, top, width and height of it all. */
  T.SPOT = [48 / 1770, 114 / 1140, 690 / 1770, 432 / 1140];

  /* ------------------------------------------------------- the newest Trix */

  /* Asks GitHub, so that nothing on this page has to change when a new Trix comes out. It
     works without: then the button leads to the page of the release, and the size is rounded. */
  async function newest() {
    const kept = 'trix-newest';
    let r = null;
    try {
      const old = JSON.parse(sessionStorage.getItem(kept) || 'null');
      if (old && Date.now() - old.at < 6e5) r = old;
    } catch { /* no storage, no harm */ }
    if (!r) {
      const answer = await fetch('https://api.github.com/repos/tnhnblgl/trix/releases/latest', { headers: { accept: 'application/vnd.github+json' } });
      if (!answer.ok) return;
      const { tag_name: tag, assets } = await answer.json();
      // The other zip beside it is for the updater of Trix 1, not for people.
      const zip = assets.find((a) => /^Trix-.*-Windows\.zip$/i.test(a.name));
      if (!zip) return;
      r = { at: Date.now(), tag, url: zip.browser_download_url, size: zip.size };
      try { sessionStorage.setItem(kept, JSON.stringify(r)); } catch { /* see above */ }
    }
    if (!/^https:\/\/github\.com\/tnhnblgl\/trix\//.test(r.url)) return;
    all('[data-download]').forEach((a) => { a.href = r.url; });
    all('[data-version]').forEach((e) => { e.textContent = `Trix ${r.tag.replace(/^v/, '')}`; });
    all('[data-size]').forEach((e) => { e.textContent = (r.size / 1048576).toFixed(1); });   // as Windows counts
  }
  newest().catch(() => {});

  /* Nobody can use Trix on a phone, but the phone can tell the PC. */
  if (/Android|iPhone|iPad/i.test(navigator.userAgent) && navigator.share) {
    all('.get[data-download]').forEach((a) => {
      a.textContent = 'Send this to my PC';
      a.addEventListener('click', (e) => {
        e.preventDefault();
        navigator.share({ title: 'Trix', text: 'Clip it after it happens', url: 'https://trix.tnhnblgl.tr/' }).catch(() => {});
      });
    });
  }

  /* ------------------------------------------- words that come in slices */

  if (!calm.matches) {
    all('[data-cut]').forEach((h) => {
      const text = h.innerHTML;
      h.innerHTML = `<span>${text}</span>`;
      [[0, 66.6, '-.55em', 0], [33.4, 33.3, '.5em', 0.07], [66.7, -10, '-.35em', 0.14]].forEach(([l, r, off, late]) => {
        const i = document.createElement('i');
        i.setAttribute('aria-hidden', 'true');
        i.innerHTML = text;
        i.style.cssText = `--l:${l}%;--r:${r}%;--off:${off};--late:${late}s`;
        h.append(i);
      });
    });
  }
  const comes = new IntersectionObserver((list) => list.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.add('in');
    comes.unobserve(e.target);
    if (e.target.hasAttribute('data-cut') && !calm.matches) {
      setTimeout(() => { e.target.innerHTML = e.target.querySelector('span').innerHTML; }, 1700);
    }
  }), { threshold: 0.35 });
  all('[data-cut], .meter').forEach((e) => comes.observe(e));

  /* What scrolls under the line at the top fades out before it gets there. */
  const header = $('header'), under = new Set();
  const line = new IntersectionObserver((list) => {
    list.forEach((e) => (e.isIntersecting ? under.add(e.target) : under.delete(e.target)));
    header.classList.toggle('over', under.size > 0);
  }, { rootMargin: '0px 0px -92% 0px' });
  all('.story article, .window, .solid, .meters').forEach((e) => line.observe(e));

  /* The letters of the title, for the flight to shake them. The wave comes from the right. */
  const title = $('#title');
  title.setAttribute('aria-label', title.textContent.replace(/\s+/g, ' ').trim());
  all('#title span').forEach((line) => {
    line.setAttribute('aria-hidden', 'true');
    line.innerHTML = [...line.textContent].map((c) => (c === ' ' ? ' ' : `<b>${c}</b>`)).join('');
  });
  const wait = () => all('#title b').forEach((b) => b.style.setProperty('--wait', Math.round(260 - 340 * (b.offsetLeft + b.offsetWidth) / innerWidth + 120)));
  wait();
  addEventListener('resize', wait);

  /* --------------------------------------------- the other things, as a clip */

  const EACH = 5.2;
  const scenes = all('.scene'), track = $('#track');
  const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.6v14.8a1 1 0 0 0 1.5.9l12.2-7.4a1 1 0 0 0 0-1.8L8.500 3.700A1 1 0 0 0 7 4.600z"/></svg>';
  const PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5.500" y="4" width="4.500" height="16" rx="1.300"/><rect x="14" y="4" width="4.500" height="16" rx="1.300"/></svg>';
  track.innerHTML = `<button class="play" type="button"></button><div class="cuts" role="tablist" aria-label="What else Trix can do">${scenes.map((s, i) => `<button type="button" role="tab" id="tab-${i}" aria-controls="scene-${i}"><i></i><span>${s.dataset.name}</span></button>`).join('')}</div><p class="clock" aria-hidden="true"></p>`;
  const play = track.querySelector('.play'), tabs = [...track.querySelectorAll('[role=tab]')], clock = track.querySelector('.clock');
  scenes.forEach((s, i) => { s.setAttribute('role', 'tabpanel'); s.setAttribute('aria-labelledby', `tab-${i}`); });

  /* Its pictures come in three slices as well, and close. */
  scenes.forEach((s) => {
    const whole = s.querySelector('img'), f = document.createElement('div');
    f.className = 'sliced';
    whole.replaceWith(f);
    f.append(whole, ...[0, 1, 2].map(() => document.createElement('i')));
  });
  new IntersectionObserver((list, eye) => {
    if (!list.some((e) => e.isIntersecting)) return;
    eye.disconnect();
    scenes.forEach((s) => s.style.setProperty('--picture', `url("${s.querySelector('img').src}")`));
  }, { rootMargin: '1200px 0px' }).observe($('#reel'));
  let time = 0, playing = !calm.matches, now = -1, before = 0, run = 0, near = false;
  const reads = (s) => `0:${String(Math.floor(s)).padStart(2, '0')}`;
  function show() {
    const i = Math.min(Math.floor(time / EACH), scenes.length - 1);
    if (i !== now) {
      now = i;
      scenes.forEach((s, k) => s.classList.toggle('on', k === i));
      tabs.forEach((t, k) => { t.setAttribute('aria-selected', k === i); t.tabIndex = k === i ? 0 : -1; });
    }
    tabs.forEach((t, k) => t.style.setProperty('--done', Math.min(Math.max(time / EACH - k, 0), 1).toFixed(4)));
    clock.textContent = `${reads(time)} / ${reads(EACH * scenes.length)}`;
  }
  function button() {
    play.innerHTML = playing ? PAUSE : PLAY;
    play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  }
  function go(t) {
    run = 0;
    if (!playing || !near) return;
    time += Math.min((t - before) / 1000, 0.1);
    before = t;
    if (time >= EACH * scenes.length) time = 0;
    show();
    run = requestAnimationFrame(go);
  }
  const start = () => { if (!run && playing && near) { before = performance.now(); run = requestAnimationFrame(go); } };
  play.addEventListener('click', () => { playing = !playing; button(); start(); });
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => { time = i * EACH; show(); });
    t.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1, Home: -99, End: 99 }[e.key];
      if (!step) return;
      e.preventDefault();
      e.stopPropagation();
      playing = false;
      button();
      const to = Math.min(Math.max(i + step, 0), tabs.length - 1);
      time = to * EACH;
      show();
      tabs[to].focus();
    });
  });
  new IntersectionObserver(([e]) => { near = e.isIntersecting; start(); }, { threshold: 0.3 }).observe($('#reel'));
  button();
  show();

  /* ------------------------------------------------------------ the flight */

  function begin() {
    try { T.running = T.show(); } catch (e) { console.warn('Trix: no flight today.', e); T.running = null; }
    root.classList.toggle('still', !T.running);
  }
  if (calm.matches) {
    // Whoever asked their system for less motion decides for themselves.
    root.classList.add('still');
    const b = document.createElement('button');
    b.className = 'plain';
    b.type = 'button';
    b.textContent = 'Start the flight';
    b.addEventListener('click', () => { b.remove(); begin(); });
    $('.hero .do').append(b);
  } else begin();
})(window.Trix = window.Trix || {});
