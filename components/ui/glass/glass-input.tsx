"use client";

import React from "react";
import { cn } from "@/lib/utils";

export type GlassInputProps = Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "id"
> & {
  id?: string;
  label: string;
  hint?: string;
  error?: string;
};

export const GlassInput = React.forwardRef<HTMLInputElement, GlassInputProps>(
  function GlassInput(
    { id, label, hint, error, className, "aria-describedby": describedBy, ...props },
    ref,
  ) {
    const generatedId = React.useId();
    const inputId = id || generatedId;
    const hintId = hint ? `${inputId}-hint` : undefined;
    const errorId = error ? `${inputId}-error` : undefined;
    const descriptionIds = [describedBy, hintId, errorId].filter(Boolean).join(" ") || undefined;

    return (
      <div className="grid gap-1.5">
        <label className="font-bold" htmlFor={inputId}>
          {label}
        </label>
        <input
          {...props}
          ref={ref}
          id={inputId}
          aria-describedby={descriptionIds}
          aria-invalid={error ? true : props["aria-invalid"]}
          className={cn("vx-glass-input px-3.5 py-3 text-base", className)}
        />
        {hint ? (
          <p id={hintId} className="text-sm">
            {hint}
          </p>
        ) : null}
        {error ? (
          <p id={errorId} className="vx-glass-field__error text-sm" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    );
  },
);
