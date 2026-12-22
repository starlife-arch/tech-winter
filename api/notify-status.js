const { admin, db, sendEmail, customerEmail, adminEmails } = require('./_lib');

// Admin-only: emails the customer the request's current status.
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    if (!process.env.FIREBASE_SERVICE_ACCOUNT) return res.status(500).json({ error: 'Server setup: FIREBASE_SERVICE_ACCOUNT is missing in Vercel (or the site was not redeployed after adding it).' });
    if (!process.env.BREVO_API_KEY || !process.env.SENDER_EMAIL) return res.status(500).json({ error: 'Server setup: BREVO_API_KEY or SENDER_EMAIL is missing in Vercel.' });
    try { db(); } catch (e) { console.error(e); return res.status(500).json({ error: 'Server setup: FIREBASE_SERVICE_ACCOUNT is not a valid key. Paste the whole one-line JSON again.' }); }
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) return res.status(401).json({ error: 'Please sign in again' });
    let user;
    try { user = await admin.auth().verifyIdToken(token); }
    catch (e) {
      console.error(e);
      if (/aud|project/i.test(String(e.message))) return res.status(500).json({ error: 'Server setup: the Firebase key is from a different project than the website. Generate the key from the same Firebase project as the site.' });
      return res.status(401).json({ error: 'Please sign in again' });
    }
    const allowed = adminEmails();
    if (allowed.length && !allowed.includes(String(user.email || '').toLowerCase())) return res.status(403).json({ error: 'This login is not in ADMIN_EMAILS in Vercel.' });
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
    return res.status(500).json({ error: /^Brevo/.test(String(e.message)) ? 'Brevo says: ' + (() => { const m = String(e.message).match(/"message"\s*:\s*"([^"]+)"/); return m ? m[1] : String(e.message).slice(0, 200); })() : 'Could not send email' });
  }
};
