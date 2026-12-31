import { Combine } from "lucide-react";
import { MergeTab } from "@/components/splice/MergeTab";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageTitle } from "@/components/PageTitle";

// The tab list shows once there is a second tool.
const TOOLS = [{ value: "merge", label: "Merge", icon: Combine, Tool: MergeTab }];

export function Splice() {
  return (
    <div className="p-4 md:p-8 space-y-4">
      <div>
        <PageTitle>Splice</PageTitle>
        <p className="text-sm text-muted-foreground mt-1">
          Join videos into one file. More splice tools will land here as tabs.
        </p>
      </div>
      <Tabs defaultValue="merge">
        {TOOLS.length > 1 && (
          <TabsList className="self-start">
            {TOOLS.map(({ value, label, icon: Icon }) => (
              <TabsTrigger key={value} value={value}>
                <Icon className="h-3.5 w-3.5 mr-1.5" />
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        )}
        {TOOLS.map(({ value, Tool }) => (
          <TabsContent
            key={value}
            value={value}
            forceMount
            className="mt-4 data-[state=inactive]:hidden"
          >
            <Tool />
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
