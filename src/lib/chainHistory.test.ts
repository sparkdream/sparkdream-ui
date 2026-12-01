import { test } from "node:test";
import assert from "node:assert/strict";
import { findBlockAtOrAfter, timeNanos } from "./chainHistory";

const SEC = BigInt(1_000_000_000);

/** A chain whose block h was produced at times[h - 1]. */
function chain(times: bigint[], missing: (h: number) => boolean = () => false) {
  let reads = 0;
  const timeOf = async (h: number) => {
    reads++;
    return missing(h) ? null : times[h - 1];
  };
  return { timeOf, reads: () => reads };
}

function expected(times: bigint[], target: bigint): number {
  return times.findIndex((t) => t >= target) + 1;
}

test("timeNanos keeps nanosecond order that Date would lose", () => {
  const a = timeNanos("2026-11-20T14:16:04.690142554Z");
  const b = timeNanos("2026-11-20T14:16:04.690900000Z");
  assert.ok(a !== null && b !== null && a < b);
  assert.equal(timeNanos("2026-11-20T14:16:04Z"), BigInt(Date.parse("2026-11-20T14:16:04Z")) * BigInt(1_000_000));
  assert.equal(timeNanos("0001-01-01T00:00:00Z"), null);
  assert.equal(timeNanos(""), null);
});

test("finds the first block at or after a time on a steady chain", async () => {
  const times = Array.from({ length: 300_000 }, (_, i) => BigInt(i) * BigInt(3) * SEC);
  for (const target of [BigInt(0), BigInt(1), BigInt(3) * SEC, BigInt(450_001) * SEC, times[times.length - 1]]) {
    const c = chain(times);
    assert.equal(await findBlockAtOrAfter(target, times.length, c.timeOf), expected(times, target));
    assert.ok(c.reads() < 40, `took ${c.reads()} reads`);
  }
});

test("copes with a long halt in the middle of the chain", async () => {
  const times: bigint[] = [];
  let t = BigInt(0);
  for (let i = 0; i < 50_000; i++) {
    t += i === 20_000 ? BigInt(86_400) * SEC : BigInt(3) * SEC;
    times.push(t);
  }
  for (const h of [1, 19_999, 20_000, 20_001, 20_002, 49_999]) {
    const target = times[h - 1] - BigInt(1);
    const c = chain(times);
    assert.equal(await findBlockAtOrAfter(target, times.length, c.timeOf), expected(times, target));
    assert.ok(c.reads() < 60, `took ${c.reads()} reads`);
  }
});

test("works when the node has pruned its early blocks", async () => {
  const times = Array.from({ length: 10_000 }, (_, i) => BigInt(i) * SEC);
  const c = chain(times, (h) => h < 4_000);
  const target = BigInt(7_500) * SEC + BigInt(1);
  assert.equal(await findBlockAtOrAfter(target, times.length, c.timeOf), expected(times, target));
});

test("refuses to answer when the boundary lies in pruned blocks", async () => {
  const times = Array.from({ length: 10_000 }, (_, i) => BigInt(i) * SEC);
  const c = chain(times, (h) => h < 4_000);
  await assert.rejects(findBlockAtOrAfter(BigInt(2_000) * SEC, times.length, c.timeOf));
});

test("refuses a time the chain has not reached", async () => {
  const times = [BigInt(1) * SEC, BigInt(2) * SEC];
  await assert.rejects(findBlockAtOrAfter(BigInt(5) * SEC, 2, chain(times).timeOf));
});
