#!/usr/bin/env node
/**
 * Writes theme/assets/generated/item-dates.json: { brand: { itemId:
 * "<hash of its nutrition values> <YYYY-MM-DD they last changed>" } }.
 * inc/update-dates.php uses it for sitemap and structured-data dates.
 *
 * Run after changing any dataset:  node scripts/build-item-dates.js
 * Only items whose values differ from the stored hash get today's date, so
 * re-checking a menu without corrections leaves every date alone.
 * (tests fail if the file is out of date).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA = path.join(__dirname, '..', 'theme', 'assets', 'data');
const OUT = path.join(__dirname, '..', 'theme', 'assets', 'generated', 'item-dates.json');
const FIELDS = ['calories', 'protein', 'carbs', 'fat', 'sodium', 'sat_fat', 'sugar', 'fiber'];

function itemHash(item) {
	const values = FIELDS.map(f => (typeof item[f] === 'number' ? item[f] : null));
	return crypto.createHash('sha1').update(JSON.stringify(values)).digest('hex').slice(0, 8);
}

/** New dates file content: stored dates for unchanged items, `today` for the rest. */
function build(stored, today) {
	const out = {};
	for (const f of fs.readdirSync(DATA).filter(f => f.endsWith('.json')).sort()) {
		const slug = f.replace('.json', '');
		const old = stored[slug] || {};
		out[slug] = {};
		for (const cat of JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')).categories) {
			for (const item of cat.items) {
				const hash = itemHash(item);
				out[slug][item.id] = old[item.id] && old[item.id].startsWith(hash + ' ') ? old[item.id] : hash + ' ' + today;
			}
		}
	}
	return out;
}

module.exports = { build, itemHash, OUT };

if (require.main === module) {
	const stored = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {};
	fs.writeFileSync(OUT, JSON.stringify(build(stored, new Date().toISOString().slice(0, 10)), null, '\t') + '\n');
	console.log('wrote ' + path.relative(path.join(__dirname, '..'), OUT));
}
