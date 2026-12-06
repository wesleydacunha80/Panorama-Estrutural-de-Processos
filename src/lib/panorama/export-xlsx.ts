import { saveXlsx } from "@/lib/save-file";
import { todayISO } from "./format";
import { headcountTotals, type HeadcountRow, type WorkShift } from "./headcount";
import { effectiveActionStatus } from "./action-status";
import { formatResponsibles, stepResponsibles } from "./responsibles";
import { isStepLate } from "./steps";
import type { Action } from "./types";

const HEADERS = [
  "ID",
  "Área",
  "Processo",
  "Problema / oportunidade",
  "Ação proposta",
  "Responsável",
  "Prioridade",
  "Status",
  "Início",
  "Prazo",
  "% concluído",
  "Observações",
];

const COLUMN_WIDTHS = [
  { width: 10 },
  { width: 18 },
  { width: 24 },
  { width: 40 },
  { width: 40 },
  { width: 20 },
  { width: 12 },
  { width: 16 },
  { width: 13 },
  { width: 13 },
  { width: 13 },
  { width: 40 },
];

const STEP_HEADERS = ["ID da ação", "Etapa", "Responsável", "Prazo", "Situação", "Observações"];

const STEP_COLUMN_WIDTHS = [
  { width: 12 },
  { width: 50 },
  { width: 20 },
  { width: 13 },
  { width: 14 },
  { width: 40 },
];

function headerCell(value: string) {
  return {
    value,
    fontWeight: "bold" as const,
    backgroundColor: "#0F172A",
    textColor: "#FFFFFF",
    align: "center" as const,
  };
}

/** Exporta as ações selecionadas como uma planilha .xlsx formatada. */
export async function exportActionsXlsx(
  actions: Action[],
  areaById: Map<string, { name: string }>,
  processById: Map<string, { name: string }>,
) {
  const { default: writeExcelFile } = await import("write-excel-file/browser");

  const sheetData = [
    HEADERS.map(headerCell),
    ...actions.map((action) => [
      action.id,
      areaById.get(action.areaId)?.name ?? "—",
      processById.get(action.processId)?.name ?? "—",
      action.problem,
      action.action,
      formatResponsibles(action.responsibles),
      action.priority,
      // Status exibido: "atrasada" vem do prazo vencido.
      effectiveActionStatus(action),
      action.startDate ? new Date(`${action.startDate}T00:00:00`) : null,
      action.dueDate ? new Date(`${action.dueDate}T00:00:00`) : null,
      { value: action.progress / 100, format: "0%" },
      action.notes,
    ]),
  ];

  const today = todayISO();
  const stepsData = [
    STEP_HEADERS.map(headerCell),
    ...actions.flatMap((action) =>
      action.steps.map((step) => [
        action.id,
        step.title,
        formatResponsibles(stepResponsibles(step, action)),
        new Date(`${step.dueDate}T00:00:00`),
        step.done ? "Concluída" : isStepLate(step, today) ? "Atrasada" : "Em aberto",
        step.notes,
      ]),
    ),
  ];

  const date = new Date().toISOString().slice(0, 10);
  const file = writeExcelFile(
    [
      {
        data: sheetData,
        sheet: "Plano de Ação",
        columns: COLUMN_WIDTHS,
        stickyRowsCount: 1,
        dateFormat: "dd/mm/yyyy",
      },
      {
        data: stepsData,
        sheet: "Etapas",
        columns: STEP_COLUMN_WIDTHS,
        stickyRowsCount: 1,
        dateFormat: "dd/mm/yyyy",
      },
    ],
  );
  await saveXlsx(file, `panorama-plano-de-acao-${date}.xlsx`);
}

/** Exporta o quadro de pessoas: uma linha por processo e uma coluna por escala. */
export async function exportHeadcountXlsx(
  groups: { area: { name: string }; rows: HeadcountRow[] }[],
  shifts: WorkShift[],
  nameOf: (processId: string) => string,
  situationLabel: (row: HeadcountRow) => string,
) {
  const { default: writeExcelFile } = await import("write-excel-file/browser");

  const totals = headcountTotals(groups.flatMap((group) => group.rows));
  // Só as escalas vinculadas a algum dos processos exportados.
  const usedShifts = shifts.filter((shift) => shift.id in totals.byShift);
  const totalCell = (value: string | number | undefined) => ({
    value,
    fontWeight: "bold" as const,
    backgroundColor: "#E2E8F0",
  });

  const data = [
    [
      "Área",
      "Processo",
      ...usedShifts.map((shift) => shift.name),
      "Atual",
      "Objetivo",
      "Faltam",
      "Sobram",
      "Situação",
    ].map(headerCell),
    ...groups.flatMap(({ area, rows }) =>
      rows.map((row) => [
        area.name,
        nameOf(row.processId),
        // Em branco = escala não vinculada (diferente de 0 pessoas).
        ...usedShifts.map((shift) => row.byShift[shift.id] ?? null),
        row.current,
        row.target,
        Math.max(0, -(row.difference ?? 0)),
        Math.max(0, row.difference ?? 0),
        situationLabel(row),
      ]),
    ),
    [
      "Total",
      undefined,
      ...usedShifts.map((shift) => totals.byShift[shift.id]),
      totals.current,
      totals.target,
      totals.missing,
      totals.surplus,
      undefined,
    ].map(totalCell),
  ];

  const file = writeExcelFile(data, {
    sheet: "Pessoas",
    columns: [
      { width: 24 },
      { width: 40 },
      ...usedShifts.map((shift) => ({ width: Math.max(12, shift.name.length + 2) })),
      { width: 10 },
      { width: 12 },
      { width: 13 },
      { width: 12 },
      { width: 16 },
    ],
    stickyRowsCount: 1,
  });
  await saveXlsx(file, `panorama-pessoas-${todayISO()}.xlsx`);
}
