import heic2any from 'heic2any';

export function isHeicFile(file: File | Blob, filename = ''): boolean {
  const mime = (file.type || '').toLowerCase();
  const lowerName = filename.toLowerCase();
  return (
    mime === 'image/heic' ||
    mime === 'image/heif' ||
    lowerName.endsWith('.heic') ||
    lowerName.endsWith('.heif')
  );
}

/**
 * Decodes a HEIC/HEIF blob into a browser-compatible JPEG derivative.
 * Never mutates the original blob.
 */
export async function decodeHeicToJpeg(blob: Blob, quality = 0.88): Promise<Blob> {
  const result = await heic2any({
    blob,
    toType: 'image/jpeg',
    quality,
  });
  return Array.isArray(result) ? result[0] : result;
}

/**
 * Downscales an image blob onto a canvas for fast OCR or lightweight thumbnails.
 */
export async function resizeImageBlob(
  blob: Blob,
  maxWidth: number,
  quality = 0.85,
  grayscaleContrast = false
): Promise<Blob> {
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') {
    return blob;
  }
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = bitmap.width > maxWidth ? maxWidth / bitmap.width : 1;
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return blob;
    ctx.drawImage(bitmap, 0, 0, width, height);

    if (grayscaleContrast) {
      const imgData = ctx.getImageData(0, 0, width, height);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        // Mild contrast stretch for printed receipts
        const stretched = Math.max(0, Math.min(255, (lum - 128) * 1.25 + 128));
        d[i] = stretched;
        d[i + 1] = stretched;
        d[i + 2] = stretched;
      }
      ctx.putImageData(imgData, 0, 0);
    }

    return await new Promise<Blob>((resolve) => {
      canvas.toBlob((out) => resolve(out ?? blob), 'image/jpeg', quality);
    });
  } finally {
    bitmap.close();
  }
}
