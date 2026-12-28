export const PHOTO_TYPE = 'image/jpeg';
const LONGEST_SIDE = 1600;
const QUALITY = 0.8;

export const photoCountText = (count) => `${count} photo${count === 1 ? '' : 's'}`;

export const attachmentCountText = (photos, files) =>
  [photos && photoCountText(photos), files && `${files} file${files === 1 ? '' : 's'}`].filter(Boolean).join(' and ') || photoCountText(0);

export const FILE_SIZE_LIMIT_MB = 10;
export const FILE_SIZE_LIMIT = FILE_SIZE_LIMIT_MB * 1024 * 1024;
export const FILE_NAME_LIMIT = 200;
export const FILE_TYPE_LIMIT = 100;

export function fittedSize(width, height) {
  const scale = Math.min(1, LONGEST_SIDE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function redrawn(bitmap) {
  const canvas = Object.assign(document.createElement('canvas'), fittedSize(bitmap.width, bitmap.height));
  const context = canvas.getContext('2d');
  // JPEG has no transparency, and would show it as black.
  context.fillStyle = 'white';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve) => {
    canvas.toBlob(resolve, PHOTO_TYPE, QUALITY);
  });
}

// Redrawing also leaves out what the camera wrote in the file, such as the place. Null when the picture can't be opened.
export async function shrunk(file) {
  try {
    return await redrawn(await createImageBitmap(file));
  } catch (error) {
    console.warn(error);
    return null;
  }
}
