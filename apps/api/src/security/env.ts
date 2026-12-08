import { randomBytes } from "node:crypto";

const MIN_JWT_SECRET_BYTES = 32;
const DATA_KEY_BYTES = 32;

type SecurityEnv = { jwtSecret: string; dataKey: Buffer };

let current: SecurityEnv | null = null;

/** Hash scrypt do painel `/adminsysdavi` (opcional; sem ele o login admin falha fechado). */
export function adminPasswordHash(): string | null {
  const raw = process.env.ADMIN_PASSWORD_HASH?.trim() ?? "";
  return raw.length > 0 ? raw : null;
}

/** Segredos efêmeros só quando o ambiente é explicitamente dev/test (fail-closed). */
function allowsEphemeral(): boolean {
  const env = process.env.NODE_ENV;
  return env === "development" || env === "test";
}

const STRICT_BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * Valida `JWT_SECRET` e `DATA_ENCRYPTION_KEY`.
 * Fora de NODE_ENV=development/test: lança se faltarem ou forem inválidos (o chamador encerra).
 * Em development/test: valores ausentes viram efêmeros (com aviso no log).
 */
export function assertSecurityEnv(): void {
  const production = !allowsEphemeral();
  const rawJwt = process.env.JWT_SECRET?.trim() ?? "";
  const rawKey = process.env.DATA_ENCRYPTION_KEY?.trim() ?? "";
  const problems: string[] = [];

  let jwtSecret = rawJwt;
  if (!rawJwt) {
    if (production) problems.push("JWT_SECRET ausente");
  } else if (Buffer.byteLength(rawJwt, "utf8") < MIN_JWT_SECRET_BYTES) {
    problems.push(`JWT_SECRET precisa ter pelo menos ${MIN_JWT_SECRET_BYTES} bytes`);
  }

  let dataKey: Buffer | null = null;
  if (!rawKey) {
    if (production) problems.push("DATA_ENCRYPTION_KEY ausente");
  } else {
    const decoded = STRICT_BASE64.test(rawKey) ? Buffer.from(rawKey, "base64") : Buffer.alloc(0);
    if (decoded.length !== DATA_KEY_BYTES) {
      problems.push(`DATA_ENCRYPTION_KEY precisa ter ${DATA_KEY_BYTES} bytes em base64`);
    } else {
      dataKey = decoded;
    }
  }

  if (problems.length > 0) {
    throw new Error(`Configuração de segurança inválida: ${problems.join("; ")}.`);
  }

  if (!jwtSecret) {
    jwtSecret = randomBytes(MIN_JWT_SECRET_BYTES).toString("base64url");
    console.warn("[security] JWT_SECRET ausente: usando segredo efêmero (só desenvolvimento).");
  }
  if (!dataKey) {
    dataKey = randomBytes(DATA_KEY_BYTES);
    console.warn(
      "[security] DATA_ENCRYPTION_KEY ausente: usando chave efêmera (dados cifrados não sobrevivem a reinícios).",
    );
  }

  current = { jwtSecret, dataKey };
}

function securityEnv(): SecurityEnv {
  if (!current) assertSecurityEnv();
  return current!;
}

export function jwtSecret(): string {
  return securityEnv().jwtSecret;
}

/** Chave mestra de 32 bytes para cifra em repouso (uso interno de `crypto.ts`). */
export function dataEncryptionKey(): Buffer {
  return securityEnv().dataKey;
}
