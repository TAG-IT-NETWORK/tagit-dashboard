// Components
export { Button, buttonVariants, type ButtonProps } from "./components/button";
export {
  Card,
  CardHeader,
  CardFooter,
  CardTitle,
  CardDescription,
  CardContent,
} from "./components/card";
export { Input, type InputProps } from "./components/input";
export { Label } from "./components/label";
export { Badge, badgeVariants, type BadgeProps } from "./components/badge";
export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
} from "./components/dialog";
export { ConnectButton, type ConnectButtonProps } from "./components/connect-button";
export { MetricCard, type MetricCardProps } from "./components/metric-card";
export {
  StateBadge,
  getStateLabel,
  getStateColor,
  type StateBadgeProps,
} from "./components/state-badge";
export { AddressBadge, type AddressBadgeProps } from "./components/address-badge";

// Phase 3 Components
export {
  ResolutionBadge,
  getResolutionLabel,
  type ResolutionType,
  type ResolutionBadgeProps,
} from "./components/resolution-badge";
export {
  ProposalStateBadge,
  getProposalStateLabel,
  type ProposalState,
  type ProposalStateBadgeProps,
} from "./components/proposal-state-badge";
export { VoteBar, type VoteBarProps } from "./components/vote-bar";
export { CountdownTimer, type CountdownTimerProps } from "./components/countdown-timer";
export {
  PriorityBadge,
  calculatePriority,
  formatTimeOpen,
  type Priority,
  type PriorityBadgeProps,
} from "./components/priority-badge";

// Toast
export {
  ToastProvider,
  ToastContext,
  type Toast,
  type ToastOptions,
  type ToastVariant,
  type ToastContextValue,
} from "./components/toast";
export { Toaster } from "./components/toaster";

// Hooks
export { useToast } from "./hooks/use-toast";

// Utils
export { cn } from "./lib/utils";

// Light / dark theme (ADMIN-UX-2). The <head> script is imported by the root
// layouts from "@tagit/ui/theme-script" (a server-safe path).
export {
  ThemeSwitch,
  setThemeChoice,
  applyTheme,
  isDark,
  readThemeChoice,
} from "./components/theme-switch";
export { THEME_STORAGE_KEY, type ThemeChoice } from "./components/theme-script";
export { tone, toneText, lifecycleTone, LIFECYCLE_TONE, type Tone } from "./lib/tone";
