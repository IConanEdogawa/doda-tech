import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "filled" | "tinted" | "plain";
  size?: "s" | "m" | "l";
  stretched?: boolean;
  loading?: boolean;
};

export function Button({
  variant = "filled",
  size = "m",
  stretched = false,
  loading = false,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}: ButtonProps) {
  const classes = ["btn", `btn-${variant}`, `btn-${size}`, stretched ? "btn-block" : "", className ?? ""]
    .filter(Boolean)
    .join(" ");
  return (
    <button {...rest} type={type} className={classes} disabled={disabled || loading} aria-busy={loading || undefined}>
      {loading ? <Spinner /> : null}
      {children}
    </button>
  );
}

export function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string };

export function Field({ label, error, className, ...rest }: FieldProps) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <input
        {...rest}
        className={["input", error ? "input-error" : "", className ?? ""].filter(Boolean).join(" ")}
        aria-invalid={error ? true : undefined}
      />
      {error ? (
        <span className="field-error" role="alert">
          {error}
        </span>
      ) : null}
    </label>
  );
}

type Tone = "neutral" | "danger" | "lock";

const GLYPH: Record<Tone, string> = {
  neutral: "M4 13l2-7h12l2 7v5H4zM4 13h5l1 2h4l1-2h5",
  danger: "M12 8v5M12 17h.01M10.3 4.5 3.2 17a2 2 0 0 0 1.7 3h14.2a2 2 0 0 0 1.7-3L13.7 4.5a2 2 0 0 0-3.4 0z",
  lock: "M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z",
};

export function Placeholder({
  tone = "neutral",
  title,
  description,
  action,
}: {
  tone?: Tone;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className={`placeholder placeholder-${tone}`}>
      <span className="placeholder-ico">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d={GLYPH[tone]} />
        </svg>
      </span>
      <h2>{title}</h2>
      {description ? <p>{description}</p> : null}
      {action}
    </div>
  );
}

/** Centered full-screen card for screens that render outside the app shell. */
export function Gate({ children }: { children: ReactNode }) {
  return (
    <main className="gate">
      <div className="gate-card">
        <div className="brand-mark brand-mark-lg" aria-hidden="true">
          D
        </div>
        {children}
      </div>
    </main>
  );
}
