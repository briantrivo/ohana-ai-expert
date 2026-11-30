import crypto from "crypto";

function sortObjDataByKey(object) {
  const orderedObject = Object.keys(object)
    .sort()
    .reduce((obj, key) => {
      obj[key] = object[key];
      return obj;
    }, {});
  return orderedObject;
}

function convertObjToQueryStr(object) {
  return Object.keys(object)
    .filter((key) => object[key] !== undefined && object[key] !== null)
    .map((key) => {
      let value = object[key];
      if (value && Array.isArray(value)) {
        value = JSON.stringify(value.map((val) => sortObjDataByKey(val)));
      }
      if ([undefined, null, "undefined", "null"].includes(value)) {
        value = "";
      }
      return `${key}=${value}`;
    })
    .join("&");
}

function verifyPayosSignature(data, signature, checksumKey) {
  if (!checksumKey || !signature || !data || typeof data !== "object") return false;
  const sorted = sortObjDataByKey(data);
  const queryStr = convertObjToQueryStr(sorted);
  const expected = crypto
    .createHmac("sha256", checksumKey)
    .update(queryStr)
    .digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function getMemoryStore() {
  if (!globalThis.__ohanaExpertPayments) {
    globalThis.__ohanaExpertPayments = new Map();
  }
  return globalThis.__ohanaExpertPayments;
}

const GOOGLE_SHEET_WEBHOOK_URL =
  process.env.GOOGLE_SHEET_WEBHOOK_URL ||
  "https://script.google.com/macros/s/AKfycbwlYK0UcsFwZStFfjWhMUcT-62HDwJx32_kCtYfuaNYqnI9ebD9T1lOzkGu9PYkBSRX/exec";

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method === "GET") {
    return res.status(200).json({
      ok: true,
      service: "Ohana AI Expert PayOS Webhook Ready",
    });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method Not Allowed" });
  }

  try {
    let payload = req.body || {};
    if (typeof payload === "string") {
      try {
        payload = JSON.parse(payload);
      } catch {
        payload = {};
      }
    }

    // PayOS test ping (confirmWebhook sends { code: "00", data: ... } or empty verification)
    if (!payload.data && !payload.orderCode) {
      return res.status(200).json({ success: true, message: "PayOS webhook verified" });
    }

    const checksumKey = (process.env.PAYOS_CHECKSUM_KEY || "").trim();
    if (checksumKey && payload.data && payload.signature) {
      const valid = verifyPayosSignature(payload.data, payload.signature, checksumKey);
      if (!valid) {
        return res.status(401).json({ success: false, error: "Invalid PayOS signature" });
      }
    }

    const data = payload.data || payload;
    const isSuccess =
      payload.success === true ||
      payload.code === "00" ||
      data.code === "00";

    if (!isSuccess) {
      return res.status(200).json({ success: true, ignored: "non-success event" });
    }

    const orderCodeNum = data.orderCode ? String(data.orderCode) : "";
    const description = String(data.description || "");
    const amount = Number(data.amount || 0);
    const reference = String(data.reference || data.paymentLinkId || `PAYOS-${Date.now()}`);
    const accountNumber = String(data.accountNumber || "894567");

    const store = getMemoryStore();
    const record = {
      paid: true,
      orderCode: orderCodeNum,
      amount,
      referenceCode: reference,
      gateway: "PayOS (Techcombank)",
      accountNumber,
      paidAt: new Date().toISOString(),
      content: description,
    };

    if (orderCodeNum) {
      store.set(orderCodeNum.toUpperCase(), record);
    }
    const codeMatch = description.toUpperCase().match(/(EXPERT\d{5,9}|OHANA\d{5,9})/);
    if (codeMatch) {
      store.set(codeMatch[1], record);
    }

    if (GOOGLE_SHEET_WEBHOOK_URL) {
      await fetch(GOOGLE_SHEET_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          time: new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }),
          full_name: `Thanh toán PayOS (${orderCodeNum || codeMatch?.[1] || "OK"})`,
          phone: "",
          email: "",
          demand: `PayOS Techcombank STK ${accountNumber}`,
          ticket: "Ohana AI Expert (Thanh toán PayOS)",
          attendees: "1",
          source: "PayOS Webhook",
          note: `✅ ĐÃ NHẬN ${amount.toLocaleString("vi-VN")}đ | Ref: ${reference} | ND: ${description}`,
          status: "da_thanh_toan",
        }),
        redirect: "follow",
      }).catch((err) => console.error("Google Sheet log error:", err));
    }

    return res.status(200).json({
      success: true,
      orderCode: orderCodeNum,
      amount,
      reference,
    });
  } catch (error) {
    console.error("PayOS webhook error:", error);
    return res.status(500).json({ success: false, error: error.message });
  }
}
