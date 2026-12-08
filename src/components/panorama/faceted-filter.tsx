"use client";

import { cn } from "cn";

import { Button } from "@/components/ui/button";
import {
  Faceted,
  FacetedBadge,
  FacetedBadgeList,
  FacetedClear,
  FacetedContent,
  FacetedEmpty,
  FacetedGroup,
  FacetedInput,
  FacetedItem,
  FacetedItemIndicator,
  FacetedList,
  FacetedTrigger,
  FacetedValue,
} from "@/components/ui/faceted";
import { ChevronDown } from "lucide-react";
import { iconTint } from "@/lib/panorama/colors";
import { IconByName } from "@/lib/panorama/icons";

export interface FacetedFilterOption {
  value: string;
  label: string;
  /** Quantidade de registros com esta opção (exibida à direita). */
  count?: number;
  /** Cor CSS de uma bolinha antes do rótulo. */
  color?: string;
  /** Nome do ícone (catálogo de `@/lib/panorama/icons`) antes do rótulo, no lugar da bolinha; tingido com `color`. */
  icon?: string;
}

interface FacetedFilterProps {
  /** Nome do campo, usado em rótulos acessíveis e no resumo ("Área: 2"). */
  label: string;
  /** Texto quando nada está selecionado (equivale a "todas"). */
  allLabel: string;
  searchPlaceholder: string;
  emptyText: string;
  options: FacetedFilterOption[];
  value: string[];
  onValueChange: (value: string[]) => void;
  className?: string;
}

/**
 * Filtro de seleção múltipla (padrão Linear/Notion) sobre o `Faceted`.
 * Nenhuma opção marcada = sem filtro.
 */
export function FacetedFilter({
  label,
  allLabel,
  searchPlaceholder,
  emptyText,
  options,
  value,
  onValueChange,
  className,
}: FacetedFilterProps) {
  const isActive = value.length > 0;
  // Nome acessível = campo + valor atual, para não esconder a seleção visível
  // (ex.: "Áreas: Comercial, Operação" ou "Áreas: Todas as áreas").
  const selectedLabels = options
    .filter((option) => value.includes(option.value))
    .map((option) => option.label);
  const accessibleName = `${label}: ${
    selectedLabels.length > 0 ? selectedLabels.join(", ") : allLabel
  }`;

  return (
    <Faceted
      multiple
      items={options}
      value={value}
      onValueChange={(next) => onValueChange(next ?? [])}
    >
      <FacetedTrigger
        render={
          <Button
            variant="outline"
            aria-label={accessibleName}
            data-active={isActive ? "" : undefined}
            className={cn(
              "justify-between font-normal",
              "bg-card data-active:border-primary/40 data-active:bg-primary/5 data-active:text-primary",
              className,
            )}
          />
        }
      >
        <FacetedValue>
          {(selected) => (
            <span
              data-slot="faceted-value"
              className="flex w-full min-w-0 items-center gap-1.5"
            >
              {selected.length === 0 ? (
                <span className="truncate">{allLabel}</span>
              ) : selected.length === 1 ? (
                <span className="truncate">{selected[0]?.label}</span>
              ) : (
                <>
                  <span className="truncate">{label}</span>
                  <FacetedBadgeList>
                    <FacetedBadge className="bg-primary/10 text-primary tabular-nums">
                      {selected.length}
                    </FacetedBadge>
                  </FacetedBadgeList>
                </>
              )}
              <ChevronDown className="ml-auto size-4 shrink-0 text-muted-foreground" />
            </span>
          )}
        </FacetedValue>
      </FacetedTrigger>

      <FacetedContent className="w-64">
        <FacetedInput placeholder={searchPlaceholder} />
        <FacetedList>
          <FacetedEmpty>{emptyText}</FacetedEmpty>
          <FacetedGroup>
            {options.map((option) => (
              <FacetedItem
                key={option.value}
                value={option.value}
                keywords={[option.label]}
              >
                {option.icon ? (
                  <IconByName
                    name={option.icon}
                    aria-hidden="true"
                    className={cn(
                      "size-4 shrink-0 text-muted-foreground",
                      iconTint(option.color).className,
                    )}
                    style={iconTint(option.color).style}
                  />
                ) : option.color ? (
                  <span
                    aria-hidden="true"
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: option.color }}
                  />
                ) : null}
                <span className="truncate">{option.label}</span>
                <FacetedItemIndicator>
                  {option.count !== undefined ? option.count : null}
                </FacetedItemIndicator>
              </FacetedItem>
            ))}
          </FacetedGroup>
          <FacetedClear>Limpar seleção</FacetedClear>
        </FacetedList>
      </FacetedContent>
    </Faceted>
  );
}
