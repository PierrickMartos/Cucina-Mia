import { springProgress } from "@/lib/spring"

// Reference values: x'' + 30x' + 400(x - 1) = 0 from rest. Damping ratio 0.75, so the overshoot is exp(-0.75π / √(1 - 0.75²))
describe("springProgress", () => {
  it("starts at rest, goes 2.8 % too far after 237 ms, then settles", () => {
    expect(springProgress(0)).toBe(0)
    expect(springProgress(1)).toBeLessThan(0.001)
    expect(springProgress(237.5)).toBeCloseTo(1.0284, 4)
    expect(springProgress(640)).toBeCloseTo(1, 3)
  })
})
