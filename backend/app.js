require('dotenv').config();
const express = require('express');
const cors = require('cors');

const authRoutes = require('./routes/auth');
const profileRoutes = require('./routes/profile');
const countriesRoutes = require('./routes/countries');
const universitiesRoutes = require('./routes/universities');
const programsRoutes = require('./routes/programs');
const intakesRoutes = require('./routes/intakes');
const languageRequirementsRoutes = require('./routes/languageRequirements');
const scholarshipsRoutes = require('./routes/scholarships');
const adminRoutes = require('./routes/admin');
const chatRoutes = require('./routes/chat');

const app = express();

const allowedOrigins = [
  'http://localhost:3000',
  process.env.FRONTEND_URL,
  process.env.CLIENT_URL,
]
  .filter(Boolean)
  .map((origin) => origin.replace(/\/$/, ''));

app.use(
  cors({
    origin: (origin, callback) => {
      const normalizedOrigin = origin ? origin.replace(/\/$/, '') : '';
      if (
        !origin ||
        allowedOrigins.includes(normalizedOrigin) ||
        /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalizedOrigin)
      ) {
        return callback(null, true);
      }
      return callback(new Error('Not allowed by CORS'));
    },
    credentials: false,
  })
);

app.use(express.json({ limit: '1mb' }));

const api = express.Router();

api.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok' });
});

api.use('/auth', authRoutes);
api.use('/profile', profileRoutes);
api.use('/countries', countriesRoutes);
api.use('/universities', universitiesRoutes);
api.use('/programs', programsRoutes);
api.use('/intakes', intakesRoutes);
api.use('/language-requirements', languageRequirementsRoutes);
api.use('/scholarships', scholarshipsRoutes);
api.use('/admin', adminRoutes);
api.use('/chat', chatRoutes);

app.use('/api', api);
app.use('/', api);


app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});


app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }

  console.error(err);

  const status = err.status || 500;
  const message = status === 500 ? 'Internal server error' : err.message || 'Request failed';
  const payload = { error: message };

  if (err.details && status !== 500) {
    payload.details = err.details;
  }

  return res.status(status).json(payload);
});

module.exports = app;
