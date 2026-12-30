import { Fragment } from "react";
import { X } from "lucide-react";
import type { FieldDef, useQueryBuilder } from "@/hooks/useQueryBuilder";
import { clauseText } from "@/lib/clauseText";

function Chip({
  text,
  edit,
  onEdit,
  onRemove,
}: {
  text: string;
  edit: string;
  onEdit: () => void;
  onRemove: () => void;
}) {
  return (
    <span className="inline-flex h-8 max-w-full animate-pop items-stretch overflow-hidden rounded-md border border-[var(--px-accent-border)] bg-primary/10 text-xs pointer-coarse:h-11">
      <button
        type="button"
        title={edit}
        onClick={onEdit}
        className="min-w-0 truncate pl-2.5 pr-1.5 transition-colors hover:bg-primary/15 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {text}
      </button>
      <button
        type="button"
        aria-label={`Remove ${text}`}
        onClick={onRemove}
        className="flex w-7 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-destructive/20 hover:text-destructive focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:w-11"
      >
        <X className="h-3 w-3" aria-hidden />
      </button>
    </span>
  );
}

/**
 * What narrows the files right now: a chip for each condition of the filter builder, joined as
 * the builder joins them. `name` is the name filter, given where its box is out of sight.
 */
export function FilterChips<T>({
  builder,
  name = "",
  onEdit,
  onEditName,
  onClearName,
}: {
  builder: Pick<ReturnType<typeof useQueryBuilder<T>>, "clauses" | "removeClause"> & {
    fieldsByKey: Record<string, FieldDef<T>>;
  };
  name?: string;
  onEdit: (clauseId: string) => void;
  onEditName: () => void;
  /** Clears the name filter, also when its chip is not shown. */
  onClearName: () => void;
}) {
  const { clauses, fieldsByKey } = builder;
  const named = name.trim() !== "";
  if (clauses.length === 0 && !named) return null;
  return (
    <div
      role="group"
      aria-label="Active filters"
      className="flex flex-wrap items-center gap-1.5 max-md:order-3 max-md:basis-full"
    >
      {named && (
        <Chip
          text={`Name: ${name.trim()}`}
          edit="Edit the name filter"
          onEdit={onEditName}
          onRemove={onClearName}
        />
      )}
      {clauses.map((clause, i) => {
        const field = fieldsByKey[clause.fieldKey];
        if (!field) return null;
        return (
          <Fragment key={clause.id}>
            <Chip
              text={clauseText(field, clause)}
              edit="Edit this filter"
              onEdit={() => onEdit(clause.id)}
              onRemove={() => builder.removeClause(clause.id)}
            />
            {i < clauses.length - 1 && (
              <span className="text-xs text-muted-foreground">
                {clause.joinToNext === "AND" ? "and" : "or"}
              </span>
            )}
          </Fragment>
        );
      })}
      <button
        type="button"
        onClick={() => {
          clauses.forEach((c) => builder.removeClause(c.id));
          onClearName();
        }}
        className="touch-target h-8 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      >
        Clear all
      </button>
    </div>
  );
}
