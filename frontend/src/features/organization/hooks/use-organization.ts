import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  organizationApi,
  type OrganizationUpdate,
} from "@/features/organization/api/organization-api";

export const ORGANIZATION_KEY = ["organization"] as const;

export function useOrganization() {
  return useQuery({
    queryKey: ORGANIZATION_KEY,
    queryFn: organizationApi.get,
    staleTime: 30_000,
  });
}

export function useSaveOrganization() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (values: OrganizationUpdate) => organizationApi.update(values),
    // The sidebar and the calendar read the same query, so they follow at once.
    onSuccess: (organization, values) => {
      queryClient.setQueryData(ORGANIZATION_KEY, organization);
      // The timezone decides which appointments "today" and each calendar window hold.
      if (values.timezone) {
        queryClient.invalidateQueries({ queryKey: ["appointments"] });
      }
    },
  });
}
