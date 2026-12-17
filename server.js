require('dotenv').config();
const connectDB = require('./src/config/db');
const app = require('./src/app');

const IS_PROD = process.env.NODE_ENV === 'production';

// ── Startup env var validation ────────────────────────────────────────────────
const REQUIRED_ENV = ['MONGO_URI', 'JWT_SECRET'];
const missingEnv = REQUIRED_ENV.filter((key) => !process.env[key]);
if (missingEnv.length > 0) {
  console.error('❌ [Server] Missing required environment variables:');
  missingEnv.forEach((key) => console.error(`   ✗ ${key}`));
  console.error('   Set these in your .env file (dev) or hosting dashboard (production).');
  process.exit(1);
}

// ── Connect to MongoDB ────────────────────────────────────────────────────────
connectDB();

const PORT = process.env.PORT || 5006;
app.listen(PORT, () => {
  console.log(`🚀 BioData API running on http://localhost:${PORT} [${IS_PROD ? 'production' : 'development'}]`);
});
