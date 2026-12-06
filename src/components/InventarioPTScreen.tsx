import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  Box,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Eye,
  FileText,
  Layers,
  MapPin,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import {
  deleteMovimientoPT,
  fetchInventarioPiso,
  fetchMovimientosPT,
  registerInventarioMovimiento,
  updateInventarioPalletConfig,
  updateMovimientoPT,
} from '../lib/dataService';
import {
  formatInt,
  formatNumber,
  getMonthStartLocalISO,
  getTodayLocalISO,
  isRowActive,
  matchZonaAlmacen,
  round2,
} from '../lib/oee';
import { isSupabaseConfigured } from '../lib/supabase';
import type {
  CatalogosState,
  InventarioPiso,
  MovimientoPT,
  UserSession,
  ZonaAlmacen,
} from '../types/database';

interface InventarioPTScreenProps {
  catalogos: CatalogosState;
  userSession: UserSession;
  onDataChanged?: () => void;
}

type InventoryTab = 'inventario' | 'despachos' | 'devoluciones';
type ReturnTargetType = 'Devolución a Inventario' | 'Devolución a Reproceso';

const MOTIVOS_DEVOLUCION = [
  'Empaque dañado / Sellado defectuoso',
  'Error de despacho / Pedido',
  'Producto fuera de especificación',
  'Excedente en ruta / Cliente',
  'Novedad de calidad / Humedad',
  'Otro',
] as const;

function splitPallets(totalBultos: number, bultosPorPaleta: number) {
  const safeBultos = Math.max(0, Math.round(totalBultos));
  const safeCap = Math.max(1, Math.round(bultosPorPaleta || 50));
  const paletasCompletas = Math.floor(safeBultos / safeCap);
  const bultosSueltos = safeBultos % safeCap;
  return { paletasCompletas, bultosSueltos, cap: safeCap };
}

function encodeMotivoObs(motivo: string, obs: string): string {
  const cleanObs = obs.trim();
  const cleanMotivo = motivo.trim() || 'Otro';
  return cleanObs ? `[Motivo: ${cleanMotivo}] ${cleanObs}` : `[Motivo: ${cleanMotivo}]`;
}

function parseMotivoObs(raw?: string | null): { motivo: string; obs: string } {
  const text = (raw || '').trim();
  if (!text) return { motivo: 'Sin especificar', obs: '' };
  const match = text.match(/^\[Motivo:\s*([^\]]+)\]\s*(.*)$/i);
  if (match) {
    return {
      motivo: match[1].trim() || 'Sin especificar',
      obs: (match[2] || '').trim(),
    };
  }
  return { motivo: 'Sin especificar', obs: text };
}

function getShortProductName(fullName: string): string {
  const clean = (fullName || '').trim();
  if (clean.length <= 24) return clean;
  return `${clean.slice(0, 22).trim()}…`;
}

// Renderizado SVG volumétrico 3D isométrico con altura/volumen proporcional al llenado
const IsometricPalletStack: React.FC<{
  bultos: number;
  paletasCompletas: number;
  bultosSueltos: number;
  bultosPorPaleta: number;
  selected: boolean;
}> = ({ bultos, paletasCompletas, bultosSueltos, bultosPorPaleta, selected }) => {
  const maxVisibleTiers = 5;
  const visibleTiers = Math.min(maxVisibleTiers, paletasCompletas);
  const extraTiers = Math.max(0, paletasCompletas - maxVisibleTiers);
  const hasPartial = bultosSueltos > 0;
  const partialRatio = Math.max(
    0.22,
    Math.min(1, bultosSueltos / Math.max(1, bultosPorPaleta))
  );

  const baseY = 104;
  const tierH = 12;
  const partialH = hasPartial ? Math.max(4, Math.round((tierH - 1) * partialRatio)) : 0;

  const renderIsoBox = (
    topY: number,
    height: number,
    topFill: string,
    leftFill: string,
    rightFill: string,
    stroke: string,
    key: string,
    withStraps = false
  ) => (
    <g key={key}>
      <polygon
        points={`24,${topY + 11} 64,${topY + 23} 64,${topY + 23 + height} 24,${topY + 11 + height}`}
        fill={leftFill}
        stroke={stroke}
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
      <polygon
        points={`64,${topY + 23} 104,${topY + 11} 104,${topY + 11 + height} 64,${topY + 23 + height}`}
        fill={rightFill}
        stroke={stroke}
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
      <polygon
        points={`64,${topY} 104,${topY + 11} 64,${topY + 23} 24,${topY + 11}`}
        fill={topFill}
        stroke={stroke}
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
      {withStraps && (
        <>
          <line
            x1="44"
            y1={topY + 5.5}
            x2="84"
            y2={topY + 17.5}
            stroke="rgba(255,255,255,0.38)"
            strokeWidth="0.9"
          />
          <line
            x1="44"
            y1={topY + 17.5}
            x2="84"
            y2={topY + 5.5}
            stroke="rgba(255,255,255,0.28)"
            strokeWidth="0.9"
          />
        </>
      )}
    </g>
  );

  return (
    <svg
      viewBox="0 0 128 124"
      className="h-24 w-28 shrink-0 select-none"
      aria-hidden="true"
    >
      {/* Sombra de plataforma en piso */}
      <polygon
        points="64,90 112,104 64,118 16,104"
        fill={selected ? '#bfdbfe' : '#cbd5e1'}
        opacity="0.65"
      />
      {/* Base de paleta industrial */}
      {renderIsoBox(
        baseY - 13,
        6,
        bultos > 0 ? '#94a3b8' : '#cbd5e1',
        bultos > 0 ? '#475569' : '#94a3b8',
        bultos > 0 ? '#64748b' : '#cbd5e1',
        '#475569',
        'pallet-base'
      )}
      {/* Bloques de paletas completas en volumen 3D */}
      {Array.from({ length: visibleTiers }).map((_, idx) => {
        const y = baseY - 19 - (idx + 1) * tierH;
        const isEven = idx % 2 === 0;
        return renderIsoBox(
          y,
          tierH - 1,
          isEven ? '#60a5fa' : '#3b82f6',
          isEven ? '#1d4ed8' : '#1e40af',
          isEven ? '#2563eb' : '#1d4ed8',
          '#1e3a8a',
          `tier-${idx}`,
          true
        );
      })}
      {/* Capa superior proporcional a bultos sueltos (paleta en armado) */}
      {hasPartial &&
        renderIsoBox(
          baseY - 19 - visibleTiers * tierH - partialH - 1,
          partialH,
          '#fcd34d',
          '#d97706',
          '#f59e0b',
          '#92400e',
          'partial-tier'
        )}
      {/* Indicador de apilamiento adicional si supera 5 paletas visibles */}
      {extraTiers > 0 && (
        <g>
          <rect
            x="84"
            y="6"
            width="36"
            height="17"
            rx="4"
            fill="#1e293b"
            stroke="#60a5fa"
            strokeWidth="1"
          />
          <text
            x="102"
            y="18"
            textAnchor="middle"
            fill="#ffffff"
            fontSize="9.5"
            fontWeight="700"
            fontFamily="monospace"
          >
            +{extraTiers} P
          </text>
        </g>
      )}
    </svg>
  );
};

export const InventarioPTScreen: React.FC<InventarioPTScreenProps> = ({
  catalogos,
  userSession,
  onDataChanged,
}) => {
  const isReadOnly = userSession.rol === 'Lector';
  const todayISO = getTodayLocalISO();

  const [activeTab, setActiveTab] = useState<InventoryTab>('inventario');

  const activeProducts = useMemo(
    () => catalogos.productos.filter((p) => isRowActive(p)),
    [catalogos.productos]
  );

  const activeTurnos = useMemo(
    () => catalogos.turnos.filter((t) => isRowActive(t)),
    [catalogos.turnos]
  );

  const productMap = useMemo(() => {
    const map = new Map<string, (typeof catalogos.productos)[number]>();
    catalogos.productos.forEach((p) => map.set(p.codigo, p));
    return map;
  }, [catalogos.productos]);

  // Datos generales
  const [stockRows, setStockRows] = useState<InventarioPiso[]>([]);
  const [movimientos, setMovimientos] = useState<MovimientoPT[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [listError, setListError] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState<boolean>(false);

  // Filtros compartidos de rango para historiales e indicadores
  const [filterInicio, setFilterInicio] = useState<string>(getMonthStartLocalISO);
  const [filterFin, setFilterFin] = useState<string>(todayISO);
  const [filterProducto, setFilterProducto] = useState<string>('all');

  // Conteo físico local + edición de configuración de paletas/zona por SKU
  const [conteoFisicoMap, setConteoFisicoMap] = useState<Record<string, string>>({});
  const [selectedSkuBay, setSelectedSkuBay] = useState<string | null>(null);
  const [editingPalletSku, setEditingPalletSku] = useState<string | null>(null);
  const [editBultosPaleta, setEditBultosPaleta] = useState<string>('50');
  const [editZonaUbicacion, setEditZonaUbicacion] = useState<string>('Zona A');
  const [savingPalletConfig, setSavingPalletConfig] = useState<boolean>(false);
  const [palletConfigMsg, setPalletConfigMsg] = useState<string | null>(null);

  // Formulario de Despacho (Pestaña 2)
  const [despFecha, setDespFecha] = useState<string>(todayISO);
  const [despTurno, setDespTurno] = useState<string>(
    activeTurnos[0]?.nombre || activeTurnos[0]?.codigo || ''
  );
  const [despProducto, setDespProducto] = useState<string>(
    activeProducts[0]?.codigo || ''
  );
  const [despFardos, setDespFardos] = useState<string>('');
  const [despKg, setDespKg] = useState<string>('');
  const [despCliente, setDespCliente] = useState<string>('');
  const [despGuia, setDespGuia] = useState<string>('');
  const [despResponsable, setDespResponsable] = useState<string>(
    userSession.nombre_completo
  );
  const [despObs, setDespObs] = useState<string>('');
  const [savingDesp, setSavingDesp] = useState<boolean>(false);
  const [despError, setDespError] = useState<string | null>(null);
  const [despSuccess, setDespSuccess] = useState<string | null>(null);

  // Formulario de Devolución (Pestaña 3)
  const [devTipo, setDevTipo] = useState<ReturnTargetType>('Devolución a Inventario');
  const [devFecha, setDevFecha] = useState<string>(todayISO);
  const [devTurno, setDevTurno] = useState<string>(
    activeTurnos[0]?.nombre || activeTurnos[0]?.codigo || ''
  );
  const [devProducto, setDevProducto] = useState<string>(
    activeProducts[0]?.codigo || ''
  );
  const [devFardos, setDevFardos] = useState<string>('');
  const [devKg, setDevKg] = useState<string>('');
  const [devMotivo, setDevMotivo] = useState<string>(MOTIVOS_DEVOLUCION[0]);
  const [devOrigen, setDevOrigen] = useState<string>('');
  const [devGuia, setDevGuia] = useState<string>('');
  const [devResponsable, setDevResponsable] = useState<string>(
    userSession.nombre_completo
  );
  const [devObs, setDevObs] = useState<string>('');
  const [savingDev, setSavingDev] = useState<boolean>(false);
  const [devError, setDevError] = useState<string | null>(null);
  const [devSuccess, setDevSuccess] = useState<string | null>(null);

  // Modal edición y eliminación para movimientos (Despachos / Devoluciones)
  const [editingMov, setEditingMov] = useState<MovimientoPT | null>(null);
  const [editMovForm, setEditMovForm] = useState<{
    fecha: string;
    turno: string;
    codigo_producto: string;
    cantidad_fardos: string;
    cantidad_kg: string;
    cliente_destino: string;
    documento_referencia: string;
    motivo: string;
    observaciones: string;
  }>({
    fecha: todayISO,
    turno: '',
    codigo_producto: '',
    cantidad_fardos: '',
    cantidad_kg: '',
    cliente_destino: '',
    documento_referencia: '',
    motivo: MOTIVOS_DEVOLUCION[0],
    observaciones: '',
  });
  const [savingEditMov, setSavingEditMov] = useState<boolean>(false);
  const [deletingMov, setDeletingMov] = useState<MovimientoPT | null>(null);
  const [deletingBusy, setDeletingBusy] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    const defTurno = activeTurnos[0]?.nombre || activeTurnos[0]?.codigo || '';
    if (!despTurno && defTurno) setDespTurno(defTurno);
    if (!devTurno && defTurno) setDevTurno(defTurno);
  }, [activeTurnos, despTurno, devTurno]);

  useEffect(() => {
    const defProd = activeProducts[0]?.codigo || '';
    if (!despProducto && defProd) setDespProducto(defProd);
    if (!devProducto && defProd) setDevProducto(defProd);
  }, [activeProducts, despProducto, devProducto]);

  const loadData = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    setLoading(true);
    setListError(null);
    try {
      const [stock, movs] = await Promise.all([
        fetchInventarioPiso(),
        fetchMovimientosPT({
          fechaInicio: filterInicio,
          fechaFin: filterFin,
        }),
      ]);
      setStockRows(stock);
      setMovimientos(movs);
      if (!selectedSkuBay && stock.length > 0) {
        setSelectedSkuBay(stock[0].codigo_producto);
      }
    } catch (err) {
      setListError(
        err instanceof Error
          ? err.message
          : 'Error al consultar inventario de producto terminado.'
      );
    } finally {
      setLoading(false);
    }
  }, [filterInicio, filterFin, selectedSkuBay]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const stockByProductMap = useMemo(() => {
    const map = new Map<string, InventarioPiso>();
    stockRows.forEach((s) => map.set(s.codigo_producto, s));
    return map;
  }, [stockRows]);

  const activeZonas = useMemo(
    () => catalogos.zonasAlmacen.filter((z) => z.activa),
    [catalogos.zonasAlmacen]
  );

  const enrichedStockRows = useMemo(() => {
    return stockRows.map((row) => {
      const prod = productMap.get(row.codigo_producto);
      const bultos = Number(row.stock_fardos) || 0;
      const kg = Number(row.stock_kg) || 0;
      const cap = Math.max(1, Number(row.bultos_por_paleta) || 50);
      const matchedZona = matchZonaAlmacen(
        row.zona_ubicacion,
        catalogos.zonasAlmacen
      );
      const zona =
        matchedZona?.nombre || (row.zona_ubicacion || '').trim() || 'Sin Área';
      const { paletasCompletas, bultosSueltos } = splitPallets(bultos, cap);
      const paletasOcupadas = paletasCompletas + (bultosSueltos > 0 ? 1 : 0);
      const rawFisico = conteoFisicoMap[row.codigo_producto];
      const conteoFisico =
        rawFisico !== undefined && rawFisico.trim() !== ''
          ? Math.round(Number(rawFisico))
          : null;
      const diferencia =
        conteoFisico !== null && Number.isFinite(conteoFisico)
          ? conteoFisico - bultos
          : null;

      return {
        ...row,
        presentacionDisplay: prod?.presentacion || row.presentacion,
        bultos,
        kg,
        bultosPorPaleta: cap,
        zonaId: matchedZona?.id ?? null,
        zona,
        paletasCompletas,
        bultosSueltos,
        paletasOcupadas,
        conteoFisico,
        diferencia,
      };
    });
  }, [stockRows, productMap, conteoFisicoMap, catalogos.zonasAlmacen]);

  const zonePlatforms = useMemo(() => {
    const usedRowCodes = new Set<string>();
    const platforms: Array<{
      zona: ZonaAlmacen;
      rows: typeof enrichedStockRows;
      paletasUsadas: number;
      paletasCompletas: number;
      bultosSueltos: number;
      totalBultos: number;
      totalKg: number;
      ocupacionPct: number;
    }> = [];

    activeZonas.forEach((z) => {
      const rows = enrichedStockRows.filter((r) => {
        const matches =
          r.zonaId === z.id ||
          r.zona.trim().toLowerCase() === z.nombre.trim().toLowerCase();
        if (matches) usedRowCodes.add(r.codigo_producto);
        return matches;
      });

      const paletasCompletas = rows.reduce((s, r) => s + r.paletasCompletas, 0);
      const bultosSueltos = rows.reduce((s, r) => s + r.bultosSueltos, 0);
      const paletasUsadas = rows.reduce((s, r) => s + r.paletasOcupadas, 0);
      const totalBultos = rows.reduce((s, r) => s + r.bultos, 0);
      const totalKg = round2(rows.reduce((s, r) => s + r.kg, 0));
      const cap = Math.max(1, Number(z.capacidad_paletas) || 30);
      const ocupacionPct = Math.min(100, Math.round((paletasUsadas / cap) * 100));

      platforms.push({
        zona: z,
        rows,
        paletasUsadas,
        paletasCompletas,
        bultosSueltos,
        totalBultos,
        totalKg,
        ocupacionPct,
      });
    });

    const orphanRows = enrichedStockRows.filter(
      (r) => !usedRowCodes.has(r.codigo_producto)
    );
    if (orphanRows.length > 0 || activeZonas.length === 0) {
      if (orphanRows.length > 0) {
        const paletasCompletas = orphanRows.reduce(
          (s, r) => s + r.paletasCompletas,
          0
        );
        const bultosSueltos = orphanRows.reduce(
          (s, r) => s + r.bultosSueltos,
          0
        );
        const paletasUsadas = orphanRows.reduce(
          (s, r) => s + r.paletasOcupadas,
          0
        );
        const totalBultos = orphanRows.reduce((s, r) => s + r.bultos, 0);
        const totalKg = round2(orphanRows.reduce((s, r) => s + r.kg, 0));
        const fallbackCap = Math.max(20, paletasUsadas);
        platforms.push({
          zona: {
            id: 'unassigned',
            codigo: activeZonas.length === 0 ? 'PISO' : 'OTR',
            nombre:
              activeZonas.length === 0
                ? 'Piso de Producto Terminado'
                : 'Otras Ubicaciones / Área Inactiva',
            descripcion:
              activeZonas.length === 0
                ? 'Configura áreas en Ajustes > Áreas de Almacén'
                : 'Productos asignados a zonas no activas en el catálogo',
            capacidad_paletas: fallbackCap,
            activa: true,
          },
          rows: orphanRows,
          paletasUsadas,
          paletasCompletas,
          bultosSueltos,
          totalBultos,
          totalKg,
          ocupacionPct: Math.min(
            100,
            Math.round((paletasUsadas / fallbackCap) * 100)
          ),
        });
      }
    }

    return platforms;
  }, [activeZonas, enrichedStockRows]);

  const floorTotals = useMemo(() => {
    const totalBultos = enrichedStockRows.reduce((s, r) => s + r.bultos, 0);
    const totalKg = round2(enrichedStockRows.reduce((s, r) => s + r.kg, 0));
    const totalPaletas = enrichedStockRows.reduce(
      (s, r) => s + r.paletasCompletas,
      0
    );
    const totalSueltos = enrichedStockRows.reduce((s, r) => s + r.bultosSueltos, 0);
    const todayEntries = movimientos
      .filter(
        (m) => m.fecha === todayISO && m.tipo_movimiento === 'Entrada Producción'
      )
      .reduce((s, m) => s + (Number(m.cantidad_fardos) || 0), 0);
    const todayDispatches = movimientos
      .filter((m) => m.fecha === todayISO && m.tipo_movimiento === 'Despacho')
      .reduce((s, m) => s + (Number(m.cantidad_fardos) || 0), 0);

    return {
      totalBultos,
      totalKg,
      totalPaletas,
      totalSueltos,
      todayEntries,
      todayDispatches,
    };
  }, [enrichedStockRows, movimientos, todayISO]);

  // Cálculos automáticos de Kg según producto y bultos
  const computeAutoKg = (prodCode: string, fardosStr: string): string => {
    const prod = productMap.get(prodCode);
    const num = Number(fardosStr);
    if (prod && Number.isFinite(num) && num >= 0 && fardosStr.trim() !== '') {
      const pesoFardo =
        (Number(prod.paquetes_por_fardo) || 0) *
        (Number(prod.peso_unitario) || 0);
      if (pesoFardo > 0) return String(round2(num * pesoFardo));
    }
    return fardosStr.trim() === '' ? '' : '';
  };

  // Guardar config paletas / zona de un SKU
  const startEditPalletConfig = (row: (typeof enrichedStockRows)[number]) => {
    setEditingPalletSku(row.codigo_producto);
    setEditBultosPaleta(String(row.bultosPorPaleta));
    setEditZonaUbicacion(row.zona);
    setPalletConfigMsg(null);
  };

  const handleSavePalletConfig = async (codigoProducto: string) => {
    const num = Math.round(Number(editBultosPaleta) || 0);
    if (num <= 0) return;
    setSavingPalletConfig(true);
    try {
      await updateInventarioPalletConfig(codigoProducto, num, editZonaUbicacion);
      setEditingPalletSku(null);
      setPalletConfigMsg(
        `Configuración de paletas actualizada para ${codigoProducto} (${num} bultos/paleta · ${editZonaUbicacion}).`
      );
      await loadData();
      onDataChanged?.();
    } catch (err) {
      setListError(
        err instanceof Error ? err.message : 'Error al guardar configuración de paleta.'
      );
    } finally {
      setSavingPalletConfig(false);
    }
  };

  // Exportar PDF de Inventario PT y Cuadre Físico
  const handleExportInventoryPdf = async () => {
    setExportingPdf(true);
    try {
      const { generateInventoryPdfReport } = await import('../lib/pdfReport');
      generateInventoryPdfReport({
        fechaCorte: todayISO,
        emitidoPor: `${userSession.nombre_completo} (${userSession.rol})`,
        totalBultos: floorTotals.totalBultos,
        totalKg: floorTotals.totalKg,
        totalPaletasCompletas: floorTotals.totalPaletas,
        totalBultosSueltos: floorTotals.totalSueltos,
        stockRows: enrichedStockRows.map((r) => ({
          codigo: r.codigo_producto,
          presentacion: r.presentacionDisplay,
          zona: r.zona,
          bultosPorPaleta: r.bultosPorPaleta,
          bultosStock: r.bultos,
          paletasCompletas: r.paletasCompletas,
          bultosSueltos: r.bultosSueltos,
          kgStock: r.kg,
          conteoFisico: r.conteoFisico,
        })),
        movementsRows: movimientos.slice(0, 45).map((m) => ({
          fecha: m.fecha,
          codigo: m.codigo_movimiento,
          tipo: m.tipo_movimiento,
          producto:
            m.presentacion ||
            productMap.get(m.codigo_producto)?.presentacion ||
            m.codigo_producto,
          fardos: Number(m.cantidad_fardos) || 0,
          kg: Number(m.cantidad_kg) || 0,
          clienteDestino: m.cliente_destino || '—',
          documento: m.documento_referencia || '—',
          responsable: m.responsable || '—',
        })),
      });
    } finally {
      setExportingPdf(false);
    }
  };

  // Registrar Despacho
  const handleSubmitDespacho = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    if (!isSupabaseConfigured) {
      setDespError('Configura Supabase antes de registrar despachos.');
      return;
    }
    const prod = productMap.get(despProducto);
    if (!prod) {
      setDespError('Selecciona un producto válido.');
      return;
    }
    const fardosNum = Math.round(Number(despFardos) || 0);
    const kgNum = round2(Number(despKg) || 0);
    if (fardosNum <= 0 || kgNum <= 0) {
      setDespError('Ingresa una cantidad válida de bultos y kilogramos.');
      return;
    }
    if (!despCliente.trim()) {
      setDespError('Indica el Cliente / Destino del despacho.');
      return;
    }

    setSavingDesp(true);
    setDespError(null);
    setDespSuccess(null);
    try {
      const created = await registerInventarioMovimiento({
        fecha: despFecha,
        turno: despTurno || null,
        tipoMovimiento: 'Despacho',
        producto: prod,
        cantidadFardos: fardosNum,
        cantidadKg: kgNum,
        clienteDestino: despCliente.trim(),
        documentoReferencia: despGuia.trim(),
        observaciones: despObs.trim(),
        responsable: despResponsable.trim() || userSession.nombre_completo,
      });
      setDespSuccess(
        `Despacho ${created.codigo_movimiento} registrado: ${formatInt(fardosNum)} bultos (${formatNumber(kgNum, 1)} kg) para ${despCliente.trim()}.`
      );
      setDespFardos('');
      setDespKg('');
      setDespCliente('');
      setDespGuia('');
      setDespObs('');
      await loadData();
      onDataChanged?.();
    } catch (err) {
      setDespError(
        err instanceof Error ? err.message : 'Error al registrar despacho.'
      );
    } finally {
      setSavingDesp(false);
    }
  };

  // Registrar Devolución
  const handleSubmitDevolucion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    if (!isSupabaseConfigured) {
      setDevError('Configura Supabase antes de registrar devoluciones.');
      return;
    }
    const prod = productMap.get(devProducto);
    if (!prod) {
      setDevError('Selecciona un producto válido.');
      return;
    }
    const fardosNum = Math.round(Number(devFardos) || 0);
    const kgNum = round2(Number(devKg) || 0);
    if (fardosNum <= 0 || kgNum <= 0) {
      setDevError('Ingresa una cantidad válida de bultos y kilogramos.');
      return;
    }

    setSavingDev(true);
    setDevError(null);
    setDevSuccess(null);
    try {
      const created = await registerInventarioMovimiento({
        fecha: devFecha,
        turno: devTurno || null,
        tipoMovimiento: devTipo,
        producto: prod,
        cantidadFardos: fardosNum,
        cantidadKg: kgNum,
        clienteDestino: devOrigen.trim() || 'Retorno de Ruta / Planta',
        documentoReferencia: devGuia.trim(),
        observaciones: encodeMotivoObs(devMotivo, devObs),
        responsable: devResponsable.trim() || userSession.nombre_completo,
      });
      setDevSuccess(
        `${devTipo} (${created.codigo_movimiento}): ${formatInt(fardosNum)} bultos (${formatNumber(kgNum, 1)} kg).`
      );
      setDevFardos('');
      setDevKg('');
      setDevOrigen('');
      setDevGuia('');
      setDevObs('');
      await loadData();
      onDataChanged?.();
    } catch (err) {
      setDevError(
        err instanceof Error ? err.message : 'Error al registrar devolución.'
      );
    } finally {
      setSavingDev(false);
    }
  };

  // Listas filtradas para Pestaña 2 (Despachos) y Pestaña 3 (Devoluciones)
  const despachoRows = useMemo(() => {
    return movimientos.filter((m) => {
      if (m.tipo_movimiento !== 'Despacho') return false;
      if (filterProducto !== 'all' && m.codigo_producto !== filterProducto) return false;
      return true;
    });
  }, [movimientos, filterProducto]);

  const devolucionRows = useMemo(() => {
    return movimientos.filter((m) => {
      const isReturn =
        m.tipo_movimiento === 'Devolución a Inventario' ||
        m.tipo_movimiento === 'Devolución a Reproceso';
      if (!isReturn) return false;
      if (filterProducto !== 'all' && m.codigo_producto !== filterProducto) return false;
      return true;
    });
  }, [movimientos, filterProducto]);

  // Indicadores propios de Devoluciones
  const returnMetrics = useMemo(() => {
    const despachadoBultos = despachoRows.reduce(
      (s, m) => s + (Number(m.cantidad_fardos) || 0),
      0
    );
    const invRows = devolucionRows.filter(
      (m) => m.tipo_movimiento === 'Devolución a Inventario'
    );
    const repRows = devolucionRows.filter(
      (m) => m.tipo_movimiento === 'Devolución a Reproceso'
    );

    const invBultos = invRows.reduce((s, m) => s + (Number(m.cantidad_fardos) || 0), 0);
    const invKg = round2(invRows.reduce((s, m) => s + (Number(m.cantidad_kg) || 0), 0));
    const repBultos = repRows.reduce((s, m) => s + (Number(m.cantidad_fardos) || 0), 0);
    const repKg = round2(repRows.reduce((s, m) => s + (Number(m.cantidad_kg) || 0), 0));

    const totalDevBultos = invBultos + repBultos;
    const totalDevKg = round2(invKg + repKg);
    const pctVsDespachado =
      despachadoBultos > 0
        ? round2((totalDevBultos / despachadoBultos) * 100)
        : 0;

    // Ranking de motivos
    const reasonMap = new Map<
      string,
      { motivo: string; eventos: number; bultos: number; kg: number }
    >();
    for (const r of devolucionRows) {
      const parsed = parseMotivoObs(r.observaciones);
      const b = Number(r.cantidad_fardos) || 0;
      const kg = Number(r.cantidad_kg) || 0;
      const cur = reasonMap.get(parsed.motivo);
      if (cur) {
        cur.eventos += 1;
        cur.bultos += b;
        cur.kg = round2(cur.kg + kg);
      } else {
        reasonMap.set(parsed.motivo, {
          motivo: parsed.motivo,
          eventos: 1,
          bultos: b,
          kg: round2(kg),
        });
      }
    }
    const reasonRanking = Array.from(reasonMap.values()).sort(
      (a, b) => b.bultos - a.bultos
    );

    // Ranking de productos devueltos
    const prodMap = new Map<
      string,
      {
        codigo: string;
        producto: string;
        invBultos: number;
        repBultos: number;
        totalBultos: number;
        kg: number;
      }
    >();
    for (const r of devolucionRows) {
      const b = Number(r.cantidad_fardos) || 0;
      const kg = Number(r.cantidad_kg) || 0;
      const isInv = r.tipo_movimiento === 'Devolución a Inventario';
      const label =
        r.presentacion ||
        productMap.get(r.codigo_producto)?.presentacion ||
        r.codigo_producto;
      const cur = prodMap.get(r.codigo_producto);
      if (cur) {
        cur.invBultos += isInv ? b : 0;
        cur.repBultos += isInv ? 0 : b;
        cur.totalBultos += b;
        cur.kg = round2(cur.kg + kg);
      } else {
        prodMap.set(r.codigo_producto, {
          codigo: r.codigo_producto,
          producto: label,
          invBultos: isInv ? b : 0,
          repBultos: isInv ? 0 : b,
          totalBultos: b,
          kg: round2(kg),
        });
      }
    }
    const productRanking = Array.from(prodMap.values()).sort(
      (a, b) => b.totalBultos - a.totalBultos
    );

    return {
      despachadoBultos,
      invBultos,
      invKg,
      repBultos,
      repKg,
      totalDevBultos,
      totalDevKg,
      pctVsDespachado,
      reasonRanking,
      productRanking,
    };
  }, [despachoRows, devolucionRows, productMap]);

  // Edición / Eliminación de movimientos
  const openEditMovimiento = (m: MovimientoPT) => {
    setActionError(null);
    const parsed = parseMotivoObs(m.observaciones);
    setEditingMov(m);
    setEditMovForm({
      fecha: m.fecha,
      turno: m.turno || '',
      codigo_producto: m.codigo_producto,
      cantidad_fardos: String(m.cantidad_fardos ?? 0),
      cantidad_kg: String(m.cantidad_kg ?? 0),
      cliente_destino: m.cliente_destino || '',
      documento_referencia: m.documento_referencia || '',
      motivo:
        parsed.motivo !== 'Sin especificar' ? parsed.motivo : MOTIVOS_DEVOLUCION[0],
      observaciones:
        m.tipo_movimiento === 'Despacho' ? m.observaciones || '' : parsed.obs,
    });
  };

  const handleSaveEditMovimiento = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMov || isReadOnly) return;
    const prod = productMap.get(editMovForm.codigo_producto);
    if (!prod) {
      setActionError('Selecciona un producto válido.');
      return;
    }
    const fardosNum = Math.round(Number(editMovForm.cantidad_fardos) || 0);
    const kgNum = round2(Number(editMovForm.cantidad_kg) || 0);
    if (fardosNum <= 0 || kgNum <= 0) {
      setActionError('La cantidad debe ser mayor a cero.');
      return;
    }

    setSavingEditMov(true);
    setActionError(null);
    try {
      const isReturn =
        editingMov.tipo_movimiento === 'Devolución a Inventario' ||
        editingMov.tipo_movimiento === 'Devolución a Reproceso';
      const finalObs = isReturn
        ? encodeMotivoObs(editMovForm.motivo, editMovForm.observaciones)
        : editMovForm.observaciones.trim();

      await updateMovimientoPT(editingMov, {
        fecha: editMovForm.fecha,
        turno: editMovForm.turno || null,
        producto: prod,
        cantidadFardos: fardosNum,
        cantidadKg: kgNum,
        clienteDestino: editMovForm.cliente_destino.trim(),
        documentoReferencia: editMovForm.documento_referencia.trim(),
        observaciones: finalObs,
        responsable: editingMov.responsable || userSession.nombre_completo,
      });
      setEditingMov(null);
      await loadData();
      onDataChanged?.();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Error al actualizar el movimiento.'
      );
    } finally {
      setSavingEditMov(false);
    }
  };

  const handleConfirmDeleteMovimiento = async () => {
    if (!deletingMov || isReadOnly) return;
    setDeletingBusy(true);
    setActionError(null);
    try {
      await deleteMovimientoPT(deletingMov);
      setDeletingMov(null);
      await loadData();
      onDataChanged?.();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Error al eliminar el movimiento.'
      );
    } finally {
      setDeletingBusy(false);
    }
  };

  const selectedBayObj =
    enrichedStockRows.find((r) => r.codigo_producto === selectedSkuBay) ||
    enrichedStockRows[0] ||
    null;

  const selectedDespStock = stockByProductMap.get(despProducto);
  const selectedDespPallets = selectedDespStock
    ? splitPallets(
        Number(selectedDespStock.stock_fardos) || 0,
        Number(selectedDespStock.bultos_por_paleta) || 50
      )
    : null;

  return (
    <div className="space-y-6">
      {isReadOnly && (
        <div className="flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs font-medium text-blue-900">
          <Eye className="h-4 w-4 text-blue-600 shrink-0" />
          <span>
            Modo solo lectura: puedes consultar el stock por paletas, descargar PDF e historial de despachos y devoluciones.
          </span>
        </div>
      )}

      {/* Navegación interna en 3 pestañas */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex w-full overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-1 lg:w-auto">
          <button
            type="button"
            onClick={() => setActiveTab('inventario')}
            className={`min-h-[44px] rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'inventario'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Inventario en Piso y Paletas
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('despachos')}
            className={`min-h-[44px] rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'despachos'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Despachos ({despachoRows.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('devoluciones')}
            className={`min-h-[44px] rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'devoluciones'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Devoluciones e Indicadores ({devolucionRows.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>

          {activeTab === 'inventario' && (
            <button
              type="button"
              onClick={handleExportInventoryPdf}
              disabled={exportingPdf}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              <FileText className="h-4 w-4 text-blue-400" />
              <span>
                {exportingPdf
                  ? 'Generando PDF...'
                  : 'Descargar Informe PDF Inventario PT'}
              </span>
            </button>
          )}
        </div>
      </div>

      {listError && (
        <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800">
          {listError}
        </div>
      )}

      {/* =================================================================== */}
      {/* PESTAÑA 1: INVENTARIO EN PISO, PALETAS Y MAPA 3D ISOMÉTRICO         */}
      {/* =================================================================== */}
      {activeTab === 'inventario' && (
        <div className="space-y-6">
          {/* 4 Tarjetas KPI */}
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Bultos Disponibles en Piso</span>
                <Boxes className="h-4 w-4 text-blue-600" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {formatInt(floorTotals.totalBultos)}
              </div>
              <span className="mt-1 block font-mono text-xs text-slate-500 tabular-nums">
                {enrichedStockRows.length} SKUs activos en bodega
              </span>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Peso Total en Piso</span>
                <Layers className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-700">
                {formatNumber(floorTotals.totalKg, 1)}{' '}
                <span className="text-xs font-medium">kg</span>
              </div>
              <span className="mt-1 block font-mono text-xs text-slate-500 tabular-nums">
                {formatNumber(floorTotals.totalKg / 1000, 2)} toneladas
              </span>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Paletas Armadas + Sueltos</span>
                <Box className="h-4 w-4 text-blue-600" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {formatInt(floorTotals.totalPaletas)}{' '}
                <span className="text-xs font-medium text-slate-500">paletas</span>
              </div>
              <span className="mt-1 block font-mono text-xs text-amber-700 tabular-nums">
                + {formatInt(floorTotals.totalSueltos)} bultos sueltos
              </span>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Flujo de Hoy ({todayISO})</span>
                <Truck className="h-4 w-4 text-slate-600" />
              </div>
              <div className="mt-2 font-mono text-lg font-bold tabular-nums text-slate-900">
                +{formatInt(floorTotals.todayEntries)}{' '}
                <span className="text-xs font-normal text-slate-500">ent.</span> ·{' '}
                <span className="text-blue-700">
                  -{formatInt(floorTotals.todayDispatches)}
                </span>{' '}
                <span className="text-xs font-normal text-slate-500">sal.</span>
              </div>
              <span className="mt-1 block text-xs text-slate-500">
                Cuadre diario disponible en PDF
              </span>
            </div>
          </section>

          {/* Mapa Volumétrico 3D por Áreas de Almacén (zonas_almacen) */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <MapPin className="h-5 w-5 text-blue-600" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Mapa Volumétrico 3D por Áreas de Almacén
                  </h2>
                  <p className="text-xs text-slate-500">
                    Plataformas agrupadas según áreas activas de zonas_almacen. Cada bloque muestra paletas completas (azul) y bultos en armado (ámbar) en volumen 3D.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-4 text-[11px] font-semibold text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-3 w-3 rounded-xs bg-blue-600" />
                  Paleta completa
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-3 w-3 rounded-xs bg-amber-500" />
                  Bultos sueltos
                </span>
              </div>
            </div>

            {zonePlatforms.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
                No hay áreas activas ni existencias registradas en piso todavía.
              </div>
            ) : (
              <div className="space-y-5">
                {zonePlatforms.map((platform) => {
                  const occBarColor =
                    platform.ocupacionPct >= 95
                      ? 'bg-red-600'
                      : platform.ocupacionPct >= 75
                        ? 'bg-amber-500'
                        : 'bg-emerald-600';

                  return (
                    <div
                      key={platform.zona.id}
                      className="rounded-xl border-2 border-slate-200 bg-slate-50 p-4 sm:p-5 space-y-4"
                    >
                      {/* Encabezado de Plataforma + Barra de Ocupación */}
                      <div className="flex flex-col gap-3 border-b border-slate-200 pb-3 lg:flex-row lg:items-center lg:justify-between">
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold uppercase tracking-wider text-blue-700">
                              {platform.zona.codigo}
                            </span>
                            <span className="text-slate-400">·</span>
                            <h3 className="text-sm font-bold text-slate-900">
                              {platform.zona.nombre}
                            </h3>
                            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                              · {platform.rows.length}{' '}
                              {platform.rows.length === 1 ? 'producto' : 'productos'} ·{' '}
                              {formatInt(platform.totalBultos)} bultos ·{' '}
                              {formatNumber(platform.totalKg, 0)} kg
                            </span>
                          </div>
                          {platform.zona.descripcion && (
                            <p className="text-xs text-slate-600">
                              {platform.zona.descripcion}
                            </p>
                          )}
                        </div>

                        <div className="w-full lg:w-72 space-y-1.5 shrink-0">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-slate-600">
                              Ocupación de Área
                            </span>
                            <span className="font-mono font-bold tabular-nums text-slate-900">
                              {formatInt(platform.paletasUsadas)} /{' '}
                              {formatInt(platform.zona.capacidad_paletas)} paletas (
                              {platform.ocupacionPct}%)
                            </span>
                          </div>
                          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className={`h-full transition-all duration-300 ${occBarColor}`}
                              style={{ width: `${platform.ocupacionPct}%` }}
                            />
                          </div>
                        </div>
                      </div>

                      {platform.rows.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
                          Bahía libre sin productos asignados actualmente ({formatInt(platform.zona.capacidad_paletas)} paletas de capacidad disponible).
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                          {platform.rows.map((bay) => {
                            const isSelected =
                              selectedBayObj?.codigo_producto === bay.codigo_producto;
                            const partialPct = Math.min(
                              100,
                              Math.round(
                                (bay.bultosSueltos / bay.bultosPorPaleta) * 100
                              )
                            );
                            const shortName = getShortProductName(
                              bay.presentacionDisplay
                            );
                            const palletLabel =
                              bay.paletasCompletas === 1 ? 'Paleta' : 'Paletas';

                            return (
                              <button
                                key={bay.codigo_producto}
                                type="button"
                                onClick={() => setSelectedSkuBay(bay.codigo_producto)}
                                className={`rounded-xl border p-3.5 text-left transition-all flex flex-col gap-2.5 ${
                                  isSelected
                                    ? 'border-blue-600 bg-white ring-2 ring-blue-600/20'
                                    : 'border-slate-200 bg-white hover:border-slate-300'
                                }`}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <span className="font-mono text-xs font-bold text-blue-700">
                                      {bay.codigo_producto}
                                    </span>
                                    <div
                                      title={bay.presentacionDisplay}
                                      className="text-xs font-semibold text-slate-900 truncate"
                                    >
                                      {shortName}
                                    </div>
                                  </div>
                                  <span className="font-mono text-[11px] font-semibold text-slate-500 shrink-0 tabular-nums">
                                    {bay.bultosPorPaleta}/pal
                                  </span>
                                </div>

                                <div className="flex items-center justify-between gap-2">
                                  <IsometricPalletStack
                                    bultos={bay.bultos}
                                    paletasCompletas={bay.paletasCompletas}
                                    bultosSueltos={bay.bultosSueltos}
                                    bultosPorPaleta={bay.bultosPorPaleta}
                                    selected={isSelected}
                                  />
                                  <div className="flex-1 text-right space-y-1 min-w-0">
                                    <div className="font-mono text-sm font-bold tabular-nums text-blue-700 leading-tight">
                                      {formatInt(bay.paletasCompletas)} {palletLabel}
                                    </div>
                                    {bay.bultosSueltos > 0 && (
                                      <div className="font-mono text-[11px] font-semibold tabular-nums text-amber-700">
                                        + {formatInt(bay.bultosSueltos)} sueltos
                                      </div>
                                    )}
                                    <div className="pt-0.5 font-mono text-base font-bold tabular-nums text-slate-900">
                                      {formatInt(bay.bultos)}{' '}
                                      <span className="text-[11px] font-medium text-slate-500">
                                        bultos
                                      </span>
                                    </div>
                                    <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                                      {formatNumber(bay.kg, 0)} kg
                                    </div>
                                  </div>
                                </div>

                                <div className="space-y-1 pt-1.5 border-t border-slate-100">
                                  <div className="flex justify-between text-[10px] font-mono text-slate-500 tabular-nums">
                                    <span>Paleta en armado</span>
                                    <span>
                                      {bay.bultosSueltos}/{bay.bultosPorPaleta}
                                    </span>
                                  </div>
                                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                                    <div
                                      className="h-full bg-amber-500 transition-all"
                                      style={{ width: `${partialPct}%` }}
                                    />
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Inspector de bahía seleccionada */}
                {selectedBayObj && (
                  <div className="rounded-xl border border-blue-200 bg-slate-50 p-4 flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-0.5">
                      <span className="font-mono text-[11px] font-bold text-blue-700">
                        BAHÍA INSPECCIONADA · {selectedBayObj.codigo_producto} ·{' '}
                        {selectedBayObj.zona}
                      </span>
                      <div className="text-sm font-semibold text-slate-900">
                        {selectedBayObj.presentacionDisplay} —{' '}
                        <span className="font-mono">
                          {formatInt(selectedBayObj.paletasCompletas)} paletas completas (
                          {formatInt(
                            selectedBayObj.paletasCompletas *
                              selectedBayObj.bultosPorPaleta
                          )}{' '}
                          bultos) + {formatInt(selectedBayObj.bultosSueltos)} bultos sueltos
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs">
                        <ClipboardCheck className="h-3.5 w-3.5 text-blue-600" />
                        <span className="font-semibold text-slate-700">
                          Conteo Físico:
                        </span>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          placeholder={String(selectedBayObj.bultos)}
                          value={
                            conteoFisicoMap[selectedBayObj.codigo_producto] ?? ''
                          }
                          onChange={(e) =>
                            setConteoFisicoMap((prev) => ({
                              ...prev,
                              [selectedBayObj.codigo_producto]: e.target.value,
                            }))
                          }
                          className="w-20 rounded border border-slate-200 px-2 py-1 font-mono text-xs font-bold text-slate-900"
                        />
                      </label>
                      {selectedBayObj.diferencia !== null && (
                        <span
                          className={`font-mono text-xs font-bold px-2.5 py-1.5 rounded-lg border ${
                            selectedBayObj.diferencia === 0
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                              : 'border-amber-300 bg-amber-50 text-amber-800'
                          }`}
                        >
                          Dif:{' '}
                          {selectedBayObj.diferencia > 0
                            ? `+${formatInt(selectedBayObj.diferencia)}`
                            : formatInt(selectedBayObj.diferencia)}{' '}
                          bultos
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Tabla de Existencias por Paletas, Bultos/Paleta editables y Cuadre Físico */}
          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-slate-200">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Tabla de Existencias y Cuadre Físico de Cierre
                </h2>
                <p className="text-xs text-slate-500">
                  Configura los bultos por paleta de cada producto y registra el conteo físico del día para compararlo con el sistema
                </p>
              </div>
              {palletConfigMsg && (
                <span className="text-xs font-semibold text-emerald-700">
                  {palletConfigMsg}
                </span>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Código · Producto</th>
                    <th className="px-4 py-3 font-semibold">Zona</th>
                    <th className="px-4 py-3 font-semibold text-right">
                      Bultos / Paleta
                    </th>
                    <th className="px-4 py-3 font-semibold text-right">
                      Bultos Sist.
                    </th>
                    <th className="px-4 py-3 font-semibold text-right">
                      Paletas Comp.
                    </th>
                    <th className="px-4 py-3 font-semibold text-right">
                      Bultos Sueltos
                    </th>
                    <th className="px-4 py-3 font-semibold text-right">Kg Totales</th>
                    <th className="px-4 py-3 font-semibold text-right">
                      Conteo Físico
                    </th>
                    <th className="px-4 py-3 font-semibold text-right">Diferencia</th>
                    {!isReadOnly && (
                      <th className="px-4 py-3 font-semibold text-right">Paleta</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {enrichedStockRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={isReadOnly ? 9 : 10}
                        className="px-4 py-8 text-center text-slate-500"
                      >
                        No hay productos en piso registrados.
                      </td>
                    </tr>
                  ) : (
                    enrichedStockRows.map((row) => {
                      const isEditingCfg = editingPalletSku === row.codigo_producto;
                      return (
                        <tr
                          key={row.codigo_producto}
                          className="hover:bg-slate-50/80"
                        >
                          <td className="px-4 py-2.5">
                            <div className="font-mono text-[11px] font-bold text-slate-500">
                              {row.codigo_producto}
                            </div>
                            <div className="font-semibold text-slate-900">
                              {row.presentacionDisplay}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            {isEditingCfg ? (
                              activeZonas.length > 0 ? (
                                <select
                                  value={editZonaUbicacion}
                                  onChange={(e) => setEditZonaUbicacion(e.target.value)}
                                  className="w-36 rounded border border-blue-400 px-2 py-1 text-xs"
                                >
                                  {!activeZonas.some(
                                    (z) => z.nombre === editZonaUbicacion
                                  ) && (
                                    <option value={editZonaUbicacion}>
                                      {editZonaUbicacion}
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
                                  value={editZonaUbicacion}
                                  onChange={(e) => setEditZonaUbicacion(e.target.value)}
                                  className="w-32 rounded border border-blue-400 px-2 py-1 text-xs"
                                />
                              )
                            ) : (
                              <span className="text-slate-700">{row.zona}</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                            {isEditingCfg ? (
                              <input
                                type="number"
                                min="1"
                                step="1"
                                value={editBultosPaleta}
                                onChange={(e) => setEditBultosPaleta(e.target.value)}
                                className="w-20 rounded border border-blue-400 px-2 py-1 text-right font-mono text-xs"
                              />
                            ) : (
                              formatInt(row.bultosPorPaleta)
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-slate-900">
                            {formatInt(row.bultos)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-blue-700">
                            {formatInt(row.paletasCompletas)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-amber-700">
                            {formatInt(row.bultosSueltos)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                            {formatNumber(row.kg, 1)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <input
                              type="number"
                              min="0"
                              step="1"
                              placeholder="—"
                              value={conteoFisicoMap[row.codigo_producto] ?? ''}
                              onChange={(e) =>
                                setConteoFisicoMap((prev) => ({
                                  ...prev,
                                  [row.codigo_producto]: e.target.value,
                                }))
                              }
                              className="w-20 rounded-md border border-slate-300 px-2 py-1 text-right font-mono text-xs tabular-nums"
                            />
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums">
                            {row.diferencia === null ? (
                              <span className="text-slate-400">—</span>
                            ) : row.diferencia === 0 ? (
                              <span className="text-emerald-700">0</span>
                            ) : (
                              <span className="text-red-700">
                                {row.diferencia > 0
                                  ? `+${formatInt(row.diferencia)}`
                                  : formatInt(row.diferencia)}
                              </span>
                            )}
                          </td>
                          {!isReadOnly && (
                            <td className="px-4 py-2.5 text-right whitespace-nowrap">
                              {isEditingCfg ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={savingPalletConfig}
                                    onClick={() =>
                                      handleSavePalletConfig(row.codigo_producto)
                                    }
                                    className="inline-flex min-h-[32px] items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                                  >
                                    <Save className="h-3 w-3" />
                                    <span>Guardar</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingPalletSku(null)}
                                    className="inline-flex min-h-[32px] items-center rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => startEditPalletConfig(row)}
                                  className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  <Edit3 className="h-3 w-3" />
                                  <span>Config.</span>
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* PESTAÑA 2: DESPACHOS EXCLUSIVOS                                      */}
      {/* =================================================================== */}
      {activeTab === 'despachos' && (
        <div className="space-y-6">
          {!isReadOnly && (
            <form
              onSubmit={handleSubmitDespacho}
              className="rounded-xl border border-slate-200 bg-white p-5 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Truck className="h-5 w-5 text-blue-600" />
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Registrar Despacho a Cliente
                    </h2>
                    <p className="text-xs text-slate-500">
                      Descuenta automáticamente los bultos y kilogramos del inventario disponible en piso
                    </p>
                  </div>
                </div>
                {selectedDespStock && selectedDespPallets && (
                  <span className="font-mono text-xs text-slate-700">
                    Disponible:{' '}
                    <strong className="text-emerald-700">
                      {formatInt(Number(selectedDespStock.stock_fardos) || 0)} bultos
                    </strong>{' '}
                    ({formatInt(selectedDespPallets.paletasCompletas)} P +{' '}
                    {formatInt(selectedDespPallets.bultosSueltos)} S)
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Fecha
                  </span>
                  <input
                    type="date"
                    required
                    value={despFecha}
                    onChange={(e) => setDespFecha(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Turno
                  </span>
                  <select
                    value={despTurno}
                    onChange={(e) => setDespTurno(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {activeTurnos.map((t) => (
                      <option key={t.codigo} value={t.nombre || t.codigo}>
                        {t.nombre}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block sm:col-span-2">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Producto Terminado
                  </span>
                  <select
                    required
                    value={despProducto}
                    onChange={(e) => {
                      const next = e.target.value;
                      setDespProducto(next);
                      const auto = computeAutoKg(next, despFardos);
                      if (auto) setDespKg(auto);
                    }}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">Seleccionar producto...</option>
                    {activeProducts.map((p) => (
                      <option key={p.codigo} value={p.codigo}>
                        {p.codigo} · {p.presentacion} ({p.paquetes_por_fardo} pq ×{' '}
                        {p.peso_unitario} kg)
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Cantidad de Bultos / Fardos
                  </span>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={despFardos}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDespFardos(val);
                      setDespKg(computeAutoKg(despProducto, val));
                    }}
                    placeholder="0"
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Peso Total (Kg)
                  </span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={despKg}
                    onChange={(e) => setDespKg(e.target.value)}
                    placeholder="0.00"
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Cliente / Destino *
                  </span>
                  <input
                    type="text"
                    required
                    value={despCliente}
                    onChange={(e) => setDespCliente(e.target.value)}
                    placeholder="Ej. Distribuidora Central"
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    N° Guía / Nota de Entrega
                  </span>
                  <input
                    type="text"
                    value={despGuia}
                    onChange={(e) => setDespGuia(e.target.value)}
                    placeholder="Ej. GR-004812"
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Responsable
                  </span>
                  <input
                    type="text"
                    value={despResponsable}
                    onChange={(e) => setDespResponsable(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>

                <label className="block sm:col-span-1 lg:col-span-3">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Observaciones del Despacho
                  </span>
                  <input
                    type="text"
                    value={despObs}
                    onChange={(e) => setDespObs(e.target.value)}
                    placeholder="Placa de unidad, chofer, lote despachado..."
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
              </div>

              {despError && (
                <div className="rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800">
                  {despError}
                </div>
              )}
              {despSuccess && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>{despSuccess}</span>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingDesp}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Truck className="h-4 w-4" />
                  <span>{savingDesp ? 'Registrando...' : 'Registrar Despacho'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Filtros e Historial de Despachos */}
          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="p-5 border-b border-slate-200 space-y-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Historial de Despachos ({despachoRows.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Salidas de producto terminado hacia clientes y distribuidores
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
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
                    Producto
                  </span>
                  <select
                    value={filterProducto}
                    onChange={(e) => setFilterProducto(e.target.value)}
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="all">Todos los productos</option>
                    {catalogos.productos.map((p) => (
                      <option key={p.codigo} value={p.codigo}>
                        {p.presentacion}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={loadData}
                  disabled={loading}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Search className="h-4 w-4" />
                  <span>Consultar</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Fecha</th>
                    <th className="px-4 py-3 font-semibold">Código</th>
                    <th className="px-4 py-3 font-semibold">Producto</th>
                    <th className="px-4 py-3 font-semibold text-right">Bultos</th>
                    <th className="px-4 py-3 font-semibold text-right">Kg</th>
                    <th className="px-4 py-3 font-semibold">Cliente / Destino</th>
                    <th className="px-4 py-3 font-semibold">Guía / Nota</th>
                    <th className="px-4 py-3 font-semibold">Responsable</th>
                    {!isReadOnly && (
                      <th className="px-4 py-3 font-semibold text-right">Acciones</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {despachoRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={isReadOnly ? 8 : 9}
                        className="px-4 py-8 text-center text-slate-500"
                      >
                        No hay despachos registrados en el rango seleccionado.
                      </td>
                    </tr>
                  ) : (
                    despachoRows.map((m) => (
                      <tr key={String(m.id ?? m.codigo_movimiento)} className="hover:bg-slate-50/80">
                        <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap text-slate-700">
                          {m.fecha}
                        </td>
                        <td className="px-4 py-2.5 font-mono font-semibold whitespace-nowrap text-slate-900">
                          {m.codigo_movimiento}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-slate-900">
                          {m.presentacion ||
                            productMap.get(m.codigo_producto)?.presentacion ||
                            m.codigo_producto}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-blue-700">
                          {formatInt(Number(m.cantidad_fardos) || 0)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-800">
                          {formatNumber(Number(m.cantidad_kg) || 0, 1)}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-slate-700">
                          {m.cliente_destino || '—'}
                        </td>
                        <td className="px-4 py-2.5 font-mono whitespace-nowrap text-slate-600">
                          {m.documento_referencia || '—'}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">
                          {m.responsable || '—'}
                        </td>
                        {!isReadOnly && (
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditMovimiento(m)}
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                <span>Editar</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingMov(m)}
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>Eliminar</span>
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* PESTAÑA 3: DEVOLUCIONES E INDICADORES                               */}
      {/* =================================================================== */}
      {activeTab === 'devoluciones' && (
        <div className="space-y-6">
          {/* KPIs de Devoluciones */}
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>% Devolución vs Despachado</span>
                <RotateCcw className="h-4 w-4 text-amber-600" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-amber-700">
                {formatNumber(returnMetrics.pctVsDespachado, 2)}%
              </div>
              <span className="mt-1 block font-mono text-xs text-slate-500 tabular-nums">
                {formatInt(returnMetrics.totalDevBultos)} dev. /{' '}
                {formatInt(returnMetrics.despachadoBultos)} desp.
              </span>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Total Devuelto en Período</span>
                <Boxes className="h-4 w-4 text-slate-700" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {formatInt(returnMetrics.totalDevBultos)}{' '}
                <span className="text-xs font-medium">bultos</span>
              </div>
              <span className="mt-1 block font-mono text-xs text-slate-500 tabular-nums">
                {formatNumber(returnMetrics.totalDevKg, 1)} kg totales
              </span>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Recuperado a Inventario Piso</span>
                <ArrowDownLeft className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-700">
                {formatInt(returnMetrics.invBultos)}{' '}
                <span className="text-xs font-medium">bultos</span>
              </div>
              <span className="mt-1 block font-mono text-xs text-slate-500 tabular-nums">
                {formatNumber(returnMetrics.invKg, 1)} kg aptos reingresados
              </span>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Enviado a Bolsa de Reproceso</span>
                <AlertTriangle className="h-4 w-4 text-red-600" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-red-700">
                {formatInt(returnMetrics.repBultos)}{' '}
                <span className="text-xs font-medium">bultos</span>
              </div>
              <span className="mt-1 block font-mono text-xs text-slate-500 tabular-nums">
                {formatNumber(returnMetrics.repKg, 1)} kg separados
              </span>
            </div>
          </section>

          {/* Formulario exclusivo de Devolución */}
          {!isReadOnly && (
            <form
              onSubmit={handleSubmitDevolucion}
              className="rounded-xl border border-slate-200 bg-white p-5 space-y-5"
            >
              <div className="border-b border-slate-100 pb-3">
                <h2 className="text-base font-semibold text-slate-900">
                  Registrar Devolución de Producto Terminado
                </h2>
                <p className="text-xs text-slate-500">
                  Elige si el producto reingresa apto al stock en piso o pasa a la bolsa de reproceso
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setDevTipo('Devolución a Inventario')}
                  className={`rounded-xl border p-3.5 text-left transition-colors ${
                    devTipo === 'Devolución a Inventario'
                      ? 'border-emerald-600 bg-emerald-50/70'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-bold text-slate-900">
                    Devolución a Inventario en Piso
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-600">
                    Producto apto para despacho. Suma bultos y Kg al stock disponible.
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setDevTipo('Devolución a Reproceso')}
                  className={`rounded-xl border p-3.5 text-left transition-colors ${
                    devTipo === 'Devolución a Reproceso'
                      ? 'border-amber-600 bg-amber-50/70'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-bold text-slate-900">
                    Devolución a Reproceso
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-600">
                    Producto no apto. Se contabiliza aparte sin sumar al stock de piso.
                  </div>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Fecha
                  </span>
                  <input
                    type="date"
                    required
                    value={devFecha}
                    onChange={(e) => setDevFecha(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Turno
                  </span>
                  <select
                    value={devTurno}
                    onChange={(e) => setDevTurno(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {activeTurnos.map((t) => (
                      <option key={t.codigo} value={t.nombre || t.codigo}>
                        {t.nombre}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block sm:col-span-2">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Producto
                  </span>
                  <select
                    required
                    value={devProducto}
                    onChange={(e) => {
                      const next = e.target.value;
                      setDevProducto(next);
                      const auto = computeAutoKg(next, devFardos);
                      if (auto) setDevKg(auto);
                    }}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">Seleccionar producto...</option>
                    {activeProducts.map((p) => (
                      <option key={p.codigo} value={p.codigo}>
                        {p.codigo} · {p.presentacion}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Cantidad (Bultos)
                  </span>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={devFardos}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDevFardos(val);
                      setDevKg(computeAutoKg(devProducto, val));
                    }}
                    placeholder="0"
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Peso (Kg)
                  </span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={devKg}
                    onChange={(e) => setDevKg(e.target.value)}
                    placeholder="0.00"
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </label>

                <label className="block sm:col-span-2">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Motivo de Devolución
                  </span>
                  <select
                    value={devMotivo}
                    onChange={(e) => setDevMotivo(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {MOTIVOS_DEVOLUCION.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Cliente / Origen
                  </span>
                  <input
                    type="text"
                    value={devOrigen}
                    onChange={(e) => setDevOrigen(e.target.value)}
                    placeholder="Ej. Ruta Norte / Bodega"
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    N° Guía / Referencia
                  </span>
                  <input
                    type="text"
                    value={devGuia}
                    onChange={(e) => setDevGuia(e.target.value)}
                    placeholder="Ej. DEV-019"
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Responsable
                  </span>
                  <input
                    type="text"
                    value={devResponsable}
                    onChange={(e) => setDevResponsable(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Observaciones
                  </span>
                  <input
                    type="text"
                    value={devObs}
                    onChange={(e) => setDevObs(e.target.value)}
                    placeholder="Detalle adicional..."
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
              </div>

              {devError && (
                <div className="rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800">
                  {devError}
                </div>
              )}
              {devSuccess && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>{devSuccess}</span>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingDev}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>{savingDev ? 'Registrando...' : `Registrar ${devTipo}`}</span>
                </button>
              </div>
            </form>
          )}

          {/* Rankings Analíticos de Devoluciones */}
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Ranking de Motivos */}
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  Ranking de Motivos de Devolución
                </h3>
                <span className="font-mono text-xs text-slate-500">
                  {returnMetrics.reasonRanking.length} motivos
                </span>
              </div>
              <div className="p-4 space-y-3">
                {returnMetrics.reasonRanking.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400">
                    Sin devoluciones en el rango seleccionado
                  </p>
                ) : (
                  returnMetrics.reasonRanking.map((r) => {
                    const share =
                      returnMetrics.totalDevBultos > 0
                        ? Math.round((r.bultos / returnMetrics.totalDevBultos) * 100)
                        : 0;
                    return (
                      <div key={r.motivo} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-800">
                            {r.motivo}
                          </span>
                          <span className="font-mono tabular-nums text-slate-700">
                            <strong>{formatInt(r.bultos)}</strong> bultos ({share}%) ·{' '}
                            {formatNumber(r.kg, 1)} kg
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full bg-amber-500"
                            style={{ width: `${Math.max(4, share)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Ranking de Productos Devueltos */}
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  Productos con Mayor Devolución
                </h3>
                <span className="font-mono text-xs text-slate-500">
                  {returnMetrics.productRanking.length} SKUs
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold">Producto</th>
                      <th className="px-3.5 py-2.5 font-semibold text-right">
                        A Piso
                      </th>
                      <th className="px-3.5 py-2.5 font-semibold text-right">
                        Reproceso
                      </th>
                      <th className="px-3.5 py-2.5 font-semibold text-right">
                        Total Bultos
                      </th>
                      <th className="px-3.5 py-2.5 font-semibold text-right">Kg</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {returnMetrics.productRanking.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-3.5 py-6 text-center text-slate-400"
                        >
                          Sin productos devueltos
                        </td>
                      </tr>
                    ) : (
                      returnMetrics.productRanking.map((p) => (
                        <tr key={p.codigo} className="hover:bg-slate-50/80">
                          <td className="px-3.5 py-2 font-semibold text-slate-900">
                            {p.producto}
                          </td>
                          <td className="px-3.5 py-2 text-right font-mono tabular-nums text-emerald-700">
                            {formatInt(p.invBultos)}
                          </td>
                          <td className="px-3.5 py-2 text-right font-mono tabular-nums text-red-700">
                            {formatInt(p.repBultos)}
                          </td>
                          <td className="px-3.5 py-2 text-right font-mono font-bold tabular-nums text-slate-900">
                            {formatInt(p.totalBultos)}
                          </td>
                          <td className="px-3.5 py-2 text-right font-mono tabular-nums text-slate-700">
                            {formatNumber(p.kg, 1)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* Historial de Devoluciones */}
          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="p-5 border-b border-slate-200 space-y-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Historial de Devoluciones ({devolucionRows.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Registro detallado de reingresos a inventario y envíos a reproceso
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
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
                    Producto
                  </span>
                  <select
                    value={filterProducto}
                    onChange={(e) => setFilterProducto(e.target.value)}
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="all">Todos los productos</option>
                    {catalogos.productos.map((p) => (
                      <option key={p.codigo} value={p.codigo}>
                        {p.presentacion}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={loadData}
                  disabled={loading}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Search className="h-4 w-4" />
                  <span>Consultar</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Fecha</th>
                    <th className="px-4 py-3 font-semibold">Código</th>
                    <th className="px-4 py-3 font-semibold">Destino</th>
                    <th className="px-4 py-3 font-semibold">Producto</th>
                    <th className="px-4 py-3 font-semibold">Motivo</th>
                    <th className="px-4 py-3 font-semibold text-right">Bultos</th>
                    <th className="px-4 py-3 font-semibold text-right">Kg</th>
                    <th className="px-4 py-3 font-semibold">Origen / Guía</th>
                    {!isReadOnly && (
                      <th className="px-4 py-3 font-semibold text-right">Acciones</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {devolucionRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={isReadOnly ? 8 : 9}
                        className="px-4 py-8 text-center text-slate-500"
                      >
                        No hay devoluciones registradas para el rango seleccionado.
                      </td>
                    </tr>
                  ) : (
                    devolucionRows.map((m) => {
                      const isReproc =
                        m.tipo_movimiento === 'Devolución a Reproceso';
                      const parsed = parseMotivoObs(m.observaciones);
                      return (
                        <tr
                          key={String(m.id ?? m.codigo_movimiento)}
                          className="hover:bg-slate-50/80"
                        >
                          <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap text-slate-700">
                            {m.fecha}
                          </td>
                          <td className="px-4 py-2.5 font-mono font-semibold whitespace-nowrap text-slate-900">
                            {m.codigo_movimiento}
                          </td>
                          <td
                            className={`px-4 py-2.5 font-semibold whitespace-nowrap ${
                              isReproc ? 'text-red-700' : 'text-emerald-700'
                            }`}
                          >
                            {isReproc ? 'Reproceso' : 'Inventario Piso'}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap text-slate-900">
                            {m.presentacion ||
                              productMap.get(m.codigo_producto)?.presentacion ||
                              m.codigo_producto}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-slate-800">
                              {parsed.motivo}
                            </div>
                            {parsed.obs && (
                              <div className="text-[11px] text-slate-500 truncate max-w-[200px]">
                                {parsed.obs}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-slate-900">
                            {formatInt(Number(m.cantidad_fardos) || 0)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                            {formatNumber(Number(m.cantidad_kg) || 0, 1)}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">
                            {m.cliente_destino || '—'}
                            {m.documento_referencia ? ` · ${m.documento_referencia}` : ''}
                          </td>
                          {!isReadOnly && (
                            <td className="px-4 py-2.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openEditMovimiento(m)}
                                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                  <span>Editar</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeletingMov(m)}
                                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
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
          </section>
        </div>
      )}

      {/* Modal de Edición de Movimiento (Despacho o Devolución) */}
      {editingMov && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
        >
          <form
            onSubmit={handleSaveEditMovimiento}
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Editar {editingMov.tipo_movimiento} ({editingMov.codigo_movimiento})
                </h3>
                <p className="text-xs text-slate-500">
                  Ajusta automáticamente el saldo en inventario_piso si aplica
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingMov(null)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {actionError && (
              <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                {actionError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Fecha
                </span>
                <input
                  type="date"
                  required
                  value={editMovForm.fecha}
                  onChange={(e) =>
                    setEditMovForm((p) => ({ ...p, fecha: e.target.value }))
                  }
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Turno
                </span>
                <select
                  value={editMovForm.turno}
                  onChange={(e) =>
                    setEditMovForm((p) => ({ ...p, turno: e.target.value }))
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

              <label className="block sm:col-span-2">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Producto
                </span>
                <select
                  value={editMovForm.codigo_producto}
                  onChange={(e) => {
                    const nextCode = e.target.value;
                    const auto = computeAutoKg(nextCode, editMovForm.cantidad_fardos);
                    setEditMovForm((p) => ({
                      ...p,
                      codigo_producto: nextCode,
                      cantidad_kg: auto || p.cantidad_kg,
                    }));
                  }}
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {catalogos.productos.map((p) => (
                    <option key={p.codigo} value={p.codigo}>
                      {p.codigo} · {p.presentacion}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Cantidad (Bultos)
                </span>
                <input
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={editMovForm.cantidad_fardos}
                  onChange={(e) => {
                    const val = e.target.value;
                    const auto = computeAutoKg(editMovForm.codigo_producto, val);
                    setEditMovForm((p) => ({
                      ...p,
                      cantidad_fardos: val,
                      cantidad_kg: auto || p.cantidad_kg,
                    }));
                  }}
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Peso (Kg)
                </span>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={editMovForm.cantidad_kg}
                  onChange={(e) =>
                    setEditMovForm((p) => ({ ...p, cantidad_kg: e.target.value }))
                  }
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Cliente / Origen
                </span>
                <input
                  type="text"
                  value={editMovForm.cliente_destino}
                  onChange={(e) =>
                    setEditMovForm((p) => ({
                      ...p,
                      cliente_destino: e.target.value,
                    }))
                  }
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  N° Guía / Ref.
                </span>
                <input
                  type="text"
                  value={editMovForm.documento_referencia}
                  onChange={(e) =>
                    setEditMovForm((p) => ({
                      ...p,
                      documento_referencia: e.target.value,
                    }))
                  }
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </label>

              {editingMov.tipo_movimiento !== 'Despacho' && (
                <label className="block sm:col-span-2">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Motivo de Devolución
                  </span>
                  <select
                    value={editMovForm.motivo}
                    onChange={(e) =>
                      setEditMovForm((p) => ({ ...p, motivo: e.target.value }))
                    }
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {MOTIVOS_DEVOLUCION.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="block sm:col-span-2">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Observaciones
                </span>
                <input
                  type="text"
                  value={editMovForm.observaciones}
                  onChange={(e) =>
                    setEditMovForm((p) => ({ ...p, observaciones: e.target.value }))
                  }
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingMov(null)}
                className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingEditMov}
                className="min-h-[42px] rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {savingEditMov ? 'Guardando...' : 'Guardar Cambios'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Confirmar Eliminación */}
      {deletingMov && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-red-100 text-red-700 shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Eliminar {deletingMov.codigo_movimiento}
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  Se eliminará este registro ({deletingMov.tipo_movimiento} de{' '}
                  <strong>{formatInt(deletingMov.cantidad_fardos)} bultos</strong>) y se
                  revertirá automáticamente su impacto en el inventario de piso.
                </p>
              </div>
            </div>
            {actionError && (
              <p className="text-xs font-semibold text-red-700">{actionError}</p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingMov(null)}
                className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deletingBusy}
                onClick={handleConfirmDeleteMovimiento}
                className="min-h-[40px] rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {deletingBusy ? 'Eliminando...' : 'Sí, Eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
