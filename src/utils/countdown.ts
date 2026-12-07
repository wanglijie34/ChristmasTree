export interface ChristmasCountdown {
  daysRemaining: number;
  isChristmasDay: boolean;
  targetYear: number;
  label: string;
}

const MS_PER_DAY = 86_400_000;

/**
 * 基于本地日历年月日与 UTC 零点差值计算圣诞倒计时，避免夏令时（DST）跨天误差。
 */
export function getChristmasCountdown(now: Date = new Date()): ChristmasCountdown {
  const year = now.getFullYear();
  const month = now.getMonth(); // 0-indexed, 11 = December
  const day = now.getDate();

  if (month === 11 && day === 25) {
    return {
      daysRemaining: 0,
      isChristmasDay: true,
      targetYear: year,
      label: '12.25 Merry Christmas',
    };
  }

  const targetYear = month === 11 && day > 25 ? year + 1 : year;
  const todayUtc = Date.UTC(year, month, day);
  const targetUtc = Date.UTC(targetYear, 11, 25);
  const daysRemaining = Math.round((targetUtc - todayUtc) / MS_PER_DAY);

  return {
    daysRemaining,
    isChristmasDay: false,
    targetYear,
    label: `12.25 还有 ${daysRemaining} 天`,
  };
}
