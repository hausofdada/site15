const { google } = require('googleapis');
const { logError, logWarn } = require('./logger');

/**
 * Append one row to a tab of the configured Google Sheet.
 * options.createTab: create the tab if it doesn't exist (instead of falling back
 * to the first tab). Use it for Consent/Analytics so their rows never end up in Leads.
 */
async function appendToSheet(row, targetTab = 'Leads', options = {}) {
  if (!process.env.GOOGLE_SERVICE_ACCOUNT_JSON || !process.env.GOOGLE_SHEET_ID) {
    logWarn('SHEET_ERROR', 'Google Sheets not configured — skipping append.');
    return false;
  }

  try {
    const credentials = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
    const auth = new google.auth.GoogleAuth({
      credentials,
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });

    const sheets = google.sheets({ version: 'v4', auth });
    
    const spreadsheetInfo = await sheets.spreadsheets.get({
      spreadsheetId: process.env.GOOGLE_SHEET_ID,
    });
    const sheetsList = spreadsheetInfo.data.sheets || [];
    let hasTab = sheetsList.some(s => s.properties.title === targetTab);
    if (!hasTab && options.createTab) {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: process.env.GOOGLE_SHEET_ID,
        requestBody: { requests: [{ addSheet: { properties: { title: targetTab } } }] },
      });
      hasTab = true;
    }
    const targetRange = hasTab ? `${targetTab}!A:Z` : (sheetsList[0]?.properties?.title || 'Sheet1') + '!A:Z';

    await sheets.spreadsheets.values.append({
      spreadsheetId:   process.env.GOOGLE_SHEET_ID,
      range:           targetRange,
      valueInputOption: 'RAW',
      requestBody:     { values: [row] },
    });
    return true;
  } catch (err) {
    logError('SHEET_ERROR', `Google Sheets append failed for tab ${targetTab}`, err);
    return false;
  }
}

module.exports = { appendToSheet };
