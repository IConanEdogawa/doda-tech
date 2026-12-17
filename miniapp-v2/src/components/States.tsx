import { Button, Placeholder, Spinner } from "@telegram-apps/telegram-ui";
import type { ReactNode } from "react";

export function LoadingState({ label = "Yuklanmoqda…" }: { label?: string }) {
  return (
    <div className="state" role="status">
      <Spinner size="m" />
      <p>{label}</p>
    </div>
  );
}

export function EmptyState({ title = "Hozircha ma’lumot yo‘q.", description }: { title?: string; description?: string }) {
  return <Placeholder header={title} description={description} />;
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Placeholder
      header="Xatolik"
      description={message}
      action={
        onRetry ? (
          <Button mode="filled" size="m" type="button" onClick={onRetry}>
            Qayta urinish
          </Button>
        ) : undefined
      }
    />
  );
}

export function StateFrame({ children }: { children: ReactNode }) {
  return <div className="state-frame">{children}</div>;
}
