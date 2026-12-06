import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Layers,
  Search,
} from 'lucide-react';
import { fetchDashboardRangeData } from '../lib/dataService';
import {
  calculateDisponibilidad,
  calculateEficiencia,
  calculateFardosHora,
  calculateHorasEfectivas,
  calculateKgHora,
  calculateOEE,
  calculateProduccionTeorica,
  formatInt,
  formatNumber,
  getCapacidadKgHora,
  getMonthStartLocalISO,
  getTodayLocalISO,
  getWeekStartLocalISO,
  getYearStartLocalISO,
  round2,
} from '../lib/oee';
import { isSupabaseConfigured } from '../lib/supabase';
import type {
  CatalogosState,
  Equipo,
  EventoParada,
  ProduccionDiaria,
  ProduccionMaquina,
} from '../types/database';

interface DashboardScreenProps {
  catalogos: CatalogosState;
  onNavigateToProduction: () => void;
  onNavigateToDowntime: () => void;
  canRegisterProduction?: boolean;
  canManageDowntime?: boolean;
}

type PeriodPreset = 'hoy' | 'semana' | 'mes' | 'anio' | 'personalizado';

interface AppliedDashboardFilter {
  fechaInicio: string;
  fechaFin: string;
  turnoFilter: string;
  lineaFilter: string;
}

const PERIOD_PRESETS: { id: PeriodPreset; label: string }[] = [
  { id: 'hoy', label: 'Hoy' },
  { id: 'semana', label: 'Esta Semana' },
  { id: 'mes', label: 'Este Mes' },
  { id: 'anio', label: 'Este Año' },
  { id: 'personalizado', label: 'Personalizado' },
];

function getOeeTextClass(oee: number): string {
  if (oee >= 80) return 'text-emerald-700';
  if (oee >= 60) return 'text-amber-700';
  return 'text-red-700';
}

function getOeeBarClass(oee: number): string {
  if (oee >= 80) return 'bg-emerald-600';
  if (oee >= 60) return 'bg-amber-500';
  return 'bg-red-600';
}

export const DashboardScreen: React.FC<DashboardScreenProps> = ({
  catalogos,
  onNavigateToProduction,
  onNavigateToDowntime,
  canRegisterProduction = true,
  canManageDowntime = true,
}) => {
  const todayISO = getTodayLocalISO();
  const [preset, setPreset] = useState<PeriodPreset>('hoy');
  const [fechaInicio, setFechaInicio] = useState<string>(todayISO);
  const [fechaFin, setFechaFin] = useState<string>(todayISO);
  const [turnoFilter, setTurnoFilter] = useState<string>('all');
  const [lineaFilter, setLineaFilter] = useState<string>('all');

  const [appliedFilter, setAppliedFilter] = useState<AppliedDashboardFilter>({
    fechaInicio: todayISO,
    fechaFin: todayISO,
    turnoFilter: 'all',
    lineaFilter: 'all',
  });

  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [produccionDiaria, setProduccionDiaria] = useState<ProduccionDiaria[]>([]);
  const [produccionMaquina, setProduccionMaquina] = useState<ProduccionMaquina[]>([]);
  const [eventosParada, setEventosParada] = useState<EventoParada[]>([]);

  const resolveLineaMatchValues = useCallback(
    (codeOrName: string): string[] | undefined => {
      if (!codeOrName || codeOrName === 'all') return undefined;
      const found = catalogos.lineas.find(
        (l) => l.codigo === codeOrName || l.nombre === codeOrName
      );
      if (!found) return [codeOrName];
      return Array.from(new Set([found.codigo, found.nombre]));
    },
    [catalogos.lineas]
  );

  const loadData = useCallback(
    async (filterToRun: AppliedDashboardFilter) => {
      if (!isSupabaseConfigured) return;
      if (filterToRun.fechaInicio > filterToRun.fechaFin) {
        setError('La Fecha Inicio no puede ser mayor que la Fecha Fin.');
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await fetchDashboardRangeData({
          fechaInicio: filterToRun.fechaInicio,
          fechaFin: filterToRun.fechaFin,
          turnoFilter: filterToRun.turnoFilter,
          lineaMatchValues: resolveLineaMatchValues(filterToRun.lineaFilter),
        });
        setProduccionDiaria(res.produccionDiaria);
        setProduccionMaquina(res.produccionMaquina);
        setEventosParada(res.eventosParada);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Error al cargar indicadores.'
        );
      } finally {
        setLoading(false);
      }
    },
    [resolveLineaMatchValues]
  );

  useEffect(() => {
    loadData(appliedFilter);
  }, [loadData, appliedFilter]);

  const handleSelectPreset = (nextPreset: PeriodPreset) => {
    setPreset(nextPreset);
    if (nextPreset === 'personalizado') return;

    const end = getTodayLocalISO();
    let start = end;
    if (nextPreset === 'semana') {
      start = getWeekStartLocalISO();
    } else if (nextPreset === 'mes') {
      start = getMonthStartLocalISO();
    } else if (nextPreset === 'anio') {
      start = getYearStartLocalISO();
    }

    setFechaInicio(start);
    setFechaFin(end);
    setAppliedFilter({
      fechaInicio: start,
      fechaFin: end,
      turnoFilter,
      lineaFilter,
    });
  };

  const handleConsultar = (e: React.FormEvent) => {
    e.preventDefault();
    if (fechaInicio > fechaFin) {
      setError('La Fecha Inicio no puede ser mayor que la Fecha Fin.');
      return;
    }
    setAppliedFilter({
      fechaInicio,
      fechaFin,
      turnoFilter,
      lineaFilter,
    });
  };

  const lineaMap = useMemo(() => {
    const map = new Map<string, string>();
    catalogos.lineas.forEach((l) => {
      map.set(l.codigo, l.nombre);
      map.set(l.nombre, l.nombre);
    });
    return map;
  }, [catalogos.lineas]);

  const productoMap = useMemo(() => {
    const map = new Map<string, (typeof catalogos.productos)[number]>();
    catalogos.productos.forEach((p) => map.set(p.codigo, p));
    return map;
  }, [catalogos.productos]);

  const lineaCapacidadMap = useMemo(() => {
    const map = new Map<string, number>();
    catalogos.lineas.forEach((l) => {
      if (l.capacidad_kg_hora) {
        map.set(l.codigo, Number(l.capacidad_kg_hora));
        map.set(l.nombre, Number(l.capacidad_kg_hora));
      }
    });
    catalogos.equipos.forEach((eq) => {
      const isEnf = (eq.tipo_equipo || '').toLowerCase().includes('enfard');
      if (!isEnf) {
        const lineObj = catalogos.lineas.find(
          (l) => l.codigo === eq.linea || l.nombre === eq.linea
        );
        if (!lineObj?.capacidad_kg_hora) {
          map.set(eq.linea, (map.get(eq.linea) || 0) + getCapacidadKgHora(eq));
        }
      }
    });
    return map;
  }, [catalogos.lineas, catalogos.equipos]);

  const globalKpis = useMemo(() => {
    const kgTotal = round2(
      produccionDiaria.reduce((s, r) => s + (Number(r.kg_produccion) || 0), 0)
    );
    const fardosTotal = produccionDiaria.reduce(
      (s, r) => s + (Number(r.fardos_produccion) || 0),
      0
    );
    const horasProgramadasTotal = round2(
      produccionDiaria.reduce((s, r) => s + (Number(r.horas_programadas) || 0), 0)
    );
    const horasEfectivasTotal = round2(
      produccionDiaria.reduce(
        (s, r) => s + (Number(r.horas_efectivas_linea) || 0),
        0
      )
    );

    const paradaDesdeEventos = round2(
      eventosParada.reduce((s, ev) => s + (Number(ev.tiempo_parada_horas) || 0), 0)
    );
    const paradaDesdeProd = round2(
      produccionDiaria.reduce(
        (s, r) => s + (Number(r.tiempo_parada_linea) || 0),
        0
      )
    );
    const tiempoParadaTotal =
      paradaDesdeEventos > 0 ? paradaDesdeEventos : paradaDesdeProd;

    const kgHoraTotal = calculateKgHora(kgTotal, horasEfectivasTotal);
    const fardosHoraTotal = calculateFardosHora(fardosTotal, horasEfectivasTotal);
    const disponibilidadGlobal = calculateDisponibilidad(
      horasEfectivasTotal,
      horasProgramadasTotal
    );

    const produccionTeoricaTotal = produccionDiaria.reduce((s, r) => {
      const capLinea = lineaCapacidadMap.get(r.linea) || 0;
      const effHrs = Number(r.horas_efectivas_linea) || 0;
      return s + calculateProduccionTeorica(effHrs, capLinea);
    }, 0);

    const eficienciaGlobal = calculateEficiencia(kgTotal, produccionTeoricaTotal);
    const oeeGlobal = calculateOEE(disponibilidadGlobal, eficienciaGlobal);

    return {
      kgTotal,
      fardosTotal,
      horasEfectivasTotal,
      tiempoParadaTotal,
      kgHoraTotal,
      fardosHoraTotal,
      disponibilidadGlobal,
      eficienciaGlobal,
      oeeGlobal,
    };
  }, [produccionDiaria, eventosParada, lineaCapacidadMap]);

  const linePerformance = useMemo(() => {
    const baseLineas =
      catalogos.lineas.length > 0
        ? catalogos.lineas
        : Array.from({ length: 6 }, (_, i) => ({
            codigo: `L${i + 1}`,
            nombre: `Línea ${i + 1}`,
            capacidad_kg_hora: 0,
            capacidad_fardos_hora: 0,
          }));

    const filteredLineas =
      appliedFilter.lineaFilter !== 'all'
        ? baseLineas.filter(
            (l) =>
              l.codigo === appliedFilter.lineaFilter ||
              l.nombre === appliedFilter.lineaFilter
          )
        : baseLineas;

    return filteredLineas.map((linea) => {
      const matchLine = (val: string) =>
        val === linea.codigo || val === linea.nombre;

      const rows = produccionDiaria.filter((r) => matchLine(r.linea));
      const evs = eventosParada.filter((ev) => matchLine(ev.linea));

      const kg = round2(rows.reduce((s, r) => s + (Number(r.kg_produccion) || 0), 0));
      const fardos = rows.reduce((s, r) => s + (Number(r.fardos_produccion) || 0), 0);
      const hrsProg = round2(
        rows.reduce((s, r) => s + (Number(r.horas_programadas) || 0), 0)
      );
      const hrsEff = round2(
        rows.reduce((s, r) => s + (Number(r.horas_efectivas_linea) || 0), 0)
      );
      const paradaEv = round2(
        evs.reduce((s, ev) => s + (Number(ev.tiempo_parada_horas) || 0), 0)
      );
      const paradaRow = round2(
        rows.reduce((s, r) => s + (Number(r.tiempo_parada_linea) || 0), 0)
      );
      const parada = paradaEv > 0 ? paradaEv : paradaRow;

      const capKgH =
        lineaCapacidadMap.get(linea.codigo) ||
        lineaCapacidadMap.get(linea.nombre) ||
        Number(linea.capacidad_kg_hora) ||
        0;
      const prodTeorica = calculateProduccionTeorica(hrsEff, capKgH);

      const disp = calculateDisponibilidad(hrsEff, hrsProg);
      const efic = calculateEficiencia(kg, prodTeorica);
      const oee = calculateOEE(disp, efic);

      return {
        codigo: linea.codigo,
        nombre: linea.nombre,
        kg,
        fardos,
        hrsEff,
        parada,
        kgHora: calculateKgHora(kg, hrsEff),
        fardosHora: calculateFardosHora(fardos, hrsEff),
        disp,
        efic,
        oee,
      };
    });
  }, [
    catalogos.lineas,
    produccionDiaria,
    eventosParada,
    lineaCapacidadMap,
    appliedFilter.lineaFilter,
  ]);

  const machinePerformance = useMemo(() => {
    const maquinas = catalogos.equipos.filter((eq) => {
      const tipo = (eq.tipo_equipo || '').toLowerCase();
      return !tipo.includes('enfard');
    });

    const baseList: Equipo[] =
      maquinas.length > 0
        ? maquinas
        : Array.from({ length: 12 }, (_, i) => ({
            codigo: `M${i + 1}`,
            linea: `L${Math.floor(i / 2) + 1}`,
            tipo_equipo: 'Maquina',
            capacidad_kg_hora: 0,
            capacidad_fardos_hora: 0,
            estado: 'Activa',
          }));

    const selectedLineaObj = catalogos.lineas.find(
      (l) =>
        l.codigo === appliedFilter.lineaFilter ||
        l.nombre === appliedFilter.lineaFilter
    );

    const list =
      appliedFilter.lineaFilter !== 'all'
        ? baseList.filter(
            (eq) =>
              eq.linea === appliedFilter.lineaFilter ||
              (selectedLineaObj
                ? eq.linea === selectedLineaObj.codigo ||
                  eq.linea === selectedLineaObj.nombre
                : false)
          )
        : baseList;

    return list.map((eq) => {
      const rows = produccionMaquina.filter((r) => r.equipo === eq.codigo);
      const evs = eventosParada.filter((ev) => ev.equipo === eq.codigo);

      const kg = round2(rows.reduce((s, r) => s + (Number(r.kg_produccion) || 0), 0));
      const paquetes = rows.reduce((s, r) => s + (Number(r.paquetes) || 0), 0);
      const fardos = rows.reduce((s, r) => {
        const prod = productoMap.get(r.codigo_producto);
        const pqFardo = Number(prod?.paquetes_por_fardo) || 0;
        return s + (pqFardo > 0 ? Math.round((Number(r.paquetes) || 0) / pqFardo) : 0);
      }, 0);

      const hrsProg = round2(
        rows.reduce((s, r) => s + (Number(r.horas_programadas) || 0), 0)
      );
      const paradaRow = round2(
        rows.reduce((s, r) => s + (Number(r.tiempo_parada) || 0), 0)
      );
      const paradaEv = round2(
        evs.reduce((s, ev) => s + (Number(ev.tiempo_parada_horas) || 0), 0)
      );
      const parada = paradaEv > 0 ? paradaEv : paradaRow;

      const hrsEff = calculateHorasEfectivas(hrsProg, paradaRow);
      const capKgH = getCapacidadKgHora(eq);
      const prodTeorica = calculateProduccionTeorica(hrsEff, capKgH);
      const disp = calculateDisponibilidad(hrsEff, hrsProg);
      const efic = calculateEficiencia(kg, prodTeorica);
      const oee = calculateOEE(disp, efic);

      return {
        codigo: eq.codigo,
        lineaNombre: lineaMap.get(eq.linea) || eq.linea,
        estado: eq.estado || 'Activa',
        paquetes,
        fardos,
        kg,
        hrsEff,
        parada,
        kgHora: calculateKgHora(kg, hrsEff),
        disp,
        efic,
        oee,
      };
    });
  }, [
    catalogos.equipos,
    catalogos.lineas,
    produccionMaquina,
    eventosParada,
    lineaMap,
    productoMap,
    appliedFilter.lineaFilter,
  ]);

  const maxLineKg = useMemo(
    () => Math.max(1, ...linePerformance.map((l) => l.kg)),
    [linePerformance]
  );

  const rangeLabel =
    appliedFilter.fechaInicio === appliedFilter.fechaFin
      ? appliedFilter.fechaInicio
      : `${appliedFilter.fechaInicio} al ${appliedFilter.fechaFin}`;

  const filterSummaryText = `${rangeLabel} · ${
    appliedFilter.turnoFilter === 'all' ? 'Todos los turnos' : appliedFilter.turnoFilter
  } · ${
    appliedFilter.lineaFilter === 'all'
      ? 'Todas las líneas'
      : lineaMap.get(appliedFilter.lineaFilter) || appliedFilter.lineaFilter
  }`;

  const kpiCards = [
    {
      label: 'Kg Producción Total',
      value: `${formatNumber(globalKpis.kgTotal, 1)} kg`,
      sub: `${produccionDiaria.length} registros en el período`,
      tone: 'text-slate-900',
    },
    {
      label: 'Fardos Totales',
      value: formatInt(globalKpis.fardosTotal),
      sub: 'Empaque terminado',
      tone: 'text-slate-900',
    },
    {
      label: 'Horas Efectivas',
      value: `${formatNumber(globalKpis.horasEfectivasTotal, 2)} h`,
      sub: 'Tiempo neto de marcha',
      tone: 'text-slate-900',
    },
    {
      label: 'Tiempo de Parada Total',
      value: `${formatNumber(globalKpis.tiempoParadaTotal, 2)} h`,
      sub: `${eventosParada.length} eventos registrados`,
      tone: globalKpis.tiempoParadaTotal > 0 ? 'text-amber-700' : 'text-slate-900',
    },
    {
      label: 'Kg / Hora Total',
      value: `${formatNumber(globalKpis.kgHoraTotal, 1)}`,
      sub: 'Productividad másica',
      tone: 'text-slate-900',
    },
    {
      label: 'Fardos / Hora Total',
      value: `${formatNumber(globalKpis.fardosHoraTotal, 1)}`,
      sub: 'Ritmo de enfardado',
      tone: 'text-slate-900',
    },
    {
      label: 'Disponibilidad Global',
      value: `${formatNumber(globalKpis.disponibilidadGlobal, 1)}%`,
      sub: 'Horas Efectivas / Prog.',
      tone: getOeeTextClass(globalKpis.disponibilidadGlobal),
    },
    {
      label: 'Eficiencia Global',
      value: `${formatNumber(globalKpis.eficienciaGlobal, 1)}%`,
      sub: 'Prod. Real / Teórica',
      tone: getOeeTextClass(globalKpis.eficienciaGlobal),
    },
    {
      label: 'OEE Global',
      value: `${formatNumber(globalKpis.oeeGlobal, 1)}%`,
      sub: 'Disp. × Eficiencia / 100',
      tone: getOeeTextClass(globalKpis.oeeGlobal),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Filtro Avanzado de Rango y Botón Consultar */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {PERIOD_PRESETS.map((p) => {
              const active = preset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectPreset(p.id)}
                  className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          {canRegisterProduction && (
            <button
              type="button"
              onClick={onNavigateToProduction}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <span>Registrar Producción</span>
            </button>
          )}
        </div>

        <form
          onSubmit={handleConsultar}
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 items-end"
        >
          <label className="block">
            <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-600">
              <Calendar className="h-3.5 w-3.5 text-slate-400" />
              Fecha Inicio
            </span>
            <input
              type="date"
              value={fechaInicio}
              onChange={(e) => {
                setFechaInicio(e.target.value);
                setPreset('personalizado');
              }}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </label>

          <label className="block">
            <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-600">
              <Calendar className="h-3.5 w-3.5 text-slate-400" />
              Fecha Fin
            </span>
            <input
              type="date"
              value={fechaFin}
              onChange={(e) => {
                setFechaFin(e.target.value);
                setPreset('personalizado');
              }}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </label>

          <label className="block">
            <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-600">
              <Clock className="h-3.5 w-3.5 text-slate-400" />
              Turno
            </span>
            <select
              value={turnoFilter}
              onChange={(e) => setTurnoFilter(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            >
              <option value="all">Todos los turnos</option>
              {catalogos.turnos.map((t) => (
                <option key={t.codigo} value={t.nombre}>
                  {t.nombre} ({t.horas}h)
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-600">
              <Layers className="h-3.5 w-3.5 text-slate-400" />
              Línea
            </span>
            <select
              value={lineaFilter}
              onChange={(e) => setLineaFilter(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            >
              <option value="all">Todas las líneas</option>
              {catalogos.lineas.map((l) => (
                <option key={l.codigo} value={l.codigo}>
                  {l.nombre}
                </option>
              ))}
            </select>
          </label>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
          >
            <Search className="h-4 w-4" />
            <span>{loading ? 'Consultando...' : 'Consultar'}</span>
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 border-t border-slate-100 pt-2.5">
          <span>
            Período activo: <strong className="text-slate-700">{filterSummaryText}</strong>
          </span>
          {error && <span className="font-semibold text-red-700">{error}</span>}
        </div>
      </section>

      {/* 9 Tarjetas KPI Globales */}
      <section aria-label="Indicadores Globales OEE">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {kpiCards.map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col justify-between"
            >
              <span className="text-xs font-medium text-slate-500">{kpi.label}</span>
              <div
                className={`mt-2 font-mono text-xl font-bold tracking-tight tabular-nums sm:text-2xl ${kpi.tone}`}
              >
                {loading ? '...' : kpi.value}
              </div>
              <span className="mt-1.5 text-[11px] text-slate-500">{kpi.sub}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Gráficos comparativos: Líneas y Máquinas */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Comparativo de OEE y Producción por Línea
              </h2>
              <p className="text-xs text-slate-500">
                Acumulado en el período por línea de empaque
              </p>
            </div>
            <Activity className="h-5 w-5 text-blue-600 shrink-0" />
          </div>

          <div className="mt-4 space-y-4">
            {linePerformance.map((line) => {
              const kgWidth = Math.min(100, (line.kg / maxLineKg) * 100);
              const oeeWidth = Math.min(100, Math.max(0, line.oee));
              return (
                <div key={line.codigo} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800">{line.nombre}</span>
                    <div className="flex items-center gap-3 font-mono tabular-nums text-slate-600">
                      <span>{formatNumber(line.kg, 0)} kg</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-semibold ${getOeeTextClass(line.oee)}`}>
                        OEE {formatNumber(line.oee, 1)}%
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div
                      className="h-2.5 w-full overflow-hidden rounded bg-slate-100"
                      title={`Producción: ${line.kg} kg`}
                    >
                      <div
                        className="h-full bg-blue-600 transition-all duration-300"
                        style={{ width: `${kgWidth}%` }}
                      />
                    </div>
                    <div
                      className="h-2.5 w-full overflow-hidden rounded bg-slate-100"
                      title={`OEE: ${line.oee}%`}
                    >
                      <div
                        className={`h-full transition-all duration-300 ${getOeeBarClass(
                          line.oee
                        )}`}
                        style={{ width: `${oeeWidth}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-4 flex items-center gap-4 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-xs bg-blue-600" />
              Barra izquierda: Kg Producidos
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-xs bg-emerald-600" />
              Barra derecha: OEE (%)
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                OEE Comparativo por Máquina
              </h2>
              <p className="text-xs text-slate-500">
                Desempeño individual de máquinas empaquetadoras
              </p>
            </div>
            <span className="font-mono text-xs font-medium text-slate-500">
              {machinePerformance.length} equipos
            </span>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
            {machinePerformance.map((m) => (
              <div
                key={m.codigo}
                className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-slate-900 truncate">
                    {m.codigo}
                  </span>
                  <span
                    className={`font-mono text-xs font-bold tabular-nums ${getOeeTextClass(
                      m.oee
                    )}`}
                  >
                    {formatNumber(m.oee, 0)}%
                  </span>
                </div>
                <div className="mt-1.5 h-2 w-full overflow-hidden rounded bg-slate-200">
                  <div
                    className={`h-full transition-all duration-300 ${getOeeBarClass(
                      m.oee
                    )}`}
                    style={{ width: `${Math.min(100, Math.max(0, m.oee))}%` }}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] text-slate-500 tabular-nums">
                  <span>{formatNumber(m.kg, 0)} kg</span>
                  <span>{formatNumber(m.kgHora, 0)} kg/h</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Tabla Rendimiento por Línea */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            Rendimiento por Línea
          </h2>
          <span className="text-xs text-slate-500">{filterSummaryText}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 font-semibold">Línea</th>
                <th className="px-4 py-3 font-semibold text-right">Kg Prod.</th>
                <th className="px-4 py-3 font-semibold text-right">Fardos</th>
                <th className="px-4 py-3 font-semibold text-right">Hrs Efectivas</th>
                <th className="px-4 py-3 font-semibold text-right">Parada (h)</th>
                <th className="px-4 py-3 font-semibold text-right">Kg/h</th>
                <th className="px-4 py-3 font-semibold text-right">Fardos/h</th>
                <th className="px-4 py-3 font-semibold text-right">Disp. %</th>
                <th className="px-4 py-3 font-semibold text-right">Efic. %</th>
                <th className="px-4 py-3 font-semibold text-right">OEE %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {linePerformance.map((row) => (
                <tr key={row.codigo} className="hover:bg-slate-50/80">
                  <td className="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                    {row.nombre}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-800">
                    {formatNumber(row.kg, 1)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-800">
                    {formatInt(row.fardos)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                    {formatNumber(row.hrsEff, 2)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-amber-700">
                    {formatNumber(row.parada, 2)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-800">
                    {formatNumber(row.kgHora, 1)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-800">
                    {formatNumber(row.fardosHora, 1)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                    {formatNumber(row.disp, 1)}%
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                    {formatNumber(row.efic, 1)}%
                  </td>
                  <td
                    className={`px-4 py-2.5 text-right font-mono font-bold tabular-nums ${getOeeTextClass(
                      row.oee
                    )}`}
                  >
                    {formatNumber(row.oee, 1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Tabla Rendimiento por Máquina */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            Rendimiento por Máquina
          </h2>
          <span className="text-xs text-slate-500">Desglose acumulado</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 font-semibold">Máquina</th>
                <th className="px-4 py-3 font-semibold">Línea</th>
                <th className="px-4 py-3 font-semibold text-right">Paquetes</th>
                <th className="px-4 py-3 font-semibold text-right">Kg Prod.</th>
                <th className="px-4 py-3 font-semibold text-right">Hrs Efectivas</th>
                <th className="px-4 py-3 font-semibold text-right">Parada (h)</th>
                <th className="px-4 py-3 font-semibold text-right">Kg/h</th>
                <th className="px-4 py-3 font-semibold text-right">Disp. %</th>
                <th className="px-4 py-3 font-semibold text-right">Efic. %</th>
                <th className="px-4 py-3 font-semibold text-right">OEE %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {machinePerformance.map((row) => (
                <tr key={row.codigo} className="hover:bg-slate-50/80">
                  <td className="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                    {row.codigo}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                    {row.lineaNombre}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-800">
                    {formatInt(row.paquetes)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-800">
                    {formatNumber(row.kg, 1)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                    {formatNumber(row.hrsEff, 2)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-amber-700">
                    {formatNumber(row.parada, 2)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-800">
                    {formatNumber(row.kgHora, 1)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                    {formatNumber(row.disp, 1)}%
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                    {formatNumber(row.efic, 1)}%
                  </td>
                  <td
                    className={`px-4 py-2.5 text-right font-mono font-bold tabular-nums ${getOeeTextClass(
                      row.oee
                    )}`}
                  >
                    {formatNumber(row.oee, 1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Eventos y Fallas del Período */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Eventos y Fallas del Período ({eventosParada.length})
            </h2>
            <p className="text-xs text-slate-500">
              Paradas registradas entre {rangeLabel}
            </p>
          </div>
          {canManageDowntime && (
            <button
              type="button"
              onClick={onNavigateToDowntime}
              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              Ir a Control de Paradas
            </button>
          )}
        </div>

        {eventosParada.length === 0 ? (
          <div className="p-8 text-center">
            <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600" />
            <p className="mt-2 text-sm font-semibold text-slate-800">
              Sin paradas registradas en este período
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Los eventos de falla o paradas operacionales aparecerán aquí cuando se registren.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {eventosParada.map((ev) => {
              const isOpen = (ev.estado || '').toUpperCase() === 'ABIERTO';
              const isHigh = (ev.prioridad || '').toUpperCase() === 'ALTA';
              return (
                <div
                  key={String(ev.id)}
                  className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-slate-900">
                        {ev.codigo_evento}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className="font-mono text-slate-500">{ev.fecha}</span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className="font-semibold text-slate-800">{ev.equipo}</span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className="text-slate-600">
                        {lineaMap.get(ev.linea) || ev.linea}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          isHigh ? 'text-red-700' : 'text-amber-700'
                        }`}
                      >
                        <AlertCircle className="h-3.5 w-3.5" />
                        Prioridad {ev.prioridad}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">
                      {ev.tipo_evento} · {ev.tipo_falla}
                      {ev.causa ? ` · ${ev.causa}` : ''}
                      {ev.observacion ? ` — ${ev.observacion}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-4 text-xs shrink-0">
                    <span className="font-mono tabular-nums text-slate-500">
                      {new Date(ev.hora_parada).toLocaleTimeString('es-ES', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900">
                      {ev.tiempo_parada_horas !== null &&
                      ev.tiempo_parada_horas !== undefined
                        ? `${formatNumber(Number(ev.tiempo_parada_horas), 2)} h`
                        : 'En curso'}
                    </span>
                    <span
                      className={`font-semibold ${
                        isOpen ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      {ev.estado}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
