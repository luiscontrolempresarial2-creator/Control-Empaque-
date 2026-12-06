import type { Equipo, ZonaAlmacen } from '../types/database';

/**
 * Fórmulas exactas de Producción y OEE del sistema:
 * - Fardos = Math.round((PaquetesM1 + PaquetesM2) / PaquetesPorFardo)
 * - KgProduccion = (PaquetesM1 + PaquetesM2) * PesoUnitario
 * - % Merma = (Merma / Consumo) * 100
 * - RendMaterialM1 = PaquetesM1 / PesoM1
 * - RendMaterialM2 = PaquetesM2 / PesoM2
 * - RendMaterialLinea = TotalPaquetes / ConsumoPrimario
 * - RendMaterialSec = Fardos / PesoSec
 * - HorasEfectivas = Math.max(0, HorasProgramadas - TiempoParada)
 * - KgHora = KgProduccion / HorasEfectivas
 * - FardosHora = FardosProduccion / HorasEfectivas
 * - Disponibilidad (%) = (HorasEfectivas / HorasProgramadas) * 100
 * - ProduccionTeorica = HorasEfectivas * CapacidadKgHora
 * - Eficiencia (%) = (KgProduccionReal / ProduccionTeorica) * 100
 * - OEE (%) = (Disponibilidad * Eficiencia) / 100
 */

export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Number(value.toFixed(2));
}

export function calculateFardos(
  paquetesM1: number,
  paquetesM2: number,
  paquetesPorFardo: number
): number {
  if (paquetesPorFardo <= 0) return 0;
  return Math.round((paquetesM1 + paquetesM2) / paquetesPorFardo);
}

export function calculateKgProduccion(
  paquetesM1: number,
  paquetesM2: number,
  pesoUnitario: number
): number {
  return round2((paquetesM1 + paquetesM2) * Math.max(0, pesoUnitario));
}

export function calculatePctMerma(merma: number, consumo: number): number {
  if (consumo <= 0) return 0;
  return round2((merma / consumo) * 100);
}

export function calculateRendMaterial(unidades: number, peso: number): number {
  if (peso <= 0) return 0;
  return round2(unidades / peso);
}

export function calculateHorasEfectivas(
  horasProgramadas: number,
  tiempoParada: number
): number {
  return round2(Math.max(0, horasProgramadas - tiempoParada));
}

export function calculateKgHora(
  kgProduccion: number,
  horasEfectivas: number
): number {
  if (horasEfectivas <= 0) return 0;
  return round2(kgProduccion / horasEfectivas);
}

export function calculateFardosHora(
  fardosProduccion: number,
  horasEfectivas: number
): number {
  if (horasEfectivas <= 0) return 0;
  return round2(fardosProduccion / horasEfectivas);
}

export function calculateDisponibilidad(
  horasEfectivas: number,
  horasProgramadas: number
): number {
  if (horasProgramadas <= 0) return 0;
  return round2((horasEfectivas / horasProgramadas) * 100);
}

export function calculateProduccionTeorica(
  horasEfectivas: number,
  capacidadKgHora: number
): number {
  return round2(Math.max(0, horasEfectivas) * Math.max(0, capacidadKgHora));
}

export function calculateEficiencia(
  kgProduccionReal: number,
  produccionTeorica: number
): number {
  if (produccionTeorica <= 0) return 0;
  return round2((kgProduccionReal / produccionTeorica) * 100);
}

export function calculateOEE(
  disponibilidad: number,
  eficiencia: number
): number {
  return round2((disponibilidad * eficiencia) / 100);
}

export function calculateAllOEE(params: {
  horasProgramadas: number;
  tiempoParada: number;
  kgProduccionReal: number;
  fardosProduccion: number;
  capacidadKgHora: number;
}) {
  const horasEfectivas = calculateHorasEfectivas(
    params.horasProgramadas,
    params.tiempoParada
  );
  const disponibilidad = calculateDisponibilidad(
    horasEfectivas,
    params.horasProgramadas
  );
  const produccionTeorica = calculateProduccionTeorica(
    horasEfectivas,
    params.capacidadKgHora
  );
  const eficiencia = calculateEficiencia(
    params.kgProduccionReal,
    produccionTeorica
  );
  const oee = calculateOEE(disponibilidad, eficiencia);
  const kgHora = calculateKgHora(params.kgProduccionReal, horasEfectivas);
  const fardosHora = calculateFardosHora(
    params.fardosProduccion,
    horasEfectivas
  );

  return {
    horasEfectivas,
    disponibilidad,
    produccionTeorica,
    eficiencia,
    oee,
    kgHora,
    fardosHora,
  };
}

export function getCapacidadKgHora(equipo?: Partial<Equipo> | null): number {
  if (!equipo) return 0;
  return Number(equipo.capacidad_kg_hora ?? 0) || 0;
}

export function getCapacidadFardosHora(equipo?: Partial<Equipo> | null): number {
  if (!equipo) return 0;
  return Number(equipo.capacidad_fardos_hora ?? 0) || 0;
}

export function isRowActive(row: { estado?: string | null }): boolean {
  if (typeof row.estado === 'string' && row.estado.trim() !== '') {
    const val = row.estado.trim().toLowerCase();
    return val === 'activo' || val === 'activa' || val === 'operativo' || val === 'operativa';
  }
  return true;
}

export function getTodayLocalISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDaysAgoLocalISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getWeekStartLocalISO(): string {
  const d = new Date();
  const dayOfWeek = d.getDay();
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  d.setDate(d.getDate() + diffToMonday);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getMonthStartLocalISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}-01`;
}

export function getYearStartLocalISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-01-01`;
}

export function formatElapsedHMS(startIso: string, nowMs: number = Date.now()): string {
  const startMs = new Date(startIso).getTime();
  if (!Number.isFinite(startMs)) return '00:00:00';
  const diffSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  return [hrs, mins, secs].map((v) => String(v).padStart(2, '0')).join(':');
}

export function generateProductionCode(fecha: string): string {
  const cleanDate = fecha.replace(/-/g, '');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `PRD-${cleanDate}-${rand}`;
}

export function generateMovementCode(fecha: string): string {
  const cleanDate = fecha.replace(/-/g, '');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `MOV-${cleanDate}-${rand}`;
}

export function generateEventCode(existingCodes: string[]): string {
  let maxNum = 0;
  for (const code of existingCodes) {
    const match = String(code).match(/EV(\d+)/i);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `EV${String(maxNum + 1).padStart(5, '0')}`;
}

export function formatNumber(val: number, decimals = 2): string {
  if (!Number.isFinite(val)) return '0';
  return val.toLocaleString('es-ES', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatInt(val: number): string {
  if (!Number.isFinite(val)) return '0';
  return Math.round(val).toLocaleString('es-ES');
}

export function exportToExcelCSV(
  filename: string,
  headers: string[],
  rows: (string | number | null | undefined)[][]
): void {
  const escapeCell = (cell: string | number | null | undefined) => {
    const str = cell === null || cell === undefined ? '' : String(cell);
    if (/[",;\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    headers.map(escapeCell).join(';'),
    ...rows.map((r) => r.map(escapeCell).join(';')),
  ];

  const bom = '\uFEFF';
  const blob = new Blob([bom + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename.endsWith('.csv') ? filename : `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function calculateManualDowntimeHours(
  fecha: string,
  horaInicio: string,
  horaFin: string
): { startIso: string; endIso: string; hours: number; crossedMidnight: boolean } {
  if (!fecha || !horaInicio || !horaFin) {
    throw new Error('Debes especificar fecha, hora de inicio y hora de fin.');
  }

  const start = new Date(`${fecha}T${horaInicio}:00`);
  const end = new Date(`${fecha}T${horaFin}:00`);

  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) {
    throw new Error('Formato de fecha u hora inválido.');
  }

  let crossedMidnight = false;
  if (end.getTime() < start.getTime()) {
    end.setDate(end.getDate() + 1);
    crossedMidnight = true;
  }

  const diffHours = Math.max(
    0,
    (end.getTime() - start.getTime()) / (1000 * 60 * 60)
  );

  return {
    startIso: start.toISOString(),
    endIso: end.toISOString(),
    hours: round2(diffHours),
    crossedMidnight,
  };
}

export function isoToLocalTimeHHMM(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function matchZonaAlmacen(
  rawZone: string | null | undefined,
  zonas: ZonaAlmacen[]
): ZonaAlmacen | null {
  const active = zonas.filter((z) => z.activa);
  const pool = active.length > 0 ? active : zonas;
  if (pool.length === 0) return null;

  const clean = (rawZone || '').trim().toLowerCase();
  if (!clean) return pool[0];

  const exact = pool.find(
    (z) =>
      z.nombre.trim().toLowerCase() === clean ||
      z.codigo.trim().toLowerCase() === clean
  );
  if (exact) return exact;

  const prefix = pool.find((z) => {
    const zName = z.nombre.trim().toLowerCase();
    return clean.startsWith(zName) || zName.startsWith(clean);
  });
  return prefix ?? null;
}


