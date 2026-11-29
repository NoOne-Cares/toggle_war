// The four user-facing roles, mapped to the role names the API speaks.
export const ROLE_OPTIONS = [
  { label: "Admin", api: "Org Admin" },
  { label: "Dentist", api: "Doctor" },
  { label: "Staff", api: "Staff" },
  { label: "Receptionist", api: "Receptionist" },
] as const;

export type ApiRole = (typeof ROLE_OPTIONS)[number]["api"];

export const ADMIN_ROLE: ApiRole = "Org Admin";
export const DENTIST_ROLE: ApiRole = "Doctor";

export function roleLabel(apiRole: string) {
  return (
    ROLE_OPTIONS.find((r) => r.api === apiRole)?.label ??
    (apiRole === "Clinic Admin" ? "Admin" : apiRole)
  );
}

/**
 * A user's roles as readable labels, in a fixed order (Admin first). The API
 * returns them in no particular order, which made the same user read
 * "Admin, Dentist" one load and "Dentist, Admin" the next.
 */
export function roleLabels(apiRoles: readonly string[]) {
  const rank = (role: string) => {
    const i = ROLE_OPTIONS.findIndex((r) => r.api === role);
    return i === -1 ? (role === "Clinic Admin" ? 0 : ROLE_OPTIONS.length) : i;
  };
  return [...apiRoles]
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map(roleLabel);
}

export const DENTAL_DEPARTMENTS = [
  "General Dentistry",
  "Orthodontics",
  "Endodontics",
  "Periodontics",
  "Prosthodontics",
  "Oral & Maxillofacial Surgery",
  "Pediatric Dentistry",
  "Oral Medicine & Radiology",
  "Public Health Dentistry",
] as const;

// Each dentist needs a unique calendar colour.
export const DENTIST_COLORS = [
  "#0A84FF",
  "#30D158",
  "#FF9F0A",
  "#FF69B4",
  "#BF5AF2",
  "#64D2FF",
  "#FF375F",
  "#AC8E68",
] as const;

/**
 * Inline style for the selected swatch: a ring in the swatch's own colour with a
 * transparent gap, so it looks right on any background.
 */
export const swatchRing = (color: string) => ({
  outline: `0.125rem solid ${color}`,
  outlineOffset: "0.125rem",
});
