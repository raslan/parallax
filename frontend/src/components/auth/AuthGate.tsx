import { useEffect, useState } from "react";
import { ParallaxLogo } from "@/components/ParallaxLogo";
import { QueryError } from "@/components/QueryError";
import { TopEdgeBackdrop } from "@/components/layout/TopEdgeBackdrop";
import { useAuthStatus } from "@/hooks/useAuthStatus";
import { reloadPage } from "@/lib/reloadPage";
import { AuthPage } from "./AuthPage";

type Status = ReturnType<typeof useAuthStatus>;

/**
 * Wraps the whole app. Shows the app when authentication is off or the visitor is signed in,
 * the setup page when no account exists yet, and the login page otherwise. The page behind
 * the gate is never rendered (so none of its requests, streams or players start) until the
 * visitor is in, and it unmounts the moment a 401 flips the status. Every update signs everyone
 * out, so a sign-out loads the page fresh, and the login page is already the new version.
 */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const status = useAuthStatus();
  const inApp =
    !status.isPending && !!status.data && (!status.data.enabled || status.data.authenticated);
  const [wasInApp, setWasInApp] = useState(inApp);
  if (inApp && !wasInApp) setWasInApp(true);
  // A failed re-read keeps the last status, so this is always the server's own answer.
  const signedOut = wasInApp && !inApp;

  useEffect(() => {
    if (signedOut) reloadPage();
  }, [signedOut]);

  return (
    <>
      <TopEdgeBackdrop inApp={inApp} />
      {inApp ? children : <BeforeApp status={status} reloading={signedOut} />}
    </>
  );
}

function BeforeApp({ status, reloading }: { status: Status; reloading: boolean }) {
  if (status.isPending || reloading) {
    return (
      <div
        className="flex min-h-dvh items-center justify-center bg-background"
        role="status"
        aria-label="Loading"
      >
        <ParallaxLogo className="h-9 w-9 animate-pulse" />
      </div>
    );
  }

  if (!status.data) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background p-6">
        <div className="w-full max-w-sm">
          <QueryError
            error={status.error}
            title="Can't reach Parallax"
            onRetry={() => void status.refetch()}
          />
        </div>
      </div>
    );
  }

  return <AuthPage mode={status.data.configured ? "login" : "setup"} />;
}
