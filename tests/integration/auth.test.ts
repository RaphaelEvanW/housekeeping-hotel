import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { afterAll, expect, it } from "vitest";

import { auth } from "../../src/server/auth";
import { db } from "../../src/server/db";

afterAll(() => db.$disconnect());

it("blocks self-service profile edits and enforces the password minimum", async () => {
  const id = randomUUID();
  const email = `${id}@example.test`;
  const password = randomUUID();
  await db.user.create({
    data: {
      id, email, name: "Original name", isActive: true,
      accounts: {
        create: {
          accountId: id, providerId: "credential",
          password: await hashPassword(password),
        },
      },
    },
  });

  try {
    const login = await auth.api.signInEmail({ body: { email, password }, asResponse: true });
    expect(login.status).toBe(200);
    const cookie = login.headers.get("set-cookie")?.split(";")[0];
    expect(cookie).toBeTruthy();
    const origin = new URL(process.env.BETTER_AUTH_URL!).origin;
    const post = (path: string, body: object) => auth.handler(new Request(
      `${origin}/api/auth/${path}`,
      {
        method: "POST",
        headers: { origin, cookie: cookie!, "content-type": "application/json" },
        body: JSON.stringify(body),
      },
    ));
    const edit = await post("update-user", { name: "Other staff" });
    const change = await post("change-password", {
      currentPassword: password, newPassword: "short-pass1",
    });
    expect.soft(edit.status).toBe(404);
    expect.soft(change.status).toBe(400);
    expect.soft(await change.json()).toMatchObject({ code: "PASSWORD_TOO_SHORT" });
  } finally {
    await db.user.delete({ where: { id } });
  }
});

it.each([
  { isActive: true, expectedStatus: 200, expectedSessions: 1 },
  { isActive: false, expectedStatus: 401, expectedSessions: 0 },
])(
  "login with isActive=$isActive returns $expectedStatus",
  async ({ isActive, expectedStatus, expectedSessions }) => {
    const userId = randomUUID();
    const email = `${userId}@example.test`;
    const password = randomUUID();
    const passwordHash = await hashPassword(password);

    await db.user.create({
      data: {
        id: userId,
        name: "Auth test account",
        email,
        isActive,
        accounts: {
          create: {
            accountId: userId,
            providerId: "credential",
            password: passwordHash,
          },
        },
      },
    });

    try {
      const response = await auth.api.signInEmail({
        body: { email, password },
        asResponse: true,
      });

      expect(response.status).toBe(expectedStatus);

      const sessionCount = await db.session.count({
        where: { userId },
      });

      expect(sessionCount).toBe(expectedSessions);
    } finally {
      await db.user.delete({
        where: { id: userId },
      });
    }
  },
);
