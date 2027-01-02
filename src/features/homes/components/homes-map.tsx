"use client";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { creatureOf, type Place } from "@/features/homes/lib/trips";
import { cx } from "@/lib/text";
import type { HomeView } from "@/features/homes/server/homes";

type Leaflet = typeof import("leaflet");
type Point = { lat: number; lon: number };

const LABELS_FROM = 13; // zoomed in this far, pins say the rent. Further out they're dots

// Every home on the page as a pin, with the circle I'm searching. Homes at the
// same spot share a pin, and a press on one picks them all. Where people need to
// get to is marked with their creature, for me.
export function HomesMap({
  homes,
  places,
  middle,
  radiusKm,
  picked,
  hot,
  onPick,
}: {
  homes: HomeView[];
  places: Place[];
  middle: Point;
  radiusKm: number;
  picked: number[];
  hot: number | null; // its card is under the pointer
  onPick: (ids: number[]) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState<{ L: Leaflet; map: LeafletMap; pins: LayerGroup } | null>(null);

  // Leaflet needs a window, so it loads in the browser
  useEffect(() => {
    let map: LeafletMap | undefined;
    let left = false;
    let watch: ResizeObserver | undefined;
    void import("leaflet").then(({ default: L }) => {
      if (left || !box.current) return;
      map = L.map(box.current, { scrollWheelZoom: false, zoomSnap: 0.5 });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      const m = map;
      m.on("zoomend", () => m.getContainer().classList.toggle("dots", m.getZoom() < LABELS_FROM));
      const pins = L.layerGroup().addTo(map);
      // a phone keeps the map out of sight until it's asked for, with no size to fit to
      watch = new ResizeObserver(([e]) => {
        if (!e.contentRect.width) return;
        m.invalidateSize();
        setOn(was => was ?? { L, map: m, pins });
      });
      watch.observe(box.current);
    });
    return () => {
      left = true;
      watch?.disconnect();
      map?.remove();
    };
  }, []);

  // the page refreshes itself, so the view only moves when the search or the homes shown do
  const { lat, lon } = middle;
  const spots = homes.map(h => `${h.id}:${h.lat}:${h.lon}`).sort().join();
  useEffect(() => {
    if (!on) return;
    const { L, map } = on;
    const pts = spots.split(",").filter(Boolean).map(s => s.split(":").slice(1).map(Number) as [number, number]);
    const bounds = pts.length ? L.latLngBounds(pts) : L.latLng(lat, lon).toBounds(radiusKm * 2000);
    map.fitBounds(bounds, { padding: [28, 28], maxZoom: 14, animate: false });
    const circle = L.circle([lat, lon], { radius: radiusKm * 1000, className: "hm-circle", interactive: false }).addTo(map);
    return () => void circle.remove();
  }, [on, spots, lat, lon, radiusKm]);

  useEffect(() => {
    if (!on) return;
    const { L, pins } = on;
    pins.clearLayers();
    const bySpot = new Map<string, HomeView[]>();
    for (const h of homes) {
      const spot = `${h.lat.toFixed(4)},${h.lon.toFixed(4)}`;
      bySpot.set(spot, [...(bySpot.get(spot) ?? []), h]);
    }
    for (const here of bySpot.values()) {
      const ids = here.map(h => h.id);
      const isPicked = ids.some(id => picked.includes(id) || id === hot);
      const low = Math.min(...here.map(h => h.price || Infinity));
      const price = Number.isFinite(low) ? `$${(low / 1000).toFixed(1)}k` : "?";
      const been = here.every(h => h.been);
      L.marker([here[0].lat, here[0].lon], {
        title: `${price}, ${here[0].hood}${been ? ", been there" : ""}`,
        zIndexOffset: isPicked ? 1000 : 0,
        icon: L.divIcon({
          className: cx("hm-pin", isPicked && "picked", been && "been", here.some(h => h.mark === "saved") && "saved"),
          html: `<span>${been ? "✓ " : ""}${here.length > 1 ? `${here.length} from ${price}` : price}</span>`,
          iconSize: [0, 0],
        }),
      })
        .on("click", () => onPick(ids))
        .addTo(pins);
    }
  }, [on, homes, picked, hot, onPick]);

  useEffect(() => {
    if (!on) return;
    const { L, map } = on;
    const marks = places.flatMap(p =>
      p.point
        ? [
            L.marker([p.point.lat, p.point.lon], {
              title: `${p.who}: ${p.what}`,
              interactive: false,
              keyboard: false,
              icon: L.divIcon({ className: "hm-goal", html: `<i class="hm-creature ${creatureOf(p.who, places)}"></i>`, iconSize: [0, 0] }),
            }).addTo(map),
          ]
        : [],
    );
    return () => marks.forEach(m => m.remove());
  }, [on, places]);

  // "show on the map" brings its pin into view
  useEffect(() => {
    const h = picked.length === 1 && homes.find(x => x.id === picked[0]);
    if (!on || !h) return;
    on.map.invalidateSize();
    on.map.setView([h.lat, h.lon], Math.max(on.map.getZoom(), LABELS_FROM + 1), { animate: false });
    // only when the pick changes, not on every refresh
  }, [on, picked]);

  return <div className="hm-map" ref={box} role="region" aria-label="map of these homes" />;
}
