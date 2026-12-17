import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronRight,
  FileImage,
  FileVideo,
  Folder,
  Loader2,
  Music,
  Search,
  X,
} from "lucide-react";
import type { PickerDoc } from "./lib/drivePicker";

const FOLDER_MIME = "application/vnd.google-apps.folder";
const PAGE_SIZE = 100;
export interface DrivePickerEntry {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  thumbnailLink?: string;
}

interface DriveFilePickerProps {
  accessToken: string;
  maxPerKind?: number;
  onDone: (docs: PickerDoc[]) => void;
  onCancel: () => void;
}

interface Crumb {
  id: string;
  name: string;
}

function isFolder(entry: DrivePickerEntry): boolean {
  return entry.mimeType === FOLDER_MIME;
}

function isAudio(entry: DrivePickerEntry): boolean {
  return entry.mimeType.startsWith("audio/");
}

function isSelectable(entry: DrivePickerEntry): boolean {
  return entry.mimeType.startsWith("video/") || entry.mimeType.startsWith("image/");
}

function kindOf(entry: DrivePickerEntry): "video" | "photo" {
  return entry.mimeType.startsWith("image/") ? "photo" : "video";
}

function kindLabel(entry: DrivePickerEntry): string {
  if (isFolder(entry)) return "Folder";
  if (isAudio(entry)) return "Audio";
  return kindOf(entry) === "photo" ? "Photo" : "Video";
}

function escapeDriveQuery(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function formatBytes(size?: string): string {
  if (!size) return "";
  const bytes = Number(size);
  if (!Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function formatDate(value?: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
/**
 * DateTheMoment-styled file picker for Google Drive.
 *
 * It lists Drive with the same read-only OAuth token the old Google Picker
 * used, through the same Drive API v3 files.list calls DriveInventory
 * already makes, so it sees the same files and folders (including files
 * the platform has not indexed yet). Selection is returned in one go as
 * PickerDoc[] and validated by validateDriveDocs exactly as before, so
 * indexed/unindexed handling, selection persistence and the Create block
 * are unchanged. Standalone audio is shown but cannot be selected.
 */
export default function DriveFilePicker({ accessToken, maxPerKind = 200, onDone, onCancel }: DriveFilePickerProps) {
  const [path, setPath] = useState<Crumb[]>([{ id: "root", name: "My Drive" }]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [items, setItems] = useState<DrivePickerEntry[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selected, setSelected] = useState<Map<string, PickerDoc>>(new Map());
  const requestIdRef = useRef(0);

  const currentFolder = path[path.length - 1];
  const searching = debouncedSearch.trim().length > 0;

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const load = useCallback(
    async (parentId: string, query: string, pageToken: string | null, append: boolean) => {
      const requestId = ++requestIdRef.current;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
      }
      try {
        const q = query.trim()
          ? `name contains '${escapeDriveQuery(query.trim())}' and trashed = false`
          : `'${parentId}' in parents and trashed = false`;
        const params = new URLSearchParams({
          pageSize: String(PAGE_SIZE),
          orderBy: "folder,name",
          fields: "nextPageToken,files(id,name,mimeType,size,modifiedTime,thumbnailLink)",
          includeItemsFromAllDrives: "true",
          supportsAllDrives: "true",
          q,
        });
        if (pageToken) params.set("pageToken", pageToken);
        const response = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!response.ok) {
          if (response.status === 401 || response.status === 403) {
            throw new Error("Your Google Drive session expired. Close this picker and try again.");
          }
          throw new Error("Google Drive could not list these files. Please try again.");
        }
        const data = (await response.json()) as { files?: DrivePickerEntry[]; nextPageToken?: string };
        if (requestId !== requestIdRef.current) return;
        const visible = (data.files ?? []).filter((entry) => isFolder(entry) || isSelectable(entry) || isAudio(entry));
        setItems((previous) => (append ? [...previous, ...visible] : visible));
        setNextPageToken(data.nextPageToken ?? null);
      } catch (err) {
        if (requestId !== requestIdRef.current) return;
        setError(err instanceof Error ? err.message : "Google Drive could not list these files. Please try again.");
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [accessToken],
  );

  useEffect(() => {
    void load(currentFolder.id, debouncedSearch, null, false);
  }, [currentFolder.id, debouncedSearch, load]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);
  const selectedList = useMemo(() => Array.from(selected.values()), [selected]);
  const videoCount = selectedList.filter((doc) => doc.mimeType.startsWith("video/")).length;
  const photoCount = selectedList.filter((doc) => doc.mimeType.startsWith("image/")).length;

  const clearSearch = () => {
    setSearch("");
    setDebouncedSearch("");
  };

  const openFolder = (entry: DrivePickerEntry) => {
    clearSearch();
    setPath((previous) => [...previous, { id: entry.id, name: entry.name }]);
  };

  const goToCrumb = (index: number) => {
    clearSearch();
    setPath((previous) => previous.slice(0, index + 1));
  };

  const goBack = () => {
    if (path.length > 1) goToCrumb(path.length - 2);
  };

  const toggle = (entry: DrivePickerEntry) => {
    if (!isSelectable(entry)) return;
    if (selected.has(entry.id)) {
      const next = new Map(selected);
      next.delete(entry.id);
      setSelected(next);
      setNotice(null);
      return;
    }
    const kind = kindOf(entry);
    const kindCount = kind === "photo" ? photoCount : videoCount;
    if (kindCount >= maxPerKind) {
      setNotice(`You can select up to ${maxPerKind} ${kind === "photo" ? "photos" : "videos"} at a time.`);
      return;
    }
    const next = new Map(selected);
    next.set(entry.id, {
      id: entry.id,
      name: entry.name,
      mimeType: entry.mimeType,
      size: entry.size ? Number(entry.size) : undefined,
      url: `https://drive.google.com/file/d/${entry.id}/view`,
    });
    setSelected(next);
  };
  return (
    <div className="dtm-picker-overlay" role="dialog" aria-modal="true" aria-label="Choose footage from Google Drive" data-testid="drive-file-picker">
      <div className="dtm-picker-panel">
        <div className="dtm-picker-header">
          <div>
            <h2>Choose footage</h2>
            <p>Videos and photos from Google Drive</p>
          </div>
          <button type="button" className="dtm-picker-close" onClick={onCancel} aria-label="Close picker">
            <X size={20} />
          </button>
        </div>
        <div className="dtm-picker-search">
          <Search size={18} aria-hidden="true" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search Drive"
            aria-label="Search Google Drive"
            data-testid="drive-picker-search"
          />
          {search ? (
            <button type="button" onClick={clearSearch} aria-label="Clear search">
              <X size={16} />
            </button>
          ) : null}
        </div>
        {searching ? (
          <div className="dtm-picker-search-note">
            <span>Search results for &ldquo;{debouncedSearch.trim()}&rdquo;</span>
            <button type="button" onClick={clearSearch}>
              Clear
            </button>
          </div>
        ) : (
          <div className="dtm-picker-crumbs">
            <button type="button" className="dtm-picker-back" onClick={goBack} disabled={path.length <= 1} aria-label="Go back">
              <ArrowLeft size={16} /> Back
            </button>
            <nav aria-label="Folder">
              {path.map((crumb, index) => (
                <span key={crumb.id} className="dtm-picker-crumb">
                  {index > 0 ? <ChevronRight size={14} aria-hidden="true" /> : null}
                  <button
                    type="button"
                    onClick={() => goToCrumb(index)}
                    aria-current={index === path.length - 1 ? "page" : undefined}
                    className={index === path.length - 1 ? "dtm-picker-crumb-current" : undefined}
                  >
                    {crumb.name}
                  </button>
                </span>
              ))}
            </nav>
          </div>
        )}
        <div className="dtm-picker-list">
          {loading ? (
            <div className="dtm-picker-status">
              <Loader2 className="dtm-picker-spin" size={20} /> Loading&hellip;
            </div>
          ) : error ? (
            <div className="dtm-picker-status dtm-picker-error">
              <AlertTriangle size={18} />
              <span>{error}</span>
              <button type="button" onClick={() => void load(currentFolder.id, debouncedSearch, null, false)}>
                Try again
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="dtm-picker-status">No videos or photos here yet.</div>
          ) : (
            items.map((entry) => {
              const folder = isFolder(entry);
              const audio = isAudio(entry);
              const selectable = isSelectable(entry);
              const isSelected = selected.has(entry.id);
              const meta = [kindLabel(entry), formatBytes(entry.size), formatDate(entry.modifiedTime)]
                .filter(Boolean)
                .join(" \u00b7 ");
              return (
                <button
                  key={entry.id}
                  type="button"
                  className={`dtm-picker-row${isSelected ? " dtm-picker-row-selected" : ""}${audio ? " dtm-picker-row-disabled" : ""}`}
                  onClick={() => {
                    if (folder) openFolder(entry);
                    else toggle(entry);
                  }}
                  disabled={audio}
                  data-file-id={entry.id}
                  data-file-kind={kindLabel(entry)}
                  aria-pressed={selectable ? isSelected : undefined}
                >
                  <span className="dtm-picker-thumb" aria-hidden="true">
                    {entry.thumbnailLink ? (
                      <img src={entry.thumbnailLink} alt="" />
                    ) : folder ? (
                      <Folder size={20} />
                    ) : audio ? (
                      <Music size={20} />
                    ) : kindOf(entry) === "photo" ? (
                      <FileImage size={20} />
                    ) : (
                      <FileVideo size={20} />
                    )}
                  </span>
                  <span className="dtm-picker-row-main">
                    <span className="dtm-picker-row-name">{entry.name}</span>
                    <span className="dtm-picker-row-meta">
                      {meta}
                      {audio ? " \u00b7 Not selectable" : ""}
                      {folder ? " \u00b7 Open folder" : ""}
                    </span>
                  </span>
                  {folder ? (
                    <ChevronRight size={18} aria-hidden="true" />
                  ) : (
                    <span className="dtm-picker-check" aria-hidden="true">
                      {isSelected ? <Check size={16} /> : null}
                    </span>
                  )}
                </button>
              );
            })
          )}
          {nextPageToken && !loading && !error ? (
            <button type="button" className="dtm-picker-load-more" onClick={() => void load(currentFolder.id, debouncedSearch, nextPageToken, true)} disabled={loadingMore}>
              {loadingMore ? "Loading\u2026" : "Load more"}
            </button>
          ) : null}
        </div>
        {notice ? (
          <div className="dtm-picker-notice" role="status">
            {notice}
          </div>
        ) : null}
        <div className="dtm-picker-footer">
          <span data-testid="drive-picker-selected-count">
            {selectedList.length} selected{videoCount > 0 || photoCount > 0 ? ` \u00b7 ${videoCount} video${videoCount === 1 ? "" : "s"} \u00b7 ${photoCount} photo${photoCount === 1 ? "" : "s"}` : ""}
          </span>
          <div className="dtm-picker-footer-actions">
            <button type="button" className="dtm-picker-cancel" onClick={onCancel}>
              Cancel
            </button>
            <button type="button" className="dtm-picker-done" onClick={() => onDone(selectedList)} disabled={selectedList.length === 0} data-testid="drive-picker-done">
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
