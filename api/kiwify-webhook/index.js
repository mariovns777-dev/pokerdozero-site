const https = require("https");

const MAILERLITE_API_KEY = process.env.MAILERLITE_API_KEY;
const KIWIFY_TOKEN = process.env.KIWIFY_WEBHOOK_TOKEN || "wztwdsfhdkt";

// Mapeamento produto Kiwify → grupo(s) MailerLite
const PRODUCT_GROUPS = {
  "5675df00-da45-11f1-a6f3-b13149f74507": ["203518612013582125"],         // Treinador
  "8748dab0-da9f-11f1-8ee4-0de54d90e7c1": ["203574513707779850"],         // Guia
  "8876d360-da9f-11f1-89a5-0928cde94d9b": ["203574515445270508"],         // Tracker
  "8968fb90-da9f-11f1-89a5-0928cde94d9b": [                               // Kit Completo
    "203518612013582125",
    "203574513707779850",
    "203574515445270508"
  ]
};

function addSubscriberToGroup(email, name, groupId) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({
      email,
      fields: { name },
      groups: [groupId]
    });

    const options = {
      hostname: "connect.mailerlite.com",
      path: "/api/subscribers",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${MAILERLITE_API_KEY}`,
        "Accept": "application/json"
      }
    };

    const req = https.request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => data += chunk);
      res.on("end", () => resolve({ status: res.statusCode, body: data }));
    });

    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

module.exports = async function (context, req) {
  // Validar token do Kiwify
  const payload = req.body;
  if (!payload || payload.token !== KIWIFY_TOKEN) {
    context.res = { status: 401, body: "Unauthorized" };
    return;
  }

  // Só processar compras aprovadas
  if (payload.event !== "order_approved" && payload.type !== "order.approved") {
    context.res = { status: 200, body: "Event ignored" };
    return;
  }

  const email = payload?.data?.customer?.email || payload?.Customer?.email;
  const name  = payload?.data?.customer?.name  || payload?.Customer?.name || "";
  const productId = payload?.data?.product?.id || payload?.Product?.id;

  if (!email || !productId) {
    context.res = { status: 400, body: "Missing email or product_id" };
    return;
  }

  const groups = PRODUCT_GROUPS[productId];
  if (!groups) {
    context.res = { status: 200, body: `Product ${productId} not mapped` };
    return;
  }

  try {
    const results = await Promise.all(groups.map(groupId => addSubscriberToGroup(email, name, groupId)));
    const failed = results.filter(r => r.status >= 400);
    if (failed.length > 0) {
      context.log.error("MailerLite error:", JSON.stringify(failed));
      context.res = { status: 200, body: `OK_BUT_ML_ERROR: ${failed.map(r => r.status + " " + r.body).join(" | ")}` };
      return;
    }
    context.log(`✅ ${email} adicionado ao(s) grupo(s): ${groups.join(", ")}`);
    context.res = { status: 200, body: "OK" };
  } catch (err) {
    context.log.error("Erro MailerLite:", err);
    context.res = { status: 500, body: "Internal error: " + err.message };
  }
};
