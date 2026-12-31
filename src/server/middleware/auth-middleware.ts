import type { MiddlewareHandler } from "hono";
import { drizzle } from "drizzle-orm/d1";
import type { Env } from "../../../worker-configuration";
import { schema } from "../../../worker/db/schema";
import { ensureDemoSeeded } from "../../../worker/db/seed-demo";
import type { AuthenticatedUser } from "../../../worker/lib/auth-guard";
import { requireAuthenticatedUser } from "../permissions/workspace-permissions";

export interface AuthVariables {
  authUser: AuthenticatedUser;
}

export const requireAuthMiddleware: MiddlewareHandler<{
  Bindings: Env;
  Variables: AuthVariables;
}> = async (c, next) => {
  const authUser = await requireAuthenticatedUser(c.req.raw, c.env);
  if (authUser.isDemo) {
    const db = drizzle(c.env.DB, { schema });
    await ensureDemoSeeded(db);
  }
  c.set("authUser", authUser);
  await next();
};
