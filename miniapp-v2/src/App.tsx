import { miniApp, useSignal } from "@tma.js/sdk-react";
import { useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

import { devAuth } from "./env";
import { Shell } from "./components/Shell";
import { Gate } from "./components/ui";
import { DeniedPage } from "./pages/DeniedPage";
import { FeaturePage } from "./pages/FeaturePage";
import { GoodsPage } from "./pages/GoodsPage";
import { HomePage } from "./pages/HomePage";
import { OrderPage } from "./pages/OrderPage";
import { SearchPage } from "./pages/SearchPage";
import { FinancePage } from "./pages/FinancePage";
import { SalesPage } from "./pages/SalesPage";
import { CustomerPage } from "./pages/CustomerPage";
import { MorePage } from "./pages/MorePage";
import { ReportPage } from "./pages/ReportPage";
import { SessionProvider, useSession } from "./session";

export function App() {
  const telegramDark = useSignal(miniApp.isDark);
  const [devDark, setDevDark] = useState<boolean | null>(null);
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
    const root = document.documentElement;
    root.dataset.theme = dark ? "dark" : "light";
    root.style.colorScheme = dark ? "dark" : "light";
    // Paint Telegram's native header and bottom bar in the app's own palette.
    miniApp.setHeaderColor.ifAvailable(dark ? "#0c1211" : "#f2f5f4");
    miniApp.setBgColor.ifAvailable(dark ? "#0c1211" : "#f2f5f4");
    miniApp.setBottomBarColor.ifAvailable(dark ? "#151d1b" : "#ffffff");
  }, [dark]);

  return (
    <BrowserRouter basename="/v2">
      <SessionProvider>
        <Access />
      </SessionProvider>
    </BrowserRouter>
  );
}

function Access() {
  const session = useSession();
  if (session.role === "denied") return <DeniedPage />;
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<HomePage />} />
        <Route path="qidiruv" element={<SearchPage />} />
        <Route path="bosh/:featureId" element={<FeaturePage tab="home" />} />
        <Route path="tovarlar" element={<GoodsPage />} />
        <Route path="tovarlar/lot/:lotId" element={<OrderPage />} />
        <Route path="tovarlar/:featureId" element={<GoodsPage />} />
        <Route path="savdo" element={<SalesPage />} />
        <Route path="savdo/:featureId" element={<SalesPage />} />
        <Route path="savdo/mijoz/:name" element={<CustomerPage />} />
        <Route path="moliya" element={<FinancePage />} />
        <Route path="moliya/:featureId" element={<FinancePage />} />
        <Route path="koproq" element={<MorePage />} />
        <Route path="koproq/:featureId" element={<MorePage />} />
        <Route path="koproq/hisobot" element={<ReportPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export function OutsideTelegram() {
  return (
    <Gate>
      <h1>DODA TECH</h1>
      <p className="muted">DODA TECH ilovasini Telegram bot ichidan oching.</p>
    </Gate>
  );
}
