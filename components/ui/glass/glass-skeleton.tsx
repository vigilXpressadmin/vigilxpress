import React from "react";
import { cn } from "@/lib/utils";

export type GlassSkeletonProps = React.HTMLAttributes<HTMLDivElement>;

export function GlassSkeleton({ className, ...props }: GlassSkeletonProps) {
  return (
    <div
      {...props}
      aria-hidden="true"
      className={cn("vx-glass-skeleton", className)}
    />
  );
}
