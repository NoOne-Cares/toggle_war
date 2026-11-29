import { Toaster as Sonner } from "sonner";
import type { ToasterProps } from "sonner";

import { useTheme } from "@/components/theme-provider";

const Toaster = ({ toastOptions, ...props }: ToasterProps) => {
  const { theme } = useTheme();
  return (
    <Sonner
      theme={theme}
      closeButton
      className="toaster group"
      toastOptions={{
        unstyled: true,
        ...toastOptions,
        classNames: {
          // Same surface as <Card>
          toast: [
            "flex w-(--width) items-center gap-3 rounded-md px-4 py-3",
            "bg-bg-light text-contrast-higher dark:bg-bg-lighter",
            "shadow-[var(--shadow-md)]",
          ].join(" "),
          content: "flex flex-1 flex-col gap-0.5 uppercase",
          closeButton: [
            "static! order-last ml-auto flex size-6 shrink-0 translate-0! items-center justify-center",
            "rounded-full border-0 bg-transparent! shadow-none text-contrast-higher!",
            "transition-opacity hover:bg-transparent! hover:opacity-70",
            "cursor-pointer",
          ].join(" "),
          title: "text-sm font-semibold leading-tight",
          description: "text-xs text-contrast-medium",
          icon: "flex size-5 shrink-0 items-center justify-center",
          error: "[&_[data-icon]]:text-error",
          success: "[&_[data-icon]]:text-success",
          warning: "[&_[data-icon]]:text-warning",
          info: "[&_[data-icon]]:text-primary",
          ...toastOptions?.classNames,
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
