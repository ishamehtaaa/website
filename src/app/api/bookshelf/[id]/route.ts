import { requireOwner } from "@/server/auth";
import { deleteBook, updateBook } from "@/server/bookshelf";
import { idParam, notFound, readJson, route } from "@/server/http";

type Params = { id: string };

export const PATCH = route<Params>(async (req, { id }) => {
  await requireOwner();
  const book = updateBook(idParam(id), await readJson(req, 100_000));
  if (!book) throw notFound();
  return Response.json(book);
});

export const DELETE = route<Params>(async (_req, { id }) => {
  await requireOwner();
  deleteBook(idParam(id));
  return Response.json({ ok: true });
});
