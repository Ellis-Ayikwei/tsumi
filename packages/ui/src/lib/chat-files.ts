/** Files of a chat: photos and voice notes go from the phone straight to private storage. */

import { ApiError, networkError, type ApiClient } from "./api";

const LONGEST_SIDE = 1600;

/** The file of a message that is not sent yet, with what the message says about it. */
export interface Photo {
  id: string;
  file: Blob;
  width: number;
  height: number;
}

// Links to files made on this device, by message id. They stay until the page closes, so
// nobody downloads what they just sent.
const onThisDevice = new Map<string, string>();

export const fileHere = (id: string) => onThisDevice.get(id);

/** Keeps the file and returns an id for its message. */
export function keepFile(file: Blob): string {
  const id = crypto.randomUUID();
  onThisDevice.set(id, URL.createObjectURL(file));
  return id;
}

export function forgetFile(id: string) {
  URL.revokeObjectURL(onThisDevice.get(id) ?? "");
  onThisDevice.delete(id);
}

/**
 * A smaller JPEG copy, to save mobile data. Drawing it anew also leaves out what the camera
 * wrote into the file, such as where it was taken. Rejects a file this browser can't show.
 */
export async function shrinkPhoto(original: Blob): Promise<Photo> {
  const link = URL.createObjectURL(original);
  try {
    const picture = new Image();
    picture.src = link;
    await picture.decode();
    const { naturalWidth, naturalHeight } = picture;
    const scale = Math.min(1, LONGEST_SIDE / Math.max(naturalWidth, naturalHeight));
    const canvas = document.createElement("canvas");
    const width = (canvas.width = Math.max(1, Math.round(naturalWidth * scale)));
    const height = (canvas.height = Math.max(1, Math.round(naturalHeight * scale)));
    const paint = canvas.getContext("2d");
    if (!paint) throw new Error("No canvas");
    paint.imageSmoothingQuality = "high";
    paint.fillStyle = "#fff"; // JPEG has no transparency.
    paint.fillRect(0, 0, width, height);
    paint.drawImage(picture, 0, 0, width, height);
    const file = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.8));
    if (!file) throw new Error("No JPEG");
    return { id: keepFile(file), file, width, height };
  } finally {
    URL.revokeObjectURL(link);
  }
}

/** Puts the file of message `id` in storage. Repeating it is harmless: a file is stored once. */
export async function uploadFile(client: ApiClient, errandId: string, id: string, file: Blob) {
  const { url, headers } = await client.api<{ url: string; headers: Record<string, string> }>(
    `/chat/${errandId}/upload/`,
    { method: "POST", body: { id, content_type: file.type, size: file.size } }
  );
  let res: Response;
  try {
    res = await fetch(url, { method: "PUT", headers, body: file, signal: AbortSignal.timeout(120_000) });
  } catch {
    throw networkError();
  }
  // 412: an earlier try got through and only its answer was lost.
  if (!res.ok && res.status !== 412) {
    throw new ApiError(res.status, "upload_failed", "The file could not be sent. Try again.");
  }
}
