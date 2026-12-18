import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {expect, test} from 'vitest';

const require = createRequire(import.meta.url);

test('the voice-paced strip evens out travel without losing the reading position', () => {
  const env = {...process.env};
  delete env.ELECTRON_RUN_AS_NODE;
  const output = execFileSync(require('electron'), [resolve('tests/fixtures/pace-strip-native.cjs')], {
    encoding: 'utf8', windowsHide: true, timeout: 15_000, env,
  });
  const result = JSON.parse(output.trim());
  expect(result.forward).toBe(true);
  expect(result.fast / result.slow).toBeLessThan(3);
  expect(result.markedSpeedRatio).toBeLessThan(1.75);
  expect(result.start).toBeCloseTo(result.firstCenter, 2);
  expect(result.end).toBeCloseTo(result.lastCenter, 2);
  expect(result.stoppedAtEnd).toBe(true);
  expect(result.jump).toBeCloseTo(result.jumpCenter, 2);
  expect(result.stoppedAtPause).toBe(true);
  expect(result.paused).toBeCloseTo(result.beforePause, 2);
  expect(result.resumed).toBeCloseTo(result.paused, 2);
  expect(result.reducedMotion).toBeCloseTo(result.jumpCenter, 2);
  expect(result.wrappedLines).toBe(2);
  expect(result.wrappedWordOffset).toBeCloseTo(0, 1);
  expect(result.upcomingVisible).toBe(true);
  expect(result.paragraphOffset).toBeCloseTo(0, 1);
  expect(result.correctionStart).toBeCloseTo(result.beforeCorrection, 2);
  expect(result.correctionMiddle).toBeGreaterThan(result.correctionStart);
  expect(result.correctionMiddle).toBeLessThan(result.correctionEnd);
  expect(result.correctionOffset).toBeCloseTo(0, 1);
  expect(result.stoppedAfterCorrection).toBe(true);
  expect(result.manualOffset).toBeCloseTo(0, 1);
  expect(result.stoppedAfterManualJump).toBe(true);
  expect(result.reducedCorrectionOffset).toBeCloseTo(0, 1);
  expect(result.stoppedWithReducedMotion).toBe(true);
  expect(result.stoppedWhenHidden).toBe(true);
}, 20_000);
