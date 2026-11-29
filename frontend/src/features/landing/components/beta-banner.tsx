import { FlaskIcon } from "@phosphor-icons/react";

import { cn } from "@/utils/cn";
import { EASE_CLASS, SUPPORT_EMAIL } from "@/features/landing/lib/content";

function Message({ hidden }: { hidden?: boolean }) {
  return (
    <div aria-hidden={hidden || undefined} className="flex shrink-0 items-center gap-3 pr-12">
      <FlaskIcon aria-hidden weight="bold" className="size-4 shrink-0" />
      <span>
        Predent is in beta. Found a bug? Please report it to{" "}
        <a
          href={`mailto:${SUPPORT_EMAIL}`}
          tabIndex={hidden ? -1 : undefined}
          className={cn(
            "rounded-sm font-semibold underline underline-offset-2 outline-none hover:opacity-80 focus-visible:ring-2 focus-visible:ring-(--lp-accent-fg)",
            EASE_CLASS,
          )}
        >
          {SUPPORT_EMAIL}
        </a>
      </span>
    </div>
  );
}

// Pinned above the nav. Two copies make the marquee loop without a gap; the
// second is hidden from assistive tech. Motion stops for reduced motion users.
export function BetaBanner() {
  return (
    <>
      <div
        role="region"
        aria-label="Beta notice"
        className="lp-marquee fixed inset-x-0 top-0 z-[60] flex h-8 items-center overflow-hidden bg-(--lp-accent) text-sm whitespace-nowrap text-(--lp-accent-fg)"
      >
        <div className="lp-marquee-track">
          <Message />
          <Message hidden />
          <Message hidden />
          <Message hidden />
        </div>
      </div>
      {/* Keeps the page content clear of the fixed banner. */}
      <div aria-hidden className="h-8" />
    </>
  );
}
