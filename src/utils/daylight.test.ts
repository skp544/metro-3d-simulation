// node --test: IST daylight, twilight curves, and winter mist bounds stay valid all day.
import assert from "node:assert/strict";
import { test } from "node:test";
import { atmosphereAtIst, istPeriodLabel, istSecondsOfDay, unixForIstTime } from "./daylight.ts";

test("istSecondsOfDay wraps across midnight cleanly and matches 05:30 IST at Unix epoch 0", () => {
  assert.equal(istSecondsOfDay(0), 5.5 * 3600);
  assert.equal(istSecondsOfDay(-3600), 4.5 * 3600);
  assert.equal(istSecondsOfDay(86_400), 5.5 * 3600);
});

test("unixForIstTime preserves the IST day and hits exact IST clock time", () => {
  const ref = Date.UTC(2026, 11, 5, 6, 0, 0) / 1000; // 11:30 IST on 2026-12-05
  const night = unixForIstTime(ref, 23, 45);
  assert.equal(istSecondsOfDay(night), 23 * 3600 + 45 * 60);
  const morning = unixForIstTime(ref, 6, 45);
  assert.equal(istSecondsOfDay(morning), 6 * 3600 + 45 * 60);
});

test("periods, lighting intensity, and light winter mist bounds are well-behaved across 24h", () => {
  const ref = Date.UTC(2026, 11, 5, 0, 0, 0) / 1000;
  const morning = atmosphereAtIst(unixForIstTime(ref, 6, 45));
  const noon = atmosphereAtIst(unixForIstTime(ref, 12, 30));
  const evening = atmosphereAtIst(unixForIstTime(ref, 17, 30));
  const night = atmosphereAtIst(unixForIstTime(ref, 22, 30));

  assert.equal(morning.period, "Morning");
  assert.equal(noon.period, "Day");
  assert.equal(evening.period, "Evening");
  assert.equal(night.period, "Night");
  assert.equal(istPeriodLabel(23.5 * 3600), "Night");

  assert.ok(noon.nightFactor < 0.05);
  assert.ok(night.nightFactor > 0.95);
  assert.ok(noon.sunIntensity > evening.sunIntensity && evening.sunIntensity > night.sunIntensity);

  // Winter mist stays light and translucent so city & metro trains stay visible.
  for (let m = 0; m < 24 * 60; m += 30) {
    const s = atmosphereAtIst(unixForIstTime(ref, Math.floor(m / 60), m % 60));
    assert.ok(s.winterMistOpacity >= 0.05 && s.winterMistOpacity <= 0.18, `mist=${s.winterMistOpacity}`);
    assert.ok(s.fogNearScale >= 0.8 && s.fogNearScale <= 1.05);
  }
});
