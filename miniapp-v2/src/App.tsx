import { miniApp, useLaunchParams, useSignal } from "@tma.js/sdk-react";
import { AppRoot } from "@telegram-apps/telegram-ui";
import { useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

import { devAuth } from "./env";
import { Shell } from "./components/Shell";
import { DeniedPage } from "./pages/DeniedPage";
import { FeaturePage } from "./pages/FeaturePage";
import { SectionPage } from "./pages/SectionPage";
import { SessionProvider, useSession } from "./session";

export function App() {
  const telegramDark = useSignal(miniApp.isDark);
  const [devDark, setDevDark] = useState<boolean | null>(null);
  const launch = useLaunchParams();
  const dev = import.meta.env.VITE_DODA_DEV === "1" && devAuth();

  useEffect(() => {
    if (!dev) return;
    let stop = () => {};
    void import("./dev/runtime").then((mod) => {
      if (!mod.devActive()) return;
      setDevDark(mod.devScheme() === "dark");
      stop = mod.onDevScheme((scheme) => setDevDark(scheme === "dark"));
    });
    return () => stop();
  }, [dev]);

  const dark = devDark ?? telegramDark;
  useEffect(() => {
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
  }, [dark]);

  const platform = launch.tgWebAppPlatform === "ios" || launch.tgWebAppPlatform === "macos" ? "ios" : "base";

  return (
    <AppRoot appearance={dark ? "dark" : "light"} platform={platform}>
      <BrowserRouter basename="/v2">
        <SessionProvider>
          <Access />
        </SessionProvider>
      </BrowserRouter>
    </AppRoot>
  );
}

function Access() {
  const session = useSession();
  if (session.role === "denied") return <DeniedPage />;
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<SectionPage tab="home" />} />
        <Route path="bosh/:featureId" element={<FeaturePage tab="home" />} />
        <Route path="tovarlar" element={<SectionPage tab="goods" />} />
        <Route path="tovarlar/:featureId" element={<FeaturePage tab="goods" />} />
        <Route path="savdo" element={<SectionPage tab="sales" />} />
        <Route path="savdo/:featureId" element={<FeaturePage tab="sales" />} />
        <Route path="moliya" element={<SectionPage tab="finance" />} />
        <Route path="moliya/:featureId" element={<FeaturePage tab="finance" />} />
        <Route path="koproq" element={<SectionPage tab="more" />} />
        <Route path="koproq/:featureId" element={<FeaturePage tab="more" />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export function OutsideTelegram() {
  return (
    <AppRoot appearance="light" platform="base">
      <main className="gate">
        <h1>DODA TECH</h1>
        <p>DODA TECH ilovasini Telegram bot ichidan oching.</p>
      </main>
    </AppRoot>
  );
}
