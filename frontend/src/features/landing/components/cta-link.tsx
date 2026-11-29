import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRightIcon } from "@phosphor-icons/react";

import { cn } from "@/utils/cn";
import { EASE_CLASS } from "@/features/landing/lib/content";

interface CtaLinkProps {
  to: string;
  children: ReactNode;
  size?: "main" | "header";
  variant?: "solid" | "ghost";
  className?: string;
  onClick?: () => void;
}

export function CtaLink({
  to,
  children,
  size = "main",
  variant = "solid",
  className,
  onClick,
}: CtaLinkProps) {
  return (
    <Link
      to={to}
      onClick={onClick}
      className={cn(
        "group inline-flex items-center gap-2 rounded-full px-3 py-2 font-semibold outline-none",
        "hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98]",
        "focus-visible:ring-2 focus-visible:ring-(--lp-accent) focus-visible:ring-offset-2 focus-visible:ring-offset-(--lp-bg)",
        size === "main" ? "text-base" : "text-sm",
        variant === "solid"
          ? "bg-(--lp-accent) text-(--lp-accent-fg) hover:opacity-90"
          : "text-(--lp-accent) hover:bg-(--lp-surface)",
        EASE_CLASS,
        className,
      )}
    >
      {children}
      {variant === "solid" && (
        <ArrowRightIcon
          aria-hidden
          weight="bold"
          className={cn("size-4 group-hover:translate-x-0.5", EASE_CLASS)}
        />
      )}
    </Link>
  );
}
