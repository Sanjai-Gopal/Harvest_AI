import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export interface MapMarker {
  id: string | number;
  lat: number;
  lng: number;
  title: string;
  subtitle?: string;
}

export default function MapView({
  markers,
  center = [11.0168, 76.9558],
  zoom = 6,
  heightClass = "h-72",
}: {
  markers: MapMarker[];
  center?: [number, number];
  zoom?: number;
  heightClass?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const map = L.map(el).setView(center, zoom);
    mapRef.current = map;

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 18,
    }).addTo(map);

    const valid = markers.filter((m) => Number.isFinite(m.lat) && Number.isFinite(m.lng));
    const group = L.featureGroup();
    valid.forEach((m) => {
      const marker = L.circleMarker([m.lat, m.lng], {
        radius: 8,
        color: "#1B4332",
        fillColor: "#2D6A4F",
        fillOpacity: 0.85,
        weight: 2,
      });
      marker.bindPopup(`<strong>${m.title}</strong>${m.subtitle ? `<br/><span>${m.subtitle}</span>` : ""}`);
      marker.addTo(group);
    });
    group.addTo(map);
    if (valid.length > 0) {
      map.fitBounds(group.getBounds().pad(0.25), { maxZoom: 11 });
    }

    const timer = setTimeout(() => map.invalidateSize(), 150);
    return () => {
      clearTimeout(timer);
      map.remove();
      mapRef.current = null;
    };
  }, [markers, center, zoom]);

  return <div ref={containerRef} className={`w-full rounded-xl border border-stone-200 ${heightClass}`} />;
}
