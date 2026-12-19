import { Component, StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";

import { App, OutsideTelegram } from "./App";
import { Gate } from "./components/ui";
import { readDevUser } from "./env";
import { startTelegram } from "./telegram";

import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("root");
const appRoot = createRoot(root);

async function boot() {
  try {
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
            <ErrorBoundary>
              <DevLogin onDone={() => window.location.reload()} />
            </ErrorBoundary>
          </StrictMode>,
        );
        return;
      }
    }
    appRoot.render(
      <StrictMode>
        <ErrorBoundary>
          <App />
        </ErrorBoundary>
      </StrictMode>,
    );
  } catch (error) {
    appRoot.render(<Failure error={error} />);
  }
}

function Failure({ error }: { error: unknown }) {
  const text = error instanceof Error ? error.message || error.name : "Noma’lum xato";
  return (
    <Gate>
      <h1>DODA TECH</h1>
      <p>Ilova ochilmadi.</p>
      <p className="muted">{text}</p>
    </Gate>
  );
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  render() {
    if (this.state.error) return <Failure error={this.state.error} />;
    return this.props.children;
  }
}

// Start only after ErrorBoundary (a class, in the TDZ until declared) is initialized.
void boot();
