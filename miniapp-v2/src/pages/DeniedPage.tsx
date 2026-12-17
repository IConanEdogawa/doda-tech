import { useState } from "react";

import { Button, Placeholder } from "../components/ui";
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
    <div className="denied">
      <Placeholder
        tone="lock"
        title="Ruxsat yo‘q"
        description={`Telegram ID: ${session.uid}. Administratorga yuboring.`}
        action={
          <Button variant="filled" size="m" onClick={() => void copy()}>
            {copied ? "Nusxalandi" : "ID ni nusxalash"}
          </Button>
        }
      />
    </div>
  );
}
