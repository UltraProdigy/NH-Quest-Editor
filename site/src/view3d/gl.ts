// The one hidden WebGL canvas every 3D view draws with; each view copies its picture out into the page's 2D canvas.

import { VERTEX_BYTES, type Chunk } from './geometry.ts';

const VS = `
attribute vec3 p; attribute vec2 uv; attribute vec4 c;
uniform mat4 m; varying vec2 vuv; varying vec4 vc;
void main() { vuv = uv; vc = c; gl_Position = m * vec4(p, 1.0); }`;
const FS = `
precision mediump float;
uniform sampler2D t; uniform float cut; varying vec2 vuv; varying vec4 vc;
void main() { vec4 o = texture2D(t, vuv) * vc; if (o.a <= cut) discard; gl_FragColor = o; }`;
const LINE_VS = `attribute vec3 p; uniform mat4 m; void main() { gl_Position = m * vec4(p, 1.0); }`;
const LINE_FS = `precision mediump float; uniform vec4 col; void main() { gl_FragColor = col; }`;

type Ctx = WebGLRenderingContext | WebGL2RenderingContext;

export interface GpuChunk { buf: WebGLBuffer; index: WebGLBuffer; count: number; chunk: Chunk }

/** A view's things on the GPU; null after the context is lost. */
export interface GpuScene { atlas: WebGLTexture; solid: GpuChunk[]; translucent: GpuChunk[]; lines: WebGLBuffer | null; lineCount: number; marks?: { buf: WebGLBuffer; count: number; col: readonly number[]; depth?: boolean }[] }

export class Gl {
  readonly gl: Ctx;
  lost = false;
  /** Counts restores: GPU things made under another one are gone. */
  generation = 0;
  private prog!: WebGLProgram;
  private line!: WebGLProgram;
  private loc!: { p: number; uv: number; c: number; m: WebGLUniformLocation; t: WebGLUniformLocation; cut: WebGLUniformLocation };
  private lineLoc!: { p: number; m: WebGLUniformLocation; col: WebGLUniformLocation };
  private onLost = new Set<() => void>();
  private onRestored = new Set<() => void>();
  readonly maxTexture: number;

  private constructor(readonly canvas: HTMLCanvasElement, gl: Ctx) {
    this.gl = gl;
    this.setUp();
    this.maxTexture = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number);
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
      for (const f of [...this.onLost]) f();
    });
    this.canvas.addEventListener('webglcontextrestored', () => this.restore());
  }

  private setUp() {
    const gl = this.gl;
    this.prog = program(gl, VS, FS);
    this.line = program(gl, LINE_VS, LINE_FS);
    const u = (p: WebGLProgram, n: string) => gl.getUniformLocation(p, n)!;
    this.loc = { p: gl.getAttribLocation(this.prog, 'p'), uv: gl.getAttribLocation(this.prog, 'uv'), c: gl.getAttribLocation(this.prog, 'c'),
      m: u(this.prog, 'm'), t: u(this.prog, 't'), cut: u(this.prog, 'cut') };
    this.lineLoc = { p: gl.getAttribLocation(this.line, 'p'), m: u(this.line, 'm'), col: u(this.line, 'col') };
  }

  private restore() {
    if (!this.lost || this.gl.isContextLost()) return;
    try {
      this.setUp();
    } catch (e) {
      console.warn('WebGL:', e);
      return;
    }
    this.lost = false;
    this.generation++;
    for (const f of [...this.onRestored]) f();
  }

  private static made: Gl | null | undefined;

  /** The shared context; null when the browser has no WebGL or it was lost. */
  static get(): Gl | null {
    if (Gl.made === undefined) {
      Gl.made = null;
      try {
        const c = document.createElement('canvas');
        const opts: WebGLContextAttributes = { antialias: true, alpha: true, premultipliedAlpha: true, depth: true, preserveDrawingBuffer: false };
        const gl = (c.getContext('webgl2', opts) ?? c.getContext('webgl', opts)) as Ctx | null;
        if (gl) Gl.made = new Gl(c, gl);
      } catch (e) {
        console.warn('WebGL:', e);
      }
    }
    // A restore whose event was missed.
    if (Gl.made?.lost) Gl.made.restore();
    return Gl.made && !Gl.made.lost ? Gl.made : null;
  }

  /** The shared context while it is lost, to wait for its return. */
  static lostOne(): Gl | null {
    return Gl.made?.lost ? Gl.made : null;
  }

  whenLost(f: () => void) {
    this.onLost.add(f);
    return () => this.onLost.delete(f);
  }

  /** Calls f each time the context comes back, with everything made before gone. */
  whenRestored(f: () => void) {
    this.onRestored.add(f);
    return () => this.onRestored.delete(f);
  }

  texture(source: TexImageSource): WebGLTexture {
    const gl = this.gl, t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  /** Replaces part of a texture (an animated sprite's frame). */
  patch(t: WebGLTexture, x: number, y: number, data: ImageData) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, data);
  }

  chunk(c: Chunk): GpuChunk {
    const gl = this.gl;
    const buf = gl.createBuffer()!, index = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, c.verts, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, c.index, gl.DYNAMIC_DRAW);
    return { buf, index, count: c.quads * 6, chunk: c };
  }

  /** Uploads a chunk's index again (after sorting). */
  reindex(g: GpuChunk) {
    const gl = this.gl;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.index);
    gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, g.chunk.index);
  }

  lines(points: Float32Array): WebGLBuffer {
    const gl = this.gl, b = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
    return b;
  }

  free(s: GpuScene | null, keepAtlas = false) {
    if (!s || this.lost) return;
    const gl = this.gl;
    for (const c of [...s.solid, ...s.translucent]) {
      gl.deleteBuffer(c.buf);
      gl.deleteBuffer(c.index);
    }
    if (s.lines) gl.deleteBuffer(s.lines);
    for (const k of s.marks ?? []) gl.deleteBuffer(k.buf);
    if (!keepAtlas) gl.deleteTexture(s.atlas);
  }

  /** Draws a scene into the bottom-left w x h of the canvas: cutout quads, then translucent ones (already sorted), then lines. */
  draw(s: GpuScene, m: Float32Array, w: number, h: number) {
    const gl = this.gl, c = this.canvas;
    if (c.width < w || c.height < h) {
      c.width = Math.max(c.width, w);
      c.height = Math.max(c.height, h);
    }
    gl.viewport(0, 0, w, h);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.frontFace(gl.CCW);
    gl.useProgram(this.prog);
    gl.uniformMatrix4fv(this.loc.m, false, m);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, s.atlas);
    gl.uniform1i(this.loc.t, 0);
    gl.enableVertexAttribArray(this.loc.p);
    gl.enableVertexAttribArray(this.loc.uv);
    gl.enableVertexAttribArray(this.loc.c);
    const run = (list: GpuChunk[]) => {
      for (const g of list) {
        gl.bindBuffer(gl.ARRAY_BUFFER, g.buf);
        gl.vertexAttribPointer(this.loc.p, 3, gl.FLOAT, false, VERTEX_BYTES, 0);
        gl.vertexAttribPointer(this.loc.uv, 2, gl.UNSIGNED_SHORT, true, VERTEX_BYTES, 12);
        gl.vertexAttribPointer(this.loc.c, 4, gl.UNSIGNED_BYTE, true, VERTEX_BYTES, 16);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.index);
        gl.drawElements(gl.TRIANGLES, g.count, gl.UNSIGNED_SHORT, 0);
      }
    };
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.uniform1f(this.loc.cut, 0.1);
    run(s.solid);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.uniform1f(this.loc.cut, 0.004);
    run(s.translucent);
    gl.disableVertexAttribArray(this.loc.uv);
    gl.disableVertexAttribArray(this.loc.c);
    const outline = (b: WebGLBuffer | null | undefined, n: number | undefined, col: readonly number[], depth = false) => {
      if (!b || !n) return;
      gl.useProgram(this.line);
      gl.uniformMatrix4fv(this.lineLoc.m, false, m);
      gl.uniform4f(this.lineLoc.col, col[0], col[1], col[2], col[3]);
      gl.depthFunc(depth ? gl.LEQUAL : gl.ALWAYS);
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.enableVertexAttribArray(this.lineLoc.p);
      gl.vertexAttribPointer(this.lineLoc.p, 3, gl.FLOAT, false, 12, 0);
      gl.drawArrays(gl.LINES, 0, n);
      gl.depthFunc(gl.LEQUAL);
    };
    for (const k of s.marks ?? []) outline(k.buf, k.count, k.col, k.depth);
    outline(s.lines, s.lineCount, [1, 1, 1, 0.9]);
    gl.depthMask(true);
    gl.disable(gl.SCISSOR_TEST);
  }
}

function program(gl: Ctx, vs: string, fs: string): WebGLProgram {
  const p = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`shader: ${gl.getShaderInfoLog(s)}`);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`program: ${gl.getProgramInfoLog(p)}`);
  return p;
}
