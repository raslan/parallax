import { observatoryApi } from "@/lib/api";

const FAVORITE_WARNING = "Some of the files staged for deletion are favorites in Observatory";

/** The sentence a delete confirmation adds, or null. Throws when favorites cannot be read. */
export async function favoriteWarning(paths: string[]): Promise<string | null> {
  if (paths.length === 0) return null;
  const { favorites } = await observatoryApi.matchFavorites(paths);
  return favorites.length > 0 ? `${FAVORITE_WARNING}.` : null;
}
