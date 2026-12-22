const { admin, db, sendEmail, customerEmail, adminNewEmail } = require('./_lib');

// Public endpoint, called by the store right after a request is saved.
// It trusts only the request id: recipients come from the saved document, and each request can notify once.
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const id = String((req.body && req.body.id) || '');
  if (!/^[A-Za-z0-9]{10,40}$/.test(id)) return res.status(400).json({ error: 'Bad id' });
  try {
    const ref = db().collection('requests').doc(id);
    const claimed = await db().runTransaction(async (t) => {
      const snap = await t.get(ref);
      if (!snap.exists) return null;
      const d = snap.data();
      const ageMs = Date.now() - (d.createdAt && d.createdAt.toMillis ? d.createdAt.toMillis() : 0);
      if (d.notifiedAt || ageMs > 10 * 60 * 1000) return null;
      t.update(ref, { notifiedAt: admin.firestore.FieldValue.serverTimestamp() });
      return d;
    });
    if (!claimed) return res.status(200).json({ ok: true, skipped: true });
    const jobs = [];
    if (process.env.ADMIN_NOTIFY_EMAIL) jobs.push(sendEmail({ to: process.env.ADMIN_NOTIFY_EMAIL, ...adminNewEmail(claimed, id) }));
    if (claimed.email) jobs.push(sendEmail({ to: claimed.email, toName: claimed.name, ...customerEmail(claimed, 'new') }));
    const results = await Promise.allSettled(jobs);
    results.filter((r) => r.status === 'rejected').forEach((r) => console.error(r.reason));
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Could not send notifications' });
  }
};
