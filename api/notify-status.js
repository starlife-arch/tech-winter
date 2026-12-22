const { admin, db, sendEmail, customerEmail, adminEmails } = require('./_lib');

// Admin-only: emails the customer the request's current status.
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    db(); // make sure firebase-admin is initialised
    const user = await admin.auth().verifyIdToken(token);
    const allowed = adminEmails();
    if (allowed.length && !allowed.includes(String(user.email || '').toLowerCase())) return res.status(403).json({ error: 'Not allowed' });
    const id = String((req.body && req.body.id) || '');
    if (!/^[A-Za-z0-9]{10,40}$/.test(id)) return res.status(400).json({ error: 'Bad id' });
    const snap = await db().collection('requests').doc(id).get();
    if (!snap.exists) return res.status(404).json({ error: 'Request not found' });
    const r = snap.data();
    if (!r.email) return res.status(200).json({ ok: true, emailed: false, reason: 'no-email' });
    await sendEmail({ to: r.email, toName: r.name, ...customerEmail(r, r.status || 'new') });
    return res.status(200).json({ ok: true, emailed: true });
  } catch (e) {
    console.error(e);
    const auth = /token|auth/i.test(String(e.code || e.message));
    return res.status(auth ? 401 : 500).json({ error: auth ? 'Please sign in again' : 'Could not send email' });
  }
};
