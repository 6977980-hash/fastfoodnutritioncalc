/**
 * Calculator math tests — run with:  node --test tests/*.test.js
 *
 * Every assertion compares the engine's output with an independent,
 * straightforward re-computation from the raw JSON dataset, for EVERY brand.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const calc = require('../assets/js/calculator.js');

const DATA_DIR = path.join(__dirname, '..', 'assets', 'data');
const N = ['calories', 'protein', 'carbs', 'fat', 'sodium'];
const brands = fs.readdirSync(DATA_DIR).filter(f => f.endsWith('.json')).map(f => ({
	slug: f.replace('.json', ''),
	data: JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8')),
}));

function items(data) {
	return data.categories.flatMap(c => c.items);
}
// Independent reference implementation (deliberately naive).
function expected(lines) {
	const t = { calories: 0, protein: 0, carbs: 0, fat: 0, sodium: 0 };
	for (const l of lines) {
		const q = Math.max(0, Math.min(20, l.qty));
		for (const k of N) {
			let v = l.item[k];
			for (const a of l.addons) { v += (typeof a[k] === 'number' ? a[k] : 0); }
			t[k] += v * q;
		}
	}
	for (const k of N) { t[k] = Math.round(t[k] * 10) / 10; }
	return t;
}

test('there are 18 datasets and every item has numeric nutrients', () => {
	assert.equal(brands.length, 18);
	for (const b of brands) {
		assert.ok(b.data.meta, b.slug + ' has provenance meta');
		assert.ok(/^https:\/\//.test(b.data.meta.source_url), b.slug + ' source url');
		if (b.data.meta.allergen_url) { assert.ok(/^https:\/\//.test(b.data.meta.allergen_url), b.slug + ' allergen url'); }
		assert.ok(['pending', 'verified'].includes(b.data.meta.status));
		if (b.data.meta.status === 'verified') { assert.match(String(b.data.meta.last_reviewed), /^\d{4}-\d{2}-\d{2}$/); }
		const ids = new Set();
		for (const it of items(b.data)) {
			assert.ok(!ids.has(it.id), 'duplicate id ' + it.id);
			ids.add(it.id);
			for (const k of N) { assert.equal(typeof it[k], 'number', `${b.slug}/${it.id}.${k}`); assert.ok(it[k] >= 0); }
		}
	}
});

test('saturated fat, sugar and fiber are optional, plausible numbers', () => {
	for (const b of brands) {
		for (const it of items(b.data)) {
			for (const k of calc.EXTRAS) {
				if (it[k] === undefined || it[k] === null) { continue; }
				assert.equal(typeof it[k], 'number', `${b.slug}/${it.id}.${k}`);
				assert.ok(it[k] >= 0, `${b.slug}/${it.id}.${k}`);
			}
			if (typeof it.sat_fat === 'number') { assert.ok(it.sat_fat <= it.fat, `${b.slug}/${it.id} sat fat <= fat`); }
			for (const k of ['sugar', 'fiber']) {
				if (typeof it[k] === 'number') { assert.ok(it[k] <= it.carbs, `${b.slug}/${it.id} ${k} <= carbs`); }
			}
		}
	}
});

test('extraTotals adds published extras and marks what is missing', () => {
	const a = { id: 'a', name: 'A', calories: 100, protein: 1, carbs: 20, fat: 5, sodium: 10, sat_fat: 2, sugar: 3.5, fiber: 1 };
	const bItem = { id: 'b', name: 'B', calories: 100, protein: 1, carbs: 20, fat: 5, sodium: 10 };
	const both = calc.extraTotals([{ item: a, addons: [], qty: 2 }, { item: bItem, addons: [], qty: 1 }]);
	assert.deepEqual(both.sugar, { total: 7, missing: ['B'], known: true });
	assert.deepEqual(calc.extraTotals([{ item: a, addons: [], qty: 3 }]).fiber, { total: 3, missing: [], known: true });
	assert.deepEqual(calc.extraTotals([{ item: bItem, addons: [], qty: 1 }]).sat_fat, { total: 0, missing: ['B'], known: false });
	assert.deepEqual(calc.extraTotals([{ item: bItem, addons: [], qty: 0 }]).sugar, { total: 0, missing: [], known: false });
	// A calories-only add-on makes the extras a minimum; a no-change add-on does not.
	assert.deepEqual(calc.extraTotals([{ item: a, addons: [{ name: 'Cheese', calories: 20 }], qty: 1 }]).sugar.missing, ['Cheese']);
	assert.deepEqual(calc.extraTotals([{ item: a, addons: [{ name: 'No Onions', calories: 0 }], qty: 1 }]).sugar.missing, []);
	assert.equal(calc.hasExtras({ categories: [{ id: 'c', name: 'C', items: [bItem] }] }), false);
	assert.equal(calc.hasExtras({ categories: [{ id: 'c', name: 'C', items: [bItem, a] }] }), true);
});

for (const b of brands) {
	const all = items(b.data);
	test(`${b.slug}: single item equals dataset values for every item`, () => {
		for (const it of all) {
			assert.deepEqual(calc.computeTotals([{ item: it, addons: [], qty: 1 }]),
				{ calories: it.calories, protein: it.protein, carbs: it.carbs, fat: it.fat, sodium: it.sodium });
		}
	});
	test(`${b.slug}: two different items add up`, () => {
		const lines = [{ item: all[0], addons: [], qty: 1 }, { item: all[all.length - 1], addons: [], qty: 1 }];
		assert.deepEqual(calc.computeTotals(lines), expected(lines));
	});
	test(`${b.slug}: quantities multiply (x3) and whole menu x2`, () => {
		const l1 = [{ item: all[1] || all[0], addons: [], qty: 3 }];
		assert.deepEqual(calc.computeTotals(l1), expected(l1));
		const whole = all.map(it => ({ item: it, addons: [], qty: 2 }));
		assert.deepEqual(calc.computeTotals(whole), expected(whole));
	});
	test(`${b.slug}: zero quantity contributes nothing; empty/cleared order is zero`, () => {
		assert.deepEqual(calc.computeTotals([{ item: all[0], addons: [], qty: 0 }]), { calories: 0, protein: 0, carbs: 0, fat: 0, sodium: 0 });
		assert.deepEqual(calc.computeTotals([]), { calories: 0, protein: 0, carbs: 0, fat: 0, sodium: 0 });
	});
	test(`${b.slug}: quantity is clamped to 0..${calc.MAX_QTY}`, () => {
		const big = [{ item: all[0], addons: [], qty: 999 }];
		assert.equal(calc.computeTotals(big).calories, all[0].calories * calc.MAX_QTY);
		assert.equal(calc.clampQty(-4), 0);
		assert.equal(calc.clampQty(2.7), 2);
	});
	test(`${b.slug}: every add-on adds exactly its calories (and any macros it defines)`, () => {
		for (const it of all) {
			for (const a of (it.addons || [])) {
				const lines = [{ item: it, addons: [a], qty: 2 }];
				const got = calc.computeTotals(lines);
				assert.deepEqual(got, expected(lines));
				assert.equal(got.calories, (it.calories + a.calories) * 2);
			}
			if ((it.addons || []).length > 1) {
				const lines = [{ item: it, addons: it.addons, qty: 1 }];
				assert.deepEqual(calc.computeTotals(lines), expected(lines));
			}
		}
	});
}

test('spec example: base item + add-on adds every nutrient', () => {
	const item = { id: 'base', name: 'Base', calories: 500, protein: 25, carbs: 40, fat: 25, sodium: 900 };
	const addon = { name: 'Add-on', calories: 50, protein: 2, carbs: 1, fat: 4, sodium: 100 };
	assert.deepEqual(calc.computeTotals([{ item, addons: [addon], qty: 1 }]),
		{ calories: 550, protein: 27, carbs: 41, fat: 29, sodium: 1000 });
	assert.equal(calc.hasUnavailableValues([{ item, addons: [addon], qty: 1 }]), false);
});

test('multiple add-ons, removal and multiple items recalculate from the dataset', () => {
	const a = { id: 'a', name: 'A', calories: 300, protein: 10, carbs: 30, fat: 12, sodium: 500 };
	const b = { id: 'b', name: 'B', calories: 200, protein: 5, carbs: 20, fat: 8, sodium: 300 };
	const s1 = { name: 'S1', calories: 40, protein: 1, carbs: 2, fat: 3, sodium: 50 };
	const s2 = { name: 'S2', calories: 60, protein: 0, carbs: 5, fat: 4, sodium: 150 };
	const both = [{ item: a, addons: [s1, s2], qty: 1 }, { item: b, addons: [], qty: 2 }];
	assert.deepEqual(calc.computeTotals(both), { calories: 800, protein: 21, carbs: 77, fat: 35, sodium: 1300 });
	const removed = [{ item: a, addons: [s1], qty: 1 }, { item: b, addons: [], qty: 2 }];
	assert.deepEqual(calc.computeTotals(removed), { calories: 740, protein: 21, carbs: 72, fat: 31, sodium: 1150 });
	const itemRemoved = [{ item: a, addons: [s1], qty: 1 }, { item: b, addons: [], qty: 0 }];
	assert.deepEqual(calc.computeTotals(itemRemoved), { calories: 340, protein: 11, carbs: 32, fat: 15, sodium: 550 });
});

test('unpublished nutrients are never treated as a real zero', () => {
	const item = { id: 'n', name: 'Nuggets', calories: 250, protein: 27, carbs: 11, fat: 11, sodium: 1210 };
	const sauce = { name: 'Sauce', calories: 140, protein: 0, carbs: 6, fat: 13 }; // sodium not published
	const order = [{ item, addons: [sauce], qty: 1 }];
	const u = calc.unavailableNutrients(order);
	assert.deepEqual(u.sodium, ['Sauce']);
	assert.deepEqual(u.calories, []);
	assert.deepEqual(u.fat, []);
	assert.equal(calc.hasUnavailableValues(order), true);
	// Known nutrients still add up fully.
	assert.deepEqual(calc.computeTotals(order), { calories: 390, protein: 27, carbs: 17, fat: 24, sodium: 1210 });
	// A calories-only add-on flags all four macros.
	const calOnly = [{ item, addons: [{ name: 'Extra Cheese', calories: 20 }], qty: 1 }];
	assert.deepEqual(calc.unavailableNutrients(calOnly).protein, ['Extra Cheese']);
	// Zero-quantity lines and "no change" add-ons (0 cal, nothing listed) flag nothing.
	assert.equal(calc.hasUnavailableValues([{ item, addons: [sauce], qty: 0 }]), false);
	assert.equal(calc.hasUnavailableValues([{ item, addons: [{ name: 'No Onions', calories: 0 }], qty: 1 }]), false);
	// null in a dataset is "not published", not 0.
	assert.equal(calc.isKnown(null), false);
	assert.equal(calc.isKnown(0), true);
});

for (const b of brands) {
	test(`${b.slug}: add-on nutrient fields are numbers when present`, () => {
		for (const it of items(b.data)) {
			for (const a of (it.addons || [])) {
				assert.equal(typeof a.name, 'string');
				assert.equal(typeof a.calories, 'number', `${b.slug}/${it.id}/${a.name}.calories`);
				for (const k of ['protein', 'carbs', 'fat', 'sodium']) {
					if (k in a) {
						assert.equal(typeof a[k], 'number', `${b.slug}/${it.id}/${a.name}.${k}`);
						// Removals ("No Cheese") take a part away: zero or negative, never more than the item has.
						if (a.remove) { assert.ok(a[k] <= 0 && it[k] + a[k] >= 0, `${b.slug}/${it.id}/${a.name}.${k}`); } else { assert.ok(a[k] >= 0); }
					}
				}
				if (a.remove) {
					assert.ok(a.calories < 0, `${b.slug}/${it.id}/${a.name} removal must lower calories`);
					assert.ok(a.source, `${b.slug}/${it.id}/${a.name} removal needs a source`);
				}
			}
		}
	});
	test(`${b.slug}: size/count groups keep every item exactly once`, () => {
		for (const c of b.data.categories) {
			const g = calc.groupVariants(c.items);
			const flat = g.flatMap(x => x.items);
			assert.equal(flat.length, c.items.length);
			assert.deepEqual(new Set(flat), new Set(c.items));
			for (const x of g) { assert.equal(x.items.length, x.labels.length); }
		}
	});
	if (b.data.meta.status === 'verified') {
		test(`${b.slug}: verified dataset has a review date and official source`, () => {
			assert.match(String(b.data.meta.last_reviewed), /^\d{4}-\d{2}-\d{2}$/);
			assert.ok(b.data.meta.source_name);
		});
	} else {
		test(`${b.slug}: pending dataset shows no review date`, () => {
			assert.equal(b.data.meta.last_reviewed, null);
		});
	}
}

test('add-on macros are included when the dataset defines them', () => {
	const item = { id: 'x', calories: 100, protein: 5, carbs: 10, fat: 4, sodium: 200 };
	const addon = { name: 'Bacon', calories: 40, protein: 3, carbs: 0, fat: 3, sodium: 150 };
	assert.deepEqual(calc.computeTotals([{ item, addons: [addon], qty: 2 }]),
		{ calories: 280, protein: 16, carbs: 20, fat: 14, sodium: 700 });
	assert.equal(calc.hasCaloriesOnlyAddons([{ item, addons: [addon], qty: 1 }]), false);
	assert.equal(calc.hasCaloriesOnlyAddons([{ item, addons: [{ name: 'Sauce', calories: 50 }], qty: 1 }]), true);
	assert.equal(calc.hasCaloriesOnlyAddons([{ item, addons: [{ name: 'No Onions', calories: 0 }], qty: 1 }]), false);
});

test('decimal values do not produce floating-point noise', () => {
	const item = { id: 'y', calories: 0.1, protein: 0.2, carbs: 0.7, fat: 0.1, sodium: 0 };
	const t = calc.computeTotals([{ item, addons: [], qty: 3 }]);
	assert.equal(t.calories, 0.3);
	assert.equal(t.protein, 0.6);
	assert.equal(t.carbs, 2.1);
});

test('identical item + add-on combinations share one order line key', () => {
	const item = { id: 'z' };
	assert.equal(calc.lineKey(item, [{ name: 'B' }, { name: 'A' }]), calc.lineKey(item, [{ name: 'A' }, { name: 'B' }]));
	assert.notEqual(calc.lineKey(item, []), calc.lineKey(item, [{ name: 'A' }]));
});

test('regression: original v1.1.8 engine ignored add-on macros', () => {
	// Documented bug: add-ons only ever changed calories. The new engine uses
	// add-on macros whenever a dataset provides them.
	const item = { id: 'r', calories: 10, protein: 1, carbs: 1, fat: 1, sodium: 1 };
	const t = calc.computeTotals([{ item, addons: [{ name: 'A', calories: 5, protein: 2, carbs: 0, fat: 0, sodium: 0 }], qty: 1 }]);
	assert.equal(t.protein, 3);
});

for (const b of brands) {
	if (!b.data.deals) { continue; }
	test(`${b.slug}: every deal uses real items and adds up like separate lines`, () => {
		assert.ok(b.data.deals_meta && b.data.deals_meta.checked && /^https:\/\//.test(b.data.deals_meta.source_url), b.slug + ' deals_meta');
		const ids = new Set();
		for (const d of b.data.deals) {
			assert.ok(!ids.has(d.id), 'duplicate deal id ' + d.id);
			ids.add(d.id);
			const lines = calc.dealLines(d, b.data);
			assert.ok(lines, b.slug + ' deal ' + d.id + ' references a missing item');
			for (const l of lines) {
				for (const k of N) { assert.equal(typeof l.item[k], 'number', d.id + ' ' + l.item.id + ' ' + k); }
			}
			assert.deepEqual(calc.computeTotals(lines), expected(lines));
		}
	});
}

test('dealLines rejects a deal with an unknown item', () => {
	const data = brands.find(b => b.slug === 'mcdonalds').data;
	assert.equal(calc.dealLines({ items: [{ id: 'big-mac', qty: 1 }, { id: 'no-such-item', qty: 1 }] }, data), null);
});

/* ---- Order tools ---- */
for (const b of brands) {
	test(`${b.slug}: share link round-trips the order (items, quantities, add-ons)`, () => {
		const its = items(b.data);
		const order = its.slice(0, 4).map((item, i) => ({ item, addons: (item.addons || []).slice(0, 2), qty: i + 1 }));
		const back = calc.decodeOrder(calc.encodeOrder(order), b.data);
		assert.equal(back.length, order.length);
		back.forEach((l, i) => {
			assert.equal(l.item.id, order[i].item.id);
			assert.equal(l.qty, order[i].qty);
			assert.deepEqual(l.addons.map(a => a.name).sort(), order[i].addons.map(a => a.name).sort());
		});
		assert.deepEqual(calc.computeTotals(back), expected(order));
	});
	test(`${b.slug}: every swap is from the same category and lighter`, () => {
		for (const c of b.data.categories) {
			for (const item of c.items) {
				const s = calc.findSwap(item, b.data);
				if (!s) { continue; }
				assert.ok(c.items.includes(s.item), item.id + ' swap leaves its category');
				assert.ok(s.item.calories < item.calories, item.id + ' swap is not lighter');
				assert.equal(s.saving, Math.round((item.calories - s.item.calories) * 10) / 10);
			}
		}
	});
	test(`${b.slug}: pasting an item's own name finds an item with that name`, () => {
		for (const item of items(b.data)) {
			const r = calc.parseCart(item.name, b.data);
			assert.equal(r.matched.length, 1, item.name);
			assert.equal(r.matched[0].item.name, item.name);
		}
	});
	test(`${b.slug}: best orders stay within the budget and protein floor`, () => {
		const orders = calc.bestOrders(b.data, { calories: 700, protein: 20 });
		for (const o of orders) {
			assert.ok(o.totals.calories <= 700);
			assert.ok(o.totals.protein >= 20);
			assert.ok(o.items.length >= 1 && o.items.length <= 3);
		}
	});
}

test('decodeOrder ignores unknown ids and bad parts; quantity is clamped', () => {
	const md = brands.find(b => b.slug === 'mcdonalds').data;
	const lines = calc.decodeOrder('big-mac*99,nope,<script>,fries-small', md);
	assert.deepEqual(lines.map(l => [l.item.id, l.qty]), [['big-mac', 20], ['fries-small', 1]]);
});

test('parseCart reads quantities and skips prices', () => {
	const md = brands.find(b => b.slug === 'mcdonalds').data;
	const r = calc.parseCart('2x Big Mac $11.98\nMedium French Fries x3\n10 pc McNuggets\nHappy Meal toy', md);
	assert.deepEqual(r.matched.map(m => [m.item.id, m.qty]), [['big-mac', 2], ['fries-medium', 3], ['nuggets-10', 1]]);
	assert.deepEqual(r.unmatched, ['Happy Meal toy']);
});

test('parseCart splits comma-separated items and reports every piece it cannot match', () => {
	const md = brands.find(b => b.slug === 'mcdonalds').data;
	let r = calc.parseCart('2 Big Mac, 1 medium fries', md);
	assert.deepEqual(r.matched.map(m => [m.item.id, m.qty]), [['big-mac', 2], ['fries-medium', 1]]);
	assert.deepEqual(r.unmatched, []);
	r = calc.parseCart('2 Big Mac, Happy Meal toy, 1 small fries', md);
	assert.deepEqual(r.matched.map(m => [m.item.id, m.qty]), [['big-mac', 2], ['fries-small', 1]]);
	assert.deepEqual(r.unmatched, ['Happy Meal toy']);
	// A thousands separator is not an item separator.
	r = calc.parseCart('Big Mac $1,299.00, small fries', md);
	assert.deepEqual(r.matched.map(m => m.item.id), ['big-mac', 'fries-small']);
	assert.deepEqual(r.unmatched, []);
});

test('parseCart keeps commas that belong to an item name', () => {
	const du = brands.find(b => b.slug === 'dunkin').data;
	const r = calc.parseCart('Bacon, Egg & Cheese on Croissant, Hash Browns', du);
	assert.deepEqual(r.matched.map(m => m.item.id), ['bacon-egg-cheese-croissant', 'hash-browns']);
	assert.deepEqual(r.unmatched, []);
});

test('splitCount keeps the split between 1 and 20 people', () => {
	assert.equal(calc.splitCount('1000'), 20);
	assert.equal(calc.splitCount('20'), 20);
	assert.equal(calc.splitCount('3.7'), 3);
	assert.equal(calc.splitCount('0'), 1);
	assert.equal(calc.splitCount('-4'), 1);
	assert.equal(calc.splitCount(''), 1);
});

test('exercise minutes follow the Harvard Health 30-minute table', () => {
	assert.deepEqual(calc.exerciseMinutes(133, 155), { walk: 30, run: 14, bike: 14 });
	assert.deepEqual(calc.exerciseMinutes(336, 185), { walk: 63, run: 30, bike: 30 });
});

test('generated item-types.json is up to date (run node scripts/build-item-types.js)', () => {
	const gen = require('../../scripts/build-item-types.js');
	assert.equal(fs.readFileSync(gen.OUT, 'utf8'), gen.build());
});

test('generated tool-examples.json is up to date (run node scripts/build-item-types.js)', () => {
	const gen = require('../../scripts/build-item-types.js');
	assert.equal(fs.readFileSync(gen.OUT_EXAMPLES, 'utf8'), gen.buildExamples());
});

test('generated search-items.json is up to date (run node scripts/build-search-items.js)', () => {
	const gen = require('../../scripts/build-search-items.js');
	assert.equal(fs.readFileSync(gen.OUT, 'utf8'), gen.build());
});

test('extension data and engine copy are up to date (run node scripts/build-extension.js)', () => {
	const ext = require('../../scripts/build-extension.js');
	for (const [file, build] of Object.entries(ext.FILES)) {
		assert.equal(fs.readFileSync(file, 'utf8'), build(), file);
	}
});

test('page-catalog.json (meal, comparison and vegetarian pages) only uses real items', () => {
	const cat = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'inc', 'page-catalog.json'), 'utf8'));
	const ids = Object.fromEntries(brands.map(b => [b.slug, new Set(items(b.data).map(i => i.id))]));
	const has = (brand, id) => ids[brand] && ids[brand].has(id);
	for (const m of cat.meals) {
		assert.ok(has(m.brand, m.main), 'meal ' + m.brand + ':' + m.main);
		assert.ok((cat.meal_sets[m.brand] || []).length, 'meal sets for ' + m.brand);
		assert.ok(cat.meal_copy && cat.meal_copy[m.brand] && cat.meal_copy[m.brand].title_tag, 'meal copy for ' + m.brand);
	}
	for (const [brand, sets] of Object.entries(cat.meal_sets)) {
		for (const s of sets) {
			for (const id of s.items) { assert.ok(has(brand, id), 'meal set ' + brand + ':' + id); }
		}
	}
	const slugs = new Set();
	for (const c of cat.comparisons) {
		assert.ok(c.title && /^[a-z0-9-]+$/.test(c.slug) && !slugs.has(c.slug), 'comparison ' + c.slug);
		slugs.add(c.slug);
		for (const side of [c.a, c.b]) {
			const [brand, id] = side.split(':');
			assert.ok(has(brand, id), 'comparison ' + c.slug + ' ' + side);
		}
	}
	for (const [brand, list] of Object.entries(cat.vegetarian)) {
		for (const id of list) { assert.ok(has(brand, id), 'vegetarian ' + brand + ':' + id); }
	}
	for (const b of brands) {
		const list = cat.popular[b.slug] || [];
		assert.ok(list.length >= 6 && list.length <= 8 && new Set(list).size === list.length, 'popular items for ' + b.slug);
		for (const id of list) { assert.ok(has(b.slug, id), 'popular ' + b.slug + ':' + id); }
	}
});

test('No Cheese on a McDonald\'s Cheeseburger equals the official Hamburger', () => {
	const md = brands.find(b => b.slug === 'mcdonalds').data;
	const cb = calc.itemById(md, 'cheeseburger');
	const hb = calc.itemById(md, 'hamburger');
	const noCheese = cb.addons.find(a => a.remove);
	const t = calc.lineTotals({ item: cb, addons: [noCheese], qty: 1 });
	for (const k of ['calories', 'protein', 'carbs', 'fat', 'sodium']) { assert.equal(t[k], hb[k], k); }
});

test('a removal never takes a line below zero', () => {
	const item = { id: 'x', name: 'X', calories: 30, protein: 1, carbs: 2, fat: 1, sodium: 10 };
	const t = calc.lineTotals({ item, addons: [{ name: 'No Bun', calories: -240, protein: -7, carbs: -35, fat: -8, sodium: -310, remove: true }], qty: 2 });
	assert.deepEqual(t, { calories: 0, protein: 0, carbs: 0, fat: 0, sodium: 0 });
});

test('removals without sat fat / sugar / fiber do not mark those totals as missing', () => {
	const md = brands.find(b => b.slug === 'mcdonalds').data;
	const cb = calc.itemById(md, 'cheeseburger');
	const ex = calc.extraTotals([{ item: cb, addons: cb.addons.filter(a => a.remove), qty: 1 }]);
	assert.deepEqual(ex.sugar.missing, []);
});

test('variantOf reads sizes and counts', () => {
	assert.deepEqual(calc.variantOf('French Fries (Large)'), { base: 'French Fries', label: 'Large' });
	assert.deepEqual(calc.variantOf('Chicken McNuggets (10 pc)'), { base: 'Chicken McNuggets', label: '10 pc' });
	assert.deepEqual(calc.variantOf('Large Cajun Fries'), { base: 'Cajun Fries', label: 'Large' });
	assert.equal(calc.variantOf('Big Mac'), null);
	assert.equal(calc.variantOf('McCrispy Snack Wrap (Spicy)'), null);
});

test('groupVariants sorts sizes small to large', () => {
	const md = brands.find(b => b.slug === 'mcdonalds').data;
	const fries = md.categories.find(c => c.items.some(i => /French Fries/.test(i.name)));
	const g = calc.groupVariants(fries.items).find(x => x.base === 'French Fries');
	assert.deepEqual(g.labels, ['Kids', 'Small', 'Medium', 'Large']);
});

test('parseQuestion reads plain-English orders', () => {
	const md = brands.find(b => b.slug === 'mcdonalds').data;
	const show = r => r.matched.map(m => m.qty + 'x ' + m.item.name);
	assert.deepEqual(show(calc.parseQuestion('how many calories in 4 regular cheeseburgers and large fries?', md)), ['4x Cheeseburger', '1x French Fries (Large)']);
	assert.deepEqual(show(calc.parseQuestion('a big mac and a medium fries and a coke', md)), ['1x Big Mac', '1x French Fries (Medium)', '1x Coca-Cola (Medium)']);
	assert.deepEqual(show(calc.parseQuestion('20 mcnuggets and a double quarter pounder', md)), ['1x Chicken McNuggets (20 pc)', '1x Double Quarter Pounder with Cheese']);
	assert.deepEqual(show(calc.parseQuestion('egg and cheese biscuit', md)), ['1x Egg and Cheese Biscuit']);
	const r = calc.parseQuestion('big mac and large sprite', md);
	assert.deepEqual(show(r), ['1x Big Mac']);
	assert.deepEqual(r.unmatched, ['large sprite']);
});

test('parseQuestion: brand name, piece counts and "a" inside names', () => {
	const cf = brands.find(b => b.slug === 'chick-fil-a').data;
	const kfc = brands.find(b => b.slug === 'kfc').data;
	const show = r => r.matched.map(m => m.qty + 'x ' + m.item.name);
	assert.deepEqual(show(calc.parseQuestion('12 nuggets and a large waffle fries and chick fil a sandwich', cf)),
		['1x Chick-fil-A Nuggets (12 ct)', '1x Waffle Potato Fries (Large)', '1x Chick-fil-A Chicken Sandwich']);
	assert.deepEqual(show(calc.parseQuestion('kfc 8 piece tenders', kfc)), ['8x Original Recipe Tender (1 piece)']);
});

/* --- Typed orders: nothing typed is dropped in silence (24 Dec 2026) --- */
const mdMenu = () => {
	const data = JSON.parse(JSON.stringify(brands.find(b => b.slug === 'mcdonalds').data));
	const cat = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'inc', 'page-catalog.json'), 'utf8'));
	data.meals = { mains: cat.meals.filter(m => m.brand === 'mcdonalds').map(m => m.main), sets: cat.meal_sets.mcdonalds };
	return data;
};
const ask = (q, data) => {
	const r = calc.parseQuestion(q, data);
	return {
		items: r.matched.map(m => m.qty + 'x ' + m.item.name + (m.addons.length ? ' [' + m.addons.map(a => a.name).join(', ') + ']' : '')),
		ignored: r.matched.flatMap(m => m.ignored),
		meal: r.matched.some(m => m.meal),
		cal: calc.computeTotals(r.matched).calories,
		raw: r,
	};
};

test('typed order: "no cheese" uses the menu\'s own No Cheese add-on', () => {
	const md = mdMenu();
	for (const q of ['Big Mac without cheese', 'big mac no cheese', 'Big Mac, no cheese', 'no cheese big mac', 'big mac (no cheese)', 'big mac w/o cheese', 'Big Mac\nNo Cheese']) {
		const a = ask(q, md);
		assert.deepEqual([a.items, a.ignored, a.cal], [['1x Big Mac [No Cheese]'], [], 530], q);
	}
	assert.equal(ask('2 cheeseburgers without cheese', md).cal, 500);
	assert.deepEqual(ask('quarter pounder with cheese', md).items, ['1x Quarter Pounder with Cheese']);
	assert.deepEqual(ask('big mac no onions and pickles', md).items, ['1x Big Mac [No Onions, No Pickles]']);
});

test('typed order: a change or word that cannot be applied is reported', () => {
	const md = mdMenu();
	assert.deepEqual(ask('big mac hold the sauce', md).ignored, ['hold the sauce']);
	assert.deepEqual(ask('cheeseburger no bun', md).ignored, ['no bun']);
	assert.deepEqual(ask('big mac with bacon', md).ignored, ['with bacon']);
	const cfa = brands.find(b => b.slug === 'chick-fil-a').data;
	assert.deepEqual(ask('cobb salad no dressing', cfa).items, []);
});

test('typed order: "meal" is flagged and offers the published meal sets', () => {
	const md = mdMenu();
	const a = ask('Big Mac meal', md);
	assert.deepEqual([a.items, a.meal, a.cal], [['1x Big Mac'], true, 580]);
	const bigMac = a.raw.matched[0].item;
	const opts = calc.mealOptions(bigMac, md, '');
	assert.equal(opts[0].items.reduce((c, i) => c + i.calories, bigMac.calories), 1170);
	assert.match(calc.mealOptions(bigMac, md, 'large')[0].label, /^large fries/);
	assert.deepEqual(calc.mealOptions({ id: 'apple-pie' }, md, ''), []);
	// Sides the visitor typed are counted instead of offering a set.
	const b = ask('big mac meal with large fries and a medium coke', md);
	assert.deepEqual(b.items, ['1x Big Mac', '1x French Fries (Large)', '1x Coca-Cola (Medium)']);
	assert.deepEqual(calc.mealNeeds(b.raw.matched, md)[0], { side: 0, drink: 0 });
	assert.deepEqual(ask('2 large big mac meals and a hot fudge sundae', md).items, ['2x Big Mac', '1x Hot Fudge Sundae']);
	// Names that contain the word are not meals to build.
	const sub = brands.find(b => b.slug === 'subway').data;
	assert.equal(ask('cold cut combo', sub).meal, false);
});

test('typed order: a different product is never swapped in', () => {
	const md = mdMenu();
	for (const q of ['diet coke', 'coke zero', 'decaf big mac', 'spicy big mac', 'vegan burger', 'large coke']) {
		assert.deepEqual(ask(q, md).items, [], q);
	}
	assert.deepEqual(calc.parseQuestion('large coke', md).suggestions[0].items.map(i => i.id).sort(), ['coke-medium', 'coke-small']);
	assert.equal(calc.parseQuestion('diet coke', md).suggestions.length, 0);
	assert.equal(calc.parseQuestion('12 nuggets', md).suggestions[0].items.length, 5);
	const cfa = brands.find(b => b.slug === 'chick-fil-a').data;
	assert.deepEqual(ask('diet lemonade', cfa).items, ['1x Chick-fil-A Diet Lemonade']);
	const kfc = brands.find(b => b.slug === 'kfc').data;
	assert.deepEqual(ask('3 piece original recipe meal', kfc).items, []);
});

test('typed order: zero, fractions and large quantities', () => {
	const md = mdMenu();
	for (const q of ['0 cheeseburgers', 'zero cheeseburgers', 'no cheeseburgers']) {
		const r = calc.parseQuestion(q, md);
		assert.deepEqual([r.matched.length, r.zero.map(z => z.item.id)], [0, ['cheeseburger']], q);
	}
	const c = calc.parseQuestion('1.5 cheeseburgers', md);
	assert.deepEqual([c.matched.length, c.choices[0].options], [0, [1, 2]]);
	assert.deepEqual(calc.parseQuestion('half a cheeseburger', md).choices[0].options, [1]);
	assert.deepEqual(calc.parseQuestion('2 1/2 cheeseburgers', md).choices[0].options, [2, 3]);
	for (const q of ['99 cheeseburgers', '100 cheeseburgers', '1,000 cheeseburgers']) {
		const m = calc.parseQuestion(q, md).matched[0];
		assert.deepEqual([m.qty, m.capped], [20, true], q);
	}
	assert.equal(calc.parseQuestion('20 cheeseburgers', md).matched[0].capped, false);
	assert.deepEqual(ask('10 nuggets x2', md).items, ['2x Chicken McNuggets (10 pc)']);
	assert.deepEqual(ask('2 10 piece nuggets', md).items, ['2x Chicken McNuggets (10 pc)']);
});

test('typed order: every item name, with and without a quantity, is read as itself', () => {
	for (const b of brands) {
		for (const item of items(b.data)) {
			if (/\+/.test(item.name)) { continue; } // "+" joins two items in a typed order.
			for (const q of [1, 3]) {
				const r = calc.parseQuestion((q > 1 ? q + ' ' : '') + item.name.toLowerCase(), b.data);
				const got = r.matched.map(m => m.qty + ' ' + m.item.name + m.ignored.join() + m.addons.length + !!m.meal);
				assert.deepEqual([got, r.unmatched], [[q + ' ' + item.name + '0false'], []], b.slug + ': ' + item.name);
			}
		}
	}
});

test('McDonald\'s "No Cheese" takes off every published value of the cheese', () => {
	const md = brands.find(b => b.slug === 'mcdonalds').data;
	const by = id => items(md).find(i => i.id === id);
	const KEYS = [...N, 'sat_fat', 'sugar'];
	let n = 0;
	for (const item of items(md)) {
		for (const a of (item.addons || []).filter(x => /^No Cheese/.test(x.name))) {
			n++;
			const slices = /2 slices/.test(a.name) ? 2 : 1;
			for (const k of KEYS) { assert.equal(a[k], -slices * (by('cheeseburger')[k] - by('hamburger')[k]), item.id + ' ' + k); }
		}
	}
	assert.equal(n, 8);
	const bigMac = by('big-mac');
	const line = [{ item: bigMac, addons: [bigMac.addons.find(a => a.name === 'No Cheese')], qty: 1 }];
	assert.deepEqual([calc.computeTotals(line).calories, calc.extraTotals(line).sat_fat.total], [530, 8.5]);
});

test('item-dates.json is up to date (run node scripts/build-item-dates.js)', () => {
	const { build, itemHash, OUT } = require('../../scripts/build-item-dates.js');
	const stored = JSON.parse(fs.readFileSync(OUT, 'utf8'));
	assert.deepEqual(build(stored, 'CHANGED'), stored);
	// Only a changed value gives a new date.
	const old = JSON.parse(JSON.stringify(stored));
	old.mcdonalds['big-mac'] = '00000000 2026-01-01';
	const next = build(old, '2027-01-01');
	assert.match(next.mcdonalds['big-mac'], / 2027-01-01$/);
	assert.equal(next.mcdonalds.cheeseburger, stored.mcdonalds.cheeseburger);
	assert.equal(itemHash({ calories: 1, name: 'a' }), itemHash({ calories: 1, name: 'b' }));
});

test('typed meals: what is still missing is counted per meal', () => {
	const md = mdMenu();
	const needs = q => calc.mealNeeds(calc.parseQuestion(q, md).matched, md).filter(Boolean);
	const cal = q => ask(q, md).cal;
	assert.deepEqual([needs('Big Mac meal'), cal('Big Mac meal')], [[{ side: 1, drink: 1 }], 580]);
	assert.deepEqual([needs('Big Mac meal and medium fries'), cal('Big Mac meal and medium fries')], [[{ side: 0, drink: 1 }], 900]);
	assert.deepEqual([needs('Big Mac meal and medium Coca-Cola'), cal('Big Mac meal and medium Coca-Cola')], [[{ side: 1, drink: 0 }], 850]);
	assert.deepEqual(needs('Big Mac meal and fries'), [{ side: 1, drink: 1 }]);
	assert.deepEqual([needs('2 Big Mac meals and one medium Coke'), cal('2 Big Mac meals and one medium Coke')], [[{ side: 2, drink: 1 }], 1430]);
	const full = '2 Big Mac meals and 2 medium fries and 2 medium cokes';
	assert.deepEqual([needs(full), cal(full)], [[{ side: 0, drink: 0 }], 2340]);
	assert.deepEqual(needs('Big Mac meal and McChicken meal and medium fries'), [{ side: 0, drink: 1 }, { side: 1, drink: 1 }]);
	assert.deepEqual(needs('Big Mac meal and small sprite'), [{ side: 1, drink: 0 }]);
	assert.deepEqual(needs('Big Mac meal and apple pie'), [{ side: 1, drink: 1 }]);
	assert.deepEqual(needs('2 Big Mac meals with medium fries and medium coke'), [{ side: 0, drink: 1 }]);
	assert.equal(calc.missingParts({ side: 2, drink: 1 }), '2 sides and 1 drink');
	assert.equal(calc.missingParts({ side: 0, drink: 0 }), '');
	// A choice made for one meal does not feed another.
	const m = calc.parseQuestion('Big Mac meal and McChicken meal', md).matched;
	m[1].meal.side = 1;
	m.push({ item: items(md).find(i => i.id === 'fries-medium'), qty: 1, addons: [], meal: null, forMeal: true });
	assert.deepEqual(calc.mealNeeds(m, md), [{ side: 1, drink: 1 }, { side: 0, drink: 1 }, null]);
	// An item without a size keeps its quantity in the size question.
	assert.equal(calc.parseQuestion('2 fries', md).suggestions[0].qty, 2);
	assert.equal(calc.parseQuestion('12 nuggets', md).suggestions[0].qty, 1);
});

test('typed order: negative quantities are invalid, list marks are not', () => {
	const md = mdMenu();
	for (const q of ['-2 cheeseburgers', '\u22122 cheeseburgers', '-2x cheeseburgers', '-1.5 cheeseburgers', 'cheeseburger -2', 'cheeseburger x-2', 'minus 2 cheeseburgers']) {
		const r = calc.parseQuestion(q, md);
		assert.deepEqual([r.matched.length, r.invalid.length, r.unmatched.length], [0, 1, 0], q);
	}
	const r = calc.parseQuestion('Big Mac and -2 cheeseburgers', md);
	assert.deepEqual([r.matched.map(m => m.item.id), r.invalid], [['big-mac'], ['-2 cheeseburgers']]);
	assert.deepEqual(calc.parseCart('-2 Bacon, Egg & Cheese Biscuit', md).matched, []);
	for (const mark of ['- ', '* ', '\u2022 ', '\u2022', '\u2013 ', '']) {
		assert.deepEqual(ask(mark + '2 cheeseburgers', md).items, ['2x Cheeseburger'], mark);
		assert.equal(calc.parseCart(mark + '2 cheeseburgers\n' + mark + '1 large fries', md).matched.length, 2, mark);
	}
	assert.deepEqual(ask('- two big macs\n- No Cheese', md).items, ['2x Big Mac [No Cheese]']);
	assert.equal(ask('2 cheeseburgers and large fries', md).cal, 1080);
});

test('homepage: the "Added" message reports what really went in', () => {
	const { addedMessage } = require('../assets/js/home-calc.js');
	const row = (name, asked, added) => ({ name, asked, added });
	const msg = (...rows) => addedMessage(rows, calc.MAX_QTY);
	assert.equal(msg(row('Cheeseburger', 1, 1)), 'Added Cheeseburger.');
	assert.equal(msg(row('Cheeseburger', 2, 2), row('Small Fries', 1, 1)), 'Added 2 \u00d7 Cheeseburger, Small Fries.');
	assert.equal(msg(row('Cheeseburger', 2, 1)), 'Added 1 of 2 \u00d7 Cheeseburger. Maximum of 20 reached.');
	assert.equal(msg(row('Cheeseburger', 2, 0)), 'Cheeseburger not added. Maximum of 20 reached.');
	assert.equal(msg(row('Cheeseburger', 2, 1), row('Small Fries', 1, 1)), 'Added 1 of 2 \u00d7 Cheeseburger, Small Fries. Maximum of 20 reached for Cheeseburger.');
	assert.equal(msg(row('Cheeseburger', 2, 0), row('Small Fries', 1, 1)), 'Added Small Fries. Cheeseburger not added. Maximum of 20 reached for Cheeseburger.');
});
