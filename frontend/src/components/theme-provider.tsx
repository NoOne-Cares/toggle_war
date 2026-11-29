import * as React from "react";

import { TEXT_SIZES, type TextSize } from "@/lib/appearance";

/** What the user picked. "system" follows the operating system live. */
export type ThemePreference = "light" | "dark" | "system";
/** What is actually on screen. */
type Theme = "light" | "dark";
export type { TextSize };

type ThemeProviderState = {
  /** The resolved theme currently applied ("light" or "dark"). */
  theme: Theme;
  /** The stored choice, which may be "system". */
  preference: ThemePreference;
  setTheme: (preference: ThemePreference) => void;
  toggleTheme: () => void;

  textSize: TextSize;
  setTextSize: (size: TextSize) => void;

  /** Reduce animation regardless of the OS setting. */
  reduceMotion: boolean;
  setReduceMotion: (reduce: boolean) => void;

  /** Restore theme, text size and motion to their defaults. */
  resetAppearance: () => void;
};

const THEME_KEY = "predent-theme";
const TEXT_SIZE_KEY = "predent-text-size";
const MOTION_KEY = "predent-reduce-motion";

const DARK_QUERY = "(prefers-color-scheme: dark)";

const ThemeProviderContext = React.createContext<ThemeProviderState | null>(
  null,
);

function read(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null; // storage can be blocked (private mode, embedded views)
  }
}
function write(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    /* preference simply won't persist */
  }
}

function getInitialPreference(): ThemePreference {
  if (typeof window === "undefined") return "light";
  const stored = read(THEME_KEY);
  return stored === "light" || stored === "dark" || stored === "system"
    ? stored
    : "light";
}

function getInitialTextSize(): TextSize {
  if (typeof window === "undefined") return "default";
  const stored = read(TEXT_SIZE_KEY);
  return stored === "large" || stored === "larger" ? stored : "default";
}

/** Subscribes to the OS colour scheme so "system" follows it live. */
function useSystemDark() {
  return React.useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(DARK_QUERY);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    () => window.matchMedia(DARK_QUERY).matches,
    () => false,
  );
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [preference, setPreference] =
    React.useState<ThemePreference>(getInitialPreference);
  const [textSize, setTextSizeState] =
    React.useState<TextSize>(getInitialTextSize);
  const [reduceMotion, setReduceMotionState] = React.useState<boolean>(
    () => typeof window !== "undefined" && read(MOTION_KEY) === "1",
  );

  const systemDark = useSystemDark();
  const theme: Theme =
    preference === "system" ? (systemDark ? "dark" : "light") : preference;

  React.useEffect(() => {
    document.documentElement.setAttribute(
      "data-theme",
      theme === "dark" ? "dark" : "default",
    );
  }, [theme]);

  React.useEffect(() => {
    document.documentElement.style.fontSize =
      textSize === "default" ? "" : `${TEXT_SIZES[textSize].percent}%`;
  }, [textSize]);

  React.useEffect(() => {
    if (reduceMotion)
      document.documentElement.setAttribute("data-motion", "reduce");
    else document.documentElement.removeAttribute("data-motion");
  }, [reduceMotion]);

  const setTheme = React.useCallback((next: ThemePreference) => {
    write(THEME_KEY, next);
    setPreference(next);
  }, []);

  const toggleTheme = React.useCallback(() => {
    setTheme(theme === "dark" ? "light" : "dark");
  }, [theme, setTheme]);

  const setTextSize = React.useCallback((next: TextSize) => {
    write(TEXT_SIZE_KEY, next === "default" ? null : next);
    setTextSizeState(next);
  }, []);

  const setReduceMotion = React.useCallback((next: boolean) => {
    write(MOTION_KEY, next ? "1" : null);
    setReduceMotionState(next);
  }, []);

  const resetAppearance = React.useCallback(() => {
    setTheme("light");
    setTextSize("default");
    setReduceMotion(false);
  }, [setTheme, setTextSize, setReduceMotion]);

  const value = React.useMemo(
    () => ({
      theme,
      preference,
      setTheme,
      toggleTheme,
      textSize,
      setTextSize,
      reduceMotion,
      setReduceMotion,
      resetAppearance,
    }),
    [
      theme,
      preference,
      setTheme,
      toggleTheme,
      textSize,
      setTextSize,
      reduceMotion,
      setReduceMotion,
      resetAppearance,
    ],
  );

  return (
    <ThemeProviderContext.Provider value={value}>
      {children}
    </ThemeProviderContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useTheme() {
  const context = React.useContext(ThemeProviderContext);
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
}
