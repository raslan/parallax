// `iso3` is the ISO 639-2 form that MOV can also store, so not always the /B or the /T one.
export const COMMON_LANGS = [
  { code: "en", iso3: "eng", label: "English" },
  { code: "ar", iso3: "ara", label: "Arabic" },
  { code: "zh", iso3: "chi", label: "Chinese" },
  { code: "da", iso3: "dan", label: "Danish" },
  { code: "nl", iso3: "dut", label: "Dutch" },
  { code: "fi", iso3: "fin", label: "Finnish" },
  { code: "fr", iso3: "fra", label: "French" },
  { code: "de", iso3: "ger", label: "German" },
  { code: "it", iso3: "ita", label: "Italian" },
  { code: "ja", iso3: "jpn", label: "Japanese" },
  { code: "ko", iso3: "kor", label: "Korean" },
  { code: "nb", iso3: "nor", label: "Norwegian" },
  { code: "pl", iso3: "pol", label: "Polish" },
  { code: "pt", iso3: "por", label: "Portuguese" },
  { code: "ru", iso3: "rus", label: "Russian" },
  { code: "es", iso3: "spa", label: "Spanish" },
  { code: "sv", iso3: "swe", label: "Swedish" },
  { code: "tr", iso3: "tur", label: "Turkish" },
];

export function languageName(code: string): string {
  return COMMON_LANGS.find((l) => l.code === code.toLowerCase())?.label ?? code.toUpperCase();
}
