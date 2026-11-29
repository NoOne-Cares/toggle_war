export function formatDisplayName(
  user: { firstName: string; lastName: string },
  roles: string[],
): string {
  const name = `${user.firstName} ${user.lastName}`.trim();
  return roles.includes("Doctor") ? `Dr. ${name}` : name;
}

const DOCTOR_TITLE_REGEX = /\b(dr\.?|doctor)\b\.?/gi;

// Strips a "Dr"/"Dr."/"DR"/"Doctor" title out of a name someone typed it
// into — formatDisplayName() above already prefixes "Dr." for users with
// the Doctor role, so a title embedded in firstName would double up as
// "Dr. Dr. Priya". Used as a zod .transform() wherever firstName is
// accepted from a user (registration, invite accept, profile update).
// Falls back to the trimmed original if stripping would leave nothing
// (e.g. someone typed just "Dr").
export function stripDoctorTitle(name: string): string {
  const stripped = name.replace(DOCTOR_TITLE_REGEX, " ").replace(/\s+/g, " ").trim();
  return stripped.length > 0 ? stripped : name.trim();
}
