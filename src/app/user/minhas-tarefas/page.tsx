import { MyActionsScreen } from "@/components/panorama/my-actions";

export const metadata = { title: "Minhas tarefas" };

/**
 * Ações e etapas cujo responsável é o usuário logado. A sessão e o Panorama
 * vêm do layout de /user (`SessionGate require="user"`); o servidor já entrega
 * só o que o usuário pode ver. Regra de "minhas": `src/lib/panorama/my-actions.ts`.
 */
export default function MinhasTarefasPage() {
  return <MyActionsScreen />;
}
