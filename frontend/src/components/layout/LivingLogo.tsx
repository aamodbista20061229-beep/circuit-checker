import React, { useEffect, useRef, useState } from "react";

type PulseBranch = "upper" | "lower" | null;

export const LivingLogo: React.FC = () => {
  const [activeNode, setActiveNode] = useState<number | null>(null);
  const [activeTrace, setActiveTrace] = useState<"upper" | "lower" | "bridge" | null>(null);
  const [travelPulse, setTravelPulse] = useState<PulseBranch>(null);
  const [isHovered, setIsHovered] = useState(false);
  const [hoverStep, setHoverStep] = useState<number | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);

  const ambientTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearEventTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(media.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  // Controlled randomized electrical-network micro-events
  useEffect(() => {
    if (reducedMotion || isHovered) return;

    let mounted = true;

    const scheduleNext = () => {
      const delay = Math.random() * 2200 + 2400; // 2.4s - 4.6s restrained cadence
      ambientTimerRef.current = setTimeout(() => {
        if (!mounted) return;
        const roll = Math.random();

        if (roll < 0.45) {
          // 1. Random node illumination (nodes 0..4)
          const nodeIdx = Math.floor(Math.random() * 5);
          setActiveNode(nodeIdx);
          clearEventTimerRef.current = setTimeout(() => {
            if (mounted) setActiveNode(null);
          }, 520);
        } else if (roll < 0.75) {
          // 2. Brief branch trace illumination
          const branches = ["upper", "lower", "bridge"] as const;
          const picked = branches[Math.floor(Math.random() * branches.length)];
          setActiveTrace(picked);
          clearEventTimerRef.current = setTimeout(() => {
            if (mounted) setActiveTrace(null);
          }, 460);
        } else {
          // 3. Occasional single traveling signal pulse along upper or lower branch
          const branch: PulseBranch = Math.random() < 0.5 ? "upper" : "lower";
          setTravelPulse(branch);
          setActiveTrace(branch);
          clearEventTimerRef.current = setTimeout(() => {
            if (mounted) {
              setTravelPulse(null);
              setActiveTrace(null);
            }
          }, 820);
        }

        scheduleNext();
      }, delay);
    };

    scheduleNext();

    return () => {
      mounted = false;
      if (ambientTimerRef.current) clearTimeout(ambientTimerRef.current);
      if (clearEventTimerRef.current) clearTimeout(clearEventTimerRef.current);
    };
  }, [reducedMotion, isHovered]);

  const handleMouseEnter = () => {
    setIsHovered(true);
    setActiveNode(null);
    setActiveTrace(null);
    if (reducedMotion) return;

    let step = 0;
    setHoverStep(0);
    setTravelPulse("upper");

    if (hoverIntervalRef.current) clearInterval(hoverIntervalRef.current);
    hoverIntervalRef.current = setInterval(() => {
      step += 1;
      if (step <= 4) {
        setHoverStep(step);
      } else {
        setHoverStep(null);
        setTravelPulse(null);
        if (hoverIntervalRef.current) clearInterval(hoverIntervalRef.current);
      }
    }, 95);
  };

  const handleMouseLeave = () => {
    setIsHovered(false);
    setHoverStep(null);
    setTravelPulse(null);
    if (hoverIntervalRef.current) clearInterval(hoverIntervalRef.current);
  };

  const upperBranchPath = "M 3.5 14 H 9.5 L 13 7 H 20 L 24.5 14";
  const lowerBranchPath = "M 3.5 14 H 9.5 L 13 21 H 20 L 24.5 14";
  const bridgePath = "M 16.5 7 V 21";

  const isUpperLit = activeTrace === "upper" || (isHovered && hoverStep !== null && hoverStep >= 1 && hoverStep <= 3);
  const isLowerLit = activeTrace === "lower" || (isHovered && hoverStep !== null && hoverStep >= 2 && hoverStep <= 3);
  const isBridgeLit = activeTrace === "bridge" || (isHovered && hoverStep === 2);

  const nodes = [
    { id: 0, cx: 3.5, cy: 14, r: 1.85 },  // Input terminal
    { id: 1, cx: 9.5, cy: 14, r: 2.0 },   // Split junction
    { id: 2, cx: 16.5, cy: 7, r: 1.7 },   // Upper bridge tap
    { id: 3, cx: 16.5, cy: 21, r: 1.7 },  // Lower bridge tap
    { id: 4, cx: 24.5, cy: 14, r: 1.85 }, // Output summation node
  ];

  return (
    <div
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className="flex items-center gap-2.5 group cursor-pointer select-none py-1 pr-1 rounded-md"
      aria-label="Circuit Builder"
    >
      {/* Open-frame Nodal Bridge Topology Mark */}
      <svg
        className="w-7 h-7 shrink-0 overflow-visible"
        viewBox="0 0 28 28"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {/* Base Structural Circuit Paths */}
        <path
          d={upperBranchPath}
          stroke="var(--text-primary)"
          strokeWidth="1.75"
          style={{
            opacity: isHovered ? 0.95 : 0.85,
            transition: "opacity 160ms ease",
          }}
        />
        <path
          d={lowerBranchPath}
          stroke="var(--text-primary)"
          strokeWidth="1.75"
          style={{
            opacity: isHovered ? 0.95 : 0.85,
            transition: "opacity 160ms ease",
          }}
        />
        <path
          d={bridgePath}
          stroke="var(--text-secondary)"
          strokeWidth="1.35"
          style={{
            opacity: isHovered ? 0.9 : 0.65,
            transition: "opacity 160ms ease",
          }}
        />

        {/* Illuminated Trace Overlays */}
        <path
          d={upperBranchPath}
          stroke="var(--accent-primary)"
          strokeWidth="2"
          style={{
            opacity: isUpperLit ? 0.95 : 0,
            filter: isUpperLit ? "drop-shadow(0 0 2.5px var(--accent-primary))" : "none",
            transition: "opacity 180ms ease",
          }}
        />
        <path
          d={lowerBranchPath}
          stroke="var(--accent-primary)"
          strokeWidth="2"
          style={{
            opacity: isLowerLit ? 0.95 : 0,
            filter: isLowerLit ? "drop-shadow(0 0 2.5px var(--accent-primary))" : "none",
            transition: "opacity 180ms ease",
          }}
        />
        <path
          d={bridgePath}
          stroke="var(--accent-primary)"
          strokeWidth="1.7"
          style={{
            opacity: isBridgeLit ? 0.95 : 0,
            filter: isBridgeLit ? "drop-shadow(0 0 2px var(--accent-primary))" : "none",
            transition: "opacity 180ms ease",
          }}
        />

        {/* Single Traveling Signal Pulse (Ambient or Hover) */}
        {!reducedMotion && travelPulse && (
          <circle
            r="1.45"
            fill="var(--accent-primary)"
            style={{
              filter: "drop-shadow(0 0 3px var(--accent-primary))",
            }}
          >
            <animateMotion
              path={travelPulse === "upper" ? upperBranchPath : lowerBranchPath}
              dur={isHovered ? "0.42s" : "0.78s"}
              repeatCount="1"
              fill="freeze"
            />
          </circle>
        )}

        {/* Precision Junction Solder Pads */}
        {nodes.map((node) => {
          const isLit =
            activeNode === node.id ||
            (hoverStep !== null &&
              ((hoverStep === 0 && node.id === 0) ||
                (hoverStep === 1 && node.id === 1) ||
                (hoverStep === 2 && (node.id === 2 || node.id === 3)) ||
                (hoverStep >= 3 && node.id === 4)));

          const isEndpoint = node.id === 0 || node.id === 4;

          return (
            <g key={node.id}>
              <circle
                cx={node.cx}
                cy={node.cy}
                r={isLit ? node.r + 0.65 : node.r}
                fill={isEndpoint ? "var(--bg-surface)" : isLit ? "var(--accent-primary)" : "var(--text-primary)"}
                stroke={isLit ? "var(--accent-primary)" : isEndpoint ? "var(--accent-primary)" : "none"}
                strokeWidth={isEndpoint ? "1.6" : "0"}
                style={{
                  transition: "all 160ms ease",
                  filter: isLit ? "drop-shadow(0 0 3.5px var(--accent-primary))" : "none",
                }}
              />
            </g>
          );
        })}
      </svg>

      {/* Integrated Wordmark */}
      <div className="hidden sm:flex items-baseline gap-1.5">
        <span
          className="font-semibold text-[14px] tracking-[-0.02em] leading-none"
          style={{ color: "var(--text-primary)" }}
        >
          Circuit Builder
        </span>
      </div>
    </div>
  );
};
