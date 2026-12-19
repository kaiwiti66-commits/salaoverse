// ส่งกุญแจสาธารณะ (VAPID public key) ให้แอปใช้สมัครรับแจ้งเตือน (กุญแจสาธารณะเปิดเผยได้)
module.exports = (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "public, max-age=300");
  res.status(200).json({ key: process.env.VAPID_PUBLIC_KEY || "" });
};
