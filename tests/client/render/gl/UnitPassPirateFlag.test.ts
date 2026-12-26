import { describe, expect, it, vi } from "vitest";
import { UnitPass } from "../../../../src/client/render/gl/passes/UnitPass";
import {
  UT_TRADE_SHIP,
  UT_TRAIN,
  UT_TRANSPORT,
  UT_WARSHIP,
} from "../../../../src/client/render/types";

const MAP_W = 100;
const FLAG_COL = 12;

// The real updateUnits with only the GL calls stubbed.
function drawn(unitType: string) {
  const float32 = new Float32Array(64);
  const uint8 = new Uint8Array(float32.buffer);
  const pass = Object.create(UnitPass.prototype) as UnitPass;
  Object.assign(pass, {
    gl: { bindBuffer: vi.fn(), bufferSubData: vi.fn() },
    mapW: MAP_W,
    smoothSegs: [],
    typeToAtlasCol: new Map([
      [UT_TRANSPORT, 0],
      [UT_TRADE_SHIP, 1],
      [UT_WARSHIP, 2],
    ]),
    groundBuf: { float32, uint8, buffer: {}, ensureCapacity: vi.fn() },
  });
  const unit = {
    id: 7,
    unitType,
    ownerID: 3,
    pos: 40 * MAP_W + 50,
    lastPos: 40 * MAP_W + 49,
    isActive: true,
    waitTicks: 0,
    targetUnitId: null,
  };
  pass.updateUnits(new Map([[7, unit]]) as never, 1);
  const count = (pass as unknown as { groundCount: number }).groundCount;
  return Array.from({ length: count }, (_, i) => ({
    x: float32[i * 4],
    y: float32[i * 4 + 1],
    col: uint8[i * 16 + 12],
  }));
}

describe("the pirate flag", () => {
  it.each([UT_TRANSPORT, UT_WARSHIP])(
    "flies above a %s, drawn over it",
    (type) => {
      const [ship, flag, ...rest] = drawn(type);
      expect(rest).toEqual([]);
      expect(ship).toMatchObject({ x: 50, y: 40 });
      expect(flag.col).toBe(FLAG_COL);
      expect(flag.y).toBeLessThan(ship.y);
    },
  );

  it.each([UT_TRADE_SHIP, UT_TRAIN])("is not on a %s", (type) => {
    const units = drawn(type);
    expect(units).toHaveLength(1);
    expect(units[0].col).not.toBe(FLAG_COL);
  });
});
