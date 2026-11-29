import type { ReactNode } from "react";

import type { Patient } from "@/features/patients/api/patients-api";
import {
  formatDate,
  humanize,
  objectEntries,
  shortId,
} from "@/features/patients/lib/format";

const Muted = () => <span className="text-contrast-medium">—</span>;

// One label/value row. The label keeps a fixed share of the width so values line up
// down the card; a long value wraps instead of pushing the layout wider.
function Row({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start gap-x-4 px-4 py-3 text-sm">
      <dt className="text-contrast-medium">{label}</dt>
      <dd className="min-w-0 text-right wrap-break-word text-contrast-higher">
        {children ?? <Muted />}
      </dd>
    </div>
  );
}

function Chips({ items, tone }: { items?: string[]; tone?: "error" }) {
  if (!items?.length) return <Muted />;
  return (
    <span className="flex flex-wrap justify-end gap-1.5">
      {items.map((item) => (
        <span
          key={item}
          className={
            tone === "error"
              ? "rounded-md bg-error/12 px-2 py-0.5 text-xs font-medium text-error-dark dark:text-error"
              : "rounded-md bg-contrast-higher/6 px-2 py-0.5 text-xs text-contrast-higher"
          }
        >
          {item}
        </span>
      ))}
    </span>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h2 className="px-1 text-sm font-semibold tracking-[-0.006em] text-contrast-higher">
        {title}
      </h2>
      <dl className="group-panel divide-y divide-border overflow-hidden dark:bg-bg-light">
        {children}
      </dl>
    </section>
  );
}

// Free-form objects (address, insurance…) have no fixed shape in the API, so each key becomes a row.
function ObjectGroup({
  title,
  value,
}: {
  title: string;
  value?: Record<string, unknown> | null;
}) {
  const entries = objectEntries(value);
  if (!entries.length) return null;
  return (
    <Group title={title}>
      {entries.map((e) => (
        <Row key={e.label} label={e.label}>
          {e.value}
        </Row>
      ))}
    </Group>
  );
}

const Id = ({ id }: { id?: string | null }) =>
  id ? (
    <span className="tabular-nums text-contrast-medium" title={id}>
      {shortId(id)}
    </span>
  ) : (
    <Muted />
  );

// Two equal columns from tablet up, one stack on phones. Each column is its own stack,
// so cards never leave gaps under shorter neighbours.
export function ProfileTab({ patient }: { patient: Patient }) {
  return (
    <div className="grid w-full grid-cols-1 items-start gap-5 pb-4 md:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-5">
        <Group title="Personal">
          <Row label="Name">
            {patient.firstName} {patient.lastName}
          </Row>
          <Row label="Age">
            {patient.age != null ? `${patient.age} years` : null}
          </Row>
          <Row label="Gender">
            {patient.gender ? humanize(patient.gender) : null}
          </Row>
          <Row label="Patient ID">
            <Id id={patient.id} />
          </Row>
        </Group>

        <Group title="Contact">
          <Row label="Phone">
            <span className="tabular-nums">{patient.phone}</span>
          </Row>
          <Row label="Email">{patient.email}</Row>
          <Row label="Preferred channel">
            {patient.preferredChannel ? humanize(patient.preferredChannel) : null}
          </Row>
        </Group>

        <ObjectGroup title="Address" value={patient.address} />
      </div>

      <div className="flex min-w-0 flex-col gap-5">
        <Group title="Medical">
          <Row label="Allergies">
            <Chips items={patient.allergies} tone="error" />
          </Row>
          <Row label="Medications">
            <Chips items={patient.medications} />
          </Row>
        </Group>

        <ObjectGroup title="Medical history" value={patient.medicalHistory} />
        <ObjectGroup title="Insurance" value={patient.insuranceInfo} />

        <Group title="Record">
          <Row label="Source">
            {patient.source ? humanize(patient.source) : null}
          </Row>
          <Row label="Tags">
            <Chips items={patient.tags} />
          </Row>
          <Row label="Referred by">
            <Id id={patient.referredByPatientId} />
          </Row>
          <Row label="Registered by">
            <Id id={patient.registeredById} />
          </Row>
          <Row label="Registered">{formatDate(patient.createdAt)}</Row>
          <Row label="Last updated">{formatDate(patient.updatedAt)}</Row>
        </Group>
      </div>
    </div>
  );
}
