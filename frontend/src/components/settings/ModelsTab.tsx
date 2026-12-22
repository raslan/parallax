import { Controller } from "react-hook-form";
import { Loader2 } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { modelsApi, qk } from "@/lib/api";
import { Card, CardContent } from "@/components/ui/card";
import { ChoiceGroup } from "@/components/ChoiceGroup";
import { LabeledSlider } from "@/components/LabeledSlider";
import { aiModelsSchema, seedAiModels } from "@/lib/schemas/settings";
import { SaveButton } from "./SaveButton";
import { useSettingsForm } from "./useSettingsForm";
import { ModelCard } from "./ModelCard";
import { LanguageModelCard } from "./LanguageModelCard";

function SliderRow({
  label,
  value,
  onChange,
  min,
  max,
  presets,
  unit,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  min: number;
  max: number;
  presets: number[];
  unit?: string;
}) {
  return (
    <>
      <div className="flex items-center gap-4">
        <LabeledSlider
          label={label}
          min={min}
          max={max}
          value={value ?? min}
          onChange={onChange}
          className="w-48"
        />
        <span className={`text-sm font-mono ${unit ? "w-16 text-right" : "w-4 text-center"}`}>
          {value}
          {unit ? ` ${unit}` : ""}
        </span>
      </div>
      <ChoiceGroup
        label={`${label} presets`}
        value={value}
        onChange={onChange}
        options={presets.map((n) => ({ value: n, label: n }))}
      />
    </>
  );
}

export function ModelsTab() {
  const { form, isLoading, save } = useSettingsForm(aiModelsSchema, seedAiModels, (v) => ({
    scan_batch_size: v.scanBatchSize,
    scan_prefetch: v.scanPrefetch,
  }));

  const qc = useQueryClient();
  const { data: models = [], isLoading: modelsLoading } = useQuery({
    queryKey: qk.models(),
    queryFn: () => modelsApi.listModels(),
  });
  const { data: activeDownload = null } = useQuery({
    queryKey: qk.modelActiveDownload(),
    queryFn: () => modelsApi.getActiveDownload(),
  });
  const reloadModels = () => {
    void qc.invalidateQueries({ queryKey: qk.models() });
    void qc.invalidateQueries({ queryKey: qk.modelActiveDownload() });
  };

  const nudenetModels = models.filter((m) => m.type === "nudenet");

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="pt-6 space-y-4">
          <div>
            <p className="text-sm font-medium">Scan batch size</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              How many images to process in a single NudeNet inference pass. Higher values use more
              VRAM but scan faster.
            </p>
          </div>
          {isLoading ? (
            <div className="flex items-center gap-2 text-muted-foreground text-sm">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading…
            </div>
          ) : (
            <>
              <Controller
                control={form.control}
                name="scanBatchSize"
                render={({ field }) => (
                  <SliderRow
                    label="Scan batch size"
                    value={field.value}
                    onChange={field.onChange}
                    min={1}
                    max={32}
                    presets={[1, 4, 8, 16]}
                    unit="images"
                  />
                )}
              />
              <SaveButton {...save} />
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6 space-y-4">
          <div>
            <p className="text-sm font-medium">Scan prefetch</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Images to read ahead while the current batch is checked, and how many are decoded at
              once (never more than your CPU cores). Higher values can scan faster but use more RAM.
            </p>
          </div>
          {isLoading ? (
            <div className="flex items-center gap-2 text-muted-foreground text-sm">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading…
            </div>
          ) : (
            <>
              <Controller
                control={form.control}
                name="scanPrefetch"
                render={({ field }) => (
                  <SliderRow
                    label="Scan prefetch"
                    value={field.value}
                    onChange={field.onChange}
                    min={1}
                    max={20}
                    presets={[2, 4, 8, 16]}
                  />
                )}
              />
              <SaveButton {...save} />
            </>
          )}
        </CardContent>
      </Card>

      {modelsLoading ? (
        <div className="flex items-center gap-2 text-muted-foreground text-sm">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading models…
        </div>
      ) : (
        <>
          <Card>
            <CardContent className="pt-6 space-y-3">
              <div>
                <p className="text-sm font-medium">Content Detection (NudeNet)</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Used when scanning images. Higher resolution models catch smaller or partial
                  detections.
                </p>
              </div>
              <div className="space-y-2">
                {nudenetModels.map((m) => (
                  <ModelCard
                    key={m.id}
                    model={m}
                    onAction={reloadModels}
                    activeDownload={activeDownload}
                  />
                ))}
              </div>
            </CardContent>
          </Card>
        </>
      )}

      <LanguageModelCard />
    </div>
  );
}
