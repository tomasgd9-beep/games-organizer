import { createSession, listRecentSessions, CommandError, type CreateInput } from "@/lib/server/sessions";

export async function GET() {
  return Response.json(await listRecentSessions());
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as CreateInput;
    if (!Array.isArray(body.players)) throw new CommandError("players must be a list of names");
    const code = await createSession(body);
    return Response.json({ code }, { status: 201 });
  } catch (e) {
    const err = e as CommandError;
    return Response.json({ error: err.message ?? "Something went wrong" }, { status: err.status ?? 500 });
  }
}
