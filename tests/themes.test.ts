import { describe, expect, it } from 'vitest';
import { getNextTheme, getThemeById, THEMES } from '../src/config/themes';

describe('themes', () => {
  it('默认主题为星尘银金且共有 4 套预设', () => {
    expect(THEMES).toHaveLength(4);
    expect(THEMES[0].id).toBe('stardust');
    expect(getThemeById('unknown').id).toBe('stardust');
  });

  it('循环切换能够遍历全部主题并回到起点', () => {
    let cur = THEMES[0];
    const visited = [cur.id];
    for (let i = 0; i < THEMES.length; i += 1) {
      cur = getNextTheme(cur.id);
      visited.push(cur.id);
    }
    expect(visited[0]).toBe(visited[THEMES.length]);
    expect(new Set(visited).size).toBe(THEMES.length);
  });
});
