import { AppRoot, Button, Input, List, Section } from "@telegram-apps/telegram-ui";
import { useState } from "react";

import { writeDevUser } from "../env";

const PRESETS = [
  { id: 100, label: "Administrator" },
  { id: 203, label: "Biznes" },
  { id: 201, label: "Operatsiya" },
  { id: 202, label: "Ishchi" },
  { id: 204, label: "Do‘kon menejeri" },
  { id: 205, label: "Analitika" },
] as const;

export function DevLogin({ onDone }: { onDone: () => void }) {
  const [custom, setCustom] = useState("");
  const [error, setError] = useState("");

  function choose(id: number) {
    writeDevUser(id);
    onDone();
  }

  function submitCustom() {
    if (!/^[1-9][0-9]{0,15}$/.test(custom)) {
      setError("Telegram ID ni kiriting.");
      return;
    }
    choose(Number(custom));
  }

  return (
    <AppRoot appearance="light" platform="base">
      <main className="gate">
        <Section header="Mahalliy sinov" footer="Namuna raqamlari pytest bazasi uchun. O‘z bazangizda Telegram ID ni kiriting. Rol bazadan olinadi.">
          <List>
            {PRESETS.map((preset) => (
              <Button key={preset.id} mode="bezeled" stretched size="m" type="button" onClick={() => choose(preset.id)}>
                {preset.label} · {preset.id}
              </Button>
            ))}
          </List>
          <Input
            header="Telegram ID"
            inputMode="numeric"
            value={custom}
            status={error ? "error" : "default"}
            onChange={(event) => {
              setCustom(event.target.value.trim());
              setError("");
            }}
          />
          {error ? <p className="form-error">{error}</p> : null}
          <Button mode="filled" stretched size="l" type="button" onClick={submitCustom}>
            Kirish
          </Button>
        </Section>
      </main>
    </AppRoot>
  );
}
