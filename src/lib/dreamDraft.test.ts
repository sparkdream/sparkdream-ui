import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCopyImageMarkdown } from "./contentScan/bodyImages";
import { copiesInBody, copiesNamedInBody, parseDraft, waitingCopies, type DraftCopy } from "./dreamDraft";

const A = "a".repeat(64);
const B = "b".repeat(64);
const copy = (sha256: string, mode: "wait" | "now"): DraftCopy => ({
  sha256,
  backend: "arweave",
  displayUrl: `https://img.test/img/${sha256}.webp`,
  sourceUrl: `https://img.test/src/${sha256}.png`,
  sizeBytes: 10,
  contentType: "image/png",
  mode,
});
const link = (c: DraftCopy) => buildCopyImageMarkdown(c.displayUrl, "", { target: c.sourceUrl, sha256: c.sha256 })!;

test("a draft waits only for the copies its body still links to", () => {
  const a = copy(A, "wait");
  const b = copy(B, "now");
  const body = `${link(a)}\n${link(b)}`;
  assert.deepEqual(waitingCopies({ body, copies: [a, b] }), [a]);
  assert.deepEqual(copiesInBody(body, [a, b]), [a, b]);
  // The image was taken out of the text: nothing to wait for.
  assert.deepEqual(waitingCopies({ body: link(b), copies: [a, b] }), []);
});

test("a copy's image counts as named when its link wrapper is taken off", () => {
  const a = copy(A, "wait");
  const b = copy(B, "now");
  assert.deepEqual(copiesNamedInBody(link(a), [a, b]), [a]);
  // Only the picture is left, or only the copied file's address.
  assert.deepEqual(copiesInBody(`![](${a.displayUrl})`, [a, b]), []);
  assert.deepEqual(copiesNamedInBody(`![](${a.displayUrl})`, [a, b]), [a]);
  assert.deepEqual(copiesNamedInBody(`see ${b.sourceUrl}`, [a, b]), [b]);
  assert.deepEqual(copiesNamedInBody("no image", [a, b]), []);
});

test("a stored draft is read defensively", () => {
  assert.equal(parseDraft(null), null);
  assert.equal(parseDraft("not json"), null);
  assert.equal(parseDraft("[]"), null);
  // Nothing in it.
  assert.equal(parseDraft(JSON.stringify({ title: " ", body: "", copies: [] })), null);
  const d = parseDraft(
    JSON.stringify({
      title: "t",
      body: 5,
      tags: ["x", 3],
      copies: [copy(A, "wait"), { sha256: "nope" }, { ...copy(B, "now"), maxFee: "12", mode: "odd" }, { ...copy(B, "now"), maxFee: "1e3" }],
    })
  );
  assert.ok(d);
  assert.equal(d.body, "");
  assert.deepEqual(d.tags, ["x"]);
  assert.equal(d.copies.length, 3);
  assert.equal(d.copies[1].maxFee, "12");
  // An unknown mode waits: the safe reading.
  assert.equal(d.copies[1].mode, "wait");
  assert.equal(d.copies[2].maxFee, undefined);
});

test("an edit of a published dream keeps its own draft, opened in its own form", async () => {
  const { draftHref, draftKey, editScope } = await import("./dreamDraft");
  assert.equal(draftKey("chain-1", "addr"), "dream-draft|chain-1|addr");
  assert.equal(draftKey("chain-1", "addr", editScope("12")), "dream-draft|chain-1|addr|edit|12");
  assert.equal(draftHref(""), "/imaginarium?write=1");
  assert.equal(draftHref(editScope("12")), "/imaginarium/12/edit");
  // Anything else opens the form for a new dream.
  assert.equal(draftHref("edit|x"), "/imaginarium?write=1");
  const d = parseDraft(JSON.stringify({ title: "t", body: "b", repliesEnabled: false }));
  assert.equal(d?.repliesEnabled, false);
});
