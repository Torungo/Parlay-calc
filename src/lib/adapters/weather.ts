/** Kickoff forecast for outdoor NFL stadiums from Open-Meteo (free, no key). */
import { getJson } from './espn';

const AT: Record<string, [number, number]> = {
  BAL: [39.278, -76.623], BUF: [42.774, -78.787], CAR: [35.226, -80.853], CHI: [41.862, -87.617], CIN: [39.095, -84.516], CLE: [41.506, -81.699], DEN: [39.744, -105.02],
  GB: [44.501, -88.062], JAX: [30.324, -81.637], KC: [39.049, -94.484], MIA: [25.958, -80.239], NE: [42.091, -71.264], NYG: [40.813, -74.074], NYJ: [40.813, -74.074],
  PHI: [39.901, -75.167], PIT: [40.447, -80.016], SEA: [47.595, -122.332], SF: [37.403, -121.97], TB: [27.976, -82.503], TEN: [36.166, -86.771], WSH: [38.908, -76.864],
};
/** Roof that is normally shut in winter; treated as indoor. */
export const RETRACTABLE = new Set(['ARI', 'ATL', 'DAL', 'HOU', 'IND']);
export type Weather = { temp: number; wind: number; rain: number; snow: number; heavy: boolean };

export async function kickoffWeather(homeAbbr: string, startIso: string): Promise<Weather | null> {
  const p = AT[homeAbbr];
  if (!p || Date.parse(startIso) - Date.now() > 14 * 864e5) return null;
  const d = await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${p[0]}&longitude=${p[1]}&hourly=temperature_2m,rain,snowfall,wind_speed_10m&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=UTC&forecast_days=16`);
  const i = d?.hourly?.time?.indexOf(startIso.slice(0, 13) + ':00') ?? -1;
  if (i < 0) return null;
  const avg = (k: string): number | null => {
    const v = (d.hourly[k] as (number | null)[] | undefined)?.slice(i, i + 3).filter((x): x is number => x != null) ?? [];
    return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
  };
  const temp = avg('temperature_2m'), wind = avg('wind_speed_10m'), rain = avg('rain'), snow = avg('snowfall');
  if (temp == null || wind == null) return null;
  return { temp, wind, rain: rain ?? 0, snow: snow ?? 0, heavy: (rain ?? 0) >= 0.1 || (snow ?? 0) >= 0.4 };
}
