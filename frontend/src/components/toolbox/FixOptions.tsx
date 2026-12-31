import { useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { AddList } from "@/components/drawer/AddList";
import { SettingsColumns } from "@/components/drawer/SettingsColumns";
import { SettingsSection } from "@/components/drawer/SettingsSection";
import { KeepOriginalsToggle } from "@/components/KeepOriginalsToggle";
import { Button } from "@/components/ui/button";
import type { useDrawer } from "@/hooks/useDrawer";

const GROUPS = ["Cut and time", "Picture", "Sound", "File"] as const;

export type Fix<K extends string> = {
  key: K;
  label: string;
  group: (typeof GROUPS)[number];
  /** Said in the list of fixes to add. */
  description: string;
  /** Said on the closed section. */
  value: string;
  body: ReactNode;
};

/** A Toolbox drawer: the fixes in use, the list to add more from, and Keep originals. */
export function FixOptions<K extends string>({
  fixes,
  inUse,
  drawer,
  onAdd,
  onRemove,
  keepOriginal,
  onKeepOriginal,
}: {
  /** Every fix, in the page's order. */
  fixes: Fix<K>[];
  inUse: K[];
  drawer: ReturnType<typeof useDrawer>;
  onAdd: (key: K) => void;
  onRemove: (key: K) => void;
  keepOriginal: boolean;
  onKeepOriginal: (keep: boolean) => void;
}) {
  const [adding, setAdding] = useState(false);
  const rest = fixes.filter((f) => !inUse.includes(f.key));
  const listed = [...rest].sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group));

  if (adding) {
    return (
      <AddList
        noun="fix"
        items={listed}
        onBack={() => setAdding(false)}
        onAdd={(key) => {
          onAdd(key as K);
          drawer.sections.setOpen(key, true);
          setAdding(false);
        }}
      />
    );
  }

  return (
    <SettingsColumns>
      <>
        {fixes
          .filter((f) => inUse.includes(f.key))
          .map((f) => (
            <SettingsSection
              key={f.key}
              id={f.key}
              title={f.label}
              value={f.value}
              drawer={drawer}
              onRemove={() => onRemove(f.key)}
            >
              {f.body}
            </SettingsSection>
          ))}
        {rest.length > 0 && (
          <Button
            type="button"
            size="sm"
            onClick={() => setAdding(true)}
            className="justify-self-start pointer-coarse:h-11"
          >
            <Plus className="h-3.5 w-3.5" />
            Add fix
          </Button>
        )}
      </>
      <div className="rounded-lg border border-border/60 bg-px-elevated px-3 py-3">
        <KeepOriginalsToggle checked={keepOriginal} onChange={onKeepOriginal} />
      </div>
    </SettingsColumns>
  );
}
