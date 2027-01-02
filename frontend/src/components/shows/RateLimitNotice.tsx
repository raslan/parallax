/** Why a sync stopped early: the site refuses this connection for now. */
export function RateLimitNotice({ site, waiting }: { site: string; waiting: number }) {
  return (
    <div role="status" className="space-y-1 rounded border border-amber-500/50 p-3 text-sm">
      <p className="font-medium text-amber-500">{site} is limiting this connection</p>
      <p className="text-muted-foreground">
        {waiting === 1 ? "1 video is" : `${waiting} videos are`} still waiting. Wait about an hour,
        or switch to another connection, then press Resume.
      </p>
      {site === "YouTube" && (
        <p className="text-muted-foreground">
          YouTube allows roughly 300 videos an hour without an account, and often fewer on a VPN
          address that other people share. A longer wait between videos helps: Settings → Downloads
          → Custom Shows downloads.
        </p>
      )}
    </div>
  );
}
