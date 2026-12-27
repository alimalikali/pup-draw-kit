import type { Command } from './commands';
import { AddShapes, History, RemoveShapes, ReplaceShapes } from './commands';
import { EphemeralInk } from './ephemeral';
import type { Point, Rect, Size } from './geometry';
import {
  boundsOfPoints,
  containsPoint,
  containsRect,
  distance,
  inflate,
  rectFromPoints,
  snapAngle,
  snapSquare,
  unionRects,
} from './geometry';
import { hitsInk, pickAttachable, pickShape } from './hitTest';
import { hasDiagram, toMermaid } from './mermaid';
import type { Adornments } from './render';
import { Scene } from './scene';
import type { BoxHandle, Handle } from './selection';
import { boxHandles, pickHandle, resizeBox } from './selection';
import type {
  BoxShape,
  LineEnd,
  LineShape,
  Shape,
  ShapeId,
  ShapeLookup,
  StrokeShape,
  Style,
  TextShape,
} from './shapes';
import {
  fontSizeFor,
  isAttachable,
  isAttachedTo,
  isBox,
  isLine,
  resizeShape,
  resolveLine,
  shapeBounds,
  translateShape,
  visualBounds,
  withLabel,
} from './shapes';
import { tidyStroke } from './tidy';

export const TOOLS = [
  'select',
  'pen',
  'highlighter',
  'eraser',
  'text',
  'line',
  'arrow',
  'connector',
  'rectangle',
  'ellipse',
  'diamond',
  'laser',
  'fade',
] as const;

export type ToolId = (typeof TOOLS)[number];

export interface Modifiers {
  readonly shift: boolean;
}

/** Free text, new or existing. */
export interface FreeTextRequest {
  readonly type: 'text';
  readonly point: Point;
  readonly style: Style;
  readonly fontSize: number;
  readonly existing: TextShape | null;
}

/** Text inside a box, ellipse or diamond. */
export interface LabelRequest {
  readonly type: 'label';
  readonly shape: BoxShape;
}

export type TextRequest = FreeTextRequest | LabelRequest;

export interface EditorHost {
  measureText(text: string, fontSize: number): Size;
  createId(): ShapeId;
  /** Opens a text field. `commitText` ends the request. */
  requestText(request: TextRequest): void;
  /** The style changed while the text field was open. */
  restyleText(request: TextRequest): void;
  /**
   * `append`: one shape was added on top, so finished ink can be painted incrementally.
   * `scene`: finished ink changed. `live`: only previews, selection or fading ink changed.
   */
  onChange(change: Change): void;
}

export type Change = { type: 'append'; shape: Shape } | { type: 'scene' } | { type: 'live' };

type Gesture =
  | { type: 'stroke'; id: ShapeId; kind: 'pen' | 'highlighter'; points: Point[] }
  | { type: 'ephemeral' }
  | { type: 'erase'; last: Point; hit: Set<ShapeId> }
  | {
      type: 'box';
      id: ShapeId;
      kind: 'rectangle' | 'ellipse' | 'diamond';
      origin: Point;
      to: Point;
    }
  /** `next` is the box that a connector dropped on empty canvas creates. */
  | { type: 'line'; line: LineShape; origin: Point; next: BoxShape | null }
  | { type: 'tidied'; stroke: StrokeShape }
  | { type: 'marquee'; origin: Point; to: Point; base: ReadonlySet<ShapeId> }
  | { type: 'move'; origin: Point; onShape: boolean }
  | { type: 'resize'; origin: Point; handle: BoxHandle; from: Rect }
  | { type: 'line-end'; line: LineShape; side: 'start' | 'end' };

const PICK_TOLERANCE = 6;
const ERASER_REACH = 8;
const MIN_POINT_DISTANCE = 1;
const MIN_SHAPE_SIZE = 4;
const SELECTION_PADDING = 6;
const HIGHLIGHTER_WIDTH = 5;
const HIGHLIGHTER_OPACITY = 0.4;
/** Clicking inside a larger box adds free text, because it is probably a frame. */
const MAX_LABELLED_SIZE: Size = { w: 420, h: 300 };

const highlighterStyle = ({ color, width, opacity }: Style): Style => ({
  color,
  width: width * HIGHLIGHTER_WIDTH,
  opacity: opacity * HIGHLIGHTER_OPACITY,
});

const isSameStyle = (a: Style, b: Style): boolean =>
  a.color === b.color && a.width === b.width && a.opacity === b.opacity;

const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Turns pointer input into shapes, previews and undoable commands. */
export class Editor {
  readonly scene = new Scene();
  readonly ink = new EphemeralInk();
  readonly #history = new History(this.scene);
  #tool: ToolId = 'pen';
  #style: Style = { color: '#ff3b30', width: 4, opacity: 1 };
  #selection: ReadonlySet<ShapeId> = new Set();
  #gesture: Gesture | null = null;
  #previews = new Map<ShapeId, Shape>();
  #drafts: readonly Shape[] = [];
  #openText: TextRequest | null = null;
  #lastBox: ShapeId | null = null;
  #attachTarget: ShapeId | null = null;

  constructor(private readonly host: EditorHost) {}

  get tool(): ToolId {
    return this.#tool;
  }

  get style(): Style {
    return this.#style;
  }

  get canUndo(): boolean {
    return this.#history.canUndo;
  }

  get canRedo(): boolean {
    return this.#history.canRedo;
  }

  get isBusy(): boolean {
    return this.#gesture !== null;
  }

  get selection(): ReadonlySet<ShapeId> {
    return this.#selection;
  }

  /** Resolves shapes as they look right now, including shapes being moved or drawn. */
  readonly lookup: ShapeLookup = (id) =>
    this.#previews.get(id) ??
    this.scene.lookup(id) ??
    this.#drafts.find((draft) => draft.id === id);

  get hasDiagram(): boolean {
    return hasDiagram(this.scene.all());
  }

  /** The selection as Mermaid text, or the whole page when it holds no connected shapes. */
  toMermaid(): string | null {
    return toMermaid(this.#selectedShapes()) ?? toMermaid(this.scene.all());
  }

  /** Finished shapes that aren't being changed. */
  staticShapes(): Shape[] {
    const live = this.#liveIds();
    return this.scene.all().filter((shape) => !live.has(shape.id));
  }

  /** Shapes being drawn or changed, in drawing order. */
  liveShapes(): Shape[] {
    if (this.#drafts.length === 0 && this.#previews.size === 0) return [];
    const live = this.#liveIds();
    const erased = this.#gesture?.type === 'erase' ? this.#gesture.hit : null;
    const changing = this.scene
      .all()
      .filter((shape) => live.has(shape.id) && !erased?.has(shape.id))
      .map((shape) => this.#previews.get(shape.id) ?? shape);
    return [...changing, ...this.#drafts];
  }

  adornments(): Adornments {
    const target = this.#attachTarget ? this.lookup(this.#attachTarget) : undefined;
    const gesture = this.#gesture;
    return {
      selection: this.#selectionFrame(),
      handles: gesture ? [] : this.#handles(),
      marquee: gesture?.type === 'marquee' ? rectFromPoints(gesture.origin, gesture.to) : null,
      attachTarget: target ? inflate(shapeBounds(target, this.lookup), SELECTION_PADDING) : null,
    };
  }

  setTool(tool: ToolId): void {
    if (tool === this.#tool) return;
    this.cancel();
    this.#tool = tool;
    if (tool !== 'select') this.#select([]);
    this.host.onChange({ type: 'live' });
  }

  /** Sets the style for new shapes and restyles the current selection. */
  setStyle(style: Style): void {
    const previous = this.#style;
    if (isSameStyle(previous, style)) return;
    this.#style = style;
    if (this.#gesture) return;
    // Only what was picked changes, so shapes keep the rest of their own style.
    const restyle = (current: Style, next = style): Style => ({
      color: previous.color === style.color ? current.color : next.color,
      width: previous.width === style.width ? current.width : next.width,
      opacity: previous.opacity === style.opacity ? current.opacity : next.opacity,
    });
    const open = this.#openText;
    if (open?.type === 'text') {
      this.#openText = {
        ...open,
        style: restyle(open.style),
        fontSize: previous.width === style.width ? open.fontSize : fontSizeFor(style.width),
      };
      this.host.restyleText(this.#openText);
      return;
    }
    const labelled = open && this.scene.lookup(open.shape.id);
    const shapes = labelled ? [labelled] : this.#selectedShapes();
    if (shapes.length === 0) return;
    this.#execute(
      new ReplaceShapes(
        shapes.map((shape) => ({
          ...shape,
          style: restyle(
            shape.style,
            shape.kind === 'highlighter' ? highlighterStyle(style) : style,
          ),
        })),
      ),
    );
    if (labelled) {
      const shape = this.scene.require(labelled.id);
      if (isBox(shape)) this.#openText = { type: 'label', shape };
      if (this.#openText) this.host.restyleText(this.#openText);
    }
  }

  pointerDown(p: Point, modifiers: Modifiers, now: number): void {
    if (this.#gesture) return;
    switch (this.#tool) {
      case 'select':
        this.#beginSelect(p, modifiers);
        break;
      case 'pen':
      case 'highlighter':
        this.#gesture = {
          type: 'stroke',
          id: this.host.createId(),
          kind: this.#tool,
          points: [p],
        };
        this.#updateDraft(modifiers);
        break;
      case 'eraser':
        this.#gesture = { type: 'erase', last: p, hit: new Set() };
        this.#erase(p);
        break;
      case 'text':
        this.#beginText(p);
        return;
      case 'line':
      case 'arrow':
      case 'connector': {
        const start = this.#tool === 'connector' ? this.#attach(p, null) : { point: p };
        const line: LineShape = {
          id: this.host.createId(),
          kind: this.#tool,
          style: this.#style,
          start,
          end: { point: p },
        };
        this.#gesture = { type: 'line', line, origin: p, next: null };
        break;
      }
      case 'rectangle':
      case 'ellipse':
      case 'diamond':
        this.#gesture = {
          type: 'box',
          id: this.host.createId(),
          kind: this.#tool,
          origin: p,
          to: p,
        };
        break;
      case 'laser':
      case 'fade':
        this.#gesture = { type: 'ephemeral' };
        this.ink.begin(this.#tool, this.#style, p, now);
        break;
    }
    this.host.onChange({ type: 'live' });
  }

  /** `points` holds every position since the last call, oldest first. */
  pointerMove(points: readonly Point[], modifiers: Modifiers, now: number): void {
    const gesture = this.#gesture;
    const p = points.at(-1);
    if (!p) return;
    if (!gesture) {
      if (this.#tool === 'connector') this.#hoverAttach(p);
      return;
    }
    switch (gesture.type) {
      case 'stroke':
        this.#extendStroke(gesture.points, points);
        this.#updateDraft(modifiers);
        break;
      case 'ephemeral':
        this.ink.extend(points, now);
        break;
      case 'erase':
        for (const point of points) this.#erase(point);
        return;
      case 'box':
        gesture.to = modifiers.shift ? snapSquare(gesture.origin, p) : p;
        this.#updateDraft(modifiers);
        break;
      case 'line':
        gesture.line = { ...gesture.line, end: this.#lineEndAt(gesture.line, 'end', p, modifiers) };
        gesture.next = this.#nextBox(gesture.line, p, modifiers);
        this.#drafts = gesture.next
          ? [gesture.next, { ...gesture.line, end: { shapeId: gesture.next.id } }]
          : [gesture.line];
        break;
      case 'tidied':
        return;
      case 'marquee':
        gesture.to = p;
        this.#selectWithin(gesture.base, rectFromPoints(gesture.origin, p));
        break;
      default:
        this.#preview(gesture, p, modifiers);
        return;
    }
    this.host.onChange({ type: 'live' });
  }

  /**
   * Turns the pen stroke being drawn into the line, box, ellipse or diamond it resembles.
   * Call it when the pointer rests. Returns false when nothing changed.
   */
  tidy(): boolean {
    const stroke = this.#drafts[0];
    if (this.#gesture?.type !== 'stroke' || stroke?.kind !== 'pen') return false;
    const result = tidyStroke(stroke.points);
    if (!result) return false;
    const { id, style } = stroke;
    this.#drafts = [
      result.kind === 'line'
        ? { id, style, kind: 'line', start: { point: result.start }, end: { point: result.end } }
        : { id, style, kind: result.kind, ...result.bounds },
    ];
    this.#gesture = { type: 'tidied', stroke };
    this.host.onChange({ type: 'live' });
    return true;
  }

  pointerUp(now: number): void {
    const gesture = this.#gesture;
    if (!gesture) return;
    this.#gesture = null;
    this.#attachTarget = null;
    const drafts = this.#drafts;
    const [draft] = drafts;
    const isWorthKeeping =
      drafts.length > 0 && drafts.every((shape) => this.#isWorthKeeping(shape));
    this.#drafts = [];
    const previews = [...this.#previews.values()];
    this.#previews.clear();
    if (gesture.type === 'ephemeral') this.ink.end(now);
    if (gesture.type === 'erase' && gesture.hit.size > 0) {
      this.#execute(new RemoveShapes(gesture.hit));
    } else if (gesture.type === 'tidied') {
      // Two steps, so that one undo brings the rough stroke back.
      this.#history.execute(new AddShapes([gesture.stroke]));
      this.#execute(new ReplaceShapes(drafts));
    } else if (gesture.type === 'line' && gesture.next && isWorthKeeping) {
      this.#execute(new AddShapes(drafts));
      this.#requestText({ type: 'label', shape: gesture.next });
    } else if (draft && isWorthKeeping) {
      this.#history.execute(new AddShapes([draft]));
      this.host.onChange({ type: 'append', shape: draft });
    } else if (previews.length > 0) {
      this.#execute(new ReplaceShapes(previews));
    } else {
      if (gesture.type === 'move' && !gesture.onShape) this.#select([]);
      this.host.onChange({ type: 'live' });
    }
    this.#lastBox = drafts.find(isBox)?.id ?? null;
  }

  /** Abandons the current gesture and leaves the scene as it was. */
  cancel(): void {
    if (!this.#gesture && !this.#attachTarget) return;
    if (this.#gesture?.type === 'ephemeral') this.ink.clear();
    this.#gesture = null;
    this.#drafts = [];
    this.#attachTarget = null;
    this.#previews.clear();
    this.host.onChange({ type: 'scene' });
  }

  /** Opens the text or the label under `p` for editing. Returns false when there is none. */
  editTextAt(p: Point): boolean {
    return this.#editText(pickShape(this.scene.all(), p, PICK_TOLERANCE, this.lookup));
  }

  /** Opens the label or text of the selected shape, or of the box that was just drawn. */
  editCurrentText(): boolean {
    if (this.#gesture) return false;
    const [selected] = this.#selection;
    const id = this.#selection.size === 1 ? selected : this.#lastBox;
    return this.#editText(id ? this.scene.lookup(id) : undefined);
  }

  /** Ends the open request with what was typed. Blank text removes the text or label. */
  commitText(text: string): void {
    const request = this.#openText;
    this.#openText = null;
    if (!request) return;
    const trimmed = text.trimEnd();
    if (request.type === 'label') {
      const shape = this.scene.lookup(request.shape.id);
      const label = trimmed.trim();
      if (isBox(shape) && (shape.label ?? '') !== label) {
        this.#execute(new ReplaceShapes([withLabel(shape, label)]));
      }
      return;
    }
    const { existing, fontSize } = request;
    if (existing && !this.scene.lookup(existing.id)) return;
    if (trimmed.trim() === '') {
      if (existing) this.#execute(new RemoveShapes(new Set([existing.id])));
      return;
    }
    if (existing?.text === trimmed && isSameStyle(existing.style, request.style)) return;
    const shape: TextShape = {
      id: existing?.id ?? this.host.createId(),
      kind: 'text',
      style: request.style,
      text: trimmed,
      fontSize,
      x: request.point.x,
      y: request.point.y,
      ...this.host.measureText(trimmed, fontSize),
    };
    if (existing) {
      this.#execute(new ReplaceShapes([shape]));
    } else {
      this.#history.execute(new AddShapes([shape]));
      this.host.onChange({ type: 'append', shape });
    }
  }

  #requestText(request: TextRequest): void {
    this.#openText = request;
    this.host.requestText(request);
  }

  #editText(shape: Shape | undefined): boolean {
    if (shape?.kind !== 'text' && !isBox(shape)) return false;
    this.cancel();
    this.#select([]);
    this.#requestText(
      shape.kind === 'text'
        ? {
            type: 'text',
            point: { x: shape.x, y: shape.y },
            style: shape.style,
            fontSize: shape.fontSize,
            existing: shape,
          }
        : { type: 'label', shape },
    );
    return true;
  }

  /** The text tool edits what is under it, and otherwise starts new text there. */
  #beginText(p: Point): void {
    const target = pickShape(this.scene.all(), p, PICK_TOLERANCE, this.lookup);
    const isFrame =
      isBox(target) &&
      !target.label &&
      (target.w > MAX_LABELLED_SIZE.w || target.h > MAX_LABELLED_SIZE.h);
    if (!isFrame && this.#editText(target)) return;
    this.#requestText({
      type: 'text',
      point: p,
      style: this.#style,
      fontSize: fontSizeFor(this.#style.width),
      existing: null,
    });
  }

  /** The box to add at the end of a connector that is dropped on empty canvas. */
  #nextBox(line: LineShape, p: Point, { shift }: Modifiers): BoxShape | null {
    if (shift || line.kind !== 'connector' || !('shapeId' in line.start)) return null;
    if ('shapeId' in line.end) return null;
    const from = this.scene.lookup(line.start.shapeId);
    if (!isBox(from)) return null;
    const { w, h, kind } = from;
    const box = { x: p.x - w / 2, y: p.y - h / 2, w, h };
    if (overlaps(inflate(from, SELECTION_PADDING), box)) return null;
    // A new id for every move would be wasteful, so the box borrows the connector's.
    return { id: `${line.id}-next`, kind, style: from.style, ...box };
  }

  undo(): void {
    this.cancel();
    if (this.#history.undo()) this.#afterHistory();
  }

  redo(): void {
    this.cancel();
    if (this.#history.redo()) this.#afterHistory();
  }

  clear(): void {
    this.cancel();
    this.ink.clear();
    this.#select([]);
    if (this.scene.size === 0) this.host.onChange({ type: 'live' });
    else this.#execute(new RemoveShapes(new Set(this.scene.all().map((s) => s.id))));
  }

  selectAll(): void {
    if (this.#gesture) return;
    this.#select(this.scene.all().map((shape) => shape.id));
    this.host.onChange({ type: 'live' });
  }

  clearSelection(): void {
    if (this.#selection.size === 0) return;
    this.#select([]);
    this.host.onChange({ type: 'live' });
  }

  deleteSelection(): void {
    if (this.#gesture || this.#selection.size === 0) return;
    this.#execute(new RemoveShapes(this.#selection));
  }

  nudgeSelection(dx: number, dy: number): void {
    const selected = this.#selectedShapes();
    if (this.#gesture || selected.length === 0) return;
    this.#execute(new ReplaceShapes(selected.map((shape) => translateShape(shape, dx, dy))));
  }

  #execute(command: Command): void {
    this.#history.execute(command);
    this.#afterHistory();
  }

  #afterHistory(): void {
    this.#select([...this.#selection].filter((id) => this.scene.lookup(id)));
    this.host.onChange({ type: 'scene' });
  }

  #select(ids: Iterable<ShapeId>): void {
    this.#selection = new Set(ids);
  }

  #selectedShapes(): Shape[] {
    return [...this.#selection].map((id) => this.scene.require(id));
  }

  #liveIds(): Set<ShapeId> {
    const ids = new Set(this.#previews.keys());
    if (this.#gesture?.type === 'erase') for (const id of this.#gesture.hit) ids.add(id);
    else if (ids.size > 0) {
      for (const shape of this.scene.all()) if (isAttachedTo(shape, ids)) ids.add(shape.id);
    }
    return ids;
  }

  #selectionBounds(): Rect | null {
    return unionRects(
      [...this.#selection].flatMap((id) => {
        const shape = this.lookup(id);
        return shape ? [shapeBounds(shape, this.lookup)] : [];
      }),
    );
  }

  #selectionFrame(): Rect | null {
    const bounds = this.#selectionBounds();
    return bounds && inflate(bounds, SELECTION_PADDING);
  }

  #singleLine(): LineShape | null {
    const [id] = this.#selection;
    const shape = this.#selection.size === 1 && id ? this.scene.lookup(id) : undefined;
    return shape && isLine(shape) ? shape : null;
  }

  #handles(): Handle[] {
    const line = this.#singleLine();
    if (line) {
      const { start, end } = resolveLine(line, this.lookup);
      return [
        { id: 'start', point: start },
        { id: 'end', point: end },
      ];
    }
    const frame = this.#selectionFrame();
    return frame ? boxHandles(frame) : [];
  }

  #beginSelect(p: Point, { shift }: Modifiers): void {
    const line = this.#singleLine();
    const bounds = this.#selectionBounds();
    // People grab a shape by its outline, so a handle only counts outside it.
    const isInside = !line && bounds !== null && containsPoint(inflate(bounds, 1), p);
    const handle = isInside ? undefined : pickHandle(this.#handles(), p);
    if (handle && line && (handle.id === 'start' || handle.id === 'end')) {
      this.#gesture = { type: 'line-end', line, side: handle.id };
      return;
    }
    if (handle && bounds && handle.id !== 'start' && handle.id !== 'end') {
      this.#gesture = { type: 'resize', origin: p, handle: handle.id, from: bounds };
      return;
    }
    const shape = pickShape(this.scene.all(), p, PICK_TOLERANCE, this.lookup);
    if (shape && shift) {
      const next = new Set(this.#selection);
      if (!next.delete(shape.id)) next.add(shape.id);
      this.#select(next);
      return;
    }
    if (shape && !this.#selection.has(shape.id)) this.#select([shape.id]);
    if (shape || (bounds && containsPoint(bounds, p))) {
      this.#gesture = { type: 'move', origin: p, onShape: shape !== undefined };
      return;
    }
    if (!shift) this.#select([]);
    this.#gesture = { type: 'marquee', origin: p, to: p, base: this.#selection };
  }

  #selectWithin(base: ReadonlySet<ShapeId>, area: Rect): void {
    const inside = this.scene
      .all()
      .filter((shape) => containsRect(area, shapeBounds(shape, this.lookup)));
    this.#select([...base, ...inside.map((shape) => shape.id)]);
  }

  #extendStroke(stroke: Point[], points: readonly Point[]): void {
    for (const p of points) {
      const last = stroke.at(-1);
      if (!last || distance(last, p) >= MIN_POINT_DISTANCE) stroke.push(p);
    }
  }

  #updateDraft({ shift }: Modifiers): void {
    const gesture = this.#gesture;
    if (gesture?.type === 'box') {
      this.#drafts = [
        {
          id: gesture.id,
          kind: gesture.kind,
          style: this.#style,
          ...rectFromPoints(gesture.origin, gesture.to),
        },
      ];
    } else if (gesture?.type === 'stroke') {
      const [first] = gesture.points;
      const last = gesture.points.at(-1);
      const straight = shift && first && last ? [first, snapAngle(first, last)] : gesture.points;
      this.#drafts = [
        {
          id: gesture.id,
          kind: gesture.kind,
          style: gesture.kind === 'pen' ? this.#style : highlighterStyle(this.#style),
          points: straight,
        },
      ];
    }
  }

  #erase(p: Point): void {
    const gesture = this.#gesture;
    if (gesture?.type !== 'erase') return;
    // Sample along the path so that a fast swipe doesn't jump over thin shapes.
    const steps = Math.max(1, Math.ceil(distance(gesture.last, p) / ERASER_REACH));
    const { last } = gesture;
    const samples = Array.from({ length: steps }, (_, i) => {
      const t = (i + 1) / steps;
      return { x: last.x + (p.x - last.x) * t, y: last.y + (p.y - last.y) * t };
    });
    const swept = inflate(boundsOfPoints([last, p]), ERASER_REACH);
    const before = gesture.hit.size;
    for (const shape of this.scene.all()) {
      if (gesture.hit.has(shape.id)) continue;
      const bounds = visualBounds(shape, this.lookup);
      const apart =
        bounds.x > swept.x + swept.w ||
        bounds.x + bounds.w < swept.x ||
        bounds.y > swept.y + swept.h ||
        bounds.y + bounds.h < swept.y;
      if (!apart && samples.some((point) => hitsInk(shape, point, ERASER_REACH, this.lookup))) {
        gesture.hit.add(shape.id);
      }
    }
    gesture.last = p;
    if (gesture.hit.size !== before) this.host.onChange({ type: 'scene' });
  }

  #attach(p: Point, exclude: LineEnd | null): LineEnd {
    const target = pickAttachable(this.scene.all(), p, PICK_TOLERANCE, this.lookup);
    const taken = exclude && 'shapeId' in exclude ? exclude.shapeId : null;
    if (!target || target.id === taken) {
      this.#attachTarget = null;
      return { point: p };
    }
    this.#attachTarget = target.id;
    return { shapeId: target.id };
  }

  #hoverAttach(p: Point): void {
    const previous = this.#attachTarget;
    this.#attach(p, null);
    if (previous !== this.#attachTarget) this.host.onChange({ type: 'live' });
  }

  #lineEndAt(line: LineShape, side: 'start' | 'end', p: Point, { shift }: Modifiers): LineEnd {
    const other = side === 'start' ? line.end : line.start;
    if (line.kind === 'connector') return this.#attach(p, other);
    if (!shift) return { point: p };
    const segment = resolveLine(line, this.lookup);
    return { point: snapAngle(side === 'start' ? segment.end : segment.start, p) };
  }

  #preview(
    gesture: Extract<Gesture, { type: 'move' | 'resize' | 'line-end' }>,
    p: Point,
    modifiers: Modifiers,
  ): void {
    const starting = this.#previews.size === 0;
    if (gesture.type === 'line-end') {
      const { line, side } = gesture;
      this.#previews.set(line.id, { ...line, [side]: this.#lineEndAt(line, side, p, modifiers) });
    } else {
      const dx = p.x - gesture.origin.x;
      const dy = p.y - gesture.origin.y;
      if (starting && Math.hypot(dx, dy) < 2) return;
      const change =
        gesture.type === 'move'
          ? (shape: Shape): Shape => translateShape(shape, dx, dy)
          : this.#resizer(gesture, dx, dy, modifiers);
      for (const shape of this.#selectedShapes()) this.#previews.set(shape.id, change(shape));
    }
    // The first preview takes shapes off the finished layer. After that only the live layer moves.
    this.host.onChange({ type: starting ? 'scene' : 'live' });
  }

  #resizer(
    { from, handle }: Extract<Gesture, { type: 'resize' }>,
    dx: number,
    dy: number,
    { shift }: Modifiers,
  ): (shape: Shape) => Shape {
    const to = resizeBox(from, handle, dx, dy, shift);
    return (shape) => resizeShape(shape, from, to);
  }

  #isWorthKeeping(shape: Shape): boolean {
    if (isAttachable(shape)) return Math.max(shape.w, shape.h) >= MIN_SHAPE_SIZE;
    if (!isLine(shape)) return true;
    const { start, end } = resolveLine(shape, this.lookup);
    return distance(start, end) >= MIN_SHAPE_SIZE;
  }
}
