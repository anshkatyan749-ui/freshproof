export interface Tier {
  name: string;
  discountBps: number;
}

export const TIERS: Record<string, Tier> = {
  free: { name: "free", discountBps: 0 },
  pro: { name: "pro", discountBps: 1000 },
  enterprise: { name: "enterprise", discountBps: 2500 },
};

export function quotePrice(cents: number, tier: string): number {
  if (!Number.isInteger(cents) || cents < 0) {
    throw new Error("cents must be a non-negative integer");
  }
  const found = TIERS[tier];
  if (!found) {
    throw new Error(`Unknown tier: ${tier}`);
  }
  return Math.round(cents * (1 - found.discountBps / 10000));
}
