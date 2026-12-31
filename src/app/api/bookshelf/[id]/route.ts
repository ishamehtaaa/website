import { ownerRoute } from "@/server/auth";
import { deleteBook, updateBook } from "@/features/bookshelf/server/bookshelf";
import { idParam, notFound, readJson } from "@/server/http";

type Params = { id: string };

export const PATCH = ownerRoute<Params>(async (req, { id }) => {
  const book = updateBook(idParam(id), await readJson(req, 100_000));
  if (!book) throw notFound();
  return Response.json(book);
});

export const DELETE = ownerRoute<Params>(async (_req, { id }) => {
  deleteBook(idParam(id));
  return Response.json({ ok: true });
});
