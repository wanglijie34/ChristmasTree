export type ThemeId = 'stardust' | 'aurora' | 'crimson' | 'frost';

export interface ThemeConfig {
  id: ThemeId;
  name: string;
  subtitle: string;
  bgHex: string;
  accentCss: string;
  swatchColors: [string, string, string];
  treeColors: [string, string, string, string];
  ribbonColor: string;
  ringColor: string;
  starColor: string;
  snowColor: string;
  meteorColor: string;
  bloom: {
    strength: number;
    radius: number;
    threshold: number;
  };
}

export const THEMES: readonly ThemeConfig[] = [
  {
    id: 'stardust',
    name: '星尘银金',
    subtitle: '复刻原版 · 深空珍珠白与香槟金',
    bgHex: '#03040a',
    accentCss: '#e7c896',
    swatchColors: ['#fff8ee', '#e7c896', '#e8b8c8'],
    treeColors: ['#fff8ee', '#e7c896', '#e8b8c8', '#b8d0f2'],
    ribbonColor: '#ffe9b8',
    ringColor: '#dcd6e8',
    starColor: '#fff9eb',
    snowColor: '#e8eef8',
    meteorColor: '#f6f0ff',
    bloom: {
      strength: 0.62,
      radius: 0.44,
      threshold: 0.52,
    },
  },
  {
    id: 'aurora',
    name: '极光炫彩',
    subtitle: '冰青、极光紫与霓虹粉分层流光',
    bgHex: '#02050d',
    accentCss: '#72e6ff',
    swatchColors: ['#4ee4ff', '#a77bff', '#ff6ec7'],
    treeColors: ['#4ee4ff', '#a77bff', '#ff6ec7', '#ffe28a'],
    ribbonColor: '#ffd984',
    ringColor: '#69c9ff',
    starColor: '#fff4cf',
    snowColor: '#d7f1ff',
    meteorColor: '#9bf0ff',
    bloom: {
      strength: 0.56,
      radius: 0.4,
      threshold: 0.56,
    },
  },
  {
    id: 'crimson',
    name: '绯红暖冬',
    subtitle: '松针翡翠、暖金灯串与丝绒猩红',
    bgHex: '#090406',
    accentCss: '#ffd27d',
    swatchColors: ['#2fd18b', '#ffd27d', '#ff4d6d'],
    treeColors: ['#2fd18b', '#ffd27d', '#ff4d6d', '#fff6ec'],
    ribbonColor: '#ffcf70',
    ringColor: '#ffb578',
    starColor: '#fff2c2',
    snowColor: '#fff3e8',
    meteorColor: '#ffe0b5',
    bloom: {
      strength: 0.58,
      radius: 0.42,
      threshold: 0.54,
    },
  },
  {
    id: 'frost',
    name: '冰霜星蓝',
    subtitle: '冰晶蓝、钻石白与银紫星钻',
    bgHex: '#020612',
    accentCss: '#8cd0ff',
    swatchColors: ['#7cc6ff', '#f2f9ff', '#b6a4ff'],
    treeColors: ['#7cc6ff', '#f2f9ff', '#b6a4ff', '#3a7bff'],
    ribbonColor: '#d6eeff',
    ringColor: '#8cbfff',
    starColor: '#f5fbff',
    snowColor: '#dff2ff',
    meteorColor: '#b7e3ff',
    bloom: {
      strength: 0.6,
      radius: 0.44,
      threshold: 0.54,
    },
  },
] as const;

export function getThemeById(id: string): ThemeConfig {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

export function getNextTheme(currentId: ThemeId): ThemeConfig {
  const index = THEMES.findIndex((t) => t.id === currentId);
  return THEMES[(index + 1) % THEMES.length];
}
