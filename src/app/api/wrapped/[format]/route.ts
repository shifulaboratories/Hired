import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { searchWrapped } from "@/lib/data/wrapped";
import { svgPng, wrappedFilename } from "@/lib/funnel-image";
import { WRAPPED_HEIGHT, WRAPPED_WIDTH, wrappedSvg } from "@/lib/wrapped-card";

/**
 * The year-in-review card as a file. Auth-gated like the funnel image beside
 * it: it is drawn from one person's pipeline, and it is theirs to post, not
 * ours to serve to whoever has the address.
 *
 * ?year=2026 picks the year (this one by default); ?company=1 names the
 * company they accepted, which is off unless they ask.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ format: string }> }) {
  const user = await requireUser();
  const { format } = await params;
  if (format !== "png" && format !== "svg") {
    return NextResponse.json({ error: "Ask for png or svg." }, { status: 404 });
  }
  const query = new URL(request.url).searchParams;
  const yearParam = query.get("year");

  let stats;
  try {
    stats = await searchWrapped(user.id, {
      year: yearParam ? Number(yearParam) : undefined,
      nameCompany: query.get("company") === "1",
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Bad year." }, { status: 400 });
  }
  if (stats.applied === 0) {
    return NextResponse.json({ error: `Nothing was applied to in ${stats.year}.` }, { status: 409 });
  }

  const svg = wrappedSvg(stats);
  const headers = {
    "Cache-Control": "private, no-store",
  };
  if (format === "svg") {
    return new NextResponse(svg, {
      headers: {
        ...headers,
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Content-Disposition": `attachment; filename="${wrappedFilename(stats.year, "svg")}"`,
      },
    });
  }
  try {
    const png = await svgPng(svg, WRAPPED_WIDTH, WRAPPED_HEIGHT);
    return new NextResponse(new Uint8Array(png), {
      headers: {
        ...headers,
        "Content-Type": "image/png",
        "Content-Disposition": `attachment; filename="${wrappedFilename(stats.year, "png")}"`,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not render that." },
      { status: 503 },
    );
  }
}
