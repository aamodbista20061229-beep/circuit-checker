import { describe, expect, it } from "vitest";
import {
    decomposePathToStraightSegments,
    findWireCrossings,
    BRIDGE_RADIUS,
} from "../wireGeometry";
import {
    createDefaultComponent,
    createEmptyCircuitDocument,
} from "../circuitAdapter";
import type { CircuitDocument, WireConnection } from "../../types/circuit";

describe("wireGeometry", () => {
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
            expect(b.maskPath).toBe("M 94 100 L 106 100");
            expect(b.arcPath).toBe("M 94 100 A 6 6 0 0 1 106 100");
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

            const bridges = findWireCrossings(doc);
            expect(bridges).toHaveLength(0);
        });

        it("does NOT generate a bridge when crossing is within 8px of wire corner / end", () => {
            const doc = createEmptyCircuitDocument("NearEndTest");
            // Horizontal wire from (95, 100) to (180, 100) — margin from start (95) to x=100 is only 5px (< 8px)
            doc.junctions.push({ id: "jh1", position: { x: 95, y: 100 } });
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
    });
});
