import { describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/d1";
import { createTestD1Database } from "../helpers/cloudflare-shims";
import {
  AuthorizationError,
  authorizeWorkspaceAccess,
} from "../../worker/lib/auth-guard";
import {
  profiles,
  schema,
  user,
  workspaceMembers,
  workspaces,
} from "../../worker/db/schema";

describe("Cross-Workspace Tenant Isolation Security Tests (Cloudflare D1)", () => {
  async function setupTwoTenants() {
    const { d1 } = createTestD1Database();
    const db = drizzle(d1, { schema });
    const nowDate = new Date();
    const nowIso = nowDate.toISOString();

    const userA = {
      id: "11111111-1111-4111-8111-111111111111",
      email: "alice@example.com",
      name: "Alice",
      isDemo: false,
    };
    const userB = {
      id: "22222222-2222-4222-8222-222222222222",
      email: "bob@example.com",
      name: "Bob",
      isDemo: false,
    };

    await db.insert(user).values([
      { id: userA.id, name: userA.name, email: userA.email, createdAt: nowDate, updatedAt: nowDate },
      { id: userB.id, name: userB.name, email: userB.email, createdAt: nowDate, updatedAt: nowDate },
    ]);
    await db.insert(profiles).values([
      { id: userA.id, email: userA.email, fullName: userA.name, createdAt: nowIso, updatedAt: nowIso },
      { id: userB.id, email: userB.email, fullName: userB.name, createdAt: nowIso, updatedAt: nowIso },
    ]);

    const alicePersonalId = "aaaa1111-1111-4111-8111-111111111111";
    const aliceBusinessId = "aaaa2222-2222-4222-8222-222222222222";
    const bobBusinessId = "bbbb2222-2222-4222-8222-222222222222";

    await db.insert(workspaces).values([
      {
        id: alicePersonalId,
        ownerId: userA.id,
        name: "Alice Personal",
        type: "personal",
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: aliceBusinessId,
        ownerId: userA.id,
        name: "Alice Bakery",
        type: "business",
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: bobBusinessId,
        ownerId: userB.id,
        name: "Bob Coffee",
        type: "business",
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ]);

    await db.insert(workspaceMembers).values([
      {
        id: "m1",
        workspaceId: alicePersonalId,
        userId: userA.id,
        role: "owner",
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: "m2",
        workspaceId: aliceBusinessId,
        userId: userA.id,
        role: "owner",
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: "m3",
        workspaceId: bobBusinessId,
        userId: userB.id,
        role: "owner",
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        // Bob is only a 'member' in Alice's business for role testing
        id: "m4",
        workspaceId: aliceBusinessId,
        userId: userB.id,
        role: "member",
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ]);

    return { db, userA, userB, alicePersonalId, aliceBusinessId, bobBusinessId };
  }

  it("allows a user to access their own authorized Personal and Business workspaces", async () => {
    const { db, userA, alicePersonalId, aliceBusinessId } = await setupTwoTenants();

    const pCtx = await authorizeWorkspaceAccess(db, userA, alicePersonalId, {
      requiredType: "personal",
    });
    expect(pCtx.workspaceId).toBe(alicePersonalId);
    expect(pCtx.isOwner).toBe(true);

    const bCtx = await authorizeWorkspaceAccess(db, userA, aliceBusinessId, {
      requiredType: "business",
    });
    expect(bCtx.workspaceId).toBe(aliceBusinessId);
  });

  it("BLOCKS cross-tenant access when Bob tries to access Alice's Personal workspace", async () => {
    const { db, userB, alicePersonalId } = await setupTwoTenants();

    await expect(
      authorizeWorkspaceAccess(db, userB, alicePersonalId)
    ).rejects.toMatchObject({ status: 403 });
  });

  it("BLOCKS cross-tenant access when Alice tries to access Bob's Business workspace", async () => {
    const { db, userA, bobBusinessId } = await setupTwoTenants();

    await expect(
      authorizeWorkspaceAccess(db, userA, bobBusinessId)
    ).rejects.toBeInstanceOf(AuthorizationError);
  });

  it("BLOCKS Personal-to-Business workspace boundary violation even for the same owner", async () => {
    const { db, userA, alicePersonalId, aliceBusinessId } = await setupTwoTenants();

    await expect(
      authorizeWorkspaceAccess(db, userA, alicePersonalId, {
        requiredType: "business",
      })
    ).rejects.toMatchObject({ status: 403 });

    await expect(
      authorizeWorkspaceAccess(db, userA, aliceBusinessId, {
        requiredType: "personal",
      })
    ).rejects.toMatchObject({ status: 403 });
  });

  it("BLOCKS non-owner member from owner-only workspace operations", async () => {
    const { db, userB, aliceBusinessId } = await setupTwoTenants();

    await expect(
      authorizeWorkspaceAccess(db, userB, aliceBusinessId, {
        requireOwner: true,
      })
    ).rejects.toMatchObject({ status: 403 });
  });
});
