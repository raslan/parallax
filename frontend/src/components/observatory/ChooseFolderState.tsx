import { Link } from "react-router";
import { FolderSearch } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { ObButton } from "@/components/observatory/ObButton";
import { LIBRARIES_SETTINGS_PATH } from "@/lib/observatoryRoutes";

export function ChooseFolderState({ what }: { what: string }) {
  return (
    <EmptyState
      icon={FolderSearch}
      title="Add your media folder"
      description={`Add the folder that holds your ${what} in Settings. Observatory only reads it and never changes your files.`}
      action={
        <ObButton asChild>
          <Link to={LIBRARIES_SETTINGS_PATH}>Open Settings</Link>
        </ObButton>
      }
    />
  );
}
