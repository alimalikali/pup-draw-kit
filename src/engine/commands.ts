import type { Scene } from './scene';
import type { LineShape, Shape, ShapeId } from './shapes';
import { detachLine, isAttachedTo, isLine } from './shapes';

export interface Command {
  apply(scene: Scene): void;
  revert(scene: Scene): void;
}

export class AddShapes implements Command {
  constructor(readonly shapes: readonly Shape[]) {}

  apply(scene: Scene): void {
    for (const shape of this.shapes) scene.insert(shape);
  }

  revert(scene: Scene): void {
    scene.remove(new Set(this.shapes.map((shape) => shape.id)));
  }
}

export class ReplaceShapes implements Command {
  #before: Shape[] = [];

  constructor(readonly after: readonly Shape[]) {}

  apply(scene: Scene): void {
    this.#before = this.after.map((shape) => scene.require(shape.id));
    for (const shape of this.after) scene.replace(shape);
  }

  revert(scene: Scene): void {
    for (const shape of this.#before) scene.replace(shape);
  }
}

/** Removes shapes. Connectors attached to them stay, ending where they ended before. */
export class RemoveShapes implements Command {
  #removed: { index: number; shape: Shape }[] = [];
  #attached: LineShape[] = [];

  constructor(readonly ids: ReadonlySet<ShapeId>) {}

  apply(scene: Scene): void {
    const shapes = scene.all();
    this.#removed = shapes.flatMap((shape, index) =>
      this.ids.has(shape.id) ? [{ index, shape }] : [],
    );
    this.#attached = shapes
      .filter(isLine)
      .filter((line) => !this.ids.has(line.id) && isAttachedTo(line, this.ids));
    const detached = this.#attached.map((line) => detachLine(line, this.ids, scene.lookup));
    for (const line of detached) scene.replace(line);
    scene.remove(this.ids);
  }

  revert(scene: Scene): void {
    // Ascending order keeps every recorded index valid while inserting.
    for (const { index, shape } of this.#removed) scene.insert(shape, index);
    for (const line of this.#attached) scene.replace(line);
  }
}

const HISTORY_LIMIT = 1000;

export class History {
  #done: Command[] = [];
  #undone: Command[] = [];

  constructor(
    private readonly scene: Scene,
    private readonly limit = HISTORY_LIMIT,
  ) {}

  get canUndo(): boolean {
    return this.#done.length > 0;
  }

  get canRedo(): boolean {
    return this.#undone.length > 0;
  }

  execute(command: Command): void {
    command.apply(this.scene);
    this.#done.push(command);
    if (this.#done.length > this.limit) this.#done.shift();
    this.#undone = [];
  }

  undo(): boolean {
    const command = this.#done.pop();
    if (!command) return false;
    command.revert(this.scene);
    this.#undone.push(command);
    return true;
  }

  redo(): boolean {
    const command = this.#undone.pop();
    if (!command) return false;
    command.apply(this.scene);
    this.#done.push(command);
    return true;
  }
}
