export type TextSize = "default" | "large" | "larger";

// Every size in the UI is rem, so scaling the root font size scales the whole app.
export const TEXT_SIZES: Record<TextSize, { label: string; percent: number }> =
  {
    default: { label: "Default", percent: 100 },
    large: { label: "Large", percent: 112.5 },
    larger: { label: "Larger", percent: 125 },
  };
