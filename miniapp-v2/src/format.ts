export function won(value: number): string {
  return `₩${Number(value).toLocaleString("en-US")}`;
}

/** Shows the date/time exactly as written (no timezone conversion). Date-only values stay date-only. */
export function formatDate(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "";
  const text = value.trim();
  const match = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(text);
  if (!match) return text.slice(0, 16).replace("T", " ");
  return match[2] ? `${match[1]} ${match[2]}:${match[3]}` : match[1];
}

/** customers[].balance is in USD cents: 192000 -> "$1,920.00" (same as usd() in miniapp/app.js). */
export function usd(cents: unknown): string {
  const value = typeof cents === "number" && Number.isFinite(cents) ? cents : 0;
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value / 100);
}

export function safeWon(value: unknown): string | undefined {
  return typeof value === "number" && Number.isFinite(value) ? won(value) : undefined;
}

export function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Server xatosi";
}
