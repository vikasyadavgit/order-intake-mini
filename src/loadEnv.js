// Loads .env from the project root if it exists, using Node's built-in loader (no extra package).
// Variables already set in the shell win over the file. Must be required before anything reads process.env.
const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, '..', '.env');
if (fs.existsSync(file) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(file);
}
