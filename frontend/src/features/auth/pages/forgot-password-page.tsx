import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";

import { AuthCard } from "@/features/auth/components/auth-layout";
import {
  forgotPasswordSchema,
  resetPasswordSchema,
  type ForgotPasswordValues,
  type ResetPasswordValues,
} from "@/features/auth/schemas";
import { authApi } from "@/features/auth/api/auth-api";
import { getApiErrorMessage } from "@/features/auth/lib/session";
import {
  formatCountdown,
  useResendCooldown,
} from "@/features/auth/hooks/use-resend-cooldown";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { AnimatedLink } from "@/components/animated-link";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { PasswordInput } from "@/components/ui/password-input";
import { Spinner } from "@/components/ui/spinner";

const signInFooter = (
  <>
    Remembered your password?{" "}
    <AnimatedLink
      to="/auth/login"
      className="text-primary underline-offset-4 hover:underline"
    >
      Sign in
    </AnimatedLink>
  </>
);

export default function ForgotPasswordPage() {
  // Step 1 collects the clinic and email and emails a code; step 2 takes the
  // code plus the new password. The account details live here between steps.
  const [account, setAccount] = useState<ForgotPasswordValues | null>(null);

  return account ? (
    <ResetStep account={account} onChangeAccount={() => setAccount(null)} />
  ) : (
    <RequestStep onSent={setAccount} />
  );
}

function RequestStep({ onSent }: { onSent: (v: ForgotPasswordValues) => void }) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const form = useForm<ForgotPasswordValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { organizationSlug: "", email: "" },
  });

  const onSubmit = async (values: ForgotPasswordValues) => {
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      await authApi.forgotPassword(values);
      onSent(values);
    } catch (error) {
      setSubmitError(getApiErrorMessage(error, "Couldn't send a reset code"));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthCard
      title="Forgot password"
      description="Enter your clinic ID and email and we'll send you a 6-digit code."
      footer={signInFooter}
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
            name="organizationSlug"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Clinic ID</FormLabel>
                <FormControl>
                  <Input
                    placeholder="bright-smile"
                    autoComplete="organization"
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Email</FormLabel>
                <FormControl>
                  <Input
                    type="email"
                    placeholder="you@example.com"
                    autoComplete="email"
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <Button type="submit" disabled={isSubmitting} className="w-full btn">
            {isSubmitting ? <Spinner /> : null}
            Send code
          </Button>
        </form>
      </Form>
    </AuthCard>
  );
}

function ResetStep({
  account,
  onChangeAccount,
}: {
  account: ForgotPasswordValues;
  onChangeAccount: () => void;
}) {
  const navigate = useNavigate();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // The code was emailed a moment ago, on the previous step.
  const cooldown = useResendCooldown(null, true);

  const form = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { otp: "", newPassword: "", confirmPassword: "" },
  });

  const onResend = async () => {
    setSubmitError(null);
    setIsResending(true);
    try {
      await authApi.forgotPassword(account);
      cooldown.start();
      form.setValue("otp", "");
      toast.success(`A new code was sent to ${account.email}`);
    } catch (error) {
      setSubmitError(getApiErrorMessage(error, "Couldn't send a new code"));
    } finally {
      setIsResending(false);
    }
  };

  const onSubmit = async (values: ResetPasswordValues) => {
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      await authApi.resetPassword({
        organizationSlug: account.organizationSlug,
        email: account.email,
        otp: values.otp,
        newPassword: values.newPassword,
      });
      toast.success("Password updated. Sign in with your new password.");
      navigate("/auth/login", { replace: true });
    } catch (error) {
      setSubmitError(getApiErrorMessage(error, "That code didn't work"));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthCard
      title="Reset your password"
      description={`If ${account.email} has an account, we've sent it a 6-digit code. Enter it with your new password.`}
      footer={signInFooter}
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
                <FormLabel>Reset code</FormLabel>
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

          <FormField
            control={form.control}
            name="newPassword"
            render={({ field }) => (
              <FormItem>
                <FormLabel>New password</FormLabel>
                <FormControl>
                  <PasswordInput autoComplete="new-password" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="confirmPassword"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Confirm new password</FormLabel>
                <FormControl>
                  <PasswordInput autoComplete="new-password" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <Button type="submit" disabled={isSubmitting} className="w-full btn">
            {isSubmitting ? <Spinner /> : null}
            Update password
          </Button>

          <div className="flex flex-col items-center gap-1 text-sm text-contrast-medium">
            <div className="flex items-center gap-1">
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
            <Button
              type="button"
              variant="link"
              size="sm"
              className="h-auto p-0"
              onClick={onChangeAccount}
            >
              Use a different email
            </Button>
          </div>
        </form>
      </Form>
    </AuthCard>
  );
}
