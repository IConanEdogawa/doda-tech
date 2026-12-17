import {
  backButton,
  init,
  initData,
  isTMA,
  mainButton,
  miniApp,
  themeParams,
  viewport,
} from "@tma.js/sdk-react";

/** Mount the Telegram SDK. Returns false when the page is not inside Telegram. */
export function startTelegram(): boolean {
  if (!isTMA()) return false;
  init();
  backButton.mount.ifAvailable();
  mainButton.mount.ifAvailable();
  initData.restore();
  if (miniApp.mount.isAvailable()) {
    themeParams.mount();
    miniApp.mount();
    if (themeParams.bindCssVars.isAvailable() && !themeParams.isCssVarsBound()) {
      themeParams.bindCssVars();
    }
    if (miniApp.bindCssVars.isAvailable() && !miniApp.isCssVarsBound()) {
      miniApp.bindCssVars();
    }
    miniApp.ready.ifAvailable();
  }
  if (viewport.mount.isAvailable()) {
    viewport.mount().then(() => {
      if (viewport.bindCssVars.isAvailable() && !viewport.isCssVarsBound()) {
        viewport.bindCssVars();
      }
      viewport.expand.ifAvailable();
    });
  }
  return true;
}
