import { useEffect, useState } from 'react';

const DB_NAME = 'yesword-customization';
const DB_VERSION = 1;
const STORE_NAME = 'wallpapers';
const ACTIVE_KEY = 'active-bg';
const MAX_DIMENSION = 1920;

type WallpaperListener = (url: string | null) => void;

const listeners = new Set<WallpaperListener>();
let sharedUrl: string | null = null;
let loadedOnce = false;
let loadingPromise: Promise<string | null> | null = null;

function setSharedUrl(nextUrl: string | null) {
  const prevUrl = sharedUrl;
  sharedUrl = nextUrl;
  loadedOnce = true;
  listeners.forEach((fn) => fn(nextUrl));
  if (prevUrl && prevUrl !== nextUrl) {
    window.setTimeout(() => {
      try {
        URL.revokeObjectURL(prevUrl);
      } catch {
        // ignore
      }
    }, 300);
  }
}

function openWallpaperDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前浏览器不支持 IndexedDB 本地存储'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('打开本地壁纸库失败'));
  });
}

function loadFileViaImageElement(file: File): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  cleanup: () => void;
}> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('无法解析该图片文件，请选择 JPG / PNG / WebP 格式'));
    };
    img.src = objectUrl;
  });
}

async function compressWallpaperFile(file: File): Promise<Blob> {
  let width = 0;
  let height = 0;
  let drawFn: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  let cleanupFn: () => void = () => {};

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      width = bitmap.width;
      height = bitmap.height;
      drawFn = (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h);
      cleanupFn = () => bitmap.close();
    } catch {
      const loaded = await loadFileViaImageElement(file);
      width = loaded.width;
      height = loaded.height;
      drawFn = loaded.draw;
      cleanupFn = loaded.cleanup;
    }
  } else {
    const loaded = await loadFileViaImageElement(file);
    width = loaded.width;
    height = loaded.height;
    drawFn = loaded.draw;
    cleanupFn = loaded.cleanup;
  }

  try {
    if (width <= 0 || height <= 0) {
      throw new Error('图片尺寸无效');
    }

    const scale = Math.min(1, MAX_DIMENSION / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('浏览器不支持画布缩放');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    drawFn(ctx, targetW, targetH);

    const encode = (mime: string): Promise<Blob | null> =>
      new Promise((resolve) => {
        canvas.toBlob((blob) => resolve(blob), mime, 0.85);
      });

    let encoded = await encode('image/webp');
    if (!encoded || encoded.type !== 'image/webp') {
      encoded = await encode('image/jpeg');
    }
    if (!encoded) {
      return file;
    }
    return encoded;
  } finally {
    cleanupFn();
  }
}

export async function saveCustomWallpaper(file: File): Promise<string> {
  const compressedBlob = await compressWallpaperFile(file);
  const db = await openWallpaperDb();

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(compressedBlob, ACTIVE_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('保存本地壁纸失败'));
  });
  db.close();

  const nextUrl = URL.createObjectURL(compressedBlob);
  setSharedUrl(nextUrl);
  return nextUrl;
}

export async function loadCustomWallpaperUrl(): Promise<string | null> {
  if (loadedOnce) return sharedUrl;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    try {
      const db = await openWallpaperDb();
      const blob = await new Promise<Blob | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(ACTIVE_KEY);
        req.onsuccess = () => {
          const val = req.result;
          resolve(val instanceof Blob ? val : null);
        };
        req.onerror = () => reject(req.error);
      });
      db.close();

      if (!blob) {
        setSharedUrl(null);
        return null;
      }

      const url = URL.createObjectURL(blob);
      setSharedUrl(url);
      return url;
    } catch {
      loadedOnce = true;
      return null;
    } finally {
      loadingPromise = null;
    }
  })();

  return loadingPromise;
}

export async function clearCustomWallpaper(): Promise<void> {
  try {
    const db = await openWallpaperDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(ACTIVE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
  setSharedUrl(null);
}

export function useCustomWallpaperUrl(): string | null {
  const [url, setUrl] = useState<string | null>(sharedUrl);

  useEffect(() => {
    const listener: WallpaperListener = (next) => setUrl(next);
    listeners.add(listener);

    if (!loadedOnce) {
      void loadCustomWallpaperUrl();
    } else {
      setUrl(sharedUrl);
    }

    return () => {
      listeners.delete(listener);
    };
  }, []);

  return url;
}
