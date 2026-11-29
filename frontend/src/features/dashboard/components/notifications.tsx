import { Bell, BellOff } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

export function Notifications() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Notifications"
          className="size-8 shrink-0 rounded-md"
        >
          <Bell strokeWidth={1.9} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        sideOffset={8}
        className="w-80 max-w-[calc(100vw-1.5rem)] p-0"
      >
        <div className="px-4 pt-3.5 pb-2.5">
          <h3 className="text-sm font-semibold tracking-[-0.006em]">
            Notifications
          </h3>
        </div>
        <div className="h-px bg-border/70" />
        <Empty className="gap-0 px-6 py-10 md:p-10">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <BellOff strokeWidth={1.6} />
            </EmptyMedia>
            <EmptyTitle>No notifications</EmptyTitle>
            <EmptyDescription>You&apos;re all caught up.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </PopoverContent>
    </Popover>
  );
}
