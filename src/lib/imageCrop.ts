/**
 * Beskär och komprimerar profilbilder och projektikoner i webbläsaren innan de laddas upp.
 * Största visningen är 96 px (Inställningar → Min profil). 512 px ger gott om marginal även på de skarpaste skärmarna.
 */
export const IMAGE_OUT_SIZE = 512;
/** Originalbilden läses bara lokalt, så den får vara stor. Det som laddas upp blir oftast 20–80 kB. */
export const IMAGE_MAX_SOURCE_MB = 25;
/** Spärr innan uppladdning (samma gräns som i Storage, se migrationen avatar_upload_limits). */
export const IMAGE_MAX_UPLOAD_BYTES = 1024 * 1024;

export type CropArea = { x: number; y: number; size: number };

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Ritar utsnittet på en kvadrat. Utsnittet får gå utanför bilden (utzoomad logga) – det blir genomskinligt.
 * Stora foton krymps i halveringssteg först, så att de inte blir hackiga.
 */
function downscale(img: HTMLImageElement, area: CropArea, out: number) {
  let src: CanvasImageSource = img;
  let w = img.naturalWidth;
  let h = img.naturalHeight;
  let scale = out / area.size;
  let f = 1; // hur mycket källan redan krympts
  while (scale / f < 0.5 && w > 2 && h > 2) {
    const step = document.createElement("canvas");
    step.width = Math.round(w / 2);
    step.height = Math.round(h / 2);
    const ctx = step.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, 0, 0, step.width, step.height);
    src = step;
    w = step.width;
    h = step.height;
    f /= 2;
  }
  scale /= f;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = out;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, -area.x * f * scale, -area.y * f * scale, w * scale, h * scale);
  return canvas;
}

/** Gör en liten WebP (eller JPEG i webbläsare som inte kan skapa WebP) av utsnittet. */
export async function cropToBlob(img: HTMLImageElement, area: CropArea): Promise<{ blob: Blob; ext: string }> {
  const out = Math.min(IMAGE_OUT_SIZE, Math.max(1, Math.round(area.size)));
  const canvas = downscale(img, area, out);
  const webp = await toBlob(canvas, "image/webp", 0.88);
  if (webp && webp.type === "image/webp") return { blob: webp, ext: "webp" };
  // JPEG saknar genomskinlighet: lägg en vit botten under
  const flat = document.createElement("canvas");
  flat.width = flat.height = out;
  const ctx = flat.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, out, out);
  ctx.drawImage(canvas, 0, 0);
  const jpeg = await toBlob(flat, "image/jpeg", 0.88);
  if (!jpeg) throw new Error("Kunde inte skapa bilden");
  return { blob: jpeg, ext: "jpg" };
}

/** Laddar upp den färdiga bilden till Storage (avatars/<användar-id>/…) och ger tillbaka den publika adressen. */
export async function uploadAvatarImage(folder: string, name: string, blob: Blob, ext: string): Promise<string | null> {
  if (blob.size > IMAGE_MAX_UPLOAD_BYTES) return null;
  // Databasbiblioteket laddas först när något faktiskt laddas upp, så att det inte följer med varje sida
  const { createClient } = await import("@/lib/supabase/client");
  const supabase = createClient();
  const path = `${folder}/${name}.${ext}`;
  const { error } = await supabase.storage.from("avatars").upload(path, blob, { contentType: blob.type, upsert: false, cacheControl: "31536000" });
  if (error) return null;
  return supabase.storage.from("avatars").getPublicUrl(path).data.publicUrl;
}
