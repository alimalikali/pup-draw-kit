import { center } from './geometry';
import type { AttachableShape, LineShape, Shape } from './shapes';
import { isAttachable, isLine } from './shapes';

interface Edge {
  readonly line: LineShape;
  readonly from: AttachableShape;
  readonly to: AttachableShape;
}

function edgesOf(shapes: readonly Shape[]): Edge[] {
  const byId = new Map(shapes.map((shape) => [shape.id, shape]));
  return shapes.filter(isLine).flatMap((line) => {
    const from = 'shapeId' in line.start ? byId.get(line.start.shapeId) : undefined;
    const to = 'shapeId' in line.end ? byId.get(line.end.shapeId) : undefined;
    return isAttachable(from) && isAttachable(to) ? [{ line, from, to }] : [];
  });
}

export const hasDiagram = (shapes: readonly Shape[]): boolean => edgesOf(shapes).length > 0;

const textOf = (shape: AttachableShape): string =>
  (shape.kind === 'text' ? shape.text : shape.label) ?? '';

/** Mermaid reads `#name;` as an entity, so `#` has to be escaped before quotes. */
const quote = (text: string): string =>
  `"${text
    .trim()
    .replaceAll('#', '#35;')
    .replaceAll('"', '#quot;')
    .replaceAll('<', '#lt;')
    .replaceAll('>', '#gt;')
    .replaceAll('\n', '<br/>')}"`;

function nodeOf(name: string, shape: AttachableShape): string {
  const label = quote(textOf(shape) || name);
  switch (shape.kind) {
    case 'ellipse':
      return `${name}([${label}])`;
    case 'diamond':
      return `${name}{${label}}`;
    default:
      return `${name}[${label}]`;
  }
}

/** Connected shapes as a Mermaid flowchart in a Markdown code block, or null without any. */
export function toMermaid(shapes: readonly Shape[]): string | null {
  const edges = edgesOf(shapes);
  if (edges.length === 0) return null;
  const connected = new Set(edges.flatMap(({ from, to }) => [from.id, to.id]));
  const nodes = shapes
    .filter(isAttachable)
    .filter((shape) => connected.has(shape.id) || (shape.kind !== 'text' && textOf(shape) !== ''));
  const names = new Map(nodes.map((shape, i) => [shape.id, `n${i + 1}`]));
  const nameOf = (shape: Shape): string => names.get(shape.id) ?? '';

  let across = 0;
  let down = 0;
  for (const { from, to } of edges) {
    across += Math.abs(center(to).x - center(from).x);
    down += Math.abs(center(to).y - center(from).y);
  }
  return [
    '```mermaid',
    `flowchart ${across >= down ? 'LR' : 'TD'}`,
    ...nodes.map((shape) => `  ${nodeOf(nameOf(shape), shape)}`),
    ...edges.map(({ from, to }) => `  ${nameOf(from)} --> ${nameOf(to)}`),
    '```',
    '',
  ].join('\n');
}
