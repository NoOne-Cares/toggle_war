import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { parseApiError } from "@/features/appointments/lib/api-error";

import {
  treatmentApi,
  type ImageKind,
  type TreatmentItemImage,
} from "@/features/treatment/api/treatment-api";

const imagesKey = (patientId: string) => ["treatment", "images", patientId] as const;

/** When an image was taken: the date given on upload, or else the upload itself. */
export const imageDate = (image: TreatmentItemImage) => image.takenAt ?? image.uploadedAt;

/**
 * Every image the patient has, across all their treatment plans
 * (GET /treatment-plans/{id}/images), newest first.
 */
export function usePatientImages(patientId: string) {
  return useQuery({
    queryKey: imagesKey(patientId),
    enabled: Boolean(patientId),
    staleTime: 30_000,
    queryFn: async () => {
      const plans = await treatmentApi.plans(patientId);
      const lists = await Promise.all(
        plans.filter((p) => p.status !== "cancelled").map((p) => treatmentApi.planImages(p.id)),
      );
      return lists.flat().sort((a, b) => imageDate(b).localeCompare(imageDate(a)));
    },
  });
}

/** Uploads images to one plan item (the API files every image under a treatment). */
export function useUploadImages(patientId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ itemId, files, kind }: { itemId: string; files: File[]; kind?: ImageKind }) =>
      treatmentApi.uploadImages(itemId, files, kind),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: imagesKey(patientId) }),
  });
}

export function useDeleteImage(patientId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (image: TreatmentItemImage) =>
      treatmentApi.deleteImage(image.treatmentPlanItemId, image.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: imagesKey(patientId) }),
  });
}

/** An image picked while the visit has no treatment yet, held until it does. */
export type HeldImage = { id: string; file: File; kind: ImageKind; url: string };

/**
 * Images picked before any treatment is recorded. The API keeps every image with a
 * treatment, so these wait on the visit and upload by themselves to `homeId` as soon
 * as one exists. The page owns this, so they survive switching tabs.
 */
export function useHeldImages(patientId: string, homeId: string | null) {
  const upload = useUploadImages(patientId);
  const [held, setHeld] = useState<HeldImage[]>([]);
  const sending = useRef(false);

  const hold = (files: File[], kind: ImageKind) =>
    setHeld((all) => [
      ...all,
      ...files.map((file) => ({ id: crypto.randomUUID(), file, kind, url: URL.createObjectURL(file) })),
    ]);
  const release = (ids: string[]) =>
    setHeld((all) => {
      for (const image of all) if (ids.includes(image.id)) URL.revokeObjectURL(image.url);
      return all.filter((image) => !ids.includes(image.id));
    });

  useEffect(() => {
    if (!homeId || held.length === 0 || sending.current) return;
    sending.current = true;
    const batch = held;
    // One request per type, since the type applies to every file in a request.
    const kinds = [...new Set(batch.map((i) => i.kind))];
    Promise.all(
      kinds.map((kind) => {
        const group = batch.filter((i) => i.kind === kind);
        // Each type lets go once it's up, so a retry never sends it twice.
        return upload
          .mutateAsync({ itemId: homeId, files: group.map((i) => i.file), kind })
          .then(() => release(group.map((i) => i.id)));
      }),
    )
      .then(() => {
        sending.current = false;
        // Look again: anything picked while these were sending goes next.
        setHeld((all) => [...all]);
        toast.success(batch.length === 1 ? "Image uploaded" : `${batch.length} images uploaded`);
      })
      .catch((error) => {
        sending.current = false;
        toast.error(parseApiError(error, "Couldn't upload the images.").message, {
          description: "They're kept here and will try again with the next change.",
        });
      });
    // `upload` is a fresh object each render; homeId and the held list are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [homeId, held]);

  // Previews are object URLs; let them go with the page.
  const latest = useRef(held);
  useEffect(() => {
    latest.current = held;
  }, [held]);
  useEffect(() => () => latest.current.forEach((i) => URL.revokeObjectURL(i.url)), []);

  return { held, hold, remove: (id: string) => release([id]) };
}
