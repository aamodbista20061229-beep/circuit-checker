import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { CollaborationWsService } from "../collaborationWsService";
import * as projectsApi from "../../api/projectsApi";

// Mock WebSocket
class MockWebSocket {
  static OPEN = 1;
  static CLOSED = 3;
  static instances: MockWebSocket[] = [];
  url: string;
  readyState: number = 0; // CONNECTING
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  sentData: string[] = [];

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sentData.push(data);
  }

  close() {
    this.readyState = 3; // CLOSED
    if (this.onclose) this.onclose();
  }

  simulateOpen() {
    this.readyState = 1; // WebSocket.OPEN
    if (this.onopen) this.onopen();
  }

  simulateMessage(msg: Record<string, unknown>) {
    if (this.onmessage) {
      this.onmessage({ data: JSON.stringify(msg) });
    }
  }

  simulateClose() {
    this.readyState = 3; // WebSocket.CLOSED
    if (this.onclose) this.onclose();
  }
}

describe("CollaborationWsService", () => {
  let originalWebSocket: typeof WebSocket;

  beforeEach(() => {
    MockWebSocket.instances = [];
    originalWebSocket = globalThis.WebSocket;
    (globalThis as unknown as { WebSocket: typeof MockWebSocket }).WebSocket = MockWebSocket;
    vi.useFakeTimers();
  });

  afterEach(() => {
    globalThis.WebSocket = originalWebSocket;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("acquires single-use ticket and connects WebSocket", async () => {
    vi.spyOn(projectsApi, "createWsTicket").mockResolvedValue({
      ticket: "test-random-ticket-123",
      expires_in: 30,
    });

    const service = new CollaborationWsService();
    const statusChanges: string[] = [];
    service.setCallbacks({
      onStatusChange: (s) => statusChanges.push(s),
    });

    await service.connect("proj_abc");
    expect(projectsApi.createWsTicket).toHaveBeenCalledWith("proj_abc");
    expect(statusChanges).toContain("connecting");

    expect(MockWebSocket.instances.length).toBe(1);
    const ws = MockWebSocket.instances[0];
    expect(ws.url).toContain("ticket=test-random-ticket-123");
    expect(ws.url).toContain("client_instance_id=" + service.getClientInstanceId());

    ws.simulateOpen();
    ws.simulateMessage({
      type: "room_snapshot",
      active_clients: [],
      current_revision: 1,
    });
    expect(statusChanges).toContain("connected");
  });

  it("handles room_snapshot, presence_join, presence_leave, cursor_move, and selection_change", async () => {
    vi.spyOn(projectsApi, "createWsTicket").mockResolvedValue({
      ticket: "ticket-1",
      expires_in: 30,
    });

    const service = new CollaborationWsService();
    let latestCollaborators: any[] = [];
    service.setCallbacks({
      onCollaboratorsChange: (cols) => {
        latestCollaborators = cols;
      },
    });

    await service.connect("proj_1");
    const ws = MockWebSocket.instances[0];
    ws.simulateOpen();

    // 1. Snapshot with 1 existing peer
    ws.simulateMessage({
      type: "room_snapshot",
      active_clients: [
        {
          session_id: "sess_1",
          client_instance_id: "inst_1",
          user_name: "Alice",
          role: "editor",
          cursor: { x: 10, y: 20 },
          selected_ids: ["r1"],
        },
      ],
      current_revision: 5,
    });

    expect(latestCollaborators.length).toBe(1);
    expect(service.getCollaborators()[0].userName).toBe("Alice");
    expect(service.getCollaborators()[0].cursor).toEqual({ x: 10, y: 20 });
    expect(service.getCollaborators()[0].selectedIds).toEqual(["r1"]);

    // 2. Peer moves cursor
    ws.simulateMessage({
      type: "cursor_move",
      client_instance_id: "inst_1",
      position: { x: 50, y: 60 },
    });
    expect(service.getCollaborators()[0].cursor).toEqual({ x: 50, y: 60 });

    // 3. Peer changes selection
    ws.simulateMessage({
      type: "selection_change",
      client_instance_id: "inst_1",
      selected_ids: ["r1", "c1"],
    });
    expect(service.getCollaborators()[0].selectedIds).toEqual(["r1", "c1"]);

    // 4. Another peer joins
    ws.simulateMessage({
      type: "presence_join",
      client_instance_id: "inst_2",
      session_id: "sess_2",
      user_name: "Bob",
      role: "viewer",
    });
    expect(latestCollaborators.length).toBe(2);

    // 5. First peer leaves
    ws.simulateMessage({
      type: "presence_leave",
      client_instance_id: "inst_1",
    });
    expect(latestCollaborators.length).toBe(1);
    expect(service.getCollaborators()[0].userName).toBe("Bob");
  });

  it("handles revision_update callback", async () => {
    vi.spyOn(projectsApi, "createWsTicket").mockResolvedValue({
      ticket: "ticket-1",
      expires_in: 30,
    });

    const service = new CollaborationWsService();
    let notifiedRevision: number | null = null;
    service.setCallbacks({
      onRevisionGap: (rev) => {
        notifiedRevision = rev;
      },
    });

    await service.connect("proj_1");
    const ws = MockWebSocket.instances[0];
    ws.simulateOpen();

    ws.simulateMessage({
      type: "revision_update",
      current_revision: 8,
    });

    expect(notifiedRevision).toBe(8);
  });

  it("sends 15s heartbeats and disconnects on 35s watchdog timeout", async () => {
    vi.spyOn(projectsApi, "createWsTicket").mockResolvedValue({
      ticket: "ticket-1",
      expires_in: 30,
    });

    const service = new CollaborationWsService();
    await service.connect("proj_1");
    const ws = MockWebSocket.instances[0];
    ws.simulateOpen();
    ws.simulateMessage({
      type: "room_snapshot",
      active_clients: [],
      current_revision: 1,
    });

    // Advance 15s -> should send ping
    vi.advanceTimersByTime(15000);
    const pings = ws.sentData.filter((d) => d.includes('"type":"ping"'));
    expect(pings.length).toBe(1);

    // If server sends pong, watchdog is reset
    ws.simulateMessage({ type: "pong" });

    // Advance 34s without message -> still connected
    vi.advanceTimersByTime(34000);
    expect(service.getStatus()).toBe("connected");

    // Advance 1.1s (total > 35s without message) -> watchdog fires and disconnects
    vi.advanceTimersByTime(1100);
    expect(service.getStatus()).toBe("disconnected");
  });

  it("throttles cursor updates to 50ms", async () => {
    vi.spyOn(projectsApi, "createWsTicket").mockResolvedValue({
      ticket: "ticket-1",
      expires_in: 30,
    });

    const service = new CollaborationWsService();
    await service.connect("proj_1");
    const ws = MockWebSocket.instances[0];
    ws.simulateOpen();
    ws.simulateMessage({
      type: "room_snapshot",
      active_clients: [],
      current_revision: 1,
    });

    // Send first cursor position immediately
    service.sendCursor({ x: 10, y: 10 });
    let cursorMsgs = ws.sentData.filter((d) => d.includes('"type":"cursor_move"'));
    expect(cursorMsgs.length).toBe(1);

    // Rapidly send another 3 positions within 20ms
    vi.advanceTimersByTime(10);
    service.sendCursor({ x: 20, y: 20 });
    vi.advanceTimersByTime(10);
    service.sendCursor({ x: 30, y: 30 });
    
    // Should still only have sent 1 message immediately
    cursorMsgs = ws.sentData.filter((d) => d.includes('"type":"cursor_move"'));
    expect(cursorMsgs.length).toBe(1);

    // After 50ms total, trailing position should be dispatched
    vi.advanceTimersByTime(40);
    cursorMsgs = ws.sentData.filter((d) => d.includes('"type":"cursor_move"'));
    expect(cursorMsgs.length).toBe(2);
    expect(cursorMsgs[1]).toContain('"x":30,"y":30');
  });

  it("disconnect is idempotent and does not emit collaborator changes if already empty", () => {
    const service = new CollaborationWsService();
    let emitCount = 0;
    service.setCallbacks({
      onCollaboratorsChange: () => {
        emitCount++;
      },
    });

    service.disconnect();
    expect(emitCount).toBe(0);

    service.disconnect();
    expect(emitCount).toBe(0);
  });
});
