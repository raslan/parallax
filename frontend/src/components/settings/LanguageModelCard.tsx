import { Loader2 } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { languageModelApi, qk } from "@/lib/api";
import { LanguagePackCard } from "./LanguagePackCard";

export function LanguageModelCard() {
  const qc = useQueryClient();
  const { data: model } = useQuery({
    queryKey: qk.languageModel(),
    queryFn: () => languageModelApi.get(),
  });

  return (
    <Card>
      <CardContent className="pt-6 space-y-3">
        <div>
          <p className="text-sm font-medium">Language Detection (Whisper)</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Used only by Detect language in Audio Controls. The speech-to-text model chosen for
            subtitles does not change it.
          </p>
        </div>
        {model ? (
          <LanguagePackCard
            pack={model}
            onChange={() => void qc.invalidateQueries({ queryKey: qk.languageModel() })}
            actions={languageModelApi}
            noun="language detection model"
            blurb="Suggests the language of an audio track."
          />
        ) : (
          <div className="flex items-center gap-2 text-muted-foreground text-sm">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading model…
          </div>
        )}
      </CardContent>
    </Card>
  );
}
