import { describe, expect, it } from 'vitest';
import { getChristmasCountdown } from '../src/utils/countdown';

describe('getChristmasCountdown', () => {
  it('12 月 3 日返回距离圣诞节还有 22 天', () => {
    const res = getChristmasCountdown(new Date(2026, 11, 3, 22, 30, 0));
    expect(res.daysRemaining).toBe(22);
    expect(res.isChristmasDay).toBe(false);
    expect(res.targetYear).toBe(2026);
    expect(res.label).toBe('12.25 还有 22 天');
  });

  it('12 月 24 日返回 1 天', () => {
    const res = getChristmasCountdown(new Date(2026, 11, 24, 23, 59, 59));
    expect(res.daysRemaining).toBe(1);
    expect(res.isChristmasDay).toBe(false);
    expect(res.label).toBe('12.25 还有 1 天');
  });

  it('12 月 25 日当天返回圣诞节当天状态', () => {
    const res = getChristmasCountdown(new Date(2026, 11, 25, 0, 1, 0));
    expect(res.daysRemaining).toBe(0);
    expect(res.isChristmasDay).toBe(true);
    expect(res.label).toBe('12.25 Merry Christmas');
  });

  it('12 月 26 日自动滚动计算下一年圣诞节', () => {
    const res = getChristmasCountdown(new Date(2026, 11, 26, 10, 0, 0));
    expect(res.targetYear).toBe(2027);
    expect(res.daysRemaining).toBe(364);
    expect(res.isChristmasDay).toBe(false);
  });

  it('跨闰年 2027-12-26 到 2028-12-25 正确计入闰日（365 天）', () => {
    const res = getChristmasCountdown(new Date(2027, 11, 26, 12, 0, 0));
    expect(res.targetYear).toBe(2028);
    expect(res.daysRemaining).toBe(365);
  });
});
