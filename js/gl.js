/* A thin layer over WebGL2: programs, targets, one triangle that fills them. */
(function (T) {
  'use strict';

  const HEAD = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n';
  const FULL = HEAD + `
    out vec2 at;
    void main() {
      at = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
      gl_Position = vec4(at * 2. - 1., 1., 1.);
    }`;

  /* Null where the browser has no WebGL2, or cannot draw into float targets. */
  T.openGL = function (canvas) {
    const gl = canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'default',
    });
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) return null;
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    const programs = [];
    const nothing = gl.createVertexArray();

    function shader(type, source) {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      return s;
    }

    /* Compiles in the background. Nothing is asked about it before ready() says yes. */
    function program(vertex, fragment) {
      const id = gl.createProgram();
      const v = shader(gl.VERTEX_SHADER, vertex ? HEAD + vertex : FULL);
      const f = shader(gl.FRAGMENT_SHADER, HEAD + fragment);
      gl.attachShader(id, v);
      gl.attachShader(id, f);
      gl.linkProgram(id);
      const p = { id, v, f, uniforms: null };
      programs.push(p);
      return p;
    }

    function finish(p) {
      if (!gl.getProgramParameter(p.id, gl.LINK_STATUS)) {
        throw new Error([gl.getProgramInfoLog(p.id), gl.getShaderInfoLog(p.v), gl.getShaderInfoLog(p.f)].join('\n'));
      }
      p.uniforms = {};
      let unit = 0;
      for (let i = 0; i < gl.getProgramParameter(p.id, gl.ACTIVE_UNIFORMS); i++) {
        const { name, type } = gl.getActiveUniform(p.id, i);
        const at = gl.getUniformLocation(p.id, name);
        const u = { at, type, unit: type === gl.SAMPLER_2D ? unit++ : -1 };
        p.uniforms[name.replace('[0]', '')] = u;
      }
    }

    function ready() {
      if (parallel && !programs.every((p) => gl.getProgramParameter(p.id, parallel.COMPLETION_STATUS_KHR))) return false;
      programs.filter((p) => !p.uniforms).forEach(finish);
      return true;
    }

    function use(p, values) {
      gl.useProgram(p.id);
      for (const name in values) {
        const u = p.uniforms[name];
        if (!u) continue;
        const v = values[name];
        switch (u.type) {
          case gl.SAMPLER_2D:
            gl.activeTexture(gl.TEXTURE0 + u.unit);
            gl.bindTexture(gl.TEXTURE_2D, v);
            gl.uniform1i(u.at, u.unit);
            break;
          case gl.FLOAT: v.length === undefined ? gl.uniform1f(u.at, v) : gl.uniform1fv(u.at, v); break;
          case gl.FLOAT_VEC2: gl.uniform2fv(u.at, v); break;
          case gl.FLOAT_VEC3: gl.uniform3fv(u.at, v); break;
          case gl.FLOAT_VEC4: gl.uniform4fv(u.at, v); break;
          case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.at, false, v); break;
          case gl.INT: gl.uniform1i(u.at, v); break;
        }
      }
    }

    function texture(width, height, format, filter) {
      const id = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, id);
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return id;
    }

    /* Something to draw into: a texture, or with samples a picture with soft edges and depth. */
    function target(width, height, format, samples) {
      const t = { width, height, frame: gl.createFramebuffer(), texture: null, buffers: [] };
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.frame);
      if (samples === undefined) {
        t.texture = texture(width, height, format, gl.LINEAR);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.texture, 0);
      } else {
        for (const [what, kind] of [[gl.COLOR_ATTACHMENT0, format], [gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24]]) {
          const b = gl.createRenderbuffer();
          gl.bindRenderbuffer(gl.RENDERBUFFER, b);
          gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, kind, width, height);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, what, gl.RENDERBUFFER, b);
          t.buffers.push(b);
        }
      }
      return t;
    }

    function free(t) {
      if (!t) return;
      gl.deleteFramebuffer(t.frame);
      if (t.texture) gl.deleteTexture(t.texture);
      t.buffers.forEach((b) => gl.deleteRenderbuffer(b));
    }

    function into(t) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.frame : null);
      gl.viewport(0, 0, t ? t.width : canvas.width, t ? t.height : canvas.height);
    }

    function fill(p, values) {
      use(p, values);
      gl.bindVertexArray(nothing);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    /* Draws copies of a shape that the vertex shader makes up from its numbers alone. */
    function copies(p, values, mode, count, many) {
      use(p, values);
      gl.bindVertexArray(nothing);
      gl.drawArraysInstanced(mode, 0, count, many);
    }

    /* A buffer with interleaved floats, for attributes 0, 1, … of these sizes. */
    function mesh(data, sizes, usage) {
      const array = gl.createVertexArray();
      const buffer = gl.createBuffer();
      gl.bindVertexArray(array);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, usage || gl.STATIC_DRAW);
      const stride = sizes.reduce((a, b) => a + b);
      sizes.reduce((from, size, i) => {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride * 4, from * 4);
        return from + size;
      }, 0);
      gl.bindVertexArray(null);
      return { array, buffer, count: data.length / stride };
    }

    const most = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.R11F_G11F_B10F, gl.SAMPLES);
    return {
      gl, canvas, program, ready, use, texture, target, free, into, fill, copies, mesh,
      samples: Math.min(4, most.length ? most[0] : 0),
    };
  };
})(window.Trix = window.Trix || {});
