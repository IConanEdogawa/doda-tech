import { miniApp } from "@tma.js/sdk-react";
import { useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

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
import { MenuHome } from "./pages/MenuHome";
import { PlusPage } from "./pages/PlusPage";
import { AddressesPage } from "./pages/AddressesPage";
import { ReceiptPage } from "./pages/ReceiptPage";
import { SessionProvider, useSession } from "./session";

export function App() {
  // The prototype design is light only: ignore Telegram's dark color scheme.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = "light";
    root.style.colorScheme = "light";
    // Paint Telegram's native header and bottom bar in the app's own palette.
    miniApp.setHeaderColor.ifAvailable("#F3F6F9");
    miniApp.setBgColor.ifAvailable("#F3F6F9");
    miniApp.setBottomBarColor.ifAvailable("#FFFFFF");
  }, []);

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
        <Route path="yangi" element={<PlusPage />} />
        <Route path="chek" element={<ReceiptPage />} />
        <Route path="bosh/:featureId" element={<FeaturePage tab="home" />} />
        <Route path="tovarlar" element={<GoodsPage />} />
        <Route path="tovarlar/lot/:lotId" element={<OrderPage />} />
        <Route path="tovarlar/:featureId" element={<GoodsPage />} />
        <Route path="savdo" element={<SalesPage />} />
        <Route path="savdo/:featureId" element={<SalesPage />} />
        <Route path="savdo/mijoz/:name" element={<CustomerPage />} />
        <Route path="moliya" element={<FinancePage />} />
        <Route path="moliya/:featureId" element={<FinancePage />} />
        <Route path="koproq" element={<MenuHome />} />
        <Route path="koproq/:featureId" element={<MorePage />} />
        <Route path="koproq/hisobot" element={<ReportPage />} />
        <Route path="koproq/manzillar" element={<AddressesPage />} />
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
