import {
  getIsSupabaseConfigured,
  getSupabaseClient,
  setRemoteCompanyProfile,
  type CompanyProfile,
} from './supabase';
import {
  calculateAllOEE,
  calculateFardos,
  calculateKgProduccion,
  calculateManualDowntimeHours,
  calculateRendMaterial,
  generateEventCode,
  generateMovementCode,
  generateProductionCode,
  getCapacidadKgHora,
  round2,
} from './oee';
import type {
  CatalogosState,
  CausaParada,
  ConsumibleCatalogo,
  Equipo,
  EventoParada,
  InventarioPiso,
  Linea,
  Material,
  MovimientoPT,
  Personal,
  ProduccionDiaria,
  ProduccionMaquina,
  Producto,
  RegistroConsumible,
  TipoMovimientoPT,
  Turno,
  UserRole,
  UserSession,
  UsuarioSistema,
  ZonaAlmacen,
} from '../types/database';

function assertSupabase() {
  const client = getSupabaseClient();
  if (!getIsSupabaseConfigured() || !client) {
    throw new Error(
      'Conexión con Supabase pendiente. Configura la URL y Anon Key de tu empresa.'
    );
  }
  return client;
}

export async function fetchAllCatalogs(): Promise<CatalogosState> {
  const client = assertSupabase();

  const [
    lineasRes,
    equiposRes,
    turnosRes,
    personalRes,
    productosRes,
    materialesRes,
    causasRes,
    consumiblesRes,
    zonasRes,
  ] = await Promise.all([
    client.from('lineas').select('*').order('codigo', { ascending: true }),
    client.from('equipos').select('*').order('codigo', { ascending: true }),
    client.from('turnos').select('*').order('codigo', { ascending: true }),
    client.from('personal').select('*').order('nombre', { ascending: true }),
    client.from('productos').select('*').order('codigo', { ascending: true }),
    client.from('materiales').select('*').order('codigo', { ascending: true }),
    client.from('causas_parada').select('*').order('causa', { ascending: true }),
    client.from('consumibles_catalogo').select('*').order('codigo', { ascending: true }),
    client.from('zonas_almacen').select('*').order('codigo', { ascending: true }),
  ]);

  const errors = [
    lineasRes.error,
    equiposRes.error,
    turnosRes.error,
    personalRes.error,
    productosRes.error,
    materialesRes.error,
    causasRes.error,
    consumiblesRes.error,
    zonasRes.error,
  ].filter(Boolean);

  if (errors.length > 0) {
    throw new Error(errors[0]!.message);
  }

  return {
    lineas: (lineasRes.data ?? []) as Linea[],
    equipos: (equiposRes.data ?? []) as Equipo[],
    turnos: (turnosRes.data ?? []) as Turno[],
    personal: (personalRes.data ?? []) as Personal[],
    productos: (productosRes.data ?? []) as Producto[],
    materiales: (materialesRes.data ?? []) as Material[],
    causasParada: (causasRes.data ?? []) as CausaParada[],
    consumibles: (consumiblesRes.data ?? []) as ConsumibleCatalogo[],
    zonasAlmacen: (zonasRes.data ?? []) as ZonaAlmacen[],
  };
}

export async function fetchDashboardRangeData(params: {
  fechaInicio: string;
  fechaFin: string;
  turnoFilter?: string;
  lineaMatchValues?: string[];
}) {
  const client = assertSupabase();

  let prodDiariaQ = client
    .from('produccion_diaria')
    .select('*')
    .gte('fecha', params.fechaInicio)
    .lte('fecha', params.fechaFin)
    .order('fecha', { ascending: false });

  let prodMaqQ = client
    .from('produccion_maquina')
    .select('*')
    .gte('fecha', params.fechaInicio)
    .lte('fecha', params.fechaFin)
    .order('id', { ascending: false });

  let eventosQ = client
    .from('eventos_parada')
    .select('*')
    .gte('fecha', params.fechaInicio)
    .lte('fecha', params.fechaFin)
    .order('hora_parada', { ascending: false });

  if (params.turnoFilter && params.turnoFilter !== 'all') {
    prodDiariaQ = prodDiariaQ.eq('turno', params.turnoFilter);
    prodMaqQ = prodMaqQ.eq('turno', params.turnoFilter);
    eventosQ = eventosQ.eq('turno', params.turnoFilter);
  }

  if (params.lineaMatchValues && params.lineaMatchValues.length > 0) {
    prodDiariaQ = prodDiariaQ.in('linea', params.lineaMatchValues);
    prodMaqQ = prodMaqQ.in('linea', params.lineaMatchValues);
    eventosQ = eventosQ.in('linea', params.lineaMatchValues);
  }

  const [diariaRes, maqRes, eventosRes] = await Promise.all([
    prodDiariaQ,
    prodMaqQ,
    eventosQ,
  ]);

  if (diariaRes.error) throw new Error(diariaRes.error.message);
  if (maqRes.error) throw new Error(maqRes.error.message);
  if (eventosRes.error) throw new Error(eventosRes.error.message);

  return {
    produccionDiaria: (diariaRes.data ?? []) as ProduccionDiaria[],
    produccionMaquina: (maqRes.data ?? []) as ProduccionMaquina[],
    eventosParada: (eventosRes.data ?? []) as EventoParada[],
  };
}

export async function fetchDashboardData(fecha: string, turnoFilter?: string) {
  return fetchDashboardRangeData({
    fechaInicio: fecha,
    fechaFin: fecha,
    turnoFilter,
  });
}

export interface SaveProductionInput {
  fecha: string;
  turno: Turno;
  linea: Linea;
  producto: Producto;
  operador: string | null;
  supervisor: string | null;
  maquina1: Equipo;
  maquina2: Equipo | null;
  enfardadora: Equipo | null;
  paquetesM1: number;
  paquetesM2: number;
  materialPrimario: Material | null;
  bobinasM1: number;
  pesoM1: number;
  mermaM1: number;
  bobinasM2: number;
  pesoM2: number;
  mermaM2: number;
  materialSecundario: Material | null;
  bobinasSec: number;
  pesoSec: number;
  mermaSec: number;
  observaciones?: string;
}

export async function saveProductionRecord(input: SaveProductionInput) {
  const client = assertSupabase();

  const codigoProduccion = generateProductionCode(input.fecha);
  const horasProgramadas = Number(input.turno.horas) || 8;
  const turnoKey = input.turno.nombre || input.turno.codigo;
  const lineaKey = input.linea.codigo || input.linea.nombre;

  const machineCodes = [
    input.maquina1?.codigo,
    input.maquina2?.codigo,
    input.enfardadora?.codigo,
  ].filter((c): c is string => Boolean(c));

  // Buscar paradas cerradas de esa fecha, turno y línea/máquinas
  const { data: paradasData, error: paradasError } = await client
    .from('eventos_parada')
    .select('*')
    .eq('fecha', input.fecha)
    .eq('estado', 'CERRADO');

  if (paradasError) throw new Error(paradasError.message);

  const paradasCerradas = ((paradasData ?? []) as EventoParada[]).filter((ev) => {
    const sameTurno =
      ev.turno === input.turno.codigo || ev.turno === input.turno.nombre;
    const sameLineOrMachine =
      ev.linea === input.linea.codigo ||
      ev.linea === input.linea.nombre ||
      machineCodes.includes(ev.equipo);
    return sameTurno && sameLineOrMachine;
  });

  const tiempoParadaLinea = round2(
    paradasCerradas.reduce(
      (sum, ev) => sum + (Number(ev.tiempo_parada_horas) || 0),
      0
    )
  );

  const totalPaquetes = input.paquetesM1 + input.paquetesM2;
  const paquetesPorFardo = Number(input.producto.paquetes_por_fardo) || 1;
  const pesoUnitario = Number(input.producto.peso_unitario) || 0;

  const fardosProduccion = calculateFardos(
    input.paquetesM1,
    input.paquetesM2,
    paquetesPorFardo
  );
  const kgProduccion = calculateKgProduccion(
    input.paquetesM1,
    input.paquetesM2,
    pesoUnitario
  );

  const capacidadLineaKgH =
    getCapacidadKgHora(input.maquina1) + getCapacidadKgHora(input.maquina2) ||
    Number(input.linea.capacidad_kg_hora) ||
    0;

  const lineOEE = calculateAllOEE({
    horasProgramadas,
    tiempoParada: tiempoParadaLinea,
    kgProduccionReal: kgProduccion,
    fardosProduccion,
    capacidadKgHora: capacidadLineaKgH,
  });

  const consumoPrimario = round2(input.pesoM1 + input.pesoM2);
  const rendMaterialM1 = calculateRendMaterial(input.paquetesM1, input.pesoM1);
  const rendMaterialM2 = calculateRendMaterial(input.paquetesM2, input.pesoM2);
  const rendMaterialLinea = calculateRendMaterial(totalPaquetes, consumoPrimario);
  const rendMaterialSec = calculateRendMaterial(fardosProduccion, input.pesoSec);

  const matPrimCodigo = input.materialPrimario?.codigo || null;
  const matSecCodigo = input.materialSecundario?.codigo || null;

  const diariaPayload: Omit<ProduccionDiaria, 'id' | 'creado_en'> = {
    codigo_produccion: codigoProduccion,
    fecha: input.fecha,
    turno: turnoKey,
    linea: lineaKey,
    maquina1: input.maquina1.codigo,
    maquina2: input.maquina2?.codigo ?? null,
    enfardadora: input.enfardadora?.codigo ?? null,
    codigo_producto: input.producto.codigo,
    operador: input.operador,
    supervisor: input.supervisor,
    paquetes_m1: input.paquetesM1,
    paquetes_m2: input.paquetesM2,
    paquetes_por_fardo: paquetesPorFardo,
    peso_unitario: pesoUnitario,
    fardos_produccion: fardosProduccion,
    kg_produccion: kgProduccion,
    horas_programadas: horasProgramadas,
    tiempo_parada_linea: tiempoParadaLinea,
    horas_efectivas_linea: lineOEE.horasEfectivas,
    kg_hora_linea: lineOEE.kgHora,
    fardos_hora_linea: lineOEE.fardosHora,
    codigo_mat_m1: matPrimCodigo,
    bobinas_m1: input.bobinasM1,
    peso_m1: input.pesoM1,
    merma_m1: input.mermaM1,
    codigo_mat_m2: input.maquina2 ? matPrimCodigo : null,
    bobinas_m2: input.bobinasM2,
    peso_m2: input.pesoM2,
    merma_m2: input.mermaM2,
    codigo_mat_sec: matSecCodigo,
    bobinas_sec: input.bobinasSec,
    peso_sec: input.pesoSec,
    merma_sec: input.mermaSec,
    rend_mat_m1: rendMaterialM1,
    rend_mat_m2: rendMaterialM2,
    rend_mat_linea: rendMaterialLinea,
    rend_mat_sec: rendMaterialSec,
    observaciones: input.observaciones || '',
  };

  const { data: insertedDiaria, error: diariaError } = await client
    .from('produccion_diaria')
    .insert(diariaPayload)
    .select('*')
    .single();

  if (diariaError) throw new Error(diariaError.message);

  const produccionId = insertedDiaria?.id ?? null;

  // Desglose individual en produccion_maquina
  const machineRows: Omit<ProduccionMaquina, 'id'>[] = [];

  const buildMachineRow = (
    eq: Equipo,
    paquetes: number,
    peso: number,
    merma: number,
    mat: Material | null,
    isEnfardadora = false
  ): Omit<ProduccionMaquina, 'id'> => {
    const paradaEq = round2(
      paradasCerradas
        .filter((ev) => ev.equipo === eq.codigo)
        .reduce((s, ev) => s + (Number(ev.tiempo_parada_horas) || 0), 0)
    );
    const kgEq = isEnfardadora
      ? kgProduccion
      : calculateKgProduccion(paquetes, 0, pesoUnitario);

    return {
      produccion_id: produccionId,
      fecha: input.fecha,
      turno: turnoKey,
      linea: lineaKey,
      equipo: eq.codigo,
      codigo_producto: input.producto.codigo,
      presentacion: input.producto.presentacion,
      paquetes: isEnfardadora ? totalPaquetes : paquetes,
      kg_produccion: kgEq,
      codigo_material: mat?.codigo ?? null,
      proveedor: mat?.proveedor ?? null,
      peso_material: peso,
      merma_material: merma,
      rend_material: calculateRendMaterial(
        isEnfardadora ? fardosProduccion : paquetes,
        peso
      ),
      horas_programadas: horasProgramadas,
      tiempo_parada: paradaEq,
    };
  };

  machineRows.push(
    buildMachineRow(
      input.maquina1,
      input.paquetesM1,
      input.pesoM1,
      input.mermaM1,
      input.materialPrimario,
      false
    )
  );

  if (input.maquina2) {
    machineRows.push(
      buildMachineRow(
        input.maquina2,
        input.paquetesM2,
        input.pesoM2,
        input.mermaM2,
        input.materialPrimario,
        false
      )
    );
  }

  if (input.enfardadora && (input.pesoSec > 0 || input.bobinasSec > 0)) {
    machineRows.push(
      buildMachineRow(
        input.enfardadora,
        totalPaquetes,
        input.pesoSec,
        input.mermaSec,
        input.materialSecundario,
        true
      )
    );
  }

  if (machineRows.length > 0) {
    const { error: maqErr } = await client
      .from('produccion_maquina')
      .insert(machineRows);
    if (maqErr) throw new Error(maqErr.message);
  }

  // Sincronización automática con Inventario PT
  await adjustInventarioPiso(
    input.producto.codigo,
    input.producto.presentacion,
    fardosProduccion,
    kgProduccion
  );
  await client.from('movimientos_pt').insert({
    codigo_movimiento: generateMovementCode(input.fecha),
    fecha: input.fecha,
    turno: turnoKey,
    tipo_movimiento: 'Entrada Producción',
    codigo_producto: input.producto.codigo,
    presentacion: input.producto.presentacion,
    cantidad_fardos: fardosProduccion,
    cantidad_kg: kgProduccion,
    cliente_destino: input.linea.nombre || lineaKey,
    documento_referencia: codigoProduccion,
    observaciones: 'Entrada automática desde Registro de Producción',
    responsable: input.supervisor || input.operador || 'Sistema',
  });

  return {
    codigoProduccion,
    tiempoParadaLinea,
    ...lineOEE,
    fardosProduccion,
    kgProduccion,
  };
}

export async function fetchProductionDailyHistory(
  fecha: string,
  turno?: string
): Promise<ProduccionDiaria[]> {
  const client = assertSupabase();
  let query = client
    .from('produccion_diaria')
    .select('*')
    .eq('fecha', fecha)
    .order('creado_en', { ascending: false });

  if (turno && turno !== 'all') {
    query = query.eq('turno', turno);
  }

  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []) as ProduccionDiaria[];
}

export async function updateProductionRecord(
  existing: ProduccionDiaria,
  input: SaveProductionInput
) {
  const client = assertSupabase();

  const horasProgramadas = Number(input.turno.horas) || 8;
  const turnoKey = input.turno.nombre || input.turno.codigo;
  const lineaKey = input.linea.codigo || input.linea.nombre;

  const machineCodes = [
    input.maquina1?.codigo,
    input.maquina2?.codigo,
    input.enfardadora?.codigo,
  ].filter((c): c is string => Boolean(c));

  const { data: paradasData, error: paradasError } = await client
    .from('eventos_parada')
    .select('*')
    .eq('fecha', input.fecha)
    .eq('estado', 'CERRADO');

  if (paradasError) throw new Error(paradasError.message);

  const paradasCerradas = ((paradasData ?? []) as EventoParada[]).filter((ev) => {
    const sameTurno =
      ev.turno === input.turno.codigo || ev.turno === input.turno.nombre;
    const sameLineOrMachine =
      ev.linea === input.linea.codigo ||
      ev.linea === input.linea.nombre ||
      machineCodes.includes(ev.equipo);
    return sameTurno && sameLineOrMachine;
  });

  const tiempoParadaLinea = round2(
    paradasCerradas.reduce(
      (sum, ev) => sum + (Number(ev.tiempo_parada_horas) || 0),
      0
    )
  );

  const totalPaquetes = input.paquetesM1 + input.paquetesM2;
  const paquetesPorFardo = Number(input.producto.paquetes_por_fardo) || 1;
  const pesoUnitario = Number(input.producto.peso_unitario) || 0;

  const fardosProduccion = calculateFardos(
    input.paquetesM1,
    input.paquetesM2,
    paquetesPorFardo
  );
  const kgProduccion = calculateKgProduccion(
    input.paquetesM1,
    input.paquetesM2,
    pesoUnitario
  );

  const capacidadLineaKgH =
    getCapacidadKgHora(input.maquina1) + getCapacidadKgHora(input.maquina2) ||
    Number(input.linea.capacidad_kg_hora) ||
    0;

  const lineOEE = calculateAllOEE({
    horasProgramadas,
    tiempoParada: tiempoParadaLinea,
    kgProduccionReal: kgProduccion,
    fardosProduccion,
    capacidadKgHora: capacidadLineaKgH,
  });

  const consumoPrimario = round2(input.pesoM1 + input.pesoM2);
  const rendMaterialM1 = calculateRendMaterial(input.paquetesM1, input.pesoM1);
  const rendMaterialM2 = calculateRendMaterial(input.paquetesM2, input.pesoM2);
  const rendMaterialLinea = calculateRendMaterial(totalPaquetes, consumoPrimario);
  const rendMaterialSec = calculateRendMaterial(fardosProduccion, input.pesoSec);

  const matPrimCodigo = input.materialPrimario?.codigo || null;
  const matSecCodigo = input.materialSecundario?.codigo || null;

  const updatePayload = {
    fecha: input.fecha,
    turno: turnoKey,
    linea: lineaKey,
    maquina1: input.maquina1.codigo,
    maquina2: input.maquina2?.codigo ?? null,
    enfardadora: input.enfardadora?.codigo ?? null,
    codigo_producto: input.producto.codigo,
    operador: input.operador,
    supervisor: input.supervisor,
    paquetes_m1: input.paquetesM1,
    paquetes_m2: input.paquetesM2,
    paquetes_por_fardo: paquetesPorFardo,
    peso_unitario: pesoUnitario,
    fardos_produccion: fardosProduccion,
    kg_produccion: kgProduccion,
    horas_programadas: horasProgramadas,
    tiempo_parada_linea: tiempoParadaLinea,
    horas_efectivas_linea: lineOEE.horasEfectivas,
    kg_hora_linea: lineOEE.kgHora,
    fardos_hora_linea: lineOEE.fardosHora,
    codigo_mat_m1: matPrimCodigo,
    bobinas_m1: input.bobinasM1,
    peso_m1: input.pesoM1,
    merma_m1: input.mermaM1,
    codigo_mat_m2: input.maquina2 ? matPrimCodigo : null,
    bobinas_m2: input.bobinasM2,
    peso_m2: input.pesoM2,
    merma_m2: input.mermaM2,
    codigo_mat_sec: matSecCodigo,
    bobinas_sec: input.bobinasSec,
    peso_sec: input.pesoSec,
    merma_sec: input.mermaSec,
    rend_mat_m1: rendMaterialM1,
    rend_mat_m2: rendMaterialM2,
    rend_mat_linea: rendMaterialLinea,
    rend_mat_sec: rendMaterialSec,
    observaciones: input.observaciones || '',
  };

  const { data: updatedDiaria, error: updateErr } = await client
    .from('produccion_diaria')
    .update(updatePayload)
    .eq('id', existing.id)
    .select('*')
    .single();

  if (updateErr) throw new Error(updateErr.message);

  // Reemplazar desglose en produccion_maquina
  const { error: delMaqErr } = await client
    .from('produccion_maquina')
    .delete()
    .eq('produccion_id', existing.id);

  if (delMaqErr) throw new Error(delMaqErr.message);

  const buildMachineRow = (
    eq: Equipo,
    paquetes: number,
    peso: number,
    merma: number,
    mat: Material | null,
    isEnfardadora = false
  ): Omit<ProduccionMaquina, 'id'> => {
    const paradaEq = round2(
      paradasCerradas
        .filter((ev) => ev.equipo === eq.codigo)
        .reduce((s, ev) => s + (Number(ev.tiempo_parada_horas) || 0), 0)
    );
    const kgEq = isEnfardadora
      ? kgProduccion
      : calculateKgProduccion(paquetes, 0, pesoUnitario);

    return {
      produccion_id: existing.id,
      fecha: input.fecha,
      turno: turnoKey,
      linea: lineaKey,
      equipo: eq.codigo,
      codigo_producto: input.producto.codigo,
      presentacion: input.producto.presentacion,
      paquetes: isEnfardadora ? totalPaquetes : paquetes,
      kg_produccion: kgEq,
      codigo_material: mat?.codigo ?? null,
      proveedor: mat?.proveedor ?? null,
      peso_material: peso,
      merma_material: merma,
      rend_material: calculateRendMaterial(
        isEnfardadora ? fardosProduccion : paquetes,
        peso
      ),
      horas_programadas: horasProgramadas,
      tiempo_parada: paradaEq,
    };
  };

  const machineRows: Omit<ProduccionMaquina, 'id'>[] = [
    buildMachineRow(
      input.maquina1,
      input.paquetesM1,
      input.pesoM1,
      input.mermaM1,
      input.materialPrimario,
      false
    ),
  ];

  if (input.maquina2) {
    machineRows.push(
      buildMachineRow(
        input.maquina2,
        input.paquetesM2,
        input.pesoM2,
        input.mermaM2,
        input.materialPrimario,
        false
      )
    );
  }

  if (input.enfardadora && (input.pesoSec > 0 || input.bobinasSec > 0)) {
    machineRows.push(
      buildMachineRow(
        input.enfardadora,
        totalPaquetes,
        input.pesoSec,
        input.mermaSec,
        input.materialSecundario,
        true
      )
    );
  }

  if (machineRows.length > 0) {
    const { error: insMaqErr } = await client
      .from('produccion_maquina')
      .insert(machineRows);
    if (insMaqErr) throw new Error(insMaqErr.message);
  }

  // Sincronizar diferencia en inventario_piso y movimientos_pt
  const oldFardos = Number(existing.fardos_produccion) || 0;
  const oldKg = Number(existing.kg_produccion) || 0;

  if (existing.codigo_producto === input.producto.codigo) {
    await adjustInventarioPiso(
      input.producto.codigo,
      input.producto.presentacion,
      fardosProduccion - oldFardos,
      round2(kgProduccion - oldKg)
    );
  } else {
    await adjustInventarioPiso(
      existing.codigo_producto,
      existing.codigo_producto,
      -oldFardos,
      -oldKg
    );
    await adjustInventarioPiso(
      input.producto.codigo,
      input.producto.presentacion,
      fardosProduccion,
      kgProduccion
    );
  }

  const { data: existingMov } = await client
    .from('movimientos_pt')
    .select('id')
    .eq('documento_referencia', existing.codigo_produccion)
    .eq('tipo_movimiento', 'Entrada Producción')
    .maybeSingle();

  if (existingMov?.id) {
    await client
      .from('movimientos_pt')
      .update({
        fecha: input.fecha,
        turno: turnoKey,
        codigo_producto: input.producto.codigo,
        presentacion: input.producto.presentacion,
        cantidad_fardos: fardosProduccion,
        cantidad_kg: kgProduccion,
        cliente_destino: input.linea.nombre || lineaKey,
        responsable: input.supervisor || input.operador || 'Sistema',
      })
      .eq('id', existingMov.id);
  } else {
    await client.from('movimientos_pt').insert({
      codigo_movimiento: generateMovementCode(input.fecha),
      fecha: input.fecha,
      turno: turnoKey,
      tipo_movimiento: 'Entrada Producción',
      codigo_producto: input.producto.codigo,
      presentacion: input.producto.presentacion,
      cantidad_fardos: fardosProduccion,
      cantidad_kg: kgProduccion,
      cliente_destino: input.linea.nombre || lineaKey,
      documento_referencia: existing.codigo_produccion,
      observaciones: 'Entrada sincronizada desde edición de Producción',
      responsable: input.supervisor || input.operador || 'Sistema',
    });
  }

  return updatedDiaria as ProduccionDiaria;
}

export async function deleteProductionRecord(produccionId: string | number) {
  const client = assertSupabase();

  const { data: existingRow } = await client
    .from('produccion_diaria')
    .select('*')
    .eq('id', produccionId)
    .maybeSingle();

  const { error: maqErr } = await client
    .from('produccion_maquina')
    .delete()
    .eq('produccion_id', produccionId);

  if (maqErr) throw new Error(maqErr.message);

  const { error: diariaErr } = await client
    .from('produccion_diaria')
    .delete()
    .eq('id', produccionId);

  if (diariaErr) throw new Error(diariaErr.message);

  if (existingRow) {
    const prod = existingRow as ProduccionDiaria;
    await adjustInventarioPiso(
      prod.codigo_producto,
      prod.codigo_producto,
      -(Number(prod.fardos_produccion) || 0),
      -(Number(prod.kg_produccion) || 0)
    );
    if (prod.codigo_produccion) {
      await client
        .from('movimientos_pt')
        .delete()
        .eq('documento_referencia', prod.codigo_produccion)
        .eq('tipo_movimiento', 'Entrada Producción');
    }
  }
}

export async function fetchOpenDowntimes(): Promise<EventoParada[]> {
  const client = assertSupabase();
  const { data, error } = await client
    .from('eventos_parada')
    .select('*')
    .eq('estado', 'ABIERTO')
    .order('hora_parada', { ascending: false });

  if (error) throw new Error(error.message);
  return (data ?? []) as EventoParada[];
}

export interface OpenDowntimeInput {
  fecha: string;
  turno: string;
  linea: string;
  equipo: string;
  operador: string | null;
  supervisor: string | null;
  tipoEvento: string;
  tipoFalla: string;
  causa: string;
  observacion: string;
  marcarFueraServicio: boolean;
}

export async function openDowntimeEvent(input: OpenDowntimeInput) {
  const client = assertSupabase();

  const { data: existingCodesData } = await client
    .from('eventos_parada')
    .select('codigo_evento')
    .order('id', { ascending: false })
    .limit(200);

  const existingCodes = (existingCodesData ?? []).map(
    (r: { codigo_evento?: string }) => r.codigo_evento ?? ''
  );
  const codigoEvento = generateEventCode(existingCodes);

  const prioridad =
    input.tipoFalla === 'Mecánica' || input.tipoFalla === 'Eléctrica'
      ? 'ALTA'
      : 'MEDIA';

  const horaParada = new Date().toISOString();

  const payload = {
    codigo_evento: codigoEvento,
    fecha: input.fecha,
    turno: input.turno,
    linea: input.linea,
    equipo: input.equipo,
    operador: input.operador,
    supervisor: input.supervisor,
    tipo_evento: input.tipoEvento,
    tipo_falla: input.tipoFalla,
    causa: input.causa,
    observacion: input.observacion,
    prioridad,
    estado: 'ABIERTO',
    hora_parada: horaParada,
    fuera_servicio: input.marcarFueraServicio,
  };

  const { data: insertedEv, error: evError } = await client
    .from('eventos_parada')
    .insert(payload)
    .select('*')
    .single();

  if (evError) throw new Error(evError.message);

  if (input.marcarFueraServicio) {
    const { error: eqErr } = await client
      .from('equipos')
      .update({ estado: 'Inactiva' })
      .eq('codigo', input.equipo);

    if (eqErr) throw new Error(eqErr.message);

    const { error: histErr } = await client.from('historial_inactividad').insert({
      codigo: `IN-${codigoEvento}`,
      equipo: input.equipo,
      linea: input.linea,
      evento_codigo: codigoEvento,
      fecha_inicio: horaParada,
      motivo: `${input.tipoFalla}${input.causa ? `: ${input.causa}` : ''}`,
      estado: 'Inactiva',
      responsable: input.supervisor || input.operador || 'Sistema',
      observaciones: input.observacion || '',
    });

    if (histErr) throw new Error(histErr.message);
  }

  return insertedEv as EventoParada;
}

export async function closeDowntimeEvent(evento: EventoParada) {
  const client = assertSupabase();

  const horaOperativa = new Date();
  const horaParada = new Date(evento.hora_parada);
  const diffHours = Math.max(
    0,
    (horaOperativa.getTime() - horaParada.getTime()) / (1000 * 60 * 60)
  );
  const tiempoParadaHoras = Number(diffHours.toFixed(2));

  const { data, error } = await client
    .from('eventos_parada')
    .update({
      hora_operativa: horaOperativa.toISOString(),
      tiempo_parada_horas: tiempoParadaHoras,
      estado: 'CERRADO',
    })
    .eq('id', evento.id)
    .select('*')
    .single();

  if (error) throw new Error(error.message);

  if (evento.fuera_servicio) {
    await client
      .from('equipos')
      .update({ estado: 'Activa' })
      .eq('codigo', evento.equipo);

    await client
      .from('historial_inactividad')
      .update({
        fecha_fin: horaOperativa.toISOString(),
        estado: 'Activa',
      })
      .eq('evento_codigo', evento.codigo_evento);
  }

  return data as EventoParada;
}

export interface ManualDowntimeInput {
  fecha: string;
  turno: string;
  linea: string;
  equipo: string;
  operador: string | null;
  supervisor: string | null;
  tipoEvento: string;
  tipoFalla: string;
  causa: string;
  observacion: string;
  horaInicio: string;
  horaFin: string;
}

export async function createManualDowntimeEvent(input: ManualDowntimeInput) {
  const client = assertSupabase();

  const { startIso, endIso, hours } = calculateManualDowntimeHours(
    input.fecha,
    input.horaInicio,
    input.horaFin
  );

  const { data: existingCodesData } = await client
    .from('eventos_parada')
    .select('codigo_evento')
    .order('id', { ascending: false })
    .limit(200);

  const existingCodes = (existingCodesData ?? []).map(
    (r: { codigo_evento?: string }) => r.codigo_evento ?? ''
  );
  const codigoEvento = generateEventCode(existingCodes);

  const prioridad =
    input.tipoFalla === 'Mecánica' || input.tipoFalla === 'Eléctrica'
      ? 'ALTA'
      : 'MEDIA';

  const payload = {
    codigo_evento: codigoEvento,
    fecha: input.fecha,
    turno: input.turno,
    linea: input.linea,
    equipo: input.equipo,
    operador: input.operador,
    supervisor: input.supervisor,
    tipo_evento: input.tipoEvento,
    tipo_falla: input.tipoFalla,
    causa: input.causa,
    observacion: input.observacion,
    prioridad,
    estado: 'CERRADO',
    hora_parada: startIso,
    hora_operativa: endIso,
    tiempo_parada_horas: hours,
    fuera_servicio: false,
  };

  const { data, error } = await client
    .from('eventos_parada')
    .insert(payload)
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return data as EventoParada;
}

export async function fetchDowntimeHistory(
  fecha: string,
  turno?: string
): Promise<EventoParada[]> {
  const client = assertSupabase();
  let query = client
    .from('eventos_parada')
    .select('*')
    .eq('fecha', fecha)
    .order('hora_parada', { ascending: false });

  if (turno && turno !== 'all') {
    query = query.eq('turno', turno);
  }

  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []) as EventoParada[];
}

export async function updateDowntimeEvent(
  id: string | number,
  input: {
    fecha: string;
    turno: string;
    linea: string;
    equipo: string;
    tipoEvento: string;
    tipoFalla: string;
    causa: string;
    observacion: string;
    horaInicio: string;
    horaFin: string;
    estadoActual: string;
  }
): Promise<EventoParada> {
  const client = assertSupabase();

  const prioridad =
    input.tipoFalla === 'Mecánica' || input.tipoFalla === 'Eléctrica'
      ? 'ALTA'
      : 'MEDIA';

  const updatePayload: Record<string, unknown> = {
    fecha: input.fecha,
    turno: input.turno,
    linea: input.linea,
    equipo: input.equipo,
    tipo_evento: input.tipoEvento,
    tipo_falla: input.tipoFalla,
    causa: input.causa,
    observacion: input.observacion,
    prioridad,
  };

  if (input.horaInicio && input.horaFin) {
    const { startIso, endIso, hours } = calculateManualDowntimeHours(
      input.fecha,
      input.horaInicio,
      input.horaFin
    );
    updatePayload.hora_parada = startIso;
    updatePayload.hora_operativa = endIso;
    updatePayload.tiempo_parada_horas = hours;
    updatePayload.estado = 'CERRADO';
  } else if (input.horaInicio) {
    const start = new Date(`${input.fecha}T${input.horaInicio}:00`);
    if (Number.isFinite(start.getTime())) {
      updatePayload.hora_parada = start.toISOString();
    }
    updatePayload.estado = input.estadoActual || 'ABIERTO';
  }

  const { data, error } = await client
    .from('eventos_parada')
    .update(updatePayload)
    .eq('id', id)
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return data as EventoParada;
}

export async function deleteDowntimeEvent(evento: EventoParada) {
  const client = assertSupabase();

  if (evento.fuera_servicio && (evento.estado || '').toUpperCase() === 'ABIERTO') {
    await client
      .from('equipos')
      .update({ estado: 'Activa' })
      .eq('codigo', evento.equipo);
  }

  if (evento.codigo_evento) {
    await client
      .from('historial_inactividad')
      .delete()
      .eq('evento_codigo', evento.codigo_evento);
  }

  const { error } = await client
    .from('eventos_parada')
    .delete()
    .eq('id', evento.id);

  if (error) throw new Error(error.message);
}

export interface ReportFilter {
  fechaInicio: string;
  fechaFin: string;
  linea: string;
  equipo: string;
  codigoProducto: string;
  proveedor: string;
  turno: string;
}

export async function fetchReportData(filter: ReportFilter) {
  const client = assertSupabase();

  let maqQ = client
    .from('produccion_maquina')
    .select('*')
    .gte('fecha', filter.fechaInicio)
    .lte('fecha', filter.fechaFin)
    .order('fecha', { ascending: false });

  let diariaQ = client
    .from('produccion_diaria')
    .select('*')
    .gte('fecha', filter.fechaInicio)
    .lte('fecha', filter.fechaFin)
    .order('fecha', { ascending: false });

  let eventosQ = client
    .from('eventos_parada')
    .select('*')
    .gte('fecha', filter.fechaInicio)
    .lte('fecha', filter.fechaFin)
    .order('hora_parada', { ascending: false });

  let consumiblesQ = client
    .from('registro_consumibles')
    .select('*')
    .gte('fecha', filter.fechaInicio)
    .lte('fecha', filter.fechaFin)
    .order('fecha', { ascending: false });

  let movimientosQ = client
    .from('movimientos_pt')
    .select('*')
    .gte('fecha', filter.fechaInicio)
    .lte('fecha', filter.fechaFin)
    .order('fecha', { ascending: false });

  if (filter.linea && filter.linea !== 'all') {
    maqQ = maqQ.eq('linea', filter.linea);
    diariaQ = diariaQ.eq('linea', filter.linea);
    eventosQ = eventosQ.eq('linea', filter.linea);
    consumiblesQ = consumiblesQ.eq('linea', filter.linea);
  }
  if (filter.equipo && filter.equipo !== 'all') {
    maqQ = maqQ.eq('equipo', filter.equipo);
    eventosQ = eventosQ.eq('equipo', filter.equipo);
    consumiblesQ = consumiblesQ.eq('equipo', filter.equipo);
  }
  if (filter.codigoProducto && filter.codigoProducto !== 'all') {
    maqQ = maqQ.eq('codigo_producto', filter.codigoProducto);
    diariaQ = diariaQ.eq('codigo_producto', filter.codigoProducto);
    movimientosQ = movimientosQ.eq('codigo_producto', filter.codigoProducto);
  }
  if (filter.proveedor && filter.proveedor !== 'all') {
    maqQ = maqQ.eq('proveedor', filter.proveedor);
  }
  if (filter.turno && filter.turno !== 'all') {
    maqQ = maqQ.eq('turno', filter.turno);
    diariaQ = diariaQ.eq('turno', filter.turno);
    eventosQ = eventosQ.eq('turno', filter.turno);
    consumiblesQ = consumiblesQ.eq('turno', filter.turno);
    movimientosQ = movimientosQ.eq('turno', filter.turno);
  }

  const [maqRes, diariaRes, eventosRes, consumiblesRes, movimientosRes] =
    await Promise.all([maqQ, diariaQ, eventosQ, consumiblesQ, movimientosQ]);

  if (maqRes.error) throw new Error(maqRes.error.message);
  if (diariaRes.error) throw new Error(diariaRes.error.message);
  if (eventosRes.error) throw new Error(eventosRes.error.message);
  if (consumiblesRes.error) throw new Error(consumiblesRes.error.message);
  if (movimientosRes.error) throw new Error(movimientosRes.error.message);

  return {
    produccionMaquina: (maqRes.data ?? []) as ProduccionMaquina[],
    produccionDiaria: (diariaRes.data ?? []) as ProduccionDiaria[],
    eventosParada: (eventosRes.data ?? []) as EventoParada[],
    registroConsumibles: (consumiblesRes.data ?? []) as RegistroConsumible[],
    movimientosPT: (movimientosRes.data ?? []) as MovimientoPT[],
  };
}

// ======================================================
// CONSUMIBLES Y REPUESTOS POR MÁQUINA
// ======================================================

export async function fetchRegistroConsumibles(filters?: {
  fechaInicio?: string;
  fechaFin?: string;
}): Promise<RegistroConsumible[]> {
  const client = assertSupabase();
  let query = client
    .from('registro_consumibles')
    .select('*')
    .order('fecha', { ascending: false })
    .order('creado_en', { ascending: false });

  if (filters?.fechaInicio) {
    query = query.gte('fecha', filters.fechaInicio);
  }
  if (filters?.fechaFin) {
    query = query.lte('fecha', filters.fechaFin);
  }

  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []) as RegistroConsumible[];
}

export async function createRegistroConsumible(
  payload: Omit<RegistroConsumible, 'id' | 'creado_en'>
): Promise<RegistroConsumible> {
  const client = assertSupabase();
  const { data, error } = await client
    .from('registro_consumibles')
    .insert(payload)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data as RegistroConsumible;
}

export async function updateRegistroConsumible(
  id: string | number,
  payload: Partial<Omit<RegistroConsumible, 'id' | 'creado_en'>>
): Promise<RegistroConsumible> {
  const client = assertSupabase();
  const { data, error } = await client
    .from('registro_consumibles')
    .update(payload)
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data as RegistroConsumible;
}

export async function deleteRegistroConsumible(id: string | number) {
  const client = assertSupabase();
  const { error } = await client
    .from('registro_consumibles')
    .delete()
    .eq('id', id);
  if (error) throw new Error(error.message);
}

// ======================================================
// INVENTARIO EN PISO Y MOVIMIENTOS DE PRODUCTO TERMINADO
// ======================================================

async function adjustInventarioPiso(
  codigoProducto: string,
  presentacion: string,
  deltaFardos: number,
  deltaKg: number
) {
  const client = assertSupabase();
  const { data: existing, error: readErr } = await client
    .from('inventario_piso')
    .select('*')
    .eq('codigo_producto', codigoProducto)
    .maybeSingle();

  if (readErr) throw new Error(readErr.message);

  const nowIso = new Date().toISOString();

  if (existing) {
    const current = existing as InventarioPiso;
    const nextFardos = Math.max(
      0,
      Math.round((Number(current.stock_fardos) || 0) + deltaFardos)
    );
    const nextKg = Math.max(
      0,
      round2((Number(current.stock_kg) || 0) + deltaKg)
    );
    const { error: updErr } = await client
      .from('inventario_piso')
      .update({
        presentacion: current.presentacion || presentacion,
        stock_fardos: nextFardos,
        stock_kg: nextKg,
        ultima_actualizacion: nowIso,
      })
      .eq('codigo_producto', codigoProducto);
    if (updErr) throw new Error(updErr.message);
  } else {
    const { error: insErr } = await client.from('inventario_piso').insert({
      codigo_producto: codigoProducto,
      presentacion,
      stock_fardos: Math.max(0, Math.round(deltaFardos)),
      stock_kg: Math.max(0, round2(deltaKg)),
      bultos_por_paleta: 50,
      zona_ubicacion: 'Zona A',
      ultima_actualizacion: nowIso,
    });
    if (insErr) throw new Error(insErr.message);
  }
}

export async function updateInventarioPalletConfig(
  codigoProducto: string,
  bultosPorPaleta: number,
  zonaUbicacion?: string
): Promise<InventarioPiso> {
  const client = assertSupabase();
  const safeBultos = Math.max(1, Math.round(bultosPorPaleta));
  const payload: Record<string, unknown> = {
    bultos_por_paleta: safeBultos,
    ultima_actualizacion: new Date().toISOString(),
  };
  if (zonaUbicacion !== undefined) {
    payload.zona_ubicacion = zonaUbicacion.trim() || 'Zona A';
  }
  const { data, error } = await client
    .from('inventario_piso')
    .update(payload)
    .eq('codigo_producto', codigoProducto)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data as InventarioPiso;
}

export async function fetchInventarioPiso(): Promise<InventarioPiso[]> {
  const client = assertSupabase();
  const { data, error } = await client
    .from('inventario_piso')
    .select('*')
    .order('codigo_producto', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as InventarioPiso[];
}

export async function fetchMovimientosPT(filters?: {
  fechaInicio?: string;
  fechaFin?: string;
}): Promise<MovimientoPT[]> {
  const client = assertSupabase();
  let query = client
    .from('movimientos_pt')
    .select('*')
    .order('fecha', { ascending: false })
    .order('creado_en', { ascending: false });

  if (filters?.fechaInicio) {
    query = query.gte('fecha', filters.fechaInicio);
  }
  if (filters?.fechaFin) {
    query = query.lte('fecha', filters.fechaFin);
  }

  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []) as MovimientoPT[];
}

export async function registerInventarioMovimiento(input: {
  fecha: string;
  turno?: string | null;
  tipoMovimiento: Exclude<TipoMovimientoPT, 'Entrada Producción' | 'Ajuste'>;
  producto: Producto;
  cantidadFardos: number;
  cantidadKg: number;
  clienteDestino?: string;
  documentoReferencia?: string;
  observaciones?: string;
  responsable: string;
}): Promise<MovimientoPT> {
  const client = assertSupabase();

  if (input.cantidadFardos <= 0 && input.cantidadKg <= 0) {
    throw new Error('Ingresa una cantidad mayor a cero.');
  }

  if (input.tipoMovimiento === 'Despacho') {
    const { data: stockRow, error: stockErr } = await client
      .from('inventario_piso')
      .select('*')
      .eq('codigo_producto', input.producto.codigo)
      .maybeSingle();

    if (stockErr) throw new Error(stockErr.message);

    const availFardos = Number(stockRow?.stock_fardos) || 0;
    const availKg = Number(stockRow?.stock_kg) || 0;

    if (input.cantidadFardos > availFardos || input.cantidadKg > round2(availKg + 0.01)) {
      throw new Error(
        `Stock insuficiente en piso para ${input.producto.presentacion}. Disponible: ${availFardos} fardos (${availKg} kg).`
      );
    }

    await adjustInventarioPiso(
      input.producto.codigo,
      input.producto.presentacion,
      -input.cantidadFardos,
      -input.cantidadKg
    );
  } else if (input.tipoMovimiento === 'Devolución a Inventario') {
    await adjustInventarioPiso(
      input.producto.codigo,
      input.producto.presentacion,
      input.cantidadFardos,
      input.cantidadKg
    );
  }
  // 'Devolución a Reproceso' no suma al stock apto de inventario_piso

  const payload = {
    codigo_movimiento: generateMovementCode(input.fecha),
    fecha: input.fecha,
    turno: input.turno || null,
    tipo_movimiento: input.tipoMovimiento,
    codigo_producto: input.producto.codigo,
    presentacion: input.producto.presentacion,
    cantidad_fardos: Math.round(input.cantidadFardos),
    cantidad_kg: round2(input.cantidadKg),
    cliente_destino: input.clienteDestino?.trim() || null,
    documento_referencia: input.documentoReferencia?.trim() || null,
    observaciones: input.observaciones?.trim() || null,
    responsable: input.responsable,
  };

  const { data, error } = await client
    .from('movimientos_pt')
    .insert(payload)
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return data as MovimientoPT;
}

export async function updateMovimientoPT(
  existing: MovimientoPT,
  updates: {
    fecha: string;
    turno?: string | null;
    producto: Producto;
    cantidadFardos: number;
    cantidadKg: number;
    clienteDestino?: string;
    documentoReferencia?: string;
    observaciones?: string;
    responsable: string;
  }
): Promise<MovimientoPT> {
  const client = assertSupabase();
  if (!existing.id) throw new Error('Movimiento sin identificador.');
  if (updates.cantidadFardos <= 0 && updates.cantidadKg <= 0) {
    throw new Error('Ingresa una cantidad mayor a cero.');
  }

  const oldFardos = Number(existing.cantidad_fardos) || 0;
  const oldKg = Number(existing.cantidad_kg) || 0;
  const newFardos = Math.round(updates.cantidadFardos);
  const newKg = round2(updates.cantidadKg);

  // Ajustar stock si el movimiento afecta inventario disponible
  if (existing.tipo_movimiento === 'Despacho') {
    if (existing.codigo_producto === updates.producto.codigo) {
      const deltaFardos = newFardos - oldFardos;
      const deltaKg = round2(newKg - oldKg);
      if (deltaFardos > 0) {
        const { data: stockRow } = await client
          .from('inventario_piso')
          .select('stock_fardos, stock_kg')
          .eq('codigo_producto', updates.producto.codigo)
          .maybeSingle();
        const availF = Number(stockRow?.stock_fardos) || 0;
        if (deltaFardos > availF) {
          throw new Error(
            `Stock insuficiente para incrementar despacho en ${deltaFardos} bultos (disponible: ${availF}).`
          );
        }
      }
      await adjustInventarioPiso(
        updates.producto.codigo,
        updates.producto.presentacion,
        -deltaFardos,
        -deltaKg
      );
    } else {
      await adjustInventarioPiso(
        existing.codigo_producto,
        existing.presentacion,
        oldFardos,
        oldKg
      );
      await adjustInventarioPiso(
        updates.producto.codigo,
        updates.producto.presentacion,
        -newFardos,
        -newKg
      );
    }
  } else if (existing.tipo_movimiento === 'Devolución a Inventario') {
    if (existing.codigo_producto === updates.producto.codigo) {
      await adjustInventarioPiso(
        updates.producto.codigo,
        updates.producto.presentacion,
        newFardos - oldFardos,
        round2(newKg - oldKg)
      );
    } else {
      await adjustInventarioPiso(
        existing.codigo_producto,
        existing.presentacion,
        -oldFardos,
        -oldKg
      );
      await adjustInventarioPiso(
        updates.producto.codigo,
        updates.producto.presentacion,
        newFardos,
        newKg
      );
    }
  }

  const { data, error } = await client
    .from('movimientos_pt')
    .update({
      fecha: updates.fecha,
      turno: updates.turno || null,
      codigo_producto: updates.producto.codigo,
      presentacion: updates.producto.presentacion,
      cantidad_fardos: newFardos,
      cantidad_kg: newKg,
      cliente_destino: updates.clienteDestino?.trim() || null,
      documento_referencia: updates.documentoReferencia?.trim() || null,
      observaciones: updates.observaciones?.trim() || null,
      responsable: updates.responsable,
    })
    .eq('id', existing.id)
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return data as MovimientoPT;
}

export async function deleteMovimientoPT(mov: MovimientoPT) {
  const client = assertSupabase();
  if (!mov.id) return;

  const fardos = Number(mov.cantidad_fardos) || 0;
  const kg = Number(mov.cantidad_kg) || 0;

  if (mov.tipo_movimiento === 'Despacho') {
    await adjustInventarioPiso(mov.codigo_producto, mov.presentacion, fardos, kg);
  } else if (mov.tipo_movimiento === 'Devolución a Inventario') {
    await adjustInventarioPiso(mov.codigo_producto, mov.presentacion, -fardos, -kg);
  }

  const { error } = await client.from('movimientos_pt').delete().eq('id', mov.id);
  if (error) throw new Error(error.message);
}

export interface InitialInventoryRowInput {
  producto: Producto;
  stockFardos: number;
  stockKg: number;
  bultosPorPaleta: number;
  zonaUbicacion: string;
}

export interface SaveInitialInventoryResult {
  updatedCount: number;
  movementsLogged: number;
  totalBultos: number;
  totalKg: number;
  totalPaletas: number;
  totalSueltos: number;
  fecha: string;
}

export async function saveInitialInventoryBalance(input: {
  fecha: string;
  responsable: string;
  rows: InitialInventoryRowInput[];
}): Promise<SaveInitialInventoryResult> {
  const client = assertSupabase();
  if (!input.rows.length) {
    throw new Error('No hay productos activos para actualizar en el inventario inicial.');
  }

  const { data: existingData, error: readErr } = await client
    .from('inventario_piso')
    .select('*');
  if (readErr) throw new Error(readErr.message);

  const existingMap = new Map<string, InventarioPiso>();
  ((existingData ?? []) as InventarioPiso[]).forEach((row) => {
    existingMap.set(row.codigo_producto, row);
  });

  const nowIso = new Date().toISOString();
  const cleanDate = input.fecha.replace(/-/g, '');
  const batchRand = Math.floor(1000 + Math.random() * 9000);

  let updatedCount = 0;
  let totalBultos = 0;
  let totalKg = 0;
  let totalPaletas = 0;
  let totalSueltos = 0;

  const movementPayloads: Array<{
    codigo_movimiento: string;
    fecha: string;
    turno: string;
    tipo_movimiento: TipoMovimientoPT;
    codigo_producto: string;
    presentacion: string;
    cantidad_fardos: number;
    cantidad_kg: number;
    cliente_destino: string;
    documento_referencia: string;
    observaciones: string;
    responsable: string;
  }> = [];

  for (let idx = 0; idx < input.rows.length; idx += 1) {
    const item = input.rows[idx];
    const safeFardos = Math.max(0, Math.round(Number(item.stockFardos) || 0));
    const safeKg = Math.max(0, round2(Number(item.stockKg) || 0));
    const safeCap = Math.max(1, Math.round(Number(item.bultosPorPaleta) || 50));
    const safeZona = item.zonaUbicacion.trim() || 'Zona A';

    const existing = existingMap.get(item.producto.codigo);
    const prevFardos = Number(existing?.stock_fardos) || 0;

    if (existing) {
      const { error: updErr } = await client
        .from('inventario_piso')
        .update({
          presentacion: item.producto.presentacion,
          stock_fardos: safeFardos,
          stock_kg: safeKg,
          bultos_por_paleta: safeCap,
          zona_ubicacion: safeZona,
          ultima_actualizacion: nowIso,
        })
        .eq('codigo_producto', item.producto.codigo);
      if (updErr) throw new Error(updErr.message);
    } else {
      const { error: insErr } = await client.from('inventario_piso').insert({
        codigo_producto: item.producto.codigo,
        presentacion: item.producto.presentacion,
        stock_fardos: safeFardos,
        stock_kg: safeKg,
        bultos_por_paleta: safeCap,
        zona_ubicacion: safeZona,
        ultima_actualizacion: nowIso,
      });
      if (insErr) throw new Error(insErr.message);
    }

    updatedCount += 1;
    totalBultos += safeFardos;
    totalKg = round2(totalKg + safeKg);
    const paletas = Math.floor(safeFardos / safeCap);
    const sueltos = safeFardos % safeCap;
    totalPaletas += paletas;
    totalSueltos += sueltos;

    if (safeFardos > 0 || prevFardos !== safeFardos) {
      const seq = String(idx + 1).padStart(2, '0');
      movementPayloads.push({
        codigo_movimiento: `AP-${cleanDate}-${batchRand}-${seq}`,
        fecha: input.fecha,
        turno: 'Apertura',
        tipo_movimiento: 'Ajuste',
        codigo_producto: item.producto.codigo,
        presentacion: item.producto.presentacion,
        cantidad_fardos: safeFardos,
        cantidad_kg: safeKg,
        cliente_destino: safeZona,
        documento_referencia: 'SALDO INICIAL APERTURA',
        observaciones: `Saldo de apertura en piso: ${safeFardos} bultos (${safeKg} kg) · ${paletas} P + ${sueltos} S · Prev: ${prevFardos}`,
        responsable: input.responsable,
      });
    }
  }

  if (movementPayloads.length > 0) {
    const { error: movErr } = await client
      .from('movimientos_pt')
      .insert(movementPayloads);
    if (movErr) throw new Error(movErr.message);
  }

  return {
    updatedCount,
    movementsLogged: movementPayloads.length,
    totalBultos,
    totalKg,
    totalPaletas,
    totalSueltos,
    fecha: input.fecha,
  };
}

export interface CleanOperationalResetResult {
  deletedTables: string[];
  equiposReactivated: boolean;
  inventarioPisoPreserved: boolean;
  executedAt: string;
}

export async function executeCleanOperationalReset(input: {
  adminUserId: string | number;
  adminPassword: string;
  conservarInventarioPiso: boolean;
}): Promise<CleanOperationalResetResult> {
  const client = assertSupabase();

  if (
    input.adminUserId === undefined ||
    input.adminUserId === null ||
    String(input.adminUserId).trim() === '' ||
    !input.adminPassword
  ) {
    throw new Error('Contraseña de administrador incorrecta. Operación cancelada.');
  }

  // 1. Verificación estricta contra usuarios_sistema en Supabase
  const { data: adminRecord, error: authErr } = await client
    .from('usuarios_sistema')
    .select('id, usuario, nombre_completo, clave, rol, activo')
    .eq('id', input.adminUserId)
    .eq('rol', 'Administrador')
    .eq('activo', true)
    .maybeSingle();

  if (authErr) {
    throw new Error(
      `No se pudo verificar la cuenta de administrador en Supabase: ${authErr.message}`
    );
  }

  const userRow = adminRecord as UsuarioSistema | null;
  if (
    !userRow ||
    userRow.activo !== true ||
    normalizeUserRole(userRow.rol) !== 'Administrador' ||
    userRow.clave !== input.adminPassword
  ) {
    throw new Error('Contraseña de administrador incorrecta. Operación cancelada.');
  }

  // 2. Borrar únicamente registros operativos en orden seguro de dependencias
  const operationalTables = [
    'produccion_maquina',
    'produccion_diaria',
    'historial_inactividad',
    'eventos_parada',
    'registro_consumibles',
    'movimientos_pt',
  ] as const;

  for (const table of operationalTables) {
    const { error: delErr } = await client
      .from(table)
      .delete()
      .not('id', 'is', null);
    if (delErr) {
      throw new Error(`Error al limpiar ${table}: ${delErr.message}`);
    }
  }

  // 3. Reactivar todos los equipos en catálogo
  const { error: eqErr } = await client
    .from('equipos')
    .update({ estado: 'Activa' })
    .not('codigo', 'is', null);

  if (eqErr) {
    throw new Error(`Error al reactivar equipos: ${eqErr.message}`);
  }

  // 4. Respetar la casilla "Conservar inventario inicial en piso"
  if (!input.conservarInventarioPiso) {
    const { error: invErr } = await client
      .from('inventario_piso')
      .update({
        stock_fardos: 0,
        stock_kg: 0,
        ultima_actualizacion: new Date().toISOString(),
      })
      .not('codigo_producto', 'is', null);

    if (invErr) {
      throw new Error(
        `Error al reiniciar saldos en inventario_piso: ${invErr.message}`
      );
    }
  }

  return {
    deletedTables: [...operationalTables],
    equiposReactivated: true,
    inventarioPisoPreserved: input.conservarInventarioPiso,
    executedAt: new Date().toISOString(),
  };
}

// ======================================================
// ÁREAS / ZONAS DE ALMACÉN (zonas_almacen)
// ======================================================

export async function fetchZonasAlmacen(): Promise<ZonaAlmacen[]> {
  const client = assertSupabase();
  const { data, error } = await client
    .from('zonas_almacen')
    .select('*')
    .order('codigo', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as ZonaAlmacen[];
}

export async function upsertZonaAlmacen(
  payload: {
    codigo: string;
    nombre: string;
    descripcion: string;
    capacidad_paletas: number;
    activa?: boolean;
  },
  id?: string
): Promise<ZonaAlmacen> {
  const client = assertSupabase();
  const cleanPayload = {
    codigo: payload.codigo.trim().toUpperCase(),
    nombre: payload.nombre.trim(),
    descripcion: payload.descripcion.trim() || null,
    capacidad_paletas: Math.max(1, Math.round(Number(payload.capacidad_paletas) || 1)),
    activa: payload.activa ?? true,
  };

  if (!cleanPayload.codigo || !cleanPayload.nombre) {
    throw new Error('Debes ingresar código y nombre del área de almacén.');
  }

  if (id) {
    const { data, error } = await client
      .from('zonas_almacen')
      .update(cleanPayload)
      .eq('id', id)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return data as ZonaAlmacen;
  }

  const { data, error } = await client
    .from('zonas_almacen')
    .insert(cleanPayload)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data as ZonaAlmacen;
}

export async function toggleZonaAlmacenActiva(
  zona: ZonaAlmacen
): Promise<ZonaAlmacen> {
  const client = assertSupabase();
  const { data, error } = await client
    .from('zonas_almacen')
    .update({ activa: !zona.activa })
    .eq('id', zona.id)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data as ZonaAlmacen;
}

// ======================================================
// CONFIGURACIÓN DEL SISTEMA
// ======================================================

export async function fetchCompanyProfile(): Promise<CompanyProfile> {
  const client = getSupabaseClient();
  if (!getIsSupabaseConfigured() || !client) {
    return { nombreEmpresa: '', descripcionEmpresa: '' };
  }

  const { data, error } = await client
    .from('configuracion_sistema')
    .select('clave, valor')
    .in('clave', ['nombre_empresa', 'descripcion_empresa']);

  if (error || !data) {
    return { nombreEmpresa: '', descripcionEmpresa: '' };
  }

  let nombreEmpresa = '';
  let descripcionEmpresa = '';
  for (const row of data as Array<{ clave: string; valor: string | null }>) {
    if (row.clave === 'nombre_empresa' && row.valor) {
      nombreEmpresa = String(row.valor).trim();
    } else if (row.clave === 'descripcion_empresa' && row.valor) {
      descripcionEmpresa = String(row.valor).trim();
    }
  }

  const profile = { nombreEmpresa, descripcionEmpresa };
  setRemoteCompanyProfile(profile);
  return profile;
}

async function upsertConfigKeyValue(clave: string, valor: string): Promise<void> {
  const client = assertSupabase();
  const { data: existing } = await client
    .from('configuracion_sistema')
    .select('clave')
    .eq('clave', clave)
    .maybeSingle();

  if (existing) {
    const { error } = await client
      .from('configuracion_sistema')
      .update({ valor })
      .eq('clave', clave);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await client.from('configuracion_sistema').insert({
      clave,
      valor,
    });
    if (error) throw new Error(error.message);
  }
}

export async function saveCompanyProfile(
  profile: CompanyProfile
): Promise<CompanyProfile> {
  const nombreEmpresa = profile.nombreEmpresa.trim();
  const descripcionEmpresa = profile.descripcionEmpresa.trim();

  if (!nombreEmpresa) {
    throw new Error('Ingresa el Nombre de la Empresa / Planta.');
  }

  await upsertConfigKeyValue('nombre_empresa', nombreEmpresa);
  await upsertConfigKeyValue('descripcion_empresa', descripcionEmpresa);

  const saved = { nombreEmpresa, descripcionEmpresa };
  setRemoteCompanyProfile(saved);
  return saved;
}

export async function fetchMostrarCostosConsumibles(): Promise<boolean> {
  const client = getSupabaseClient();
  if (!getIsSupabaseConfigured() || !client) return false;
  const { data, error } = await client
    .from('configuracion_sistema')
    .select('clave, valor')
    .eq('clave', 'mostrar_costos_consumibles')
    .maybeSingle();

  if (error || !data) return false;
  return String(data.valor).trim().toLowerCase() === 'true';
}

export async function setMostrarCostosConsumibles(enabled: boolean): Promise<boolean> {
  const strVal = enabled ? 'true' : 'false';
  await upsertConfigKeyValue('mostrar_costos_consumibles', strVal);
  return enabled;
}

export type ConfigTableName =
  | 'lineas'
  | 'equipos'
  | 'turnos'
  | 'productos'
  | 'materiales'
  | 'personal'
  | 'causas_parada'
  | 'consumibles_catalogo';

const PRIMARY_KEY_BY_TABLE: Record<ConfigTableName, string> = {
  lineas: 'codigo',
  equipos: 'codigo',
  turnos: 'codigo',
  productos: 'codigo',
  materiales: 'id',
  personal: 'id',
  causas_parada: 'id',
  consumibles_catalogo: 'id',
};

export async function upsertCatalogRow(
  table: ConfigTableName,
  payload: Record<string, unknown>,
  keyValue?: string | number
) {
  const client = assertSupabase();
  const pk = PRIMARY_KEY_BY_TABLE[table];

  if (keyValue !== undefined && keyValue !== null && keyValue !== '') {
    const { data, error } = await client
      .from(table)
      .update(payload)
      .eq(pk, keyValue)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return data;
  }

  const { data, error } = await client
    .from(table)
    .insert(payload)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function toggleCatalogRowStatus(
  table: ConfigTableName,
  row: Record<string, unknown>
) {
  const client = assertSupabase();
  const pk = PRIMARY_KEY_BY_TABLE[table];
  const keyValue = row[pk] as string | number;

  if (table === 'consumibles_catalogo') {
    const currentActivo = row.activo !== false;
    const { data, error } = await client
      .from(table)
      .update({ activo: !currentActivo })
      .eq(pk, keyValue)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return data;
  }

  const currentEstado = String(row.estado || 'Activa');
  const isCurrentlyActive = !['inactivo', 'inactiva'].includes(
    currentEstado.toLowerCase()
  );

  const nextEstado =
    table === 'equipos'
      ? isCurrentlyActive
        ? 'Inactiva'
        : 'Activa'
      : isCurrentlyActive
      ? 'Inactivo'
      : 'Activo';

  const { data, error } = await client
    .from(table)
    .update({ estado: nextEstado })
    .eq(pk, keyValue)
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return data;
}

export function normalizeUserRole(raw: string): UserRole {
  const clean = (raw || '').trim().toLowerCase();
  if (clean.includes('admin')) return 'Administrador';
  if (clean.includes('analista')) return 'Analista Técnico';
  if (clean.includes('oper')) return 'Operador';
  return 'Lector';
}

function toUserSession(row: UsuarioSistema): UserSession {
  return {
    id: row.id,
    usuario: row.usuario,
    nombre_completo: row.nombre_completo,
    rol: normalizeUserRole(row.rol),
    linea_asignada: row.linea_asignada?.trim() || 'Todas',
  };
}

export async function loginWithCredentials(
  usuario: string,
  clave: string
): Promise<UserSession> {
  const client = assertSupabase();
  const cleanUsuario = usuario.trim();
  if (!cleanUsuario || !clave) {
    throw new Error('Usuario o contraseña incorrectos.');
  }

  const escapedForIlike = cleanUsuario.replace(/[%_\\]/g, '\\$&');
  const { data, error } = await client
    .from('usuarios_sistema')
    .select('id, usuario, nombre_completo, clave, rol, linea_asignada, activo')
    .ilike('usuario', `%${escapedForIlike}%`)
    .eq('activo', true)
    .limit(20);

  if (error) throw new Error(error.message);

  const normalizedTarget = cleanUsuario.toLowerCase();
  const match = ((data ?? []) as UsuarioSistema[]).find(
    (row) =>
      (row.usuario || '').trim().toLowerCase() === normalizedTarget &&
      row.clave === clave &&
      row.activo === true
  );

  if (!match) {
    throw new Error('Usuario o contraseña incorrectos.');
  }

  return toUserSession(match);
}

export async function verifyActiveSession(
  userId: string | number
): Promise<UserSession | null> {
  const client = assertSupabase();
  const { data, error } = await client
    .from('usuarios_sistema')
    .select('id, usuario, nombre_completo, rol, linea_asignada, activo')
    .eq('id', userId)
    .maybeSingle();

  if (error || !data) return null;
  const record = data as UsuarioSistema;
  if (!record.activo) return null;
  return toUserSession(record);
}

export async function fetchUsuariosSistema(): Promise<UsuarioSistema[]> {
  const client = assertSupabase();
  const { data, error } = await client
    .from('usuarios_sistema')
    .select('id, usuario, nombre_completo, rol, linea_asignada, activo')
    .order('nombre_completo', { ascending: true });

  if (error) throw new Error(error.message);
  return (data ?? []) as UsuarioSistema[];
}

export async function upsertUsuarioSistema(
  payload: {
    usuario: string;
    nombre_completo: string;
    clave?: string;
    rol: UserRole;
    linea_asignada: string;
    activo?: boolean;
  },
  id?: string | number
): Promise<UsuarioSistema> {
  const client = assertSupabase();

  if (id !== undefined && id !== null && id !== '') {
    const updateBody: Record<string, unknown> = {
      usuario: payload.usuario,
      nombre_completo: payload.nombre_completo,
      rol: payload.rol,
      linea_asignada: payload.linea_asignada,
    };
    if (payload.clave && payload.clave.trim() !== '') {
      updateBody.clave = payload.clave;
    }

    const { data, error } = await client
      .from('usuarios_sistema')
      .update(updateBody)
      .eq('id', id)
      .select('id, usuario, nombre_completo, rol, linea_asignada, activo')
      .single();

    if (error) throw new Error(error.message);
    return data as UsuarioSistema;
  }

  if (!payload.clave || payload.clave.trim() === '') {
    throw new Error('Debes asignar una contraseña para el nuevo usuario.');
  }

  const { data, error } = await client
    .from('usuarios_sistema')
    .insert({
      usuario: payload.usuario,
      nombre_completo: payload.nombre_completo,
      clave: payload.clave,
      rol: payload.rol,
      linea_asignada: payload.linea_asignada,
      activo: payload.activo ?? true,
    })
    .select('id, usuario, nombre_completo, rol, linea_asignada, activo')
    .single();

  if (error) throw new Error(error.message);
  return data as UsuarioSistema;
}

export async function toggleUsuarioSistemaActivo(
  user: UsuarioSistema
): Promise<UsuarioSistema> {
  const client = assertSupabase();
  const { data, error } = await client
    .from('usuarios_sistema')
    .update({ activo: !user.activo })
    .eq('id', user.id)
    .select('id, usuario, nombre_completo, rol, linea_asignada, activo')
    .single();

  if (error) throw new Error(error.message);
  return data as UsuarioSistema;
}

