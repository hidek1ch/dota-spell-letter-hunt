import { canOccupy, getSolidRects, movePlayer } from '../exploration/movement';
import type { LocationGeometry, Point, Rect } from '../exploration/types';

interface Grid { columns: number; rows: number; open: Uint8Array; radius: number }
interface Route { target: Point; path: Point[]; index: number; radius: number; age: number; stalled: number }
type Agent = Point & { id?: string };
const EPSILON = 1e-6;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

function pointRectDistanceSquared(p: Point, rect: Rect): number {
  const dx = p.x - clamp(p.x, rect.x, rect.x + rect.width);
  const dy = p.y - clamp(p.y, rect.y, rect.y + rect.height);
  return dx * dx + dy * dy;
}
function pointSegmentDistanceSquared(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y, lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared, 0, 1) : 0;
  return (p.x - a.x - dx * t) ** 2 + (p.y - a.y - dy * t) ** 2;
}
function segmentIntersectsRect(a: Point, b: Point, r: Rect): boolean {
  let near = 0, far = 1;
  for (const [start, delta, min, max] of [[a.x, b.x - a.x, r.x, r.x + r.width], [a.y, b.y - a.y, r.y, r.y + r.height]]) {
    if (Math.abs(delta) < EPSILON) { if (start < min || start > max) return false; }
    else {
      const t1 = (min - start) / delta, t2 = (max - start) / delta;
      near = Math.max(near, Math.min(t1, t2)); far = Math.min(far, Math.max(t1, t2));
      if (near > far) return false;
    }
  }
  return true;
}

/** Small binary heap keeps a full-map search bounded without sorting every frontier. */
class Frontier {
  private values: { index: number; score: number }[] = [];
  get length(): number { return this.values.length; }
  push(index: number, score: number): void {
    const item = { index, score }; this.values.push(item);
    let child = this.values.length - 1;
    while (child > 0) {
      const parent = (child - 1) >> 1;
      if (this.values[parent].score <= score) break;
      this.values[child] = this.values[parent]; child = parent;
    }
    this.values[child] = item;
  }
  pop(): number {
    const first = this.values[0], last = this.values.pop()!;
    if (this.values.length) {
      let parent = 0;
      while (parent * 2 + 1 < this.values.length) {
        let child = parent * 2 + 1;
        if (child + 1 < this.values.length && this.values[child + 1].score < this.values[child].score) child++;
        if (this.values[child].score >= last.score) break;
        this.values[parent] = this.values[child]; parent = child;
      }
      this.values[parent] = last;
    }
    return first.index;
  }
}

/**
 * Cached A* routes for ordinary walking NPCs. All actual travel still uses the
 * same swept circle collision as the player; a route never grants wall passage.
 * Geometry is fixed for this instance. Create a new navigator when a scene changes.
 */
export class Navigator {
  private readonly solids: Rect[];
  private readonly grids = new Map<number, Grid>();
  private readonly routes = new Map<string, Route>();
  private readonly unnamedRoutes = new WeakMap<object, Route>();
  readonly telemetry = { searches: 0, visited: 0 };

  constructor(private readonly geometry: LocationGeometry, readonly cellSize = 32) {
    if (!Number.isFinite(cellSize) || cellSize < 8) throw new Error('Navigation cell size must be at least 8 pixels.');
    this.solids = getSolidRects(geometry);
  }

  /** dt is seconds; position is not mutated. Stable actor.id gives independent cached routes. */
  move(position: Agent, target: Point, dt: number, radius = 13, speed = 125): Point {
    if (!Number.isFinite(dt) || dt <= 0 || !Number.isFinite(speed) || speed <= 0 ||
      !Number.isFinite(target.x) || !Number.isFinite(target.y)) return { x: position.x, y: position.y };
    if (this.lineClear(position, target, radius)) return this.travel(position, target, dt, radius, speed);
    let route = position.id ? this.routes.get(position.id) : this.unnamedRoutes.get(position);
    if (route) route.age += dt;
    if (!route || route.radius !== radius || distance(route.target, target) > this.cellSize * 0.75 || route.stalled > 0.35 ||
      (!route.path.length && route.age > 0.5)) {
      route = { target: { ...target }, path: this.findPath(position, target, radius), index: 0, radius, age: 0, stalled: 0 };
      if (position.id) this.routes.set(position.id, route); else this.unnamedRoutes.set(position, route);
    }
    if (!route.path.length) return { x: position.x, y: position.y };
    while (route.index < route.path.length - 1 && distance(position, route.path[route.index]) < 2) route.index++;
    // Skip already obsolete corners whenever a farther segment is actually clear.
    for (let i = route.path.length - 1; i > route.index; i--) {
      if (this.lineClear(position, route.path[i], radius)) { route.index = i; break; }
    }
    const waypoint = route.path[route.index];
    const next = this.travel(position, waypoint, dt, radius, speed);
    route.stalled = distance(position, next) < Math.min(speed * dt * 0.1, 0.01) ? route.stalled + dt : 0;
    return next;
  }

  /** Exact segment-to-rectangle clearance for a circular actor, including corners. */
  lineClear(from: Point, to: Point, radius = 13): boolean {
    if (!canOccupy(from, this.geometry, radius) || !canOccupy(to, this.geometry, radius)) return false;
    for (const rect of this.solids) {
      if (segmentIntersectsRect(from, to, rect)) return false;
      let squared = Math.min(pointRectDistanceSquared(from, rect), pointRectDistanceSquared(to, rect));
      for (const x of [rect.x, rect.x + rect.width]) for (const y of [rect.y, rect.y + rect.height]) {
        squared = Math.min(squared, pointSegmentDistanceSquared({ x, y }, from, to));
      }
      if (squared < radius * radius - EPSILON) return false;
    }
    return true;
  }

  private travel(position: Point, target: Point, dt: number, radius: number, speed: number): Point {
    const d = distance(position, target);
    if (d < EPSILON) return { x: position.x, y: position.y };
    return movePlayer(position, { x: (target.x - position.x) / d, y: (target.y - position.y) / d },
      Math.min(dt, d / speed), this.geometry, radius, speed);
  }
  private grid(radius: number): Grid {
    const cached = this.grids.get(radius); if (cached) return cached;
    const columns = Math.ceil(this.geometry.width / this.cellSize), rows = Math.ceil(this.geometry.height / this.cellSize);
    const grid = { columns, rows, open: new Uint8Array(columns * rows), radius };
    for (let i = 0; i < grid.open.length; i++) grid.open[i] = Number(canOccupy(this.center(i, grid), this.geometry, radius));
    this.grids.set(radius, grid); return grid;
  }
  private center(index: number, grid: Grid): Point {
    return { x: (index % grid.columns + 0.5) * this.cellSize, y: (Math.floor(index / grid.columns) + 0.5) * this.cellSize };
  }
  private nearest(point: Point, grid: Grid): number {
    const column = clamp(Math.floor(point.x / this.cellSize), 0, grid.columns - 1);
    const row = clamp(Math.floor(point.y / this.cellSize), 0, grid.rows - 1);
    let nearest = -1, best = Infinity;
    const pointIsOpen = canOccupy(point, this.geometry, grid.radius);
    for (let y = Math.max(0, row - 3); y <= Math.min(grid.rows - 1, row + 3); y++) {
      for (let x = Math.max(0, column - 3); x <= Math.min(grid.columns - 1, column + 3); x++) {
        const i = y * grid.columns + x; if (!grid.open[i]) continue;
        const center = this.center(i, grid), d = distance(point, center);
        if (d < best && (!pointIsOpen || this.lineClear(point, center, grid.radius))) { nearest = i; best = d; }
      }
    }
    return nearest;
  }
  private findPath(from: Point, target: Point, radius: number): Point[] {
    this.telemetry.searches++;
    const grid = this.grid(radius), start = this.nearest(from, grid), goal = this.nearest(target, grid);
    if (start < 0 || goal < 0) return [];
    const frontier = new Frontier(), cost = new Float64Array(grid.open.length), previous = new Int32Array(grid.open.length);
    cost.fill(Infinity); previous.fill(-1); cost[start] = 0;
    frontier.push(start, distance(this.center(start, grid), this.center(goal, grid)));
    const closed = new Uint8Array(grid.open.length);
    while (frontier.length) {
      const current = frontier.pop(); if (closed[current]) continue;
      closed[current] = 1; this.telemetry.visited++;
      if (current === goal) {
        const indices: number[] = [];
        for (let i = goal; i !== -1; i = previous[i]) indices.push(i);
        const path = indices.reverse().map(index => this.center(index, grid));
        if (this.lineClear(path[path.length - 1], target, radius)) path.push({ ...target });
        return path;
      }
      const cx = current % grid.columns, cy = Math.floor(current / grid.columns), currentPoint = this.center(current, grid);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dy) || cx + dx < 0 || cy + dy < 0 || cx + dx >= grid.columns || cy + dy >= grid.rows) continue;
        const next = (cy + dy) * grid.columns + cx + dx;
        if (!grid.open[next] || closed[next]) continue;
        const nextPoint = this.center(next, grid);
        if (!this.lineClear(currentPoint, nextPoint, radius)) continue;
        const nextCost = cost[current] + this.cellSize * (dx && dy ? Math.SQRT2 : 1);
        if (nextCost >= cost[next]) continue;
        cost[next] = nextCost; previous[next] = current;
        frontier.push(next, nextCost + distance(nextPoint, this.center(goal, grid)));
      }
    }
    return [];
  }
}
