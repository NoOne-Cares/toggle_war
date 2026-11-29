import type { FC, SVGProps } from "react";

import BracesSvg from "@/assets/icons/braces.svg?react";
import CostSvg from "@/assets/icons/cost.svg?react";
import DentalCrownSvg from "@/assets/icons/dental-crown.svg?react";
import DentalScheduleSvg from "@/assets/icons/dental-schedule.svg?react";
import DentalSurgerySvg from "@/assets/icons/dental-surgery.svg?react";
import DentistChairSvg from "@/assets/icons/dentist-chair.svg?react";
import HygienicSvg from "@/assets/icons/hygienic.svg?react";
import ProsthesisSvg from "@/assets/icons/prosthesis.svg?react";
import TeethSvg from "@/assets/icons/teeth.svg?react";
import ToothDrillSvg from "@/assets/icons/tooth-drill.svg?react";

type IconProps = SVGProps<SVGSVGElement>;

// The dental set is drawn in hairlines, for large artwork. A stroke in the same colour
// gives the lines enough weight to sit beside Lucide icons at interface sizes; any
// stroke width a caller passes (meant for Lucide's 24-unit grid) is ignored.
const weighted = (Svg: FC<IconProps>, name: string) => {
  const Icon = (props: IconProps) => (
    <Svg
      aria-hidden
      stroke="currentColor"
      strokeLinejoin="round"
      {...props}
      strokeWidth={8}
    />
  );
  Icon.displayName = name;
  return Icon;
};

export const DentalScheduleIcon = weighted(DentalScheduleSvg, "DentalScheduleIcon");
export const DentistChairIcon = weighted(DentistChairSvg, "DentistChairIcon");
export const DentalCrownIcon = weighted(DentalCrownSvg, "DentalCrownIcon");
export const DentalCostIcon = weighted(CostSvg, "DentalCostIcon");
export const ToothDrillIcon = weighted(ToothDrillSvg, "ToothDrillIcon");
export const TeethIcon = weighted(TeethSvg, "TeethIcon");
export const DentalSurgeryIcon = weighted(DentalSurgerySvg, "DentalSurgeryIcon");
export const ProsthesisIcon = weighted(ProsthesisSvg, "ProsthesisIcon");
export const HygienicIcon = weighted(HygienicSvg, "HygienicIcon");
export const BracesIcon = weighted(BracesSvg, "BracesIcon");

/** An EmptyMedia tile sized and tinted for a dental icon; give the icon `size-8`. */
export const DENTAL_EMPTY_MEDIA = "size-14 rounded-2xl bg-primary/10 text-primary";
