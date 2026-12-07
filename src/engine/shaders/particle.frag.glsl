varying vec3 vColor;
varying float vAlpha;
varying float vSparkle;

void main() {
  vec2 uv = gl_PointCoord - vec2(0.5);
  float d = length(uv);
  if (d > 0.5) discard;

  // 锐利星光核心 + 收敛外晕，避免大面积朦胧白雾
  float core = exp(-d * d * 28.0);
  float halo = exp(-d * d * 9.0) * 0.36;

  float crossRay = 0.0;
  if (vSparkle > 0.78) {
    float ax = abs(uv.x);
    float ay = abs(uv.y);
    float spikeH = exp(-ay * 30.0) * exp(-ax * 6.0);
    float spikeV = exp(-ax * 30.0) * exp(-ay * 6.0);
    crossRay = (spikeH + spikeV) * (vSparkle - 0.78) * 1.15;
  }

  float intensity = core + halo + crossRay;
  vec3 finalColor = vColor * (0.76 + core * 0.85 + crossRay * 0.55);
  float finalAlpha = clamp(intensity * vAlpha, 0.0, 0.92);

  gl_FragColor = vec4(finalColor, finalAlpha);
}
