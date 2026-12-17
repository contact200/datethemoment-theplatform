// Selected Google Drive footage for Video Studio.
// Only IDs + metadata travel (platform -> Make -> GitHub); the bytes are
// pulled in GitHub Actions with the existing service-account Drive
// access. Standalone audio is never accepted: audio is used from
// inside video files only.
export type DriveFootageItem = {
  id: string;
  name: string;
  mime_type: string;
  kind: "photo" | "video";
  size_bytes: number | null;
};

export const MAX_DRIVE_PER_KIND = 20;

const ID_RE = /^[A-Za-z0-9_-]{10,128}$/;

export type PickerDoc = {
  id?: string;
  name?: string;
  mimeType?: string;
  sizeBytes?: number | string;
};

// Validate raw Google Picker docs. Returns accepted items plus a
// human-readable skipped list (audio, folders, other types, overflow).
export function validateDriveDocs(docs: PickerDoc[], maxPerKind: number = MAX_DRIVE_PER_KIND): {
  items: DriveFootageItem[];
  skipped: string[];
} {
  const items: DriveFootageItem[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  const counts = { photo: 0, video: 0 };
  for (const doc of docs || []) {
    const name = String(doc.name || "Drive file");
    const mime = String(doc.mimeType || "").toLowerCase();
    const id = String(doc.id || "").trim();
    if (mime.startsWith("audio/")) {
      skipped.push(name + ": standalone audio is not used (audio comes from inside videos)");
      continue;
    }
    const kind = mime.startsWith("image/") ? "photo"
      : mime.startsWith("video/") ? "video" : null;
    if (!kind) {
      skipped.push(name + ": not a photo or video");
      continue;
    }
    if (!ID_RE.test(id)) {
      skipped.push(name + ": invalid Drive file id");
      continue;
    }
    if (seen.has(id)) continue;
    if (counts[kind] >= maxPerKind) {
      skipped.push(name + ": over the " + maxPerKind + " Drive " + kind + " limit");
      continue;
    }
    seen.add(id);
    counts[kind] += 1;
    const size = Number(doc.sizeBytes);
    items.push({
      id,
      name,
      mime_type: mime,
      kind,
      size_bytes: Number.isFinite(size) && size >= 0 ? size : null,
    });
  }
  return { items, skipped };
}

// base64url(JSON) so the metadata survives the Make webhook body,
// which is a JSON string template (raw JSON quotes would break it).
export function encodeDriveItemsB64(items: DriveFootageItem[]): string {
  if (!items.length) return "";
  const bytes = new TextEncoder().encode(JSON.stringify(items));
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
