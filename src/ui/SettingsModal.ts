import { PHOTO_LIMITS } from '../config/defaults';
import { THEMES, type ThemeId } from '../config/themes';
import type { PhotoCardData } from '../storage/PhotoStore';

export interface SettingsModalCallbacks {
  onSelectTheme: (id: ThemeId) => void;
  onUploadPhotos: (files: FileList) => Promise<void>;
  onUpdatePhotoCaption: (id: string, caption: string) => Promise<void>;
  onDeletePhoto: (id: string) => Promise<void>;
  onResetPhotos: () => Promise<void>;
  onUploadAudio: (file: File) => Promise<void>;
  onResetAudio: () => void;
}

export class SettingsModal {
  private readonly backdrop = document.getElementById('settings-backdrop')!;
  private readonly closeBtn = document.getElementById('modal-close')!;
  private readonly themeGrid = document.getElementById('modal-theme-grid')!;
  private readonly photoGrid = document.getElementById('modal-photo-grid')!;
  private readonly photoCountBadge = document.getElementById('photo-count-badge')!;
  private readonly photoInput = document.getElementById('photo-file-input') as HTMLInputElement;
  private readonly resetPhotosBtn = document.getElementById('btn-reset-photos')!;

  private readonly audioBadge = document.getElementById('audio-track-badge')!;
  private readonly audioInput = document.getElementById('audio-file-input') as HTMLInputElement;
  private readonly resetAudioBtn = document.getElementById('btn-reset-audio')!;

  private readonly callbacks: SettingsModalCallbacks;
  private openState = false;

  constructor(callbacks: SettingsModalCallbacks) {
    this.callbacks = callbacks;

    this.closeBtn.addEventListener('click', () => this.close());
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.close();
    });

    this.photoInput.addEventListener('change', () => {
      if (this.photoInput.files && this.photoInput.files.length > 0) {
        void this.callbacks.onUploadPhotos(this.photoInput.files).finally(() => {
          this.photoInput.value = '';
        });
      }
    });

    this.resetPhotosBtn.addEventListener('click', () => {
      void this.callbacks.onResetPhotos();
    });

    this.audioInput.addEventListener('change', () => {
      const file = this.audioInput.files?.[0];
      if (file) {
        void this.callbacks.onUploadAudio(file).finally(() => {
          this.audioInput.value = '';
        });
      }
    });

    this.resetAudioBtn.addEventListener('click', () => {
      this.callbacks.onResetAudio();
    });
  }

  isOpen(): boolean {
    return this.openState;
  }

  open(): void {
    this.openState = true;
    this.backdrop.classList.remove('hidden');
    this.backdrop.setAttribute('aria-hidden', 'false');
  }

  close(): void {
    this.openState = false;
    this.backdrop.classList.add('hidden');
    this.backdrop.setAttribute('aria-hidden', 'true');
  }

  renderThemes(activeThemeId: ThemeId): void {
    this.themeGrid.innerHTML = '';
    for (const theme of THEMES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `theme-card${theme.id === activeThemeId ? ' active' : ''}`;
      btn.innerHTML = `
        <div>
          <div class="theme-card-name">${theme.name}</div>
          <div class="theme-card-sub">${theme.subtitle}</div>
        </div>
        <div class="swatch-dots">
          ${theme.swatchColors.map((c) => `<span style="background:${c}"></span>`).join('')}
        </div>
      `;
      btn.addEventListener('click', () => this.callbacks.onSelectTheme(theme.id));
      this.themeGrid.appendChild(btn);
    }
  }

  renderAudioTrack(label: string): void {
    this.audioBadge.textContent = label;
  }

  renderPhotos(cards: PhotoCardData[]): void {
    this.photoGrid.innerHTML = '';
    const extraCount = cards.filter((c) => !c.isDefault).length;
    this.photoCountBadge.textContent =
      extraCount > 0
        ? `共 ${cards.length} / ${PHOTO_LIMITS.maxCount} 条（含本地新增 ${extraCount} 条）`
        : `内置 ${cards.length} 份专属回忆`;

    for (const card of cards) {
      const wrap = document.createElement('div');
      wrap.className = 'photo-item';

      const img = document.createElement('img');
      img.className = 'photo-thumb';
      img.src = card.previewUrl ?? '';
      img.alt = card.caption;

      if (card.mediaType === 'video') {
        const badge = document.createElement('span');
        badge.className = 'photo-video-badge';
        badge.textContent = '▶ 视频';
        wrap.appendChild(badge);
      }

      wrap.appendChild(img);

      if (card.isDefault) {
        const titleEl = document.createElement('div');
        titleEl.className = 'photo-caption-readonly';
        titleEl.textContent = card.caption;
        wrap.appendChild(titleEl);
      } else {
        const captionInput = document.createElement('input');
        captionInput.className = 'photo-caption-input';
        captionInput.type = 'text';
        captionInput.maxLength = 18;
        captionInput.value = card.caption;
        captionInput.placeholder = '拍立得短句';
        captionInput.addEventListener('change', () => {
          void this.callbacks.onUpdatePhotoCaption(card.id, captionInput.value);
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'photo-delete-btn';
        delBtn.textContent = '✕';
        delBtn.title = card.mediaType === 'video' ? '删除这段视频' : '删除这张照片';
        delBtn.addEventListener('click', () => {
          void this.callbacks.onDeletePhoto(card.id);
        });

        wrap.appendChild(captionInput);
        wrap.appendChild(delBtn);
      }

      this.photoGrid.appendChild(wrap);
    }
  }
}
