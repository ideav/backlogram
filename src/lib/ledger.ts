// Копия заявки в журнал «Заявка» базы solutions (ideav/crm#5989): Директ платит только за
// подтверждённые владельцем заявки, подтверждает он в этой таблице. Скрипт
// /download/solutions/ledger.js (репозиторий ideav/crm) кладёт заявку с ClientID Метрики;
// вызов «отправил и забыл» — Telegram и остальной путь заявки он не трогает.
export type LeadInfo = { name?: string; contact?: string; company?: string; comment?: string }

declare global {
  interface Window {
    IdeavLedger?: { push: (o: LeadInfo & { source: string }) => void }
  }
}

export function pushLedger(source: string, lead?: LeadInfo): void {
  try {
    if (lead) window.IdeavLedger?.push({ source, ...lead })
  } catch {
    /* журнал никогда не мешает странице */
  }
}
