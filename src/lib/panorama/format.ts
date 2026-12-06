const MONTHS = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
];

/** "26 nov 2026, 10:24" a partir de um ISO completo. */
export function formatDateTime(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";

  const day = String(date.getDate()).padStart(2, "0");
  const month = MONTHS[date.getMonth()];
  const year = date.getFullYear();
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");

  return `${day} ${month} ${year}, ${hours}:${minutes}`;
}

/** "28/11/2026" a partir de "2026-11-28" (sem deslocamento de fuso). */
export function formatDate(isoDate: string) {
  if (!isoDate) return "—";
  const [year, month, day] = isoDate.slice(0, 10).split("-");
  if (!year || !month || !day) return isoDate;
  return `${day}/${month}/${year}`;
}

export function todayISO() {
  const date = new Date();
  const offset = date.getTimezoneOffset();
  const local = new Date(date.getTime() - offset * 60_000);
  return local.toISOString().slice(0, 10);
}

export function percent(part: number, total: number) {
  if (!total) return 0;
  return Math.round((part / total) * 1000) / 10;
}

export function formatPercent(value: number) {
  return `${value.toFixed(1).replace(".", ",")}%`;
}

export function pluralize(count: number, singular: string, plural: string) {
  return count === 1 ? singular : plural;
}

/** Dias entre hoje e a data (negativo = já passou). */
export function daysUntil(isoDate: string, today: string) {
  const day = 24 * 60 * 60 * 1000;
  return Math.round(
    (Date.parse(`${isoDate.slice(0, 10)}T00:00:00`) -
      Date.parse(`${today}T00:00:00`)) /
      day,
  );
}

/** "Atrasada há 2 dias", a partir do resultado de `daysUntil`. */
export function deadlineLabel(days: number) {
  if (days < 0) return `Atrasada há ${-days} ${pluralize(-days, "dia", "dias")}`;
  if (days === 0) return "Vence hoje";
  if (days === 1) return "Vence amanhã";
  return `Vence em ${days} dias`;
}

/** "4 dez" (ano atual) ou "4 dez 2027", a partir de "AAAA-MM-DD". */
export function formatShortDate(isoDate: string, today: string = todayISO()) {
  if (!isoDate) return "—";
  const [year, month, day] = isoDate.slice(0, 10).split("-");
  const label = MONTHS[Number(month) - 1];
  if (!year || !label || !day) return isoDate;
  const short = `${Number(day)} ${label}`;
  return year === today.slice(0, 4) ? short : `${short} ${year}`;
}
