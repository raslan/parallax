import { OriginalsPage } from "@/components/originals/OriginalsPage";
import { originalsKind } from "@/lib/originalsKind";

const video = originalsKind(
  "video",
  "Originals",
  "Videos you replaced or removed, kept until you delete them. Restore to get one back.",
);

export function Originals() {
  return <OriginalsPage kind={video} />;
}
