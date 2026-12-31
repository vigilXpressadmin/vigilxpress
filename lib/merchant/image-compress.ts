'use client';

const TARGET_MAX_BYTES = 300 * 1024; // ~300 KB
const MAX_DIMENSION = 1200;

export interface CompressedImageResult {
  blob: Blob;
  contentType: 'image/webp' | 'image/jpeg';
  extension: 'webp' | 'jpg';
  originalBytes: number;
  compressedBytes: number;
}

/**
 * Compresses an image client-side using HTMLCanvas to roughly <= 300 KB.
 * Prefers WebP when supported, falls back to JPEG for older Android browsers.
 */
export async function compressProductImage(file: File): Promise<CompressedImageResult> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please pick a JPEG, PNG, or WebP image.');
  }

  const imageUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read that image file.'));
      el.src = imageUrl;
    });

    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
      const scale = Math.min(MAX_DIMENSION / width, MAX_DIMENSION / height);
      width = Math.max(1, Math.round(width * scale));
      height = Math.max(1, Math.round(height * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Your browser does not support image compression.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const toBlob = (mime: 'image/webp' | 'image/jpeg', q: number) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, q));

    // Probe WebP support
    const testWebp = await toBlob('image/webp', 0.8);
    const mime: 'image/webp' | 'image/jpeg' =
      testWebp && testWebp.type === 'image/webp' ? 'image/webp' : 'image/jpeg';

    let quality = 0.82;
    let bestBlob = mime === 'image/webp' ? testWebp! : (await toBlob(mime, quality))!;

    // Step down quality until under ~300 KB
    while (bestBlob.size > TARGET_MAX_BYTES && quality > 0.35) {
      quality -= 0.1;
      const next = await toBlob(mime, Math.max(0.3, quality));
      if (!next) break;
      bestBlob = next;
    }

    // If still large (very detailed photo), downscale dimensions once more
    if (bestBlob.size > TARGET_MAX_BYTES && (width > 720 || height > 720)) {
      const shrink = 720 / Math.max(width, height);
      canvas.width = Math.max(1, Math.round(width * shrink));
      canvas.height = Math.max(1, Math.round(height * shrink));
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const shrunk = await toBlob(mime, 0.72);
      if (shrunk && shrunk.size < bestBlob.size) {
        bestBlob = shrunk;
      }
    }

    return {
      blob: bestBlob,
      contentType: mime,
      extension: mime === 'image/webp' ? 'webp' : 'jpg',
      originalBytes: file.size,
      compressedBytes: bestBlob.size,
    };
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}
