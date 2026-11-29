import { Link, type LinkProps } from "react-router-dom";
import { cn } from "@/utils/cn";

interface AnimatedLinkProps extends LinkProps {
  children: React.ReactNode;
  className?: string;
}

export function AnimatedLink({
  children,
  className,
  ...props
}: AnimatedLinkProps) {
  return (
    <Link {...props} className={cn("animated-link", className)}>
      {children}
    </Link>
  );
}
