import { api } from "@/lib/axios";
import type { AuthUser } from "@/features/auth/api/auth-api";

/** The signed-in user, including the doctor-only fields the API returns for them. */
export type Profile = AuthUser & {
  department: string | null;
  registrationNumber: string | null;
  colorCode: string | null;
  photoUrl: string | null;
};

/** PATCH /users/me accepts any subset; at least one field is required. Fields can't be cleared. */
export type ProfileUpdate = {
  firstName?: string;
  lastName?: string;
  phone?: string;
};

export type DoctorProfileUpdate = {
  department: string;
  registrationNumber: string;
  colorCode?: string;
};

// The API may return roles as plain names or as role objects.
type RoleValue = string | { name: string };
type RawProfile = Omit<Profile, "roles"> & { roles: RoleValue[] };

const normalize = (raw: RawProfile): Profile => ({
  ...raw,
  roles: raw.roles.map((r) => (typeof r === "string" ? r : r.name)),
  department: raw.department ?? null,
  registrationNumber: raw.registrationNumber ?? null,
  colorCode: raw.colorCode ?? null,
  photoUrl: raw.photoUrl ?? null,
});

// Every call here acts on the caller's own account: the identity comes from the
// access token (or, for the doctor endpoint, the caller's own id), never from input.
export const profileApi = {
  /** GET /auth/me */
  get: () =>
    api
      .get<{ data: RawProfile }>("/auth/me")
      .then((res) => normalize(res.data.data)),

  /**
   * PATCH /users/me (application/json) — the caller's own first name, last name
   * and/or phone. Email and the doctor-only fields are not editable here.
   */
  update: (values: ProfileUpdate) =>
    api
      .patch<{ data: RawProfile }>("/users/me", values)
      .then((res) => normalize(res.data.data)),

  /**
   * PATCH /users/me (multipart/form-data) — the profile photo, sent as the
   * `photo` file field (max 5 MB). A photo-only request is valid. The response
   * carries the new `photoUrl`.
   */
  updatePhoto: (image: Blob) => {
    const form = new FormData();
    form.append("photo", image, "photo.jpg");
    return api
      .patch<{ data: RawProfile }>("/users/me", form, {
        headers: { "Content-Type": "multipart/form-data" },
      })
      .then((res) => normalize(res.data.data));
  },

  /** PATCH /users/{id}/doctor-profile — a doctor may edit their own. */
  updateDoctor: (userId: string, values: DoctorProfileUpdate) =>
    api
      .patch<{ data: RawProfile }>(`/users/${userId}/doctor-profile`, values)
      .then((res) => normalize(res.data.data)),
};
