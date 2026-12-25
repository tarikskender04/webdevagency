// Prints Lupo's ratings from the D1 database (one row per feedback, written by /lupo/feedback/). The messages are in the
// studio inbox. Uses your wrangler login (npx wrangler login). Pass --local to read the local preview database.
import { execFileSync } from 'node:child_process';

const target = process.argv.includes('--local') ? '--local' : '--remote';
const queries = [
  'SELECT COUNT(*) AS messages, COUNT(rating) AS ratings, AVG(rating) AS average FROM lupo_feedback',
  'SELECT version, COUNT(*) AS messages, COUNT(rating) AS ratings, AVG(rating) AS average FROM lupo_feedback GROUP BY version ORDER BY MAX(received_at) DESC',
  'SELECT rating, COUNT(*) AS count FROM lupo_feedback WHERE rating IS NOT NULL GROUP BY rating ORDER BY rating DESC',
];

let output;
try {
  output = execFileSync('npx', ['wrangler', 'd1', 'execute', 'prodigy-stdio', target, '--json', '--command', queries.join('; ')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
} catch (error) {
  console.error(String(error.stdout || error.stderr || error.message).trim());
  console.error('\nCouldn’t read the database. Run npx wrangler login, then try again.');
  process.exit(1);
}
const [[totals], byVersion, byRating] = JSON.parse(output).map(result => result.results);
const average = row => (row.ratings ? `${row.average.toFixed(1)} of 5 from ${row.ratings} ${row.ratings === 1 ? 'rating' : 'ratings'}` : 'no ratings');

console.log(`Lupo feedback, all time: ${totals.messages} received, ${average(totals)}`);
console.log('\nBy version:');
if (!byVersion.length) console.log('  none');
for (const row of byVersion) console.log(`  ${row.version.padEnd(10)} ${average(row)}`);
console.log('\nBy rating:');
if (!byRating.length) console.log('  none');
for (const row of byRating) console.log(`  ${'★'.repeat(row.rating).padEnd(6)} ${row.count}`);
