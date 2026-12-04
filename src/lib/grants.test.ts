import { test } from "node:test";
import assert from "node:assert/strict";
import { isNarrowSession } from "./grants";

const CP = "/sparkdream.service.v1.MsgSubmitCheckpoint";
const STORAGE = [
  "/sparkdream.storage.v1.MsgClaimRequest",
  "/sparkdream.storage.v1.MsgExtendClaim",
  "/sparkdream.storage.v1.MsgCompleteRequest",
  "/sparkdream.storage.v1.MsgDeclineRequest",
  CP,
];
const FLAG = "/sparkdream.storage.v1.MsgFlagRemoved";

test("daemon types: one or two are narrow", () => {
  assert.equal(isNarrowSession([CP], false), true);
  assert.equal(isNarrowSession([CP, "/sparkdream.federation.v1.MsgVerifyContent"], false), true);
  assert.equal(isNarrowSession([CP, "/sparkdream.blog.v1.MsgCreatePost"], false), false);
});

test("the storage operator worker's five types are narrow", () => {
  assert.equal(isNarrowSession(STORAGE, false), true);
  assert.equal(isNarrowSession(STORAGE.slice(0, 2), false), true);
});

test("the scanner worker's types are narrow", () => {
  assert.equal(isNarrowSession([FLAG, CP], false), true);
});

test("mixing profiles, other types or self-revoke is not narrow", () => {
  assert.equal(isNarrowSession([...STORAGE, FLAG], false), false);
  assert.equal(isNarrowSession([...STORAGE, "/sparkdream.federation.v1.MsgVerifyContent"], false), false);
  assert.equal(isNarrowSession(STORAGE, true), false);
  assert.equal(isNarrowSession([], false), false);
});
