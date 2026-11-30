import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatCoordinates,
  formatDateRu,
  haversineDistanceMeters,
  isWithinCampusRadius,
} from '../src/lib/geo.ts';
import {DEMO_PROBLEMS} from '../src/data/demoProblems.ts';
import type {PublicCampusConfig} from '../src/shared/types.ts';

const SDU_CAMPUS: PublicCampusConfig = {
  campusName: 'SDU University Campus',
  centerLat: 43.2078,
  centerLng: 76.6698,
  defaultZoom: 16,
  radiusMeters: 1500,
  tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  maxUploadMb: 5,
};

test('haversineDistanceMeters calculates ~0 for identical coordinates', () => {
  const dist = haversineDistanceMeters(43.2078, 76.6698, 43.2078, 76.6698);
  assert.equal(dist, 0);
});

test('isWithinCampusRadius accepts campus interior and rejects distant points', () => {
  assert.equal(isWithinCampusRadius(43.2082, 76.6702, SDU_CAMPUS), true);
  // Almaty downtown (~20km away) must be rejected
  assert.equal(isWithinCampusRadius(43.2389, 76.8897, SDU_CAMPUS), false);
});

test('formatCoordinates formats 5 decimal places', () => {
  assert.equal(formatCoordinates(43.2078, 76.6698), '43.20780, 76.66980');
});

test('formatDateRu handles valid and invalid ISO strings gracefully', () => {
  assert.equal(formatDateRu('2026-11-24T09:15:00.000Z'), '24.11.2026');
  assert.equal(formatDateRu('not-a-date'), '—');
});

test('all demo problems lie within default campus radius', () => {
  for (const problem of DEMO_PROBLEMS) {
    assert.equal(
      isWithinCampusRadius(problem.latitude, problem.longitude, SDU_CAMPUS),
      true,
      `Demo problem ${problem.id} should be inside campus radius`,
    );
  }
});
