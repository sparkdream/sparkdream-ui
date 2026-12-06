"use client";

import { useState } from "react";
import Link from "next/link";
import { SUBJECT_KINDS, buildSubject, subjectHref, subjectLabel } from "@/lib/subjects";
import { MAX_THREAD_SUBJECTS } from "@/types/forum";

/** Chips naming what a thread is about, each linking to the content. */
export function SubjectChips({
  subjects,
  onRemove,
  className = "",
}: {
  subjects: string[];
  onRemove?: (ref: string) => void;
  className?: string;
}) {
  if (subjects.length === 0) return null;
  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {subjects.map((ref) => {
        const href = subjectHref(ref);
        return (
          <span
            key={ref}
            className="inline-flex items-center gap-1 rounded-full border border-indigo-800/50 bg-indigo-950/30 px-2.5 py-0.5 text-xs text-indigo-300"
            title={ref}
          >
            {href ? (
              <Link href={href} className="hover:text-indigo-200">
                {subjectLabel(ref)}
              </Link>
            ) : (
              subjectLabel(ref)
            )}
            {onRemove && (
              <button
                type="button"
                onClick={() => onRemove(ref)}
                aria-label={`Remove ${subjectLabel(ref)}`}
                className="text-indigo-400/70 hover:text-indigo-200"
              >
                ×
              </button>
            )}
          </span>
        );
      })}
    </div>
  );
}

/**
 * Picks the content a thread is about (chain x-forum-spec §19): up to three
 * references such as "rep/initiative/5", built from a kind and its id so the
 * spelling is always the chain's canonical one. The chain checks that each
 * added subject exists and is visible.
 */
export default function SubjectPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: string[];
  onChange: (subjects: string[]) => void;
  disabled?: boolean;
}) {
  const [prefix, setPrefix] = useState(SUBJECT_KINDS[0].prefix);
  const [ids, setIds] = useState<string[]>(["", ""]);
  const kind = SUBJECT_KINDS.find((k) => k.prefix === prefix) ?? SUBJECT_KINDS[0];
  const ref = buildSubject(prefix, ids);
  const full = value.length >= MAX_THREAD_SUBJECTS;
  const duplicate = !!ref && value.includes(ref);

  const add = () => {
    if (!ref || full || duplicate) return;
    onChange([...value, ref]);
    setIds(["", ""]);
  };

  return (
    <div>
      <SubjectChips subjects={value} onRemove={disabled ? undefined : (r) => onChange(value.filter((s) => s !== r))} className="mb-2" />
      {!full && (
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={prefix}
            onChange={(e) => { setPrefix(e.target.value); setIds(["", ""]); }}
            disabled={disabled}
            aria-label="Kind of content"
            className="sd-select"
          >
            {SUBJECT_KINDS.map((k) => (
              <option key={k.prefix} value={k.prefix}>{k.label}</option>
            ))}
          </select>
          {kind.idLabels.map((label, i) => (
            <input
              key={`${prefix}-${i}`}
              type="text"
              inputMode="numeric"
              value={ids[i]}
              onChange={(e) => setIds(ids.map((v, j) => (j === i ? e.target.value.replace(/\D/g, "") : v)))}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
              placeholder={label}
              aria-label={label}
              disabled={disabled}
              className="w-28 rounded-lg border border-zinc-700 bg-zinc-800/50 px-2.5 py-1.5 text-sm text-zinc-200 placeholder-zinc-500 focus:border-zinc-600 focus:outline-none"
            />
          ))}
          <button
            type="button"
            onClick={add}
            disabled={disabled || !ref || duplicate}
            className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:border-zinc-500 disabled:opacity-50"
          >
            Add
          </button>
        </div>
      )}
      <p className="mt-1 text-xs text-zinc-600">
        Optional. Up to {MAX_THREAD_SUBJECTS}. The spark is listed under each one&apos;s discussions. It carries no weight in any vote or reward.
      </p>
    </div>
  );
}
