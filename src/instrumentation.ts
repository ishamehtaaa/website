// Runs once when the server starts: sets the home finder going. Not in dev
// (its "check now" button still works), and not in tests (HOMES_AUTO=off).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production" || process.env.HOMES_AUTO === "off") return;
  const { startHomes } = await import("@/features/homes/server/homes");
  startHomes();
}
