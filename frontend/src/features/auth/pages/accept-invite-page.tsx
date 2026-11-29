import { useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useForm, type Path } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { AuthCard } from "@/features/auth/components/auth-layout";
import {
  acceptInviteSchema,
  type AcceptInviteValues,
} from "@/features/auth/schemas";
import { authApi } from "@/features/auth/api/auth-api";
import {
  getApiErrorMessage,
  getHomePath,
  saveTokens,
} from "@/features/auth/lib/session";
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
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/phone-input";
import { PasswordInput } from "@/components/ui/password-input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";

const textFields: {
  name: Path<AcceptInviteValues>;
  label: string;
  placeholder: string;
  type?: string;
  autoComplete?: string;
  phone?: boolean;
}[] = [
  {
    name: "firstName",
    label: "First name",
    placeholder: "Jane",
    autoComplete: "given-name",
  },
  {
    name: "lastName",
    label: "Last name",
    placeholder: "Doe",
    autoComplete: "family-name",
  },
  {
    name: "phone",
    phone: true,
    label: "Phone (optional)",
    placeholder: "98765 43210",
  },
];

export default function AcceptInvitePage() {
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const [params] = useSearchParams();
  const token = params.get("token");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const form = useForm<AcceptInviteValues>({
    resolver: zodResolver(acceptInviteSchema),
    defaultValues: { firstName: "", lastName: "", phone: "", password: "" },
  });

  if (!token) return <Navigate to="/auth/login" replace />;

  const onSubmit = async (values: AcceptInviteValues) => {
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      const { user, ...tokens } = await authApi.acceptInvite({
        token,
        ...values,
        phone: values.phone || undefined,
      });
      saveTokens(tokens);
      dispatch(setCredentials({ user }));
      navigate(getHomePath(user), { replace: true });
    } catch (error) {
      setSubmitError(getApiErrorMessage(error, "Invalid or expired invite"));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthCard
      title="Accept invitation"
      description="Create your account to join the clinic."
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

          {textFields.map(
            ({ name, label, placeholder, phone, ...inputProps }) => (
              <FormField
                key={name}
                control={form.control}
                name={name}
                render={({ field, fieldState }) => (
                  <FormItem>
                    <FormLabel>{label}</FormLabel>
                    <FormControl>
                      {phone ? (
                        <PhoneInput
                          ref={field.ref}
                          name={field.name}
                          value={field.value ?? ""}
                          onChange={(value) => field.onChange(value)}
                          onBlur={field.onBlur}
                          defaultCountry="IN"
                          placeholder={placeholder}
                          error={fieldState.error?.message}
                        />
                      ) : (
                        <Input
                          placeholder={placeholder}
                          {...inputProps}
                          {...field}
                        />
                      )}
                    </FormControl>
                    {phone ? null : <FormMessage />}
                  </FormItem>
                )}
              />
            ),
          )}

          <FormField
            control={form.control}
            name="password"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Password</FormLabel>
                <FormControl>
                  <PasswordInput autoComplete="new-password" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <Button type="submit" disabled={isSubmitting} className="w-full btn">
            {isSubmitting ? <Spinner /> : null}
            Join clinic
          </Button>
        </form>
      </Form>
    </AuthCard>
  );
}
