const { admin, db, sendEmail, ticketCustomerEmail, ticketAdminEmail, adminEmails } = require('./_lib');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const id = String((req.body && req.body.id) || '');
  if (!/^[A-Za-z0-9]{10,40}$/.test(id)) return res.status(400).json({ error: 'Bad id' });
  try {
    if (!process.env.BREVO_API_KEY || !process.env.SENDER_EMAIL) return res.status(500).json({ error: 'Email service is not configured' });
    const ref = db().collection('tickets').doc(id);
    const claimed = await db().runTransaction(async t => {
      const snap = await t.get(ref);
      if (!snap.exists) return null;
      const d = snap.data();
      if (d.notifiedAt) return null;
      t.update(ref, { notifiedAt: admin.firestore.FieldValue.serverTimestamp() });
      return d;
    });
    if (!claimed) return res.status(200).json({ ok: true, skipped: true });
    const recipients = adminEmails();
    const jobs = recipients.map(to => sendEmail({ to, ...ticketAdminEmail(claimed, id) }));
    if (claimed.email) jobs.push(sendEmail({ to: claimed.email, toName: claimed.name, ...ticketCustomerEmail(claimed) }));
    const results = await Promise.allSettled(jobs);
    const failed = results.filter(x => x.status === 'rejected');
    failed.forEach(x => console.error(x.reason));
    return res.status(200).json({ ok: true, emailed: results.length - failed.length, failed: failed.length });
  } catch (e) { console.error(e); return res.status(500).json({ error: 'Could not send ticket notifications' }); }
};
