import React, { createContext, useContext, useEffect, useState } from "react";
import { ThemeMode } from "../types/workspace";

interface ThemeContextType {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: (e?: React.MouseEvent<HTMLElement> | MouseEvent) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

const THEME_STORAGE_KEY = "circuit-checker-theme";

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    // Read from DOM attribute set by index.html inline script or localStorage
    if (typeof window !== "undefined") {
      const currentAttr = document.documentElement.getAttribute("data-theme") as ThemeMode | null;
      if (currentAttr === "dark" || currentAttr === "light") {
        return currentAttr;
      }
      try {
        const saved = localStorage.getItem(THEME_STORAGE_KEY);
        if (saved === "light" || saved === "dark") {
          return saved;
        }
      } catch {
        // fallback to dark
      }
    }
    return "dark";
  });

  const setTheme = (newTheme: ThemeMode) => {
    setThemeState(newTheme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, newTheme);
    } catch {
      // ignore storage write errors
    }
    document.documentElement.setAttribute("data-theme", newTheme);
  };

  const toggleTheme = (e?: React.MouseEvent<HTMLElement> | MouseEvent) => {
    const nextTheme: ThemeMode = theme === "dark" ? "light" : "dark";

    // Check if View Transitions API is supported and user doesn't prefer reduced motion
    const docWithViewTransition = document as unknown as {
      startViewTransition?: (callback: () => void) => { ready: Promise<void> };
    };

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (!docWithViewTransition.startViewTransition || prefersReducedMotion) {
      setTheme(nextTheme);
      return;
    }

    // Determine circular animation origin coordinates
    let x = window.innerWidth - 30;
    let y = 26;
    if (e && typeof e.clientX === "number" && typeof e.clientY === "number") {
      x = e.clientX;
      y = e.clientY;
    }

    // Radius required to cover all 4 screen corners from (x, y)
    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    const transition = docWithViewTransition.startViewTransition(() => {
      setTheme(nextTheme);
    });

    transition.ready.then(() => {
      document.documentElement.animate(
        {
          clipPath: [
            `circle(0px at ${x}px ${y}px)`,
            `circle(${endRadius}px at ${x}px ${y}px)`,
          ],
        },
        {
          duration: 450,
          easing: "cubic-bezier(0.4, 0, 0.2, 1)",
          pseudoElement: "::view-transition-new(root)",
        }
      );
    }).catch(() => {
      // Fallback if animation fails
      setTheme(nextTheme);
    });
  };

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = (): ThemeContextType => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
};
