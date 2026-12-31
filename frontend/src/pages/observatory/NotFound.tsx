import { FileQuestion } from "lucide-react";
import { Link } from "react-router";
import { EmptyState } from "@/components/EmptyState";
import { ObButton } from "@/components/observatory/ObButton";

export function NotFound() {
  return (
    <div className="mx-auto max-w-[1536px] px-4 py-6">
      <EmptyState
        icon={FileQuestion}
        title="Page not found"
        description="Nothing lives at this address. Check it for a typo, or start from your library."
        action={
          <ObButton asChild>
            <Link to="/observatory">Go to Library</Link>
          </ObButton>
        }
      />
    </div>
  );
}
