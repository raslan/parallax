import { FileQuestion } from "lucide-react";
import { Link } from "react-router";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";

export function NotFound() {
  return (
    <div className="mx-auto max-w-[1536px] p-4 md:p-6">
      <EmptyState
        icon={FileQuestion}
        title="Page not found"
        description="Nothing lives at this address. Check it for a typo, or start from Home."
        action={
          <Button asChild>
            <Link to="/">Go to Home</Link>
          </Button>
        }
      />
    </div>
  );
}
