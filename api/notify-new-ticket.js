const crypto = require('crypto');
const { admin, db, sendEmail, ticketCustomerEmail, ticketAdminEmail, adminEmails } = require('./_lib');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const id = String((req.body && req.body.id) || '');
  if (!/^[A-Za-z0-9]{10,40}$/.test(id)) return res.status(400).json({ error: 'Bad ticket reference' });
  try {
    if (!process.env.BREVO_API_KEY || !process.env.SENDER_EMAIL) return res.status(500).json({ error: 'Email service is not configured' });
    const store = db();
    const ref = store.collection('tickets').doc(id);
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const result = await store.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error('Ticket not found');
      const d = snap.data();
      if (d.ticketNumber && d.accessTokenHash) return { data:d, already:true };
      const counterRef = store.collection('system').doc('ticketCounter');
      const counterSnap = await tx.get(counterRef);
      const next = Number(counterSnap.exists ? counterSnap.data().nextNumber || 1 : 1);
      const year = new Date().getFullYear();
      const ticketNumber = 'WF-' + year + '-' + String(next).padStart(5,'0');
      const messages = Array.isArray(d.messages) && d.messages.length ? d.messages : [{ sender:'customer', name:d.name || 'Customer', message:d.message || '', createdAt:new Date().toISOString() }];
      tx.set(counterRef,{nextNumber:next+1,updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
      tx.update(ref,{ticketNumber,accessTokenHash:tokenHash,messages,notifiedAt:admin.firestore.FieldValue.serverTimestamp()});
      return {data:{...d,ticketNumber,messages},already:false};
    });
    if (result.already) return res.status(409).json({error:'Ticket has already been initialized. Use the ticket access link from your confirmation email.'});
    const ticket = result.data;
    const site = (process.env.SITE_URL || 'https://www.winterfell.co.ke').replace(/\/$/,'');
    const accessUrl = site + '/?ticket=' + encodeURIComponent(ticket.ticketNumber) + '&key=' + token;
    const recipients = adminEmails();
    const jobs = recipients.map(to => sendEmail({to,...ticketAdminEmail(ticket,id)}));
    if(ticket.email) jobs.push(sendEmail({to:ticket.email,toName:ticket.name,...ticketCustomerEmail(ticket,accessUrl)}));
    const results = await Promise.allSettled(jobs);
    const failed = results.filter(x=>x.status==='rejected');
    failed.forEach(x=>console.error(x.reason));
    return res.status(200).json({ok:true,ticketNumber:ticket.ticketNumber,accessToken:token,accessUrl,emailed:results.length-failed.length,failed:failed.length});
  } catch(e) { console.error(e); return res.status(500).json({error:e.message==='Ticket not found'?'Ticket not found':'Could not initialize ticket or send notifications'}); }
};
