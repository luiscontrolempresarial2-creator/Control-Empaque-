export interface Linea {
  codigo: string;
  nombre: string;
  capacidad_kg_hora?: number | null;
  capacidad_fardos_hora?: number | null;
  estado?: string | null;
}

export interface Equipo {
  codigo: string;
  linea: string;
  tipo_equipo?: string | null;
  capacidad_kg_hora?: number | null;
  capacidad_fardos_hora?: number | null;
  estado?: string | null; // 'Activa' | 'Inactiva'
}

export interface Turno {
  codigo: string;
  nombre: string;
  hora_inicio?: string | null;
  hora_fin?: string | null;
  horas: number;
  estado?: string | null;
}

export interface Personal {
  id: string | number;
  codigo?: string | null;
  nombre: string;
  rol: string; // 'Operador' | 'Supervisor'
  linea?: string | null;
  estado?: string | null;
}

export interface Producto {
  codigo: string;
  presentacion: string;
  paquetes_por_fardo: number;
  peso_unitario: number;
  codigo_material_primario?: string | null;
  codigo_material_secundario?: string | null;
  estado?: string | null;
}

export interface Material {
  id: string | number;
  codigo: string;
  tipo_material?: string | null; // 'Primario' | 'Secundario'
  presentacion?: string | null;
  referencia?: string | null;
  proveedor?: string | null;
  estado?: string | null;
}

export interface CausaParada {
  id: string | number;
  tipo_evento?: string | null;
  tipo_falla?: string | null;
  causa: string;
  estado?: string | null;
}

export interface EventoParada {
  id: string | number;
  codigo_evento: string;
  fecha: string;
  turno: string;
  linea: string;
  equipo: string;
  operador?: string | null;
  supervisor?: string | null;
  tipo_evento: string;
  tipo_falla: string;
  causa?: string | null;
  observacion?: string | null;
  prioridad: string; // 'ALTA' | 'MEDIA' | 'BAJA'
  estado: string; // 'ABIERTO' | 'CERRADO'
  hora_parada: string;
  hora_operativa?: string | null;
  tiempo_parada_horas?: number | null;
  fuera_servicio?: boolean | null;
}

export interface HistorialInactividad {
  id?: string | number;
  codigo?: string | null;
  equipo: string;
  linea: string;
  evento_codigo?: string | null;
  fecha_inicio: string;
  fecha_fin?: string | null;
  motivo: string;
  estado?: string | null;
  responsable?: string | null;
  observaciones?: string | null;
}

export interface ProduccionDiaria {
  id?: string | number;
  codigo_produccion: string;
  fecha: string;
  turno: string;
  linea: string;
  maquina1?: string | null;
  maquina2?: string | null;
  enfardadora?: string | null;
  codigo_producto: string;
  operador?: string | null;
  supervisor?: string | null;
  paquetes_m1: number;
  paquetes_m2: number;
  paquetes_por_fardo: number;
  peso_unitario: number;
  fardos_produccion: number;
  kg_produccion: number;
  horas_programadas: number;
  tiempo_parada_linea: number;
  horas_efectivas_linea: number;
  kg_hora_linea: number;
  fardos_hora_linea: number;
  codigo_mat_m1?: string | null;
  bobinas_m1: number;
  peso_m1: number;
  merma_m1: number;
  codigo_mat_m2?: string | null;
  bobinas_m2: number;
  peso_m2: number;
  merma_m2: number;
  codigo_mat_sec?: string | null;
  bobinas_sec: number;
  peso_sec: number;
  merma_sec: number;
  rend_mat_m1: number;
  rend_mat_m2: number;
  rend_mat_linea: number;
  rend_mat_sec: number;
  observaciones?: string | null;
  creado_en?: string | null;
}

export interface ProduccionMaquina {
  id?: string | number;
  produccion_id?: string | number | null;
  fecha: string;
  turno: string;
  linea: string;
  equipo: string;
  codigo_producto: string;
  presentacion?: string | null;
  paquetes: number;
  kg_produccion: number;
  codigo_material?: string | null;
  proveedor?: string | null;
  peso_material: number;
  merma_material: number;
  rend_material: number;
  horas_programadas: number;
  tiempo_parada: number;
}

export interface ConsumibleCatalogo {
  id: string | number;
  codigo: string;
  descripcion: string;
  categoria: string;
  unidad: string;
  costo_unitario: number;
  activo: boolean;
}

export interface RegistroConsumible {
  id?: string | number;
  fecha: string;
  turno: string;
  linea: string;
  equipo: string;
  codigo_consumible: string;
  cantidad: number;
  motivo_cambio: string;
  operador?: string | null;
  observaciones?: string | null;
  creado_en?: string | null;
}

export interface InventarioPiso {
  codigo_producto: string;
  presentacion: string;
  stock_fardos: number;
  stock_kg: number;
  bultos_por_paleta?: number | null;
  zona_ubicacion?: string | null;
  ultima_actualizacion?: string | null;
}

export type TipoMovimientoPT =
  | 'Entrada Producción'
  | 'Despacho'
  | 'Devolución a Inventario'
  | 'Devolución a Reproceso'
  | 'Ajuste';

export interface MovimientoPT {
  id?: string | number;
  codigo_movimiento: string;
  fecha: string;
  turno?: string | null;
  tipo_movimiento: TipoMovimientoPT | string;
  codigo_producto: string;
  presentacion: string;
  cantidad_fardos: number;
  cantidad_kg: number;
  cliente_destino?: string | null;
  documento_referencia?: string | null;
  observaciones?: string | null;
  responsable?: string | null;
  creado_en?: string | null;
}

export interface ZonaAlmacen {
  id: string;
  codigo: string;
  nombre: string;
  descripcion?: string | null;
  capacidad_paletas: number;
  activa: boolean;
}

export interface CatalogosState {
  lineas: Linea[];
  equipos: Equipo[];
  turnos: Turno[];
  personal: Personal[];
  productos: Producto[];
  materiales: Material[];
  causasParada: CausaParada[];
  consumibles: ConsumibleCatalogo[];
  zonasAlmacen: ZonaAlmacen[];
}

export type UserRole =
  | 'Administrador'
  | 'Analista Técnico'
  | 'Operador'
  | 'Lector';

export interface UsuarioSistema {
  id: string | number;
  usuario: string;
  nombre_completo: string;
  clave?: string;
  rol: UserRole | string;
  linea_asignada?: string | null;
  activo: boolean;
}

export interface UserSession {
  id: string | number;
  usuario: string;
  nombre_completo: string;
  rol: UserRole;
  linea_asignada: string;
}

export type ThemeId =
  | 'industrial-claro'
  | 'modo-oscuro'
  | 'azul-corporativo'
  | 'verde-esmeralda'
  | 'grafito-ambar';

export type AppScreen =
  | 'dashboard'
  | 'produccion'
  | 'paradas'
  | 'consumibles'
  | 'inventario'
  | 'informes'
  | 'configuracion'
  | 'ajustes';

