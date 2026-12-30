import { useState } from "react";
import { ArrowLeft, Plus } from "lucide-react";
import { ToolbarSearch } from "@/components/DataToolbar";
import { SectionHeader } from "@/components/SectionHeader";
import { Button } from "@/components/ui/button";

export type AddItem = { key: string; label: string; description: string; group?: string };

/**
 * What can be added to a drawer (fixes, criteria), shown in place of its settings: grouped, with
 * a search over names and descriptions.
 * @public Toolbox and Duplicates are its users.
 */
export function AddList({
  noun,
  items,
  onAdd,
  onBack,
}: {
  /** "fix", "criterion": what one item is called. */
  noun: string;
  items: AddItem[];
  onAdd: (key: string) => void;
  onBack: () => void;
}) {
  const [search, setSearch] = useState("");
  const q = search.trim().toLowerCase();
  const shown = items.filter((i) => `${i.label} ${i.description}`.toLowerCase().includes(q));
  const groups = [...new Set(shown.map((i) => i.group ?? ""))];
  return (
    <div className="animate-fade-in space-y-3">
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onBack}
          className="pointer-coarse:h-11"
        >
          <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
          Back
        </Button>
        <ToolbarSearch
          value={search}
          onChange={setSearch}
          placeholder={`Find a ${noun}…`}
          className="min-w-0 flex-1"
        />
      </div>
      {groups.map((group) => (
        <div key={group} className="space-y-1">
          {group && <SectionHeader>{group}</SectionHeader>}
          <ul>
            {shown
              .filter((i) => (i.group ?? "") === group)
              .map((i) => (
                <li key={i.key}>
                  <button
                    type="button"
                    onClick={() => onAdd(i.key)}
                    className="group/add flex min-h-11 w-full items-center gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-accent/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{i.label}</span>
                      <span className="block text-2xs text-muted-foreground">{i.description}</span>
                    </span>
                    <Plus
                      aria-hidden
                      className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover/add:text-primary"
                    />
                  </button>
                </li>
              ))}
          </ul>
        </div>
      ))}
      {shown.length === 0 && (
        <p className="px-2 text-sm text-muted-foreground">
          No {noun} matches "{search.trim()}".
        </p>
      )}
    </div>
  );
}
