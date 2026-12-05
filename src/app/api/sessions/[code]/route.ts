import type { NextRequest } from "next/server";
import { getSession } from "@/lib/server/sessions";

export async function GET(req: NextRequest, ctx: RouteContext<"/api/sessions/[code]">) {
  const { code } = await ctx.params;
  const v = await getSession(code);
  if (!v) return Response.json({ error: "Session not found" }, { status: 404 });
  // Cheap polling: client sends the version it has; reply 204 if nothing changed.
  const since = req.nextUrl.searchParams.get("since");
  if (since && Number(since) === v.session.version) return new Response(null, { status: 204 });
  return Response.json(v, { headers: { "Cache-Control": "no-store" } });
}
