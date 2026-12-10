import { test } from "node:test";
import assert from "node:assert/strict";
import { inscriptionFee, inscriptionUri, parseInscriptionUri } from "./inscription";

test("parseInscriptionUri accepts only the canonical form", () => {
  assert.equal(parseInscriptionUri("inscription:1"), "1");
  assert.equal(parseInscriptionUri("inscription:18446744073709551615"), "18446744073709551615");
  assert.equal(parseInscriptionUri(inscriptionUri(BigInt(42))), "42");
  for (const bad of [
    "",
    "inscription:",
    "inscription:0",
    "inscription:01",
    "inscription:1 ",
    "inscription://1",
    "Inscription:1",
    "inscription:1/2",
    "inscription:-1",
    "inscription:18446744073709551616",
    "https://example.com/inscription:1",
  ]) {
    assert.equal(parseInscriptionUri(bad), null, bad);
  }
  assert.equal(parseInscriptionUri(undefined), null);
});

test("inscriptionFee multiplies in base units", () => {
  assert.equal(inscriptionFee("100", 65536), BigInt(6553600));
  assert.equal(inscriptionFee(undefined, 10), BigInt(0));
  assert.equal(inscriptionFee("x", 10), BigInt(0));
});
