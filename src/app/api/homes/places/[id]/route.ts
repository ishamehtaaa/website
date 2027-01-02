import { viewer } from "@/server/auth";
import { changePlace, dropPlace } from "@/features/homes/server/trips";
import { HttpError, idParam, readJson, route } from "@/server/http";

const signedIn = async () => {
  if (!(await viewer())) throw new HttpError(401, "log in first");
};

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  await signedIn();
  return Response.json(await changePlace(idParam(id), await readJson(req, 10_000)));
});

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  await signedIn();
  dropPlace(idParam(id));
  return Response.json({ ok: true });
});
