export function won(value: number): string {
  return `₩${Number(value).toLocaleString("en-US")}`;
}

export function formatDate(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 16).replace("T", " ");
  const pad = (number: number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function safeWon(value: unknown): string | undefined {
  return typeof value === "number" && Number.isFinite(value) ? won(value) : undefined;
}

export function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Server xatosi";
}
