import { useState, type ReactNode } from "react";
import { TransformComponent, TransformWrapper } from "react-zoom-pan-pinch";

const MAX_SCALE = 6;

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
  return (
    <TransformWrapper
      minScale={1}
      maxScale={MAX_SCALE}
      panning={{ disabled: !zoomed, velocityDisabled: true }}
      wheel={{ disabled: !wheel, step: 0.2 }}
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
  );
}
