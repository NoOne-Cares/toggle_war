import { createBrowserRouter, Navigate } from "react-router-dom";

import { AuthLayout } from "@/features/auth/components/auth-layout";
import LoginPage from "@/features/auth/pages/login-page";
import RegisterPage from "@/features/auth/pages/register-page";
import ForgotPasswordPage from "@/features/auth/pages/forgot-password-page";
import AcceptInvitePage from "@/features/auth/pages/accept-invite-page";
import { InviteLinkRedirect } from "@/features/auth/components/invite-link-redirect";
import {
  GuestOnly,
  RequireAuth,
  RequireOrgAdmin,
} from "@/features/auth/components/route-guards";
import VerifyEmailPage from "@/features/auth/pages/verify-email-page";
import { DashboardLayout } from "@/features/dashboard/components/dashboard-layout";
import UsersPage from "@/features/users/pages/users-page";
import { MeLayout } from "@/features/settings/components/me-layout";
import { SettingsLayout } from "@/features/settings/components/settings-layout";
import ProfilePage from "@/features/profile/pages/profile-page";
import AppearancePage from "@/features/settings/pages/appearance-page";
import OrganizationPage from "@/features/organization/pages/organization-page";
import AppointmentsPage from "@/features/appointments/pages/appointments-page";
import CurrentAppointmentPage from "@/features/treatment/pages/current-appointment-page";
import PatientsPage from "@/features/patients/pages/patients-page";
import PatientDetailPage from "@/features/patients/pages/patient-detail-page";
import LabsPage from "@/features/labs/pages/labs-page";
import OverviewPage from "@/features/analytics/pages/overview-page";
import DoctorOverviewPage from "@/features/analytics/pages/doctor-overview-page";
import AnalyticsPage from "@/features/analytics/pages/analytics-page";
import BillingPage from "@/features/subscription/pages/billing-page";
import { FeatureGate } from "@/features/subscription/components/subscription-blocks";
import { FEATURES } from "@/features/subscription/lib/plans";
import { PagePlaceholder } from "@/features/dashboard/components/page-placeholder";
import { ActivityIndicator } from "@/components/ui/activity-indicator";

// The chart pulls in three.js and a 19 MB model, so it loads only when opened.
// Opened directly (a reload or a shared link), the page shows a spinner while
// its code downloads instead of nothing.
const treatmentPlanRoute = {
  path: "current/:appointmentId",
  hydrateFallbackElement: (
    <div className="grid flex-1 place-items-center" aria-busy="true">
      <ActivityIndicator className="size-6" label="Opening chart" />
    </div>
  ),
  lazy: async () => ({
    Component: (await import("@/features/treatment/pages/treatment-plan-page")).default,
  }),
};
const patientRoutes = [
  { path: "patients", element: <PatientsPage /> },
  { path: "patients/:patientId", element: <PatientDetailPage /> },
];
const currentRoutes = [
  { path: "current", element: <CurrentAppointmentPage /> },
  treatmentPlanRoute,
];

// Public marketing pages, split out so app users never download them.
const landingFallback = <div className="h-dvh" aria-busy="true" />;
const publicRoutes = [
  {
    path: "/",
    hydrateFallbackElement: landingFallback,
    lazy: async () => ({
      Component: (await import("@/features/landing/pages/landing-page")).default,
    }),
  },
  {
    // The public A/B test game. No sign-in.
    path: "/challenge",
    hydrateFallbackElement: landingFallback,
    lazy: async () => ({
      Component: (await import("@/features/challenge/pages/challenge-page")).default,
    }),
  },
  {
    // Opens a temporary demo clinic. No sign-in.
    path: "/demo",
    hydrateFallbackElement: landingFallback,
    lazy: async () => ({
      Component: (await import("@/features/demo/pages/demo-page")).default,
    }),
  },
  ...[
    { path: "/privacy", title: "Privacy policy" },
    { path: "/terms", title: "Terms of service" },
  ].map(({ path, title }) => ({
    path,
    hydrateFallbackElement: landingFallback,
    lazy: async () => {
      const { default: LegalPage } = await import(
        "@/features/landing/pages/legal-page"
      );
      return { Component: () => <LegalPage title={title} /> };
    },
  })),
];

export const router = createBrowserRouter([
  ...publicRoutes,
  {
    // Unknown addresses get the branded 404.
    path: "*",
    hydrateFallbackElement: landingFallback,
    lazy: async () => ({
      Component: (await import("@/features/landing/pages/not-found-page")).default,
    }),
  },
  {
    // The link in the invite email (APP_URL/invites/accept?token=…).
    path: "/invites/accept",
    element: <InviteLinkRedirect />,
  },
  {
    path: "/auth",
    element: <GuestOnly />,
    children: [
      {
        element: <AuthLayout />,
        children: [
          { index: true, element: <Navigate to="login" replace /> },
          { path: "login", element: <LoginPage /> },
          { path: "register", element: <RegisterPage /> },
          { path: "forgot-password", element: <ForgotPasswordPage /> },
          {
            path: "reset-password",
            element: <Navigate to="/auth/forgot-password" replace />,
          },
          { path: "verify-email", element: <VerifyEmailPage /> },
          { path: "accept-invite", element: <AcceptInvitePage /> },
        ],
      },
    ],
  },
  {
    // Profile & settings: shared by every signed-in role.
    path: "/me",
    element: <RequireAuth />,
    children: [
      {
        element: <MeLayout />,
        children: [
          {
            element: <SettingsLayout />,
            children: [
              { index: true, element: <ProfilePage /> },
              {
                path: "organization",
                element: <RequireOrgAdmin />,
                children: [{ index: true, element: <OrganizationPage /> }],
              },
              {
                path: "billing",
                element: <RequireOrgAdmin />,
                children: [{ index: true, element: <BillingPage /> }],
              },
              { path: "appearance", element: <AppearancePage /> },
              { path: "*", element: <Navigate to="/me" replace /> },
            ],
          },
        ],
      },
    ],
  },
  {
    path: "/admin",
    element: <RequireAuth role="admin" />,
    children: [
      {
        element: <DashboardLayout role="admin" />,
        children: [
          { index: true, element: <OverviewPage /> },
          { path: "users", element: <UsersPage /> },
          { path: "appointments", element: <AppointmentsPage /> },
          ...currentRoutes,
          ...patientRoutes,
          { path: "labs", element: <LabsPage /> },
          {
            path: "analytics",
            element: (
              <FeatureGate feature={FEATURES.analytics}>
                <AnalyticsPage />
              </FeatureGate>
            ),
          },
          { path: "settings", element: <Navigate to="/me" replace /> },
        ],
      },
    ],
  },
  {
    path: "/dentist",
    element: <RequireAuth role="dentist" />,
    children: [
      {
        element: <DashboardLayout role="dentist" />,
        children: [
          // A dentist opens on their own day; there's no calendar, Today's Appointments is the queue.
          { index: true, element: <DoctorOverviewPage /> },
          { path: "appointments", element: <Navigate to="../current" replace /> },
          ...currentRoutes,
          ...patientRoutes,
          { path: "labs", element: <LabsPage /> },
          { path: "schedule", element: <PagePlaceholder title="Schedule" /> },
        ],
      },
    ],
  },
  {
    path: "/receptionist",
    element: <RequireAuth role="receptionist" />,
    children: [
      {
        element: <DashboardLayout role="receptionist" />,
        children: [
          // The front desk's day starts with the appointments queue.
          { index: true, element: <Navigate to="appointments" replace /> },
          { path: "appointments", element: <AppointmentsPage /> },
          ...patientRoutes,
          { path: "billing", element: <PagePlaceholder title="Billing" /> },
        ],
      },
    ],
  },
  {
    path: "/assistant",
    element: <RequireAuth role="assistant" />,
    children: [
      {
        element: <DashboardLayout role="assistant" />,
        children: [
          {
            index: true,
            element: <PagePlaceholder title="Assistant Overview" />,
          },
          { path: "tasks", element: <PagePlaceholder title="Tasks" /> },
          { path: "appointments", element: <AppointmentsPage /> },
          ...currentRoutes,
        ],
      },
    ],
  },
  {
    path: "/patient",
    element: <RequireAuth role="patient" />,
    children: [
      {
        element: <DashboardLayout role="patient" />,
        children: [
          {
            index: true,
            element: <PagePlaceholder title="Patient Overview" />,
          },
          {
            path: "appointments",
            element: <PagePlaceholder title="Appointments" />,
          },
          { path: "records", element: <PagePlaceholder title="Records" /> },
          { path: "billing", element: <PagePlaceholder title="Billing" /> },
        ],
      },
    ],
  },
]);
