// Direct upload lane (Dec 18, 2026): upload video files straight into the platform,
// without Google Drive. Pick files, they upload to the private dtm-uploads bucket,
// indexing starts automatically, and when indexing finishes the render is dispatched
// through the existing engine-dispatch / Make route, so the finished video lands in
// the platform previews + Telegram review like a normal render. Status shown here is
// one line: uploading -> indexing -> rendering -> ready (or an error message). When
// the render is ready, its preview video is shown below the status.
import { useEffect, useRef, useState } from "react";
import { PREVIEW_SLUGS, fetchRunState } from "./ArchiveDriveCreate";
import ReelFeedback from "./ReelFeedback";
import {
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_FILES,
  dispatchUploadIndex,
  dispatchUploadRender,
  fetchUploadFiles,
  findRenderPreview,
  newUploadBatchId,
  renderPreviewUrl,
  uploadOneFile,
  type UploadBatchStatus,
  type UploadFileRecord,
} from "./lib/uploadLane";

const POLL_MS = 10000;

function phaseLabel(phase: UploadBatchStatus, done: number, total: number): string {
  switch (phase) {
    case "uploading":
      return `Uploading ${done} of ${total} files...`;
    case "indexing":
      return `Indexing ${done} of ${total} files...`;
    case "rendering":
      return "Rendering... the finished video will appear below when it is ready.";
    case "ready":
      return "Ready — your video is below.";
    case "error":
      return "Upload failed.";
    default:
      return "";
  }
}

export default function UploadCreate({ template }: { template: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<UploadBatchStatus | "idle">("idle");
  const [names, setNames] = useState<string[]>([]);
  const [indexedCount, setIndexedCount] = useState(0);
  const [uploadedCount, setUploadedCount] = useState(0);
  const [error, setError] = useState("");
  const [batchId, setBatchId] = useState("");
  const [readySlug, setReadySlug] = useState<string | null>(null);
  const run = useRef<{ id: number | null; at: number } | null>(null);
  const busy = phase === "uploading" || phase === "indexing" || phase === "rendering";

  // Poll the registry while a batch is indexing, then look for the finished render.
  // When every file is indexed, dispatch the render once (the claim in
  // dispatchUploadRender guards against a second dispatch from another tick/tab).
  useEffect(() => {
    if (!batchId || (phase !== "indexing" && phase !== "rendering")) return;
    let stopped = false;
    const tick = async () => {
      try {
        if (phase === "indexing") {
          const files = await fetchUploadFiles(batchId);
          if (stopped) return;
          const failed = files.find((f) => f.status === "error");
          if (failed) {
            setError(failed.error || `Indexing failed for ${failed.file_name}.`);
            setPhase("error");
            return;
          }
          const indexed = files.filter((f) => f.status === "indexed");
          setIndexedCount(indexed.length);
          if (files.length > 0 && indexed.length === files.length) {
            const dispatched = await dispatchUploadRender(batchId, template, files);
            if (stopped) return;
            if (dispatched) { run.current = { id: dispatched.runId, at: Date.now() }; setPhase("rendering"); }
          }
        } else if (phase === "rendering") {
          const slug = await findRenderPreview(batchId, [template, ...PREVIEW_SLUGS]);
          if (!stopped && slug) {
            setReadySlug(slug);
            setPhase("ready");
          } else if (!stopped && run.current?.id && await fetchRunState(run.current.at, run.current.id) === "failed") {
            if (stopped) return;
            setError("The render failed. Clear and try again.");
            setPhase("error");
          }
        }
      } catch (e) {
        if (!stopped) {
          setError(e instanceof Error ? e.message : "Something went wrong while checking the batch.");
          setPhase("error");
        }
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), POLL_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [batchId, phase, template]);

  async function handleFiles(list: FileList | null) {
    if (!list || list.length === 0 || busy) return;
    const picked = Array.from(list);
    setError("");
    setIndexedCount(0);
    setUploadedCount(0);
    setReadySlug(null);
    if (picked.length > MAX_UPLOAD_FILES) {
      setError(`Choose up to ${MAX_UPLOAD_FILES} files at a time.`);
      setPhase("error");
      return;
    }
    const bad = picked.find((f) => !f.type.startsWith("video/"));
    if (bad) {
      setError(`${bad.name} is not a video file.`);
      setPhase("error");
      return;
    }
    const tooBig = picked.find((f) => f.size > MAX_UPLOAD_BYTES);
    if (tooBig) {
      setError(`${tooBig.name} is larger than 2 GB.`);
      setPhase("error");
      return;
    }
    const id = newUploadBatchId();
    setBatchId(id);
    setNames(picked.map((f) => f.name));
    setPhase("uploading");
    try {
      const records: UploadFileRecord[] = [];
      for (const file of picked) {
        const record = await uploadOneFile(id, template, file);
        records.push(record);
        setUploadedCount(records.length);
      }
      await dispatchUploadIndex(id, template, records.map((r) => r.id));
      setPhase("indexing");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed.");
      setPhase("error");
    }
  }

  function reset() {
    setPhase("idle");
    setNames([]);
    setIndexedCount(0);
    setUploadedCount(0);
    setError("");
    setBatchId("");
    setReadySlug(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  const statusText =
    phase === "error"
      ? error
      : phase === "uploading"
        ? phaseLabel("uploading", uploadedCount, names.length)
        : phase === "indexing"
          ? phaseLabel("indexing", indexedCount, names.length)
          : phase === "rendering" || phase === "ready"
            ? phaseLabel(phase, names.length, names.length)
            : "";

  const previewUrl = phase === "ready" && readySlug ? renderPreviewUrl(batchId, readySlug) : null;

  return (
    <div style={{ marginTop: 16 }}>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          style={{
            background: "#14532d",
            color: "#fff",
            border: "none",
            borderRadius: 8,
            padding: "8px 14px",
            cursor: busy ? "default" : "pointer",
          }}
        >
          Upload videos
        </button>
        {(names.length > 0 || phase === "error") && (
          <button type="button" onClick={reset} disabled={busy} className="btn">
            Clear
          </button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="video/*"
        multiple
        style={{ display: "none" }}
        onChange={(e) => void handleFiles(e.target.files)}
      />
      {names.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <strong>
            {names.length} file{names.length === 1 ? "" : "s"} uploaded
          </strong>
          <ul style={{ margin: "8px 0", paddingLeft: 0, listStyle: "none", display: "grid", gap: 8 }}>
            {names.map((name) => (
              <li
                key={name}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "6px 8px",
                  border: "1px solid #e5e7eb",
                  borderRadius: 8,
                }}
              >
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={name}>
                  {name}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {statusText && (
        <p role="status" style={{ marginTop: 16 }}>
          {statusText}
        </p>
      )}
      {previewUrl && (
        <div style={{ marginTop: 16 }}>
          <strong>Preview</strong>
          <video controls preload="metadata" src={previewUrl} style={{ width: "100%", borderRadius: 8, marginTop: 8 }} />
          <ReelFeedback batch={batchId} template={readySlug ?? template} />
        </div>
      )}
    </div>
  );
}
