import type { PlanPoint, PlanPosition, Schematic } from "@infralink/domain";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../design-system/index.ts";
import { clamp, clientPoint, ink, inkMap, roomAnchors, markerLayout } from "./annotations.ts";
import type { Selection } from "./plan-edit.ts";
import { refNumber, roomZone, zoneIndex } from "./plan-edit.ts";

export type MarkMode =
  | { readonly kind: "position" }
  | { readonly kind: "room"; readonly points: ReadonlyArray<PlanPoint>; readonly id?: string }
  | { readonly kind: "move"; readonly id: string };
type Props = {
  readonly pdf: Pick<PDFDocumentProxy, "getPage">;
  readonly page: number;
  readonly drawing: Schematic;
  readonly select: (next: Selection) => void;
  readonly selection: Selection;
  readonly zoom: number;
  readonly editable: boolean;
  readonly mode: MarkMode | undefined;
  readonly click: (point: PlanPoint) => void;
  readonly move: (id: string, point: PlanPoint) => void;
  readonly marks: boolean;
};

const percent = (value: number) => 100 * value + "%";
const pointList = (points: ReadonlyArray<PlanPoint>) =>
  points.map((p) => p.x + "," + p.y).join(" ");

async function renderPage(page: PDFPageProxy, canvas: HTMLCanvasElement, signal: AbortSignal) {
  const { width, height } = page.getViewport({ scale: 1 });
  const scale = Math.min(
    4,
    5200 / Math.max(width, height),
    Math.sqrt(16_000_000 / (width * height)),
  );
  const viewport = page.getViewport({ scale });
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const render = page.render({ canvas, viewport });
  signal.addEventListener("abort", () => render.cancel(), { once: true });
  await render.promise;
}

// Die Callback-Referenz gehört zum Stand beim Greifen. Ein neuer Stand muss danach
// über FA-708 zusammengeführt werden, auch wenn er während der Geste eintrifft.
type Drag = {
  readonly position: PlanPoint;
  readonly id: string;
  readonly move: Props["move"];
  readonly x: number;
  readonly y: number;
};
function offset(element: HTMLElement, start: Drag, end: { clientX: number; clientY: number }) {
  return {
    x: clamp(start.position.x + (end.clientX - start.x) / element.clientWidth),
    y: clamp(start.position.y + (end.clientY - start.y) / element.clientHeight),
  };
}

function nextPoint(event: KeyboardEvent, p: PlanPoint, step: number) {
  const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
  const dy = event.key === "ArrowDown" ? step : event.key === "ArrowUp" ? -step : 0;
  if (!dx && !dy) {
    return;
  }
  event.preventDefault();
  return { x: clamp(p.x + dx), y: clamp(p.y + dy) };
}

/** Ein frei positionierbares Fadenkreuz für die Bedienung ohne Maus. */
function PlacePoint({
  initial,
  click,
}: {
  readonly initial?: PlanPoint | undefined;
  readonly click: (p: PlanPoint) => void;
}) {
  const [point, setPoint] = useState<PlanPoint>({ x: initial?.x ?? 0.5, y: initial?.y ?? 0.5 });
  const button = useRef<HTMLButtonElement>(null);
  const aim = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    button.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    aim.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [point]);
  const location =
    Math.round(point.x * 100) + " % von links, " + Math.round(point.y * 100) + " % von oben";
  return (
    <>
      <Button
        ref={button}
        className="plan-place"
        aria-label={"Punkt im Plan setzen · Pfeiltasten, dann Eingabetaste · " + location}
        onKeyDown={(event) => {
          const next = nextPoint(event, point, event.shiftKey ? 0.1 : 0.01);
          if (next) {
            setPoint(next);
          }
        }}
        onClick={(event) =>
          click(
            event.detail === 0
              ? point
              : clientPoint(event.currentTarget, event.clientX, event.clientY),
          )
        }
      />
      <span
        ref={aim}
        className="plan-aim plan-key-aim"
        style={{ left: percent(point.x), top: percent(point.y) }}
        aria-hidden="true"
      >
        +
      </span>
    </>
  );
}

/** Die Seite wird nur beim Seitenwechsel gerendert. SVG, Buttons und Entwurf liegen darüber. */
export function PlanSheet({
  pdf,
  page,
  drawing,
  selection,
  select,
  zoom,
  editable,
  mode,
  move,
  click,
  marks,
}: Props) {
  const sheet = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag | undefined>(undefined);
  const [ghost, setGhost] = useState<PlanPoint>();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const selected = selection.kind === "position" ? selection.id : null;
  const anchors = useMemo(
    () =>
      drawing.positions.flatMap((p, index) =>
        p.page === page ? [{ position: p, number: refNumber(index) }] : [],
      ),
    [drawing.positions, page],
  );
  const [background, setBackground] = useState<ReturnType<typeof inkMap>>();
  const roomMarks = useMemo(() => roomAnchors(drawing.rooms, page), [drawing.rooms, page]);
  const labels = useMemo(
    () =>
      markerLayout(
        [...anchors.map((a) => a.position), ...roomMarks],
        size.width,
        size.height,
        24,
        background,
      ),
    [anchors, roomMarks, background, size],
  );
  useEffect(() => {
    const target = canvas.current;
    const box = sheet.current;
    if (!target || !box) {
      return;
    }
    const abort = new AbortController();
    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
      }
    });
    observer.observe(box);
    void pdf
      .getPage(page)
      .then(async (source) => {
        if (abort.signal.aborted) {
          return;
        }
        await renderPage(source, target, abort.signal);
        if (!abort.signal.aborted) {
          setBackground(inkMap(target));
          setState("ready");
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) {
          setState("failed");
        }
      });
    return () => {
      abort.abort();
      observer.disconnect();
    };
  }, [pdf, page]);

  useEffect(() => {
    if ((selected || selection.kind === "room") && state === "ready" && marks) {
      sheet.current
        ?.querySelector('[aria-pressed="true"]')
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [selected, selection, state, marks, zoom]);

  function start(event: ReactPointerEvent<HTMLButtonElement>, p: PlanPosition) {
    if (!editable || !event.isPrimary || event.button !== 0) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      position: { x: p.x, y: p.y },
      id: p.id,
      move,
      x: event.clientX,
      y: event.clientY,
    };
  }
  function preview(event: ReactPointerEvent<HTMLButtonElement>) {
    const startAt = drag.current;
    if (!startAt || !sheet.current || !event.currentTarget.hasPointerCapture(event.pointerId)) {
      return;
    }
    if (Math.hypot(event.clientX - startAt.x, event.clientY - startAt.y) > 3) {
      setGhost(offset(sheet.current, startAt, event));
    }
  }
  function cancel() {
    drag.current = undefined;
    setGhost(undefined);
  }
  function finish(event: ReactPointerEvent<HTMLButtonElement>) {
    const startAt = drag.current;
    if (!startAt || !sheet.current || !event.currentTarget.hasPointerCapture(event.pointerId)) {
      return;
    }
    if (Math.hypot(event.clientX - startAt.x, event.clientY - startAt.y) > 3) {
      if (editable) {
        startAt.move(startAt.id, offset(sheet.current, startAt, event));
      }
    }
    cancel();
  }
  function nudge(event: KeyboardEvent, p: PlanPosition) {
    if (!editable) {
      return;
    }
    const next = nextPoint(event, p, event.shiftKey ? 0.01 : 0.001);
    if (next) {
      move(p.id, next);
    }
  }

  const show = state === "ready" && size.width > 0 && marks;
  return (
    <div
      className="plan-viewport"
      tabIndex={0}
      role="region"
      aria-label="Planansicht, mit Pfeiltasten scrollen"
    >
      {state === "loading" ? <p role="status">Seite wird gezeichnet …</p> : null}
      {state === "failed" ? (
        <p role="alert">Seite nicht lesbar. Bitte die Originaldatei prüfen.</p>
      ) : null}
      <div
        ref={sheet}
        className="plan-sheet"
        style={{ width: percent(zoom) }}
        hidden={state === "failed"}
      >
        <canvas ref={canvas} aria-label={"Originalplan, Seite " + page} role="img" />
        {show ? (
          <svg
            className="plan-lines"
            aria-hidden="true"
            viewBox="0 0 1 1"
            preserveAspectRatio="none"
          >
            {drawing.rooms.map((room) => {
              if (room.page !== page || !room.outline.length) {
                return null;
              }
              const index = roomZone(drawing, room.id);
              const highlight =
                (selection.kind === "room" && selection.id === room.id) ||
                (selection.kind === "zone" &&
                  drawing.zones.some((z) => z.id === selection.id && z.roomId === room.id));
              return (
                <polygon
                  key={room.id}
                  points={pointList(room.outline)}
                  stroke={ink(index)}
                  strokeWidth={highlight ? 3 : 1.5}
                  fill={ink(index)}
                  fillOpacity={highlight ? 0.19 : 0.055}
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
            {roomMarks.map((p, i) => {
              const tag = labels[anchors.length + i];
              return tag ? (
                <line
                  key={p.room.id}
                  x1={p.x}
                  y1={p.y}
                  x2={tag.x}
                  y2={tag.y}
                  stroke={ink(roomZone(drawing, p.room.id))}
                  strokeWidth={1.2}
                  vectorEffect="non-scaling-stroke"
                />
              ) : null;
            })}
            {anchors.map(({ position: p }, i) => {
              const label = labels[i];
              return label ? (
                <line
                  key={p.id}
                  x1={p.x}
                  y1={p.y}
                  x2={label.x}
                  y2={label.y}
                  stroke={
                    selected === p.id ? "var(--accent-light)" : ink(zoneIndex(drawing, p.zoneId))
                  }
                  strokeWidth={selected === p.id ? 2.5 : 1.2}
                  vectorEffect="non-scaling-stroke"
                />
              ) : null;
            })}
            {mode?.kind === "room" ? (
              <polyline
                points={pointList(mode.points)}
                stroke="var(--accent-light)"
                strokeWidth={2}
                fill="var(--accent-soft-light)"
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
          </svg>
        ) : null}
        {show
          ? anchors.map(({ position: p, number }, i) => {
              const tag = labels[i];
              if (!tag) {
                return null;
              }
              const title = number + " · " + p.label + (p.bmk ? " · " + p.bmk : "");
              const color = ink(zoneIndex(drawing, p.zoneId));
              return (
                <div key={p.id}>
                  <span
                    aria-hidden="true"
                    className="plan-anchor"
                    style={{ left: percent(p.x), top: percent(p.y), color }}
                  />
                  <button
                    type="button"
                    className="plan-marker"
                    title={title}
                    aria-label={title}
                    aria-pressed={selected === p.id}
                    data-move={editable}
                    data-group={selection.kind === "zone" && selection.id === p.zoneId}
                    disabled={!!mode}
                    style={{ left: percent(tag.x), top: percent(tag.y), color }}
                    onClick={() => select({ kind: "position", id: p.id })}
                    onPointerDown={(event) => start(event, p)}
                    onPointerMove={preview}
                    onPointerUp={finish}
                    onLostPointerCapture={cancel}
                    onPointerCancel={cancel}
                    onKeyDown={(event) => nudge(event, p)}
                  >
                    {number}
                  </button>
                </div>
              );
            })
          : null}
        {show
          ? roomMarks.map(({ room, number }, i) => {
              const tag = labels[anchors.length + i];
              const description = "Planraum " + number + " · " + room.name;
              return tag ? (
                <button
                  key={room.id}
                  type="button"
                  className="plan-marker plan-room-number"
                  title={description}
                  aria-label={description}
                  aria-pressed={selection.kind === "room" && selection.id === room.id}
                  disabled={!!mode}
                  style={{
                    left: percent(tag.x),
                    top: percent(tag.y),
                    color: ink(roomZone(drawing, room.id)),
                  }}
                  onClick={() => select({ kind: "room", id: room.id })}
                >
                  {number}
                </button>
              ) : null;
            })
          : null}
        {ghost ? (
          <span className="plan-aim" style={{ left: percent(ghost.x), top: percent(ghost.y) }} />
        ) : null}
        {mode?.kind === "room"
          ? mode.points.map((p, i) => (
              <span
                key={i}
                className="plan-aim"
                style={{ left: percent(p.x), top: percent(p.y) }}
              />
            ))
          : null}
        {mode && state === "ready" ? (
          <PlacePoint
            key={mode.kind}
            click={click}
            initial={
              mode.kind === "move" ? drawing.positions.find((p) => p.id === mode.id) : undefined
            }
          />
        ) : null}
      </div>
    </div>
  );
}
