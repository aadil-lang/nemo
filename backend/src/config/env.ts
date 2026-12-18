import { z } from 'zod';

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  SUPABASE_URL: z.string().url('SUPABASE_URL must be a valid https:// URL'),
  SUPABASE_ANON_KEY: z.string().min(10, 'SUPABASE_ANON_KEY is required'),
  SUPABASE_JWT_ISSUER: z.string().url().optional(),
  DATABASE_URL: z
    .string()
    .min(10, 'DATABASE_URL is required')
    .refine(
      (v) => v.startsWith('postgres://') || v.startsWith('postgresql://'),
      'DATABASE_URL must be a postgres:// or postgresql:// connection string',
    ),
  INTERNAL_CRON_SECRET: z
    .string()
    .min(16, 'INTERNAL_CRON_SECRET must be at least 16 characters'),
  ALLOWED_ORIGINS: z.string().default('http://localhost:8081,http://localhost:19006'),
  PG_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
  PG_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(30000),
  PG_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(500).max(30000).default(5000),
  REQUEST_BODY_LIMIT_BYTES: z.coerce.number().int().min(1024).max(1048576).default(65536),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_AGENT_MODEL: z.string().min(1).default('gpt-4o-mini'),
  OPENAI_TIMEOUT_MS: z.coerce.number().int().min(2000).max(30000).default(12000),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().min(1).default('gemini-3.6-flash'),
  GEMINI_TIMEOUT_MS: z.coerce.number().int().min(2000).max(30000).default(12000),
  GROQ_API_KEY: z.string().optional(),
  GROQ_MODEL: z.string().min(1).default('openai/gpt-oss-120b'),
  GROQ_TIMEOUT_MS: z.coerce.number().int().min(2000).max(30000).default(12000),
  NEMO_ONBOARDING_PROVIDER: z.enum(['gemini', 'groq']).default('gemini'),
});

export interface BackendEnv {
  port: number;
  nodeEnv: 'development' | 'test' | 'production';
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseJwtIssuer: string;
  databaseUrl: string;
  internalCronSecret: string;
  allowedOrigins: string[];
  pgPoolMax: number;
  pgIdleTimeoutMs: number;
  pgConnectTimeoutMs: number;
  requestBodyLimitBytes: number;
  openAiApiKey?: string;
  openAiAgentModel: string;
  openAiTimeoutMs: number;
  geminiApiKey?: string;
  geminiModel: string;
  geminiTimeoutMs: number;
  groqApiKey?: string;
  groqModel: string;
  groqTimeoutMs: number;
  onboardingProvider: 'gemini' | 'groq';
}

export class ConfigValidationError extends Error {
  constructor(public readonly missingOrInvalidKeys: string[]) {
    super(
      `Backend startup failed due to invalid environment configuration: ${missingOrInvalidKeys.join(', ')}`,
    );
    this.name = 'ConfigValidationError';
  }
}

export function parseBackendEnv(raw: Record<string, string | undefined>): BackendEnv {
  const parsed = EnvSchema.safeParse(raw);
  if (!parsed.success) {
    const keys = Array.from(
      new Set(parsed.error.issues.map((issue) => String(issue.path[0] ?? 'unknown'))),
    );
    throw new ConfigValidationError(keys);
  }

  const d = parsed.data;
  const normalizedUrl = d.SUPABASE_URL.replace(/\/+$/, '');
  const allowedOrigins = d.ALLOWED_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  return {
    port: d.PORT,
    nodeEnv: d.NODE_ENV,
    supabaseUrl: normalizedUrl,
    supabaseAnonKey: d.SUPABASE_ANON_KEY,
    supabaseJwtIssuer: d.SUPABASE_JWT_ISSUER ?? `${normalizedUrl}/auth/v1`,
    databaseUrl: d.DATABASE_URL,
    internalCronSecret: d.INTERNAL_CRON_SECRET,
    allowedOrigins,
    pgPoolMax: d.PG_POOL_MAX,
    pgIdleTimeoutMs: d.PG_IDLE_TIMEOUT_MS,
    pgConnectTimeoutMs: d.PG_CONNECT_TIMEOUT_MS,
    requestBodyLimitBytes: d.REQUEST_BODY_LIMIT_BYTES,
    openAiApiKey: d.OPENAI_API_KEY?.trim() || undefined,
    openAiAgentModel: d.OPENAI_AGENT_MODEL,
    openAiTimeoutMs: d.OPENAI_TIMEOUT_MS,
    geminiApiKey: d.GEMINI_API_KEY?.trim() || undefined,
    geminiModel: d.GEMINI_MODEL,
    geminiTimeoutMs: d.GEMINI_TIMEOUT_MS,
    groqApiKey: d.GROQ_API_KEY?.trim() || undefined,
    groqModel: d.GROQ_MODEL,
    groqTimeoutMs: d.GROQ_TIMEOUT_MS,
    onboardingProvider: d.NEMO_ONBOARDING_PROVIDER,
  };
}
