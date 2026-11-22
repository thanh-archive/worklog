// Fake data for the Track screen. No backend yet; nothing is saved.
// Wording comes from design/Track-Goal.html and design/Track-Running.html.

export type Project = {
  id: string;
  name: string;
};

// A finished session from earlier today, shown in the "Today" list.
export type TodaySession = {
  id: string;
  projectName: string;
  seconds: number;
};

export const currentProject: Project = {
  id: "p-thesis",
  name: "Thesis — Chapter 3",
};

export const defaultGoal = "Draft section 3.2 — the methods paragraph";

export const earlierToday: TodaySession[] = [
  { id: "s1", projectName: "Japanese N3 prep", seconds: 45 * 60 },
  { id: "s2", projectName: "Thesis — Chapter 3", seconds: 50 * 60 },
];

export const PALETTE_COUNT = 10;
