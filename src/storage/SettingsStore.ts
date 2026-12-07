import {
  DEFAULT_SETTINGS,
  LEGACY_DEFAULT_BLESSING,
  type UserSettings,
} from '../config/defaults';
import { getThemeById } from '../config/themes';

const STORAGE_KEY = 'christmas-tree-3d:settings:v1';

export class SettingsStore {
  load(): UserSettings {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      const parsed = JSON.parse(raw) as Partial<UserSettings>;
      const rawBlessing =
        typeof parsed.blessing === 'string' && parsed.blessing.trim()
          ? parsed.blessing.slice(0, 80)
          : DEFAULT_SETTINGS.blessing;
      // 自动迁移旧版默认文案，确保已有本地缓存也能无缝切换为新文案
      const blessing =
        rawBlessing === LEGACY_DEFAULT_BLESSING ? DEFAULT_SETTINGS.blessing : rawBlessing;

      return {
        themeId: getThemeById(parsed.themeId ?? DEFAULT_SETTINGS.themeId).id,
        titleLine1:
          typeof parsed.titleLine1 === 'string' && parsed.titleLine1.trim()
            ? parsed.titleLine1.slice(0, 24)
            : DEFAULT_SETTINGS.titleLine1,
        titleLine2:
          typeof parsed.titleLine2 === 'string' && parsed.titleLine2.trim()
            ? parsed.titleLine2.slice(0, 24)
            : DEFAULT_SETTINGS.titleLine2,
        blessing,
        wish:
          typeof parsed.wish === 'string' && parsed.wish.trim()
            ? parsed.wish.slice(0, 80)
            : DEFAULT_SETTINGS.wish,
      };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  save(settings: UserSettings): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // 忽略隐私模式或配额异常，保持内存态运行
    }
  }

  reset(): UserSettings {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // 忽略异常
    }
    return { ...DEFAULT_SETTINGS };
  }
}
