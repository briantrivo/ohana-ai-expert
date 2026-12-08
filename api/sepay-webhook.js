import crypto from "crypto";

const GOOGLE_SHEET_WEBHOOK_URL =
  process.env.GOOGLE_SHEET_WEBHOOK_URL ||
  "https://script.google.com/macros/s/AKfycbwlYK0UcsFwZStFfjWhMUcT-62HDwJx32_kCtYfuaNYqnI9ebD9T1lOzkGu9PYkBSRX/exec";

function getMemoryStore() {
  if (!globalThis.__ohanaExpertPayments) {
    globalThis.__ohanaExpertPayments = new Map();
  }
  return globalThis.__ohanaExpertPayments;
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, secure-token");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method === "GET") {
    return res.status(200).json({
      ok: true,
      service: "Ohana AI Expert SePay Webhook Ready",
    });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method Not Allowed" });
  }

  try {
    const configuredSecret = (process.env.SEPAY_WEBHOOK_SECRET || "").trim();
    if (configuredSecret) {
      const authHeader = (req.headers["authorization"] || "").trim();
      const tokenHeader = (req.headers["secure-token"] || "").trim();
      const strippedAuth = authHeader.replace(/^(Apikey|Bearer)\s+/i, "").trim();
      const authorized =
        (strippedAuth.length > 0 && safeEqual(strippedAuth, configuredSecret)) ||
        (tokenHeader.length > 0 && safeEqual(tokenHeader, configuredSecret));
      if (!authorized) {
        return res.status(401).json({ success: false, error: "Unauthorized webhook" });
      }
    }

    let payload = req.body || {};
    if (typeof payload === "string") {
      try {
        payload = JSON.parse(payload);
      } catch {
        payload = {};
      }
    }

    const transferType = String(payload.transferType || "in").toLowerCase();
    if (transferType === "out") {
      return res.status(200).json({ success: true, ignored: "outgoing transfer" });
    }

    const rawContent = String(
      payload.content || payload.description || payload.code || ""
    );
    const amount = Number(payload.transferAmount ?? payload.amount ?? 0);
    const ref = String(payload.referenceCode || payload.id || `SEPAY-${Date.now()}`);
    const gateway = String(payload.gateway || "MBBank");
    const accountNumber = String(payload.accountNumber || "03388998899");

    const codeMatch = rawContent.toUpperCase().match(/(EXPERT\d{5,8}|OHANA\d{5,8})/);
    const orderCode = codeMatch ? codeMatch[1] : null;

    if (orderCode) {
      const store = getMemoryStore();
      store.set(orderCode, {
        paid: true,
        orderCode,
        amount,
        referenceCode: ref,
        gateway,
        accountNumber,
        paidAt: new Date().toISOString(),
        content: rawContent,
      });
    }

    // Ghi nhận giao dịch SePay vào Google Sheet
    if (GOOGLE_SHEET_WEBHOOK_URL) {
      await fetch(GOOGLE_SHEET_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          time: new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }),
          full_name: orderCode ? `Thanh toán SePay (${orderCode})` : "Thanh toán SePay",
          phone: "",
          email: "",
          demand: `Chuyển khoản ${gateway} STK ${accountNumber}`,
          ticket: "Ohana AI Expert (Thanh toán SePay)",
          attendees: "1",
          source: "SePay Webhook",
          note: `✅ ĐÃ NHẬN ${amount.toLocaleString("vi-VN")}đ | Ref: ${ref} | ND: ${rawContent}`,
          status: "da_thanh_toan",
        }),
        redirect: "follow",
      }).catch((err) => console.error("Google Sheet log error:", err));
    }

    return res.status(200).json({
      success: true,
      orderCode,
      amount,
      referenceCode: ref,
    });
  } catch (error) {
    console.error("SePay webhook error:", error);
    return res.status(500).json({ success: false, error: error.message });
  }
}
