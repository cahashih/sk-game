/**
 * Lightweight 2D WebGL puppet-mesh deformation engine for the Style C hero cutout (`560×840`).
 * Keeps skates strictly pinned to the ice (`v >= 0.84`) while driving subtle athletic
 * breathing, gentle pelvis/torso weight shift, rigid head tilt, and hanging-arm micro-sway.
 */

export const PUPPET_COLS = 24;
export const PUPPET_ROWS = 36;

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Pure vertex deformation in normalized image UV space (`u ∈ [0..1]`, `v ∈ [0..1]`, top-down).
 * Safe to import and assert directly in Node/Vitest without WebGL.
 */
export function deformPuppetVertex(u: number, v: number, timeSec: number): [number, number] {
  // Feet and skate blades stay strictly pinned to exact ice contact pixels.
  if (v >= 0.84) {
    return [u, v];
  }

  let x = u;
  let y = v;

  const shiftPhase = timeSec * 1.1; // ~5.7s calm athletic weight-shift cycle
  const breathPhase = timeSec * 1.9; // ~3.3s natural breathing cycle
  const breath = 0.5 - 0.5 * Math.cos(breathPhase); // 0..1 smooth

  // Weight-shift curve from ankles up (zero at skates, peaks gently at hips/torso)
  const legW = smoothstep(0.84, 0.50, v);
  const hipMask = Math.exp(-Math.pow((v - 0.50) / 0.17, 2));
  const kneeArc = Math.exp(-Math.pow((v - 0.68) / 0.10, 2));
  const pelvisShift = 0.010 * Math.sin(shiftPhase);
  const upperCounterSway = 0.008 * Math.sin(shiftPhase - 0.45);
  const torsoBlend = smoothstep(0.55, 0.22, v);

  const lateralSway =
    pelvisShift * (hipMask + 0.55 * kneeArc) +
    upperCounterSway * torsoBlend +
    0.0028 * Math.sin(shiftPhase) * legW;

  // Ribcage & shoulder breathing expansion (clamped cleanly above waist)
  const chestV = Math.exp(-Math.pow((v - 0.27) / 0.085, 2));
  const chestU = Math.max(-1, Math.min(1, (u - 0.50) / 0.16));
  const chestExpand = chestV * chestU * 0.018 * breath;
  const shoulderLift = -0.0078 * breath * smoothstep(0.45, 0.22, v);

  x += lateralSway + chestExpand;
  y += shoulderLift;

  // Free hanging left arm (viewer right side: u > 0.59, v ∈ [0.22..0.58]) micro-sway
  const armPivotU = 0.62;
  const armPivotV = 0.235;
  const armU = smoothstep(0.58, 0.64, u);
  const armV = smoothstep(0.21, 0.26, v) * (1 - smoothstep(0.55, 0.61, v));
  const armMask = armU * armV;
  if (armMask > 0.0001) {
    const angle = 0.068 * Math.sin(shiftPhase - 1.1) * armMask;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const du = x - armPivotU;
    const dv = y - armPivotV;
    x = armPivotU + du * c - dv * s;
    y = armPivotV + du * s + dv * c;
  }

  // Rigid head & neck tilt blended smoothly across the collar/neck zone (zero facial squash)
  const headMask = 1 - smoothstep(0.155, 0.195, v);
  if (headMask > 0.0001) {
    const neckPivotU = 0.508;
    const neckPivotV = 0.165;
    const headBaseDx = upperCounterSway + 0.0028 * Math.sin(shiftPhase);
    const headBaseDy = -0.0078 * breath;
    const angle = 0.045 * Math.sin(shiftPhase - 0.7);
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const du = u - neckPivotU;
    const dv = v - neckPivotV;
    const rx = neckPivotU + du * c - dv * s + headBaseDx;
    const ry = neckPivotV + du * s + dv * c + headBaseDy;
    x = x + (rx - x) * headMask;
    y = y + (ry - y) * headMask;
  }

  return [x, y];
}

const VERTEX_SHADER_SRC = `
attribute vec2 a_pos;
attribute vec2 a_uv;
varying vec2 v_uv;
void main() {
  gl_Position = vec4(a_pos.x * 2.0 - 1.0, 1.0 - a_pos.y * 2.0, 0.0, 1.0);
  v_uv = a_uv;
}
`;

const FRAGMENT_SHADER_SRC = `
precision mediump float;
uniform sampler2D u_tex;
varying vec2 v_uv;
void main() {
  gl_FragColor = texture2D(u_tex, v_uv);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export class HeroPuppetRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGLRenderingContext;
  private readonly program: WebGLProgram;
  private readonly posBuffer: WebGLBuffer;
  private readonly uvBuffer: WebGLBuffer;
  private readonly indexBuffer: WebGLBuffer;
  private readonly texture: WebGLTexture;
  private readonly posLoc: number;
  private readonly uvLoc: number;
  private readonly positions: Float32Array;
  private readonly baseUvs: Float32Array;
  private readonly indexCount: number;
  private hasTexture = false;
  private lost = false;

  private readonly onContextLost = (e: Event) => {
    e.preventDefault();
    this.lost = true;
  };

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: false,
      antialias: true,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
    });
    if (!gl) {
      throw new Error('WebGL unavailable for hero puppet');
    }
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
    const program = gl.createProgram();
    if (!vs || !fs || !program) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      if (program) gl.deleteProgram(program);
      throw new Error('Failed to create puppet shader program');
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      throw new Error('Failed to link puppet shader program');
    }

    const posBuffer = gl.createBuffer();
    const uvBuffer = gl.createBuffer();
    const indexBuffer = gl.createBuffer();
    const texture = gl.createTexture();
    if (!posBuffer || !uvBuffer || !indexBuffer || !texture) {
      throw new Error('Failed to allocate puppet WebGL buffers');
    }

    const vertCount = (PUPPET_COLS + 1) * (PUPPET_ROWS + 1);
    const baseUvs = new Float32Array(vertCount * 2);
    const positions = new Float32Array(vertCount * 2);
    let ptr = 0;
    for (let r = 0; r <= PUPPET_ROWS; r += 1) {
      const v = r / PUPPET_ROWS;
      for (let c = 0; c <= PUPPET_COLS; c += 1) {
        const u = c / PUPPET_COLS;
        baseUvs[ptr] = u;
        baseUvs[ptr + 1] = v;
        positions[ptr] = u;
        positions[ptr + 1] = v;
        ptr += 2;
      }
    }

    const indices = new Uint16Array(PUPPET_COLS * PUPPET_ROWS * 6);
    let idx = 0;
    const stride = PUPPET_COLS + 1;
    for (let r = 0; r < PUPPET_ROWS; r += 1) {
      for (let c = 0; c < PUPPET_COLS; c += 1) {
        const i0 = r * stride + c;
        const i1 = i0 + 1;
        const i2 = i0 + stride;
        const i3 = i2 + 1;
        indices[idx++] = i0;
        indices[idx++] = i2;
        indices[idx++] = i1;
        indices[idx++] = i1;
        indices[idx++] = i2;
        indices[idx++] = i3;
      }
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, baseUvs, gl.STATIC_DRAW);

    gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.DYNAMIC_DRAW);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    gl.useProgram(program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    this.canvas = canvas;
    this.gl = gl;
    this.program = program;
    this.posBuffer = posBuffer;
    this.uvBuffer = uvBuffer;
    this.indexBuffer = indexBuffer;
    this.texture = texture;
    this.posLoc = gl.getAttribLocation(program, 'a_pos');
    this.uvLoc = gl.getAttribLocation(program, 'a_uv');
    this.positions = positions;
    this.baseUvs = baseUvs;
    this.indexCount = indices.length;

    canvas.addEventListener('webglcontextlost', this.onContextLost);
  }

  public isLost(): boolean {
    return this.lost || this.gl.isContextLost();
  }

  public setImage(img: HTMLImageElement): boolean {
    if (this.isLost() || !img.complete || img.naturalWidth === 0) return false;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    this.hasTexture = true;
    return true;
  }

  public resize(cssWidth: number, cssHeight: number): void {
    if (this.isLost() || cssWidth <= 0 || cssHeight <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(cssWidth * dpr));
    const h = Math.max(1, Math.round(cssHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  public render(timeSec: number): boolean {
    if (this.isLost() || !this.hasTexture || this.canvas.width === 0 || this.canvas.height === 0) {
      return false;
    }
    const gl = this.gl;
    const positions = this.positions;
    const baseUvs = this.baseUvs;
    for (let i = 0; i < baseUvs.length; i += 2) {
      const [dx, dy] = deformPuppetVertex(baseUvs[i], baseUvs[i + 1], timeSec);
      positions[i] = dx;
      positions[i + 1] = dy;
    }

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);

    gl.bindTexture(gl.TEXTURE_2D, this.texture);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, positions);
    gl.enableVertexAttribArray(this.posLoc);
    gl.vertexAttribPointer(this.posLoc, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuffer);
    gl.enableVertexAttribArray(this.uvLoc);
    gl.vertexAttribPointer(this.uvLoc, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
    gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_SHORT, 0);
    return true;
  }

  public dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    if (!this.gl.isContextLost()) {
      this.gl.deleteBuffer(this.posBuffer);
      this.gl.deleteBuffer(this.uvBuffer);
      this.gl.deleteBuffer(this.indexBuffer);
      this.gl.deleteTexture(this.texture);
      this.gl.deleteProgram(this.program);
    }
  }
}
