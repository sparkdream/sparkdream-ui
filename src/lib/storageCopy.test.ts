import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFailed, copyMade, copyStage, gatewayOrigin, pickUpload } from "./storageCopy";
import { RequestStatus, type StorageRequest } from "@/types/storage";

const base: StorageRequest = {
  id: "1",
  requester: "sprkdrm1requester",
  backend: "arweave",
  sha256: "0".repeat(64),
  size_bytes: "10",
  content_type: "image/png",
  scanned: true,
  copy_fee: "1",
  status: RequestStatus.PENDING,
};
const FILE = "6gMYGFrjFU4t5Z8gv9K9dGeDdfD9yArnFV2BvTsPyCk";
const VERDICTS = "jpnXzX8V7fk4fGnYZ8v14H7QTwY95SHYtaV9lJQEB24";

test("a copy's stage follows the scanners, the claim, the upload and the completion", () => {
  assert.equal(copyStage(base, { scannersCleared: false }).key, "checking");
  assert.equal(copyStage(base, { scannersCleared: true }).key, "waiting");
  // Not known yet whether the scanners cleared it: no claim about them.
  assert.equal(copyStage(base).key, "waiting");
  const claimed = { ...base, status: RequestStatus.CLAIMED };
  assert.equal(copyStage(claimed).key, "uploading");
  assert.equal(copyStage(claimed, { upload: { id: FILE, confirmations: 0 } }).key, "confirming");
  assert.match(copyStage(claimed, { upload: { id: FILE, confirmations: 6 } }).line, /6 of 10 confirmations/);
  // Past what the worker waits for, the count stops at it.
  assert.match(copyStage(claimed, { upload: { id: FILE, confirmations: 40 } }).line, /10 of 10 confirmations/);
  const done = { ...base, status: RequestStatus.COMPLETED, locator: FILE };
  assert.equal(copyStage(done).key, "copied");
  assert.ok(copyMade(done) && copyMade({ ...done, status: RequestStatus.SETTLED }));
  // A completion without a locator is not a copy.
  assert.ok(!copyMade({ ...base, status: RequestStatus.COMPLETED }));
  for (const status of [RequestStatus.REJECTED, RequestStatus.EXPIRED, RequestStatus.CANCELLED]) {
    assert.ok(copyFailed({ ...base, status }));
    assert.equal(copyStage({ ...base, status }).key, "failed");
  }
});

test("the upload is the file's transaction, never the verdicts', with its confirmations", () => {
  const edges = [
    { node: { id: VERDICTS, tags: [{ name: "Type", value: "verdicts" }], block: { height: 100 } } },
    { node: { id: FILE, tags: [{ name: "SHA-256", value: "x" }], block: { height: 100 } } },
  ];
  assert.deepEqual(pickUpload(edges, 105), { id: FILE, confirmations: 6 });
  // Not mined yet.
  assert.deepEqual(pickUpload([{ node: { id: FILE, tags: [], block: null } }], 105), { id: FILE, confirmations: 0 });
  assert.equal(pickUpload([edges[0]], 105), null);
  assert.equal(pickUpload([{ node: { id: "not-an-id", tags: [] } }], 105), null);
});

test("a gateway's origin comes from its template", () => {
  assert.equal(gatewayOrigin("https://arweave.net/{id}"), "https://arweave.net");
  assert.equal(gatewayOrigin("https://gw.example/raw/{id}?x=1"), "https://gw.example");
  assert.equal(gatewayOrigin("http://gw.example/{id}"), null);
  assert.equal(gatewayOrigin("nonsense"), null);
});
