import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  editedLanguages,
  languageLabel,
  type AllRule,
  type GroupEdit,
  type TrackGroup,
} from "@/lib/audioTracks";
import { baseName } from "@/lib/path";
import { cn } from "@/lib/utils";

// A select value cannot be empty, and "" is the untagged language.
const toValue = (code: string | null) => (code === null ? "none" : `=${code}`);
const toCode = (value: string) => (value === "none" ? null : value.slice(1));

function LanguageSelect({
  label,
  none,
  value,
  languages,
  disabled,
  onChange,
}: {
  label: string;
  none: string;
  value: string | null;
  languages: string[];
  disabled: boolean;
  onChange: (code: string | null) => void;
}) {
  return (
    <Select value={toValue(value)} onValueChange={(v) => onChange(toCode(v))} disabled={disabled}>
      <SelectTrigger aria-label={label} className="h-8 w-40 pointer-coarse:h-11">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="none">{none}</SelectItem>
        {languages.map((code) => (
          <SelectItem key={code} value={toValue(code)}>
            {languageLabel(code)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function leftAlone(n: number, code: string) {
  const what = code ? languageLabel(code) : "untagged track";
  return n === 1
    ? `1 file has no ${what} and is left alone`
    : `${n.toLocaleString()} files have no ${what} and are left alone`;
}

export function AllFilesCard({
  groups,
  edits,
  rule,
  without,
  onChange,
}: {
  groups: TrackGroup[];
  edits: Record<string, GroupEdit>;
  rule: AllRule;
  without: string[];
  onChange: (rule: AllRule) => void;
}) {
  const [shown, setShown] = useState(false);
  const found = groups.map((g) => ({
    files: g.files.length,
    languages: editedLanguages(g, edits[g.id]),
  }));
  const total = found.reduce((n, g) => n + g.files, 0);
  const chosen = [rule.defaultLanguage, rule.keepOnly].filter((l) => l !== null);
  const languages = [...new Set([...found.flatMap((g) => g.languages), ...chosen])].sort((a, b) =>
    languageLabel(a).localeCompare(languageLabel(b)),
  );
  const have = found
    .filter((g) => g.languages.includes(rule.defaultLanguage ?? "\u0000"))
    .reduce((n, g) => n + g.files, 0);
  // The two can only agree: a default that Keep only removes would mean nothing.
  const agrees = (a: string | null, b: string | null) => a === null || b === null || a === b;
  const alone = rule.keepOnly ?? rule.defaultLanguage;

  return (
    <section
      aria-label="All files"
      className="space-y-2.5 rounded-lg border border-primary/60 bg-card p-3 text-sm"
    >
      <h3 className="font-semibold">
        {total === 1 ? "The 1 file" : `All ${total.toLocaleString()} files`}
      </h3>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>Default language</span>
        <span className="flex flex-wrap items-center justify-end gap-2">
          <LanguageSelect
            label="Default language"
            none="Leave as is"
            value={rule.defaultLanguage}
            languages={languages}
            disabled={rule.combineAll}
            onChange={(defaultLanguage) =>
              onChange({
                ...rule,
                defaultLanguage,
                keepOnly: agrees(defaultLanguage, rule.keepOnly) ? rule.keepOnly : null,
              })
            }
          />
          {rule.defaultLanguage !== null && (
            <span className="text-xs text-muted-foreground tabular-nums">
              {have} of {total} have it
            </span>
          )}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>Keep only</span>
        <LanguageSelect
          label="Keep only"
          none="Any language"
          value={rule.keepOnly}
          languages={languages}
          disabled={rule.combineAll}
          onChange={(keepOnly) =>
            onChange({
              ...rule,
              keepOnly,
              defaultLanguage: agrees(keepOnly, rule.defaultLanguage) ? rule.defaultLanguage : null,
            })
          }
        />
      </div>
      <label
        className={cn(
          "flex items-center gap-2 pointer-coarse:min-h-11",
          alone !== null && "text-muted-foreground",
        )}
      >
        <Checkbox
          checked={rule.combineAll}
          disabled={alone !== null}
          onCheckedChange={(v) => onChange({ ...rule, combineAll: v === true })}
        />
        Combine all tracks in each file
      </label>
      {alone !== null && without.length > 0 && (
        <div className="space-y-1.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-orange-400">{leftAlone(without.length, alone)}</span>
            <Button
              size="sm"
              variant="outline"
              aria-expanded={shown}
              onClick={() => setShown(!shown)}
              className="h-7 text-xs pointer-coarse:h-11"
            >
              {shown ? "Hide" : "Show"}
            </Button>
          </div>
          {shown && (
            <ul className="max-h-32 overflow-y-auto text-muted-foreground wrap-anywhere">
              {without.map((path) => (
                <li key={path}>{baseName(path)}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
