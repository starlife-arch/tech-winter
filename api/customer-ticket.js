const crypto = require('crypto');
const { admin, db, sendEmail, adminEmails, ticketReplyEmail } = require('./_lib');

const hash = value => crypto.createHash('sha256').update(String(value || '')).digest('hex');
const realTimeISO = value => {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    const seconds = Number(value.seconds ?? value._seconds);
    if (Number.isFinite(seconds)) return new Date(seconds * 1000 + Math.floor(Number(value.nanoseconds ?? value._nanoseconds ?? 0) / 1e6)).toISOString();
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
};
module.exports = async (req,res) => {
  if(req.method!=='POST') return res.status(405).json({error:'POST only'});
  try {
    const store=db();
    const body=req.body||{};
    const ticketNumber=String(body.ticketNumber||'').trim();
    const accessToken=String(body.accessToken||'').trim();
    const action=String(body.action||'read');
    if(!/^WF-\d{4}-\d{5}$/.test(ticketNumber)||accessToken.length<32) return res.status(400).json({error:'Ticket number and access key are required'});
    const q=await store.collection('tickets').where('ticketNumber','==',ticketNumber).limit(1).get();
    if(q.empty) return res.status(404).json({error:'Ticket not found'});
    const doc=q.docs[0],ticket=doc.data();
    if(!ticket.accessTokenHash||hash(accessToken)!==ticket.accessTokenHash) return res.status(403).json({error:'This ticket link is invalid. Please use the secure link in your email.'});
    if(action==='read') {
      const initial=ticket.message?{sender:'customer',name:ticket.name,message:ticket.message,createdAt:realTimeISO(ticket.createdAt)||realTimeISO(ticket.createdAt?.toDate?.())}:null;
      const stored=(Array.isArray(ticket.messages)?ticket.messages:[]).map(m=>({...m,createdAt:realTimeISO(m.createdAt)||realTimeISO(m.timestamp)||null}));
      const hasInitial=initial&&stored.some(m=>m.sender==='customer'&&m.message===initial.message);
      const messages=stored.length?(initial&&!hasInitial?[initial,...stored]:stored):(initial?[initial,...(ticket.replies||[]).map(x=>({...x,sender:'admin'}))]:[]);
      return res.status(200).json({ok:true,ticket:{ticketNumber:ticket.ticketNumber,status:ticket.status||'open',name:ticket.name,messages}});
    }
    if(action==='reply') {
      const message=String(body.message||'').trim().slice(0,5000);
      if(!message) return res.status(400).json({error:'Please enter a message'});
      const entry={sender:'customer',name:ticket.name||'Customer',message,createdAt:new Date().toISOString()};
      await doc.ref.update({messages:admin.firestore.FieldValue.arrayUnion(entry),customerRepliedAt:admin.firestore.FieldValue.serverTimestamp(),status:'customer-replied'});
      const recipients=adminEmails();
      const jobs=recipients.map(to=>sendEmail({to,subject:'Customer replied to '+ticketNumber+' – Winterfell Technologies',html:`<p>A customer has replied to ticket <b>${ticketNumber}</b>.</p><p><b>${ticket.name}</b> (${ticket.email})</p><div style="white-space:pre-wrap;background:#f5f5f5;padding:14px">${String(message).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}</div><p>Open the admin Messages tab to respond.</p>`}));
      const sent=await Promise.allSettled(jobs);
      return res.status(200).json({ok:true,notified:sent.filter(x=>x.status==='fulfilled').length});
    }
    return res.status(400).json({error:'Unknown action'});
  } catch(e) { console.error(e); return res.status(500).json({error:'Could not access this ticket'}); }
};
