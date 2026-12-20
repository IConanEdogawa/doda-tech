import type { Session } from "../access";

/** Read-only payloads of the existing /api/view and /api/order_finance endpoints (step 2a). */

export type GoodsSection = "pending" | "stock" | "orders" | "history";

export const GOODS_VIEWS: Record<GoodsSection, string> = {
  pending: "pickup",
  stock: "stock",
  orders: "orders",
  history: "pickup_history",
};

export type PickupItem = {
  id: number;
  model: string;
  remaining: number;
  company_name?: string;
  company?: string;
  store: string;
  number: string;
  recipient: string;
  address: string;
  phone: string;
  postcode: string;
  can_pick?: boolean;
  map_query?: string;
  map_naver?: string;
  map_kakao?: string;
  matched_address?: string;
  matched_label?: string;
};

export type StockItem = {
  id: number;
  model: string;
  cpu: string;
  gpu: string;
  ram: string;
  ssd: string;
  display: string;
  os: string;
  color: string;
  qty?: number;
  available: number;
  cost?: number;
  unit_cost?: number;
  device_type?: string;
  company_name?: string;
  company?: string;
  number: string;
  pickups: unknown[];
};

export type OrderItem = {
  id: number;
  order_id?: number;
  model: string;
  cpu: string;
  gpu: string;
  ram: string;
  ssd: string;
  display: string;
  os: string;
  color: string;
  qty: number;
  cost?: number;
  canceled: number;
  device_type?: string;
  dt: string;
  number: string;
  store: string;
  company_name?: string;
  company?: string;
  /** Hash string from the server (product version). */
  version: string;
};

export type HistoryItem = {
  id: number;
  lot: number;
  model: string;
  qty: number;
  worker: string;
  dt: string;
  number: string;
  company_name?: string;
  company?: string;
  reversed: boolean;
  can_undo: boolean;
};

export type OrderFinance = {
  id: number;
  /** Hash string from the server; differs from OrderItem.version. */
  version: string;
  charge: number;
  refunded: number;
  remaining_refund: number;
  can_edit: boolean;
  can_cancel: boolean;
  can_refund: boolean;
};

/** Prices and order finance are visible to admin/business and rights holders only. */
export function canSeePrices(session: Session): boolean {
  return (
    session.role === "admin" ||
    session.role === "business" ||
    session.rights.includes("prices") ||
    session.rights.includes("order_finance")
  );
}

export function companyName(item: Record<string, unknown>): string {
  if (typeof item.company_name === "string" && item.company_name.trim()) return item.company_name;
  return typeof item.company === "string" ? item.company : "";
}

const PARAM_FIELDS = ["cpu", "gpu", "ram", "ssd", "display", "os", "color"] as const;

/** Non-empty "cpu · gpu · ram · …" description; empty fields are skipped. */
export function paramsOf(item: Record<string, unknown>): string {
  return PARAM_FIELDS.map((field) => item[field])
    .filter((value): value is string => typeof value === "string" && value.trim() !== "")
    .join(" · ");
}

/** Case-insensitive NFKC match: every word of the query must occur somewhere; '#' is ignored. */
export function matchesQuery(haystack: string, query: string): boolean {
  const words = normalize(query).split(" ").filter(Boolean);
  if (words.length === 0) return true;
  const text = normalize(haystack);
  return words.every((word) => text.includes(word));
}

function normalize(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/#/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Fields the in-section search looks at, per section. */
export function searchHaystack(section: GoodsSection, item: unknown): string {
  const record = (item ?? {}) as Record<string, unknown>;
  const value = (field: string): string => {
    const raw = record[field];
    return typeof raw === "string" ? raw : typeof raw === "number" ? String(raw) : "";
  };
  const fields: Record<GoodsSection, string[]> = {
    pending: ["model", "number", "company_name", "company", "store", "recipient", "address", "matched_address"],
    stock: ["model", "number", "company_name", "company", "cpu", "gpu", "ram", "ssd", "display", "os", "color"],
    orders: ["model", "number", "company_name", "company", "store", "cpu", "gpu", "ram", "ssd", "display", "os", "color"],
    history: ["model", "number", "company_name", "company", "worker"],
  };
  return fields[section].map(value).join(" ");
}
