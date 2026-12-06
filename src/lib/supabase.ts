import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const SUPABASE_URL_STORAGE_KEY = 'supabase_url';
export const SUPABASE_ANON_KEY_STORAGE_KEY = 'supabase_anon_key';
export const SUPABASE_COMPANY_STORAGE_KEY = 'supabase_company_name';

const ENV_RAW_SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const ENV_RAW_SUPABASE_ANON_KEY = (
  import.meta.env.VITE_SUPABASE_ANON_KEY || ''
).trim();
export const ENV_NOMBRE_EMPRESA = (
  import.meta.env.VITE_NOMBRE_EMPRESA || ''
).trim();

const FALLBACK_SUPABASE_URL = 'https://iasxoqsmtflplmmcpmar.supabase.co';
const FALLBACK_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imlhc3hvcXNtdGZscGxtbWNwbWFyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY0MjUwNTksImV4cCI6MjExMjAwMTA1OX0.MtrODpBxfCIGAoQN83g_Sf5kjm0hdcPDOtV25HqTjTk';

export const DEFAULT_SUPABASE_URL = (
  ENV_RAW_SUPABASE_URL || FALLBACK_SUPABASE_URL
)
  .trim()
  .replace(/\/rest\/v1\/?$/i, '')
  .replace(/\/+$/, '');

export const DEFAULT_SUPABASE_ANON_KEY = (
  ENV_RAW_SUPABASE_ANON_KEY || FALLBACK_SUPABASE_ANON_KEY
).trim();

export const DEFAULT_COMPANY_NAME =
  ENV_NOMBRE_EMPRESA || 'Planta Principal (Predeterminada)';

export type SupabaseConfigSource = 'env' | 'localStorage' | 'default';

export interface ActiveSupabaseConfig {
  companyName: string;
  url: string;
  anonKey: string;
  isCustom: boolean;
  isConfigured: boolean;
  source: SupabaseConfigSource;
}

export interface CompanyProfile {
  nombreEmpresa: string;
  descripcionEmpresa: string;
}

export function normalizeSupabaseUrl(rawUrl: string): string {
  return rawUrl
    .trim()
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/+$/, '');
}

export function validateSupabaseCredentials(
  rawUrl: string,
  rawAnonKey: string
): { url: string; anonKey: string } {
  const cleanedUrl = normalizeSupabaseUrl(rawUrl);
  const cleanedKey = rawAnonKey.trim();

  if (!cleanedUrl) {
    throw new Error('Ingresa la URL del proyecto de Supabase.');
  }

  let parsed: URL;
  try {
    parsed = new URL(cleanedUrl);
  } catch {
    throw new Error(
      'La URL de Supabase no es válida. Ejemplo: https://tu-proyecto.supabase.co'
    );
  }

  const isLocalHost =
    parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';

  if (parsed.protocol !== 'https:' && !(isLocalHost && parsed.protocol === 'http:')) {
    throw new Error(
      'Por seguridad, la URL de Supabase debe comenzar con https://'
    );
  }

  if (parsed.username || parsed.password) {
    throw new Error(
      'La URL de Supabase no debe contener credenciales incrustadas.'
    );
  }

  if (!cleanedKey || /\s/.test(cleanedKey)) {
    throw new Error('Ingresa una Supabase Anon Key válida sin espacios.');
  }

  if (
    cleanedUrl.includes('[PEGA_AQUI') ||
    cleanedKey.includes('[PEGA_AQUI')
  ) {
    throw new Error('Las credenciales contienen marcadores sin reemplazar.');
  }

  return {
    url: parsed.origin + (parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '')),
    anonKey: cleanedKey,
  };
}

function safeGetStorage(key: string): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const val = window.localStorage.getItem(key);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

function safeSetStorage(key: string, value: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, value);
  } catch {
    // Ignorar errores en modo privado
  }
}

function safeRemoveStorage(key: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(key);
  } catch {
    // Ignorar errores en modo privado
  }
}

function resolveInitialConfig(): ActiveSupabaseConfig {
  // 1. Prioridad máxima: Variables de entorno (Vercel / .env)
  if (
    ENV_RAW_SUPABASE_URL &&
    ENV_RAW_SUPABASE_ANON_KEY &&
    !ENV_RAW_SUPABASE_URL.includes('[PEGA_AQUI') &&
    !ENV_RAW_SUPABASE_ANON_KEY.includes('[PEGA_AQUI')
  ) {
    try {
      const validEnv = validateSupabaseCredentials(
        ENV_RAW_SUPABASE_URL,
        ENV_RAW_SUPABASE_ANON_KEY
      );
      return {
        companyName: ENV_NOMBRE_EMPRESA || 'Planta Principal',
        url: validEnv.url,
        anonKey: validEnv.anonKey,
        isCustom: false,
        isConfigured: true,
        source: 'env',
      };
    } catch {
      // Si las variables de entorno tienen formato inválido, continuar con el siguiente nivel
    }
  }

  // 2. Segunda prioridad: Credenciales guardadas dinámicamente en localStorage
  const storedUrl = safeGetStorage(SUPABASE_URL_STORAGE_KEY);
  const storedKey = safeGetStorage(SUPABASE_ANON_KEY_STORAGE_KEY);
  const storedCompany = safeGetStorage(SUPABASE_COMPANY_STORAGE_KEY);

  if (storedUrl && storedKey) {
    try {
      const valid = validateSupabaseCredentials(storedUrl, storedKey);
      return {
        companyName: storedCompany || ENV_NOMBRE_EMPRESA || 'Empresa Conectada',
        url: valid.url,
        anonKey: valid.anonKey,
        isCustom: true,
        isConfigured: true,
        source: 'localStorage',
      };
    } catch {
      // Si las credenciales guardadas estaban corruptas, usar respaldo por defecto
    }
  }

  // 3. Respaldo predeterminado
  const fallbackUrl = normalizeSupabaseUrl(FALLBACK_SUPABASE_URL);
  const fallbackKey = FALLBACK_SUPABASE_ANON_KEY.trim();
  const defaultConfigured =
    Boolean(fallbackUrl) &&
    Boolean(fallbackKey) &&
    !fallbackUrl.includes('[PEGA_AQUI') &&
    !fallbackKey.includes('[PEGA_AQUI') &&
    /^https?:\/\//i.test(fallbackUrl);

  return {
    companyName: DEFAULT_COMPANY_NAME,
    url: fallbackUrl,
    anonKey: fallbackKey,
    isCustom: false,
    isConfigured: defaultConfigured,
    source: 'default',
  };
}

function buildSupabaseClient(url: string, anonKey: string): SupabaseClient {
  return createClient(url, anonKey, {
    auth: {
      persistSession: false,
    },
  });
}

let activeConfig: ActiveSupabaseConfig = resolveInitialConfig();
let remoteCompanyProfile: CompanyProfile | null = null;

export let SUPABASE_URL = activeConfig.url;
export let SUPABASE_ANON_KEY = activeConfig.anonKey;
export let isSupabaseConfigured = activeConfig.isConfigured;

export let supabase: SupabaseClient | null = activeConfig.isConfigured
  ? buildSupabaseClient(activeConfig.url, activeConfig.anonKey)
  : null;

const configListeners = new Set<() => void>();

function notifyConfigListeners() {
  configListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignorar errores de suscriptores
    }
  });
}

export function subscribeSupabaseConfig(listener: () => void): () => void {
  configListeners.add(listener);
  return () => {
    configListeners.delete(listener);
  };
}

export function getActiveSupabaseConfig(): ActiveSupabaseConfig {
  return activeConfig;
}

export function getDisplayCompanyProfile(): CompanyProfile {
  const remoteName = remoteCompanyProfile?.nombreEmpresa?.trim() || '';
  const remoteDesc = remoteCompanyProfile?.descripcionEmpresa?.trim() || '';
  return {
    nombreEmpresa: remoteName || activeConfig.companyName || DEFAULT_COMPANY_NAME,
    descripcionEmpresa: remoteDesc,
  };
}

export function setRemoteCompanyProfile(profile: CompanyProfile | null): void {
  if (!profile) {
    remoteCompanyProfile = null;
  } else {
    remoteCompanyProfile = {
      nombreEmpresa: profile.nombreEmpresa.trim(),
      descripcionEmpresa: profile.descripcionEmpresa.trim(),
    };
  }
  notifyConfigListeners();
}

export function getSupabaseClient(): SupabaseClient | null {
  return supabase;
}

export function getIsSupabaseConfigured(): boolean {
  return isSupabaseConfigured;
}

export function reinitializeSupabaseClient(next?: {
  url: string;
  anonKey: string;
  companyName?: string;
}): ActiveSupabaseConfig {
  remoteCompanyProfile = null;

  if (next) {
    const valid = validateSupabaseCredentials(next.url, next.anonKey);
    const cleanCompany =
      (next.companyName || '').trim() || ENV_NOMBRE_EMPRESA || 'Empresa Conectada';

    safeSetStorage(SUPABASE_URL_STORAGE_KEY, valid.url);
    safeSetStorage(SUPABASE_ANON_KEY_STORAGE_KEY, valid.anonKey);
    safeSetStorage(SUPABASE_COMPANY_STORAGE_KEY, cleanCompany);

    activeConfig = {
      companyName: cleanCompany,
      url: valid.url,
      anonKey: valid.anonKey,
      isCustom: true,
      isConfigured: true,
      source: 'localStorage',
    };
  } else {
    activeConfig = resolveInitialConfig();
  }

  SUPABASE_URL = activeConfig.url;
  SUPABASE_ANON_KEY = activeConfig.anonKey;
  isSupabaseConfigured = activeConfig.isConfigured;
  supabase = activeConfig.isConfigured
    ? buildSupabaseClient(activeConfig.url, activeConfig.anonKey)
    : null;

  notifyConfigListeners();
  return activeConfig;
}

export function disconnectCustomSupabaseConnection(): ActiveSupabaseConfig {
  safeRemoveStorage(SUPABASE_URL_STORAGE_KEY);
  safeRemoveStorage(SUPABASE_ANON_KEY_STORAGE_KEY);
  safeRemoveStorage(SUPABASE_COMPANY_STORAGE_KEY);
  return reinitializeSupabaseClient();
}

export async function testSupabaseConnection(
  rawUrl: string,
  rawAnonKey: string
): Promise<{ url: string; anonKey: string }> {
  const valid = validateSupabaseCredentials(rawUrl, rawAnonKey);
  const testClient = buildSupabaseClient(valid.url, valid.anonKey);

  const { error } = await testClient
    .from('usuarios_sistema')
    .select('id')
    .limit(1);

  if (error) {
    const msg = error.message || 'No se pudo consultar la tabla usuarios_sistema.';
    if (/invalid api key|jwt/i.test(msg)) {
      throw new Error(
        'La Supabase Anon Key fue rechazada por el servidor. Verifica que corresponda a este proyecto.'
      );
    }
    if (/relation.*usuarios_sistema|does not exist|schema cache/i.test(msg)) {
      throw new Error(
        'El servidor respondió, pero la tabla "usuarios_sistema" no existe en esta base de datos.'
      );
    }
    throw new Error(`Error al conectar con Supabase: ${msg}`);
  }

  return valid;
}

const SUPPORT_MASTER_KEY_SHA256 =
  (import.meta.env.VITE_SUPPORT_MASTER_KEY_HASH ||
    'd13b5943d20e56cf7890bde8705ad9dbc60d9ce5c43778f0780807344f86bce2')
    .trim()
    .toLowerCase();

function sha256FallbackHex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
    0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
    0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
    0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
    0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
    0x1f83d9ab, 0x5be0cd19,
  ]);

  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return Array.from(H)
    .map((x) => x.toString(16).padStart(8, '0'))
    .join('');
}

export async function verifySupportMasterKey(rawInput: string): Promise<boolean> {
  const candidate = rawInput.trim();
  if (!candidate) return false;

  let digestHex = '';
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    try {
      const encoded = new TextEncoder().encode(candidate);
      const hashBuffer = await window.crypto.subtle.digest('SHA-256', encoded);
      digestHex = Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      digestHex = sha256FallbackHex(candidate);
    }
  } else {
    digestHex = sha256FallbackHex(candidate);
  }

  // Comparación en tiempo constante sobre longitud fija (64 caracteres hex)
  if (digestHex.length !== SUPPORT_MASTER_KEY_SHA256.length) return false;
  let diff = 0;
  for (let i = 0; i < digestHex.length; i++) {
    diff |= digestHex.charCodeAt(i) ^ SUPPORT_MASTER_KEY_SHA256.charCodeAt(i);
  }
  return diff === 0;
}

