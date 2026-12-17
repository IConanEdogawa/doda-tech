import { Button, Placeholder } from "@telegram-apps/telegram-ui";
import { useState } from "react";

import { useSession } from "../session";

export function DeniedPage() {
  const session = useSession();
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(String(session.uid));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Placeholder
      header="Ruxsat yo‘q"
      description={`Telegram ID: ${session.uid}. Administratorga yuboring.`}
      action={
        <Button mode="filled" size="m" type="button" onClick={() => void copy()}>
          {copied ? "Nusxalandi" : "ID ni nusxalash"}
        </Button>
      }
    />
  );
}
