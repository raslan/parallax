import { OriginalsPage } from "@/components/originals/OriginalsPage";
import { originalsKind } from "@/lib/originalsKind";

const audio = originalsKind(
  "audio",
  "Audio Originals",
  "Audio you replaced or removed, kept until you delete it. Restore to get a file back.",
);

export function AudioOriginals() {
  return <OriginalsPage kind={audio} />;
}
