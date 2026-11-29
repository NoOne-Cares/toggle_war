import { z, ZodTypeAny } from "zod";
import { LabTreatmentType } from "@/generated/tenant-client";
import { toothCodeSchema } from "@/lib/tooth";

// =====================================================================
// Lab case specifications — the "smart form".
//
// Single source of truth for which fields a doctor fills in for each lab
// treatment type, their options, and which are required, taken from the
// Dental Lab Case – Doctor Selection Guide (sections 3–9). Both halves of
// the feature are derived from the one FIELDS_BY_TREATMENT table below:
//   - getFormSchema() → GET /lab/form-schema, so the frontend renders the
//     form from the backend instead of keeping its own copy of these lists;
//   - validateSpecifications() → run by lab.service.ts before every write
//     of LabCase.specifications (stored as JSONB).
// Change a list or a required flag here and both stay in sync.
//
// Stored values are the snake_case `value`s, never the display labels.
// A select with allowOther also accepts "other", in which case the
// companion `<key>Other` free-text field becomes required — how the guide's
// "Other (enter)" / "(specify)" options are represented.
// =====================================================================

export interface SelectOption {
  value: string;
  label: string;
}

interface BaseField {
  key: string;
  label: string;
  required: boolean;
  help?: string;
}

export type FieldDef =
  | (BaseField & { type: "select"; options: SelectOption[]; allowOther?: boolean })
  | (BaseField & { type: "multiselect"; options: SelectOption[] })
  | (BaseField & {
      type: "number";
      unit: string;
      min: number;
      max: number;
      integer?: boolean;
      suggestions?: number[];
    })
  | (BaseField & { type: "text" })
  | (BaseField & { type: "boolean" })
  | (BaseField & { type: "shade" })
  | (BaseField & { type: "teeth" })
  | (BaseField & { type: "implantPlan" });

function opts(...pairs: [string, string][]): SelectOption[] {
  return pairs.map(([value, label]) => ({ value, label }));
}

// ---------------------------------------------------------------------
// Option lists (guide sections 3–7)
// ---------------------------------------------------------------------

const ARCH_ONE = opts(["upper", "Upper"], ["lower", "Lower"]);
const ARCH_ANY = opts(["upper", "Upper"], ["lower", "Lower"], ["both", "Both"]);

const FIXED_MATERIALS = opts(
  ["monolithic_zirconia", "Monolithic zirconia"],
  ["layered_zirconia", "Layered zirconia (zirconia + porcelain)"],
  ["pfm_base_metal", "PFM - base metal (Ni-Cr / Co-Cr)"],
  ["pfm_noble", "PFM - noble / semi-precious"],
  ["lithium_disilicate", "Lithium disilicate (e.max)"],
  ["full_cast_metal", "Full cast metal"],
  ["resin_pmma", "Resin / PMMA"],
  ["feldspathic_porcelain", "Feldspathic porcelain"],
);

const VENEER_MATERIALS = opts(
  ["lithium_disilicate", "Lithium disilicate (e.max)"],
  ["feldspathic_porcelain", "Feldspathic porcelain"],
  ["composite", "Lab-made composite"],
);

const TEETH_MATERIALS = opts(["acrylic", "Acrylic"], ["nano_hybrid_composite", "Nano-hybrid composite"], ["porcelain", "Porcelain"]);

const TOOTH_MOULDS = opts(
  ["square", "Square"],
  ["ovoid", "Ovoid"],
  ["tapering", "Tapering"],
  ["square_ovoid", "Square-ovoid"],
  ["square_tapering", "Square-tapering"],
);

const GUM_SHADES = opts(["light_pink", "Light pink"], ["medium_pink", "Medium pink"], ["dark_pink", "Dark pink"]);

export const MATERIALS_SENT = opts(
  ["impression", "Impression"],
  ["working_model", "Working model / master cast"],
  ["opposing_arch", "Opposing arch impression / model"],
  ["bite_registration", "Bite registration"],
  ["bite_rim", "Bite rim (wax)"],
  ["face_bow", "Face-bow record"],
  ["custom_tray", "Custom tray"],
  ["existing_prosthesis", "Existing denture / crown"],
  ["diagnostic_wax_up", "Diagnostic wax-up"],
  ["mock_up_photos", "Mock-up / photos"],
  ["xray_cbct", "X-ray / CBCT"],
  ["digital_files", "Digital files"],
  ["articulated_models", "Articulator-mounted models"],
  ["lab_prescription", "Lab prescription"],
  ["photos", "Photos"],
  ["old_prosthesis", "Old prosthesis"],
  ["implant_components", "Implant components"],
);

export const IMPRESSION_MATERIALS = opts(
  ["pvs", "Polyvinyl siloxane (PVS)"],
  ["polyether", "Polyether"],
  ["alginate", "Alginate"],
  ["zoe", "Zinc oxide eugenol (edentulous)"],
  ["digital_scan", "Digital scan (STL)"],
);

// Shade (guide 7.1)
export const SHADE_SYSTEMS = opts(
  ["vita_classic", "VITA Classic"],
  ["vita_3d_master", "VITA 3D-Master"],
  ["bleach", "Bleach (Chromascop)"],
  ["custom", "Custom (photo with shade tab; describe in notes)"],
  ["match_adjacent", "Match adjacent tooth"],
  ["photo_attached", "Photo attached"],
);
const VITA_CLASSIC_SHADES = [
  "A1", "A2", "A3", "A3.5", "A4", "B1", "B2", "B3", "B4", "C1", "C2", "C3", "C4", "D2", "D3", "D4",
];
const BLEACH_SHADES = ["BL1", "BL2", "BL3", "BL4"];
// Lightness 0-5, hue M/L/R, chroma 1-3 in half steps (e.g. 2M2, 2L1.5, 3R2.5).
const VITA_3D_MASTER_REGEX = /^[0-5][MLR](1|1\.5|2|2\.5|3)$/;
const SHADE_TAKEN_BY = ["dentist", "lab", "photo"] as const;

// ---------------------------------------------------------------------
// Field groups (guide sections 3–6)
// ---------------------------------------------------------------------

const shadeField = (key = "shade", label = "Shade", required = true): FieldDef => ({
  key,
  label,
  type: "shade",
  required,
});

// 3.1 Crown, bridge, inlay/onlay
const CROWN_FIELDS: FieldDef[] = [
  { key: "material", label: "Material", type: "select", required: true, options: FIXED_MATERIALS },
  shadeField(),
  {
    key: "stumpShade",
    label: "Stump / die shade",
    type: "select",
    required: false,
    options: opts(
      ["natural", "Natural"],
      ["discoloured", "Discoloured / dark"],
      ...Array.from({ length: 9 }, (_, i) => [`nd${i + 1}`, `ND${i + 1} (Ivoclar natural die)`] as [string, string]),
    ),
  },
  {
    key: "marginDesign",
    label: "Margin design",
    type: "select",
    required: true,
    options: opts(
      ["chamfer", "Chamfer"],
      ["deep_chamfer", "Deep chamfer"],
      ["shoulder", "Shoulder"],
      ["rounded_shoulder", "Rounded shoulder"],
      ["shoulder_bevel", "Shoulder with bevel"],
      ["feather_edge", "Feather-edge"],
    ),
  },
  {
    key: "marginPosition",
    label: "Margin position",
    type: "select",
    required: false,
    options: opts(["supragingival", "Supragingival"], ["equigingival", "Equigingival"], ["subgingival", "Subgingival"]),
  },
  {
    key: "occlusalSurface",
    label: "Occlusal surface (PFM)",
    type: "select",
    required: false,
    options: opts(
      ["full_porcelain", "Full porcelain coverage"],
      ["metal_occlusal", "Metal occlusal"],
      ["metal_lingual", "Metal lingual / palatal"],
    ),
  },
  {
    key: "contacts",
    label: "Interproximal contacts",
    type: "select",
    required: false,
    options: opts(["light", "Light"], ["normal", "Normal"], ["firm", "Firm"]),
  },
  {
    key: "occlusion",
    label: "Occlusion",
    type: "select",
    required: false,
    options: opts(["full_contact", "In full contact"], ["slight_clearance", "Slight clearance"], ["out_of_occlusion", "Out of occlusion"]),
  },
  {
    key: "surfaceFinish",
    label: "Surface finish",
    type: "select",
    required: false,
    options: opts(["natural_glaze", "Natural glaze"], ["high_polish", "High polish"], ["stain_characterisation", "Stain / characterisation (photo attached)"]),
  },
  {
    key: "ceramicMargin",
    label: "Gingival / ceramic margin (PFM only)",
    type: "select",
    required: false,
    options: opts(["metal_collar", "Metal collar"], ["porcelain_shoulder", "Porcelain shoulder margin"]),
  },
  {
    key: "tryInStage",
    label: "Try-in stage",
    type: "select",
    required: false,
    options: opts(["none", "None (direct finish)"], ["framework", "Framework / coping try-in"], ["bisque", "Bisque (biscuit) try-in"]),
  },
];

const PONTIC_DESIGN: FieldDef = {
  key: "ponticDesign",
  label: "Pontic design",
  type: "select",
  required: true,
  options: opts(
    ["modified_ridge_lap", "Modified ridge lap"],
    ["ridge_lap", "Ridge lap"],
    ["ovate", "Ovate"],
    ["sanitary", "Sanitary (hygienic)"],
    ["conical", "Conical"],
  ),
};

// 3.2 Bridge only (additional)
const BRIDGE_FIELDS: FieldDef[] = [
  {
    key: "retainerType",
    label: "Retainer type",
    type: "select",
    required: true,
    options: opts(
      ["full_crown", "Full crown retainers"],
      ["inlay_onlay", "Inlay / onlay retainers"],
      ["resin_bonded", "Resin-bonded (Maryland) wing"],
      ["cantilever", "Cantilever"],
    ),
  },
  PONTIC_DESIGN,
  { key: "ponticSpanMm", label: "Pontic span", type: "number", unit: "mm", min: 0, max: 60, required: false },
  {
    key: "ponticShade",
    label: "Pontic shade",
    type: "select",
    required: false,
    allowOther: true,
    options: opts(["same_as_retainers", "Same as retainers"]),
    help: "Choose Other to specify a different shade.",
  },
];

// 3.3 Veneer
const VENEER_FIELDS: FieldDef[] = [
  { key: "material", label: "Material", type: "select", required: true, options: VENEER_MATERIALS },
  shadeField(),
  {
    key: "preparation",
    label: "Preparation",
    type: "select",
    required: true,
    options: opts(["no_prep", "No-prep"], ["minimal_prep", "Minimal prep"], ["conventional_prep", "Conventional prep"]),
  },
  {
    key: "facialReductionMm",
    label: "Facial reduction",
    type: "number",
    unit: "mm",
    min: 0,
    max: 2,
    suggestions: [0.3, 0.5, 0.7],
    required: false,
  },
  {
    key: "incisalEdge",
    label: "Incisal edge",
    type: "select",
    required: false,
    options: opts(["butt_joint", "Butt joint"], ["incisal_overlap", "Incisal overlap (1.0-2.0 mm)"], ["window", "Window (facial only)"]),
  },
  {
    key: "shapeSource",
    label: "Shape and length",
    type: "select",
    required: true,
    options: opts(["copy_existing", "Copy existing"], ["wax_up", "Per diagnostic wax-up / mock-up"], ["smile_design", "Per photo / smile design"]),
  },
  {
    key: "translucency",
    label: "Translucency",
    type: "select",
    required: false,
    options: opts(["low", "Low"], ["medium", "Medium"], ["high", "High"]),
  },
];

// 3.4 Post and core
const POST_CORE_FIELDS: FieldDef[] = [
  {
    key: "postType",
    label: "Type",
    type: "select",
    required: true,
    options: opts(
      ["cast_metal", "Cast metal (one piece)"],
      ["fibre_composite", "Fibre post + composite core"],
      ["zirconia", "Zirconia post and core"],
    ),
  },
  { key: "postLengthMm", label: "Post-space length", type: "number", unit: "mm", min: 0, max: 30, required: false },
  { key: "canalWidthMm", label: "Canal width", type: "number", unit: "mm", min: 0, max: 5, required: false },
  {
    key: "canal",
    label: "Canal",
    type: "select",
    required: false,
    allowOther: true,
    options: opts(["single", "Single"]),
    help: "Choose Other to specify multiple canals.",
  },
  {
    key: "pattern",
    label: "Pattern",
    type: "select",
    required: true,
    options: opts(["direct_resin_pattern", "Direct pattern (resin pattern sent)"], ["post_space_impression", "Impression of post space"]),
  },
];

const IMPLANT_DIAMETERS = [3.3, 3.5, 3.75, 4.0, 4.3, 5.0, 6.0];
const IMPLANT_LENGTHS = [6, 8, 10, 11.5, 13, 15];

// 4.1 Implant crown / bridge (additional to crown fields)
const IMPLANT_FIELDS: FieldDef[] = [
  {
    key: "implantSystem",
    label: "Implant system",
    type: "text",
    required: true,
    help: "Brand / system used for this implant.",
  },
  {
    key: "connection",
    label: "Connection",
    type: "select",
    required: true,
    allowOther: true,
    options: opts(["internal_hex", "Internal hex"], ["external_hex", "External hex"], ["conical", "Conical (Morse taper)"]),
  },
  {
    key: "platform",
    label: "Platform",
    type: "select",
    required: true,
    options: opts(["narrow", "Narrow"], ["regular", "Regular"], ["wide", "Wide"]),
  },
  {
    key: "implantDiameterMm",
    label: "Implant diameter",
    type: "number",
    unit: "mm",
    min: 2,
    max: 8,
    suggestions: IMPLANT_DIAMETERS,
    required: true,
  },
  {
    key: "implantLengthMm",
    label: "Implant length",
    type: "number",
    unit: "mm",
    min: 4,
    max: 25,
    suggestions: IMPLANT_LENGTHS,
    required: false,
  },
  {
    key: "impressionLevel",
    label: "Impression level",
    type: "select",
    required: true,
    options: opts(["implant_level", "Implant level (transfer coping)"], ["abutment_level", "Abutment level"]),
  },
  {
    key: "impressionTechnique",
    label: "Impression technique",
    type: "select",
    required: true,
    options: opts(["open_tray", "Open tray (pick-up)"], ["closed_tray", "Closed tray (snap-on)"], ["scan_body", "Digital scan body"]),
  },
  {
    key: "abutment",
    label: "Abutment",
    type: "select",
    required: true,
    options: opts(
      ["stock", "Stock abutment"],
      ["custom_titanium", "Custom abutment - titanium"],
      ["custom_zirconia", "Custom abutment - zirconia"],
      ["ti_base", "Ti-base (hybrid abutment)"],
      ["multi_unit", "Multi-unit abutment"],
      ["temporary", "Temporary abutment"],
    ),
  },
  {
    key: "retention",
    label: "Retention",
    type: "select",
    required: true,
    options: opts(["screw_retained", "Screw-retained"], ["cement_retained", "Cement-retained"]),
  },
  {
    key: "screwAccess",
    label: "Screw access hole (screw-retained)",
    type: "select",
    required: false,
    options: opts(["occlusal", "Occlusal"], ["palatal_lingual", "Palatal / lingual"], ["lab_to_decide", "Lab to decide"]),
  },
  {
    key: "abutmentAngulationDeg",
    label: "Abutment angulation",
    type: "number",
    unit: "degrees",
    min: 0,
    max: 45,
    suggestions: [0, 15, 17, 25, 30],
    required: false,
  },
  {
    key: "gingivalHeightMm",
    label: "Gingival (collar) height",
    type: "number",
    unit: "mm",
    min: 0,
    max: 10,
    suggestions: [1, 2, 3, 4, 5, 6],
    required: false,
  },
  {
    key: "emergenceProfile",
    label: "Emergence profile",
    type: "select",
    required: false,
    options: opts(["standard", "Standard"], ["custom", "Custom (from healing abutment / scan)"]),
  },
  {
    key: "restorativeSpaceMm",
    label: "Restorative (inter-arch) space",
    type: "number",
    unit: "mm",
    min: 0,
    max: 30,
    required: false,
    help: "Measured from soft tissue / platform to opposing tooth. The lab confirms the minimum for the chosen design.",
  },
  {
    key: "itemsIncluded",
    label: "Items included with case",
    type: "multiselect",
    required: false,
    options: opts(
      ["implant_analog", "Implant analog"],
      ["transfer_coping", "Transfer coping"],
      ["scan_body", "Scan body"],
      ["healing_abutment", "Healing abutment"],
      ["abutment_screw", "Abutment screw"],
      ["gingival_mask_model", "Master model with gingival mask"],
    ),
  },
];

const TEETH_DETAILS_FIELDS = (required: boolean): FieldDef[] => [
  { key: "teethMaterial", label: "Teeth material", type: "select", required, options: TEETH_MATERIALS },
  shadeField("toothShade", "Tooth shade", required),
  { key: "toothMould", label: "Tooth mould shape", type: "select", required, options: TOOTH_MOULDS },
  {
    key: "gumShade",
    label: "Gum shade",
    type: "select",
    required,
    allowOther: true,
    options: GUM_SHADES,
    help: "Choose Other for ethnic / pigmented and specify.",
  },
];

// 4.2 Implant-supported prosthesis
const IMPLANT_SUPPORTED_FIELDS: FieldDef[] = [
  { key: "arch", label: "Arch", type: "select", required: true, options: ARCH_ANY },
  {
    key: "numberOfImplants",
    label: "Number of implants",
    type: "number",
    unit: "count",
    min: 1,
    max: 12,
    integer: true,
    suggestions: [2, 3, 4, 5, 6, 8],
    required: true,
  },
  {
    key: "prosthesisType",
    label: "Prosthesis type",
    type: "select",
    required: true,
    options: opts(
      ["overdenture", "Overdenture (removable)"],
      ["bar_overdenture", "Bar-retained overdenture"],
      ["fixed_hybrid", "Fixed hybrid (metal-acrylic)"],
      ["fixed_full_arch_zirconia", "Fixed full-arch zirconia"],
      ["interim_fixed", "Interim fixed prosthesis"],
    ),
  },
  {
    key: "attachment",
    label: "Attachment (overdenture)",
    type: "select",
    required: false,
    allowOther: true,
    options: opts(["locator", "Locator"], ["ball", "Ball"], ["bar_clip", "Bar and clip"], ["magnet", "Magnet"]),
  },
  {
    key: "stage",
    label: "Stage",
    type: "select",
    required: true,
    options: opts(
      ["impression", "Impression / master model"],
      ["jaw_relation", "Jaw relation (bite record)"],
      ["teeth_setup_try_in", "Teeth set-up try-in"],
      ["framework_try_in", "Framework try-in"],
      ["final_processing", "Final processing"],
    ),
  },
  ...TEETH_DETAILS_FIELDS(false),
  {
    key: "reinforcement",
    label: "Reinforcement",
    type: "select",
    required: false,
    options: opts(["metal_framework", "Metal bar / framework"], ["fibre", "Fibre reinforcement"], ["none", "None"]),
  },
];

// 5.1 Complete denture
const COMPLETE_DENTURE_FIELDS: FieldDef[] = [
  { key: "arch", label: "Arch", type: "select", required: true, options: ARCH_ANY },
  {
    key: "stage",
    label: "Stage sent to lab",
    type: "select",
    required: true,
    options: opts(
      ["primary_impression", "Primary impression (make custom tray)"],
      ["master_impression", "Master impression / bite rim"],
      ["jaw_relation", "Jaw relation record"],
      ["wax_try_in", "Wax try-in (teeth set-up)"],
      ["final_processing", "Final processing / finishing"],
      ["repair_adjust", "Repair / adjust"],
    ),
  },
  {
    key: "dentureType",
    label: "Denture type",
    type: "select",
    required: true,
    options: opts(
      ["conventional", "Conventional"],
      ["immediate", "Immediate"],
      ["overdenture", "Overdenture"],
      ["duplicate", "Duplicate (copy) denture"],
      ["interim", "Interim"],
    ),
  },
  {
    key: "dentureBase",
    label: "Denture base",
    type: "select",
    required: true,
    options: opts(
      ["heat_cure_acrylic", "Heat-cure acrylic"],
      ["injection_moulded", "Injection-moulded acrylic"],
      ["flexible", "Flexible base"],
      ["digital", "3D-printed / milled (digital)"],
    ),
  },
  ...TEETH_DETAILS_FIELDS(true),
  {
    key: "toothSize",
    label: "Tooth size",
    type: "select",
    required: false,
    options: opts(["small", "Small"], ["medium", "Medium"], ["large", "Large"], ["by_measurement", "By measurement"]),
  },
  {
    key: "anteriorWidthMm",
    label: "Width of 6 anterior teeth",
    type: "number",
    unit: "mm",
    min: 20,
    max: 80,
    required: false,
    help: "Measured along the canine lines on the bite rim.",
  },
  { key: "mouldBrandCode", label: "Mould / brand code", type: "text", required: false },
  {
    key: "posteriorTeeth",
    label: "Posterior teeth",
    type: "select",
    required: false,
    options: opts(
      ["anatomic", "Anatomic (30 deg cusps)"],
      ["semi_anatomic", "Semi-anatomic (20 deg cusps)"],
      ["non_anatomic", "Non-anatomic (0 deg, monoplane)"],
    ),
  },
  {
    key: "occlusalScheme",
    label: "Occlusal scheme",
    type: "select",
    required: false,
    options: opts(["balanced", "Balanced"], ["lingualised", "Lingualised"], ["monoplane", "Monoplane"]),
  },
  {
    key: "biteRimMarkings",
    label: "Bite rim markings",
    type: "multiselect",
    required: false,
    options: opts(
      ["midline", "Midline marked"],
      ["canine_lines", "Canine lines marked"],
      ["high_lip_line", "High lip line marked"],
      ["low_lip_line", "Low lip line marked"],
      ["occlusal_plane", "Occlusal plane set"],
    ),
  },
  {
    key: "freewaySpaceMm",
    label: "Freeway space",
    type: "number",
    unit: "mm",
    min: 0,
    max: 10,
    required: false,
    help: "About 2-4 mm is the usual clinical range.",
  },
  {
    key: "reinforcement",
    label: "Reinforcement",
    type: "select",
    required: false,
    options: opts(["none", "None"], ["metal_mesh", "Metal mesh"], ["cast_metal_palate", "Cast metal palate"]),
  },
  { key: "existingDentureSent", label: "Existing denture sent", type: "boolean", required: false },
];

// 5.2 Partial denture — missing teeth to replace go in LabCase.toothNumbers.
const PARTIAL_DENTURE_FIELDS: FieldDef[] = [
  { key: "arch", label: "Arch", type: "select", required: true, options: ARCH_ONE },
  {
    key: "kennedyClass",
    label: "Kennedy class",
    type: "select",
    required: true,
    options: opts(["I", "Class I"], ["II", "Class II"], ["III", "Class III"], ["IV", "Class IV"]),
  },
  {
    key: "modificationSpaces",
    label: "Modification spaces",
    type: "number",
    unit: "count",
    min: 0,
    max: 4,
    integer: true,
    required: false,
  },
  {
    key: "dentureType",
    label: "Denture type",
    type: "select",
    required: true,
    options: opts(
      ["acrylic_interim", "Acrylic (interim)"],
      ["cast_metal", "Cast metal (Co-Cr) framework"],
      ["flexible", "Flexible (thermoplastic)"],
      ["metal_acrylic", "Metal + acrylic combination"],
    ),
  },
  { key: "claspedTeeth", label: "Clasped / abutment teeth", type: "teeth", required: false },
  {
    key: "majorConnectorUpper",
    label: "Major connector (upper, metal)",
    type: "select",
    required: false,
    options: opts(
      ["palatal_plate", "Palatal plate"],
      ["ap_palatal_strap", "Anterior-posterior palatal strap"],
      ["horseshoe", "Horseshoe (U-shaped)"],
      ["lab_to_decide", "Lab to decide"],
    ),
  },
  {
    key: "majorConnectorLower",
    label: "Major connector (lower, metal)",
    type: "select",
    required: false,
    options: opts(
      ["lingual_bar", "Lingual bar"],
      ["lingual_plate", "Lingual plate"],
      ["sublingual_bar", "Sublingual bar"],
      ["lab_to_decide", "Lab to decide"],
    ),
  },
  {
    key: "claspType",
    label: "Clasp type",
    type: "select",
    required: false,
    options: opts(
      ["circumferential", "Circumferential"],
      ["rpi", "RPI"],
      ["bar", "Bar clasp"],
      ["precision_attachment", "Ball / precision attachment"],
      ["aesthetic", "Aesthetic (tooth-coloured) clasp"],
      ["lab_to_decide", "Lab to decide"],
    ),
  },
  {
    key: "restSeats",
    label: "Rest seats",
    type: "multiselect",
    required: false,
    options: opts(
      ["occlusal", "Occlusal"],
      ["cingulum", "Cingulum"],
      ["incisal", "Incisal"],
      ["prepared", "Prepared"],
      ["not_prepared", "Not prepared"],
    ),
  },
  {
    key: "designSource",
    label: "Design source",
    type: "select",
    required: false,
    options: opts(["lab_designs", "Lab designs framework"], ["dentist_design", "Dentist's design drawn / attached"]),
  },
  {
    key: "stage",
    label: "Stage",
    type: "select",
    required: true,
    options: opts(
      ["master_impression", "Master impression"],
      ["framework_try_in", "Framework try-in"],
      ["jaw_relation", "Jaw relation record"],
      ["teeth_setup_try_in", "Teeth set-up try-in"],
      ["final_processing", "Final processing"],
    ),
  },
  shadeField("toothShade", "Tooth shade", true),
  { key: "toothMould", label: "Tooth mould shape", type: "select", required: true, options: TOOTH_MOULDS },
  {
    key: "gumShade",
    label: "Gum shade",
    type: "select",
    required: true,
    allowOther: true,
    options: GUM_SHADES,
    help: "Choose Other for ethnic / pigmented and specify.",
  },
];

// 5.3 Repair, reline and rebase
const REPAIR_RELINE_FIELDS: FieldDef[] = [
  {
    key: "workType",
    label: "Work type",
    type: "select",
    required: true,
    options: opts(
      ["base_fracture_repair", "Base fracture repair"],
      ["add_tooth", "Add tooth to denture"],
      ["replace_broken_tooth", "Replace broken tooth"],
      ["clasp_repair", "Clasp repair / addition"],
      ["soldering", "Soldering / framework repair"],
      ["polish_refinish", "Polish / refinish"],
      ["hard_reline", "Hard reline"],
      ["soft_reline", "Soft reline"],
      ["rebase", "Rebase"],
      ["duplicate", "Duplicate"],
    ),
  },
  { key: "arch", label: "Arch", type: "select", required: true, options: ARCH_ANY },
  { key: "details", label: "Details / instructions", type: "text", required: false },
  {
    key: "relineImpression",
    label: "Reline impression",
    type: "select",
    required: false,
    options: opts(["inside_denture", "Impression taken inside denture"], ["chairside_jig", "Chair-side jig / index"]),
  },
  { key: "dentureSent", label: "Denture sent", type: "boolean", required: true },
  {
    key: "urgency",
    label: "Urgency",
    type: "select",
    required: false,
    options: opts(["normal", "Normal"], ["same_day", "Same day"], ["next_day", "Next day"]),
  },
];

// 6.1 Night guard / occlusal splint
const NIGHT_GUARD_FIELDS: FieldDef[] = [
  { key: "arch", label: "Arch", type: "select", required: true, options: ARCH_ONE },
  {
    key: "guardType",
    label: "Type",
    type: "select",
    required: true,
    options: opts(["hard_acrylic", "Hard acrylic"], ["soft_eva", "Soft (EVA)"], ["dual_laminate", "Dual-laminate (soft inner, hard outer)"]),
  },
  {
    key: "thicknessMm",
    label: "Thickness",
    type: "number",
    unit: "mm",
    min: 0.5,
    max: 5,
    suggestions: [1.5, 2.0, 3.0],
    required: true,
  },
  {
    key: "coverage",
    label: "Coverage",
    type: "select",
    required: false,
    options: opts(["full_arch", "Full arch"], ["partial_anterior", "Partial / anterior only"]),
  },
  {
    key: "occlusalDesign",
    label: "Occlusal design",
    type: "select",
    required: false,
    options: opts(["flat_plane", "Flat plane"], ["canine_guidance", "Flat plane with canine guidance (Michigan-type)"]),
  },
  {
    key: "colour",
    label: "Colour",
    type: "select",
    required: false,
    allowOther: true,
    options: opts(["clear", "Clear"]),
    help: "Choose Other to specify a colour.",
  },
  {
    key: "fabrication",
    label: "Fabrication",
    type: "select",
    required: false,
    options: opts(["vacuum_formed", "Vacuum-formed"], ["heat_cure", "Heat-cure"], ["digital", "3D-printed / milled"]),
  },
];

// 6.2 Retainer
const RETAINER_FIELDS: FieldDef[] = [
  {
    key: "retainerType",
    label: "Type",
    type: "select",
    required: true,
    options: opts(["hawley", "Hawley"], ["essix", "Vacuum-formed (Essix)"], ["fixed_lingual", "Fixed bonded lingual wire"]),
  },
  { key: "arch", label: "Arch", type: "select", required: true, options: ARCH_ANY },
  {
    key: "sheetThicknessMm",
    label: "Vacuum-formed sheet thickness (Essix)",
    type: "number",
    unit: "mm",
    min: 0.5,
    max: 3,
    suggestions: [0.75, 1.0, 1.5],
    required: false,
  },
  {
    key: "bowWireMm",
    label: "Hawley labial bow wire",
    type: "number",
    unit: "mm",
    min: 0.5,
    max: 1.5,
    suggestions: [0.7, 0.8, 0.9],
    required: false,
  },
  {
    key: "acrylicDesign",
    label: "Acrylic colour / design (Hawley)",
    type: "select",
    required: false,
    allowOther: true,
    options: opts(["clear", "Clear"]),
    help: "Choose Other to specify a colour, pattern or logo.",
  },
  {
    key: "fixedWire",
    label: "Fixed wire",
    type: "select",
    required: false,
    options: opts(["braided_0175", "Braided 0.0175 in"], ["rigid_030", "Rigid 0.030 in"]),
  },
  {
    key: "fixedWireSpan",
    label: "Fixed wire span",
    type: "select",
    required: false,
    options: opts(["3-3", "3-3 (canine to canine)"], ["4-4", "4-4"], ["5-5", "5-5"]),
  },
];

const RECORDS_SENT = opts(
  ["intraoral_scan", "Intra-oral scan (STL)"],
  ["impressions", "Impressions"],
  ["photos", "Photos"],
  ["radiographs_cbct", "Radiographs / CBCT"],
  ["approved_plan", "Approved treatment plan"],
);

// 6.3 Aligner
const ALIGNER_FIELDS: FieldDef[] = [
  { key: "arch", label: "Arch", type: "select", required: true, options: ARCH_ANY },
  {
    key: "caseType",
    label: "Case type",
    type: "select",
    required: true,
    options: opts(["new_case", "New case"], ["refinement", "Refinement"], ["replacement", "Replacement / lost aligner"]),
  },
  {
    key: "alignersPerArch",
    label: "Number of aligners in set (per arch)",
    type: "number",
    unit: "count",
    min: 1,
    max: 100,
    integer: true,
    required: true,
  },
  { key: "attachments", label: "Attachments", type: "boolean", required: false },
  { key: "ipr", label: "IPR (interproximal reduction)", type: "boolean", required: false },
  { key: "recordsSent", label: "Records sent", type: "multiselect", required: false, options: RECORDS_SENT },
];

// 6.4 Surgical guide — planned sites also go in LabCase.toothNumbers.
const SURGICAL_GUIDE_FIELDS: FieldDef[] = [
  {
    key: "support",
    label: "Support",
    type: "select",
    required: true,
    options: opts(["tooth", "Tooth-supported"], ["mucosa", "Mucosa-supported"], ["bone", "Bone-supported"], ["mixed", "Mixed"]),
  },
  {
    key: "guideType",
    label: "Guide type",
    type: "select",
    required: true,
    options: opts(["pilot_drill", "Pilot-drill only"], ["fully_guided", "Fully guided"]),
  },
  { key: "implantSystem", label: "Implant system / drill kit", type: "text", required: true },
  {
    key: "plannedImplants",
    label: "Planned implant per site (diameter × length, mm)",
    type: "implantPlan",
    required: true,
    help: "One entry per site, e.g. tooth 36: 4.3 × 10.",
  },
  { key: "sleeveSize", label: "Sleeve size", type: "text", required: false },
  {
    key: "fixationPins",
    label: "Fixation pins",
    type: "number",
    unit: "count",
    min: 0,
    max: 3,
    integer: true,
    required: false,
  },
  {
    key: "filesSent",
    label: "Files sent",
    type: "multiselect",
    required: false,
    options: opts(
      ["cbct_dicom", "CBCT (DICOM)"],
      ["intraoral_scan", "Intra-oral scan (STL)"],
      ["implant_plan_file", "Implant plan file"],
      ["impression_model", "Impression / model"],
      ["wax_up", "Diagnostic wax-up"],
    ),
  },
];

// 6.5 Temporary crown / bridge
const TEMPORARY_FIELDS: FieldDef[] = [
  {
    key: "material",
    label: "Material",
    type: "select",
    required: true,
    options: opts(["pmma_milled", "PMMA (milled)"], ["bis_acryl", "Bis-acryl"], ["acrylic_heat_cure", "Acrylic (heat-cure)"], ["printed_resin", "3D-printed resin"]),
  },
  {
    key: "madeFrom",
    label: "Made from",
    type: "select",
    required: false,
    options: opts(["prepared_model", "Model of prepared teeth"], ["wax_up", "Diagnostic wax-up"], ["copy_existing", "Copy of existing tooth"]),
  },
  shadeField(),
  {
    key: "expectedWear",
    label: "Expected wear",
    type: "select",
    required: false,
    options: opts(["up_to_2_weeks", "Up to 2 weeks"], ["1_3_months", "1-3 months"], ["3_12_months", "3-12 months"]),
  },
  {
    key: "reinforcement",
    label: "Reinforcement",
    type: "select",
    required: false,
    options: opts(["none", "None"], ["fibre", "Fibre reinforced (long span)"]),
  },
];

const OTHER_FIELDS: FieldDef[] = [
  { key: "description", label: "What should the lab make?", type: "text", required: true },
];

// How LabCase.toothNumbers applies per treatment — "required" with a
// minimum where the guide's "Tooth selection" column names specific teeth,
// "optional" for arch-level work.
interface TreatmentFormDef {
  label: string;
  teeth: { required: boolean; min: number; label: string };
  fields: FieldDef[];
}

const singleTooth = { required: true, min: 1, label: "Tooth" };
const archLevel = { required: false, min: 0, label: "Teeth involved (optional)" };

export const FORM_BY_TREATMENT: Record<LabTreatmentType, TreatmentFormDef> = {
  crown: { label: "Crown", teeth: singleTooth, fields: CROWN_FIELDS },
  bridge: {
    label: "Bridge",
    teeth: { required: true, min: 2, label: "Abutment teeth + pontic sites" },
    fields: [...CROWN_FIELDS, ...BRIDGE_FIELDS],
  },
  veneer: { label: "Veneer", teeth: { required: true, min: 1, label: "Teeth" }, fields: VENEER_FIELDS },
  inlay_onlay: { label: "Inlay / Onlay", teeth: singleTooth, fields: CROWN_FIELDS },
  post_core: { label: "Post and core", teeth: singleTooth, fields: POST_CORE_FIELDS },
  implant_crown: { label: "Implant crown", teeth: singleTooth, fields: [...CROWN_FIELDS, ...IMPLANT_FIELDS] },
  implant_bridge: {
    label: "Implant bridge",
    teeth: { required: true, min: 2, label: "Implant sites and pontics" },
    fields: [...CROWN_FIELDS, ...IMPLANT_FIELDS, { ...PONTIC_DESIGN, required: false }],
  },
  implant_supported: { label: "Implant-supported prosthesis", teeth: archLevel, fields: IMPLANT_SUPPORTED_FIELDS },
  complete_denture: { label: "Complete denture", teeth: archLevel, fields: COMPLETE_DENTURE_FIELDS },
  partial_denture: {
    label: "Partial denture",
    teeth: { required: true, min: 1, label: "Missing teeth to replace" },
    fields: PARTIAL_DENTURE_FIELDS,
  },
  night_guard: { label: "Night guard", teeth: archLevel, fields: NIGHT_GUARD_FIELDS },
  retainer: { label: "Retainer", teeth: archLevel, fields: RETAINER_FIELDS },
  aligner: { label: "Aligner", teeth: archLevel, fields: ALIGNER_FIELDS },
  surgical_guide: {
    label: "Surgical guide",
    teeth: { required: true, min: 1, label: "Implant sites" },
    fields: SURGICAL_GUIDE_FIELDS,
  },
  temporary: { label: "Temporary crown / bridge", teeth: { required: true, min: 1, label: "Teeth" }, fields: TEMPORARY_FIELDS },
  repair_reline: { label: "Repair / Relining", teeth: archLevel, fields: REPAIR_RELINE_FIELDS },
  other: { label: "Other", teeth: archLevel, fields: OTHER_FIELDS },
};

// ---------------------------------------------------------------------
// Validation — built from the same field definitions
// ---------------------------------------------------------------------

const shadeSchema = z
  .object({
    system: z.enum(SHADE_SYSTEMS.map((o) => o.value) as [string, ...string[]]),
    shade: z.string().trim().min(1).optional(),
    // Separate cervical / body / incisal shades instead of a single shade.
    zones: z
      .object({
        cervical: z.string().trim().min(1).optional(),
        body: z.string().trim().min(1).optional(),
        incisal: z.string().trim().min(1).optional(),
      })
      .strict()
      .optional(),
    takenBy: z.enum(SHADE_TAKEN_BY).optional(),
    notes: z.string().trim().min(1).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const isValidShade = (s: string) => {
      if (value.system === "vita_classic") return VITA_CLASSIC_SHADES.includes(s.toUpperCase());
      if (value.system === "bleach") return BLEACH_SHADES.includes(s.toUpperCase());
      if (value.system === "vita_3d_master") return VITA_3D_MASTER_REGEX.test(s.toUpperCase());
      return true;
    };

    if (["vita_classic", "vita_3d_master", "bleach"].includes(value.system)) {
      const zoneValues = Object.values(value.zones ?? {}).filter((v): v is string => Boolean(v));
      if (!value.shade && zoneValues.length === 0) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Select a shade (or cervical / body / incisal shades)", path: ["shade"] });
        return;
      }
      for (const [path, s] of [["shade", value.shade], ...Object.entries(value.zones ?? {}).map(([k, v]) => [`zones.${k}`, v])]) {
        if (s && !isValidShade(s)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: `"${s}" is not a valid ${value.system} shade`, path: [path as string] });
        }
      }
    }
    if (value.system === "custom" && !value.notes) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Describe the custom shade in notes", path: ["notes"] });
    }
  });

const implantPlanSchema = z
  .array(
    z
      .object({
        toothNumber: toothCodeSchema,
        diameterMm: z.number().min(2).max(8),
        lengthMm: z.number().min(4).max(25),
      })
      .strict(),
  )
  .min(1);

function valueSchema(field: FieldDef): ZodTypeAny {
  switch (field.type) {
    case "select": {
      const values = field.options.map((o) => o.value);
      return z.enum((field.allowOther ? [...values, "other"] : values) as [string, ...string[]]);
    }
    case "multiselect": {
      const list = z.array(z.enum(field.options.map((o) => o.value) as [string, ...string[]]));
      return field.required ? list.min(1) : list;
    }
    case "number": {
      let n = z.number().min(field.min).max(field.max);
      if (field.integer) n = n.int();
      return n;
    }
    case "text":
      return z.string().trim().min(1);
    case "boolean":
      return z.boolean();
    case "shade":
      return shadeSchema;
    case "teeth":
      return field.required ? z.array(toothCodeSchema).min(1) : z.array(toothCodeSchema);
    case "implantPlan":
      return implantPlanSchema;
  }
}

function buildSpecsSchema(fields: FieldDef[]) {
  const shape: Record<string, ZodTypeAny> = {};
  const otherKeys: string[] = [];
  for (const field of fields) {
    const schema = valueSchema(field);
    shape[field.key] = field.required ? schema : schema.optional();
    if (field.type === "select" && field.allowOther) {
      shape[`${field.key}Other`] = z.string().trim().min(1).optional();
      otherKeys.push(field.key);
    }
  }
  return z
    .object(shape)
    .strict()
    .superRefine((specs, ctx) => {
      for (const key of otherKeys) {
        if (specs[key] === "other" && !specs[`${key}Other`]) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Specify the value for "${key}" when Other is selected`, path: [`${key}Other`] });
        }
      }
    });
}

const SPECS_SCHEMA_BY_TREATMENT = Object.fromEntries(
  Object.entries(FORM_BY_TREATMENT).map(([type, def]) => [type, buildSpecsSchema(def.fields)]),
) as Record<LabTreatmentType, ReturnType<typeof buildSpecsSchema>>;

export type SpecsValidationResult =
  | { success: true; data: Record<string, unknown> }
  | { success: false; errors: Record<string, string[]> };

export function validateSpecifications(treatmentType: LabTreatmentType, specs: unknown): SpecsValidationResult {
  const result = SPECS_SCHEMA_BY_TREATMENT[treatmentType].safeParse(specs ?? {});
  if (result.success) return { success: true, data: result.data };

  const errors: Record<string, string[]> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join(".") || "(specifications)";
    (errors[key] ??= []).push(issue.message);
  }
  return { success: false, errors };
}

// GET /lab/form-schema — what the frontend renders the smart form from.
export function getFormSchema(treatmentType: LabTreatmentType) {
  const def = FORM_BY_TREATMENT[treatmentType];
  return {
    treatmentType,
    label: def.label,
    teeth: def.teeth,
    fields: def.fields,
    shade: {
      systems: SHADE_SYSTEMS,
      vitaClassic: VITA_CLASSIC_SHADES,
      bleach: BLEACH_SHADES,
      vita3dMasterPattern: VITA_3D_MASTER_REGEX.source,
      takenBy: SHADE_TAKEN_BY,
    },
    common: {
      materialsSent: MATERIALS_SENT,
      impressionMaterials: IMPRESSION_MATERIALS,
    },
  };
}

export function listTreatmentTypes() {
  return Object.entries(FORM_BY_TREATMENT).map(([value, def]) => ({ value, label: def.label }));
}
