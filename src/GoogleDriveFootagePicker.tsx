/* eslint-disable @typescript-eslint/no-explicit-any -- Google Picker/GIS globals are untyped, same as GoogleDriveZipPicker */
import { useState } from "react";
import { HardDrive } from "lucide-react";
import {
  validateDriveDocs,
  type DriveFootageItem,
  type PickerDoc,
} from "./lib/driveFootage";

// Google Drive footage picker for Video Studio.
// Reuses the same Google Identity + Picker setup as the ZIP photo
// picker (drive.file scope). The short-lived picker token stays in
// this click handler: it is never stored, logged, or sent anywhere.
// Only the selected file IDs + metadata leave the browser; GitHub
// pulls the bytes with its existing service-account Drive access,
// so footage must live in the shared ALL CONTENT to USE folder (or
// otherwise be shared with the renderer) to be reachable in cloud.
const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
const API_KEY = (import.meta.env.VITE_GOOGLE_API_KEY || import.meta.env.VITE_GOOGLE_PICKER_API_KEY) as string | undefined;
const PROJECT_ID = (import.meta.env.VITE_GOOGLE_PROJECT_ID || import.meta.env.VITE_GOOGLE_CLOUD_PROJECT_NUMBER) as string | undefined;
const SCOPE = "https://www.googleapis.com/auth/drive.file";
const MIME_TYPES =
  "image/jpeg,image/png,image/webp,image/heic,image/heif,image/gif," +
  "video/mp4,video/quicktime,video/x-m4v,video/webm,video/x-matroska,video/mpeg";

declare global {
  interface Window {
    google?: any;
    gapi?: any;
  }
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector("script[src=\"" + src + "\"]")) return resolve();
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Could not load " + src));
    document.head.appendChild(s);
  });
}

async function loadGoogle(): Promise<void> {
  await loadScript("https://accounts.google.com/gsi/client");
  await loadScript("https://apis.google.com/js/api.js");
  await new Promise<void>((resolve) =>
    window.gapi.load("picker", () => resolve()));
}

export function GoogleDriveFootagePicker({
  disabled,
  onSelect,
  onError,
}: {
  disabled?: boolean;
  onSelect: (items: DriveFootageItem[], skipped: string[]) => void;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const configured = Boolean(CLIENT_ID && API_KEY);

  async function open() {
    if (!configured) {
      onError("Google Drive picker is not configured (VITE_GOOGLE_CLIENT_ID / VITE_GOOGLE_API_KEY).");
      return;
    }
    setBusy(true);
    try {
      await loadGoogle();
      const tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: CLIENT_ID,
        scope: SCOPE,
        callback: (resp: any) => {
          setBusy(false);
          if (!resp || resp.error || !resp.access_token) {
            onError("Google sign-in was not completed, so no Drive footage was selected.");
            return;
          }
          const view = new window.google.picker.DocsView()
            .setIncludeFolders(true)
            .setSelectFolderEnabled(false)
            .setMimeTypes(MIME_TYPES);
          const builder = new window.google.picker.PickerBuilder()
            .enableFeature(window.google.picker.Feature.MULTISELECT_ENABLED)
            .setOAuthToken(resp.access_token)
            .setDeveloperKey(API_KEY)
            .addView(view)
            .setTitle("Choose footage from Google Drive")
            .setCallback((data: any) => {
              if (data.action !== window.google.picker.Action.PICKED) return;
              const docs = (data.docs || []) as PickerDoc[];
              const { items, skipped } = validateDriveDocs(docs);
              onSelect(items, skipped);
            });
          if (PROJECT_ID) builder.setAppId(PROJECT_ID);
          builder.build().setVisible(true);
        },
        error_callback: () => {
          setBusy(false);
          onError("Google sign-in was not completed, so no Drive footage was selected.");
        },
      });
      tokenClient.requestAccessToken({ prompt: "" });
    } catch (e) {
      setBusy(false);
      onError(e instanceof Error ? e.message : "Could not open Google Drive picker.");
    }
  }

  return (
    <button type="button" className="cs-button" disabled={disabled || busy}
      onClick={() => void open()}>
      <HardDrive size={17} /> {busy ? "Opening Drive…" : "Choose from Google Drive"}
    </button>
  );
}
