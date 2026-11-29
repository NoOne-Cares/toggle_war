import { Inbox } from "lucide-react";

import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Page, SettingsGroup } from "@/features/dashboard/components/page";

interface PagePlaceholderProps {
  title: string;
}

const views = [
  { value: "all", label: "All" },
  { value: "recent", label: "Recent" },
  { value: "archived", label: "Archived" },
];

// Stand-in for sections that haven't been built yet: real page chrome, a
// segmented view switcher, and an empty state.
export function PagePlaceholder({ title }: PagePlaceholderProps) {
  return (
    <Page title={title} description="Nothing to show here just yet.">
      <Tabs defaultValue="all">
        <TabsList>
          {views.map((view) => (
            <TabsTrigger key={view.value} value={view.value}>
              {view.label}
            </TabsTrigger>
          ))}
        </TabsList>

        {views.map((view) => (
          <TabsContent key={view.value} value={view.value}>
            <SettingsGroup>
              <Empty className="py-16">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Inbox strokeWidth={1.6} />
                  </EmptyMedia>
                  <EmptyTitle>No items</EmptyTitle>
                  <EmptyDescription>
                    {view.label === "All"
                      ? `Items added to ${title.toLowerCase()} will appear here.`
                      : `${view.label} items in ${title.toLowerCase()} will appear here.`}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            </SettingsGroup>
          </TabsContent>
        ))}
      </Tabs>
    </Page>
  );
}
