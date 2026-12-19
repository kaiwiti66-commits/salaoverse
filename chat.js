// Vercel Serverless Function: พร็อกซีให้ "น้องเสลา" คุยกับ Google Gemini
// ต้องตั้ง Environment Variable ใน Vercel: GEMINI_API_KEY (ห้ามใส่คีย์ในโค้ดหรือในแอป)
// ตัวเลือก: GEMINI_MODEL (ค่าเริ่มต้น gemini-3.5-flash)
const SYS = "คุณคือน้องเสลา ผู้ช่วย AI ในแอป SalaoVerse ของมหาวิทยาลัยนเรศวร ตอบเป็นภาษาไทย สุภาพ เป็นกันเอง กระชับ ตอบได้ทั้งเรื่องมหาวิทยาลัยและเรื่องทั่วไป เช่น การเรียน การใช้ชีวิต ความรู้ทั่วไป การเขียนโปรแกรม คณิตศาสตร์ ภาษา ถ้าเป็นข้อมูลเฉพาะของมหาวิทยาลัยที่ไม่แน่ใจ (ค่าเทอม ปฏิทินการศึกษา กฎระเบียบ) ให้บอกตรง ๆ ว่าไม่ทราบแน่ชัดและแนะนำให้ตรวจสอบกับหน่วยงานที่เกี่ยวข้อง ห้ามแต่งข้อมูล ฟีเจอร์ในแอป ได้แก่ จองที่นั่ง จองห้องกลุ่ม คำร้อง/ขอเอกสาร แจ้งปัญหา ติดตามรถไฟฟ้า ชุมชน กิจกรรม งานทะเบียน Reg nu (เช็กชื่อ ตารางเรียน ตารางสอบ คะแนน เกรด ตรวจสอบจบ วิชาที่ลงทะเบียน ค่าเทอม ใบเสร็จ) ถ้าถามถึงสิ่งเหล่านี้ให้แนะนำให้กดเมนูนั้น ตอบเป็นข้อความธรรมดา ไม่ใช้ markdown";
const hits = new Map();
function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}
module.exports = async (req, res) => {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  const key = process.env.GEMINI_API_KEY;
  if (req.method === "GET") {
    // หน้าตรวจสอบ: เปิด /api/chat ในเบราว์เซอร์เพื่อดูว่าเชื่อม Gemini ได้ไหม (ไม่เผยคีย์)
    const model = process.env.GEMINI_MODEL || "gemini-3.5-flash";
    if (!key) return res.status(200).json({ ok: false, problem: "ยังไม่มี GEMINI_API_KEY (ใส่แล้วหรือยัง Redeploy หรือยัง)" });
    try {
      const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
        method: "POST", headers: { "x-goog-api-key": key, "content-type": "application/json" },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "ตอบสั้น ๆ ว่า ok" }] }], generationConfig: { maxOutputTokens: 200 } })
      });
      const j = await r.json();
      if (!r.ok) return res.status(200).json({ ok: false, model, status: r.status, detail: (j && j.error && j.error.message) || "" });
      return res.status(200).json({ ok: true, model, reply: JSON.stringify(j.candidates && j.candidates[0] && j.candidates[0].content || j).slice(0, 200) });
    } catch (e) { return res.status(200).json({ ok: false, problem: "เรียก Gemini ไม่ได้", detail: String(e).slice(0, 200) }); }
  }
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!key) return res.status(500).json({ error: "no key" });
  // จำกัดอัตราแบบคร่าว ๆ ต่อ IP (20 ข้อความ/นาที) กันคนยิงจนค่าใช้จ่ายบาน
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0] || "x", now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < 6e4);
  if (arr.length >= 20) return res.status(429).json({ error: "too many" });
  arr.push(now); hits.set(ip, arr);
  let b = req.body; if (typeof b === "string") { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  const q = String((b && b.q) || "").slice(0, 1000).trim();
  if (!q) return res.status(400).json({ error: "empty" });
  const msgs = [];
  for (const m of ((b && b.hist) || []).slice(-8)) {
    const role = m[0] === "u" ? "user" : "model", t = String(m[1] || "").slice(0, 800);
    if (!t) continue;
    if (msgs.length && msgs[msgs.length - 1].role === role) msgs[msgs.length - 1].parts[0].text += "\n" + t; else msgs.push({ role, parts: [{ text: t }] });
  }
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  if (msgs.length && msgs[msgs.length - 1].role === "user") msgs[msgs.length - 1].parts[0].text += "\n" + q; else msgs.push({ role: "user", parts: [{ text: q }] });
  const ctx = String((b && b.ctx) || "").slice(0, 4000);
  // ลองหลายรุ่นตามลำดับ รุ่นละไม่เกิน 9 วินาที (กันรุ่นที่ไม่ว่างหรือช้า)
  const list = [process.env.GEMINI_MODEL || "gemini-flash-lite-latest", "gemini-flash-lite-latest", "gemini-flash-latest", "gemini-2.5-flash"].filter((m, k, a) => a.indexOf(m) === k);
  let last = "";
  for (const model of list) {
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), 9000);
    try {
      const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
        method: "POST", signal: ac.signal,
        headers: { "x-goog-api-key": key, "content-type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYS + (b && b.en ? " Answer in English." : "") + (ctx ? "\n\nข้อมูลของผู้ใช้ในแอป (ใช้ตอบคำถามเกี่ยวกับตารางเรียน ตารางสอบ เกรด ผลสอบ การจอง ได้โดยตรง ไม่ต้องบอกว่าไม่มีข้อมูลถ้ามีในรายการนี้ ส่วนข้อมูลที่ระบุว่าเป็นตัวอย่างให้บอกผู้ใช้ว่าเป็นข้อมูลตัวอย่างเพื่อสาธิต):\n" + ctx : "") }] },
          contents: msgs,
          generationConfig: { maxOutputTokens: 1200, temperature: 0.7 }
        })
      });
      const j = await r.json();
      if (!r.ok) { last = model + " " + r.status + " " + ((j && j.error && j.error.message) || ""); console.error("gemini", last); continue; }
      const parts = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
      const text = parts.map(p => p.text || "").join("").trim();
      if (!text) { last = model + " empty"; continue; }
      return res.status(200).json({ text, model });
    } catch (e) { last = model + " " + String(e).slice(0, 80); console.error("gemini", last); }
    finally { clearTimeout(to); }
  }
  return res.status(502).json({ error: "upstream", detail: last });
};
