import { Container, getContainer } from "@cloudflare/containers";

/**
 * Hired on Cloudflare Containers: one container running the published image,
 * and this Worker in front of it. The container's disk is thrown away when it
 * stops, which is fine because everything lives in the Postgres DATABASE_URL
 * points at.
 */
export class Hired extends Container {
  defaultPort = 3000;
  // Longer than the hourly wake-up below, so the app never sleeps: a start takes
  // twenty seconds or so, and an assistant that hits one gives up. "10m" cuts
  // the bill by nearly half if you'd rather wait.
  sleepAfter = "2h";
  envVars = { DATABASE_URL: this.env.DATABASE_URL };
}

async function running(env) {
  const app = getContainer(env.HIRED);
  // Migrations run before the server listens, so the first start is the slow one.
  await app.startAndWaitForPorts({
    ports: 3000,
    cancellationOptions: { instanceGetTimeoutMS: 60_000, portReadyTimeoutMS: 120_000 },
  });
  return app;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const forwarded = new Request(request);
    forwarded.headers.set("x-forwarded-host", url.host);
    forwarded.headers.set("x-forwarded-proto", url.protocol.slice(0, -1));
    return (await running(env)).fetch(forwarded);
  },
  // Hourly, from wrangler.jsonc. Keeps the digests, reminders and board checks
  // running, which the app does itself while it is awake.
  async scheduled(_event, env) {
    await (await running(env)).fetch("http://hired/api/health");
  },
};
