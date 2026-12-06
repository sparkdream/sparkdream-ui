// Discussion subject references must be in the chain's canonical spelling
// (commontypes.ParseContentRef), or MsgCreatePost / MsgSetThreadSubjects
// refuse them and the Discussions query answers InvalidArgument.
//
//   npm test

import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSubject, parseSubject, sameSubjects, subjectHref, subjectLabel } from "./subjects";

test("buildSubject spells references canonically", () => {
  assert.equal(buildSubject("rep/project", ["5"]), "rep/project/5");
  assert.equal(buildSubject("rep/project", ["007"]), "rep/project/7");
  assert.equal(buildSubject("commons/proposal", ["0"]), "commons/proposal/0");
  assert.equal(buildSubject("artifact/token", ["3", "7"]), "artifact/token/3/7");
  assert.equal(buildSubject("artifact/token", ["3", ""]), null);
  assert.equal(buildSubject("rep/project", ["x"]), null);
  assert.equal(buildSubject("forum/post", ["1"]), null);
});

test("parseSubject accepts only known kinds in canonical form", () => {
  assert.deepEqual(parseSubject("artifact/token/3/7")?.ids, ["3", "7"]);
  assert.equal(parseSubject("rep/initiative/5")?.kind.label, "Initiative");
  assert.equal(parseSubject("rep/initiative/05"), null);
  assert.equal(parseSubject("rep/initiative/5/1"), null);
  assert.equal(parseSubject("rep/member/5"), null);
  assert.equal(parseSubject("Rep/initiative/5"), null);
});

test("labels, links and set comparison", () => {
  assert.equal(subjectLabel("artifact/token/3/7"), "Artifact token #3/7");
  assert.equal(subjectLabel("nope"), "nope");
  assert.equal(subjectHref("blog/post/9"), "/imaginarium/9");
  assert.equal(subjectHref("commons/proposal/0"), "/governance?view=community-proposals&proposal=0");
  assert.equal(subjectHref("nope"), null);
  assert.ok(sameSubjects(["a", "b"], ["b", "a"]));
  assert.ok(!sameSubjects(["a"], ["a", "b"]));
});
