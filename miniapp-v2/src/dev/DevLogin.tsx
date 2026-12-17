import { type FormEvent, useState } from "react";

import { Button, Field, Gate } from "../components/ui";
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
    <Gate>
      <form className="stack gate-form" onSubmit={submit}>
        <h1>Mahalliy sinov</h1>
        <p className="muted">Telegram ID bazadan o‘qiladi. Rol shu ID bo‘yicha chiqadi.</p>
        <Field
          label="Telegram ID"
          inputMode="numeric"
          value={id}
          error={error}
          onChange={(event) => {
            setId(event.target.value.trim());
            setError("");
          }}
        />
        <Button stretched size="l" type="submit">
          Kirish
        </Button>
      </form>
    </Gate>
  );
}
