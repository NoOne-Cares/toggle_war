// Seeds test data straight through the backend's public API, the same contract
// the app uses. Each test gets its own freshly registered clinic, so tests never
// share state and can run in parallel.

export const API_URL =
  process.env.E2E_API_URL ?? "http://localhost:4000/api/v1";

/** The emailed code. The backend generates random ones, so set E2E_OTP for test setups that fix it. */
export const PLACEHOLDER_OTP = process.env.E2E_OTP ?? "";

/** For the throwaway clinics the tests register: set E2E_PASSWORD, or one is made up per run. */
export const PASSWORD = process.env.E2E_PASSWORD ?? `E2e-${crypto.randomUUID()}`;

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, body: unknown, method: string, path: string) {
    super(`${method} ${path} → ${status}: ${JSON.stringify(body)}`);
    this.status = status;
    this.body = body;
  }
}

export async function call<T>(
  method: string,
  path: string,
  { body, token }: { body?: unknown; token?: string } = {},
): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : undefined;
  if (!res.ok) throw new ApiError(res.status, json, method, path);
  return json?.data as T;
}

export const uniqueId = () =>
  `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export type Clinic = {
  slug: string;
  name: string;
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  userId: string;
  accessToken: string;
  refreshToken: string;
};

/**
 * Registers a clinic whose owner is also its dentist (Org Admin + Doctor) and
 * verifies it with the code in E2E_OTP, so it is ready to sign in to.
 */
export async function createClinic(
  { dentist = true }: { dentist?: boolean } = {},
): Promise<Clinic> {
  const id = uniqueId();
  const clinic = {
    slug: `e2e-${id}`,
    name: `E2E Dental ${id}`,
    email: `owner-${id}@e2e.predent.test`,
    password: PASSWORD,
    firstName: "Asha",
    lastName: `Owner${id.slice(-4)}`,
  };
  await call("POST", "/auth/register", {
    body: {
      organizationName: clinic.name,
      organizationSlug: clinic.slug,
      clinicRegistrationNumber: `REG-${id}`,
      contactNumbers: ["+919876543210"],
      addressLine1: "12 MG Road",
      city: "Bengaluru",
      state: "Karnataka",
      postalCode: "560001",
      countryCode: "IN",
      firstName: clinic.firstName,
      lastName: clinic.lastName,
      email: clinic.email,
      password: clinic.password,
      isDoctor: dentist,
      ...(dentist
        ? {
            department: "General Dentistry",
            registrationNumber: `DCI-${id}`,
            colorCode: "#0A84FF",
          }
        : {}),
    },
  });
  const verified = await call<{
    user: { id: string };
    accessToken: string;
    refreshToken: string;
  }>("POST", "/auth/verify-otp", {
    body: {
      organizationSlug: clinic.slug,
      email: clinic.email,
      otp: PLACEHOLDER_OTP,
    },
  });
  return {
    ...clinic,
    userId: verified.user.id,
    accessToken: verified.accessToken,
    refreshToken: verified.refreshToken,
  };
}

export type SeededPatient = {
  id: string;
  firstName: string;
  lastName: string;
  phone: string;
};

export function createPatient(
  clinic: Clinic,
  overrides: Partial<Record<string, unknown>> = {},
) {
  const id = uniqueId();
  return call<SeededPatient>("POST", "/patients", {
    token: clinic.accessToken,
    body: {
      firstName: "Ravi",
      lastName: `Patient${id.slice(-5)}`,
      phone: `+9198${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`,
      ...overrides,
    },
  });
}

export type SeededAppointment = {
  id: string;
  patientId: string;
  doctorId: string;
  status: string;
  startsAt: string;
};

/** Books through POST /appointments, the one shared booking path. */
export function bookAppointment(
  clinic: Clinic,
  patient: SeededPatient,
  { date, startTime, durationMinutes = 15 }: {
    date: string;
    startTime?: string;
    durationMinutes?: number;
  },
) {
  return call<SeededAppointment>("POST", "/appointments", {
    token: clinic.accessToken,
    body: {
      patientId: patient.id,
      firstName: patient.firstName,
      lastName: patient.lastName,
      phone: patient.phone,
      doctorId: clinic.userId,
      appointmentType: "consultation",
      date,
      ...(startTime ? { startTime } : {}),
      durationMinutes,
    },
  });
}

export function setAppointmentStatus(
  clinic: Clinic,
  appointmentId: string,
  status: string,
) {
  return call<SeededAppointment>(
    "PATCH",
    `/appointments/${appointmentId}/status`,
    { token: clinic.accessToken, body: { status } },
  );
}

/** Today's calendar date in the clinic's timezone (the backend default, Asia/Kolkata). */
export function clinicDate(offsetDays = 0, timeZone = "Asia/Kolkata") {
  const now = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
