const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const mongoSanitize = require('express-mongo-sanitize');

const app = express();
const IS_PROD = process.env.NODE_ENV === 'production';

// ── CORS — explicitly allowlisted origins only ───────────────────────────────
const allowedOrigins = [
  'https://myaguaa.in',
  'https://www.myaguaa.in',
  'https://aguaa.in',
  'https://www.aguaa.in',
  /^https:\/\/aguaa-[a-z0-9-]+\.vercel\.app$/,
  'https://aguaa-taupe.vercel.app',
];

if (process.env.CLIENT_URL && !allowedOrigins.includes(process.env.CLIENT_URL)) {
  allowedOrigins.push(process.env.CLIENT_URL);
}

if (!IS_PROD) {
  allowedOrigins.push(/^http:\/\/localhost:\d+$/, /^http:\/\/127\.0\.0\.1:\d+$/);
}

const corsOptions = {
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    const isAllowed = allowedOrigins.some((allowed) =>
      typeof allowed === 'string'
        ? allowed === origin
        : allowed instanceof RegExp
        ? allowed.test(origin)
        : false
    );
    if (isAllowed) return callback(null, true);
    return callback(new Error(`CORS: Origin '${origin}' is not allowed`));
  },
  credentials: true,
  optionsSuccessStatus: 200,
};

// ── Security & Body Middleware ───────────────────────────────────────────────
app.use(helmet());
app.use(cookieParser());
app.use(cors(corsOptions));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(mongoSanitize());

// ── Rate Limiters ────────────────────────────────────────────────────────────
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many requests, please try again later.' },
  skip: (req) => req.path === '/api/health',
});
app.use(globalLimiter);

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 50 : 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many requests from this IP, please try again later.' },
});

// ── Routes ───────────────────────────────────────────────────────────────────
app.use('/api/auth', authLimiter, require('./routes/auth'));
app.use('/api/biodata', require('./routes/biodata'));
app.use('/api/biodata-requests', require('./routes/biodataRequests'));
app.use('/api/communities', require('./routes/communities'));
app.use('/api/blogs', require('./routes/blog'));
app.use('/api/admin/blogs', require('./routes/adminBlog'));
app.use('/api/admin/reviews', require('./routes/adminReviews'));
app.use('/api/admin/communities', require('./routes/adminCommunities'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/contact', require('./routes/contact'));
app.use('/api/trust', require('./routes/trust'));
app.use('/trust', require('./routes/trust'));

// ── Health check ─────────────────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ── 404 handler ──────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ message: `Route ${req.method} ${req.originalUrl} not found` });
});

// ── Global error handler ─────────────────────────────────────────────────────
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.message && err.message.startsWith('CORS:')) {
    return res.status(403).json({ message: 'Forbidden: Cross-origin request rejected' });
  }
  const status = err.status || err.statusCode || 500;
  const userMessage =
    status < 500 ? err.message || 'Bad request' : 'An unexpected error occurred';
  const response = { message: userMessage };
  if (!IS_PROD) {
    response.debug = { originalMessage: err.message, stack: err.stack };
  }
  console.error(`[${new Date().toISOString()}] ${status} ${req.method} ${req.originalUrl} —`, err.message);
  if (IS_PROD && status >= 500) {
    console.error(err.stack);
  }
  res.status(status).json(response);
});

module.exports = app;
