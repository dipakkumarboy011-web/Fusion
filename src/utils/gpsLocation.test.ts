import test from 'node:test';
import assert from 'node:assert/strict';
import {
  latLngToWorldPx,
  offsetLatLngByScreenDelta,
  worldPxToLatLng,
} from './gpsLocation';

test('Mercator projection round-trips Gopalganj / Kuchaikote coordinates accurately across zooms', () => {
  const lat = 26.559;
  const lng = 84.331;
  for (const zoom of [10, 12, 14, 16, 18]) {
    const px = latLngToWorldPx(lat, lng, zoom);
    const back = worldPxToLatLng(px.x, px.y, zoom);
    assert.ok(Math.abs(back.lat - lat) < 1e-6, `lat mismatch at zoom ${zoom}`);
    assert.ok(Math.abs(back.lng - lng) < 1e-6, `lng mismatch at zoom ${zoom}`);
  }
});

test('offsetLatLngByScreenDelta stays in local Bihar region even if zoom updates mid-drag', () => {
  const startLat = 26.467;
  const startLng = 84.44;
  // Simulate dragging pin 80px east and 40px south when zoom is 12 vs after zooming to 16
  const atZoom12 = offsetLatLngByScreenDelta(startLat, startLng, 80, 40, 12);
  const atZoom16 = offsetLatLngByScreenDelta(startLat, startLng, 80, 40, 16);

  // Moving east increases longitude; moving south decreases latitude
  assert.ok(atZoom12.lng > startLng);
  assert.ok(atZoom12.lat < startLat);
  assert.ok(atZoom16.lng > startLng);
  assert.ok(atZoom16.lat < startLat);

  // Neither may jump outside northern India (no Arctic Ocean warp)
  assert.ok(atZoom12.lat > 26.0 && atZoom12.lat < 27.0);
  assert.ok(atZoom12.lng > 84.0 && atZoom12.lng < 85.0);
  assert.ok(atZoom16.lat > 26.4 && atZoom16.lat < 26.5);
  assert.ok(atZoom16.lng > 84.4 && atZoom16.lng < 84.5);
});
