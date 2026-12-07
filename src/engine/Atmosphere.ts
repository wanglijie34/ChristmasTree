import * as THREE from 'three';
import type { PerformanceTier } from '../config/defaults';
import type { ThemeConfig } from '../config/themes';

const METEOR_SEGMENTS = 18;
const METEOR_SPARKS = 14;

interface MeteorSlot {
  ribbon: THREE.Mesh;
  ribbonMat: THREE.ShaderMaterial;
  head: THREE.Sprite;
  sparks: THREE.Points;
  sparksMat: THREE.ShaderMaterial;
  active: boolean;
  age: number;
  duration: number;
  start: THREE.Vector3;
  velocity: THREE.Vector3;
  gravity: number;
  trailTimeSpan: number;
  headWidth: number;
  cooldown: number;
}

const CRYSTAL_SNOW_VERT = `
attribute float aSize;
attribute float aPhase;
attribute float aSpeed;
attribute float aSpin;

uniform float uTime;
uniform float uPixelRatio;

varying float vAlpha;
varying float vRot;

void main() {
  vec3 pos = position;
  float spanY = 34.0;
  float halfY = spanY * 0.5;
  pos.y = mod(pos.y - uTime * aSpeed + halfY, spanY) - halfY;
  pos.x += sin(uTime * (0.55 + fract(aPhase * 3.1) * 0.4) + aPhase * 6.2831) * 1.15;
  pos.z += cos(uTime * (0.45 + fract(aPhase * 2.3) * 0.35) + aPhase * 6.2831) * 0.85;

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  float dist = max(-mv.z, 2.5);
  gl_PointSize = clamp((aSize * uPixelRatio) / dist, 3.5 * uPixelRatio, 20.0 * uPixelRatio);

  // 顶部淡入、底部淡出，避免循环边界跳闪
  float edgeFade = smoothstep(-halfY, -halfY + 3.2, pos.y) * smoothstep(halfY, halfY - 3.2, pos.y);
  float depthFade = smoothstep(38.0, 9.0, dist);
  vAlpha = edgeFade * (0.34 + 0.44 * depthFade);
  vRot = uTime * aSpin + aPhase * 6.2831;
  gl_Position = projectionMatrix * mv;
}
`;

const CRYSTAL_SNOW_FRAG = `
uniform sampler2D uMap;
uniform vec3 uColor;

varying float vAlpha;
varying float vRot;

void main() {
  vec2 centered = gl_PointCoord - vec2(0.5);
  float c = cos(vRot);
  float s = sin(vRot);
  vec2 rotUv = vec2(
    centered.x * c - centered.y * s,
    centered.x * s + centered.y * c
  ) + vec2(0.5);

  vec4 tex = texture2D(uMap, rotUv);
  if (tex.a < 0.04) discard;

  gl_FragColor = vec4(uColor * tex.rgb, tex.a * vAlpha);
}
`;

const FINE_SNOW_VERT = `
attribute float aSize;
attribute float aPhase;
uniform float uTime;
uniform float uPixelRatio;
varying float vAlpha;

void main() {
  vec3 pos = position;
  float spanY = 36.0;
  float halfY = spanY * 0.5;
  float fallSpeed = 0.72 + fract(aPhase * 3.7) * 0.9;
  pos.y = mod(pos.y - uTime * fallSpeed + halfY, spanY) - halfY;
  pos.x += sin(uTime * 0.6 + aPhase * 6.2831) * 0.85;
  pos.z += cos(uTime * 0.5 + aPhase * 6.2831) * 0.65;

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  float dist = max(-mv.z, 2.2);
  gl_PointSize = clamp((aSize * uPixelRatio) / dist, 1.2, 8.0 * uPixelRatio);
  float edgeFade = smoothstep(-halfY, -halfY + 2.5, pos.y) * smoothstep(halfY, halfY - 2.5, pos.y);
  vAlpha = edgeFade * (0.18 + 0.36 * (0.5 + 0.5 * sin(uTime * 1.5 + aPhase * 12.0)));
  gl_Position = projectionMatrix * mv;
}
`;

const FINE_SNOW_FRAG = `
uniform vec3 uColor;
varying float vAlpha;

void main() {
  vec2 uv = gl_PointCoord - vec2(0.5);
  float d = length(uv);
  if (d > 0.5) discard;
  float glow = exp(-d * d * 12.0);
  gl_FragColor = vec4(uColor, glow * vAlpha);
}
`;

const METEOR_RIBBON_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const METEOR_RIBBON_FRAG = `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
varying vec2 vUv;

void main() {
  // vUv.x: 0 = 流星头部, 1 = 流星尾端; vUv.y: 0..1 跨丝带宽度
  float across = (vUv.y - 0.5) * 2.0;
  float coreBand = exp(-across * across * 11.0);
  float haloBand = exp(-across * across * 3.2) * 0.42;

  float lengthFade = pow(max(1.0 - vUv.x, 0.0001), 2.15);
  float headTip = smoothstep(0.0, 0.04, vUv.x);
  float plasmaShimmer = 0.86 + 0.14 * sin(vUv.x * 26.0 - uTime * 24.0);

  vec3 hotHead = vec3(1.0, 0.99, 0.96);
  vec3 col = mix(hotHead, uColor, smoothstep(0.0, 0.45, vUv.x));
  float energy = (coreBand * 1.35 + haloBand) * lengthFade * (0.45 + 0.55 * headTip) * plasmaShimmer;
  float alpha = clamp(energy * uOpacity, 0.0, 1.0);
  gl_FragColor = vec4(col * (1.0 + coreBand * 0.7), alpha);
}
`;

const METEOR_SPARK_VERT = `
attribute float aFrac;
uniform float uPixelRatio;
uniform float uOpacity;
varying float vAlpha;

void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float dist = max(-mv.z, 2.0);
  float sz = mix(42.0, 12.0, aFrac);
  gl_PointSize = clamp((sz * uPixelRatio) / dist, 1.2, 8.0 * uPixelRatio);
  vAlpha = (1.0 - aFrac) * uOpacity;
  gl_Position = projectionMatrix * mv;
}
`;

const METEOR_SPARK_FRAG = `
uniform vec3 uColor;
varying float vAlpha;

void main() {
  vec2 uv = gl_PointCoord - vec2(0.5);
  float d = length(uv);
  if (d > 0.5) discard;
  float g = exp(-d * d * 20.0);
  gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.5), g * vAlpha);
}
`;

/**
 * 离屏绘制精细六角冰晶雪花纹理（带分枝冰晶与微柔光核）
 */
function createSnowflakeTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size / 2;

  ctx.clearRect(0, 0, size, size);

  // 轻微柔雾核
  const centerGlow = ctx.createRadialGradient(half, half, 0, half, half, half * 0.62);
  centerGlow.addColorStop(0, 'rgba(255, 255, 255, 0.75)');
  centerGlow.addColorStop(0.35, 'rgba(235, 245, 255, 0.28)');
  centerGlow.addColorStop(1, 'rgba(220, 238, 255, 0)');
  ctx.fillStyle = centerGlow;
  ctx.fillRect(0, 0, size, size);

  // 6 瓣对称冰晶分支
  ctx.save();
  ctx.translate(half, half);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.lineCap = 'round';
  ctx.shadowColor = 'rgba(205, 232, 255, 0.65)';
  ctx.shadowBlur = 4;

  for (let i = 0; i < 6; i += 1) {
    ctx.rotate(Math.PI / 3);

    // 主枝干
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -48);
    ctx.stroke();

    // 第一对侧枝
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    ctx.moveTo(0, -21);
    ctx.lineTo(-12, -32);
    ctx.moveTo(0, -21);
    ctx.lineTo(12, -32);
    ctx.stroke();

    // 第二对侧枝
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(0, -35);
    ctx.lineTo(-8, -43);
    ctx.moveTo(0, -35);
    ctx.lineTo(8, -43);
    ctx.stroke();
  }

  // 中心六边形微环
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (let i = 0; i <= 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    const x = Math.cos(a) * 10;
    const y = Math.sin(a) * 10;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMeteorHeadTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size / 2;

  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.12, 'rgba(255, 250, 240, 0.85)');
  grad.addColorStop(0.32, 'rgba(225, 240, 255, 0.22)');
  grad.addColorStop(0.65, 'rgba(210, 232, 255, 0)');
  grad.addColorStop(1, 'rgba(210, 232, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // 锐利十字星芒
  const drawRay = (angle: number, len: number, width: number, alpha: number) => {
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(angle);
    const rg = ctx.createLinearGradient(-len, 0, len, 0);
    rg.addColorStop(0, 'rgba(255,255,255,0)');
    rg.addColorStop(0.45, `rgba(255,255,255,${alpha * 0.7})`);
    rg.addColorStop(0.5, `rgba(255,255,255,${alpha})`);
    rg.addColorStop(0.55, `rgba(255,255,255,${alpha * 0.7})`);
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(-len, -width / 2, len * 2, width);
    ctx.restore();
  };
  drawRay(0, half * 0.9, 3, 0.95);
  drawRay(Math.PI / 2, half * 0.9, 3, 0.95);
  drawRay(Math.PI / 4, half * 0.5, 2, 0.55);
  drawRay(-Math.PI / 4, half * 0.5, 2, 0.55);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildRibbonGeometry(segments: number): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const vertCount = segments * 2;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  for (let i = 0; i < segments; i += 1) {
    const frac = i / (segments - 1);
    uvs[i * 4] = frac;
    uvs[i * 4 + 1] = 0;
    uvs[i * 4 + 2] = frac;
    uvs[i * 4 + 3] = 1;

    if (i < segments - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

export class Atmosphere {
  readonly group = new THREE.Group();
  private readonly crystalSnow: THREE.Points;
  private readonly crystalSnowMat: THREE.ShaderMaterial;
  private readonly snowflakeTexture: THREE.CanvasTexture;

  private readonly fineSnow: THREE.Points;
  private readonly fineSnowMat: THREE.ShaderMaterial;

  private readonly meteors: MeteorSlot[] = [];
  private readonly headTexture: THREE.CanvasTexture;
  private readonly targetSnowColor = new THREE.Color();
  private readonly targetMeteorColor = new THREE.Color();

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpPrev = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpToCam = new THREE.Vector3();
  private readonly tmpSide = new THREE.Vector3();

  constructor(tier: PerformanceTier, theme: ThemeConfig, pixelRatio: number) {
    // 1. 前景与中景：精致六角旋转冰晶飘雪（清晰可见的漫天雪花下落）
    this.snowflakeTexture = createSnowflakeTexture();
    const crystalCount = tier.isMobile ? 220 : 460;
    const cPos = new Float32Array(crystalCount * 3);
    const cSizes = new Float32Array(crystalCount);
    const cPhases = new Float32Array(crystalCount);
    const cSpeeds = new Float32Array(crystalCount);
    const cSpins = new Float32Array(crystalCount);

    for (let i = 0; i < crystalCount; i += 1) {
      cPos[i * 3] = (Math.random() - 0.5) * 38;
      cPos[i * 3 + 1] = (Math.random() - 0.5) * 34;
      cPos[i * 3 + 2] = (Math.random() - 0.5) * 34;
      cSizes[i] = 115 + Math.random() * 175;
      cPhases[i] = Math.random();
      cSpeeds[i] = 1.25 + Math.random() * 1.45;
      cSpins[i] = (Math.random() < 0.5 ? -1 : 1) * (0.45 + Math.random() * 1.15);
    }

    const crystalGeo = new THREE.BufferGeometry();
    crystalGeo.setAttribute('position', new THREE.BufferAttribute(cPos, 3));
    crystalGeo.setAttribute('aSize', new THREE.BufferAttribute(cSizes, 1));
    crystalGeo.setAttribute('aPhase', new THREE.BufferAttribute(cPhases, 1));
    crystalGeo.setAttribute('aSpeed', new THREE.BufferAttribute(cSpeeds, 1));
    crystalGeo.setAttribute('aSpin', new THREE.BufferAttribute(cSpins, 1));

    this.crystalSnowMat = new THREE.ShaderMaterial({
      vertexShader: CRYSTAL_SNOW_VERT,
      fragmentShader: CRYSTAL_SNOW_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: pixelRatio },
        uMap: { value: this.snowflakeTexture },
        uColor: { value: new THREE.Color(theme.snowColor) },
      },
    });
    this.crystalSnow = new THREE.Points(crystalGeo, this.crystalSnowMat);
    this.crystalSnow.frustumCulled = false;
    this.group.add(this.crystalSnow);

    // 2. 远景绵密微雪颗粒
    const fineCount = Math.round(tier.snowParticles * 0.72);
    const fPos = new Float32Array(fineCount * 3);
    const fSizes = new Float32Array(fineCount);
    const fPhases = new Float32Array(fineCount);

    for (let i = 0; i < fineCount; i += 1) {
      fPos[i * 3] = (Math.random() - 0.5) * 46;
      fPos[i * 3 + 1] = (Math.random() - 0.5) * 36;
      fPos[i * 3 + 2] = (Math.random() - 0.5) * 44;
      fSizes[i] = 16 + Math.random() * 28;
      fPhases[i] = Math.random();
    }

    const fineGeo = new THREE.BufferGeometry();
    fineGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
    fineGeo.setAttribute('aSize', new THREE.BufferAttribute(fSizes, 1));
    fineGeo.setAttribute('aPhase', new THREE.BufferAttribute(fPhases, 1));

    this.fineSnowMat = new THREE.ShaderMaterial({
      vertexShader: FINE_SNOW_VERT,
      fragmentShader: FINE_SNOW_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: pixelRatio },
        uColor: { value: new THREE.Color(theme.snowColor) },
      },
    });
    this.fineSnow = new THREE.Points(fineGeo, this.fineSnowMat);
    this.fineSnow.frustumCulled = false;
    this.group.add(this.fineSnow);

    // 3. 电影级流星池（4 槽位错峰下落：渐变发光丝带 + 十字星芒头 + 尾迹余烬）
    this.headTexture = createMeteorHeadTexture();
    const initialCooldowns = [0.6, 2.2, 4.1, 6.2];

    for (let m = 0; m < 4; m += 1) {
      const ribbonGeo = buildRibbonGeometry(METEOR_SEGMENTS);
      const ribbonMat = new THREE.ShaderMaterial({
        vertexShader: METEOR_RIBBON_VERT,
        fragmentShader: METEOR_RIBBON_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uColor: { value: new THREE.Color(theme.meteorColor) },
          uOpacity: { value: 0 },
          uTime: { value: 0 },
        },
      });
      const ribbon = new THREE.Mesh(ribbonGeo, ribbonMat);
      ribbon.frustumCulled = false;

      const headMat = new THREE.SpriteMaterial({
        map: this.headTexture,
        color: new THREE.Color(theme.meteorColor),
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const head = new THREE.Sprite(headMat);
      head.scale.set(1.35, 1.35, 1);

      const sparkGeo = new THREE.BufferGeometry();
      const sparkPos = new Float32Array(METEOR_SPARKS * 3);
      const sparkFrac = new Float32Array(METEOR_SPARKS);
      for (let s = 0; s < METEOR_SPARKS; s += 1) {
        sparkFrac[s] = (s + 0.5) / METEOR_SPARKS;
      }
      sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
      sparkGeo.setAttribute('aFrac', new THREE.BufferAttribute(sparkFrac, 1));

      const sparksMat = new THREE.ShaderMaterial({
        vertexShader: METEOR_SPARK_VERT,
        fragmentShader: METEOR_SPARK_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uPixelRatio: { value: pixelRatio },
          uOpacity: { value: 0 },
          uColor: { value: new THREE.Color(theme.meteorColor) },
        },
      });
      const sparks = new THREE.Points(sparkGeo, sparksMat);
      sparks.frustumCulled = false;

      this.group.add(ribbon);
      this.group.add(head);
      this.group.add(sparks);

      this.meteors.push({
        ribbon,
        ribbonMat,
        head,
        sparks,
        sparksMat,
        active: false,
        age: 0,
        duration: 1.35,
        start: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        gravity: 2.6,
        trailTimeSpan: 0.42,
        headWidth: 0.14,
        cooldown: initialCooldowns[m],
      });
    }

    this.applyTheme(theme, true);
  }

  setPixelRatio(pixelRatio: number): void {
    this.crystalSnowMat.uniforms.uPixelRatio.value = pixelRatio;
    this.fineSnowMat.uniforms.uPixelRatio.value = pixelRatio;
    for (const slot of this.meteors) {
      slot.sparksMat.uniforms.uPixelRatio.value = pixelRatio;
    }
  }

  applyTheme(theme: ThemeConfig, immediate = false): void {
    this.targetSnowColor.set(theme.snowColor);
    this.targetMeteorColor.set(theme.meteorColor);
    if (immediate) {
      (this.crystalSnowMat.uniforms.uColor.value as THREE.Color).copy(this.targetSnowColor);
      (this.fineSnowMat.uniforms.uColor.value as THREE.Color).copy(this.targetSnowColor);
      for (const m of this.meteors) {
        (m.ribbonMat.uniforms.uColor.value as THREE.Color).copy(this.targetMeteorColor);
        (m.sparksMat.uniforms.uColor.value as THREE.Color).copy(this.targetMeteorColor);
        m.head.material.color.copy(this.targetMeteorColor);
      }
    }
  }

  private sampleMeteorPoint(slot: MeteorSlot, t: number, out: THREE.Vector3): THREE.Vector3 {
    const clamped = Math.max(0, t);
    out.set(
      slot.start.x + slot.velocity.x * clamped,
      slot.start.y + slot.velocity.y * clamped - 0.5 * slot.gravity * clamped * clamped,
      slot.start.z + slot.velocity.z * clamped,
    );
    return out;
  }

  private spawnMeteor(slot: MeteorSlot): void {
    const fromRight = Math.random() < 0.72;
    const startX = fromRight ? 9 + Math.random() * 11 : -(9 + Math.random() * 11);
    const startY = 8.2 + Math.random() * 6.2;
    const startZ = -(3.5 + Math.random() * 10);

    slot.start.set(startX, startY, startZ);
    const speed = 13.5 + Math.random() * 5.5;
    const dir = new THREE.Vector3(
      fromRight ? -(0.84 + Math.random() * 0.2) : 0.84 + Math.random() * 0.2,
      -(0.46 + Math.random() * 0.22),
      (Math.random() - 0.5) * 0.16,
    ).normalize();

    slot.velocity.copy(dir).multiplyScalar(speed);
    slot.gravity = 2.1 + Math.random() * 1.4;
    slot.trailTimeSpan = 0.36 + Math.random() * 0.18;
    slot.headWidth = 0.12 + Math.random() * 0.06;
    slot.duration = 1.05 + Math.random() * 0.55;
    slot.age = 0;
    slot.active = true;
  }

  update(elapsed: number, dt: number, camera: THREE.Camera): void {
    this.crystalSnowMat.uniforms.uTime.value = elapsed;
    this.fineSnowMat.uniforms.uTime.value = elapsed;

    const colorLerp = 1 - Math.exp(-dt * 1.4);
    (this.crystalSnowMat.uniforms.uColor.value as THREE.Color).lerp(
      this.targetSnowColor,
      colorLerp,
    );
    (this.fineSnowMat.uniforms.uColor.value as THREE.Color).lerp(this.targetSnowColor, colorLerp);

    for (const slot of this.meteors) {
      if (!slot.active) {
        slot.cooldown -= dt;
        if (slot.cooldown <= 0) {
          this.spawnMeteor(slot);
        }
        continue;
      }

      slot.age += dt;
      const progress = slot.age / slot.duration;
      if (progress >= 1) {
        slot.active = false;
        slot.cooldown = 2.2 + Math.random() * 3.4;
        slot.ribbonMat.uniforms.uOpacity.value = 0;
        slot.sparksMat.uniforms.uOpacity.value = 0;
        slot.head.material.opacity = 0;
        continue;
      }

      // 流畅淡入淡出包络（亮入缓熄）
      const fadeIn = Math.min(1, progress / 0.16);
      const fadeOut = Math.pow(Math.max(0, 1 - Math.max(0, (progress - 0.32) / 0.68)), 1.35);
      const envelope = fadeIn * fadeOut;

      // 更新丝带顶点（动态朝向相机，呈现立体锥形光带）
      const posAttr = slot.ribbon.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < METEOR_SEGMENTS; i += 1) {
        const frac = i / (METEOR_SEGMENTS - 1);
        const t = slot.age - frac * slot.trailTimeSpan;
        this.sampleMeteorPoint(slot, t, this.tmpPos);
        this.sampleMeteorPoint(slot, t - 0.025, this.tmpPrev);

        this.tmpDir.subVectors(this.tmpPos, this.tmpPrev);
        if (this.tmpDir.lengthSq() < 1e-6) {
          this.tmpDir.copy(slot.velocity);
        }
        this.tmpDir.normalize();

        this.tmpToCam.subVectors(camera.position, this.tmpPos).normalize();
        this.tmpSide.crossVectors(this.tmpDir, this.tmpToCam);
        if (this.tmpSide.lengthSq() < 1e-5) {
          this.tmpSide.set(0, 1, 0);
        } else {
          this.tmpSide.normalize();
        }

        const halfW = slot.headWidth * Math.pow(1 - frac, 1.45) * (0.65 + 0.35 * envelope);
        const vIdx = i * 2;
        posAttr.setXYZ(
          vIdx,
          this.tmpPos.x + this.tmpSide.x * halfW,
          this.tmpPos.y + this.tmpSide.y * halfW,
          this.tmpPos.z + this.tmpSide.z * halfW,
        );
        posAttr.setXYZ(
          vIdx + 1,
          this.tmpPos.x - this.tmpSide.x * halfW,
          this.tmpPos.y - this.tmpSide.y * halfW,
          this.tmpPos.z - this.tmpSide.z * halfW,
        );
      }
      posAttr.needsUpdate = true;

      // 更新尾迹余烬火花
      const sparkAttr = slot.sparks.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let s = 0; s < METEOR_SPARKS; s += 1) {
        const frac = (s + 0.35) / METEOR_SPARKS;
        const t = slot.age - frac * slot.trailTimeSpan * 1.15;
        this.sampleMeteorPoint(slot, t, this.tmpPos);
        const scatter = frac * 0.28;
        const jitterX = Math.sin(s * 12.7 + elapsed * 9.0) * scatter;
        const jitterY = Math.cos(s * 8.3 + elapsed * 7.5) * scatter;
        sparkAttr.setXYZ(s, this.tmpPos.x + jitterX, this.tmpPos.y + jitterY, this.tmpPos.z);
      }
      sparkAttr.needsUpdate = true;

      // 更新流星主光核
      this.sampleMeteorPoint(slot, slot.age, this.tmpPos);
      slot.head.position.copy(this.tmpPos);
      const headScale = (1.05 + 0.55 * envelope) * (slot.headWidth / 0.14);
      slot.head.scale.set(headScale, headScale, 1);

      (slot.ribbonMat.uniforms.uColor.value as THREE.Color).lerp(
        this.targetMeteorColor,
        colorLerp,
      );
      (slot.sparksMat.uniforms.uColor.value as THREE.Color).lerp(
        this.targetMeteorColor,
        colorLerp,
      );
      slot.head.material.color.lerp(this.targetMeteorColor, colorLerp);

      slot.ribbonMat.uniforms.uTime.value = elapsed;
      slot.ribbonMat.uniforms.uOpacity.value = envelope * 0.96;
      slot.sparksMat.uniforms.uOpacity.value = envelope * 0.82;
      slot.head.material.opacity = envelope * 0.95;
    }
  }

  dispose(): void {
    this.crystalSnow.geometry.dispose();
    this.crystalSnowMat.dispose();
    this.snowflakeTexture.dispose();
    this.fineSnow.geometry.dispose();
    this.fineSnowMat.dispose();
    this.headTexture.dispose();
    for (const slot of this.meteors) {
      slot.ribbon.geometry.dispose();
      slot.ribbonMat.dispose();
      slot.head.material.dispose();
      slot.sparks.geometry.dispose();
      slot.sparksMat.dispose();
    }
  }
}
