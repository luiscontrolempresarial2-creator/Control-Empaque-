import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatInt, formatNumber, round2 } from './oee';
import { getDisplayCompanyProfile } from './supabase';

function getReportCompanyHeader(): { name: string; desc: string } {
  const profile = getDisplayCompanyProfile();
  const rawName = (profile.nombreEmpresa || 'Planta Principal').trim();
  const rawDesc = (profile.descripcionEmpresa || '').trim();
  return {
    name: rawName.length > 42 ? `${rawName.slice(0, 39)}...` : rawName,
    desc: rawDesc.length > 48 ? `${rawDesc.slice(0, 45)}...` : rawDesc,
  };
}

export interface PdfExecutiveKpis {
  kgTotales: number;
  fardosTotales: number;
  oeeGlobal: number;
  disponibilidad: number;
  eficiencia: number;
  horasEfectivas: number;
  tiempoParadaTotal: number;
  pctMerma: number;
}

export interface PdfLinePerformanceRow {
  linea: string;
  registros: number;
  kg: number;
  fardos: number;
  hrsEfectivas: number;
  paradaHoras: number;
  kgHora: number;
  disponibilidad: number;
  eficiencia: number;
  oee: number;
}

export interface PdfMachinePerformanceRow {
  maquina: string;
  linea: string;
  paquetes: number;
  kg: number;
  consumoKg: number;
  mermaKg: number;
  hrsEfectivas: number;
  paradaHoras: number;
  disponibilidad: number;
  eficiencia: number;
  oee: number;
}

export interface PdfSupplierRow {
  proveedor: string;
  registros: number;
  consumoKg: number;
  mermaKg: number;
  pctMerma: number;
  produccionKg: number;
  rendimientoPct: number;
}

export interface PdfConsumibleMachineRow {
  equipo: string;
  linea: string;
  eventos: number;
  roturas: number;
  cantidadTotal: number;
  costoTotal: number;
  principales: string;
}

export interface PdfDowntimeRow {
  codigo: string;
  fecha: string;
  turno: string;
  linea: string;
  equipo: string;
  tipoEvento: string;
  tipoFalla: string;
  causa: string;
  inicio: string;
  fin: string;
  duracionHoras: number;
  estado: string;
}

export interface PdfInventoryMovementRow {
  fecha: string;
  codigo: string;
  tipo: string;
  producto: string;
  fardos: number;
  kg: number;
  destinoRef: string;
  documento: string;
  responsable: string;
}

export interface GenerateExecutivePdfInput {
  fechaInicio: string;
  fechaFin: string;
  turnoFiltro: string;
  lineaFiltro: string;
  filtrosAplicados: string;
  emitidoPor: string;
  mostrarCostos?: boolean;
  kpis: PdfExecutiveKpis;
  linePerformance: PdfLinePerformanceRow[];
  machinePerformance: PdfMachinePerformanceRow[];
  supplierSummary: PdfSupplierRow[];
  consumablesByMachine: PdfConsumibleMachineRow[];
  downtimeRows: PdfDowntimeRow[];
  inventoryMovements: PdfInventoryMovementRow[];
}

type JsPdfWithAutoTable = jsPDF & {
  lastAutoTable?: { finalY: number };
};

const NAVY: [number, number, number] = [30, 41, 59]; // #1E293B
const BLUE: [number, number, number] = [37, 99, 235]; // #2563EB
const EMERALD: [number, number, number] = [5, 150, 105]; // #059669
const ZEBRA: [number, number, number] = [248, 250, 252];
const TOTAL_BG: [number, number, number] = [226, 232, 240];

function getLastY(doc: JsPdfWithAutoTable, fallback: number): number {
  return doc.lastAutoTable?.finalY ?? fallback;
}

function getOeeRgb(val: number): [number, number, number] {
  if (val >= 80) return EMERALD;
  if (val >= 60) return [217, 119, 6];
  return [220, 38, 38];
}

export function generateExecutivePdfReport(input: GenerateExecutivePdfInput) {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  // 1. Encabezado Corporativo (#1E293B + acento Azul/Esmeralda)
  doc.setFillColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.roundedRect(margin, 10, contentWidth, 26, 2, 2, 'F');
  doc.setFillColor(BLUE[0], BLUE[1], BLUE[2]);
  doc.rect(margin, 10, 3.5, 26, 'F');
  doc.setFillColor(EMERALD[0], EMERALD[1], EMERALD[2]);
  doc.rect(margin + 3.5, 10, 1.5, 26, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text(
    'REPORTE OPERATIVO DE PRODUCCIÓN Y EFICIENCIA (OEE)',
    margin + 9,
    18.5
  );

  const companyHeader = getReportCompanyHeader();
  doc.setFontSize(9.5);
  doc.setTextColor(147, 197, 253);
  doc.text(companyHeader.name.toUpperCase(), pageWidth - margin - 6, 17.5, {
    align: 'right',
  });
  if (companyHeader.desc) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(203, 213, 225);
    doc.text(companyHeader.desc, pageWidth - margin - 6, 22, {
      align: 'right',
    });
  }

  const issuedAt = new Date().toLocaleString('es-ES', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(226, 232, 240);
  doc.text(
    `Rango: ${input.fechaInicio} al ${input.fechaFin}   |   Turno: ${input.turnoFiltro}   |   Línea: ${input.lineaFiltro}`,
    margin + 9,
    25.2
  );

  doc.setFontSize(7.8);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Generado: ${issuedAt}   |   Emitido por: ${input.emitidoPor}   |   Filtros: ${input.filtrosAplicados}`,
    margin + 9,
    31.2
  );

  // 2. Cuadrícula de 8 KPI Cards (2 filas × 4 columnas)
  let currentY = 42;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.text('INDICADORES CLAVE DEL PERÍODO', margin, currentY);
  currentY += 3;

  const kpiCards: {
    label: string;
    value: string;
    accent: [number, number, number];
  }[] = [
    {
      label: 'Producción Total (Kg)',
      value: `${formatNumber(input.kpis.kgTotales, 1)} kg`,
      accent: BLUE,
    },
    {
      label: 'Fardos Totales',
      value: formatInt(input.kpis.fardosTotales),
      accent: NAVY,
    },
    {
      label: 'OEE Global (%)',
      value: `${formatNumber(input.kpis.oeeGlobal, 1)}%`,
      accent: getOeeRgb(input.kpis.oeeGlobal),
    },
    {
      label: 'Disponibilidad (%)',
      value: `${formatNumber(input.kpis.disponibilidad, 1)}%`,
      accent: getOeeRgb(input.kpis.disponibilidad),
    },
    {
      label: 'Eficiencia (%)',
      value: `${formatNumber(input.kpis.eficiencia, 1)}%`,
      accent: getOeeRgb(input.kpis.eficiencia),
    },
    {
      label: 'Horas Efectivas',
      value: `${formatNumber(input.kpis.horasEfectivas, 2)} h`,
      accent: EMERALD,
    },
    {
      label: 'Tiempo de Parada',
      value: `${formatNumber(input.kpis.tiempoParadaTotal, 2)} h`,
      accent: input.kpis.tiempoParadaTotal > 0 ? [217, 119, 6] : NAVY,
    },
    {
      label: 'Porcentaje Merma (%)',
      value: `${formatNumber(input.kpis.pctMerma, 2)}%`,
      accent: input.kpis.pctMerma > 3 ? [217, 119, 6] : EMERALD,
    },
  ];

  const cols = 4;
  const gapX = 3.5;
  const gapY = 3;
  const cardWidth = (contentWidth - gapX * (cols - 1)) / cols;
  const cardHeight = 14.5;

  kpiCards.forEach((card, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = margin + col * (cardWidth + gapX);
    const y = currentY + row * (cardHeight + gapY);

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(x, y, cardWidth, cardHeight, 1.5, 1.5, 'FD');

    doc.setFillColor(card.accent[0], card.accent[1], card.accent[2]);
    doc.rect(x, y + 1.5, 1.8, cardHeight - 3, 'F');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(card.label, x + 4.5, y + 5.2);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(card.accent[0], card.accent[1], card.accent[2]);
    doc.text(card.value, x + 4.5, y + 11.4);
  });

  currentY += cardHeight * 2 + gapY + 8;

  const addSectionTitle = (title: string) => {
    if (currentY > pageHeight - 34) {
      doc.addPage();
      currentY = 16;
    }
    doc.setFillColor(NAVY[0], NAVY[1], NAVY[2]);
    doc.rect(margin, currentY - 3.2, 2.2, 4.2, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
    doc.text(title, margin + 4.2, currentY);
    currentY += 3;
  };

  // ============================================================================
  // SECCIÓN 1: RENDIMIENTO POR LÍNEA
  // ============================================================================
  addSectionTitle('1. RENDIMIENTO POR LÍNEA');
  const lineKgTotal = round2(input.linePerformance.reduce((s, r) => s + r.kg, 0));
  const lineFardosTotal = input.linePerformance.reduce((s, r) => s + r.fardos, 0);
  const lineHrsTotal = round2(
    input.linePerformance.reduce((s, r) => s + r.hrsEfectivas, 0)
  );
  const lineParadaTotal = round2(
    input.linePerformance.reduce((s, r) => s + r.paradaHoras, 0)
  );
  const lineRegTotal = input.linePerformance.reduce((s, r) => s + r.registros, 0);

  autoTable(doc, {
    startY: currentY,
    margin: { left: margin, right: margin, bottom: 20 },
    theme: 'grid',
    headStyles: {
      fillColor: NAVY,
      textColor: [255, 255, 255],
      fontSize: 7.5,
      fontStyle: 'bold',
      cellPadding: 2.2,
    },
    bodyStyles: {
      fontSize: 7.5,
      textColor: [30, 41, 59],
      cellPadding: 2,
    },
    footStyles: {
      fillColor: TOTAL_BG,
      textColor: NAVY,
      fontSize: 7.5,
      fontStyle: 'bold',
      cellPadding: 2.2,
    },
    alternateRowStyles: { fillColor: ZEBRA },
    head: [
      [
        'Línea',
        'Reg.',
        'Kg Prod.',
        'Fardos',
        'Hrs Efec.',
        'Parada (h)',
        'Kg/h',
        'Disp. %',
        'Efic. %',
        'OEE %',
      ],
    ],
    body:
      input.linePerformance.length > 0
        ? input.linePerformance.map((r) => [
            r.linea,
            formatInt(r.registros),
            formatNumber(r.kg, 1),
            formatInt(r.fardos),
            formatNumber(r.hrsEfectivas, 2),
            formatNumber(r.paradaHoras, 2),
            formatNumber(r.kgHora, 1),
            `${formatNumber(r.disponibilidad, 1)}%`,
            `${formatNumber(r.eficiencia, 1)}%`,
            `${formatNumber(r.oee, 1)}%`,
          ])
        : [['Sin registros de líneas para el período', '', '', '', '', '', '', '', '', '']],
    foot:
      input.linePerformance.length > 0
        ? [
            [
              'TOTAL',
              formatInt(lineRegTotal),
              formatNumber(lineKgTotal, 1),
              formatInt(lineFardosTotal),
              formatNumber(lineHrsTotal, 2),
              formatNumber(lineParadaTotal, 2),
              lineHrsTotal > 0 ? formatNumber(lineKgTotal / lineHrsTotal, 1) : '0.0',
              `${formatNumber(input.kpis.disponibilidad, 1)}%`,
              `${formatNumber(input.kpis.eficiencia, 1)}%`,
              `${formatNumber(input.kpis.oeeGlobal, 1)}%`,
            ],
          ]
        : undefined,
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right' },
      9: { halign: 'right', fontStyle: 'bold' },
    },
  });
  currentY = getLastY(doc, currentY) + 9;

  // ============================================================================
  // SECCIÓN 2: RENDIMIENTO POR MÁQUINA
  // ============================================================================
  addSectionTitle('2. RENDIMIENTO POR MÁQUINA');
  const maqPaqTotal = input.machinePerformance.reduce((s, r) => s + r.paquetes, 0);
  const maqKgTotal = round2(input.machinePerformance.reduce((s, r) => s + r.kg, 0));
  const maqConsTotal = round2(
    input.machinePerformance.reduce((s, r) => s + r.consumoKg, 0)
  );
  const maqMermaTotal = round2(
    input.machinePerformance.reduce((s, r) => s + r.mermaKg, 0)
  );
  const maqHrsTotal = round2(
    input.machinePerformance.reduce((s, r) => s + r.hrsEfectivas, 0)
  );
  const maqParadaTotal = round2(
    input.machinePerformance.reduce((s, r) => s + r.paradaHoras, 0)
  );

  autoTable(doc, {
    startY: currentY,
    margin: { left: margin, right: margin, bottom: 20 },
    theme: 'grid',
    headStyles: {
      fillColor: NAVY,
      textColor: [255, 255, 255],
      fontSize: 7.5,
      fontStyle: 'bold',
      cellPadding: 2.2,
    },
    bodyStyles: {
      fontSize: 7.3,
      textColor: [30, 41, 59],
      cellPadding: 2,
    },
    footStyles: {
      fillColor: TOTAL_BG,
      textColor: NAVY,
      fontSize: 7.3,
      fontStyle: 'bold',
      cellPadding: 2.2,
    },
    alternateRowStyles: { fillColor: ZEBRA },
    head: [
      [
        'Máquina',
        'Línea',
        'Paquetes',
        'Kg Prod.',
        'Consumo Kg',
        'Merma Kg',
        'Hrs Efec.',
        'Parada (h)',
        'Disp. %',
        'Efic. %',
        'OEE %',
      ],
    ],
    body:
      input.machinePerformance.length > 0
        ? input.machinePerformance.map((r) => [
            r.maquina,
            r.linea,
            formatInt(r.paquetes),
            formatNumber(r.kg, 1),
            formatNumber(r.consumoKg, 1),
            formatNumber(r.mermaKg, 2),
            formatNumber(r.hrsEfectivas, 2),
            formatNumber(r.paradaHoras, 2),
            `${formatNumber(r.disponibilidad, 1)}%`,
            `${formatNumber(r.eficiencia, 1)}%`,
            `${formatNumber(r.oee, 1)}%`,
          ])
        : [['Sin registros de máquinas para el período', '', '', '', '', '', '', '', '', '', '']],
    foot:
      input.machinePerformance.length > 0
        ? [
            [
              'TOTAL',
              '',
              formatInt(maqPaqTotal),
              formatNumber(maqKgTotal, 1),
              formatNumber(maqConsTotal, 1),
              formatNumber(maqMermaTotal, 2),
              formatNumber(maqHrsTotal, 2),
              formatNumber(maqParadaTotal, 2),
              '—',
              '—',
              '—',
            ],
          ]
        : undefined,
    columnStyles: {
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right' },
      9: { halign: 'right' },
      10: { halign: 'right', fontStyle: 'bold' },
    },
  });
  currentY = getLastY(doc, currentY) + 9;

  // ============================================================================
  // SECCIÓN 3: CONSUMO Y MERMA POR PROVEEDOR
  // ============================================================================
  addSectionTitle('3. CONSUMO Y MERMA POR PROVEEDOR');
  const supRegTotal = input.supplierSummary.reduce((s, r) => s + r.registros, 0);
  const supConsTotal = round2(
    input.supplierSummary.reduce((s, r) => s + r.consumoKg, 0)
  );
  const supMermaTotal = round2(
    input.supplierSummary.reduce((s, r) => s + r.mermaKg, 0)
  );
  const supProdTotal = round2(
    input.supplierSummary.reduce((s, r) => s + r.produccionKg, 0)
  );

  autoTable(doc, {
    startY: currentY,
    margin: { left: margin, right: margin, bottom: 20 },
    theme: 'grid',
    headStyles: {
      fillColor: NAVY,
      textColor: [255, 255, 255],
      fontSize: 7.5,
      fontStyle: 'bold',
      cellPadding: 2.2,
    },
    bodyStyles: {
      fontSize: 7.5,
      textColor: [30, 41, 59],
      cellPadding: 2,
    },
    footStyles: {
      fillColor: TOTAL_BG,
      textColor: NAVY,
      fontSize: 7.5,
      fontStyle: 'bold',
      cellPadding: 2.2,
    },
    alternateRowStyles: { fillColor: ZEBRA },
    head: [
      [
        'Proveedor',
        'Registros',
        'Consumo (Kg)',
        'Merma (Kg)',
        'Merma (%)',
        'Prod. Asociada (Kg)',
        'Rendimiento (%)',
      ],
    ],
    body:
      input.supplierSummary.length > 0
        ? input.supplierSummary.map((r) => [
            r.proveedor,
            formatInt(r.registros),
            formatNumber(r.consumoKg, 1),
            formatNumber(r.mermaKg, 2),
            `${formatNumber(r.pctMerma, 2)}%`,
            formatNumber(r.produccionKg, 1),
            `${formatNumber(r.rendimientoPct, 1)}%`,
          ])
        : [['Sin datos de proveedores para el período', '', '', '', '', '', '']],
    foot:
      input.supplierSummary.length > 0
        ? [
            [
              'TOTAL',
              formatInt(supRegTotal),
              formatNumber(supConsTotal, 1),
              formatNumber(supMermaTotal, 2),
              supConsTotal > 0
                ? `${formatNumber((supMermaTotal / supConsTotal) * 100, 2)}%`
                : '0.00%',
              formatNumber(supProdTotal, 1),
              supConsTotal > 0
                ? `${formatNumber(((supConsTotal - supMermaTotal) / supConsTotal) * 100, 1)}%`
                : '0.0%',
            ],
          ]
        : undefined,
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' },
    },
  });
  currentY = getLastY(doc, currentY) + 9;

  // ============================================================================
  // SECCIÓN 4: CONSUMIBLES POR MÁQUINA
  // ============================================================================
  addSectionTitle('4. CONSUMIBLES Y REPUESTOS POR MÁQUINA');
  const consEvTotal = input.consumablesByMachine.reduce((s, r) => s + r.eventos, 0);
  const consRotTotal = input.consumablesByMachine.reduce((s, r) => s + r.roturas, 0);
  const consQtyTotal = round2(
    input.consumablesByMachine.reduce((s, r) => s + r.cantidadTotal, 0)
  );
  const consCostTotal = round2(
    input.consumablesByMachine.reduce((s, r) => s + r.costoTotal, 0)
  );

  const showCosts = Boolean(input.mostrarCostos);
  autoTable(doc, {
    startY: currentY,
    margin: { left: margin, right: margin, bottom: 20 },
    theme: 'grid',
    headStyles: {
      fillColor: NAVY,
      textColor: [255, 255, 255],
      fontSize: 7.5,
      fontStyle: 'bold',
      cellPadding: 2.2,
    },
    bodyStyles: {
      fontSize: 7.3,
      textColor: [30, 41, 59],
      cellPadding: 2,
    },
    footStyles: {
      fillColor: TOTAL_BG,
      textColor: NAVY,
      fontSize: 7.3,
      fontStyle: 'bold',
      cellPadding: 2.2,
    },
    alternateRowStyles: { fillColor: ZEBRA },
    head: [
      showCosts
        ? [
            'Máquina',
            'Línea',
            'Cambios',
            'Por Rotura/Falla',
            'Cantidad Total',
            'Costo Est. ($)',
            'Repuestos Principales',
          ]
        : [
            'Máquina',
            'Línea',
            'Cambios',
            'Por Rotura/Falla',
            'Cantidad Total',
            'Repuestos Principales',
          ],
    ],
    body:
      input.consumablesByMachine.length > 0
        ? input.consumablesByMachine.map((r) =>
            showCosts
              ? [
                  r.equipo,
                  r.linea,
                  formatInt(r.eventos),
                  formatInt(r.roturas),
                  formatNumber(r.cantidadTotal, 1),
                  `$${formatNumber(r.costoTotal, 2)}`,
                  r.principales,
                ]
              : [
                  r.equipo,
                  r.linea,
                  formatInt(r.eventos),
                  formatInt(r.roturas),
                  formatNumber(r.cantidadTotal, 1),
                  r.principales,
                ]
          )
        : [
            showCosts
              ? ['Sin registros de consumibles para el período', '', '', '', '', '', '']
              : ['Sin registros de consumibles para el período', '', '', '', '', ''],
          ],
    foot:
      input.consumablesByMachine.length > 0
        ? [
            showCosts
              ? [
                  'TOTAL',
                  '',
                  formatInt(consEvTotal),
                  formatInt(consRotTotal),
                  formatNumber(consQtyTotal, 1),
                  `$${formatNumber(consCostTotal, 2)}`,
                  '',
                ]
              : [
                  'TOTAL',
                  '',
                  formatInt(consEvTotal),
                  formatInt(consRotTotal),
                  formatNumber(consQtyTotal, 1),
                  '',
                ],
          ]
        : undefined,
    columnStyles: {
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      ...(showCosts ? { 5: { halign: 'right', fontStyle: 'bold' } } : {}),
    },
  });
  currentY = getLastY(doc, currentY) + 9;

  // ============================================================================
  // SECCIÓN 5: RESUMEN DE PARADAS
  // ============================================================================
  addSectionTitle('5. RESUMEN DE PARADAS Y FALLAS DEL PERÍODO');
  const paradaHrsTotal = round2(
    input.downtimeRows.reduce((s, r) => s + r.duracionHoras, 0)
  );

  autoTable(doc, {
    startY: currentY,
    margin: { left: margin, right: margin, bottom: 20 },
    theme: 'grid',
    headStyles: {
      fillColor: NAVY,
      textColor: [255, 255, 255],
      fontSize: 7.2,
      fontStyle: 'bold',
      cellPadding: 2.2,
    },
    bodyStyles: {
      fontSize: 7,
      textColor: [30, 41, 59],
      cellPadding: 1.9,
    },
    footStyles: {
      fillColor: TOTAL_BG,
      textColor: NAVY,
      fontSize: 7.2,
      fontStyle: 'bold',
      cellPadding: 2.2,
    },
    alternateRowStyles: { fillColor: ZEBRA },
    head: [
      [
        'Código',
        'Fecha',
        'Turno',
        'Línea',
        'Equipo',
        'Tipo Evento',
        'Tipo Falla',
        'Causa',
        'Inicio',
        'Fin',
        'Tiempo (h)',
        'Estado',
      ],
    ],
    body:
      input.downtimeRows.length > 0
        ? input.downtimeRows.map((r) => [
            r.codigo,
            r.fecha,
            r.turno,
            r.linea,
            r.equipo,
            r.tipoEvento,
            r.tipoFalla,
            r.causa || '—',
            r.inicio,
            r.fin,
            formatNumber(r.duracionHoras, 2),
            r.estado,
          ])
        : [['Sin eventos de parada registrados en el período', '', '', '', '', '', '', '', '', '', '', '']],
    foot:
      input.downtimeRows.length > 0
        ? [
            [
              `TOTAL (${input.downtimeRows.length} eventos)`,
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              formatNumber(paradaHrsTotal, 2),
              '',
            ],
          ]
        : undefined,
    columnStyles: {
      8: { halign: 'right' },
      9: { halign: 'right' },
      10: { halign: 'right', fontStyle: 'bold' },
    },
  });
  currentY = getLastY(doc, currentY) + 9;

  // ============================================================================
  // SECCIÓN 6: MOVIMIENTO DE INVENTARIO PT
  // ============================================================================
  addSectionTitle('6. MOVIMIENTO DE INVENTARIO DE PRODUCTO TERMINADO (PT)');
  const invFardosTotal = input.inventoryMovements.reduce((s, r) => s + r.fardos, 0);
  const invKgTotal = round2(
    input.inventoryMovements.reduce((s, r) => s + r.kg, 0)
  );

  autoTable(doc, {
    startY: currentY,
    margin: { left: margin, right: margin, bottom: 20 },
    theme: 'grid',
    headStyles: {
      fillColor: NAVY,
      textColor: [255, 255, 255],
      fontSize: 7.2,
      fontStyle: 'bold',
      cellPadding: 2.2,
    },
    bodyStyles: {
      fontSize: 7,
      textColor: [30, 41, 59],
      cellPadding: 1.9,
    },
    footStyles: {
      fillColor: TOTAL_BG,
      textColor: NAVY,
      fontSize: 7.2,
      fontStyle: 'bold',
      cellPadding: 2.2,
    },
    alternateRowStyles: { fillColor: ZEBRA },
    head: [
      [
        'Fecha',
        'Código',
        'Tipo Movimiento',
        'Producto',
        'Fardos',
        'Kg',
        'Cliente / Origen',
        'Guía / Ref.',
        'Responsable',
      ],
    ],
    body:
      input.inventoryMovements.length > 0
        ? input.inventoryMovements.map((r) => [
            r.fecha,
            r.codigo,
            r.tipo,
            r.producto,
            formatInt(r.fardos),
            formatNumber(r.kg, 1),
            r.destinoRef,
            r.documento,
            r.responsable,
          ])
        : [['Sin movimientos de inventario PT en el período', '', '', '', '', '', '', '', '']],
    foot:
      input.inventoryMovements.length > 0
        ? [
            [
              `TOTAL (${input.inventoryMovements.length} mov.)`,
              '',
              '',
              '',
              formatInt(invFardosTotal),
              formatNumber(invKgTotal, 1),
              '',
              '',
              '',
            ],
          ]
        : undefined,
    columnStyles: {
      4: { halign: 'right' },
      5: { halign: 'right', fontStyle: 'bold' },
    },
  });
  currentY = getLastY(doc, currentY) + 14;

  // Bloque de Firmas al cierre del reporte
  if (currentY > pageHeight - 32) {
    doc.addPage();
    currentY = 26;
  }

  const sigWidth = 72;
  const leftSigX = margin + 22;
  const rightSigX = pageWidth - margin - 22 - sigWidth;

  doc.setDrawColor(100, 116, 139);
  doc.line(leftSigX, currentY, leftSigX + sigWidth, currentY);
  doc.line(rightSigX, currentY, rightSigX + sigWidth, currentY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.text('Firma Supervisor de Planta', leftSigX + sigWidth / 2, currentY + 4.5, {
    align: 'center',
  });
  doc.text('Firma Analista / Jefe de Operaciones', rightSigX + sigWidth / 2, currentY + 4.5, {
    align: 'center',
  });

  // Pie de página en todas las páginas
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Control de Producción y Empaque OEE · Documento Operativo Confidencial',
      margin,
      pageHeight - 7
    );
    doc.text(
      `Página ${p} de ${totalPages}`,
      pageWidth - margin,
      pageHeight - 7,
      { align: 'right' }
    );
  }

  doc.save(`Reporte_Operativo_OEE_${input.fechaInicio}_a_${input.fechaFin}.pdf`);
}

// ============================================================================
// INFORME EJECUTIVO PDF: INVENTARIO PT Y CUADRE FÍSICO DE PALETAS
// ============================================================================

export interface PdfInventoryStockRow {
  codigo: string;
  presentacion: string;
  zona: string;
  bultosPorPaleta: number;
  bultosStock: number;
  paletasCompletas: number;
  bultosSueltos: number;
  kgStock: number;
  conteoFisico?: number | null;
}

export interface PdfInventorySummaryMovementRow {
  fecha: string;
  codigo: string;
  tipo: string;
  producto: string;
  fardos: number;
  kg: number;
  clienteDestino: string;
  documento: string;
  responsable: string;
}

export interface GenerateInventoryPdfInput {
  fechaCorte: string;
  emitidoPor: string;
  totalBultos: number;
  totalKg: number;
  totalPaletasCompletas: number;
  totalBultosSueltos: number;
  stockRows: PdfInventoryStockRow[];
  movementsRows: PdfInventorySummaryMovementRow[];
}

export function generateInventoryPdfReport(input: GenerateInventoryPdfInput) {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  doc.setFillColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.roundedRect(margin, 10, contentWidth, 24, 2, 2, 'F');
  doc.setFillColor(BLUE[0], BLUE[1], BLUE[2]);
  doc.rect(margin, 10, 3.5, 24, 'F');
  doc.setFillColor(EMERALD[0], EMERALD[1], EMERALD[2]);
  doc.rect(margin + 3.5, 10, 1.5, 24, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text(
    'INFORME EJECUTIVO DE INVENTARIO PT Y CUADRE DE PALETAS',
    margin + 9,
    18.5
  );

  const companyHeader = getReportCompanyHeader();
  doc.setFontSize(9.5);
  doc.setTextColor(147, 197, 253);
  doc.text(companyHeader.name.toUpperCase(), pageWidth - margin - 6, 17.5, {
    align: 'right',
  });
  if (companyHeader.desc) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(203, 213, 225);
    doc.text(companyHeader.desc, pageWidth - margin - 6, 21.8, {
      align: 'right',
    });
  }

  const issuedAt = new Date().toLocaleString('es-ES', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(226, 232, 240);
  doc.text(
    `Fecha de Corte: ${input.fechaCorte}   |   Generado: ${issuedAt}   |   Responsable: ${input.emitidoPor}`,
    margin + 9,
    25.5
  );

  // 4 KPI Cards
  let currentY = 40;
  const cards = [
    {
      label: 'Total Bultos en Piso',
      value: formatInt(input.totalBultos),
      accent: BLUE,
    },
    {
      label: 'Peso Total en Piso (Kg)',
      value: `${formatNumber(input.totalKg, 1)} kg`,
      accent: EMERALD,
    },
    {
      label: 'Paletas Completas',
      value: formatInt(input.totalPaletasCompletas),
      accent: NAVY,
    },
    {
      label: 'Bultos Sueltos / Pico',
      value: formatInt(input.totalBultosSueltos),
      accent: [217, 119, 6] as [number, number, number],
    },
  ];

  const gap = 3.5;
  const cw = (contentWidth - gap * 3) / 4;
  const ch = 15;
  cards.forEach((c, idx) => {
    const x = margin + idx * (cw + gap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(x, currentY, cw, ch, 1.5, 1.5, 'FD');
    doc.setFillColor(c.accent[0], c.accent[1], c.accent[2]);
    doc.rect(x, currentY + 1.5, 1.8, ch - 3, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(c.label, x + 4.5, currentY + 5.2);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.setTextColor(c.accent[0], c.accent[1], c.accent[2]);
    doc.text(c.value, x + 4.5, currentY + 11.6);
  });

  currentY += ch + 8;

  // Tabla 1: Cuadre físico por producto y paletas
  doc.setFillColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.rect(margin, currentY - 3.2, 2.2, 4.2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.text('1. EXISTENCIAS EN PISO POR PALETAS Y CUADRE FÍSICO', margin + 4.2, currentY);
  currentY += 3;

  autoTable(doc, {
    startY: currentY,
    margin: { left: margin, right: margin, bottom: 20 },
    theme: 'grid',
    headStyles: {
      fillColor: NAVY,
      textColor: [255, 255, 255],
      fontSize: 7.5,
      fontStyle: 'bold',
      cellPadding: 2.2,
    },
    bodyStyles: { fontSize: 7.5, textColor: [30, 41, 59], cellPadding: 2.2 },
    footStyles: {
      fillColor: TOTAL_BG,
      textColor: NAVY,
      fontSize: 7.5,
      fontStyle: 'bold',
      cellPadding: 2.2,
    },
    alternateRowStyles: { fillColor: ZEBRA },
    head: [
      [
        'Código',
        'Producto / Presentación',
        'Zona',
        'Bultos/Pal.',
        'Bultos Sist.',
        'Paletas Comp.',
        'Bultos Sueltos',
        'Kg Totales',
        'Conteo Físico',
        'Diferencia',
      ],
    ],
    body:
      input.stockRows.length > 0
        ? input.stockRows.map((r) => {
            const hasFisico =
              r.conteoFisico !== null && r.conteoFisico !== undefined;
            const diff = hasFisico ? (r.conteoFisico || 0) - r.bultosStock : null;
            return [
              r.codigo,
              r.presentacion,
              r.zona,
              formatInt(r.bultosPorPaleta),
              formatInt(r.bultosStock),
              formatInt(r.paletasCompletas),
              formatInt(r.bultosSueltos),
              formatNumber(r.kgStock, 1),
              hasFisico ? formatInt(r.conteoFisico || 0) : '__________',
              diff !== null ? (diff > 0 ? `+${formatInt(diff)}` : formatInt(diff)) : '__________',
            ];
          })
        : [['Sin productos registrados en piso', '', '', '', '', '', '', '', '', '']],
    foot:
      input.stockRows.length > 0
        ? [
            [
              'TOTAL',
              `${input.stockRows.length} SKUs`,
              '',
              '—',
              formatInt(input.totalBultos),
              formatInt(input.totalPaletasCompletas),
              formatInt(input.totalBultosSueltos),
              formatNumber(input.totalKg, 1),
              '',
              '',
            ],
          ]
        : undefined,
    columnStyles: {
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right' },
      9: { halign: 'right' },
    },
  });

  currentY = getLastY(doc, currentY) + 9;
  if (currentY > pageHeight - 36) {
    doc.addPage();
    currentY = 16;
  }

  // Tabla 2: Resumen de movimientos del día / período
  doc.setFillColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.rect(margin, currentY - 3.2, 2.2, 4.2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.text('2. MOVIMIENTOS RECIENTES DE INVENTARIO PT', margin + 4.2, currentY);
  currentY += 3;

  const movFardosTotal = input.movementsRows.reduce((s, m) => s + m.fardos, 0);
  const movKgTotal = round2(input.movementsRows.reduce((s, m) => s + m.kg, 0));

  autoTable(doc, {
    startY: currentY,
    margin: { left: margin, right: margin, bottom: 20 },
    theme: 'grid',
    headStyles: {
      fillColor: NAVY,
      textColor: [255, 255, 255],
      fontSize: 7.3,
      fontStyle: 'bold',
      cellPadding: 2.1,
    },
    bodyStyles: { fontSize: 7.2, textColor: [30, 41, 59], cellPadding: 2 },
    footStyles: {
      fillColor: TOTAL_BG,
      textColor: NAVY,
      fontSize: 7.3,
      fontStyle: 'bold',
      cellPadding: 2.1,
    },
    alternateRowStyles: { fillColor: ZEBRA },
    head: [
      [
        'Fecha',
        'Código',
        'Tipo Movimiento',
        'Producto',
        'Bultos',
        'Kg',
        'Cliente / Origen',
        'Guía / Ref.',
        'Responsable',
      ],
    ],
    body:
      input.movementsRows.length > 0
        ? input.movementsRows.map((m) => [
            m.fecha,
            m.codigo,
            m.tipo,
            m.producto,
            formatInt(m.fardos),
            formatNumber(m.kg, 1),
            m.clienteDestino,
            m.documento,
            m.responsable,
          ])
        : [['Sin movimientos registrados para el corte', '', '', '', '', '', '', '', '']],
    foot:
      input.movementsRows.length > 0
        ? [
            [
              `TOTAL (${input.movementsRows.length})`,
              '',
              '',
              '',
              formatInt(movFardosTotal),
              formatNumber(movKgTotal, 1),
              '',
              '',
              '',
            ],
          ]
        : undefined,
    columnStyles: {
      4: { halign: 'right', fontStyle: 'bold' },
      5: { halign: 'right' },
    },
  });

  currentY = getLastY(doc, currentY) + 14;
  if (currentY > pageHeight - 30) {
    doc.addPage();
    currentY = 26;
  }

  const sigWidth = 72;
  const leftSigX = margin + 22;
  const rightSigX = pageWidth - margin - 22 - sigWidth;
  doc.setDrawColor(100, 116, 139);
  doc.line(leftSigX, currentY, leftSigX + sigWidth, currentY);
  doc.line(rightSigX, currentY, rightSigX + sigWidth, currentY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.text('Firma Almacén / Despacho PT', leftSigX + sigWidth / 2, currentY + 4.5, {
    align: 'center',
  });
  doc.text('Firma Supervisor / Auditoría de Cierre', rightSigX + sigWidth / 2, currentY + 4.5, {
    align: 'center',
  });

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Control de Inventario PT y Paletas · Cuadre Diario de Piso',
      margin,
      pageHeight - 7
    );
    doc.text(`Página ${p} de ${totalPages}`, pageWidth - margin, pageHeight - 7, {
      align: 'right',
    });
  }

  doc.save(`Informe_Inventario_PT_${input.fechaCorte}.pdf`);
}

// ============================================================================
// INFORME EJECUTIVO PDF: CONSUMIBLES Y REPUESTOS
// ============================================================================

export interface GenerateConsumiblesPdfInput {
  fechaInicio: string;
  fechaFin: string;
  filtrosTexto: string;
  emitidoPor: string;
  mostrarCostos: boolean;
  totalEventos: number;
  totalRoturas: number;
  totalCantidad: number;
  totalCosto: number;
  machineRanking: Array<{
    equipo: string;
    linea: string;
    registros: number;
    roturas: number;
    cantidadTotal: number;
    costoTotal: number;
  }>;
  consumableSummary: Array<{
    codigo: string;
    descripcion: string;
    categoria: string;
    unidad: string;
    eventos: number;
    cantidadTotal: number;
    costoTotal: number;
  }>;
  lineSummary: Array<{
    linea: string;
    eventos: number;
    roturas: number;
    cantidadTotal: number;
    costoTotal: number;
  }>;
  operatorSummary: Array<{
    operador: string;
    eventos: number;
    roturas: number;
    cantidadTotal: number;
    costoTotal: number;
  }>;
  detailRows: Array<{
    fecha: string;
    turno: string;
    linea: string;
    equipo: string;
    consumible: string;
    motivo: string;
    cantidad: number;
    unidad: string;
    costo: number;
    operador: string;
  }>;
}

export function generateConsumiblesPdfReport(input: GenerateConsumiblesPdfInput) {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  doc.setFillColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.roundedRect(margin, 10, contentWidth, 25, 2, 2, 'F');
  doc.setFillColor(BLUE[0], BLUE[1], BLUE[2]);
  doc.rect(margin, 10, 3.5, 25, 'F');
  doc.setFillColor(EMERALD[0], EMERALD[1], EMERALD[2]);
  doc.rect(margin + 3.5, 10, 1.5, 25, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text('REPORTE EJECUTIVO DE CONSUMIBLES Y REPUESTOS', margin + 9, 18.5);

  const companyHeader = getReportCompanyHeader();
  doc.setFontSize(9.5);
  doc.setTextColor(147, 197, 253);
  doc.text(companyHeader.name.toUpperCase(), pageWidth - margin - 6, 17.5, {
    align: 'right',
  });
  if (companyHeader.desc) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(203, 213, 225);
    doc.text(companyHeader.desc, pageWidth - margin - 6, 21.8, {
      align: 'right',
    });
  }

  const issuedAt = new Date().toLocaleString('es-ES', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  doc.setTextColor(226, 232, 240);
  doc.text(
    `Período: ${input.fechaInicio} al ${input.fechaFin}   |   Filtros: ${input.filtrosTexto}`,
    margin + 9,
    25
  );
  doc.setFontSize(7.8);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Generado: ${issuedAt}   |   Emitido por: ${input.emitidoPor}`,
    margin + 9,
    30.5
  );

  let currentY = 41;
  const kpiList = [
    {
      label: 'Total Cambios Registrados',
      value: formatInt(input.totalEventos),
      accent: BLUE,
    },
    {
      label: 'Cambios por Rotura / Falla',
      value: formatInt(input.totalRoturas),
      accent: [220, 38, 38] as [number, number, number],
    },
    {
      label: 'Cantidad Total Consumida',
      value: formatNumber(input.totalCantidad, 1),
      accent: EMERALD,
    },
    ...(input.mostrarCostos
      ? [
          {
            label: 'Gasto Total Estimado',
            value: `$${formatNumber(input.totalCosto, 2)}`,
            accent: NAVY,
          },
        ]
      : [
          {
            label: '% Cambios por Falla',
            value:
              input.totalEventos > 0
                ? `${formatNumber((input.totalRoturas / input.totalEventos) * 100, 1)}%`
                : '0.0%',
            accent: [217, 119, 6] as [number, number, number],
          },
        ]),
  ];

  const gap = 3.5;
  const cw = (contentWidth - gap * (kpiList.length - 1)) / kpiList.length;
  const ch = 14.5;
  kpiList.forEach((c, idx) => {
    const x = margin + idx * (cw + gap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(x, currentY, cw, ch, 1.5, 1.5, 'FD');
    doc.setFillColor(c.accent[0], c.accent[1], c.accent[2]);
    doc.rect(x, currentY + 1.5, 1.8, ch - 3, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(c.label, x + 4.5, currentY + 5.2);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(c.accent[0], c.accent[1], c.accent[2]);
    doc.text(c.value, x + 4.5, currentY + 11.4);
  });

  currentY += ch + 8;

  const addSec = (title: string) => {
    if (currentY > pageHeight - 34) {
      doc.addPage();
      currentY = 16;
    }
    doc.setFillColor(NAVY[0], NAVY[1], NAVY[2]);
    doc.rect(margin, currentY - 3.2, 2.2, 4.2, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
    doc.text(title, margin + 4.2, currentY);
    currentY += 3;
  };

  // 1. Ranking por Máquina
  addSec('1. RANKING DE MÁQUINAS POR CONSUMO Y FALLAS DE REPUESTOS');
  autoTable(doc, {
    startY: currentY,
    margin: { left: margin, right: margin, bottom: 20 },
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontSize: 7.5, fontStyle: 'bold' },
    bodyStyles: { fontSize: 7.4, textColor: [30, 41, 59] },
    alternateRowStyles: { fillColor: ZEBRA },
    head: [
      input.mostrarCostos
        ? ['#', 'Máquina', 'Línea', 'Cambios', 'Roturas/Fallas', 'Cantidad Total', 'Costo Est. ($)']
        : ['#', 'Máquina', 'Línea', 'Cambios', 'Roturas/Fallas', 'Cantidad Total'],
    ],
    body:
      input.machineRanking.length > 0
        ? input.machineRanking.map((m, i) =>
            input.mostrarCostos
              ? [
                  String(i + 1),
                  m.equipo,
                  m.linea,
                  formatInt(m.registros),
                  formatInt(m.roturas),
                  formatNumber(m.cantidadTotal, 2),
                  `$${formatNumber(m.costoTotal, 2)}`,
                ]
              : [
                  String(i + 1),
                  m.equipo,
                  m.linea,
                  formatInt(m.registros),
                  formatInt(m.roturas),
                  formatNumber(m.cantidadTotal, 2),
                ]
          )
        : [[input.mostrarCostos ? 'Sin datos' : 'Sin datos', '', '', '', '', '', ...(input.mostrarCostos ? [''] : [])]],
    columnStyles: {
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' },
      5: { halign: 'right' },
      ...(input.mostrarCostos ? { 6: { halign: 'right', fontStyle: 'bold' } } : {}),
    },
  });
  currentY = getLastY(doc, currentY) + 8;

  // 2. Consumo por Línea y por Operador
  addSec('2. CONSUMO POR LÍNEA Y POR OPERADOR');
  autoTable(doc, {
    startY: currentY,
    margin: { left: margin, right: margin, bottom: 20 },
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontSize: 7.5, fontStyle: 'bold' },
    bodyStyles: { fontSize: 7.4, textColor: [30, 41, 59] },
    alternateRowStyles: { fillColor: ZEBRA },
    head: [
      input.mostrarCostos
        ? ['Línea', 'Cambios', 'Roturas', 'Cantidad Total', 'Costo ($)']
        : ['Línea', 'Cambios', 'Roturas', 'Cantidad Total'],
    ],
    body:
      input.lineSummary.length > 0
        ? input.lineSummary.map((l) =>
            input.mostrarCostos
              ? [
                  l.linea,
                  formatInt(l.eventos),
                  formatInt(l.roturas),
                  formatNumber(l.cantidadTotal, 2),
                  `$${formatNumber(l.costoTotal, 2)}`,
                ]
              : [
                  l.linea,
                  formatInt(l.eventos),
                  formatInt(l.roturas),
                  formatNumber(l.cantidadTotal, 2),
                ]
          )
        : [['Sin datos', '', '', '', ...(input.mostrarCostos ? [''] : [])]],
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      ...(input.mostrarCostos ? { 4: { halign: 'right', fontStyle: 'bold' } } : {}),
    },
  });
  currentY = getLastY(doc, currentY) + 6;

  autoTable(doc, {
    startY: currentY,
    margin: { left: margin, right: margin, bottom: 20 },
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontSize: 7.5, fontStyle: 'bold' },
    bodyStyles: { fontSize: 7.4, textColor: [30, 41, 59] },
    alternateRowStyles: { fillColor: ZEBRA },
    head: [
      input.mostrarCostos
        ? ['Operador', 'Cambios', 'Roturas', 'Cantidad Total', 'Costo ($)']
        : ['Operador', 'Cambios', 'Roturas', 'Cantidad Total'],
    ],
    body:
      input.operatorSummary.length > 0
        ? input.operatorSummary.map((o) =>
            input.mostrarCostos
              ? [
                  o.operador,
                  formatInt(o.eventos),
                  formatInt(o.roturas),
                  formatNumber(o.cantidadTotal, 2),
                  `$${formatNumber(o.costoTotal, 2)}`,
                ]
              : [
                  o.operador,
                  formatInt(o.eventos),
                  formatInt(o.roturas),
                  formatNumber(o.cantidadTotal, 2),
                ]
          )
        : [['Sin datos', '', '', '', ...(input.mostrarCostos ? [''] : [])]],
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      ...(input.mostrarCostos ? { 4: { halign: 'right', fontStyle: 'bold' } } : {}),
    },
  });
  currentY = getLastY(doc, currentY) + 8;

  // 3. Consumo por Repuesto / Tipo
  addSec('3. RESUMEN POR TIPO DE CONSUMIBLE');
  autoTable(doc, {
    startY: currentY,
    margin: { left: margin, right: margin, bottom: 20 },
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontSize: 7.5, fontStyle: 'bold' },
    bodyStyles: { fontSize: 7.4, textColor: [30, 41, 59] },
    alternateRowStyles: { fillColor: ZEBRA },
    head: [
      input.mostrarCostos
        ? ['Código', 'Consumible', 'Categoría', 'Cambios', 'Cantidad', 'Unidad', 'Costo ($)']
        : ['Código', 'Consumible', 'Categoría', 'Cambios', 'Cantidad', 'Unidad'],
    ],
    body:
      input.consumableSummary.length > 0
        ? input.consumableSummary.map((c) =>
            input.mostrarCostos
              ? [
                  c.codigo,
                  c.descripcion,
                  c.categoria,
                  formatInt(c.eventos),
                  formatNumber(c.cantidadTotal, 2),
                  c.unidad,
                  `$${formatNumber(c.costoTotal, 2)}`,
                ]
              : [
                  c.codigo,
                  c.descripcion,
                  c.categoria,
                  formatInt(c.eventos),
                  formatNumber(c.cantidadTotal, 2),
                  c.unidad,
                ]
          )
        : [['Sin datos', '', '', '', '', '', ...(input.mostrarCostos ? [''] : [])]],
    columnStyles: {
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' },
      ...(input.mostrarCostos ? { 6: { halign: 'right', fontStyle: 'bold' } } : {}),
    },
  });
  currentY = getLastY(doc, currentY) + 8;

  // 4. Detalle de registros
  addSec('4. DETALLE DE CONSUMIBLES UTILIZADOS');
  autoTable(doc, {
    startY: currentY,
    margin: { left: margin, right: margin, bottom: 20 },
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontSize: 7.2, fontStyle: 'bold' },
    bodyStyles: { fontSize: 7, textColor: [30, 41, 59] },
    alternateRowStyles: { fillColor: ZEBRA },
    head: [
      input.mostrarCostos
        ? ['Fecha', 'Turno', 'Línea', 'Equipo', 'Consumible', 'Motivo', 'Cant.', 'Unidad', 'Costo ($)', 'Operador']
        : ['Fecha', 'Turno', 'Línea', 'Equipo', 'Consumible', 'Motivo', 'Cant.', 'Unidad', 'Operador'],
    ],
    body:
      input.detailRows.length > 0
        ? input.detailRows.map((d) =>
            input.mostrarCostos
              ? [
                  d.fecha,
                  d.turno,
                  d.linea,
                  d.equipo,
                  d.consumible,
                  d.motivo,
                  formatNumber(d.cantidad, 2),
                  d.unidad,
                  `$${formatNumber(d.costo, 2)}`,
                  d.operador,
                ]
              : [
                  d.fecha,
                  d.turno,
                  d.linea,
                  d.equipo,
                  d.consumible,
                  d.motivo,
                  formatNumber(d.cantidad, 2),
                  d.unidad,
                  d.operador,
                ]
          )
        : [['Sin registros', '', '', '', '', '', '', '', '', ...(input.mostrarCostos ? [''] : [])]],
    columnStyles: {
      6: { halign: 'right', fontStyle: 'bold' },
      ...(input.mostrarCostos ? { 8: { halign: 'right' } } : {}),
    },
  });

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Control de Consumibles y Repuestos · Planta de Empaque',
      margin,
      pageHeight - 7
    );
    doc.text(`Página ${p} de ${totalPages}`, pageWidth - margin, pageHeight - 7, {
      align: 'right',
    });
  }

  doc.save(`Informe_Consumibles_${input.fechaInicio}_a_${input.fechaFin}.pdf`);
}
