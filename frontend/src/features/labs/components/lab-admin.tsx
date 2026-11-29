import { useMemo, useState } from "react";
import { Building2, ChevronRight, Plus } from "lucide-react";
import { toast } from "sonner";

import { parseApiError } from "@/features/appointments/lib/api-error";
import { formatMoney } from "@/features/patients/lib/format";
import {
  LAB_TREATMENT_TYPES,
  labsApi,
  type Lab,
  type LabItem,
  type LabTreatmentType,
} from "@/features/labs/api/labs-api";
import { useLabDirectory, useLabItems, useRefreshLabs } from "@/features/labs/hooks/use-labs";
import { treatmentTypeLabel } from "@/features/labs/lib/labs";
import {
  GroupCaption,
  InsetGroup,
  LoadingState,
  RowIcon,
} from "@/features/treatment/components/inset-group";

import { PhoneInput } from "@/components/phone-input";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/utils/cn";

/** A tappable settings row: title, detail, and a chevron that says it opens. */
function OpenRow({
  title,
  detail,
  trailing,
  muted,
  onClick,
}: {
  title: string;
  detail?: string;
  trailing?: React.ReactNode;
  muted?: boolean;
  onClick: () => void;
}) {
  return (
    <li className="relative">
      <button
        type="button"
        onClick={onClick}
        className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left outline-none transition-[background-color] duration-100 ease-apple hover:bg-contrast-higher/[0.03] focus-visible:bg-contrast-higher/[0.05] active:bg-contrast-higher/[0.07]"
      >
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate text-sm", muted && "text-contrast-medium")}>{title}</span>
          {detail ? <span className="block truncate text-xs text-contrast-medium">{detail}</span> : null}
        </span>
        {trailing}
        <ChevronRight aria-hidden className="size-4 shrink-0 text-contrast-low" />
      </button>
    </li>
  );
}

// --- Catalog --------------------------------------------------------------------------------

/**
 * The clinic's lab items by treatment type. A base price is the least a case may
 * charge (per unit); items are never deleted, only turned off.
 */
export function LabCatalog() {
  const items = useLabItems(true);
  const [editing, setEditing] = useState<LabItem | "new" | null>(null);
  const groups = useMemo(() => {
    const map = new Map<LabTreatmentType, LabItem[]>();
    for (const item of items.data ?? []) map.set(item.treatmentType, [...(map.get(item.treatmentType) ?? []), item]);
    return LAB_TREATMENT_TYPES.filter((t) => map.has(t)).map((t) => [t, map.get(t) as LabItem[]] as const);
  }, [items.data]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-contrast-medium">
          What doctors can order. A base price is the least a case can charge for it.
        </p>
        <Button size="sm" onClick={() => setEditing("new")}>
          <Plus /> Add item
        </Button>
      </div>
      {items.isLoading ? (
        <LoadingState label="Loading the catalog" />
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {groups.map(([type, list]) => (
            <section key={type} aria-label={treatmentTypeLabel(type)}>
              <GroupCaption>{treatmentTypeLabel(type)}</GroupCaption>
              <InsetGroup>
                {list.map((item) => (
                  <OpenRow
                    key={item.id}
                    title={item.name}
                    detail={item.isActive ? undefined : "Turned off"}
                    muted={!item.isActive}
                    onClick={() => setEditing(item)}
                    trailing={
                      <span className="text-sm tabular-nums text-contrast-medium">
                        {item.basePrice != null ? formatMoney(item.basePrice) : "No price"}
                      </span>
                    }
                  />
                ))}
              </InsetGroup>
            </section>
          ))}
        </div>
      )}
      <ItemDialog item={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function ItemDialog({ item, onClose }: { item: LabItem | "new" | null; onClose: () => void }) {
  return (
    <Dialog open={item !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[32rem]">
        {item !== null ? <ItemForm key={item === "new" ? "new" : item.id} item={item} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

const ITEM_ROW = "relative flex items-center gap-3 px-3 py-1.5 first:pt-3 last:pb-3";
// One width for every field, so their edges line up down the column.
const ITEM_WIDTH = "w-[64%] shrink-0 sm:w-72";
const ITEM_CONTROL = `h-9 ${ITEM_WIDTH}`;

function ItemForm({ item, onClose }: { item: LabItem | "new"; onClose: () => void }) {
  const refresh = useRefreshLabs();
  const existing = item === "new" ? null : item;
  const [type, setType] = useState<LabTreatmentType>(existing?.treatmentType ?? "crown");
  const [name, setName] = useState(existing?.name ?? "");
  const [price, setPrice] = useState(existing?.basePrice != null ? String(Number(existing.basePrice)) : "");
  const [active, setActive] = useState(existing?.isActive ?? true);
  const [saving, setSaving] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const basePrice = price.trim() === "" ? null : Number(price);
      if (existing) {
        await labsApi.updateItem(existing.id, { treatmentType: type, name: name.trim(), basePrice, isActive: active });
      } else {
        await labsApi.createItem({
          treatmentType: type,
          name: name.trim(),
          ...(basePrice ? { basePrice } : {}),
        });
      }
      await refresh();
      toast.success(existing ? "Item saved" : "Item added");
      onClose();
    } catch (err) {
      toast.error(parseApiError(err, "Couldn't save the item.").message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{existing ? "Lab item" : "New lab item"}</DialogTitle>
        <DialogDescription>Shown to doctors when they order lab work.</DialogDescription>
      </DialogHeader>
      <div>
        <InsetGroup className="[&>li+li]:before:hidden">
          <li className={ITEM_ROW}>
            <label htmlFor="item-name" className="min-w-0 flex-1 truncate text-sm">
              Name
            </label>
            <Input
              id="item-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Zirconia crown"
              autoComplete="off"
              className={ITEM_CONTROL}
            />
          </li>
          <li className={ITEM_ROW}>
            <span className="min-w-0 flex-1 truncate text-sm">Type</span>
            <Select value={type} onValueChange={(v) => setType(v as LabTreatmentType)}>
              <SelectTrigger aria-label="Type" className={cn(ITEM_CONTROL, "pl-3")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="end">
                {LAB_TREATMENT_TYPES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {treatmentTypeLabel(t)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </li>
          <li className={ITEM_ROW}>
            <label htmlFor="item-price" className="min-w-0 flex-1 truncate text-sm">
              Base price
            </label>
            <div className={cn(ITEM_CONTROL, "relative")}>
              <span
                aria-hidden
                className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-contrast-medium"
              >
                ₹
              </span>
              <Input
                id="item-price"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0"
                value={price}
                onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ""))}
                className="pl-7 tabular-nums"
              />
            </div>
          </li>
          {existing ? (
            <li className={ITEM_ROW}>
              <label htmlFor="item-active" className="min-w-0 flex-1 truncate text-sm">
                Offered to doctors
              </label>
              <Switch id="item-active" checked={active} onCheckedChange={setActive} />
            </li>
          ) : null}
        </InsetGroup>
        <p className="px-3 pt-1.5 text-xs text-contrast-medium">
          The base price is the least a case can charge. Leave it empty for no minimum.
        </p>
      </div>
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" disabled={!name.trim() || saving}>
          {saving ? <Spinner className="text-white" /> : null}
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}

// --- Labs -------------------------------------------------------------------------------------

/** The labs the clinic sends work to. */
export function LabDirectory() {
  const labs = useLabDirectory(true);
  const [editing, setEditing] = useState<Lab | "new" | null>(null);
  const list = labs.data ?? [];

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-contrast-medium">The labs you send work to.</p>
        <Button size="sm" onClick={() => setEditing("new")}>
          <Plus /> Add lab
        </Button>
      </div>
      {labs.isLoading ? (
        <LoadingState label="Loading labs" />
      ) : list.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl bg-contrast-higher/[0.035] px-6 py-10 text-center">
          <RowIcon color="var(--color-primary)">
            <Building2 />
          </RowIcon>
          <p className="text-base font-semibold tracking-[-0.01em]">No labs yet</p>
          <p className="max-w-72 text-sm text-contrast-medium">
            Add the labs you work with, so cases can be sent to them.
          </p>
        </div>
      ) : (
        // The theme's named widths are page sizes, so the cap is spelled out.
        <InsetGroup className="max-w-[42rem]">
          {list.map((lab) => (
            <OpenRow
              key={lab.id}
              title={lab.name}
              detail={[lab.contactPerson, lab.phone, lab.isActive ? null : "Turned off"].filter(Boolean).join(" · ")}
              muted={!lab.isActive}
              onClick={() => setEditing(lab)}
            />
          ))}
        </InsetGroup>
      )}
      <LabDialog lab={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function LabDialog({ lab, onClose }: { lab: Lab | "new" | null; onClose: () => void }) {
  return (
    <Dialog open={lab !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[32rem]">
        {lab !== null ? <LabForm key={lab === "new" ? "new" : lab.id} lab={lab} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

const LAB_FIELDS = [
  { key: "name", label: "Name", placeholder: "e.g. Smile Dental Lab" },
  { key: "contactPerson", label: "Contact", placeholder: "Who to ask for" },
  { key: "phone", label: "Phone", placeholder: "Phone number" },
  { key: "email", label: "Email", placeholder: "lab@example.com" },
] as const;

function LabForm({ lab, onClose }: { lab: Lab | "new"; onClose: () => void }) {
  const refresh = useRefreshLabs();
  const existing = lab === "new" ? null : lab;
  const [values, setValues] = useState({
    name: existing?.name ?? "",
    contactPerson: existing?.contactPerson ?? "",
    phone: existing?.phone ?? "",
    email: existing?.email ?? "",
    address: existing?.address ?? "",
    notes: existing?.notes ?? "",
  });
  const [active, setActive] = useState(existing?.isActive ?? true);
  // A number already on file is taken as it is; one typed here has to be a real number.
  const [phoneValid, setPhoneValid] = useState(true);
  const [saving, setSaving] = useState(false);
  const set = (key: keyof typeof values, v: string) => setValues((x) => ({ ...x, [key]: v }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!values.name.trim() || (values.phone && !phoneValid)) return;
    setSaving(true);
    // Empty fields are left out rather than sent blank (the email must be an address).
    const body = Object.fromEntries(
      Object.entries(values)
        .map(([k, v]) => [k, v.trim()])
        .filter(([, v]) => v),
    ) as typeof values;
    try {
      if (existing) await labsApi.updateLab(existing.id, { ...body, isActive: active });
      else await labsApi.createLab(body);
      await refresh();
      toast.success(existing ? "Lab saved" : "Lab added");
      onClose();
    } catch (err) {
      toast.error(parseApiError(err, "Couldn't save the lab.").message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{existing ? existing.name : "New lab"}</DialogTitle>
        <DialogDescription>Where lab cases are sent.</DialogDescription>
      </DialogHeader>
      <InsetGroup className="[&>li+li]:before:hidden">
        {LAB_FIELDS.map((f) => (
          <li key={f.key} className={cn(ITEM_ROW, f.key === "phone" && "items-start")}>
            <label
              htmlFor={`lab-${f.key}`}
              className={cn("min-w-0 flex-1 truncate text-sm", f.key === "phone" && "pt-2")}
            >
              {f.label}
            </label>
            {f.key === "phone" ? (
              <PhoneInput
                id="lab-phone"
                value={values.phone}
                onChange={(value, meta) => {
                  set("phone", value);
                  setPhoneValid(meta.isValid);
                }}
                defaultCountry="IN"
                placeholder={f.placeholder}
                className={ITEM_WIDTH}
              />
            ) : (
              <Input
                id={`lab-${f.key}`}
                type={f.key === "email" ? "email" : "text"}
                autoComplete="off"
                value={values[f.key]}
                onChange={(e) => set(f.key, e.target.value)}
                placeholder={f.placeholder}
                className={ITEM_CONTROL}
              />
            )}
          </li>
        ))}
        <li className={cn(ITEM_ROW, "items-start")}>
          <label htmlFor="lab-address" className="min-w-0 flex-1 truncate pt-2 text-sm">
            Address
          </label>
          <Textarea
            id="lab-address"
            placeholder="Street, city"
            value={values.address}
            onChange={(e) => set("address", e.target.value)}
            rows={2}
            className={cn(ITEM_WIDTH, "resize-none")}
          />
        </li>
        {existing ? (
          <li className={ITEM_ROW}>
            <label htmlFor="lab-active" className="min-w-0 flex-1 truncate text-sm">
              Taking cases
            </label>
            <Switch id="lab-active" checked={active} onCheckedChange={setActive} />
          </li>
        ) : null}
      </InsetGroup>
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={!values.name.trim() || (Boolean(values.phone) && !phoneValid) || saving}
        >
          {saving ? <Spinner className="text-white" /> : null}
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}
