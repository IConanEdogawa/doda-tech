import { Outlet } from "react-router-dom";

import { clearDevUser, devAuth } from "../env";
import { TelegramBackButton } from "./BackButton";
import { TabBar } from "./TabBar";
import { Button } from "./ui";

/** Light prototype shell: no global top bar — every page draws its own PageHead/title. */
export function Shell() {
  const dev = import.meta.env.VITE_DODA_DEV === "1" && devAuth();

  return (
    <div className="shell">
      {dev ? (
        <div className="dev-banner">
          <TelegramBackButton />
          <span>Mahalliy sinov. Ishlab chiqarishda o‘chiq.</span>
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
      ) : (
        <TelegramBackButton />
      )}
      <main className="shell-main">
        <Outlet />
      </main>
      <TabBar />
    </div>
  );
}
