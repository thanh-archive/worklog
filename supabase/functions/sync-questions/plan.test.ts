// Guardrails for the question sync (plan.ts): reading the note, and what we
// keep from the AI's answer.
import { describe, expect, it } from "vitest";
import {
  buildPlan, cleanText, cleanTopic, fingerprint, parseNote, splitLines, stripLinks, topicFor,
  type AiLine, type KnownLine, type LiveQuestion,
} from "./plan";

let ids = 0;
const newId = () => `new-${++ids}`;
const line = (n: number, action: AiLine["action"], extra: Partial<AiLine> = {}): AiLine =>
  ({ n, action, text: null, question_id: null, same_as_line: null, ...extra });

describe("reading the note", () => {
  it("keeps each line with the heading it sits under", () => {
    const note = "## VC\n- What is a moat?\n\n## Finance\n- How do index funds work?\n";
    expect(parseNote(note)).toEqual([
      { key: "- What is a moat?", source: "- What is a moat?", heading: "VC" },
      { key: "- How do index funds work?", source: "- How do index funds work?", heading: "Finance" },
    ]);
  });

  it("skips front matter, headings, blank lines, code blocks and dividers", () => {
    const note = "---\ntags: [inbox]\n---\n# Top\n\n```\nnot a question\n```\n---\n- A real line\n";
    expect(parseNote(note).map((l) => l.source)).toEqual(["- A real line"]);
  });

  it("keeps a repeated line once, ignoring spacing", () => {
    expect(parseNote("- Same  line\n-   Same line\n").map((l) => l.key)).toEqual(["- Same line"]);
  });
});

describe("[[link]] headings", () => {
  const note = [
    "[[Finance]]",
    "- How do index funds work?",
    "- [[Quantitative Easing]]",
    "[[History/ Social Science]]",
    "- Why did Rome fall?",
    "[[Lonely link]]",
    "Some text after it, not a bullet",
  ].join("\n");

  it("a line that is only a [[link]], followed by bullets, is the heading for those bullets", () => {
    expect(parseNote(note).map((l) => [l.source, l.heading])).toEqual([
      ["- How do index funds work?", "[[Finance]]"],
      ["- [[Quantitative Easing]]", "[[Finance]]"],
      ["- Why did Rome fall?", "[[History/ Social Science]]"],
      ["[[Lonely link]]", "[[History/ Social Science]]"],
      ["Some text after it, not a bullet", "[[History/ Social Science]]"],
    ]);
  });

  it("a bullet that is only a [[link]] stays a question line, not a heading", () => {
    expect(parseNote(note).some((l) => l.source === "- [[Quantitative Easing]]")).toBe(true);
  });

  it("the topic is the link's text without [[ ]]", () => {
    expect(topicFor("[[History/ Social Science]]")).toBe("History/ Social Science");
    expect(topicFor("[[Venture capital|VC]]")).toBe("VC");
    expect(topicFor("## 💰 money stuff:")).toBe("money stuff");
    expect(topicFor("")).toBe("General");
  });

  it("the one-time re-run: every question moves to its heading's topic; its text stays", () => {
    // Before: the headings weren't recognised, so every line sat under "" (General).
    const live: LiveQuestion[] = [
      { id: "q1", text: "How do index funds work?", topic: "General" },
      { id: "q2", text: "Why did the Roman Empire fall?", topic: "General" },
    ];
    const known: KnownLine[] = [
      { source_key: "- How do index funds work?", source_text: "- How do index funds work?", source_heading: "", question_id: "q1" },
      { source_key: "- Why did Rome fall?", source_text: "- Why did Rome fall?", source_heading: "", question_id: "q2" },
      { source_key: "[[Finance]]", source_text: "[[Finance]]", source_heading: "", question_id: null }, // was skipped
    ];
    const split = splitLines(parseNote("[[Finance]]\n- How do index funds work?\n[[History]]\n- Why did Rome fall?\n"), known, live);
    expect(split.fresh).toEqual([]); // nothing for the AI
    const plan = buildPlan(split, { lines: [] }, newId);
    expect(plan.updates).toEqual([
      { id: "q1", text: "How do index funds work?", topic: "Finance", source_text: "- How do index funds work?" },
      { id: "q2", text: "Why did the Roman Empire fall?", topic: "History", source_text: "- Why did Rome fall?" },
    ]);
    expect(plan.removedKeys).toEqual(["[[Finance]]"]); // the heading line isn't a line any more
    expect(plan.archives).toEqual([]);
  });

  it("topics stay in line even when the heading didn't change", () => {
    const live: LiveQuestion[] = [{ id: "q1", text: "A?", topic: "Old name" }];
    const known: KnownLine[] = [{ source_key: "- a", source_text: "- a", source_heading: "[[Finance]]", question_id: "q1" }];
    const plan = buildPlan(splitLines(parseNote("[[Finance]]\n- a\n"), known, live), { lines: [] }, newId);
    expect(plan.updates).toEqual([{ id: "q1", text: "A?", topic: "Finance", source_text: "- a" }]);
  });
});

describe("no deletes", () => {
  const live: LiveQuestion[] = [
    { id: "q1", text: "What is a moat?", topic: "VC" },
    { id: "q2", text: "How do index funds work?", topic: "Finance" },
  ];
  const known: KnownLine[] = [
    { source_key: "- moat?", source_text: "- moat?", source_heading: "VC", question_id: "q1" },
    { source_key: "- index funds", source_text: "- index funds", source_heading: "Finance", question_id: "q2" },
  ];

  it("a question is archived only when none of its lines are left", () => {
    const split = splitLines(parseNote("## VC\n- moat?\n"), known, live);
    const plan = buildPlan(split, { lines: [] }, newId);
    expect(plan.archives).toEqual(["q2"]);
    expect(plan.removedKeys).toEqual(["- index funds"]);
  });

  it("the AI can't archive: there's no such answer, and unknown ids are ignored", () => {
    const split = splitLines(parseNote("## VC\n- moat?\n## Finance\n- index funds\n- new line\n"), known, live);
    const plan = buildPlan(split, { lines: [line(0, "duplicate", { question_id: "someone-else" })] }, newId);
    expect(plan.archives).toEqual([]);
    expect(plan.retryLater).toBe(1);
  });

  it("an edited line takes over its old question instead of archiving it", () => {
    const split = splitLines(parseNote("## VC\n- moat?\n## Finance\n- how index funds work\n"), known, live);
    expect(split.orphans.map((q) => q.id)).toEqual(["q2"]);
    const plan = buildPlan(split, {
      lines: [line(0, "question", { text: "How do index funds work?", question_id: "q2" })],
    }, newId);
    expect(plan.archives).toEqual([]);
    expect(plan.added).toEqual([]);
    expect(plan.lines).toContainEqual({ source_key: "- how index funds work", source_text: "- how index funds work", source_heading: "Finance", question_id: "q2" });
  });
});

describe("an unchanged line keeps its clean text", () => {
  const note = "## VC\n- whats a moat?? my dad says its about brands\n## Finance\n- index funds how\n";
  const live: LiveQuestion[] = [
    { id: "q1", text: "What is an economic moat?", topic: "VC" },
    { id: "q2", text: "How do index funds work?", topic: "Finance" },
  ];
  // What the sync remembers after the first run of that note.
  const known: KnownLine[] = [
    { source_key: "- whats a moat?? my dad says its about brands", source_text: "- whats a moat?? my dad says its about brands", source_heading: "VC", question_id: "q1" },
    { source_key: "- index funds how", source_text: "- index funds how", source_heading: "Finance", question_id: "q2" },
  ];

  it("the same note again: nothing goes to the AI and nothing changes", () => {
    const split = splitLines(parseNote(note), known, live);
    expect(split.fresh).toEqual([]);
    const plan = buildPlan(split, { lines: [] }, newId);
    expect(plan).toMatchObject({ added: [], updates: [], archives: [], lines: [], removedKeys: [], retryLater: 0 });
  });

  it("only the edited line goes to the AI; the other keeps its text", () => {
    const edited = note.replace("index funds how", "index funds: how do they work");
    const split = splitLines(parseNote(edited), known, live);
    expect(split.fresh.map((l) => l.source)).toEqual(["- index funds: how do they work"]);
    expect(split.unchanged.map((u) => u.known.question_id)).toEqual(["q1"]);
  });

  it("the AI can't change an unchanged line, even if its answer tries", () => {
    const edited = note.replace("index funds how", "index funds: how do they work");
    const split = splitLines(parseNote(edited), known, live);
    const plan = buildPlan(split, {
      lines: [
        line(0, "question", { text: "How do index funds work?", question_id: "q2" }),
        // Answers for lines it wasn't given, or for q1, are ignored.
        line(1, "question", { text: "Rewritten moat question?", question_id: "q1" }),
        line(5, "skip"),
      ],
    }, newId);
    expect(plan.updates.find((u) => u.id === "q1")).toBeUndefined();
    expect(plan.lines.some((l) => l.question_id === "q1")).toBe(false);
  });

  it("a spacing-only change counts as unchanged: the text stays, the source line is updated", () => {
    const spaced = note.replace("- index funds how", "-   index funds   how  ");
    const split = splitLines(parseNote(spaced), known, live);
    expect(split.fresh).toEqual([]);
    const plan = buildPlan(split, { lines: [] }, newId);
    expect(plan.updates).toEqual([]);
    expect(plan.lines).toEqual([{ source_key: "- index funds how", source_text: "-   index funds   how", source_heading: "Finance", question_id: "q2" }]);
  });

  it("a line moved under another heading keeps its text; only the topic follows", () => {
    const moved = "## VC\n- whats a moat?? my dad says its about brands\n## Investing\n- index funds how\n";
    const split = splitLines(parseNote(moved), known, live);
    expect(split.fresh).toEqual([]);
    const plan = buildPlan(split, { lines: [] }, newId);
    expect(plan.updates).toEqual([{ id: "q2", text: "How do index funds work?", topic: "Investing", source_text: "- index funds how" }]);
  });

  it("a one-letter edit is an edit: it goes to the AI", () => {
    const typo = note.replace("index funds how", "index fund how");
    expect(splitLines(parseNote(typo), known, live).fresh.map((l) => l.source)).toEqual(["- index fund how"]);
  });

  it("first sync, then the same note: the second sync sends nothing", () => {
    const first = splitLines(parseNote(note), [], []);
    const plan = buildPlan(first, {
      lines: [line(0, "question", { text: "What is an economic moat?" }), line(1, "question", { text: "How do index funds work?" })],
    }, newId);
    const nowLive = plan.added.map(({ id, text, topic }) => ({ id, text, topic }));
    const second = splitLines(parseNote(note), plan.lines, nowLive);
    expect(second.fresh).toEqual([]);
    expect(buildPlan(second, { lines: [] }, newId)).toMatchObject({ added: [], updates: [], archives: [] });
  });
});

describe("new lines", () => {
  it("a clean question is added with its source line and the tidied heading as topic", () => {
    const split = splitLines(parseNote("## [[VC stuff]]:\n- whats a moat??\n"), [], []);
    const plan = buildPlan(split, {
      headings: [{ heading: "[[VC stuff]]:", topic: "Venture capital" }],
      lines: [line(0, "question", { text: "What is an economic moat?" })],
    }, newId);
    expect(plan.added).toEqual([{ id: plan.added[0].id, text: "What is an economic moat?", topic: "VC stuff", source_text: "- whats a moat??" }]);
  });

  it("skipped lines are remembered as skipped, so they aren't sent again", () => {
    const split = splitLines(parseNote("- buy milk\n"), [], []);
    const plan = buildPlan(split, { lines: [line(0, "skip")] }, newId);
    expect(plan.added).toEqual([]);
    expect(plan.lines).toEqual([{ source_key: "- buy milk", source_text: "- buy milk", source_heading: "", question_id: null }]);
  });

  it("near-duplicates across sections become one question", () => {
    const split = splitLines(parseNote("## VC\n- what's a moat\n## Strategy\n- moats, what are they?\n"), [], []);
    const plan = buildPlan(split, {
      lines: [line(0, "question", { text: "What is a moat?" }), line(1, "duplicate", { same_as_line: 0 })],
    }, newId);
    expect(plan.added).toHaveLength(1);
    expect(plan.lines.map((l) => l.question_id)).toEqual([plan.added[0].id, plan.added[0].id]);
  });

  it("the same clean text twice is one question", () => {
    const split = splitLines(parseNote("- a\n- b\n"), [], []);
    const plan = buildPlan(split, {
      lines: [line(0, "question", { text: "What is a moat?" }), line(1, "question", { text: "what is a moat?" })],
    }, newId);
    expect(plan.added).toHaveLength(1);
  });

  it("a line the AI didn't answer for is tried again next sync", () => {
    const split = splitLines(parseNote("- a\n- b\n"), [], []);
    const plan = buildPlan(split, { lines: [line(0, "skip")] }, newId);
    expect(plan.retryLater).toBe(1);
    expect(plan.lines.map((l) => l.source_key)).toEqual(["- a"]);
  });
});

describe("tidying", () => {
  it("clean text has no links, [[ ]] or extra spacing, and isn't too long", () => {
    expect(cleanText("What is a [[moat]]?  See https://example.com")).toBe("What is a moat? See");
    expect(cleanText("x".repeat(300))).toHaveLength(200);
  });

  it("a heading becomes a topic without #, links or a trailing colon", () => {
    expect(cleanTopic("## [[Venture capital|VC]]:")).toBe("VC");
  });

  it("links keep their words and lose their addresses", () => {
    expect(stripLinks("[moat](https://x.y) [[A|B]] [[C#D]] <https://z> https://w ![i](j)")).toBe("moat B C");
  });
});

describe("fingerprint", () => {
  it("is the same for the same note and changes when the note does", async () => {
    expect(await fingerprint("a")).toBe(await fingerprint("a"));
    expect(await fingerprint("a")).not.toBe(await fingerprint("a "));
    expect(await fingerprint("")).toMatch(/^[0-9a-f]{64}$/);
  });
});
