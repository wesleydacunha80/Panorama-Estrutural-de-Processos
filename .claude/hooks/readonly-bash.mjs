#!/usr/bin/env bun
// Hook PreToolUse (Bash) dos agentes somente leitura (explorer, debugger,
// security-reviewer, escalation). Barra comandos que alteram arquivos, banco,
// dependências ou git. É uma barreira de melhor esforço, não um sandbox.
// Saída 2 = bloqueia e devolve a mensagem do stderr ao agente.

const START = String.raw`(?:^|[;&|(\n]|\$\(|\b(?:sudo|xargs|exec|time|env)\s)\s*`;

const RULES = [
  [new RegExp(START + String.raw`(?:rm|mv|rmdir|truncate|dd|chmod|chown|ln|tee|touch|mkdir|patch)\b`), "altera arquivos"],
  [/\bsed\b[^|;&]*\s-[a-zA-Z]*i\b/, "sed -i altera arquivos"],
  [/\bgit\b[^|;&]*\s(?:add|am|apply|branch\s+-[dDmM]|checkout|cherry-pick|clean|commit|merge|mv|pull|push|rebase|reset|restore|revert|rm|stash(?!\s+(?:list|show)\b)|switch|tag|worktree)\b/, "altera o git"],
  [/\bprisma\b[^|;&]*\s(?:migrate|db\s+(?:push|seed|execute)|studio)\b/, "altera o banco"],
  [/\b(?:bun|npm|pnpm|yarn)\s+(?:run\s+)?db:(?!up\b)/, "altera o banco"],
  [/\b(?:bun|npm|pnpm|yarn)\s+(?:add|install|i|remove|rm|uninstall|update|upgrade|link)\b/, "altera dependências"],
  [/\b(?:psql|pg_restore|dropdb|createdb)\b/, "acessa o banco diretamente"],
  [/\beslint\b[^|;&]*--fix\b/, "eslint --fix altera arquivos"],
];

// Redirecionamento para arquivo, ignorando texto entre aspas, `>&N`, `N>&M` e /dev/null.
function writesToFile(command) {
  const bare = command.replace(/'[^']*'/g, "''").replace(/"(?:\\.|[^"\\])*"/g, '""');
  return /(?<![<=-])>>?(?!&)\s*(?!\/dev\/null\b)\S/.test(bare);
}

let command = "";
try {
  command = JSON.parse(await Bun.stdin.text())?.tool_input?.command ?? "";
} catch {
  process.exit(0);
}

let reason = RULES.find(([pattern]) => pattern.test(command))?.[1];
if (!reason && writesToFile(command)) reason = "redireciona saída para arquivo";

if (reason) {
  console.error(
    `Bloqueado (${reason}): este agente é somente leitura. Use comandos de leitura, testes ou tsc; se a mudança for necessária, descreva-a na resposta.`,
  );
  process.exit(2);
}
