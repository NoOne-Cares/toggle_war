export const AVATAR_ACCEPT = ["image/jpeg", "image/png", "image/webp"] as const;
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024; // 5 MB, before resizing

/** Returns a message if the file can't be used as a profile photo, else null. */
export function validateAvatarFile(file: File): string | null {
  if (!(AVATAR_ACCEPT as readonly string[]).includes(file.type)) {
    return "Use a JPG, PNG or WebP image.";
  }
  if (file.size > AVATAR_MAX_BYTES) {
    return "That image is larger than 5 MB. Choose a smaller one.";
  }
  return null;
}

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}

// Browsers differ in what createImageBitmap accepts: older Firefox and Safari
// reject the `imageOrientation: "from-image"` option, and some lack the API. Try
// the best route first and fall back, so a photo works everywhere.
async function decodeImage(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    for (const options of [
      // Honours the photo's EXIF orientation, so phone pictures aren't sideways.
      { imageOrientation: "from-image" as const },
      undefined,
    ]) {
      try {
        const bitmap = await createImageBitmap(file, options);
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          release: () => bitmap.close(),
        };
      } catch {
        /* try the next route */
      }
    }
  }

  // Last resort: an <img>. Current browsers apply EXIF orientation when drawing it.
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      release: () => URL.revokeObjectURL(url),
    };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error("That file couldn't be read as an image.");
  }
}

/**
 * Centre-crops an image to a square and scales it down (never up), so every
 * profile photo is uploaded at a sensible size regardless of the original.
 */
export async function squareImage(file: File, size = 512): Promise<Blob> {
  const image = await decodeImage(file);

  const side = Math.min(image.width, image.height);
  const out = Math.min(size, side);
  const canvas = document.createElement("canvas");
  canvas.width = out;
  canvas.height = out;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    image.release();
    throw new Error("Your browser can't process images.");
  }
  // JPEG has no transparency: put transparent PNGs on white, not black.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, out, out);
  ctx.drawImage(
    image.source,
    (image.width - side) / 2,
    (image.height - side) / 2,
    side,
    side,
    0,
    0,
    out,
    out,
  );
  image.release();

  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error("Couldn't prepare the image.")),
      "image/jpeg",
      0.9,
    ),
  );
}

export const PHOTO_MAX_BYTES = 25 * 1024 * 1024; // 25 MB, before resizing

/**
 * Scales an image down (never up) so its longer side is at most `max`, and returns it
 * as a JPEG data URL. For clinical photos and X-rays kept with a visit: small enough to
 * store, large enough to read.
 */
export async function fitImage(file: File, max = 1280, quality = 0.8): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("That file isn't an image.");
  if (file.size > PHOTO_MAX_BYTES) throw new Error("That image is larger than 25 MB.");
  const image = await decodeImage(file);

  const scale = Math.min(1, max / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    image.release();
    throw new Error("Your browser can't process images.");
  }
  // JPEG has no transparency: put transparent PNGs on white, not black.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image.source, 0, 0, canvas.width, canvas.height);
  image.release();

  return canvas.toDataURL("image/jpeg", quality);
}
