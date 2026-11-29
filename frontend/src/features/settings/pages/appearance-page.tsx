import { Monitor, Moon, RotateCcw, Sun } from "lucide-react";

import {
  useTheme,
  type TextSize,
  type ThemePreference,
} from "@/components/theme-provider";
import { TEXT_SIZES } from "@/lib/appearance";
import {
  Section,
  SettingsGroup,
  SettingsRow,
} from "@/features/dashboard/components/page";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

const THEMES: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

// Visual preferences. They apply the moment they change and are remembered on
// this device.
export default function AppearancePage() {
  const {
    preference,
    setTheme,
    theme,
    textSize,
    setTextSize,
    reduceMotion,
    setReduceMotion,
    resetAppearance,
  } = useTheme();

  const isDefault =
    preference === "light" && textSize === "default" && !reduceMotion;

  return (
    <div className="flex flex-col gap-(--page-gap)">
      <Section title="Theme">
        <SettingsGroup>
          <SettingsRow
            label="Appearance"
            description={
              preference === "system"
                ? `Following your device. Currently ${theme}.`
                : "Choose a light or dark interface, or follow your device."
            }
          >
            <Tabs
              value={preference}
              onValueChange={(value) => setTheme(value as ThemePreference)}
              className="max-sm:w-full"
            >
              <TabsList className="max-sm:w-full" aria-label="Theme">
                {THEMES.map(({ value, label, icon: Icon }) => (
                  <TabsTrigger key={value} value={value} className="px-3.5">
                    <Icon />
                    {label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </SettingsRow>
        </SettingsGroup>
      </Section>

      <Section title="Display">
        <SettingsGroup>
          <SettingsRow
            label="Text size"
            description="Scales text and spacing across the whole app."
          >
            <Tabs
              value={textSize}
              onValueChange={(value) => setTextSize(value as TextSize)}
              className="max-sm:w-full"
            >
              <TabsList className="max-sm:w-full" aria-label="Text size">
                {(Object.keys(TEXT_SIZES) as TextSize[]).map((size) => (
                  <TabsTrigger key={size} value={size} className="px-3.5">
                    {TEXT_SIZES[size].label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </SettingsRow>

          <SettingsRow
            label="Reduce motion"
            description="Minimise animations and transitions."
          >
            <Switch
              checked={reduceMotion}
              onCheckedChange={setReduceMotion}
              aria-label="Reduce motion"
            />
          </SettingsRow>
        </SettingsGroup>
      </Section>

      <Section>
        <SettingsGroup>
          <SettingsRow
            label="Reset appearance"
            description="Return theme, text size and motion to their defaults."
          >
            <Button
              variant="outline"
              size="sm"
              onClick={resetAppearance}
              disabled={isDefault}
            >
              <RotateCcw />
              Reset
            </Button>
          </SettingsRow>
        </SettingsGroup>
      </Section>
    </div>
  );
}
