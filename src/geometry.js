"use strict";

const Clipping = (() => {
    const EPS = 1e-7;
    const CALC_EPS = EPS / 32;
    const LEFT = 1;
    const RIGHT = 2;
    const BOTTOM = 4;
    const TOP = 8;

    function cmp(a, b, tolerance = EPS) {
        const difference = a - b;
        return difference < -tolerance ? -1 : difference > tolerance ? 1 : 0;
    }

    function samePoint(a, b) {
        return cmp(a[0], b[0]) === 0 && cmp(a[1], b[1]) === 0;
    }

    function outcode(x, y, box, tolerance = EPS) {
        return (cmp(x, box[0], tolerance) < 0 ? LEFT : cmp(x, box[2], tolerance) > 0 ? RIGHT : 0)
            | (cmp(y, box[1], tolerance) < 0 ? BOTTOM : cmp(y, box[3], tolerance) > 0 ? TOP : 0);
    }

    function aabbMask(minX, minY, maxX, maxY, box) {
        return (cmp(maxX, box[0]) < 0 ? LEFT : 0)
            | (cmp(minX, box[2]) > 0 ? RIGHT : 0)
            | (cmp(maxY, box[1]) < 0 ? BOTTOM : 0)
            | (cmp(minY, box[3]) > 0 ? TOP : 0);
    }

    function snap(value, low, high) {
        return cmp(value, low) === 0 ? low : cmp(value, high) === 0 ? high : value;
    }

    function writeSegment(output, box, ax, ay, bx, by) {
        output[0] = Math.max(box[0], Math.min(box[2], ax));
        output[1] = Math.max(box[1], Math.min(box[3], ay));
        output[2] = Math.max(box[0], Math.min(box[2], bx));
        output[3] = Math.max(box[1], Math.min(box[3], by));
        return true;
    }

    function cohenSutherland(ax, ay, bx, by, box, output, stats) {
        ax = snap(ax, box[0], box[2]);
        ay = snap(ay, box[1], box[3]);
        bx = snap(bx, box[0], box[2]);
        by = snap(by, box[1], box[3]);
        const x0 = ax;
        const y0 = ay;
        const dx = bx - ax;
        const dy = by - ay;
        let a = outcode(ax, ay, box, CALC_EPS);
        let b = outcode(bx, by, box, CALC_EPS);
        let xSlope;
        let ySlope;
        while (a || b) {
            if (a & b) return false;
            const outside = a || b;
            let x;
            let y;
            if (outside & (TOP | BOTTOM)) {
                if (cmp(dy, 0, CALC_EPS) === 0) return false;
                if (xSlope === undefined) {
                    xSlope = dx / dy;
                    if (stats) stats.divisions++;
                }
                y = outside & TOP ? box[3] : box[1];
                x = x0 + xSlope * (y - y0);
            } else {
                if (cmp(dx, 0, CALC_EPS) === 0) return false;
                if (ySlope === undefined) {
                    ySlope = dy / dx;
                    if (stats) stats.divisions++;
                }
                x = outside & RIGHT ? box[2] : box[0];
                y = y0 + ySlope * (x - x0);
            }
            if (stats) stats.multiplications++;
            if (a) {
                ax = x;
                ay = y;
                a = outcode(x, y, box, CALC_EPS);
            } else {
                bx = x;
                by = y;
                b = outcode(x, y, box, CALC_EPS);
            }
        }
        return writeSegment(output, box, ax, ay, bx, by);
    }

    function liangBarsky(ax, ay, bx, by, box, output, stats) {
        ax = snap(ax, box[0], box[2]);
        ay = snap(ay, box[1], box[3]);
        bx = snap(bx, box[0], box[2]);
        by = snap(by, box[1], box[3]);
        const dx = bx - ax;
        const dy = by - ay;
        const tolerance = CALC_EPS / Math.max(Math.abs(dx), Math.abs(dy), EPS);
        if (stats) stats.divisions++;
        let enter = 0;
        let leave = 1;
        for (let side = 0; side < 4; side++) {
            let p;
            let q;
            switch (side) {
                case 0: p = -dx; q = ax - box[0]; break;
                case 1: p = dx; q = box[2] - ax; break;
                case 2: p = -dy; q = ay - box[1]; break;
                default: p = dy; q = box[3] - ay; break;
            }
            const direction = cmp(p, 0, CALC_EPS);
            if (direction === 0) {
                if (cmp(q, 0, CALC_EPS) < 0) return false;
                continue;
            }
            const limit = q / p;
            if (stats) stats.divisions++;
            if (direction < 0) enter = Math.max(enter, limit);
            else leave = Math.min(leave, limit);
            if (cmp(enter, leave, tolerance) > 0) return false;
        }
        if (enter > leave) enter = leave;
        const start = Math.max(0, Math.min(1, enter));
        const end = Math.max(0, Math.min(1, leave));
        let x1 = ax;
        let y1 = ay;
        let x2 = bx;
        let y2 = by;
        if (cmp(start, 0, tolerance) > 0) {
            x1 = ax + start * dx;
            y1 = ay + start * dy;
            if (stats) stats.multiplications += 2;
        }
        if (cmp(end, 1, tolerance) < 0) {
            x2 = ax + end * dx;
            y2 = ay + end * dy;
            if (stats) stats.multiplications += 2;
        }
        return writeSegment(output, box, x1, y1, x2, y2);
    }

    function signedArea(ring) {
        if (ring.length < 3) return 0;
        const [x0, y0] = ring[0];
        let twice = 0;
        for (let i = 1; i + 1 < ring.length; i++) {
            const [ax, ay] = ring[i];
            const [bx, by] = ring[i + 1];
            twice += (ax - x0) * (by - y0) - (ay - y0) * (bx - x0);
        }
        return twice / 2;
    }

    function cleanRing(ring) {
        const points = [];
        for (const point of ring) {
            if (!points.length || !samePoint(point, points[points.length - 1])) points.push(point);
        }
        if (points.length > 1 && samePoint(points[0], points[points.length - 1])) points.pop();
        return points;
    }

    function isConvex(ring) {
        const orientation = cmp(signedArea(ring), 0, EPS * EPS);
        if (!orientation || ring.length < 3) return false;
        for (let i = 0; i < ring.length; i++) {
            const a = ring[i];
            const b = ring[(i + 1) % ring.length];
            const dx = b[0] - a[0];
            const dy = b[1] - a[1];
            const length = Math.hypot(dx, dy);
            for (let j = 0; j < ring.length; j++) {
                const p = ring[j];
                if (j > i && samePoint(a, p)) return false;
                const side = (dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / length;
                if (cmp(side * orientation, 0) < 0) return false;
            }
        }
        return true;
    }

    function sutherlandHodgman(ring, box) {
        let points = cleanRing(ring);
        const limits = [[0, 1, box[0]], [0, -1, box[2]], [1, 1, box[1]], [1, -1, box[3]]];
        for (const [axis, sign, border] of limits) {
            if (!points.length) break;
            const result = [];
            let previous = points[points.length - 1];
            let insidePrevious = cmp((previous[axis] - border) * sign, 0) >= 0;
            for (const current of points) {
                const inside = cmp((current[axis] - border) * sign, 0) >= 0;
                if (inside !== insidePrevious) {
                    const t = Math.max(0, Math.min(1, (border - previous[axis]) / (current[axis] - previous[axis])));
                    const point = [previous[0] + t * (current[0] - previous[0]),
                        previous[1] + t * (current[1] - previous[1])];
                    point[axis] = border;
                    result.push(point);
                }
                if (inside) result.push(current);
                previous = current;
                insidePrevious = inside;
            }
            points = cleanRing(result);
        }
        if (points.length < 3 || cmp(Math.abs(signedArea(points)), 0, EPS * EPS) === 0) return [];
        if (signedArea(points) < 0) points.reverse();
        return [points];
    }

    return { EPS, cmp, samePoint, outcode, aabbMask, cohenSutherland, liangBarsky,
        signedArea, cleanRing, isConvex, sutherlandHodgman };
})();
