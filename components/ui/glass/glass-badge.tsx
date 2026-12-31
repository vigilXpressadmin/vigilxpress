import React from "react";
import { cn } from "@/lib/utils";

export type GlassBadgeStatus = "pending" | "approved" | "rejected" | "neutral";

export type GlassBadgeProps = React.HTMLAttributes<HTMLSpanElement> & {
  status?: GlassBadgeStatus;
  children?: React.ReactNode;
};

const statusContent: Record<GlassBadgeStatus, { icon: string; label: string }> = {
  pending: { icon: "…", label: "Pending" },
  approved: { icon: "✓", label: "Approved" },
  rejected: { icon: "×", label: "Rejected" },
  neutral: { icon: "•", label: "Neutral" },
};

export function GlassBadge({
  status = "neutral",
  children,
  className,
  ...props
}: GlassBadgeProps) {
  const content = statusContent[status];

  return (
    <span
      {...props}
      className={cn(
        "vx-glass-badge inline-flex items-center gap-1.5 px-3 py-1 text-sm font-bold",
        `vx-glass-badge--${status}`,
        className,
      )}
    >
      <span aria-hidden="true">{content.icon}</span>
      <span>{children || content.label}</span>
    </span>
  );
}
