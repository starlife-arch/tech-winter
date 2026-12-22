const admin = require('firebase-admin');

const LOGO = 'https://i.postimg.cc/5y3jC6hc/Whats-App-Image-2026-05-19-at-4-34-13-PM.jpg';

function db() {
  if (!admin.apps.length) {
    const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    sa.private_key = String(sa.private_key).replace(/\\n/g, '\n');
    admin.initializeApp({ credential: admin.credential.cert(sa) });
  }
  return admin.firestore();
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const siteUrl = () => (process.env.SITE_URL || 'https://www.winterfell.co.ke').replace(/\/$/, '');
const adminEmails = () => [...new Set((process.env.ADMIN_EMAILS || process.env.ADMIN_NOTIFY_EMAIL || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean))];

async function sendEmail({ to, toName, subject, html }) {
  const replyTo = process.env.REPLY_TO_EMAIL;
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: { name: process.env.SENDER_NAME || 'Winterfell Technologies', email: process.env.SENDER_EMAIL },
      to: [{ email: to, name: toName || undefined }],
      ...(replyTo ? { replyTo: { email: replyTo, name: process.env.SENDER_NAME || 'Winterfell Technologies' } } : {}),
      subject,
      htmlContent: html,
    }),
  });
  if (!res.ok) throw new Error('Brevo ' + res.status + ': ' + (await res.text()));
}

function layout(title, body) {
  return `<!doctype html><html><body style="margin:0;background:#f0f2f5;font-family:Arial,Helvetica,sans-serif;color:#222">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" style="max-width:560px;background:#fff;border-radius:12px;overflow:hidden" cellpadding="0" cellspacing="0">
<tr><td style="background:#1a1a1a;padding:18px 24px"><img src="${LOGO}" alt="" width="40" height="40" style="vertical-align:middle;border-radius:6px"> <span style="color:#fff;font-weight:700;font-size:18px;vertical-align:middle;margin-left:8px">WINTERFELL<span style="color:#ff3333">TECH</span></span></td></tr>
<tr><td style="padding:28px 24px"><h2 style="margin:0 0 14px;font-size:20px">${title}</h2>${body}</td></tr>
<tr><td style="background:#fafafa;padding:16px 24px;font-size:12px;color:#888">Winterfell Technologies, Friends Corner Building, Juja Town.<br>You can simply reply to this email to reach us.</td></tr>
</table></td></tr></table></body></html>`;
}

const row = (k, v) => (v ? `<tr><td style="padding:6px 0;color:#888;width:140px;vertical-align:top">${esc(k)}</td><td style="padding:6px 0">${esc(v)}</td></tr>` : '');
const summary = (r) => `<table role="presentation" width="100%" style="border-top:1px solid #eee;margin-top:14px;font-size:14px">${row('Product type', r.category)}${row('Brand / model', r.productName)}${row('Quantity', r.quantity)}${row('Budget (KES)', r.budget)}${row('Location', r.location)}${row('Pickup / delivery', r.deliveryMethod)}${row('Details', r.details)}</table>`;
const button = (href, text, color = '#0066ff') => `<p style="margin:22px 0 0"><a href="${esc(href)}" style="background:${color};color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:700;display:inline-block">${esc(text)}</a></p>`;

const STATUS = {
  new: { label: 'Received', color: '#0066ff', text: 'We have received your request and our team is looking into it. We will contact you soon.' },
  contacted: { label: 'Contacted', color: '#f59e0b', text: 'Our team has started working on your request and has contacted, or is about to contact, you with an update.' },
  sourced: { label: 'Product found', color: '#10b981', text: 'Good news! We have found the product you asked for. Please get in touch to confirm the details and arrange pickup or delivery.' },
  closed: { label: 'Closed', color: '#6b7280', text: 'This request has now been closed. If you still need help, reply to this email or send us a new request on our website.' },
};
const badge = (s) => `<span style="display:inline-block;background:${s.color};color:#fff;font-size:12px;font-weight:700;padding:4px 12px;border-radius:999px;text-transform:uppercase">${esc(s.label)}</span>`;

function customerEmail(r, status) {
  const s = STATUS[status] || STATUS.new;
  const isNew = status === 'new';
  return {
    subject: isNew ? 'We received your product request' : 'Update on your product request: ' + s.label,
    html: layout(isNew ? `Thank you, ${esc(r.name)}!` : `Hello ${esc(r.name)}, your request has been updated`,
      `<p style="margin:0 0 12px">Current status: ${badge(s)}</p><p style="line-height:1.6;margin:0">${esc(s.text)}</p>${summary(r)}`),
  };
}

function adminNewEmail(r, id) {
  const media = (r.media || []).map((m, i) => `<a href="${esc(m.url)}" style="color:#0066ff">${m.type === 'video' ? 'Video' : 'Photo'} ${i + 1}</a>`).join(' &nbsp;·&nbsp; ');
  const ph = String(r.phone || '').replace(/\D/g, '');
  const wa = ph ? 'https://wa.me/' + (ph.startsWith('0') ? '254' + ph.slice(1) : ph.length === 9 ? '254' + ph : ph) : '';
  return {
    subject: `New product request from ${r.name}`,
    html: layout('New product request',
      `<table role="presentation" width="100%" style="font-size:14px">${row('Name', r.name)}${row('Phone', r.phone)}${row('Email', r.email)}${row('Prefers contact by', r.contactPref)}</table>${summary(r)}${media ? `<p style="font-size:14px;margin:14px 0 0"><b>Attachments:</b> ${media}</p>` : ''}${button(siteUrl() + '/admin.html', 'Open admin panel')}${wa ? button(wa, 'Reply on WhatsApp', '#25d366') : ''}`),
  };
}


function ticketCustomerEmail(t, accessUrl) {
  return { subject: 'We received your message – Winterfell Technologies | ' + (t.ticketNumber || 'Support ticket'),
    html: layout('Thank you for contacting us',
      `<p style="line-height:1.6">Hello ${esc(t.name)}, your message has been saved and sent to our support team.</p><p><b>Ticket number: ${esc(t.ticketNumber || '')}</b></p><div style="background:#f7f8fa;padding:14px;border-radius:8px;white-space:pre-wrap">${esc(t.message)}</div>${button(accessUrl, 'View your ticket and chat')}<p style="font-size:13px;color:#777">Keep this email safe. The secure link opens your ticket conversation.</p>`) };
}
function ticketAdminEmail(t, id) {
  return { subject: 'New website message ' + (t.ticketNumber || '') + ' from ' + String(t.name || 'Customer').slice(0,100),
    html: layout('New customer message',
      `<table role="presentation" width="100%" style="font-size:14px">${row('Ticket number',t.ticketNumber)}${row('Name',t.name)}${row('Phone',t.phone)}${row('Email',t.email)}</table><div style="background:#f7f8fa;padding:14px;border-radius:8px;white-space:pre-wrap;margin-top:14px">${esc(t.message)}</div>${button(siteUrl() + '/admin.html#tickets', 'Open admin panel')}`) };
}
function ticketReplyEmail(t, reply) {
  return { subject: 'Reply to ' + (t.ticketNumber || 'your support ticket') + ' – Winterfell Technologies',
    html: layout('A reply from our team',
      `<p>Hello ${esc(t.name)},</p><p>${esc(reply.adminName)} from Winterfell Technologies replied to ticket <b>${esc(t.ticketNumber || '')}</b>:</p><div style="background:#f7f8fa;padding:14px;border-radius:8px;white-space:pre-wrap">${esc(reply.message)}</div><p style="font-size:13px;color:#777">Open your saved ticket conversation on our website to read the full history and reply.</p>`) };
}

function resetEmail(link) {
  return {
    subject: 'Reset your Winterfell admin password',
    html: layout('Reset your admin password', `<p style="line-height:1.6;margin:0">We received a request to reset the password for the Winterfell admin panel. This link works once and expires soon.</p>${button(link, 'Choose a new password')}<p style="font-size:12px;color:#888;margin-top:20px">If you did not ask for this, you can ignore this email and your password will stay the same.</p>`),
  };
}

module.exports = { admin, db, sendEmail, customerEmail, adminNewEmail, ticketCustomerEmail, ticketAdminEmail, ticketReplyEmail, resetEmail, adminEmails, STATUS };
