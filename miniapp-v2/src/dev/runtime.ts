import { emitEvent, mockTelegramEnv } from "@tma.js/sdk-react";

import { enableDevAuth } from "../env";

const light = {
  accent_text_color: "#007aff",
  bg_color: "#ffffff",
  button_color: "#007aff",
  button_text_color: "#ffffff",
  destructive_text_color: "#ff3b30",
  header_bg_color: "#ffffff",
  hint_color: "#8e8e93",
  link_color: "#007aff",
  secondary_bg_color: "#efeff4",
  section_bg_color: "#ffffff",
  section_header_text_color: "#8e8e93",
  subtitle_text_color: "#8e8e93",
  text_color: "#000000",
} as const;

const dark = {
  accent_text_color: "#6ab2f2",
  bg_color: "#17212b",
  button_color: "#5288c1",
  button_text_color: "#ffffff",
  destructive_text_color: "#ec3942",
  header_bg_color: "#17212b",
  hint_color: "#708499",
  link_color: "#6ab3f3",
  secondary_bg_color: "#232e3c",
  section_bg_color: "#17212b",
  section_header_text_color: "#6ab3f3",
  subtitle_text_color: "#708499",
  text_color: "#f5f5f5",
} as const;

type Scheme = "light" | "dark";

function savedScheme(): Scheme {
  try {
    return sessionStorage.getItem("doda-dev-scheme") === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

let scheme: Scheme = savedScheme();
let active = false;
const listeners = new Set<(value: Scheme) => void>();

function palette() {
  return scheme === "dark" ? dark : light;
}

function loopback(): boolean {
  const host = window.location.hostname;
  return host === "localhost" || host === "127.0.0.1";
}

/** A live Telegram client, not launch params left in sessionStorage by an earlier mock. */
function realTelegram(): boolean {
  const href = window.location.href;
  if (href.includes("tgWebAppData=") || href.includes("tgWebAppPlatform=")) return true;
  const proxy = (window as Window & { TelegramWebviewProxy?: { postEvent?: unknown } }).TelegramWebviewProxy;
  return typeof proxy?.postEvent === "function";
}

/** Install the browser mock. No-op inside Telegram or off localhost. */
export function activate(): boolean {
  if (!loopback() || realTelegram()) return false;
  const insets = { left: 0, top: 0, bottom: 0, right: 0 } as const;
  mockTelegramEnv({
    onEvent(event) {
      if (event.name === "web_app_request_theme") {
        return emitEvent("theme_changed", { theme_params: palette() });
      }
      if (event.name === "web_app_request_viewport") {
        return emitEvent("viewport_changed", {
          height: window.innerHeight,
          width: window.innerWidth,
          is_expanded: true,
          is_state_stable: true,
        });
      }
      if (event.name === "web_app_request_safe_area") {
        return emitEvent("safe_area_changed", insets);
      }
      if (event.name === "web_app_request_content_safe_area") {
        return emitEvent("content_safe_area_changed", insets);
      }
    },
    launchParams: new URLSearchParams([
      ["tgWebAppThemeParams", JSON.stringify(palette())],
      [
        "tgWebAppData",
        new URLSearchParams([
          ["auth_date", String(Math.floor(Date.now() / 1000))],
          ["hash", "dev-mock"],
          ["signature", "dev-mock"],
          ["user", JSON.stringify({ id: 1, first_name: "Dev" })],
        ]).toString(),
      ],
      ["tgWebAppVersion", "8.4"],
      ["tgWebAppPlatform", "tdesktop"],
    ]),
  });
  active = true;
  enableDevAuth();
  return true;
}

export function devActive(): boolean {
  return active;
}

export function devScheme(): Scheme {
  return scheme;
}

export function onDevScheme(listener: (value: Scheme) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function toggleDevScheme(): void {
  scheme = scheme === "dark" ? "light" : "dark";
  try {
    sessionStorage.setItem("doda-dev-scheme", scheme);
  } catch {
    // Storage is optional in local dev.
  }
  emitEvent("theme_changed", { theme_params: palette() });
  for (const listener of listeners) listener(scheme);
}
