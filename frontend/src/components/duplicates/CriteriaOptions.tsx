import { useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { AddList } from "@/components/drawer/AddList";
import { SettingsColumns } from "@/components/drawer/SettingsColumns";
import { SettingsSection } from "@/components/drawer/SettingsSection";
import { TapHint } from "@/components/TapHint";
import { Button } from "@/components/ui/button";
import type { useDrawer } from "@/hooks/useDrawer";
import { CRITERION_LABELS, criterionName, type CriterionFlag } from "@/lib/duplicateCriteria";

const CATEGORY_COLOR = { free: "var(--px-cat-1)", extraction: "var(--px-cat-2)" } as const;

export type CritDef<C> = {
  flag: keyof C & CriterionFlag;
  category: "free" | "extraction";
  summary?: (c: C) => string | null;
  /** The section's body (omit for a params-less criterion). */
  editor?: (c: C, onChange: (p: Partial<C>) => void) => ReactNode;
  hint: string;
};

/**
 * A Duplicates page's criteria in its Options drawer: a section for each one in use, and the list
 * to add more from. Every one is ANDed, and none can be added twice.
 */
export function CriteriaOptions<C>({
  defs,
  criteria,
  onChange,
  drawer,
  runLabel,
}: {
  defs: CritDef<C>[];
  criteria: C;
  onChange: (patch: Partial<C>) => void;
  drawer: Pick<ReturnType<typeof useDrawer>, "sections">;
  /** The page's own measure button, which some criteria need pressed first. */
  runLabel: string;
}) {
  const [adding, setAdding] = useState(false);
  const active = defs.filter((d) => criteria[d.flag]);
  const inactive = defs.filter((d) => !criteria[d.flag]);

  if (adding) {
    return (
      <AddList
        noun="criterion"
        items={inactive.map((d) => ({
          key: d.flag,
          label: CRITERION_LABELS[d.flag],
          description: d.hint,
          group: d.category === "free" ? "Ready now" : `Needs ${runLabel} first`,
        }))}
        onAdd={(key) => {
          onChange({ [key]: true } as Partial<C>);
          if (defs.find((d) => d.flag === key)?.editor) drawer.sections.setOpen(key, true);
          setAdding(false);
        }}
        onBack={() => setAdding(false)}
      />
    );
  }

  const section = (def: CritDef<C>) => {
    const title = criterionName(def.flag, criteria as object);
    const body = (
      <SettingsSection
        id={def.flag}
        title={title}
        value={def.summary?.(criteria) ?? ""}
        drawer={drawer}
        onRemove={() => onChange({ [def.flag]: false } as Partial<C>)}
      >
        {def.editor && (
          <>
            <p className="text-2xs text-muted-foreground">{def.hint}</p>
            {def.editor(criteria, onChange)}
          </>
        )}
      </SettingsSection>
    );
    const mark = (
      <div
        className="min-w-0 rounded-lg"
        style={{ borderLeft: `3px solid ${CATEGORY_COLOR[def.category]}` }}
        title={def.editor ? undefined : def.hint}
      >
        {body}
      </div>
    );
    // With nothing to open, the hint is the row's own.
    return def.editor ? (
      <div key={def.flag}>{mark}</div>
    ) : (
      <TapHint key={def.flag} content={def.hint}>
        {mark}
      </TapHint>
    );
  };

  return (
    <div className="space-y-2">
      <SettingsColumns>
        {[
          active.filter((d) => d.category === "free").map(section),
          active.filter((d) => d.category === "extraction").map(section),
        ]}
      </SettingsColumns>
      {inactive.length > 0 && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setAdding(true)}
          className="pointer-coarse:h-11"
        >
          <Plus className="h-3.5 w-3.5" />
          Add criterion
        </Button>
      )}
    </div>
  );
}
