// Guardrails for the AI step (plan.ts): what we keep from the AI's answer.
import { describe, expect, it } from "vitest";
import { buildPlan, fingerprint, stripLinks, type AiItem, type LiveQuestion } from "./plan";

const live: LiveQuestion[] = [
  { id: "q1", text: "What is a moat?", topic: "VC" },
  { id: "q2", text: "How do index funds work?", topic: "Finance" },
  { id: "q3", text: "Why do startups fail?", topic: "VC" },
];
const item = (action: string, id: string | null, text: string | null = null, topic: string | null = null): AiItem =>
  ({ action, id, text, topic });

describe("no deletes", () => {
  it("drops a 'delete' instruction: the question stays", () => {
    const plan = buildPlan(live, [item("delete", "q1")]);
    expect(plan).toMatchObject({ adds: [], updates: [], archives: [], ignored: 1 });
  });

  it("drops any action it doesn't know", () => {
    const plan = buildPlan(live, [item("remove", "q1"), item("purge", "q2"), item("", "q3")]);
    expect(plan.archives).toEqual([]);
    expect(plan.ignored).toBe(3);
  });

  it("a question the AI forgot to mention is kept, not archived", () => {
    const plan = buildPlan(live, [item("keep", "q1")]); // nothing about q2, q3
    expect(plan.archives).toEqual([]);
  });

  it("removing a question means archiving it", () => {
    expect(buildPlan(live, [item("archive", "q2")]).archives).toEqual(["q2"]);
  });
});

describe("only the person's own live questions", () => {
  it("ignores update / archive for ids it doesn't know", () => {
    const plan = buildPlan(live, [item("archive", "someone-else"), item("update", "nope", "x", "y"), item("archive", null)]);
    expect(plan).toMatchObject({ updates: [], archives: [], ignored: 3 });
  });

  it("one instruction per question: a second one is ignored", () => {
    const plan = buildPlan(live, [item("keep", "q1"), item("archive", "q1")]);
    expect(plan.archives).toEqual([]);
    expect(plan.ignored).toBe(1);
  });
});

describe("updates and adds", () => {
  it("rewording is an update, with the new text and topic", () => {
    const plan = buildPlan(live, [item("update", "q1", "What makes a moat durable?", "Strategy")]);
    expect(plan.updates).toEqual([{ id: "q1", text: "What makes a moat durable?", topic: "Strategy" }]);
  });

  it("an 'update' that changes nothing isn't sent", () => {
    expect(buildPlan(live, [item("update", "q1", "What is a moat?", "VC")]).updates).toEqual([]);
  });

  it("an update with empty text is ignored (it would wipe the question)", () => {
    const plan = buildPlan(live, [item("update", "q1", "   ", "VC")]);
    expect(plan.updates).toEqual([]);
    expect(plan.ignored).toBe(1);
  });

  it("adds new questions, skipping duplicates and ones that already exist", () => {
    const plan = buildPlan(live, [
      item("add", null, "What is a flywheel?", "Strategy"),
      item("add", null, "what is a FLYWHEEL?", "Strategy"),
      item("add", null, "What is a moat?", "VC"),
      item("add", null, "", "VC"),
    ]);
    expect(plan.adds).toEqual([{ text: "What is a flywheel?", topic: "Strategy" }]);
    expect(plan.ignored).toBe(3);
  });

  it("tidies whitespace and caps very long text", () => {
    const plan = buildPlan([], [item("add", null, `  Two\n  lines ${"x".repeat(900)}`, " Topic ")]);
    expect(plan.adds[0].text.startsWith("Two lines x")).toBe(true);
    expect(plan.adds[0].text).toHaveLength(500);
    expect(plan.adds[0].topic).toBe("Topic");
  });
});

describe("archive share (the database stops above 30%)", () => {
  it("is archives ÷ live questions", () => {
    expect(buildPlan(live, [item("archive", "q1")]).archiveShare).toBeCloseTo(1 / 3);
  });

  it("is 0 when there are no live questions yet", () => {
    expect(buildPlan([], [item("add", null, "First?", "T")]).archiveShare).toBe(0);
  });
});

describe("links are ignored (v1)", () => {
  it("keeps link text, drops addresses and embeds", () => {
    const note = [
      "## VC",
      "- What is a [moat](https://example.com/moat)?",
      "- See [[Porter's Five Forces|five forces]] and [[Network effects#Two-sided]]",
      "- Read <https://example.com/x> and https://example.com/y later",
      "![chart](img.png) ![[diagram.png]]",
    ].join("\n");
    expect(stripLinks(note)).toBe(
      ["## VC", "- What is a moat?", "- See five forces and Network effects", "- Read  and  later", ""].join("\n"),
    );
  });
});

describe("fingerprint", () => {
  it("is the same for the same note and changes when the note does", async () => {
    expect(await fingerprint("a")).toBe(await fingerprint("a"));
    expect(await fingerprint("a")).not.toBe(await fingerprint("a "));
    expect(await fingerprint("")).toMatch(/^[0-9a-f]{64}$/);
  });
});
