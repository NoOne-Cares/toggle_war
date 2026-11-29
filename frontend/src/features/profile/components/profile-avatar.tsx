import { useEffect, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { isAxiosError } from "axios";
import { toast } from "sonner";

import type { Profile } from "@/features/profile/api/profile-api";
import { useUploadPhoto } from "@/features/profile/hooks/use-profile";
import { getApiErrorMessage } from "@/features/auth/lib/session";
import { AVATAR_ACCEPT, squareImage, validateAvatarFile } from "@/lib/image";

import { ActivityIndicator } from "@/components/ui/activity-indicator";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

interface ProfileAvatarProps {
  profile: Profile;
  initials: string;
}

// What PATCH /users/me can answer to a photo upload, in plain words.
function photoErrorMessage(error: unknown) {
  if (isAxiosError(error)) {
    if (!error.response) {
      return "Can't reach the server. Check your connection and try again.";
    }
    switch (error.response.status) {
      case 402:
        return "Your clinic has run out of storage, so the photo couldn't be saved. Ask an administrator to upgrade the plan.";
      case 503:
        return "Photo uploads aren't available right now. Please try again later.";
      case 400:
        return getApiErrorMessage(error, "That image couldn't be used.");
    }
  }
  return getApiErrorMessage(error, "Couldn't upload your photo. Try again.");
}

// The user's photo, with a camera button to choose a new one. The chosen image
// is cropped square and shown straight away while it uploads.
export function ProfileAvatar({ profile, initials }: ProfileAvatarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const upload = useUploadPhoto();
  const busy = upload.isPending;

  // Free the temporary preview once it is no longer shown.
  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  const onFile = async (file: File) => {
    const problem = validateAvatarFile(file);
    if (problem) {
      toast.error(problem);
      return;
    }
    try {
      const image = await squareImage(file);
      setPreview(URL.createObjectURL(image));
      await upload.mutateAsync(image);
      toast.success("Profile photo updated");
    } catch (error) {
      // Our own image errors are plain Errors; API errors come from axios.
      toast.error(
        error instanceof Error && !isAxiosError(error)
          ? error.message
          : photoErrorMessage(error),
      );
    } finally {
      setPreview(null); // fall back to the saved photo (or the initials)
    }
  };

  const src = preview ?? profile.photoUrl ?? undefined;

  return (
    <div className="relative shrink-0">
      <Avatar className="size-16 sm:size-20">
        {src ? <AvatarImage src={src} alt="" className="object-cover" /> : null}
        <AvatarFallback className="text-lead font-semibold">
          {initials}
        </AvatarFallback>
      </Avatar>

      {busy ? (
        <div
          aria-hidden
          className="absolute inset-0 grid place-items-center rounded-full bg-bg-light/70"
        >
          <ActivityIndicator className="size-5" label="Uploading photo" />
        </div>
      ) : null}

      <button
        type="button"
        aria-label="Change profile photo"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        className="absolute -right-1 -bottom-1 grid size-8 place-items-center rounded-full bg-bg-light text-contrast-higher shadow-[0_0_0_0.0625rem_var(--color-border),0_0.0625rem_0.1875rem_hsl(0_0%_0%/0.12)] outline-none transition-[background-color,box-shadow] duration-150 ease-apple hover:bg-bg focus-visible:shadow-[0_0_0_0.1875rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.4)] disabled:opacity-50 dark:bg-bg-lighter"
      >
        <Camera className="size-4" strokeWidth={1.9} />
      </button>

      <input
        ref={inputRef}
        type="file"
        accept={AVATAR_ACCEPT.join(",")}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        data-testid="photo-file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ""; // let the same file be chosen again later
          if (file) void onFile(file);
        }}
      />
    </div>
  );
}
