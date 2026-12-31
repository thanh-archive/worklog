import { describe, expect, it } from "vitest";
import { isPhoneOrTablet } from "./viewport";

const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15";

describe("Worklog only runs on a computer", () => {
  it("refuses phones and tablets", () => {
    expect(isPhoneOrTablet("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Mobile/15E148 Safari/604.1", 5)).toBe(true);
    expect(isPhoneOrTablet("Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/140.0 Mobile Safari/537.36", 5)).toBe(true);
    expect(isPhoneOrTablet("Mozilla/5.0 (Linux; Android 15; SM-X910) Chrome/140.0 Safari/537.36", 5)).toBe(true);
    expect(isPhoneOrTablet(MAC, 5)).toBe(true); // an iPad says it's a Mac, but has a touch screen
  });
  it("allows computers, touch-screen laptops too", () => {
    expect(isPhoneOrTablet(MAC, 0)).toBe(false);
    expect(isPhoneOrTablet("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36", 10)).toBe(false);
    expect(isPhoneOrTablet("Mozilla/5.0 (X11; CrOS x86_64 16000.0.0) Chrome/140.0 Safari/537.36", 10)).toBe(false);
  });
});
