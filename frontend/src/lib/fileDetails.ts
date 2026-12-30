import { formatBitrate, formatDuration, formatSize } from "@/lib/format";
import type { DetailGroup, FileDetails, Json, JsonObject } from "@/types/fileDetails";

type Values = DetailGroup["values"];

const TRACKS: Record<string, string> = {
  video: "Video track",
  audio: "Audio track",
  subtitle: "Subtitle track",
  attachment: "Attachment",
  data: "Data track",
};

/** What a bare number means, shown beside it. */
const EXPLAIN: Record<string, (n: number) => string> = {
  size: formatSize,
  duration: formatDuration,
  bit_rate: formatBitrate,
};

const isObject = (v: Json | undefined): v is JsonObject =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const objects = (v: Json | undefined): JsonObject[] => (Array.isArray(v) ? v.filter(isObject) : []);

/** The tools' own names, spaced: `codec_long_name` and `TrackLanguage` read as words. */
function words(name: string): string {
  const spaced = name.replace(/_/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function flags(disposition: JsonObject): string {
  const on = Object.keys(disposition).filter((k) => disposition[k]);
  return on.join(", ").replace(/_/g, " ") || "none";
}

function flatten(value: JsonObject, prefix = ""): Values {
  return Object.entries(value).flatMap(([key, v]): Values => {
    if (key === "disposition" && isObject(v)) return [["Disposition", flags(v)]];
    if (key === "tags" && isObject(v))
      return Object.entries(v).map(([tag, text]): [string, string] => [
        `${prefix}Tag: ${tag}`,
        String(text),
      ]);
    const name = prefix + (prefix ? words(key).toLowerCase() : words(key));
    if (isObject(v)) return flatten(v, `${name}, `);
    if (Array.isArray(v)) {
      const nested = v.filter(isObject);
      if (nested.length === 0) return v.length ? [[name, v.join(", ")]] : [];
      return nested.flatMap((item, i) => flatten(item, `${name} ${i + 1}, `));
    }
    const said = EXPLAIN[key]?.(Number(v));
    return [[name, said && Number(v) > 0 ? `${v} (${said})` : String(v)]];
  });
}

const time = (v: Json | undefined) => (Number(v) > 0 ? formatDuration(Number(v)) : "0:00");

function chapterValues(chapters: JsonObject[]): Values {
  return chapters.map((c, i) => {
    const title = isObject(c.tags) && c.tags.title ? ` ${String(c.tags.title)}` : "";
    return [`${i + 1}.${title}`, `${time(c.start_time)} to ${time(c.end_time)}`];
  });
}

function probeGroups(probe: JsonObject): DetailGroup[] {
  const seen: Record<string, number> = {};
  const tracks = objects(probe.streams).map((stream) => {
    const type = String(stream.codec_type);
    const name = TRACKS[type] ?? "Other track";
    seen[name] = (seen[name] ?? 0) + 1;
    return { title: `${name} ${seen[name]}`, values: flatten(stream) };
  });
  const chapters = chapterValues(objects(probe.chapters));
  const programs = objects(probe.programs).flatMap((p, i) => flatten(p, `Program ${i + 1}, `));
  return [
    { title: "File and container", values: isObject(probe.format) ? flatten(probe.format) : [] },
    ...tracks,
    { title: "Chapters", values: chapters },
    { title: "Programs", values: programs },
  ].filter((g) => g.values.length > 0);
}

/** ExifTool names a value `Group:Name`. */
function exifGroups(data: JsonObject): DetailGroup[] {
  const groups = new Map<string, Values>();
  for (const [key, value] of Object.entries(data)) {
    const at = key.indexOf(":");
    if (at < 0) continue; // SourceFile, which repeats the path
    const group = key.slice(0, at);
    const values = groups.get(group) ?? [];
    values.push([
      words(key.slice(at + 1)),
      Array.isArray(value) ? value.join(", ") : String(value),
    ]);
    groups.set(group, values);
  }
  return [...groups].map(([group, values]) => ({ title: `ExifTool, ${group}`, values }));
}

export function detailGroups({ tools }: FileDetails): DetailGroup[] {
  const one = (
    tool: FileDetails["tools"]["ffprobe"],
    title: string,
    read: (data: JsonObject) => DetailGroup[],
  ): DetailGroup[] => {
    if (!tool) return [];
    return tool.data ? read(tool.data) : [{ title, values: [], error: tool.error ?? "No answer" }];
  };
  return [
    ...one(tools.ffprobe, "File and container", probeGroups),
    ...one(tools.exiftool, "ExifTool", exifGroups),
    ...one(tools.mkvmerge, "mkvmerge", (d) => [{ title: "mkvmerge", values: flatten(d) }]),
  ];
}

function frameRate(v: Json | undefined): string | null {
  const [a, b] = String(v ?? "")
    .split("/")
    .map(Number);
  if (!a || !b) return null;
  return `${Number((a / b).toFixed(3))} fps`;
}

function soundOf(stream: JsonObject): string {
  const layout =
    stream.channel_layout ?? (stream.channels ? `${String(stream.channels)} channels` : "");
  return `${String(stream.codec_name ?? "unknown").toUpperCase()} ${String(layout)}`.trim();
}

/** At most three lines: size and length, the picture, the sound. */
export function detailSummary({ tools }: FileDetails): string[] {
  const probe = tools.ffprobe?.data;
  const format = isObject(probe?.format) ? probe.format : {};
  const streams = objects(probe?.streams);
  const picture = streams.find(
    (s) => s.codec_type === "video" && !(isObject(s.disposition) && s.disposition.attached_pic),
  );
  const sound = streams.filter((s) => s.codec_type === "audio");
  const length = Number(format.duration);
  const isImage = !tools.mkvmerge;
  const kind = isImage ? tools.exiftool?.data?.["File:FileType"] : undefined;

  const first = [
    Number(format.size) > 0 ? formatSize(Number(format.size)) : null,
    length > 0 && !isImage ? formatDuration(length) : null,
  ];
  const second = picture
    ? [
        String(kind ?? picture.codec_name ?? "").toUpperCase() || null,
        picture.width && picture.height
          ? `${String(picture.width)}×${String(picture.height)}`
          : null,
        isImage ? null : frameRate(picture.avg_frame_rate),
      ]
    : [];
  const heard = sound.map(soundOf).join(", ");
  const third = sound.length > 1 ? `${sound.length} audio tracks: ${heard}` : heard;
  return [first, second, [third]]
    .map((line) => line.filter(Boolean).join(", "))
    .filter((line) => line !== "");
}

export function searchGroups(groups: DetailGroup[], search: string): DetailGroup[] {
  const q = search.trim().toLowerCase();
  if (!q) return groups;
  return groups.flatMap((g) => {
    if (g.title.toLowerCase().includes(q)) return [g];
    const values = g.values.filter((v) => v.some((text) => text.toLowerCase().includes(q)));
    return values.length ? [{ ...g, values }] : [];
  });
}

/** Every group as plain text, for Copy all. */
export function detailText(path: string, groups: DetailGroup[]): string {
  const blocks = groups.map((g) =>
    [g.title, ...g.values.map(([name, value]) => `  ${name}: ${value}`)].join("\n"),
  );
  return [path, ...blocks].join("\n\n");
}
