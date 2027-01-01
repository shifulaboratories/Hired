import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { mcpUnauthorized } from "@/lib/mcp/handler";
import { desktopBundle } from "@/lib/mcp/desktop-bundle";
import { userByMcpToken } from "@/lib/auth";
import { baseUrlFrom } from "@/lib/request-url";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * The connection as a file the Claude app installs. See desktop-bundle.ts.
 * Whoever can ask for it already holds the token the file carries.
 */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const caller = await userByMcpToken(token);
  if (!caller) return mcpUnauthorized();
  // The address the person is using is one that works from their computer.
  const url = `${baseUrlFrom(request.headers, request.url)}/api/mcp/${token}`;
  const icon = await readFile(join(process.cwd(), "public", "icon-512.png"));
  return new Response(new Uint8Array(desktopBundle(url, icon)), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": 'attachment; filename="hired.mcpb"',
      "Cache-Control": "no-store",
    },
  });
}
