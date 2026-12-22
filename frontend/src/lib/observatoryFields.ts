import type { FieldDef } from "@/hooks/useQueryBuilder";
import { audioFields } from "@/lib/audioFields";
import { catalogueToAudioFile } from "@/lib/audioFile";
import { favoriteField } from "@/lib/fileFieldFactories";
import { catalogueToImageFile } from "@/lib/imageFile";
import { imageFields } from "@/lib/imageFields";
import { catalogueToVideoFile } from "@/lib/videoFile";
import { videoFields } from "@/lib/videoFields";
import type { CatalogueHeavy } from "@/types/catalogue";
import type { LibraryKind, ObsEntry } from "@/types/observatory";

/** The heavy values filters read, by catalogue row id (content detections of the photos). */
export type Heavy = ReadonlyMap<number, CatalogueHeavy>;

/**
 * A field list written for one file shape, offered over entries: each test runs on the entry's
 * catalogue row turned into that shape. An entry with no row (a favorite whose file is gone)
 * fails every test, as a file with no value does, except the star, which the entry itself has.
 */
function over<F>(fields: FieldDef<F>[], toFile: (e: ObsEntry) => F | null): FieldDef<ObsEntry>[] {
  return fields.map((field) => {
    if (field.key === "favorite") return favoriteField((e: ObsEntry) => e.favorite);
    return {
      ...field,
      getRowId: undefined,
      test:
        field.test &&
        ((e: ObsEntry, operator, value) => {
          const file = toFile(e);
          return file !== null && field.test!(file, operator, value);
        }),
    };
  });
}

const videoOf = (e: ObsEntry) =>
  e.row ? catalogueToVideoFile(e.row, "", undefined, e.favorite) : null;
const audioOf = (e: ObsEntry) =>
  e.row ? catalogueToAudioFile(e.row, "", undefined, e.favorite) : null;
const imageOf = (heavy: Heavy) => (e: ObsEntry) =>
  e.row ? catalogueToImageFile(e.row, "", heavy.get(e.row.id), e.favorite) : null;

/** The fields every kind of the mixed Library has: those the video and image lists share. */
function shared(video: FieldDef<ObsEntry>[], image: FieldDef<ObsEntry>[]): FieldDef<ObsEntry>[] {
  const imageByKey = new Map(image.map((f) => [f.key, f]));
  return video.flatMap((v) => {
    const i = imageByKey.get(v.key);
    if (!i?.test || !v.test) return [];
    const [testVideo, testImage] = [v.test, i.test];
    return [
      {
        ...v,
        test: (e: ObsEntry, op: Parameters<typeof testVideo>[1], value: unknown) =>
          (e.kind === "image" ? testImage : testVideo)(e, op, value),
      },
    ];
  });
}

/**
 * What the sheet offers for the Library's kind switch: All has what photos and videos share,
 * Videos adds the video fields, Photos the image fields (including the content detections,
 * which read `heavy` once it is loaded).
 */
export function fieldsFor(kind: LibraryKind, heavy: Heavy): FieldDef<ObsEntry>[] {
  const video = over(videoFields, videoOf);
  const image = over(imageFields, imageOf(heavy));
  if (kind === "video") return video;
  if (kind === "image") return image;
  return shared(video, image);
}

/** What a recording has to filter on: the Audio page's sheet. */
export const audioEntryFields: FieldDef<ObsEntry>[] = over(audioFields, audioOf);

export function nameMatches(name: string, query: string): boolean {
  const q = query.normalize("NFC").trim().toLowerCase();
  return q === "" || name.normalize("NFC").toLowerCase().includes(q);
}
