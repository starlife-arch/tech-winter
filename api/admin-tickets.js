const { admin, db, adminEmails } = require('./_lib');
module.exports = async (req,res) => {
  if(req.method!=='GET') return res.status(405).json({error:'GET only'});
  try {
    const store=db(), token=(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
    if(!token) return res.status(401).json({error:'Please sign in again'});
    let user;
    try { user=await admin.auth().verifyIdToken(token); } catch(e) { console.error('Admin ticket list token:',e.code||e.message); return res.status(401).json({error:'Admin session could not be verified'}); }
    const allowed=adminEmails();
    if(!allowed.includes(String(user.email||'').toLowerCase())) return res.status(403).json({error:'This login is not listed in ADMIN_EMAILS'});
    const snap=await store.collection('tickets').get();
    const docs=snap.docs.filter(d=>{
      const x=d.data(), email=String(x.email||'').toLowerCase(), name=String(x.name||'').toLowerCase(), msg=String(x.message||'').toLowerCase();
      return !(x.isDemo===true||x.isMock===true||x.mock===true||email.endsWith('@example.com')||email.endsWith('@example.test')||/^(demo|sample|test customer)$/.test(name)||/^(this is a test|sample message|demo message)$/.test(msg));
    });
    let counterRef=store.collection('system').doc('ticketCounter');
    let counterSnap=await counterRef.get(), next=Number(counterSnap.exists?counterSnap.data().nextNumber||1:1);
    const legacy=docs.filter(d=>!d.data().ticketNumber).sort((a,b)=>(a.createTime?.toMillis?.()||0)-(b.createTime?.toMillis?.()||0));
    for(const d of legacy){
      const ticketNumber='WF-'+new Date().getFullYear()+'-'+String(next++).padStart(5,'0');
      await d.ref.update({ticketNumber});
    }
    if(legacy.length) await counterRef.set({nextNumber:next,updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
    const results=docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>String(b.ticketNumber||'').localeCompare(String(a.ticketNumber||'')));
    return res.status(200).json({ok:true,tickets:results});
  } catch(e) { console.error(e); return res.status(500).json({error:'Could not load support tickets'}); }
};
