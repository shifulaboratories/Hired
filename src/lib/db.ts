import type { AsyncLocalStorage } from "node:async_hooks";
import { PrismaClient } from "@prisma/client";

/**
 * The one database client, with Postgres row-level security as a second lock.
 *
 * The first lock is the data layer itself: every function takes the owner's
 * userId and every query filters on it (invariant 1). This file adds a second
 * one underneath, for the code path where the arguments are chosen by a model
 * rather than by a screen — a tool call over MCP, the REST API or the built-in
 * assistant. Inside `asTenant(userId, …)` (dispatch.ts wraps every non-admin
 * tool in it) each query runs in a transaction that first sets
 * `hired.user_id` and switches to the `hired_tenant` role. Every table with a
 * "userId" column carries a policy for that role (migration
 * 20261215070000_tenant_rls), so a query that forgot its filter returns the
 * caller's rows and nobody else's, and a write naming another person's userId
 * is refused by Postgres.
 *
 * Outside asTenant nothing changes: the app's own role owns the tables, and an
 * owner is not subject to their policies. That is what keeps the instance-level
 * code — sweeps, the admin screens, sign-in — working without exceptions, and
 * why admin tools are dispatched outside it.
 *
 * Inert where it cannot work. A host whose database user may not create roles
 * gets no hired_tenant role (the migration skips it), `tenantReady` says so
 * once, and every query runs as before. No configuration, no env var.
 *
 * Interactive transactions: the setup runs as the first statement inside the
 * transaction, and the queries inside it are passed straight through, because
 * opening a second transaction from inside one would break the first's locks.
 *
 * Exported as a PrismaClient so the rest of the code base keeps its types; the
 * extension adds behaviour, not API.
 */

type Tenant = { userId: string; inTransaction: boolean };

/**
 * Made on first use rather than imported: a client component imports a
 * constant from a data file now and then (tag colours, say), which pulls this
 * file into the browser bundle, where node:async_hooks does not exist. Nothing
 * below runs there, so nothing there needs it. Next's server runtime puts the
 * class on globalThis; plain Node (the probe, the smoke test) hands it over
 * through getBuiltinModule.
 */
let store: AsyncLocalStorage<Tenant> | undefined;
function tenancyStore(): AsyncLocalStorage<Tenant> {
  if (!store) {
    const Store =
      (globalThis as unknown as { AsyncLocalStorage?: typeof AsyncLocalStorage }).AsyncLocalStorage ??
      (
        process as unknown as { getBuiltinModule(id: string): { AsyncLocalStorage: typeof AsyncLocalStorage } }
      ).getBuiltinModule("node:async_hooks").AsyncLocalStorage;
    store = new Store<Tenant>();
  }
  return store;
}
const tenancy = {
  getStore: () => tenancyStore().getStore(),
  run: <T>(value: Tenant, work: () => T) => tenancyStore().run(value, work),
  exit: <T>(work: () => T) => tenancyStore().exit(work),
};

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient; base?: PrismaClient };

const base =
  globalForPrisma.base ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

const TENANT_ROLE = "hired_tenant";

/**
 * Whether this database has the role and this connection may assume it. Asked
 * once a minute rather than once per process, so a role created by a later
 * migration is picked up without a restart. A fact about the database, not
 * about any request, so it is no exception to the stateless transport.
 */
let readyAt = 0;
let ready: Promise<boolean> | null = null;
export function tenantReady(): Promise<boolean> {
  if (!ready || Date.now() - readyAt > 60_000) {
    readyAt = Date.now();
    ready = base
      .$queryRaw<{ ok: boolean }[]>`SELECT pg_has_role(current_user, ${TENANT_ROLE}, 'MEMBER') AS ok`
      .then((rows) => rows[0]?.ok === true)
      .catch(() => false);
  }
  return ready;
}

/** One statement: who the rows belong to, and the role the policies apply to. */
function setup(client: PrismaClient, userId: string) {
  return client.$executeRaw`SELECT set_config('hired.user_id', ${userId}, true), set_config('role', ${TENANT_ROLE}, true)`;
}

async function asCaller<T>(run: () => Promise<T> | import("@prisma/client").Prisma.PrismaPromise<T>): Promise<T> {
  const tenant = tenancy.getStore();
  if (!tenant || tenant.inTransaction || !(await tenantReady())) return run();
  const [, result] = await base.$transaction([setup(base, tenant.userId), run() as import("@prisma/client").Prisma.PrismaPromise<T>]);
  return result;
}

// Model operations through $allModels, and the four raw ones by name: a raw
// query is exactly the kind that forgets a filter, so it gets the lock too.
const extend = () => base.$extends({
  query: {
    $allModels: {
      async $allOperations({ args, query }) {
        return asCaller(() => query(args));
      },
    },
    async $queryRaw({ args, query }) {
      return asCaller(() => query(args));
    },
    async $executeRaw({ args, query }) {
      return asCaller(() => query(args));
    },
    async $queryRawUnsafe({ args, query }) {
      return asCaller(() => query(args));
    },
    async $executeRawUnsafe({ args, query }) {
      return asCaller(() => query(args));
    },
  },
});

/**
 * `db.$transaction` inside a tenant: the setup goes first, inside the same
 * transaction, and the queries the callback makes are marked as already in one.
 */
function tenantTransaction(target: ReturnType<typeof extend>) {
  return async (input: unknown, options?: unknown) => {
    const tenant = tenancy.getStore();
    if (!tenant || tenant.inTransaction || !(await tenantReady())) {
      return (target.$transaction as (a: unknown, b?: unknown) => Promise<unknown>)(input, options);
    }
    const inside: Tenant = { ...tenant, inTransaction: true };
    if (typeof input === "function") {
      return (target.$transaction as (a: unknown, b?: unknown) => Promise<unknown>)(
        (tx: PrismaClient) =>
          tenancy.run(inside, async () => {
            await setup(tx, tenant.userId);
            return await (input as (tx: PrismaClient) => Promise<unknown>)(tx);
          }),
        options,
      );
    }
    const results = (await tenancy.run(inside, () =>
      (target.$transaction as (a: unknown, b?: unknown) => Promise<unknown[]>)(
        [setup(base, tenant.userId), ...(input as unknown[])],
        options,
      ),
    )) as unknown[];
    return results.slice(1);
  };
}

// Only on the server. In a browser bundle (see tenancyStore) Prisma's stub
// throws on any property read, $extends included, so building the client at
// import would take down the screen that merely imported a constant; the bare
// stub is what was exported there before, and nothing calls it.
const client: PrismaClient =
  typeof window === "undefined"
    ? (new Proxy(extend(), {
        get(target, property, receiver) {
          if (property === "$transaction") return tenantTransaction(target);
          return Reflect.get(target, property, receiver);
        },
      }) as unknown as PrismaClient)
    : base;

export const db: PrismaClient = globalForPrisma.prisma ?? client;

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
  globalForPrisma.base = base;
}

/**
 * Run `work` as one person, with the database enforcing it. Everything the
 * callback awaits — including fire-and-forget work it starts — runs as them.
 */
export function asTenant<T>(userId: string, work: () => Promise<T>): Promise<T> {
  // Awaited inside run: a Prisma query is lazy, and one handed back unawaited
  // would otherwise start after the context had already ended.
  return tenancy.run({ userId, inTransaction: false }, async () => await work());
}

/** Step out of a tenant, for instance-level work started from inside one. */
export function asInstance<T>(work: () => Promise<T>): Promise<T> {
  return tenancy.exit(async () => await work());
}
