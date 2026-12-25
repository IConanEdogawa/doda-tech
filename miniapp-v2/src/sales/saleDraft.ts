import { usd } from "../format";

export const SALE_DRAFT_KEY = "doda-sale-draft-v1";

export type SaleDraftItem = {
  qty: number;
  unitPriceUsd: string;
  weightKg: string;
};

export type SaleDraft = {
  customer: string;
  saleDate: string;
  fxRate: string;
  cargoMode: "kg" | "total";
  cargoValue: string;
  items: Record<string, SaleDraftItem>;
  savedAt: string;
};

export function loadSaleDraft(): SaleDraft | null {
  try {
    const raw = window.localStorage.getItem(SALE_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const rec = parsed as Record<string, unknown>;
    if (!rec.items || typeof rec.items !== "object") return null;
    return {
      customer: typeof rec.customer === "string" ? rec.customer : "",
      saleDate: typeof rec.saleDate === "string" ? rec.saleDate : "",
      fxRate: typeof rec.fxRate === "string" ? rec.fxRate : "",
      cargoMode: rec.cargoMode === "total" ? "total" : "kg",
      cargoValue: typeof rec.cargoValue === "string" ? rec.cargoValue : "10",
      items: rec.items as Record<string, SaleDraftItem>,
      savedAt: typeof rec.savedAt === "string" ? rec.savedAt : "",
    };
  } catch {
    return null;
  }
}

export function saveSaleDraft(draft: SaleDraft): void {
  try {
    window.localStorage.setItem(SALE_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

export function clearSaleDraft(): void {
  try {
    window.localStorage.removeItem(SALE_DRAFT_KEY);
  } catch {
    // Ignore storage errors.
  }
}

/** Format customer balance in cents: negative = Avans, positive = Qarz, zero = $0.00. */
export function balanceText(cents: number): string {
  const n = Math.round(Number(cents) || 0);
  if (n < 0) return "Avans " + usd(-n);
  if (n > 0) return "Qarz " + usd(n);
  return "$0.00";
}

export function balanceTone(cents: number): "green" | "amber" {
  return cents > 0 ? "amber" : "green";
}
