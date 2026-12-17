import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import { isRole, sessionFromBootstrap, type Session } from "./access";
import { api } from "./api";
import { ErrorState, LoadingState } from "./components/States";
import { messageOf } from "./format";

const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("Sessiya yo‘q.");
  return session;
}

type Load = { kind: "loading" } | { kind: "ready"; session: Session } | { kind: "error"; message: string };

export function SessionProvider({ children }: { children: ReactNode }) {
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoad({ kind: "loading" });
    api<unknown>("bootstrap", {})
      .then((data) => {
        if (cancelled) return;
        if (!isBootstrap(data) || !isRole(data.role) || typeof data.uid !== "number") {
          setLoad({ kind: "error", message: "Javob kutilgan ko‘rinishda emas." });
          return;
        }
        setLoad({
          kind: "ready",
          session: sessionFromBootstrap({
            role: data.role,
            uid: data.uid,
            initial_view: typeof data.initial_view === "string" ? data.initial_view : null,
            initial: data.initial,
          }),
        });
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoad({ kind: "error", message: messageOf(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  if (load.kind === "loading") return <LoadingState />;
  if (load.kind === "error") {
    return <ErrorState message={load.message} onRetry={() => setAttempt((value) => value + 1)} />;
  }
  return <SessionContext.Provider value={load.session}>{children}</SessionContext.Provider>;
}

function isBootstrap(value: unknown): value is { role: unknown; uid: unknown; initial_view: unknown; initial?: unknown } {
  return typeof value === "object" && value !== null && "role" in value && "uid" in value;
}
