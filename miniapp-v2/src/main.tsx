import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App, OutsideTelegram } from "./App";
import { readDevUser } from "./env";
import { startTelegram } from "./telegram";

import "@telegram-apps/telegram-ui/dist/styles.css";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("root");
const appRoot = createRoot(root);

void boot();

async function boot() {
  if (import.meta.env.VITE_DODA_DEV === "1") {
    const dev = await import("./dev/runtime");
    dev.activate();
  }
  if (!startTelegram()) {
    appRoot.render(
      <StrictMode>
        <OutsideTelegram />
      </StrictMode>,
    );
    return;
  }
  if (import.meta.env.VITE_DODA_DEV === "1") {
    const { devActive } = await import("./dev/runtime");
    if (devActive() && readDevUser() == null) {
      const { DevLogin } = await import("./dev/DevLogin");
      appRoot.render(
        <StrictMode>
          <DevLogin onDone={() => window.location.reload()} />
        </StrictMode>,
      );
      return;
    }
  }
  appRoot.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
