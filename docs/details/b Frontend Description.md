# Circuit Checker — Complete Frontend Design Specification

**Project:** Circuit Checker  
**Document:** Frontend Design & Interaction Specification  
**Status:** Frontend planning finalized

## 1. Design Direction

Circuit Checker should combine the visual quality and thoughtful interactions of **Figma** with the engineering workspace functionality of **CircuitLab**.

The goal is to create a polished, professional engineering application, not an overly minimal dashboard. The interface should feel modern, aesthetic, organized and technically capable.

The design should have:

- Strong visual hierarchy.
    
- Carefully balanced spacing and typography.
    
- Refined component styling.
    
- Subtle depth, borders and shadows.
    
- Responsive floating panels.
    
- Smooth and meaningful interactions.
    
- Consistent visual language throughout the application.
    

The interface must support both **Dark Mode and Light Mode**, with an accessible theme switcher. Both themes should maintain the same design identity.

## 2. Overall Workspace Layout

The workspace will consist of five main areas:

1. Top Toolbar.
    
2. Left Component Library.
    
3. Central Circuit Canvas.
    
4. Contextual Floating Panels.
    
5. Bottom Analysis and Results Panel.
    

The central canvas should automatically occupy the available workspace.

Unlike conventional engineering software, Circuit Checker will avoid permanently occupying the right side with a properties sidebar. Instead, contextual information and tools will appear in responsive floating panels.

The workspace should be flexible, allowing users to focus on circuit construction, analysis or AI assistance without unnecessary interface clutter.

## 3. Top Toolbar

The top toolbar contains the primary project and workspace controls.

Expected elements:

- Circuit Checker logo.
    
- Project name.
    
- Save project.
    
- Undo and redo.
    
- Export options.
    
- Analysis mode selection.
    
- Run Simulation / Analyze button.
    
- AI Assistant shortcut.
    
- Theme switcher.
    

Analysis modes should be accessible from the top toolbar rather than occupying space in the component library.

Supported analysis selections should include DC, AC and Transient analysis, with additional options depending on the supported circuit functionality.

The toolbar should maintain a consistent fixed height and avoid overcrowding.

## 4. Left Sidebar — Component Library

The left sidebar is dedicated primarily to circuit construction.

It should contain a searchable component library organized into categories.

**Basic Components**

- Resistors.
    
- Inductors.
    
- Capacitors.
    

**Sources**

- DC voltage sources.
    
- AC voltage sources.
    
- Current sources.
    

**Connections**

- Ground.
    
- Other necessary connection elements.
    

Users should be able to search, browse and add components quickly.

Two component placement methods must be supported:

- Drag and drop: Drag a component from the library onto the canvas.
    
- Click to place: Select a component and click the desired canvas position.
    

Components should automatically align with the engineering grid.

## 5. Central Canvas — Circuit Workspace

> **Revision Note (2026-12-06):** The Dotted Schematic Workspace specification below supersedes the earlier square-grid visual direction.

The central canvas is the primary working environment.

It should provide an engineering-style drawing workspace with:

- Evenly spaced logical dots instead of square grid lines, where each dot represents a valid logical snapping position (default logical grid spacing: 20 canvas units).
    
- Simultaneous alignment of component electrical terminals, ground terminals, junctions, wire endpoints, and future manual wire bends with logical dot positions—including both terminals of two-terminal components across 0°, 90°, 180°, and 270° rotations.
    
- Natural panning (dot pattern moves with the canvas) and zoom-scaled visual dot spacing without changing logical coordinates or snapping precision.
    
- Adaptive dot visibility at different zoom levels, without ever altering the logical grid.
    
- Strict separation between logical coordinates, visual background coordinates, and screen/client coordinates.
    
- Independent grid visibility and snap-to-grid controls, without silently altering existing saved component positions or electrical connections.
    
- Component placement and movement.
    
- Electrical wiring and node connections.
    
- Component selection and editing.
    
- Zooming and panning.
    
- Component rotation.
    
- Wire selection and editing.
    
- Measurement tools.
    

### 5.1 Component Appearance

Use a hybrid visual approach:

- Standard engineering schematic symbols.
    
- Modern typography and labels.
    
- Consistent component dimensions.
    
- Subtle accent colors.
    
- Clear terminal indicators.
    
- Distinct hover, selected and active states.
    
- Compatibility with both themes.
    

Engineering accuracy must take priority over decorative styling.

### 5.2 Component Interaction

Component editing should use double-click interaction.

- Single-click: Select a component.
    
- Double-click: Open its quick-edit interface.
    
- Quick-edit: Change resistance, capacitance, inductance or relevant source parameters.
    
- Changes should update the circuit representation.
    

### 5.3 Floating Component Properties

Component properties should appear in a responsive floating panel instead of a permanent right sidebar.

The panel should:

- Appear when a component is selected.
    
- Display properties relevant to that component.
    
- Be movable and dismissible.
    
- Adapt to available screen space.
    
- Avoid unnecessarily covering important circuit areas.
    

## 6. Floating Panel Design System

All contextual panels should share a consistent visual language.

This includes:

- Component properties.
    
- Quick-edit dialogs.
    
- AI Assistant.
    
- Other contextual tools.
    

### Visual specifications

- Shape: Rounded rectangular panels.
    
- Proposed corner radius: 12–16 px.
    
- Subtle borders and shadows.
    
- Carefully balanced internal spacing.
    
- Consistent typography.
    
- Responsive width and height.
    
- Clear visual hierarchy.
    

The design should use refined curved corners rather than circular or pill-shaped containers.

### Panel behavior

Multiple floating panels should be allowed to remain open.

A smart positioning system should:

- Prevent unnecessary panel overlap.
    
- Avoid obstructing important canvas content.
    
- Adjust panel placement when space is limited.
    
- Maintain usability on smaller screens.
    

## 7. AI Assistant — Integrated Floating Interface

The AI Assistant should be integrated into the actual engineering workspace rather than behaving like a disconnected chatbot.

It should have two entry points:

1. Dedicated AI button in the top toolbar.
    
2. Floating AI shortcut within the canvas workspace.
    

Both should open the same responsive floating AI panel.

### Expected capabilities

- Natural-language circuit input.
    
- Circuit interpretation.
    
- Circuit construction assistance.
    
- Assistance with component configuration.
    
- Explanation of numerical results.
    
- Step-by-step mathematical explanations.
    
- Contextual assistance based on the currently selected circuit.
    

The assistant should be able to understand the current circuit context.

It must not be treated as the source of truth for numerical calculations. Numerical correctness should come from the deterministic circuit-analysis engine.

## 8. Wiring and Electrical Connections

Circuit construction must support two connection methods:

**Click-to-connect**

- Select a component terminal.
    
- Select another terminal or valid connection point.
    
- Create the wire.
    

**Drag-to-connect**

- Click and hold a terminal.
    
- Drag the wire toward the destination.
    
- Release to complete the connection.
    

### 8.1 Smart Wiring

Use automatic smart routing.

- Horizontal and vertical 90-degree routing.
    
- Rounded wire corners.
    
- Automatic snapping to terminals.
    
- Grid alignment.
    
- Adjustable wire paths.
    
- Avoid unnecessary intersections with components.
    
- Clear visual indication of connected and disconnected terminals.
    

### 8.2 Junction Behavior

Use smart junction handling.

- Wires connect at intentional endpoints.
    
- Connected intersections display junction dots.
    
- Crossing wires remain disconnected unless explicitly joined.
    
- Electrical connectivity must be represented through actual circuit nodes internally.
    

This is important because visual wire crossings must not accidentally create incorrect electrical connections.

## 9. Canvas Navigation

Support both conventional and Figma-style navigation.

Expected interactions:

- Scroll to pan.
    
- Ctrl + scroll to zoom.
    
- Middle mouse button + drag to pan.
    
- Zoom in and zoom out controls.
    
- Fit-to-screen.
    
- Reset view.
    
- Customizable keyboard shortcuts.
    

Users should be able to navigate large circuit diagrams without difficulty.

## 10. Real-Time Visual Validation

Real-time circuit validation is a core feature, not an optional setting.

Circuit Checker should continuously inspect the circuit structure as users place, move, connect or edit components.

### Expected validation conditions

- Unconnected component terminals.
    
- Floating nodes.
    
- Invalid connections.
    
- Missing reference ground where required.
    
- Incomplete circuit configurations.
    
- Potentially invalid analysis configurations.
    

### Visual feedback

|Condition|Visual indication|
|---|---|
|Unconnected terminal|Orange warning|
|Floating node|Warning highlight|
|Invalid connection|Red highlight|
|Missing reference ground|Contextual warning|
|Valid connection|Normal wire appearance|
|Successfully validated circuit|Green status indicator|

### Two validation stages

**Live validation**

- Runs while the user builds the circuit.
    
- Updates when components or connections change.
    
- Displays warnings without interrupting the workflow.
    

**Pre-analysis validation**

- Performs a complete structural check before numerical analysis or simulation.
    
- Identifies blocking errors and relevant warnings.
    
- Explains why an analysis cannot proceed when necessary.
    

Important: A warning does not automatically mean the circuit is mathematically invalid. For example, an intentionally open circuit can be a valid configuration. Validation must distinguish warnings from actual errors.

## 11. Editing and Productivity Features

The circuit editor should provide a professional editing experience.

Expected features:

- Undo and redo.
    
- Multi-component selection.
    
- Copy and paste.
    
- Duplicate components.
    
- Delete components and wires.
    
- Multi-select using Ctrl + Click.
    
- Box selection by dragging across the canvas.
    
- Component rotation.
    
- Wire editing.
    
- Keyboard shortcuts.
    

These operations should update the circuit model and trigger appropriate validation.

## 12. Bottom Panel — Analysis and Results

The bottom panel will be docked beneath the circuit canvas.

It should be:

- Vertically resizable.
    
- Collapsible.
    
- Expandable when detailed results are needed.
    
- Consistent with the overall visual language.
    

It should function as a detailed engineering analysis report rather than simply displaying numerical answers.

### 12.1 Overview

- Analysis type.
    
- Execution status.
    
- Circuit summary.
    
- Important calculated values.
    
- Key voltage, current and power results.
    

### 12.2 Calculations

- Mathematical method used.
    
- Relevant equations.
    
- Substitution of circuit values.
    
- Step-by-step calculations.
    
- Final answers with appropriate units.
    

Users should be able to expand individual results to inspect their derivations.

### 12.3 Measurements

- Node voltages.
    
- Branch currents.
    
- Component voltage drops.
    
- Component power.
    
- Other relevant circuit measurements.
    

### 12.4 Waveforms

- Interactive voltage and current graphs.
    
- Time-domain responses.
    
- Frequency responses.
    
- Graph cursors.
    
- Measurement points where applicable.
    

### 12.5 Verification

- KCL consistency.
    
- KVL consistency.
    
- Power balance.
    
- Numerical error and tolerance checks.
    
- Comparison between calculated and simulated results.
    

### 12.6 Logs

- Simulation execution details.
    
- Progress information.
    
- Warnings.
    
- Errors.
    
- Diagnostic messages.
    

The results must be descriptive. Users should understand what was calculated, which method was used and how the result was obtained.

Clicking a calculated value should allow users to inspect its derivation.

## 13. Typography

Use two complementary typefaces.

**Inter**

- Main interface typography.
    
- Headings.
    
- Buttons.
    
- Labels.
    
- Navigation.
    
- Descriptions.
    

**JetBrains Mono**

- Mathematical equations.
    
- Numerical values.
    
- Component parameters.
    
- Measurements.
    
- Technical outputs.
    

This separation will provide a polished interface while making mathematical information easy to read.

## 14. Color Palette

### Dark Theme

|Purpose|Color|
|---|---|
|Main Background|`#17191D`|
|Surface|`#202329`|
|Elevated Surface|`#292E36`|
|Borders|`#353B45`|
|Primary Text|`#F1F3F5`|
|Secondary Text|`#A5ABB5`|
|Muted Text|`#747C88`|
|Primary Accent|`#4C8DFF`|
|Success|`#35C98A`|
|Danger|`#F06464`|
|Warning|`#E8AD55`|

### Light Theme

The light theme should use:

- White main surfaces.
    
- Soft grey panels.
    
- Dark primary typography.
    
- Muted secondary typography.
    
- The same blue primary accent.
    
- Consistent success, danger and warning semantics.
    

Both themes should preserve the same component styling, spacing and visual hierarchy.

## 15. Buttons and Input Controls

Proposed standard dimensions:

|Element|Specification|
|---|---|
|Button Height|34–36 px|
|Horizontal Padding|12–16 px|
|Button Border Radius|6 px|
|Button Font|13 px Inter Medium|
|Icon Size|16 px|
|Icon-to-Text Gap|8 px|
|Input Height|36 px|
|Input Border Radius|6 px|

Controls should have clear hover, active, focus, disabled and loading states.

The dimensions are initial design tokens and can be refined during implementation.

## 16. Responsive Design

The application should primarily be designed for desktop engineering workflows, but should adapt to smaller screens.

Responsive behavior should include:

- Floating panels adjusting their dimensions.
    
- Component library collapsing when space is limited.
    
- Bottom analysis panel remaining accessible.
    
- Floating tools avoiding important canvas content.
    
- Toolbars adapting to available width.
    
- Touch-friendly controls where applicable.
    

The circuit canvas should remain the priority across screen sizes.

## 17. Core Design Principles

- The circuit canvas remains the main focus.
    
- Avoid permanent right-side panels.
    
- Use responsive floating contextual interfaces.
    
- Maintain a consistent rounded-rectangle design language.
    
- Separate circuit construction from analysis selection.
    
- Provide both drag-and-drop and click-to-place interactions.
    
- Provide both click-to-connect and drag-to-connect wiring.
    
- Use smart electrical junctions.
    
- Implement real-time circuit validation.
    
- Provide complete editing and productivity features.
    
- Make numerical results descriptive and inspectable.
    
- Maintain equal design quality in both themes.
    
- Prioritize engineering accuracy over decorative appearance.
    

---

## Final Design Direction

**Figma-inspired visual quality + CircuitLab-inspired engineering functionality + responsive floating interfaces + a distinct Circuit Checker identity.**

The frontend should feel like a modern, complete engineering workspace rather than a generic web application.

**Status: Frontend design planning completed. Ready to move into core functionality and system architecture.**