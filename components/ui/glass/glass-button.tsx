"use client";

import React from "react";
import { cn } from "@/lib/utils";

export type GlassButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
};

const variantClasses = {
  primary: "vx-glass-button--primary",
  secondary: "vx-glass-button--secondary",
  ghost: "vx-glass-button--ghost",
  danger: "vx-glass-button--danger",
};

const sizeClasses = {
  sm: "px-3 text-sm",
  md: "px-4 text-base",
  lg: "px-6 text-base",
};

export const GlassButton = React.forwardRef<HTMLButtonElement, GlassButtonProps>(
  function GlassButton(
    {
      variant = "primary",
      size = "md",
      loading = false,
      disabled,
      className,
      children,
      type = "button",
      ...props
    },
    ref,
  ) {
    return (
      <button
        {...props}
        ref={ref}
        type={type}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        className={cn(
          "vx-glass-button inline-flex items-center justify-center gap-2 font-bold",
          variantClasses[variant],
          sizeClasses[size],
          className,
        )}
      >
        {loading ? <span aria-hidden="true">…</span> : null}
        {children}
      </button>
    );
  },
);
