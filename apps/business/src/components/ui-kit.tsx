import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/**
 * Small building blocks shared by the brand pages. Presentational only: no
 * data is read here, and nothing here decides who may see what.
 */

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0 space-y-1">
        <h1 className="break-words text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        {description ? (
          <p className="max-w-2xl text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

export function Panel({
  title,
  description,
  action,
  children,
  className = "",
}: {
  title?: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-2xl border bg-card p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] ${className}`}
    >
      {title ? (
        <div className="mb-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">{title}</h2>
            {description ? (
              <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
            ) : null}
          </div>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
}: {
  label: string;
  value: string;
  hint: string;
  icon: LucideIcon;
}) {
  return (
    <div className="rounded-2xl border bg-card p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
      <div className="flex items-center justify-between gap-3">
        <dt className="text-sm text-muted-foreground">{label}</dt>
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-soft text-brand">
          <Icon aria-hidden className="h-4 w-4" />
        </span>
      </div>
      <dd className="mt-3 text-3xl font-semibold tabular-nums tracking-tight">{value}</dd>
      <dd className="mt-1 text-xs text-muted-foreground">{hint}</dd>
    </div>
  );
}

/** A vertical bar chart drawn with plain boxes: one bar per label. */
export function ColumnChart({
  data,
  label,
  height = 140,
  highlightLast = false,
}: {
  data: Array<{ label: string; value: number }>;
  /** Spoken description for screen readers. */
  label: string;
  height?: number;
  highlightLast?: boolean;
}) {
  const most = Math.max(0, ...data.map((d) => d.value));
  return (
    <figure aria-label={label}>
      <div className="flex items-end gap-1.5" style={{ height }}>
        {data.map((d, i) => {
          const share = most > 0 ? d.value / most : 0;
          const bar = d.value > 0 ? Math.max(4, Math.round(share * (height - 18))) : 2;
          const strong = highlightLast ? i === data.length - 1 : d.value === most && most > 0;
          return (
            <div
              key={`${d.label}-${i}`}
              className="flex flex-1 flex-col items-center justify-end gap-1"
            >
              <span className="text-[10px] tabular-nums text-muted-foreground">
                {d.value > 0 ? d.value : ""}
              </span>
              <span
                title={`${d.label}: ${d.value}`}
                className={`w-full max-w-10 rounded-md ${strong ? "bg-brand" : "bg-brand/25"}`}
                style={{ height: bar }}
              />
            </div>
          );
        })}
      </div>
      <figcaption className="mt-2 flex gap-1.5">
        {data.map((d, i) => (
          <span
            key={`${d.label}-${i}`}
            className="flex-1 truncate text-center text-[10px] text-muted-foreground"
          >
            {d.label}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

const PILL_TONES = {
  green: "bg-success/10 text-success ring-success/30",
  blue: "bg-brand-soft text-brand ring-brand/20",
  amber: "bg-warning/10 text-warning ring-warning/30",
  gray: "bg-muted text-muted-foreground ring-border",
  red: "bg-destructive/10 text-destructive ring-destructive/30",
} as const;

export function Pill({ tone, children }: { tone: keyof typeof PILL_TONES; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${PILL_TONES[tone]}`}
    >
      {children}
    </span>
  );
}

/** The line every preview section carries: what it is, and that it is not active yet. */
export function PreviewNote({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-brand/20 bg-brand-soft p-4 text-sm">
      <span className="mt-0.5 rounded-full bg-brand px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand-foreground">
        Preview
      </span>
      <p className="text-foreground/80">{children}</p>
    </div>
  );
}

/**
 * A product photo, or a quiet placeholder when there is none.
 *
 * The whole product always shows: the photo is fitted inside the box with
 * some room around it, never cut. It sits on a soft light background; a
 * cut-out photo floats on it, and a photo shot on white blends into it.
 */
export function ProductPhoto({
  src,
  alt,
  className = "",
}: {
  src: string | null;
  alt: string;
  className?: string;
}) {
  return src ? (
    <span
      className={`block overflow-hidden bg-gradient-to-b from-plate to-plate-shade ${className}`}
    >
      {/* Our own media host only: lib/brand-product-form.ts accepts no other address. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        loading="lazy"
        className="h-full w-full object-contain p-[8%] mix-blend-multiply"
      />
    </span>
  ) : (
    <div
      className={`flex items-center justify-center bg-muted text-xs text-muted-foreground ${className}`}
    >
      No photo yet
    </div>
  );
}
