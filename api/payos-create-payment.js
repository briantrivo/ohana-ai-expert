import crypto from "crypto";

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method Not Allowed" });
  }

  const clientId = (process.env.PAYOS_CLIENT_ID || "").trim();
  const apiKey = (process.env.PAYOS_API_KEY || "").trim();
  const checksumKey = (process.env.PAYOS_CHECKSUM_KEY || "").trim();

  if (!clientId || !apiKey || !checksumKey) {
    return res.status(200).json({
      ok: false,
      configured: false,
      message: "PayOS credentials not configured yet",
    });
  }

  try {
    let body = req.body || {};
    if (typeof body === "string") {
      try {
        body = JSON.parse(body);
      } catch {
        body = {};
      }
    }

    const amount = Number(body.amount || 6600000);
    const orderCode = Number(
      body.numericOrderCode || String(Date.now()).slice(-9)
    );
    const description = String(
      body.description || `OHANA ${orderCode}`
    ).slice(0, 25);
    const baseUrl = "https://ohana-ai-expert.vercel.app";
    const returnUrl = `${baseUrl}/?paid=1&code=${orderCode}`;
    const cancelUrl = `${baseUrl}/#registration-form`;

    const signatureData = `amount=${amount}&cancelUrl=${cancelUrl}&description=${description}&orderCode=${orderCode}&returnUrl=${returnUrl}`;
    const signature = crypto
      .createHmac("sha256", checksumKey)
      .update(signatureData)
      .digest("hex");

    const payosResp = await fetch(
      "https://api-merchant.payos.vn/v2/payment-requests",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-client-id": clientId,
          "x-api-key": apiKey,
        },
        body: JSON.stringify({
          orderCode,
          amount,
          description,
          returnUrl,
          cancelUrl,
          signature,
        }),
      }
    );

    const data = await payosResp.json();
    if (data && data.code === "00" && data.data) {
      return res.status(200).json({
        ok: true,
        configured: true,
        orderCode: String(data.data.orderCode || orderCode),
        qrCode: data.data.qrCode || null,
        checkoutUrl: data.data.checkoutUrl || null,
        accountNumber: data.data.accountNumber || "894567",
        accountName: data.data.accountName || "CÔNG TY TNHH ASTRONIXA",
        amount: data.data.amount || amount,
        description: data.data.description || description,
      });
    }

    return res.status(200).json({
      ok: false,
      configured: true,
      error: data?.desc || "PayOS request failed",
    });
  } catch (error) {
    console.error("PayOS create-payment error:", error);
    return res.status(500).json({ ok: false, error: error.message });
  }
}
