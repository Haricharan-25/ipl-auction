/**
 * Resizes and compresses an uploaded image file client-side via HTML5 Canvas
 * to a 128x128px Base64 Data URL strictly under 50 KB.
 */
export async function compressLogoImage(file) {
  if (!file || !file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (PNG, JPG, WebP, or SVG).');
  }

  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not decode image.'));
    image.src = dataUrl;
  });

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Center-crop square from source image
  const minDim = Math.min(img.width, img.height);
  const sx = (img.width - minDim) / 2;
  const sy = (img.height - minDim) / 2;

  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);

  // Try WebP first (supports transparency and compact size), then JPEG fallback
  const qualities = [0.85, 0.72, 0.58, 0.42];
  for (const mime of ['image/webp', 'image/jpeg']) {
    for (const q of qualities) {
      const output = canvas.toDataURL(mime, q);
      const byteSize = Math.ceil((output.length * 3) / 4);
      if (byteSize <= 48 * 1024) {
        return {
          dataUrl: output,
          kb: Math.max(1, Math.round(byteSize / 1024))
        };
      }
    }
  }

  // Final aggressive fallback
  const fallback = canvas.toDataURL('image/jpeg', 0.3);
  const byteSize = Math.ceil((fallback.length * 3) / 4);
  if (byteSize > 50 * 1024) {
    throw new Error('Compressed image still exceeds 50 KB. Please choose a simpler image.');
  }
  return {
    dataUrl: fallback,
    kb: Math.max(1, Math.round(byteSize / 1024))
  };
}
