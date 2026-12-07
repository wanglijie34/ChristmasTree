import { PHOTO_LIMITS } from '../config/defaults';

export type MediaType = 'image' | 'video';

export interface StoredPhotoRecord {
  id: string;
  mediaType?: MediaType;
  caption: string;
  dateLabel: string;
  blob: Blob;
  posterBlob?: Blob;
  videoWidth?: number;
  videoHeight?: number;
  createdAt: number;
}

export interface PhotoCardData {
  id: string;
  mediaType: MediaType;
  caption: string;
  dateLabel: string;
  source: HTMLCanvasElement | HTMLImageElement | ImageBitmap;
  isDefault: boolean;
  previewUrl?: string;
  videoUrl?: string;
  videoWidth?: number;
  videoHeight?: number;
}

export interface MediaUploadSummary {
  addedImages: number;
  addedVideos: number;
  skippedCount: number;
  oversizedVideos: number;
}

interface PresetMemorySpec {
  id: string;
  mediaType: MediaType;
  caption: string;
  dateLabel: string;
  imageUrl: string; // 图片直链或视频封面图
  videoUrl?: string;
  videoWidth?: number;
  videoHeight?: number;
}

/**
 * 随项目静态部署的 8 份专属回忆（图片与视频），确保任意设备、任意浏览器每次打开均立即可见。
 */
const PRESET_MEMORIES: readonly PresetMemorySpec[] = [
  {
    id: 'preset-hello-kitty-video',
    mediaType: 'video',
    caption: '凯蒂猫与你',
    dateLabel: '12.08',
    imageUrl: './memories/hello-kitty-plush-poster.jpg',
    videoUrl: './memories/hello-kitty-plush.mp4',
    videoWidth: 720,
    videoHeight: 960,
  },
  {
    id: 'preset-fluffy-yellow-hood',
    mediaType: 'image',
    caption: '毛绒暖黄帽',
    dateLabel: '12.08',
    imageUrl: './memories/fluffy-yellow-hood.jpg',
  },
  {
    id: 'preset-winter-earmuffs',
    mediaType: 'image',
    caption: '软糯冬日耳罩',
    dateLabel: '12.08',
    imageUrl: './memories/winter-earmuffs.jpg',
  },
  {
    id: 'preset-sunlit-hand-in-hand',
    mediaType: 'image',
    caption: '暖阳牵手漫步',
    dateLabel: '12.08',
    imageUrl: './memories/sunlit-hand-in-hand.jpg',
  },
  {
    id: 'preset-beach-sand-wzx',
    mediaType: 'image',
    caption: '沙滩上的 WZX',
    dateLabel: '12.08',
    imageUrl: './memories/beach-sand-wzx-heart.jpg',
  },
  {
    id: 'preset-tiny-snowman',
    mediaType: 'image',
    caption: '掌心小雪人',
    dateLabel: '12.08',
    imageUrl: './memories/tiny-handheld-snowman.jpg',
  },
  {
    id: 'preset-snow-fur-hood',
    mediaType: 'image',
    caption: '白绒帽特写',
    dateLabel: '12.08',
    imageUrl: './memories/snow-fur-hood-portrait.jpg',
  },
  {
    id: 'preset-cozy-teddy-video',
    mediaType: 'video',
    caption: '毛绒小熊晚安',
    dateLabel: '12.08',
    imageUrl: './memories/cozy-teddy-bear-poster.jpg',
    videoUrl: './memories/cozy-teddy-bear.mp4',
    videoWidth: 608,
    videoHeight: 960,
  },
];

const DB_NAME = 'christmas-tree-3d-db';
const DB_VERSION = 1;
const STORE_NAME = 'photos';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function createFallbackCanvas(label: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, '#12182b');
  grad.addColorStop(1, '#261e38');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = 'rgba(255,250,240,0.75)';
  ctx.font = '24px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label, 256, 260);
  return c;
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`图片加载失败: ${url}`));
    img.src = url;
  });
}

async function compressImageFile(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    const minSide = Math.min(bitmap.width, bitmap.height);
    const sx = (bitmap.width - minSide) / 2;
    const sy = (bitmap.height - minSide) / 2;
    const targetSize = Math.min(PHOTO_LIMITS.maxImageEdge, minSide);

    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, sx, sy, minSide, minSide, 0, 0, targetSize, targetSize);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', PHOTO_LIMITS.jpegQuality),
    );
    if (!blob) {
      throw new Error('图片压缩失败');
    }
    return blob;
  } finally {
    bitmap.close();
  }
}

async function extractVideoPoster(
  file: Blob,
): Promise<{ posterBlob: Blob; width: number; height: number }> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('视频解码超时')), 10000);
      const cleanup = () => {
        window.clearTimeout(timer);
        video.removeEventListener('loadeddata', onLoaded);
        video.removeEventListener('error', onError);
      };
      const onLoaded = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error('不支持的视频编码格式'));
      };
      video.addEventListener('loadeddata', onLoaded);
      video.addEventListener('error', onError);
      video.load();
    });

    if (video.duration > 0.2) {
      await new Promise<void>((resolve) => {
        const onSeeked = () => {
          video.removeEventListener('seeked', onSeeked);
          resolve();
        };
        video.addEventListener('seeked', onSeeked);
        window.setTimeout(resolve, 600);
        try {
          video.currentTime = Math.min(0.15, video.duration * 0.1);
        } catch {
          resolve();
        }
      });
    }

    const vw = video.videoWidth || 512;
    const vh = video.videoHeight || 512;
    const minSide = Math.min(vw, vh);
    const sx = (vw - minSide) / 2;
    const sy = (vh - minSide) / 2;
    const targetSize = Math.min(512, minSide);

    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(video, sx, sy, minSide, minSide, 0, 0, targetSize, targetSize);

    const posterBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.84),
    );
    if (!posterBlob) {
      throw new Error('视频封面生成失败');
    }
    return { posterBlob, width: vw, height: vh };
  } finally {
    video.pause();
    video.src = '';
    URL.revokeObjectURL(url);
  }
}

export class PhotoStore {
  private objectUrls: string[] = [];

  private clearObjectUrls(): void {
    for (const url of this.objectUrls) {
      URL.revokeObjectURL(url);
    }
    this.objectUrls = [];
  }

  /**
   * 始终优先加载随站内置的 8 份专属照片与视频，保证任意设备每次打开皆可见；
   * 若本设备额外上传了本地媒体，则追加在内置回忆之后展示。
   */
  async loadCards(): Promise<PhotoCardData[]> {
    this.clearObjectUrls();

    // 1. 并行加载 8 份内置静态回忆
    const presetCards = await Promise.all(
      PRESET_MEMORIES.map(async (spec): Promise<PhotoCardData> => {
        let source: HTMLImageElement | HTMLCanvasElement;
        try {
          source = await loadImageElement(spec.imageUrl);
        } catch {
          source = createFallbackCanvas(spec.caption);
        }

        return {
          id: spec.id,
          mediaType: spec.mediaType,
          caption: spec.caption,
          dateLabel: spec.dateLabel,
          source,
          isDefault: true,
          previewUrl: spec.imageUrl,
          videoUrl: spec.videoUrl,
          videoWidth: spec.videoWidth,
          videoHeight: spec.videoHeight,
        };
      }),
    );

    // 2. 追加当前设备额外上传的 IndexedDB 媒体
    const userCards: PhotoCardData[] = [];
    try {
      const db = await openDb();
      const tx = db.transaction(STORE_NAME, 'readonly');
      const records = await txRequest<StoredPhotoRecord[]>(tx.objectStore(STORE_NAME).getAll());
      db.close();

      records.sort((a, b) => a.createdAt - b.createdAt);
      for (const rec of records) {
        const mediaType: MediaType = rec.mediaType ?? 'image';
        if (mediaType === 'video') {
          const videoUrl = URL.createObjectURL(rec.blob);
          this.objectUrls.push(videoUrl);

          let source: HTMLCanvasElement | ImageBitmap;
          let previewUrl: string | undefined;
          if (rec.posterBlob) {
            source = await createImageBitmap(rec.posterBlob);
            previewUrl = URL.createObjectURL(rec.posterBlob);
            this.objectUrls.push(previewUrl);
          } else {
            source = createFallbackCanvas(rec.caption);
            previewUrl = source.toDataURL('image/jpeg', 0.8);
          }

          userCards.push({
            id: rec.id,
            mediaType: 'video',
            caption: rec.caption,
            dateLabel: rec.dateLabel,
            source,
            isDefault: false,
            previewUrl,
            videoUrl,
            videoWidth: rec.videoWidth,
            videoHeight: rec.videoHeight,
          });
        } else {
          const bitmap = await createImageBitmap(rec.blob);
          const previewUrl = URL.createObjectURL(rec.blob);
          this.objectUrls.push(previewUrl);
          userCards.push({
            id: rec.id,
            mediaType: 'image',
            caption: rec.caption,
            dateLabel: rec.dateLabel,
            source: bitmap,
            isDefault: false,
            previewUrl,
          });
        }
      }
    } catch {
      // IndexedDB 不可用时保留内置回忆正常运行
    }

    return [...presetCards, ...userCards];
  }

  async addFiles(files: FileList | File[]): Promise<MediaUploadSummary> {
    const validFiles = Array.from(files).filter(
      (f) => f.type.startsWith('image/') || f.type.startsWith('video/'),
    );
    if (validFiles.length === 0) {
      return { addedImages: 0, addedVideos: 0, skippedCount: 0, oversizedVideos: 0 };
    }

    const db = await openDb();
    const existing = await txRequest<StoredPhotoRecord[]>(
      db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll(),
    );
    const maxExtra = Math.max(0, PHOTO_LIMITS.maxCount - PRESET_MEMORIES.length);
    let available = Math.max(0, maxExtra - existing.length);

    const now = new Date();
    const dateLabel = `${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`;
    const newRecords: StoredPhotoRecord[] = [];
    let addedImages = 0;
    let addedVideos = 0;
    let skippedCount = 0;
    let oversizedVideos = 0;

    for (let i = 0; i < validFiles.length; i += 1) {
      const file = validFiles[i];
      if (available <= 0) {
        skippedCount += 1;
        continue;
      }

      const rawName = file.name.replace(/\.[^.]+$/, '').slice(0, 14) || '冬日记忆';
      const id = `media-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`;

      if (file.type.startsWith('video/')) {
        if (file.size > PHOTO_LIMITS.maxVideoBytes) {
          oversizedVideos += 1;
          continue;
        }
        const { posterBlob, width, height } = await extractVideoPoster(file);
        newRecords.push({
          id,
          mediaType: 'video',
          caption: rawName,
          dateLabel,
          blob: file,
          posterBlob,
          videoWidth: width,
          videoHeight: height,
          createdAt: Date.now() + i,
        });
        addedVideos += 1;
        available -= 1;
      } else {
        const blob = await compressImageFile(file);
        newRecords.push({
          id,
          mediaType: 'image',
          caption: rawName,
          dateLabel,
          blob,
          createdAt: Date.now() + i,
        });
        addedImages += 1;
        available -= 1;
      }
    }

    if (newRecords.length > 0) {
      const writeTx = db.transaction(STORE_NAME, 'readwrite');
      const store = writeTx.objectStore(STORE_NAME);
      for (const rec of newRecords) {
        store.put(rec);
      }
      await new Promise<void>((resolve, reject) => {
        writeTx.oncomplete = () => resolve();
        writeTx.onerror = () => reject(writeTx.error);
      });
    }

    db.close();
    return { addedImages, addedVideos, skippedCount, oversizedVideos };
  }

  async updateCaption(id: string, caption: string): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const rec = await txRequest<StoredPhotoRecord | undefined>(store.get(id));
    if (rec) {
      rec.caption = caption.trim().slice(0, 18) || '冬日记忆';
      store.put(rec);
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }

  async deletePhoto(id: string): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }

  async clearUserPhotos(): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }

  dispose(): void {
    this.clearObjectUrls();
  }
}
