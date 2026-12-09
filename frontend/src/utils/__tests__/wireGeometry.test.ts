import { describe, expect, it } from "vitest";
import {
    decomposePathToStraightSegments,
    findWireCrossings,
    BRIDGE_RADIUS,
    findSnapTarget,
    calculateOrthogonalRoute,
    getWireAttachmentPoints,
    simplifyWaypoints,
    routeOrthogonalConnection,
    routeOrthogonalThroughWaypoints,
    buildOrthogonalSvgPath,
    getComponentObstacleBoxes,
    computeCircuitRouting,
    getTerminalFlowPosition,
    pathObeysLeadConstraints,
    type ObstacleBox,
    type StraightSegment,
} from "../wireGeometry";
import {
    createDefaultComponent,
    createEmptyCircuitDocument,
} from "../circuitAdapter";
import type { CircuitDocument, WireConnection } from "../../types/circuit";

describe("wireGeometry", () => {
    function assertStrictlyOrthogonal(points: Array<{ x: number; y: number }>) {
        expect(points.length).toBeGreaterThanOrEqual(2);
        for (let i = 0; i < points.length - 1; i++) {
            const p1 = points[i];
            const p2 = points[i + 1];
            const isHoriz = Math.abs(p1.y - p2.y) < 1e-4 && Math.abs(p1.x - p2.x) > 1e-4;
            const isVert = Math.abs(p1.x - p2.x) < 1e-4 && Math.abs(p1.y - p2.y) > 1e-4;
            expect(isHoriz || isVert).toBe(true);
        }
    }
    describe("decomposePathToStraightSegments", () => {
        it("extracts straight horizontal and vertical segments while skipping corner quad curves", () => {
            // Typical smooth-step path with 2 bends (radius 4)
            const pathStr = "M0 0L 46,0Q 50,0 50,4L 50,96Q 50,100 54,100L100 100";
            const segments = decomposePathToStraightSegments(pathStr, "wire_test");

            expect(segments).toHaveLength(3);

            expect(segments[0]).toMatchObject({
                connectionId: "wire_test",
                x1: 0,
                y1: 0,
                x2: 46,
                y2: 0,
                orientation: "horizontal",
                minX: 0,
                maxX: 46,
                minY: 0,
                maxY: 0,
            });

            expect(segments[1]).toMatchObject({
                connectionId: "wire_test",
                x1: 50,
                y1: 4,
                x2: 50,
                y2: 96,
                orientation: "vertical",
                minX: 50,
                maxX: 50,
                minY: 4,
                maxY: 96,
            });

            expect(segments[2]).toMatchObject({
                connectionId: "wire_test",
                x1: 54,
                y1: 100,
                x2: 100,
                y2: 100,
                orientation: "horizontal",
                minX: 54,
                maxX: 100,
                minY: 100,
                maxY: 100,
            });
        });
    });

    describe("findWireCrossings", () => {
        function buildTestDocWithCrossingWires(): CircuitDocument {
            const doc = createEmptyCircuitDocument("CrossTest");
            // Horizontal wire: between two junctions at (20, 100) and (180, 100)
            doc.junctions.push({ id: "jh1", position: { x: 20, y: 100 } });
            doc.junctions.push({ id: "jh2", position: { x: 180, y: 100 } });
            const wH: WireConnection = {
                id: "w_horiz",
                source: { kind: "junction", junction_id: "jh1" },
                target: { kind: "junction", junction_id: "jh2" },
                waypoints: [],
            };

            // Vertical wire: between two junctions at (100, 20) and (100, 180)
            doc.junctions.push({ id: "jv1", position: { x: 100, y: 20 } });
            doc.junctions.push({ id: "jv2", position: { x: 100, y: 180 } });
            const wV: WireConnection = {
                id: "w_vert",
                source: { kind: "junction", junction_id: "jv1" },
                target: { kind: "junction", junction_id: "jv2" },
                waypoints: [],
            };

            doc.connections.push(wH, wV);
            return doc;
        }

        it("generates a bridge where horizontal wire hops over vertical wire", () => {
            const doc = buildTestDocWithCrossingWires();
            const bridges = findWireCrossings(doc);

            expect(bridges).toHaveLength(1);
            const b = bridges[0];
            expect(b.horizontalConnectionId).toBe("w_horiz");
            expect(b.verticalConnectionId).toBe("w_vert");
            expect(b.crossingX).toBe(100);
            expect(b.crossingY).toBe(100);
            expect(b.radius).toBe(BRIDGE_RADIUS);
            expect(b.startX).toBe(100 - BRIDGE_RADIUS);
            expect(b.endX).toBe(100 + BRIDGE_RADIUS);
            expect(b.y).toBe(100);
            expect(b.maskPath).toBe("M 94 100 L 106 100 M 100 95 L 100 105");
            expect(b.arcPath).toBe("M 94 100 A 6 6 0 0 0 106 100");
            expect(b.selected).toBe(false);
        });

        it("ensures horizontal wire always bridges vertical wire regardless of connection creation order", () => {
            const doc = buildTestDocWithCrossingWires();
            // Reverse order of connections in doc
            doc.connections.reverse();

            const bridges = findWireCrossings(doc);
            expect(bridges).toHaveLength(1);
            expect(bridges[0].horizontalConnectionId).toBe("w_horiz");
            expect(bridges[0].verticalConnectionId).toBe("w_vert");
        });

        it("does NOT generate a bridge when wires meet at an intentional junction", () => {
            const doc = buildTestDocWithCrossingWires();
            // Place an intentional junction right at the intersection (100, 100)
            doc.junctions.push({ id: "j_intentional", position: { x: 100, y: 100 } });

            const bridges = findWireCrossings(doc);
            expect(bridges).toHaveLength(0);
        });

        it("does NOT generate a bridge when crossing is within 8px of a component terminal", () => {
            const doc = buildTestDocWithCrossingWires();
            // Place a resistor whose lead tip lands at (100, 100)
            // Resistor at (60, 100), 0 deg: leads at (20, 100) and (100, 100)
            const r = createDefaultComponent("RESISTOR", { x: 60, y: 100 }, [], "r_crossing");
            doc.components.push(r);

            // Pass straight segments crossing at (100, 100) to isolate the bridge terminal-proximity filter test
            const segments: StraightSegment[] = [
                {
                    id: "w_horiz_0",
                    connectionId: "w_horiz",
                    orientation: "horizontal",
                    x1: 20,
                    y1: 100,
                    x2: 180,
                    y2: 100,
                    minX: 20,
                    maxX: 180,
                    minY: 100,
                    maxY: 100,
                },
                {
                    id: "w_vert_0",
                    connectionId: "w_vert",
                    orientation: "vertical",
                    x1: 100,
                    y1: 20,
                    x2: 100,
                    y2: 180,
                    minX: 100,
                    maxX: 100,
                    minY: 20,
                    maxY: 180,
                },
            ];

            const bridges = findWireCrossings(doc, new Set(), segments);
            expect(bridges).toHaveLength(0);
        });

        it("does NOT generate a bridge when crossing is within minimum margin of wire corner / end", () => {
            const doc = createEmptyCircuitDocument("NearEndTest");
            // Horizontal wire from (96, 100) to (180, 100) — margin from start (96) to x=100 is only 4px (< 6px MIN_CROSSING_MARGIN)
            doc.junctions.push({ id: "jh1", position: { x: 96, y: 100 } });
            doc.junctions.push({ id: "jh2", position: { x: 180, y: 100 } });
            doc.connections.push({
                id: "w_horiz_short",
                source: { kind: "junction", junction_id: "jh1" },
                target: { kind: "junction", junction_id: "jh2" },
                waypoints: [],
            });

            // Vertical wire at x=100 from (100, 20) to (100, 180)
            doc.junctions.push({ id: "jv1", position: { x: 100, y: 20 } });
            doc.junctions.push({ id: "jv2", position: { x: 100, y: 180 } });
            doc.connections.push({
                id: "w_vert",
                source: { kind: "junction", junction_id: "jv1" },
                target: { kind: "junction", junction_id: "jv2" },
                waypoints: [],
            });

            const bridges = findWireCrossings(doc);
            expect(bridges).toHaveLength(0);
        });

        it("handles multiple crossings on a single horizontal wire in ordered sequence", () => {
            const doc = createEmptyCircuitDocument("MultiCrossTest");
            // Horizontal wire at y=100 from x=20 to x=300
            doc.junctions.push({ id: "jh1", position: { x: 20, y: 100 } });
            doc.junctions.push({ id: "jh2", position: { x: 300, y: 100 } });
            doc.connections.push({
                id: "w_horiz",
                source: { kind: "junction", junction_id: "jh1" },
                target: { kind: "junction", junction_id: "jh2" },
                waypoints: [],
            });

            // Vertical wire 1 at x=80
            doc.junctions.push({ id: "jv1a", position: { x: 80, y: 20 } });
            doc.junctions.push({ id: "jv1b", position: { x: 80, y: 180 } });
            doc.connections.push({
                id: "w_vert1",
                source: { kind: "junction", junction_id: "jv1a" },
                target: { kind: "junction", junction_id: "jv1b" },
                waypoints: [],
            });

            // Vertical wire 2 at x=200
            doc.junctions.push({ id: "jv2a", position: { x: 200, y: 20 } });
            doc.junctions.push({ id: "jv2b", position: { x: 200, y: 180 } });
            doc.connections.push({
                id: "w_vert2",
                source: { kind: "junction", junction_id: "jv2a" },
                target: { kind: "junction", junction_id: "jv2b" },
                waypoints: [],
            });

            const bridges = findWireCrossings(doc);
            expect(bridges).toHaveLength(2);
            expect(bridges[0].crossingX).toBe(80);
            expect(bridges[1].crossingX).toBe(200);
            expect(bridges[0].horizontalConnectionId).toBe("w_horiz");
            expect(bridges[1].horizontalConnectionId).toBe("w_horiz");
        });

        it("marks bridge as selected when horizontal wire is selected", () => {
            const doc = buildTestDocWithCrossingWires();

            // Selected horizontal wire
            const bridges1 = findWireCrossings(doc, new Set(["w_horiz"]));
            expect(bridges1[0].selected).toBe(true);

            // Selected vertical wire (crossed underneath) -> bridge itself is not selected
            const bridges2 = findWireCrossings(doc, new Set(["w_vert"]));
            expect(bridges2[0].selected).toBe(false);
        });

        it("updates bridge geometry dynamically when connected components move", () => {
            const doc = createEmptyCircuitDocument("MoveTest");
            const r1 = createDefaultComponent("RESISTOR", { x: 100, y: 200 }, [], "r1", 0);
            const r2 = createDefaultComponent("RESISTOR", { x: 300, y: 200 }, [r1], "r2", 0);
            const r3 = createDefaultComponent("RESISTOR", { x: 200, y: 100 }, [r1, r2], "r3", 90);
            const r4 = createDefaultComponent("RESISTOR", { x: 200, y: 300 }, [r1, r2, r3], "r4", 90);
            doc.components.push(r1, r2, r3, r4);

            doc.connections.push({
                id: "w_horiz",
                source: { kind: "terminal", component_id: "r1", terminal_id: "r1_2" },
                target: { kind: "terminal", component_id: "r2", terminal_id: "r2_1" },
                waypoints: [],
            });
            doc.connections.push({
                id: "w_vert",
                source: { kind: "terminal", component_id: "r3", terminal_id: "r3_2" },
                target: { kind: "terminal", component_id: "r4", terminal_id: "r4_1" },
                waypoints: [],
            });

            // Initial bridge at (200, 200)
            const bridges1 = findWireCrossings(doc);
            expect(bridges1).toHaveLength(1);
            expect(bridges1[0].crossingX).toBe(200);
            expect(bridges1[0].crossingY).toBe(200);

            // Move r1 and r2 down by 40px (from y=200 to y=240)
            r1.visual!.position = { x: 100, y: 240 };
            r2.visual!.position = { x: 300, y: 240 };

            const bridges2 = findWireCrossings(doc);
            expect(bridges2).toHaveLength(1);
            expect(bridges2[0].crossingX).toBe(200);
            expect(bridges2[0].crossingY).toBe(240);
            expect(bridges2[0].maskPath).toContain("240");
            expect(bridges2[0].arcPath).toContain("240");
        });

        it("creates a bridge between wires that share an electrical node elsewhere but cross without a junction", () => {
            const doc = createEmptyCircuitDocument("CommonNetCrossTest");
            // J0 is a shared electrical node elsewhere (e.g. power bus)
            doc.junctions.push({ id: "j0", position: { x: 10, y: 10 } });

            // Wire 1 originates at J0, routes horizontally through (20, 100) to (180, 100)
            doc.junctions.push({ id: "jh1", position: { x: 20, y: 100 } });
            doc.junctions.push({ id: "jh2", position: { x: 180, y: 100 } });
            doc.connections.push({
                id: "w1",
                source: { kind: "junction", junction_id: "jh1" },
                target: { kind: "junction", junction_id: "jh2" },
                waypoints: [],
            });

            // Wire 2 also originates at J0, routes vertically through (100, 20) to (100, 180)
            doc.junctions.push({ id: "jv1", position: { x: 100, y: 20 } });
            doc.junctions.push({ id: "jv2", position: { x: 100, y: 180 } });
            doc.connections.push({
                id: "w2",
                source: { kind: "junction", junction_id: "jv1" },
                target: { kind: "junction", junction_id: "jv2" },
                waypoints: [],
            });

            // Even if they are part of the same circuit, because they cross at (100, 100)
            // without a local junction, a visual crossover bridge is created
            const bridges = findWireCrossings(doc);
            expect(bridges).toHaveLength(1);
            expect(bridges[0].crossingX).toBe(100);
            expect(bridges[0].crossingY).toBe(100);
        });

        it("detects crossing on a routed wire with intermediate orthogonal step bends", () => {
            const doc = createEmptyCircuitDocument("StepPathTest");
            // w_routed: step path from (100, 100) to (300, 300)
            // Smooth-step creates horizontal segment (y=100), vertical segment (x=200), horizontal segment (y=300)
            doc.junctions.push({ id: "jr1", position: { x: 100, y: 100 } });
            doc.junctions.push({ id: "jr2", position: { x: 300, y: 300 } });
            doc.connections.push({
                id: "w_routed",
                source: { kind: "junction", junction_id: "jr1" },
                target: { kind: "junction", junction_id: "jr2" },
                waypoints: [],
            });

            // w_cross: horizontal wire crossing the vertical leg of w_routed at y=200
            doc.junctions.push({ id: "jc1", position: { x: 50, y: 200 } });
            doc.junctions.push({ id: "jc2", position: { x: 350, y: 200 } });
            doc.connections.push({
                id: "w_cross",
                source: { kind: "junction", junction_id: "jc1" },
                target: { kind: "junction", junction_id: "jc2" },
                waypoints: [],
            });

            const bridges = findWireCrossings(doc);
            expect(bridges).toHaveLength(1);
            expect(bridges[0].horizontalConnectionId).toBe("w_cross");
            expect(bridges[0].verticalConnectionId).toBe("w_routed");
            expect(bridges[0].crossingX).toBe(300);
            expect(bridges[0].crossingY).toBe(200);
        });
    });

    describe("findSnapTarget, calculateOrthogonalRoute, simplifyWaypoints", () => {
        it("finds junction snap target with highest priority", () => {
            const circuit = {
                junctions: [{ id: "j1", position: { x: 100, y: 100 } }],
                components: [],
            };
            const res = findSnapTarget({ x: 105, y: 105 }, circuit, [], 15);
            expect(res.target).toEqual({ kind: "junction", junctionId: "j1" });
            expect(res.point).toEqual({ x: 100, y: 100 });
        });

        it("finds terminal snap target when within radius", () => {
            const circuit = {
                junctions: [],
                components: [
                    {
                        id: "r1",
                        type: "resistor",
                        visual: { position: { x: 100, y: 100 }, rotation: 0 },
                        terminals: [{ id: "r1_1" }, { id: "r1_2" }],
                    },
                ],
            };
            // Resistor terminal 1 is at (60, 100), terminal 2 is at (140, 100)
            const res = findSnapTarget({ x: 62, y: 102 }, circuit, [], 15);
            expect(res.target).toEqual({ kind: "terminal", componentId: "r1", terminalId: "r1_1" });
            expect(res.point).toEqual({ x: 60, y: 100 });
        });

        it("finds wire segment snap target and projects orthogonally", () => {
            const circuit = { junctions: [], components: [] };
            const seg = {
                id: "w1_seg",
                connectionId: "w1",
                x1: 0,
                y1: 100,
                x2: 200,
                y2: 100,
                orientation: "horizontal" as const,
                minX: 0,
                maxX: 200,
                minY: 100,
                maxY: 100,
            };
            const res = findSnapTarget({ x: 78, y: 104 }, circuit, [seg], 15);
            expect(res.target).toEqual({ kind: "segment", connectionId: "w1", segmentIndex: 0 });
            expect(res.point).toEqual({ x: 80, y: 100 });
        });

        it("getWireAttachmentPoints returns all discrete 20px grid points along horizontal and vertical wire segments", () => {
            const segHoriz = {
                id: "w1_seg",
                connectionId: "w1",
                x1: 40,
                y1: 100,
                x2: 120,
                y2: 100,
                orientation: "horizontal" as const,
                minX: 40,
                maxX: 120,
                minY: 100,
                maxY: 100,
            };
            const segVert = {
                id: "w2_seg",
                connectionId: "w2",
                x1: 120,
                y1: 100,
                x2: 120,
                y2: 160,
                orientation: "vertical" as const,
                minX: 120,
                maxX: 120,
                minY: 100,
                maxY: 160,
            };

            const dots = getWireAttachmentPoints([segHoriz, segVert], 20);
            // Horizontal segment: (40, 100), (60, 100), (80, 100), (100, 100), (120, 100) -> 5 points
            // Vertical segment: (120, 100) already seen, (120, 120), (120, 140), (120, 160) -> 3 more points
            expect(dots).toHaveLength(8);
            expect(dots).toContainEqual({ x: 40, y: 100 });
            expect(dots).toContainEqual({ x: 60, y: 100 });
            expect(dots).toContainEqual({ x: 80, y: 100 });
            expect(dots).toContainEqual({ x: 100, y: 100 });
            expect(dots).toContainEqual({ x: 120, y: 100 });
            expect(dots).toContainEqual({ x: 120, y: 120 });
            expect(dots).toContainEqual({ x: 120, y: 140 });
            expect(dots).toContainEqual({ x: 120, y: 160 });
        });

        it("findSnapTarget reuses existing junction when snapping to a wire dot that already has a junction", () => {
            const circuit = {
                junctions: [{ id: "existing_junc", position: { x: 80, y: 100 } }],
                components: [],
            };
            const seg = {
                id: "w1_seg",
                connectionId: "w1",
                x1: 0,
                y1: 100,
                x2: 200,
                y2: 100,
                orientation: "horizontal" as const,
                minX: 0,
                maxX: 200,
                minY: 100,
                maxY: 100,
            };
            // Cursor is near (80, 100)
            const res = findSnapTarget({ x: 82, y: 98 }, circuit, [seg], 15);
            expect(res.target).toEqual({ kind: "junction", junctionId: "existing_junc" });
            expect(res.point).toEqual({ x: 80, y: 100 });
        });

        it("falls back to 20px grid snap", () => {
            const circuit = { junctions: [], components: [] };
            const res = findSnapTarget({ x: 43, y: 67 }, circuit, [], 15);
            expect(res.target).toEqual({ kind: "grid" });
            expect(res.point).toEqual({ x: 40, y: 60 });
        });

        it("calculates orthogonal route between non-aligned points", () => {
            const r1 = calculateOrthogonalRoute({ x: 0, y: 0 }, { x: 100, y: 50 });
            expect(r1).toEqual([{ x: 100, y: 0 }]);

            const r2 = calculateOrthogonalRoute({ x: 0, y: 0 }, { x: 100, y: 50 }, true);
            expect(r2).toEqual([{ x: 0, y: 50 }]);

            const rAligned = calculateOrthogonalRoute({ x: 0, y: 0 }, { x: 100, y: 0 });
            expect(rAligned).toEqual([]);
        });

        it("simplifies duplicate and collinear waypoints", () => {
            const pts = [
                { x: 0, y: 0 },
                { x: 0, y: 0 }, // duplicate
                { x: 50, y: 0 }, // collinear
                { x: 100, y: 0 },
                { x: 100, y: 50 },
                { x: 100, y: 100 }, // collinear
                { x: 100, y: 100 }, // duplicate
            ];
            const simplified = simplifyWaypoints(pts);
            expect(simplified).toEqual([
                { x: 0, y: 0 },
                { x: 100, y: 0 },
                { x: 100, y: 100 },
            ]);
        });
    });

    describe("professional EDA orthogonal routing and geometry", () => {
        function assertStrictlyOrthogonal(points: Array<{ x: number; y: number }>) {
            expect(points.length).toBeGreaterThanOrEqual(2);
            for (let i = 0; i < points.length - 1; i++) {
                const p1 = points[i];
                const p2 = points[i + 1];
                const isHoriz = Math.abs(p1.y - p2.y) < 1e-4 && Math.abs(p1.x - p2.x) > 1e-4;
                const isVert = Math.abs(p1.x - p2.x) < 1e-4 && Math.abs(p1.y - p2.y) > 1e-4;
                expect(isHoriz || isVert).toBe(true);
            }
        }

        it("routeOrthogonalConnection keeps collinear points as a direct 2-point straight line", () => {
            const p1 = { x: 20, y: 100 };
            const p2 = { x: 180, y: 100 };
            const route = routeOrthogonalConnection(p1, p2);
            expect(route.status).toBe("routable");
            if (route.status === "routable") {
                expect(route.points).toEqual([p1, p2]);
                assertStrictlyOrthogonal(route.points);
            }

            const v1 = { x: 100, y: 40 };
            const v2 = { x: 100, y: 160 };
            const vRoute = routeOrthogonalConnection(v1, v2);
            expect(vRoute.status).toBe("routable");
            if (vRoute.status === "routable") {
                expect(vRoute.points).toEqual([v1, v2]);
                assertStrictlyOrthogonal(vRoute.points);
            }
        });

        it("routeOrthogonalConnection routes non-aligned points with strictly orthogonal 90-degree corners", () => {
            const p1 = { x: 40, y: 40 };
            const p2 = { x: 140, y: 120 };
            const route = routeOrthogonalConnection(p1, p2);
            expect(route.status).toBe("routable");
            if (route.status === "routable") {
                assertStrictlyOrthogonal(route.points);
                expect(route.points[0]).toEqual(p1);
                expect(route.points[route.points.length - 1]).toEqual(p2);
            }
        });

        it("routeOrthogonalConnection routes around component obstacle boxes", () => {
            const p1 = { x: 40, y: 40 };
            const p2 = { x: 160, y: 120 };
            // Place an obstacle directly in candidate paths
            const obstacles: ObstacleBox[] = [
                { id: "comp_obs", minX: 80, maxX: 120, minY: 30, maxY: 60 },
            ];
            const route = routeOrthogonalConnection(p1, p2, undefined, undefined, obstacles);
            expect(route.status).toBe("routable");
            if (route.status === "routable") {
                assertStrictlyOrthogonal(route.points);
                // Ensure no segment in route passes directly through obstacle box
                for (let i = 0; i < route.points.length - 1; i++) {
                    const a = route.points[i];
                    const b = route.points[i + 1];
                    if (a.y === b.y && a.y > 30 && a.y < 60) {
                        const minX = Math.min(a.x, b.x);
                        const maxX = Math.max(a.x, b.x);
                        expect(minX < 120 && maxX > 80).toBe(false);
                    }
                }
            }
        });

        it("routeOrthogonalThroughWaypoints preserves user waypoints and enforces strictly orthogonal legs", () => {
            const source = { x: 20, y: 20 };
            const wp1 = { x: 20, y: 80 };
            const wp2 = { x: 120, y: 80 };
            const target = { x: 120, y: 140 };

            const route = routeOrthogonalThroughWaypoints(source, [wp1, wp2], target);
            expect(route.status).toBe("routable");
            if (route.status === "routable") {
                assertStrictlyOrthogonal(route.points);
                expect(route.points).toEqual([source, wp1, wp2, target]);
            }
        });

        it("routeOrthogonalThroughWaypoints orthogonally fixes non-aligned intermediate waypoints", () => {
            const source = { x: 20, y: 20 };
            const wpNonAligned = { x: 80, y: 80 }; // diagonal from source and target
            const target = { x: 140, y: 40 };

            const route = routeOrthogonalThroughWaypoints(source, [wpNonAligned], target);
            expect(route.status).toBe("routable");
            if (route.status === "routable") {
                assertStrictlyOrthogonal(route.points);
                expect(route.points[0]).toEqual(source);
                expect(route.points[route.points.length - 1]).toEqual(target);
                // Must contain wpNonAligned
                expect(route.points.some((pt) => pt.x === wpNonAligned.x && pt.y === wpNonAligned.y)).toBe(true);
            }
        });

        it("buildOrthogonalSvgPath produces clean SVG path without curves or diagonals", () => {
            const pts = [
                { x: 0, y: 0 },
                { x: 100, y: 0 },
                { x: 100, y: 60 },
            ];
            const d = buildOrthogonalSvgPath(pts);
            expect(d).toBe("M 0 0 L 100 0 L 100 60");
        });

        it("getComponentObstacleBoxes creates correct collision boxes for components", () => {
            const doc = createEmptyCircuitDocument("BoxTest");
            const r = createDefaultComponent("RESISTOR", { x: 100, y: 100 }, [], "r1");
            const g = createDefaultComponent("GROUND", { x: 200, y: 200 }, [], "g1");
            doc.components.push(r, g);

            const boxes = getComponentObstacleBoxes(doc);
            // Resistor: 1 box (r1). Ground: 2 boxes (g1_stem, g1_plates). Total: 3 boxes.
            expect(boxes).toHaveLength(3);

            const rBox = boxes.find((b) => b.id === "r1");
            expect(rBox).toBeDefined();
            // Resistor at (100, 100), 0 deg: leads are at (60, 100) and (140, 100).
            // Inner body is [100-26, 100+26] = [74, 126]
            expect(rBox?.minX).toBe(74);
            expect(rBox?.maxX).toBe(126);

            // Ground stem and plates
            const stemBox = boxes.find((b) => b.id === "g1_stem");
            const platesBox = boxes.find((b) => b.id === "g1_plates");
            expect(stemBox).toBeDefined();
            expect(platesBox).toBeDefined();

            // Exclude component test: excluding "r1" leaves both ground boxes
            const excludedBoxes = getComponentObstacleBoxes(doc, new Set(["r1"]));
            expect(excludedBoxes).toHaveLength(2);
            expect(excludedBoxes.every((b) => b.id.startsWith("g1"))).toBe(true);

            // Exclude ground: excluding "g1" leaves only resistor box
            const excludedGndBoxes = getComponentObstacleBoxes(doc, new Set(["g1"]));
            expect(excludedGndBoxes).toHaveLength(1);
            expect(excludedGndBoxes[0].id).toBe("r1");
        });
    });

    describe("Category A: Ground-only pin-access across all 4 rotations", () => {
        const rotations = [0, 90, 180, 270] as const;
        rotations.forEach((rot) => {
            it(`permits legitimate outward wire access to ground pin at rotation ${rot}° without false collision`, () => {
                const doc = createEmptyCircuitDocument(`GndOnly_${rot}`);
                const gnd = createDefaultComponent("GROUND", { x: 100, y: 100 }, [], "gnd1", rot);
                doc.components.push(gnd);

                let pinPos = { x: 100, y: 80 };
                let juncPos = { x: 100, y: 20 };
                if (rot === 90) {
                    pinPos = { x: 120, y: 100 };
                    juncPos = { x: 180, y: 100 };
                } else if (rot === 180) {
                    pinPos = { x: 100, y: 120 };
                    juncPos = { x: 100, y: 180 };
                } else if (rot === 270) {
                    pinPos = { x: 80, y: 100 };
                    juncPos = { x: 20, y: 100 };
                }

                doc.junctions.push({ id: "j1", position: juncPos });
                doc.connections.push({
                    id: "w_gnd",
                    source: { kind: "junction", junction_id: "j1" },
                    target: { kind: "terminal", component_id: "gnd1", terminal_id: gnd.terminals[0].id },
                    waypoints: [],
                });

                const routing = computeCircuitRouting(doc);
                expect(routing.unroutableConnectionIds.size).toBe(0);
                const res = routing.routingMap.get("w_gnd");
                expect(res).toBeDefined();
                expect(res?.status).toBe("routable");
                if (res?.status === "routable") {
                    expect(res.points[res.points.length - 1]).toEqual(pinPos);
                    expect(res.points[0]).toEqual(juncPos);
                }
            });
        });
    });

    describe("Category B: Shared-net resistor tests across all 4 rotations", () => {
        const rotations = [0, 90, 180, 270] as const;
        rotations.forEach((rot) => {
            it(`strictly preserves resistor body obstacle when sharing a junction with ground at ${rot}°`, () => {
                const doc = createEmptyCircuitDocument(`SharedNet_${rot}`);
                const gnd = createDefaultComponent("GROUND", { x: 100, y: 100 }, [], "gnd1", rot);
                doc.components.push(gnd);

                let juncPos = { x: 100, y: 60 };
                let rPos = { x: 100, y: 20 };
                let rRot = 90;
                if (rot === 90) {
                    juncPos = { x: 140, y: 100 };
                    rPos = { x: 180, y: 100 };
                    rRot = 0;
                } else if (rot === 180) {
                    juncPos = { x: 100, y: 140 };
                    rPos = { x: 100, y: 180 };
                    rRot = 90;
                } else if (rot === 270) {
                    juncPos = { x: 60, y: 100 };
                    rPos = { x: 20, y: 100 };
                    rRot = 0;
                }

                const r1 = createDefaultComponent("RESISTOR", rPos, [gnd], "r1", rRot);
                doc.components.push(r1);
                doc.junctions.push({ id: "j_shared", position: juncPos });

                doc.connections.push({
                    id: "w_gnd",
                    source: { kind: "junction", junction_id: "j_shared" },
                    target: { kind: "terminal", component_id: "gnd1", terminal_id: gnd.terminals[0].id },
                    waypoints: [],
                });

                doc.connections.push({
                    id: "w_res",
                    source: { kind: "junction", junction_id: "j_shared" },
                    target: { kind: "terminal", component_id: "r1", terminal_id: r1.terminals[0].id },
                    waypoints: [],
                });

                const routing = computeCircuitRouting(doc);
                expect(routing.unroutableConnectionIds.size).toBe(0);

                // Crucial check: verify that R1 body is STILL an obstacle when routing w_gnd
                const obstaclesForGnd = getComponentObstacleBoxes(doc, new Set(["gnd1"]));
                const hasR1Obstacle = obstaclesForGnd.some((b) => b.id === "r1");
                expect(hasR1Obstacle).toBe(true);
            });
        });
    });

    describe("Category C: Visible ground stem and plates collision protection", () => {
        const rotations = [0, 90, 180, 270] as const;
        rotations.forEach((rot) => {
            it(`blocks an unrelated wire from cutting through visible ground geometry at ${rot}°`, () => {
                const doc = createEmptyCircuitDocument(`GndCollision_${rot}`);
                const gnd = createDefaultComponent("GROUND", { x: 100, y: 100 }, [], "gnd1", rot);
                doc.components.push(gnd);

                const boxes = getComponentObstacleBoxes(doc);
                expect(boxes.some((b) => b.id === "gnd1_stem")).toBe(true);
                expect(boxes.some((b) => b.id === "gnd1_plates")).toBe(true);

                let p1 = { x: 40, y: 100 };
                let p2 = { x: 160, y: 100 };
                if (rot === 90 || rot === 270) {
                    p1 = { x: 100, y: 40 };
                    p2 = { x: 100, y: 160 };
                }

                const routeResult = routeOrthogonalConnection(p1, p2, undefined, undefined, boxes);
                if (routeResult.status === "routable") {
                    for (let i = 0; i < routeResult.points.length - 1; i++) {
                        const segA = routeResult.points[i];
                        const segB = routeResult.points[i + 1];
                        for (const b of boxes) {
                            if (segA.y === segB.y && segA.y > b.minY && segA.y < b.maxY) {
                                const minX = Math.min(segA.x, segB.x);
                                const maxX = Math.max(segA.x, segB.x);
                                expect(minX < b.maxX && maxX > b.minX).toBe(false);
                            }
                        }
                    }
                }
            });
        });
    });

    describe("Category D: 16 terminal orientation pairs departure/entry vector tests", () => {
        const rotations = [0, 90, 180, 270] as const;
        rotations.forEach((rotS) => {
            rotations.forEach((rotT) => {
                it(`enforces lead departure and arrival constraints for pair (source ${rotS}°, target ${rotT}°)`, () => {
                    const doc = createEmptyCircuitDocument(`LeadPair_${rotS}_${rotT}`);
                    const rS = createDefaultComponent("RESISTOR", { x: 100, y: 100 }, [], "rS", rotS);
                    const rT = createDefaultComponent("RESISTOR", { x: 300, y: 300 }, [rS], "rT", rotT);
                    doc.components.push(rS, rT);

                    const conn: WireConnection = {
                        id: "w_lead_test",
                        source: { kind: "terminal", component_id: "rS", terminal_id: rS.terminals[0].id },
                        target: { kind: "terminal", component_id: "rT", terminal_id: rT.terminals[0].id },
                        waypoints: [],
                    };
                    doc.connections.push(conn);

                    const routing = computeCircuitRouting(doc);
                    const res = routing.routingMap.get("w_lead_test");
                    expect(res).toBeDefined();
                    if (res?.status === "routable") {
                        assertStrictlyOrthogonal(res.points);
                        const posS = getTerminalFlowPosition("resistor", rotS, 0);
                        const posT = getTerminalFlowPosition("resistor", rotT, 0);
                        expect(pathObeysLeadConstraints(res.points, posS, posT)).toBe(true);
                    }
                });
            });
        });
    });

    describe("Waypoint failure propagation and discriminated union safety", () => {
        it("returns unroutable when a leg through waypoints is completely blocked by an obstacle", () => {
            const source = { x: 20, y: 100 };
            const wp1 = { x: 100, y: 100 };
            const target = { x: 180, y: 100 };
            const obstacles: ObstacleBox[] = [
                { id: "wall", minX: 80, maxX: 120, minY: 40, maxY: 160 },
            ];

            const res = routeOrthogonalThroughWaypoints(source, [wp1], target, undefined, undefined, obstacles);
            expect(res.status).toBe("unroutable");
            if (res.status === "unroutable") {
                expect(res.reason).toContain("obstacle collision");
                expect(res.sourceAnchor).toEqual(source);
                expect(res.targetAnchor).toEqual(target);
            }
        });
    });
});
