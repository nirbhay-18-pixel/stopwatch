import { createContext, useContext } from "react";

export type View =
  | "dashboard"
  | "timer"
  | "sources"
  | "tasks"
  | "garden"
  | "entertainment"
  | "stats"
  | "history"
  | "heatmap"
  | "settings";

export const NavContext = createContext<{ view: View; go: (v: View) => void }>({
  view: "dashboard",
  go: () => {},
});

export const useNav = () => useContext(NavContext);
