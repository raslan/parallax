"use client";

import { useEffect, useState } from "react";

/** Position dots for the phone's snapping screens. Decorative, so hidden from assistive technology. */
export function ObDots({ count }: { count: number }) {
  const [active, setActive] = useState(0);

  useEffect(() => {
    const screens = [...document.querySelectorAll<HTMLElement>(".ob-screen")];
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setActive(screens.indexOf(e.target as HTMLElement));
        }
      },
      { threshold: 0.5 },
    );
    screens.forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, []);

  return (
    <div className="ob-dots" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <u key={i} className={i === active ? "ob-on" : undefined} />
      ))}
    </div>
  );
}
