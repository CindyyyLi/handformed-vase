"use client";

import type { VaseDesign } from "@/domain/vase-design";
import { getViewSilhouetteSample } from "@/geometry/vase-mesh";
import type {
  InteractionController,
  InteractionSource,
} from "@/input/interaction-controller";
import {
  createTransformDragContext,
  updateTransformDrag,
  type TransformDragContext,
  type TransformDragTarget,
} from "@/input/modeling-interactions";
import type { ProjectedControl } from "@/input/projected-controls";
import type {
  ViewportGestureTarget,
  ViewportInteractionBridge,
} from "@/input/viewport-bridge";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { TransformTool } from "./StepPanel";

interface VisibleHandle {
  id: string;
  x: number;
  y: number;
  target: TransformDragTarget;
  label: string;
}

export function TransformOverlay({
  active,
  cameraAzimuth,
  cameraZoom,
  design,
  interactionController,
  tool,
  viewportBridge,
}: {
  active: boolean;
  cameraAzimuth: number;
  cameraZoom: number;
  design: VaseDesign;
  interactionController: InteractionController;
  tool: TransformTool;
  viewportBridge: ViewportInteractionBridge;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{
    id: string;
    source: InteractionSource;
    context: TransformDragContext;
  } | null>(null);
  const [size, setSize] = useState({ width: 1, height: 1 });
  const updateSize = useCallback(() => {
    const bounds = svgRef.current?.getBoundingClientRect();
    if (bounds) setSize({ width: bounds.width, height: bounds.height });
  }, []);

  useEffect(() => {
    updateSize();
    const observer = new ResizeObserver(updateSize);
    if (svgRef.current) observer.observe(svgRef.current);
    window.addEventListener("resize", updateSize);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateSize);
    };
  }, [active, updateSize]);

  const handles = useMemo(() => {
    const point = (height: number, side: "left" | "right") => {
      const sample = getViewSilhouetteSample(
        design,
        height,
        cameraAzimuth,
        side,
      );
      return {
        x: size.width / 2 + sample.screenDistance * 0.01 * cameraZoom,
        y: size.height / 2 + (0.5 - height) * design.height * 0.01 * cameraZoom,
      };
    };
    const center = (height: number) => {
      const left = point(height, "left");
      const right = point(height, "right");
      return { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
    };
    if (tool === "lean") {
      const top = center(0.96);
      return [
        {
          id: "transform-lean",
          ...top,
          target: { tool: "lean" as const },
          label: "Lean",
        },
      ];
    }
    if (tool === "twist") {
      const top = point(0.9, "right");
      return [
        {
          id: "transform-twist",
          x: top.x + 24,
          y: top.y,
          target: { tool: "twist" as const },
          label: "Twist",
        },
      ];
    }
    return (["left", "right"] as const).map((side) => {
      const anchor = point(0.72, side);
      return {
        id: `transform-taper-${side}`,
        ...anchor,
        target: { tool: "taper" as const, side },
        label: "Taper",
      };
    });
  }, [cameraAzimuth, cameraZoom, design, size, tool]);

  useEffect(() => {
    if (!active || !svgRef.current) {
      viewportBridge.clearProjectedControls("transform");
      return;
    }
    const bounds = svgRef.current.getBoundingClientRect();
    const controls: ProjectedControl<ViewportGestureTarget>[] = handles.map(
      (handle) => ({
        target: {
          kind: "transform",
          id: handle.id,
          target: handle.target,
        },
        clientX: bounds.left + handle.x,
        clientY: bounds.top + handle.y,
        hitRadius: 32,
        pointerHitRadius: 24,
        magnetRadius: 14,
        priority: 3,
      }),
    );
    viewportBridge.updateProjectedControls("transform", controls);
    return () => viewportBridge.clearProjectedControls("transform");
  }, [active, handles, viewportBridge]);

  const start = (
    event: ReactPointerEvent<SVGGElement>,
    handle: VisibleHandle,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const source: InteractionSource =
      event.pointerType === "touch" ? "touch" : "pointer";
    const id = `transform-${event.pointerId}`;
    if (!interactionController.beginInteraction(source, id)) return;
    dragRef.current = {
      id,
      source,
      context: createTransformDragContext(
        design,
        handle.target,
        { x: event.clientX, y: event.clientY },
        cameraAzimuth,
      ),
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const move = (event: ReactPointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    interactionController.updateInteraction(
      drag.source,
      drag.id,
      updateTransformDrag(
        drag.context,
        { x: event.clientX, y: event.clientY },
        cameraZoom,
      ),
    );
  };

  const finish = (commit: boolean) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (commit) interactionController.commitInteraction(drag.source, drag.id);
    else interactionController.cancelInteraction(drag.source, drag.id);
    dragRef.current = null;
  };

  useEffect(
    () => () => {
      const drag = dragRef.current;
      if (drag) interactionController.cancelInteraction(drag.source, drag.id);
    },
    [interactionController],
  );

  if (!active || (tool === "twist" && design.mode === "wheel")) return null;
  return (
    <svg
      aria-label={`${tool} controls projected on the vase`}
      className="transform-overlay"
      data-testid="transform-overlay"
      onPointerCancel={() => finish(false)}
      onPointerMove={move}
      onPointerUp={() => finish(true)}
      ref={svgRef}
    >
      {handles.map((handle) => (
        <g
          className={`transform-handle ${"side" in handle.target ? handle.target.side : "center"}`}
          data-testid={handle.id}
          key={handle.id}
          onPointerDown={(event) => start(event, handle)}
          role="button"
          tabIndex={0}
        >
          <line x1={size.width / 2} x2={handle.x} y1={handle.y} y2={handle.y} />
          <circle cx={handle.x} cy={handle.y} r={9} />
          <text x={handle.x} y={handle.y - 15}>
            {handle.label}
          </text>
        </g>
      ))}
    </svg>
  );
}
