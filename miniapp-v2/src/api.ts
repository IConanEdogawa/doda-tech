import { initData } from "@tma.js/sdk-react";

import { devAuth, readDevUser } from "./env";

const TIMEOUT_MS: Record<string, number> = {
  action: 120_000,
  customer_check_send: 360_000,
};

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/** Same POST contract as miniapp/app.js: JSON body plus Telegram initData. */
export async function api<T>(path: string, body: Record<string, unknown> = {}): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS[path] ?? 45_000);
  try {
    const response = await fetch(`/api/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, ...authFields() }),
      signal: controller.signal,
    });
    let payload: { data?: T; error?: string } = {};
    try {
      payload = (await response.json()) as { data?: T; error?: string };
    } catch {
      throw new ApiError("Server javobi o‘qilmadi. Qayta urinib ko‘ring.", response.status);
    }
    if (!response.ok) throw new ApiError(payload.error || "Server xatosi", response.status);
    return payload.data as T;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiError(
        path === "action"
          ? "Javob kechikdi. Holatni tekshiring; qayta saqlashda shu amal ID ishlatiladi."
          : "Server javobi kechikdi. Yangilab ko‘ring.",
        0,
      );
    }
    throw error;
  } finally {
    window.clearTimeout(timer);
  }
}

function authFields(): Record<string, unknown> {
  if (import.meta.env.VITE_DODA_DEV === "1" && devAuth()) {
    const id = readDevUser();
    if (id == null) throw new ApiError("Dev foydalanuvchi tanlanmagan.", 401);
    return { devUser: id };
  }
  return { initData: initData.raw() ?? "" };
}

/**
 * /api/action accepts args only as strings. Converts every arg with String(v) and sends the given requestId
 * (or a fresh one). Pass the sheet's requestId so a retry of the same payload stays idempotent.
 */
export async function action<T = unknown>(cmd: string, args: readonly unknown[], requestId: string = newRequestId()): Promise<T> {
  return api<T>("action", { cmd, args: args.map((value) => (value == null ? "" : String(value))), requestId });
}

/** Stable id for a later /api/action call. Reuse it when retrying the same payload. */
export function newRequestId(): string {
  return crypto.randomUUID();
}
