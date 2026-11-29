import type { Dentition } from "@/features/treatment/lib/dentition";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface Props {
  value: Dentition;
  onChange: (dentition: Dentition) => void;
}

// Sits directly above the odontogram. Switching redraws the chart from the same
// loaded model — the patient, the saved plan and the visit in progress don't move.
export function DentitionSwitch({ value, onChange }: Props) {
  return (
    <Tabs
      value={value}
      onValueChange={(v) => onChange(v as Dentition)}
      className="w-fit gap-0 self-start"
    >
      <TabsList aria-label="Dentition" className="h-9 bg-bg-light/80 p-0.5 backdrop-blur-md">
        <TabsTrigger value="permanent" className="h-full px-3 text-sm">
          Permanent
        </TabsTrigger>
        <TabsTrigger value="primary" className="h-full px-3 text-sm">
          Primary
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );
}
