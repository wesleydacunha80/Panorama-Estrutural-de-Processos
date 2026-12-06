"use client";

import { useState } from "react";
import { EyeIcon, EyeOffIcon, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { fieldErrors, signInSchema } from "@/lib/validation/auth";

/**
 * Traduz erros de login do Better Auth (mensagens em inglês) para português.
 * Em especial, credenciais incorretas: código INVALID_EMAIL_OR_PASSWORD
 * (também chega como 401 sem código em algumas versões).
 */
function translateSignInError(error: {
  code?: string;
  message?: string;
  status?: number;
}): string {
  const code = error.code;
  const message = error.message ?? "";
  const status = error.status;

  // E-mail e/ou senha incorretos.
  if (
    code === "INVALID_EMAIL_OR_PASSWORD" ||
    code === "INVALID_PASSWORD" ||
    code === "USER_NOT_FOUND" ||
    code === "CREDENTIAL_ACCOUNT_NOT_FOUND" ||
    /invalid email or password/i.test(message) ||
    /invalid password/i.test(message) ||
    /user not found/i.test(message) ||
    status === 401
  ) {
    return "E-mail ou senha incorretos. Verifique os dados e tente novamente.";
  }

  // Limite de tentativas do login (rate limit).
  if (status === 429 || /too many requests/i.test(message)) {
    return "Muitas tentativas de login. Aguarde um minuto e tente novamente.";
  }

  return message || "Não foi possível entrar";
}

export default function SignInPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setErrors({});

    const parsed = signInSchema.safeParse({ email, password });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }

    setIsLoading(true);
    // Mantém o botão em "carregando" enquanto a página nova abre.
    let navigating = false;
    try {
      const result = await authClient.signIn.email(parsed.data);

      if (result.error) {
        setError(translateSignInError(result.error));
        return;
      }

      const sessionResult = await authClient.getSession();
      if (sessionResult.error) {
        setError("Não foi possível carregar a sessão");
        return;
      }

      // Admins caem no painel; usuários comuns caem no dashboard protegido.
      // Navegação completa: começa sem estado/cache de uma sessão anterior
      // (o Next preserva telas visitadas em <Activity> na navegação client-side).
      navigating = true;
      window.location.replace(
        sessionResult.data?.user?.role === "admin"
          ? "/admin"
          : "/user/dashboard",
      );
    } catch {
      setError("Não foi possível conectar ao servidor. Tente novamente.");
    } finally {
      if (!navigating) setIsLoading(false);
    }
  }

  return (
    <main className="relative isolate flex flex-1 items-center justify-center overflow-hidden bg-background p-6">
      {/* Fundo: brilho suave da marca, sem competir com o formulário. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60rem_30rem_at_50%_-10%,color-mix(in_oklab,var(--primary)_16%,transparent),transparent)]"
      />
      <div className="flex w-full max-w-md flex-col items-center gap-6">
        <div className="sign-in-enter flex flex-col items-center gap-3 text-center">
          {/* Logo vermelha: fundo branco garante leitura também no tema escuro. */}
          <span className="flex items-center rounded-2xl bg-white px-5 py-3.5 shadow-lg shadow-black/5 ring-1 ring-black/5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/jolivan.webp"
              alt="Jolivan"
              width={528}
              height={82}
              className="h-8 w-auto"
            />
          </span>
          <h1 className="text-xl font-semibold tracking-tight">Processos</h1>
        </div>
        <Card className="sign-in-enter w-full shadow-xl shadow-black/5 [--enter-delay:60ms]">
          <CardHeader>
            <CardTitle className="text-lg">Entrar</CardTitle>
            <CardDescription>
              Acesse sua conta com e-mail e senha.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleSubmit}
              noValidate
              className="flex flex-col gap-4"
            >
              <div className="flex flex-col gap-2">
                <Label htmlFor="email">E-mail</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  autoFocus
                  placeholder="voce@empresa.com.br"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  aria-invalid={Boolean(errors.email)}
                  aria-describedby={errors.email ? "email-error" : undefined}
                />
                {errors.email ? (
                  <p id="email-error" className="text-sm text-destructive">
                    {errors.email}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="password">Senha</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    aria-invalid={Boolean(errors.password)}
                    aria-describedby={
                      errors.password ? "password-error" : undefined
                    }
                    className="pr-10"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="absolute top-1/2 right-1 -translate-y-1/2 text-muted-foreground"
                    onClick={() => setShowPassword((visible) => !visible)}
                    aria-label={
                      showPassword ? "Ocultar senha" : "Mostrar senha"
                    }
                    aria-pressed={showPassword}
                    aria-controls="password"
                    title={showPassword ? "Ocultar senha" : "Mostrar senha"}
                  >
                    {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                  </Button>
                </div>
                {errors.password ? (
                  <p id="password-error" className="text-sm text-destructive">
                    {errors.password}
                  </p>
                ) : null}
              </div>
              {error ? (
                <p
                  role="alert"
                  className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
                >
                  {error}
                </p>
              ) : null}
              <Button
                type="submit"
                size="lg"
                className="h-10"
                disabled={isLoading}
              >
                {isLoading ? (
                  <>
                    <Loader2 className="animate-spin [animation-duration:600ms]" />
                    Entrando...
                  </>
                ) : (
                  "Entrar"
                )}
              </Button>
              <p className="text-sm text-muted-foreground">
                As contas são criadas pelo administrador do sistema.
              </p>
            </form>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
