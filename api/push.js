// Vercel Serverless Function: ส่งแจ้งเตือน (Web Push) ไปยังเครื่องนิสิตที่กดเปิดการแจ้งเตือนไว้
// ต้องตั้ง Environment Variables ใน Vercel (ห้ามใส่ในโค้ด / ห้ามส่งในแชต):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY  (สร้างด้วย: npx web-push generate-vapid-keys)
// ตัวเลือก: PUSH_PINS (ค่าเริ่มต้น "1234,5678" = PIN เจ้าหน้าที่/อาจารย์ของหลังบ้านสาธิต), VAPID_SUBJECT
const webpush = require("web-push");
const SBU = "https://omgvafnlqhuvnkkcglze.supabase.co";
const SBK = "sb_publishable_fUZikd8VGkHqrqNRJs9sMA_LztUiZfY"; // กุญแจ publishable (เปิดเผยได้โดยออกแบบ)
function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}
async function sb(method, path) {
  const r = await fetch(SBU + "/rest/v1/" + path, { method, headers: { apikey: SBK, "Content-Type": "application/json" } });
  if (!r.ok) throw new Error("supabase " + r.status);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
module.exports = async (req, res) => {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  const pub = process.env.VAPID_PUBLIC_KEY, prv = process.env.VAPID_PRIVATE_KEY;
  if (req.method === "GET") {
    // เปิด /api/push ในเบราว์เซอร์เพื่อตรวจว่าตั้งค่าครบไหม (ไม่เผยกุญแจ)
    return res.status(200).json({ ok: !!(pub && prv), problem: pub && prv ? null : "ยังไม่มี VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY (ใส่แล้วหรือยัง Redeploy หรือยัง)" });
  }
  if (req.method !== "POST") return res.status(405).json({ ok: false });
  if (!pub || !prv) return res.status(500).json({ ok: false, error: "ยังไม่ได้ตั้งค่า VAPID keys" });
  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  b = b || {};
  const pins = (process.env.PUSH_PINS || "1234,5678").split(",").map(s => s.trim());
  if (!pins.includes(String(b.pin || ""))) return res.status(401).json({ ok: false, error: "PIN ไม่ถูกต้อง" });
  const title = String(b.title || "").slice(0, 80), body = String(b.body || "").slice(0, 180);
  if (!title) return res.status(400).json({ ok: false, error: "ไม่มีหัวข้อ" });
  try {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || "https://salaoverse.vercel.app", pub, prv);
    let q = "push_subs?select=id,endpoint,sub,owner&limit=2000";
    if (b.owner) q += "&owner=eq." + encodeURIComponent(String(b.owner));
    const subs = await sb("GET", q);
    const payload = JSON.stringify({ title, body, tag: String(b.tag || "salaoverse"), url: b.url || "./" });
    let sent = 0, failed = 0;
    await Promise.all((subs || []).map(async s => {
      try { await webpush.sendNotification(s.sub, payload); sent++; }
      catch (e) {
        failed++;
        if (e && (e.statusCode === 404 || e.statusCode === 410)) { try { await sb("DELETE", "push_subs?id=eq." + s.id); } catch (x) {} }
      }
    }));
    return res.status(200).json({ ok: true, sent, failed, total: (subs || []).length });
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e && e.message || e) });
  }
};
