attribute vec3 aGalaxyPos;
attribute float aSize;
attribute float aPhase;
attribute float aColorMix;
attribute float aLayer; // 0: tree, 1: ribbon, 2: ring, 3: star

uniform float uTime;
uniform float uMorph;
uniform float uPixelRatio;
uniform float uPointScale;
uniform vec3 uColor0;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec3 uRibbonColor;
uniform vec3 uRingColor;
uniform vec3 uStarColor;

varying vec3 vColor;
varying float vAlpha;
varying float vSparkle;

mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

vec3 samplePalette(float t) {
  float x = clamp(t, 0.0, 1.0) * 3.0;
  if (x < 1.0) return mix(uColor0, uColor1, x);
  if (x < 2.0) return mix(uColor1, uColor2, x - 1.0);
  return mix(uColor2, uColor3, x - 2.0);
}

void main() {
  // 每个粒子带轻微相位差，制造波浪式绽放与聚合层次
  float delay = fract(aPhase * 1.37) * 0.22;
  float localMorph = smoothstep(delay, 0.78 + delay, uMorph);

  vec3 treePos = position;
  vec3 galaxyPos = aGalaxyPos;

  // 圣诞树态下的层次动画
  if (aLayer > 1.5 && aLayer < 2.5) {
    // L3 底座同心光环旋转
    float dir = aColorMix > 0.5 ? 1.0 : -1.0;
    treePos.xz = rot2(uTime * 0.24 * dir) * treePos.xz;
  } else if (aLayer > 0.5 && aLayer < 1.5) {
    // L2 螺旋光带轻微脉动上浮
    treePos.xz = rot2(uTime * 0.16) * treePos.xz;
    treePos.y += sin(uTime * 1.4 + aPhase * 6.2831) * 0.05;
  } else if (aLayer > 2.5) {
    // L4 树顶八芒星呼吸自转
    treePos.xz = rot2(uTime * 0.45) * treePos.xz;
    float pulse = 1.0 + sin(uTime * 2.4 + aPhase * 6.2831) * 0.06;
    vec3 starCenter = vec3(0.0, 6.75, 0.0);
    treePos = starCenter + (treePos - starCenter) * pulse;
  } else {
    // L1 树体主星尘柔和呼吸微动
    float breathe = sin(uTime * 1.15 + aPhase * 6.2831) * 0.04;
    treePos.xz *= 1.0 + breathe * 0.22;
    treePos.y += breathe * 0.5;
  }

  // 星海态下的缓慢深空旋动
  float galaxySpin = uTime * (0.045 + 0.03 * fract(aPhase * 3.1));
  galaxyPos.xz = rot2(galaxySpin) * galaxyPos.xz;
  galaxyPos.y += sin(uTime * 0.65 + aPhase * 6.2831) * 0.16;

  // 插值过程中施加涡旋扭转，避免单调直线平移
  vec3 pos = mix(treePos, galaxyPos, localMorph);
  float swirl = sin(localMorph * 3.1415926) * (1.35 + aColorMix * 1.1);
  pos.xz = rot2(swirl) * pos.xz;

  // 颜色映射与动态流光闪烁（严格保持非负区间，杜绝 GLSL pow 产生 NaN 污染 Bloom）
  float twinkle = 0.5 + 0.5 * sin(uTime * (1.8 + fract(aPhase * 5.7) * 2.8) + aPhase * 18.0);
  float shimmerWave = 0.5 + 0.5 * sin(treePos.y * 0.9 - uTime * 2.1 + aPhase * 6.2831);
  float isHeroBead = step(60.0, aSize);

  vec3 baseColor;
  float alpha = 0.36;
  if (aLayer > 2.5) {
    baseColor = mix(uStarColor, vec3(1.0), 0.42 * twinkle);
    alpha = 0.56 + 0.32 * twinkle;
  } else if (aLayer > 1.5) {
    baseColor = mix(uRingColor, uColor0, 0.32 * twinkle);
    alpha = (0.46 + 0.24 * twinkle) * (1.0 - localMorph * 0.18);
  } else if (aLayer > 0.5) {
    baseColor = mix(uRibbonColor, uColor0, 0.28 * shimmerWave);
    alpha = 0.54 + 0.28 * shimmerWave;
  } else {
    float colorCursor = fract(aColorMix + shimmerWave * 0.08 * localMorph);
    baseColor = samplePalette(colorCursor);
    float sparkleHighlight = pow(max(twinkle, 0.0001), 3.0);
    baseColor = mix(baseColor, vec3(1.0, 0.98, 0.95), sparkleHighlight * 0.4);
    float morphBoost = mix(1.0, 1.35, localMorph);
    alpha = mix(0.22, 0.48, twinkle) * (1.0 + isHeroBead * 0.65) * morphBoost;
  }

  vColor = baseColor;
  vAlpha = clamp(alpha, 0.12, 0.9);
  vSparkle = twinkle * (isHeroBead > 0.5 || aLayer > 2.5 ? 1.18 : 0.82);

  vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
  float dist = max(-mvPosition.z, 1.5);
  float sizeBoost = mix(1.0, 1.25, localMorph);
  float twinkleScale = 0.84 + 0.32 * twinkle;
  gl_PointSize = clamp((aSize * uPointScale * sizeBoost * twinkleScale * uPixelRatio) / dist, 1.2, 18.0 * uPixelRatio);
  gl_Position = projectionMatrix * mvPosition;
}
