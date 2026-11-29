import { useState } from "react";

import { useOrganization } from "@/features/organization/hooks/use-organization";
import { OrganizationDetailsView } from "@/features/organization/components/organization-details";
import { OrganizationForm } from "@/features/organization/components/organization-form";

import { ActivityIndicator } from "@/components/ui/activity-indicator";
import { Button } from "@/components/ui/button";

// The clinic's own details, at /me/organization. Only Org Admins reach it.
export default function OrganizationPage() {
  const organization = useOrganization();
  const [editing, setEditing] = useState(false);

  if (organization.isLoading) {
    return (
      <div
        className="group-panel flex min-h-72 flex-col items-center justify-center gap-2 dark:bg-bg-light"
        aria-busy="true"
      >
        <ActivityIndicator
          className="size-6"
          label="Loading organization details"
        />
        <p className="text-sm text-contrast-medium">
          Loading organization details…
        </p>
      </div>
    );
  }

  if (organization.isError || !organization.data) {
    return (
      <div
        role="alert"
        className="group-panel flex h-full min-h-72 flex-col items-center justify-center gap-2 p-6 text-center dark:bg-bg-light"
      >
        <p className="text-sm font-semibold text-contrast-higher">
          Couldn&apos;t load the organization
        </p>
        <p className="text-sm text-contrast-medium">
          Check your connection and try again.
        </p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => organization.refetch()}
        >
          Retry
        </Button>
      </div>
    );
  }

  const data = organization.data;

  return (
    <div className="flex flex-col gap-(--page-gap)">
      {editing ? (
        // Remount on each edit session so the form always starts from the saved details.
        <OrganizationForm
          organization={data}
          onDone={() => setEditing(false)}
        />
      ) : (
        <>
          <div className="flex justify-end">
            <Button
              size="sm"
              className="max-sm:w-full"
              onClick={() => setEditing(true)}
            >
              Edit organization
            </Button>
          </div>
          <OrganizationDetailsView organization={data} />
        </>
      )}
    </div>
  );
}
