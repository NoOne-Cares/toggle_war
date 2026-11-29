import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  profileApi,
  type ProfileUpdate,
  type DoctorProfileUpdate,
  type Profile,
} from "@/features/profile/api/profile-api";
import { useAppDispatch } from "@/store/hooks";
import { setCredentials } from "@/store/slices/auth-slice";

export const PROFILE_KEY = ["me"] as const;

export function useProfile() {
  return useQuery({
    queryKey: PROFILE_KEY,
    queryFn: profileApi.get,
    staleTime: 30_000,
  });
}

/** Which request of a save failed: the name/phone one, or the doctor-details one. */
export type SaveStep = "basic" | "doctor";
export const stepOf = (error: unknown) =>
  (error as { profileStep?: SaveStep } | null)?.profileStep;

function withStep<T>(step: SaveStep, request: Promise<T>) {
  return request.catch((error: unknown) => {
    throw Object.assign(error as object, { profileStep: step });
  });
}

export type SaveProfileInput = {
  userId: string;
  /** Present only when a name/phone field changed. */
  basic?: ProfileUpdate;
  /** Present only when a doctor field changed (and the user is a doctor). */
  doctor?: DoctorProfileUpdate;
};

/**
 * Saves the signed-in user's own profile. Each successful step is applied to the
 * cache and the auth store straight away, so the sidebar, menus and every page
 * show the new details immediately, even if a later step fails.
 */
export function useSaveProfile() {
  const queryClient = useQueryClient();
  const dispatch = useAppDispatch();

  const apply = (profile: Profile) => {
    queryClient.setQueryData(PROFILE_KEY, profile);
    dispatch(setCredentials({ user: profile }));
  };

  return useMutation({
    mutationFn: async ({ userId, basic, doctor }: SaveProfileInput) => {
      let latest: Profile | undefined;
      if (basic) {
        latest = await withStep("basic", profileApi.update(basic));
        apply(latest);
      }
      if (doctor) {
        latest = await withStep(
          "doctor",
          profileApi.updateDoctor(userId, doctor),
        );
        apply(latest);
      }
      return latest;
    },
    onSuccess: () => {
      // Names appear in the admin's users table as well.
      queryClient.invalidateQueries({ queryKey: ["users"] });
    },
    onError: () => {
      // Re-sync with the server: part of the save may have gone through.
      queryClient.invalidateQueries({ queryKey: PROFILE_KEY });
    },
  });
}

/** Shared by the photo actions: apply the returned user everywhere at once. */
function useApplyProfile() {
  const queryClient = useQueryClient();
  const dispatch = useAppDispatch();
  return (profile: Profile) => {
    queryClient.setQueryData(PROFILE_KEY, profile);
    dispatch(setCredentials({ user: profile }));
  };
}

export function useUploadPhoto() {
  const apply = useApplyProfile();
  return useMutation({
    mutationFn: (image: Blob) => profileApi.updatePhoto(image),
    onSuccess: apply,
  });
}
