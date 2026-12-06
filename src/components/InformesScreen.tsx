import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FileText, Filter, Search } from 'lucide-react';
import { fetchReportData } from '../lib/dataService';
import {
  calculateAllOEE,
  calculateDisponibilidad,
  calculateEficiencia,
  calculateHorasEfectivas,
  calculateKgHora,
  calculateOEE,
  calculatePctMerma,
  calculateProduccionTeorica,
  exportToExcelCSV,
  formatInt,
  formatNumber,
  getCapacidadKgHora,
  getDaysAgoLocalISO,
  getTodayLocalISO,
  isoToLocalTimeHHMM,
  round2,
} from '../lib/oee';
import { isSupabaseConfigured } from '../lib/supabase';
import type {
  CatalogosState,
  EventoParada,
  MovimientoPT,
  ProduccionDiaria,
  ProduccionMaquina,
  RegistroConsumible,
  UserSession,
} from '../types/database';

interface InformesScreenProps {
  catalogos: CatalogosState;
  userSession: UserSession;
  mostrarCostosConsumibles?: boolean;
}

interface GroupedSummaryRow {
  key: string;
  label: string;
  registros: number;
  consumoKg: number;
  mermaKg: number;
  produccionKg: number;
  rendimientoPct: number;
}

function buildGroupedSummary(
  rows: Array<{
    groupKey: string;
    groupLabel: string;
    consumoKg: number;
    mermaKg: number;
    produccionKg: number;
  }>
): GroupedSummaryRow[] {
  const map = new Map<string, GroupedSummaryRow>();

  for (const r of rows) {
    const existing = map.get(r.groupKey);
    if (existing) {
      existing.registros += 1;
      existing.consumoKg = round2(existing.consumoKg + r.consumoKg);
      existing.mermaKg = round2(existing.mermaKg + r.mermaKg);
      existing.produccionKg = round2(existing.produccionKg + r.produccionKg);
    } else {
      map.set(r.groupKey, {
        key: r.groupKey,
        label: r.groupLabel,
        registros: 1,
        consumoKg: round2(r.consumoKg),
        mermaKg: round2(r.mermaKg),
        produccionKg: round2(r.produccionKg),
        rendimientoPct: 0,
      });
    }
  }

  return Array.from(map.values())
    .map((item) => {
      const rendimientoPct =
        item.consumoKg > 0
          ? round2(((item.consumoKg - item.mermaKg) / item.consumoKg) * 100)
          : 0;
      return { ...item, rendimientoPct };
    })
    .sort((a, b) => b.produccionKg - a.produccionKg);
}

export const InformesScreen: React.FC<InformesScreenProps> = ({
  catalogos,
  userSession,
  mostrarCostosConsumibles = false,
}) => {
  const [fechaInicio, setFechaInicio] = useState<string>(() => getDaysAgoLocalISO(7));
  const [fechaFin, setFechaFin] = useState<string>(getTodayLocalISO);
  const [linea, setLinea] = useState<string>('all');
  const [equipo, setEquipo] = useState<string>('all');
  const [codigoProducto, setCodigoProducto] = useState<string>('all');
  const [proveedor, setProveedor] = useState<string>('all');
  const [turno, setTurno] = useState<string>('all');

  const [loading, setLoading] = useState<boolean>(false);
  const [exportingPdf, setExportingPdf] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [rowsMaquina, setRowsMaquina] = useState<ProduccionMaquina[]>([]);
  const [rowsDiaria, setRowsDiaria] = useState<ProduccionDiaria[]>([]);
  const [rowsParadas, setRowsParadas] = useState<EventoParada[]>([]);
  const [rowsConsumibles, setRowsConsumibles] = useState<RegistroConsumible[]>([]);
  const [rowsMovimientosPT, setRowsMovimientosPT] = useState<MovimientoPT[]>([]);

  const proveedores = useMemo(() => {
    const set = new Set<string>();
    catalogos.materiales.forEach((m) => {
      if (m.proveedor && m.proveedor.trim()) {
        set.add(m.proveedor.trim());
      }
    });
    return Array.from(set).sort();
  }, [catalogos.materiales]);

  const equipoMap = useMemo(() => {
    const map = new Map<string, (typeof catalogos.equipos)[number]>();
    catalogos.equipos.forEach((e) => map.set(e.codigo, e));
    return map;
  }, [catalogos.equipos]);

  const lineaMap = useMemo(() => {
    const map = new Map<string, string>();
    catalogos.lineas.forEach((l) => {
      map.set(l.codigo, l.nombre);
      map.set(l.nombre, l.nombre);
    });
    return map;
  }, [catalogos.lineas]);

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

  const productoMap = useMemo(() => {
    const map = new Map<string, (typeof catalogos.productos)[number]>();
    catalogos.productos.forEach((p) => map.set(p.codigo, p));
    return map;
  }, [catalogos.productos]);

  const runQuery = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchReportData({
        fechaInicio,
        fechaFin,
        linea,
        equipo,
        codigoProducto,
        proveedor,
        turno,
      });
      setRowsMaquina(res.produccionMaquina);
      setRowsDiaria(res.produccionDiaria);
      setRowsParadas(res.eventosParada);
      setRowsConsumibles(res.registroConsumibles);
      setRowsMovimientosPT(res.movimientosPT);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al consultar informes.');
    } finally {
      setLoading(false);
    }
  }, [fechaInicio, fechaFin, linea, equipo, codigoProducto, proveedor, turno]);

  useEffect(() => {
    runQuery();
  }, [runQuery]);

  const enrichedRows = useMemo(() => {
    return rowsMaquina.map((r) => {
      const eq = equipoMap.get(r.equipo);
      const prod = productoMap.get(r.codigo_producto);
      const pqFardo = Number(prod?.paquetes_por_fardo) || 0;
      const fardos =
        pqFardo > 0 ? Math.round((Number(r.paquetes) || 0) / pqFardo) : 0;

      const oeeCalc = calculateAllOEE({
        horasProgramadas: Number(r.horas_programadas) || 0,
        tiempoParada: Number(r.tiempo_parada) || 0,
        kgProduccionReal: Number(r.kg_produccion) || 0,
        fardosProduccion: fardos,
        capacidadKgHora: getCapacidadKgHora(eq),
      });

      return {
        ...r,
        fardos,
        ...oeeCalc,
        pctMerma: calculatePctMerma(
          Number(r.merma_material) || 0,
          Number(r.peso_material) || 0
        ),
      };
    });
  }, [rowsMaquina, equipoMap, productoMap]);

  const rangeTotals = useMemo(() => {
    const kgTotal = round2(
      enrichedRows.reduce((s, r) => s + (Number(r.kg_produccion) || 0), 0)
    );
    const fardosTotal = enrichedRows.reduce((s, r) => s + r.fardos, 0);
    const paquetesTotal = enrichedRows.reduce(
      (s, r) => s + (Number(r.paquetes) || 0),
      0
    );
    const consumoTotal = round2(
      enrichedRows.reduce((s, r) => s + (Number(r.peso_material) || 0), 0)
    );
    const mermaTotal = round2(
      enrichedRows.reduce((s, r) => s + (Number(r.merma_material) || 0), 0)
    );
    const pctMerma = calculatePctMerma(mermaTotal, consumoTotal);
    const oeeProm =
      enrichedRows.length > 0
        ? round2(
            enrichedRows.reduce((s, r) => s + r.oee, 0) / enrichedRows.length
          )
        : 0;

    return {
      kgTotal,
      fardosTotal,
      paquetesTotal,
      consumoTotal,
      mermaTotal,
      pctMerma,
      oeeProm,
    };
  }, [enrichedRows]);

  const summaryByMaquina = useMemo(
    () =>
      buildGroupedSummary(
        enrichedRows.map((r) => ({
          groupKey: r.equipo,
          groupLabel: r.equipo,
          consumoKg: Number(r.peso_material) || 0,
          mermaKg: Number(r.merma_material) || 0,
          produccionKg: Number(r.kg_produccion) || 0,
        }))
      ),
    [enrichedRows]
  );

  const summaryByProducto = useMemo(
    () =>
      buildGroupedSummary(
        enrichedRows.map((r) => ({
          groupKey: r.codigo_producto,
          groupLabel:
            r.presentacion ||
            productoMap.get(r.codigo_producto)?.presentacion ||
            r.codigo_producto,
          consumoKg: Number(r.peso_material) || 0,
          mermaKg: Number(r.merma_material) || 0,
          produccionKg: Number(r.kg_produccion) || 0,
        }))
      ),
    [enrichedRows, productoMap]
  );

  const summaryByProveedor = useMemo(
    () =>
      buildGroupedSummary(
        enrichedRows.map((r) => {
          const prov = r.proveedor?.trim() || 'Sin Proveedor';
          return {
            groupKey: prov,
            groupLabel: prov,
            consumoKg: Number(r.peso_material) || 0,
            mermaKg: Number(r.merma_material) || 0,
            produccionKg: Number(r.kg_produccion) || 0,
          };
        })
      ),
    [enrichedRows]
  );

  const supplierMachineSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        equipo: string;
        linea: string;
        proveedor: string;
        materiales: Set<string>;
        registros: number;
        produccionKg: number;
        horasEfectivas: number;
        consumoKg: number;
        mermaKg: number;
        oeeSum: number;
      }
    >();

    for (const r of enrichedRows) {
      const prov = r.proveedor?.trim() || 'Sin Proveedor';
      const key = `${r.equipo}__${prov}`;
      const existing = map.get(key);
      const matCode = (r.codigo_material || '').trim();
      const prodKg = Number(r.kg_produccion) || 0;
      const consKg = Number(r.peso_material) || 0;
      const mermaKg = Number(r.merma_material) || 0;

      if (existing) {
        existing.registros += 1;
        existing.produccionKg = round2(existing.produccionKg + prodKg);
        existing.horasEfectivas = round2(
          existing.horasEfectivas + r.horasEfectivas
        );
        existing.consumoKg = round2(existing.consumoKg + consKg);
        existing.mermaKg = round2(existing.mermaKg + mermaKg);
        existing.oeeSum += r.oee;
        if (matCode) existing.materiales.add(matCode);
      } else {
        map.set(key, {
          key,
          equipo: r.equipo,
          linea: lineaMap.get(r.linea) || r.linea,
          proveedor: prov,
          materiales: new Set(matCode ? [matCode] : []),
          registros: 1,
          produccionKg: round2(prodKg),
          horasEfectivas: round2(r.horasEfectivas),
          consumoKg: round2(consKg),
          mermaKg: round2(mermaKg),
          oeeSum: r.oee,
        });
      }
    }

    return Array.from(map.values())
      .map((item) => {
        const kgHora = calculateKgHora(item.produccionKg, item.horasEfectivas);
        const pctMerma = calculatePctMerma(item.mermaKg, item.consumoKg);
        const rendimientoPct =
          item.consumoKg > 0
            ? round2(((item.consumoKg - item.mermaKg) / item.consumoKg) * 100)
            : 0;
        const oeeProm =
          item.registros > 0 ? round2(item.oeeSum / item.registros) : 0;

        return {
          key: item.key,
          equipo: item.equipo,
          linea: item.linea,
          proveedor: item.proveedor,
          materialesLabel:
            Array.from(item.materiales).join(', ') || 'Sin código',
          registros: item.registros,
          produccionKg: item.produccionKg,
          horasEfectivas: item.horasEfectivas,
          kgHora,
          consumoKg: item.consumoKg,
          mermaKg: item.mermaKg,
          pctMerma,
          rendimientoPct,
          oeeProm,
        };
      })
      .sort(
        (a, b) =>
          a.equipo.localeCompare(b.equipo, undefined, { numeric: true }) ||
          b.pctMerma - a.pctMerma
      );
  }, [enrichedRows, lineaMap]);

  const maxSupplierMachineKgHora = useMemo(
    () =>
      Math.max(
        1,
        ...supplierMachineSummary.map((item) => item.kgHora || 0)
      ),
    [supplierMachineSummary]
  );

  const maxSupplierMachineMerma = useMemo(
    () =>
      Math.max(
        1,
        ...supplierMachineSummary.map((item) => item.pctMerma || 0)
      ),
    [supplierMachineSummary]
  );

  const handleExportCSV = () => {
    const headers = [
      'Fecha',
      'Turno',
      'Línea',
      'Máquina',
      'Código Producto',
      'Presentación',
      'Material',
      'Proveedor',
      'Paquetes',
      'Fardos',
      'Producción (Kg)',
      'Consumo (Kg)',
      'Merma (Kg)',
      '% Merma',
      'Hrs Efectivas',
      'Kg/Hora',
      'Disponibilidad %',
      'Eficiencia %',
      'OEE %',
    ];

    const dataRows = enrichedRows.map((r) => [
      r.fecha,
      r.turno,
      lineaMap.get(r.linea) || r.linea,
      r.equipo,
      r.codigo_producto,
      r.presentacion || productoMap.get(r.codigo_producto)?.presentacion || '',
      r.codigo_material || '',
      r.proveedor || 'Sin Proveedor',
      r.paquetes,
      r.fardos,
      r.kg_produccion,
      r.peso_material,
      r.merma_material,
      r.pctMerma,
      r.horasEfectivas,
      r.kgHora,
      r.disponibilidad,
      r.eficiencia,
      r.oee,
    ]);

    exportToExcelCSV(
      `informe_empaque_${fechaInicio}_a_${fechaFin}.csv`,
      headers,
      dataRows
    );
  };

  const handleExportPDF = async () => {
    setExportingPdf(true);
    try {
      const { generateExecutivePdfReport } = await import('../lib/pdfReport');
      const useDiaria =
        rowsDiaria.length > 0 && equipo === 'all' && proveedor === 'all';

      const kgTotales = useDiaria
        ? round2(rowsDiaria.reduce((s, r) => s + (Number(r.kg_produccion) || 0), 0))
        : rangeTotals.kgTotal;
      const fardosTotales = useDiaria
        ? rowsDiaria.reduce((s, r) => s + (Number(r.fardos_produccion) || 0), 0)
        : rangeTotals.fardosTotal;

      const hrsProgDiaria = round2(
        rowsDiaria.reduce((s, r) => s + (Number(r.horas_programadas) || 0), 0)
      );
      const hrsEfecDiaria = round2(
        rowsDiaria.reduce((s, r) => s + (Number(r.horas_efectivas_linea) || 0), 0)
      );

      const hrsProgMaq = round2(
        enrichedRows.reduce((s, r) => s + (Number(r.horas_programadas) || 0), 0)
      );
      const hrsEfecMaq = round2(
        enrichedRows.reduce((s, r) => s + r.horasEfectivas, 0)
      );

      const horasProgramadas = useDiaria ? hrsProgDiaria : hrsProgMaq;
      const horasEfectivas = useDiaria ? hrsEfecDiaria : hrsEfecMaq;

      const paradaEventos = round2(
        rowsParadas.reduce((s, ev) => s + (Number(ev.tiempo_parada_horas) || 0), 0)
      );
      const paradaDiaria = round2(
        rowsDiaria.reduce((s, r) => s + (Number(r.tiempo_parada_linea) || 0), 0)
      );
      const tiempoParadaTotal =
        paradaEventos > 0 ? paradaEventos : paradaDiaria;

      const disponibilidad = calculateDisponibilidad(
        horasEfectivas,
        horasProgramadas
      );

      const prodTeorica = useDiaria
        ? rowsDiaria.reduce((s, r) => {
            const cap = lineaCapacidadMap.get(r.linea) || 0;
            return (
              s +
              calculateProduccionTeorica(
                Number(r.horas_efectivas_linea) || 0,
                cap
              )
            );
          }, 0)
        : enrichedRows.reduce((s, r) => {
            const cap = getCapacidadKgHora(equipoMap.get(r.equipo));
            return s + calculateProduccionTeorica(r.horasEfectivas, cap);
          }, 0);

      const eficiencia = calculateEficiencia(kgTotales, prodTeorica);
      const oeeGlobal = calculateOEE(disponibilidad, eficiencia);

      // Rendimiento por Línea
      const lineKeys = Array.from(
        new Set([
          ...catalogos.lineas.map((l) => l.codigo),
          ...rowsDiaria.map((r) => r.linea),
        ])
      );
      const linePerformance = lineKeys
        .map((code) => {
          const lineObj = catalogos.lineas.find(
            (l) => l.codigo === code || l.nombre === code
          );
          const matchLine = (val: string) =>
            val === code || (lineObj ? val === lineObj.nombre || val === lineObj.codigo : false);

          const lRows = rowsDiaria.filter((r) => matchLine(r.linea));
          const lEvs = rowsParadas.filter((ev) => matchLine(ev.linea));
          if (lRows.length === 0 && lEvs.length === 0) return null;

          const kg = round2(lRows.reduce((s, r) => s + (Number(r.kg_produccion) || 0), 0));
          const fardos = lRows.reduce((s, r) => s + (Number(r.fardos_produccion) || 0), 0);
          const hrsProg = round2(lRows.reduce((s, r) => s + (Number(r.horas_programadas) || 0), 0));
          const hrsEff = round2(lRows.reduce((s, r) => s + (Number(r.horas_efectivas_linea) || 0), 0));
          const paradaEv = round2(lEvs.reduce((s, ev) => s + (Number(ev.tiempo_parada_horas) || 0), 0));
          const paradaRow = round2(lRows.reduce((s, r) => s + (Number(r.tiempo_parada_linea) || 0), 0));
          const parada = paradaEv > 0 ? paradaEv : paradaRow;
          const cap =
            lineaCapacidadMap.get(code) ||
            (lineObj ? lineaCapacidadMap.get(lineObj.nombre) : 0) ||
            0;
          const disp = calculateDisponibilidad(hrsEff, hrsProg);
          const efic = calculateEficiencia(kg, calculateProduccionTeorica(hrsEff, cap));
          const oee = calculateOEE(disp, efic);

          return {
            linea: lineaMap.get(code) || code,
            registros: lRows.length,
            kg,
            fardos,
            hrsEfectivas: hrsEff,
            paradaHoras: parada,
            kgHora: calculateKgHora(kg, hrsEff),
            disponibilidad: disp,
            eficiencia: efic,
            oee,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      // Rendimiento por Máquina
      const maqCodes = Array.from(new Set(enrichedRows.map((r) => r.equipo)));
      const machinePerformance = maqCodes.map((eqCode) => {
        const mRows = enrichedRows.filter((r) => r.equipo === eqCode);
        const mEvs = rowsParadas.filter((ev) => ev.equipo === eqCode);
        const eqObj = equipoMap.get(eqCode);

        const paquetes = mRows.reduce((s, r) => s + (Number(r.paquetes) || 0), 0);
        const kg = round2(mRows.reduce((s, r) => s + (Number(r.kg_produccion) || 0), 0));
        const consumoKg = round2(mRows.reduce((s, r) => s + (Number(r.peso_material) || 0), 0));
        const mermaKg = round2(mRows.reduce((s, r) => s + (Number(r.merma_material) || 0), 0));
        const hrsProg = round2(mRows.reduce((s, r) => s + (Number(r.horas_programadas) || 0), 0));
        const paradaRow = round2(mRows.reduce((s, r) => s + (Number(r.tiempo_parada) || 0), 0));
        const paradaEv = round2(mEvs.reduce((s, ev) => s + (Number(ev.tiempo_parada_horas) || 0), 0));
        const parada = paradaEv > 0 ? paradaEv : paradaRow;
        const hrsEff = calculateHorasEfectivas(hrsProg, paradaRow);
        const disp = calculateDisponibilidad(hrsEff, hrsProg);
        const efic = calculateEficiencia(
          kg,
          calculateProduccionTeorica(hrsEff, getCapacidadKgHora(eqObj))
        );
        const oee = calculateOEE(disp, efic);

        const firstLine = mRows[0]?.linea || eqObj?.linea || '';
        return {
          maquina: eqCode,
          linea: lineaMap.get(firstLine) || firstLine,
          paquetes,
          kg,
          consumoKg,
          mermaKg,
          hrsEfectivas: hrsEff,
          paradaHoras: parada,
          disponibilidad: disp,
          eficiencia: efic,
          oee,
        };
      });

      // Proveedores
      const supplierSummary = summaryByProveedor.map((s) => ({
        proveedor: s.label,
        registros: s.registros,
        consumoKg: s.consumoKg,
        mermaKg: s.mermaKg,
        pctMerma: calculatePctMerma(s.mermaKg, s.consumoKg),
        produccionKg: s.produccionKg,
        rendimientoPct: s.rendimientoPct,
      }));

      // 4. Consumibles por Máquina
      const consumibleCatalogoMap = new Map<
        string,
        (typeof catalogos.consumibles)[number]
      >();
      catalogos.consumibles.forEach((c) => consumibleCatalogoMap.set(c.codigo, c));

      const consMap = new Map<
        string,
        {
          equipo: string;
          linea: string;
          eventos: number;
          roturas: number;
          cantidadTotal: number;
          costoTotal: number;
          descs: Set<string>;
        }
      >();

      for (const rc of rowsConsumibles) {
        const cat = consumibleCatalogoMap.get(rc.codigo_consumible);
        const qty = Number(rc.cantidad) || 0;
        const cost = round2(qty * (Number(cat?.costo_unitario) || 0));
        const isRotura = (rc.motivo_cambio || '').toLowerCase().includes('rotura');
        const desc = cat?.descripcion || rc.codigo_consumible;
        const existing = consMap.get(rc.equipo);
        if (existing) {
          existing.eventos += 1;
          existing.roturas += isRotura ? 1 : 0;
          existing.cantidadTotal = round2(existing.cantidadTotal + qty);
          existing.costoTotal = round2(existing.costoTotal + cost);
          existing.descs.add(desc);
        } else {
          consMap.set(rc.equipo, {
            equipo: rc.equipo,
            linea: lineaMap.get(rc.linea) || rc.linea,
            eventos: 1,
            roturas: isRotura ? 1 : 0,
            cantidadTotal: round2(qty),
            costoTotal: cost,
            descs: new Set([desc]),
          });
        }
      }

      const consumablesByMachine = Array.from(consMap.values())
        .map((c) => ({
          equipo: c.equipo,
          linea: c.linea,
          eventos: c.eventos,
          roturas: c.roturas,
          cantidadTotal: c.cantidadTotal,
          costoTotal: c.costoTotal,
          principales: Array.from(c.descs).slice(0, 3).join(', '),
        }))
        .sort((a, b) => b.costoTotal - a.costoTotal);

      // 5. Paradas / Fallas del período
      const downtimeRows = rowsParadas.map((ev) => ({
        codigo: ev.codigo_evento,
        fecha: ev.fecha,
        turno: ev.turno,
        linea: lineaMap.get(ev.linea) || ev.linea,
        equipo: ev.equipo,
        tipoEvento: ev.tipo_evento,
        tipoFalla: ev.tipo_falla,
        causa: ev.causa || '—',
        inicio: isoToLocalTimeHHMM(ev.hora_parada) || '—',
        fin: isoToLocalTimeHHMM(ev.hora_operativa) || '—',
        duracionHoras: Number(ev.tiempo_parada_horas) || 0,
        estado: ev.estado,
      }));

      // 6. Movimientos de Inventario PT
      const inventoryMovements = rowsMovimientosPT.map((m) => ({
        fecha: m.fecha,
        codigo: m.codigo_movimiento,
        tipo: m.tipo_movimiento,
        producto:
          m.presentacion ||
          productoMap.get(m.codigo_producto)?.presentacion ||
          m.codigo_producto,
        fardos: Number(m.cantidad_fardos) || 0,
        kg: Number(m.cantidad_kg) || 0,
        destinoRef: m.cliente_destino || '—',
        documento: m.documento_referencia || '—',
        responsable: m.responsable || '—',
      }));

      const turnoTexto = turno === 'all' ? 'Todos' : turno;
      const lineaTexto =
        linea === 'all' ? 'Todas' : lineaMap.get(linea) || linea;

      const filtrosTexto = [
        `Máquina: ${equipo === 'all' ? 'Todas' : equipo}`,
        `Producto: ${
          codigoProducto === 'all'
            ? 'Todos'
            : productoMap.get(codigoProducto)?.presentacion || codigoProducto
        }`,
        `Proveedor: ${proveedor === 'all' ? 'Todos' : proveedor}`,
      ].join(' · ');

      generateExecutivePdfReport({
        fechaInicio,
        fechaFin,
        turnoFiltro: turnoTexto,
        lineaFiltro: lineaTexto,
        filtrosAplicados: filtrosTexto,
        emitidoPor: `${userSession.nombre_completo} (${userSession.rol})`,
        mostrarCostos: mostrarCostosConsumibles,
        kpis: {
          kgTotales,
          fardosTotales,
          oeeGlobal,
          disponibilidad,
          eficiencia,
          horasEfectivas,
          tiempoParadaTotal,
          pctMerma: rangeTotals.pctMerma,
        },
        linePerformance,
        machinePerformance,
        supplierSummary,
        consumablesByMachine,
        downtimeRows,
        inventoryMovements,
      });
    } finally {
      setExportingPdf(false);
    }
  };

  const renderSummaryTable = (
    title: string,
    colHeader: string,
    rows: GroupedSummaryRow[]
  ) => (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <span className="font-mono text-xs text-slate-500">{rows.length}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
            <tr>
              <th className="px-3.5 py-2.5 font-semibold">{colHeader}</th>
              <th className="px-3.5 py-2.5 font-semibold text-right">Consumo Kg</th>
              <th className="px-3.5 py-2.5 font-semibold text-right">Merma Kg</th>
              <th className="px-3.5 py-2.5 font-semibold text-right">Prod. Kg</th>
              <th className="px-3.5 py-2.5 font-semibold text-right">Rend. %</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3.5 py-6 text-center text-slate-400">
                  Sin datos para el rango
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.key} className="hover:bg-slate-50/80">
                  <td className="px-3.5 py-2 font-semibold text-slate-900">
                    {r.label}
                  </td>
                  <td className="px-3.5 py-2 text-right font-mono tabular-nums text-slate-700">
                    {formatNumber(r.consumoKg, 1)}
                  </td>
                  <td className="px-3.5 py-2 text-right font-mono tabular-nums text-amber-700">
                    {formatNumber(r.mermaKg, 1)}
                  </td>
                  <td className="px-3.5 py-2 text-right font-mono tabular-nums text-slate-900 font-semibold">
                    {formatNumber(r.produccionKg, 1)}
                  </td>
                  <td className="px-3.5 py-2 text-right font-mono tabular-nums font-bold text-emerald-700">
                    {formatNumber(r.rendimientoPct, 1)}%
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );

  const hasExportableData =
    enrichedRows.length > 0 ||
    rowsDiaria.length > 0 ||
    rowsParadas.length > 0 ||
    rowsConsumibles.length > 0 ||
    rowsMovimientosPT.length > 0;

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-blue-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Filtros de Consulta por Rango de Fechas
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportPDF}
              disabled={loading || exportingPdf || !hasExportableData}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              <FileText className="h-4 w-4 text-blue-400" />
              <span>
                {exportingPdf ? 'Generando PDF...' : 'Descargar Informe PDF'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleExportCSV}
              disabled={enrichedRows.length === 0}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>Exportar Excel / CSV</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">
              Fecha Inicio
            </span>
            <input
              type="date"
              value={fechaInicio}
              onChange={(e) => setFechaInicio(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">
              Fecha Fin
            </span>
            <input
              type="date"
              value={fechaFin}
              onChange={(e) => setFechaFin(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">
              Línea
            </span>
            <select
              value={linea}
              onChange={(e) => setLinea(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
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
              Máquina
            </span>
            <select
              value={equipo}
              onChange={(e) => setEquipo(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="all">Todas las máquinas</option>
              {catalogos.equipos.map((e) => (
                <option key={e.codigo} value={e.codigo}>
                  {e.codigo}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">
              Producto
            </span>
            <select
              value={codigoProducto}
              onChange={(e) => setCodigoProducto(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="all">Todos los productos</option>
              {catalogos.productos.map((p) => (
                <option key={p.codigo} value={p.codigo}>
                  {p.presentacion} ({p.codigo})
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">
              Proveedor
            </span>
            <select
              value={proveedor}
              onChange={(e) => setProveedor(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="all">Todos los proveedores</option>
              {proveedores.map((prov) => (
                <option key={prov} value={prov}>
                  {prov}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">
              Turno
            </span>
            <select
              value={turno}
              onChange={(e) => setTurno(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="all">Todos los turnos</option>
              {catalogos.turnos.map((t) => (
                <option key={t.codigo} value={t.nombre || t.codigo}>
                  {t.nombre}
                </option>
              ))}
            </select>
          </label>

          <div className="flex items-end">
            <button
              type="button"
              onClick={runQuery}
              disabled={loading}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Search className="h-4 w-4" />
              <span>{loading ? 'Consultando...' : 'Consultar'}</span>
            </button>
          </div>
        </div>

        {error && <p className="text-xs font-medium text-red-700">{error}</p>}
      </section>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <span className="text-xs text-slate-500">Producción Total</span>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
            {formatNumber(rangeTotals.kgTotal, 1)} kg
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <span className="text-xs text-slate-500">Fardos Totales</span>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
            {formatInt(rangeTotals.fardosTotal)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <span className="text-xs text-slate-500">Paquetes Totales</span>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
            {formatInt(rangeTotals.paquetesTotal)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <span className="text-xs text-slate-500">Consumo Material</span>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
            {formatNumber(rangeTotals.consumoTotal, 1)} kg
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <span className="text-xs text-slate-500">Merma Total</span>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-amber-700">
            {formatNumber(rangeTotals.mermaTotal, 1)} kg
          </div>
          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
            {formatNumber(rangeTotals.pctMerma, 2)}% del consumo
          </span>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <span className="text-xs text-slate-500">OEE Promedio</span>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-blue-700">
            {formatNumber(rangeTotals.oeeProm, 1)}%
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {renderSummaryTable('Resumen por Máquina', 'Máquina', summaryByMaquina)}
        {renderSummaryTable('Resumen por Producto', 'Producto', summaryByProducto)}
        {renderSummaryTable('Resumen por Proveedor', 'Proveedor', summaryByProveedor)}
      </section>

      {/* Rendimiento y Merma por Proveedor y Máquina */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-slate-200">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Rendimiento y Merma por Proveedor y Máquina
            </h3>
            <p className="text-xs text-slate-500">
              Comparativa cruzada para detectar si el material de un proveedor reduce la velocidad (Kg/h) o eleva la merma (%) en cada máquina
            </p>
          </div>
          <span className="font-mono text-xs text-slate-500">
            {supplierMachineSummary.length} combinaciones
          </span>
        </div>

        {supplierMachineSummary.length > 0 && (
          <div className="p-5 border-b border-slate-200 bg-slate-50/60 space-y-3">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
              <span>Comparativo Visual: Velocidad (Kg/h) vs Merma (%)</span>
              <div className="flex items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-2.5 rounded-xs bg-blue-600" />
                  Kg/h
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-2.5 rounded-xs bg-amber-500" />
                  Merma %
                </span>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {supplierMachineSummary.slice(0, 12).map((row) => {
                const speedPct = Math.min(
                  100,
                  Math.round((row.kgHora / maxSupplierMachineKgHora) * 100)
                );
                const mermaBarPct = Math.min(
                  100,
                  Math.round((row.pctMerma / maxSupplierMachineMerma) * 100)
                );
                return (
                  <div
                    key={`bar-${row.key}`}
                    className="rounded-lg border border-slate-200 bg-white p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-900">
                        {row.equipo} · {row.proveedor}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {row.linea} · OEE {formatNumber(row.oeeProm, 1)}%
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-[11px]">
                        <span className="w-14 text-slate-500">Kg/h</span>
                        <div className="flex-1 h-2 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full bg-blue-600"
                            style={{ width: `${Math.max(4, speedPct)}%` }}
                          />
                        </div>
                        <span className="w-16 text-right font-mono font-bold tabular-nums text-slate-900">
                          {formatNumber(row.kgHora, 1)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px]">
                        <span className="w-14 text-slate-500">Merma</span>
                        <div className="flex-1 h-2 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full bg-amber-500"
                            style={{ width: `${Math.max(3, mermaBarPct)}%` }}
                          />
                        </div>
                        <span className="w-16 text-right font-mono font-bold tabular-nums text-amber-700">
                          {formatNumber(row.pctMerma, 2)}%
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-3.5 py-3 font-semibold">Máquina</th>
                <th className="px-3.5 py-3 font-semibold">Línea</th>
                <th className="px-3.5 py-3 font-semibold">Proveedor</th>
                <th className="px-3.5 py-3 font-semibold">Material</th>
                <th className="px-3.5 py-3 font-semibold text-right">Reg.</th>
                <th className="px-3.5 py-3 font-semibold text-right">Prod. (Kg)</th>
                <th className="px-3.5 py-3 font-semibold text-right">Hrs Efec.</th>
                <th className="px-3.5 py-3 font-semibold text-right">Velocidad (Kg/h)</th>
                <th className="px-3.5 py-3 font-semibold text-right">Consumo (Kg)</th>
                <th className="px-3.5 py-3 font-semibold text-right">Merma (Kg)</th>
                <th className="px-3.5 py-3 font-semibold text-right">Merma (%)</th>
                <th className="px-3.5 py-3 font-semibold text-right">Rend. (%)</th>
                <th className="px-3.5 py-3 font-semibold text-right">OEE (%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {supplierMachineSummary.length === 0 ? (
                <tr>
                  <td colSpan={13} className="px-4 py-8 text-center text-slate-400">
                    Sin datos de proveedor por máquina en el período seleccionado.
                  </td>
                </tr>
              ) : (
                supplierMachineSummary.map((r) => (
                  <tr key={r.key} className="hover:bg-slate-50/80">
                    <td className="px-3.5 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                      {r.equipo}
                    </td>
                    <td className="px-3.5 py-2.5 text-slate-600 whitespace-nowrap">
                      {r.linea}
                    </td>
                    <td className="px-3.5 py-2.5 font-semibold text-blue-700 whitespace-nowrap">
                      {r.proveedor}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      {r.materialesLabel}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-slate-600">
                      {formatInt(r.registros)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatNumber(r.produccionKg, 1)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-slate-700">
                      {formatNumber(r.horasEfectivas, 2)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums font-bold text-slate-900">
                      {formatNumber(r.kgHora, 1)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-slate-700">
                      {formatNumber(r.consumoKg, 1)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-amber-700">
                      {formatNumber(r.mermaKg, 2)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums font-bold text-amber-700">
                      {formatNumber(r.pctMerma, 2)}%
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums font-bold text-emerald-700">
                      {formatNumber(r.rendimientoPct, 1)}%
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums font-bold text-blue-700">
                      {formatNumber(r.oeeProm, 1)}%
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <h3 className="text-base font-semibold text-slate-900">
            Resultados Detallados ({enrichedRows.length})
          </h3>
          <span className="font-mono text-xs text-slate-500">
            {fechaInicio} → {fechaFin}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 font-semibold">Fecha</th>
                <th className="px-4 py-3 font-semibold">Turno</th>
                <th className="px-4 py-3 font-semibold">Línea</th>
                <th className="px-4 py-3 font-semibold">Máquina</th>
                <th className="px-4 py-3 font-semibold">Producto</th>
                <th className="px-4 py-3 font-semibold">Proveedor</th>
                <th className="px-4 py-3 font-semibold text-right">Paquetes</th>
                <th className="px-4 py-3 font-semibold text-right">Prod. Kg</th>
                <th className="px-4 py-3 font-semibold text-right">Consumo Kg</th>
                <th className="px-4 py-3 font-semibold text-right">Merma Kg</th>
                <th className="px-4 py-3 font-semibold text-right">OEE %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {enrichedRows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-slate-500">
                    No se encontraron registros para los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                enrichedRows.map((r, idx) => (
                  <tr
                    key={String(r.id ?? `${r.fecha}-${r.equipo}-${idx}`)}
                    className="hover:bg-slate-50/80"
                  >
                    <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap text-slate-700">
                      {r.fecha}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-slate-700">
                      {r.turno}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-slate-700">
                      {lineaMap.get(r.linea) || r.linea}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap font-semibold text-slate-900">
                      {r.equipo}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-slate-800">
                      {r.presentacion ||
                        productoMap.get(r.codigo_producto)?.presentacion ||
                        r.codigo_producto}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">
                      {r.proveedor || '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-800">
                      {formatInt(r.paquetes)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatNumber(r.kg_produccion, 1)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                      {formatNumber(r.peso_material, 1)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-amber-700">
                      {formatNumber(r.merma_material, 2)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-blue-700">
                      {formatNumber(r.oee, 1)}%
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
