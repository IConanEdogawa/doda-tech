import { useEffect, useState } from "react";
import { Outlet } from "react-router-dom";

import { ROLE_LABEL } from "../access";
import { clearDevUser, devAuth } from "../env";
import { useSession } from "../session";
import { TelegramBackButton } from "./BackButton";
import { TabBar } from "./TabBar";
import { Button } from "./ui";

export function Shell() {
  const session = useSession();
  const dev = import.meta.env.VITE_DODA_DEV === "1" && devAuth();
  const [dark, setDark] = useState(false);

  useEffect(() => {
    if (!dev) return;
    let stop = () => {};
    void import("../dev/runtime").then((mod) => {
      if (!mod.devActive()) return;
      setDark(mod.devScheme() === "dark");
      stop = mod.onDevScheme((scheme) => setDark(scheme === "dark"));
    });
    return () => stop();
  }, [dev]);

  return (
    <div className="shell">
      <header className="topbar">
        <TelegramBackButton />
        <div className="brand-mark" aria-hidden="true">
          D
        </div>
        <div className="topbar-title">
          <h1>DODA TECH</h1>
          <p>
            {ROLE_LABEL[session.role]}
            {session.name ? ` · ${session.name}` : ""} · ID {session.uid}
          </p>
        </div>
        {dev ? (
          <div className="topbar-actions">
            <Button
              variant="plain"
              size="s"
              onClick={() => void import("../dev/runtime").then((mod) => mod.toggleDevScheme())}
            >
              {dark ? "Kunduzgi" : "Tungi"}
            </Button>
            <Button
              variant="plain"
              size="s"
              onClick={() => {
                clearDevUser();
                window.location.reload();
              }}
            >
              Almashtirish
            </Button>
          </div>
        ) : null}
      </header>
      {dev ? <p className="dev-banner">Mahalliy sinov. Ishlab chiqarishda o‘chiq.</p> : null}
      <main className="shell-main">
        <Outlet />
      </main>
      <TabBar />
    </div>
  );
}
