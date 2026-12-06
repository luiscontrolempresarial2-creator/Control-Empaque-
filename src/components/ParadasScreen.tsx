import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Edit3,
  History,
  Play,
  PowerOff,
  Radio,
  Save,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  closeDowntimeEvent,
  createManualDowntimeEvent,
  deleteDowntimeEvent,
  fetchDowntimeHistory,
  fetchOpenDowntimes,
  openDowntimeEvent,
  updateDowntimeEvent,
} from '../lib/dataService';
import {
  calculateManualDowntimeHours,
  formatElapsedHMS,
  formatNumber,
  getTodayLocalISO,
  isoToLocalTimeHHMM,
  isRowActive,
} from '../lib/oee';
import { isSupabaseConfigured } from '../lib/supabase';
import type { CatalogosState, EventoParada, UserSession } from '../types/database';

interface ParadasScreenProps {
  catalogos: CatalogosState;
  onCatalogRefresh: () => void;
  userSession: UserSession;
}

const TIPOS_EVENTO = [
  'Parada por Falla',
  'Parada Operacional',
  'Parada Logística',
] as const;

const TIPOS_FALLA = [
  'Mecánica',
  'Eléctrica',
  'Neumática',
  'Operacional',
  'Logística',
] as const;

function formatTimeShort(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '—';
  return d.toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const ParadasScreen: React.FC<ParadasScreenProps> = ({
  catalogos,
  onCatalogRefresh,
  userSession,
}) => {
  const assignedLine =
    userSession.rol === 'Operador' &&
    userSession.linea_asignada &&
    userSession.linea_asignada !== 'Todas'
      ? userSession.linea_asignada
      : null;

  const canManageHistory =
    userSession.rol === 'Administrador' ||
    userSession.rol === 'Analista Técnico';

  const [activeTab, setActiveTab] = useState<'abrir' | 'abiertas' | 'historial'>('abrir');
  const [registroMode, setRegistroMode] = useState<'vivo' | 'manual'>('vivo');
  const [lineaFilter, setLineaFilter] = useState<string>(() => assignedLine || 'Todas');
  const [openEvents, setOpenEvents] = useState<EventoParada[]>([]);
  const [loadingOpen, setLoadingOpen] = useState<boolean>(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Campos de creación
  const [fecha, setFecha] = useState<string>(getTodayLocalISO);
  const [turno, setTurno] = useState<string>('');
  const [equipoCodigo, setEquipoCodigo] = useState<string>('');
  const [operador, setOperador] = useState<string>(() =>
    userSession.rol === 'Operador' ? userSession.nombre_completo : ''
  );
  const [supervisor, setSupervisor] = useState<string>('');
  const [tipoEvento, setTipoEvento] = useState<string>(TIPOS_EVENTO[0]);
  const [tipoFalla, setTipoFalla] = useState<string>(TIPOS_FALLA[0]);
  const [causa, setCausa] = useState<string>('');
  const [observacion, setObservacion] = useState<string>('');
  const [marcarFueraServicio, setMarcarFueraServicio] = useState<boolean>(false);
  const [horaInicioManual, setHoraInicioManual] = useState<string>('08:00');
  const [horaFinManual, setHoraFinManual] = useState<string>('08:30');

  // Historial de paradas
  const [historyFecha, setHistoryFecha] = useState<string>(getTodayLocalISO);
  const [historyTurno, setHistoryTurno] = useState<string>('all');
  const [historyLinea, setHistoryLinea] = useState<string>(() => assignedLine || 'Todas');
  const [historyEvents, setHistoryEvents] = useState<EventoParada[]>([]);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false);

  // Modal de edición y confirmación de eliminación
  const [editingEvent, setEditingEvent] = useState<EventoParada | null>(null);
  const [editFecha, setEditFecha] = useState<string>('');
  const [editTurno, setEditTurno] = useState<string>('');
  const [editEquipo, setEditEquipo] = useState<string>('');
  const [editTipoEvento, setEditTipoEvento] = useState<string>('');
  const [editTipoFalla, setEditTipoFalla] = useState<string>('');
  const [editCausa, setEditCausa] = useState<string>('');
  const [editHoraInicio, setEditHoraInicio] = useState<string>('');
  const [editHoraFin, setEditHoraFin] = useState<string>('');
  const [editObservacion, setEditObservacion] = useState<string>('');
  const [savingEdit, setSavingEdit] = useState<boolean>(false);

  const [deletingEvent, setDeletingEvent] = useState<EventoParada | null>(null);
  const [deletingBusy, setDeletingBusy] = useState<boolean>(false);

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadOpenEvents = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    setLoadingOpen(true);
    try {
      const list = await fetchOpenDowntimes();
      setOpenEvents(list);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'No se pudieron cargar las paradas abiertas.',
      });
    } finally {
      setLoadingOpen(false);
    }
  }, []);

  const loadHistoryEvents = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    setLoadingHistory(true);
    try {
      const list = await fetchDowntimeHistory(historyFecha, historyTurno);
      setHistoryEvents(list);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'No se pudo cargar el historial de paradas.',
      });
    } finally {
      setLoadingHistory(false);
    }
  }, [historyFecha, historyTurno]);

  useEffect(() => {
    loadOpenEvents();
  }, [loadOpenEvents]);

  useEffect(() => {
    loadHistoryEvents();
  }, [loadHistoryEvents]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (assignedLine) {
      setLineaFilter(assignedLine);
      setHistoryLinea(assignedLine);
    } else {
      setLineaFilter('Todas');
      setHistoryLinea('Todas');
    }
  }, [assignedLine]);

  useEffect(() => {
    if (userSession.rol === 'Operador' && userSession.nombre_completo) {
      setOperador(userSession.nombre_completo);
    }
  }, [userSession.id, userSession.rol, userSession.nombre_completo]);

  const matchesLineaFilter = useCallback(
    (lineaValue: string, filterValue: string) => {
      if (!filterValue || filterValue === 'Todas') return true;
      if (lineaValue === filterValue) return true;
      const matchedLine = catalogos.lineas.find(
        (l) => l.codigo === filterValue || l.nombre === filterValue
      );
      if (!matchedLine) return false;
      return lineaValue === matchedLine.codigo || lineaValue === matchedLine.nombre;
    },
    [catalogos.lineas]
  );

  const activeEquipos = useMemo(
    () =>
      catalogos.equipos.filter(
        (eq) => isRowActive(eq) && matchesLineaFilter(eq.linea, lineaFilter)
      ),
    [catalogos.equipos, lineaFilter, matchesLineaFilter]
  );

  useEffect(() => {
    if (equipoCodigo && !activeEquipos.some((eq) => eq.codigo === equipoCodigo)) {
      setEquipoCodigo('');
    }
  }, [activeEquipos, equipoCodigo]);

  const filteredOpenEvents = useMemo(
    () => openEvents.filter((ev) => matchesLineaFilter(ev.linea, lineaFilter)),
    [openEvents, lineaFilter, matchesLineaFilter]
  );

  const filteredHistoryEvents = useMemo(
    () => historyEvents.filter((ev) => matchesLineaFilter(ev.linea, historyLinea)),
    [historyEvents, historyLinea, matchesLineaFilter]
  );

  const operadores = useMemo(() => {
    const base = catalogos.personal.filter((p) =>
      (p.rol || '').toLowerCase().includes('oper')
    );
    const list = base.length > 0 ? [...base] : [...catalogos.personal];
    if (
      userSession.rol === 'Operador' &&
      userSession.nombre_completo &&
      !list.some((p) => p.nombre === userSession.nombre_completo)
    ) {
      list.unshift({
        id: `session-${userSession.id}`,
        codigo: userSession.usuario,
        nombre: userSession.nombre_completo,
        rol: 'Operador',
        linea: userSession.linea_asignada,
      });
    }
    return list;
  }, [catalogos.personal, userSession]);

  const supervisores = useMemo(
    () =>
      catalogos.personal.filter((p) =>
        (p.rol || '').toLowerCase().includes('super')
      ),
    [catalogos.personal]
  );

  const filteredCausas = useMemo(() => {
    const matching = catalogos.causasParada.filter(
      (c) => !c.tipo_falla || c.tipo_falla === tipoFalla
    );
    return matching.length > 0 ? matching : catalogos.causasParada;
  }, [catalogos.causasParada, tipoFalla]);

  const editFilteredCausas = useMemo(() => {
    const matching = catalogos.causasParada.filter(
      (c) => !c.tipo_falla || c.tipo_falla === editTipoFalla
    );
    return matching.length > 0 ? matching : catalogos.causasParada;
  }, [catalogos.causasParada, editTipoFalla]);

  useEffect(() => {
    if (!turno && catalogos.turnos.length > 0) {
      setTurno(catalogos.turnos[0].nombre || catalogos.turnos[0].codigo);
    }
  }, [catalogos.turnos, turno]);

  const selectedEquipo = useMemo(
    () => catalogos.equipos.find((e) => e.codigo === equipoCodigo) || null,
    [catalogos.equipos, equipoCodigo]
  );

  const lineaMap = useMemo(() => {
    const map = new Map<string, string>();
    catalogos.lineas.forEach((l) => {
      map.set(l.codigo, l.nombre);
      map.set(l.nombre, l.nombre);
    });
    return map;
  }, [catalogos.lineas]);

  const detectedLineaLabel = useMemo(() => {
    if (!selectedEquipo) return 'Selecciona un equipo';
    return lineaMap.get(selectedEquipo.linea) || selectedEquipo.linea;
  }, [selectedEquipo, lineaMap]);

  const computedPrioridad =
    tipoFalla === 'Mecánica' || tipoFalla === 'Eléctrica' ? 'ALTA' : 'MEDIA';

  const manualPreview = useMemo(() => {
    if (!fecha || !horaInicioManual || !horaFinManual) return null;
    try {
      return calculateManualDowntimeHours(fecha, horaInicioManual, horaFinManual);
    } catch {
      return null;
    }
  }, [fecha, horaInicioManual, horaFinManual]);

  const editPreview = useMemo(() => {
    if (!editFecha || !editHoraInicio || !editHoraFin) return null;
    try {
      return calculateManualDowntimeHours(editFecha, editHoraInicio, editHoraFin);
    } catch {
      return null;
    }
  }, [editFecha, editHoraInicio, editHoraFin]);

  const handleOpenParada = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!isSupabaseConfigured) {
      setFeedback({
        type: 'error',
        message: 'Configura Supabase antes de registrar paradas.',
      });
      return;
    }
    if (!turno || !selectedEquipo) {
      setFeedback({
        type: 'error',
        message: 'Selecciona el Turno y el Equipo afectado.',
      });
      return;
    }

    if (registroMode === 'manual' && (!horaInicioManual || !horaFinManual)) {
      setFeedback({
        type: 'error',
        message: 'Ingresa Hora de Inicio y Hora de Fin para el registro manual.',
      });
      return;
    }

    setSubmitting(true);
    try {
      if (registroMode === 'manual') {
        const created = await createManualDowntimeEvent({
          fecha,
          turno,
          linea: selectedEquipo.linea,
          equipo: selectedEquipo.codigo,
          operador: operador || null,
          supervisor: supervisor || null,
          tipoEvento,
          tipoFalla,
          causa,
          observacion,
          horaInicio: horaInicioManual,
          horaFin: horaFinManual,
        });

        setFeedback({
          type: 'success',
          message: `Parada ${created.codigo_evento} guardada como CERRADO (${formatNumber(
            Number(created.tiempo_parada_horas) || 0,
            2
          )} horas).`,
        });
        setObservacion('');
        setHistoryFecha(fecha);
        await loadHistoryEvents();
        onCatalogRefresh();
      } else {
        const created = await openDowntimeEvent({
          fecha,
          turno,
          linea: selectedEquipo.linea,
          equipo: selectedEquipo.codigo,
          operador: operador || null,
          supervisor: supervisor || null,
          tipoEvento,
          tipoFalla,
          causa,
          observacion,
          marcarFueraServicio,
        });

        setFeedback({
          type: 'success',
          message: `Parada ${created.codigo_evento} abierta (${created.prioridad}). Cronómetro iniciado.`,
        });
        setObservacion('');
        setMarcarFueraServicio(false);
        await Promise.all([loadOpenEvents(), loadHistoryEvents()]);
        onCatalogRefresh();
        setActiveTab('abiertas');
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Error al registrar la parada.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseParada = async (evento: EventoParada) => {
    setFeedback(null);
    setClosingId(String(evento.id));
    try {
      const closed = await closeDowntimeEvent(evento);
      setFeedback({
        type: 'success',
        message: `Parada ${closed.codigo_evento} cerrada. Tiempo registrado: ${formatNumber(
          Number(closed.tiempo_parada_horas) || 0,
          2
        )} horas.`,
      });
      await Promise.all([loadOpenEvents(), loadHistoryEvents()]);
      onCatalogRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Error al cerrar la parada.',
      });
    } finally {
      setClosingId(null);
    }
  };

  const openEditModal = (ev: EventoParada) => {
    setFeedback(null);
    setEditingEvent(ev);
    setEditFecha(ev.fecha);
    setEditTurno(ev.turno);
    setEditEquipo(ev.equipo);
    setEditTipoEvento(ev.tipo_evento || TIPOS_EVENTO[0]);
    setEditTipoFalla(ev.tipo_falla || TIPOS_FALLA[0]);
    setEditCausa(ev.causa || '');
    setEditHoraInicio(isoToLocalTimeHHMM(ev.hora_parada) || '08:00');
    setEditHoraFin(isoToLocalTimeHHMM(ev.hora_operativa) || '');
    setEditObservacion(ev.observacion || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEvent || !canManageHistory) return;

    const eqObj = catalogos.equipos.find((eq) => eq.codigo === editEquipo);
    const resolvedLinea = eqObj ? eqObj.linea : editingEvent.linea;

    setSavingEdit(true);
    try {
      const updated = await updateDowntimeEvent(editingEvent.id, {
        fecha: editFecha,
        turno: editTurno,
        linea: resolvedLinea,
        equipo: editEquipo,
        tipoEvento: editTipoEvento,
        tipoFalla: editTipoFalla,
        causa: editCausa,
        observacion: editObservacion,
        horaInicio: editHoraInicio,
        horaFin: editHoraFin,
        estadoActual: editingEvent.estado,
      });

      setEditingEvent(null);
      setFeedback({
        type: 'success',
        message: `Parada ${updated.codigo_evento} actualizada correctamente (${formatNumber(
          Number(updated.tiempo_parada_horas) || 0,
          2
        )} h).`,
      });
      await Promise.all([loadOpenEvents(), loadHistoryEvents()]);
      onCatalogRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Error al actualizar la parada.',
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingEvent || !canManageHistory) return;
    setDeletingBusy(true);
    try {
      await deleteDowntimeEvent(deletingEvent);
      setFeedback({
        type: 'success',
        message: `Parada ${deletingEvent.codigo_evento} eliminada de eventos_parada.`,
      });
      setDeletingEvent(null);
      await Promise.all([loadOpenEvents(), loadHistoryEvents()]);
      onCatalogRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Error al eliminar la parada.',
      });
    } finally {
      setDeletingBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="inline-flex w-full overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-1 lg:w-auto">
          <button
            type="button"
            onClick={() => setActiveTab('abrir')}
            className={`flex-1 lg:flex-initial min-h-[44px] rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'abrir'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Abrir Parada
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('abiertas')}
            className={`flex-1 lg:flex-initial min-h-[44px] rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'abiertas'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Paradas Abiertas ({filteredOpenEvents.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('historial')}
            className={`flex-1 lg:flex-initial min-h-[44px] rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'historial'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Historial de Paradas ({filteredHistoryEvents.length})
          </button>
        </div>

        {activeTab !== 'historial' && (
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <span className="whitespace-nowrap">Línea:</span>
            <select
              value={lineaFilter}
              onChange={(e) => setLineaFilter(e.target.value)}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900"
            >
              <option value="Todas">Todas las líneas</option>
              {catalogos.lineas.map((l) => (
                <option key={l.codigo} value={l.codigo}>
                  {l.nombre}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {feedback && (
        <div
          className={`rounded-xl border p-4 text-xs font-semibold flex items-center gap-2.5 ${
            feedback.type === 'success'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
              : 'border-red-300 bg-red-50 text-red-900'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 text-red-700 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {activeTab === 'abrir' && (
        <form
          onSubmit={handleOpenParada}
          className="rounded-xl border border-slate-200 bg-white p-5 space-y-5"
        >
          {/* Selector superior de modo */}
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs font-semibold text-slate-700">
              Modo de Registro de Parada
            </div>
            <div className="inline-flex w-full rounded-lg border border-slate-200 bg-white p-1 sm:w-auto">
              <button
                type="button"
                onClick={() => setRegistroMode('vivo')}
                className={`flex-1 sm:flex-initial inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  registroMode === 'vivo'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Radio className="h-3.5 w-3.5" />
                <span>En Vivo (Cronómetro)</span>
              </button>
              <button
                type="button"
                onClick={() => setRegistroMode('manual')}
                className={`flex-1 sm:flex-initial inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  registroMode === 'manual'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <History className="h-3.5 w-3.5" />
                <span>Registro Manual (Diferido)</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {registroMode === 'vivo'
                  ? 'Registrar Nuevo Evento de Parada en Vivo'
                  : 'Registro Manual de Parada Cerrada (Diferido)'}
              </h2>
              <p className="text-xs text-slate-500">
                {registroMode === 'vivo'
                  ? 'Al abrir la parada se genera código único (EV00001) e inicia el cronómetro'
                  : 'Ingresa hora de inicio y fin; calcula la duración automáticamente y guarda como CERRADO'}
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-bold ${
                computedPrioridad === 'ALTA' ? 'text-red-700' : 'text-amber-700'
              }`}
            >
              <AlertTriangle className="h-4 w-4" />
              Prioridad asignada: {computedPrioridad}
            </span>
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

            {registroMode === 'manual' && (
              <>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Hora de Inicio
                  </span>
                  <input
                    type="time"
                    required
                    value={horaInicioManual}
                    onChange={(e) => setHoraInicioManual(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900"
                  />
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Hora de Fin
                  </span>
                  <input
                    type="time"
                    required
                    value={horaFinManual}
                    onChange={(e) => setHoraFinManual(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900"
                  />
                </label>
              </>
            )}

            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                Turno
              </span>
              <select
                required
                value={turno}
                onChange={(e) => setTurno(e.target.value)}
                className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              >
                <option value="">Seleccionar turno...</option>
                {catalogos.turnos.map((t) => (
                  <option key={t.codigo} value={t.nombre || t.codigo}>
                    {t.nombre}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                Equipo (detecta línea)
              </span>
              <select
                required
                value={equipoCodigo}
                onChange={(e) => setEquipoCodigo(e.target.value)}
                className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              >
                <option value="">Seleccionar equipo...</option>
                {activeEquipos.map((eq) => (
                  <option key={eq.codigo} value={eq.codigo}>
                    {eq.codigo} · {lineaMap.get(eq.linea) || eq.linea}
                  </option>
                ))}
              </select>
            </label>

            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex flex-col justify-center">
              <span className="text-[11px] font-medium text-slate-500">
                Línea Detectada Automáticamente
              </span>
              <span className="mt-0.5 text-sm font-semibold text-slate-900">
                {detectedLineaLabel}
              </span>
            </div>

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
                {operadores.map((op) => (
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

            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                Tipo de Evento
              </span>
              <select
                value={tipoEvento}
                onChange={(e) => setTipoEvento(e.target.value)}
                className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              >
                {TIPOS_EVENTO.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                Tipo de Falla
              </span>
              <select
                value={tipoFalla}
                onChange={(e) => setTipoFalla(e.target.value)}
                className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              >
                {TIPOS_FALLA.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                Causa
              </span>
              <select
                value={causa}
                onChange={(e) => setCausa(e.target.value)}
                className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              >
                <option value="">Seleccionar causa...</option>
                {filteredCausas.map((c) => (
                  <option key={String(c.id)} value={c.causa}>
                    {c.causa}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {registroMode === 'manual' && manualPreview && (
            <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-blue-950">
              <span className="font-semibold">
                Duración calculada automáticamente (estado inicial: CERRADO)
              </span>
              <span className="font-mono text-sm font-bold tabular-nums">
                {formatNumber(manualPreview.hours, 2)} h
                {manualPreview.crossedMidnight ? ' · incluye cambio de día (+24h)' : ''}
              </span>
            </div>
          )}

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">
              Observación Detallada
            </span>
            <textarea
              rows={2}
              placeholder="Describe el síntoma, componente afectado o acción requerida..."
              value={observacion}
              onChange={(e) => setObservacion(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </label>

          {registroMode === 'vivo' && (
            <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-start gap-3">
                <PowerOff className="mt-0.5 h-5 w-5 text-red-600 shrink-0" />
                <div>
                  <span className="block text-sm font-semibold text-slate-900">
                    Marcar equipo fuera de servicio
                  </span>
                  <span className="block text-xs text-slate-500">
                    Cambia el estado del equipo a Inactiva y registra en historial_inactividad
                  </span>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={marcarFueraServicio}
                onClick={() => setMarcarFueraServicio((prev) => !prev)}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                  marcarFueraServicio ? 'bg-red-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                    marcarFueraServicio ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className={`inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-semibold text-white transition-colors disabled:opacity-50 sm:w-auto ${
                registroMode === 'manual'
                  ? 'bg-blue-600 hover:bg-blue-700'
                  : 'bg-red-600 hover:bg-red-700'
              }`}
            >
              {registroMode === 'manual' ? (
                <Save className="h-4 w-4" />
              ) : (
                <Play className="h-4 w-4" />
              )}
              <span>
                {submitting
                  ? 'Guardando...'
                  : registroMode === 'manual'
                    ? 'Guardar Parada Cerrada'
                    : 'Abrir Parada e Iniciar Cronómetro'}
              </span>
            </button>
          </div>
        </form>
      )}

      {activeTab === 'abiertas' && (
        <section className="space-y-4">
          {loadingOpen ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
              Cargando paradas abiertas...
            </div>
          ) : filteredOpenEvents.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
              <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-600" />
              <h3 className="mt-2.5 text-sm font-semibold text-slate-900">
                No hay paradas abiertas en este momento
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                {lineaFilter === 'Todas'
                  ? 'Todos los equipos registrados operan con normalidad.'
                  : `Sin paradas abiertas para ${lineaMap.get(lineaFilter) || lineaFilter}.`}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {filteredOpenEvents.map((ev) => {
                const elapsed = formatElapsedHMS(ev.hora_parada, nowMs);
                const isHigh = (ev.prioridad || '').toUpperCase() === 'ALTA';
                return (
                  <article
                    key={String(ev.id)}
                    className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-mono font-bold text-slate-900">
                              {ev.codigo_evento}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span
                              className={`font-bold ${
                                isHigh ? 'text-red-700' : 'text-amber-700'
                              }`}
                            >
                              {ev.prioridad}
                            </span>
                          </div>
                          <h3 className="mt-1 text-base font-semibold text-slate-900">
                            {ev.equipo}
                          </h3>
                          <p className="text-xs text-slate-500">
                            {lineaMap.get(ev.linea) || ev.linea} · {ev.turno}
                          </p>
                        </div>

                        <div className="rounded-lg bg-slate-900 px-3 py-2 text-right text-white shrink-0">
                          <div className="flex items-center justify-end gap-1.5 text-[10px] text-slate-300">
                            <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
                            <span>En parada</span>
                          </div>
                          <div className="mt-0.5 font-mono text-lg font-bold tabular-nums tracking-tight">
                            {elapsed}
                          </div>
                        </div>
                      </div>

                      <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
                        <div className="font-semibold text-slate-900">
                          {ev.tipo_evento} · {ev.tipo_falla}
                          {ev.causa ? ` · ${ev.causa}` : ''}
                        </div>
                        {ev.observacion && (
                          <p className="text-slate-600">{ev.observacion}</p>
                        )}
                        <div className="flex items-center gap-1.5 pt-1 text-[11px] text-slate-500 font-mono">
                          <Clock className="h-3.5 w-3.5" />
                          <span>
                            Inicio:{' '}
                            {new Date(ev.hora_parada).toLocaleString('es-ES', {
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={closingId === String(ev.id)}
                      onClick={() => handleCloseParada(ev)}
                      className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Square className="h-4 w-4 fill-current" />
                      <span>
                        {closingId === String(ev.id) ? 'Cerrando...' : 'Cerrar Parada'}
                      </span>
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {activeTab === 'historial' && (
        <section className="space-y-4">
          {/* Filtros de historial */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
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

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-600">
                  Línea
                </span>
                <select
                  value={historyLinea}
                  onChange={(e) => setHistoryLinea(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                >
                  <option value="Todas">Todas las líneas</option>
                  {catalogos.lineas.map((l) => (
                    <option key={l.codigo} value={l.codigo}>
                      {l.nombre}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          {/* Tabla de historial */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Historial de Paradas ({filteredHistoryEvents.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Registros de eventos_parada para el {historyFecha}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3.5 py-3 font-semibold">Código</th>
                    <th className="px-3.5 py-3 font-semibold">Equipo</th>
                    <th className="px-3.5 py-3 font-semibold">Línea</th>
                    <th className="px-3.5 py-3 font-semibold">Tipo Evento</th>
                    <th className="px-3.5 py-3 font-semibold">Tipo Falla</th>
                    <th className="px-3.5 py-3 font-semibold">Causa</th>
                    <th className="px-3.5 py-3 font-semibold text-right">Inicio</th>
                    <th className="px-3.5 py-3 font-semibold text-right">Fin</th>
                    <th className="px-3.5 py-3 font-semibold text-right">Tiempo (h)</th>
                    <th className="px-3.5 py-3 font-semibold">Estado</th>
                    {canManageHistory && (
                      <th className="px-3.5 py-3 font-semibold text-right">Acciones</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingHistory ? (
                    <tr>
                      <td
                        colSpan={canManageHistory ? 11 : 10}
                        className="px-4 py-8 text-center text-slate-500"
                      >
                        Cargando historial de paradas...
                      </td>
                    </tr>
                  ) : filteredHistoryEvents.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canManageHistory ? 11 : 10}
                        className="px-4 py-8 text-center text-slate-500"
                      >
                        No hay paradas registradas para los filtros seleccionados.
                      </td>
                    </tr>
                  ) : (
                    filteredHistoryEvents.map((ev) => {
                      const isOpen = (ev.estado || '').toUpperCase() === 'ABIERTO';
                      return (
                        <tr key={String(ev.id)} className="hover:bg-slate-50/80">
                          <td className="px-3.5 py-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                            {ev.codigo_evento}
                          </td>
                          <td className="px-3.5 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                            {ev.equipo}
                          </td>
                          <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap">
                            {lineaMap.get(ev.linea) || ev.linea}
                          </td>
                          <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap">
                            {ev.tipo_evento}
                          </td>
                          <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap">
                            {ev.tipo_falla}
                          </td>
                          <td className="px-3.5 py-2.5 text-slate-600 max-w-[200px] truncate">
                            {ev.causa || '—'}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {formatTimeShort(ev.hora_parada)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {formatTimeShort(ev.hora_operativa)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                            {ev.tiempo_parada_horas !== null &&
                            ev.tiempo_parada_horas !== undefined
                              ? formatNumber(Number(ev.tiempo_parada_horas), 2)
                              : '—'}
                          </td>
                          <td className="px-3.5 py-2.5 whitespace-nowrap">
                            <span
                              className={`font-semibold ${
                                isOpen ? 'text-red-700' : 'text-emerald-700'
                              }`}
                            >
                              {ev.estado}
                            </span>
                          </td>
                          {canManageHistory && (
                            <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openEditModal(ev)}
                                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                  <span>Editar</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeletingEvent(ev)}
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

      {/* Modal de Edición de Parada */}
      {editingEvent && canManageHistory && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Editar evento de parada"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Editar Parada {editingEvent.codigo_evento}
                </h3>
                <p className="text-xs text-slate-500">
                  Recalcula automáticamente tiempo_parada_horas al modificar inicio/fin
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingEvent(null)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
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
                  value={editTurno}
                  onChange={(e) => setEditTurno(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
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
                  required
                  value={editEquipo}
                  onChange={(e) => setEditEquipo(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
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
                  Tipo de Evento
                </span>
                <select
                  value={editTipoEvento}
                  onChange={(e) => setEditTipoEvento(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {TIPOS_EVENTO.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Tipo de Falla
                </span>
                <select
                  value={editTipoFalla}
                  onChange={(e) => setEditTipoFalla(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {TIPOS_FALLA.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Causa
                </span>
                <select
                  value={editCausa}
                  onChange={(e) => setEditCausa(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Seleccionar causa...</option>
                  {editFilteredCausas.map((c) => (
                    <option key={String(c.id)} value={c.causa}>
                      {c.causa}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Hora Inicio
                </span>
                <input
                  type="time"
                  required
                  value={editHoraInicio}
                  onChange={(e) => setEditHoraInicio(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Hora Fin (opcional si sigue abierta)
                </span>
                <input
                  type="time"
                  value={editHoraFin}
                  onChange={(e) => setEditHoraFin(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </label>
            </div>

            {editPreview && (
              <div className="rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 flex items-center justify-between text-xs text-blue-950">
                <span>Tiempo de parada recalculado:</span>
                <span className="font-mono font-bold tabular-nums">
                  {formatNumber(editPreview.hours, 2)} h
                  {editPreview.crossedMidnight ? ' (+24h)' : ''}
                </span>
              </div>
            )}

            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                Observación
              </span>
              <textarea
                rows={2}
                value={editObservacion}
                onChange={(e) => setEditObservacion(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingEvent(null)}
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
                <span>{savingEdit ? 'Guardando...' : 'Guardar Cambios'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal de Confirmación de Eliminación */}
      {deletingEvent && canManageHistory && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar eliminación de parada"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-100 text-red-700 shrink-0">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Eliminar Parada {deletingEvent.codigo_evento}
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  ¿Seguro que deseas eliminar este evento de parada ({deletingEvent.equipo}) de Supabase? Esta acción no se puede deshacer.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => setDeletingEvent(null)}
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
