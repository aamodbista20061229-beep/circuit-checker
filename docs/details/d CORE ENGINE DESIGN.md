# Circuit Checker — Phase 3: Detailed Core Engine Design

**Project:** Circuit Checker  
**Phase:** 3 — Detailed Core Engine Design  
**Status:** Design Approved  
**Version:** 1.0

---

# 1. Purpose of This Document

This document defines the internal engineering and mathematical architecture of Circuit Checker.

Phase 2 established the overall system architecture. Phase 3 goes deeper into how the actual circuit engine will work.

The objective is to create a general-purpose electrical circuit analysis engine capable of interpreting circuit structures, identifying electrical connections, validating circuits, generating mathematical models, solving circuits and verifying results through independent simulation.

The engine must support:

- DC steady-state analysis.
    
- AC steady-state analysis.
    
- Transient analysis.
    
- Series, parallel, mixed, bridge and multi-node circuits.
    
- Multiple instances of electrical components.
    
- Automatic connectivity reconstruction.
    
- Mathematical calculations using Modified Nodal Analysis (MNA).
    
- Independent simulation and verification using ngspice.
    

**Core principle: The circuit graph is the source of truth. The mathematical solver is the source of numerical results. AI assists with interpretation and explanation, not authoritative calculations.**

# 2. Component Architecture

## 2.1 V1 Component Library

The initial component library will include:

|Component|Symbol|Model|
|---|---|---|
|Resistor|R|Ideal resistance|
|Capacitor|C|Ideal capacitance|
|Inductor|L|Ideal inductance|
|DC voltage source|V|Ideal voltage source|
|DC current source|I|Ideal current source|
|AC voltage source|VAC|Sinusoidal voltage source|
|AC current source|IAC|Sinusoidal current source|
|Ground|GND|Reference node|

Multiple instances of every component are supported.

Examples:

- R1, R2, R3...
    
- C1, C2, C3...
    
- L1, L2, L3...
    
- V1, V2...
    
- I1, I2...
    

There will be no arbitrary restriction to one instance of a component type.

The backend will enforce configurable safety limits to prevent excessive resource consumption.

## 2.2 Component Identity

Every component must have:

- Globally unique ID within its circuit.
    
- Unique display label within its component category.
    
- Component type.
    
- Component parameters.
    
- Explicit terminal definitions.
    
- Visual position.
    
- Rotation and orientation.
    
- Optional tolerance metadata.
    

Example:

```
{
  "id": "component_001",
  "label": "R1",
  "type": "resistor",
  "parameters": {
    "resistance": 1000,
    "tolerance": 5
  },
  "orientation": 90,
  "position": {
    "x": 300,
    "y": 200
  }
}
```

The ID and display label must remain separate.

Renaming R1 to R_Main must never change its internal identity or break its connections.

## 2.3 Automatic Component Labels

The frontend automatically assigns sequential labels.

Examples:

- First resistor: R1.
    
- Second resistor: R2.
    
- First capacitor: C1.
    
- First voltage source: V1.
    

Users can rename components.

The backend must maintain stable IDs independently of labels.

Duplicate display labels within the same component category should be prevented.

# 3. Terminal Architecture

## 3.1 Explicit Terminals

Every component must have individually identifiable terminals.

A two-terminal resistor has:

- Terminal 1.
    
- Terminal 2.
    

A voltage source has:

- Positive terminal.
    
- Negative terminal.
    

A current source has a defined reference direction.

Ground has one electrical terminal.

Example:

```
{
  "id": "component_001",
  "type": "resistor",
  "terminals": [
    {
      "id": "terminal_001",
      "name": "1"
    },
    {
      "id": "terminal_002",
      "name": "2"
    }
  ]
}
```

Terminal IDs must remain stable when the component is moved or rotated.

## 3.2 Electrical Reference Directions

Each component has a consistent internal terminal order.

For a resistor:

[  
V_R=V_1-V_2  
]

[  
I_R=\frac{V_1-V_2}{R}  
]

Negative calculated current indicates that actual current flows opposite to the chosen reference direction.

Rotation changes visual orientation, not electrical identity.

Reversing a component must update its terminal mapping and polarity consistently.

# 4. Wire and Junction Architecture

## 4.1 Electrical Connection Elements

Three concepts must remain separate:

1. **Terminal:** Connection point belonging to a component.
    
2. **Wire:** Visual electrical connection between endpoints.
    
3. **Junction:** Intentional electrical joining point.
    

Wire bends and routing points are visual geometry. They do not automatically create electrical nodes.

## 4.2 Connectivity Rules

- A wire connected to a component terminal establishes an electrical connection.
    
- Multiple wires connected to the same terminal share connectivity.
    
- Multiple wires meeting at an intentional junction share connectivity.
    
- Crossing wires without a junction remain disconnected.
    
- Visual proximity alone must never establish electrical connectivity.
    
- Wire geometry must not determine connectivity through approximate coordinate comparisons.
    

## 4.3 Connection Representation

The frontend submits explicit endpoint and junction relationships.

The backend reconstructs electrical connectivity from these relationships.

This prevents visual changes from accidentally altering the mathematical circuit.

## 4.4 Redundant Connections

Multiple visual wires connecting the same electrical nodes are allowed.

The backend normalizes the electrical topology.

Duplicate or redundant connections:

- Must not create additional electrical components.
    
- Must not change mathematical behaviour.
    
- May generate informational diagnostics.
    
- Must not cause automatic deletion of user-drawn wires.
    

# 5. Electrical Node Generation

## 5.1 Union-Find Algorithm

The backend uses Union-Find (Disjoint Set Union) to identify electrically connected groups.

Each terminal and junction is represented as an element in the connectivity structure.

When two elements are electrically connected, their sets are merged.

After processing all connections, every connected group represents one electrical node.

## 5.2 Node Generation Workflow

1. Collect all component terminals.
    
2. Collect all junctions.
    
3. Process explicit wire connections.
    
4. Merge electrically connected elements.
    
5. Identify connected groups.
    
6. Assign internal node IDs.
    
7. Identify the reference ground node.
    
8. Assign ground node number 0.
    
9. Generate the normalized circuit topology.
    

Node IDs are generated by the backend.

The frontend must never be trusted to provide authoritative electrical node assignments.

## 5.3 Ground Reference

Ground is a special one-terminal component.

Rules:

- Users explicitly place ground symbols.
    
- Multiple ground symbols connected to the same electrical node represent the same reference.
    
- Disconnected ground symbols do not automatically connect.
    
- The backend maps the reference node to netlist node 0.
    
- Missing ground is reported contextually.
    

A circuit without explicit ground is not automatically mathematically impossible. Its absolute node voltages may simply be undefined without a chosen reference.

# 6. Component Parameters and Engineering Units

## 6.1 SI Unit Storage

The backend stores all electrical values in base SI units.

|Parameter|Internal unit|
|---|---|
|Resistance|Ohm (Ω)|
|Capacitance|Farad (F)|
|Inductance|Henry (H)|
|Voltage|Volt (V)|
|Current|Ampere (A)|
|Frequency|Hertz (Hz)|
|Time|Second (s)|
|Power|Watt (W)|
|Energy|Joule (J)|

## 6.2 Engineering Prefixes

The frontend supports standard engineering prefixes.

|Prefix|Symbol|Multiplier|
|---|---|---|
|Pico|p|10⁻¹²|
|Nano|n|10⁻⁹|
|Micro|µ|10⁻⁶|
|Milli|m|10⁻³|
|Kilo|k|10³|
|Mega|M|10⁶|
|Giga|G|10⁹|

Examples:

|User input|Backend value|
|---|---|
|10 kΩ|10000 Ω|
|4.7 µF|0.0000047 F|
|2.2 mH|0.0022 H|
|500 mV|0.5 V|
|2.5 mA|0.0025 A|
|50 kHz|50000 Hz|

The frontend must distinguish between prefixes and units.

Dimensionally invalid inputs must be rejected.

Display values should use readable engineering notation.

## 6.3 Component Tolerance

Every supported component may store optional tolerance metadata.

Example:

```
{
  "type": "resistor",
  "parameters": {
    "resistance": 1000,
    "tolerance": 5
  }
}
```

V1 calculations use nominal values.

Tolerance information is retained for future:

- Worst-case analysis.
    
- Sensitivity analysis.
    
- Monte Carlo analysis.
    

Tolerance-based simulation is outside the initial V1 solver scope.

## 6.4 Ideal Component Models

V1 uses ideal components.

- Resistors have pure resistance.
    
- Capacitors have ideal capacitance.
    
- Inductors have ideal inductance.
    
- Voltage sources are ideal.
    
- Current sources are ideal.
    

The component architecture must allow future non-ideal parameters.

Potential future extensions:

- Capacitor ESR.
    
- Capacitor leakage resistance.
    
- Inductor winding resistance.
    
- Source internal resistance.
    

# 7. Source Configuration

## 7.1 DC Sources

DC voltage sources use voltage magnitude and polarity.

DC current sources use current magnitude and reference direction.

Negative values are mathematically valid.

## 7.2 AC Sources

V1 supports sinusoidal AC sources.

The internal source model uses:

- Peak amplitude.
    
- Frequency in Hz.
    
- Phase in degrees.
    
- Optional DC offset.
    

General voltage expression:

[  
v(t)=V_{\text{offset}}+  
V_{\text{peak}}\sin(2\pi ft+\phi)  
]

For current:

[  
i(t)=I_{\text{offset}}+  
I_{\text{peak}}\sin(2\pi ft+\phi)  
]

RMS voltage is derived from peak amplitude for a zero-offset sinusoid:

[  
V_{\text{RMS}}=  
\frac{V_{\text{peak}}}{\sqrt{2}}  
]

The same relationship applies to current.

For nonzero DC offset, total RMS must include the offset contribution:

[  
V_{\text{RMS,total}}=  
\sqrt{V_{\text{offset}}^2+  
\frac{V_{\text{peak}}^2}{2}}  
]

AC source parameters must be shared consistently between transient and AC steady-state analysis.

# 8. Initial Conditions

Initial conditions are essential for transient analysis.

## 8.1 Capacitors

Capacitors support user-configurable initial voltage:

[  
V_C(0)  
]

Stored energy:

[  
E_C=\frac{1}{2}CV_C^2  
]

## 8.2 Inductors

Inductors support user-configurable initial current:

[  
I_L(0)  
]

Stored energy:

[  
E_L=\frac{1}{2}LI_L^2  
]

## 8.3 Default Behaviour

- Capacitor initial voltage defaults to zero.
    
- Inductor initial current defaults to zero.
    
- Users may configure nonzero initial conditions.
    
- Transient simulation must preserve the specified initial conditions.
    

The solver must also account for continuity constraints:

[  
V_C(0^+)=V_C(0^-)  
]

[  
I_L(0^+)=I_L(0^-)  
]

# 9. Parameter Validation

## 9.1 Component-Specific Rules

|Parameter|Validation|
|---|---|
|Resistance|Positive|
|Capacitance|Positive|
|Inductance|Positive|
|Frequency|Positive|
|Source amplitude|Zero or negative allowed|
|DC offset|Any finite real value|
|Initial voltage|Any finite real value|
|Initial current|Any finite real value|
|Tolerance|Non-negative|

Zero-valued R, L and C are not accepted as ordinary component values.

Special ideal open and short conditions are handled through circuit topology rather than silently treating zero-valued ordinary components as normal components.

## 9.2 Invalid Values

Reject:

- Missing required values.
    
- NaN.
    
- Infinity.
    
- Invalid numerical formats.
    
- Dimensionally incorrect inputs.
    
- Unsupported parameter combinations.
    

Errors must identify the specific component and parameter.

## 9.3 Safety Limits

The application will have configurable limits for:

- Maximum components per analyzed circuit.
    
- Maximum simulation duration.
    
- Maximum transient timestep count.
    
- Maximum frequency sweep points.
    
- Maximum background job duration.
    
- Maximum memory and computational resource usage.
    

Editing should not be unnecessarily restricted.

When a circuit approaches a safety limit, the user receives a clear warning.

The backend must never silently truncate a simulation and report incomplete results as successful.

# 10. Floating Nodes and Reference Validation

A floating node is an electrical node without a sufficiently defined reference for the requested analysis.

The engine must distinguish:

- Isolated components.
    
- Floating subcircuits.
    
- Disconnected branches.
    
- Undefined absolute node voltages.
    
- Singular mathematical systems.
    
- Valid circuits with arbitrary voltage references.
    

A floating network may have meaningful voltage differences and branch currents even when its absolute node voltages are undefined.

Therefore, the application must not automatically reject every ungrounded component.

The solver should identify whether the problem is mathematically solvable and report the limitation accurately.

# 11. Open Circuits and Short Circuits

## 11.1 Open Circuits

Open branches are supported.

For an ideal open branch:

[  
I=0  
]

The engine should:

- Identify disconnected branches.
    
- Report zero branch current where appropriate.
    
- Warn about potentially unintended open connections.
    
- Allow intentional open-circuit configurations.
    

## 11.2 Short Circuits

Ideal wires joining terminals represent the same electrical node.

The engine should detect:

- Components bypassed by ideal shorts.
    
- Voltage sources shorted across their own terminals.
    
- Conflicting ideal voltage-source constraints.
    
- Redundant paths.
    

A resistor bypassed by an ideal wire has:

[  
V_R=0  
]

[  
I_R=0  
]

under the ideal model.

Such a configuration is not automatically an invalid circuit.

# 12. Circuit Topology Classification

The engine should automatically recognize common circuit structures.

Supported classifications:

1. Series.
    
2. Parallel.
    
3. Series-parallel.
    
4. Mixed.
    
5. Bridge.
    
6. General multi-node.
    

Topology classification improves:

- Circuit descriptions.
    
- User explanations.
    
- Educational presentation.
    
- Potential solver optimizations.
    

However, topology classification does not determine which mathematical solver is used.

**MNA remains the authoritative general-purpose solver for all supported topologies.**

# 13. Circuit Validation Engine

## 13.1 Three Validation Levels

|Level|Meaning|Behaviour|
|---|---|---|
|Error|Analysis cannot proceed reliably|Block analysis|
|Warning|Potential issue|Allow analysis when safe|
|Information|Useful diagnostic|No restriction|

## 13.2 Validation Examples

|Condition|Severity|
|---|---|
|Missing component value|Error|
|Invalid numerical value|Error|
|Conflicting ideal voltage sources|Error|
|Singular mathematical system|Error|
|Missing reference ground|Context-dependent warning/error|
|Floating voltage reference|Warning|
|Redundant wire|Information|
|Intentional open branch|Information|
|Potentially unused component|Warning|
|Circuit approaching resource limit|Warning|

## 13.3 Two Validation Layers

**Frontend validation**

Provides immediate feedback during editing.

Examples:

- Unconnected terminals.
    
- Missing values.
    
- Invalid connections.
    
- Potentially floating nodes.
    

**Backend validation**

Performs complete authoritative validation before every analysis.

The backend independently reconstructs electrical connectivity and checks all relevant conditions.

Frontend validation must never replace backend validation.

# 14. Electrical Netlist Generation

## 14.1 Purpose

The netlist converts the normalized electrical circuit into a solver-ready mathematical representation.

It separates electrical topology from visual layout.

## 14.2 Netlist Workflow

1. Receive circuit JSON.
    
2. Validate circuit structure.
    
3. Reconstruct electrical connectivity.
    
4. Generate electrical nodes.
    
5. Assign ground node 0.
    
6. Normalize component parameters.
    
7. Map each component to its mathematical representation.
    
8. Generate the internal netlist.
    
9. Generate solver-specific representations where required.
    

## 14.3 Example Internal Netlist

Resistor:

```
R1 1 2 1000
```

Capacitor:

```
C1 2 0 0.000001
```

DC voltage source:

```
V1 1 0 DC 10
```

These examples illustrate the general electrical structure. The canonical internal representation will be a typed data model, not merely unstructured text.

## 14.4 Canonical Netlist

Circuit Checker will maintain one canonical internal netlist.

Separate exporters will generate:

- MNA solver input.
    
- ngspice-compatible netlists.
    
- Future solver-specific formats.
    

The original circuit JSON must remain unchanged during netlist generation.

# 15. Mathematical Solver Architecture

## 15.1 Modified Nodal Analysis

Modified Nodal Analysis (MNA) is the central mathematical engine.

It supports general linear electrical networks without requiring separate solvers for individual circuit topologies.

The system can be represented as:

[  
Gx=b  
]

Where:

- (G) is the system matrix.
    
- (x) contains unknown node voltages and additional branch currents.
    
- (b) contains independent source contributions.
    

For dynamic and frequency-domain systems, the matrix formulation is extended appropriately.

## 15.2 MNA Responsibilities

The mathematical engine must:

- Build conductance contributions.
    
- Stamp voltage-source constraints.
    
- Stamp current-source contributions.
    
- Handle capacitors and inductors according to analysis mode.
    
- Solve the resulting matrix.
    
- Detect singular systems.
    
- Check numerical stability.
    
- Calculate branch currents.
    
- Calculate component voltage drops.
    
- Calculate power and energy.
    
- Return structured numerical results.
    

## 15.3 Matrix Solving

Use numerical linear algebra for numerical results.

Recommended libraries:

- NumPy.
    
- SciPy.
    

SymPy supports symbolic expressions and step-by-step mathematical presentation where practical.

The solver should use sparse matrix techniques for larger circuits.

It must avoid unnecessary symbolic computation for every ordinary numerical analysis.

## 15.4 Numerical Reliability

The engine must consider:

- Singular matrices.
    
- Poorly conditioned systems.
    
- Very small and very large component values.
    
- Numerical precision.
    
- Floating-point errors.
    
- Solver convergence.
    
- Consistency of units.
    

The system must report when a result is unreliable rather than presenting it as unquestionably correct.

# 16. DC Steady-State Analysis

DC analysis calculates the steady-state behaviour of a circuit under constant sources.

For ideal capacitors at DC steady state:

[  
I_C=0  
]

For ideal inductors at DC steady state:

[  
V_L=0  
]

The solver calculates:

- Node voltages.
    
- Branch currents.
    
- Component voltage drops.
    
- Equivalent resistance where defined.
    
- Power consumption and delivery.
    
- Energy stored in capacitors and inductors.
    

Power:

[  
P=VI  
]

Resistor power:

[  
P_R=I^2R  
]

The solver must respect current and voltage reference directions when determining signs.

# 17. AC Steady-State Analysis

AC analysis uses complex phasors.

## 17.1 Impedance Models

Resistor:

[  
Z_R=R  
]

Inductor:

[  
Z_L=j\omega L  
]

Capacitor:

[  
Z_C=\frac{1}{j\omega C}  
]

Where:

[  
\omega=2\pi f  
]

## 17.2 AC Calculations

The engine calculates:

- Complex node voltages.
    
- Complex branch currents.
    
- Magnitude.
    
- Phase angle.
    
- Impedance.
    
- Admittance.
    
- Reactance.
    
- Power factor.
    
- Real power.
    
- Reactive power.
    
- Apparent power.
    

Power relationships:

[  
S=P+jQ  
]

[  
|S|=V_{\text{RMS}}I_{\text{RMS}}  
]

For sinusoidal steady-state conditions, real power is:

[  
P=V_{\text{RMS}}I_{\text{RMS}}\cos\phi  
]

## 17.3 Frequency Response

The engine supports frequency sweeps.

It can calculate:

- Gain.
    
- Phase response.
    
- Resonance.
    
- Bandwidth.
    
- Quality factor.
    
- Frequency-dependent impedance.
    

Frequency sweep limits must be configurable.

# 18. Transient Analysis

Transient analysis calculates how electrical quantities change over time.

The engine must support RC, RL, LC and RLC networks.

## 18.1 RC Circuits

Charging and discharging behaviour.

Time constant:

[  
\tau=RC  
]

For charging from zero with a DC step:

[  
V_C(t)=V_s(1-e^{-t/RC})  
]

## 18.2 RL Circuits

Current growth and decay.

Time constant:

[  
\tau=\frac{L}{R}  
]

For a simple DC step response:

[  
I_L(t)=\frac{V_s}{R}(1-e^{-Rt/L})  
]

## 18.3 LC Circuits

The engine supports ideal oscillatory behaviour.

Resonant angular frequency:

[  
\omega_0=\frac{1}{\sqrt{LC}}  
]

## 18.4 RLC Circuits

The engine supports:

- Underdamped response.
    
- Critically damped response.
    
- Overdamped response.
    

For a series RLC circuit:

[  
\alpha=\frac{R}{2L}  
]

[  
\omega_0=\frac{1}{\sqrt{LC}}  
]

The damping classification depends on the relationship between (\alpha) and (\omega_0).

## 18.5 Transient Outputs

The solver returns:

- Voltage over time.
    
- Current over time.
    
- Initial and final values.
    
- Time constants.
    
- Damping classification.
    
- Energy over time.
    
- Full waveforms.
    
- Measurements at specified times.
    

## 18.6 Numerical Integration

Transient simulation must use a numerical integration method suitable for electrical circuits.

Recommended initial methods:

- Backward Euler.
    
- Trapezoidal integration.
    

The implementation should support adaptive timestep strategies where practical.

The engine must handle discontinuities and switching source events carefully.

# 19. ngspice Integration and Independent Verification

## 19.1 Purpose

Circuit Checker uses two independent calculation paths:

1. Its own mathematical MNA engine.
    
2. ngspice simulation.
    

ngspice acts as an independent verification engine.

It must not replace the application's own mathematical solver.

## 19.2 Verification Workflow

1. Generate the canonical internal netlist.
    
2. Generate an ngspice-compatible netlist.
    
3. Execute the mathematical solver.
    
4. Execute ngspice.
    
5. Collect both result sets.
    
6. Align corresponding electrical quantities.
    
7. Compare results.
    
8. Calculate numerical differences.
    
9. Return verification status.
    

## 19.3 Comparison

Absolute error:

[  
E_{\text{abs}}=|x_{\text{MNA}}-x_{\text{spice}}|  
]

Relative error:

[  
E_{\text{rel}}=  
\frac{|x_{\text{MNA}}-x_{\text{spice}}|}  
{\max(|x_{\text{spice}}|,\epsilon)}  
]

The comparison system must support tolerances and special handling of values close to zero.

## 19.4 Verification Status

Possible statuses:

- Verified.
    
- Verified with numerical differences.
    
- Mismatch detected.
    
- Simulation failed.
    
- Verification unavailable.
    

A mismatch must trigger diagnostics.

The application must never silently mark an unverified result as verified.

# 20. Gemini AI Integration

Gemini is the intelligent interface, not the mathematical authority.

## 20.1 Responsibilities

Gemini may:

- Interpret natural-language circuit descriptions.
    
- Convert descriptions into structured circuit JSON.
    
- Interpret uploaded circuit images.
    
- Suggest component configurations.
    
- Help users construct circuits.
    
- Explain solver results.
    
- Explain equations and calculations.
    
- Identify likely issues from backend diagnostics.
    
- Assist with engineering questions related to the supported circuit scope.
    

## 20.2 Function Calling

The AI should interact with deterministic backend functions.

Potential tools:

```
create_circuit()
add_component()
connect_terminals()
update_component()
validate_circuit()
run_dc_analysis()
run_ac_analysis()
run_transient_analysis()
get_simulation_results()
get_verification_report()
```

Function calls must be validated by the backend.

## 20.3 Numerical Authority

Gemini must not independently invent authoritative numerical answers.

The correct workflow:

1. User describes a circuit.
    
2. Gemini interprets the request.
    
3. Gemini produces structured circuit data.
    
4. Backend validates the structure.
    
5. Circuit engine reconstructs connectivity.
    
6. MNA calculates the results.
    
7. ngspice independently verifies them.
    
8. Gemini explains the returned results.
    

The AI explanation must reference actual backend results.

## 20.4 Future Extensions

Potential future capabilities include:

- Engineering document retrieval.
    
- Component datasheet retrieval.
    
- RAG-based technical assistance.
    
- Multiple specialized AI agents.
    

These are extensions, not replacements for the deterministic circuit engine.

# 21. API and Communication Architecture

The frontend communicates with FastAPI.

## 21.1 REST API

REST handles normal requests.

Proposed endpoints:

|Method|Endpoint|Purpose|
|---|---|---|
|POST|`/api/circuits/validate`|Validate circuit|
|POST|`/api/circuits/netlist`|Generate netlist|
|POST|`/api/analysis/dc`|DC analysis|
|POST|`/api/analysis/ac`|AC analysis|
|POST|`/api/analysis/transient`|Transient analysis|
|POST|`/api/simulation`|Start simulation|
|GET|`/api/simulation/{job_id}`|Retrieve job status|
|POST|`/api/ai/chat`|AI interaction|
|POST|`/api/ai/interpret`|Interpret circuit description|
|POST|`/api/ai/recognize`|Interpret uploaded circuit image|

These are proposed API contracts and may be refined during implementation.

## 21.2 WebSockets

WebSockets support:

- Streaming AI responses.
    
- Simulation progress.
    
- Background job updates.
    
- Execution logs.
    
- Long-running analysis notifications.
    

## 21.3 Structured Data Validation

Pydantic models validate incoming requests.

Circuit schemas must be versioned.

Example:

```
{
  "schema_version": "1.0",
  "circuit_id": "circuit_001",
  "components": [],
  "wires": [],
  "junctions": []
}
```

The backend must reject unsupported schema versions and invalid structures.

# 22. Result Architecture

Every analysis returns structured results.

The frontend's Analysis & Results panel consumes the same consistent result structure.

## 22.1 Overview

Contains:

- Analysis type.
    
- Execution status.
    
- Circuit summary.
    
- Important voltages.
    
- Important currents.
    
- Power information.
    

## 22.2 Calculations

Contains:

- Mathematical method.
    
- Governing equations.
    
- Substituted values.
    
- Intermediate calculations.
    
- Final results.
    
- Units.
    

Individual results should be expandable to show their derivations.

## 22.3 Measurements

Contains:

- Node voltages.
    
- Branch currents.
    
- Component voltage drops.
    
- Component power.
    
- Energy measurements.
    

## 22.4 Waveforms

Contains:

- Voltage plots.
    
- Current plots.
    
- Time-domain responses.
    
- Frequency responses.
    
- Graph cursors.
    
- Measurement points.
    

## 22.5 Verification

Contains:

- KCL checks.
    
- KVL checks.
    
- Power balance.
    
- MNA versus ngspice comparison.
    
- Numerical error.
    
- Tolerance information.
    

## 22.6 Logs

Contains:

- Execution progress.
    
- Warnings.
    
- Errors.
    
- Solver diagnostics.
    
- Simulation details.
    
- Verification details.
    

# 23. Execution and Job Management

The backend uses a hybrid execution model.

## 23.1 Direct Execution

Short operations execute directly through FastAPI.

Examples:

- Basic validation.
    
- Connectivity reconstruction.
    
- Small DC analyses.
    
- Small AC analyses.
    

## 23.2 Background Jobs

Long-running operations use background jobs.

Examples:

- Large transient simulations.
    
- Frequency sweeps.
    
- Complex verification.
    
- Long-running AI operations.
    

Each job should have:

- Unique job ID.
    
- Status.
    
- Progress.
    
- Start time.
    
- Completion time.
    
- Result reference.
    
- Error information.
    

Users should be able to cancel supported jobs.

Cancellation must terminate the underlying operation safely where possible.

## 23.3 Simulation Isolation

ngspice execution must be isolated from normal API processing.

Each simulation should use a controlled temporary workspace.

The backend must validate generated netlists and avoid arbitrary user-supplied command execution.

# 24. Storage and Circuit Persistence

For the demo version, browser-based persistence is sufficient.

IndexedDB is preferred over localStorage because circuit documents and simulation data can become relatively large.

The frontend supports:

- Automatic saving.
    
- Manual saving.
    
- Project recovery.
    
- Importing circuit files.
    
- Exporting circuit files.
    

No server database or account system is required for the initial demo.

Circuit data must remain versioned and compatible with future schema migrations.

# 25. Error Handling

Errors must be classified and reported clearly.

Categories:

1. Input errors.
    
2. Circuit structure errors.
    
3. Connectivity errors.
    
4. Validation errors.
    
5. Mathematical solver errors.
    
6. Numerical instability.
    
7. Simulation errors.
    
8. AI interpretation errors.
    
9. Resource-limit errors.
    
10. Verification mismatches.
    

Every error should contain:

- Error code.
    
- Human-readable message.
    
- Affected component or circuit reference where applicable.
    
- Severity.
    
- Suggested corrective action where practical.
    

The frontend must never display raw Python stack traces as ordinary user-facing errors.

Detailed diagnostics should remain available in logs.

# 26. Testing Strategy

Testing must cover individual mathematical components and complete circuit networks.

## 26.1 Component Tests

Test:

- Resistor models.
    
- Capacitor models.
    
- Inductor models.
    
- DC sources.
    
- AC sources.
    
- Ground reference.
    
- Initial conditions.
    
- Engineering unit conversion.
    
- Tolerance metadata.
    

## 26.2 Connectivity Tests

Test:

- Simple two-terminal connections.
    
- Multiple wires at one terminal.
    
- Intentional junctions.
    
- Crossing wires without junctions.
    
- Disconnected subcircuits.
    
- Multiple ground symbols.
    
- Redundant wires.
    
- Shorted components.
    

## 26.3 DC Tests

Test:

- Single resistor circuit.
    
- Series resistor circuit.
    
- Parallel resistor circuit.
    
- Voltage divider.
    
- Current divider.
    
- Mixed resistor network.
    
- Multiple sources.
    
- Multi-node networks.
    

## 26.4 AC Tests

Test:

- Pure resistive circuit.
    
- RC circuit.
    
- RL circuit.
    
- RLC circuit.
    
- Phase relationships.
    
- Impedance.
    
- Power factor.
    
- Resonance.
    
- Frequency response.
    

## 26.5 Transient Tests

Test:

- RC charging.
    
- RC discharging.
    
- RL current growth.
    
- RL current decay.
    
- LC oscillation.
    
- Underdamped RLC.
    
- Critically damped RLC.
    
- Overdamped RLC.
    
- Nonzero capacitor initial voltage.
    
- Nonzero inductor initial current.
    

## 26.6 Verification Tests

Compare MNA outputs against ngspice.

Test:

- Numerical agreement.
    
- Small-value tolerances.
    
- Large-value tolerances.
    
- Zero-crossing behaviour.
    
- Simulation failure.
    
- Singular circuits.
    
- Different timestep settings.
    

## 26.7 Regression Tests

Every fixed bug should receive a regression test.

Existing working circuit examples must continue to produce consistent results after changes to the solver.

# 27. Proposed Backend Folder Structure

```
backend/
│
├── app/
│   ├── main.py
│   │
│   ├── api/
│   │   ├── circuits.py
│   │   ├── analysis.py
│   │   ├── simulation.py
│   │   └── ai.py
│   │
│   ├── schemas/
│   │   ├── circuit.py
│   │   ├── component.py
│   │   ├── analysis.py
│   │   └── results.py
│   │
│   ├── core/
│   │   ├── circuit/
│   │   │   ├── models.py
│   │   │   ├── terminals.py
│   │   │   └── components.py
│   │   │
│   │   ├── connectivity/
│   │   │   ├── graph.py
│   │   │   ├── union_find.py
│   │   │   └── nodes.py
│   │   │
│   │   ├── validation/
│   │   │   ├── parameters.py
│   │   │   ├── connectivity.py
│   │   │   └── circuit.py
│   │   │
│   │   ├── netlist/
│   │   │   ├── internal.py
│   │   │   └── ngspice_exporter.py
│   │   │
│   │   ├── analysis/
│   │   │   ├── mna.py
│   │   │   ├── dc.py
│   │   │   ├── ac.py
│   │   │   ├── transient.py
│   │   │   └── power.py
│   │   │
│   │   ├── simulation/
│   │   │   └── ngspice.py
│   │   │
│   │   ├── verification/
│   │   │   ├── compare.py
│   │   │   └── checks.py
│   │   │
│   │   ├── ai/
│   │   │   ├── gemini.py
│   │   │   ├── tools.py
│   │   │   └── prompts.py
│   │   │
│   │   ├── jobs/
│   │   │   └── manager.py
│   │   │
│   │   └── storage/
│   │
│   └── tests/
│       ├── test_components.py
│       ├── test_connectivity.py
│       ├── test_validation.py
│       ├── test_dc.py
│       ├── test_ac.py
│       ├── test_transient.py
│       └── test_verification.py
│
├── requirements.txt
├── Dockerfile
└── README.md
```

This is the proposed organization. Individual modules can be split further when implementation requires it.

# 28. End-to-End Circuit Execution Workflow

The complete workflow:

```
User creates circuit
        |
        v
Frontend circuit graph
        |
        v
Versioned circuit JSON
        |
        v
FastAPI backend
        |
        v
Schema validation
        |
        v
Component parameter validation
        |
        v
Connectivity reconstruction
        |
        v
Union-Find node generation
        |
        v
Ground and floating-node analysis
        |
        v
Circuit validation
        |
        v
Canonical internal netlist
        |
        v
MNA mathematical solver
        |
        v
DC / AC / Transient results
        |
        v
ngspice independent simulation
        |
        v
Verification and comparison
        |
        v
Structured result JSON
        |
        v
Frontend Analysis & Results panel
        |
        v
Gemini explains verified results
```

If validation fails, the workflow returns diagnostics rather than attempting an unsafe analysis.

If ngspice fails, the mathematical results may still be returned, but their verification status must clearly indicate failure or unavailability.

# 29. Implementation Sequence

The implementation should follow dependencies rather than building every feature simultaneously.

|Stage|Implementation|Completion condition|
|---|---|---|
|1|Component and terminal models|All V1 components represented correctly|
|2|Circuit graph and connectivity|Correct node generation|
|3|Parameter and circuit validation|Reliable diagnostics|
|4|Canonical netlist generation|Consistent solver-ready circuit|
|5|Basic MNA engine|Simple networks solve correctly|
|6|DC analysis|DC test suite passes|
|7|AC analysis|Phasor and frequency tests pass|
|8|Transient analysis|Dynamic response tests pass|
|9|ngspice integration|Independent simulation works|
|10|Verification engine|Comparisons and diagnostics work|
|11|API integration|Frontend can use the complete engine|
|12|Gemini integration|AI can safely use backend tools|
|13|Testing and optimization|Reliable end-to-end application|

Each stage should have working tests before the next dependent stage begins.

# 30. Final Engineering Principles

The following principles govern the entire Circuit Checker V1 implementation:

1. The circuit graph is the source of truth.
    
2. Visual geometry and electrical connectivity are separate.
    
3. The backend owns electrical interpretation.
    
4. Electrical nodes are reconstructed automatically.
    
5. Ground is explicitly represented.
    
6. One general-purpose MNA engine handles all supported topologies.
    
7. DC, AC and transient analysis are all V1 requirements.
    
8. Component models are ideal but extensible.
    
9. SI units are used internally.
    
10. Initial conditions are supported.
    
11. Component tolerance metadata is retained.
    
12. Circuit validation distinguishes errors, warnings and information.
    
13. ngspice provides independent verification.
    
14. Gemini assists but does not determine authoritative numerical results.
    
15. All results are structured and traceable.
    
16. Numerical reliability is more important than simply producing an answer.
    

---

# 31. Definition of Done — Phase 3

Phase 3 is considered complete when the technical design is sufficiently specified to implement:

- Component and terminal data models.
    
- Electrical graph representation.
    
- Connectivity reconstruction.
    
- Ground and node assignment.
    
- Parameter validation.
    
- Circuit validation.
    
- Canonical netlist generation.
    
- MNA mathematical formulation.
    
- DC analysis.
    
- AC analysis.
    
- Transient analysis.
    
- ngspice integration.
    
- Numerical verification.
    
- API contracts.
    
- Structured result models.
    
- Testing strategy.
    

**Phase 3 outcome:** Circuit Checker now has a defined technical blueprint for its core electrical engineering engine.

**Next phase: Phase 4 — Implementation Planning and Development.**

The next phase should translate this specification into actual modules, implementation tasks, test cases and working milestones. We should begin with the component data model and circuit graph, then build the connectivity engine before implementing MNA.