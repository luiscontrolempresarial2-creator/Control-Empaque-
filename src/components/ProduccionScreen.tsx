import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Layers,
  Package,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteProductionRecord,
  fetchProductionDailyHistory,
  saveProductionRecord,
  updateProductionRecord,
} from '../lib/dataService';
import {
  calculateFardos,
  calculateKgProduccion,
  calculatePctMerma,
  calculateRendMaterial,
  formatInt,
  formatNumber,
  getCapacidadKgHora,
  getTodayLocalISO,
  isRowActive,
  round2,
} from '../lib/oee';
import { isSupabaseConfigured } from '../lib/supabase';
import type {
  CatalogosState,
  Equipo,
  Linea,
  ProduccionDiaria,
  UserSession,
} from '../types/database';

interface ProduccionScreenProps {
  catalogos: CatalogosState;
  userSession: UserSession;
  onSaved?: () => void;
}

function classifyLineEquipments(
  equipos: Equipo[],
  linea?: Linea | null,
  includeInactive = false
) {
  if (!linea) return { m1: null, m2: null, enfardadora: null };

  const lineEquipments = equipos.filter(
    (e) =>
      (e.linea === linea.codigo || e.linea === linea.nombre) &&
      (includeInactive || isRowActive(e))
  );

  const enfardadora =
    lineEquipments.find(
      (e) =>
        (e.tipo_equipo || '').toLowerCase().includes('enfard') ||
        e.codigo.toUpperCase().startsWith('E')
    ) || null;

  const maquinas = lineEquipments.filter(
    (e) => !enfardadora || e.codigo !== enfardadora.codigo
  );

  const m1 = maquinas[0] || null;
  const m2 = maquinas[1] || null;

  return { m1, m2, enfardadora };
}

function computeRowMermaPct(row: ProduccionDiaria): number {
  const totalConsumo =
    (Number(row.peso_m1) || 0) +
    (Number(row.peso_m2) || 0) +
    (Number(row.peso_sec) || 0);
  const totalMerma =
    (Number(row.merma_m1) || 0) +
    (Number(row.merma_m2) || 0) +
    (Number(row.merma_sec) || 0);
  return calculatePctMerma(totalMerma, totalConsumo);
}

export const ProduccionScreen: React.FC<ProduccionScreenProps> = ({
  catalogos,
  userSession,
  onSaved,
}) => {
  const canEditDelete =
    userSession.rol === 'Administrador' ||
    userSession.rol === 'Analista Técnico';

  const [activeTab, setActiveTab] = useState<'registrar' | 'registros'>('registrar');

  const activeProductos = useMemo(
    () => catalogos.productos.filter(isRowActive),
    [catalogos.productos]
  );
  const operadores = useMemo(
    () =>
      catalogos.personal.filter((p) =>
        (p.rol || '').toLowerCase().includes('oper')
      ),
    [catalogos.personal]
  );
  const supervisores = useMemo(
    () =>
      catalogos.personal.filter((p) =>
        (p.rol || '').toLowerCase().includes('super')
      ),
    [catalogos.personal]
  );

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

  // Estado del formulario principal
  const [fecha, setFecha] = useState<string>(getTodayLocalISO);
  const [turnoCodigo, setTurnoCodigo] = useState<string>('');
  const [lineaCodigo, setLineaCodigo] = useState<string>('');
  const [productoCodigo, setProductoCodigo] = useState<string>('');
  const [operador, setOperador] = useState<string>('');
  const [supervisor, setSupervisor] = useState<string>('');

  const [paquetesM1, setPaquetesM1] = useState<string>('');
  const [paquetesM2, setPaquetesM2] = useState<string>('');

  const [materialPrimarioId, setMaterialPrimarioId] = useState<string>('');
  const [bobinasM1, setBobinasM1] = useState<string>('');
  const [pesoM1, setPesoM1] = useState<string>('');
  const [mermaM1, setMermaM1] = useState<string>('');

  const [bobinasM2, setBobinasM2] = useState<string>('');
  const [pesoM2, setPesoM2] = useState<string>('');
  const [mermaM2, setMermaM2] = useState<string>('');

  const [materialSecundarioId, setMaterialSecundarioId] = useState<string>('');
  const [bobinasSec, setBobinasSec] = useState<string>('');
  const [pesoSec, setPesoSec] = useState<string>('');
  const [mermaSec, setMermaSec] = useState<string>('');

  const [observaciones, setObservaciones] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [savedSummary, setSavedSummary] = useState<{
    codigoProduccion: string;
    fardosProduccion: number;
    kgProduccion: number;
    horasEfectivas: number;
    tiempoParadaLinea: number;
    kgHora: number;
    fardosHora: number;
    disponibilidad: number;
    eficiencia: number;
    oee: number;
  } | null>(null);

  // Estado de Registros Guardados
  const [historyFecha, setHistoryFecha] = useState<string>(getTodayLocalISO);
  const [historyTurno, setHistoryTurno] = useState<string>('all');
  const [historyRows, setHistoryRows] = useState<ProduccionDiaria[]>([]);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false);
  const [historyFeedback, setHistoryFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Estado de Modal de Edición
  const [editingRow, setEditingRow] = useState<ProduccionDiaria | null>(null);
  const [editFecha, setEditFecha] = useState<string>('');
  const [editTurnoCodigo, setEditTurnoCodigo] = useState<string>('');
  const [editLineaCodigo, setEditLineaCodigo] = useState<string>('');
  const [editProductoCodigo, setEditProductoCodigo] = useState<string>('');
  const [editOperador, setEditOperador] = useState<string>('');
  const [editSupervisor, setEditSupervisor] = useState<string>('');
  const [editPaquetesM1, setEditPaquetesM1] = useState<string>('');
  const [editPaquetesM2, setEditPaquetesM2] = useState<string>('');
  const [editMatPrimId, setEditMatPrimId] = useState<string>('');
  const [editBobinasM1, setEditBobinasM1] = useState<string>('');
  const [editPesoM1, setEditPesoM1] = useState<string>('');
  const [editMermaM1, setEditMermaM1] = useState<string>('');
  const [editBobinasM2, setEditBobinasM2] = useState<string>('');
  const [editPesoM2, setEditPesoM2] = useState<string>('');
  const [editMermaM2, setEditMermaM2] = useState<string>('');
  const [editMatSecId, setEditMatSecId] = useState<string>('');
  const [editBobinasSec, setEditBobinasSec] = useState<string>('');
  const [editPesoSec, setEditPesoSec] = useState<string>('');
  const [editMermaSec, setEditMermaSec] = useState<string>('');
  const [editObservaciones, setEditObservaciones] = useState<string>('');
  const [savingEdit, setSavingEdit] = useState<boolean>(false);

  // Estado de Confirmación de Eliminación
  const [deletingRow, setDeletingRow] = useState<ProduccionDiaria | null>(null);
  const [deletingBusy, setDeletingBusy] = useState<boolean>(false);

  const loadHistory = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    setLoadingHistory(true);
    try {
      const rows = await fetchProductionDailyHistory(historyFecha, historyTurno);
      setHistoryRows(rows);
    } catch (err) {
      setHistoryFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'No se pudieron cargar los registros guardados.',
      });
    } finally {
      setLoadingHistory(false);
    }
  }, [historyFecha, historyTurno]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    if (!turnoCodigo && catalogos.turnos.length > 0) {
      setTurnoCodigo(catalogos.turnos[0].codigo);
    }
    if (!lineaCodigo && catalogos.lineas.length > 0) {
      setLineaCodigo(catalogos.lineas[0].codigo);
    }
  }, [catalogos.turnos, catalogos.lineas, turnoCodigo, lineaCodigo]);

  const selectedTurno = useMemo(
    () => catalogos.turnos.find((t) => t.codigo === turnoCodigo) || null,
    [catalogos.turnos, turnoCodigo]
  );

  const selectedLinea = useMemo(
    () => catalogos.lineas.find((l) => l.codigo === lineaCodigo) || null,
    [catalogos.lineas, lineaCodigo]
  );

  const { m1, m2, enfardadora } = useMemo(
    () => classifyLineEquipments(catalogos.equipos, selectedLinea),
    [catalogos.equipos, selectedLinea]
  );

  const selectedProducto = useMemo(
    () => activeProductos.find((p) => p.codigo === productoCodigo) || null,
    [activeProductos, productoCodigo]
  );

  useEffect(() => {
    if (selectedProducto) {
      if (selectedProducto.codigo_material_primario) {
        const matchPrim = catalogos.materiales.find(
          (m) => m.codigo === selectedProducto.codigo_material_primario
        );
        if (matchPrim) setMaterialPrimarioId(String(matchPrim.id));
      }
      if (selectedProducto.codigo_material_secundario) {
        const matchSec = catalogos.materiales.find(
          (m) => m.codigo === selectedProducto.codigo_material_secundario
        );
        if (matchSec) setMaterialSecundarioId(String(matchSec.id));
      }
    }
  }, [selectedProducto, catalogos.materiales]);

  const selectedMaterialPrimario = useMemo(
    () =>
      catalogos.materiales.find((m) => String(m.id) === materialPrimarioId) || null,
    [catalogos.materiales, materialPrimarioId]
  );

  const selectedMaterialSecundario = useMemo(
    () =>
      catalogos.materiales.find((m) => String(m.id) === materialSecundarioId) || null,
    [catalogos.materiales, materialSecundarioId]
  );

  const liveCalc = useMemo(() => {
    const p1 = Math.max(0, Number(paquetesM1) || 0);
    const p2 = Math.max(0, Number(paquetesM2) || 0);
    const totalPaquetes = p1 + p2;

    const pqPorFardo = Number(selectedProducto?.paquetes_por_fardo) || 0;
    const pesoUnit = Number(selectedProducto?.peso_unitario) || 0;

    const fardos = calculateFardos(p1, p2, pqPorFardo);
    const kgProduccion = calculateKgProduccion(p1, p2, pesoUnit);

    const w1 = Math.max(0, Number(pesoM1) || 0);
    const mrm1 = Math.max(0, Number(mermaM1) || 0);
    const w2 = Math.max(0, Number(pesoM2) || 0);
    const mrm2 = Math.max(0, Number(mermaM2) || 0);

    const consumoPrimario = round2(w1 + w2);
    const mermaPrimario = round2(mrm1 + mrm2);
    const pctMermaM1 = calculatePctMerma(mrm1, w1);
    const pctMermaM2 = calculatePctMerma(mrm2, w2);
    const pctMermaPrimario = calculatePctMerma(mermaPrimario, consumoPrimario);

    const rendMaterialM1 = calculateRendMaterial(p1, w1);
    const rendMaterialM2 = calculateRendMaterial(p2, w2);
    const rendMaterialLinea = calculateRendMaterial(totalPaquetes, consumoPrimario);

    const wSec = Math.max(0, Number(pesoSec) || 0);
    const mrmSec = Math.max(0, Number(mermaSec) || 0);
    const pctMermaSec = calculatePctMerma(mrmSec, wSec);
    const rendMaterialSec = calculateRendMaterial(fardos, wSec);

    return {
      p1,
      p2,
      totalPaquetes,
      fardos,
      kgProduccion,
      consumoPrimario,
      mermaPrimario,
      pctMermaM1,
      pctMermaM2,
      pctMermaPrimario,
      rendMaterialM1,
      rendMaterialM2,
      rendMaterialLinea,
      pctMermaSec,
      rendMaterialSec,
    };
  }, [
    paquetesM1,
    paquetesM2,
    selectedProducto,
    pesoM1,
    mermaM1,
    pesoM2,
    mermaM2,
    pesoSec,
    mermaSec,
  ]);

  const materialesPrimarios = useMemo(() => {
    const filtered = catalogos.materiales.filter((m) =>
      (m.tipo_material || '').toLowerCase().includes('prim')
    );
    return filtered.length > 0 ? filtered : catalogos.materiales;
  }, [catalogos.materiales]);

  const materialesSecundarios = useMemo(() => {
    const filtered = catalogos.materiales.filter((m) =>
      (m.tipo_material || '').toLowerCase().includes('sec')
    );
    return filtered.length > 0 ? filtered : catalogos.materiales;
  }, [catalogos.materiales]);

  // Cálculos en vivo para Modal de Edición
  const editTurnoObj = useMemo(
    () =>
      catalogos.turnos.find(
        (t) => t.codigo === editTurnoCodigo || t.nombre === editTurnoCodigo
      ) || null,
    [catalogos.turnos, editTurnoCodigo]
  );

  const editLineaObj = useMemo(
    () =>
      catalogos.lineas.find(
        (l) => l.codigo === editLineaCodigo || l.nombre === editLineaCodigo
      ) || null,
    [catalogos.lineas, editLineaCodigo]
  );

  const editProductoObj = useMemo(
    () => catalogos.productos.find((p) => p.codigo === editProductoCodigo) || null,
    [catalogos.productos, editProductoCodigo]
  );

  const editEquipments = useMemo(
    () => classifyLineEquipments(catalogos.equipos, editLineaObj, true),
    [catalogos.equipos, editLineaObj]
  );

  const editLiveCalc = useMemo(() => {
    const p1 = Math.max(0, Number(editPaquetesM1) || 0);
    const p2 = Math.max(0, Number(editPaquetesM2) || 0);
    const totalPaquetes = p1 + p2;
    const pqFardo =
      Number(editProductoObj?.paquetes_por_fardo) ||
      Number(editingRow?.paquetes_por_fardo) ||
      1;
    const pesoUnit =
      Number(editProductoObj?.peso_unitario) ||
      Number(editingRow?.peso_unitario) ||
      0;
    const fardos = calculateFardos(p1, p2, pqFardo);
    const kg = calculateKgProduccion(p1, p2, pesoUnit);

    const consumo =
      (Number(editPesoM1) || 0) +
      (Number(editPesoM2) || 0) +
      (Number(editPesoSec) || 0);
    const merma =
      (Number(editMermaM1) || 0) +
      (Number(editMermaM2) || 0) +
      (Number(editMermaSec) || 0);

    return {
      totalPaquetes,
      fardos,
      kg,
      pctMerma: calculatePctMerma(merma, consumo),
    };
  }, [
    editPaquetesM1,
    editPaquetesM2,
    editProductoObj,
    editingRow,
    editPesoM1,
    editPesoM2,
    editPesoSec,
    editMermaM1,
    editMermaM2,
    editMermaSec,
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedSummary(null);

    if (!isSupabaseConfigured) {
      setError('Configura Supabase antes de guardar registros.');
      return;
    }
    if (!selectedTurno || !selectedLinea || !selectedProducto) {
      setError('Selecciona Turno, Línea y Producto para continuar.');
      return;
    }
    if (!m1) {
      setError('La línea seleccionada no tiene máquinas activas configuradas en equipos.');
      return;
    }
    if (liveCalc.totalPaquetes <= 0) {
      setError('Ingresa los paquetes producidos en M1 o M2.');
      return;
    }

    setSaving(true);
    try {
      const result = await saveProductionRecord({
        fecha,
        turno: selectedTurno,
        linea: selectedLinea,
        producto: selectedProducto,
        operador: operador || null,
        supervisor: supervisor || null,
        maquina1: m1,
        maquina2: m2,
        enfardadora,
        paquetesM1: liveCalc.p1,
        paquetesM2: liveCalc.p2,
        materialPrimario: selectedMaterialPrimario,
        bobinasM1: Number(bobinasM1) || 0,
        pesoM1: Number(pesoM1) || 0,
        mermaM1: Number(mermaM1) || 0,
        bobinasM2: Number(bobinasM2) || 0,
        pesoM2: Number(pesoM2) || 0,
        mermaM2: Number(mermaM2) || 0,
        materialSecundario: selectedMaterialSecundario,
        bobinasSec: Number(bobinasSec) || 0,
        pesoSec: Number(pesoSec) || 0,
        mermaSec: Number(mermaSec) || 0,
        observaciones,
      });

      setSavedSummary(result);
      setPaquetesM1('');
      setPaquetesM2('');
      setBobinasM1('');
      setPesoM1('');
      setMermaM1('');
      setBobinasM2('');
      setPesoM2('');
      setMermaM2('');
      setBobinasSec('');
      setPesoSec('');
      setMermaSec('');
      setObservaciones('');
      setHistoryFecha(fecha);
      await loadHistory();
      onSaved?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar producción.');
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = (row: ProduccionDiaria) => {
    setHistoryFeedback(null);
    setEditingRow(row);
    setEditFecha(row.fecha);
    const matchedTurno = catalogos.turnos.find(
      (t) => t.nombre === row.turno || t.codigo === row.turno
    );
    setEditTurnoCodigo(matchedTurno?.codigo || row.turno);
    const matchedLinea = catalogos.lineas.find(
      (l) => l.codigo === row.linea || l.nombre === row.linea
    );
    setEditLineaCodigo(matchedLinea?.codigo || row.linea);
    setEditProductoCodigo(row.codigo_producto);
    setEditOperador(row.operador || '');
    setEditSupervisor(row.supervisor || '');
    setEditPaquetesM1(String(row.paquetes_m1 ?? 0));
    setEditPaquetesM2(String(row.paquetes_m2 ?? 0));
    const matchedPrim = catalogos.materiales.find(
      (m) => m.codigo === row.codigo_mat_m1
    );
    setEditMatPrimId(matchedPrim ? String(matchedPrim.id) : '');
    setEditBobinasM1(String(row.bobinas_m1 ?? 0));
    setEditPesoM1(String(row.peso_m1 ?? 0));
    setEditMermaM1(String(row.merma_m1 ?? 0));
    setEditBobinasM2(String(row.bobinas_m2 ?? 0));
    setEditPesoM2(String(row.peso_m2 ?? 0));
    setEditMermaM2(String(row.merma_m2 ?? 0));
    const matchedSec = catalogos.materiales.find(
      (m) => m.codigo === row.codigo_mat_sec
    );
    setEditMatSecId(matchedSec ? String(matchedSec.id) : '');
    setEditBobinasSec(String(row.bobinas_sec ?? 0));
    setEditPesoSec(String(row.peso_sec ?? 0));
    setEditMermaSec(String(row.merma_sec ?? 0));
    setEditObservaciones(row.observaciones || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow || !canEditDelete) return;

    const turnoResolved =
      editTurnoObj ||
      ({
        codigo: editTurnoCodigo,
        nombre: editingRow.turno,
        hora_inicio: '',
        hora_fin: '',
        horas: Number(editingRow.horas_programadas) || 8,
      } as (typeof catalogos.turnos)[number]);

    const lineaResolved =
      editLineaObj ||
      ({
        codigo: editLineaCodigo,
        nombre: editingRow.linea,
        capacidad_kg_hora: 0,
        capacidad_fardos_hora: 0,
      } as (typeof catalogos.lineas)[number]);

    const prodResolved =
      editProductoObj ||
      ({
        codigo: editProductoCodigo,
        presentacion: editProductoCodigo,
        paquetes_por_fardo: editingRow.paquetes_por_fardo || 1,
        peso_unitario: editingRow.peso_unitario || 0,
        codigo_material_primario: null,
        codigo_material_secundario: null,
        estado: 'Activo',
      } as (typeof catalogos.productos)[number]);

    const eqM1 =
      editEquipments.m1 ||
      catalogos.equipos.find((eq) => eq.codigo === editingRow.maquina1) ||
      ({
        codigo: editingRow.maquina1,
        linea: lineaResolved.codigo,
        tipo_equipo: 'Maquina',
        capacidad_kg_hora: 0,
        capacidad_fardos_hora: 0,
        estado: 'Activa',
      } as Equipo);

    const eqM2 =
      editEquipments.m2 ||
      (editingRow.maquina2
        ? catalogos.equipos.find((eq) => eq.codigo === editingRow.maquina2) || null
        : null);

    const eqEnf =
      editEquipments.enfardadora ||
      (editingRow.enfardadora
        ? catalogos.equipos.find((eq) => eq.codigo === editingRow.enfardadora) || null
        : null);

    const matPrim =
      catalogos.materiales.find((m) => String(m.id) === editMatPrimId) || null;
    const matSec =
      catalogos.materiales.find((m) => String(m.id) === editMatSecId) || null;

    setSavingEdit(true);
    try {
      const updated = await updateProductionRecord(editingRow, {
        fecha: editFecha,
        turno: turnoResolved,
        linea: lineaResolved,
        producto: prodResolved,
        operador: editOperador || null,
        supervisor: editSupervisor || null,
        maquina1: eqM1,
        maquina2: eqM2,
        enfardadora: eqEnf,
        paquetesM1: Math.max(0, Number(editPaquetesM1) || 0),
        paquetesM2: Math.max(0, Number(editPaquetesM2) || 0),
        materialPrimario: matPrim,
        bobinasM1: Number(editBobinasM1) || 0,
        pesoM1: Number(editPesoM1) || 0,
        mermaM1: Number(editMermaM1) || 0,
        bobinasM2: Number(editBobinasM2) || 0,
        pesoM2: Number(editPesoM2) || 0,
        mermaM2: Number(editMermaM2) || 0,
        materialSecundario: matSec,
        bobinasSec: Number(editBobinasSec) || 0,
        pesoSec: Number(editPesoSec) || 0,
        mermaSec: Number(editMermaSec) || 0,
        observaciones: editObservaciones,
      });

      setEditingRow(null);
      setHistoryFeedback({
        type: 'success',
        message: `Registro ${updated.codigo_produccion} actualizado junto con su desglose en produccion_maquina.`,
      });
      await loadHistory();
      onSaved?.();
    } catch (err) {
      setHistoryFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Error al actualizar el registro de producción.',
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingRow || deletingRow.id === undefined || !canEditDelete) return;
    setDeletingBusy(true);
    try {
      await deleteProductionRecord(deletingRow.id);
      setHistoryFeedback({
        type: 'success',
        message: `Registro ${deletingRow.codigo_produccion} eliminado de produccion_diaria y produccion_maquina.`,
      });
      setDeletingRow(null);
      await loadHistory();
      onSaved?.();
    } catch (err) {
      setHistoryFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Error al eliminar el registro de producción.',
      });
    } finally {
      setDeletingBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="inline-flex w-full rounded-xl border border-slate-200 bg-slate-100 p-1 sm:w-auto">
        <button
          type="button"
          onClick={() => setActiveTab('registrar')}
          className={`flex-1 sm:flex-initial min-h-[44px] rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'registrar'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Registrar Producción
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('registros')}
          className={`flex-1 sm:flex-initial min-h-[44px] rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'registros'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Registros Guardados ({historyRows.length})
        </button>
      </div>

      {activeTab === 'registrar' ? (
        <form onSubmit={handleSubmit} className="space-y-6">
          {savedSummary && (
            <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-700 shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-emerald-950">
                      Producción registrada correctamente
                    </h2>
                    <span className="font-mono text-xs font-bold text-emerald-900">
                      {savedSummary.codigoProduccion}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-5 font-mono tabular-nums text-emerald-900">
                    <div>Fardos: {formatInt(savedSummary.fardosProduccion)}</div>
                    <div>Kg: {formatNumber(savedSummary.kgProduccion, 1)}</div>
                    <div>Parada: {formatNumber(savedSummary.tiempoParadaLinea, 2)} h</div>
                    <div>Hrs Efec: {formatNumber(savedSummary.horasEfectivas, 2)} h</div>
                    <div className="font-bold">OEE: {formatNumber(savedSummary.oee, 1)}%</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-300 bg-red-50 p-4 text-xs font-semibold text-red-800">
              {error}
            </div>
          )}

          {/* Bloque 1 */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  1. Datos Generales de Línea y Producto
                </h2>
                <p className="text-xs text-slate-500">
                  Al elegir la línea se cargan automáticamente sus máquinas activas y enfardadora
                </p>
              </div>
              <Layers className="h-5 w-5 text-blue-600 shrink-0" />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Fecha
                </span>
                <input
                  type="date"
                  required
                  value={fecha}
                  onChange={(e) => setFecha(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900"
                />
              </label>

              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Turno
                </span>
                <select
                  required
                  value={turnoCodigo}
                  onChange={(e) => setTurnoCodigo(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                >
                  <option value="">Seleccionar turno...</option>
                  {catalogos.turnos.map((t) => (
                    <option key={t.codigo} value={t.codigo}>
                      {t.nombre} · {t.horas}h programadas
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Línea de Empaque
                </span>
                <select
                  required
                  value={lineaCodigo}
                  onChange={(e) => setLineaCodigo(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                >
                  <option value="">Seleccionar línea...</option>
                  {catalogos.lineas.map((l) => (
                    <option key={l.codigo} value={l.codigo}>
                      {l.nombre} ({l.codigo})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block sm:col-span-2 lg:col-span-1">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Producto
                </span>
                <select
                  required
                  value={productoCodigo}
                  onChange={(e) => setProductoCodigo(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                >
                  <option value="">Seleccionar producto...</option>
                  {activeProductos.map((p) => (
                    <option key={p.codigo} value={p.codigo}>
                      {p.presentacion} ({p.paquetes_por_fardo} pq/fardo · {p.peso_unitario} kg)
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Operador
                </span>
                <select
                  value={operador}
                  onChange={(e) => setOperador(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                >
                  <option value="">Seleccionar operador...</option>
                  {(operadores.length > 0 ? operadores : catalogos.personal).map((op) => (
                    <option key={String(op.id)} value={op.nombre}>
                      {op.nombre}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Supervisor
                </span>
                <select
                  value={supervisor}
                  onChange={(e) => setSupervisor(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                >
                  <option value="">Seleccionar supervisor...</option>
                  {(supervisores.length > 0 ? supervisores : catalogos.personal).map((sup) => (
                    <option key={String(sup.id)} value={sup.nombre}>
                      {sup.nombre}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2">
              <div className="rounded-lg bg-slate-50 p-3.5 border border-slate-200/80">
                <span className="text-[11px] font-semibold text-slate-500">
                  Equipos activos asignados a la línea
                </span>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-800">
                  <span>
                    <strong>M1:</strong>{' '}
                    {m1 ? `${m1.codigo} (${getCapacidadKgHora(m1)} kg/h)` : 'No asignada'}
                  </span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span>
                    <strong>M2:</strong>{' '}
                    {m2 ? `${m2.codigo} (${getCapacidadKgHora(m2)} kg/h)` : 'No asignada'}
                  </span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span>
                    <strong>Enfardadora (E):</strong>{' '}
                    {enfardadora ? enfardadora.codigo : 'No asignada'}
                  </span>
                </div>
              </div>

              <div className="rounded-lg bg-slate-50 p-3.5 border border-slate-200/80">
                <span className="text-[11px] font-semibold text-slate-500">
                  Parámetros de Producto autocompletados
                </span>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs tabular-nums text-slate-800">
                  <span>
                    Paquetes/Fardo:{' '}
                    <strong>
                      {selectedProducto ? selectedProducto.paquetes_por_fardo : '—'}
                    </strong>
                  </span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span>
                    Peso Unitario:{' '}
                    <strong>
                      {selectedProducto ? `${selectedProducto.peso_unitario} kg` : '—'}
                    </strong>
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* Bloque 2 */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  2. Producción de Paquetes y Totales en Vivo
                </h2>
                <p className="text-xs text-slate-500">
                  Calcula automáticamente fardos y kilogramos producidos
                </p>
              </div>
              <Package className="h-5 w-5 text-blue-600 shrink-0" />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Paquetes {m1 ? m1.codigo : 'M1'}
                </span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  placeholder="0"
                  value={paquetesM1}
                  onChange={(e) => setPaquetesM1(e.target.value)}
                  className="w-full min-h-[48px] rounded-lg border border-slate-300 px-3.5 py-2.5 font-mono text-base font-semibold text-slate-900 tabular-nums"
                />
              </label>

              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Paquetes {m2 ? m2.codigo : 'M2'}
                </span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  placeholder="0"
                  disabled={!m2}
                  value={paquetesM2}
                  onChange={(e) => setPaquetesM2(e.target.value)}
                  className="w-full min-h-[48px] rounded-lg border border-slate-300 px-3.5 py-2.5 font-mono text-base font-semibold text-slate-900 tabular-nums disabled:bg-slate-100 disabled:text-slate-400"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-3 rounded-xl bg-slate-900 p-4 text-white">
              <div>
                <span className="text-[11px] text-slate-300">Total Paquetes</span>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums sm:text-2xl">
                  {formatInt(liveCalc.totalPaquetes)}
                </div>
              </div>
              <div>
                <span className="text-[11px] text-slate-300">Fardos Calculados</span>
                <div className="mt-1 font-mono text-lg font-bold text-blue-400 tabular-nums sm:text-2xl">
                  {formatInt(liveCalc.fardos)}
                </div>
              </div>
              <div>
                <span className="text-[11px] text-slate-300">Kg Producción</span>
                <div className="mt-1 font-mono text-lg font-bold text-emerald-400 tabular-nums sm:text-2xl">
                  {formatNumber(liveCalc.kgProduccion, 2)}
                </div>
              </div>
            </div>
          </section>

          {/* Bloque 3 */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-6">
            <div className="border-b border-slate-100 pb-3">
              <h2 className="text-base font-semibold text-slate-900">
                3. Consumo de Materiales, Merma y Rendimiento
              </h2>
              <p className="text-xs text-slate-500">
                Ingresa bobinas, peso consumido (Kg) y merma (Kg) para calcular rendimiento y % de merma en vivo
              </p>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Material Primario (Lámina / Empaque)
                  </span>
                  <select
                    value={materialPrimarioId}
                    onChange={(e) => setMaterialPrimarioId(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="">Seleccionar material primario...</option>
                    {materialesPrimarios.map((mat) => (
                      <option key={String(mat.id)} value={String(mat.id)}>
                        {mat.codigo} · {mat.proveedor || 'Sin proveedor'} ·{' '}
                        {mat.presentacion || mat.referencia || ''}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 flex items-center justify-between">
                  <div>
                    <span className="block text-[11px] text-slate-500">
                      Rendimiento Línea (Pq / Kg)
                    </span>
                    <span className="font-mono text-base font-bold tabular-nums text-slate-900">
                      {formatNumber(liveCalc.rendMaterialLinea, 2)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="block text-[11px] text-slate-500">
                      Merma Primario (%)
                    </span>
                    <span className="font-mono text-base font-bold tabular-nums text-amber-700">
                      {formatNumber(liveCalc.pctMermaPrimario, 2)}%
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-lg border border-slate-200 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">
                      {m1 ? m1.codigo : 'Máquina 1 (M1)'}
                    </span>
                    <span className="font-mono text-xs tabular-nums text-slate-600">
                      Rend: <strong>{formatNumber(liveCalc.rendMaterialM1, 2)}</strong> pq/kg · Merma:{' '}
                      <strong>{formatNumber(liveCalc.pctMermaM1, 2)}%</strong>
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    <label className="block">
                      <span className="mb-1 block text-[11px] font-medium text-slate-600">
                        Bobinas
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        inputMode="numeric"
                        placeholder="0"
                        value={bobinasM1}
                        onChange={(e) => setBobinasM1(e.target.value)}
                        className="w-full min-h-[44px] rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-sm tabular-nums"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[11px] font-medium text-slate-600">
                        Peso (Kg)
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        placeholder="0.00"
                        value={pesoM1}
                        onChange={(e) => setPesoM1(e.target.value)}
                        className="w-full min-h-[44px] rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-sm tabular-nums"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[11px] font-medium text-slate-600">
                        Merma (Kg)
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        placeholder="0.00"
                        value={mermaM1}
                        onChange={(e) => setMermaM1(e.target.value)}
                        className="w-full min-h-[44px] rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-sm tabular-nums"
                      />
                    </label>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">
                      {m2 ? m2.codigo : 'Máquina 2 (M2)'}
                    </span>
                    <span className="font-mono text-xs tabular-nums text-slate-600">
                      Rend: <strong>{formatNumber(liveCalc.rendMaterialM2, 2)}</strong> pq/kg · Merma:{' '}
                      <strong>{formatNumber(liveCalc.pctMermaM2, 2)}%</strong>
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    <label className="block">
                      <span className="mb-1 block text-[11px] font-medium text-slate-600">
                        Bobinas
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        inputMode="numeric"
                        placeholder="0"
                        disabled={!m2}
                        value={bobinasM2}
                        onChange={(e) => setBobinasM2(e.target.value)}
                        className="w-full min-h-[44px] rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-sm tabular-nums disabled:bg-slate-100"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[11px] font-medium text-slate-600">
                        Peso (Kg)
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        placeholder="0.00"
                        disabled={!m2}
                        value={pesoM2}
                        onChange={(e) => setPesoM2(e.target.value)}
                        className="w-full min-h-[44px] rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-sm tabular-nums disabled:bg-slate-100"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[11px] font-medium text-slate-600">
                        Merma (Kg)
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        placeholder="0.00"
                        disabled={!m2}
                        value={mermaM2}
                        onChange={(e) => setMermaM2(e.target.value)}
                        className="w-full min-h-[44px] rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-sm tabular-nums disabled:bg-slate-100"
                      />
                    </label>
                  </div>
                </div>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">
                  Material Secundario · {enfardadora ? enfardadora.codigo : 'Enfardadora (E)'}
                </span>
                <span className="font-mono text-xs tabular-nums text-slate-600">
                  Rend Sec: <strong>{formatNumber(liveCalc.rendMaterialSec, 2)}</strong> fardos/kg · Merma:{' '}
                  <strong>{formatNumber(liveCalc.pctMermaSec, 2)}%</strong>
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <label className="block sm:col-span-1">
                  <span className="mb-1 block text-[11px] font-medium text-slate-600">
                    Material Secundario
                  </span>
                  <select
                    value={materialSecundarioId}
                    onChange={(e) => setMaterialSecundarioId(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900"
                  >
                    <option value="">Seleccionar...</option>
                    {materialesSecundarios.map((mat) => (
                      <option key={String(mat.id)} value={String(mat.id)}>
                        {mat.codigo} · {mat.proveedor || 'Sin proveedor'} ·{' '}
                        {mat.presentacion || mat.referencia || ''}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-slate-600">
                    Bobinas
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    inputMode="numeric"
                    placeholder="0"
                    value={bobinasSec}
                    onChange={(e) => setBobinasSec(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-sm tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-slate-600">
                    Peso (Kg)
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={pesoSec}
                    onChange={(e) => setPesoSec(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-sm tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-slate-600">
                    Merma (Kg)
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={mermaSec}
                    onChange={(e) => setMermaSec(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-sm tabular-nums"
                  />
                </label>
              </div>
            </div>

            <label className="block pt-2">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                Observaciones del Turno (opcional)
              </span>
              <textarea
                rows={2}
                placeholder="Notas de operación, cambios de formato o novedades de calidad..."
                value={observaciones}
                onChange={(e) => setObservaciones(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </label>
          </section>

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 active:scale-[0.99] disabled:opacity-50 sm:w-auto"
            >
              <Save className="h-4 w-4" />
              <span>{saving ? 'Calculando paradas y guardando...' : 'Guardar Producción'}</span>
            </button>
          </div>
        </form>
      ) : (
        <section className="space-y-4">
          {historyFeedback && (
            <div
              className={`rounded-xl border p-4 text-xs font-semibold flex items-center gap-2.5 ${
                historyFeedback.type === 'success'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'border-red-300 bg-red-50 text-red-900'
              }`}
            >
              {historyFeedback.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-red-700 shrink-0" />
              )}
              <span>{historyFeedback.message}</span>
            </div>
          )}

          {/* Filtros */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 max-w-xl">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-600">
                  Fecha
                </span>
                <input
                  type="date"
                  value={historyFecha}
                  onChange={(e) => setHistoryFecha(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-600">
                  Turno
                </span>
                <select
                  value={historyTurno}
                  onChange={(e) => setHistoryTurno(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                >
                  <option value="all">Todos los turnos</option>
                  {catalogos.turnos.map((t) => (
                    <option key={t.codigo} value={t.nombre || t.codigo}>
                      {t.nombre}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          {/* Tabla de Registros Guardados */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Registros Guardados en produccion_diaria ({historyRows.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Producción registrada para el {historyFecha}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3.5 py-3 font-semibold">Código</th>
                    <th className="px-3.5 py-3 font-semibold">Turno</th>
                    <th className="px-3.5 py-3 font-semibold">Línea</th>
                    <th className="px-3.5 py-3 font-semibold">Producto</th>
                    <th className="px-3.5 py-3 font-semibold text-right">Paq. M1</th>
                    <th className="px-3.5 py-3 font-semibold text-right">Paq. M2</th>
                    <th className="px-3.5 py-3 font-semibold text-right">Fardos</th>
                    <th className="px-3.5 py-3 font-semibold text-right">Kg</th>
                    <th className="px-3.5 py-3 font-semibold text-right">Merma %</th>
                    <th className="px-3.5 py-3 font-semibold text-right">Hrs Efec.</th>
                    {canEditDelete && (
                      <th className="px-3.5 py-3 font-semibold text-right">Acciones</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingHistory ? (
                    <tr>
                      <td
                        colSpan={canEditDelete ? 11 : 10}
                        className="px-4 py-8 text-center text-slate-500"
                      >
                        Cargando registros de producción...
                      </td>
                    </tr>
                  ) : historyRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canEditDelete ? 11 : 10}
                        className="px-4 py-8 text-center text-slate-500"
                      >
                        No hay registros guardados para esta fecha y turno.
                      </td>
                    </tr>
                  ) : (
                    historyRows.map((row) => {
                      const prod = productoMap.get(row.codigo_producto);
                      const mermaPct = computeRowMermaPct(row);
                      return (
                        <tr key={String(row.id)} className="hover:bg-slate-50/80">
                          <td className="px-3.5 py-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                            {row.codigo_produccion}
                          </td>
                          <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap">
                            {row.turno}
                          </td>
                          <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap">
                            {lineaMap.get(row.linea) || row.linea}
                          </td>
                          <td className="px-3.5 py-2.5 text-slate-800 whitespace-nowrap">
                            {prod?.presentacion || row.codigo_producto}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-slate-800">
                            {formatInt(row.paquetes_m1)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-slate-800">
                            {formatInt(row.paquetes_m2)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums text-blue-700">
                            {formatInt(row.fardos_produccion)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900">
                            {formatNumber(Number(row.kg_produccion) || 0, 1)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-amber-700">
                            {formatNumber(mermaPct, 2)}%
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-slate-700">
                            {formatNumber(Number(row.horas_efectivas_linea) || 0, 2)}
                          </td>
                          {canEditDelete && (
                            <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openEditModal(row)}
                                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                  <span>Editar</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeletingRow(row)}
                                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  <span>Eliminar</span>
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* Modal de Edición de Producción */}
      {editingRow && canEditDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Editar registro de producción"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Editar Producción {editingRow.codigo_produccion}
                </h3>
                <p className="text-xs text-slate-500">
                  Recalcula indicadores OEE, rendimientos y actualiza produccion_maquina
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Fecha
                </span>
                <input
                  type="date"
                  required
                  value={editFecha}
                  onChange={(e) => setEditFecha(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Turno
                </span>
                <select
                  required
                  value={editTurnoCodigo}
                  onChange={(e) => setEditTurnoCodigo(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {catalogos.turnos.map((t) => (
                    <option key={t.codigo} value={t.codigo}>
                      {t.nombre}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Línea
                </span>
                <select
                  required
                  value={editLineaCodigo}
                  onChange={(e) => setEditLineaCodigo(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {catalogos.lineas.map((l) => (
                    <option key={l.codigo} value={l.codigo}>
                      {l.nombre}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block sm:col-span-2">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Producto
                </span>
                <select
                  required
                  value={editProductoCodigo}
                  onChange={(e) => setEditProductoCodigo(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {catalogos.productos.map((p) => (
                    <option key={p.codigo} value={p.codigo}>
                      {p.presentacion} ({p.paquetes_por_fardo} pq/fardo · {p.peso_unitario} kg)
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Operador
                </span>
                <select
                  value={editOperador}
                  onChange={(e) => setEditOperador(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Sin asignar</option>
                  {(operadores.length > 0 ? operadores : catalogos.personal).map((op) => (
                    <option key={String(op.id)} value={op.nombre}>
                      {op.nombre}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-900 p-3.5 text-white sm:grid-cols-4">
              <div>
                <span className="text-[11px] text-slate-300">Total Paquetes</span>
                <div className="font-mono text-base font-bold tabular-nums">
                  {formatInt(editLiveCalc.totalPaquetes)}
                </div>
              </div>
              <div>
                <span className="text-[11px] text-slate-300">Fardos</span>
                <div className="font-mono text-base font-bold text-blue-400 tabular-nums">
                  {formatInt(editLiveCalc.fardos)}
                </div>
              </div>
              <div>
                <span className="text-[11px] text-slate-300">Kg Producción</span>
                <div className="font-mono text-base font-bold text-emerald-400 tabular-nums">
                  {formatNumber(editLiveCalc.kg, 1)}
                </div>
              </div>
              <div>
                <span className="text-[11px] text-slate-300">Merma Total</span>
                <div className="font-mono text-base font-bold text-amber-400 tabular-nums">
                  {formatNumber(editLiveCalc.pctMerma, 2)}%
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 p-3.5 space-y-2.5">
                <div className="text-xs font-bold text-slate-800">
                  {editEquipments.m1?.codigo || editingRow.maquina1 || 'M1'}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="mb-1 block text-[11px] text-slate-600">Paquetes</span>
                    <input
                      type="number"
                      min="0"
                      value={editPaquetesM1}
                      onChange={(e) => setEditPaquetesM1(e.target.value)}
                      className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] text-slate-600">Bobinas</span>
                    <input
                      type="number"
                      min="0"
                      value={editBobinasM1}
                      onChange={(e) => setEditBobinasM1(e.target.value)}
                      className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] text-slate-600">Peso (Kg)</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={editPesoM1}
                      onChange={(e) => setEditPesoM1(e.target.value)}
                      className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] text-slate-600">Merma (Kg)</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={editMermaM1}
                      onChange={(e) => setEditMermaM1(e.target.value)}
                      className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm"
                    />
                  </label>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 p-3.5 space-y-2.5">
                <div className="text-xs font-bold text-slate-800">
                  {editEquipments.m2?.codigo || editingRow.maquina2 || 'M2'}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="mb-1 block text-[11px] text-slate-600">Paquetes</span>
                    <input
                      type="number"
                      min="0"
                      value={editPaquetesM2}
                      onChange={(e) => setEditPaquetesM2(e.target.value)}
                      className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] text-slate-600">Bobinas</span>
                    <input
                      type="number"
                      min="0"
                      value={editBobinasM2}
                      onChange={(e) => setEditBobinasM2(e.target.value)}
                      className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] text-slate-600">Peso (Kg)</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={editPesoM2}
                      onChange={(e) => setEditPesoM2(e.target.value)}
                      className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] text-slate-600">Merma (Kg)</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={editMermaM2}
                      onChange={(e) => setEditMermaM2(e.target.value)}
                      className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm"
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-3.5 space-y-2.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-slate-600">
                    Material Primario (Proveedor M1/M2)
                  </span>
                  <select
                    value={editMatPrimId}
                    onChange={(e) => setEditMatPrimId(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                  >
                    <option value="">Sin asignar</option>
                    {materialesPrimarios.map((mat) => (
                      <option key={String(mat.id)} value={String(mat.id)}>
                        {mat.codigo} · {mat.proveedor || 'Sin proveedor'} ·{' '}
                        {mat.presentacion || mat.referencia || ''}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-slate-600">
                    Material Secundario ({editEquipments.enfardadora?.codigo || editingRow.enfardadora || 'Enfardadora'})
                  </span>
                  <select
                    value={editMatSecId}
                    onChange={(e) => setEditMatSecId(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                  >
                    <option value="">Ninguno</option>
                    {materialesSecundarios.map((mat) => (
                      <option key={String(mat.id)} value={String(mat.id)}>
                        {mat.codigo} · {mat.proveedor || 'Sin proveedor'} ·{' '}
                        {mat.presentacion || mat.referencia || ''}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <label className="block">
                  <span className="mb-1 block text-[11px] text-slate-600">Bobinas</span>
                  <input
                    type="number"
                    min="0"
                    value={editBobinasSec}
                    onChange={(e) => setEditBobinasSec(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] text-slate-600">Peso (Kg)</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editPesoSec}
                    onChange={(e) => setEditPesoSec(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] text-slate-600">Merma (Kg)</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editMermaSec}
                    onChange={(e) => setEditMermaSec(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm"
                  />
                </label>
              </div>
            </div>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                Observaciones
              </span>
              <textarea
                rows={2}
                value={editObservaciones}
                onChange={(e) => setEditObservaciones(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                <span>{savingEdit ? 'Recalculando...' : 'Guardar Cambios'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal de Confirmación de Eliminación */}
      {deletingRow && canEditDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar eliminación de producción"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-100 text-red-700 shrink-0">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Eliminar Registro {deletingRow.codigo_produccion}
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  Se eliminará el registro de <strong>produccion_diaria</strong> y en cascada su desglose asociado en <strong>produccion_maquina</strong>. Esta acción no se puede deshacer.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => setDeletingRow(null)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deletingBusy}
                onClick={handleConfirmDelete}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
                <span>{deletingBusy ? 'Eliminando...' : 'Confirmar Eliminación'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
