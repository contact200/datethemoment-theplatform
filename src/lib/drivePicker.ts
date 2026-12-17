import { createElement } from "react";
import { createRoot } from "react-dom/client";
import DriveFilePicker from "../DriveFilePicker";
import { validateDriveDocs, type DriveFootageItem } from "./driveFootage";

// Shared Google Drive picker. Opens at the My Drive root of the whole
// Drive (no parent folder pin), folders navigable but not selectable,
// videos and photos selectable, standalone audio shown but not selectable,
// multi-select, shared drives included.
//
// This used to open Google's own Picker popup. It now opens the
// platform-styled DriveFilePicker sheet instead, listing Drive with the
// same read-only OAuth token through Drive API v3 files.list (the same
// calls DriveInventory already makes). The PickerDoc[] it returns and the
// validateDriveDocs check are unchanged, so indexed/unindexed handling,
// selection persistence and the Create block are unchanged. Google's
// Picker popup is no longer used by this picker; it is still used by
// GoogleDriveZipPicker for the Photo Carousel ZIP flow.
const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;

export type PickerDoc = { id?: string; name?: string; mimeType?: string; sizeBytes?: number | string };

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
  await loadScript("https://accounts.google.com/gsi/client");
  const g = window as unknown as { google: any };
  return new Promise<string>((resolve, reject) => {
    const client = g.google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID, scope: "https://www.googleapis.com/auth/drive.readonly", ...(hint ? { hint } : {}),
      callback: (r: { access_token?: string; error?: string }) => r.access_token ? resolve(r.access_token) : reject(new Error("Google Drive sign-in was cancelled.")),
    });
    client.requestAccessToken({ prompt: "" });
  });
}

export async function openDrivePicker(maxVideos = 200): Promise<DriveFootageItem[] | null> {
  const accessToken = await requestDriveAccessToken();
  return new Promise<DriveFootageItem[] | null>((resolve, reject) => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    let settled = false;
    const cleanup = () => {
      root.unmount();
      container.remove();
    };
    const finish = (value: DriveFootageItem[] | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    root.render(
      createElement(DriveFilePicker, {
        accessToken,
        maxPerKind: maxVideos,
        onDone: (docs) => {
          try {
            finish(validateDriveDocs(docs, maxVideos).items);
          } catch (error) {
            fail(error);
          }
        },
        onCancel: () => finish(null),
      }),
    );
  });
}
