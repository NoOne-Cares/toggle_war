import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { isAxiosError } from "axios";
import { toast } from "sonner";

import { AuthCard } from "@/features/auth/components/auth-layout";
import { loginSchema, type LoginValues } from "@/features/auth/schemas";
import { authApi } from "@/features/auth/api/auth-api";
import {
  getApiErrorMessage,
  getHomePath,
  returnPath,
  saveTokens,
  setPendingVerification,
} from "@/features/auth/lib/session";
import { useAppDispatch } from "@/store/hooks";
import { setCredentials } from "@/store/slices/auth-slice";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Spinner } from "@/components/ui/spinner";

import { AnimatedLink } from "@/components/animated-link";

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useAppDispatch();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      organizationSlug: "",
      email: "",
      password: "",
      rememberMe: false,
    },
  });

  const onSubmit = async (values: LoginValues) => {
    setIsSubmitting(true);
    try {
      const { user, ...tokens } = await authApi.login(values);
      saveTokens(tokens, values.rememberMe);
      dispatch(setCredentials({ user }));
      navigate(returnPath(location.state) ?? getHomePath(user), {
        replace: true,
      });
    } catch (error) {
      const message = getApiErrorMessage(error, "Invalid email or password");
      if (
        isAxiosError(error) &&
        error.response?.status === 403 &&
        /not verified/i.test(message)
      ) {
        setPendingVerification({
          organizationSlug: values.organizationSlug,
          email: values.email,
        });
        navigate("/auth/verify-email");
        return;
      }
      toast.error(
        isAxiosError(error)
          ? message
          : "Something went wrong. Please try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthCard
      title="Log in"
      description="Login to access your clinic."
      footer={
        <>
          Don&apos;t have an account?{" "}
          <AnimatedLink
            to="/auth/register"
            className="text-primary underline-offset-4 hover:underline"
          >
            Sign up
          </AnimatedLink>
        </>
      }
    >
      <Form {...form}>
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          className="flex flex-col gap-4"
        >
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

          <FormField
            control={form.control}
            name="password"
            render={({ field }) => (
              <FormItem>
                <div className="flex items-center justify-between">
                  <FormLabel>Password</FormLabel>
                  <AnimatedLink
                    to="/auth/forgot-password"
                    className="text-sm text-contrast-medium underline-offset-4 hover:underline"
                  >
                    Forgot password?
                  </AnimatedLink>
                </div>
                <FormControl>
                  <PasswordInput autoComplete="current-password" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="rememberMe"
            render={({ field }) => (
              <FormItem className="flex flex-row items-center gap-2">
                <FormControl>
                  <Checkbox
                    checked={field.value}
                    onCheckedChange={field.onChange}
                  />
                </FormControl>
                <FormLabel className="font-normal">Remember me</FormLabel>
              </FormItem>
            )}
          />

          <Button
            type="submit"
            disabled={isSubmitting}
            aria-busy={isSubmitting}
            className="w-full btn"
          >
            {/* In the button's own text colour; the default primary would vanish on it. */}
            {isSubmitting ? <Spinner className="text-current" /> : null}
            {isSubmitting ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      </Form>
    </AuthCard>
  );
}
