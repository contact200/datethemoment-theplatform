// Lists Google Drive folders for the platform's own picker (DriveBrowser),
// used on phones and tablets where Google's picker only takes one file per tap.
export type DriveEntry = { id: string; name: string; mimeType: string; sizeBytes: number | null; folder: boolean; thumb: string; seconds: number | null; driveId: string }
export type Place = { kind: "folder" | "shared" | "drives"; id: string; name: string; driveId?: string }
export type Accept = "videos" | "photos" | "both"

const API = "https://www.googleapis.com/drive/v3/"
const FOLDER = "application/vnd.google-apps.folder", SHORTCUT = "application/vnd.google-apps.shortcut"
const VIDEOS = ["video/mp4", "video/quicktime"], PHOTOS = ["image/jpeg", "image/png", "image/webp"]
export const acceptedTypes = (accept: Accept) => accept === "videos" ? VIDEOS : accept === "photos" ? PHOTOS : [...VIDEOS, ...PHOTOS]
const quote = (v: string) => "'" + v.replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'"

export function listUrl(place: Place, search: string, accept: Accept, pageToken = ""): string {
  if (place.kind === "drives" && !search) return API + "drives?" + new URLSearchParams({ pageSize: "100", fields: "nextPageToken,drives(id,name)", ...(pageToken ? { pageToken } : {}) })
  const types = [...acceptedTypes(accept), FOLDER, SHORTCUT].map((t) => "mimeType=" + quote(t)).join(" or ")
  const where = search ? "name contains " + quote(search) : place.kind === "shared" ? "sharedWithMe=true" : quote(place.id) + " in parents"
  return API + "files?" + new URLSearchParams({
    q: `${where} and trashed=false and (${types})`, pageSize: "200", orderBy: "folder,modifiedTime desc",
    fields: "nextPageToken,files(id,name,mimeType,size,thumbnailLink,driveId,videoMediaMetadata(durationMillis),shortcutDetails(targetId,targetMimeType))",
    supportsAllDrives: "true", includeItemsFromAllDrives: "true",
    ...(search ? { corpora: "allDrives" } : place.driveId ? { corpora: "drive", driveId: place.driveId } : { corpora: "user" }),
    ...(pageToken ? { pageToken } : {}),
  })
}

type RawFile = { id: string; name?: string; mimeType?: string; size?: string; thumbnailLink?: string; driveId?: string; videoMediaMetadata?: { durationMillis?: string }; shortcutDetails?: { targetId?: string; targetMimeType?: string } }
// Shortcuts are followed to the real file or folder. Anything that can't be used is left out.
export function readPage(body: { nextPageToken?: string; files?: RawFile[]; drives?: { id: string; name: string }[] }, accept: Accept): { entries: DriveEntry[]; next: string } {
  const types = acceptedTypes(accept), seen = new Set<string>()
  const drives = (body.drives ?? []).map((d): DriveEntry => ({ id: d.id, name: d.name, mimeType: FOLDER, sizeBytes: null, folder: true, thumb: "", seconds: null, driveId: d.id }))
  const files = (body.files ?? []).flatMap((f): DriveEntry[] => {
    const link = f.mimeType === SHORTCUT, id = link ? f.shortcutDetails?.targetId : f.id, mimeType = (link ? f.shortcutDetails?.targetMimeType : f.mimeType) ?? ""
    const folder = mimeType === FOLDER
    if (!id || (!folder && !types.includes(mimeType)) || seen.has(id)) return []
    seen.add(id)
    const ms = Number(f.videoMediaMetadata?.durationMillis), size = Number(f.size)
    // A shortcut's target can live in another drive, so its drive is not assumed.
    return [{ id, name: f.name || "Untitled", mimeType, sizeBytes: f.size && Number.isFinite(size) ? size : null, folder, thumb: f.thumbnailLink ?? "", seconds: ms > 0 ? Math.round(ms / 1000) : null, driveId: link ? "" : f.driveId ?? "" }]
  })
  return { entries: [...drives, ...files], next: body.nextPageToken ?? "" }
}

export class DriveSignInError extends Error {}
export async function fetchPage(token: string, place: Place, search: string, accept: Accept, pageToken = "") {
  const r = await fetch(listUrl(place, search, accept, pageToken), { headers: { Authorization: "Bearer " + token } })
  if (r.status === 401) throw new DriveSignInError("Google signed you out. Connect again to keep going.")
  if (!r.ok) throw new Error(`Google Drive did not answer (${r.status}). Try again.`)
  return readPage(await r.json(), accept)
}
