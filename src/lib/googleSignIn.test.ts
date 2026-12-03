import { describe, expect, it } from "vitest";
import { makeNonce, sha256Hex } from "./googleSignIn";

describe("sha256Hex", () => {
  it("matches the known SHA-256 of 'abc'", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("makeNonce", () => {
  it("returns the raw nonce and its hash", async () => {
    const { raw, hashed } = await makeNonce();
    expect(raw.length).toBeGreaterThanOrEqual(40);
    expect(hashed).toBe(await sha256Hex(raw));
  });

  it("is different every time", async () => {
    const [a, b] = await Promise.all([makeNonce(), makeNonce()]);
    expect(a.raw).not.toBe(b.raw);
  });
});
