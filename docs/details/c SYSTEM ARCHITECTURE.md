# Circuit Checker — System Architecture & Core Functionality

**Phase:** 2 — System Architecture  
**Status:** Architecture Planning Completed  
**Version:** V1  
**Frontend:** React + TypeScript  
**Backend:** Python + FastAPI  
**AI:** Google Gemini API  
**Simulation:** ngspice

---

# 1. Architectural Overview

Circuit Checker will use a **Modular Monolith Architecture**.

The application will have one main backend powered by FastAPI, internally divided into independent modules responsible for circuit processing, mathematical analysis, simulation, AI integration, validation and project management.

The frontend will handle the visual circuit-editing experience, while the backend will be responsible for interpreting electrical connectivity and performing calculations.

The main architectural principle is:

**The frontend represents the circuit visually. The backend understands and analyzes the electrical circuit.**

## 1.1 High-Level Architecture

```
flowchart TB
    U[User]

    subgraph FRONTEND["Frontend — React + TypeScript"]
        UI[Circuit Workspace]
        CANVAS[Visual Circuit Canvas]
        EDIT[Component and Wire Editing]
        RESULTS[Analysis and Results UI]
        AIUI[AI Assistant Interface]
        STORAGE[IndexedDB Project Storage]
    end

    subgraph BACKEND["Backend — FastAPI"]
        API[REST API]
        WS[WebSocket Communication]

        VALID[Validation Engine]
        GRAPH[Circuit Graph and Connectivity]
        NET[Netlist Generator]
        SOLVER[Mathematical Analysis Engine]
        SIM[Simulation and Verification]
        AI[Gemini Integration]
        JOB[Background Job Manager]
    end

    NG[ngspice Simulator]
    GEMINI[Gemini API]

    U --> UI
    UI --> CANVAS
    UI --> EDIT
    UI --> RESULTS
    UI --> AIUI
    UI --> STORAGE

    UI <-->|REST / JSON| API
    UI <-->|WebSocket| WS

    API --> VALID
    VALID --> GRAPH
    GRAPH --> NET
    NET --> SOLVER
    NET --> SIM
    SIM <--> NG
    SOLVER --> SIM
    API --> AI
    AI <--> GEMINI
    API --> JOB
    JOB --> SIM
    WS <--> JOB
```

## 1.2 Main Architectural Layers

|Layer|Responsibility|
|---|---|
|Frontend|Visual editing, user interaction and result presentation|
|API Layer|Communication between frontend and backend|
|Circuit Core|Circuit representation, connectivity and validation|
|Analysis Engine|Mathematical calculations and numerical solutions|
|Simulation Engine|ngspice execution and result verification|
|AI Layer|Natural-language interpretation, image interpretation and explanations|
|Storage Layer|Local project saving, importing and exporting|

---

# 2. Frontend Architecture

**Technology:** React + TypeScript + Tailwind CSS

The frontend will be responsible for the complete visual workspace and user interaction.

It will not independently determine the authoritative electrical connectivity of a circuit.

## 2.1 Frontend Responsibilities

- Display the circuit workspace.
    
- Provide component selection and placement.
    
- Handle component movement and rotation.
    
- Support wire drawing and editing.
    
- Manage visual junctions and connection points.
    
- Handle component property editing.
    
- Display live visual validation feedback.
    
- Send circuit descriptions to the backend.
    
- Display numerical results and equations.
    
- Render waveforms and simulation graphs.
    
- Integrate the Gemini assistant.
    
- Save and restore projects locally.
    

## 2.2 Canvas Architecture

React Flow will serve as the node-based canvas foundation.

Custom SVG electrical symbols will be implemented for resistors, capacitors, inductors and sources.

React Flow will handle the visual interaction foundation, while Circuit Checker will implement its own electrical terminal and connectivity logic.

The canvas must maintain two separate concepts:

1. **Visual representation:** Component positions, rotations, wire paths and appearance.
    
2. **Electrical representation:** Component terminals, connections and electrical nodes.
    

A component's position on the canvas must never determine its electrical behavior by itself.

## 2.3 Frontend State Management

The frontend should maintain separate state categories:

- Circuit document state.
    
- Canvas and viewport state.
    
- Component selection state.
    
- Floating panel and interface state.
    
- Analysis results state.
    
- AI conversation state.
    
- Project saving state.
    

The circuit document should be the central source of truth for the frontend's editable circuit.

The visual state should not be mixed with analysis results or temporary UI state.

---

# 3. Backend Architecture

**Technology:** Python + FastAPI

The backend will follow a modular structure.

Each module will have a clearly defined responsibility, allowing individual parts to be tested and improved without modifying the entire application.

## 3.1 Proposed Backend Folder Structure

```
backend/
│
├── app/
│   │
│   ├── main.py
│   │
│   ├── api/
│   │   ├── circuits.py
│   │   ├── validation.py
│   │   ├── analysis.py
│   │   ├── simulation.py
│   │   ├── ai.py
│   │   └── websocket.py
│   │
│   ├── core/
│   │   │
│   │   ├── circuit/
│   │   │   ├── models.py
│   │   │   ├── graph.py
│   │   │   └── terminals.py
│   │   │
│   │   ├── connectivity/
│   │   │   ├── connectivity.py
│   │   │   └── node_generator.py
│   │   │
│   │   ├── validation/
│   │   │   └── circuit_validator.py
│   │   │
│   │   ├── netlist/
│   │   │   └── netlist_generator.py
│   │   │
│   │   └── analysis/
│   │       ├── mna.py
│   │       ├── dc.py
│   │       ├── ac.py
│   │       ├── transient.py
│   │       ├── equations.py
│   │       └── measurements.py
│   │
│   ├── simulation/
│   │   ├── ngspice_runner.py
│   │   ├── simulation_manager.py
│   │   └── result_parser.py
│   │
│   ├── verification/
│   │   ├── result_comparator.py
│   │   ├── tolerance.py
│   │   └── circuit_checks.py
│   │
│   ├── ai/
│   │   ├── gemini_client.py
│   │   ├── circuit_interpreter.py
│   │   ├── image_interpreter.py
│   │   └── explanation.py
│   │
│   ├── jobs/
│   │   └── job_manager.py
│   │
│   ├── storage/
│   │   └── project_schemas.py
│   │
│   └── schemas/
│       ├── circuit_schema.py
│       ├── analysis_schema.py
│       └── response_schema.py
│
├── tests/
│   ├── test_connectivity.py
│   ├── test_validation.py
│   ├── test_dc.py
│   ├── test_ac.py
│   ├── test_transient.py
│   └── test_verification.py
│
├── requirements.txt
└── Dockerfile
```

This is the proposed logical organization. Individual files can be adjusted during implementation without changing the architectural responsibilities.

---

# 4. Circuit Representation and Data Model

## 4.1 Graph-Based Circuit Model

Circuit Checker will use a graph-based representation of electrical circuits.

A circuit consists of:

- Components.
    
- Component terminals.
    
- Wires.
    
- Junctions.
    
- Electrical nodes.
    
- Component properties.
    

The graph model will support simple and complex circuit arrangements, including:

- Series circuits.
    
- Parallel circuits.
    
- Series-parallel circuits.
    
- Mixed networks.
    
- Bridge circuits.
    
- Multi-node networks.
    

The application must not depend on predefined circuit templates.

It should interpret the actual electrical connections regardless of how the user arranges the components.

## 4.2 Component Representation

Every electrical component should have:

|Property|Description|
|---|---|
|ID|Unique component identifier|
|Type|Resistor, capacitor, inductor, source, etc.|
|Label|Human-readable component name|
|Position|Visual canvas position|
|Rotation|Component orientation|
|Parameters|Electrical properties|
|Terminals|Electrical connection points|

For example:

```
{
  "id": "R1",
  "type": "resistor",
  "label": "R1",
  "position": {
    "x": 300,
    "y": 200
  },
  "rotation": 0,
  "parameters": {
    "resistance": 1000
  },
  "terminals": [
    "R1_T1",
    "R1_T2"
  ]
}
```

Component values should use consistent SI units internally.

For example:

- Resistance: ohms.
    
- Capacitance: farads.
    
- Inductance: henries.
    
- Voltage: volts.
    
- Current: amperes.
    
- Frequency: hertz.
    
- Time: seconds.
    

The frontend may display engineering prefixes such as kΩ, µF and mH, but the backend should normalize values before calculation.

## 4.3 Visual and Electrical Separation

The visual representation and electrical connectivity must remain separate but linked.

For example, moving a resistor on the canvas should not change its electrical connections unless the user actually changes its wiring.

Similarly, wire routing points are visual geometry, not automatically electrical nodes.

This separation is essential for reliable circuit interpretation.

---

# 5. Electrical Connectivity and Node Generation

The backend will independently reconstruct electrical connectivity from the circuit description submitted by the frontend.

## 5.1 Connectivity Process

1. Receive components, terminals, wires and junction information.
    
2. Identify intentional electrical connections.
    
3. Detect connected terminal groups.
    
4. Group electrically connected terminals into nodes.
    
5. Assign internal node identifiers.
    
6. Identify the reference ground.
    
7. Produce an internal circuit graph.
    

## 5.2 Union-Find Algorithm

The connectivity engine will use the **Union-Find (Disjoint Set Union)** data structure to group electrically connected terminals.

The algorithm efficiently determines which terminals belong to the same electrical node.

Conceptually:

```
Terminal A ───── Terminal B
                    |
                    |
                Terminal C
```

All three terminals belong to the same electrical node.

However:

```
Wire A ───────────── Wire B
          |
          |
       No junction
```

Crossing wires must remain disconnected unless an intentional junction is present.

## 5.3 Internal Node Generation

The backend generates node IDs from the reconstructed connectivity.

These IDs are internal and should not be trusted if supplied by the frontend.

Ground/reference node handling must be explicit.

The resulting graph will be used by:

- Circuit validation.
    
- Netlist generation.
    
- Mathematical analysis.
    
- Simulation.
    
- Verification.
    

---

# 6. Circuit Validation Engine

Circuit Checker will implement a three-level validation system.

## 6.1 Errors

Errors prevent analysis when the circuit cannot be safely interpreted or solved.

Examples:

- Invalid component parameters.
    
- Malformed component terminals.
    
- Invalid or missing connections.
    
- Unsupported component types.
    
- Invalid source configurations.
    
- Singular or otherwise unsolvable circuit equations.
    

## 6.2 Warnings

Warnings indicate potential problems but do not automatically prevent analysis.

Examples:

- Floating nodes.
    
- Missing reference ground.
    
- Open circuits.
    
- Unused components.
    
- Unusual circuit configurations.
    
- Potentially problematic connections.
    

The solver must determine whether a warning actually makes the selected analysis impossible.

For example, an open circuit can be electrically valid and should not automatically be treated as an error.

## 6.3 Information

Information messages provide useful feedback without blocking analysis.

Examples:

- Unused components.
    
- Simplification suggestions.
    
- Circuit topology information.
    
- Analysis assumptions.
    

## 6.4 Validation Responsibilities

**Frontend:**

Provides immediate visual feedback while the user edits the circuit.

**Backend:**

Performs authoritative validation before mathematical analysis.

The backend must not rely on frontend validation alone.

---

# 7. Netlist Generation

After connectivity reconstruction and validation, the backend will generate an electrical netlist.

A netlist describes the electrical circuit in a format suitable for mathematical processing and ngspice simulation.

Example:

```
V1 1 0 DC 10
R1 1 2 1000
C1 2 0 0.0001
```

This represents a voltage source, resistor and capacitor.

The netlist generator will:

- Convert components into netlist elements.
    
- Map electrical nodes to netlist node identifiers.
    
- Normalize component values.
    
- Preserve source configurations.
    
- Handle reference ground.
    
- Generate the appropriate representation for ngspice.
    

The netlist generator must use the backend's validated circuit graph, not visual canvas coordinates.

---

# 8. Mathematical Analysis Engine

**Primary method: Modified Nodal Analysis (MNA)**

Circuit Checker will implement a general-purpose mathematical engine.

It will not depend on separate hardcoded solvers for RC, RL, LC and RLC circuits.

The same circuit representation will support DC, AC and transient analysis.

## 8.1 Modified Nodal Analysis

MNA extends nodal analysis to handle elements such as independent voltage sources.

The general linear system can be represented as:

[  
A x = z  
]

Where:

- (A) represents the circuit coefficient matrix.
    
- (x) contains unknown node voltages and additional branch-current variables.
    
- (z) represents independent source contributions.
    

The engine will construct the system using the circuit graph and component equations.

NumPy and SciPy will support numerical calculations, while SymPy will support symbolic equations and derivations.

## 8.2 DC Analysis

DC analysis will calculate the steady-state behavior of the circuit.

Outputs include:

- Node voltages.
    
- Branch currents.
    
- Component voltage drops.
    
- Equivalent resistance where applicable.
    
- Power consumption and delivery.
    
- Energy calculations where a defined time interval or stored-energy state is relevant.
    
- KCL and KVL checks.
    

For DC steady-state analysis:

- An ideal capacitor behaves as an open circuit.
    
- An ideal inductor behaves as a short circuit.
    

The solver must apply these conditions through the appropriate mathematical component models.

## 8.3 AC Analysis

AC analysis will use frequency-domain circuit equations.

The engine will support:

- Impedance.
    
- Admittance.
    
- Capacitive reactance.
    
- Inductive reactance.
    
- Phase angles.
    
- Voltage and current magnitudes.
    
- Real power.
    
- Reactive power.
    
- Apparent power.
    
- Power factor.
    
- Frequency response.
    
- Resonance.
    
- Bandwidth.
    
- Quality factor (Q).
    

The analysis engine will use complex-valued equations and phasor representations.

Frequency sweeps will allow users to inspect how circuit behavior changes with frequency.

## 8.4 Transient Analysis

Transient analysis will calculate time-dependent circuit behavior.

The engine must support:

- RC charging and discharging.
    
- RL current growth and decay.
    
- LC oscillations.
    
- RLC transient response.
    
- Initial and final conditions.
    
- Time constants.
    
- Voltage and current at specified times.
    
- Complete voltage and current waveforms.
    
- Energy changes over time.
    
- Damping classification.
    

The implementation will use suitable numerical integration methods and dynamic component models.

Initial conditions must be considered for energy-storage components such as capacitors and inductors.

## 8.5 Shared Analysis Architecture

DC, AC and transient analysis should share:

- Circuit graph.
    
- Component models.
    
- Connectivity information.
    
- Validation.
    
- Equation construction infrastructure.
    
- Result formatting.
    
- Verification interfaces.
    

Only the mathematical formulation and solution process should differ between analysis modes.

---

# 9. Simulation and Verification Engine

**Simulation software: ngspice**

Circuit Checker will have its own mathematical analysis engine and use ngspice for independent simulation and verification.

ngspice will not replace the internal mathematical engine.

## 9.1 Simulation Workflow

1. Receive the validated circuit graph.
    
2. Generate the appropriate netlist.
    
3. Prepare the simulation configuration.
    
4. Execute ngspice.
    
5. Capture simulation output.
    
6. Parse numerical and waveform results.
    
7. Compare simulation results with internal calculations.
    
8. Generate verification reports.
    

## 9.2 Verification

The verification engine will compare the results produced by the internal analysis engine with ngspice.

It will examine:

- Node voltages.
    
- Branch currents.
    
- Component voltage drops.
    
- Power calculations.
    
- Frequency response.
    
- Transient waveforms.
    
- Relevant conservation checks.
    

## 9.3 Numerical Tolerance

Numerical comparisons should use configurable tolerances.

A comparison should consider both absolute and relative error.

For example:

[  
E_{abs}=|x_{internal}-x_{simulation}|  
]

[  
E_{rel}=  
\frac{|x_{internal}-x_{simulation}|}  
{\max(|x_{simulation}|,\epsilon)}  
]

The system must handle values near zero safely.

A small numerical difference should not automatically indicate a calculation failure.

Verification results should clearly distinguish:

- Passed.
    
- Passed within tolerance.
    
- Discrepancy detected.
    
- Verification unavailable.
    
- Simulation failed.
    

A failed simulation must not be presented as successful verification.

---

# 10. Gemini AI Integration

**AI Provider:** Google Gemini API  
**Python SDK:** google-genai

Gemini will function as an intelligent assistant rather than the mathematical calculation engine.

The AI must never be treated as the authoritative source of numerical circuit results.

## 10.1 AI Responsibilities

Gemini will support:

1. Natural-language circuit construction.
    
2. Circuit interpretation.
    
3. Uploaded circuit image interpretation.
    
4. PDF-based circuit interpretation.
    
5. Component identification.
    
6. Connection identification.
    
7. Circuit modification instructions.
    
8. Mathematical explanation.
    
9. Simulation-result explanation.
    
10. User assistance within the workspace.
    

## 10.2 AI Circuit Construction Workflow

Example user request:

"Create a series RC circuit with a 10V source, a 1kΩ resistor and a 100µF capacitor."

Workflow:

```
flowchart TD
    A[User Request] --> B[Gemini Interpretation]
    B --> C[Structured Circuit JSON]
    C --> D[Schema Validation]
    D --> E[Backend Connectivity Reconstruction]
    E --> F[Circuit Validation]
    F --> G{Valid Circuit?}
    G -->|Yes| H[Update Circuit Workspace]
    G -->|No| I[Return Errors or Request Clarification]
```

Gemini should produce structured data rather than directly manipulating the frontend's internal state.

The backend must validate the generated circuit before accepting it.

## 10.3 AI Explanation Workflow

```
flowchart TD
    A[User Runs Analysis] --> B[Mathematical Engine]
    B --> C[Numerical Results]
    C --> D[Verification]
    D --> E[Structured Results]
    E --> F[Gemini Explanation]
    F --> G[User]
```

Gemini can explain equations, calculations and verified results.

However, numerical results must come from the analysis engine.

## 10.4 API Key Security

The Gemini API key must remain on the backend.

- Store it in an environment variable.
    
- Use a `.env` file during local development.
    
- Add `.env` to `.gitignore`.
    
- Never expose the API key to React or the browser.
    
- Never commit API credentials to source control.
    

---

# 11. Frontend and Backend Communication

The application will use **REST API + WebSocket communication**.

## 11.1 REST API

REST will handle normal application requests.

Proposed endpoints:

|Method|Endpoint|Responsibility|
|---|---|---|
|POST|`/api/v1/circuits/validate`|Validate circuit|
|POST|`/api/v1/circuits/analyze`|Run circuit analysis|
|POST|`/api/v1/circuits/simulate`|Start simulation|
|POST|`/api/v1/ai/interpret`|Interpret natural-language circuit request|
|POST|`/api/v1/ai/image`|Interpret uploaded circuit image|
|POST|`/api/v1/ai/explain`|Explain analysis results|
|GET|`/api/v1/jobs/{job_id}`|Retrieve background job status|
|DELETE|`/api/v1/jobs/{job_id}`|Request job cancellation|

These are proposed API contracts. Exact request and response schemas will be defined during implementation.

## 11.2 WebSocket

WebSockets will support continuous communication when necessary.

Use cases:

- Streaming Gemini responses.
    
- Simulation progress.
    
- Background job status.
    
- Completion notifications.
    
- Live diagnostics.
    

REST should remain the default for ordinary operations. WebSockets should be used where continuous updates provide a real benefit.

---

# 12. Circuit Data Exchange Format

**Standard format: JSON with a versioned schema.**

JSON will be the common data format between the frontend and backend.

It will also be used for project export and import.

## 12.1 Circuit Document

A circuit document should contain:

- Schema version.
    
- Circuit ID.
    
- Circuit metadata.
    
- Components.
    
- Component parameters.
    
- Terminal definitions.
    
- Wires.
    
- Junctions.
    
- Visual positions.
    
- Component rotations.
    
- Source configurations.
    

Example:

```
{
  "schema_version": "1.0",
  "circuit_id": "circuit_001",
  "metadata": {
    "name": "Series RC Circuit"
  },
  "components": [
    {
      "id": "V1",
      "type": "voltage_source",
      "parameters": {
        "voltage": 10
      }
    },
    {
      "id": "R1",
      "type": "resistor",
      "parameters": {
        "resistance": 1000
      }
    },
    {
      "id": "C1",
      "type": "capacitor",
      "parameters": {
        "capacitance": 0.0001
      }
    }
  ],
  "connections": [],
  "junctions": []
}
```

This is an illustrative example. The final schema must include explicit terminals and connection endpoints.

## 12.2 Versioning

The schema version will allow future changes without unnecessarily breaking previously saved projects.

The backend should validate incoming JSON using Pydantic models.

The application should also provide a migration mechanism if the circuit document format changes in future versions.

## 12.3 Frontend Submission

The frontend sends the complete circuit structure to the backend.

The backend independently reconstructs electrical connectivity and generates internal node identifiers.

The frontend must not be treated as the authoritative source of electrical node assignments.

---

# 13. Analysis Result Structure

The backend will return structured JSON rather than unstructured text.

The result format should support the six sections already defined in the frontend design.

|Section|Information|
|---|---|
|Overview|Analysis mode, circuit summary and key values|
|Calculations|Equations, substitutions and mathematical steps|
|Measurements|Node voltages, branch currents and component measurements|
|Waveforms|Voltage/current data and frequency/time response|
|Verification|KCL, KVL, power balance and ngspice comparison|
|Logs|Execution status, warnings, errors and diagnostics|

## 13.1 Example Result Structure

```
{
  "analysis_id": "analysis_001",
  "status": "completed",
  "analysis_type": "dc",
  "overview": {},
  "calculations": [],
  "measurements": [],
  "waveforms": [],
  "verification": {},
  "logs": []
}
```

The exact fields will be defined for each analysis mode.

Clicking a measurement in the frontend should allow the user to inspect its derivation.

---

# 14. Project Storage

**V1 storage: IndexedDB**

For the initial demo, Circuit Checker will use browser-based project storage instead of a database-backed account system.

This avoids introducing unnecessary database and authentication complexity.

## 14.1 IndexedDB Responsibilities

- Store circuit projects.
    
- Save circuit document data.
    
- Save project names and metadata.
    
- Maintain automatic saving.
    
- Restore the most recently edited project.
    
- Support multiple locally saved projects.
    

## 14.2 Saving Features

The application should support:

- Automatic saving.
    
- Manual saving.
    
- Project renaming.
    
- Project duplication.
    
- Project deletion.
    
- JSON export.
    
- JSON import.
    
- Project recovery.
    

IndexedDB is preferred over localStorage because it is better suited to structured application data and larger project documents.

## 14.3 Storage Limitations

Browser storage is local to the device and browser.

If the user clears browser data or storage, projects may be lost.

Cloud synchronization and user accounts are outside the initial demo storage architecture.

A future migration to SQLite or PostgreSQL can be considered when persistent server-side projects and accounts become necessary.

---

# 15. Background Execution

Circuit Checker will use a **Hybrid Execution Model**.

Not every operation needs a background task.

## 15.1 Direct Execution

Short operations will execute directly through FastAPI.

Examples:

- Basic circuit validation.
    
- Small DC calculations.
    
- Quick AC calculations.
    
- Simple numerical operations.
    

## 15.2 Background Execution

Longer operations will use background jobs.

Examples:

- Large transient simulations.
    
- Long frequency sweeps.
    
- Computationally intensive analysis.
    
- Longer simulation and verification tasks.
    

## 15.3 Job Management

The job manager should support:

- Job creation.
    
- Job identification.
    
- Execution status.
    
- Progress reporting.
    
- Completion reporting.
    
- Error reporting.
    
- Cancellation where supported.
    

WebSockets will communicate progress to the frontend.

For the initial demo, a lightweight in-process job manager may be sufficient. More advanced job queues can be introduced if actual workload requires them.

---

# 16. Testing and Reliability

Testing is essential because Circuit Checker is intended to produce trustworthy engineering calculations.

The application must not depend solely on whether the interface looks correct.

## 16.1 Unit Testing

Individual modules should be tested independently.

Examples:

- Component parameter validation.
    
- Terminal identification.
    
- Electrical connectivity.
    
- Node generation.
    
- Netlist generation.
    
- DC calculations.
    
- AC calculations.
    
- Transient calculations.
    
- Numerical tolerance comparisons.
    

## 16.2 Integration Testing

Test the complete workflow:

1. Create a circuit.
    
2. Submit its JSON representation.
    
3. Reconstruct electrical connectivity.
    
4. Validate the circuit.
    
5. Generate the netlist.
    
6. Perform mathematical analysis.
    
7. Run ngspice simulation.
    
8. Compare results.
    
9. Return structured output.
    

## 16.3 Reference Circuits

Develop a collection of known circuits with independently established expected results.

The test collection should include:

- Simple resistor circuits.
    
- RC charging and discharging.
    
- RL transient response.
    
- LC oscillation.
    
- Series RLC circuits.
    
- Parallel RLC circuits.
    
- Mixed networks.
    
- Bridge circuits.
    
- Multi-node circuits.
    

Tests should cover DC, AC and transient behavior.

## 16.4 Verification Principles

The application should check:

- Numerical accuracy.
    
- Unit consistency.
    
- KCL compliance.
    
- KVL compliance.
    
- Power balance where applicable.
    
- Initial and final conditions.
    
- Agreement with ngspice within defined tolerances.
    

A result should never be marked verified merely because a calculation completed successfully.

---

# 17. Error Handling

Errors should be handled at the appropriate architectural layer.

|Layer|Example|
|---|---|
|Frontend|Invalid component input|
|API|Malformed request|
|Circuit Core|Invalid electrical connectivity|
|Validation|Missing or unsuitable reference node|
|Analysis|Singular matrix or unsupported condition|
|Simulation|ngspice execution failure|
|Verification|Results outside tolerance|
|AI|Invalid structured output or API failure|
|Storage|Project save or import failure|

Errors should be returned in a consistent structured format.

The application should provide useful messages to the user without exposing internal credentials, stack traces or sensitive implementation details.

---

# 18. Technology Stack Summary

|Area|Technology|
|---|---|
|Frontend|React|
|Language|TypeScript|
|Styling|Tailwind CSS|
|Circuit Canvas|React Flow|
|Electrical Symbols|Custom SVG|
|Backend|Python|
|API Framework|FastAPI|
|Data Validation|Pydantic|
|Numerical Computing|NumPy|
|Scientific Computing|SciPy|
|Symbolic Mathematics|SymPy|
|Circuit Simulation|ngspice|
|AI|Google Gemini API|
|AI SDK|google-genai|
|Local Storage|IndexedDB|
|Communication|REST API + WebSocket|
|Containerization|Docker|
|Testing|pytest|

---

# 19. End-to-End Application Workflow

The following workflow describes how the complete application should operate.

```
flowchart TD
    A[User Creates or Uploads Circuit] --> B[Frontend Circuit Representation]
    B --> C[Versioned JSON Submission]

    C --> D[Backend Schema Validation]
    D --> E[Circuit Graph Reconstruction]
    E --> F[Electrical Node Generation]
    F --> G[Circuit Validation]

    G --> H{Validation Result}

    H -->|Errors| I[Return Errors]
    H -->|Warnings or Valid| J[Select Analysis Mode]

    J --> K{DC, AC or Transient}

    K --> L[Mathematical Analysis Engine]
    L --> M[Numerical Results and Equations]

    M --> N[Generate Simulation Netlist]
    N --> O[ngspice Simulation]

    O --> P[Verification Engine]
    P --> Q[Structured Analysis Response]

    Q --> R[Frontend Results Panel]
    R --> S[Optional Gemini Explanation]
    S --> T[User]
```

Gemini circuit interpretation can also initiate the workflow by producing a structured circuit description, which must pass the same validation process.

---

# 20. Architectural Principles

The following principles will guide implementation.

### 1. Deterministic calculations

All authoritative numerical circuit calculations must be performed by the mathematical engine, not generated by Gemini.

### 2. Graph-based circuit representation

Circuit connectivity must be independent of visual placement.

### 3. Backend authority

The backend independently reconstructs and validates electrical connectivity.

### 4. Independent verification

ngspice will provide a second source of simulation results for comparison.

### 5. Modular codebase

Each major responsibility should remain separated and independently testable.

### 6. Versioned data exchange

Circuit documents and API contracts should use explicit versions where compatibility matters.

### 7. Expandability

The architecture should support additional analysis capabilities without requiring a complete rewrite.

### 8. Lightweight V1

Avoid unnecessary infrastructure such as microservices, cloud databases, account systems and distributed job queues during the demo stage.

---

# 21. Implementation Sequence

Once architecture planning is complete, implementation should follow logical dependencies.

|Stage|Implementation|
|---|---|
|1|Project structure and development environment|
|2|Circuit document schema and component models|
|3|Frontend circuit canvas and component interactions|
|4|Backend circuit graph and connectivity engine|
|5|Node generation and circuit validation|
|6|Netlist generation|
|7|General-purpose MNA engine|
|8|DC, AC and transient analysis|
|9|ngspice integration|
|10|Verification engine|
|11|REST API and WebSocket integration|
|12|Gemini integration|
|13|IndexedDB project management|
|14|Results interface and waveform visualization|
|15|Integration testing and refinement|

The frontend design has already been planned. This sequence describes the engineering implementation dependencies, not a requirement to postpone all frontend development until the backend is finished.

---

# 22. Final Architectural Decision

Circuit Checker V1 will be a modular, graph-based circuit analysis application with an independent mathematical engine and external simulation verification.

The frontend will provide an interactive engineering workspace. The backend will reconstruct electrical connectivity, validate circuits, generate equations, calculate results and coordinate simulation.

Gemini will make the application easier to use through natural-language interaction, circuit interpretation and explanations, while the mathematical engine remains responsible for numerical correctness.

The initial version will support DC, AC and transient analysis together for linear passive R, L and C circuits and their combinations.

Project storage will remain browser-based using IndexedDB for the demo.

**Core product philosophy:**

_Chat AI guesses. Mine tests itself._

---

**Document Status:** System Architecture Planning Completed  
**Next Phase:** Detailed Core Engine Design & Implementation Planning