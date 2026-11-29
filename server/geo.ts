/**
 * Géocodage, distances et optimisation de tournées — 100 % gratuit.
 *
 * - Adresses : Nominatim (OpenStreetMap), sans clé API.
 * - Distances / durées de base : OSRM public (profil driving).
 * - Embouteillages : modèle horaire paramétrable, adapté au véhicule
 *   (une moto perd moins de temps qu'un camion dans les bouchons).
 * - Imprévus : incidents saisis dans Tadbir (rayon + retard), appliqués
 *   aux tronçons qui passent à proximité, sur la plage horaire indiquée.
 *
 * Aucune durée n'est inventée : si OSRM ne répond pas, la fonction lève une
 * erreur et la tournée n'est pas réoptimisée.
 */
import { q, setting, type Row } from './db.ts';

export type Point = { lat: number; lng: number };

export type VehicleProfile = { key: string; label: string; congestion: number; base: number };

export const VEHICLES: VehicleProfile[] = [
  { key: 'voiture', label: 'Voiture', congestion: 0.5, base: 1 },
  { key: 'moto', label: 'Moto / scooter', congestion: 0.15, base: 0.95 },
  { key: 'camionnette', label: 'Camionnette / fourgon', congestion: 0.65, base: 1.08 },
  { key: 'camion', label: 'Camion', congestion: 0.8, base: 1.18 },
];

export function vehicleProfile(raw: string | null | undefined): VehicleProfile {
  const text = String(raw ?? '').toLowerCase();
  if (/moto|scooter|scoot|2 roues|deux-roues/.test(text)) return VEHICLES[1];
  if (/camionnette|fourgon|van|utilitaire/.test(text)) return VEHICLES[2];
  if (/camion|poids lourd|semi|remorque/.test(text)) return VEHICLES[3];
  return VEHICLES[0];
}

/** Intensité de la circulation par heure (0 = fluide, 1 = saturation). */
const HOURLY: number[] = [
  0.02, 0.02, 0.02, 0.03, 0.05, 0.12, 0.3, 0.6, 0.92, 0.78, 0.5, 0.45, 0.62, 0.58, 0.48, 0.5, 0.65, 0.88, 0.95, 0.7, 0.42,
  0.28, 0.12, 0.05,
];

const PROFILE_WEIGHT: Record<string, number> = { urbain: 1, mixte: 0.55, route: 0.25 };

export function trafficFactor(hour: number, vehicle: VehicleProfile, profile: string, peak: number) {
  const weight = PROFILE_WEIGHT[profile] ?? PROFILE_WEIGHT.mixte;
  const intensity = HOURLY[((hour % 24) + 24) % 24] ?? 0;
  const extra = intensity * weight * (Math.max(1, peak) - 1) * vehicle.congestion;
  return 1 + extra;
}

export function haversineKm(a: Point, b: Point) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Distance approximative d'un point à un segment (km, projection locale). */
function pointSegmentKm(a: Point, b: Point, p: Point) {
  const kx = Math.cos((p.lat * Math.PI) / 180) * 111.32;
  const ky = 110.57;
  const ax = (a.lng - p.lng) * kx;
  const ay = (a.lat - p.lat) * ky;
  const bx = (b.lng - p.lng) * kx;
  const by = (b.lat - p.lat) * ky;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return Math.sqrt(cx * cx + cy * cy);
}

export function minuteOfDay(value: string | null | undefined, fallback = 8 * 60) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value ?? '').trim());
  if (!match) return fallback;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function hhmm(minutes: number) {
  const total = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export type Incident = {
  id: string;
  label: string;
  lat: number;
  lng: number;
  radiusM: number;
  delayMin: number;
  activeFrom: string | null;
  activeTo: string | null;
};

export function activeIncidents(): Incident[] {
  return q<Row>('SELECT * FROM traffic_incidents WHERE active = 1 ORDER BY createdAt DESC').map((row) => ({
    id: String(row.id),
    label: String(row.label),
    lat: Number(row.lat),
    lng: Number(row.lng),
    radiusM: Number(row.radiusM ?? 400),
    delayMin: Number(row.delayMin ?? 10),
    activeFrom: row.activeFrom ?? null,
    activeTo: row.activeTo ?? null,
  }));
}

function windowMatches(incident: Incident, departureMin: number) {
  if (!incident.activeFrom && !incident.activeTo) return true;
  const start = minuteOfDay(incident.activeFrom, 0);
  const end = minuteOfDay(incident.activeTo, 24 * 60);
  const minute = ((departureMin % 1440) + 1440) % 1440;
  return start <= end ? minute >= start && minute <= end : minute >= start || minute <= end;
}

function incidentDelay(from: Point, to: Point, departureMin: number, incidents: Incident[]) {
  let delay = 0;
  for (const incident of incidents) {
    if (!windowMatches(incident, departureMin)) continue;
    if (pointSegmentKm(from, to, incident) <= incident.radiusM / 1000) delay += incident.delayMin;
  }
  return delay;
}

/* ------------------------------- géocodage -------------------------------- */

export type GeocodeResult = { lat: number; lng: number; label: string; city: string | null };

export async function geocodeAddress(address: string): Promise<GeocodeResult> {
  const query = address.trim();
  if (query.length < 4) throw new Error('Adresse trop courte pour être géocodée.');
  const base = String(setting('geocodeBaseUrl', 'https://nominatim.openstreetmap.org')).replace(/\/+$/, '');
  const url = `${base}/search?format=jsonv2&limit=1&addressdetails=1&accept-language=fr&q=${encodeURIComponent(query)}`;
  const response = await fetch(url, {
    headers: {
      Accept: 'application/json',
      // Nominatim exige un agent identifiant l'application.
      'User-Agent': 'Tadbir/1.0 (gestion d entreprise; usage local)',
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Service de géocodage : réponse ${response.status}.`);
  const list = (await response.json()) as any[];
  if (!Array.isArray(list) || list.length === 0) throw new Error('Adresse introuvable.');
  const first = list[0];
  return {
    lat: Number(first.lat),
    lng: Number(first.lon),
    label: String(first.display_name ?? query),
    city: first.address?.city ?? first.address?.town ?? first.address?.village ?? first.address?.municipality ?? null,
  };
}

/** Géocodage séquentiel respectueux de la limite d'une requête par seconde. */
export async function geocodeSequential(queries: { id: string; address: string }[]) {
  const results: { id: string; ok: true; lat: number; lng: number; label: string; city: string | null }[] = [];
  const failures: { id: string; address: string; reason: string }[] = [];
  for (let index = 0; index < queries.length; index++) {
    const entry = queries[index];
    try {
      const found = await geocodeAddress(entry.address);
      results.push({ id: entry.id, ok: true, ...found });
    } catch (error) {
      failures.push({ id: entry.id, address: entry.address, reason: error instanceof Error ? error.message : 'Erreur inconnue' });
    }
    if (index < queries.length - 1) await new Promise((resolve) => setTimeout(resolve, 1100));
  }
  return { results, failures };
}

/* --------------------------------- OSRM ---------------------------------- */

export type OsrmTable = { durations: number[][]; distances: number[][]; base: string };

export async function osrmTable(points: Point[]): Promise<OsrmTable> {
  if (points.length < 2) throw new Error('Deux points minimum sont nécessaires.');
  if (points.length > 100) throw new Error('Limite OSRM publique : 100 points par calcul.');
  const base = String(setting('osrmBaseUrl', 'https://router.project-osrm.org')).replace(/\/+$/, '');
  const coordinates = points.map((point) => `${point.lng},${point.lat}`).join(';');
  const url = `${base}/table/v1/driving/${coordinates}?annotations=duration,distance`;
  const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`Le service d'itinéraires a répondu ${response.status}.`);
  const payload = (await response.json()) as any;
  if (payload.code !== 'Ok' || !Array.isArray(payload.durations)) {
    throw new Error(`Le service d'itinéraires a refusé la requête (${payload.code ?? 'inconnu'}).`);
  }
  const durations = payload.durations as (number | null)[][];
  const distances = (payload.distances ?? payload.durations) as (number | null)[][];
  const safe = (matrix: (number | null)[][]) =>
    matrix.map((row) => row.map((value) => (value === null || value === undefined || !Number.isFinite(Number(value)) ? Number.NaN : Number(value))));
  return { durations: safe(durations), distances: safe(distances), base };
}

/* ------------------------------ optimisation ------------------------------ */

export type OptimizeInput = {
  start: Point;
  stops: Point[];
  vehicle?: string | null;
  profile?: string;
  peak?: number;
  workStart?: string | null;
  serviceMinutes?: number;
};

export type OptimizeLeg = {
  fromStop: number | null;
  toStop: number;
  distanceKm: number;
  minutes: number;
  eta: string;
};

export type OptimizeResult = {
  order: number[];
  distanceKm: number;
  durationMin: number;
  legs: OptimizeLeg[];
  vehicle: VehicleProfile;
  trafficProfile: string;
  peak: number;
  incidents: number;
  source: string;
};

function round(value: number) {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

export async function optimizeRoute(input: OptimizeInput): Promise<OptimizeResult> {
  if (input.stops.length === 0) throw new Error('Aucun arrêt à optimiser.');
  const points: Point[] = [input.start, ...input.stops];
  const table = await osrmTable(points);
  const vehicle = vehicleProfile(input.vehicle);
  const profile = input.profile ?? 'mixte';
  const peak = Number.isFinite(Number(input.peak)) ? Number(input.peak) : 1.4;
  const service = Number.isFinite(Number(input.serviceMinutes)) ? Number(input.serviceMinutes) : 30;
  const startMin = minuteOfDay(input.workStart, 8 * 60 + 30);
  const incidents = activeIncidents();

  const context = { durations: table.durations, distances: table.distances, points, vehicle, profile, peak, service, startMin, incidents };

  const simulate = (order: number[]) => {
    let clock = startMin;
    let previous = 0;
    let distance = 0;
    const legs: OptimizeLeg[] = [];
    for (const stopIndex of order) {
      const target = stopIndex + 1;
      const baseSeconds = context.durations[previous]?.[target];
      if (!Number.isFinite(baseSeconds)) throw new Error('Matrice de distances incomplète : réessayez ou vérifiez les coordonnées.');
      const km = Number(context.distances[previous]?.[target] ?? 0) / 1000;
      const hour = Math.floor(clock / 60) % 24;
      const factor = trafficFactor(hour, vehicle, profile, peak);
      let minutes = (Number(baseSeconds) / 60) * vehicle.base * factor;
      minutes += incidentDelay(context.points[previous], context.points[target], clock, incidents);
      distance += km;
      clock += minutes;
      legs.push({
        fromStop: previous === 0 ? null : previous - 1,
        toStop: stopIndex,
        distanceKm: round(km),
        minutes: Math.round(minutes),
        eta: hhmm(clock),
      });
      clock += service;
      previous = target;
    }
    return { minutes: Math.round(clock - startMin), distanceKm: round(distance), legs };
  };

  const count = input.stops.length;
  // Départ : plus proche voisin sur les durées réelles.
  const remaining = new Set(Array.from({ length: count }, (_, index) => index));
  const order: number[] = [];
  let current = 0;
  while (remaining.size > 0) {
    let best = -1;
    let bestValue = Number.POSITIVE_INFINITY;
    for (const index of remaining) {
      const value = Number(context.durations[current]?.[index + 1] ?? Number.POSITIVE_INFINITY);
      if (value < bestValue) {
        bestValue = value;
        best = index;
      }
    }
    if (best === -1) throw new Error('Impossible de construire un itinéraire avec ces coordonnées.');
    order.push(best);
    remaining.delete(best);
    current = best + 1;
  }

  let best = simulate(order);
  let bestOrder = [...order];
  const trafficCost = (sequence: number[]) => simulate(sequence).minutes;

  // 2-opt + déplacement d'un arrêt : recherche locale sur le coût horodaté.
  for (let pass = 0; pass < 6; pass++) {
    let improved = false;
    for (let i = 0; i < count - 1; i++) {
      for (let k = i + 1; k < count; k++) {
        const candidate = [...bestOrder];
        candidate.splice(i, k - i + 1, ...candidate.slice(i, k + 1).reverse());
        const cost = trafficCost(candidate);
        if (cost < best.minutes) {
          bestOrder = candidate;
          best = simulate(candidate);
          improved = true;
        }
      }
    }
    if (count > 2) {
      for (let i = 0; i < count; i++) {
        for (let j = 0; j < count; j++) {
          if (i === j) continue;
          const candidate = [...bestOrder];
          const [moved] = candidate.splice(i, 1);
          candidate.splice(j, 0, moved);
          const cost = trafficCost(candidate);
          if (cost < best.minutes) {
            bestOrder = candidate;
            best = simulate(candidate);
            improved = true;
          }
        }
      }
    }
    if (!improved) break;
  }

  return {
    order: bestOrder,
    distanceKm: best.distanceKm,
    durationMin: best.minutes,
    legs: best.legs,
    vehicle,
    trafficProfile: profile,
    peak,
    incidents: incidents.length,
    source: `OSRM (${table.base}) + trafic horaire ${profile} · ${vehicle.label}`,
  };
}
