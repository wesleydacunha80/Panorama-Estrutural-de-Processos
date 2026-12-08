import { after } from "next/server";
import { prisma } from "@/lib/prisma";
import { panoramaDataSchema, panoramaPatchSchema } from "@/lib/panorama/schema";
import type { IncomingPanoramaData } from "@/lib/panorama/access-rules";
import { applyPanoramaPatch, isEmptyPatch } from "@/lib/panorama/patch";
import {
  diffForStorage,
  hasBrokenReferences,
  hasDuplicateIds,
  isEmptyDiff,
} from "@/lib/panorama/storage-diff";
import { writeStorageDiff } from "@/lib/panorama/server/persist";
import {
  editableScopeJson,
  getPanoramaAccess,
  mergeScopedDocument,
  restrictedAreaIds,
  sameDocument,
  scopeDocument,
  validateChanges,
  type PanoramaAccess,
  withSavedSteps,
} from "@/lib/panorama/server/access";
import {
  getPanoramaDocument,
  invalidateHeadcount,
  invalidatePanoramaDocument,
  readPanoramaDocument,
} from "@/lib/panorama/server/data";
import { duplicateDenied } from "@/lib/panorama/duplicates";
import { massDeleteDenied } from "@/lib/panorama/mass-delete";
import { applySteps } from "@/lib/panorama/steps";
import { formatResponsibles } from "@/lib/panorama/responsibles";
import type { PanoramaData } from "@/lib/panorama/types";
import { emitRealtimeEvent } from "@/lib/realtime";
import { recordDocumentChanges } from "@/lib/panorama/server/history";

/**
 * Clientes antigos (aba aberta, app desktop desatualizado) leem `responsible`
 * como texto: vai junto, com a lista unida. Os novos usam só `responsibles`.
 */
function withLegacyResponsible(document: PanoramaData) {
  return {
    ...document,
    actions: document.actions.map((action) => ({
      ...action,
      responsible: formatResponsibles(action.responsibles),
      steps: action.steps.map((step) => ({
        ...step,
        responsible: formatResponsibles(step.responsibles),
      })),
    })),
  };
}

/** Estado que a tela guarda: o recorte do usuário e a versão dele. */
function stateJson(document: PanoramaData, access: PanoramaAccess) {
  return {
    data: withLegacyResponsible(scopeDocument(document, access)),
    // O que dá para editar dentro do recorte (null = tudo); o PUT revalida.
    editable: editableScopeJson(document, access),
    // Perfil atual no banco: a tela usa este, não o do cookie de sessão.
    role: access.role,
    updatedAt: document.updatedAt,
  };
}

/** Outra gravação chegou antes: nada é salvo e a tela recebe o estado atual. */
async function staleResponse(access: PanoramaAccess) {
  invalidatePanoramaDocument();
  return Response.json(
    {
      error:
        "Outra pessoa alterou os dados antes de você. A tela foi atualizada; refaça a alteração.",
      code: "stale",
      state: stateJson(await readPanoramaDocument(), access),
    },
    { status: 409 },
  );
}

class StaleDocumentError extends Error {}

function unauthorized() {
  return Response.json({ error: "Não autenticado." }, { status: 401 });
}

function forbidden(message: string) {
  return Response.json({ error: message }, { status: 403 });
}

export async function GET() {
  const access = await getPanoramaAccess();
  if (!access) return unauthorized();

  // Leitura com cache compartilhado (Redis quando configurado), recortada pelo
  // escopo do perfil (áreas e processos liberados no cadastro do usuário).
  const document = await getPanoramaDocument();
  return Response.json(stateJson(document, access));
}

async function readJson(request: Request): Promise<{ body: unknown } | null> {
  try {
    return { body: await request.json() };
  } catch {
    return null;
  }
}

function invalid(issues: unknown) {
  return Response.json({ error: "Dados inválidos.", issues }, { status: 400 });
}

/** Documento inteiro (clientes antigos). Grava só o que mudou. */
export async function PUT(request: Request) {
  const access = await getPanoramaAccess();
  if (!access) return unauthorized();

  const json = await readJson(request);
  if (!json) return Response.json({ error: "JSON inválido." }, { status: 400 });
  const parsed = panoramaDataSchema.safeParse(json.body);
  if (!parsed.success) return invalid(parsed.error.issues);

  const { baseUpdatedAt, ...sent } = parsed.data;
  // Documento vazio nunca é gravado (incidente de 06/12/2026).
  if (sent.areas.length + sent.processes.length + sent.actions.length === 0) {
    return Response.json(
      { error: "Documento vazio: nada foi salvo.", code: "empty-document" },
      { status: 400 },
    );
  }
  // Sem a versão de base não há como saber sobre o que a alteração foi feita
  // (ex.: tela que ainda não carregou os dados): recusa e devolve o estado atual.
  if (!baseUpdatedAt) return staleResponse(access);
  return saveDocument(access, baseUpdatedAt, () => sent);
}

/** Alteração parcial: só os itens criados/alterados e os ids removidos. */
export async function PATCH(request: Request) {
  const access = await getPanoramaAccess();
  if (!access) return unauthorized();

  const json = await readJson(request);
  if (!json) return Response.json({ error: "JSON inválido." }, { status: 400 });
  const parsed = panoramaPatchSchema.safeParse(json.body);
  if (!parsed.success) return invalid(parsed.error.issues);

  const { baseUpdatedAt, ...patch } = parsed.data;
  if (isEmptyPatch(patch)) {
    return Response.json({ error: "Nada a salvar." }, { status: 400 });
  }
  // O patch vale sobre o recorte que o usuário enxerga.
  return saveDocument(access, baseUpdatedAt, (before) =>
    applyPanoramaPatch<IncomingPanoramaData["actions"][number], IncomingPanoramaData>(
      before,
      patch,
    ),
  );
}

async function saveDocument(
  access: PanoramaAccess,
  baseUpdatedAt: string,
  build: (before: PanoramaData) => IncomingPanoramaData,
) {
  // Permissões (RBAC do Better Auth) + escopo: compara com o que o usuário
  // enxergava e recusa qualquer alteração que o perfil não permite.
  const current = await readPanoramaDocument();
  const before = scopeDocument(current, access);
  const incoming = withSavedSteps(before, build(before));
  if (baseUpdatedAt !== current.updatedAt) {
    // Reenvio de algo que já foi salvo (a resposta se perdeu): confirma sem regravar.
    const resent = { ...incoming, actions: incoming.actions.map(applySteps) };
    if (!sameDocument(before, resent)) return staleResponse(access);
    // Com PATCH isto só prova que ESTE envio já está no servidor, não que a tela
    // do cliente está em dia: `resent` impede o cliente de adotar a versão nova
    // como base dos próximos envios (eles levariam cópias velhas de itens).
    return Response.json({
      ...stateJson(current, access),
      savedVersion: current.updatedAt,
      resent: true,
    });
  }
  const denied = validateChanges(before, incoming, access);
  if (denied) return forbidden(denied);

  const merged =
    access.scope === "all"
      ? incoming
      : mergeScopedDocument(current, before, incoming);
  // Com etapas, o % e a conclusão da ação são calculados por elas.
  const document = { ...merged, actions: merged.actions.map(applySteps) };
  // Cadastro repetido (duplo envio, outra aba): recusa sem gravar nada.
  const duplicate = duplicateDenied(current, document);
  if (duplicate) return Response.json({ error: duplicate }, { status: 409 });
  // Exclusão em massa num único salvamento: recusa sem gravar nada.
  const massDelete = massDeleteDenied(current, document);
  if (massDelete) {
    console.warn("Panorama: salvamento recusado por exclusão em massa", {
      userId: access.userId,
      areas: `${current.areas.length}->${document.areas.length}`,
      processes: `${current.processes.length}->${document.processes.length}`,
      actions: `${current.actions.length}->${document.actions.length}`,
    });
    return Response.json(
      { error: massDelete, code: "mass-delete", state: stateJson(current, access) },
      { status: 422 },
    );
  }
  // Ids repetidos (ex.: item fora do escopo reenviado como novo): recusa, para
  // nunca sobrescrever um item que o usuário não enxerga.
  if (hasDuplicateIds(document)) {
    return Response.json({ error: "Dados inválidos: itens repetidos." }, { status: 400 });
  }
  // Item apontando para área/processo excluído: a exclusão apagaria o item em
  // cascata, sem histórico e sem a trava de exclusão em massa. Recusa.
  if (hasBrokenReferences(document)) {
    return Response.json(
      {
        error:
          "Exclusão recusada: ainda há processos ou ações vinculados. Mova ou exclua esses itens antes.",
      },
      { status: 409 },
    );
  }
  // Grava só as linhas que mudaram; sem mudança, não toca no banco.
  const diff = diffForStorage(current, document);
  if (isEmptyDiff(diff)) {
    return Response.json({
      ...stateJson(current, access),
      savedVersion: current.updatedAt,
    });
  }
  // Sempre maior que a versão anterior, mesmo no mesmo milissegundo.
  const currentVersion = new Date(current.updatedAt);
  const now = new Date(Math.max(Date.now(), currentVersion.getTime() + 1));

  // Supervisor limitado a processos específicos numa área: o processo que ele
  // cria ali passa a ficar liberado para ele (senão sumiria da tela).
  const restricted =
    access.scope === "all" ? new Set<string>() : restrictedAreaIds(current, access);
  const beforeProcessIds = new Set(before.processes.map((process) => process.id));
  const autoAssigned = incoming.processes
    .filter(
      (process) =>
        !beforeProcessIds.has(process.id) && restricted.has(process.areaId),
    )
    .map((process) => process.id);

  try {
    await prisma.$transaction(async (tx) => {
      // Troca a versão só se ela ainda for a que foi lida acima. A linha fica
      // travada até o fim: gravações simultâneas esperam e são recusadas.
      await tx.documentMeta.createMany({
        data: [{ id: "global", updatedAt: currentVersion }],
        skipDuplicates: true,
      });
      const { count } = await tx.documentMeta.updateMany({
        where: { id: "global", updatedAt: currentVersion },
        data: { updatedAt: now },
      });
      if (count === 0) throw new StaleDocumentError();

      // Só as linhas que mudaram (antes: o documento inteiro, a cada clique).
      await writeStorageDiff(tx, diff);

      // Remove vínculos de usuários com áreas/processos que deixaram de existir.
      if (diff.areas.removed.length) {
        await tx.userArea.deleteMany({ where: { areaId: { in: diff.areas.removed } } });
      }
      if (diff.processes.removed.length) {
        const removedProcesses = { where: { processId: { in: diff.processes.removed } } };
        await tx.userProcess.deleteMany(removedProcesses);
        // Idem para os dados da aba Pessoas de processos excluídos.
        await tx.processHeadcount.deleteMany(removedProcesses);
        await tx.processHeadcountTarget.deleteMany(removedProcesses);
      }
      if (autoAssigned.length > 0) {
        await tx.userProcess.createMany({
          data: autoAssigned.map((processId) => ({
            userId: access.userId,
            processId,
          })),
          skipDuplicates: true,
        });
      }
      // Um update por linha alterada: mover um processo com centenas de ações
      // passa dos 5 s padrão num banco remoto.
    }, { timeout: 30_000 });
  } catch (error) {
    if (error instanceof StaleDocumentError) return staleResponse(access);
    console.error("Erro ao persistir panorama:", error);
    return Response.json(
      { error: "Não foi possível salvar. Verifique IDs e vínculos." },
      { status: 400 },
    );
  }

  // Histórico de alterações (antes/depois por item), para consultar e restaurar.
  // Roda depois da resposta (`after`): é melhor esforço e não precisa atrasar a
  // confirmação do salvamento. `current` e `document` não mudam depois daqui.
  after(() =>
    recordDocumentChanges(
      current,
      document,
      { userId: access.userId, userName: access.userName ?? "" },
      now,
    ),
  );

  // Expira o cache na hora e responde com o que acabou de ser salvo.
  invalidatePanoramaDocument();
  // A aba Pessoas só muda quando processo é excluído (dados dele são apagados).
  if (diff.processes.removed.length) invalidateHeadcount();
  // Notifica outras sessões/instâncias em tempo real.
  emitRealtimeEvent({ topic: "panorama", type: "updated", entity: "document" });
  const savedDocument = await readPanoramaDocument();
  const savedAccess = {
    ...access,
    processIds: new Set([...access.processIds, ...autoAssigned]),
  };
  return Response.json({
    ...stateJson(savedDocument, savedAccess),
    // Versão desta gravação; `updatedAt` pode já ser de outra, feita em seguida.
    savedVersion: now.toISOString(),
  });
}
