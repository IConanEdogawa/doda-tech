import { AppRoot, Button, Input, Section } from "@telegram-apps/telegram-ui";
import { type FormEvent, useState } from "react";

import { writeDevUser } from "../env";

export function DevLogin({ onDone }: { onDone: () => void }) {
  const [id, setId] = useState("");
  const [error, setError] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!/^[1-9][0-9]{0,15}$/.test(id)) {
      setError("Telegram ID ni kiriting.");
      return;
    }
    writeDevUser(Number(id));
    onDone();
  }

  return (
    <AppRoot appearance="light" platform="base">
      <main className="gate">
        <form onSubmit={submit}>
          <Section header="Mahalliy sinov" footer="Telegram ID bazadan o‘qiladi. Rol shu ID bo‘yicha chiqadi.">
            <Input
              header="Telegram ID"
              inputMode="numeric"
              value={id}
              status={error ? "error" : "default"}
              onChange={(event) => {
                setId(event.target.value.trim());
                setError("");
              }}
            />
            {error ? <p className="form-error">{error}</p> : null}
            <Button mode="filled" stretched size="l" type="submit">
              Kirish
            </Button>
          </Section>
        </form>
      </main>
    </AppRoot>
  );
}
