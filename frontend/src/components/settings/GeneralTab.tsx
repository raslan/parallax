import { Check, Loader2 } from "lucide-react";
import { Controller } from "react-hook-form";
import { Card, CardContent } from "@/components/ui/card";
import { LabeledSlider } from "@/components/LabeledSlider";
import { useTheme } from "@/hooks/useTheme";
import { THEME_GROUPS, THEME_META, type ThemeMeta } from "@/themes/registry";
import { generalSettingsSchema, seedGeneral } from "@/lib/schemas/settings";
import { AccountCard } from "./AccountCard";
import { DangerZone } from "./DangerZone";
import { StatsCard } from "./StatsCard";
import { SaveButton } from "./SaveButton";
import { useSettingsForm } from "./useSettingsForm";

// Each preview card wraps its mock in `[data-theme=<id>]`, so the theme's
// tokens from src/themes cascade scoped to that subtree — no per-theme colour
// list to keep in sync here. The theme list and groups come from the registry.
function ThemePreview({ option }: { option: ThemeMeta }) {
  const { theme, setTheme } = useTheme();
  const isActive = theme === option.id;

  return (
    <button
      type="button"
      onClick={() => setTheme(option.id)}
      aria-pressed={isActive}
      className={`group w-full min-w-0 rounded-[0.4rem] border p-1 text-left transition-colors max-md:flex max-md:flex-col focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
        isActive ? "border-primary ring-2 ring-primary" : "border-border hover:border-primary/40"
      }`}
    >
      {/* Scoped theme sandbox — renders a mini app chrome in `option.id` */}
      <div
        data-theme={option.id}
        className="flex h-[96px] overflow-hidden rounded-[0.3rem] max-md:h-16"
        style={{ background: "hsl(var(--background))" }}
      >
        <div className="w-3 shrink-0" style={{ background: "hsl(var(--sidebar))" }} />
        <div className="flex flex-1 flex-col gap-1.5 p-2 max-md:gap-1 max-md:p-1.5">
          <div
            className="flex-1 rounded-[0.3rem] border p-1.5"
            style={{ background: "hsl(var(--card))", borderColor: "hsl(var(--border))" }}
          >
            <div
              className="mb-1.5 h-1.5 w-2/3 rounded-full"
              style={{ background: "hsl(var(--foreground))" }}
            />
            <div
              className="mb-1 h-1 w-full rounded-full"
              style={{ background: "hsl(var(--muted-foreground))" }}
            />
            <div
              className="h-1 w-4/5 rounded-full"
              style={{ background: "hsl(var(--muted-foreground))" }}
            />
          </div>
          <div className="flex gap-1">
            <div
              className="h-3 w-8 rounded-[0.25rem]"
              style={{ background: "hsl(var(--primary))" }}
            />
            <div
              className="h-3 w-5 rounded-[0.25rem]"
              style={{ background: "hsl(var(--secondary))" }}
            />
          </div>
        </div>
      </div>
      <div className="flex items-center justify-between px-1.5 pb-0.5 pt-1.5">
        {/* A compact swatch is narrower than the longer names: they take a second line. */}
        <span className="truncate text-xs font-medium max-md:whitespace-normal max-md:leading-tight">
          {option.label}
        </span>
        {isActive && <Check className="h-3 w-3 text-primary" />}
      </div>
    </button>
  );
}

function ThemeGroup({ title, options }: { title: string; options: readonly ThemeMeta[] }) {
  return (
    <div role="group" aria-label={`${title} themes`}>
      <p className="mb-2 text-xs font-medium uppercase tracking-widest text-muted-foreground">
        {title}
      </p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2.5 max-md:grid-cols-[repeat(auto-fill,minmax(88px,1fr))]">
        {options.map((o) => (
          <ThemePreview key={o.id} option={o} />
        ))}
      </div>
    </div>
  );
}

export function GeneralTab() {
  const { form, isLoading, save } = useSettingsForm(generalSettingsSchema, seedGeneral, (v) => ({
    max_concurrent_jobs: v.maxConcurrentJobs,
  }));

  return (
    <>
      <Card>
        <CardContent className="space-y-6 pt-6">
          <div>
            <p className="text-sm font-medium">Colour theme</p>
            <p className="text-xs text-muted-foreground">Takes effect immediately.</p>
          </div>
          {THEME_GROUPS.map((g) => (
            <ThemeGroup key={g} title={g} options={THEME_META.filter((t) => t.group === g)} />
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="pt-6 space-y-4">
          {isLoading ? (
            <div className="flex items-center gap-2 text-muted-foreground text-sm">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading…
            </div>
          ) : (
            <>
              <div>
                <p className="text-sm font-medium">Concurrent jobs</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  How many jobs of any type (scan, compress, toolbox, duplicates, downloads, etc.)
                  run at once across the whole app. Unrelated to a job's own internal file-level
                  concurrency, set per feature (e.g. Transcoding's per-GPU setting).
                </p>
              </div>
              <Controller
                control={form.control}
                name="maxConcurrentJobs"
                render={({ field }) => (
                  <div className="flex items-center gap-4">
                    <LabeledSlider
                      label="Concurrent jobs"
                      min={1}
                      max={32}
                      value={field.value ?? 1}
                      onChange={field.onChange}
                      className="w-48"
                    />
                    <span className="text-sm font-mono w-4 text-center">{field.value}</span>
                  </div>
                )}
              />
              <SaveButton {...save} />
            </>
          )}
        </CardContent>
      </Card>
      <AccountCard />
      <StatsCard />
      <DangerZone />
    </>
  );
}
