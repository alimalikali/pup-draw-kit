import type { Shape, ShapeId, ShapeLookup } from './shapes';

/** Ordered shapes, bottom to top. Shapes are immutable, so a snapshot is a cheap array copy. */
export class Scene {
  readonly #shapes = new Map<ShapeId, Shape>();
  #order: ShapeId[] = [];

  readonly lookup: ShapeLookup = (id) => this.#shapes.get(id);

  get size(): number {
    return this.#order.length;
  }

  all(): Shape[] {
    return this.#order.map((id) => this.require(id));
  }

  require(id: ShapeId): Shape {
    const shape = this.#shapes.get(id);
    if (!shape) throw new Error(`Unknown shape: ${id}`);
    return shape;
  }

  indexOf(id: ShapeId): number {
    return this.#order.indexOf(id);
  }

  insert(shape: Shape, index = this.#order.length): void {
    if (this.#shapes.has(shape.id)) throw new Error(`Duplicate shape: ${shape.id}`);
    this.#shapes.set(shape.id, shape);
    this.#order.splice(index, 0, shape.id);
  }

  remove(ids: ReadonlySet<ShapeId>): void {
    for (const id of ids) this.#shapes.delete(id);
    this.#order = this.#order.filter((id) => !ids.has(id));
  }

  replace(shape: Shape): void {
    this.require(shape.id);
    this.#shapes.set(shape.id, shape);
  }
}
