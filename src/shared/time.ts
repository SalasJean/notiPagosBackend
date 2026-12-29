/**
 * Utilidades de fecha. Perú (America/Lima) es UTC-5 todo el año (sin horario
 * de verano), así que los límites del día se calculan con un desfase fijo.
 */
const LIMA_OFFSET_MS = -5 * 60 * 60 * 1000;

/** Fecha local de Lima en formato YYYY-MM-DD. */
export function limaDateString(date: Date = new Date()): string {
  return new Date(date.getTime() + LIMA_OFFSET_MS).toISOString().slice(0, 10);
}

/** Rango [inicio, fin) en UTC del día `YYYY-MM-DD` de Lima. */
export function limaDayRange(day: string): { start: Date; end: Date } {
  const start = new Date(`${day}T00:00:00.000-05:00`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start, end };
}

export const minutes = (n: number) => n * 60 * 1000;
export const seconds = (n: number) => n * 1000;
export const days = (n: number) => n * 24 * 60 * 60 * 1000;
