// DREAM amount helpers shared by the Staking page form and the inline
// StakeOnTarget control. Amounts are micro-DREAM (1 DREAM = 1e6).

const MICRO = BigInt(1000000);

export function formatMicroDream(amount: string): string {
  if (!amount || amount === "0") return "0";
  const n = BigInt(amount);
  const whole = n / MICRO;
  const frac = n % MICRO;
  if (frac === BigInt(0)) return whole.toLocaleString();
  return `${whole.toLocaleString()}.${frac.toString().padStart(6, "0").replace(/0+$/, "")}`;
}

// Decimal DREAM string to micro-DREAM, without the float rounding that
// parseFloat(x) * 1e6 introduces. Digits past the sixth decimal are dropped.
export function toMicro(value: string): bigint | null {
  const m = /^(\d*)(?:\.(\d*))?$/.exec(value.trim());
  if (!m || (!m[1] && !m[2])) return null;
  return BigInt(m[1] || "0") * MICRO + BigInt((m[2] || "").slice(0, 6).padEnd(6, "0"));
}

// Micro-DREAM to a plain decimal string an amount input accepts (no grouping).
export function microToInput(micro: bigint): string {
  const whole = micro / MICRO;
  const frac = (micro % MICRO).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

// How long a wallet prompt may stay open, in blocks, with Max still landing.
const SIGNING_MARGIN_BLOCKS = 100;
const DEC_ONE = BigInt("1000000000000000000");

// An LCD LegacyDec string ("0.002000000000000000") as an 18-decimal integer.
export function decToInt18(value: string): bigint {
  const [whole, frac = ""] = value.split(".");
  return BigInt(whole || "0") * DEC_ONE + BigInt(frac.slice(0, 18).padEnd(18, "0"));
}

// The unlocked amount that is still there when the tx lands. Unstaked DREAM
// decays at each epoch boundary (ApplyPendingDecay in the chain's
// x/rep/keeper/dream.go), so an amount read just before a boundary is more
// than the chain will lock just after it. For every boundary that falls inside
// the signing margin, apply the chain's own step: trunc(unstaked * (1 - rate)).
export function spendableAfterDecay(
  unlocked: bigint,
  height: bigint,
  epochBlocks: bigint,
  decayRate: bigint
): bigint {
  if (epochBlocks <= BigInt(0) || decayRate <= BigInt(0)) return unlocked;
  const crossings =
    (height + BigInt(SIGNING_MARGIN_BLOCKS)) / epochBlocks - height / epochBlocks;
  let amount = unlocked;
  for (let i = BigInt(0); i < crossings && amount > BigInt(0); i++) {
    amount = (amount * (DEC_ONE - decayRate)) / DEC_ONE;
  }
  return amount;
}
