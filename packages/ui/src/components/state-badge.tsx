import { Badge } from "./badge";
import { cn } from "../lib/utils";
import { lifecycleTone, tone } from "../lib/tone";

const stateConfig: Record<
  number,
  { label: string; variant: "default" | "secondary" | "destructive" | "outline"; className: string }
> = {
  0: {
    label: "None",
    variant: "outline",
    className: "bg-muted text-muted-foreground border-border",
  },
  1: {
    label: "Minted",
    variant: "secondary",
    className: "bg-muted text-muted-foreground border-border",
  },
  2: {
    label: "Bound",
    variant: "secondary",
    className: "bg-info/10 text-info border-info/20",
  },
  3: {
    label: "Activated",
    variant: "secondary",
    className: "bg-success/10 text-success border-success/20",
  },
  4: {
    label: "Claimed",
    variant: "secondary",
    className: "bg-highlight/10 text-highlight border-highlight/20",
  },
  5: {
    label: "Flagged",
    variant: "destructive",
    className: "bg-destructive/10 text-destructive border-destructive/20",
  },
  6: {
    label: "Recycled",
    variant: "secondary",
    className: "bg-warning/10 text-warning border-warning/20",
  },
};

export interface StateBadgeProps {
  state: number;
  className?: string;
}

export function StateBadge({ state, className }: StateBadgeProps) {
  const config = stateConfig[state] ?? {
    label: `Unknown (${state})`,
    variant: "outline" as const,
    className: "",
  };

  return (
    <Badge variant={config.variant} className={cn(config.className, className)}>
      {config.label}
    </Badge>
  );
}

export function getStateLabel(state: number): string {
  return stateConfig[state]?.label ?? `Unknown (${state})`;
}

/**
 * The state's colour as a CSS value that follows the light/dark theme
 * (ADMIN-UX-2): none and minted grey, bound blue, activated green, claimed
 * purple, flagged red, recycled orange.
 */
export function getStateColor(state: number): string {
  return tone(lifecycleTone(state));
}
