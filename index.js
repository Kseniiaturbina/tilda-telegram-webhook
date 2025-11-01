import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import axios from 'axios';
import FormData from 'form-data';

const app = express();

const MAX_FILE_MB = Number(process.env.MAX_FILE_MB || 50);
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID;
const ALLOWED = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);

if (!TELEGRAM_BOT_TOKEN) console.warn('⚠ TELEGRAM_BOT_TOKEN не задан');
if (!TELEGRAM_CHAT_ID) console.warn('⚠ TELEGRAM_CHAT_ID не задан');

app.use(cors({
  origin(origin, cb) {
    if (!origin) return cb(null, true);
    const ok = ALLOWED.some(pattern => {
      if (pattern.includes('*')) {
        const re = new RegExp('^' + pattern.replace(/\./g,'\\.').replace(/\*/g,'.*') + '$');
        return re.test(origin);
      }
      return origin === pattern;
    });
    cb(ok ? null : new Error('CORS: origin not allowed'));
  }
}));

app.use(express.json({ limit: '64mb' }));
app.use(express.urlencoded({ extended: true, limit: '64mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024 }
});

const TG = axios.create({
  baseURL: `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/`,
  timeout: 20000
});

async function sendMessage(text, parse_mode = 'HTML') {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) return;
  return TG.post('sendMessage', {
    chat_id: TELEGRAM_CHAT_ID,
    text,
    parse_mode,
    disable_web_page_preview: true
  });
}

async function sendDocument(file, caption = '') {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) return;
  const form = new FormData();
  form.append('chat_id', TELEGRAM_CHAT_ID);
  form.append('document', file.buffer, {
    filename: file.originalname || 'file.bin',
    contentType: file.mimetype || 'application/octet-stream'
  });
  if (caption) form.append('caption', caption.slice(0,1024));
  return axios.post(
    `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendDocument`,
    form,
    { headers: form.getHeaders(), maxBodyLength: Infinity }
  );
}

app.get('/', (req, res) => res.status(200).send('OK'));

app.post('/tilda-upload', upload.single('file'), async (req, res) => {
  try {
    const b = req.body || {};
    const f = req.file || null;
    const info = [
      ['Марка авто', b.car_brand],
      ['Модель ЭБУ', b.ecu_model],
      ['Мощность (л.с.)', b.power_hp],
      ['ТЗ', b.task_description],
      ['Имя', b.client_name],
      ['Телефон', `${b.country_code || ''} ${b.client_phone || ''}`.trim()],
      ['Страница', b.pageUrl],
      ['IP', req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '-']
    ];
    const text = `<b>Новая заявка</b>\n\n` + info.map(([k,v]) => `<b>${k}:</b> ${v ? String(v).slice(0,1500) : '-'}`).join('\n');
    await sendMessage(text);
    if (f?.buffer?.byteLength) {
      await sendDocument(f, `Файл: ${f.originalname} (${(f.size/1024/1024).toFixed(2)} МБ)`);
    }
    res.status(200).send('OK');
  } catch (e) {
    console.error('UPLOAD ERROR:', e?.response?.data || e?.message || e);
    res.status(500).send('Internal error: ' + (e?.message || 'unknown'));
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Server listening on :' + PORT));