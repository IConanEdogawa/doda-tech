import { mainButton } from "@tma.js/sdk-react";
import { useEffect } from "react";

type MainButtonOptions = {
  text: string;
  visible: boolean;
  enabled: boolean;
  loading: boolean;
  onClick: () => void;
};

/** Telegram MainButton. Later forms use it as the Saqlash action. */
export function useMainButton({ text, visible, enabled, loading, onClick }: MainButtonOptions) {
  useEffect(() => {
    if (!mainButton.setParams.isAvailable()) return;
    if (!visible) {
      mainButton.hide.ifAvailable();
      return;
    }
    mainButton.setParams({
      text,
      isVisible: true,
      isEnabled: enabled,
      isLoaderVisible: loading,
    });
    if (!mainButton.onClick.isAvailable()) return;
    return mainButton.onClick(onClick);
  }, [text, visible, enabled, loading, onClick]);

  useEffect(() => {
    return () => {
      mainButton.hide.ifAvailable();
    };
  }, []);
}
