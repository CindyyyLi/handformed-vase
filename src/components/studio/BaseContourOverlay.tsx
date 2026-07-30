"use client";

import {
  createAvailablePointId,
  sampleCustomCrossSectionRadius,
} from "@/domain/parametric-curves";
import {
  CUSTOM_CROSS_SECTION_MAX_POINTS,
  type VaseDesign,
} from "@/domain/vase-design";
import type { BaseClayFeedback } from "@/gesture/base-clay-types";
import { getCrossSectionPoint } from "@/geometry/vase-mesh";
import {
  presetProportionCommand,
  wrappedAngularDistance,
} from "@/input/base-clay";
import type {
  InteractionController,
  InteractionSource,
} from "@/input/interaction-controller";
import { crossSectionCursorValue } from "@/input/modeling-interactions";
import type { ProjectedControl } from "@/input/projected-controls";
import type {
  ProjectedHoverState,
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

interface BasePointDrag {
  kind: "point";
  interactionId: string;
  source: InteractionSource;
  pointId: string;
  add: boolean;
  centerX: number;
  centerY: number;
  unitRadiusPx: number;
}

interface BaseProportionDrag {
  kind: "proportion";
  interactionId: string;
  source: InteractionSource;
  axis: "x" | "z";
  sign: -1 | 1;
  startClientCoordinate: number;
  unitRadiusPx: number;
  snapshot: VaseDesign;
}

type BaseDrag = BasePointDrag | BaseProportionDrag;

export function BaseContourOverlay({
  active,
  cameraZoom,
  design,
  interactionController,
  onSelectPoint,
  selectedPointId,
  viewportBridge,
  gestureHover,
  clayFeedback,
}: {
  active: boolean;
  cameraZoom: number;
  design: VaseDesign;
  interactionController: InteractionController;
  onSelectPoint: (pointId: string | null) => void;
  selectedPointId: string | null;
  viewportBridge: ViewportInteractionBridge;
  gestureHover: ProjectedHoverState;
  clayFeedback: BaseClayFeedback;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<BaseDrag | null>(null);
  const [size, setSize] = useState({ width: 1, height: 1 });
  const [pointerHoverId, setPointerHoverId] = useState<string | null>(null);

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

  const geometry = useMemo(() => {
    const centerX = size.width / 2;
    const centerY = size.height / 2;
    const toScreen = (angle: number, source = design) => {
      const point = getCrossSectionPoint(source, 0, angle);
      return {
        x: centerX + point.x * 0.01 * cameraZoom,
        y: centerY + point.z * 0.01 * cameraZoom,
        point,
      };
    };
    const path = Array.from({ length: 129 }, (_, index) => {
      const screen = toScreen((index / 128) * Math.PI * 2);
      return `${index === 0 ? "M" : "L"} ${screen.x.toFixed(2)} ${screen.y.toFixed(2)}`;
    }).join(" ");
    const points = design.customCrossSection.map((point) => {
      const screen = toScreen(point.angle);
      const physicalRadius = Math.hypot(screen.point.x, screen.point.z);
      return {
        ...point,
        x: screen.x,
        y: screen.y,
        unitRadiusPx:
          (physicalRadius * 0.01 * cameraZoom) /
          Math.max(0.01, point.radiusScale),
      };
    });
    const additions = points.map((point, index) => {
      const next = points[(index + 1) % points.length];
      const nextAngle =
        index === points.length - 1 ? next.angle + Math.PI * 2 : next.angle;
      const angle = point.angle + (nextAngle - point.angle) / 2;
      const normalizedAngle = angle % (Math.PI * 2);
      const radiusScale = sampleCustomCrossSectionRadius(
        design.customCrossSection,
        normalizedAngle,
      );
      const screen = toScreen(normalizedAngle);
      const physicalRadius = Math.hypot(screen.point.x, screen.point.z);
      return {
        angle: normalizedAngle,
        radiusScale,
        x: screen.x,
        y: screen.y,
        unitRadiusPx:
          (physicalRadius * 0.01 * cameraZoom) / Math.max(0.01, radiusScale),
      };
    });
    const outline = Array.from({ length: 96 }, (_, index) => {
      const angle = (index / 96) * Math.PI * 2;
      const screen = toScreen(angle);
      const physicalRadius = Math.hypot(screen.point.x, screen.point.z);
      const radiusScale = sampleCustomCrossSectionRadius(
        design.customCrossSection,
        angle,
      );
      return {
        angle,
        radiusScale,
        x: screen.x,
        y: screen.y,
        unitRadiusPx:
          (physicalRadius * 0.01 * cameraZoom) / Math.max(0.01, radiusScale),
      };
    });
    const proportions =
      design.crossSection === "custom"
        ? []
        : (
            [
              {
                axis: "x" as const,
                sign: 1 as const,
                point: outline.reduce((best, point) =>
                  point.x > best.x ? point : best,
                ),
              },
              {
                axis: "x" as const,
                sign: -1 as const,
                point: outline.reduce((best, point) =>
                  point.x < best.x ? point : best,
                ),
              },
              {
                axis: "z" as const,
                sign: 1 as const,
                point: outline.reduce((best, point) =>
                  point.y > best.y ? point : best,
                ),
              },
              {
                axis: "z" as const,
                sign: -1 as const,
                point: outline.reduce((best, point) =>
                  point.y < best.y ? point : best,
                ),
              },
            ] as const
          ).map(({ axis, sign, point }) => ({
            axis,
            sign,
            id: `base-proportion-${axis}-${sign > 0 ? "positive" : "negative"}`,
            x: point.x,
            y: point.y,
            unitRadiusPx:
              Math.hypot(point.x - centerX, point.y - centerY) /
              Math.max(0.01, design.baseTransform.scale[axis]),
          }));
    const ghostDesign = clayFeedback.ghostCrossSection
      ? { ...design, customCrossSection: clayFeedback.ghostCrossSection }
      : null;
    const ghostPath = ghostDesign
      ? Array.from({ length: 129 }, (_, index) => {
          const screen = toScreen((index / 128) * Math.PI * 2, ghostDesign);
          return `${index === 0 ? "M" : "L"} ${screen.x.toFixed(2)} ${screen.y.toFixed(2)}`;
        }).join(" ")
      : null;
    const contactArc =
      clayFeedback.contactAngle !== null && clayFeedback.falloffRadius !== null
        ? Array.from({ length: 97 }, (_, index) => {
            const angle = (index / 96) * Math.PI * 2;
            if (
              wrappedAngularDistance(angle, clayFeedback.contactAngle!) >
              clayFeedback.falloffRadius!
            ) {
              return null;
            }
            const screen = toScreen(angle);
            return { angle, x: screen.x, y: screen.y };
          })
            .filter(
              (point): point is { angle: number; x: number; y: number } =>
                point !== null,
            )
            .sort(
              (first, second) =>
                Math.atan2(
                  Math.sin(first.angle - clayFeedback.contactAngle!),
                  Math.cos(first.angle - clayFeedback.contactAngle!),
                ) -
                Math.atan2(
                  Math.sin(second.angle - clayFeedback.contactAngle!),
                  Math.cos(second.angle - clayFeedback.contactAngle!),
                ),
            )
            .map(
              (point, index) =>
                `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`,
            )
            .join(" ")
        : null;
    return {
      additions,
      centerX,
      centerY,
      contactArc,
      ghostPath,
      outline,
      path,
      points,
      proportions,
    };
  }, [cameraZoom, clayFeedback, design, size]);

  useEffect(() => {
    if (!active || !svgRef.current) {
      viewportBridge.clearProjectedControls("base-contour");
      return;
    }
    const bounds = svgRef.current.getBoundingClientRect();
    const nextPointId = createAvailablePointId(
      "cross",
      design.customCrossSection.map((point) => point.id),
    );
    const custom = design.crossSection === "custom";
    const controls: ProjectedControl<ViewportGestureTarget>[] = [
      ...(custom ? geometry.points : []).map((point) => ({
        target: {
          kind: "base-point" as const,
          id: `base-${point.id}`,
          pointId: point.id,
          centerClientX: bounds.left + geometry.centerX,
          centerClientY: bounds.top + geometry.centerY,
          targetClientX: bounds.left + point.x,
          targetClientY: bounds.top + point.y,
          unitRadiusPx: point.unitRadiusPx,
        },
        clientX: bounds.left + point.x,
        clientY: bounds.top + point.y,
        hitRadius: 32,
        pointerHitRadius: 24,
        magnetRadius: 14,
        priority: 3,
      })),
      ...(custom && geometry.points.length < CUSTOM_CROSS_SECTION_MAX_POINTS
        ? geometry.additions.map((addition, index) => ({
            target: {
              kind: "base-add" as const,
              id: `base-add-${index}`,
              pointId: nextPointId,
              angle: addition.angle,
              radiusScale: addition.radiusScale,
              centerClientX: bounds.left + geometry.centerX,
              centerClientY: bounds.top + geometry.centerY,
              targetClientX: bounds.left + addition.x,
              targetClientY: bounds.top + addition.y,
              unitRadiusPx: addition.unitRadiusPx,
            },
            clientX: bounds.left + addition.x,
            clientY: bounds.top + addition.y,
            hitRadius: 32,
            pointerHitRadius: 22,
            magnetRadius: 12,
          }))
        : []),
      ...geometry.proportions.map((proportion) => ({
        target: {
          kind: "base-proportion" as const,
          id: proportion.id,
          axis: proportion.axis,
          sign: proportion.sign,
          centerClientX: bounds.left + geometry.centerX,
          centerClientY: bounds.top + geometry.centerY,
          targetClientX: bounds.left + proportion.x,
          targetClientY: bounds.top + proportion.y,
          unitRadiusPx: proportion.unitRadiusPx,
        },
        clientX: bounds.left + proportion.x,
        clientY: bounds.top + proportion.y,
        hitRadius: 38,
        pointerHitRadius: 28,
        magnetRadius: 18,
        priority: 4,
      })),
      ...geometry.outline.map((sample, index) => ({
        target: {
          kind: "base-outline" as const,
          id: `base-outline-${index}`,
          pointId: nextPointId,
          angle: sample.angle,
          radiusScale: sample.radiusScale,
          centerClientX: bounds.left + geometry.centerX,
          centerClientY: bounds.top + geometry.centerY,
          targetClientX: bounds.left + sample.x,
          targetClientY: bounds.top + sample.y,
          unitRadiusPx: sample.unitRadiusPx,
        },
        clientX: bounds.left + sample.x,
        clientY: bounds.top + sample.y,
        hitRadius: 58,
        pointerHitRadius: 0,
        magnetRadius: 24,
        priority: 1,
      })),
    ];
    viewportBridge.updateProjectedControls("base-contour", controls);
    return () => viewportBridge.clearProjectedControls("base-contour");
  }, [
    active,
    design.crossSection,
    design.customCrossSection,
    geometry,
    viewportBridge,
  ]);

  const startDrag = (
    event: ReactPointerEvent<SVGElement>,
    pointId: string,
    unitRadiusPx: number,
    add: boolean,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const source: InteractionSource =
      event.pointerType === "touch" ? "touch" : "pointer";
    const interactionId = `base-${event.pointerId}`;
    if (!interactionController.beginInteraction(source, interactionId)) return;
    const bounds = svgRef.current?.getBoundingClientRect();
    if (!bounds) {
      interactionController.cancelInteraction(source, interactionId);
      return;
    }
    dragRef.current = {
      kind: "point",
      interactionId,
      source,
      pointId,
      add,
      centerX: bounds.left + geometry.centerX,
      centerY: bounds.top + geometry.centerY,
      unitRadiusPx,
    };
    onSelectPoint(pointId);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const startProportionDrag = (
    event: ReactPointerEvent<SVGElement>,
    proportion: (typeof geometry.proportions)[number],
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const source: InteractionSource =
      event.pointerType === "touch" ? "touch" : "pointer";
    const interactionId = `base-proportion-${event.pointerId}`;
    if (!interactionController.beginInteraction(source, interactionId)) return;
    dragRef.current = {
      kind: "proportion",
      interactionId,
      source,
      axis: proportion.axis,
      sign: proportion.sign,
      startClientCoordinate:
        proportion.axis === "x" ? event.clientX : event.clientY,
      unitRadiusPx: proportion.unitRadiusPx,
      snapshot: structuredClone(design),
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const updateDrag = (event: ReactPointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.kind === "proportion") {
      const coordinate = drag.axis === "x" ? event.clientX : event.clientY;
      interactionController.updateInteraction(
        drag.source,
        drag.interactionId,
        presetProportionCommand(
          drag.snapshot,
          drag.axis,
          drag.sign,
          coordinate - drag.startClientCoordinate,
          drag.unitRadiusPx,
        ),
      );
      return;
    }
    const value = crossSectionCursorValue(
      { x: drag.centerX, y: drag.centerY },
      drag.unitRadiusPx,
      { x: event.clientX, y: event.clientY },
    );
    interactionController.updateInteraction(
      drag.source,
      drag.interactionId,
      drag.add
        ? {
            type: "ADD_CROSS_SECTION_POINT",
            point: { id: drag.pointId, ...value },
          }
        : {
            type: "MOVE_CROSS_SECTION_POINT",
            pointId: drag.pointId,
            ...value,
          },
    );
  };

  const finishDrag = (commit: boolean) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (commit) {
      interactionController.commitInteraction(drag.source, drag.interactionId);
    } else {
      interactionController.cancelInteraction(drag.source, drag.interactionId);
    }
    dragRef.current = null;
  };

  useEffect(
    () => () => {
      const drag = dragRef.current;
      if (drag) {
        interactionController.cancelInteraction(
          drag.source,
          drag.interactionId,
        );
      }
    },
    [interactionController],
  );

  if (!active) return null;
  const addPointId = createAvailablePointId(
    "cross",
    design.customCrossSection.map((point) => point.id),
  );
  return (
    <div
      className="base-contour-layer hand-shaping-active clay-mode"
      data-clay-phase={clayFeedback.phase}
      data-gesture-method="hand-shaping"
      data-testid="base-contour-layer"
    >
      <svg
        aria-label="Base controls projected on the vase"
        height="100%"
        onPointerCancel={() => finishDrag(false)}
        onPointerMove={updateDrag}
        onPointerUp={() => finishDrag(true)}
        ref={svgRef}
        width="100%"
      >
        {geometry.ghostPath ? (
          <path className="base-contour-ghost" d={`${geometry.ghostPath} Z`} />
        ) : null}
        <path className="base-contour-path" d={`${geometry.path} Z`} />
        {geometry.contactArc ? (
          <path className="base-contact-arc" d={geometry.contactArc} />
        ) : null}
        {design.crossSection === "custom" &&
        design.customCrossSection.length < CUSTOM_CROSS_SECTION_MAX_POINTS
          ? geometry.additions.map((addition, index) => (
              <g
                className={`base-add-control ${pointerHoverId === `base-add-${index}` || gestureHover.id === `base-add-${index}` ? "hovered" : ""} ${gestureHover.id === `base-add-${index}` && gestureHover.armed ? "armed" : ""}`}
                data-testid={`base-add-${index}`}
                key={`add-${index}`}
                onPointerEnter={() => setPointerHoverId(`base-add-${index}`)}
                onPointerLeave={() => setPointerHoverId(null)}
                onPointerDown={(event) => {
                  startDrag(event, addPointId, addition.unitRadiusPx, true);
                  interactionController.updateInteraction(
                    event.pointerType === "touch" ? "touch" : "pointer",
                    `base-${event.pointerId}`,
                    {
                      type: "ADD_CROSS_SECTION_POINT",
                      point: {
                        id: addPointId,
                        angle: addition.angle,
                        radiusScale: addition.radiusScale,
                      },
                    },
                  );
                }}
                role="button"
                tabIndex={0}
              >
                <circle
                  className="base-add-hit"
                  cx={addition.x}
                  cy={addition.y}
                  r={30}
                />
                {pointerHoverId === `base-add-${index}` ||
                gestureHover.id === `base-add-${index}` ? (
                  <>
                    <circle cx={addition.x} cy={addition.y} r={8} />
                    <text x={addition.x} y={addition.y + 3}>
                      +
                    </text>
                  </>
                ) : null}
              </g>
            ))
          : null}
        {design.crossSection === "custom"
          ? geometry.points.map((point) => (
              <g
                aria-label={`Base contour point ${point.id}`}
                className={`base-point-control ${selectedPointId === point.id ? "selected" : ""} ${gestureHover.id === `base-${point.id}` ? "hovered" : ""}`}
                data-testid={`base-projected-point-${point.id}`}
                key={point.id}
                onPointerDown={(event) =>
                  startDrag(event, point.id, point.unitRadiusPx, false)
                }
                role="button"
                tabIndex={0}
              >
                <line
                  x1={geometry.centerX}
                  x2={point.x}
                  y1={geometry.centerY}
                  y2={point.y}
                />
                <circle
                  cx={point.x}
                  cy={point.y}
                  r={selectedPointId === point.id ? 8 : 6}
                />
              </g>
            ))
          : null}
        {geometry.proportions.map((proportion) => (
          <g
            aria-label={`Adjust Base ${proportion.axis === "x" ? "width" : "depth"}`}
            className={`base-proportion-control ${gestureHover.id === proportion.id ? "hovered" : ""}`}
            data-testid={proportion.id}
            key={proportion.id}
            onPointerDown={(event) => startProportionDrag(event, proportion)}
            role="button"
            tabIndex={0}
          >
            <line
              x1={geometry.centerX}
              x2={proportion.x}
              y1={geometry.centerY}
              y2={proportion.y}
            />
            <circle cx={proportion.x} cy={proportion.y} r={7} />
          </g>
        ))}
      </svg>
    </div>
  );
}
