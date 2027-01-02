import { Controller, type UseFormReturn } from "react-hook-form";
import { ChoiceGroup } from "@/components/ChoiceGroup";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { DownloadsSettingsForm } from "@/lib/schemas/settings";

function SecondsField({
  form,
  name,
  label,
  help,
}: {
  form: UseFormReturn<DownloadsSettingsForm>;
  name: "showsDelaySeconds" | "showsDelayJitterSeconds";
  label: string;
  help: string;
}) {
  return (
    <Controller
      control={form.control}
      name={name}
      render={({ field, fieldState }) => (
        <div className="space-y-1.5">
          <label className="text-xs font-medium" htmlFor={name}>
            {label}
          </label>
          <Input
            id={name}
            type="number"
            inputMode="numeric"
            min={0}
            max={3600}
            value={Number.isNaN(field.value) ? "" : field.value}
            onChange={(e) => field.onChange(e.target.valueAsNumber)}
            className="w-28 pointer-coarse:h-11"
          />
          <p className="text-xs text-muted-foreground">{help}</p>
          {fieldState.error && (
            <p className="text-xs text-destructive">{fieldState.error.message}</p>
          )}
        </div>
      )}
    />
  );
}

/** How fast every Custom Show sync downloads; the pool is shared by all shows. */
export function ShowsPacingCard({ form }: { form: UseFormReturn<DownloadsSettingsForm> }) {
  return (
    <Card>
      <CardContent className="pt-6 space-y-4">
        <div>
          <p className="text-sm font-medium mb-1">Custom Shows downloads</p>
          <p className="text-xs text-muted-foreground">
            Every show that syncs shares these. Slowing them down helps a big channel avoid being
            throttled.
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            YouTube allows roughly 300 videos an hour without an account, and often fewer on a VPN
            address that other people share. One video at a time with a wait of 5 to 10 seconds is a
            safe pace for a long list.
          </p>
        </div>
        <Controller
          control={form.control}
          name="showsConcurrentDownloads"
          render={({ field }) => (
            <div className="space-y-1.5">
              <p className="text-xs font-medium">Videos at once</p>
              <ChoiceGroup
                label="Videos at once"
                value={field.value}
                onChange={field.onChange}
                options={[
                  { value: 0, label: "Same as Downloads" },
                  ...[1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n) })),
                ]}
              />
              <p className="text-xs text-muted-foreground">
                Never more than Max concurrent downloads above.
              </p>
            </div>
          )}
        />
        <SecondsField
          form={form}
          name="showsDelaySeconds"
          label="Wait between videos (seconds)"
          help="After a video finishes, the next one starts this many seconds later. 0 means no wait."
        />
        <SecondsField
          form={form}
          name="showsDelayJitterSeconds"
          label="Add up to (random) seconds"
          help="Adds a random extra wait between 0 and this many seconds, so the pace looks less regular. 0 adds nothing."
        />
      </CardContent>
    </Card>
  );
}
