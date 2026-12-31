import { ownerRoute } from "@/server/auth";
import { INTERESTS, openPlace, setInterests, topUpSoon, type Interest } from "@/features/flights/server/briefs";
import { HttpError, readJson } from "@/server/http";

// A place's interests ({ interests: ["food", ...] }): its trips' plans are
// redone for them in the background once the clicking stops (the guide and
// events stay).
export const PUT = ownerRoute<{ code: string }>(async (req, { code }) => {
  const { interests } = await readJson(req, 2_000);
  if (!Array.isArray(interests) || !interests.every(i => (INTERESTS as readonly unknown[]).includes(i)))
    throw new HttpError(400, `interests are some of ${INTERESTS.join(", ")}`);
  setInterests(code.toUpperCase(), interests as Interest[]);
  topUpSoon();
  return Response.json({ ok: true });
});

// I opened this place on a trip ({ trip }): make it a day-by-day plan too.
export const POST = ownerRoute<{ code: string }>(async (req, { code }) => {
  const { trip } = await readJson(req, 2_000);
  if (typeof trip !== "string") throw new HttpError(400, "which trip?");
  await openPlace(trip, code.toUpperCase());
  return Response.json({ ok: true });
});
