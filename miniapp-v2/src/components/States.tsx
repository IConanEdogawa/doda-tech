import type { ReactNode } from "react";

import { Button, Placeholder } from "./ui";

export function LoadingState({ label = "Yuklanmoqda…" }: { label?: string }) {
  return (
    <div className="skeleton" role="status" aria-label={label}>
      <div className="skel skel-hero" />
      <div className="skel-grid">
        <div className="skel skel-tile" />
        <div className="skel skel-tile" />
        <div className="skel skel-tile" />
        <div className="skel skel-tile" />
      </div>
      <div className="skel skel-row" />
      <div className="skel skel-row" />
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function EmptyState({ title = "Hozircha ma’lumot yo‘q.", description }: { title?: string; description?: string }) {
  return <Placeholder title={title} description={description} />;
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Placeholder
      tone="danger"
      title="Xatolik"
      description={message}
      action={
        onRetry ? (
          <Button variant="filled" size="m" onClick={onRetry}>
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
