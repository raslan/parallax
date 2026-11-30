import { Navigate, useLocation, useSearchParams } from "react-router";
import { ChooseFolderState } from "@/components/observatory/ChooseFolderState";
import { observatoryHref } from "@/lib/observatoryRoutes";

const SHELL = "mx-auto max-w-[1536px] space-y-5 px-4 py-6";

/**
 * The Observatory landing page. Task 5 fills it; for now it only sends old folder links to the
 * Folders page, every param kept, and otherwise shows the page before any library is added.
 */
export function Library() {
  const { search } = useLocation();
  const [params] = useSearchParams();
  if (params.get("path") !== null) {
    return <Navigate to={`${observatoryHref(null, "folders")}${search}`} replace />;
  }
  return (
    <div className={SHELL}>
      <ChooseFolderState what="photos and videos" />
    </div>
  );
}
