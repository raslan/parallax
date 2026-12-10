import { useEffect, type RefObject } from "react";

const MAX_SCALE = 6;
const OWN_CONTROLS = "button, input, [role='slider'], [role^='menu'], [data-interactive]";
/** A mouse drag longer than this is a pan, so the click that ends it is swallowed. */
const DRAG_PX = 4;

const TAP_MS = 250;
const TAP_PX = 10;
const DOUBLE_TAP_MS = 300;

type View = { s: number; x: number; y: number };
type Point = { x: number; y: number };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a: Touch, b: Touch): Point => ({
  x: (a.clientX + b.clientX) / 2,
  y: (a.clientY + b.clientY) / 2,
});

/** Where the picture sits on one axis of the element once `object-fit: contain` letterboxes it. */
function shown(el: HTMLVideoElement, axis: "x" | "y") {
  const { offsetWidth: w, offsetHeight: h, videoWidth: vw, videoHeight: vh } = el;
  if (!vw || !vh) return { at: 0, size: axis === "x" ? w : h };
  const f = Math.min(w / vw, h / vh);
  const size = (axis === "x" ? vw : vh) * f;
  return { at: ((axis === "x" ? w : h) - size) / 2, size };
}

/** Keep the zoomed picture's edges on the box's edges; centre it on an axis it doesn't fill. */
function bound(v: number, s: number, box: number, pic: { at: number; size: number }) {
  const lo = box - (pic.at + pic.size) * s;
  const hi = -pic.at * s;
  return lo > hi ? (lo + hi) / 2 : clamp(v, lo, hi);
}

/**
 * Pinch, wheel and drag zoom for the `<video>` inside `ref`, scaling only the picture: the
 * skin's controls and the container's clip stay put. `onZoomedChange` lets the viewer stop
 * treating a drag as a swipe while zoomed. `active` is false until the player has mounted.
 */
export function useVideoZoom(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  wheel: boolean,
  onZoomedChange: (zoomed: boolean) => void,
) {
  useEffect(() => {
    const root = ref.current;
    if (!active || !root) return;
    let view: View = { s: 1, x: 0, y: 0 };

    const video = () => root.querySelector("video");
    const own = (t: EventTarget | null) => t instanceof Element && t.closest(OWN_CONTROLS) !== null;

    // Set the view, keeping the picture covering its box, and report a change in zoomed-ness.
    const show = (next: View) => {
      const el = video();
      if (!el) return;
      const s = clamp(next.s, 1, MAX_SCALE);
      const was = view.s > 1;
      view =
        s === 1
          ? { s: 1, x: 0, y: 0 }
          : {
              s,
              x: bound(next.x, s, el.offsetWidth, shown(el, "x")),
              y: bound(next.y, s, el.offsetHeight, shown(el, "y")),
            };
      el.style.transformOrigin = "0 0";
      el.style.transform = s === 1 ? "" : `translate(${view.x}px, ${view.y}px) scale(${view.s})`;
      if (view.s > 1 !== was) onZoomedChange(view.s > 1);
    };

    // A point in client space, as a position on the untransformed picture. The rect carries the
    // view applied now, so subtract that one, not the gesture's starting view.
    const local = (p: Point): Point | null => {
      const r = video()?.getBoundingClientRect();
      if (!r) return null;
      return { x: p.x - (r.left - view.x), y: p.y - (r.top - view.y) };
    };
    // The view that keeps the picture point under `anchor` (taken at `from`) under `to`.
    const anchored = (from: View, anchor: Point, to: Point, s: number): View | null => {
      const a = local(anchor);
      const b = local(to);
      if (!a || !b) return null;
      return {
        s,
        x: b.x - ((a.x - from.x) / from.s) * s,
        y: b.y - ((a.y - from.y) / from.s) * s,
      };
    };

    let pinch: { from: View; dist: number; at: Point } | null = null;
    let drag: { last: Point } | null = null;

    const onTouchStart = (e: TouchEvent) => {
      const [a, b] = [e.touches[0], e.touches[1]];
      if (a && b && !own(e.target)) {
        pinch = {
          from: view,
          dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1,
          at: mid(a, b),
        };
        drag = null;
      } else if (a && !b && view.s > 1 && !own(e.target)) {
        drag = { last: { x: a.clientX, y: a.clientY } };
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      const [a, b] = [e.touches[0], e.touches[1]];
      if (pinch && a && b) {
        e.preventDefault();
        const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        const next = anchored(
          pinch.from,
          pinch.at,
          mid(a, b),
          clamp(pinch.from.s * (dist / pinch.dist), 1, MAX_SCALE),
        );
        if (next) show(next);
      } else if (drag && a && !b && view.s > 1) {
        e.preventDefault();
        show({ ...view, x: view.x + a.clientX - drag.last.x, y: view.y + a.clientY - drag.last.y });
        drag = { last: { x: a.clientX, y: a.clientY } };
      }
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = null;
      if (e.touches.length === 0) drag = null;
    };

    const onWheel = (e: WheelEvent) => {
      if (!wheel || own(e.target)) return;
      e.preventDefault();
      const p = { x: e.clientX, y: e.clientY };
      const next = anchored(view, p, p, clamp(view.s * Math.exp(-e.deltaY * 0.002), 1, MAX_SCALE));
      if (next) show(next);
    };

    let press: { at: Point; moved: boolean } | null = null;
    const onMouseDown = (e: MouseEvent) => {
      press =
        e.button === 0 && view.s > 1 && !own(e.target)
          ? { at: { x: e.clientX, y: e.clientY }, moved: false }
          : null;
    };
    const onMouseMove = (e: MouseEvent) => {
      if (!press || e.buttons !== 1) return;
      const dx = e.clientX - press.at.x;
      const dy = e.clientY - press.at.y;
      if (!press.moved && Math.hypot(dx, dy) < DRAG_PX) return;
      press.moved = true;
      show({ ...view, x: view.x + e.movementX, y: view.y + e.movementY });
    };
    const onClickCapture = (e: MouseEvent) => {
      if (!press?.moved) return;
      press = null;
      e.preventDefault();
      e.stopPropagation();
    };

    // A second quick tap while zoomed resets the zoom. It is stopped in the capture phase so the
    // skin's own double-tap (fullscreen, or a seek) never sees it.
    let down: { at: Point; t: number } | null = null;
    let lastTap: { at: Point; t: number } | null = null;
    const onPointerDown = (e: PointerEvent) => {
      down = { at: { x: e.clientX, y: e.clientY }, t: e.timeStamp };
    };
    const onPointerUp = (e: PointerEvent) => {
      const start = down;
      down = null;
      if (!start || own(e.target)) return;
      const at = { x: e.clientX, y: e.clientY };
      const tapped = e.timeStamp - start.t <= TAP_MS && dist(at, start.at) <= TAP_PX;
      const again =
        tapped && lastTap && e.timeStamp - lastTap.t <= DOUBLE_TAP_MS && dist(at, lastTap.at) <= 40;
      lastTap = tapped && !again ? { at, t: e.timeStamp } : null;
      if (again && view.s > 1) {
        e.stopPropagation();
        show({ s: 1, x: 0, y: 0 });
      }
    };

    const opts = { passive: false } as const;
    root.addEventListener("pointerdown", onPointerDown, true);
    root.addEventListener("pointerup", onPointerUp, true);
    root.addEventListener("touchstart", onTouchStart, opts);
    root.addEventListener("touchmove", onTouchMove, opts);
    root.addEventListener("touchend", onTouchEnd);
    root.addEventListener("touchcancel", onTouchEnd);
    root.addEventListener("wheel", onWheel, opts);
    root.addEventListener("mousedown", onMouseDown);
    root.addEventListener("mousemove", onMouseMove);
    root.addEventListener("click", onClickCapture, true);
    return () => {
      root.removeEventListener("pointerdown", onPointerDown, true);
      root.removeEventListener("pointerup", onPointerUp, true);
      root.removeEventListener("touchstart", onTouchStart);
      root.removeEventListener("touchmove", onTouchMove);
      root.removeEventListener("touchend", onTouchEnd);
      root.removeEventListener("touchcancel", onTouchEnd);
      root.removeEventListener("wheel", onWheel);
      root.removeEventListener("mousedown", onMouseDown);
      root.removeEventListener("mousemove", onMouseMove);
      root.removeEventListener("click", onClickCapture, true);
      if (view.s > 1) onZoomedChange(false);
    };
  }, [ref, active, wheel, onZoomedChange]);
}
