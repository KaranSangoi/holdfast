import { currentWorkspace } from "@/lib/current";
import { readLab } from "@/lib/lab-view";

export async function GET() {
  return Response.json(await readLab(await currentWorkspace()));
}
