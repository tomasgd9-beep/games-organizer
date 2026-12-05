import type { NextRequest } from "next/server";
import { runCommand, CommandError, type Command } from "@/lib/server/sessions";

export async function POST(req: NextRequest, ctx: RouteContext<"/api/sessions/[code]/commands">) {
  const { code } = await ctx.params;
  try {
    const cmd = (await req.json()) as Command;
    const view = await runCommand(code, cmd);
    return Response.json(view);
  } catch (e) {
    if (e instanceof CommandError) return Response.json({ error: e.message }, { status: e.status });
    console.error(e);
    return Response.json({ error: "Something went wrong — try again" }, { status: 500 });
  }
}
