const { handleCors } = require('../lib/middleware/cors');
const { getClientIp, checkRateLimit } = require('../lib/middleware/ratelimit');
const emailService = require('../lib/services/email');
const { logError, logWarn, logEvent } = require('../lib/services/logger');
const { validateContactInput } = require('../lib/middleware/validate');
const { validateEnv } = require('../lib/services/env');

validateEnv();

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

module.exports = async function handler(req, res) {
  try {
    const corsOk = handleCors(req, res);
    if (!corsOk) {
      logWarn('VALIDATION_ERROR', 'CORS Blocked: Origin not allowed on contact endpoint');
      return res.status(403).json({ error: 'Forbidden: Origin not allowed' });
    }
    if (req.method === 'OPTIONS') return;

    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method not allowed' });
    }

    // Rate Limiting (5 requests/minute per IP)
    const ip = getClientIp(req);
    if (!checkRateLimit(ip, 5)) {
      logWarn('RATE_LIMIT', 'Rate limit hit on contact endpoint');
      return res.status(429).json({
        error: 'Too many requests. Please wait a moment before trying again.'
      });
    }

    // Spam Honeypot Check
    const { companyFax = '' } = req.body || {};
    if (companyFax) {
      logWarn('SPAM_DETECTED', 'Spam attempt detected on contact endpoint');
      return res.status(400).json({ error: 'Request rejected.' });
    }

    // Validate Input
    const valError = validateContactInput(req.body);
    if (valError) {
      logWarn('VALIDATION_ERROR', `Contact validation failed: ${valError}`);
      return res.status(400).json({ error: valError });
    }

    const { name, email, brand, phone, service, budget, brief, timeline } = req.body || {};

    const escapedName = escapeHtml(name.trim());
    const escapedBrand = escapeHtml(brand?.trim() || '');
    const escapedEmail = escapeHtml(email.trim());
    const escapedPhone = escapeHtml(phone?.trim() || '');
    const escapedService = escapeHtml(service?.trim() || '');
    const escapedBudget = escapeHtml(budget?.trim() || '');
    const escapedTimeline = escapeHtml(timeline?.trim() || '');
    const escapedBrief = escapeHtml(brief?.trim() || '');

    const subject = `New Project Inquiry - ${name}`;
    const textBody = `New Project Inquiry - Haus of DADA\n` +
          `-------------------------------------------\n\n` +
          `CONTACT DETAILS\n` +
          `Name:  ${name}\n` +
          `Email: ${email}\n` +
          `Brand: ${brand || 'N/A'}\n` +
          `Phone: ${phone || 'N/A'}\n\n` +
          `PROJECT DETAILS\n` +
          `Service: ${service || 'N/A'}\n` +
          `Budget:  ${budget || 'N/A'}\n` +
          `Timeline: ${timeline || 'N/A'}\n\n` +
          `THE BRIEF\n` +
          `${brief}\n\n` +
          `-------------------------------------------`;

    // HTML body template
    const htmlBody = `
      <div style="font-family: -apple-system, sans-serif; max-width: 600px; margin: 0 auto; background: #0d0d0d; color: #f0f0f0; padding: 32px; border-radius: 12px;">
        <div style="background: #FF4200; color: #fff; padding: 4px 12px; border-radius: 4px; display: inline-block; font-size: 12px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; margin-bottom: 24px;">📬 Contact Brief</div>
        <h1 style="font-size: 24px; font-weight: 900; margin: 0 0 4px; color: #fff;">${escapedName}</h1>
        ${escapedBrand ? `<p style="color: #999; margin: 0 0 28px;">${escapedBrand}</p>` : '<br>'}

        <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px;">
          <tr><td style="padding: 10px 0; border-bottom: 1px solid #222; color: #888; font-size: 13px; width: 110px;">Email</td><td style="padding: 10px 0; border-bottom: 1px solid #222;"><a href="mailto:${escapedEmail}" style="color: #FF4200;">${escapedEmail}</a></td></tr>
          <tr><td style="padding: 10px 0; border-bottom: 1px solid #222; color: #888; font-size: 13px;">Phone</td><td style="padding: 10px 0; border-bottom: 1px solid #222;">${escapedPhone || '—'}</td></tr>
          <tr><td style="padding: 10px 0; border-bottom: 1px solid #222; color: #888; font-size: 13px;">Service</td><td style="padding: 10px 0; border-bottom: 1px solid #222;">${escapedService || '—'}</td></tr>
          <tr><td style="padding: 10px 0; border-bottom: 1px solid #222; color: #888; font-size: 13px;">Budget</td><td style="padding: 10px 0; border-bottom: 1px solid #222;">${escapedBudget || '—'}</td></tr>
          <tr><td style="padding: 10px 0; border-bottom: 1px solid #222; color: #888; font-size: 13px;">Timeline</td><td style="padding: 10px 0; border-bottom: 1px solid #222;">${escapedTimeline || '—'}</td></tr>
        </table>

        <h2 style="font-size: 16px; font-weight: 700; color: #fff; margin-top: 24px;">The Brief</h2>
        <p style="color: #ccc; line-height: 1.6; background: #111; padding: 16px; border-radius: 8px; border: 1px solid #222; white-space: pre-wrap;">${escapedBrief}</p>

        <div style="background: #1a1a1a; border: 1px solid #2a2a2a; border-radius: 8px; padding: 14px 16px; font-size: 12px; color: #666; margin-top: 24px;">
          Sent via <strong style="color: #FF4200;">Haus of DADA Contact Form</strong>
        </div>
      </div>
    `;

    const emailSent = await emailService.sendEmailNotification(subject, textBody, htmlBody, email.trim());
    if (!emailSent) {
      logError('EMAIL_ERROR', 'Contact brief email failed to send', new Error('SMTP send returned false'));
      return res.status(500).json({ error: 'Failed to send email' });
    }

    logEvent('EMAIL_SUCCESS', 'Contact brief email sent successfully');
    return res.status(200).json({ success: true });
  } catch (err) {
    logError('UNEXPECTED_ERROR', 'Unexpected error in contact handler', err);
    return res.status(500).json({ error: 'An unexpected error occurred. Please try again later.' });
  }
};
