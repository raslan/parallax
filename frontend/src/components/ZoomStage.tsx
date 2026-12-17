import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  TransformComponent,
  TransformWrapper,
  type ReactZoomPanPinchRef,
} from "react-zoom-pan-pinch";
import { MAX_ZOOM, wheelZoom } from "@/lib/wheelZoom";

/**
 * Pinch, scroll-wheel and double-tap zoom around one photo. Panning is off at 1x so the viewer's
 * own swipe keeps paging; once zoomed, a one-finger drag pans. `onZoomedChange` tells the viewer
 * when to stop treating a drag as a swipe. Mount it per file (`key`) so a new file starts at 1x.
 */
export function ZoomStage({
  children,
  wheel,
  onZoomedChange,
}: {
  children: ReactNode;
  wheel: boolean;
  onZoomedChange: (zoomed: boolean) => void;
}) {
  const [zoomed, setZoomed] = useState(false);
  const zoom = useRef<ReactZoomPanPinchRef>(null);
  const root = useRef<HTMLDivElement>(null);

  // The library's own wheel zoom adds a fixed step per notch; ours scales, matching the video.
  useEffect(() => {
    const el = root.current;
    if (!wheel || !el) return;
    const onWheel = (e: WheelEvent) => {
      const api = zoom.current;
      const box = api?.instance.wrapperComponent;
      const content = api?.instance.contentComponent;
      if (!api || !box || !content) return;
      e.preventDefault();
      const { scale, positionX, positionY } = api.instance.state;
      const next = wheelZoom(scale, e);
      if (next === scale) return;
      const rect = content.getBoundingClientRect();
      // Keep the point under the pointer still, without dragging an edge inside the box.
      const axis = (position: number, offset: number, size: number) =>
        Math.min(0, Math.max(size * (1 - next), position - (offset / scale) * (next - scale)));
      void api.setTransform(
        axis(positionX, e.clientX - rect.left, box.offsetWidth),
        axis(positionY, e.clientY - rect.top, box.offsetHeight),
        next,
        0,
      );
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [wheel]);

  return (
    <div ref={root} className="contents">
      <TransformWrapper
        ref={zoom}
        minScale={1}
        maxScale={MAX_ZOOM}
        panning={{ disabled: !zoomed, velocityDisabled: true }}
        wheel={{ disabled: true }}
        doubleClick={{ mode: "reset", animationTime: 200 }}
        onTransform={(_, state) => {
          const now = state.scale > 1;
          setZoomed(now);
          onZoomedChange(now);
        }}
      >
        <TransformComponent
          wrapperStyle={{ width: "100%", height: "100%" }}
          contentStyle={{
            width: "100%",
            height: "100%",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {children}
        </TransformComponent>
      </TransformWrapper>
    </div>
  );
}
