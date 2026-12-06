export const YEAR_DISCOUNT: number
export const CONNECTOR_PRICE: number
export const MESSENGER_MODULE_PRICE: number
export const DEFAULT_SETUP_SHARE: number
export type PereezdPlan = {
  id: string; b24: string; users: number; b24Price: number; market: number; move: string; movePrice: number
}
export const PLANS: PereezdPlan[]
export function planById(id: string): PereezdPlan
export function num(raw: unknown): number
export type PereezdInput = {
  plan: string; yearly: boolean; market: number | string; connectors: number | string; integrator: number | string; share: number | string
}
export type PereezdRow = { id: string; label: string; value: number }
export type PereezdResult = {
  plan: PereezdPlan; b24Rows: PereezdRow[]; igRows: PereezdRow[]; b24Total: number; igTotal: number
  saveMonth: number; saveYear: number; save3y: number; times: number | null; tariffOnlyTimes: number | null
}
export function defaultInput(planId?: string): PereezdInput
export function computePereezd(input: PereezdInput): PereezdResult
export function formatRub(x: number): string
export function timesLabel(times: number | null): string
export function summaryText(input: PereezdInput, r: PereezdResult): string
