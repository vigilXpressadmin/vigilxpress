"use client";

import React from "react";
import Image from "next/image";
import { cn } from "@/lib/utils";

export type AvatarProps = {
  src?: string;
  alt: string;
  initials?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
};

const sizeClasses = {
  sm: "h-9 w-9 text-xs",
  md: "h-12 w-12 text-sm",
  lg: "h-16 w-16 text-lg",
};

export function Avatar({
  src,
  alt,
  initials,
  size = "md",
  className,
}: AvatarProps) {
  const [imageFailed, setImageFailed] = React.useState(false);
  const fallbackInitials =
    initials ||
    alt
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase() ||
    "?";

  React.useEffect(() => {
    setImageFailed(false);
  }, [src]);

  return (
    <span
      className={cn(
        "vx-glass-avatar",
        sizeClasses[size],
        className,
      )}
      aria-label={alt}
      role="img"
    >
      {src && !imageFailed ? (
        <Image
          src={src}
          alt=""
          fill
          sizes="64px"
          unoptimized
          onError={() => setImageFailed(true)}
        />
      ) : (
        <span aria-hidden="true">{fallbackInitials}</span>
      )}
    </span>
  );
}
