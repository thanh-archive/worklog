// Tests for sorting sessions into kinds of work (classify.ts).
import { describe, expect, it, vi } from "vitest";
import { classify, readWorkType, sessionText } from "./classify";

describe("classify", () => {
  it("asks Claude with the goal and output, and keeps a valid kind", async () => {
    const ask = vi.fn(async () => '{"work_type":"writing"}');
    expect(await classify("Draft chapter 3", "Intro done", ask)).toBe("writing");
    expect(ask.mock.calls[0][1]).toBe("Goal: Draft chapter 3\nWhat they produced: Intro done");
  });

  it("doesn't ask when there's nothing to go on", async () => {
    const ask = vi.fn(async () => '{"work_type":"admin"}');
    expect(await classify(null, "  ", ask)).toBeNull();
    expect(ask).not.toHaveBeenCalled();
    expect(sessionText("Plan", null)).toBe("Goal: Plan\nWhat they produced: (none)");
  });

  it("ignores answers that aren't one of the six kinds", () => {
    expect(readWorkType('{"work_type":"cooking"}')).toBeNull();
    expect(readWorkType("not json")).toBeNull();
    expect(readWorkType('{"work_type":"building"}')).toBe("building");
  });
});
