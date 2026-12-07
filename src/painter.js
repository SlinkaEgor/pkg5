"use strict";

const Painter = (() => {
    const colors = {
        background: "#12282f",
        grid: "#254149",
        axes: "#55767e",
        text: "#aec7cc",
        window: "#ffbd6d",
        original: "#8da2b6",
        visible: "#7af2c8"
    };

    function toScreen(view, x, y) {
        return [view.width / 2 + (x - view.x) * view.scale, view.height / 2 - (y - view.y) * view.scale];
    }

    function toWorld(view, x, y) {
        return [view.x + (x - view.width / 2) / view.scale, view.y - (y - view.height / 2) / view.scale];
    }

    function gridStep(scale) {
        const unit = 56 / scale;
        const base = 10 ** Math.floor(Math.log10(unit));
        const normalized = unit / base;
        return base * (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10);
    }

    function grid(ctx, view) {
        const { width, height, scale } = view;
        const [left, upper] = toWorld(view, 0, 0);
        const [right, lower] = toWorld(view, width, height);
        const [zeroX, zeroY] = toScreen(view, 0, 0);
        const step = gridStep(scale);
        const xStart = Math.ceil(left / step);
        const xEnd = Math.floor(right / step);
        const yStart = Math.ceil(lower / step);
        const yEnd = Math.floor(upper / step);
        ctx.fillStyle = colors.background;
        ctx.fillRect(0, 0, width, height);
        ctx.strokeStyle = colors.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = xStart; i <= xEnd; i++) {
            const x = Math.floor(zeroX + i * step * scale) + 0.5;
            ctx.moveTo(x, 0);
            ctx.lineTo(x, height);
        }
        for (let i = yStart; i <= yEnd; i++) {
            const y = Math.floor(zeroY - i * step * scale) + 0.5;
            ctx.moveTo(0, y);
            ctx.lineTo(width, y);
        }
        ctx.stroke();
        ctx.strokeStyle = colors.axes;
        ctx.beginPath();
        ctx.moveTo(zeroX, 0);
        ctx.lineTo(zeroX, height);
        ctx.moveTo(0, zeroY);
        ctx.lineTo(width, zeroY);
        ctx.stroke();
        ctx.font = "11px Segoe UI, sans-serif";
        ctx.fillStyle = colors.text;
        const labelY = Math.max(14, Math.min(height - 10, zeroY + 15));
        const labelX = Math.max(8, Math.min(width - 43, zeroX + 6));
        for (let i = xStart; i <= xEnd; i++) {
            const x = zeroX + i * step * scale;
            if (i && x > 12 && x < width - 34) ctx.fillText(String(Number((i * step).toPrecision(8))), x + 3, labelY);
        }
        for (let i = yStart; i <= yEnd; i++) {
            const y = zeroY - i * step * scale;
            if (i && y > 18 && y < height - 20) ctx.fillText(String(Number((i * step).toPrecision(8))), labelX, y - 4);
        }
        if (zeroX > 0 && zeroX < width && zeroY > 0 && zeroY < height) ctx.fillText("0", zeroX + 6, zeroY + 14);
        ctx.fillText("X", width - 16, labelY);
        ctx.fillText("Y", labelX, 13);
    }

    function drawWindow(ctx, view, box, fill) {
        const [x, y] = toScreen(view, box[0], box[3]);
        const width = (box[2] - box[0]) * view.scale;
        const height = (box[3] - box[1]) * view.scale;
        if (fill) {
            ctx.fillStyle = "#ffb25412";
            ctx.fillRect(x, y, width, height);
            return;
        }
        ctx.strokeStyle = colors.window;
        ctx.lineWidth = 1.8;
        ctx.strokeRect(x, y, width, height);
        ctx.fillStyle = colors.window;
        for (const handle of [[x, y], [x + width, y], [x, y + height], [x + width, y + height]]) {
            ctx.fillRect(handle[0] - 3, handle[1] - 3, 6, 6);
        }
    }

    function linePath(ctx, view, lines, width, color, markPoints) {
        const { scale, x, y } = view;
        const ox = view.width / 2 - x * scale;
        const oy = view.height / 2 + y * scale;
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        for (const v of lines) {
            const ax = ox + v[0] * scale;
            const ay = oy - v[1] * scale;
            const bx = ox + v[2] * scale;
            const by = oy - v[3] * scale;
            ctx.moveTo(ax, ay);
            ctx.lineTo(bx, by);
        }
        ctx.stroke();
        if (markPoints) {
            ctx.fillStyle = color;
            for (const v of lines) {
                ctx.beginPath();
                ctx.arc(ox + v[0] * scale, oy - v[1] * scale, 2.8, 0, Math.PI * 2);
                ctx.fill();
                ctx.beginPath();
                ctx.arc(ox + v[2] * scale, oy - v[3] * scale, 2.8, 0, Math.PI * 2);
                ctx.fill();
            }
        }
    }

    function polygonPath(ctx, view, rings, original) {
        ctx.beginPath();
        for (const ring of rings) {
            for (let i = 0; i < ring.length; i++) {
                const [x, y] = toScreen(view, ...ring[i]);
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            ctx.closePath();
        }
        ctx.fillStyle = original ? "#8da2b615" : "#7af2c83f";
        ctx.fill("evenodd");
        ctx.strokeStyle = original ? colors.original : colors.visible;
        ctx.lineWidth = original ? 1.35 : 2.4;
        if (original) ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    function draw(ctx, view, box, scene) {
        grid(ctx, view);
        drawWindow(ctx, view, box, true);
        if (scene.rings) {
            polygonPath(ctx, view, scene.rings, true);
            drawWindow(ctx, view, box, false);
            polygonPath(ctx, view, scene.result, false);
        } else {
            linePath(ctx, view, scene.original, scene.bulk ? 1 : 1.55,
                scene.bulk ? "#8da2b685" : colors.original, !scene.bulk);
            drawWindow(ctx, view, box, false);
            linePath(ctx, view, scene.result, scene.bulk ? 1.35 : 2.8, colors.visible, !scene.bulk);
        }
    }

    function pointDistance(px, py, ax, ay, bx, by) {
        const dx = bx - ax;
        const dy = by - ay;
        const length = dx * dx + dy * dy;
        const t = length > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length)) : 0;
        return Math.hypot(ax + t * dx - px, ay + t * dy - py);
    }

    function pick(view, box, lines, x, y) {
        const [left, top] = toScreen(view, box[0], box[3]);
        const [right, bottom] = toScreen(view, box[2], box[1]);
        const margin = 8;
        const inX = x >= left - margin && x <= right + margin;
        const inY = y >= top - margin && y <= bottom + margin;
        const horizontal = inY && Math.min(Math.abs(x - left), Math.abs(x - right)) <= margin;
        const vertical = inX && Math.min(Math.abs(y - top), Math.abs(y - bottom)) <= margin;
        if (horizontal || vertical) {
            const xSide = horizontal ? Math.abs(x - left) <= Math.abs(x - right) ? 0 : 2 : -1;
            const ySide = vertical ? Math.abs(y - top) <= Math.abs(y - bottom) ? 3 : 1 : -1;
            const cursor = horizontal && vertical ? ((xSide === 0) === (ySide === 3) ? "nwse-resize" : "nesw-resize")
                : horizontal ? "ew-resize" : "ns-resize";
            return { kind: "resize", xSide, ySide, cursor };
        }

        for (let i = lines.length - 1; i >= 0; i--) {
            const line = lines[i];
            for (const j of [0, 2]) {
                const [px, py] = toScreen(view, line[j], line[j + 1]);
                if (Math.hypot(px - x, py - y) <= margin) return { kind: "endpoint", index: i, end: j, cursor: "move" };
            }
        }
        for (let i = lines.length - 1; i >= 0; i--) {
            const line = lines[i];
            const [ax, ay] = toScreen(view, line[0], line[1]);
            const [bx, by] = toScreen(view, line[2], line[3]);
            if (pointDistance(x, y, ax, ay, bx, by) <= 5) return { kind: "line", index: i, cursor: "move" };
        }
        if (x >= left && x <= right && y >= top && y <= bottom) return { kind: "window", cursor: "move" };
        return { kind: "pan", cursor: "grab" };
    }

    return { toScreen, toWorld, draw, pick };
})();
