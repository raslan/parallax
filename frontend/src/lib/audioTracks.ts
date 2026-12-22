/** A track's language tag, or "" when it has none (`und` counts as none). */
export const trackLanguage = (l: string | null) => (!l || l === "und" ? "" : l);
