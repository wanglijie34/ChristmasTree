import { describe, expect, it } from 'vitest';
import {
  classifyHandPose,
  GestureStateMachine,
  selectPrimaryHand,
  type Point3D,
} from '../src/gesture/GestureClassifier';
import { projectExtractedHandToBox } from '../src/gesture/SkeletonOverlay';

function scaleAndTranslate(
  pts: Point3D[],
  scale = 1,
  dx = 0,
  dy = 0,
): Point3D[] {
  return pts.map((p) => ({
    x: 0.5 + (p.x - 0.5) * scale + dx,
    y: 0.5 + (p.y - 0.5) * scale + dy,
    z: (p.z ?? 0) * scale,
  }));
}

function makeOpenPalm(): Point3D[] {
  // 手腕在下 (0.5, 0.72), 掌心向上展开 (0.5, 0.52) -> palmSize = 0.20
  return [
    { x: 0.5, y: 0.72 }, // 0 WRIST
    { x: 0.42, y: 0.68 }, // 1 THUMB_CMC
    { x: 0.36, y: 0.62 }, // 2 THUMB_MCP
    { x: 0.31, y: 0.56 }, // 3 THUMB_IP
    { x: 0.26, y: 0.5 }, // 4 THUMB_TIP
    { x: 0.43, y: 0.53 }, // 5 INDEX_MCP
    { x: 0.41, y: 0.42 }, // 6 INDEX_PIP
    { x: 0.4, y: 0.34 }, // 7 INDEX_DIP
    { x: 0.39, y: 0.27 }, // 8 INDEX_TIP
    { x: 0.5, y: 0.52 }, // 9 MIDDLE_MCP
    { x: 0.5, y: 0.39 }, // 10 MIDDLE_PIP
    { x: 0.5, y: 0.31 }, // 11 MIDDLE_DIP
    { x: 0.5, y: 0.23 }, // 12 MIDDLE_TIP
    { x: 0.57, y: 0.54 }, // 13 RING_MCP
    { x: 0.58, y: 0.42 }, // 14 RING_PIP
    { x: 0.59, y: 0.34 }, // 15 RING_DIP
    { x: 0.6, y: 0.27 }, // 16 RING_TIP
    { x: 0.63, y: 0.58 }, // 17 PINKY_MCP
    { x: 0.65, y: 0.48 }, // 18 PINKY_PIP
    { x: 0.67, y: 0.41 }, // 19 PINKY_DIP
    { x: 0.69, y: 0.34 }, // 20 PINKY_TIP
  ];
}

function makeFist(): Point3D[] {
  // 紧握拳，大拇指紧贴食指外侧（测试不会误判为 PINCH）
  return [
    { x: 0.5, y: 0.72 }, // 0 WRIST
    { x: 0.43, y: 0.68 }, // 1
    { x: 0.39, y: 0.61 }, // 2
    { x: 0.42, y: 0.56 }, // 3
    { x: 0.45, y: 0.57 }, // 4 THUMB_TIP（贴近食指指尖）
    { x: 0.44, y: 0.54 }, // 5 INDEX_MCP
    { x: 0.44, y: 0.51 }, // 6 INDEX_PIP
    { x: 0.45, y: 0.56 }, // 7 INDEX_DIP
    { x: 0.46, y: 0.6 }, // 8 INDEX_TIP（蜷缩入掌心）
    { x: 0.5, y: 0.52 }, // 9 MIDDLE_MCP
    { x: 0.5, y: 0.49 }, // 10
    { x: 0.5, y: 0.56 }, // 11
    { x: 0.5, y: 0.61 }, // 12 MIDDLE_TIP
    { x: 0.56, y: 0.54 }, // 13 RING_MCP
    { x: 0.56, y: 0.51 }, // 14
    { x: 0.55, y: 0.57 }, // 15
    { x: 0.55, y: 0.61 }, // 16 RING_TIP
    { x: 0.61, y: 0.58 }, // 17 PINKY_MCP
    { x: 0.61, y: 0.55 }, // 18
    { x: 0.59, y: 0.6 }, // 19
    { x: 0.59, y: 0.63 }, // 20 PINKY_TIP
  ];
}

function makePinch(): Point3D[] {
  // 经典 OK / 捏合手势：拇指与食指指尖相触，其余三指伸展
  const pts = makeOpenPalm();
  pts[3] = { x: 0.39, y: 0.52 };
  pts[4] = { x: 0.42, y: 0.45 }; // THUMB_TIP
  pts[6] = { x: 0.42, y: 0.44 };
  pts[7] = { x: 0.43, y: 0.45 };
  pts[8] = { x: 0.43, y: 0.46 }; // INDEX_TIP 与 THUMB_TIP 紧靠
  return pts;
}

describe('classifyHandPose', () => {
  it('准确识别张开五指、握拳与捏合三类手势', () => {
    expect(classifyHandPose(makeOpenPalm()).gesture).toBe('OPEN_PALM');
    expect(classifyHandPose(makeFist()).gesture).toBe('FIST');
    expect(classifyHandPose(makePinch()).gesture).toBe('PINCH');
  });

  it('手掌缩放 0.4 倍或 1.8 倍时仍保持识别尺度不变性', () => {
    expect(classifyHandPose(scaleAndTranslate(makeOpenPalm(), 0.4, 0.1, -0.1)).gesture).toBe(
      'OPEN_PALM',
    );
    expect(classifyHandPose(scaleAndTranslate(makeFist(), 1.8, -0.15, 0.05)).gesture).toBe('FIST');
    expect(classifyHandPose(scaleAndTranslate(makePinch(), 0.5, 0.2, 0.1)).gesture).toBe('PINCH');
  });
});

describe('GestureStateMachine', () => {
  it('需连续稳定指定帧数才切换状态，过滤单帧抖动', () => {
    const fsm = new GestureStateMachine({ holdFrames: 3 });

    // 2 帧 OPEN_PALM 尚不切换
    expect(fsm.update(makeOpenPalm()).stableGesture).toBe('NONE');
    expect(fsm.update(makeOpenPalm()).stableGesture).toBe('NONE');

    // 第 3 帧稳定生效
    const hit = fsm.update(makeOpenPalm());
    expect(hit.stableGesture).toBe('OPEN_PALM');
    expect(hit.gestureChanged).toBe(true);

    // 夹杂 1 帧 FIST 抖动不会误触发状态改变
    const glitch = fsm.update(makeFist());
    expect(glitch.stableGesture).toBe('OPEN_PALM');
    expect(glitch.gestureChanged).toBe(false);

    // 回到 OPEN_PALM 保持稳定
    expect(fsm.update(makeOpenPalm()).stableGesture).toBe('OPEN_PALM');
  });

  it('手掌平滑移动产生带死区与限幅的 deltaX/deltaY，丢失后重置防止跳变', () => {
    const fsm = new GestureStateMachine({ holdFrames: 1, moveDeadzone: 0.002 });
    const base = makeOpenPalm();
    const first = fsm.update(base);
    expect(first.deltaX).toBe(0);

    const movedRight = scaleAndTranslate(base, 1, 0.05, -0.02);
    const second = fsm.update(movedRight);
    expect(second.deltaX).toBeGreaterThan(0);
    expect(second.deltaY).toBeLessThan(0);

    // 丢失手部后再次出现，第一帧 delta 必须归零避免镜头瞬间抽搐
    for (let i = 0; i < 6; i += 1) {
      fsm.update(null);
    }
    const reenter = fsm.update(scaleAndTranslate(base, 1, -0.2, 0.2));
    expect(reenter.deltaX).toBe(0);
    expect(reenter.deltaY).toBe(0);
  });
});

describe('完整人像场景远景手势提取与主手择优', () => {
  it('16:9 完整人像画面中仅占 7% 的远景小手仍能准确分类并按等比放大居中重绘', () => {
    const aspect = 16 / 9;
    // 将真实手掌压缩到 16:9 归一化坐标系并缩小至远景人像比例（约占画面 7%）
    const distantPinch = makePinch().map((p) => ({
      x: 0.24 + ((p.x - 0.5) * 0.16) / aspect,
      y: 0.36 + (p.y - 0.5) * 0.16,
    }));

    expect(classifyHandPose(distantPinch, false, undefined, undefined, aspect).gesture).toBe('PINCH');

    const { points } = projectExtractedHandToBox(distantPinch, aspect, 176, 116, 14);
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const renderedW = Math.max(...xs) - Math.min(...xs);
    const renderedH = Math.max(...ys) - Math.min(...ys);
    const centerX = (Math.max(...xs) + Math.min(...xs)) / 2;

    // 远景小手被自动放大铺满手势框主要区域并居中，且未越界裁切
    expect(Math.max(renderedW, renderedH)).toBeGreaterThan(68);
    expect(centerX).toBeGreaterThan(75);
    expect(centerX).toBeLessThan(101);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(12);
    expect(Math.max(...xs)).toBeLessThanOrEqual(164);
  });

  it('人像同框出现垂放小手与前景抬手时，稳定锁定前景主动交互手', () => {
    const aspect = 16 / 9;
    const restingSmallHand = scaleAndTranslate(makeFist(), 0.25, -0.28, 0.34);
    const raisedActiveHand = scaleAndTranslate(makeOpenPalm(), 0.55, 0.15, -0.1);

    const chosen = selectPrimaryHand([restingSmallHand, raisedActiveHand], null, aspect);
    expect(chosen).toBe(raisedActiveHand);
  });
});
