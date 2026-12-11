import assert from "node:assert";
import { validateDriveDocs, encodeDriveItemsB64 } from "./driveFootage.ts";

const { items, skipped } = validateDriveDocs([
  { id: "1AbC_dEfGhIjKlMnOpQrStUv", name: "clip.MOV", mimeType: "video/quicktime", sizeBytes: 123 },
  { id: "2AbC_dEfGhIjKlMnOpQrStUv", name: "photo.jpg", mimeType: "image/jpeg" },
  { id: "3AbC_dEfGhIjKlMnOpQrStUv", name: "song.mp3", mimeType: "audio/mpeg" },
  { id: "4AbC_dEfGhIjKlMnOpQrStUv", name: "folder", mimeType: "application/vnd.google-apps.folder" },
]);
assert.equal(items.length, 2);
assert.equal(items[0].kind, "video");
assert.equal(skipped.length, 2);
assert.match(skipped[0], /standalone audio/);
const b64 = encodeDriveItemsB64(items);
assert.match(b64, /^[A-Za-z0-9_-]+$/);
const decoded = JSON.parse(Buffer.from(b64, "base64url").toString());
assert.equal(decoded[0].id, items[0].id);
assert.equal(encodeDriveItemsB64([]), "");
console.log("driveFootage tests OK");
