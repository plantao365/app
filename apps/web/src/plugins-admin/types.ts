export type PluginStatus = 'installed' | 'enabled' | 'disabled' | 'failed';

export interface SettingsField {
  type: 'string' | 'number' | 'integer' | 'boolean';
  title: string;
  description?: string;
  enum?: (string | number)[];
  default?: string | number | boolean;
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  format?: 'email' | 'uri';
}

export interface SettingsSchema {
  type: 'object';
  properties: Record<string, SettingsField>;
  required?: string[];
}

/** Acesso ao core pedido pelo plugin e a decisão do administrador. */
export interface PluginCoreAccess {
  scope: string;
  label: string;
  description: string;
  reason: string;
  granted: boolean;
}

/** Resultado da inspeção do pacote, antes de instalar. */
export interface PluginReview {
  plugin: { id: string; name: string; version: string; description: string | null };
  installedVersion: string | null;
  kernel: { required: string; current: string; compatible: boolean };
  app: { required: string | null; current: string; compatible: boolean };
  compatible: boolean;
  requires: PluginCoreAccess[];
  permissions: { key: string; label: string; description: string }[];
  /** Ausente em API anterior ao kernel 2.11.0. */
  mcpTools?: McpTool[];
  /** Ausente em API anterior ao kernel 2.12.0. */
  mcpWriteTools?: McpTool[];
  mcpEnabled?: boolean;
}

export interface McpTool {
  name: string;
  description: string;
  sharesContactData: boolean;
  permissionLabel?: string;
  enabled?: boolean;
  isNew?: boolean;
}

type WithTools = Pick<PluginReview, 'mcpTools' | 'mcpWriteTools'>;

/** Consultas e alterações; o nome não se repete entre elas. */
export const allTools = ({ mcpTools = [], mcpWriteTools = [] }: WithTools) => [
  ...mcpTools,
  ...mcpWriteTools,
];

/** Ferramentas que começam desmarcadas: as já desligadas e as que a atualização acrescenta. */
export const toolsOff = (plugin: WithTools) =>
  new Set(
    allTools(plugin)
      .filter((t) => t.enabled === false || t.isNew)
      .map((t) => t.name),
  );

/** A escolha como a API a guarda: consultas desligadas e alterações ligadas. */
export const toolChoice = (
  { mcpTools = [], mcpWriteTools = [] }: WithTools,
  off: ReadonlySet<string>,
) => ({
  disabledTools: mcpTools.map((t) => t.name).filter((name) => off.has(name)),
  writeTools: mcpWriteTools.map((t) => t.name).filter((name) => !off.has(name)),
});

/** `toolChoice` e a chave geral, no corpo da instalação e da atualização. */
export const installMcp = (review: WithTools, enabled: boolean, off: ReadonlySet<string>) => {
  if (allTools(review).length === 0) return {};
  const { disabledTools, writeTools } = toolChoice(review, off);
  return { mcpEnabled: enabled, mcpDisabledTools: disabledTools, mcpWriteTools: writeTools };
};

/** Listas longas começam recolhidas, salvo se há algo para o administrador ver. */
export const opensByDefault = (count: number, needsAttention: boolean) =>
  count <= 5 || needsAttention;

/** Plugins que pedem um acesso ao core (tela de permissões). */
export interface CoreAccessUsage {
  scope: string;
  label: string;
  description: string;
  plugins: { id: string; name: string; granted: boolean; status: PluginStatus }[];
}

export interface PluginSummary {
  id: string;
  name: string;
  version: string;
  description: string | null;
  status: PluginStatus;
  error: string | null;
  settings: Record<string, unknown>;
  settingsSchema: SettingsSchema | null;
  /** Faixa de versões do Plantão365 declarada pelo plugin. */
  plantao365: string | null;
  requires: PluginCoreAccess[];
  /** Ausentes em API anterior ao kernel 2.11.0. */
  mcpTools?: McpTool[];
  /** Ausente em API anterior ao kernel 2.12.0. */
  mcpWriteTools?: McpTool[];
  mcpEnabled?: boolean;
  active: boolean;
  installedAt: string;
  updatedAt: string;
}

export interface StoreItem {
  id: string;
  name: string;
  description: string | null;
  repository: string | null;
  versions: { version: string; compatible: boolean }[];
  latest: string | null;
  installedVersion: string | null;
  updateAvailable: boolean;
}

export type StoreState = 'available' | 'installed' | 'update' | 'incompatible';

export const STORE_LABELS: Record<StoreState, string> = {
  available: 'Não instalado',
  installed: 'Instalado',
  update: 'Atualização disponível',
  incompatible: 'Incompatível',
};

export function storeState(item: StoreItem): StoreState {
  if (item.updateAvailable) return 'update';
  if (item.installedVersion) return 'installed';
  return item.latest ? 'available' : 'incompatible';
}

export const STATUS_LABELS: Record<PluginStatus, string> = {
  installed: 'Instalado',
  enabled: 'Habilitado',
  disabled: 'Desabilitado',
  failed: 'Com falha',
};

/** Valores do formulário: texto como o input entrega; boolean como checkbox. */
export type SettingsValues = Record<string, string | boolean>;

export function toFormValues(schema: SettingsSchema | null, settings: Record<string, unknown>) {
  const values: SettingsValues = {};
  for (const [key, field] of Object.entries(schema?.properties ?? {})) {
    const v = settings[key] ?? field.default;
    values[key] = field.type === 'boolean' ? v === true : v === undefined ? '' : String(v);
  }
  return values;
}

/** Converte para o JSON da API; campo vazio não é enviado. */
export function toSettings(schema: SettingsSchema | null, values: SettingsValues) {
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(schema?.properties ?? {})) {
    const v = values[key];
    if (field.type === 'boolean') out[key] = v === true;
    else if (typeof v === 'string' && v.trim() !== '') {
      out[key] = field.type === 'string' ? v.trim() : Number(v);
    }
  }
  return out;
}

/** Regras visíveis no formulário; a API valida de novo contra o mesmo schema. */
export function validateValues(schema: SettingsSchema | null, values: SettingsValues) {
  const errors: Record<string, string> = {};
  for (const [key, field] of Object.entries(schema?.properties ?? {})) {
    const v = values[key];
    if (field.type === 'boolean' || typeof v !== 'string') continue;
    if (v.trim() === '') {
      if (schema?.required?.includes(key)) errors[key] = 'Obrigatório.';
      continue;
    }
    if (field.type === 'string') {
      if (field.maxLength !== undefined && v.trim().length > field.maxLength) {
        errors[key] = `Use no máximo ${field.maxLength} caracteres.`;
      }
      continue;
    }
    const n = Number(v);
    if (!Number.isFinite(n)) errors[key] = 'Informe um número.';
    else if (field.type === 'integer' && !Number.isInteger(n)) errors[key] = 'Informe um inteiro.';
    else if (field.minimum !== undefined && n < field.minimum) {
      errors[key] = `Mínimo ${field.minimum}.`;
    } else if (field.maximum !== undefined && n > field.maximum) {
      errors[key] = `Máximo ${field.maximum}.`;
    }
  }
  return errors;
}
