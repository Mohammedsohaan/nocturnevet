import { useCallback, useEffect, useRef, useState } from "react";
import type * as LeafletNS from "leaflet";
import { IconExternal, IconPhone, IconSearch } from "./Icons";

interface VetClinic {
  id: string;
  name: string;
  lat: number;
  lon: number;
  distanceKm: number;
  address?: string;
  phone?: string;
  openingHours?: string;
}

interface OverpassElement {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

const OVERPASS_MIRRORS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

const GOOGLE_MAPS_24H_URL =
  "https://www.google.com/maps/search/?api=1&query=24+hour+emergency+veterinarian+near+me";

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 8000
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

async function queryOverpass(
  lat: number,
  lon: number,
  radiusMeters: number
): Promise<OverpassElement[]> {
  const ql = `[out:json][timeout:8];(node["amenity"="veterinary"](around:${radiusMeters},${lat},${lon});way["amenity"="veterinary"](around:${radiusMeters},${lat},${lon}););out center 25;`;
  let lastError: unknown;
  for (const endpoint of OVERPASS_MIRRORS) {
    try {
      const resp = await fetchWithTimeout(
        endpoint,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: `data=${encodeURIComponent(ql)}`,
        },
        8000
      );
      if (!resp.ok) throw new Error(`overpass_${resp.status}`);
      const data = (await resp.json()) as { elements?: OverpassElement[] };
      return Array.isArray(data.elements) ? data.elements : [];
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError ?? new Error("overpass_unavailable");
}

function parseClinics(
  elements: OverpassElement[],
  userLat: number,
  userLon: number
): VetClinic[] {
  const seen = new Set<string>();
  const clinics: VetClinic[] = [];
  for (const el of elements) {
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (typeof lat !== "number" || typeof lon !== "number") continue;
    const id = `${el.type}-${el.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const tags = el.tags ?? {};
    const addrParts = [
      tags["addr:housenumber"],
      tags["addr:street"],
      tags["addr:suburb"] || tags["addr:neighbourhood"],
      tags["addr:city"],
    ].filter(Boolean);
    clinics.push({
      id,
      name: tags.name || "Veterinary Clinic",
      lat,
      lon,
      distanceKm: haversineKm(userLat, userLon, lat, lon),
      address: addrParts.length > 0 ? addrParts.join(", ") : undefined,
      phone: tags.phone || tags["contact:phone"] || undefined,
      openingHours: tags.opening_hours || undefined,
    });
  }
  clinics.sort((a, b) => a.distanceKm - b.distanceKm);
  return clinics;
}

export function NearbyVetMap() {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<LeafletNS.Map | null>(null);
  const layerGroupRef = useRef<LeafletNS.LayerGroup | null>(null);
  const leafletRef = useRef<typeof LeafletNS | null>(null);

  const [locStatus, setLocStatus] = useState<"locating" | "needs_manual" | "ready">(
    "locating"
  );
  const [coords, setCoords] = useState<{ lat: number; lon: number; label: string } | null>(
    null
  );
  const [areaQuery, setAreaQuery] = useState("");
  const [searchingArea, setSearchingArea] = useState(false);
  const [areaError, setAreaError] = useState<string | null>(null);

  const [clinics, setClinics] = useState<VetClinic[]>([]);
  const [clinicStatus, setClinicStatus] = useState<
    "idle" | "loading" | "ok" | "empty" | "error"
  >("idle");

  const loadClinics = useCallback(async (lat: number, lon: number) => {
    setClinicStatus("loading");
    try {
      let elements = await queryOverpass(lat, lon, 8000);
      if (elements.length < 3) {
        const expanded = await queryOverpass(lat, lon, 15000);
        if (expanded.length > elements.length) elements = expanded;
      }
      const parsed = parseClinics(elements, lat, lon);
      setClinics(parsed);
      setClinicStatus(parsed.length > 0 ? "ok" : "empty");
    } catch {
      setClinics([]);
      setClinicStatus("error");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setLocStatus("needs_manual");
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (cancelled) return;
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        setCoords({ lat, lon, label: "Your current location" });
        setLocStatus("ready");
        void loadClinics(lat, lon);
      },
      () => {
        if (cancelled) return;
        setLocStatus("needs_manual");
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    );

    return () => {
      cancelled = true;
    };
  }, [loadClinics]);

  useEffect(() => {
    if (!coords || !mapElRef.current) return;
    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;

    async function syncMap() {
      if (!leafletRef.current) {
        await import("leaflet/dist/leaflet.css");
        const mod = await import("leaflet");
        if (cancelled || !mapElRef.current) return;
        leafletRef.current = mod;
      }

      const L = leafletRef.current;
      if (!mapInstanceRef.current && mapElRef.current) {
        const map = L.map(mapElRef.current, {
          center: [coords!.lat, coords!.lon],
          zoom: 13,
          zoomControl: true,
        });
        // 100% free, zero-API-key OpenStreetMap tiles (dark-styled via .nv-osm-dark CSS filter).
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
          maxZoom: 19,
        }).addTo(map);
        layerGroupRef.current = L.layerGroup().addTo(map);
        mapInstanceRef.current = map;

        if (typeof ResizeObserver !== "undefined") {
          resizeObserver = new ResizeObserver(() => {
            map.invalidateSize();
          });
          resizeObserver.observe(mapElRef.current);
        }
      }

      const map = mapInstanceRef.current!;
      const group = layerGroupRef.current!;
      group.clearLayers();

      const userIcon = L.divIcon({
        className: "nv-map-user-pin",
        html: '<div style="width:14px;height:14px;background:#38BDF8;border:2px solid #080A0D;border-radius:9999px;box-shadow:0 0 0 4px rgba(56,189,248,0.28);"></div>',
        iconSize: [14, 14],
        iconAnchor: [7, 7],
      });
      L.marker([coords!.lat, coords!.lon], { icon: userIcon })
        .bindPopup(`<strong>${coords!.label}</strong>`)
        .addTo(group);

      const vetIcon = L.divIcon({
        className: "nv-map-vet-pin",
        html: '<div style="width:14px;height:14px;background:#EF4444;border:2px solid #FFF5F5;border-radius:9999px;box-shadow:0 2px 6px rgba(0,0,0,0.5);"></div>',
        iconSize: [14, 14],
        iconAnchor: [7, 7],
      });

      const bounds = L.latLngBounds([[coords!.lat, coords!.lon]]);
      for (const clinic of clinics) {
        bounds.extend([clinic.lat, clinic.lon]);
        const safeName = clinic.name.replace(/</g, "&lt;").replace(/>/g, "&gt;");
        L.marker([clinic.lat, clinic.lon], { icon: vetIcon })
          .bindPopup(
            `<div style="font-size:12px;line-height:1.4;"><strong>${safeName}</strong><br/>${clinic.distanceKm.toFixed(1)} km away<br/><a href="https://www.google.com/maps/dir/?api=1&destination=${clinic.lat},${clinic.lon}" target="_blank" rel="noopener noreferrer">Directions</a></div>`
          )
          .addTo(group);
      }

      if (clinics.length > 0) {
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
      } else {
        map.setView([coords!.lat, coords!.lon], 13);
      }
      window.setTimeout(() => map.invalidateSize(), 150);
    }

    void syncMap();
    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
    };
  }, [coords, clinics]);

  useEffect(() => {
    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        layerGroupRef.current = null;
      }
    };
  }, []);

  async function handleAreaSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = areaQuery.trim();
    if (!q) return;
    setSearchingArea(true);
    setAreaError(null);
    try {
      const resp = await fetchWithTimeout(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`,
        { method: "GET" },
        8000
      );
      if (!resp.ok) throw new Error("nominatim_error");
      const rows = (await resp.json()) as {
        lat: string;
        lon: string;
        display_name?: string;
      }[];
      if (!Array.isArray(rows) || rows.length === 0) {
        setAreaError("Area not found. Try a neighborhood and city name.");
        return;
      }
      const lat = Number(rows[0].lat);
      const lon = Number(rows[0].lon);
      setCoords({ lat, lon, label: rows[0].display_name || q });
      setLocStatus("ready");
      void loadClinics(lat, lon);
    } catch {
      setAreaError("Location lookup failed. Use the Google Maps 24h link above.");
    } finally {
      setSearchingArea(false);
    }
  }

  return (
    <div
      data-testid="nearby-vet-map"
      className="pt-4 border-t border-white/10 space-y-3"
    >
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold text-[#F3F5F8]">
          Nearby Veterinary Clinics
        </h3>
        <p className="text-xs text-[#9AA4B2]">
          Map data from OpenStreetMap; verify 24h hours via Google Maps before driving.
        </p>
      </div>

      {(locStatus === "needs_manual" || locStatus === "ready") && (
        <form onSubmit={handleAreaSearch} className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64748B]" />
            <input
              type="text"
              aria-label="Area or city search"
              data-testid="vet-area-input"
              value={areaQuery}
              onChange={(e) => setAreaQuery(e.target.value)}
              placeholder="Enter area or city (e.g., Ramanthapur, Hyderabad)"
              className="w-full rounded-lg border border-white/10 bg-[#080A0D] pl-9 pr-3 py-2 text-sm text-[#F3F5F8] placeholder:text-[#64748B] focus:outline-none focus:border-amber-500/70"
            />
          </div>
          <button
            type="submit"
            disabled={searchingArea || !areaQuery.trim()}
            className="rounded-lg bg-[#1C2230] border border-white/10 px-4 py-2 text-xs font-medium text-[#F3F5F8] transition-colors duration-150 hover:bg-[#273044] disabled:opacity-50 cursor-pointer"
          >
            {searchingArea ? "Searching..." : "Search Area"}
          </button>
        </form>
      )}

      {locStatus === "needs_manual" && !coords && (
        <p className="text-xs text-amber-300">
          GPS unavailable or declined. Enter your area above or open live 24h vets in Google Maps.
        </p>
      )}
      {areaError && <p className="text-xs text-rose-300">{areaError}</p>}

      {locStatus === "locating" && (
        <div className="rounded-lg bg-white/[0.03] px-4 py-3 text-xs text-[#9AA4B2]">
          Requesting location to center the emergency vet map...
        </div>
      )}

      {coords && (
        <div
          ref={mapElRef}
          data-testid="leaflet-map-container"
          className="nv-osm-dark h-[280px] sm:h-[340px] w-full rounded-lg overflow-hidden bg-[#0D1117]"
        />
      )}

      {clinicStatus === "loading" && (
        <p className="text-xs text-[#9AA4B2]">
          Searching OpenStreetMap for nearby veterinary clinics (8 km to 15 km)...
        </p>
      )}

      {(clinicStatus === "empty" || clinicStatus === "error") && (
        <div
          data-testid="vet-map-fallback"
          className="rounded-lg bg-amber-500/10 p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
        >
          <p className="text-xs text-amber-200">
            {clinicStatus === "error"
              ? "Live OpenStreetMap clinic lookup is slow or offline right now."
              : "No veterinary clinics were listed inside 15 km on OpenStreetMap."}
          </p>
          <a
            href={GOOGLE_MAPS_24H_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-2 text-xs font-semibold text-[#080A0D] transition-colors duration-150 hover:bg-amber-400"
          >
            <span>Open Live 24h Vets</span>
            <IconExternal />
          </a>
        </div>
      )}

      {clinics.length > 0 && (
        <div
          className="max-h-64 overflow-y-auto divide-y divide-white/[0.06] rounded-lg bg-white/[0.02]"
          data-testid="vet-clinic-list"
        >
          {clinics.map((clinic) => (
            <div
              key={clinic.id}
              className="px-3 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
            >
              <div className="space-y-0.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-[#F3F5F8] truncate">
                    {clinic.name}
                  </span>
                  <span className="rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[11px] text-rose-300 tabular-nums shrink-0">
                    {clinic.distanceKm.toFixed(1)} km
                  </span>
                </div>
                {clinic.address && (
                  <p className="text-xs text-[#9AA4B2] truncate">{clinic.address}</p>
                )}
                {clinic.openingHours && (
                  <p className="font-mono text-[11px] text-amber-300/90">
                    Hours: {clinic.openingHours}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {clinic.phone && (
                  <a
                    href={`tel:${clinic.phone.replace(/\s+/g, "")}`}
                    className="inline-flex items-center gap-1 rounded-md bg-white/[0.06] px-2.5 py-1.5 text-xs font-medium text-[#F3F5F8] transition-colors duration-150 hover:bg-white/[0.12]"
                  >
                    <IconPhone />
                    <span>Call</span>
                  </a>
                )}
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${clinic.lat},${clinic.lon}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md bg-rose-500/90 px-2.5 py-1.5 text-xs font-semibold text-white transition-colors duration-150 hover:bg-rose-400"
                >
                  <span>Directions</span>
                  <IconExternal className="h-3 w-3" />
                </a>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
