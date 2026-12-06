import { describe, expect, test } from "bun:test";
import { redirectFor } from "@/lib/session-access";

describe("redirecionamento do SessionGate", () => {
  test("/admin: só admin fica; os demais vão ao dashboard", () => {
    expect(redirectFor("admin", "admin")).toBeNull();
    for (const role of ["manager", "gerente", "supervisor", "user"]) {
      expect(redirectFor("admin", role)).toBe("/user/dashboard");
    }
  });

  test("áreas: só quem cria áreas", () => {
    expect(redirectFor("areas", "manager")).toBeNull();
    expect(redirectFor("areas", "gerente")).toBeNull();
    expect(redirectFor("areas", "supervisor")).toBe("/user/panorama");
    expect(redirectFor("areas", "user")).toBe("/user/panorama");
  });

  test("registro de usuários: admin vai ao /admin, manager fica, demais saem", () => {
    expect(redirectFor("register-users", "admin")).toBe("/admin");
    expect(redirectFor("register-users", "manager")).toBeNull();
    expect(redirectFor("register-users", "user")).toBe("/user/panorama");
  });

  test("qualquer sessão acessa a área do usuário; perfil desconhecido vira user", () => {
    expect(redirectFor("user", "user")).toBeNull();
    expect(redirectFor("admin", null)).toBe("/user/dashboard");
  });
});
