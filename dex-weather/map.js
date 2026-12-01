// The paper street map taped to the studio glass. Leaflet (global L, from CDN) + CARTO Voyager tiles.
const US_VIEW = { center: [38.5, -96], zoom: 3 };

export function mountMap(el) {
  if (!window.L) return fallbackMap(el);
  const map = L.map(el, {
    zoomControl: false, attributionControl: true, zoomSnap: 0.25, worldCopyJump: true,
    dragging: true, scrollWheelZoom: false, doubleClickZoom: true, touchZoom: true, keyboard: false,
    fadeAnimation: true, zoomAnimation: true,
  }).setView(US_VIEW.center, US_VIEW.zoom);
  map.attributionControl.setPrefix(false);
  L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
    maxZoom: 18, subdomains: 'abcd', crossOrigin: true,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> © <a href="https://carto.com/attributions">CARTO</a>',
  }).addTo(map);

  let hl = null, star = null;

  function clear() {
    if (hl) { map.removeLayer(hl); hl = null; }
    if (star) { map.removeLayer(star); star = null; }
  }

  // Fly to a place, then swipe the highlighter over its outline and stick a red star on it.
  async function find(place, geometry, { reduced = false } = {}) {
    clear();
    const target = L.latLng(place.lat, place.lon);
    let bounds;
    if (geometry) {
      hl = L.geoJSON(geometry, { style: { className: 'hl', color: '#1d2433', weight: 2, dashArray: '2 5', fillColor: '#f3ef6b', fillOpacity: 0.62, opacity: 0.85 } });
      bounds = hl.getBounds();
      // Never frame the map on an outline that doesn't hold the place itself, or one the size of a county.
      if (!bounds.contains(target) || bounds.getNorthEast().distanceTo(bounds.getSouthWest()) > 120000) { hl = null; bounds = null; }
    }
    if (!bounds) {
      hl = L.circle(target, { radius: 2600, className: 'hl', color: '#1d2433', weight: 2, dashArray: '2 5', fillColor: '#f3ef6b', fillOpacity: 0.62 });
      bounds = target.toBounds(5200); // circle.getBounds() needs the layer on a map first
    }
    // Dex stands over the left/bottom of the poster, so keep the target right of center.
    const pad = { paddingTopLeft: [Math.round(el.clientWidth * 0.34), 30], paddingBottomRight: [24, Math.round(el.clientHeight * 0.12)], maxZoom: 13 };
    if (reduced) map.fitBounds(bounds, { ...pad, animate: false });
    else {
      // zoom out a touch first so the fly reads as a move across the map
      await flyBounds(bounds, pad);
    }
    hl.addTo(map);
    const p = hl.getElement ? hl.getElement() : null;
    if (p && !reduced) { p.classList.add('hl-swipe'); }
    star = L.marker(target, {
      icon: L.divIcon({ className: 'star-pin', html: '<span>★</span>', iconSize: [30, 30], iconAnchor: [15, 15] }),
      keyboard: false, interactive: false,
    }).addTo(map);
    await wait(reduced ? 0 : 450);
  }

  function flyBounds(bounds, opts) {
    return new Promise((res) => {
      let done = false;
      const finish = () => { if (!done) { done = true; res(); } };
      map.once('moveend', finish);
      map.flyToBounds(bounds, { ...opts, duration: 1.6, easeLinearity: 0.2 });
      setTimeout(finish, 2600);
    });
  }

  // Viewport coordinates of the star, for Dex to point at.
  function targetPoint() {
    if (!star) return null;
    const pt = map.latLngToContainerPoint(star.getLatLng());
    const r = el.getBoundingClientRect();
    return { x: r.left + pt.x, y: r.top + pt.y }; // viewport coords, what dex.pointAt expects
  }

  function reset() { clear(); map.setView(US_VIEW.center, US_VIEW.zoom, { animate: false }); }
  function invalidate() { map.invalidateSize(); }

  return { map, find, targetPoint, reset, invalidate };
}

const wait = (ms) => new Promise(r => setTimeout(r, ms));

// Leaflet didn't load (offline first launch, CDN blocked): a plain paper sheet with a star, so the forecast still works.
function fallbackMap(el) {
  el.classList.add('map-fallback');
  el.innerHTML = '<div class="fb-hl"></div><span class="fb-star">★</span>';
  return {
    map: null,
    async find() { el.classList.add('found'); },
    targetPoint() { const r = el.querySelector('.fb-star').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; },
    reset() { el.classList.remove('found'); },
    invalidate() {},
  };
}
