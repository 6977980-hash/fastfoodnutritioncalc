#!/usr/bin/env node
/**
 * Writes theme/assets/generated/search-items.json: { brand: [[name, itemId, calories], ...] }
 * for the header search box, which fetches it when it is first used.
 * Run after changing any dataset:  node scripts/build-search-items.js
 * (a test fails if the file is out of date).
 */
'use strict';
const fs = require('fs');
const path = require('path');

const DATA = path.join(__dirname, '..', 'theme', 'assets', 'data');
const OUT = path.join(__dirname, '..', 'theme', 'assets', 'generated', 'search-items.json');

function build() {
	const out = {};
	for (const f of fs.readdirSync(DATA).filter(f => f.endsWith('.json')).sort()) {
		const data = JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
		// Keyed by id like ffnc_get_brand_items(): an id listed twice keeps its first place and last values.
		const items = new Map();
		data.categories.forEach(c => c.items.forEach(it => items.set(it.id, [it.name, it.id, it.calories])));
		out[f.replace('.json', '')] = [...items.values()];
	}
	return JSON.stringify(out) + '\n';
}

if (require.main === module) {
	fs.writeFileSync(OUT, build());
	console.log('wrote ' + path.relative(process.cwd(), OUT));
}
module.exports = { build, OUT };
