"use strict";

(() => {
    const $ = id => document.getElementById(id);
    const canvas = $("scene");
    const ctx = canvas.getContext("2d");
    const { cmp, EPS, signedArea, cohenSutherland, liangBarsky } = Clipping;
    const methods = [["Сазерленд–Коэн", cohenSutherland], ["Лианг–Барски", liangBarsky]];
    const tabs = Array.from(document.querySelectorAll(".tab"));
    const number = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });
    const quickNumber = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
    const int = new Intl.NumberFormat("ru-RU");
    const boxInputs = ["xmin", "ymin", "xmax", "ymax"].map($);
    const file = $("line-file");
    const motion = $("animate");
    const treeDepth = $("tree-depth");
    const make = $("build-bulk");
    const compareButton = $("compare-bulk");
    const coordinateLimit = 1000000;
    const drawLimit = 12000;
    const largeBox = [-56, -40, 56, 40];

    const state = {
        mode: "lines",
        boxes: { lines: Examples.box.slice(), polygons: Examples.box.slice(), bulk: largeBox.slice() },
        lines: Examples.lines.map(item => item.line.slice()),
        rings: [],
        convex: false,
        data: null,
        tree: null,
        busy: false,
        seed: 7541,
        buildMs: 0,
        frame: 0,
        width: 0,
        height: 0,
        ratio: 1,
        views: {},
        drag: null,
        animation: null,
        lastStats: -Infinity
    };

    function notify(text, error = false) {
        const node = $("notice");
        node.hidden = !text;
        node.textContent = text;
        node.classList.toggle("error", error);
    }

    function values(text) {
        return text.trim().split(/\s+/).map(item => {
            const raw = item.replace("−", "-").replace(",", ".");
            const value = Number(raw);
            if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)
                || !Number.isFinite(value) || Math.abs(value) > coordinateLimit) {
                throw new Error("Введите координаты от −1 000 000 до 1 000 000.");
            }
            return value;
        });
    }

    function readRows(text) {
        return text.split(/\r?\n/).map(row => row.split("#")[0].trim()).filter(Boolean);
    }

    function readLine(text) {
        const line = values(text);
        if (line.length !== 4) throw new Error("Для отрезка нужны четыре координаты.");
        return line;
    }

    function readBox(line) {
        const box = readLine(line);
        if (cmp(box[2], box[0]) <= 0 || cmp(box[3], box[1]) <= 0) {
            throw new Error("Правая граница должна быть больше левой, верхняя — больше нижней.");
        }
        return box;
    }

    function readFile(text) {
        const rows = readRows(text);
        if (rows.length < 2 || !/^\d+$/.test(rows[0]) || Number(rows[0]) !== rows.length - 2) {
            throw new Error("В первой строке укажите количество отрезков, в последней — четыре границы окна.");
        }
        const box = readBox(rows[rows.length - 1]);
        const lines = rows.slice(1, -1).map(readLine);
        return { box, lines };
    }

    function showAsInputs() {
        state.boxes[state.mode].forEach((value, i) => { boxInputs[i].value = String(Number(value.toPrecision(10))); });
    }

    function writeLines() {
        $("line-data").value = state.lines.map(line => line.map(value => Number(value.toPrecision(10))).join(" ")).join("\n");
    }

    function setRings(rings) {
        state.rings = rings;
        state.convex = rings.length === 1 && Clipping.isConvex(rings[0]);
    }

    function loadPolygon(key) {
        const specimen = Examples.polygons[key];
        setRings(specimen.rings.map(ring => ring.map(point => point.slice())));
        $("polygon-data").value = state.rings.map(ring => ring.map(point => point.join(" ")).join("; ")).join("\n");
        if (!state.convex) $("polygon-method").value = "weiler";
        state.boxes.polygons = Examples.box.slice();
        if (state.mode === "polygons") {
            showAsInputs();
            resetView();
            notify("");
        }
    }

    function fitBounds() {
        const box = state.boxes[state.mode];
        const bounds = box.slice();
        if (state.mode === "bulk") {
            const width = Math.max(190, (box[2] - box[0]) * 2.2);
            const height = Math.max(140, (box[3] - box[1]) * 2.2);
            const cx = (box[0] + box[2]) / 2;
            const cy = (box[1] + box[3]) / 2;
            return [cx - width / 2, cy - height / 2, cx + width / 2, cy + height / 2];
        }
        function add(x, y) {
            bounds[0] = Math.min(bounds[0], x);
            bounds[1] = Math.min(bounds[1], y);
            bounds[2] = Math.max(bounds[2], x);
            bounds[3] = Math.max(bounds[3], y);
        }
        if (state.mode === "lines") {
            for (const [ax, ay, bx, by] of state.lines) {
                add(ax, ay);
                add(bx, by);
            }
        } else {
            for (const ring of state.rings) {
                for (const [x, y] of ring) add(x, y);
            }
        }
        return bounds;
    }

    function resetView() {
        const [left, bottom, right, top] = fitBounds();
        state.views[state.mode] = {
            x: (left + right) / 2,
            y: (bottom + top) / 2,
            scale: Math.min(115, state.width / Math.max((right - left) * 1.24, 8),
                state.height / Math.max((top - bottom) * 1.27, 8))
        };
        requestDraw();
    }

    function view() {
        const { x, y, scale } = state.views[state.mode];
        return { x, y, scale, width: state.width, height: state.height };
    }

    function resize() {
        const rect = canvas.getBoundingClientRect();
        state.width = rect.width;
        state.height = rect.height;
        state.ratio = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = Math.round(rect.width * state.ratio);
        canvas.height = Math.round(rect.height * state.ratio);
        ctx.setTransform(state.ratio, 0, 0, state.ratio, 0, 0);
        if (!state.views[state.mode]) resetView();
        requestDraw();
    }

    function setRows(id, rows) {
        const body = $(id);
        const fragment = document.createDocumentFragment();
        for (const row of rows) {
            const tr = document.createElement("tr");
            for (const cell of row) {
                const td = document.createElement("td");
                td.textContent = cell;
                tr.appendChild(td);
            }
            fragment.appendChild(tr);
        }
        body.replaceChildren(fragment);
    }

    function summary(text) {
        $("result-summary").textContent = text;
    }

    function drawLines(box, currentView) {
        const selected = $("line-method").value;
        const chosen = Clipping[selected];
        const table = [];
        let result;
        for (const [label, clip] of methods) {
            const stats = { multiplications: 0, divisions: 0 };
            const parts = [];
            for (const [ax, ay, bx, by] of state.lines) {
                const part = [];
                if (clip(ax, ay, bx, by, box, part, stats)) parts.push(part);
            }
            table.push([label, int.format(parts.length), int.format(stats.multiplications), int.format(stats.divisions)]);
            if (clip === chosen) result = parts;
        }
        Painter.draw(ctx, currentView, box, { original: state.lines, result });
        setRows("line-stats", table);
        summary("Исходных отрезков: " + int.format(state.lines.length) + " · Видимых: " + int.format(result.length));
    }

    function drawPolygons(box, currentView) {
        const selected = $("polygon-method").value;
        const result = selected === "convex"
            ? (state.convex ? Clipping.sutherlandHodgman(state.rings[0], box) : [])
            : PolygonClipping.weilerAtherton(state.rings, box);
        Painter.draw(ctx, currentView, box, { rings: state.rings, result });
        let parts = 0;
        let holes = 0;
        let area = 0;
        const table = result.map(ring => {
            const signed = signedArea(ring);
            area += signed;
            const hole = cmp(signed, 0, EPS * EPS) < 0;
            if (hole) holes++;
            else parts++;
            return [hole ? "Отверстие" : "Внешний контур", int.format(ring.length),
                number.format(Math.abs(signed)), ring.map(([x, y]) => "(" + number.format(x) + "; " + number.format(y) + ")").join("  ")];
        });
        setRows("polygon-stats", table.length ? table : [["Нет области", "—", "—", "—"]]);
        summary("Частей: " + int.format(parts) + " · Отверстий: " + int.format(holes) + " · Площадь: " + number.format(area));
    }

    function drawBulk(box, currentView, time) {
        const result = [];
        const original = [];
        const data = state.data;
        if (!data) {
            Painter.draw(ctx, currentView, box, { original, result, bulk: true });
            summary("Создайте набор отрезков");
            return;
        }

        const startQuery = performance.now();
        const lines = data.lines;
        const clip = Clipping[$("bulk-method").value];
        const counts = Spatial.query(data, state.tree, box, clip, (part, i) => {
            if (result.length >= drawLimit) return;
            result.push(part.slice());
            original.push([lines[i], lines[i + 1], lines[i + 2], lines[i + 3]]);
        });
        const afterQuery = performance.now();
        Painter.draw(ctx, currentView, box, { original, result, bulk: true });
        const afterDraw = performance.now();
        if (state.animation && time - state.lastStats < 250) return;
        state.lastStats = time;

        const indexText = state.tree
            ? " · Глубина: " + state.tree.depth + " · Узлов: " + int.format(state.tree.size)
            : " · Полный проход с AABB";
        const limitText = counts.visible > drawLimit ? " · На сетке: " + int.format(drawLimit) : "";
        summary(int.format(data.count) + " отрезков · Видимых: " + int.format(counts.visible) + indexText + limitText);
        $("metric-tested").textContent = int.format(counts.tested);
        $("metric-candidates").textContent = int.format(counts.candidates);
        $("metric-query").textContent = quickNumber.format(afterQuery - startQuery);
        $("metric-draw").textContent = quickNumber.format(afterDraw - startQuery);
        const animation = state.animation;
        if (animation && time > animation.sampleAt && animation.frames > 0) {
            $("metric-fps").textContent = quickNumber.format(animation.frames * 1000 / (time - animation.sampleAt));
            animation.frames = 0;
            animation.sampleAt = time;
        } else if (!animation) {
            $("metric-fps").textContent = "—";
        }
    }

    function tick(time) {
        state.frame = 0;
        if (state.animation) {
            const a = state.animation;
            if (a.start === null) {
                a.start = time;
                a.sampleAt = time;
            }
            const phase = (time - a.start) / 1700;
            const dx = 36 * Math.sin(phase);
            const dy = 20 * (1 - Math.cos(phase));
            state.boxes.bulk = translateBox(a.box, dx, dy);
            a.frames++;
        }

        const currentView = view();
        const box = state.boxes[state.mode];
        if (state.mode === "lines") drawLines(box, currentView);
        else if (state.mode === "polygons") drawPolygons(box, currentView);
        else drawBulk(box, currentView, time);
        if (state.animation) requestDraw();
    }

    function requestDraw() {
        if (!state.frame) state.frame = requestAnimationFrame(tick);
    }

    function stopMotion() {
        if (state.animation) {
            state.animation = null;
            motion.checked = false;
            if (state.mode === "bulk") showAsInputs();
        }
    }

    function switchMode(mode) {
        stopMotion();
        state.mode = mode;
        state.drag = null;
        canvas.style.cursor = "grab";
        for (const tab of tabs) {
            const active = tab.dataset.mode === mode;
            tab.classList.toggle("active", active);
            tab.setAttribute("aria-pressed", String(active));
            $(tab.dataset.mode + "-controls").hidden = !active;
        }
        $("line-results").hidden = mode !== "lines";
        $("polygon-results").hidden = mode !== "polygons";
        $("bulk-results").hidden = mode !== "bulk";
        showAsInputs();
        notify("");
        if (!state.views[mode]) resetView();
        requestDraw();
    }

    function buildBulk(newData) {
        if (state.busy) return;
        stopMotion();
        state.busy = true;
        make.disabled = treeDepth.disabled = compareButton.disabled = motion.disabled = true;
        $("bulk-comparison").hidden = true;
        notify("Подготовка набора и индекса…");
        const depth = Number(treeDepth.value);
        window.setTimeout(() => {
            try {
                const data = newData ? newData() : state.data;
                const start = performance.now();
                const index = depth ? Spatial.buildTree(data, depth) : null;
                state.buildMs = performance.now() - start;
                state.data = data;
                state.tree = index;
                if (state.mode === "bulk") {
                    notify(index ? "Индекс построен за " + quickNumber.format(state.buildMs) + " мс." : "Готов полный проход с AABB.");
                }
            } catch (error) {
                if (state.mode === "bulk") notify(error.message, true);
            } finally {
                state.busy = false;
                make.disabled = treeDepth.disabled = false;
                compareButton.disabled = motion.disabled = !state.data;
                if (state.mode === "bulk") requestDraw();
            }
        }, 20);
    }

    function compareBulk() {
        if (!state.data || state.busy) return;
        stopMotion();
        const box = state.boxes.bulk;
        const width = box[2] - box[0];
        const height = box[3] - box[1];
        const windows = Spatial.offsets(91, 24).map(([x, y]) =>
            [x, y, x + width, y + height]);
        const rows = [];
        const dataset = state.data;
        const tree = state.tree;
        state.busy = true;
        make.disabled = treeDepth.disabled = compareButton.disabled = motion.disabled = true;
        notify("Сравнение на 24 положениях окна…");
        window.setTimeout(() => {
            try {
                for (const [name, clip] of methods) {
                    const stats = { multiplications: 0, divisions: 0 };
                    let visible = 0;
                    for (const window of windows) {
                        visible += Spatial.query(dataset, tree, window, clip, null, stats).visible;
                    }
                    const samples = [];
                    for (let i = 0; i < 3; i++) {
                        const start = performance.now();
                        for (const window of windows) Spatial.query(dataset, tree, window, clip);
                        samples.push((performance.now() - start) / windows.length);
                    }
                    samples.sort((a, b) => a - b);
                    rows.push([name, int.format(visible), int.format(stats.multiplications),
                        int.format(stats.divisions), number.format(samples[1])]);
                }
                setRows("bulk-stats", rows);
                $("bulk-comparison").hidden = false;
                if (state.mode === "bulk") notify("Сравнение завершено.");
            } catch (error) {
                if (state.mode === "bulk") notify(error.message, true);
            } finally {
                state.busy = false;
                make.disabled = treeDepth.disabled = compareButton.disabled = motion.disabled = false;
                if (state.mode === "bulk") requestDraw();
            }
        }, 20);
    }

    function pointer(event) {
        const rect = canvas.getBoundingClientRect();
        return [event.clientX - rect.left, event.clientY - rect.top];
    }

    function activeLines() {
        return state.mode === "lines" ? state.lines : [];
    }

    function limit(value) {
        return Math.max(-coordinateLimit, Math.min(coordinateLimit, value));
    }

    function movePoint(dx, dy, point) {
        return [limit(point[0] + dx), limit(point[1] + dy)];
    }

    function translateBox(box, dx, dy) {
        dx = Math.max(-coordinateLimit - box[0], Math.min(coordinateLimit - box[2], dx));
        dy = Math.max(-coordinateLimit - box[1], Math.min(coordinateLimit - box[3], dy));
        return [box[0] + dx, box[1] + dy, box[2] + dx, box[3] + dy];
    }

    function resizeBox(drag, dx, dy) {
        const old = drag.box;
        const box = old.slice();
        const minWidth = Math.min(old[2] - old[0], Math.max(EPS * 2, 8 / drag.view.scale));
        const minHeight = Math.min(old[3] - old[1], Math.max(EPS * 2, 8 / drag.view.scale));
        if (drag.xSide === 0) box[0] = Math.min(old[2] - minWidth, limit(old[0] + dx));
        if (drag.xSide === 2) box[2] = Math.max(old[0] + minWidth, limit(old[2] + dx));
        if (drag.ySide === 1) box[1] = Math.min(old[3] - minHeight, limit(old[1] + dy));
        if (drag.ySide === 3) box[3] = Math.max(old[1] + minHeight, limit(old[3] + dy));
        return box;
    }

    function dragMove(drag, x, y) {
        const dx = (x - drag.x) / drag.view.scale;
        const dy = (drag.y - y) / drag.view.scale;
        if (drag.kind === "pan") {
            const camera = state.views[state.mode];
            camera.x = limit(drag.view.x - dx);
            camera.y = limit(drag.view.y - dy);
        } else if (drag.kind === "endpoint") {
            const line = state.lines[drag.index];
            const index = drag.end;
            [line[index], line[index + 1]] = movePoint(dx, dy, drag.line.slice(index, index + 2));
            $("line-example").value = "custom";
        } else if (drag.kind === "line") {
            state.lines[drag.index] = movePoint(dx, dy, drag.line.slice(0, 2)).concat(movePoint(dx, dy, drag.line.slice(2)));
            $("line-example").value = "custom";
        } else {
            state.boxes[state.mode] = drag.kind === "window" ? translateBox(drag.box, dx, dy) : resizeBox(drag, dx, dy);
            showAsInputs();
        }
        requestDraw();
    }

    canvas.addEventListener("pointerdown", event => {
        if (event.button !== 0 || state.drag) return;
        const [x, y] = pointer(event);
        const currentView = view();
        const box = state.boxes[state.mode];
        const hit = Painter.pick(currentView, box, activeLines(), x, y);
        if (hit.kind !== "pan") stopMotion();
        const line = hit.index !== undefined ? state.lines[hit.index].slice() : null;
        state.drag = { ...hit, pointerId: event.pointerId, x, y, view: currentView, box: box.slice(), line };
        canvas.style.cursor = hit.kind === "pan" ? "grabbing" : hit.cursor;
        canvas.setPointerCapture(event.pointerId);
    });

    canvas.addEventListener("pointermove", event => {
        const [x, y] = pointer(event);
        const drag = state.drag;
        if (drag && drag.pointerId === event.pointerId) dragMove(drag, x, y);
        else if (!drag) canvas.style.cursor = Painter.pick(view(), state.boxes[state.mode], activeLines(), x, y).cursor;
        const [wx, wy] = Painter.toWorld(view(), x, y);
        $("pointer").textContent = "X " + quickNumber.format(wx) + " · Y " + quickNumber.format(wy);
    });

    function stopDrag(event) {
        const drag = state.drag;
        if (!drag || drag.pointerId !== event.pointerId) return;
        if (drag.line) writeLines();
        state.drag = null;
    }

    canvas.addEventListener("pointerup", stopDrag);
    canvas.addEventListener("pointercancel", stopDrag);
    canvas.addEventListener("lostpointercapture", stopDrag);
    canvas.addEventListener("wheel", event => {
        event.preventDefault();
        if (state.drag) return;
        const [x, y] = pointer(event);
        const [wx, wy] = Painter.toWorld(view(), x, y);
        const camera = state.views[state.mode];
        const delta = Math.max(-180, Math.min(180, event.deltaY));
        camera.scale = Math.max(0.0001, Math.min(180, camera.scale * Math.exp(-delta * 0.0025)));
        camera.x = limit(wx - (x - state.width / 2) / camera.scale);
        camera.y = limit(wy + (y - state.height / 2) / camera.scale);
        requestDraw();
    }, { passive: false });

    $("window-form").addEventListener("submit", event => {
        event.preventDefault();
        try {
            const box = readBox(boxInputs.map(field => field.value).join(" "));
            stopMotion();
            state.boxes[state.mode] = box;
            showAsInputs();
            notify("");
            requestDraw();
        } catch (error) { notify(error.message, true); }
    });

    $("line-example").addEventListener("change", event => {
        const key = event.target.value;
        if (key === "custom") return;
        state.lines = (key === "all" ? Examples.lines : [Examples.lines[Number(key)]]).map(item => item.line.slice());
        state.boxes.lines = Examples.box.slice();
        writeLines();
        showAsInputs();
        resetView();
        notify("");
    });

    $("apply-lines").addEventListener("click", () => {
        try {
            const lines = readRows($("line-data").value).map(readLine);
            state.lines = lines;
            $("line-example").value = "custom";
            resetView();
            notify("Отрезки построены.");
        } catch (error) { notify(error.message, true); }
    });

    file.addEventListener("change", () => {
        const selected = file.files[0];
        if (!selected) return;
        const reader = new FileReader();
        reader.onload = () => {
            try {
                const { box, lines } = readFile(String(reader.result));
                state.lines = lines;
                state.boxes.lines = box;
                $("line-example").value = "custom";
                writeLines();
                if (state.mode === "lines") {
                    showAsInputs();
                    resetView();
                    notify("Загружено отрезков: " + int.format(lines.length) + ".");
                }
            } catch (error) {
                if (state.mode === "lines") notify(error.message, true);
            }
            file.value = "";
        };
        reader.onerror = () => {
            file.value = "";
            if (state.mode === "lines") notify("Не удалось прочитать файл.", true);
        };
        reader.readAsText(selected);
    });

    $("polygon-example").addEventListener("change", event => {
        if (event.target.value !== "custom") loadPolygon(event.target.value);
    });

    $("apply-polygon").addEventListener("click", () => {
        try {
            const rings = readRows($("polygon-data").value).map(row => Clipping.cleanRing(
                row.split(";").filter(piece => piece.trim()).map(part => {
                    const point = values(part);
                    if (point.length !== 2) throw new Error("У каждой вершины должны быть две координаты.");
                    return point;
                })
            ));
            if (!rings.length || rings.some(ring => ring.length < 3)) {
                throw new Error("В каждом контуре должно быть минимум три вершины.");
            }
            if (rings.reduce((sum, ring) => sum + ring.length, 0) > 160) {
                throw new Error("Для интерактивного обхода введите до 160 вершин.");
            }
            setRings(rings);
            if (!state.convex) $("polygon-method").value = "weiler";
            $("polygon-example").value = "custom";
            resetView();
            notify("Контуры построены.");
        } catch (error) { notify(error.message, true); }
    });

    $("polygon-method").addEventListener("change", event => {
        if (event.target.value === "convex" && !state.convex) {
            event.target.value = "weiler";
            notify("Выберите один выпуклый контур для Сазерленда–Ходжмана.", true);
        } else notify("");
        requestDraw();
    });

    $("line-method").addEventListener("change", requestDraw);
    $("bulk-method").addEventListener("change", requestDraw);
    $("reset-view").addEventListener("click", resetView);
    make.addEventListener("click", () => buildBulk(() => Spatial.generate(Spatial.COUNT, state.seed++)));
    treeDepth.addEventListener("change", () => { if (state.data) buildBulk(null); });
    compareButton.addEventListener("click", compareBulk);

    motion.addEventListener("change", () => {
        if (motion.checked && state.data) {
            state.animation = { box: state.boxes.bulk.slice(), start: null, sampleAt: 0, frames: 0 };
            state.lastStats = -Infinity;
        } else stopMotion();
        requestDraw();
    });

    for (const tab of tabs) tab.addEventListener("click", () => switchMode(tab.dataset.mode));
    Examples.lines.forEach((item, index) => $("line-example").add(new Option(item.name, String(index))));
    $("line-example").add(new Option("Свои отрезки", "custom"));
    for (const [key, specimen] of Object.entries(Examples.polygons)) {
        $("polygon-example").add(new Option(specimen.name, key));
    }
    $("polygon-example").add(new Option("Свой контур", "custom"));
    $("polygon-example").value = "corners";
    loadPolygon("corners");
    writeLines();
    resize();
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(resize).observe(canvas);
    else window.addEventListener("resize", resize);
})();
