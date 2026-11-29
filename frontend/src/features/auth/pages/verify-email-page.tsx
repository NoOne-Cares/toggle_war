import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";

import { AuthCard } from "@/features/auth/components/auth-layout";
import {
  verifyEmailSchema,
  type VerifyEmailValues,
} from "@/features/auth/schemas";
import { authApi } from "@/features/auth/api/auth-api";
import {
  clearPendingVerification,
  getApiErrorMessage,
  getHomePath,
  getPendingVerification,
  saveTokens,
  setPendingVerification,
} from "@/features/auth/lib/session";
import {
  formatCountdown,
  useResendCooldown,
} from "@/features/auth/hooks/use-resend-cooldown";
import { useAppDispatch } from "@/store/hooks";
import { setCredentials } from "@/store/slices/auth-slice";

import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";

export default function VerifyEmailPage() {
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const pending = getPendingVerification();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const cooldown = useResendCooldown(pending?.otpSentAt);

  const form = useForm<VerifyEmailValues>({
    resolver: zodResolver(verifyEmailSchema),
    defaultValues: { otp: "" },
  });

  const onResend = async () => {
    if (!pending) return;
    setSubmitError(null);
    setIsResending(true);
    try {
      await authApi.resendOtp({
        organizationSlug: pending.organizationSlug,
        email: pending.email,
      });
      const otpSentAt = cooldown.start();
      setPendingVerification({ ...pending, otpSentAt });
      form.reset({ otp: "" });
      toast.success(`A new code was sent to ${pending.email}`);
    } catch (error) {
      setSubmitError(getApiErrorMessage(error, "Couldn't send a new code"));
    } finally {
      setIsResending(false);
    }
  };

  const onSubmit = async (values: VerifyEmailValues) => {
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      const { user, ...tokens } = await authApi.verifyOtp({
        organizationSlug: pending!.organizationSlug,
        email: pending!.email,
        otp: values.otp,
      });
      saveTokens(tokens);
      clearPendingVerification();
      dispatch(setCredentials({ user }));
      navigate(getHomePath(user), { replace: true });
    } catch (error) {
      setSubmitError(getApiErrorMessage(error, "That code didn't work"));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!pending) return <Navigate to="/auth/login" replace />;

  return (
    <AuthCard
      title="Verify your email"
      description={`Enter the 6-digit code we sent to ${pending.email}.`}
    >
      <Form {...form}>
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          className="flex flex-col gap-4"
        >
          {submitError ? (
            <Alert variant="destructive">
              <AlertDescription>{submitError}</AlertDescription>
            </Alert>
          ) : null}

          <FormField
            control={form.control}
            name="otp"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Verification code</FormLabel>
                <FormControl>
                  <InputOTP
                    maxLength={6}
                    autoFocus
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={field.value}
                    onChange={field.onChange}
                  >
                    <InputOTPGroup>
                      <InputOTPSlot index={0} />
                      <InputOTPSlot index={1} />
                      <InputOTPSlot index={2} />
                      <InputOTPSlot index={3} />
                      <InputOTPSlot index={4} />
                      <InputOTPSlot index={5} />
                    </InputOTPGroup>
                  </InputOTP>
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <Button type="submit" disabled={isSubmitting} className="w-full btn">
            {isSubmitting ? <Spinner /> : null}
            Verify email
          </Button>

          <div className="flex items-center justify-center gap-1 text-sm text-contrast-medium">
            <span>Didn&apos;t get the code?</span>
            <Button
              type="button"
              variant="link"
              size="sm"
              className="h-auto p-0"
              disabled={!cooldown.canResend || isResending}
              onClick={onResend}
            >
              {isResending ? <Spinner /> : null}
              {cooldown.canResend
                ? "Resend code"
                : `Resend in ${formatCountdown(cooldown.secondsLeft)}`}
            </Button>
          </div>
        </form>
      </Form>
    </AuthCard>
  );
}
