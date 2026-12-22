const { admin, db, sendEmail, ticketReplyEmail, adminEmails } = require('./_lib');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    if (!process.env.FIREBASE_SERVICE_ACCOUNT || !process.env.BREVO_API_KEY || !process.env.SENDER_EMAIL) return res.status(500).json({ error: 'Server email or Firebase configuration is missing' });
    // db() initializes the Firebase Admin app. Calling admin.auth() before this
    // was the cause of the previous token-verification failure.
    const store = db();
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) return res.status(401).json({ error: 'Admin sign-in token is missing. Please sign in again.' });
    let user;
    try { user = await admin.auth().verifyIdToken(token); }
    catch (e) { console.error('Admin token verification failed:', e.code || e.message); return res.status(401).json({ error: 'Admin session could not be verified. Sign out and sign in again.' }); }
    const allowed = adminEmails();
    if (!allowed.length || !allowed.includes(String(user.email || '').toLowerCase())) return res.status(403).json({ error: 'This login is not listed in ADMIN_EMAILS' });
    const id = String((req.body && req.body.id) || '');
    const adminName = String((req.body && req.body.adminName) || '').trim().slice(0,100);
    const message = String((req.body && req.body.message) || '').trim().slice(0,5000);
    if (!/^[A-Za-z0-9]{10,40}$/.test(id) || !adminName || !message) return res.status(400).json({ error: 'Ticket, admin name and reply are required' });
    const ref = store.collection('tickets').doc(id);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: 'Ticket not found' });
    const ticket = snap.data();
    if (!ticket.email) return res.status(400).json({ error: 'Customer email is missing' });
    const reply = { sender:'admin', adminName, message, adminEmail:String(user.email || ''), createdAt:new Date().toISOString() };
    await ref.update({ replies:admin.firestore.FieldValue.arrayUnion(reply), messages:admin.firestore.FieldValue.arrayUnion(reply), lastRepliedAt:admin.firestore.FieldValue.serverTimestamp(), status:'replied' });
    await sendEmail({ to:ticket.email, toName:ticket.name, ...ticketReplyEmail(ticket, reply) });
    return res.status(200).json({ ok:true, emailed:true, ticketNumber:ticket.ticketNumber || id });
  } catch (e) { console.error(e); return res.status(500).json({ error: 'Could not save or email the reply' }); }
};
