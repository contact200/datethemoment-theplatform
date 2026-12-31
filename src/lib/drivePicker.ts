import { validateDriveDocs, type DriveFootageItem } from "./driveFootage";


// Shared Google Drive picker. Opens at the My Drive root of the whole
// Drive (no parent folder pin), folders navigable but not selectable,
// only MP4/MOV videos selectable, multi-select, shared drives included.
const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
const API_KEY = import.meta.env.VITE_GOOGLE_PICKER_API_KEY as string | undefined;
const PROJECT_NUMBER = import.meta.env.VITE_GOOGLE_CLOUD_PROJECT_NUMBER as string | undefined;
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
type PickerDoc = { id?: string; name?: string; mimeType?: string; sizeBytes?: number | string };
type PickerData = { action?: string; docs?: PickerDoc[] };
function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script"); s.src = src; s.async = true;
    s.onload = () => resolve(); s.onerror = () => reject(new Error("Could not load " + src));
    document.head.appendChild(s);
  });
}
// Reuses the picker's existing Google client and drive.readonly consent.
// The token is returned to the caller in browser memory only; it is never
// logged, stored, or sent to the backend.
export async function requestDriveAccessToken(hint?: string): Promise<string> {
  if (!CLIENT_ID) throw new Error("Google Drive picker is not configured.");
  if (!(window as unknown as { google?: any }).google?.accounts?.oauth2) await loadScript("https://accounts.google.com/gsi/client");
  const g = window as unknown as { google: any };
  return new Promise<string>((resolve, reject) => {
    const client = g.google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID, scope: "https://www.googleapis.com/auth/drive.readonly", ...(hint ? { hint } : {}),
      callback: (r: { access_token?: string; error?: string }) => r.access_token ? resolve(r.access_token) : reject(new Error(r.error || "Google sign-in failed")), error_callback: (e: { type?: string }) => reject(new Error(e.type || "Google sign-in popup was blocked or closed")),
    });
    client.requestAccessToken({ prompt: "" });
  });
}
// Most files one pick can hold. Automations can add more picks on top.
export const MAX_PICK = 1000;
export async function openDrivePicker(maxVideos = MAX_PICK, photos = false): Promise<DriveFootageItem[] | null> {
  if (!CLIENT_ID || !API_KEY) throw new Error("Google Drive picker is not configured.");
  await loadScript("https://apis.google.com/js/api.js");
  const token = await requestDriveAccessToken();
  const g = window as unknown as { google: any; gapi: any };
  await new Promise<void>((resolve) => g.gapi.load("picker", () => resolve()));
  return new Promise((resolve, reject) => {
    const view = new g.google.picker.DocsView()
      .setIncludeFolders(true)
      .setSelectFolderEnabled(false)
      .setMimeTypes((photos ? PHOTO_TYPES.join(",") + "," : "") + "video/mp4,video/quicktime,application/vnd.google-apps.folder");
    const builder = new g.google.picker.PickerBuilder()
      .addView(view)
      .setOAuthToken(token)
      .setDeveloperKey(API_KEY)
      .enableFeature(g.google.picker.Feature.MULTISELECT_ENABLED)
      .enableFeature(g.google.picker.Feature.SUPPORT_DRIVES)
      .setTitle(photos ? "Choose videos or photos from your Drive" : "Choose video files from your Drive")
      .setCallback((data: PickerData) => {
        if (data.action === g.google.picker.Action.CANCEL) { resolve(null); return; }
        if (data.action !== g.google.picker.Action.PICKED) return;
        try {
          const docs = (data.docs || []).filter((d) => d.id && (d.mimeType === "video/mp4" || d.mimeType === "video/quicktime" || (photos && PHOTO_TYPES.includes(d.mimeType || ""))));
          if (docs.length > maxVideos) throw new Error("Choose at most " + maxVideos + " files at a time.");
          resolve(validateDriveDocs(docs.map((d) => ({ id: d.id as string, name: d.name || "Video", mimeType: d.mimeType as string, sizeBytes: d.sizeBytes })), maxVideos).items);
        } catch (e) { reject(e); }
      });
    if (PROJECT_NUMBER) builder.setAppId(PROJECT_NUMBER);
    builder.build().setVisible(true);
  });
}
