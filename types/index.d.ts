export type Limit = { kind: string; percent: number; resetsAt: number }
export type Snapshot = { key: string; at: number; limits: Limit[] }

declare module 'claude-code' {
  interface PluginState {
    'plan-usage': { snapshot: Shaped<Snapshot | null>; isLoading: boolean; hasFailed: boolean; isHidden: boolean }
  }
}
