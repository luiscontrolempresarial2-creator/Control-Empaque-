import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Database,
  DollarSign,
  Edit3,
  KeyRound,
  Link2,
  Lock,
  MapPin,
  Palette,
  Plus,
  Power,
  RefreshCw,
  Save,
  Server,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  Unplug,
  X,
} from 'lucide-react';
import {
  executeCleanOperationalReset,
  fetchCompanyProfile,
  fetchInventarioPiso,
  fetchZonasAlmacen,
  saveCompanyProfile,
  saveInitialInventoryBalance,
  toggleZonaAlmacenActiva,
  upsertZonaAlmacen,
  type SaveInitialInventoryResult,
} from '../lib/dataService';
import {
  formatInt,
  formatNumber,
  getTodayLocalISO,
  isRowActive,
  matchZonaAlmacen,
  round2,
} from '../lib/oee';
import {
  disconnectCustomSupabaseConnection,
  getActiveSupabaseConfig,
  getDisplayCompanyProfile,
  isSupabaseConfigured,
  subscribeSupabaseConfig,
  verifySupportMasterKey,
  type ActiveSupabaseConfig,
  type CompanyProfile,
} from '../lib/supabase';
import { THEME_OPTIONS } from '../lib/themes';
import type {
  CatalogosState,
  InventarioPiso,
  ThemeId,
  UserSession,
  ZonaAlmacen,
} from '../types/database';
import { DatabaseConnectionModal } from './DatabaseConnectionModal';

interface AjustesScreenProps {
  catalogos: CatalogosState;
  userSession: UserSession;
  currentTheme: ThemeId;
  onSelectTheme: (themeId: ThemeId) => void;
  onSyncManual: () => Promise<void>;
  syncing: boolean;
  lastSyncedAt: string | null;
  mostrarCostosConsumibles: boolean;
  onToggleCostosConsumibles: (nextValue: boolean) => Promise<void>;
  onNavigateToInventario?: () => void;
  onDatabaseChanged?: (config: ActiveSupabaseConfig) => void;
}

type AjustesTab = 'apariencia' | 'zonas' | 'inventario' | 'sincronizacion';

interface InitialRowDraft {
  bultos: string;
  bultosPorPaleta: string;
  zonaUbicacion: string;
}

function formatPaletasTexto(paletas: number, sueltos: number): string {
  const palLabel = paletas === 1 ? 'Paleta' : 'Paletas';
  const bultoLabel = sueltos === 1 ? 'bulto' : 'bultos';
  return `${formatInt(paletas)} ${palLabel} + ${formatInt(sueltos)} ${bultoLabel}`;
}

export const AjustesScreen: React.FC<AjustesScreenProps> = ({
  catalogos,
  userSession,
  currentTheme,
  onSelectTheme,
  onSyncManual,
  syncing,
  lastSyncedAt,
  mostrarCostosConsumibles,
  onToggleCostosConsumibles,
  onNavigateToInventario,
  onDatabaseChanged,
}) => {
  const isAdmin = userSession.rol === 'Administrador';
  const [activeTab, setActiveTab] = useState<AjustesTab>('apariencia');

  const effectiveTab: AjustesTab = isAdmin ? activeTab : 'apariencia';

  const [dbConfig, setDbConfig] = useState<ActiveSupabaseConfig>(() =>
    getActiveSupabaseConfig()
  );
  const [companyProfile, setCompanyProfile] = useState<CompanyProfile>(() =>
    getDisplayCompanyProfile()
  );
  const [empresaNombreInput, setEmpresaNombreInput] = useState<string>(
    () => getDisplayCompanyProfile().nombreEmpresa
  );
  const [empresaDescripcionInput, setEmpresaDescripcionInput] =
    useState<string>(() => getDisplayCompanyProfile().descripcionEmpresa);
  const [savingCompanyProfile, setSavingCompanyProfile] =
    useState<boolean>(false);

  const [showDbModal, setShowDbModal] = useState<boolean>(false);
  const [showDisconnectDbModal, setShowDisconnectDbModal] =
    useState<boolean>(false);
  const [disconnectSupportKey, setDisconnectSupportKey] = useState<string>('');
  const [disconnectKeyError, setDisconnectKeyError] = useState<string | null>(
    null
  );
  const [verifyingDisconnect, setVerifyingDisconnect] =
    useState<boolean>(false);

  useEffect(() => {
    const syncLocalDisplay = () => {
      setDbConfig(getActiveSupabaseConfig());
      const profile = getDisplayCompanyProfile();
      setCompanyProfile(profile);
    };
    syncLocalDisplay();
    return subscribeSupabaseConfig(syncLocalDisplay);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    void fetchCompanyProfile()
      .then((remote) => {
        const display = getDisplayCompanyProfile();
        setCompanyProfile(display);
        setEmpresaNombreInput(remote.nombreEmpresa || display.nombreEmpresa);
        setEmpresaDescripcionInput(remote.descripcionEmpresa || '');
      })
      .catch(() => {
        // Ignorar errores silenciosos de lectura inicial
      });
  }, []);

  const [savingSwitch, setSavingSwitch] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // =========================================================
  // Pestaña 2: Áreas de Almacén (zonas_almacen)
  // =========================================================
  const [zonasList, setZonasList] = useState<ZonaAlmacen[]>(
    catalogos.zonasAlmacen
  );
  const [loadingZonas, setLoadingZonas] = useState<boolean>(false);
  const [zonaError, setZonaError] = useState<string | null>(null);
  const [editingZona, setEditingZona] = useState<ZonaAlmacen | null>(null);
  const [zonaCodigo, setZonaCodigo] = useState<string>('');
  const [zonaNombre, setZonaNombre] = useState<string>('');
  const [zonaDescripcion, setZonaDescripcion] = useState<string>('');
  const [zonaCapacidad, setZonaCapacidad] = useState<string>('30');
  const [savingZona, setSavingZona] = useState<boolean>(false);
  const [togglingZonaId, setTogglingZonaId] = useState<string | null>(null);

  useEffect(() => {
    setZonasList(catalogos.zonasAlmacen);
  }, [catalogos.zonasAlmacen]);

  const activeZonas = useMemo(
    () => zonasList.filter((z) => z.activa),
    [zonasList]
  );

  const loadZonas = useCallback(async () => {
    if (!isAdmin || !isSupabaseConfigured) return;
    setLoadingZonas(true);
    setZonaError(null);
    try {
      const rows = await fetchZonasAlmacen();
      setZonasList(rows);
    } catch (err) {
      setZonaError(
        err instanceof Error
          ? err.message
          : 'No se pudieron cargar las áreas de almacén.'
      );
    } finally {
      setLoadingZonas(false);
    }
  }, [isAdmin]);

  const startEditZona = (zona: ZonaAlmacen) => {
    setEditingZona(zona);
    setZonaCodigo(zona.codigo);
    setZonaNombre(zona.nombre);
    setZonaDescripcion(zona.descripcion || '');
    setZonaCapacidad(String(zona.capacidad_paletas || 30));
    setZonaError(null);
    setFeedback(null);
  };

  const resetZonaForm = () => {
    setEditingZona(null);
    setZonaCodigo('');
    setZonaNombre('');
    setZonaDescripcion('');
    setZonaCapacidad('30');
    setZonaError(null);
  };

  const handleSaveZona = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !isSupabaseConfigured || savingZona) return;
    setSavingZona(true);
    setZonaError(null);
    setFeedback(null);

    try {
      const saved = await upsertZonaAlmacen(
        {
          codigo: zonaCodigo,
          nombre: zonaNombre,
          descripcion: zonaDescripcion,
          capacidad_paletas: Number(zonaCapacidad) || 30,
          activa: editingZona ? editingZona.activa : true,
        },
        editingZona?.id
      );

      await loadZonas();
      await onSyncManual();
      resetZonaForm();
      setFeedback({
        type: 'success',
        message: editingZona
          ? `Área ${saved.codigo} (${saved.nombre}) actualizada correctamente en zonas_almacen.`
          : `Nueva área ${saved.codigo} (${saved.nombre}) creada correctamente en zonas_almacen.`,
      });
    } catch (err) {
      setZonaError(
        err instanceof Error
          ? err.message
          : 'No se pudo guardar el área de almacén.'
      );
    } finally {
      setSavingZona(false);
    }
  };

  const handleToggleZonaStatus = async (zona: ZonaAlmacen) => {
    if (!isAdmin || !isSupabaseConfigured || togglingZonaId) return;
    setTogglingZonaId(zona.id);
    setZonaError(null);
    setFeedback(null);
    try {
      const updated = await toggleZonaAlmacenActiva(zona);
      await loadZonas();
      await onSyncManual();
      setFeedback({
        type: 'success',
        message: `Área ${updated.codigo} (${updated.nombre}) marcada como ${
          updated.activa ? 'Activa' : 'Inactiva'
        }.`,
      });
    } catch (err) {
      setZonaError(
        err instanceof Error
          ? err.message
          : 'No se pudo cambiar el estado del área.'
      );
    } finally {
      setTogglingZonaId(null);
    }
  };

  // =========================================================
  // Pestaña 3: Inventario Inicial PT (solo Administrador)
  // =========================================================
  const activeProducts = useMemo(
    () => catalogos.productos.filter((p) => isRowActive(p)),
    [catalogos.productos]
  );

  const [initialDrafts, setInitialDrafts] = useState<
    Record<string, InitialRowDraft>
  >({});
  const [loadingInitialStock, setLoadingInitialStock] = useState<boolean>(false);
  const [initialLoadError, setInitialLoadError] = useState<string | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState<boolean>(false);
  const [savingInitialStock, setSavingInitialStock] = useState<boolean>(false);
  const [initialSaveResult, setInitialSaveResult] =
    useState<SaveInitialInventoryResult | null>(null);

  const loadInitialInventory = useCallback(async () => {
    if (!isAdmin || !isSupabaseConfigured) return;
    setLoadingInitialStock(true);
    setInitialLoadError(null);
    try {
      const floorRows = await fetchInventarioPiso();
      const floorMap = new Map<string, InventarioPiso>();
      floorRows.forEach((row) => floorMap.set(row.codigo_producto, row));

      const defaultZonaName = activeZonas[0]?.nombre || 'Zona A';

      const nextDrafts: Record<string, InitialRowDraft> = {};
      activeProducts.forEach((prod) => {
        const existing = floorMap.get(prod.codigo);
        const matchedZona = matchZonaAlmacen(existing?.zona_ubicacion, zonasList);
        const resolvedZona =
          matchedZona?.nombre ||
          (existing?.zona_ubicacion || '').trim() ||
          defaultZonaName;

        nextDrafts[prod.codigo] = {
          bultos: String(
            Math.max(0, Math.round(Number(existing?.stock_fardos) || 0))
          ),
          bultosPorPaleta: String(
            Math.max(1, Math.round(Number(existing?.bultos_por_paleta) || 50))
          ),
          zonaUbicacion: resolvedZona,
        };
      });
      setInitialDrafts(nextDrafts);
    } catch (err) {
      setInitialLoadError(
        err instanceof Error
          ? err.message
          : 'No se pudo cargar el inventario actual en piso.'
      );
    } finally {
      setLoadingInitialStock(false);
    }
  }, [isAdmin, activeProducts, activeZonas, zonasList]);

  useEffect(() => {
    loadInitialInventory();
  }, [loadInitialInventory]);

  const computedInitialRows = useMemo(() => {
    const fallbackZona = activeZonas[0]?.nombre || 'Zona A';
    return activeProducts.map((prod) => {
      const draft = initialDrafts[prod.codigo] ?? {
        bultos: '0',
        bultosPorPaleta: '50',
        zonaUbicacion: fallbackZona,
      };
      const rawBultos = Number(draft.bultos);
      const bultos =
        Number.isFinite(rawBultos) && rawBultos >= 0
          ? Math.round(rawBultos)
          : 0;
      const rawCap = Number(draft.bultosPorPaleta);
      const bultosPorPaleta =
        Number.isFinite(rawCap) && rawCap >= 1 ? Math.round(rawCap) : 50;
      const pesoPorFardo = round2(
        (Number(prod.paquetes_por_fardo) || 0) *
          (Number(prod.peso_unitario) || 0)
      );
      const kgIniciales = round2(bultos * pesoPorFardo);
      const paletasCompletas = Math.floor(bultos / bultosPorPaleta);
      const bultosSueltos = bultos % bultosPorPaleta;

      return {
        producto: prod,
        draft,
        bultos,
        bultosPorPaleta,
        pesoPorFardo,
        kgIniciales,
        paletasCompletas,
        bultosSueltos,
        zonaUbicacion: draft.zonaUbicacion || fallbackZona,
      };
    });
  }, [activeProducts, initialDrafts, activeZonas]);

  const initialTotals = useMemo(() => {
    const totalBultos = computedInitialRows.reduce((s, r) => s + r.bultos, 0);
    const totalKg = round2(
      computedInitialRows.reduce((s, r) => s + r.kgIniciales, 0)
    );
    const totalPaletas = computedInitialRows.reduce(
      (s, r) => s + r.paletasCompletas,
      0
    );
    const totalSueltos = computedInitialRows.reduce(
      (s, r) => s + r.bultosSueltos,
      0
    );
    return { totalBultos, totalKg, totalPaletas, totalSueltos };
  }, [computedInitialRows]);

  const updateRowDraft = (
    codigo: string,
    field: keyof InitialRowDraft,
    value: string
  ) => {
    const fallbackZona = activeZonas[0]?.nombre || 'Zona A';
    setInitialDrafts((prev) => {
      const current = prev[codigo] ?? {
        bultos: '0',
        bultosPorPaleta: '50',
        zonaUbicacion: fallbackZona,
      };
      return {
        ...prev,
        [codigo]: {
          ...current,
          [field]: value,
        },
      };
    });
  };

  const handleRequestSaveInitial = () => {
    if (!isAdmin || !isSupabaseConfigured || computedInitialRows.length === 0) {
      return;
    }
    setInitialLoadError(null);
    setInitialSaveResult(null);

    for (const row of computedInitialRows) {
      const rawCap = Number(row.draft.bultosPorPaleta);
      if (!Number.isFinite(rawCap) || rawCap < 1) {
        setInitialLoadError(
          `El campo Capacidad (Bultos por Paleta) de ${row.producto.codigo} debe ser al menos 1.`
        );
        return;
      }
      const rawBultos = Number(row.draft.bultos === '' ? '0' : row.draft.bultos);
      if (!Number.isFinite(rawBultos) || rawBultos < 0) {
        setInitialLoadError(
          `La cantidad de bultos de ${row.producto.codigo} no puede ser negativa.`
        );
        return;
      }
    }

    setShowConfirmModal(true);
  };

  const handleConfirmSaveInitial = async () => {
    if (!isAdmin || savingInitialStock) return;
    setSavingInitialStock(true);
    setInitialLoadError(null);
    setFeedback(null);
    const fallbackZona = activeZonas[0]?.nombre || 'Zona A';
    try {
      const result = await saveInitialInventoryBalance({
        fecha: getTodayLocalISO(),
        responsable: userSession.nombre_completo,
        rows: computedInitialRows.map((row) => ({
          producto: row.producto,
          stockFardos: row.bultos,
          stockKg: row.kgIniciales,
          bultosPorPaleta: row.bultosPorPaleta,
          zonaUbicacion: row.zonaUbicacion.trim() || fallbackZona,
        })),
      });

      setShowConfirmModal(false);
      setInitialSaveResult(result);
      await loadInitialInventory();
      await onSyncManual();
      setFeedback({
        type: 'success',
        message: `Saldo de apertura guardado en inventario_piso (${result.updatedCount} productos · ${formatInt(result.totalBultos)} bultos · ${formatNumber(result.totalKg, 2)} kg) y trazabilidad registrada en movimientos_pt.`,
      });
    } catch (err) {
      setShowConfirmModal(false);
      const msg =
        err instanceof Error
          ? err.message
          : 'Error al guardar el inventario inicial en piso.';
      setInitialLoadError(msg);
      setFeedback({ type: 'error', message: msg });
    } finally {
      setSavingInitialStock(false);
    }
  };

  // =========================================================
  // Pestaña 4: Zona de Arranque Limpio (Reset Operativo)
  // =========================================================
  const [conservarInventarioPiso, setConservarInventarioPiso] =
    useState<boolean>(true);
  const [showResetModal, setShowResetModal] = useState<boolean>(false);
  const [resetConfirmWord, setResetConfirmWord] = useState<string>('');
  const [resetAdminPassword, setResetAdminPassword] = useState<string>('');
  const [executingReset, setExecutingReset] = useState<boolean>(false);
  const [resetModalError, setResetModalError] = useState<string | null>(null);

  const handleOpenResetModal = () => {
    if (!isAdmin || !isSupabaseConfigured) return;
    setResetConfirmWord('');
    setResetAdminPassword('');
    setResetModalError(null);
    setShowResetModal(true);
  };

  const handleCloseResetModal = () => {
    if (executingReset) return;
    setShowResetModal(false);
    setResetConfirmWord('');
    setResetAdminPassword('');
    setResetModalError(null);
  };

  const canConfirmReset =
    resetConfirmWord.trim() === 'REINICIAR' &&
    resetAdminPassword.length > 0 &&
    !executingReset;

  const handleConfirmCleanReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !canConfirmReset) return;
    setExecutingReset(true);
    setResetModalError(null);
    setFeedback(null);

    try {
      const res = await executeCleanOperationalReset({
        adminUserId: userSession.id,
        adminPassword: resetAdminPassword,
        conservarInventarioPiso,
      });

      setShowResetModal(false);
      setResetConfirmWord('');
      setResetAdminPassword('');
      setResetModalError(null);
      setInitialSaveResult(null);

      await loadInitialInventory();
      await onSyncManual();

      setFeedback({
        type: 'success',
        message: res.inventarioPisoPreserved
          ? 'Arranque limpio ejecutado correctamente. Se limpiaron los registros operativos, se reactivaron los equipos y se conservó el inventario inicial en piso.'
          : 'Arranque limpio ejecutado correctamente. Se limpiaron los registros operativos, se reactivaron los equipos y el inventario en piso quedó en 0.',
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo completar el arranque limpio.';
      setResetModalError(msg);
      setResetAdminPassword('');
    } finally {
      setExecutingReset(false);
    }
  };

  const handleToggleSwitch = async () => {
    if (!isAdmin || savingSwitch) return;
    setSavingSwitch(true);
    setFeedback(null);
    try {
      const nextVal = !mostrarCostosConsumibles;
      await onToggleCostosConsumibles(nextVal);
      setFeedback({
        type: 'success',
        message: nextVal
          ? 'Costos unitarios y montos ($) habilitados en Consumibles, Parámetros e Informes.'
          : 'Costos ocultos en Consumibles y Parámetros. Solo se mostrarán cantidades.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'No se pudo guardar la configuración en Supabase.',
      });
    } finally {
      setSavingSwitch(false);
    }
  };

  const handleSaveCompanyProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || savingCompanyProfile) return;
    setSavingCompanyProfile(true);
    setFeedback(null);
    try {
      const saved = await saveCompanyProfile({
        nombreEmpresa: empresaNombreInput,
        descripcionEmpresa: empresaDescripcionInput,
      });
      setEmpresaNombreInput(saved.nombreEmpresa);
      setEmpresaDescripcionInput(saved.descripcionEmpresa);
      setCompanyProfile(getDisplayCompanyProfile());
      await onSyncManual();
      setFeedback({
        type: 'success',
        message: `Datos de empresa guardados correctamente ("${saved.nombreEmpresa}"). Ya se reflejan en el Login, menú lateral y Reportes PDF.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'No se pudieron guardar los datos de la empresa.',
      });
    } finally {
      setSavingCompanyProfile(false);
    }
  };

  const handleManualSyncClick = async () => {
    setFeedback(null);
    try {
      await onSyncManual();
      if (isAdmin) {
        await Promise.all([loadZonas(), loadInitialInventory()]);
      }
      setFeedback({
        type: 'success',
        message:
          'Catálogos, áreas de almacén y configuración sincronizados correctamente con Supabase.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Error al sincronizar catálogos.',
      });
    }
  };

  const formattedLastSync = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleString('es-ES', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : 'Pendiente de sincronización';

  const tabItems: {
    id: AjustesTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    adminOnly?: boolean;
  }[] = [
    {
      id: 'apariencia',
      label: 'Apariencia y Preferencias',
      icon: Palette,
    },
    {
      id: 'zonas',
      label: 'Áreas de Almacén',
      icon: MapPin,
      adminOnly: true,
    },
    {
      id: 'inventario',
      label: 'Inventario Inicial PT',
      icon: Boxes,
      adminOnly: true,
    },
    {
      id: 'sincronizacion',
      label: 'Sincronización y Reset',
      icon: ShieldAlert,
      adminOnly: true,
    },
  ];

  const visibleTabs = tabItems.filter((t) => !t.adminOnly || isAdmin);

  return (
    <div className="space-y-5 min-w-0">
      {/* Menú Superior de Pestañas */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Secciones de Ajustes"
          className="inline-flex w-full overflow-x-auto scrollbar-none rounded-xl border border-slate-200 bg-slate-100 p-1 lg:w-auto"
        >
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;
            const isSelected = effectiveTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => {
                  setActiveTab(tab.id);
                  setFeedback(null);
                }}
                className={`inline-flex min-h-[42px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isSelected
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {feedback && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs font-semibold ${
            feedback.type === 'success'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
              : 'border-red-300 bg-red-50 text-red-900'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{feedback.message}</span>
          </div>
          {feedback.type === 'success' &&
            initialSaveResult &&
            onNavigateToInventario && (
              <button
                type="button"
                onClick={onNavigateToInventario}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
              >
                <span>Ver Inventario PT y Mapa 3D</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
        </div>
      )}

      {/* ================================================================= */}
      {/* PESTAÑA 1: APARIENCIA Y PREFERENCIAS                              */}
      {/* ================================================================= */}
      {effectiveTab === 'apariencia' && (
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <Palette className="h-5 w-5 text-blue-600 shrink-0" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Apariencia y Temas de Planta
                  </h2>
                  <p className="text-xs text-slate-500">
                    Personaliza el esquema visual para tu usuario. Se guarda automáticamente.
                  </p>
                </div>
              </div>
              <span className="font-mono text-xs text-slate-500">
                {userSession.usuario}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {THEME_OPTIONS.map((theme) => {
                const isSelected = currentTheme === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => onSelectTheme(theme.id)}
                    className={`rounded-xl border p-4 text-left transition-all flex flex-col justify-between gap-3 bg-slate-50 ${
                      isSelected
                        ? 'border-blue-600 ring-2 ring-blue-600/25'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900">
                          {theme.name}
                        </div>
                        <div className="text-[11px] font-medium text-slate-500">
                          {theme.isDark
                            ? 'Turno nocturno / Oscuro'
                            : 'Iluminación estándar'}
                        </div>
                      </div>
                      {isSelected && (
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-blue-600 text-white shrink-0">
                          <Check className="h-3.5 w-3.5" />
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-slate-600 leading-relaxed">
                      {theme.description}
                    </p>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                      <div className="flex items-center -space-x-1">
                        {theme.swatches.map((hex, idx) => (
                          <span
                            key={`${theme.id}-${idx}`}
                            className="inline-block h-5 w-5 rounded-full border border-slate-300"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                      <span className="font-mono text-[11px] font-semibold text-slate-600">
                        {isSelected ? 'Activo' : 'Aplicar'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
              <SlidersHorizontal className="h-5 w-5 text-blue-600 shrink-0" />
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Preferencias Operativas del Sistema
                </h2>
                <p className="text-xs text-slate-500">
                  Opciones globales almacenadas en Supabase (configuracion_sistema)
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1 max-w-2xl">
                <div className="flex items-center gap-2">
                  <DollarSign className="h-4 w-4 text-slate-700" />
                  <span className="text-sm font-semibold text-slate-900">
                    Habilitar Costos en Consumibles
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-slate-500">
                    ·{' '}
                    {mostrarCostosConsumibles
                      ? 'Activado'
                      : 'Apagado (Solo cantidades)'}
                  </span>
                </div>
                <p className="text-xs text-slate-600">
                  Cuando está apagado, se ocultan todas las columnas, indicadores y campos de costo ($) en Consumibles, Parámetros de Consumibles y reportes PDF, mostrando únicamente cantidades.
                </p>
                {!isAdmin && (
                  <p className="inline-flex items-center gap-1.5 pt-1 text-[11px] font-medium text-amber-700">
                    <Lock className="h-3.5 w-3.5" />
                    Solo un usuario Administrador puede modificar este interruptor.
                  </p>
                )}
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={mostrarCostosConsumibles}
                aria-label="Habilitar Costos en Consumibles"
                disabled={!isAdmin || savingSwitch || !isSupabaseConfigured}
                onClick={handleToggleSwitch}
                className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600/30 disabled:cursor-not-allowed disabled:opacity-50 ${
                  mostrarCostosConsumibles ? 'bg-blue-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-sm transition-transform ${
                    mostrarCostosConsumibles ? 'translate-x-6' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>
          </section>

          {isAdmin && (
            <form
              onSubmit={handleSaveCompanyProfile}
              className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
            >
              <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
                <Building2 className="h-5 w-5 text-blue-600 shrink-0" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Datos de la Empresa / Planta
                  </h2>
                  <p className="text-xs text-slate-500">
                    Se guardan en <span className="font-mono">configuracion_sistema</span> y se muestran automáticamente en Login, barra lateral y Reportes PDF.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Nombre de la Empresa / Planta *
                  </span>
                  <input
                    type="text"
                    required
                    disabled={savingCompanyProfile || !isSupabaseConfigured}
                    value={empresaNombreInput}
                    onChange={(e) => setEmpresaNombreInput(e.target.value)}
                    placeholder="Ej. Planta Empaque Industrial Norte"
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Descripción o Sede
                  </span>
                  <input
                    type="text"
                    disabled={savingCompanyProfile || !isSupabaseConfigured}
                    value={empresaDescripcionInput}
                    onChange={(e) => setEmpresaDescripcionInput(e.target.value)}
                    placeholder="Ej. Sede Zona Industrial · Líneas de Empaque"
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="submit"
                  disabled={
                    savingCompanyProfile ||
                    !isSupabaseConfigured ||
                    !empresaNombreInput.trim()
                  }
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  <span>
                    {savingCompanyProfile
                      ? 'Guardando...'
                      : 'Guardar Datos de Empresa'}
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* PESTAÑA 2: ÁREAS DE ALMACÉN (zonas_almacen)                       */}
      {/* ================================================================= */}
      {effectiveTab === 'zonas' && isAdmin && (
        <div className="space-y-6">
          <form
            onSubmit={handleSaveZona}
            className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <MapPin className="h-5 w-5 text-blue-600 shrink-0" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    {editingZona
                      ? `Editar Área de Almacén · ${editingZona.codigo}`
                      : 'Nueva Área o Zona de Piso (zonas_almacen)'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Define las zonas disponibles para ubicar paletas en Inventario Inicial PT y en el Mapa Volumétrico 3D.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={loadZonas}
                disabled={loadingZonas}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loadingZonas ? 'animate-spin' : ''}`}
                />
                <span>Actualizar</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Código *
                </span>
                <input
                  type="text"
                  required
                  value={zonaCodigo}
                  onChange={(e) => setZonaCodigo(e.target.value)}
                  placeholder="Ej. ZD"
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm uppercase text-slate-900"
                />
              </label>

              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Nombre del Área *
                </span>
                <input
                  type="text"
                  required
                  value={zonaNombre}
                  onChange={(e) => setZonaNombre(e.target.value)}
                  placeholder="Ej. Zona D"
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
              </label>

              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Descripción
                </span>
                <input
                  type="text"
                  value={zonaDescripcion}
                  onChange={(e) => setZonaDescripcion(e.target.value)}
                  placeholder="Ej. Bahía Norte - Exportación"
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
              </label>

              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Capacidad Máxima (Paletas) *
                </span>
                <input
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={zonaCapacidad}
                  onChange={(e) => setZonaCapacidad(e.target.value)}
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-right tabular-nums text-slate-900"
                />
              </label>
            </div>

            {zonaError && (
              <div className="flex items-center gap-2 rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-900">
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
                <span>{zonaError}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2">
              {editingZona && (
                <button
                  type="button"
                  onClick={resetZonaForm}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Cancelar Edición</span>
                </button>
              )}
              <button
                type="submit"
                disabled={savingZona || !isSupabaseConfigured}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {editingZona ? (
                  <Save className="h-4 w-4" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                <span>
                  {savingZona
                    ? 'Guardando...'
                    : editingZona
                      ? 'Guardar Cambios del Área'
                      : 'Crear Área de Almacén'}
                </span>
              </button>
            </div>
          </form>

          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-slate-200">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Áreas Registradas ({zonasList.length})
                </h3>
                <p className="text-xs text-slate-500">
                  {activeZonas.length} activas en el Mapa 3D de Inventario PT
                </p>
              </div>
            </div>

            <div className="w-full min-w-0 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="min-w-[90px] pl-5 pr-3.5 py-3 font-semibold whitespace-nowrap">
                      Código
                    </th>
                    <th className="px-3.5 py-3 font-semibold whitespace-nowrap">
                      Nombre del Área
                    </th>
                    <th className="px-3.5 py-3 font-semibold">Descripción</th>
                    <th className="px-3.5 py-3 font-semibold text-right whitespace-nowrap">
                      Capacidad Máx.
                    </th>
                    <th className="px-3.5 py-3 font-semibold whitespace-nowrap">
                      Estado
                    </th>
                    <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">
                      Acciones
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {zonasList.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-8 text-center text-slate-500"
                      >
                        No hay áreas registradas en zonas_almacen.
                      </td>
                    </tr>
                  ) : (
                    zonasList.map((z) => (
                      <tr key={z.id} className="hover:bg-slate-50/80">
                        <td className="min-w-[90px] pl-5 pr-3.5 py-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                          {z.codigo}
                        </td>
                        <td className="px-3.5 py-3 font-semibold text-slate-900 whitespace-nowrap">
                          {z.nombre}
                        </td>
                        <td className="px-3.5 py-3 text-slate-600 min-w-[200px]">
                          {z.descripcion || '—'}
                        </td>
                        <td className="px-3.5 py-3 text-right font-mono font-bold tabular-nums text-blue-700 whitespace-nowrap">
                          {formatInt(z.capacidad_paletas)} paletas
                        </td>
                        <td className="px-3.5 py-3 whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              z.activa ? 'text-emerald-700' : 'text-slate-500'
                            }`}
                          >
                            {z.activa ? 'Activa' : 'Inactiva'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => startEditZona(z)}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              <span>Editar</span>
                            </button>
                            <button
                              type="button"
                              disabled={togglingZonaId === z.id}
                              onClick={() => handleToggleZonaStatus(z)}
                              className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium ${
                                z.activa
                                  ? 'border-amber-300 bg-white text-amber-700 hover:bg-amber-50'
                                  : 'border-emerald-300 bg-white text-emerald-700 hover:bg-emerald-50'
                              }`}
                            >
                              <Power className="h-3.5 w-3.5" />
                              <span>{z.activa ? 'Inactivar' : 'Activar'}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* ================================================================= */}
      {/* PESTAÑA 3: INVENTARIO INICIAL PT                                  */}
      {/* ================================================================= */}
      {effectiveTab === 'inventario' && isAdmin && (
        <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-start gap-2.5">
              <Boxes className="h-5 w-5 text-blue-600 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Carga de Inventario Inicial en Piso (Saldo de Apertura)
                </h2>
                <p className="text-xs text-slate-500">
                  Ingresa los bultos físicos actuales en piso, la capacidad por paleta y asigna cada producto a un área activa de almacén. Al guardar, actualiza inventario_piso y registra el ajuste en movimientos_pt.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={loadInitialInventory}
              disabled={loadingInitialStock || !isSupabaseConfigured}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingInitialStock ? 'animate-spin' : ''}`}
              />
              <span>Recargar Saldo Actual</span>
            </button>
          </div>

          {initialLoadError && (
            <div className="flex items-center gap-2 rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-900">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
              <span>{initialLoadError}</span>
            </div>
          )}

          {initialSaveResult && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-950">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">
                    Balance inicial cuadrado y aplicado al piso ({initialSaveResult.fecha})
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-emerald-800 tabular-nums">
                    {initialSaveResult.updatedCount} productos actualizados ·{' '}
                    {initialSaveResult.movementsLogged} movimientos Ajuste (SALDO INICIAL APERTURA) ·{' '}
                    {formatInt(initialSaveResult.totalBultos)} bultos ·{' '}
                    {formatPaletasTexto(
                      initialSaveResult.totalPaletas,
                      initialSaveResult.totalSueltos
                    )}{' '}
                    · {formatNumber(initialSaveResult.totalKg, 2)} kg
                  </div>
                </div>
              </div>

              {onNavigateToInventario && (
                <button
                  type="button"
                  onClick={onNavigateToInventario}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
                >
                  <span>Abrir Inventario PT y Mapa 3D</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

          <div className="w-full min-w-0 overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="min-w-[95px] pl-5 pr-4 py-3 font-semibold whitespace-nowrap">
                    Código
                  </th>
                  <th className="min-w-[190px] px-4 py-3 font-semibold whitespace-nowrap">
                    Presentación
                  </th>
                  <th className="min-w-[100px] px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Peso / Fardo
                  </th>
                  <th className="min-w-[135px] px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Bultos Totales en Piso
                  </th>
                  <th className="min-w-[135px] px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Capacidad (Bultos/Paleta)
                  </th>
                  <th className="min-w-[175px] px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Paletas Calculadas
                  </th>
                  <th className="min-w-[175px] px-4 py-3 font-semibold whitespace-nowrap">
                    Área / Zona Asignada
                  </th>
                  <th className="min-w-[115px] pl-4 pr-5 py-3 font-semibold text-right whitespace-nowrap">
                    Kg Iniciales
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingInitialStock && computedInitialRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-8 text-center text-slate-500"
                    >
                      Cargando productos activos y existencias en piso...
                    </td>
                  </tr>
                ) : computedInitialRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-8 text-center text-slate-500"
                    >
                      No hay productos activos configurados en el catálogo.
                    </td>
                  </tr>
                ) : (
                  computedInitialRows.map((row) => (
                    <tr
                      key={row.producto.codigo}
                      className="hover:bg-slate-50/80"
                    >
                      <td className="min-w-[95px] pl-5 pr-4 py-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                        {row.producto.codigo}
                      </td>
                      <td className="min-w-[190px] px-4 py-2.5">
                        <div className="font-semibold text-slate-900">
                          {row.producto.presentacion}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {row.producto.paquetes_por_fardo} pq ×{' '}
                          {formatNumber(Number(row.producto.peso_unitario) || 0, 2)}{' '}
                          kg
                        </div>
                      </td>
                      <td className="min-w-[100px] px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatNumber(row.pesoPorFardo, 2)} kg
                      </td>
                      <td className="min-w-[135px] px-4 py-2.5 text-right whitespace-nowrap">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          aria-label={`Bultos totales en piso para ${row.producto.presentacion}`}
                          value={row.draft.bultos}
                          onChange={(e) =>
                            updateRowDraft(
                              row.producto.codigo,
                              'bultos',
                              e.target.value
                            )
                          }
                          className="w-28 min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right font-mono text-xs font-bold text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                        />
                      </td>
                      <td className="min-w-[135px] px-4 py-2.5 text-right whitespace-nowrap">
                        <input
                          type="number"
                          min="1"
                          step="1"
                          aria-label={`Capacidad bultos por paleta para ${row.producto.presentacion}`}
                          value={row.draft.bultosPorPaleta}
                          onChange={(e) =>
                            updateRowDraft(
                              row.producto.codigo,
                              'bultosPorPaleta',
                              e.target.value
                            )
                          }
                          className="w-24 min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                        />
                      </td>
                      <td className="min-w-[175px] px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <span className="font-bold text-blue-700">
                          {formatInt(row.paletasCompletas)}{' '}
                          {row.paletasCompletas === 1 ? 'Paleta' : 'Paletas'}
                        </span>
                        <span className="text-slate-400"> + </span>
                        <span className="font-semibold text-amber-700">
                          {formatInt(row.bultosSueltos)}{' '}
                          {row.bultosSueltos === 1 ? 'bulto' : 'bultos'}
                        </span>
                      </td>
                      <td className="min-w-[175px] px-4 py-2.5 whitespace-nowrap">
                        {activeZonas.length > 0 ? (
                          <select
                            aria-label={`Área asignada para ${row.producto.presentacion}`}
                            value={row.zonaUbicacion}
                            onChange={(e) =>
                              updateRowDraft(
                                row.producto.codigo,
                                'zonaUbicacion',
                                e.target.value
                              )
                            }
                            className="w-44 min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
                          >
                            {!activeZonas.some(
                              (z) => z.nombre === row.zonaUbicacion
                            ) && (
                              <option value={row.zonaUbicacion}>
                                {row.zonaUbicacion}
                              </option>
                            )}
                            {activeZonas.map((z) => (
                              <option key={z.id} value={z.nombre}>
                                {z.codigo} · {z.nombre}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            aria-label={`Área asignada para ${row.producto.presentacion}`}
                            value={row.zonaUbicacion}
                            onChange={(e) =>
                              updateRowDraft(
                                row.producto.codigo,
                                'zonaUbicacion',
                                e.target.value
                              )
                            }
                            className="w-40 min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                          />
                        )}
                      </td>
                      <td className="min-w-[115px] pl-4 pr-5 py-2.5 text-right font-mono font-bold tabular-nums text-emerald-700 whitespace-nowrap">
                        {formatNumber(row.kgIniciales, 2)} kg
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {computedInitialRows.length > 0 && (
                <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-slate-900">
                  <tr>
                    <td colSpan={3} className="pl-5 pr-4 py-3 text-xs">
                      Totales de Apertura ({computedInitialRows.length}{' '}
                      productos activos)
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-bold tabular-nums">
                      {formatInt(initialTotals.totalBultos)} bultos
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[11px] text-slate-500">
                      —
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-bold tabular-nums whitespace-nowrap text-blue-700">
                      {formatPaletasTexto(
                        initialTotals.totalPaletas,
                        initialTotals.totalSueltos
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                      Ref: SALDO INICIAL APERTURA
                    </td>
                    <td className="pl-4 pr-5 py-3 text-right font-mono text-xs font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                      {formatNumber(initialTotals.totalKg, 2)} kg
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-xs text-slate-500">
              Responsable:{' '}
              <strong className="text-slate-700">
                {userSession.nombre_completo}
              </strong>{' '}
              · Fecha de apertura:{' '}
              <span className="font-mono tabular-nums">{getTodayLocalISO()}</span>
            </p>

            <button
              type="button"
              onClick={handleRequestSaveInitial}
              disabled={
                !isSupabaseConfigured ||
                loadingInitialStock ||
                savingInitialStock ||
                computedInitialRows.length === 0
              }
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
            >
              <Save className="h-4 w-4" />
              <span>Guardar Inventario Inicial y Cuadrar Balance</span>
            </button>
          </div>
        </section>
      )}

      {/* ================================================================= */}
      {/* PESTAÑA 4: SINCRONIZACIÓN Y RESET                                 */}
      {/* ================================================================= */}
      {effectiveTab === 'sincronizacion' && isAdmin && (
        <div className="space-y-6">
          {/* Conexión Multiempresa Activa */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-start gap-2.5">
                <Server className="h-5 w-5 text-blue-600 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Empresa y Base de Datos Conectada
                  </h2>
                  <p className="text-xs text-slate-500">
                    Instancia de Supabase activa actualmente en este dispositivo (arquitectura multiempresa).
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowDbModal(true)}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Link2 className="h-3.5 w-3.5 text-blue-600" />
                  <span>Cambiar Empresa / BD</span>
                </button>
                {dbConfig.isCustom && (
                  <button
                    type="button"
                    onClick={() => {
                      setDisconnectSupportKey('');
                      setDisconnectKeyError(null);
                      setShowDisconnectDbModal(true);
                    }}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 whitespace-nowrap"
                  >
                    <Unplug className="h-3.5 w-3.5" />
                    <span>Desconectar BD</span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <Building2 className="h-3.5 w-3.5" />
                  <span>Empresa / Planta Activa</span>
                </div>
                <div className="mt-1.5 text-sm font-bold text-slate-900 truncate">
                  {companyProfile.nombreEmpresa}
                </div>
                {companyProfile.descripcionEmpresa && (
                  <div className="mt-0.5 text-[11px] text-slate-500 truncate">
                    {companyProfile.descripcionEmpresa}
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 md:col-span-2">
                <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500">
                  <span className="inline-flex items-center gap-1.5">
                    <Link2 className="h-3.5 w-3.5" />
                    <span>URL de Proyecto Supabase</span>
                  </span>
                  <span className="font-mono font-semibold text-blue-700">
                    {dbConfig.source === 'env'
                      ? 'Variables de Entorno (Vercel)'
                      : dbConfig.isCustom
                        ? 'Conexión Personalizada'
                        : 'Predeterminada (Respaldo)'}
                  </span>
                </div>
                <div className="mt-1.5 font-mono text-xs font-semibold text-slate-800 break-all">
                  {dbConfig.url}
                </div>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <Database className="h-5 w-5 text-blue-600 shrink-0" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Sincronización con Supabase
                  </h2>
                  <p className="text-xs text-slate-500">
                    La aplicación sincroniza automáticamente al iniciar sesión, cerrar sesión y al guardar, editar o eliminar registros.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleManualSyncClick}
                disabled={syncing || !isSupabaseConfigured}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw
                  className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`}
                />
                <span>
                  {syncing
                    ? 'Sincronizando...'
                    : 'Sincronizar Catálogos Manualmente'}
                </span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <Clock className="h-3.5 w-3.5" />
                  <span>Última Sincronización</span>
                </div>
                <div className="mt-1.5 font-mono text-xs font-bold text-slate-900 tabular-nums">
                  {formattedLastSync}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <span className="block text-[11px] font-medium text-slate-500">
                  Líneas y Equipos
                </span>
                <div className="mt-1.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                  {catalogos.lineas.length} líneas · {catalogos.equipos.length}{' '}
                  equipos
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <span className="block text-[11px] font-medium text-slate-500">
                  Productos y Áreas de Piso
                </span>
                <div className="mt-1.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                  {catalogos.productos.length} prod. · {activeZonas.length}{' '}
                  áreas activas
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <span className="block text-[11px] font-medium text-slate-500">
                  Catálogo Consumibles
                </span>
                <div className="mt-1.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                  {catalogos.consumibles.length} repuestos
                </div>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-red-300 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Zona de Arranque Limpio (Reset Operativo)
                  </h2>
                  <p className="text-xs text-slate-600">
                    Reinicia los movimientos y registros diarios de planta conservando intactos los catálogos maestros (líneas, turnos, personal, productos, materiales, causas, consumibles, áreas de almacén, usuarios y configuración).
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs text-slate-700">
              <div className="font-semibold text-slate-900">
                Acciones que ejecutará tras la doble verificación:
              </div>
              <ul className="list-disc pl-5 space-y-1 text-slate-600">
                <li>
                  Elimina únicamente registros operativos:{' '}
                  <span className="font-mono text-slate-800">
                    produccion_maquina, produccion_diaria, eventos_parada, historial_inactividad, registro_consumibles, movimientos_pt
                  </span>
                  .
                </li>
                <li>
                  Reactiva todos los equipos en{' '}
                  <span className="font-mono text-slate-800">equipos</span> (
                  <span className="font-mono">estado = &apos;Activa&apos;</span>).
                </li>
                <li>
                  Aplica tu selección respecto a{' '}
                  <span className="font-mono text-slate-800">
                    inventario_piso
                  </span>
                  .
                </li>
              </ul>
            </div>

            <div className="flex flex-col gap-4 pt-1 sm:flex-row sm:items-center sm:justify-between">
              <label className="inline-flex min-h-[42px] cursor-pointer items-start gap-2.5 select-none">
                <input
                  type="checkbox"
                  checked={conservarInventarioPiso}
                  onChange={(e) => setConservarInventarioPiso(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span className="text-xs leading-snug text-slate-700">
                  <strong className="block text-slate-900">
                    Conservar inventario inicial en piso
                  </strong>
                  <span className="text-slate-500">
                    {conservarInventarioPiso
                      ? 'Activado: mantiene intactos los saldos actuales de inventario_piso.'
                      : 'Desactivado: pondrá en 0 todas las existencias de inventario_piso.'}
                  </span>
                </span>
              </label>

              <button
                type="button"
                onClick={handleOpenResetModal}
                disabled={!isSupabaseConfigured || executingReset}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-red-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-4 w-4" />
                <span>Ejecutar Arranque Limpio</span>
              </button>
            </div>
          </section>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL DE CONFIRMACIÓN PARA SALDO DE APERTURA                      */}
      {/* ================================================================= */}
      {showConfirmModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-apertura-title"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3
                  id="modal-apertura-title"
                  className="text-base font-semibold text-slate-900"
                >
                  Confirmar Inventario Inicial en Piso
                </h3>
                <p className="mt-1 text-sm text-slate-700">
                  ¿Deseas establecer estos valores como el inventario inicial en piso?
                </p>
              </div>
              <button
                type="button"
                disabled={savingInitialStock}
                onClick={() => setShowConfirmModal(false)}
                aria-label="Cerrar confirmación"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs">
              <div>
                <span className="block text-[11px] text-slate-500">
                  Productos en tabla
                </span>
                <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                  {computedInitialRows.length} SKUs
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-slate-500">
                  Bultos totales en piso
                </span>
                <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                  {formatInt(initialTotals.totalBultos)} bultos
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-slate-500">
                  Peso total calculado
                </span>
                <span className="font-mono text-sm font-bold text-emerald-700 tabular-nums">
                  {formatNumber(initialTotals.totalKg, 2)} kg
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-slate-500">
                  Distribución en paletas
                </span>
                <span className="font-mono text-sm font-bold text-blue-700 tabular-nums">
                  {formatPaletasTexto(
                    initialTotals.totalPaletas,
                    initialTotals.totalSueltos
                  )}
                </span>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Esta acción actualizará los saldos en{' '}
              <span className="font-mono">inventario_piso</span> y generará movimientos de tipo{' '}
              <strong className="text-slate-800">Ajuste</strong> con referencia{' '}
              <span className="font-mono font-semibold text-slate-800">
                SALDO INICIAL APERTURA
              </span>{' '}
              en <span className="font-mono">movimientos_pt</span>.
            </p>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={savingInitialStock}
                onClick={() => setShowConfirmModal(false)}
                className="inline-flex min-h-[42px] items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingInitialStock}
                onClick={handleConfirmSaveInitial}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                <span>
                  {savingInitialStock
                    ? 'Guardando Balance...'
                    : 'Confirmar y Guardar Balance'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL DE SEGURIDAD DE DOBLE VERIFICACIÓN PARA ARRANQUE LIMPIO     */}
      {/* ================================================================= */}
      {showResetModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-reset-title"
        >
          <form
            onSubmit={handleConfirmCleanReset}
            className="w-full max-w-lg rounded-xl border border-red-300 bg-white p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <h3
                    id="modal-reset-title"
                    className="text-base font-semibold text-slate-900"
                  >
                    Verificación de Seguridad — Arranque Limpio
                  </h3>
                  <p className="mt-1 text-xs text-slate-600">
                    Esta acción elimina permanentemente los registros operativos de planta. Debes completar ambos pasos de verificación para continuar.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={executingReset}
                onClick={handleCloseResetModal}
                aria-label="Cerrar verificación de seguridad"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
              <div>
                Usuario administrador:{' '}
                <strong className="font-mono text-slate-900">
                  {userSession.usuario}
                </strong>{' '}
                ({userSession.nombre_completo})
              </div>
              <div>
                Inventario en piso:{' '}
                <strong className="text-slate-900">
                  {conservarInventarioPiso
                    ? 'Se conservará intacto'
                    : 'Se reiniciará a 0'}
                </strong>
              </div>
            </div>

            <div className="space-y-3">
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-800">
                  1. Escribe la palabra exacta de confirmación:{' '}
                  <span className="font-mono font-bold text-red-700">
                    REINICIAR
                  </span>
                </span>
                <input
                  type="text"
                  required
                  autoComplete="off"
                  spellCheck={false}
                  disabled={executingReset}
                  value={resetConfirmWord}
                  onChange={(e) => {
                    setResetConfirmWord(e.target.value);
                    if (resetModalError) setResetModalError(null);
                  }}
                  placeholder="REINICIAR"
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-bold tracking-wider text-slate-900 focus:border-red-600 focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <KeyRound className="h-3.5 w-3.5 text-slate-600" />
                  <span>
                    2. Contraseña actual del Administrador ({userSession.usuario})
                  </span>
                </span>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  disabled={executingReset}
                  value={resetAdminPassword}
                  onChange={(e) => {
                    setResetAdminPassword(e.target.value);
                    if (resetModalError) setResetModalError(null);
                  }}
                  placeholder="Ingresa tu contraseña de administrador"
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-red-600 focus:outline-none"
                />
              </label>
            </div>

            {resetModalError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
                <span>{resetModalError}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={executingReset}
                onClick={handleCloseResetModal}
                className="inline-flex min-h-[42px] items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={!canConfirmReset}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
                <span>
                  {executingReset
                    ? 'Verificando y Reiniciando...'
                    : 'Confirmar y Borrar Registros Operativos'}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL MULTIEMPRESA PARA CAMBIAR CONEXIÓN SUPABASE                 */}
      {/* ================================================================= */}
      <DatabaseConnectionModal
        open={showDbModal}
        onClose={() => setShowDbModal(false)}
        onConnected={(cfg) => {
          setDbConfig(cfg);
          onDatabaseChanged?.(cfg);
        }}
        onDisconnected={(cfg) => {
          setDbConfig(cfg);
          onDatabaseChanged?.(cfg);
        }}
      />

      {/* ================================================================= */}
      {/* MODAL DE CONFIRMACIÓN PARA DESCONECTAR BASE DE DATOS              */}
      {/* ================================================================= */}
      {showDisconnectDbModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-disconnect-db-title"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setDisconnectKeyError(null);
              setVerifyingDisconnect(true);
              try {
                const ok = await verifySupportMasterKey(disconnectSupportKey);
                if (!ok) {
                  setDisconnectKeyError(
                    'Acceso restringido al Administrador de Sistema'
                  );
                  setDisconnectSupportKey('');
                  return;
                }
                const reverted = disconnectCustomSupabaseConnection();
                setDbConfig(reverted);
                setDisconnectSupportKey('');
                setShowDisconnectDbModal(false);
                onDatabaseChanged?.(reverted);
              } finally {
                setVerifyingDisconnect(false);
              }
            }}
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-start gap-2.5">
                <Unplug className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <h3
                    id="modal-disconnect-db-title"
                    className="text-base font-semibold text-slate-900"
                  >
                    Desconectar Base de Datos
                  </h3>
                  <p className="mt-1 text-xs text-slate-600">
                    Se eliminarán las credenciales personalizadas de{' '}
                    <strong className="text-slate-900">
                      {dbConfig.companyName}
                    </strong>{' '}
                    en este dispositivo y se cerrará tu sesión actual para volver al Login.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={verifyingDisconnect}
                onClick={() => setShowDisconnectDbModal(false)}
                aria-label="Cerrar confirmación"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <label className="block">
              <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <Lock className="h-3.5 w-3.5 text-slate-600" />
                <span>Clave Maestra de Soporte *</span>
              </span>
              <input
                type="password"
                required
                autoFocus
                autoComplete="off"
                disabled={verifyingDisconnect}
                value={disconnectSupportKey}
                onChange={(e) => {
                  setDisconnectSupportKey(e.target.value);
                  if (disconnectKeyError) setDisconnectKeyError(null);
                }}
                placeholder="Ingresa la clave maestra de soporte"
                className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-red-600 focus:outline-none"
              />
            </label>

            {disconnectKeyError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
                <span>{disconnectKeyError}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={verifyingDisconnect}
                onClick={() => setShowDisconnectDbModal(false)}
                className="inline-flex min-h-[42px] items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={verifyingDisconnect || !disconnectSupportKey.trim()}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                <Unplug className="h-4 w-4" />
                <span>
                  {verifyingDisconnect ? 'Validando...' : 'Desconectar y Salir'}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
