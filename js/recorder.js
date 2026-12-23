/* What Trix does, done by a web page: every frame goes through the video encoder,
   the last 15 seconds wait in memory, and only the key turns them into a file.
   Nothing ever leaves the browser. */
(function (T) {
  'use strict';

  const SECONDS = 15;
  const RATE = 60;
  const KEY_EVERY = 0.5;          // a clip can only begin at a whole picture
  const BITS = 8e6;               // as in Trix

  T.Recorder = function () {
    const r = { on: false, failed: typeof VideoEncoder === 'undefined', hardware: false, width: 0, height: 0 };
    let encoder = null, packets = [], about = null, wanted = '';
    let next = 0, lastKey = -1e9, bytes = 0;
    let clock = 0, before = 0;      // time as the clip has it: without the moments nobody saw

    /* The longer side is 1280 at most, and both are even. */
    function size(width, height) {
      const k = Math.min(1, 1280 / Math.max(width, height));
      return [width, height].map((v) => Math.max(2 * Math.round(v * k / 2), 2));
    }

    async function choose(width, height) {
      for (const hardwareAcceleration of ['prefer-hardware', 'no-preference']) {
        for (const codec of ['avc1.64002a', 'avc1.4d002a', 'avc1.42002a']) {
          const config = {
            codec, width, height, bitrate: BITS, framerate: RATE, hardwareAcceleration,
            bitrateMode: 'variable', latencyMode: 'realtime', avc: { format: 'avc' },
          };
          try {
            if ((await VideoEncoder.isConfigSupported(config)).supported) return config;
          } catch { /* asks for something this browser does not know */ }
        }
      }
      return null;
    }

    /* Makes room: what is older than 15 seconds goes, one group of pictures at a time. */
    function forget() {
      const now = packets[packets.length - 1].at;
      for (;;) {
        const second = packets.findIndex((p, i) => i > 0 && p.key);
        if (second < 0 || now - packets[second].at < SECONDS * 1e6) return;
        packets.splice(0, second).forEach((p) => { bytes -= p.data.length; });
      }
    }

    async function start(width, height) {
      wanted = `${width}x${height}`;
      const mine = wanted;
      const [w, h] = size(width, height);
      const config = await choose(w, h);
      if (mine !== wanted) return;
      if (!config) { r.failed = true; return; }
      if (encoder && encoder.state !== 'closed') encoder.close();
      packets = [];
      bytes = 0;
      lastKey = -1e9;
      const e = new VideoEncoder({
        output(chunk, meta) {
          if (e !== encoder) return;
          if (meta && meta.decoderConfig) about = meta.decoderConfig;
          const data = new Uint8Array(chunk.byteLength);
          chunk.copyTo(data);
          packets.push({ data, at: chunk.timestamp, key: chunk.type === 'key' });
          bytes += data.length;
          forget();
        },
        error() { if (e === encoder) { r.on = false; r.failed = true; } },
      });
      e.configure(config);
      encoder = e;
      Object.assign(r, { on: true, width: w, height: h, hardware: config.hardwareAcceleration === 'prefer-hardware' });
    }

    /* Takes the picture that has just been drawn, sixty times a second at most. */
    r.frame = (canvas, when) => {
      if (r.failed) return;
      clock += Math.min(Math.max(when - before, 0), 100);
      before = when;
      const now = clock;
      if (wanted !== `${canvas.width}x${canvas.height}`) { start(canvas.width, canvas.height); return; }
      if (!r.on || encoder.state !== 'configured' || encoder.encodeQueueSize > 3) return;
      if (now < next - 2) return;
      next = Math.max(next + 1000 / RATE, now - 1000 / RATE);
      const frame = new VideoFrame(canvas, { timestamp: Math.round(now * 1000), alpha: 'discard' });
      const keyFrame = now - lastKey >= KEY_EVERY * 1000;
      if (keyFrame) lastKey = now;
      encoder.encode(frame, { keyFrame });
      frame.close();
    };

    r.seconds = () => (packets.length > 1 ? (packets[packets.length - 1].at - packets[0].at) / 1e6 : 0);
    r.bytes = () => bytes;

    /* The key was pressed: what is in memory, as a file. */
    r.clip = async () => {
      if (!r.on || packets.length < 2) return null;
      const width = r.width, height = r.height;
      await encoder.flush();
      const taken = packets.slice();
      const seconds = (taken[taken.length - 1].at - taken[0].at) / 1e6;
      return { blob: T.mp4(taken, about, width, height), seconds, frames: taken.length, width, height, hardware: r.hardware };
    };

    r.stop = () => {
      wanted = '';
      r.on = false;
      if (encoder && encoder.state !== 'closed') encoder.close();
      encoder = null;
      packets = [];
      bytes = 0;
    };
    return r;
  };

  /* ------------------------------------------------------------ the file */

  const SCALE = 90000;
  const text = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
  const u32 = (...v) => { const b = new DataView(new ArrayBuffer(v.length * 4)); v.forEach((n, i) => b.setUint32(i * 4, n)); return new Uint8Array(b.buffer); };
  const u16 = (...v) => { const b = new DataView(new ArrayBuffer(v.length * 2)); v.forEach((n, i) => b.setUint16(i * 2, n)); return new Uint8Array(b.buffer); };
  const zeros = (n) => new Uint8Array(n);
  function box(kind, ...parts) {
    const length = parts.reduce((n, p) => n + p.length, 8);
    const out = new Uint8Array(length);
    out.set(u32(length));
    out.set(text(kind), 4);
    parts.reduce((at, p) => { out.set(p, at); return at + p.length; }, 8);
    return out;
  }
  const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);

  function colour(space) {
    const of = (table, name) => table[name] || 2;
    const s = space || {};
    return box('colr', text('nclx'),
      u16(of({ bt709: 1, bt470bg: 5, smpte170m: 6 }, s.primaries), of({ bt709: 1, smpte170m: 6, 'iec61966-2-1': 13 }, s.transfer), of({ bt709: 1, bt470bg: 5, smpte170m: 6 }, s.matrix)),
      Uint8Array.of(s.fullRange ? 128 : 0));
  }

  /* An MP4 with one H.264 track, its index in front so that it plays at once. */
  T.mp4 = function (packets, about, width, height) {
    const first = packets[0].at;
    const at = packets.map((p) => Math.round((p.at - first) * SCALE / 1e6));
    const lasts = at.map((t, i) => (i + 1 < at.length ? Math.max(at[i + 1] - t, 1) : Math.round(SCALE / 60)));
    const whole = lasts.reduce((a, b) => a + b, 0);
    const runs = [];
    for (const n of lasts) {
      if (runs.length && runs[runs.length - 1] === n) runs[runs.length - 2]++;
      else runs.push(1, n);
    }
    const keys = packets.flatMap((p, i) => (p.key ? [i + 1] : []));
    const config = new Uint8Array(about.description.slice ? about.description.slice(0) : about.description);
    const sample = box('avc1', zeros(6), u16(1), zeros(16), u16(width, height), u32(0x480000, 0x480000, 0), u16(1), zeros(32), u16(24, 0xffff),
      box('avcC', config), colour(about.colorSpace));
    const moov = (offset) => box('moov',
      box('mvhd', u32(0, 0, 0, SCALE, whole, 0x10000), u16(0x100), zeros(10), MATRIX, zeros(24), u32(2)),
      box('trak',
        box('tkhd', u32(3, 0, 0, 1, 0, whole), zeros(8), u16(0, 0, 0, 0), MATRIX, u32(width * 65536, height * 65536)),
        box('mdia',
          box('mdhd', u32(0, 0, 0, SCALE, whole), u16(0x55c4, 0)),
          box('hdlr', u32(0, 0), text('vide'), zeros(12), text('Trix\0')),
          box('minf',
            box('vmhd', u32(1), zeros(8)),
            box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))),
            box('stbl',
              box('stsd', u32(0, 1), sample),
              box('stts', u32(0, runs.length / 2, ...runs)),
              box('stss', u32(0, keys.length, ...keys)),
              box('stsc', u32(0, 1, 1, packets.length, 1)),
              box('stsz', u32(0, 0, packets.length, ...packets.map((p) => p.data.length))),
              box('stco', u32(0, 1, offset)))))));
    const kind = box('ftyp', text('isom'), u32(512), text('isomiso2avc1mp41'));
    const head = moov(kind.length + moov(0).length + 8);
    const body = packets.reduce((n, p) => n + p.data.length, 8);
    return new Blob([kind, head, u32(body), text('mdat'), ...packets.map((p) => p.data)], { type: 'video/mp4' });
  };
})(window.Trix = window.Trix || {});
