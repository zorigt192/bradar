/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    THREE: any;
  }
}

export interface AxonEngineHandle {
  dispose: () => void;
}

function clampMap(value: number, inMin: number, inMax: number, outMin: number, outMax: number): number {
  const t = Math.min(1, Math.max(0, (value - inMin) / (inMax - inMin)));
  return outMin + t * (outMax - outMin);
}

function createSoftSphereMatcapDataUri(): { canvas: HTMLCanvasElement; dataUri: string } {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, 64, 64);

    // Outer ambient sphere base
    const baseGrad = ctx.createRadialGradient(26, 22, 2, 32, 32, 31);
    baseGrad.addColorStop(0.0, '#f0f0f0');
    baseGrad.addColorStop(0.35, '#a8a8a8');
    baseGrad.addColorStop(0.72, '#4a4a4a');
    baseGrad.addColorStop(0.95, '#141414');
    baseGrad.addColorStop(1.0, '#000000');

    ctx.beginPath();
    ctx.arc(32, 32, 31, 0, Math.PI * 2);
    ctx.fillStyle = baseGrad;
    ctx.fill();

    // Soft rim sheen
    const rimGrad = ctx.createRadialGradient(32, 32, 18, 32, 32, 31);
    rimGrad.addColorStop(0.0, 'rgba(255,255,255,0)');
    rimGrad.addColorStop(0.75, 'rgba(200,200,200,0.08)');
    rimGrad.addColorStop(0.95, 'rgba(220,220,220,0.2)');
    rimGrad.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.beginPath();
    ctx.arc(32, 32, 31, 0, Math.PI * 2);
    ctx.fillStyle = rimGrad;
    ctx.fill();
  }
  return { canvas, dataUri: canvas.toDataURL('image/png') };
}

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

const FULLSCREEN_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const COPY_FRAG = `
  precision highp float;
  uniform sampler2D tSource;
  varying vec2 vUv;
  void main() {
    gl_FragColor = texture2D(tSource, vUv);
  }
`;

const SPLAT_FRAG = `
  precision highp float;
  uniform sampler2D tTarget;
  uniform vec2 uPointA;
  uniform vec2 uPointB;
  uniform float uRadius;
  uniform float uAspect;
  uniform vec3 uColor;
  varying vec2 vUv;

  float distToSegment(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a;
    vec2 ba = b - a;
    float denom = dot(ba, ba);
    float h = denom > 1e-8 ? clamp(dot(pa, ba) / denom, 0.0, 1.0) : 0.0;
    return length(pa - ba * h);
  }

  void main() {
    vec2 p = vUv;
    p.x *= uAspect;
    vec2 a = uPointA;
    a.x *= uAspect;
    vec2 b = uPointB;
    b.x *= uAspect;

    float d = distToSegment(p, a, b);
    float r = max(uRadius, 0.0005);
    float splat = exp(-(d * d) / (r * r));
    vec3 base = texture2D(tTarget, vUv).xyz;
    gl_FragColor = vec4(base + splat * uColor, 1.0);
  }
`;

const CURL_FRAG = `
  precision highp float;
  uniform sampler2D tVelocity;
  uniform vec2 uTexelSize;
  varying vec2 vUv;

  void main() {
    float L = texture2D(tVelocity, vUv - vec2(uTexelSize.x, 0.0)).y;
    float R = texture2D(tVelocity, vUv + vec2(uTexelSize.x, 0.0)).y;
    float T = texture2D(tVelocity, vUv + vec2(0.0, uTexelSize.y)).x;
    float B = texture2D(tVelocity, vUv - vec2(0.0, uTexelSize.y)).x;
    float vorticity = R - L - T + B;
    gl_FragColor = vec4(0.5 * vorticity, 0.0, 0.0, 1.0);
  }
`;

const VORTICITY_FRAG = `
  precision highp float;
  uniform sampler2D tVelocity;
  uniform sampler2D tCurl;
  uniform vec2 uTexelSize;
  uniform float uCurl;
  uniform float uDt;
  varying vec2 vUv;

  void main() {
    float L = texture2D(tCurl, vUv - vec2(uTexelSize.x, 0.0)).x;
    float R = texture2D(tCurl, vUv + vec2(uTexelSize.x, 0.0)).x;
    float T = texture2D(tCurl, vUv + vec2(0.0, uTexelSize.y)).x;
    float B = texture2D(tCurl, vUv - vec2(0.0, uTexelSize.y)).x;
    float C = texture2D(tCurl, vUv).x;

    vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
    force /= length(force) + 0.0001;
    force *= uCurl * C;
    force.y *= -1.0;

    vec2 vel = texture2D(tVelocity, vUv).xy;
    vel += force * uDt;
    gl_FragColor = vec4(vel, 0.0, 1.0);
  }
`;

const DIVERGENCE_FRAG = `
  precision highp float;
  uniform sampler2D tVelocity;
  uniform vec2 uTexelSize;
  varying vec2 vUv;

  void main() {
    float L = texture2D(tVelocity, vUv - vec2(uTexelSize.x, 0.0)).x;
    float R = texture2D(tVelocity, vUv + vec2(uTexelSize.x, 0.0)).x;
    float T = texture2D(tVelocity, vUv + vec2(0.0, uTexelSize.y)).y;
    float B = texture2D(tVelocity, vUv - vec2(0.0, uTexelSize.y)).y;

    vec2 C = texture2D(tVelocity, vUv).xy;
    if (vUv.x - uTexelSize.x < 0.0) L = -C.x;
    if (vUv.x + uTexelSize.x > 1.0) R = -C.x;
    if (vUv.y + uTexelSize.y > 1.0) T = -C.y;
    if (vUv.y - uTexelSize.y < 0.0) B = -C.y;

    float div = 0.5 * (R - L + T - B);
    gl_FragColor = vec4(div, 0.0, 0.0, 1.0);
  }
`;

const CLEAR_FRAG = `
  precision highp float;
  uniform sampler2D tTexture;
  uniform float uValue;
  varying vec2 vUv;
  void main() {
    gl_FragColor = uValue * texture2D(tTexture, vUv);
  }
`;

const PRESSURE_FRAG = `
  precision highp float;
  uniform sampler2D tPressure;
  uniform sampler2D tDivergence;
  uniform vec2 uTexelSize;
  varying vec2 vUv;

  void main() {
    float L = texture2D(tPressure, vUv - vec2(uTexelSize.x, 0.0)).x;
    float R = texture2D(tPressure, vUv + vec2(uTexelSize.x, 0.0)).x;
    float T = texture2D(tPressure, vUv + vec2(0.0, uTexelSize.y)).x;
    float B = texture2D(tPressure, vUv - vec2(0.0, uTexelSize.y)).x;
    float div = texture2D(tDivergence, vUv).x;
    float pressure = (L + R + B + T - div) * 0.25;
    gl_FragColor = vec4(pressure, 0.0, 0.0, 1.0);
  }
`;

const GRADIENT_SUBTRACT_FRAG = `
  precision highp float;
  uniform sampler2D tPressure;
  uniform sampler2D tVelocity;
  uniform vec2 uTexelSize;
  varying vec2 vUv;

  void main() {
    float L = texture2D(tPressure, vUv - vec2(uTexelSize.x, 0.0)).x;
    float R = texture2D(tPressure, vUv + vec2(uTexelSize.x, 0.0)).x;
    float T = texture2D(tPressure, vUv + vec2(0.0, uTexelSize.y)).x;
    float B = texture2D(tPressure, vUv - vec2(0.0, uTexelSize.y)).x;
    vec2 vel = texture2D(tVelocity, vUv).xy;
    vel.xy -= vec2(R - L, T - B);
    gl_FragColor = vec4(vel, 0.0, 1.0);
  }
`;

const ADVECT_FRAG = `
  precision highp float;
  uniform sampler2D tVelocity;
  uniform sampler2D tSource;
  uniform vec2 uTexelSize;
  uniform float uDt;
  uniform float uDissipation;
  varying vec2 vUv;

  void main() {
    vec2 coord = vUv - uDt * texture2D(tVelocity, vUv).xy * uTexelSize;
    vec4 result = texture2D(tSource, clamp(coord, 0.0, 1.0));
    gl_FragColor = result * uDissipation;
  }
`;

const FLUID_MASK_FRAG = `
  precision highp float;
  uniform sampler2D tDensity;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tDensity, vUv).rgb;
    float a = max(c.r, max(c.g, c.b));
    gl_FragColor = vec4(c, a);
  }
`;

const PARTICLE_SIM_FRAG = `
  precision highp float;

  uniform sampler2D tPosition;
  uniform sampler2D tOrigin;
  uniform sampler2D tRandom;
  uniform sampler2D tFluidVelocity;
  uniform sampler2D tFluidDensity;

  uniform float uTime;
  uniform float uHZ;
  uniform mat4 uProjMatrix;
  uniform mat4 uModelMatrix;
  uniform mat3 uInvModelRotation;
  uniform mat4 uCameraWorldMatrix;

  varying vec2 vUv;

  vec3 potential(vec3 v) {
    return vec3(
      sin(v.y * 3.1 + cos(v.z * 2.7)) + 0.5 * cos(v.z * 5.3 - v.x * 1.9),
      sin(v.z * 3.3 + cos(v.x * 2.9)) + 0.5 * cos(v.x * 5.1 - v.y * 2.1),
      sin(v.x * 2.9 + cos(v.y * 3.1)) + 0.5 * cos(v.y * 4.9 - v.z * 2.3)
    );
  }

  vec3 curlNoise(vec3 p) {
    const float e = 0.01;
    vec3 dPsi_dx = (potential(p + vec3(e, 0.0, 0.0)) - potential(p - vec3(e, 0.0, 0.0))) / (2.0 * e);
    vec3 dPsi_dy = (potential(p + vec3(0.0, e, 0.0)) - potential(p - vec3(0.0, e, 0.0))) / (2.0 * e);
    vec3 dPsi_dz = (potential(p + vec3(0.0, 0.0, e)) - potential(p - vec3(0.0, 0.0, e))) / (2.0 * e);
    vec3 c = vec3(
      dPsi_dy.z - dPsi_dz.y,
      dPsi_dz.x - dPsi_dx.z,
      dPsi_dx.y - dPsi_dy.x
    );
    float len = length(c);
    return len > 1e-5 ? c / len : vec3(0.0);
  }

  float sdfShape(vec3 p) {
    if (length(p) > 0.8) {
      return length(p) - 0.7;
    }

    p.z = sqrt(p.z * p.z + 0.0215) - sqrt(0.012);

    // Rotate by unit quaternion (0.5, 0.5, 0.5, 0.5)
    vec3 qv = vec3(0.5, 0.5, 0.5);
    float qw = 0.5;
    p = p + 2.0 * cross(qv, cross(qv, p) + qw * p);

    // Sculpted bent hollow ring with soft lobes
    float angle = atan(p.y, p.x);
    vec3 warped = p;
    warped.z += 0.075 * sin(angle * 2.0 + 0.5);
    warped.xy *= 1.0 + 0.09 * cos(angle * 3.0);

    float majorR = 0.265;
    float minorR = 0.088 + 0.024 * sin(angle * 2.0 - 0.4) + 0.015 * cos(p.z * 8.0);
    vec2 q = vec2(length(warped.xy) - majorR, warped.z);
    float d = length(q) - minorR;

    // Subtle organic sine-network modulation
    d += 0.012 * sin(p.x * 11.0 + p.y * 7.0) * cos(p.z * 9.0);
    return d;
  }

  vec3 sdfNormal(vec3 p) {
    const float eps = 0.001;
    vec3 n = vec3(
      sdfShape(p + vec3(eps, 0.0, 0.0)) - sdfShape(p - vec3(eps, 0.0, 0.0)),
      sdfShape(p + vec3(0.0, eps, 0.0)) - sdfShape(p - vec3(0.0, eps, 0.0)),
      sdfShape(p + vec3(0.0, 0.0, eps)) - sdfShape(p - vec3(0.0, 0.0, eps))
    );
    float len = length(n);
    return len > 1e-6 ? n / len : vec3(0.0, 0.0, 1.0);
  }

  void main() {
    vec3 pos = texture2D(tPosition, vUv).xyz;
    vec3 origin = texture2D(tOrigin, vUv).xyz;
    vec4 rnd = texture2D(tRandom, vUv);

    if (length(pos) > 0.7) {
      pos /= 2.0;
    }

    pos += curlNoise(pos * 0.1 + uTime * 0.05 * 0.5) * 1.0 * 0.0002 * uHZ;

    vec3 gradient = sdfNormal(pos);
    float sdf = sdfShape(pos);

    vec3 pNorm = length(pos) > 1e-5 ? normalize(pos) : vec3(0.0, 1.0, 0.0);
    vec3 gNorm = length(gradient) > 1e-5 ? normalize(gradient) : vec3(0.0, 0.0, 1.0);
    pos += cross(pNorm, gNorm) * 0.0005 * uHZ;
    pos += -gradient * sdf * 0.5;
    pos += (origin - pos) * 0.0002 * uHZ;

    // Mouse fluid projection
    vec4 clipPos = uProjMatrix * uModelMatrix * vec4(pos, 1.0);
    if (clipPos.w > 0.001) {
      vec2 screenUV = (clipPos.xy / clipPos.w) * 0.5 + 0.5;
      if (screenUV.x >= 0.0 && screenUV.x <= 1.0 && screenUV.y >= 0.0 && screenUV.y <= 1.0) {
        vec3 flow = vec3(texture2D(tFluidVelocity, screenUV).xy, 0.0);
        flow = (uCameraWorldMatrix * vec4(flow, 0.0)).xyz;
        flow = uInvModelRotation * flow;
        float mask = texture2D(tFluidDensity, screenUV).r;
        pos += flow * 0.0001 * uHZ * 0.4 * mask;
      }
    }

    // Subtle per-particle micro jitter prevention via unused rnd reference
    pos += (rnd.xyz - 0.5) * 0.0;

    gl_FragColor = vec4(pos, 1.0);
  }
`;

const PARTICLE_RENDER_VERT = `
  attribute vec4 aRandom;

  uniform sampler2D tPosition;
  uniform float uDPR;

  varying vec4 vRandom;
  varying float vScale;

  void main() {
    vec3 pos = texture2D(tPosition, position.xy).xyz;
    pos *= mix(1.0, 1.5, pow(aRandom.y, 150.0));

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float distToCamera = length(mvPosition.xyz);
    float pScale = smoothstep(3.0, 15.0, distToCamera) * mix(0.5, 1.0, aRandom.z);

    vRandom = aRandom;
    vScale = pScale;

    gl_PointSize = 0.04 * uDPR * 2.0 * pScale * (1000.0 / max(-mvPosition.z, 0.1));
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const PARTICLE_RENDER_FRAG = `
  precision highp float;

  uniform sampler2D tMatcap;
  uniform float uTime;

  varying vec4 vRandom;
  varying float vScale;

  vec3 blendSoftLight(vec3 base, vec3 blend) {
    return mix(
      2.0 * base * blend + base * base * (1.0 - 2.0 * blend),
      sqrt(max(base, vec3(0.0))) * (2.0 * blend - 1.0) + 2.0 * base * (1.0 - blend),
      step(0.5, blend)
    );
  }

  vec3 blendOverlay(vec3 base, vec3 blend) {
    return mix(
      2.0 * base * blend,
      1.0 - 2.0 * (1.0 - base) * (1.0 - blend),
      step(0.5, base)
    );
  }

  void main() {
    vec2 uv = gl_PointCoord;
    float d = length(uv - 0.5);
    if (d > 0.5) discard;
    if (vScale < 0.1) discard;

    vec3 grey = vec3(mix(0.0, 0.2, vRandom.x));
    vec3 lavender = vec3(0.6, 0.45, 1.0);
    vec3 baseCol = mix(grey, lavender, pow(vRandom.z, 100.0));

    float sparkle = 0.5 + (0.4 + sin(uTime * 4.0 + vRandom.y * 20.0)) * pow(vRandom.z, 10.0) * 2.5;
    baseCol *= sparkle;

    float angle = sin(uTime + vRandom.z * 20.0) * 0.5 + 1.0;
    float s = sin(angle);
    float c = cos(angle);
    vec2 centered = uv - 0.5;
    vec2 rotUv = vec2(centered.x * c - centered.y * s, centered.x * s + centered.y * c) + 0.5;
    vec3 matcap = texture2D(tMatcap, clamp(rotUv, 0.0, 1.0)).rgb;

    vec3 col = mix(baseCol, blendSoftLight(baseCol, matcap), 0.8);
    col = mix(col, blendOverlay(col, matcap), 0.2);

    float falloff = smoothstep(0.5, 0.08, d);
    gl_FragColor = vec4(col * falloff, 1.0);
  }
`;

export function initAxonSimulation(canvas: HTMLCanvasElement): AxonEngineHandle {
  const THREE = window.THREE;
  if (!THREE) {
    throw new Error('Three.js global THREE is not loaded.');
  }

  const isSoftwareGl = detectSoftwareGl();
  const isMobile = window.innerWidth <= 760 || window.matchMedia('(pointer: coarse)').matches;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
    alpha: false,
  });

  const gl = renderer.getContext() as WebGL2RenderingContext;
  gl.getExtension('EXT_color_buffer_float');
  gl.getExtension('EXT_color_buffer_half_float');
  const hasFloatLinear = Boolean(gl.getExtension('OES_texture_float_linear'));
  const hasHalfFloatLinear = Boolean(gl.getExtension('OES_texture_half_float_linear'));

  let dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  let width = window.innerWidth;
  let height = window.innerHeight;

  renderer.setPixelRatio(dpr);
  renderer.setSize(width, height, false);
  renderer.setClearColor(0x000000, 1);

  const scene = new THREE.Scene();
  const baseCameraPos = new THREE.Vector3(-1.17, 0, 6);
  const camera = new THREE.PerspectiveCamera(30, width / height, 0.1, 1000);
  camera.position.copy(baseCameraPos);
  camera.lookAt(0, 0, 0);

  // Fullscreen GPGPU scene/camera
  const gpgpuScene = new THREE.Scene();
  const gpgpuCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadMesh = new THREE.Mesh(quadGeo, new THREE.MeshBasicMaterial());
  gpgpuScene.add(quadMesh);

  function createRenderTarget(w: number, h: number, type: any, filter: any) {
    return new THREE.WebGLRenderTarget(w, h, {
      minFilter: filter,
      magFilter: filter,
      format: THREE.RGBAFormat,
      type,
      depthBuffer: false,
      stencilBuffer: false,
    });
  }

  function createDoubleFBO(w: number, h: number, type: any, filter: any) {
    let fboA = createRenderTarget(w, h, type, filter);
    let fboB = createRenderTarget(w, h, type, filter);
    return {
      get read() {
        return fboA;
      },
      get write() {
        return fboB;
      },
      swap() {
        const tmp = fboA;
        fboA = fboB;
        fboB = tmp;
      },
      dispose() {
        fboA.dispose();
        fboB.dispose();
      },
    };
  }

  const SIM_RES = 256;
  const DYE_RES = 512;
  const simTexel = new THREE.Vector2(1 / SIM_RES, 1 / SIM_RES);
  const halfFloatFilter = hasHalfFloatLinear || hasFloatLinear ? THREE.LinearFilter : THREE.NearestFilter;

  const velocityFBO = createDoubleFBO(SIM_RES, SIM_RES, THREE.HalfFloatType, halfFloatFilter);
  const densityFBO = createDoubleFBO(DYE_RES, DYE_RES, THREE.HalfFloatType, halfFloatFilter);
  const curlRT = createRenderTarget(SIM_RES, SIM_RES, THREE.HalfFloatType, THREE.NearestFilter);
  const divergenceRT = createRenderTarget(SIM_RES, SIM_RES, THREE.HalfFloatType, THREE.NearestFilter);
  const pressureFBO = createDoubleFBO(SIM_RES, SIM_RES, THREE.HalfFloatType, THREE.NearestFilter);
  let fluidMaskRT = createRenderTarget(
    Math.max(1, Math.floor(width)),
    Math.max(1, Math.floor(height)),
    THREE.HalfFloatType,
    halfFloatFilter,
  );

  // Fluid shader materials
  const copyMat = new THREE.ShaderMaterial({
    uniforms: { tSource: { value: null } },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: COPY_FRAG,
    depthTest: false,
    depthWrite: false,
  });

  const splatMat = new THREE.ShaderMaterial({
    uniforms: {
      tTarget: { value: null },
      uPointA: { value: new THREE.Vector2(0.5, 0.5) },
      uPointB: { value: new THREE.Vector2(0.5, 0.5) },
      uRadius: { value: 0.01 },
      uAspect: { value: width / height },
      uColor: { value: new THREE.Vector3() },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: SPLAT_FRAG,
    depthTest: false,
    depthWrite: false,
  });

  const curlMat = new THREE.ShaderMaterial({
    uniforms: {
      tVelocity: { value: null },
      uTexelSize: { value: simTexel },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: CURL_FRAG,
    depthTest: false,
    depthWrite: false,
  });

  const vorticityMat = new THREE.ShaderMaterial({
    uniforms: {
      tVelocity: { value: null },
      tCurl: { value: null },
      uTexelSize: { value: simTexel },
      uCurl: { value: 30.0 },
      uDt: { value: 1 / 60 },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: VORTICITY_FRAG,
    depthTest: false,
    depthWrite: false,
  });

  const divergenceMat = new THREE.ShaderMaterial({
    uniforms: {
      tVelocity: { value: null },
      uTexelSize: { value: simTexel },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: DIVERGENCE_FRAG,
    depthTest: false,
    depthWrite: false,
  });

  const clearMat = new THREE.ShaderMaterial({
    uniforms: {
      tTexture: { value: null },
      uValue: { value: 0.95 },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: CLEAR_FRAG,
    depthTest: false,
    depthWrite: false,
  });

  const pressureMat = new THREE.ShaderMaterial({
    uniforms: {
      tPressure: { value: null },
      tDivergence: { value: null },
      uTexelSize: { value: simTexel },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: PRESSURE_FRAG,
    depthTest: false,
    depthWrite: false,
  });

  const gradSubtractMat = new THREE.ShaderMaterial({
    uniforms: {
      tPressure: { value: null },
      tVelocity: { value: null },
      uTexelSize: { value: simTexel },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: GRADIENT_SUBTRACT_FRAG,
    depthTest: false,
    depthWrite: false,
  });

  const advectMat = new THREE.ShaderMaterial({
    uniforms: {
      tVelocity: { value: null },
      tSource: { value: null },
      uTexelSize: { value: simTexel },
      uDt: { value: 1 / 60 },
      uDissipation: { value: 0.98 },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: ADVECT_FRAG,
    depthTest: false,
    depthWrite: false,
  });

  const fluidMaskMat = new THREE.ShaderMaterial({
    uniforms: {
      tDensity: { value: null },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: FLUID_MASK_FRAG,
    depthTest: false,
    depthWrite: false,
  });

  function runPass(mat: any, target: any) {
    quadMesh.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(gpgpuScene, gpgpuCamera);
  }

  // Particle state setup: 512x512 desktop (262,144), 128x128 mobile (16,384)
  const texSize = isMobile ? 128 : 512;
  const particleCount = texSize * texSize;

  const originData = new Float32Array(particleCount * 4);
  const randomData = new Float32Array(particleCount * 4);
  const uvPositions = new Float32Array(particleCount * 3);

  for (let i = 0; i < particleCount; i += 1) {
    const i4 = i * 4;
    originData[i4] = Math.random() * 2 - 1;
    originData[i4 + 1] = Math.random() * 2 - 1;
    originData[i4 + 2] = Math.random() * 2 - 1;
    originData[i4 + 3] = 1.0;

    randomData[i4] = Math.random();
    randomData[i4 + 1] = Math.random();
    randomData[i4 + 2] = Math.random();
    randomData[i4 + 3] = Math.random();

    const ix = i % texSize;
    const iy = Math.floor(i / texSize);
    const i3 = i * 3;
    uvPositions[i3] = (ix + 0.5) / texSize;
    uvPositions[i3 + 1] = (iy + 0.5) / texSize;
    uvPositions[i3 + 2] = 0;
  }

  const originTex = new THREE.DataTexture(
    originData,
    texSize,
    texSize,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  originTex.minFilter = THREE.NearestFilter;
  originTex.magFilter = THREE.NearestFilter;
  originTex.needsUpdate = true;

  const randomTex = new THREE.DataTexture(
    randomData,
    texSize,
    texSize,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  randomTex.minFilter = THREE.NearestFilter;
  randomTex.magFilter = THREE.NearestFilter;
  randomTex.needsUpdate = true;

  const posFBO = createDoubleFBO(texSize, texSize, THREE.FloatType, THREE.NearestFilter);
  copyMat.uniforms.tSource.value = originTex;
  runPass(copyMat, posFBO.read);
  runPass(copyMat, posFBO.write);

  // Matcap PNG data URI texture
  const { canvas: matcapCanvas, dataUri: matcapDataUri } = createSoftSphereMatcapDataUri();
  const matcapTex = new THREE.Texture(matcapCanvas);
  matcapTex.needsUpdate = true;
  const matcapImg = new Image();
  matcapImg.onload = () => {
    matcapTex.image = matcapImg;
    matcapTex.needsUpdate = true;
  };
  matcapImg.src = matcapDataUri;

  const projMatrix = new THREE.Matrix4();
  const invModelRotMatrix = new THREE.Matrix3();
  const invModelMat4 = new THREE.Matrix4();
  const modelRotQuat = new THREE.Quaternion();
  const _dummyPos = new THREE.Vector3();
  const _dummyScale = new THREE.Vector3();

  const particleSimMat = new THREE.ShaderMaterial({
    uniforms: {
      tPosition: { value: posFBO.read.texture },
      tOrigin: { value: originTex },
      tRandom: { value: randomTex },
      tFluidVelocity: { value: velocityFBO.read.texture },
      tFluidDensity: { value: fluidMaskRT.texture },
      uTime: { value: 0 },
      uHZ: { value: 1 },
      uProjMatrix: { value: projMatrix },
      uModelMatrix: { value: new THREE.Matrix4() },
      uInvModelRotation: { value: invModelRotMatrix },
      uCameraWorldMatrix: { value: camera.matrixWorld },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: PARTICLE_SIM_FRAG,
    depthTest: false,
    depthWrite: false,
  });

  // Sculpted group + points mesh
  const group = new THREE.Group();
  group.position.set(0.343, 0.16, -1);
  group.rotation.set(
    THREE.MathUtils.degToRad(-28.4),
    THREE.MathUtils.degToRad(390),
    THREE.MathUtils.degToRad(4.92),
  );
  group.scale.set(5, 5, 6);
  scene.add(group);
  group.updateMatrixWorld(true);

  const pointsGeo = new THREE.BufferGeometry();
  pointsGeo.setAttribute('position', new THREE.BufferAttribute(uvPositions, 3));
  pointsGeo.setAttribute('aRandom', new THREE.BufferAttribute(randomData, 4));

  const pointsMat = new THREE.ShaderMaterial({
    uniforms: {
      tPosition: { value: posFBO.read.texture },
      tMatcap: { value: matcapTex },
      uTime: { value: 0 },
      uDPR: { value: dpr },
    },
    vertexShader: PARTICLE_RENDER_VERT,
    fragmentShader: PARTICLE_RENDER_FRAG,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });

  const points = new THREE.Points(pointsGeo, pointsMat);
  points.frustumCulled = false;
  group.add(points);

  // Mouse / touch tracking
  const mouse = {
    x: width * 0.5,
    y: height * 0.5,
    prevX: width * 0.5,
    prevY: height * 0.5,
    lastSplatTime: 0,
    hasMoved: false,
  };

  function updatePointer(clientX: number, clientY: number) {
    if (!mouse.hasMoved) {
      mouse.prevX = clientX;
      mouse.prevY = clientY;
      mouse.hasMoved = true;
    }
    mouse.x = clientX;
    mouse.y = clientY;
  }

  function onPointerMove(e: PointerEvent) {
    updatePointer(e.clientX, e.clientY);
  }

  function onTouchStart(e: TouchEvent) {
    if (e.touches.length > 0) {
      const t = e.touches[0];
      mouse.prevX = t.clientX;
      mouse.prevY = t.clientY;
      mouse.x = t.clientX;
      mouse.y = t.clientY;
      mouse.hasMoved = true;
    }
  }

  function onTouchMove(e: TouchEvent) {
    if (e.touches.length > 0) {
      const t = e.touches[0];
      updatePointer(t.clientX, t.clientY);
    }
  }

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('touchstart', onTouchStart, { passive: true });
  window.addEventListener('touchmove', onTouchMove, { passive: true });

  function onResize() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);

    camera.aspect = width / height;
    camera.updateProjectionMatrix();

    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    pointsMat.uniforms.uDPR.value = dpr;

    fluidMaskRT.dispose();
    fluidMaskRT = createRenderTarget(
      Math.max(1, Math.floor(width)),
      Math.max(1, Math.floor(height)),
      THREE.HalfFloatType,
      halfFloatFilter,
    );
  }

  window.addEventListener('resize', onResize);

  let contextLost = false;
  function onContextLost(e: Event) {
    e.preventDefault();
    contextLost = true;
  }
  function onContextRestored() {
    contextLost = false;
  }
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  let disposed = false;
  let frameId = 0;
  let lastTime = performance.now();
  const startTime = lastTime;

  function stepFluid(now: number) {
    const dx = mouse.x - mouse.prevX;
    const dy = mouse.y - mouse.prevY;
    const len = Math.hypot(dx, dy);

    if (len > 0.01) {
      const radius = clampMap(len, 0, 5, 0, 60) * 0.6 * (isMobile ? 0.8 : 1.0);
      const mult = clampMap(len, 0, 15, 0, 10);

      const startX = now - mouse.lastSplatTime > 50 ? mouse.x : mouse.prevX;
      const startY = now - mouse.lastSplatTime > 50 ? mouse.y : mouse.prevY;

      splatMat.uniforms.uPointA.value.set(startX / width, 1.0 - startY / height);
      splatMat.uniforms.uPointB.value.set(mouse.x / width, 1.0 - mouse.y / height);
      splatMat.uniforms.uRadius.value = radius / 200.0;
      splatMat.uniforms.uAspect.value = width / Math.max(height, 1);

      // Velocity splat
      splatMat.uniforms.tTarget.value = velocityFBO.read.texture;
      splatMat.uniforms.uColor.value.set(dx * mult, -dy * mult, 1.0);
      runPass(splatMat, velocityFBO.write);
      velocityFBO.swap();

      // Density splat (white)
      splatMat.uniforms.tTarget.value = densityFBO.read.texture;
      splatMat.uniforms.uColor.value.set(1.0, 1.0, 1.0);
      runPass(splatMat, densityFBO.write);
      densityFBO.swap();

      mouse.lastSplatTime = now;
    }

    mouse.prevX = mouse.x;
    mouse.prevY = mouse.y;

    const dt = 1 / 60;

    // 1. Curl
    curlMat.uniforms.tVelocity.value = velocityFBO.read.texture;
    runPass(curlMat, curlRT);

    // 2. Vorticity confinement
    vorticityMat.uniforms.tVelocity.value = velocityFBO.read.texture;
    vorticityMat.uniforms.tCurl.value = curlRT.texture;
    vorticityMat.uniforms.uCurl.value = 30.0;
    vorticityMat.uniforms.uDt.value = dt;
    runPass(vorticityMat, velocityFBO.write);
    velocityFBO.swap();

    // 3. Divergence
    divergenceMat.uniforms.tVelocity.value = velocityFBO.read.texture;
    runPass(divergenceMat, divergenceRT);

    // 4. Pressure dissipation + 5 Jacobi iterations
    clearMat.uniforms.tTexture.value = pressureFBO.read.texture;
    clearMat.uniforms.uValue.value = 0.95;
    runPass(clearMat, pressureFBO.write);
    pressureFBO.swap();

    pressureMat.uniforms.tDivergence.value = divergenceRT.texture;
    for (let i = 0; i < 5; i += 1) {
      pressureMat.uniforms.tPressure.value = pressureFBO.read.texture;
      runPass(pressureMat, pressureFBO.write);
      pressureFBO.swap();
    }

    // 5. Gradient subtract
    gradSubtractMat.uniforms.tPressure.value = pressureFBO.read.texture;
    gradSubtractMat.uniforms.tVelocity.value = velocityFBO.read.texture;
    runPass(gradSubtractMat, velocityFBO.write);
    velocityFBO.swap();

    // 6. Advect velocity
    advectMat.uniforms.tVelocity.value = velocityFBO.read.texture;
    advectMat.uniforms.tSource.value = velocityFBO.read.texture;
    advectMat.uniforms.uTexelSize.value.set(1 / SIM_RES, 1 / SIM_RES);
    advectMat.uniforms.uDissipation.value = 0.98;
    advectMat.uniforms.uDt.value = dt;
    runPass(advectMat, velocityFBO.write);
    velocityFBO.swap();

    // 7. Advect density
    advectMat.uniforms.tVelocity.value = velocityFBO.read.texture;
    advectMat.uniforms.tSource.value = densityFBO.read.texture;
    advectMat.uniforms.uTexelSize.value.set(1 / DYE_RES, 1 / DYE_RES);
    advectMat.uniforms.uDissipation.value = 0.97;
    advectMat.uniforms.uDt.value = dt;
    runPass(advectMat, densityFBO.write);
    densityFBO.swap();

    // 8. Viewport-sized fluid density mask
    fluidMaskMat.uniforms.tDensity.value = densityFBO.read.texture;
    runPass(fluidMaskMat, fluidMaskRT);
  }

  function afterDraw(cb: () => void) {
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) return;
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function tick() {
    if (disposed) return;
    const now = performance.now();
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    const elapsed = (now - startTime) / 1000;
    const hz = Math.max(dt * 60, 0.01);

    if (!contextLost) {
      // Gaze camera
      const nx = (mouse.x / Math.max(width, 1)) * 2 - 1;
      const ny = (mouse.y / Math.max(height, 1)) * 2 - 1;
      const targetCamX = baseCameraPos.x + nx * -1;
      const targetCamY = baseCameraPos.y + ny * 2;
      camera.position.x += (targetCamX - camera.position.x) * 0.05;
      camera.position.y += (targetCamY - camera.position.y) * 0.05;
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld(true);

      // Step GPU fluid
      stepFluid(now);

      // Update projection & model matrices for particle simulation
      projMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      group.updateMatrixWorld(true);
      group.matrixWorld.decompose(_dummyPos, modelRotQuat, _dummyScale);
      invModelMat4.makeRotationFromQuaternion(modelRotQuat).invert();
      invModelRotMatrix.setFromMatrix4(invModelMat4);

      particleSimMat.uniforms.tPosition.value = posFBO.read.texture;
      particleSimMat.uniforms.tFluidVelocity.value = velocityFBO.read.texture;
      particleSimMat.uniforms.tFluidDensity.value = fluidMaskRT.texture;
      particleSimMat.uniforms.uTime.value = elapsed;
      particleSimMat.uniforms.uHZ.value = hz;
      particleSimMat.uniforms.uProjMatrix.value.copy(projMatrix);
      particleSimMat.uniforms.uModelMatrix.value.copy(group.matrixWorld);
      particleSimMat.uniforms.uInvModelRotation.value.copy(invModelRotMatrix);
      particleSimMat.uniforms.uCameraWorldMatrix.value.copy(camera.matrixWorld);

      runPass(particleSimMat, posFBO.write);
      posFBO.swap();

      // Render particle cloud to screen
      pointsMat.uniforms.tPosition.value = posFBO.read.texture;
      pointsMat.uniforms.uTime.value = elapsed;

      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
    }

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }
  }

  tick();

  return {
    dispose() {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('resize', onResize);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);

      quadGeo.dispose();
      pointsGeo.dispose();
      pointsMat.dispose();
      copyMat.dispose();
      splatMat.dispose();
      curlMat.dispose();
      vorticityMat.dispose();
      divergenceMat.dispose();
      clearMat.dispose();
      pressureMat.dispose();
      gradSubtractMat.dispose();
      advectMat.dispose();
      fluidMaskMat.dispose();
      particleSimMat.dispose();

      originTex.dispose();
      randomTex.dispose();
      matcapTex.dispose();

      posFBO.dispose();
      velocityFBO.dispose();
      densityFBO.dispose();
      curlRT.dispose();
      divergenceRT.dispose();
      pressureFBO.dispose();
      fluidMaskRT.dispose();

      renderer.dispose();
    },
  };
}
