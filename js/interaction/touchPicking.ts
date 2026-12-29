const TAP_SLOP = 10;
const TOUCH_RADIUS = 22;
const DEPTH_TIE_PX = 1;

type Position = { x: number; y: number };
type Projected = Position & { z: number };
type Target = { start: Projected; end?: Projected };
type TapState = {
    active: ReadonlySet<number>;
    candidate: { id: number; origin: Position } | null;
};

export const emptyTap: TapState = { active: new Set(), candidate: null };

export function trackTap(
    previous: TapState, type: 'down' | 'move' | 'up' | 'cancel',
    id: number, position: Position, eligible: boolean
): { state: TapState; tap: boolean } {
    const active = new Set(previous.active);
    let candidate = previous.candidate;
    if (type === 'down') {
        // A second finger invalidates the whole gesture, even if it lifts first.
        candidate = eligible && !active.size ? { id, origin: position } : null;
        active.add(id);
    }
    if (candidate?.id === id && Math.hypot(
        position.x - candidate.origin.x, position.y - candidate.origin.y
    ) > TAP_SLOP) candidate = null;
    const tap = type === 'up' && candidate?.id === id;
    if (type === 'up' || type === 'cancel') {
        active.delete(id);
        if (candidate?.id === id) candidate = null;
    }
    return { state: { active, candidate }, tap };
}

function measure(point: Position, { start, end }: Target, index: number) {
    const dx = (end ?? start).x - start.x;
    const dy = (end ?? start).y - start.y;
    const x = point.x - start.x;
    const y = point.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    const ratio = lengthSquared > 0
        ? Math.max(0, Math.min(1, (x * dx + y * dy) / lengthSquared))
        : end && end.z < start.z ? 1 : 0;
    return {
        index, ratio, vertex: !end,
        distance: Math.hypot(x - dx * ratio, y - dy * ratio),
        depth: start.z + ((end ?? start).z - start.z) * ratio
    };
}

export function pickTouch(point: Position, targets: Target[]) {
    const hits = targets.map((target, index) => measure(point, target, index))
        .filter(hit => hit.distance <= TOUCH_RADIUS);
    if (!hits.length) return null;
    const vertices = hits.filter(hit => hit.vertex);
    const candidates = vertices.length ? vertices : hits;
    // Compare against the true minimum so a chain of subpixel ties cannot drift.
    const nearest = Math.min(...candidates.map(hit => hit.distance));
    return candidates.filter(hit => hit.distance - nearest < DEPTH_TIE_PX)
        .reduce((best, hit) => hit.depth < best.depth ||
            (hit.depth === best.depth && hit.distance < best.distance) ? hit : best);
}
