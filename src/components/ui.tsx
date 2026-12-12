import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

type Variant = "primary" | "secondary" | "quiet" | "danger";

// Pills, as on the Sprout2STEM site. The lime main button is the page's accent: one per screen where possible.
const buttonBase =
  "inline-flex items-center justify-center gap-2 rounded-full px-5 min-h-11 font-semibold text-[0.95rem] transition-[background-color,border-color,color,box-shadow,filter] duration-200 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap";
const variants: Record<Variant, string> = {
  primary:
    "bg-[linear-gradient(135deg,var(--color-lime),var(--color-sprout))] text-sprout-ink shadow-[0_8px_24px_-8px_rgba(47,216,112,0.55)] hover:brightness-110 hover:shadow-[0_10px_30px_-6px_rgba(200,245,66,0.55)]",
  secondary: "border border-white/15 bg-white/[0.05] text-ink hover:border-white/30 hover:bg-white/10",
  quiet: "text-ink-2 hover:bg-white/[0.07] hover:text-ink",
  danger: "border border-danger/50 bg-transparent text-danger hover:bg-danger-tint",
};

export function buttonClass(variant: Variant = "primary", extra?: string) {
  return cx(buttonBase, variants[variant], extra);
}

export function Button({ variant = "primary", className, ...rest }: ComponentProps<"button"> & { variant?: Variant }) {
  return <button className={buttonClass(variant, className)} {...rest} />;
}

export function LinkButton({ variant = "primary", className, ...rest }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link className={buttonClass(variant, cx("no-underline", className))} {...rest} />;
}

export function Field({
  label, htmlFor, hint, error, children, optional,
}: { label: string; htmlFor: string; hint?: ReactNode; error?: string | null; children: ReactNode; optional?: boolean }) {
  const hintId = hint ? `${htmlFor}-hint` : undefined;
  const errorId = error ? `${htmlFor}-error` : undefined;
  return (
    <div className="space-y-1.5" data-describedby={[hintId, errorId].filter(Boolean).join(" ") || undefined}>
      <label htmlFor={htmlFor} className="block font-semibold text-ink">
        {label}
        {optional && <span className="ml-1.5 font-normal text-ink-3">(optional)</span>}
      </label>
      {hint && <p id={hintId} className="text-sm text-ink-3">{hint}</p>}
      {children}
      {error && (
        <p id={errorId} className="text-sm font-semibold text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function Input(props: ComponentProps<"input">) {
  return <input {...props} className={cx("input-base", props.className)} />;
}

export function Textarea(props: ComponentProps<"textarea">) {
  return <textarea {...props} className={cx("input-base min-h-32 leading-relaxed", props.className)} />;
}

export function Select(props: ComponentProps<"select">) {
  return <select {...props} className={cx("input-base pr-8", props.className)} />;
}

export function Checkbox({ label, hint, ...props }: ComponentProps<"input"> & { label: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" {...props} className="mt-1 size-5 shrink-0 accent-[var(--color-sprout)]" />
      <span>
        <span className="block">{label}</span>
        {hint && <span className="block text-sm text-ink-3">{hint}</span>}
      </span>
    </label>
  );
}

export function Alert({ tone = "info", title, children }: { tone?: "info" | "success" | "warning" | "danger"; title?: string; children?: ReactNode }) {
  const tones = {
    info: "border-sky/30 bg-sky-tint",
    success: "border-leaf/30 bg-leaf-tint",
    warning: "border-pollen bg-pollen-tint",
    danger: "border-danger/30 bg-danger-tint",
  } as const;
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={cx("rounded-[var(--radius-panel)] border px-4 py-3", tones[tone])}>
      {title && <p className="font-semibold">{title}</p>}
      {children && <div className={cx("text-ink-2", title && "mt-0.5")}>{children}</div>}
    </div>
  );
}

const badgeTones = {
  neutral: "bg-sunken text-ink-2",
  leaf: "bg-leaf-tint text-leaf-dark",
  sky: "bg-sky-tint text-sky",
  pollen: "bg-pollen-tint text-warn",
  danger: "bg-danger-tint text-danger",
} as const;

export function Badge({ tone = "neutral", children }: { tone?: keyof typeof badgeTones; children: ReactNode }) {
  return <span className={cx("inline-flex items-center rounded-full px-2.5 py-0.5 text-sm font-semibold", badgeTones[tone])}>{children}</span>;
}

export function PageHeader({ title, description, actions, back, eyebrow }: { title: string; description?: ReactNode; actions?: ReactNode; back?: { href: string; label: string }; eyebrow?: string }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0 max-w-3xl">
        {back && (
          <Link href={back.href} className="mb-3 inline-flex min-h-11 items-center text-sm text-ink-3 no-underline hover:text-ink">
            ‹ {back.label}
          </Link>
        )}
        {eyebrow && !back && <p className="eyebrow mb-4">{eyebrow}</p>}
        <h1 className="display-title text-[2rem] leading-[1.1] sm:text-[2.5rem]">{title}</h1>
        {description && <div className="mt-1.5 text-ink-2">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function Panel({ title, description, actions, children, className }: { title?: string; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("glass spot rise rounded-[var(--radius-panel)]", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
          <div>
            {title && <h2 className="text-[1.2rem]">{title}</h2>}
            {description && <p className="mt-0.5 text-sm text-ink-3">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      <div className="px-5 py-4">{children}</div>
    </section>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rise rounded-[var(--radius-panel)] border border-dashed border-white/15 bg-surface/50 px-6 py-10 text-center">
      <p className="font-semibold">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-md text-ink-3">{children}</div>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function KeyValue({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-[minmax(8rem,auto)_1fr]">
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-3">{k}</dt>
          <dd className="min-w-0 break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * A horizontal bar (0–100%). Drawn with SVG attributes rather than an inline style attribute, so it
 * works under the strict Content Security Policy. Decorative: put the number in text or ARIA nearby.
 */
export function Bar({ percent, tone = "leaf" }: { percent: number; tone?: "leaf" | "pollen" | "danger" }) {
  const width = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const fill = { leaf: "fill-leaf", pollen: "fill-pollen", danger: "fill-danger" }[tone];
  return (
    <svg className="mt-1 block h-2.5 w-full" aria-hidden="true" focusable="false">
      <rect width="100%" height="100%" rx="5" className="fill-sunken" />
      {width > 0 && <rect width={`${width}%`} height="100%" rx="5" className={fill} />}
    </svg>
  );
}

export function Table({ children, caption }: { children: ReactNode; caption?: string }) {
  return (
    // Focusable so keyboard users can scroll a wide table sideways on small screens.
    <div className="glass rise overflow-x-auto rounded-[var(--radius-panel)]" tabIndex={0} role="region" aria-label={caption ?? "Table"}>
      <table className="w-full border-collapse text-left text-[0.95rem]">
        {caption && <caption className="sr-only">{caption}</caption>}
        {children}
      </table>
    </div>
  );
}

export const th = "border-b border-white/[0.08] bg-white/[0.03] px-4 py-3 text-sm font-semibold text-ink-3 whitespace-nowrap";
export const td = "border-b border-white/[0.06] px-4 py-3 align-top";

export function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return <Alert tone="danger">{message}</Alert>;
}
