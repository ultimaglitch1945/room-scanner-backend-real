// server.js - Node.js backend for Loan Scanner (Google Sheets)
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const fs = require('fs');
const { google } = require('googleapis');
const { v4: uuidv4 } = require('uuid');

const app = express();
app.use(cors());
app.use(bodyParser.json());

const SHEET_ID = process.env.SHEET_ID;
if(!SHEET_ID) {
  console.warn("Warning: SHEET_ID is not set in .env");
}

// Load credentials from credentials.json or env vars
let credentials;
if (fs.existsSync('./credentials.json')) {
  credentials = require('./credentials.json');
} else {
  credentials = {
    client_email: process.env.GOOGLE_CLIENT_EMAIL,
    private_key: (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
  };
}

const scopes = ['https://www.googleapis.com/auth/spreadsheets'];
const auth = new google.auth.JWT(
  credentials.client_email,
  null,
  credentials.private_key,
  scopes
);
const sheets = google.sheets({ version: 'v4', auth });

// Helper: append record (borrow)
async function appendRecord(record) {
  const values = [[
    record.id,
    record.name,
    record.nrp,
    record.phone,
    record.room,
    record.borrow_timestamp,
    record.return_timestamp || '',
    record.barcode_id || ''
  ]];
  await sheets.spreadsheets.values.append({
    spreadsheetId: SHEET_ID,
    range: 'records!A:H',
    valueInputOption: 'RAW',
    resource: { values }
  });
}

// Helper: find row by barcode or id
async function findRowIndexByBarcode(barcodeId) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SHEET_ID,
    range: 'records!A2:H',
  });
  const rows = res.data.values || [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const id = row[0];
    const barcode = row[7] || '';
    if (barcode === barcodeId || id === barcodeId) return { rowIndex: i + 2, rowData: row };
  }
  return null;
}

// Create borrow record
app.post('/api/borrow', async (req, res) => {
  try {
    const { name, nrp, phone, room, barcode_id } = req.body;
    if (!name || !nrp || !phone || !room || !barcode_id) {
      return res.status(400).json({ success: false, message: 'Missing fields' });
    }
    const id = uuidv4().slice(0,8);
    const borrow_timestamp = new Date().toISOString();
    const record = { id, name, nrp, phone, room, borrow_timestamp, return_timestamp: '', barcode_id };
    await appendRecord(record);
    res.json({ success: true, record });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Return/update record
app.post('/api/return', async (req, res) => {
  try {
    const { barcode_id } = req.body;
    if (!barcode_id) return res.status(400).json({ success:false, message:'barcode_id required' });
    const found = await findRowIndexByBarcode(barcode_id);
    if (!found) return res.status(404).json({ success: false, message: 'Record not found' });

    const rowIndex = found.rowIndex;
    const return_timestamp = new Date().toISOString();
    const updateRange = `records!G${rowIndex}`; // G is return_timestamp
    await sheets.spreadsheets.values.update({
      spreadsheetId: SHEET_ID,
      range: updateRange,
      valueInputOption: 'RAW',
      resource: { values: [[return_timestamp]] }
    });
    res.json({ success: true, message: 'Return time recorded', return_timestamp });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// List records (read)
app.get('/api/records', async (req, res) => {
  try {
    const result = await sheets.spreadsheets.values.get({ spreadsheetId: SHEET_ID, range: 'records!A2:H' });
    res.json({ success: true, rows: result.data.values || [] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, error: err.message });
  }
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, async () => {
  try { await auth.authorize(); console.log('Google auth OK'); } catch(e){ console.warn('Google auth warning', e.message); }
  console.log(`Backend listening on http://localhost:${PORT}`);
});