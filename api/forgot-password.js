const { admin, db, sendEmail, resetEmail, adminEmails } = require('./_lib');

// Public endpoint. Always answers the same way so it cannot be used to discover who the admin is.
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const email = String((req.body && req.body.email) || '').trim().toLowerCase();
  try {
    if (email && adminEmails().includes(email)) {
      db();
      const link = await admin.auth().generatePasswordResetLink(email);
      await sendEmail({ to: email, ...resetEmail(link) });
    }
  } catch (e) {
    console.error(e);
  }
  return res.status(200).json({ ok: true });
};
