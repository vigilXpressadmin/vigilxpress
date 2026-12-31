import React from "react";
import { cn } from "@/lib/utils";

type GlassCardOwnProps = {
  variant?: "default" | "strong" | "flat";
  padding?: "none" | "sm" | "md" | "lg";
  className?: string;
};

export type GlassCardProps<T extends React.ElementType = "div"> =
  GlassCardOwnProps &
  { as?: T } &
  Omit<React.ComponentPropsWithoutRef<T>, keyof GlassCardOwnProps | "as">;

const variantClasses = {
  default: "",
  strong: "vx-glass-card--strong",
  flat: "vx-glass-card--flat",
};

const paddingClasses = {
  none: "p-0",
  sm: "p-3 sm:p-4",
  md: "p-4 sm:p-6",
  lg: "p-6 sm:p-8",
};

export function GlassCard<T extends React.ElementType = "div">({
  as,
  variant = "default",
  padding = "md",
  className,
  ...props
}: GlassCardProps<T>) {
  const Component = as || "div";

  return React.createElement(Component, {
    ...props,
    className: cn(
      "vx-glass-surface vx-glass-card",
      variantClasses[variant],
      paddingClasses[padding],
      className,
    ),
  });
}
