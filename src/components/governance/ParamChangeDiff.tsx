"use client";

import { useEffect, useState } from "react";
import { getModuleParams } from "@/lib/api";
import { paramsBeforeTally } from "@/lib/chainHistory";
import { useChainConfig } from "@/contexts/ChainConfigContext";
import {
  displayValue,
  findFieldByApiKey,
  findModuleByTypeUrl,
  getByPath,
  type FieldDef,
  type ModuleDef,
} from "@/lib/paramMeta";
import { withDreamDenom } from "@/hooks/useDreamDenom";

/**
 * Before/after view of a governance `MsgUpdateParams`.
 *
 * The message carries the module's *whole* params object, not just the edited
 * fields, so "what does this proposal change?" is only answerable by diffing
 * it against what the chain holds now. We walk both objects leaf by leaf and
 * show the paths that differ, formatted with the same labels and units the
 * parameter-change form uses.
 *
 * That only holds while the proposal is open. Once it has concluded, the live
 * params are the wrong baseline: a passed proposal's own change reads as "no
 * difference", and everything later proposals and upgrades moved shows up as
 * if this proposal had touched it. A concluded proposal is therefore diffed
 * against the params the chain held just before the vote was tallied
 * (lib/chainHistory), which is what it actually replaced. Where a passed
 * proposal's value has since moved again, the row adds the current value.
 *
 * Those earlier params come from the chain's own tally record, or for a
 * proposal older than the record from the node's past state, which the node
 * only keeps until it prunes it. When neither has them the component says so. It does not fall back to the live comparison, which would
 * present later drift as this proposal's result.
 */

interface ParamDiffRow {
  /** LCD dot-path, e.g. `apprentice_tier.max_budget` */
  path: string;
  label: string;
  from: string;
  to: string;
  /** Set when the path has no FieldDef, so the row can show the raw path */
  unlabeled: boolean;
  /** The chain's current value, set only where it differs from `to`. */
  now?: string;
  /** For list params: the entries leaving and joining, shown instead of the
   * two whole lists. */
  list?: { removed: string[]; added: string[] };
}

/** One in-flight/settled params fetch per LCD path, shared by every card on
 * the page — a list of param proposals otherwise refetches the same module
 * params once per card. */
const paramsCache = new Map<string, Promise<Record<string, unknown>>>();

function fetchParams(module: ModuleDef): Promise<Record<string, unknown>> {
  const cached = paramsCache.get(module.paramPath);
  if (cached) return cached;
  const p = getModuleParams(module.paramPath).then(
    (res) => (res[module.responseKey] as Record<string, unknown>) || {}
  );
  paramsCache.set(module.paramPath, p);
  // Don't cache failures: a transient LCD error shouldn't poison the page.
  p.catch(() => paramsCache.delete(module.paramPath));
  return p;
}

export default function ParamChangeDiff({
  msg,
  concluded,
}: {
  msg: { "@type": string; [key: string]: unknown };
  /** Set once voting has ended. The diff is then taken against the params
   * from just before the tally instead of the live ones. `messageIndex` is
   * the position of `msg` in the proposal, and `passed` says whether the
   * change was applied. */
  concluded?: {
    proposalId: string;
    messageIndex: number;
    votingEndTime: string;
    passed: boolean;
  };
}) {
  const { config } = useChainConfig();
  const match = findModuleByTypeUrl(String(msg["@type"] || ""));
  const proposed = (msg.params as Record<string, unknown> | undefined) ?? null;

  const [current, setCurrent] = useState<Record<string, unknown> | null>(null);
  const [failed, setFailed] = useState(false);
  // Params from just before the tally, for a concluded proposal. "gone" when
  // the node no longer holds that state.
  const [before, setBefore] = useState<Record<string, unknown> | "gone" | null>(null);
  const [showAll, setShowAll] = useState(false);

  const paramPath = match?.module.paramPath;
  const votingEndTime = concluded?.votingEndTime;
  const proposalId = concluded?.proposalId;
  const messageIndex = concluded?.messageIndex;
  const passed = concluded?.passed ?? false;
  const typeUrl = String(msg["@type"] || "");

  useEffect(() => {
    if (!match || !votingEndTime || !proposalId || messageIndex === undefined) return;
    let cancelled = false;
    paramsBeforeTally({
      proposalId,
      messageIndex,
      typeUrl,
      paramPath: match.module.paramPath,
      responseKey: match.module.responseKey,
      votingEndTime,
    })
      .then((params) => {
        if (!cancelled) setBefore(params);
      })
      .catch(() => {
        if (!cancelled) setBefore("gone");
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramPath, votingEndTime, proposalId, messageIndex, typeUrl]);

  useEffect(() => {
    if (!match) return;
    let cancelled = false;
    fetchParams(match.module)
      .then((params) => {
        if (!cancelled) setCurrent(params);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
    // `match` is recomputed each render; the LCD path is what identifies it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramPath]);

  // Not a params message, or a module we have no field table for: the caller's
  // one-line description is all we can say.
  if (!match || !proposed) return null;

  const label = match.module.label;

  // What the proposal is compared against: the live params while it is open,
  // the params it replaced once it has concluded.
  const baseline = concluded
    ? before && before !== "gone"
      ? before
      : null
    : current && !failed
      ? current
      : null;

  const rows = baseline
    ? diffParams(
        match.module,
        baseline,
        proposed,
        config.displayDenom,
        config.dreamDisplayDenom,
        // Only a change that was applied can have been overtaken since.
        concluded && passed && !failed ? current : null
      )
    : [];

  const visible = showAll ? rows : rows.slice(0, 6);

  return (
    <div className="ml-3.5 mt-1 rounded-lg border border-zinc-800 bg-zinc-900/40 px-3 py-2">
      {!concluded && !current && !failed && (
        <div className="text-xs text-zinc-500">Loading current values...</div>
      )}

      {!concluded && failed && (
        <div className="text-xs text-zinc-500">
          {`Could not load the chain's current ${label} params to compare against.`}
        </div>
      )}

      {!concluded && baseline && rows.length === 0 && (
        <div className="text-xs text-zinc-500">
          {`No differences from the chain's current ${label} params.`}
        </div>
      )}

      {concluded && before === null && (
        <div className="text-xs text-zinc-500">
          {passed
            ? "Loading the values this proposal replaced..."
            : "Loading the values from when the vote ended..."}
        </div>
      )}

      {concluded && before === "gone" && (
        <div className="text-xs text-zinc-500">
          {passed
            ? `The ${label} params from before this proposal executed are no longer available, so what it changed cannot be shown.`
            : `The ${label} params from when this vote ended are no longer available, so what it would have changed cannot be shown.`}
        </div>
      )}

      {concluded && baseline && rows.length === 0 && (
        <div className="text-xs text-zinc-500">
          {passed
            ? `This proposal left every ${label} param at the value it already had.`
            : `This proposal would not have changed any ${label} param.`}
        </div>
      )}

      {concluded && rows.length > 0 && (
        <div className="mb-1.5 text-xs text-zinc-500">
          {passed
            ? "Changed when this proposal executed."
            : "Not applied. This is what the proposal would have changed when the vote ended."}
        </div>
      )}

      {visible.length > 0 && (
        <ul className="space-y-1">
          {visible.map((row) => (
            <li
              key={row.path}
              className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5"
            >
              <span
                className={`text-xs ${row.unlabeled ? "font-mono text-zinc-500" : "text-zinc-400"}`}
                title={row.path}
              >
                {row.label}
              </span>
              {row.list ? (
                <span className="flex flex-col items-end gap-0.5 text-xs">
                  {row.list.removed.length > 0 && (
                    <span className="text-zinc-500">
                      Removed:{" "}
                      <span className="line-through decoration-zinc-700">
                        {row.list.removed.join(", ")}
                      </span>
                    </span>
                  )}
                  {row.list.added.length > 0 && (
                    <span className="text-zinc-500">
                      Added:{" "}
                      <span className="font-medium text-white">
                        {row.list.added.join(", ")}
                      </span>
                    </span>
                  )}
                  {row.list.removed.length === 0 && row.list.added.length === 0 && (
                    <span className="text-zinc-500">Reordered</span>
                  )}
                  {row.now !== undefined && (
                    <span className="text-zinc-500">Changed again since</span>
                  )}
                </span>
              ) : (
                <span className="flex flex-wrap items-baseline justify-end gap-x-1.5 text-xs">
                  <span className="text-zinc-500 line-through decoration-zinc-700">
                    {row.from}
                  </span>
                  <span className="text-zinc-600">&rarr;</span>
                  <span className="font-medium text-white">{row.to}</span>
                  {row.now !== undefined && (
                    <span
                      className="text-zinc-500"
                      title="A later proposal or chain upgrade changed this param again"
                    >
                      ({row.now} now)
                    </span>
                  )}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {rows.length > visible.length && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="mt-1 text-xs text-indigo-400 hover:text-indigo-300"
        >
          {`Show all ${rows.length} changes`}
        </button>
      )}
    </div>
  );
}

// ── Diffing ─────────────────────────────────────────────────────────

/** Compare the proposed params against a baseline, leaf by leaf. Arrays
 * (coin lists, string lists) count as leaves: a per-element diff would say
 * less than showing the whole value before and after. `live`, when given, is
 * what the chain holds now, and marks the rows whose new value has since been
 * replaced. */
function diffParams(
  module: ModuleDef,
  current: Record<string, unknown>,
  proposed: Record<string, unknown>,
  displayDenom: string,
  dreamDenom: string,
  live: Record<string, unknown> | null = null
): ParamDiffRow[] {
  const paths = new Set<string>();
  collectLeafPaths(current, "", paths);
  collectLeafPaths(proposed, "", paths);

  const rows: ParamDiffRow[] = [];
  for (const path of paths) {
    const a = getByPath(current, path);
    const b = getByPath(proposed, path);
    if (sameValue(a, b)) continue;

    const field = findFieldByApiKey(module, path);
    const c = live ? getByPath(live, path) : b;
    rows.push({
      now: sameValue(b, c) ? undefined : formatParam(field, c, displayDenom, dreamDenom),
      path,
      label: field ? withDreamDenom(field.label, dreamDenom) : humanizePath(path),
      unlabeled: !field,
      from: formatParam(field, a, displayDenom, dreamDenom),
      to: formatParam(field, b, displayDenom, dreamDenom),
      list: field?.kind === "string-list" ? listDelta(a, b) : undefined,
    });
  }

  // Described fields first, in the form's own order, so a diff reads like the
  // form that produced it; anything we have no FieldDef for trails behind.
  const order = new Map(module.fields.map((f, i) => [f.apiKey, i]));
  return rows.sort((x, y) => {
    const xi = order.get(x.path) ?? Number.MAX_SAFE_INTEGER;
    const yi = order.get(y.path) ?? Number.MAX_SAFE_INTEGER;
    if (xi !== yi) return xi - yi;
    return x.path.localeCompare(y.path);
  });
}

function listDelta(a: unknown, b: unknown): { removed: string[]; added: string[] } {
  const from = Array.isArray(a) ? a.map(String) : [];
  const to = Array.isArray(b) ? b.map(String) : [];
  return {
    removed: from.filter((e) => !to.includes(e)),
    added: to.filter((e) => !from.includes(e)),
  };
}

function collectLeafPaths(
  value: unknown,
  prefix: string,
  out: Set<string>
): void {
  if (isPlainObject(value)) {
    for (const key of Object.keys(value)) {
      collectLeafPaths(value[key], prefix ? `${prefix}.${key}` : key, out);
    }
    return;
  }
  if (prefix) out.add(prefix);
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Values that are equal for display purposes. Protobuf JSON omits zero
 * values, so a field the chain reports as absent and one the proposal sends
 * as "0" are the same param, not a change. */
function sameValue(a: unknown, b: unknown): boolean {
  if (isZeroish(a) && isZeroish(b)) return true;
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function isZeroish(v: unknown): boolean {
  if (v === undefined || v === null) return false;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === "boolean") return v === false;
  if (typeof v === "number") return v === 0;
  if (typeof v === "string") {
    if (v === "" || v === "0s") return true;
    // "0", "0.000000000000000000" and other decimal spellings of zero
    return /^0*(\.0*)?$/.test(v);
  }
  return false;
}

/** Render one side of a change. Falls back to the raw JSON for paths the
 * form doesn't describe, so a CLI-built proposal still shows its values. */
function formatParam(
  field: FieldDef | undefined,
  raw: unknown,
  displayDenom: string,
  dreamDenom: string
): string {
  if (!field) {
    if (raw === undefined || raw === null) return "unset";
    if (typeof raw === "object") return JSON.stringify(raw);
    return String(raw);
  }

  if (field.kind === "int-list") {
    return Array.isArray(raw) && raw.length ? raw.map(String).join(", ") : "none";
  }
  if (field.kind === "enum") {
    const opt = field.options?.find((o) => o.name === raw || o.value === raw);
    if (opt) return opt.label;
  }

  const shown = trimDecimal(displayValue(field, raw));
  if (shown === "") return defaultForKind(field, displayDenom, dreamDenom);

  const unit = unitLabel(field, displayDenom, dreamDenom);
  return unit ? `${shown} ${unit}` : shown;
}

/** LegacyDec values arrive at full precision ("0.750000000000000000"); a diff
 * reads better as "0.75". Value-preserving, and display-only. */
function trimDecimal(value: string): string {
  if (!/^-?\d+\.\d+$/.test(value)) return value;
  return value.replace(/0+$/, "").replace(/\.$/, "");
}

/** What an absent field means on the wire, by kind: protobuf JSON drops zero
 * values, so "missing" is a zero, not an unknown. */
function defaultForKind(field: FieldDef, displayDenom: string, dreamDenom: string): string {
  if (field.kind === "boolean") return "false";
  if (field.kind === "string") return "unset";
  const unit = unitLabel(field, displayDenom, dreamDenom);
  return unit ? `0 ${unit}` : "0";
}

function unitLabel(field: FieldDef, displayDenom: string, dreamDenom: string): string {
  switch (field.kind) {
    case "duration":
      return field.unit || "seconds";
    case "amount":
    case "coin":
    case "coins":
      return displayDenom;
    case "dream":
      return dreamDenom;
    default:
      return "";
  }
}

/** "apprentice_tier.max_budget" -> "Apprentice tier / max budget". Only used
 * for params the form has no FieldDef for. */
function humanizePath(path: string): string {
  return path
    .split(".")
    .map((seg) => seg.replace(/_/g, " "))
    .join(" / ")
    .replace(/^./, (c) => c.toUpperCase());
}
