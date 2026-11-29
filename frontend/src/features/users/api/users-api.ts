import { api } from "@/lib/axios";
import type { AuthUser } from "@/features/auth/api/auth-api";
import type { ApiRole } from "@/features/users/lib/roles";

export type OrgUser = AuthUser & {
  department: string | null;
  registrationNumber: string | null;
  colorCode: string | null;
  lastLoginAt: string | null;
  createdAt: string;
};

export type PendingInvite = {
  id: string;
  email: string;
  role?: string;
  department?: string | null;
  expiresAt?: string;
  createdAt?: string;
};

export type DoctorFields = {
  department?: string;
  registrationNumber?: string;
  colorCode?: string;
};

export type InvitePayload = { email: string; role: ApiRole } & DoctorFields;
export type RolePayload = { role: ApiRole } & DoctorFields;

// The API may return roles as plain names or as role objects.
type RoleValue = string | { name: string };
const roleName = (r: RoleValue) => (typeof r === "string" ? r : r.name);

type RawUser = Omit<OrgUser, "roles"> & { roles: RoleValue[] };
type RawInvite = Omit<PendingInvite, "role"> & { role?: RoleValue | null };

export const usersApi = {
  list: () =>
    api.get<{ data: RawUser[] }>("/users").then((res) =>
      res.data.data.map((u) => ({
        ...u,
        roles: (u.roles ?? []).map(roleName),
      })),
    ),

  /** GET /users/doctors: everyone holding the Doctor role, with their calendar colour. */
  doctors: () =>
    api.get<{ data: RawUser[] }>("/users/doctors").then((res) =>
      res.data.data.map((u) => ({
        ...u,
        roles: (u.roles ?? []).map(roleName),
      })),
    ),

  listInvites: () =>
    api.get<{ data: RawInvite[] }>("/invites").then((res) =>
      res.data.data.map((i) => ({
        ...i,
        role: i.role ? roleName(i.role) : undefined,
      })),
    ),

  invite: (payload: InvitePayload) =>
    api.post("/invites", payload).then((res) => res.data.data),

  /** DELETE /invites/{id} (Org Admin). The invite row is kept server-side but can no longer be accepted. */
  cancelInvite: (id: string) =>
    api.delete(`/invites/${id}`).then(() => undefined),

  /** PATCH /users/{id}/role (Org Admin). Replaces every role the user holds with this one. */
  changeRole: (id: string, payload: RolePayload) =>
    api.patch(`/users/${id}/role`, payload).then((res) => res.data.data),

  /** PATCH /users/{id}/doctor-profile: a dentist's details, leaving their roles alone. */
  updateDoctorProfile: (id: string, fields: DoctorFields) =>
    api
      .patch(`/users/${id}/doctor-profile`, fields)
      .then((res) => res.data.data),

  /** DELETE /users/{id} (Org Admin): removes them from the clinic and ends their sessions. */
  remove: (id: string) => api.delete(`/users/${id}`).then(() => undefined),
};
