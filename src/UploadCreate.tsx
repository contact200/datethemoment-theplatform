// Direct upload lane (Dec 18, 2026): upload video files straight into the platform,
// without Google Drive. Pick files, they upload to the private dtm-uploads bucket,
// indexing starts automatically, and when indexing finishes the render is dispatched
// through the existing engine-dispatch / Make route, so the finished video lands in
// the platform previews + Telegram review like a normal render. Status shown here is
// one line: uploading -> indexing -> rendering -> ready (or an error message).
import { useEffect, useRef, useState } from "react";
import {
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_FILES,
  dispatchUploadIndex,
  dispatchUploadRender,
  fetchUploadFiles,
  hasRenderAsset,
  newUploadBatchId,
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
      return "Rendering... the finished video will appear in Previews below.";
    case "ready":
      return "Ready — your video is in Previews below.";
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
  const [uploaded, setUploaded] = useState<UploadFileRecord[]>([]);
  const [indexedCount, setIndexedCount] = useState(0);
  const [uploadedCount, setUploadedCount] = useState(0);
  const [error, setError] = useState("");
  const [batchId, setBatchId] = useState("");
  const busy = phase === "uploading" || phase === "indexing" || phase === "rendering";

  // Poll the registry while a batch is indexing, then while it is rendering.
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
          setUploaded(files);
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
            if (dispatched) setPhase("rendering");
          }
        } else if (phase === "rendering") {
          if (await hasRenderAsset(batchId)) {
            if (!stopped) setPhase("ready");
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
    setUploaded([]);
    setIndexedCount(0);
    setUploadedCount(0);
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
      setUploaded(records);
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
    setUploaded([]);
    setIndexedCount(0);
    setUploadedCount(0);
    setError("");
    setBatchId("");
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
    </div>
  );
}
