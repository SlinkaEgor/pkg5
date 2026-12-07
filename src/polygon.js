"use strict";

const PolygonClipping = (() => {
    const { EPS, cmp, samePoint, signedArea, cleanRing } = Clipping;

    function cross(ax, ay, bx, by) {
        return ax * by - ay * bx;
    }

    function edgesFrom(rings) {
        const edges = [];
        for (const ring of rings) {
            for (let i = 0; i < ring.length; i++) {
                const a = ring[i];
                const b = ring[(i + 1) % ring.length];
                if (samePoint(a, b)) continue;
                const dx = b[0] - a[0];
                const dy = b[1] - a[1];
                const length = Math.hypot(dx, dy);
                edges.push({ a, b, dx, dy, length, cuts: [0, 1] });
            }
        }
        return edges;
    }

    function at(edge, t) {
        if (t === 0) return edge.a;
        if (t === 1) return edge.b;
        return [edge.a[0] + t * edge.dx, edge.a[1] + t * edge.dy];
    }

    function projection(edge, point) {
        const x = point[0] - edge.a[0];
        const y = point[1] - edge.a[1];
        return (x * edge.dx + y * edge.dy) / (edge.length * edge.length);
    }

    function unitInterval(t, edge) {
        const tolerance = EPS / edge.length;
        return cmp(t, 0, tolerance) >= 0 && cmp(t, 1, tolerance) <= 0;
    }

    function addCut(edge, t) {
        if (unitInterval(t, edge)) edge.cuts.push(Math.max(0, Math.min(1, t)));
    }

    function splitAtIntersection(a, b) {
        const x = b.a[0] - a.a[0];
        const y = b.a[1] - a.a[1];
        const determinant = cross(a.dx, a.dy, b.dx, b.dy);
        if (cmp(determinant / Math.min(a.length, b.length), 0) === 0) {
            if (cmp(cross(x, y, a.dx, a.dy) / a.length, 0) !== 0) return;
            addCut(a, projection(a, b.a));
            addCut(a, projection(a, b.b));
            addCut(b, projection(b, a.a));
            addCut(b, projection(b, a.b));
            return;
        }
        const t = cross(x, y, b.dx, b.dy) / determinant;
        const u = cross(x, y, a.dx, a.dy) / determinant;
        if (unitInterval(t, a) && unitInterval(u, b)) {
            addCut(a, t);
            addCut(b, u);
        }
    }

    function inside(point, edges, tolerance) {
        let parity = false;
        for (const edge of edges) {
            const aboveA = cmp(edge.a[1], point[1], tolerance) > 0;
            const aboveB = cmp(edge.b[1], point[1], tolerance) > 0;
            if (aboveA !== aboveB) {
                const x = edge.a[0] + (point[1] - edge.a[1]) * edge.dx / edge.dy;
                if (cmp(x, point[0], tolerance) > 0) parity = !parity;
            }
        }
        return parity;
    }

    function distanceToEdge(point, edge) {
        const t = Math.max(0, Math.min(1, projection(edge, point)));
        const closest = at(edge, t);
        return Math.hypot(closest[0] - point[0], closest[1] - point[1]);
    }

    function vertexRegistry() {
        const cells = new Map();
        let size = 0;
        return function vertex(point) {
            const ix = Math.floor(point[0] / EPS);
            const iy = Math.floor(point[1] / EPS);
            for (let x = ix - 1; x <= ix + 1; x++) {
                for (let y = iy - 1; y <= iy + 1; y++) {
                    const bucket = cells.get(x + "," + y);
                    if (bucket) {
                        for (const node of bucket) {
                            if (samePoint(node.point, point)) return node;
                        }
                    }
                }
            }
            const key = ix + "," + iy;
            const node = { id: size++, point, outgoing: [] };
            if (!cells.has(key)) cells.set(key, []);
            cells.get(key).push(node);
            return node;
        };
    }

    function collectBoundary(edges, subject, clipper) {
        const vertex = vertexRegistry();
        const boundary = [];
        const seen = new Set();
        for (const edge of edges) {
            edge.cuts.sort((a, b) => a - b);
            let start = 0;
            for (const end of edge.cuts) {
                const length = (end - start) * edge.length;
                if (cmp(length, 0) <= 0) continue;
                const a = at(edge, start);
                const b = at(edge, end);
                const middle = at(edge, (start + end) / 2);
                start = end;

                let offset = length / 8;
                for (const neighbor of edges) {
                    const distance = distanceToEdge(middle, neighbor);
                    if (cmp(distance, 0) > 0) offset = Math.min(offset, distance / 4);
                }
                const nx = -edge.dy / edge.length * offset;
                const ny = edge.dx / edge.length * offset;
                const left = [middle[0] + nx, middle[1] + ny];
                const right = [middle[0] - nx, middle[1] - ny];
                const tolerance = Math.min(EPS / 32, offset / 16);
                const leftInside = inside(left, subject, tolerance) && inside(left, clipper, tolerance);
                const rightInside = inside(right, subject, tolerance) && inside(right, clipper, tolerance);
                if (leftInside === rightInside) continue;

                const from = vertex(leftInside ? a : b);
                const to = vertex(leftInside ? b : a);
                const key = from.id + ">" + to.id;
                if (from === to || seen.has(key)) continue;
                seen.add(key);
                const link = { from, to, angle: Math.atan2(to.point[1] - from.point[1],
                    to.point[0] - from.point[0]), visited: false };
                from.outgoing.push(link);
                boundary.push(link);
            }
        }
        return boundary;
    }

    function nextLink(link) {
        const reverse = link.angle + Math.PI;
        const fullTurn = 2 * Math.PI;
        let best;
        let closest = Infinity;
        for (const candidate of link.to.outgoing) {
            const clockwise = (reverse - candidate.angle + fullTurn) % fullTurn;
            if (clockwise < closest) {
                closest = clockwise;
                best = candidate;
            }
        }
        return best;
    }

    function trace(boundary) {
        const rings = [];
        for (const first of boundary) {
            if (first.visited) continue;
            const points = [];
            let link = first;
            while (link && !link.visited) {
                link.visited = true;
                points.push(link.from.point);
                link = nextLink(link);
            }
            if (link === first && points.length >= 3 && cmp(Math.abs(signedArea(points)), 0, EPS * EPS) > 0) {
                rings.push(points);
            }
        }
        return rings;
    }

    function weilerAtherton(rings, box) {
        const [xmin, ymin, xmax, ymax] = box;
        const subject = edgesFrom(rings.map(cleanRing));
        const clipper = edgesFrom([[[xmin, ymin], [xmax, ymin], [xmax, ymax], [xmin, ymax]]]);
        const edges = subject.concat(clipper);
        for (let i = 0; i < edges.length; i++) {
            for (let j = i + 1; j < edges.length; j++) {
                splitAtIntersection(edges[i], edges[j]);
            }
        }
        return trace(collectBoundary(edges, subject, clipper));
    }

    return { weilerAtherton };
})();
