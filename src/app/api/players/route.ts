import { listRoster } from "@/lib/server/sessions";

export async function GET() {
  return Response.json(await listRoster());
}
