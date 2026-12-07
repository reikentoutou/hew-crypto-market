export type Role = 'player' | 'admin'
export interface PoolConfig { issuer: string; clientId: string; domain: string }
interface BackendConfig { apiUrl: string; playerAuth: PoolConfig; adminAuth: PoolConfig }
declare const __HEW_BACKEND__: BackendConfig | null
export const backend = __HEW_BACKEND__
