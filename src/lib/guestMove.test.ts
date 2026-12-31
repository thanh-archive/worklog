import { describe, expect, it } from "vitest";
import type { Project } from "../data";
import { countWords, planMove } from "./guestMove";

const p = (id: string, name: string, finishedAt: number | null = null): Project => ({ id, name, createdAt: 1, finishedAt });
const many = (n: number) => Array.from({ length: n }, (_, i) => p(`a${i}`, `Account ${i}`));

describe("copying projects into an account on sign-in", () => {
  it("a project with the same name joins the account's one", () => {
    const plan = planMove([p("g1", " thesis"), p("g2", "Guitar")], [p("a1", "Thesis")], 10);
    expect(Object.fromEntries(plan.projectIds)).toEqual({ g1: "a1", g2: "g2" });
    expect(plan.add.map((x) => x.id)).toEqual(["g2"]);
    expect(plan.over).toBe(0);
  });
  it("9 in the account + 3 here = finish 2", () => {
    expect(planMove([p("g1", "A"), p("g2", "B"), p("g3", "C")], many(9), 10).over).toBe(2);
  });
  it("same names and finished projects don't count toward the limit", () => {
    expect(planMove([p("g1", "Account 0"), p("g2", "Old", 5)], many(10), 10).over).toBe(0);
  });
  it("an active project never joins a finished one", () => {
    const plan = planMove([p("g1", "Thesis")], [p("a1", "Thesis", 5)], 10);
    expect(plan.projectIds.get("g1")).toBe("g1");
  });
  it("trying again after half was copied adds nothing twice", () => {
    const plan = planMove([p("g1", "Guitar")], [p("g1", "Guitar"), ...many(9)], 10);
    expect(plan.add).toEqual([]);
    expect(plan.over).toBe(0);
  });
  it("says what was copied", () => {
    expect(countWords(2, 1)).toBe("2 projects and 1 session");
    expect(countWords(1, 0)).toBe("1 project");
  });
});
