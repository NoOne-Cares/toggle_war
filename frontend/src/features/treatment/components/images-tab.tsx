import * as DialogPrimitive from "@radix-ui/react-dialog";
import { format, isToday, isYesterday } from "date-fns";
import { AnimatePresence, motion } from "framer-motion";
import {
  ChevronLeft,
  ChevronRight,
  ImageOff,
  ImageUp,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import { parseApiError } from "@/features/appointments/lib/api-error";
import { formatDate } from "@/features/patients/lib/format";
import type {
  ImageKind,
  TreatmentItemImage,
} from "@/features/treatment/api/treatment-api";
import {
  GroupCaption,
  LoadingState,
} from "@/features/treatment/components/inset-group";
import {
  imageDate,
  useDeleteImage,
  usePatientImages,
  useUploadImages,
  type HeldImage,
} from "@/features/treatment/hooks/use-images";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/utils/cn";

// The API's limits for one upload request.
const MAX_FILES = 10;
const MAX_BYTES = 15 * 1024 * 1024;

const KINDS: { value: ImageKind; label: string }[] = [
  { value: "photo", label: "Photo" },
  { value: "xray", label: "X-ray" },
  { value: "scan", label: "Scan" },
];

const kindLabel = (kind: TreatmentItemImage["kind"]) =>
  ({ xray: "X-ray", photo: "Photo", scan: "Scan", other: "Image" })[kind];

/** A treatment the images can be filed under. */
export type ImageHome = { id: string; label: string };

/** Files on their way up, shown as dimmed previews until the server has them. */
type Pending = { id: string; urls: string[] };

/** Files picked but not saved yet. */
type Staged = { id: string; file: File; url: string };

const dayKey = (iso: string) => format(new Date(iso), "yyyy-MM-dd");
const dayLabel = (iso: string) => {
  const date = new Date(iso);
  if (isToday(date)) return "Today";
  if (isYesterday(date)) return "Yesterday";
  return format(date, "EEE, d MMM yyyy");
};

/**
 * The chart panel's Images tab: add X-rays and photos at any point in the visit and
 * save them on their own, and every image the patient has, newest day first. The API
 * files each image under a treatment: with one recorded, Save uploads to it; before
 * any is, they're held on the visit and upload by themselves once one is.
 */
export function ImagesTab({
  patientId,
  homes,
  held,
  onHold,
  onRemoveHeld,
  readOnly,
  footer,
}: {
  patientId: string;
  /** Treatments to file uploads under, the default first. */
  homes: ImageHome[];
  /** Images picked before any treatment was recorded, waiting to upload. */
  held: HeldImage[];
  onHold: (files: File[], kind: ImageKind) => void;
  onRemoveHeld: (id: string) => void;
  readOnly?: boolean;
  /** Where the Save bar goes: pinned under the panel's scroller. */
  footer?: HTMLElement | null;
}) {
  const images = usePatientImages(patientId);
  const upload = useUploadImages(patientId);
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<ImageKind>("photo");
  const [dragging, setDragging] = useState(false);
  const [pending, setPending] = useState<Pending[]>([]);
  const [staged, setStaged] = useState<Staged[]>([]);
  // Previews are object URLs; let them go with the tab.
  const stagedRef = useRef(staged);
  useEffect(() => {
    stagedRef.current = staged;
  }, [staged]);
  useEffect(() => () => stagedRef.current.forEach((f) => URL.revokeObjectURL(f.url)), []);
  const [open, setOpen] = useState<{ day: string; index: number } | null>(null);

  // Uploads go to this visit's newest treatment (or the newest one planned earlier).
  const home = homes[0]?.id ?? null;
  const canUpload = !readOnly;

  /** Adds picked files to what Save will send. */
  const stage = (list: FileList | File[] | null) => {
    const files = [...(list ?? [])];
    if (input.current) input.current.value = "";
    if (files.length === 0) return;
    if (files.some((f) => !f.type.startsWith("image/"))) {
      toast.error("Only images can be uploaded.");
      return;
    }
    if (files.some((f) => f.size > MAX_BYTES)) {
      toast.error("Each image must be 15 MB or smaller.");
      return;
    }
    if (staged.length + files.length > MAX_FILES) {
      toast.error(`Up to ${MAX_FILES} images at a time.`);
      return;
    }
    setStaged((all) => [
      ...all,
      ...files.map((file) => ({ id: crypto.randomUUID(), file, url: URL.createObjectURL(file) })),
    ]);
  };

  const unstage = (id: string) =>
    setStaged((all) => {
      const gone = all.find((f) => f.id === id);
      if (gone) URL.revokeObjectURL(gone.url);
      return all.filter((f) => f.id !== id);
    });

  /** Sends what's staged, as the chosen type, to the chosen treatment. */
  const save = () => {
    const files = staged.map((f) => f.file);
    if (files.length === 0) return;
    staged.forEach((f) => URL.revokeObjectURL(f.url));
    setStaged([]);
    // No treatment yet: keep them with the visit until there is one.
    if (!home) {
      onHold(files, kind);
      toast.success(
        files.length === 1 ? "Image kept with this visit" : `${files.length} images kept with this visit`,
        { description: "They upload once a treatment is recorded." },
      );
      return;
    }
    const batch: Pending = {
      id: crypto.randomUUID(),
      urls: files.map((f) => URL.createObjectURL(f)),
    };
    setPending((all) => [batch, ...all]);
    const done = () => {
      batch.urls.forEach((u) => URL.revokeObjectURL(u));
      setPending((all) => all.filter((b) => b.id !== batch.id));
    };
    upload.mutate(
      { itemId: home, files, kind },
      {
        onSuccess: () => {
          done();
          toast.success(
            files.length === 1
              ? "Image uploaded"
              : `${files.length} images uploaded`,
          );
        },
        onError: (error) => {
          done();
          toast.error(
            parseApiError(error, "Couldn't upload. Try again.").message,
          );
        },
      },
    );
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (canUpload) stage(e.dataTransfer.files);
  };

  // Newest day first; within a day, newest first.
  const days: { key: string; label: string; images: TreatmentItemImage[] }[] =
    [];
  for (const image of images.data ?? []) {
    const key = dayKey(imageDate(image));
    const last = days.at(-1);
    if (last?.key === key) last.images.push(image);
    else days.push({ key, label: dayLabel(imageDate(image)), images: [image] });
  }
  const openImages = days.find((d) => d.key === open?.day)?.images ?? [];
  const total = images.data?.length ?? 0;

  return (
    <div className="flex flex-col gap-6">
      {readOnly ? null : (
        <section aria-label="Upload images" className="flex flex-col gap-3">
          <GroupCaption>Upload</GroupCaption>
          <>
            <div className="flex flex-wrap items-center gap-2 px-1">
              <div
                role="radiogroup"
                aria-label="Image type"
                className="inline-flex rounded-lg bg-contrast-higher/[0.06] p-0.5"
              >
                {KINDS.map((k) => {
                  const selected = kind === k.value;
                  return (
                    <button
                      key={k.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setKind(k.value)}
                      className={cn(
                        "relative h-7 rounded-md px-3 text-xs font-medium outline-none transition-colors duration-150",
                        selected
                          ? "text-contrast-higher"
                          : "text-contrast-medium hover:text-contrast-higher",
                        "focus-visible:shadow-[0_0_0_0.125rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.45)]",
                      )}
                    >
                      {selected ? (
                        <motion.span
                          layoutId="image-kind"
                          className="absolute inset-0 rounded-md bg-bg-light shadow-[0_0_0_0.0625rem_var(--color-border),0_0.0625rem_0.125rem_hsl(0_0%_0%/0.08)] dark:bg-contrast-higher/[0.16] dark:shadow-none"
                          transition={{
                            type: "spring",
                            bounce: 0,
                            duration: 0.3,
                          }}
                        />
                      ) : null}
                      <span className="relative">{k.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <input
              ref={input}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => stage(e.target.files)}
            />
            <button
              type="button"
              disabled={!canUpload}
              onClick={() => input.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={cn(
                "group flex flex-col items-center justify-center gap-2 rounded-xl px-4 py-7 text-center outline-none",
                "border-[0.09375rem] border-dashed",
                "transition-[background-color,border-color,transform] duration-200 ease-apple active:scale-[0.99]",
                "focus-visible:border-primary disabled:cursor-not-allowed disabled:opacity-55",
                dragging
                  ? "border-primary bg-primary/[0.06]"
                  : "border-border hover:border-contrast-low hover:bg-contrast-higher/[0.025]",
              )}
            >
              <span
                className={cn(
                  "grid size-11 place-items-center rounded-full bg-primary/10 text-primary transition-transform duration-200 ease-apple",
                  dragging ? "scale-110" : "group-hover:scale-105",
                )}
              >
                <ImageUp className="size-5" />
              </span>
              <span className="text-sm font-medium text-contrast-higher">
                {dragging ? "Drop to add" : "Add X-rays or photos"}
              </span>
              <span className="text-xs text-contrast-medium">
                Tap to choose, or drag images here · up to {MAX_FILES}, 15 MB
                each
              </span>
            </button>

            {staged.length ? (
              <ul
                className="grid grid-cols-3 gap-1.5 @min-[26rem]:grid-cols-4"
                aria-label="Ready to save"
              >
                {staged.map((image) => (
                  <li
                    key={image.id}
                    className="relative aspect-square overflow-hidden rounded-lg bg-contrast-higher/[0.06] animate-in fade-in-0 zoom-in-95 duration-200"
                  >
                    <img src={image.url} alt={image.file.name} className="size-full object-cover" />
                    <button
                      type="button"
                      onClick={() => unstage(image.id)}
                      aria-label={`Remove ${image.file.name}`}
                      className="absolute top-1 right-1 grid size-6 place-items-center rounded-full bg-black/55 text-white backdrop-blur-sm outline-none transition-[background-color,transform] duration-150 hover:bg-black/70 active:scale-90 focus-visible:shadow-[0_0_0_0.125rem_white]"
                    >
                      <X className="size-3.5" strokeWidth={2.4} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        </section>
      )}

      {readOnly
        ? null
        : (() => {
            const bar = (
              <div className="flex flex-col gap-2">
                <p className="truncate text-xs leading-snug text-contrast-medium">
                  {staged.length === 0
                    ? "Add images, then save them."
                    : `${staged.length} ${staged.length === 1 ? "image" : "images"} · ${
                        KINDS.find((k) => k.value === kind)?.label ?? "Photo"
                      }${home ? "" : " · kept until a treatment is recorded"}`}
                </p>
                <Button
                  type="button"
                  size="lg"
                  disabled={staged.length === 0}
                  onClick={save}
                  className="ml-auto rounded-lg px-5 transition-[background-color,transform,opacity] duration-100 ease-apple active:scale-[0.97]"
                >
                  Save
                </Button>
              </div>
            );
            return footer ? createPortal(bar, footer) : bar;
          })()}

      <section aria-label="Saved images" className="flex flex-col gap-3">
        <GroupCaption
          trailing={
            total ? (
              <span className="rounded-full bg-contrast-higher/[0.07] px-1.5 text-2xs font-medium tabular-nums text-contrast-medium">
                {total}
              </span>
            ) : null
          }
        >
          All images
        </GroupCaption>

        {held.length ? (
          <div className="flex flex-col gap-2">
            <p className="px-1 text-xs font-medium text-contrast-medium">
              This visit
              <span className="ml-1.5 tabular-nums text-contrast-low">{held.length}</span>
            </p>
            <ul className="grid grid-cols-3 gap-1.5 @min-[26rem]:grid-cols-4" aria-label="Waiting to upload">
              {held.map((image) => (
                <li
                  key={image.id}
                  className="relative aspect-square overflow-hidden rounded-lg bg-contrast-higher/[0.06]"
                >
                  <img src={image.url} alt={image.file.name} className="size-full object-cover" />
                  {image.kind !== "photo" ? (
                    <span className="absolute bottom-1 left-1 rounded-md bg-black/55 px-1.5 py-0.5 text-2xs font-semibold text-white uppercase backdrop-blur-sm">
                      {kindLabel(image.kind)}
                    </span>
                  ) : null}
                  {readOnly ? null : (
                    <button
                      type="button"
                      onClick={() => onRemoveHeld(image.id)}
                      aria-label={`Remove ${image.file.name}`}
                      className="absolute top-1 right-1 grid size-6 place-items-center rounded-full bg-black/55 text-white backdrop-blur-sm outline-none transition-[background-color,transform] duration-150 hover:bg-black/70 active:scale-90 focus-visible:shadow-[0_0_0_0.125rem_white]"
                    >
                      <X className="size-3.5" strokeWidth={2.4} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <p className="px-1 text-xs text-contrast-medium">
              Saved with this visit's treatment as soon as you record one.
            </p>
          </div>
        ) : null}

        {pending.length ? (
          <ul
            className="grid grid-cols-3 gap-1.5 @min-[26rem]:grid-cols-4"
            aria-label="Uploading"
          >
            {pending.flatMap((batch) =>
              batch.urls.map((url) => (
                <li
                  key={url}
                  className="relative aspect-square overflow-hidden rounded-lg bg-contrast-higher/[0.06]"
                >
                  <img
                    src={url}
                    alt=""
                    className="size-full object-cover opacity-50"
                  />
                  <span className="absolute inset-0 grid place-items-center">
                    <Spinner className="size-5" />
                  </span>
                </li>
              )),
            )}
          </ul>
        ) : null}

        {images.isLoading ? (
          <LoadingState label="Loading images" />
        ) : images.isError ? (
          <button
            type="button"
            onClick={() => images.refetch()}
            className="px-3 text-left text-sm text-primary outline-none hover:underline"
          >
            Couldn't load images. Try again
          </button>
        ) : days.length === 0 && pending.length === 0 && held.length === 0 ? (
          <p className="px-3 text-sm text-contrast-medium">
            No images for this patient yet.
          </p>
        ) : (
          <div className="flex flex-col gap-5">
            {days.map((day) => (
              <div key={day.key} className="flex flex-col gap-2">
                <p className="px-1 text-xs font-medium text-contrast-medium">
                  {day.label}
                  <span className="ml-1.5 tabular-nums text-contrast-low">
                    {day.images.length}
                  </span>
                </p>
                <ul className="grid grid-cols-3 gap-1.5 @min-[26rem]:grid-cols-4">
                  {day.images.map((image, index) => (
                    <li key={image.id}>
                      <button
                        type="button"
                        onClick={() => setOpen({ day: day.key, index })}
                        aria-label={`Open ${image.caption ?? `${kindLabel(image.kind)} ${index + 1}`}`}
                        className="group relative block aspect-square w-full overflow-hidden rounded-lg bg-contrast-higher/[0.06] outline-none transition-transform duration-150 ease-apple active:scale-[0.97] focus-visible:shadow-[0_0_0_0.1875rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.45)]"
                      >
                        <img
                          src={image.url}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="size-full object-cover transition-transform duration-300 ease-apple group-hover:scale-[1.03]"
                        />
                        {image.kind !== "photo" ? (
                          <span className="absolute bottom-1 left-1 rounded-md bg-black/55 px-1.5 py-0.5 text-2xs font-semibold text-white uppercase backdrop-blur-sm">
                            {kindLabel(image.kind)}
                          </span>
                        ) : null}
                      </button>
                      {/* When it was taken, or uploaded if that isn't known. */}
                      <time
                        dateTime={imageDate(image)}
                        className="mt-1 block truncate px-0.5 text-[0.625rem] leading-tight tabular-nums text-contrast-medium"
                      >
                        {format(new Date(imageDate(image)), "d MMM yyyy, h:mm a")}
                      </time>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      <ImageViewer
        patientId={patientId}
        images={openImages}
        index={open?.index ?? 0}
        onIndex={(index) => setOpen((o) => (o ? { ...o, index } : o))}
        open={open !== null}
        onClose={() => setOpen(null)}
      />
    </div>
  );
}

// ---- Viewer -------------------------------------------------------------------------

/** One image, large, on a dark backdrop. Arrow keys, the side buttons or a swipe step through. */
function ImageViewer({
  patientId,
  images,
  index,
  onIndex,
  open,
  onClose,
}: {
  patientId: string;
  images: TreatmentItemImage[];
  index: number;
  onIndex: (index: number) => void;
  open: boolean;
  onClose: () => void;
}) {
  const remove = useDeleteImage(patientId);
  const [confirming, setConfirming] = useState(false);
  const [direction, setDirection] = useState(0);
  const image = images[index];
  const [failedId, setFailedId] = useState<string | null>(null);

  const go = (step: number) => {
    const next = index + step;
    if (next < 0 || next >= images.length) return;
    setDirection(step);
    setConfirming(false);
    onIndex(next);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // The last image of a visit was deleted: nothing left to show.
  useEffect(() => {
    if (open && images.length === 0) onClose();
  }, [open, images.length, onClose]);

  const del = () => {
    if (!image) return;
    if (!confirming) {
      setConfirming(true);
      return;
    }
    remove.mutate(image, {
      onSuccess: () => {
        setConfirming(false);
        toast.success("Image deleted");
        if (index >= images.length - 1 && index > 0) onIndex(index - 1);
      },
      onError: (error) =>
        toast.error(parseApiError(error, "Couldn't delete the image.").message),
    });
  };

  const details = image
    ? [
        kindLabel(image.kind),
        image.stage
          ? image.stage[0].toUpperCase() + image.stage.slice(1)
          : null,
        formatDate(image.takenAt ?? image.uploadedAt),
        image.uploadedBy
          ? `by ${image.uploadedBy.firstName} ${image.uploadedBy.lastName}`
          : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  const control =
    "grid size-10 place-items-center rounded-full bg-white/12 text-white outline-none backdrop-blur-md transition-[background-color,transform,opacity] duration-150 ease-apple hover:bg-white/20 active:scale-90 focus-visible:shadow-[0_0_0_0.1875rem_rgb(255_255_255/0.5)] disabled:pointer-events-none disabled:opacity-0";

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/88 backdrop-blur-sm data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 duration-300" />
        <DialogPrimitive.Content
          className="fixed inset-0 z-50 flex flex-col outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 duration-300 [animation-timing-function:var(--ease-apple)]"
          aria-describedby={undefined}
        >
          <header className="flex items-center gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-3 text-white sm:px-6">
            <div className="min-w-0 flex-1">
              <DialogPrimitive.Title className="truncate text-sm font-semibold">
                {image?.caption || kindLabel(image?.kind ?? "photo")}
              </DialogPrimitive.Title>
              <p className="truncate text-xs text-white/65">
                {details}
                {images.length > 1 ? ` · ${index + 1} of ${images.length}` : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={del}
              disabled={remove.isPending}
              className={cn(
                "flex h-10 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium outline-none backdrop-blur-md transition-[background-color,transform] duration-150 ease-apple active:scale-95 focus-visible:shadow-[0_0_0_0.1875rem_rgb(255_255_255/0.5)]",
                confirming
                  ? "bg-error text-white hover:bg-error-dark"
                  : "bg-white/12 text-white hover:bg-white/20",
              )}
            >
              <Trash2 className="size-4" />
              {confirming ? (
                "Delete image?"
              ) : (
                <span className="max-sm:sr-only">Delete</span>
              )}
            </button>
            <DialogPrimitive.Close className={control} aria-label="Close">
              <X className="size-5" />
            </DialogPrimitive.Close>
          </header>

          <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden px-2 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-20">
            <AnimatePresence
              initial={false}
              custom={direction}
              mode="popLayout"
            >
              {image ? (
                <motion.div
                  key={image.id}
                  custom={direction}
                  className="flex size-full items-center justify-center"
                  initial={{ opacity: 0, x: direction * 60 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: direction * -60 }}
                  transition={{ type: "spring", bounce: 0, duration: 0.35 }}
                  drag={images.length > 1 ? "x" : false}
                  dragConstraints={{ left: 0, right: 0 }}
                  dragElastic={0.35}
                  onDragEnd={(_, info) => {
                    // A flick or a long enough drag moves on, in the direction it went.
                    const swipe = info.offset.x + info.velocity.x * 0.2;
                    if (swipe < -80) go(1);
                    else if (swipe > 80) go(-1);
                  }}
                >
                  {failedId === image.id ? (
                    <div className="flex flex-col items-center gap-2 text-white/70">
                      <ImageOff className="size-8" />
                      <p className="text-sm">This image couldn't be loaded.</p>
                    </div>
                  ) : (
                    <img
                      src={image.url}
                      alt={image.caption ?? kindLabel(image.kind)}
                      draggable={false}
                      onError={() => setFailedId(image.id)}
                      className="max-h-full max-w-full rounded-lg object-contain shadow-2xl select-none"
                    />
                  )}
                </motion.div>
              ) : null}
            </AnimatePresence>

            <button
              type="button"
              aria-label="Previous image"
              onClick={() => go(-1)}
              disabled={index === 0}
              className={cn(
                control,
                "absolute top-1/2 left-3 -translate-y-1/2 max-sm:hidden sm:left-6",
              )}
            >
              <ChevronLeft className="size-5" />
            </button>
            <button
              type="button"
              aria-label="Next image"
              onClick={() => go(1)}
              disabled={index >= images.length - 1}
              className={cn(
                control,
                "absolute top-1/2 right-3 -translate-y-1/2 max-sm:hidden sm:right-6",
              )}
            >
              <ChevronRight className="size-5" />
            </button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
