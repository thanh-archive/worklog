// Tests for counting finished parts of a review as it streams (parts.ts).
import { describe, expect, it } from "vitest";
import { countParts, partCounter } from "./parts";

const FULL = JSON.stringify({
  headline: "A steady week.",
  summary: "Mornings carried it.",
  made: "A draft of 3.2.",
  patterns: [{ title: "Mornings work.", body: "Usually." }, { title: "Big days cost.", body: "The next is quiet." }, { title: "Free time idles.", body: "A third used." }],
  try: "Test Thursday, 9 to 11:30am.",
});

describe("countParts", () => {
  it("counts a part only once its text is closed", () => {
    expect(countParts("")).toBe(0);
    expect(countParts('{"headline":"A ste')).toBe(0);
    expect(countParts('{"headline":"A steady week.","summary":"Morn')).toBe(1);
    expect(countParts('{"headline":"A steady \\"good\\" week."')).toBe(1); // escaped quotes don't close it
    expect(countParts(FULL)).toBe(7);
  });

  it("a pattern counts when both its title and body are done", () => {
    const upTo = (marker: string) => FULL.slice(0, FULL.indexOf(marker));
    expect(countParts(upTo('"patterns"'))).toBe(3);
    expect(countParts(upTo("Usually."))).toBe(3); // title done, body not started
    expect(countParts(upTo('"title":"Big'))).toBe(4);
    expect(countParts(upTo('"try"'))).toBe(6);
  });

  it("ignores what isn't the review", () => {
    expect(countParts("not json")).toBe(0);
    expect(countParts("[1,2]")).toBe(0);
    expect(countParts('{"headline":"","summary":" "}')).toBe(0);
    const four = JSON.stringify({ patterns: [1, 2, 3, 4].map((i) => ({ title: `T${i}`, body: "B" })) });
    expect(countParts(four)).toBe(3);
  });
});

describe("partCounter", () => {
  it("reports each change once, as text arrives in pieces", () => {
    const seen: number[] = [];
    const feed = partCounter((n) => seen.push(n));
    for (let i = 1; i <= FULL.length; i += 7) feed(FULL.slice(0, i));
    feed(FULL);
    expect(seen).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});
