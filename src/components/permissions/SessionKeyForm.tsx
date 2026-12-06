"use client";

import { useState } from "react";
import type { SessionParams } from "@/types/session";
import { useWallet } from "@/contexts/WalletContext";
import { useChainConfig } from "@/contexts/ChainConfigContext";
import { sessionKeyGrantMsg } from "@/lib/grantMsgs";
import { parseDreamToUdream, parseSparkToUspark } from "@/lib/utils";
import { useDreamDenom } from "@/hooks/useDreamDenom";
import { NARROW_SESSION_MAX_MSG_TYPES, NARROW_SESSION_PROFILES, durationSeconds, int, isNarrowSession, msgTypeLabel } from "@/lib/grants";
import NumberInput from "@/components/NumberInput";
import { AddressInput, ConsentNotice, Field, FormActions, FormShell, INPUT_CLASS, useResolvedAddress } from "./fields";

const DAY = 86_400;

// When a grant made now expires, `seconds` from the moment of signing. Read
// in the submit handler, never while rendering.
function expiryFromNow(seconds: number): Date {
  return new Date(Date.now() + seconds * 1000);
}

export default function SessionKeyForm({
  params,
  allowedTypes,
  onDone,
  onCancel,
}: {
  params: SessionParams | null;
  allowedTypes: string[];
  onDone: () => void;
  onCancel: () => void;
}) {
  const { signerAddress, signAndBroadcast } = useWallet();
  const { config: { denom: DENOM, displayDenom: DISPLAY } } = useChainConfig();
  const dream = useDreamDenom();

  // Caps from live params; fallbacks match the chain defaults.
  const broadMaxDays = Math.max(1, Math.floor((durationSeconds(params?.max_expiration) || 7 * DAY) / DAY));
  // No fallback: a chain without the param applies max_expiration to every key.
  const narrowMaxDays = Math.max(
    broadMaxDays,
    Math.floor(durationSeconds(params?.narrow_session_max_expiration) / DAY),
  );
  const maxSpend = (int(params?.max_spend_limit_amount) || 100_000_000) / 1_000_000;
  const maxExec = int(params?.max_exec_count) || 10_000;
  const maxTypes = int(params?.max_msg_types_per_session) || allowedTypes.length;

  const [grantee, setGrantee] = useState("");
  const resolved = useResolvedAddress(grantee);
  const [types, setTypes] = useState<string[]>([]);
  const [spend, setSpend] = useState(String(maxSpend));
  const [days, setDays] = useState(String(broadMaxDays));
  const [execs, setExecs] = useState(String(maxExec));
  const [selfRevoke, setSelfRevoke] = useState(false);
  // Optional value budgets (chain v1.1.2), whole units as typed. Empty = no
  // cap beyond the chain's own ceiling.
  const [sparkPerExec, setSparkPerExec] = useState("");
  const [sparkTotal, setSparkTotal] = useState("");
  const [dreamPerExec, setDreamPerExec] = useState("");
  const [dreamTotal, setDreamTotal] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const spendBase = parseSparkToUspark(spend);
  const d = parseInt(days, 10) || 0;
  const n = parseInt(execs, 10) || 0;
  const typeCount = types.length + (selfRevoke ? 1 : 0);
  const narrow = isNarrowSession(types, selfRevoke);
  // Budgets only bind rep actions (initiative SPARK, staking, DREAM locks).
  const repSelected = types.some((t) => t.startsWith("/sparkdream.rep.v1."));
  const budgetInputs: [string, string, (v: string) => string | null][] = [
    [sparkPerExec, `${DISPLAY} per use`, parseSparkToUspark],
    [sparkTotal, `${DISPLAY} in total`, parseSparkToUspark],
    [dreamPerExec, `${dream} per use`, parseDreamToUdream],
    [dreamTotal, `${dream} in total`, parseDreamToUdream],
  ];
  const maxDays = narrow ? narrowMaxDays : broadMaxDays;

  function validate(): string | null {
    if (!resolved.address) return "Enter a valid address for the key";
    if (resolved.address === signerAddress) return "The key must be a different address";
    if (types.length === 0) return "Pick at least one action";
    if (typeCount > maxTypes) return `At most ${maxTypes} actions per key`;
    if (!spendBase || BigInt(spendBase) <= BigInt(0)) return `Fee budget must be greater than 0 ${DISPLAY}`;
    if (Number(spend) > maxSpend) return `Fee budget is limited to ${maxSpend} ${DISPLAY}`;
    if (d < 1 || d > maxDays) return `Duration must be between 1 and ${maxDays} days`;
    if (n < 1 || n > maxExec) return `Uses must be between 1 and ${maxExec.toLocaleString()}`;
    if (note.length > 256) return "Note is limited to 256 characters";
    for (const [v, label, parse] of budgetInputs) {
      if (v.trim() && parse(v.trim()) === null) return `Enter a valid amount for ${label}`;
    }
    return null;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await signAndBroadcast([
        sessionKeyGrantMsg(
          {
            granter: signerAddress ?? "",
            grantee: resolved.address ?? "",
            // A minute short of the cap so a late block can't push it over.
            expiresAt: expiryFromNow(d * DAY - 60),
            note,
          },
          {
            allowedMsgTypes: types,
            denom: DENOM,
            spendLimit: spendBase ?? "0",
            maxExecCount: n,
            allowSelfRevoke: selfRevoke,
            budgets: repSelected
              ? {
                  maxSparkPerExec: parseSparkToUspark(sparkPerExec.trim()) ?? undefined,
                  maxSparkTotal: parseSparkToUspark(sparkTotal.trim()) ?? undefined,
                  maxDreamPerExec: parseDreamToUdream(dreamPerExec.trim()) ?? undefined,
                  maxDreamTotal: parseDreamToUdream(dreamTotal.trim()) ?? undefined,
                }
              : undefined,
          },
        ),
      ]);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create session key");
    } finally {
      setSubmitting(false);
    }
  };

  const toggle = (t: string) =>
    setTypes((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));

  return (
    <FormShell
      title="New session key"
      intro="Let another address (such as a hot wallet or a bot) sign selected actions as you, with fees paid from a budget you set."
      onSubmit={handleSubmit}
    >
      <Field id="sk-grantee" label="Key address" help="The address that will sign on your behalf">
        <AddressInput id="sk-grantee" value={grantee} onChange={setGrantee} resolved={resolved} />
      </Field>

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-sm font-medium text-zinc-300">Allowed actions</span>
          <button
            type="button"
            onClick={() => setTypes(types.length === allowedTypes.length ? [] : [...allowedTypes])}
            className="text-xs text-indigo-400 hover:text-indigo-300"
          >
            {types.length === allowedTypes.length ? "Deselect all" : "Select all"}
          </button>
        </div>
        <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-800/50 p-3">
          {allowedTypes.length === 0 ? (
            <p className="text-xs text-zinc-500">Loading allowed actions...</p>
          ) : (
            allowedTypes.map((t) => (
              <label
                key={t}
                className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs hover:bg-zinc-700/50"
              >
                <input
                  type="checkbox"
                  checked={types.includes(t)}
                  onChange={() => toggle(t)}
                  className="rounded border-zinc-600 bg-zinc-800 text-indigo-600 focus:ring-indigo-500"
                />
                <span className="text-zinc-300">{msgTypeLabel(t)}</span>
              </label>
            ))
          )}
        </div>
        <p className="mt-1 text-xs text-zinc-500">
          {typeCount} of up to {maxTypes} selected
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Field id="sk-spend" label={`Fee budget (${DISPLAY})`} help={`Max ${maxSpend} ${DISPLAY}`}>
          <NumberInput
            id="sk-spend"
            min="0"
            max={String(maxSpend)}
            step="any"
            value={spend}
            onChange={(e) => setSpend(e.target.value)}
            className={INPUT_CLASS}
          />
        </Field>
        <Field
          id="sk-days"
          label="Expires in (days)"
          help={
            narrowMaxDays > broadMaxDays
              ? narrow
                ? `Max ${maxDays} days for a service key`
                : `Max ${maxDays} day${maxDays === 1 ? "" : "s"}; ${narrowMaxDays} for a service key (${NARROW_SESSION_MAX_MSG_TYPES} or fewer checkpoint or federation actions, or only the actions of one worker: ${NARROW_SESSION_PROFILES.map((p) => p.label).join(", ")}) with no self-revoke`
              : `Max ${maxDays} day${maxDays === 1 ? "" : "s"}`
          }
        >
          <NumberInput
            id="sk-days"
            min="1"
            max={String(maxDays)}
            value={days}
            onChange={(e) => setDays(e.target.value)}
            className={INPUT_CLASS}
          />
        </Field>
        <Field id="sk-execs" label="Max uses" help={`Max ${maxExec.toLocaleString()}`}>
          <NumberInput
            id="sk-execs"
            min="1"
            max={String(maxExec)}
            value={execs}
            onChange={(e) => setExecs(e.target.value)}
            className={INPUT_CLASS}
          />
        </Field>
      </div>

      {repSelected && (
        <div>
          <span className="text-sm font-medium text-zinc-300">Value limits (optional)</span>
          <p className="mt-0.5 text-xs text-zinc-500">
            Cap the {DISPLAY} this key may reserve for initiatives and the {dream}{" "}
            it may stake or lock for you. Leave empty for no limit beyond the chain&apos;s own.
          </p>
          <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                ["sk-spark-exec", `${DISPLAY} per use`, sparkPerExec, setSparkPerExec],
                ["sk-spark-total", `${DISPLAY} total`, sparkTotal, setSparkTotal],
                ["sk-dream-exec", `${dream} per use`, dreamPerExec, setDreamPerExec],
                ["sk-dream-total", `${dream} total`, dreamTotal, setDreamTotal],
              ] as const
            ).map(([id, label, value, set]) => (
              <Field key={id} id={id} label={label}>
                <input
                  id={id}
                  type="text"
                  inputMode="decimal"
                  value={value}
                  onChange={(e) => set(e.target.value)}
                  placeholder="No limit"
                  className={INPUT_CLASS}
                />
              </Field>
            ))}
          </div>
        </div>
      )}

      <label className="flex items-start gap-2 text-sm text-zinc-300">
        <input type="checkbox" className="mt-1" checked={selfRevoke} onChange={(e) => setSelfRevoke(e.target.checked)} />
        <span>
          Let this key cancel your other permissions
          <span className="block text-xs text-zinc-500">
            Useful for an emergency key. It can only cancel permissions you granted.
          </span>
        </span>
      </label>

      <Field id="sk-note" label="Note (optional)">
        <input
          id="sk-note"
          type="text"
          maxLength={256}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Which device or bot this is"
          className={INPUT_CLASS}
        />
      </Field>

      {resolved.address && resolved.address !== signerAddress && (
        <ConsentNotice granter={signerAddress ?? ""} grantee={resolved.address} kind="session" />
      )}

      <FormActions
        submitting={submitting}
        disabled={!!validate()}
        label="Create session key"
        onCancel={onCancel}
        error={error}
      />
    </FormShell>
  );
}
