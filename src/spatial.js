"use strict";

const Spatial = (() => {
    const { cmp, aabbMask } = Clipping;
    const WORLD = [-2048, -2048, 2048, 2048];
    const COUNT = 500000;

    function randomGenerator(seed) {
        let state = seed >>> 0;
        return () => {
            state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
            return state / 4294967296;
        };
    }

    function generate(count, seed) {
        const random = randomGenerator(seed);
        const lines = new Float64Array(count * 4);
        const bounds = new Float64Array(count * 4);
        for (let i = 0; i < lines.length; i += 4) {
            const cx = random() * 4048 - 2024;
            const cy = random() * 4048 - 2024;
            const dx = (random() - 0.5) * 46;
            const dy = (random() - 0.5) * 46;
            lines[i] = cx - dx;
            lines[i + 1] = cy - dy;
            lines[i + 2] = cx + dx;
            lines[i + 3] = cy + dy;
            bounds[i] = cx - Math.abs(dx);
            bounds[i + 1] = cy - Math.abs(dy);
            bounds[i + 2] = cx + Math.abs(dx);
            bounds[i + 3] = cy + Math.abs(dy);
        }
        return { count, lines, bounds, seed };
    }

    function buildTree(data, maxDepth) {
        const bounds = data.bounds;
        let size = 0;
        let depth = 0;

        function build(box, items, level) {
            size++;
            depth = Math.max(depth, level);
            const node = { box, items, children: [] };
            if (level >= maxDepth || items.length <= 48) return node;

            const mx = (box[0] + box[2]) / 2;
            const my = (box[1] + box[3]) / 2;
            const quadrants = [[], [], [], []];
            const crossing = [];

            for (const i of items) {
                const px = cmp(bounds[i + 2], mx) < 0 ? 0 : cmp(bounds[i], mx) > 0 ? 1 : -1;
                const py = cmp(bounds[i + 3], my) < 0 ? 0 : cmp(bounds[i + 1], my) > 0 ? 1 : -1;
                if (px < 0 || py < 0) crossing.push(i);
                else quadrants[2 * py + px].push(i);
            }

            node.items = crossing;
            const boxes = [[box[0], box[1], mx, my], [mx, box[1], box[2], my],
                [box[0], my, mx, box[3]], [mx, my, box[2], box[3]]];
            for (let i = 0; i < quadrants.length; i++) {
                if (quadrants[i].length) node.children.push(build(boxes[i], quadrants[i], level + 1));
            }
            return node;
        }

        const items = new Array(data.count);
        for (let i = 0; i < items.length; i++) items[i] = i * 4;
        const root = build(WORLD, items, 0);
        return { root, size, depth };
    }

    function query(data, tree, box, clip, emit, stats) {
        const bounds = data.bounds;
        const lines = data.lines;
        const output = [0, 0, 0, 0];
        let visible = 0;
        let tested = 0;
        let candidates = 0;
        let nodes = 0;
        let skipped = 0;

        function inspect(i) {
            tested++;
            if (aabbMask(bounds[i], bounds[i + 1], bounds[i + 2], bounds[i + 3], box)) return;
            candidates++;
            if (!clip(lines[i], lines[i + 1], lines[i + 2], lines[i + 3], box, output, stats)) return;
            visible++;
            if (emit) emit(output, i);
        }

        function visit(node) {
            nodes++;
            const b = node.box;
            if (aabbMask(b[0], b[1], b[2], b[3], box)) {
                skipped++;
                return;
            }
            for (const i of node.items) inspect(i);
            for (const child of node.children) visit(child);
        }

        if (tree) visit(tree.root);
        else {
            for (let i = 0; i < lines.length; i += 4) inspect(i);
        }
        return { visible, tested, candidates, nodes, skipped };
    }

    function offsets(seed, count) {
        const random = randomGenerator(seed);
        const centers = [[52, 48], [-768, 431], [1210, -690], [-1497, -1211]];
        const windows = [];
        for (let i = 0; i < count; i++) {
            const center = centers[i % centers.length];
            const x = center[0] + random() * 180 - 90;
            const y = center[1] + random() * 180 - 90;
            windows.push([x - 56, y - 40, x + 56, y + 40]);
        }
        return windows;
    }

    return { WORLD, COUNT, generate, buildTree, query, offsets };
})();
