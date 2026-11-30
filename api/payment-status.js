export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  const code = String(req.query?.code || "").trim().toUpperCase();
  if (!code) {
    return res.status(400).json({ ok: false, error: "Missing order code" });
  }

  const store = globalThis.__ohanaExpertPayments;
  const record = store ? store.get(code) : null;

  return res.status(200).json({
    ok: true,
    paid: Boolean(record?.paid),
    record: record || null,
  });
}
