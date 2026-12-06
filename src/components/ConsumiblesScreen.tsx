import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Edit3,
  FileText,
  Layers,
  Package,
  Plus,
  Search,
  Trash2,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  createRegistroConsumible,
  deleteRegistroConsumible,
  fetchRegistroConsumibles,
  updateRegistroConsumible,
} from '../lib/dataService';
import {
  formatInt,
  formatNumber,
  getMonthStartLocalISO,
  getTodayLocalISO,
  isRowActive,
  round2,
} from '../lib/oee';
import { isSupabaseConfigured } from '../lib/supabase';
import type {
  CatalogosState,
  ConsumibleCatalogo,
  RegistroConsumible,
  UserSession,
} from '../types/database';

interface ConsumiblesScreenProps {
  catalogos: CatalogosState;
  userSession: UserSession;
  mostrarCostosConsumibles?: boolean;
  onDataChanged?: () => void;
}

const MOTIVOS_CAMBIO = [
  'Desgaste normal',
  'Rotura/Falla',
  'Preventivo',
] as const;

export const ConsumiblesScreen: React.FC<ConsumiblesScreenProps> = ({
  catalogos,
  userSession,
  mostrarCostosConsumibles = false,
  onDataChanged,
}) => {
  const isOperator = userSession.rol === 'Operador';
  const todayISO = getTodayLocalISO();

  const activeTurnos = useMemo(
    () => catalogos.turnos.filter((t) => isRowActive(t)),
    [catalogos.turnos]
  );

  const activeEquipos = useMemo(
    () => catalogos.equipos.filter((e) => isRowActive(e)),
    [catalogos.equipos]
  );

  const activeConsumibles = useMemo(
    () => catalogos.consumibles.filter((c) => c.activo !== false),
    [catalogos.consumibles]
  );

  const lineaMap = useMemo(() => {
    const map = new Map<string, string>();
    catalogos.lineas.forEach((l) => {
      map.set(l.codigo, l.nombre);
      map.set(l.nombre, l.nombre);
    });
    return map;
  }, [catalogos.lineas]);

  const equipoMap = useMemo(() => {
    const map = new Map<string, (typeof catalogos.equipos)[number]>();
    catalogos.equipos.forEach((e) => map.set(e.codigo, e));
    return map;
  }, [catalogos.equipos]);

  const consumibleMap = useMemo(() => {
    const map = new Map<string, ConsumibleCatalogo>();
    catalogos.consumibles.forEach((c) => map.set(c.codigo, c));
    return map;
  }, [catalogos.consumibles]);

  const operadorOptions = useMemo(() => {
    const names = new Set<string>();
    const ops = catalogos.personal.filter((p) =>
      (p.rol || '').toLowerCase().includes('oper')
    );
    const source = ops.length > 0 ? ops : catalogos.personal;
    source.forEach((p) => {
      if (p.nombre && p.nombre.trim()) names.add(p.nombre.trim());
    });
    if (userSession.nombre_completo.trim()) {
      names.add(userSession.nombre_completo.trim());
    }
    return Array.from(names).sort();
  }, [catalogos.personal, userSession.nombre_completo]);

  const defaultLineaCode = useMemo(() => {
    if (
      isOperator &&
      userSession.linea_asignada &&
      userSession.linea_asignada !== 'Todas'
    ) {
      const assigned = catalogos.lineas.find(
        (l) =>
          l.codigo === userSession.linea_asignada ||
          l.nombre === userSession.linea_asignada
      );
      if (assigned) return assigned.codigo;
    }
    return catalogos.lineas[0]?.codigo || '';
  }, [isOperator, userSession.linea_asignada, catalogos.lineas]);

  // Formulario de registro
  const [fecha, setFecha] = useState<string>(todayISO);
  const [turno, setTurno] = useState<string>(
    activeTurnos[0]?.nombre || activeTurnos[0]?.codigo || ''
  );
  const [lineaCodigo, setLineaCodigo] = useState<string>(defaultLineaCode);
  const [equipo, setEquipo] = useState<string>('');
  const [codigoConsumible, setCodigoConsumible] = useState<string>(
    activeConsumibles[0]?.codigo || ''
  );
  const [cantidad, setCantidad] = useState<string>('1');
  const [motivo, setMotivo] = useState<string>('Desgaste normal');
  const [operador, setOperador] = useState<string>(userSession.nombre_completo);
  const [operadorManual, setOperadorManual] = useState<string>('');
  const [observaciones, setObservaciones] = useState<string>('');

  const [saving, setSaving] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  // Filtros de historial e indicadores
  const [filterInicio, setFilterInicio] = useState<string>(getMonthStartLocalISO);
  const [filterFin, setFilterFin] = useState<string>(todayISO);
  const [filterLinea, setFilterLinea] = useState<string>('all');
  const [filterMotivo, setFilterMotivo] = useState<string>('all');
  const [filterOperador, setFilterOperador] = useState<string>('all');

  const [registros, setRegistros] = useState<RegistroConsumible[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [listError, setListError] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState<boolean>(false);

  // Modal edición y eliminación
  const [editingRow, setEditingRow] = useState<RegistroConsumible | null>(null);
  const [editForm, setEditForm] = useState<{
    fecha: string;
    turno: string;
    equipo: string;
    codigo_consumible: string;
    cantidad: string;
    motivo_cambio: string;
    operador: string;
    observaciones: string;
  }>({
    fecha: todayISO,
    turno: '',
    equipo: '',
    codigo_consumible: '',
    cantidad: '1',
    motivo_cambio: 'Desgaste normal',
    operador: '',
    observaciones: '',
  });
  const [updatingEdit, setUpdatingEdit] = useState<boolean>(false);
  const [confirmDeleteRow, setConfirmDeleteRow] =
    useState<RegistroConsumible | null>(null);
  const [deletingId, setDeletingId] = useState<string | number | null>(null);

  useEffect(() => {
    if (!turno && activeTurnos.length > 0) {
      setTurno(activeTurnos[0].nombre || activeTurnos[0].codigo);
    }
  }, [activeTurnos, turno]);

  useEffect(() => {
    if (!lineaCodigo && defaultLineaCode) {
      setLineaCodigo(defaultLineaCode);
    }
  }, [defaultLineaCode, lineaCodigo]);

  useEffect(() => {
    if (!codigoConsumible && activeConsumibles.length > 0) {
      setCodigoConsumible(activeConsumibles[0].codigo);
    }
  }, [activeConsumibles, codigoConsumible]);

  const equipmentsForSelectedLine = useMemo(() => {
    if (!lineaCodigo || lineaCodigo === 'all') return activeEquipos;
    const lineObj = catalogos.lineas.find(
      (l) => l.codigo === lineaCodigo || l.nombre === lineaCodigo
    );
    return activeEquipos.filter(
      (eq) =>
        eq.linea === lineaCodigo ||
        (lineObj ? eq.linea === lineObj.codigo || eq.linea === lineObj.nombre : false)
    );
  }, [activeEquipos, lineaCodigo, catalogos.lineas]);

  useEffect(() => {
    if (
      equipmentsForSelectedLine.length > 0 &&
      !equipmentsForSelectedLine.some((eq) => eq.codigo === equipo)
    ) {
      setEquipo(equipmentsForSelectedLine[0].codigo);
    }
  }, [equipmentsForSelectedLine, equipo]);

  const detectedLineaCode =
    equipoMap.get(equipo)?.linea ||
    (lineaCodigo && lineaCodigo !== 'all' ? lineaCodigo : 'L1');
  const detectedLineaLabel =
    lineaMap.get(detectedLineaCode) || detectedLineaCode || 'Sin línea asignada';

  const selectedConsumibleObj = consumibleMap.get(codigoConsumible);
  const liveCost = round2(
    (Number(cantidad) || 0) * (Number(selectedConsumibleObj?.costo_unitario) || 0)
  );

  const loadRegistros = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    setLoading(true);
    setListError(null);
    try {
      const data = await fetchRegistroConsumibles({
        fechaInicio: filterInicio,
        fechaFin: filterFin,
      });
      setRegistros(data);
    } catch (err) {
      setListError(
        err instanceof Error
          ? err.message
          : 'Error al cargar historial de consumibles.'
      );
    } finally {
      setLoading(false);
    }
  }, [filterInicio, filterFin]);

  useEffect(() => {
    loadRegistros();
  }, [loadRegistros]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSupabaseConfigured) {
      setFormError('Configura Supabase antes de guardar registros.');
      return;
    }

    const qty = Number(cantidad);
    if (!equipo || !codigoConsumible || !Number.isFinite(qty) || qty <= 0) {
      setFormError(
        'Selecciona equipo, consumible y una cantidad válida mayor a 0.'
      );
      return;
    }

    const resolvedOperator = isOperator
      ? userSession.nombre_completo
      : operador === '__manual__'
        ? operadorManual.trim()
        : operador.trim();

    setSaving(true);
    setFormError(null);
    setSaveSuccess(null);

    try {
      await createRegistroConsumible({
        fecha,
        turno: turno || activeTurnos[0]?.nombre || 'Turno 1',
        linea: detectedLineaCode || 'L1',
        equipo,
        codigo_consumible: codigoConsumible,
        cantidad: qty,
        motivo_cambio: motivo,
        operador: resolvedOperator || null,
        observaciones: observaciones.trim() || null,
      });

      setSaveSuccess(
        `Consumo registrado: ${qty} ${selectedConsumibleObj?.unidad || 'und'} de ${
          selectedConsumibleObj?.descripcion || codigoConsumible
        } en ${equipo} (${detectedLineaLabel}).`
      );
      setCantidad('1');
      setObservaciones('');
      await loadRegistros();
      onDataChanged?.();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Error al registrar consumible.'
      );
    } finally {
      setSaving(false);
    }
  };

  const operatorFilterOptions = useMemo(() => {
    const set = new Set<string>(operadorOptions);
    registros.forEach((r) => {
      if (r.operador && r.operador.trim()) set.add(r.operador.trim());
    });
    return Array.from(set).sort();
  }, [operadorOptions, registros]);

  const filteredRegistros = useMemo(() => {
    return registros.filter((r) => {
      if (filterMotivo !== 'all' && r.motivo_cambio !== filterMotivo) {
        return false;
      }
      if (filterOperador !== 'all') {
        const opName = (r.operador || '').trim();
        if (opName !== filterOperador) return false;
      }
      if (filterLinea !== 'all') {
        const lineObj = catalogos.lineas.find(
          (l) => l.codigo === filterLinea || l.nombre === filterLinea
        );
        const matchesLine =
          r.linea === filterLinea ||
          (lineObj
            ? r.linea === lineObj.codigo || r.linea === lineObj.nombre
            : false);
        if (!matchesLine) return false;
      }
      return true;
    });
  }, [registros, filterLinea, filterMotivo, filterOperador, catalogos.lineas]);

  // 1. Ranking de Máquinas
  const machineRanking = useMemo(() => {
    const map = new Map<
      string,
      {
        equipo: string;
        linea: string;
        registros: number;
        roturas: number;
        cantidadTotal: number;
        costoTotal: number;
      }
    >();

    for (const r of filteredRegistros) {
      const cat = consumibleMap.get(r.codigo_consumible);
      const qty = Number(r.cantidad) || 0;
      const costo = round2(qty * (Number(cat?.costo_unitario) || 0));
      const isRotura = (r.motivo_cambio || '').toLowerCase().includes('rotura');
      const existing = map.get(r.equipo);
      if (existing) {
        existing.registros += 1;
        existing.roturas += isRotura ? 1 : 0;
        existing.cantidadTotal = round2(existing.cantidadTotal + qty);
        existing.costoTotal = round2(existing.costoTotal + costo);
      } else {
        map.set(r.equipo, {
          equipo: r.equipo,
          linea: lineaMap.get(r.linea) || r.linea,
          registros: 1,
          roturas: isRotura ? 1 : 0,
          cantidadTotal: round2(qty),
          costoTotal: costo,
        });
      }
    }

    return Array.from(map.values()).sort(
      (a, b) =>
        b.roturas - a.roturas ||
        b.registros - a.registros ||
        b.cantidadTotal - a.cantidadTotal
    );
  }, [filteredRegistros, consumibleMap, lineaMap]);

  // 2. Consumo por tipo de consumible
  const consumableSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        codigo: string;
        descripcion: string;
        categoria: string;
        unidad: string;
        eventos: number;
        cantidadTotal: number;
        costoTotal: number;
      }
    >();

    for (const r of filteredRegistros) {
      const cat = consumibleMap.get(r.codigo_consumible);
      const qty = Number(r.cantidad) || 0;
      const costo = round2(qty * (Number(cat?.costo_unitario) || 0));
      const existing = map.get(r.codigo_consumible);
      if (existing) {
        existing.eventos += 1;
        existing.cantidadTotal = round2(existing.cantidadTotal + qty);
        existing.costoTotal = round2(existing.costoTotal + costo);
      } else {
        map.set(r.codigo_consumible, {
          codigo: r.codigo_consumible,
          descripcion: cat?.descripcion || r.codigo_consumible,
          categoria: cat?.categoria || 'General',
          unidad: cat?.unidad || 'Und',
          eventos: 1,
          cantidadTotal: round2(qty),
          costoTotal: costo,
        });
      }
    }

    return Array.from(map.values()).sort(
      (a, b) => b.cantidadTotal - a.cantidadTotal
    );
  }, [filteredRegistros, consumibleMap]);

  // 3. Consumo por Línea
  const lineSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        linea: string;
        eventos: number;
        roturas: number;
        cantidadTotal: number;
        costoTotal: number;
      }
    >();

    for (const r of filteredRegistros) {
      const cat = consumibleMap.get(r.codigo_consumible);
      const qty = Number(r.cantidad) || 0;
      const costo = round2(qty * (Number(cat?.costo_unitario) || 0));
      const isRotura = (r.motivo_cambio || '').toLowerCase().includes('rotura');
      const lineLabel = lineaMap.get(r.linea) || r.linea;
      const existing = map.get(lineLabel);
      if (existing) {
        existing.eventos += 1;
        existing.roturas += isRotura ? 1 : 0;
        existing.cantidadTotal = round2(existing.cantidadTotal + qty);
        existing.costoTotal = round2(existing.costoTotal + costo);
      } else {
        map.set(lineLabel, {
          linea: lineLabel,
          eventos: 1,
          roturas: isRotura ? 1 : 0,
          cantidadTotal: round2(qty),
          costoTotal: costo,
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => b.eventos - a.eventos);
  }, [filteredRegistros, consumibleMap, lineaMap]);

  // 4. Consumo por Operador
  const operatorSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        operador: string;
        eventos: number;
        roturas: number;
        cantidadTotal: number;
        costoTotal: number;
      }
    >();

    for (const r of filteredRegistros) {
      const cat = consumibleMap.get(r.codigo_consumible);
      const qty = Number(r.cantidad) || 0;
      const costo = round2(qty * (Number(cat?.costo_unitario) || 0));
      const isRotura = (r.motivo_cambio || '').toLowerCase().includes('rotura');
      const opLabel = (r.operador || '').trim() || 'Sin asignar';
      const existing = map.get(opLabel);
      if (existing) {
        existing.eventos += 1;
        existing.roturas += isRotura ? 1 : 0;
        existing.cantidadTotal = round2(existing.cantidadTotal + qty);
        existing.costoTotal = round2(existing.costoTotal + costo);
      } else {
        map.set(opLabel, {
          operador: opLabel,
          eventos: 1,
          roturas: isRotura ? 1 : 0,
          cantidadTotal: round2(qty),
          costoTotal: costo,
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => b.eventos - a.eventos);
  }, [filteredRegistros, consumibleMap]);

  // 5. Desglose por Motivo / Tipo de Fallo
  const motiveSummary = useMemo(() => {
    const map = new Map<
      string,
      { motivo: string; eventos: number; cantidadTotal: number }
    >();
    for (const r of filteredRegistros) {
      const key = r.motivo_cambio || 'Otro';
      const qty = Number(r.cantidad) || 0;
      const cur = map.get(key);
      if (cur) {
        cur.eventos += 1;
        cur.cantidadTotal = round2(cur.cantidadTotal + qty);
      } else {
        map.set(key, { motivo: key, eventos: 1, cantidadTotal: round2(qty) });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.eventos - a.eventos);
  }, [filteredRegistros]);

  const totals = useMemo(() => {
    const totalEventos = filteredRegistros.length;
    const totalRoturas = filteredRegistros.filter((r) =>
      (r.motivo_cambio || '').toLowerCase().includes('rotura')
    ).length;
    const totalCantidad = round2(
      filteredRegistros.reduce((s, r) => s + (Number(r.cantidad) || 0), 0)
    );
    const totalCosto = round2(lineSummary.reduce((s, r) => s + r.costoTotal, 0));
    const pctRoturas =
      totalEventos > 0 ? round2((totalRoturas / totalEventos) * 100) : 0;
    return {
      totalEventos,
      totalRoturas,
      totalCantidad,
      totalCosto,
      pctRoturas,
    };
  }, [filteredRegistros, lineSummary]);

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      const { generateConsumiblesPdfReport } = await import('../lib/pdfReport');
      const filtrosTexto = [
        `Línea: ${filterLinea === 'all' ? 'Todas' : lineaMap.get(filterLinea) || filterLinea}`,
        `Motivo: ${filterMotivo === 'all' ? 'Todos' : filterMotivo}`,
        `Operador: ${filterOperador === 'all' ? 'Todos' : filterOperador}`,
      ].join(' · ');

      generateConsumiblesPdfReport({
        fechaInicio: filterInicio,
        fechaFin: filterFin,
        filtrosTexto,
        emitidoPor: `${userSession.nombre_completo} (${userSession.rol})`,
        mostrarCostos: mostrarCostosConsumibles,
        totalEventos: totals.totalEventos,
        totalRoturas: totals.totalRoturas,
        totalCantidad: totals.totalCantidad,
        totalCosto: totals.totalCosto,
        machineRanking,
        consumableSummary,
        lineSummary,
        operatorSummary,
        detailRows: filteredRegistros.map((r) => {
          const cat = consumibleMap.get(r.codigo_consumible);
          const qty = Number(r.cantidad) || 0;
          return {
            fecha: r.fecha,
            turno: r.turno,
            linea: lineaMap.get(r.linea) || r.linea,
            equipo: r.equipo,
            consumible: cat?.descripcion || r.codigo_consumible,
            motivo: r.motivo_cambio,
            cantidad: qty,
            unidad: cat?.unidad || 'Und',
            costo: round2(qty * (Number(cat?.costo_unitario) || 0)),
            operador: r.operador || '—',
          };
        }),
      });
    } finally {
      setExportingPdf(false);
    }
  };

  const openEditModal = (row: RegistroConsumible) => {
    setEditingRow(row);
    setEditForm({
      fecha: row.fecha,
      turno: row.turno,
      equipo: row.equipo,
      codigo_consumible: row.codigo_consumible,
      cantidad: String(row.cantidad),
      motivo_cambio: row.motivo_cambio,
      operador: row.operador || '',
      observaciones: row.observaciones || '',
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow?.id) return;
    const qty = Number(editForm.cantidad);
    if (!Number.isFinite(qty) || qty <= 0) {
      setListError('La cantidad debe ser mayor a cero.');
      return;
    }

    setUpdatingEdit(true);
    setListError(null);
    try {
      const eqObj = equipoMap.get(editForm.equipo);
      await updateRegistroConsumible(editingRow.id, {
        fecha: editForm.fecha,
        turno: editForm.turno,
        linea: eqObj?.linea || editingRow.linea,
        equipo: editForm.equipo,
        codigo_consumible: editForm.codigo_consumible,
        cantidad: qty,
        motivo_cambio: editForm.motivo_cambio,
        operador: editForm.operador.trim() || null,
        observaciones: editForm.observaciones.trim() || null,
      });
      setEditingRow(null);
      await loadRegistros();
      onDataChanged?.();
    } catch (err) {
      setListError(
        err instanceof Error ? err.message : 'Error al actualizar registro.'
      );
    } finally {
      setUpdatingEdit(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!confirmDeleteRow?.id) return;
    setDeletingId(confirmDeleteRow.id);
    setListError(null);
    try {
      await deleteRegistroConsumible(confirmDeleteRow.id);
      setConfirmDeleteRow(null);
      await loadRegistros();
      onDataChanged?.();
    } catch (err) {
      setListError(
        err instanceof Error ? err.message : 'Error al eliminar registro.'
      );
    } finally {
      setDeletingId(null);
    }
  };

  const lockedOperatorLine =
    isOperator &&
    userSession.linea_asignada &&
    userSession.linea_asignada !== 'Todas';

  return (
    <div className="space-y-6">
      {/* Formulario de Registro de Consumible / Repuesto */}
      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-slate-200 bg-white p-5 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Wrench className="h-5 w-5 text-blue-600" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Registrar Cambio o Uso de Consumible / Repuesto
              </h2>
              <p className="text-xs text-slate-500">
                Selecciona la línea, equipo (máquina o enfardadora) y operador asignado en el turno
              </p>
            </div>
          </div>
          <span className="font-mono text-xs font-semibold text-slate-700">
            Línea activa:{' '}
            <strong className="text-blue-600">{detectedLineaLabel}</strong>
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">
              Fecha
            </span>
            <input
              type="date"
              required
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
            />
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">
              Turno
            </span>
            <select
              required
              value={turno}
              onChange={(e) => setTurno(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {activeTurnos.map((t) => (
                <option key={t.codigo} value={t.nombre || t.codigo}>
                  {t.nombre}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">
              Línea de Empaque
            </span>
            <select
              value={lineaCodigo}
              disabled={Boolean(lockedOperatorLine)}
              onChange={(e) => setLineaCodigo(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
            >
              {!lockedOperatorLine && (
                <option value="all">Todas las líneas</option>
              )}
              {catalogos.lineas.map((l) => (
                <option key={l.codigo} value={l.codigo}>
                  {l.nombre} ({l.codigo})
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">
              Equipo / Máquina / Enfardadora
            </span>
            <select
              required
              value={equipo}
              onChange={(e) => setEquipo(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold"
            >
              <option value="">Seleccionar equipo...</option>
              {equipmentsForSelectedLine.map((eq) => (
                <option key={eq.codigo} value={eq.codigo}>
                  {eq.codigo} · {eq.tipo_equipo || 'Máquina'} (
                  {lineaMap.get(eq.linea) || eq.linea})
                </option>
              ))}
            </select>
          </label>

          <label className="block sm:col-span-2">
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">
              Consumible / Repuesto
            </span>
            <select
              required
              value={codigoConsumible}
              onChange={(e) => setCodigoConsumible(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Seleccionar consumible del catálogo...</option>
              {activeConsumibles.map((c) => (
                <option key={String(c.id)} value={c.codigo}>
                  {c.codigo} · {c.descripcion} ({c.categoria} · {c.unidad}
                  {mostrarCostosConsumibles
                    ? ` · $${formatNumber(Number(c.costo_unitario) || 0, 2)}`
                    : ''}
                  )
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">
              Cantidad ({selectedConsumibleObj?.unidad || 'Unidad'})
            </span>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={cantidad}
              onChange={(e) => setCantidad(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
            />
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">
              Motivo de Cambio
            </span>
            <select
              required
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {MOTIVOS_CAMBIO.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>

          <div className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">
              Operador Asignado
            </span>
            {isOperator ? (
              <input
                type="text"
                readOnly
                value={userSession.nombre_completo}
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm"
              />
            ) : (
              <div className="space-y-1.5">
                <select
                  value={operador}
                  onChange={(e) => setOperador(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Seleccionar operador...</option>
                  {operadorOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                  <option value="__manual__">Otro (escribir nombre)...</option>
                </select>
                {operador === '__manual__' && (
                  <input
                    type="text"
                    placeholder="Nombre del operador"
                    value={operadorManual}
                    onChange={(e) => setOperadorManual(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                )}
              </div>
            )}
          </div>

          <label
            className={`block ${
              mostrarCostosConsumibles
                ? 'sm:col-span-1 lg:col-span-2'
                : 'sm:col-span-1 lg:col-span-3'
            }`}
          >
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">
              Observaciones Técnicas
            </span>
            <input
              type="text"
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              placeholder="Ej. Cambio de cuchilla inferior por pérdida de filo..."
              className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </label>

          {mostrarCostosConsumibles && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 flex flex-col justify-center">
              <span className="text-[11px] font-medium text-slate-500">
                Costo Estimado
              </span>
              <span className="font-mono text-base font-bold tabular-nums text-slate-900">
                ${formatNumber(liveCost, 2)}
              </span>
            </div>
          )}
        </div>

        {formError && (
          <div className="rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800">
            {formError}
          </div>
        )}

        {saveSuccess && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-900">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{saveSuccess}</span>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving || activeConsumibles.length === 0}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            <span>{saving ? 'Guardando...' : 'Registrar Consumible'}</span>
          </button>
        </div>
      </form>

      {/* Filtros + Botón PDF de Consumibles */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Filtros de Indicadores e Historial de Consumibles
            </h3>
            <p className="text-xs text-slate-500">
              Analiza consumo por máquina, línea, operador y motivo de falla
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={loading || exportingPdf || filteredRegistros.length === 0}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            <FileText className="h-4 w-4 text-blue-400" />
            <span>
              {exportingPdf
                ? 'Generando PDF...'
                : 'Descargar Informe PDF de Consumibles'}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6 items-end">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">
              Desde
            </span>
            <input
              type="date"
              value={filterInicio}
              onChange={(e) => setFilterInicio(e.target.value)}
              className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">
              Hasta
            </span>
            <input
              type="date"
              value={filterFin}
              onChange={(e) => setFilterFin(e.target.value)}
              className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">
              Línea
            </span>
            <select
              value={filterLinea}
              onChange={(e) => setFilterLinea(e.target.value)}
              className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="all">Todas las líneas</option>
              {catalogos.lineas.map((l) => (
                <option key={l.codigo} value={l.codigo}>
                  {l.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">
              Operador
            </span>
            <select
              value={filterOperador}
              onChange={(e) => setFilterOperador(e.target.value)}
              className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="all">Todos</option>
              {operatorFilterOptions.map((op) => (
                <option key={op} value={op}>
                  {op}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">
              Motivo
            </span>
            <select
              value={filterMotivo}
              onChange={(e) => setFilterMotivo(e.target.value)}
              className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="all">Todos los motivos</option>
              {MOTIVOS_CAMBIO.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={loadRegistros}
            disabled={loading}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Search className="h-4 w-4" />
            <span>{loading ? 'Consultando...' : 'Consultar'}</span>
          </button>
        </div>
        {listError && (
          <p className="text-xs font-semibold text-red-700">{listError}</p>
        )}
      </section>

      {/* KPIs de Consumibles */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <span className="text-xs font-medium text-slate-500">
            Total Cambios Registrados
          </span>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {formatInt(totals.totalEventos)}
          </div>
          <span className="text-[11px] text-slate-500">
            {machineRanking.length} equipos con intervención
          </span>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <span className="text-xs font-medium text-slate-500">
            Cambios por Rotura / Falla
          </span>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-red-700">
            {formatInt(totals.totalRoturas)}
          </div>
          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
            {formatNumber(totals.pctRoturas, 1)}% del total de cambios
          </span>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <span className="text-xs font-medium text-slate-500">
            Cantidad Total Utilizada
          </span>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-blue-700">
            {formatNumber(totals.totalCantidad, 1)}
          </div>
          <span className="text-[11px] text-slate-500">
            {consumableSummary.length} tipos de repuesto
          </span>
        </div>

        {mostrarCostosConsumibles ? (
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <span className="text-xs font-medium text-slate-500">
              Gasto Total Estimado
            </span>
            <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-emerald-700">
              ${formatNumber(totals.totalCosto, 2)}
            </div>
            <span className="text-[11px] text-slate-500">
              Basado en catálogo vigente
            </span>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <span className="text-xs font-medium text-slate-500">
              Operadores Participantes
            </span>
            <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-slate-900">
              {formatInt(operatorSummary.length)}
            </div>
            <span className="text-[11px] text-slate-500">
              {lineSummary.length} líneas con consumo
            </span>
          </div>
        )}
      </section>

      {/* Panel de Indicadores: Máquinas, Líneas, Operadores, Motivos y Repuestos */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Ranking de Máquinas */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200">
            <div className="flex items-center gap-2">
              <Award className="h-4 w-4 text-amber-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Ranking: Máquinas con Mayor Cambio de Repuestos
              </h3>
            </div>
            <span className="font-mono text-xs text-slate-500">
              {machineRanking.length}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2.5 font-semibold"># · Máquina</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Cambios</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Roturas</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Cant.</th>
                  {mostrarCostosConsumibles && (
                    <th className="px-3 py-2.5 font-semibold text-right">
                      Gasto ($)
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {machineRanking.length === 0 ? (
                  <tr>
                    <td
                      colSpan={mostrarCostosConsumibles ? 5 : 4}
                      className="px-3 py-6 text-center text-slate-400"
                    >
                      Sin consumos en el período
                    </td>
                  </tr>
                ) : (
                  machineRanking.map((m, idx) => (
                    <tr key={m.equipo} className="hover:bg-slate-50/80">
                      <td className="px-3 py-2">
                        <div className="font-semibold text-slate-900">
                          {idx + 1}. {m.equipo}
                        </div>
                        <div className="text-[11px] text-slate-500">{m.linea}</div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                        {formatInt(m.registros)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-red-700">
                        {formatInt(m.roturas)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {formatNumber(m.cantidadTotal, 1)}
                      </td>
                      {mostrarCostosConsumibles && (
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                          ${formatNumber(m.costoTotal, 2)}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Consumo por Operador */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-blue-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Consumo por Operador
              </h3>
            </div>
            <span className="font-mono text-xs text-slate-500">
              {operatorSummary.length}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Operador</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Cambios</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Roturas</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Cant.</th>
                  {mostrarCostosConsumibles && (
                    <th className="px-3 py-2.5 font-semibold text-right">
                      Gasto ($)
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {operatorSummary.length === 0 ? (
                  <tr>
                    <td
                      colSpan={mostrarCostosConsumibles ? 5 : 4}
                      className="px-3 py-6 text-center text-slate-400"
                    >
                      Sin datos
                    </td>
                  </tr>
                ) : (
                  operatorSummary.map((op) => (
                    <tr key={op.operador} className="hover:bg-slate-50/80">
                      <td className="px-3 py-2 font-semibold text-slate-900">
                        {op.operador}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                        {formatInt(op.eventos)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-red-700 font-semibold">
                        {formatInt(op.roturas)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {formatNumber(op.cantidadTotal, 1)}
                      </td>
                      {mostrarCostosConsumibles && (
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                          ${formatNumber(op.costoTotal, 2)}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Consumo por Línea */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-blue-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Consumo por Línea
              </h3>
            </div>
            {mostrarCostosConsumibles && (
              <span className="font-mono text-xs font-bold text-blue-600">
                ${formatNumber(totals.totalCosto, 2)}
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Línea</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Eventos</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Cant.</th>
                  {mostrarCostosConsumibles && (
                    <th className="px-3 py-2.5 font-semibold text-right">
                      Gasto ($)
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lineSummary.length === 0 ? (
                  <tr>
                    <td
                      colSpan={mostrarCostosConsumibles ? 4 : 3}
                      className="px-3 py-6 text-center text-slate-400"
                    >
                      Sin datos
                    </td>
                  </tr>
                ) : (
                  lineSummary.map((l) => (
                    <tr key={l.linea} className="hover:bg-slate-50/80">
                      <td className="px-3 py-2 font-semibold text-slate-900">
                        {l.linea}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                        {formatInt(l.eventos)}
                        {l.roturas > 0 ? ` (${l.roturas} fallas)` : ''}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {formatNumber(l.cantidadTotal, 1)}
                      </td>
                      {mostrarCostosConsumibles && (
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                          ${formatNumber(l.costoTotal, 2)}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Desglose por Motivo / Tipo de Fallo */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">
              Desglose por Motivo / Tipo de Fallo
            </h3>
            <span className="font-mono text-xs text-slate-500">
              {totals.totalEventos}
            </span>
          </div>
          <div className="p-4 space-y-3.5">
            {motiveSummary.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">Sin datos</p>
            ) : (
              motiveSummary.map((m) => {
                const share =
                  totals.totalEventos > 0
                    ? Math.round((m.eventos / totals.totalEventos) * 100)
                    : 0;
                const isRot = m.motivo.toLowerCase().includes('rotura');
                return (
                  <div key={m.motivo} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span
                        className={`font-semibold ${
                          isRot ? 'text-red-700' : 'text-slate-800'
                        }`}
                      >
                        {m.motivo}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600">
                        <strong>{formatInt(m.eventos)}</strong> ({share}%) ·{' '}
                        {formatNumber(m.cantidadTotal, 1)} und
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full ${isRot ? 'bg-red-600' : 'bg-blue-600'}`}
                        style={{ width: `${Math.max(4, share)}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Consumo Total por Tipo de Consumible */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200">
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-blue-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Consumo por Tipo de Repuesto
              </h3>
            </div>
            <span className="font-mono text-xs text-slate-500">
              {consumableSummary.length}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Consumible</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Cant.</th>
                  {mostrarCostosConsumibles && (
                    <th className="px-3 py-2.5 font-semibold text-right">
                      Gasto ($)
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {consumableSummary.length === 0 ? (
                  <tr>
                    <td
                      colSpan={mostrarCostosConsumibles ? 3 : 2}
                      className="px-3 py-6 text-center text-slate-400"
                    >
                      Sin datos
                    </td>
                  </tr>
                ) : (
                  consumableSummary.map((c) => (
                    <tr key={c.codigo} className="hover:bg-slate-50/80">
                      <td className="px-3 py-2">
                        <div className="font-semibold text-slate-900">
                          {c.descripcion}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {c.categoria} · {c.eventos} cambios
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatNumber(c.cantidadTotal, 1)} {c.unidad}
                      </td>
                      {mostrarCostosConsumibles && (
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                          ${formatNumber(c.costoTotal, 2)}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Historial Editable / Eliminable */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-slate-200">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Historial de Consumibles Usados ({filteredRegistros.length})
            </h3>
            <p className="text-xs text-slate-500">
              Período {filterInicio} al {filterFin}
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 font-semibold">Fecha</th>
                <th className="px-4 py-3 font-semibold">Turno</th>
                <th className="px-4 py-3 font-semibold">Línea · Equipo</th>
                <th className="px-4 py-3 font-semibold">Consumible</th>
                <th className="px-4 py-3 font-semibold">Motivo</th>
                <th className="px-4 py-3 font-semibold text-right">Cantidad</th>
                {mostrarCostosConsumibles && (
                  <th className="px-4 py-3 font-semibold text-right">
                    Costo ($)
                  </th>
                )}
                <th className="px-4 py-3 font-semibold">Operador</th>
                <th className="px-4 py-3 font-semibold text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRegistros.length === 0 ? (
                <tr>
                  <td
                    colSpan={mostrarCostosConsumibles ? 9 : 8}
                    className="px-4 py-8 text-center text-slate-500"
                  >
                    No hay registros de consumibles para los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                filteredRegistros.map((r) => {
                  const cat = consumibleMap.get(r.codigo_consumible);
                  const qty = Number(r.cantidad) || 0;
                  const cost = round2(qty * (Number(cat?.costo_unitario) || 0));
                  const isRotura = (r.motivo_cambio || '')
                    .toLowerCase()
                    .includes('rotura');
                  return (
                    <tr key={String(r.id)} className="hover:bg-slate-50/80">
                      <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap text-slate-700">
                        {r.fecha}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap text-slate-700">
                        {r.turno}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span className="font-semibold text-slate-900">
                          {lineaMap.get(r.linea) || r.linea}
                        </span>
                        <span className="text-slate-500"> · {r.equipo}</span>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-900">
                          {cat?.descripcion || r.codigo_consumible}
                        </div>
                        {r.observaciones && (
                          <div className="text-[11px] text-slate-500 truncate max-w-[240px]">
                            {r.observaciones}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            isRotura ? 'text-red-700' : 'text-slate-700'
                          }`}
                        >
                          {r.motivo_cambio}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-slate-800">
                        {formatNumber(qty, 2)} {cat?.unidad || 'Und'}
                      </td>
                      {mostrarCostosConsumibles && (
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                          ${formatNumber(cost, 2)}
                        </td>
                      )}
                      <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">
                        {r.operador || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(r)}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>Editar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteRow(r)}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Eliminar</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Modal de Edición */}
      {editingRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                Editar Registro de Consumible
              </h3>
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Fecha
                </span>
                <input
                  type="date"
                  required
                  value={editForm.fecha}
                  onChange={(e) =>
                    setEditForm((p) => ({ ...p, fecha: e.target.value }))
                  }
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Turno
                </span>
                <select
                  value={editForm.turno}
                  onChange={(e) =>
                    setEditForm((p) => ({ ...p, turno: e.target.value }))
                  }
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {catalogos.turnos.map((t) => (
                    <option key={t.codigo} value={t.nombre || t.codigo}>
                      {t.nombre}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Equipo
                </span>
                <select
                  value={editForm.equipo}
                  onChange={(e) =>
                    setEditForm((p) => ({ ...p, equipo: e.target.value }))
                  }
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {catalogos.equipos.map((eq) => (
                    <option key={eq.codigo} value={eq.codigo}>
                      {eq.codigo} · {lineaMap.get(eq.linea) || eq.linea}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Motivo
                </span>
                <select
                  value={editForm.motivo_cambio}
                  onChange={(e) =>
                    setEditForm((p) => ({ ...p, motivo_cambio: e.target.value }))
                  }
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {MOTIVOS_CAMBIO.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block sm:col-span-2">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Consumible
                </span>
                <select
                  value={editForm.codigo_consumible}
                  onChange={(e) =>
                    setEditForm((p) => ({
                      ...p,
                      codigo_consumible: e.target.value,
                    }))
                  }
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {catalogos.consumibles.map((c) => (
                    <option key={String(c.id)} value={c.codigo}>
                      {c.codigo} · {c.descripcion} ({c.unidad})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Cantidad
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={editForm.cantidad}
                  onChange={(e) =>
                    setEditForm((p) => ({ ...p, cantidad: e.target.value }))
                  }
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Operador
                </span>
                <input
                  type="text"
                  value={editForm.operador}
                  onChange={(e) =>
                    setEditForm((p) => ({ ...p, operador: e.target.value }))
                  }
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>

              <label className="block sm:col-span-2">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Observaciones
                </span>
                <input
                  type="text"
                  value={editForm.observaciones}
                  onChange={(e) =>
                    setEditForm((p) => ({ ...p, observaciones: e.target.value }))
                  }
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={updatingEdit}
                className="min-h-[42px] rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {updatingEdit ? 'Guardando...' : 'Guardar Cambios'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Confirmar Eliminación */}
      {confirmDeleteRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-red-100 text-red-700 shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Eliminar registro de consumible
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  ¿Seguro que deseas eliminar el registro de{' '}
                  <strong>
                    {consumibleMap.get(confirmDeleteRow.codigo_consumible)
                      ?.descripcion || confirmDeleteRow.codigo_consumible}
                  </strong>{' '}
                  en el equipo <strong>{confirmDeleteRow.equipo}</strong> del{' '}
                  <span className="font-mono">{confirmDeleteRow.fecha}</span>?
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteRow(null)}
                className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deletingId !== null}
                onClick={handleDeleteConfirm}
                className="min-h-[40px] rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {deletingId !== null ? 'Eliminando...' : 'Sí, Eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
