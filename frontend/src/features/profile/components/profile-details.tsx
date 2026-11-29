import { parsePhoneNumberFromString } from "libphonenumber-js";

import type { Profile } from "@/features/profile/api/profile-api";
import { DENTIST_ROLE } from "@/features/users/lib/roles";
import {
  Section,
  SettingsGroup,
  SettingsRow,
} from "@/features/dashboard/components/page";

const Empty = () => <span className="text-contrast-low">Not set</span>;
const Value = ({ children }: { children?: string | null }) =>
  children ? <span className="break-all">{children}</span> : <Empty />;

// The read-only view: what the profile currently holds.
export function ProfileDetails({ profile }: { profile: Profile }) {
  const isDoctor = profile.roles.includes(DENTIST_ROLE);
  const phone = profile.phone
    ? (parsePhoneNumberFromString(profile.phone)?.formatInternational() ??
      profile.phone)
    : null;

  return (
    <>
      <Section title="Personal information">
        <SettingsGroup>
          <SettingsRow label="First name">
            <Value>{profile.firstName}</Value>
          </SettingsRow>
          <SettingsRow label="Last name">
            <Value>{profile.lastName}</Value>
          </SettingsRow>
          <SettingsRow label="Email">
            <Value>{profile.email}</Value>
          </SettingsRow>
          <SettingsRow label="Phone">
            <Value>{phone}</Value>
          </SettingsRow>
        </SettingsGroup>
      </Section>

      {isDoctor ? (
        <Section title="Professional details">
          <SettingsGroup>
            <SettingsRow label="Department">
              <Value>{profile.department}</Value>
            </SettingsRow>
            <SettingsRow label="Registration number">
              <Value>{profile.registrationNumber}</Value>
            </SettingsRow>
            <SettingsRow label="Calendar colour">
              {profile.colorCode ? (
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden
                    className="size-3.5 rounded-full shadow-[inset_0_0_0_0.0625rem_hsl(0_0%_0%/0.14)]"
                    style={{ backgroundColor: profile.colorCode }}
                  />
                  <span className="tabular-nums">
                    {profile.colorCode.toUpperCase()}
                  </span>
                </span>
              ) : (
                <Empty />
              )}
            </SettingsRow>
          </SettingsGroup>
        </Section>
      ) : null}
    </>
  );
}
