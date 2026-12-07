import { PHOTO_LIMITS } from '../config/defaults';

export type MediaType = 'image' | 'video';

export interface StoredPhotoRecord {
  id: string;
  mediaType?: MediaType; // 兼容旧版未写该字段的纯图片记录
  caption: string;
  dateLabel: string;
  blob: Blob;
  posterBlob?: Blob; // 视频首帧高清封面，未放大时使用零解码开销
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

/**
 * 将上传图片等比中心裁切并压缩至最大边 <= 768px，防止高分辨率原图撑爆 WebGL 纹理显存。
 */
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

/**
 * 抽取上传视频的首帧正方形居中封面与原始尺寸，供静止态挂饰和相册缩略图使用。
 */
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

    // 尽量微跳至 0.1s 避开片头纯黑帧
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

function createVideoFallbackCanvas(): HTMLCanvasElement {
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
  ctx.beginPath();
  ctx.moveTo(222, 198);
  ctx.lineTo(318, 256);
  ctx.lineTo(222, 314);
  ctx.closePath();
  ctx.fill();
  return c;
}

interface DefaultArtSpec {
  id: string;
  caption: string;
  dateLabel: string;
  skyTop: string;
  skyBottom: string;
  accent: string;
  accent2: string;
  motif: 'cabin' | 'moon' | 'aurora' | 'cocoa' | 'wreath' | 'fireworks' | 'crystal' | 'sleigh';
}

const DEFAULT_ARTS: DefaultArtSpec[] = [
  {
    id: 'default-1',
    caption: '星夜雪屋',
    dateLabel: '12.25',
    skyTop: '#0d1b36',
    skyBottom: '#2d3f6b',
    accent: '#ffd89b',
    accent2: '#f4a261',
    motif: 'cabin',
  },
  {
    id: 'default-2',
    caption: '冬日极光',
    dateLabel: '12.24',
    skyTop: '#061326',
    skyBottom: '#103b54',
    accent: '#6fffe9',
    accent2: '#b388ff',
    motif: 'aurora',
  },
  {
    id: 'default-3',
    caption: '松林弯月',
    dateLabel: '12.21',
    skyTop: '#131129',
    skyBottom: '#3c2a4d',
    accent: '#ffe8b6',
    accent2: '#f5b8d1',
    motif: 'moon',
  },
  {
    id: 'default-4',
    caption: '暖冬可可',
    dateLabel: '12.18',
    skyTop: '#2b161b',
    skyBottom: '#5e2c35',
    accent: '#ffd08a',
    accent2: '#fff2de',
    motif: 'cocoa',
  },
  {
    id: 'default-5',
    caption: '雪夜烟花',
    dateLabel: '12.25',
    skyTop: '#0b1024',
    skyBottom: '#24224a',
    accent: '#ff8ec7',
    accent2: '#ffe291',
    motif: 'fireworks',
  },
  {
    id: 'default-6',
    caption: '鎏金花环',
    dateLabel: '12.22',
    skyTop: '#10211c',
    skyBottom: '#1f4238',
    accent: '#ffd27d',
    accent2: '#ff5d73',
    motif: 'wreath',
  },
  {
    id: 'default-7',
    caption: '冰晶星辰',
    dateLabel: '12.20',
    skyTop: '#091a32',
    skyBottom: '#1f4c7a',
    accent: '#d8f1ff',
    accent2: '#92c8ff',
    motif: 'crystal',
  },
  {
    id: 'default-8',
    caption: '午夜雪橇',
    dateLabel: '12.24',
    skyTop: '#0f1226',
    skyBottom: '#2c355c',
    accent: '#ffdf9e',
    accent2: '#c5d8ff',
    motif: 'sleigh',
  },
];

function drawDefaultArtwork(spec: DefaultArtSpec): HTMLCanvasElement {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 0, s);
  bg.addColorStop(0, spec.skyTop);
  bg.addColorStop(1, spec.skyBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, s, s);

  let seed = spec.id.charCodeAt(spec.id.length - 1) * 97;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 65; i += 1) {
    const x = rand() * s;
    const y = rand() * s * 0.72;
    const r = 0.8 + rand() * 2.1;
    ctx.fillStyle = `rgba(255, 250, 240, ${0.25 + rand() * 0.65})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  switch (spec.motif) {
    case 'aurora': {
      for (let b = 0; b < 3; b += 1) {
        ctx.save();
        const grad = ctx.createLinearGradient(0, 80 + b * 40, s, 260 + b * 30);
        grad.addColorStop(0, 'rgba(111,255,233,0)');
        grad.addColorStop(0.35, b % 2 === 0 ? 'rgba(111,255,233,0.45)' : 'rgba(179,136,255,0.42)');
        grad.addColorStop(0.7, 'rgba(255,140,210,0.32)');
        grad.addColorStop(1, 'rgba(111,255,233,0)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = 46 - b * 8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-20, 190 + b * 36);
        ctx.bezierCurveTo(140, 80 + b * 24, 340, 260 - b * 20, s + 20, 120 + b * 30);
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = '#091829';
      ctx.beginPath();
      ctx.moveTo(0, s);
      ctx.lineTo(0, 385);
      ctx.lineTo(135, 300);
      ctx.lineTo(240, 365);
      ctx.lineTo(375, 275);
      ctx.lineTo(s, 365);
      ctx.lineTo(s, s);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'cabin': {
      const moonGrad = ctx.createRadialGradient(360, 120, 10, 360, 120, 95);
      moonGrad.addColorStop(0, '#fff7e0');
      moonGrad.addColorStop(0.35, 'rgba(255,216,155,0.45)');
      moonGrad.addColorStop(1, 'rgba(255,216,155,0)');
      ctx.fillStyle = moonGrad;
      ctx.beginPath();
      ctx.arc(360, 120, 95, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#dce6f5';
      ctx.beginPath();
      ctx.moveTo(0, 375);
      ctx.quadraticCurveTo(250, 330, s, 385);
      ctx.lineTo(s, s);
      ctx.lineTo(0, s);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#2c2233';
      ctx.fillRect(175, 295, 150, 92);
      ctx.beginPath();
      ctx.moveTo(152, 300);
      ctx.lineTo(250, 224);
      ctx.lineTo(348, 300);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#f2f7ff';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(154, 298);
      ctx.lineTo(250, 224);
      ctx.lineTo(346, 298);
      ctx.stroke();

      ctx.fillStyle = spec.accent;
      ctx.shadowColor = spec.accent;
      ctx.shadowBlur = 24;
      ctx.fillRect(212, 326, 36, 36);
      ctx.fillRect(268, 326, 28, 36);
      ctx.shadowBlur = 0;
      break;
    }
    case 'moon': {
      ctx.fillStyle = spec.accent;
      ctx.shadowColor = spec.accent;
      ctx.shadowBlur = 32;
      ctx.beginPath();
      ctx.arc(260, 170, 68, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = spec.skyTop;
      ctx.beginPath();
      ctx.arc(288, 152, 58, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#0e0c1f';
      const trees = [60, 130, 210, 315, 395, 460];
      trees.forEach((tx, idx) => {
        const h = 110 + (idx % 3) * 35;
        ctx.beginPath();
        ctx.moveTo(tx, s - h);
        ctx.lineTo(tx - 48, s);
        ctx.lineTo(tx + 48, s);
        ctx.closePath();
        ctx.fill();
      });
      break;
    }
    case 'cocoa': {
      const glow = ctx.createRadialGradient(256, 290, 20, 256, 290, 175);
      glow.addColorStop(0, 'rgba(255,208,138,0.4)');
      glow.addColorStop(1, 'rgba(255,208,138,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, s, s);

      ctx.strokeStyle = 'rgba(255,244,225,0.5)';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      for (const ox of [-38, 0, 38]) {
        ctx.beginPath();
        ctx.moveTo(256 + ox, 232);
        ctx.bezierCurveTo(236 + ox, 195, 276 + ox, 165, 256 + ox, 128);
        ctx.stroke();
      }
      ctx.fillStyle = '#f2e6d8';
      ctx.beginPath();
      ctx.roundRect(172, 256, 168, 150, [14, 14, 34, 34]);
      ctx.fill();
      ctx.strokeStyle = '#f2e6d8';
      ctx.lineWidth = 18;
      ctx.beginPath();
      ctx.arc(345, 326, 36, -Math.PI / 2, Math.PI / 2);
      ctx.stroke();
      ctx.fillStyle = '#5c2f1e';
      ctx.beginPath();
      ctx.ellipse(256, 266, 74, 16, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff9f0';
      ctx.fillRect(226, 252, 24, 16);
      ctx.fillRect(262, 255, 22, 15);
      break;
    }
    case 'fireworks': {
      const centers = [
        { x: 185, y: 170, r: 95, c: spec.accent },
        { x: 335, y: 215, r: 112, c: spec.accent2 },
      ];
      for (const fw of centers) {
        for (let i = 0; i < 24; i += 1) {
          const a = (i / 24) * Math.PI * 2;
          const grad = ctx.createLinearGradient(
            fw.x,
            fw.y,
            fw.x + Math.cos(a) * fw.r,
            fw.y + Math.sin(a) * fw.r,
          );
          grad.addColorStop(0, '#ffffff');
          grad.addColorStop(0.55, fw.c);
          grad.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.strokeStyle = grad;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(fw.x, fw.y);
          ctx.lineTo(fw.x + Math.cos(a) * fw.r, fw.y + Math.sin(a) * fw.r);
          ctx.stroke();
        }
      }
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(0, 392, s, 120);
      break;
    }
    case 'wreath': {
      ctx.save();
      ctx.translate(256, 256);
      ctx.strokeStyle = '#338a66';
      ctx.lineWidth = 34;
      ctx.beginPath();
      ctx.arc(0, 0, 118, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 18; i += 1) {
        const a = (i / 18) * Math.PI * 2;
        ctx.fillStyle = i % 3 === 0 ? spec.accent2 : spec.accent;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 118, Math.sin(a) * 118, 9, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      break;
    }
    case 'crystal': {
      ctx.save();
      ctx.translate(256, 256);
      ctx.strokeStyle = spec.accent;
      ctx.shadowColor = spec.accent2;
      ctx.shadowBlur = 20;
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      for (let i = 0; i < 6; i += 1) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -138);
        ctx.moveTo(0, -72);
        ctx.lineTo(-30, -102);
        ctx.moveTo(0, -72);
        ctx.lineTo(30, -102);
        ctx.moveTo(0, -108);
        ctx.lineTo(-20, -126);
        ctx.moveTo(0, -108);
        ctx.lineTo(20, -126);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }
    case 'sleigh': {
      const moon = ctx.createRadialGradient(256, 220, 16, 256, 220, 118);
      moon.addColorStop(0, '#fff7de');
      moon.addColorStop(0.65, '#f2d399');
      moon.addColorStop(0.72, 'rgba(242,211,153,0)');
      ctx.fillStyle = moon;
      ctx.beginPath();
      ctx.arc(256, 220, 118, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255,240,200,0.6)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(64, 290);
      ctx.quadraticCurveTo(250, 210, 442, 168);
      ctx.stroke();

      ctx.fillStyle = '#181c36';
      ctx.beginPath();
      ctx.roundRect(218, 200, 62, 26, 8);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(312, 198, 12, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }

  return c;
}

export class PhotoStore {
  private objectUrls: string[] = [];

  private clearObjectUrls(): void {
    for (const url of this.objectUrls) {
      URL.revokeObjectURL(url);
    }
    this.objectUrls = [];
  }

  async loadCards(): Promise<PhotoCardData[]> {
    this.clearObjectUrls();
    try {
      const db = await openDb();
      const tx = db.transaction(STORE_NAME, 'readonly');
      const records = await txRequest<StoredPhotoRecord[]>(tx.objectStore(STORE_NAME).getAll());
      db.close();

      if (records.length > 0) {
        records.sort((a, b) => a.createdAt - b.createdAt);
        const cards: PhotoCardData[] = [];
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
              source = createVideoFallbackCanvas();
              previewUrl = source.toDataURL('image/jpeg', 0.8);
            }

            cards.push({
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
            cards.push({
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
        return cards;
      }
    } catch {
      // IndexedDB 不可用时无缝回退至默认插画拍立得
    }

    return DEFAULT_ARTS.map((spec) => ({
      id: spec.id,
      mediaType: 'image',
      caption: spec.caption,
      dateLabel: spec.dateLabel,
      source: drawDefaultArtwork(spec),
      isDefault: true,
    }));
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
    let available = Math.max(0, PHOTO_LIMITS.maxCount - existing.length);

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
