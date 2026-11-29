import { parsePhoneNumberFromString } from "libphonenumber-js";

import { formatTime } from "@/lib/time";
import { timeZoneLabel } from "@/features/appointments/lib/timezone";
import type { OrganizationDetails } from "@/features/organization/api/organization-api";
import {
  Section,
  SettingsGroup,
  SettingsRow,
} from "@/features/dashboard/components/page";

const Value = ({ children }: { children?: string | null }) =>
  children ? (
    <span className="break-words">{children}</span>
  ) : (
    <span className="text-contrast-low">Not set</span>
  );

// The read-only view: what the organization currently holds.
export function OrganizationDetailsView({
  organization,
}: {
  organization: OrganizationDetails;
}) {
  const address = [
    organization.addressLine1,
    organization.addressLine2,
    [organization.city, organization.state, organization.postalCode]
      .filter(Boolean)
      .join(", "),
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <>
      <Section title="Clinic">
        <SettingsGroup>
          <SettingsRow label="Clinic name">
            <Value>{organization.name}</Value>
          </SettingsRow>
          <SettingsRow label="Clinic ID">
            <Value>{organization.slug}</Value>
          </SettingsRow>
          <SettingsRow label="Registration number">
            <Value>{organization.clinicRegistrationNumber}</Value>
          </SettingsRow>
        </SettingsGroup>
      </Section>

      <Section title="Address">
        <SettingsGroup>
          <SettingsRow label="Address">
            <span className="whitespace-pre-line sm:text-right">
              <Value>{address}</Value>
            </span>
          </SettingsRow>
        </SettingsGroup>
      </Section>

      <Section title="Contact numbers">
        <SettingsGroup>
          {organization.contactNumbers.map((number, index) => (
            <SettingsRow
              key={number}
              label={index === 0 ? "Primary" : `Number ${index + 1}`}
            >
              <Value>
                {parsePhoneNumberFromString(number)?.formatInternational() ??
                  number}
              </Value>
            </SettingsRow>
          ))}
        </SettingsGroup>
      </Section>

      <Section title="Clinic hours">
        <SettingsGroup>
          <SettingsRow label="Opens">
            <Value>{formatTime(organization.openingTime)}</Value>
          </SettingsRow>
          <SettingsRow label="Closes">
            <Value>{formatTime(organization.closingTime)}</Value>
          </SettingsRow>
          <SettingsRow
            label="Time zone"
            description="Decides what today means for the queue and calendar."
          >
            <Value>
              {organization.timezone ? timeZoneLabel(organization.timezone) : null}
            </Value>
          </SettingsRow>
        </SettingsGroup>
      </Section>
    </>
  );
}
