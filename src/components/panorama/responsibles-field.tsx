"use client";

import { useMemo, useState, type KeyboardEvent } from "react";
import { Plus, UserRound } from "lucide-react";
import {
  Combobox,
  ComboboxAnchor,
  ComboboxBadgeItem,
  ComboboxBadgeList,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxGroupLabel,
  ComboboxInput,
  ComboboxItem,
  ComboboxSeparator,
  ComboboxTrigger,
} from "@/components/ui/combobox";
import {
  MAX_RESPONSIBLE_LENGTH,
  MAX_RESPONSIBLES,
  normalizeResponsibles,
} from "@/lib/panorama/responsibles";
import { cn } from "@/lib/utils";

export type ResponsibleSuggestion = { name: string; registered: boolean };

const keyOf = (name: string) => name.trim().toLocaleLowerCase("pt-BR");

/** Para busca: sem acentos, minúsculas, espaços nas pontas removidos. */
const searchKey = (name: string) =>
  name.trim().normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");

/** Itens renderizados por grupo: com milhares de usuários, o resto pede refinar a busca. */
const MAX_VISIBLE = 50;

/**
 * Vários responsáveis em chips: escolhe das sugestões (usuários do sistema e nomes
 * já usados) ou digita um nome livre (Enter, vírgula ou sair do campo adicionam).
 */
export function ResponsiblesField({
  id,
  value,
  onChange,
  suggestions,
  placeholder = "Adicionar responsável",
  invalid,
  describedBy,
  ariaLabel,
  onBlur,
  className,
}: {
  id?: string;
  value: readonly string[];
  onChange: (next: string[]) => void;
  suggestions: readonly ResponsibleSuggestion[];
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string;
  ariaLabel?: string;
  onBlur?: () => void;
  className?: string;
}) {
  const [inputValue, setInputValue] = useState("");
  const typed = inputValue.trim();
  const full = value.length >= MAX_RESPONSIBLES;

  const registered = useMemo(
    () => new Set(suggestions.filter((item) => item.registered).map((item) => keyOf(item.name))),
    [suggestions],
  );

  // Nomes normalizados uma vez por lista (não a cada tecla).
  const searchable = useMemo(
    () => suggestions.map((item) => ({ ...item, search: searchKey(item.name) })),
    [suggestions],
  );

  // Filtro próprio: sem acento/maiúsculas, em qualquer parte do nome; o nome
  // digitado vira opção "Adicionar". Renderiza no máximo MAX_VISIBLE por grupo.
  const { visibleUsers, visibleOthers, hiddenCount } = useMemo(() => {
    const term = searchKey(typed);
    const users: ResponsibleSuggestion[] = [];
    const others: ResponsibleSuggestion[] = [];
    let hidden = 0;
    for (const item of searchable) {
      if (term && !item.search.includes(term)) continue;
      const list = item.registered ? users : others;
      if (list.length < MAX_VISIBLE) list.push(item);
      else hidden += 1;
    }
    return { visibleUsers: users, visibleOthers: others, hiddenCount: hidden };
  }, [searchable, typed]);
  const visibleCount = visibleUsers.length + visibleOthers.length;

  const canAddTyped =
    Boolean(typed) &&
    !full &&
    !suggestions.some((item) => keyOf(item.name) === keyOf(typed)) &&
    !value.some((name) => keyOf(name) === keyOf(typed));

  const commit = (names: readonly string[]) => {
    onChange(normalizeResponsibles(names).slice(0, MAX_RESPONSIBLES));
    setInputValue("");
  };

  const addTyped = () => {
    if (typed) commit([...value, typed.slice(0, MAX_RESPONSIBLE_LENGTH)]);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Vírgula ou ponto e vírgula separam nomes, como no texto antigo.
    if ((event.key === "," || event.key === ";") && typed) {
      event.preventDefault();
      addTyped();
    }
  };

  return (
    <Combobox
      multiple
      value={[...value]}
      onValueChange={(next) => commit(next)}
      inputValue={inputValue}
      onInputValueChange={setInputValue}
      manualFiltering
      autoHighlight
      preserveInputOnBlur
      className={className}
    >
      <ComboboxAnchor
        className={cn(
          // Muitos nomes: chips alinhados à esquerda (sem espalhar pela linha) e
          // altura limitada com rolagem, para o formulário não crescer sem fim.
          "h-auto max-h-32 min-h-8 flex-wrap justify-start gap-1 overflow-y-auto overscroll-contain py-1 pr-1 pl-1.5 max-sm:min-h-11",
          invalid &&
            "border-destructive ring-3 ring-destructive/20 data-focused:ring-3 data-focused:ring-destructive/20",
        )}
      >
        <ComboboxBadgeList className="contents">
          {value.map((name) => {
            const isUser = registered.has(keyOf(name));
            return (
              <ComboboxBadgeItem
                key={name}
                value={name}
                title={isUser ? `${name} · usuário do sistema` : `${name} · sem cadastro no sistema`}
                className={cn(
                  // Nome longo não ocupa a linha inteira: corta com reticências.
                  "h-6 max-w-[min(100%,16rem)] min-w-0 shrink-0 px-1.5 py-0",
                  // Sem cadastro: contorno tracejado, sem fundo.
                  !isUser && "border border-dashed border-muted-foreground/50 bg-transparent",
                )}
              >
                <span className="flex min-w-0 items-center gap-1">
                  {isUser ? (
                    <UserRound aria-hidden="true" className="size-3 shrink-0 text-primary" />
                  ) : null}
                  <span className="truncate">{name}</span>
                  <span className="sr-only">
                    {isUser ? "(usuário do sistema)" : "(sem cadastro)"}
                  </span>
                </span>
              </ComboboxBadgeItem>
            );
          })}
        </ComboboxBadgeList>
        <ComboboxInput
          id={id}
          placeholder={value.length ? "" : placeholder}
          autoComplete="off"
          maxLength={MAX_RESPONSIBLE_LENGTH}
          className="h-6 min-w-24 flex-1 px-1"
          aria-label={ariaLabel}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          onKeyDown={onKeyDown}
          onBlur={() => {
            // Nome digitado e não confirmado não se perde ao sair do campo.
            if (canAddTyped) addTyped();
            onBlur?.();
          }}
        />
        <ComboboxTrigger
          aria-label="Ver responsáveis"
          className="sticky top-0 ml-auto size-6 self-start rounded-md max-sm:size-9"
        />
      </ComboboxAnchor>
      <ComboboxContent className="max-h-72 w-(--dice-anchor-width) max-w-[min(28rem,calc(100vw-2rem))] overflow-y-auto overscroll-contain">
        <ComboboxEmpty className="px-2 py-3 text-left text-xs text-muted-foreground">
          {full
            ? `Limite de ${MAX_RESPONSIBLES} responsáveis.`
            : "Digite um nome para adicionar."}
        </ComboboxEmpty>
        {/* forceMount/keepVisible: com filtro manual, o diceui esconde grupos e
            separadores assim que há texto digitado (o filtro é nosso). */}
        {visibleUsers.length ? (
          <ComboboxGroup forceMount>
            <ComboboxGroupLabel className="flex items-center gap-1.5">
              <UserRound aria-hidden="true" className="size-3 text-primary" />
              Usuários do sistema
            </ComboboxGroupLabel>
            {visibleUsers.map(({ name }) => (
              <ComboboxItem key={name} value={name}>
                <span className="truncate">{name}</span>
              </ComboboxItem>
            ))}
          </ComboboxGroup>
        ) : null}
        {visibleUsers.length && visibleOthers.length ? <ComboboxSeparator keepVisible /> : null}
        {visibleOthers.length ? (
          <ComboboxGroup forceMount>
            <ComboboxGroupLabel>Sem cadastro (nomes já usados)</ComboboxGroupLabel>
            {visibleOthers.map(({ name }) => (
              <ComboboxItem key={name} value={name}>
                <span className="truncate text-muted-foreground">{name}</span>
              </ComboboxItem>
            ))}
          </ComboboxGroup>
        ) : null}
        {hiddenCount > 0 ? (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">
            Mais {hiddenCount} {hiddenCount === 1 ? "nome" : "nomes"}: continue digitando para
            refinar.
          </p>
        ) : null}
        {canAddTyped ? (
          <>
            {visibleCount ? <ComboboxSeparator keepVisible /> : null}
            <ComboboxItem value={typed}>
              <span className="flex min-w-0 items-center gap-1.5">
                <Plus aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="truncate">Adicionar “{typed}” sem cadastro</span>
              </span>
            </ComboboxItem>
          </>
        ) : null}
      </ComboboxContent>
    </Combobox>
  );
}
