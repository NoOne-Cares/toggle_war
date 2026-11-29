import { Label } from "@/components/ui/label";
import { cn } from "@/utils/cn";

export function FieldError({ message }: { message?: string }) {
  return message ? (
    <p role="alert" className="text-xs text-error">
      {message}
    </p>
  ) : null;
}

export function Field({
  label,
  htmlFor,
  error,
  className,
  children,
}: {
  label: string;
  htmlFor?: string;
  error?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      <FieldError message={error} />
    </div>
  );
}
