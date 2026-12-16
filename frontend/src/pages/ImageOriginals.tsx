import { OriginalsPage } from "@/components/originals/OriginalsPage";
import { originalsKind } from "@/lib/originalsKind";

const image = originalsKind(
  "image",
  "Image Originals",
  "Images you replaced or removed, kept until you delete them. Restore to get one back.",
);

export function ImageOriginals() {
  return <OriginalsPage kind={image} />;
}
