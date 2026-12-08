import { describe, expect, test } from "bun:test";
import {
  ASSIGNABLE_ROLES,
  MANAGEABLE_ROLES,
  canSetPassword,
  canToggleActive,
  editableRoles,
  canManageUsers,
  canRegisterUsers,
  panoramaPermissions,
  roleCan,
  type AppRole,
} from "@/lib/permissions";
import {
  editableScopeJson,
  mergeScopedDocument,
  scopeDocument,
  scopeStructure,
  validateChanges,
  withSavedSteps,
  type PanoramaAccess,
} from "@/lib/panorama/access-rules";
import type { Action, ActionStep, PanoramaData, Process } from "@/lib/panorama/types";

function process(id: string, areaId: string, extra: Partial<Process> = {}): Process {
  return {
    id,
    areaId,
    name: `Processo ${id}`,
    status: "funcionando",
    dimensions: [],
    icon: "layers",
    manager: "",
    scope: "",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...extra,
  };
}

function action(id: string, processId: string, areaId: string, extra: Partial<Action> = {}): Action {
  return {
    id,
    processId,
    areaId,
    problem: "Problema",
    action: "Ação",
    responsibles: ["Fulano"],
    priority: "alta",
    status: "pendente",
    startDate: "2026-11-01",
    dueDate: "2026-12-01",
    progress: 0,
    notes: "",
    steps: [],
    createdAt: "2026-11-01T00:00:00.000Z",
    ...extra,
  };
}

const doc: PanoramaData = {
  areas: [
    { id: "a1", name: "Área 1", color: "#000" },
    { id: "a2", name: "Área 2", color: "#111" },
  ],
  processes: [process("p1", "a1"), process("p2", "a1"), process("p3", "a2")],
  actions: [
    action("A-001", "p1", "a1"),
    action("A-002", "p2", "a1"),
    action("A-003", "p3", "a2"),
  ],
  updatedAt: "2026-11-01T00:00:00.000Z",
};

function access(
  role: AppRole,
  scope: {
    areaIds?: string[];
    processIds?: string[];
    viewOnlyAreaIds?: string[];
    viewOnlyProcessIds?: string[];
  } = {},
): PanoramaAccess {
  return {
    ...panoramaPermissions(role),
    userId: "u1",
    areaIds: new Set(scope.areaIds ?? []),
    processIds: new Set(scope.processIds ?? []),
    viewOnlyAreaIds: new Set(scope.viewOnlyAreaIds ?? []),
    viewOnlyProcessIds: new Set(scope.viewOnlyProcessIds ?? []),
  };
}

function withDueDate(data: PanoramaData, id: string, dueDate: string): PanoramaData {
  return {
    ...data,
    actions: data.actions.map((item) => (item.id === id ? { ...item, dueDate } : item)),
  };
}

describe("RBAC dos perfis", () => {
  test("admin e manager alteram prazo; gerente, supervisor e user não", () => {
    expect(panoramaPermissions("admin").action.updateDueDate).toBe(true);
    expect(panoramaPermissions("manager").action.updateDueDate).toBe(true);
    expect(panoramaPermissions("gerente").action.updateDueDate).toBe(false);
    expect(panoramaPermissions("supervisor").action.updateDueDate).toBe(false);
    expect(panoramaPermissions("user").action.updateDueDate).toBe(false);
  });

  test("somente admin altera o catálogo", () => {
    expect(panoramaPermissions("admin").catalog.update).toBe(true);
    expect(panoramaPermissions("manager").catalog.update).toBe(false);
  });

  test("perfil desconhecido ou nulo cai no mais restrito (user)", () => {
    expect(panoramaPermissions(null).role).toBe("user");
    expect(panoramaPermissions("hacker").role).toBe("user");
  });
});

describe("prazo de entrega", () => {
  test("manager pode alterar o prazo", () => {
    const after = withDueDate(doc, "A-001", "2027-01-01");
    expect(validateChanges(doc, after, access("manager"))).toBeNull();
  });

  test("gerente não pode alterar o prazo de ação existente", () => {
    const after = withDueDate(doc, "A-001", "2027-01-01");
    expect(validateChanges(doc, after, access("gerente"))).toContain("prazo");
  });

  test("gerente pode criar ação com prazo e editar outros campos", () => {
    const after: PanoramaData = {
      ...doc,
      actions: [
        ...doc.actions.map((item) =>
          item.id === "A-001" ? { ...item, progress: 50, notes: "ok" } : item,
        ),
        action("A-004", "p1", "a1", { dueDate: "2027-03-01" }),
      ],
    };
    expect(validateChanges(doc, after, access("gerente"))).toBeNull();
  });
});

describe("estrutura (/api/panorama/structure)", () => {
  const structure = {
    areas: doc.areas,
    processes: doc.processes.map(({ id, areaId, name, icon }) => ({ id, areaId, name, icon })),
  };
  const ids = (value: { areas: { id: string }[]; processes: { id: string }[] }) => ({
    areas: value.areas.map((item) => item.id),
    processes: value.processes.map((item) => item.id),
  });

  test("perfil com escopo total vê tudo", () => {
    expect(scopeStructure(structure, access("admin"))).toBe(structure);
  });

  test("segue exatamente o recorte do documento inteiro", () => {
    for (const scope of [
      access("supervisor", { areaIds: ["a1"] }),
      access("user", { areaIds: ["a1"], processIds: ["p2"] }),
      access("user", { areaIds: ["a1", "a2"], processIds: ["p1"] }),
      access("user"),
    ]) {
      expect(ids(scopeStructure(structure, scope))).toEqual(ids(scopeDocument(doc, scope)));
    }
  });

  test("área limitada a processos só mostra os processos selecionados", () => {
    const scoped = scopeStructure(structure, access("user", { areaIds: ["a1"], processIds: ["p2"] }));
    expect(ids(scoped)).toEqual({ areas: ["a1"], processes: ["p2"] });
  });

  test("sem áreas atribuídas não vê nada", () => {
    expect(ids(scopeStructure(structure, access("user")))).toEqual({ areas: [], processes: [] });
  });
});

describe("supervisor (áreas atribuídas)", () => {
  const supervisor = access("supervisor", { areaIds: ["a1"] });

  test("enxerga somente as áreas atribuídas", () => {
    const scoped = scopeDocument(doc, supervisor);
    expect(scoped.areas.map((item) => item.id)).toEqual(["a1"]);
    expect(scoped.processes.map((item) => item.id)).toEqual(["p1", "p2"]);
    expect(scoped.actions.map((item) => item.id)).toEqual(["A-001", "A-002"]);
  });

  test("cria e edita processos na própria área", () => {
    const before = scopeDocument(doc, supervisor);
    const after: PanoramaData = {
      ...before,
      processes: [
        ...before.processes.map((item) =>
          item.id === "p1" ? { ...item, status: "critico" } : item,
        ),
        process("p9", "a1"),
      ],
    };
    expect(validateChanges(before, after, supervisor)).toBeNull();
  });

  test("não cria processo em área não atribuída", () => {
    const before = scopeDocument(doc, supervisor);
    const after = { ...before, processes: [...before.processes, process("p9", "a2")] };
    expect(validateChanges(before, after, supervisor)).not.toBeNull();
  });

  test("não cria, edita nem exclui áreas", () => {
    const before = scopeDocument(doc, supervisor);
    expect(
      validateChanges(before, { ...before, areas: [...before.areas, { id: "a9", name: "X", color: "#fff" }] }, supervisor),
    ).not.toBeNull();
    expect(
      validateChanges(before, { ...before, areas: [{ ...before.areas[0], name: "Outro" }] }, supervisor),
    ).not.toBeNull();
  });

  test("não exclui processos", () => {
    const before = scopeDocument(doc, supervisor);
    const after = { ...before, processes: before.processes.slice(1), actions: before.actions.slice(1) };
    expect(validateChanges(before, after, supervisor)).not.toBeNull();
  });

  test("não altera prazo", () => {
    const before = scopeDocument(doc, supervisor);
    expect(validateChanges(before, withDueDate(before, "A-001", "2027-01-01"), supervisor)).toContain("prazo");
  });

  test("mescla preserva o que está fora do escopo e evita ID de ação repetido", () => {
    const before = scopeDocument(doc, supervisor);
    const after: PanoramaData = {
      ...before,
      // O cliente só enxerga A-001/A-002 e gera A-003, que já existe em a2.
      actions: [...before.actions, action("A-003", "p1", "a1", { problem: "Nova" })],
    };
    expect(validateChanges(before, after, supervisor)).toBeNull();
    const merged = mergeScopedDocument(doc, before, after);
    expect(merged.areas).toEqual(doc.areas);
    expect(merged.processes.map((item) => item.id)).toEqual(["p1", "p2", "p3"]);
    expect(merged.actions.find((item) => item.problem === "Nova")?.id).toBe("A-004");
    expect(merged.actions.find((item) => item.id === "A-003")?.processId).toBe("p3");
  });
});

describe("user (áreas atribuídas no cadastro)", () => {
  const user = access("user", { areaIds: ["a1"] });

  test("enxerga todos os processos e ações das áreas atribuídas", () => {
    const scoped = scopeDocument(doc, user);
    expect(scoped.areas.map((item) => item.id)).toEqual(["a1"]);
    expect(scoped.processes.map((item) => item.id)).toEqual(["p1", "p2"]);
    expect(scoped.actions.map((item) => item.id)).toEqual(["A-001", "A-002"]);
  });

  test("edita processo e ação da área", () => {
    const before = scopeDocument(doc, user);
    const after: PanoramaData = {
      ...before,
      processes: before.processes.map((item) =>
        item.id === "p1" ? { ...item, status: "alerta" } : item,
      ),
      actions: before.actions.map((item) =>
        item.id === "A-001" ? { ...item, progress: 80 } : item,
      ),
    };
    expect(validateChanges(before, after, user)).toBeNull();
  });

  test("não cria processos", () => {
    const before = scopeDocument(doc, user);
    expect(
      validateChanges(before, { ...before, processes: [...before.processes, process("p9", "a1")] }, user),
    ).not.toBeNull();
  });

  test("cria ações nos processos liberados", () => {
    const before = scopeDocument(doc, user);
    expect(
      validateChanges(before, { ...before, actions: [...before.actions, action("A-009", "p1", "a1")] }, user),
    ).toBeNull();
  });

  test("não move processo de área nem altera prazo", () => {
    const multi = access("user", { areaIds: ["a1", "a2"] });
    const before = scopeDocument(doc, multi);
    expect(
      validateChanges(
        before,
        { ...before, processes: before.processes.map((item) => (item.id === "p1" ? { ...item, areaId: "a2" } : item)) },
        multi,
      ),
    ).not.toBeNull();
    expect(validateChanges(before, withDueDate(before, "A-001", "2027-01-01"), multi)).toContain("prazo");
  });
});

describe("área + processo definidos no cadastro", () => {
  test("user limitado a um processo vê só ele (e as ações dele)", () => {
    const user = access("user", { areaIds: ["a1"], processIds: ["p1"] });
    const scoped = scopeDocument(doc, user);
    expect(scoped.areas.map((item) => item.id)).toEqual(["a1"]);
    expect(scoped.processes.map((item) => item.id)).toEqual(["p1"]);
    expect(scoped.actions.map((item) => item.id)).toEqual(["A-001"]);
  });

  test("área sem processo marcado libera todos os processos dela", () => {
    const supervisor = access("supervisor", {
      areaIds: ["a1", "a2"],
      processIds: ["p1"],
    });
    const scoped = scopeDocument(doc, supervisor);
    // a1 limitada a p1; a2 sem processo marcado = todos (p3).
    expect(scoped.processes.map((item) => item.id)).toEqual(["p1", "p3"]);
  });

  test("processo atribuído fora das áreas atribuídas não aparece", () => {
    const user = access("user", { areaIds: ["a1"], processIds: ["p3"] });
    const scoped = scopeDocument(doc, user);
    // p3 é de a2 (não atribuída); a1 fica sem restrição.
    expect(scoped.processes.map((item) => item.id)).toEqual(["p1", "p2"]);
  });

  test("user não edita processo fora do que foi atribuído", () => {
    const user = access("user", { areaIds: ["a1"], processIds: ["p1"] });
    const before = scopeDocument(doc, user);
    const after: PanoramaData = {
      ...before,
      processes: [...before.processes, { ...doc.processes[1], status: "critico" }],
    };
    // p2 não estava visível: aparece como "novo" e o user não cria processos.
    expect(validateChanges(before, after, user)).not.toBeNull();
  });
});

describe("nível de acesso: editar × só visualizar", () => {
  test("processo 'só visualizar' aparece, mas não pode ser editado", () => {
    const user = access("user", {
      areaIds: ["a1"],
      processIds: ["p1", "p2"],
      viewOnlyProcessIds: ["p2"],
    });
    const before = scopeDocument(doc, user);
    expect(before.processes.map((item) => item.id)).toEqual(["p1", "p2"]);
    expect(editableScopeJson(doc, user).processIds).toEqual(["p1"]);

    const editP1 = {
      ...before,
      processes: before.processes.map((item) =>
        item.id === "p1" ? { ...item, status: "alerta" } : item,
      ),
    };
    expect(validateChanges(before, editP1, user)).toBeNull();

    const editP2 = {
      ...before,
      processes: before.processes.map((item) =>
        item.id === "p2" ? { ...item, status: "alerta" } : item,
      ),
    };
    expect(validateChanges(before, editP2, user)).toContain("visualizar");

    const editActionP2 = {
      ...before,
      actions: before.actions.map((item) =>
        item.id === "A-002" ? { ...item, progress: 90 } : item,
      ),
    };
    expect(validateChanges(before, editActionP2, user)).toContain("visualizar");

    // Cria ação no processo que edita, mas não no "só visualizar".
    const newActionP1 = { ...before, actions: [...before.actions, action("A-010", "p1", "a1")] };
    expect(validateChanges(before, newActionP1, user)).toBeNull();
    const newActionP2 = { ...before, actions: [...before.actions, action("A-011", "p2", "a1")] };
    expect(validateChanges(before, newActionP2, user)).toContain("visualizar");
  });

  test("área 'só visualizar': supervisor vê tudo dela, mas não cria nem edita", () => {
    const supervisor = access("supervisor", {
      areaIds: ["a1", "a2"],
      viewOnlyAreaIds: ["a2"],
    });
    const before = scopeDocument(doc, supervisor);
    expect(before.processes.map((item) => item.id)).toEqual(["p1", "p2", "p3"]);
    expect(editableScopeJson(doc, supervisor)).toEqual({
      areaIds: ["a1"],
      processIds: ["p1", "p2"],
    });

    expect(
      validateChanges(before, { ...before, processes: [...before.processes, process("p9", "a2")] }, supervisor),
    ).not.toBeNull();
    expect(
      validateChanges(before, { ...before, processes: [...before.processes, process("p9", "a1")] }, supervisor),
    ).toBeNull();
    expect(
      validateChanges(before, { ...before, actions: [...before.actions, action("A-009", "p3", "a2")] }, supervisor),
    ).toContain("visualizar");
  });

  test("escopo total não tem restrição de edição", () => {
    expect(editableScopeJson(doc, access("manager"))).toEqual({
      areaIds: null,
      processIds: null,
    });
  });
});

describe("etapas da ação", () => {
  const step = (id: string, extra: Partial<ActionStep> = {}): ActionStep => ({
    id,
    title: `Etapa ${id}`,
    responsibles: [],
    dueDate: "2026-11-15",
    done: false,
    notes: "",
    ...extra,
  });
  const withSteps = (steps: ActionStep[]): PanoramaData => ({
    ...doc,
    actions: doc.actions.map((item) => (item.id === "A-001" ? { ...item, steps } : item)),
  });
  const saved = withSteps([step("s1")]);
  const scope = { areaIds: ["a1"] };

  test("gerente, supervisor e user criam, renomeiam e concluem; não mudam prazo nem excluem", () => {
    for (const role of ["gerente", "supervisor", "user"] as const) {
      const viewer = access(role, scope);
      const check = (steps: ActionStep[]) =>
        validateChanges(scopeDocument(saved, viewer), scopeDocument(withSteps(steps), viewer), viewer);
      expect(check([step("s1", { done: true, title: "Novo nome" }), step("s2")])).toBeNull();
      expect(check([step("s1", { notes: "Aguardando fornecedor" })])).toBeNull();
      expect(check([step("s1", { dueDate: "2026-11-20" })])).toContain("prazo das etapas");
      expect(check([])).toContain("excluir etapas");
      // Excluir e recriar não serve de atalho para trocar o prazo.
      expect(check([step("s9", { dueDate: "2026-11-20" })])).toContain("excluir etapas");
    }
  });

  test("manager muda prazo e exclui", () => {
    const manager = access("manager");
    expect(validateChanges(saved, withSteps([step("s1", { dueDate: "2026-11-20" })]), manager)).toBeNull();
    expect(validateChanges(saved, withSteps([]), manager)).toBeNull();
  });

  test("só visualizar não altera etapas", () => {
    const viewer = access("supervisor", { ...scope, viewOnlyAreaIds: ["a1"] });
    const before = scopeDocument(saved, viewer);
    const after = scopeDocument(withSteps([step("s1", { done: true })]), viewer);
    expect(validateChanges(before, after, viewer)).toContain("somente para visualizar");
    const commented = scopeDocument(withSteps([step("s1", { notes: "x" })]), viewer);
    expect(validateChanges(before, commented, viewer)).toContain("somente para visualizar");
  });

  test("prazo fora do período da ação é recusado", () => {
    const manager = access("manager");
    for (const dueDate of ["2026-10-31", "2026-12-02"]) {
      expect(validateChanges(doc, withSteps([step("s1", { dueDate })]), manager)).toContain("prazo da etapa");
    }
    // Encurtar o prazo da ação deixando a etapa de fora também.
    expect(validateChanges(saved, withDueDate(saved, "A-001", "2026-11-10"), manager)).toContain("prazo da etapa");
  });

  test("cliente antigo (sem steps) não apaga as etapas", () => {
    const incoming = {
      ...saved,
      actions: saved.actions.map((item) => ({ ...item, steps: undefined })),
    };
    expect(withSavedSteps(saved, incoming)).toEqual(saved);
  });

  test("cliente antigo (etapas sem notes) não apaga as observações", () => {
    const commented = withSteps([step("s1", { notes: "Evidência" })]);
    const send = (notes?: string) =>
      withSavedSteps(commented, {
        ...commented,
        actions: commented.actions.map((item) => ({
          ...item,
          steps: item.steps.map((entry) => ({ ...entry, notes })),
        })),
      });
    expect(send()).toEqual(commented);
    // Texto vazio é remoção de verdade.
    expect(send("")).toEqual(withSteps([step("s1")]));
  });

  test("merge de escopo preserva etapas dentro e fora do recorte", () => {
    const current = {
      ...doc,
      actions: doc.actions.map((item) => ({ ...item, steps: [step(`s-${item.id}`)] })),
    };
    const before = scopeDocument(current, access("supervisor", scope));
    expect(mergeScopedDocument(current, before, before).actions).toEqual(current.actions);
  });
});

describe("registro de usuários", () => {
  test("admin e manager registram usuários; os demais não", () => {
    expect(canRegisterUsers("admin")).toBe(true);
    expect(canRegisterUsers("manager")).toBe(true);
    expect(canRegisterUsers("gerente")).toBe(false);
    expect(canRegisterUsers("supervisor")).toBe(false);
    expect(canRegisterUsers("user")).toBe(false);
  });

  test("manager registra managers, mas não atribui o perfil admin", () => {
    expect(ASSIGNABLE_ROLES.manager).not.toContain("admin");
    expect(ASSIGNABLE_ROLES.manager).toEqual(["manager", "gerente", "supervisor", "user"]);
    expect(ASSIGNABLE_ROLES.admin).toContain("admin");
  });

  test("manager vê e edita contas do mesmo nível e pode promover a manager", () => {
    expect(MANAGEABLE_ROLES.manager).toEqual(["manager", "gerente", "supervisor", "user"]);
    expect(editableRoles("manager", "manager", false)).toContain("manager");
    expect(editableRoles("manager", "gerente", false)).toEqual([
      "manager",
      "gerente",
      "supervisor",
      "user",
    ]);
    expect(editableRoles("manager", "manager", true)).toEqual(["manager"]);
    expect(editableRoles("admin", "admin", true)).toContain("manager");
  });

  test("manager troca a própria senha, mas não a de outro manager ou admin", () => {
    expect(canSetPassword("manager", "manager", true)).toBe(true);
    expect(canSetPassword("manager", "manager", false)).toBe(false);
    expect(canSetPassword("manager", "admin", false)).toBe(false);
    expect(canSetPassword("manager", "gerente", false)).toBe(true);
    expect(canSetPassword("gerente", "gerente", true)).toBe(false);
    expect(canSetPassword("admin", "admin", false)).toBe(true);
  });

  test("admin e manager ativam/desativam contas, menos a própria", () => {
    expect(canToggleActive("admin", "admin", false)).toBe(true);
    expect(canToggleActive("admin", "admin", true)).toBe(false);
    for (const role of ["gerente", "supervisor", "user"] as const) {
      expect(canToggleActive("manager", role, false)).toBe(true);
      expect(canToggleActive(role, "user", false)).toBe(false);
    }
    expect(canToggleActive("manager", "manager", false)).toBe(false);
    expect(canToggleActive("manager", "manager", true)).toBe(false);
    expect(canToggleActive("manager", "admin", false)).toBe(false);
  });

  test("manager lista, edita, desativa e redefine senha (alvo restrito no servidor), mas não exclui", () => {
    expect(roleCan("manager", { user: ["list"] })).toBe(true);
    expect(roleCan("manager", { user: ["update", "set-email"] })).toBe(true);
    expect(roleCan("manager", { user: ["set-password"] })).toBe(true);
    expect(roleCan("manager", { user: ["ban"] })).toBe(true);
    expect(roleCan("manager", { user: ["delete"] })).toBe(false);
    expect(roleCan("manager", { user: ["impersonate"] })).toBe(false);
    expect(roleCan("manager", { session: ["list"] })).toBe(false);
    expect(canManageUsers("manager")).toBe(true);
    expect(canManageUsers("gerente")).toBe(false);
    expect(canManageUsers("admin")).toBe(true);
  });
});
