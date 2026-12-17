import { backButton } from "@tma.js/sdk-react";
import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { isTabRoot } from "../catalog";
import { devAuth } from "../env";

/** Native Telegram BackButton follows the router stack. Tab roots hide it. */
export function TelegramBackButton() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const canGoBack = !isTabRoot(pathname);

  useEffect(() => {
    if (!backButton.show.isAvailable()) return;
    if (canGoBack) backButton.show();
    else backButton.hide();
  }, [canGoBack]);

  useEffect(() => {
    if (!backButton.onClick.isAvailable()) return;
    return backButton.onClick(() => navigate(-1));
  }, [navigate]);

  if (!canGoBack || !(import.meta.env.VITE_DODA_DEV === "1" && devAuth())) return null;
  return (
    <button type="button" className="back-fallback" onClick={() => navigate(-1)}>
      ‹ Orqaga
    </button>
  );
}
