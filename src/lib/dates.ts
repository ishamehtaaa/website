// SQLite's datetime('now') is UTC without a zone marker: "2026-01-31 18:04:00".
export const parseDbDate = (s: string) => new Date(s.replace(" ", "T") + "Z");
