import Link from "next/link";
import { ObDots } from "@/components/observatory/ob-dots";
import { ObservatoryMark } from "@/components/observatory/observatory-mark";
import { ObSky } from "@/components/observatory/ob-sky";
import { GITHUB_URL } from "@/lib/layout.shared";
import manifestJson from "@/lib/media-manifest.json";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Observatory",
  description:
    "Observatory is the viewing side of Parallax: browse your library, keep going in Feed, and play audio with every control you need.",
  path: "/observatory",
});

type Entry = { alt: string; src: string; width: number; height: number };
const manifest = manifestJson as unknown as Record<string, Entry>;

function ObShot({
  id,
  className,
  priority,
}: {
  id: string;
  className?: string;
  priority?: boolean;
}) {
  const shot = manifest[id];
  if (!shot) throw new Error(`<ObShot id="${id}" /> has no entry in lib/media-manifest.json`);
  // eslint-disable-next-line @next/next/no-img-element -- static export, images are pre-optimised WebP
  return (
    <img
      className={className}
      src={`/media/${shot.src}`}
      alt={shot.alt}
      width={shot.width}
      height={shot.height}
      loading={priority ? "eager" : "lazy"}
    />
  );
}

const CONTROLS = [
  "Speed",
  "Volume and boost up to 500%",
  "Repeat",
  "Seek with the arrow keys",
  "Lock-screen controls",
];

export default function ObservatoryPage() {
  return (
    <div className="ob-root">
      <ObDots count={5} />

      <section className="ob-screen ob-hero">
        <ObSky seed={0} />
        <h1 className="ob-word" aria-label="Observatory">
          <ObservatoryMark className="ob-omark" animate />
          <span aria-hidden="true">bservatory</span>
        </h1>
        <p className="ob-sub">
          Parallax is where you manage it.
          <br />
          Observatory is where you enjoy it.
        </p>
        <div className="ob-cue" aria-hidden="true" />
      </section>

      <section className="ob-screen ob-look" aria-labelledby="ob-look-title">
        <ObShot id="observatory-page/library" className="ob-library" priority />
        <div className="ob-label">
          <h2 id="ob-look-title">The library</h2>
          <p>
            Parallax already knows your files, so Observatory can serve them like no other app can.
          </p>
        </div>
      </section>

      <section className="ob-screen ob-feed" aria-labelledby="ob-feed-title">
        <div className="ob-phones">
          <ObShot id="observatory-page/feed-next" className="ob-phone ob-phone-next" />
          <ObShot id="observatory-page/feed-now" className="ob-phone ob-phone-now" />
        </div>
        <div className="ob-label">
          <h2 id="ob-feed-title">Feed</h2>
          <p>
            Open one video and just keep going. No title bar, no counter, nothing between you and
            the next clip.
          </p>
        </div>
      </section>

      <section className="ob-screen ob-listen" aria-labelledby="ob-listen-title">
        <div className="ob-audio">
          <ObShot id="observatory-page/audio" />
        </div>
        <ul className="ob-chips">
          {CONTROLS.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <div className="ob-label">
          <h2 id="ob-listen-title">Every control a recording needs</h2>
          <p>
            A full-screen player with the whole waveform, so you can see where you are and jump
            anywhere in it.
          </p>
        </div>
      </section>

      <section className="ob-screen ob-close" aria-labelledby="ob-close-title">
        <ObSky seed={1} />
        <ObservatoryMark className="ob-bigmark" />
        <h2 id="ob-close-title" className="ob-sr">
          Made for enjoying what you already have
        </h2>
        <p className="ob-about">
          Observatory runs on the libraries Parallax already has, so there is nothing to set up.
          Install it to your home screen, star what you love, name your folders, pick their covers.
          Everything you manage in Parallax is simply there to enjoy.
        </p>
        <Link href="/" className="ob-btn">
          Back to Parallax
        </Link>
        <p className="ob-quiet">
          <Link href="/docs">Docs</Link>
          <span aria-hidden="true">&nbsp;&middot;&nbsp;</span>
          <a href={GITHUB_URL} target="_blank" rel="noreferrer">
            GitHub
          </a>
        </p>
      </section>
    </div>
  );
}
