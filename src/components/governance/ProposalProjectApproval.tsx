"use client";

import { useEffect, useState } from "react";
import { getRepProject } from "@/lib/api";
import { RepMsgTypeUrls } from "@/lib/tx";
import { formatSpark } from "@/lib/utils";
import { useChainConfig } from "@/contexts/ChainConfigContext";
import { useDreamDenom } from "@/hooks/useDreamDenom";
import { useMyAliases } from "@/hooks/useMyAliases";
import NameOrAddress from "@/components/NameOrAddress";

// The LCD renders an inner message as JSON ("@type" plus its fields); a
// proposal read from elsewhere may carry the packed form (type_url + base64).
type InnerMessage = Record<string, unknown>;

const typeOf = (m: InnerMessage) => String(m["@type"] ?? m.type_url ?? "");

interface Approval {
  projectId: string;
  budget: string;
  spark: string;
  name: string;
  creator: string;
}

async function readApproval(messages: InnerMessage[]): Promise<Approval | null> {
  const m = messages.find((x) => typeOf(x) === RepMsgTypeUrls.ApproveProjectBudget);
  if (!m) return null;
  let projectId = "";
  let budget = "";
  let spark = "";
  if (typeof m.value === "string" && !m["@type"]) {
    const { MsgApproveProjectBudget } = await import("@sparkdreamnft/sparkdreamjs/sparkdream/rep/v1/tx");
    const msg = MsgApproveProjectBudget.decode(Uint8Array.from(atob(m.value), (c) => c.charCodeAt(0)));
    projectId = msg.projectId.toString();
    budget = msg.approvedBudget;
    spark = msg.approvedSpark;
  } else {
    projectId = String(m.project_id ?? "");
    budget = String(m.approved_budget ?? "");
    spark = String(m.approved_spark ?? "");
  }
  if (!projectId) return null;
  const res = await getRepProject(projectId).catch(() => null);
  return {
    projectId,
    budget,
    spark,
    name: res?.project?.name ?? "",
    creator: res?.project?.creator ?? "",
  };
}

/**
 * A project budget approval, read from the proposal's message (chain v1.1.2).
 * The approval must be the proposal's only message, and the project's creator
 * is recused: their vote is left out of the count and of the threshold. Said
 * here so a creator sitting on the body is not surprised that their vote did
 * nothing, and so the others see what the treasury will escrow.
 */
export default function ProposalProjectApproval({ messages }: { messages: InnerMessage[] }) {
  const dream = useDreamDenom();
  const spark = useChainConfig().config.displayDenom;
  const { isMine } = useMyAliases();
  const [approval, setApproval] = useState<Approval | null>(null);

  useEffect(() => {
    let live = true;
    readApproval(messages ?? [])
      .then((a) => live && setApproval(a))
      .catch(() => live && setApproval(null));
    return () => {
      live = false;
    };
  }, [messages]);

  if (!approval) return null;
  const hasSpark = /^\d+$/.test(approval.spark) && approval.spark !== "0";
  const mine = approval.creator && isMine(approval.creator);

  return (
    <div className="mb-2 rounded-lg border border-zinc-800 bg-zinc-950/40 p-3 text-xs">
      <p className="text-zinc-300">
        Approves project #{approval.projectId}
        {approval.name ? ` "${approval.name}"` : ""}: {formatSpark(approval.budget || "0")} {dream}
        {hasSpark && (
          <>
            {" "}and {formatSpark(approval.spark)} {spark}, escrowed from this body&apos;s treasury when
            the proposal executes
          </>
        )}
        .
      </p>
      {approval.creator && (
        <p className="mt-1 text-zinc-500">
          {mine ? (
            <span className="text-amber-400">
              You created this project, so your vote is not counted.
            </span>
          ) : (
            <>
              Its creator, <NameOrAddress address={approval.creator} />, is recused: their vote is not
              counted.
            </>
          )}
        </p>
      )}
    </div>
  );
}
