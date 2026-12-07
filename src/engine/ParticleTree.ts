import * as THREE from 'three';
import type { PerformanceTier } from '../config/defaults';
import type { ThemeConfig } from '../config/themes';
import particleVert from './shaders/particle.vert.glsl?raw';
import particleFrag from './shaders/particle.frag.glsl?raw';

function createStarFlareTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;

  ctx.clearRect(0, 0, size, size);

  // 指数级柔和径向光晕（在半径 60% 内自然归零，杜绝圆形边界硬边）
  const rad = ctx.createRadialGradient(half, half, 0, half, half, half);
  rad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  rad.addColorStop(0.08, 'rgba(255, 250, 240, 0.82)');
  rad.addColorStop(0.2, 'rgba(255, 232, 196, 0.26)');
  rad.addColorStop(0.4, 'rgba(255, 224, 185, 0.05)');
  rad.addColorStop(0.68, 'rgba(255, 220, 180, 0)');
  rad.addColorStop(1, 'rgba(255, 220, 180, 0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, size, size);

  // 十字星芒射线（主射线 + 45 度次射线）
  const drawSpike = (angle: number, length: number, width: number, alpha: number) => {
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(angle);
    const grad = ctx.createLinearGradient(-length, 0, length, 0);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.45, `rgba(255,250,240,${alpha * 0.7})`);
    grad.addColorStop(0.5, `rgba(255,255,255,${alpha})`);
    grad.addColorStop(0.55, `rgba(255,250,240,${alpha * 0.7})`);
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(-length, -width / 2, length * 2, width);
    ctx.restore();
  };

  drawSpike(0, half * 0.96, 5, 0.92);
  drawSpike(Math.PI / 2, half * 0.96, 5, 0.92);
  drawSpike(Math.PI / 4, half * 0.58, 3, 0.55);
  drawSpike(-Math.PI / 4, half * 0.58, 3, 0.55);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class ParticleTree {
  readonly group = new THREE.Group();
  private readonly points: THREE.Points;
  private readonly material: THREE.ShaderMaterial;
  private readonly apexSprite: THREE.Sprite;
  private readonly coreSprite: THREE.Sprite;
  private readonly flareTexture: THREE.CanvasTexture;

  private currentMorph = 0;
  private targetMorph = 0;

  // 用于平滑过渡主题色的目标值
  private readonly targetColors = {
    c0: new THREE.Color(),
    c1: new THREE.Color(),
    c2: new THREE.Color(),
    c3: new THREE.Color(),
    ribbon: new THREE.Color(),
    ring: new THREE.Color(),
    star: new THREE.Color(),
  };

  constructor(tier: PerformanceTier, initialTheme: ThemeConfig, pixelRatio: number) {
    const total =
      tier.treeParticles + tier.ribbonParticles + tier.ringParticles + tier.starParticles;

    const positions = new Float32Array(total * 3);
    const galaxyPositions = new Float32Array(total * 3);
    const sizes = new Float32Array(total);
    const phases = new Float32Array(total);
    const colorMix = new Float32Array(total);
    const layers = new Float32Array(total);

    const treeBottomY = -5.45;
    const treeHeight = 12.1;
    const baseRadius = 4.35;
    let cursor = 0;

    // 辅助：生成带旋臂和中心爆发感的 3D 星海坐标（对齐视频星海炸裂视觉）
    const assignGalaxyCoord = (idx: number, armBias = 0, radiusMin = 2.0, radiusMax = 21.0) => {
      const i3 = idx * 3;
      const mode = Math.random();
      if (mode < 0.24) {
        // 中心高亮星云射线爆发核（呼应视频第 7 秒星海中心璀璨光束）
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const r = Math.pow(Math.random(), 1.8) * 9.5 + 0.4;
        galaxyPositions[i3] = r * Math.sin(phi) * Math.cos(theta);
        galaxyPositions[i3 + 1] = r * Math.cos(phi) * 0.78;
        galaxyPositions[i3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      } else if (mode < 0.72) {
        // 立体多旋臂银河散射
        const arms = 5;
        const arm = Math.floor(Math.random() * arms);
        const r = radiusMin + Math.pow(Math.random(), 0.72) * (radiusMax - radiusMin);
        const angle = (arm / arms) * Math.PI * 2 + r * 0.28 + armBias + (Math.random() - 0.5) * 0.9;
        const spreadY = (Math.random() - 0.5) * (4.5 + r * 0.62);
        galaxyPositions[i3] = Math.cos(angle) * r;
        galaxyPositions[i3 + 1] = spreadY;
        galaxyPositions[i3 + 2] = Math.sin(angle) * r;
      } else {
        // 全向深空星尘球壳
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const r = 6.5 + Math.pow(Math.random(), 0.55) * 18.5;
        galaxyPositions[i3] = r * Math.sin(phi) * Math.cos(theta);
        galaxyPositions[i3 + 1] = r * Math.cos(phi) * 0.85;
        galaxyPositions[i3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      }
    };

    // L1: 树体主星尘（松枝分层轮廓 + 体积内核 + 外围飘逸星尘）
    for (let i = 0; i < tier.treeParticles; i += 1) {
      const i3 = cursor * 3;
      const h = Math.pow(Math.random(), 0.76); // 底部略密集、顶部优雅收敛
      const y = treeBottomY + h * treeHeight;
      const coneR = baseRadius * Math.pow(1 - h, 0.94);

      // 分层松枝波浪轮廓
      const tierWave = 1.0 + 0.14 * Math.sin(h * Math.PI * 12.0) * (1 - h * 0.55);
      const angle = Math.random() * Math.PI * 2;

      const shellPick = Math.random();
      let radialFactor: number;
      let yOffset = 0;
      if (shellPick < 0.7) {
        // 外层主轮廓
        radialFactor = 0.76 + Math.pow(Math.random(), 0.5) * 0.3;
        yOffset = -0.18 * (radialFactor - 0.75);
      } else if (shellPick < 0.9) {
        // 内部发光核心，增强立体深度
        radialFactor = Math.random() * 0.75;
      } else {
        // 环绕树体外部的微尘光雾
        radialFactor = 1.05 + Math.pow(Math.random(), 1.6) * 0.72;
        yOffset = (Math.random() - 0.5) * 0.9;
      }

      const r = coneR * tierWave * radialFactor;
      positions[i3] = Math.cos(angle) * r;
      positions[i3 + 1] = y + yOffset;
      positions[i3 + 2] = Math.sin(angle) * r;

      assignGalaxyCoord(cursor, angle * 0.15);

      const isSparkleBead = Math.random() < 0.07;
      sizes[cursor] = isSparkleBead ? 64 + Math.random() * 48 : 18 + Math.random() * 28;
      phases[cursor] = Math.random();
      // 按高度与螺旋相位共同决定色带位置，避免极光主题变杂乱噪点
      colorMix[cursor] = (h * 0.62 + (angle / (Math.PI * 2)) * 0.28 + Math.random() * 0.1) % 1;
      layers[cursor] = 0;
      cursor += 1;
    }

    // L2: 双螺旋流光丝带（自底向上盘旋 4.5 圈）
    for (let i = 0; i < tier.ribbonParticles; i += 1) {
      const i3 = cursor * 3;
      const t = i / tier.ribbonParticles;
      const strand = i % 2;
      const turns = 4.6;
      const angle = t * Math.PI * 2 * turns + strand * Math.PI;
      const rBase = baseRadius * Math.pow(1 - t, 0.93) * 1.045;
      const jitterR = (Math.random() - 0.5) * 0.24;
      const jitterY = (Math.random() - 0.5) * 0.18;

      positions[i3] = Math.cos(angle) * (rBase + jitterR);
      positions[i3 + 1] = treeBottomY + t * treeHeight + jitterY;
      positions[i3 + 2] = Math.sin(angle) * (rBase + jitterR);

      assignGalaxyCoord(cursor, strand * Math.PI, 3.0, 18.0);

      sizes[cursor] = 28 + Math.random() * 32;
      phases[cursor] = t + Math.random() * 0.15;
      colorMix[cursor] = t;
      layers[cursor] = 1;
      cursor += 1;
    }

    // L3: 树底同心星轨光环（精准呼应视频底部发光圆环）
    for (let i = 0; i < tier.ringParticles; i += 1) {
      const i3 = cursor * 3;
      const outer = i % 3 === 0;
      const ringR = outer ? 5.35 : 4.45;
      const angle = (i / tier.ringParticles) * Math.PI * 2 * (outer ? 3 : 2) + Math.random() * 0.08;
      const radialNoise = (Math.random() - 0.5) * (outer ? 0.28 : 0.18);

      positions[i3] = Math.cos(angle) * (ringR + radialNoise);
      positions[i3 + 1] = treeBottomY - 0.08 + (Math.random() - 0.5) * 0.12;
      positions[i3 + 2] = Math.sin(angle) * (ringR + radialNoise);

      assignGalaxyCoord(cursor, 0.5, 8.0, 22.0);

      sizes[cursor] = outer ? 20 + Math.random() * 22 : 26 + Math.random() * 28;
      phases[cursor] = Math.random();
      colorMix[cursor] = outer ? 0.8 : 0.2;
      layers[cursor] = 2;
      cursor += 1;
    }

    // L4: 树顶八芒星核粒子团
    const starY = treeBottomY + treeHeight + 0.15;
    for (let i = 0; i < tier.starParticles; i += 1) {
      const i3 = cursor * 3;
      const rayIndex = i % 8;
      const isSpike = Math.random() < 0.72;
      let sx = 0;
      let sy = 0;
      let sz = 0;

      if (isSpike) {
        const dist = Math.pow(Math.random(), 1.55) * 1.38;
        const a = (rayIndex / 8) * Math.PI * 2;
        const tilt = (rayIndex % 2 === 0 ? 0.18 : -0.45) * (Math.random() - 0.5);
        sx = Math.cos(a) * dist;
        sy = Math.sin(a) * dist * 1.15;
        sz = Math.sin(a * 2.0 + tilt) * dist * 0.42;
      } else {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const r = Math.pow(Math.random(), 1.2) * 0.48;
        sx = r * Math.sin(phi) * Math.cos(theta);
        sy = r * Math.cos(phi);
        sz = r * Math.sin(phi) * Math.sin(theta);
      }

      positions[i3] = sx;
      positions[i3 + 1] = starY + sy;
      positions[i3 + 2] = sz;

      // 星海态下收敛为中心辉煌光核
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const gr = Math.pow(Math.random(), 1.7) * 3.8;
      galaxyPositions[i3] = gr * Math.sin(phi) * Math.cos(theta);
      galaxyPositions[i3 + 1] = gr * Math.cos(phi);
      galaxyPositions[i3 + 2] = gr * Math.sin(phi) * Math.sin(theta);

      sizes[cursor] = 34 + Math.random() * 44;
      phases[cursor] = Math.random();
      colorMix[cursor] = Math.random();
      layers[cursor] = 3;
      cursor += 1;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aGalaxyPos', new THREE.BufferAttribute(galaxyPositions, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geometry.setAttribute('aColorMix', new THREE.BufferAttribute(colorMix, 1));
    geometry.setAttribute('aLayer', new THREE.BufferAttribute(layers, 1));

    this.material = new THREE.ShaderMaterial({
      vertexShader: particleVert,
      fragmentShader: particleFrag,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uMorph: { value: 0 },
        uPixelRatio: { value: pixelRatio },
        uPointScale: { value: tier.isMobile ? 0.96 : 1.14 },
        uColor0: { value: new THREE.Color(initialTheme.treeColors[0]) },
        uColor1: { value: new THREE.Color(initialTheme.treeColors[1]) },
        uColor2: { value: new THREE.Color(initialTheme.treeColors[2]) },
        uColor3: { value: new THREE.Color(initialTheme.treeColors[3]) },
        uRibbonColor: { value: new THREE.Color(initialTheme.ribbonColor) },
        uRingColor: { value: new THREE.Color(initialTheme.ringColor) },
        uStarColor: { value: new THREE.Color(initialTheme.starColor) },
      },
    });

    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
    this.group.add(this.points);

    // 树顶主星芒辉光精灵
    this.flareTexture = createStarFlareTexture();
    const apexMat = new THREE.SpriteMaterial({
      map: this.flareTexture,
      color: new THREE.Color(initialTheme.starColor),
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.apexSprite = new THREE.Sprite(apexMat);
    this.apexSprite.position.set(0, starY, 0);
    this.apexSprite.scale.set(2.7, 2.7, 1);
    this.group.add(this.apexSprite);

    // 星海中心爆发核精灵（仅在星海态显现）
    const coreMat = new THREE.SpriteMaterial({
      map: this.flareTexture,
      color: new THREE.Color(initialTheme.starColor),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.coreSprite = new THREE.Sprite(coreMat);
    this.coreSprite.position.set(0, 0.2, 0);
    this.coreSprite.scale.set(4.2, 4.2, 1);
    this.group.add(this.coreSprite);

    this.applyTheme(initialTheme, true);
  }

  setTargetMorph(morph: number): void {
    this.targetMorph = Math.max(0, Math.min(1, morph));
  }

  getMorph(): number {
    return this.currentMorph;
  }

  getTargetMorph(): number {
    return this.targetMorph;
  }

  setPixelRatio(pixelRatio: number): void {
    this.material.uniforms.uPixelRatio.value = pixelRatio;
  }

  applyTheme(theme: ThemeConfig, immediate = false): void {
    this.targetColors.c0.set(theme.treeColors[0]);
    this.targetColors.c1.set(theme.treeColors[1]);
    this.targetColors.c2.set(theme.treeColors[2]);
    this.targetColors.c3.set(theme.treeColors[3]);
    this.targetColors.ribbon.set(theme.ribbonColor);
    this.targetColors.ring.set(theme.ringColor);
    this.targetColors.star.set(theme.starColor);

    if (immediate) {
      this.material.uniforms.uColor0.value.copy(this.targetColors.c0);
      this.material.uniforms.uColor1.value.copy(this.targetColors.c1);
      this.material.uniforms.uColor2.value.copy(this.targetColors.c2);
      this.material.uniforms.uColor3.value.copy(this.targetColors.c3);
      this.material.uniforms.uRibbonColor.value.copy(this.targetColors.ribbon);
      this.material.uniforms.uRingColor.value.copy(this.targetColors.ring);
      this.material.uniforms.uStarColor.value.copy(this.targetColors.star);
      this.apexSprite.material.color.copy(this.targetColors.star);
      this.coreSprite.material.color.copy(this.targetColors.star);
    }
  }

  update(elapsed: number, dt: number): void {
    // 阻尼插值实现丝滑 Morphing
    const lerpSpeed = 1 - Math.exp(-dt * 3.1);
    this.currentMorph += (this.targetMorph - this.currentMorph) * lerpSpeed;

    const u = this.material.uniforms;
    u.uTime.value = elapsed;
    u.uMorph.value = this.currentMorph;

    // 主题色超丝滑自动插值（约 3 秒自然渐变过渡，无跳变闪烁）
    const colorLerp = 1 - Math.exp(-dt * 1.15);
    (u.uColor0.value as THREE.Color).lerp(this.targetColors.c0, colorLerp);
    (u.uColor1.value as THREE.Color).lerp(this.targetColors.c1, colorLerp);
    (u.uColor2.value as THREE.Color).lerp(this.targetColors.c2, colorLerp);
    (u.uColor3.value as THREE.Color).lerp(this.targetColors.c3, colorLerp);
    (u.uRibbonColor.value as THREE.Color).lerp(this.targetColors.ribbon, colorLerp);
    (u.uRingColor.value as THREE.Color).lerp(this.targetColors.ring, colorLerp);
    (u.uStarColor.value as THREE.Color).lerp(this.targetColors.star, colorLerp);

    this.apexSprite.material.color.lerp(this.targetColors.star, colorLerp);
    this.coreSprite.material.color.lerp(this.targetColors.star, colorLerp);

    // 树顶星随 Morphing 淡出，星海核心淡入
    const pulse = 1 + Math.sin(elapsed * 2.6) * 0.08;
    const apexVisible = Math.max(0, 1 - this.currentMorph * 1.7);
    this.apexSprite.material.opacity = apexVisible * 0.88;
    this.apexSprite.scale.setScalar(3.15 * pulse * (0.65 + 0.35 * apexVisible));

    const coreVisible = Math.max(0, (this.currentMorph - 0.25) / 0.75);
    this.coreSprite.material.opacity = coreVisible * 0.52;
    this.coreSprite.scale.setScalar((4.4 + 1.6 * coreVisible) * (1 + Math.sin(elapsed * 1.9) * 0.07));
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.material.dispose();
    this.apexSprite.material.dispose();
    this.coreSprite.material.dispose();
    this.flareTexture.dispose();
  }
}
