/* Copied from theme/assets/js/calculator.js by scripts/build-extension.js. Do not edit. */
/**
 * Fast Food Nutrition Calculators — reusable calculator engine (v1.2).
 *
 * Data source: the brand's JSON dataset (assets/data/{brand}.json). The PHP
 * shortcode embeds the same file inline as <script type="application/json">
 * so the calculator renders without a second network request; if that inline
 * copy is missing it falls back to fetching the JSON file. Either way there is
 * exactly one source of truth — the JSON file.
 *
 * Math rules (covered by tests/calculator.test.js):
 *   line total  = (item + every selected add-on) × quantity
 *   add-ons     = contribute EVERY nutrient they define (calories, protein,
 *                 carbs, fat, sodium) to the line and order totals
 *   unavailable = a nutrient the official source does not publish is stored
 *                 as null / left out. It is never treated as a real 0: the
 *                 total for that nutrient is shown as a minimum ("+") and the
 *                 UI names the item or add-on whose value is not published
 *   order total = sum of line totals, rounded to 1 decimal for display
 *   extras      = saturated fat, sugar and fiber are optional per item (not
 *                 every chain publishes them); extraTotals() adds them with
 *                 the same "+ = minimum" rule and the UI shows them only
 *                 for datasets that have them
 *
 * No build step, no dependencies.
 */
(function () {
	'use strict';

	var NUTRIENTS = ['calories', 'protein', 'carbs', 'fat', 'sodium'];
	var EXTRAS = ['sat_fat', 'sugar', 'fiber'];
	var MAX_QTY = 20;

	/* ------------------------------------------------------------------
	 * Pure math (exported for Node tests at the bottom of this file)
	 * ---------------------------------------------------------------- */
	function num(v) {
		var n = Number(v);
		return isFinite(n) ? n : 0;
	}

	/** Is a nutrient value actually published (not null / missing / blank)? */
	function isKnown(v) {
		return v !== null && v !== undefined && v !== '' && isFinite(Number(v));
	}

	function round1(n) {
		return Math.round(n * 10) / 10;
	}

	/** People to split an order between: a whole number from 1 to 20. */
	function splitCount(v) {
		return Math.max(1, Math.min(20, Math.floor(num(v)) || 1));
	}

	function clampQty(q) {
		q = Math.floor(num(q));
		if (q < 0) { return 0; }
		if (q > MAX_QTY) { return MAX_QTY; }
		return q;
	}

	/** Nutrition for ONE unit of a line (item + its add-ons). */
	function unitTotals(entry) {
		var t = {};
		NUTRIENTS.forEach(function (k) {
			t[k] = num(entry.item[k]);
			(entry.addons || []).forEach(function (a) { t[k] += num(a[k]); });
			// A removal ("No Cheese") subtracts a part; never below zero.
			if (t[k] < 0) { t[k] = 0; }
		});
		return t;
	}

	/** Nutrition for a whole line (unit × quantity). */
	function lineTotals(entry) {
		var qty = clampQty(entry.qty === undefined ? 1 : entry.qty);
		var u = unitTotals(entry);
		var t = {};
		NUTRIENTS.forEach(function (k) { t[k] = round1(u[k] * qty); });
		return t;
	}

	function computeTotals(order) {
		var totals = { calories: 0, protein: 0, carbs: 0, fat: 0, sodium: 0 };
		(order || []).forEach(function (entry) {
			var lt = lineTotals(entry);
			NUTRIENTS.forEach(function (k) { totals[k] += lt[k]; });
		});
		NUTRIENTS.forEach(function (k) { totals[k] = round1(totals[k]); });
		return totals;
	}

	/** An add-on that takes a part away ("No Cheese"): negative calories. */
	function isRemoval(a) {
		return !!a && (a.remove === true || num(a.calories) < 0);
	}

	/** How the order's worked-out add-ons ("No Cheese") were calculated, or ''. */
	function addonSources(order) {
		var out = [];
		(order || []).forEach(function (e) {
			(e.addons || []).forEach(function (a) {
				var t = a.source ? a.name.replace(/\s*\([^)]*\)/g, '') + ': ' + a.source : '';
				if (t && out.indexOf(t) < 0) { out.push(t); }
			});
		});
		return out.join(' ');
	}

	/**
	 * An add-on that changes nothing (e.g. "No Onions", 0 cal, no macros
	 * listed) is not "missing" anything — it simply adds nothing.
	 */
	function isNoChangeAddon(a) {
		return isKnown(a.calories) && num(a.calories) === 0 &&
			!isKnown(a.protein) && !isKnown(a.carbs) && !isKnown(a.fat) && !isKnown(a.sodium);
	}

	/**
	 * For each nutrient, the names of the items / add-ons in the order whose
	 * value for that nutrient is not published. Lines with quantity 0 are
	 * ignored. Returns { calories: [], protein: [...], ... } (unique names).
	 */
	function unavailableNutrients(order) {
		var out = {};
		NUTRIENTS.forEach(function (k) { out[k] = []; });
		(order || []).forEach(function (entry) {
			if (clampQty(entry.qty === undefined ? 1 : entry.qty) === 0) { return; }
			NUTRIENTS.forEach(function (k) {
				if (!isKnown(entry.item[k]) && out[k].indexOf(entry.item.name) === -1) {
					out[k].push(entry.item.name);
				}
				(entry.addons || []).forEach(function (a) {
					if (isNoChangeAddon(a)) { return; }
					if (!isKnown(a[k]) && out[k].indexOf(a.name) === -1) {
						out[k].push(a.name);
					}
				});
			});
		});
		return out;
	}

	/** True when any nutrient total in the order is incomplete. */
	function hasUnavailableValues(order) {
		var u = unavailableNutrients(order);
		return NUTRIENTS.some(function (k) { return u[k].length > 0; });
	}

	/**
	 * Saturated fat, sugar and fiber for the order. For each one:
	 * { total, missing: [names whose value is not published], known: bool }.
	 * known is false when no line in the order publishes that value at all.
	 */
	function extraTotals(order) {
		var out = {};
		EXTRAS.forEach(function (k) { out[k] = { total: 0, missing: [], known: false }; });
		(order || []).forEach(function (entry) {
			var qty = clampQty(entry.qty === undefined ? 1 : entry.qty);
			if (qty === 0) { return; }
			EXTRAS.forEach(function (k) {
				var o = out[k];
				var parts = [entry.item].concat((entry.addons || []).filter(function (a) {
					return !isNoChangeAddon(a) && !(isRemoval(a) && !isKnown(a[k]));
				}));
				parts.forEach(function (p) {
					if (isKnown(p[k])) {
						o.total += num(p[k]) * qty;
						o.known = true;
					} else if (o.missing.indexOf(p.name) === -1) {
						o.missing.push(p.name);
					}
				});
			});
		});
		EXTRAS.forEach(function (k) { out[k].total = round1(out[k].total); });
		return out;
	}

	/** Does any item in the dataset publish saturated fat, sugar or fiber? */
	function hasExtras(data) {
		return allItems(data).some(function (x) {
			return EXTRAS.some(function (k) { return isKnown(x.item[k]); });
		});
	}

	/** Back-compat alias (v1.2): any add-on whose macros are not published. */
	function hasCaloriesOnlyAddons(order) {
		return (order || []).some(function (entry) {
			return (entry.addons || []).some(function (a) {
				return !isNoChangeAddon(a) &&
					(!isKnown(a.protein) || !isKnown(a.carbs) || !isKnown(a.fat) || !isKnown(a.sodium));
			});
		});
	}

	function lineKey(item, addons) {
		return item.id + '|' + addons.map(function (a) { return a.name; }).sort().join(',');
	}

	/**
	 * Resolve a deal's { id, qty } entries against the dataset. Returns order
	 * lines ({ item, addons: [], qty }) or null if any item id is missing, so
	 * a deal is never shown with part of its food silently dropped.
	 */
	/** Same item listed twice -> one line with qty 2. */
	function groupLines(items) {
		var lines = [];
		items.forEach(function (it) {
			var last = lines[lines.length - 1];
			if (last && last.item === it) { last.qty += 1; } else { lines.push({ key: lineKey(it, []), item: it, addons: [], qty: 1 }); }
		});
		return lines;
	}

	function dealLines(deal, data) {
		var byId = {};
		(data.categories || []).forEach(function (c) {
			(c.items || []).forEach(function (i) { byId[i.id] = i; });
		});
		var lines = [];
		var items = (deal && deal.items) || [];
		for (var i = 0; i < items.length; i++) {
			var item = byId[items[i].id];
			if (!item) { return null; }
			lines.push({ item: item, addons: [], qty: clampQty(items[i].qty || 1) });
		}
		return lines.length ? lines : null;
	}

	/* ------------------------------------------------------------------
	 * Order tools (pure, shared with tools.js, covered by tests)
	 * ---------------------------------------------------------------- */

	/** Every item of a dataset, each tagged with its category id/name. */
	function allItems(data) {
		var out = [];
		(data.categories || []).forEach(function (c) {
			(c.items || []).forEach(function (i) { out.push({ item: i, catId: c.id, catName: c.name }); });
		});
		return out;
	}

	function itemById(data, id) {
		var list = allItems(data);
		for (var i = 0; i < list.length; i++) {
			if (list[i].item.id === id) { return list[i].item; }
		}
		return null;
	}

	/**
	 * Order <-> short URL string. Line = id, optional *qty, optional ~add-on
	 * indexes ("big-mac*2~0.1"); lines joined by commas. Ids are slugs, so no
	 * escaping is needed beyond encodeURIComponent of the whole value.
	 */
	function encodeOrder(order) {
		return (order || []).filter(function (e) { return e.qty > 0; }).map(function (e) {
			var idx = (e.addons || []).map(function (a) { return (e.item.addons || []).indexOf(a); })
				.filter(function (n) { return n >= 0; }).sort(function (a, b) { return a - b; });
			return e.item.id + (e.qty > 1 ? '*' + e.qty : '') + (idx.length ? '~' + idx.join('.') : '');
		}).join(',');
	}

	function decodeOrder(str, data) {
		var lines = [];
		String(str || '').split(',').forEach(function (part) {
			var m = /^([a-z0-9-]+)(?:\*(\d+))?(?:~([\d.]+))?$/.exec(part.trim());
			if (!m) { return; }
			var item = itemById(data, m[1]);
			if (!item) { return; }
			var addons = [];
			if (m[3]) {
				m[3].split('.').forEach(function (n) {
					var a = (item.addons || [])[Number(n)];
					if (a && addons.indexOf(a) < 0) { addons.push(a); }
				});
			}
			var qty = clampQty(m[2] ? Number(m[2]) : 1);
			if (qty > 0) { lines.push({ key: lineKey(item, addons), item: item, addons: addons, qty: qty }); }
		});
		return lines;
	}

	/**
	 * A lighter item from the same menu category: fewer calories and at
	 * least 70% of the protein (so it is a like-for-like swap, not "eat a
	 * side salad instead"). Falls back to the nearest lower-calorie item
	 * when nothing keeps the protein. Null when nothing is lighter.
	 */
	function findSwap(item, data) {
		var cat = null;
		(data.categories || []).forEach(function (c) {
			(c.items || []).forEach(function (i) { if (i.id === item.id) { cat = c; } });
		});
		if (!cat || !isKnown(item.calories)) { return null; }
		var lower = cat.items.filter(function (i) {
			return i.id !== item.id && isKnown(i.calories) && i.calories < item.calories;
		});
		if (!lower.length) { return null; }
		var keepsProtein = lower.filter(function (i) {
			return num(i.protein) >= 0.7 * num(item.protein);
		});
		var pick;
		if (keepsProtein.length) {
			// Prefer the same product in another size (Coke Medium -> Coke Small).
			var base = tokens(item.name).filter(function (t) { return SIZE_WORDS.indexOf(t) < 0; });
			var overlap = function (i) {
				return tokens(i.name).filter(function (t) { return base.indexOf(t) >= 0; }).length;
			};
			pick = keepsProtein.reduce(function (a, b) {
				var d = overlap(b) - overlap(a);
				return (d > 0 || (d === 0 && b.calories < a.calories)) ? b : a;
			});
		} else {
			pick = lower.reduce(function (a, b) { return b.calories > a.calories ? b : a; });
		}
		return { item: pick, saving: round1(item.calories - pick.calories) };
	}

	/*
	 * Calories burned in 30 minutes by body weight (lb), from Harvard Health
	 * Publishing, "Calories burned in 30 minutes for people of three different
	 * weights": walking 3.5 mph, running 5 mph, bicycling 12-13.9 mph.
	 */
	var BURN_30 = {
		125: { walk: 107, run: 240, bike: 240 },
		155: { walk: 133, run: 288, bike: 288 },
		185: { walk: 159, run: 336, bike: 336 }
	};
	function exerciseMinutes(calories, weightLb) {
		var w = Number(weightLb);
		var row = BURN_30[w] || BURN_30[155];
		var out = {};
		Object.keys(row).forEach(function (k) {
			out[k] = Math.round(num(calories) / row[k] * 30);
		});
		return out;
	}

	/** Lower-case words without punctuation, trademark marks or apostrophes. */
	function normalizeName(s) {
		return String(s || '').toLowerCase()
			.replace(/[®™©]/g, '')
			.replace(/['’`]/g, '')
			.replace(/&/g, ' and ')
			.replace(/(\d+)\s*-?\s*(pc|pcs|piece|pieces|ct|count)\b/g, '$1 pc')
			.replace(/\bcokes?\b/g, 'coca cola').replace(/\bmcnuggets?\b/g, 'mcnuggets nuggets')
			.replace(/\bsm\b/g, 'small').replace(/\bmed\b|\bmd\b/g, 'medium').replace(/\blg\b/g, 'large')
			.replace(/[^a-z0-9 ]+/g, ' ')
			.replace(/\s+/g, ' ').trim();
	}

	/** For matching typed names: "caffe latte" = "Caffè Latte". */
	function plainName(s) {
		return normalizeName(String(s || '').toLowerCase().replace(/[èéê]/g, 'e').replace(/ñ/g, 'n'));
	}

	var SIZE_WORDS = ['small', 'medium', 'large', 'jr', 'kids', 'kid', 'regular', 'mini'];
	var MULTI_TYPES = ['mexican', 'pizza', 'chicken-piece', 'wings', 'sub', 'breakfast'];
	var MAIN_TYPES = ['burger', 'chicken-sandwich', 'nuggets', 'pizza', 'sub', 'mexican', 'chicken-piece', 'wings', 'breakfast', 'salad', 'soup', 'entree', 'other'];
	var STOP = { the: 1, a: 1, with: 1, and: 1, of: 1, on: 1, 'in': 1, 'for': 1 };
	/* Plural and singular read the same ("cheeseburgers" = "cheeseburger"). */
	function stem(t) {
		if (t.length > 3 && /s$/.test(t) && !/(ss|us|is)$/.test(t)) { return t.replace(/(ies)$/, 'y').replace(/s$/, ''); }
		return t;
	}
	// Remembered per text: one typed order compares every menu name many times.
	// The arrays are shared, so callers must not change them.
	var tokenCache = {};
	var tokenCount = 0;
	function tokens(s) {
		var key = '$' + s;
		if (!tokenCache[key]) {
			if (++tokenCount > 5000) { tokenCache = {}; tokenCount = 1; }
			tokenCache[key] = plainName(s).split(' ').filter(function (t) { return t && !STOP[t]; }).map(stem);
		}
		return tokenCache[key];
	}

	/*
	 * Size / piece-count variants of one product, so the menu can show one
	 * card with a picker instead of five near-identical rows:
	 * "French Fries (Large)" -> { base: "French Fries", label: "Large" },
	 * "Chicken McNuggets (10 pc)" -> { base: "Chicken McNuggets", label: "10 pc" },
	 * "Large Cajun Fries" -> { base: "Cajun Fries", label: "Large" }.
	 * Null when the name carries no size or count.
	 */
	var VARIANT_LABEL = /^(mini|small|medium|large|kids?|regular|snack|short|tall|grande|venti|trenta|half|whole|cup|bowl|little|\d+(\.\d+)?\s*(pc|pcs|piece|pieces|ct|count|oz|fl oz|slices?|inch)\b.*)$/i;
	var LEAD_SIZE = /^(small|medium|large|regular|little|kids)\s+(.+)$/i;
	function variantOf(name) {
		var n = String(name || '').trim();
		var m = /^(.*\S)\s*\(([^()]+)\)(\s+[^()]*)?$/.exec(n);
		if (m && VARIANT_LABEL.test(m[2].trim())) {
			return { base: (m[1] + (m[3] || '')).trim(), label: m[2].trim() };
		}
		var l = LEAD_SIZE.exec(n);
		if (l) {
			return { base: l[2].trim(), label: l[1].charAt(0).toUpperCase() + l[1].slice(1).toLowerCase() };
		}
		return null;
	}

	var SIZE_RANK = ['kids', 'kid', 'mini', 'little', 'snack', 'short', 'small', 'tall', 'cup', 'half', 'regular', 'medium', 'grande', 'large', 'venti', 'trenta', 'whole', 'bowl'];
	function sizeRank(label) {
		var l = String(label || '').toLowerCase();
		var n = /^(\d+(\.\d+)?)/.exec(l);
		if (n) { return 100 + Number(n[1]); }
		var i = SIZE_RANK.indexOf(l);
		return i < 0 ? 50 : i;
	}

	/**
	 * Group a category's items into product cards. Returns, in menu order,
	 * [{ base, items: [item...], labels: [label...] }]. Items without a size
	 * (or the only size of their product) stay alone, with base = item name.
	 */
	function groupVariants(items) {
		var groups = [];
		var byBase = {};
		(items || []).forEach(function (it) {
			var v = variantOf(it.name);
			var key = v ? normalizeName(v.base) : null;
			if (key && byBase[key]) {
				byBase[key].items.push(it);
				byBase[key].labels.push(v.label);
				return;
			}
			var g = { base: v ? v.base : it.name, items: [it], labels: [v ? v.label : ''] };
			groups.push(g);
			if (key) { byBase[key] = g; }
		});
		groups.forEach(function (g) {
			if (g.items.length === 1) { g.base = g.items[0].name; g.labels = ['']; return; }
			// Smallest first: Kids < Small < Medium < Large, 4 pc < 10 pc.
			var order = g.items.map(function (it, i) { return i; }).sort(function (x, y) {
				return sizeRank(g.labels[x]) - sizeRank(g.labels[y]) || x - y;
			});
			g.items = order.map(function (i) { return g.items[i]; });
			g.labels = order.map(function (i) { return g.labels[i]; });
		});
		return groups;
	}

	var NUMBER_WORDS = { zero: 0, a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20 };

	/**
	 * Turn a typed question ("how many calories in 2 cheeseburgers and a
	 * large fries?") into order lines the cart reader understands: drops the
	 * question words, turns number words into digits and treats "and", "&",
	 * "+" and "plus" between items as separators. The cart reader re-joins
	 * pieces when an item's own name contains "and" ("Bacon, Egg & Cheese").
	 */
	function questionToOrder(text) {
		return String(text || '').split(/\r?\n/).map(function (line) {
			var l = ' ' + stripBullet(line).replace(/[?!]/g, ' ') + ' ';
			l = l.replace(/\b(how many|how much|what (is|are)|whats|total)\b[^0-9]*?\b(calories|cals?|kcal|carbs|protein|macros|nutrition)\b( (are|is) (there )?)?( in)?/ig, ' ');
			l = l.replace(/\b(calories|cals|kcal|nutrition facts|nutrition|macros) (in|for|of)\b/ig, ' ');
			l = l.replace(/\bfrom [a-z' ]+$/i, ' ').replace(/\b(i (ate|had|got|ordered)|my order( is)?|i want)\b/ig, ' ');
			l = l.replace(/\s+(?:and|plus|\+)\s+/ig, ' \u00a6 ').replace(/\s*,(?!\d{3}(?!\d))\s*/g, ', ');
			// Number words only at the start of an item ("a big mac", not "chick fil a").
			l = l.replace(/(^\s*|[,\u00a6]\s*)(zero(?! (?:sugar|cal))|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)(?= )/ig, function (m, pre, w) {
				return pre + NUMBER_WORDS[w.toLowerCase()];
			});
			return l.replace(/\s+/g, ' ').trim();
		}).join('\n');
	}

	/*
	 * Words that make it a different product. Typed but not in the name
	 * ("diet coke" vs "Coca-Cola"), or, for ONLY_IF_TYPED, in the name but not
	 * typed ("large coke" vs "Frozen Coca-Cola (Large)"): never a match.
	 */
	var ONLY_IF_TYPED = ['diet', 'zero', 'decaf', 'frozen', 'kid'];
	var DISTINCT = ONLY_IF_TYPED.concat(['spicy', 'double', 'triple', 'quadruple', 'iced', 'vegan', 'impossible', 'beyond']);
	function differentProduct(a, b) {
		return DISTINCT.some(function (w) {
			return a.indexOf(w) >= 0 && b.indexOf(w) < 0 && !(w === 'iced' && b.indexOf('tea') >= 0);
		}) || ONLY_IF_TYPED.some(function (w) { return b.indexOf(w) >= 0 && a.indexOf(w) < 0; });
	}

	/** 0..1 similarity between a typed line and an item name. */
	function nameScore(line, name) {
		var a = tokens(line);
		var b = tokens(name);
		if (!a.length || !b.length || differentProduct(a, b)) { return 0; }
		var hit = 0;
		b.forEach(function (t) { if (a.indexOf(t) >= 0) { hit += 1; } });
		var extra = a.filter(function (t) { return b.indexOf(t) < 0; }).length;
		// Numbers (sizes, piece counts) must agree when both sides have them.
		var na = a.filter(function (t) { return /^\d+$/.test(t); });
		var nb = b.filter(function (t) { return /^\d+$/.test(t); });
		if (na.length && nb.length && !na.some(function (n) { return nb.indexOf(n) >= 0; })) { return 0; }
		var sizes = SIZE_WORDS;
		var sa = a.filter(function (t) { return sizes.indexOf(t) >= 0; });
		var sb = b.filter(function (t) { return sizes.indexOf(t) >= 0; });
		if (sa.length && sb.length && !sa.some(function (n) { return sb.indexOf(n) >= 0; })) { return 0; }
		// Tie-break: the same word form ("dogs" vs "dog") wins a close call.
		var ra = normalizeName(line).split(' ');
		var exact = normalizeName(name).split(' ').filter(function (t) { return t && ra.indexOf(t) >= 0; }).length;
		return hit / (b.length + 0.5 * extra) + 0.001 * exact;
	}

	/* Words that describe an order, not a product: never worth a warning. */
	var FILLER = ['sandwich', 'burger', 'size', 'sized', 'order', 'side', 'drink', 'cup', 'box', 'please', 'item', 'regular', 'piece', 'pc', 'ct', 'count', 'slice', 'just', 'only', 'some', 'my', 'what', 'is', 'there', 'have', 'want', 'get', 'cal', 'kcal', 'calorie', 'fl', 'oz', 'inch', 'w', 'x', 'qty'];
	var MOD_WORD = /(^|[\s,(])(?:with\s+)?(no|without|w\/o|hold(?:\s+the)?|extra|add(?:ed)?)\s+/i;
	var MOD_START = /^[\s\-\u2022*+]*(?:with\s+)?(no|without|w\/o|hold|extra|add)\b/i;

	/** Is this customization a "leave it out" one? */
	function isRemoveWord(w) { return /^(no|without|w\/o|hold)/i.test(w); }

	/**
	 * The item's own add-on for a typed change: ("no", "cheese") -> "No Cheese".
	 * Null when nothing fits or several do ("with sauce").
	 */
	function findAddon(item, remove, words) {
		function norm(t) { return tokens(t).map(function (w) { return w === 'bbq' ? 'barbeque' : w; }); }
		var typed = norm(words);
		if (!typed.length) { return null; }
		var fits = (item.addons || []).filter(function (a) {
			if ((isRemoval(a) || /^no\b/i.test(a.name)) !== remove) { return false; }
			var name = norm(a.name.replace(/\([^)]*\)/g, ' ').replace(/^(no|extra|add)\s+/i, ''));
			return typed.every(function (t) { return name.indexOf(t) >= 0; });
		});
		return fits.length === 1 ? fits[0] : null;
	}

	/** "no cheese, extra pickles and onions" -> [{ remove, words, text }]. */
	function readChanges(text) {
		var out = [];
		var rest = String(text || '').replace(/[()]/g, ' ');
		var word = null;
		while (rest) {
			var m = MOD_WORD.exec(rest);
			var chunk = m ? rest.slice(0, m.index) : rest;
			if (word) {
				chunk.split(/,|\band\b|\bor\b|\/|&/i).forEach(function (w) { // eslint-disable-line no-loop-func
					w = w.trim();
					if (w) { out.push({ remove: isRemoveWord(word), words: w, text: word.toLowerCase() + ' ' + w }); }
				});
			}
			if (!m) { break; }
			word = m[2].replace(/\s+/g, ' ');
			rest = rest.slice(m.index + m[0].length);
		}
		return out;
	}

	/**
	 * Quantity at the start of a line: { qty, rest }. Accepts "2", "2x",
	 * "1.5", "1/2" and "1 1/2"; a number that is a size ("6 inch", "10 pc",
	 * "20 oz") is left in the text.
	 */
	function leadQty(line) {
		var m = /^\s*(?:(\d+)\s+)?(\d+)\s*\/\s*([1-9]\d*)\s+(?=[a-z])/i.exec(line);
		if (m) { return { qty: Number(m[1] || 0) + Number(m[2]) / Number(m[3]), typed: m[0].trim(), rest: line.slice(m[0].length) }; }
		m = /^\s*(\d{1,6}(?:\.\d+)?|\.\d+)\s*(?:x|×)\s+/i.exec(line) ||
			/^\s*(\d{1,6}(?:\.\d+)?|\.\d+)\s+(?!pc\b|pcs\b|piece|ct\b|count\b|-?inch|"|oz\b|fl\b|cal)/i.exec(line);
		if (m) { return { qty: Number(m[1]), typed: m[1], rest: line.slice(m[0].length) }; }
		return null;
	}

	/** "- 2 fries", "\u2022 2 fries": a list mark is not part of the item. "-2 fries" keeps its minus. */
	function stripBullet(line) {
		return line.replace(/^\s*(?:[-\u2013+]\s+|[*\u2022\u00b7]\s*)(?=\S)/, '');
	}

	/** "-2 fries", "\u22122 fries", "fries x-2", "minus 2 fries": not a quantity anyone can order. */
	var NEGATIVE = /^\s*(?:[-\u2212\u2013]|(?:minus|negative)\s)\s*(?:\d+(?:\.\d+)?|\.\d+)\s*(?:x|\u00d7)?\s*|\s*(?:\s|x|\u00d7|qty:?)\s*[-\u2212]\d+(?:\.\d+)?\s*$/i;

	/**
	 * Read a pasted order (delivery app cart, receipt, a note) line by line.
	 * Lines may also list items separated by commas ("2 Big Mac, 1 medium
	 * fries"); commas inside an item's own name are kept when the whole
	 * phrase matches better.
	 *
	 * Nothing typed is dropped in silence. Returns {
	 *   matched:   [{ item, qty, addons, line, score,
	 *                 ignored: [words not used], meal: null|{ size }, capped }],
	 *   unmatched: [line],
	 *   zero:      [{ item, line }]            asked for 0 of it, not added
	 *   choices:   [{ item, addons, line, typed, options: [qty] }]  "1.5 burgers"
	 *   invalid:   [line]                      negative quantity, not added
	 *   suggestions: [{ line, items, qty }]    sizes on the menu for a miss
	 * }.
	 */
	function parseCart(text, data) {
		var items = allItems(data).map(function (x) { return x.item; });
		var exactNames = items.map(function (it) { return plainName(it.name); });
		var out = { matched: [], unmatched: [], zero: [], choices: [], invalid: [], suggestions: [] };
		// The chain's own name says nothing about which item ("Chick-fil-A
		// Nuggets" vs "Grilled Nuggets" for "chick fil a 12 nuggets").
		var brandPhrase = normalizeName(data && data.brand ? data.brand : '').replace(/s$/, '');
		var brandRe = brandPhrase.length > 2 ? new RegExp('\\b' + brandPhrase.replace(/ /g, ' ?') + 's?\\b', 'g') : null;
		var dropped = {};
		function dropBrand(str) {
			if (!brandRe) { return str; }
			if (!dropped['$' + str]) {
				var n = plainName(str).replace(brandRe, ' ').replace(/\s+/g, ' ').trim();
				dropped['$' + str] = n || plainName(str);
			}
			return dropped['$' + str];
		}
		function score(line, name) { return Math.max(nameScore(line, name), nameScore(dropBrand(line), dropBrand(name))); }

		/** Typed words that are not part of the item's name. */
		function leftovers(line, item) {
			var name = tokens(item.name);
			var extra = tokens(dropBrand(line)).filter(function (t) {
				return !/^\d+$/.test(t) && t.length > 1 && name.indexOf(t) < 0 && FILLER.indexOf(t) < 0;
			});
			return line.split(/[\s,()]+/).filter(function (w) {
				return tokens(w).some(function (t) { return extra.indexOf(t) >= 0; });
			});
		}

		/** Best menu item for a phrase and how many of it, or null. */
		function bestItem(line, qty, times) {
			var exactName = plainName(line);
			for (var e = 0; e < items.length; e++) {
				if (exactNames[e] === exactName) {
					return { item: items[e], qty: qty * times, score: 1, value: 1.5 };
				}
			}
			var best = null;
			var bestScore = 0;
			// "10 nuggets" = one 10-piece box when the menu sells that count.
			if (qty > 1) {
				items.forEach(function (it) {
					var cm = /\((\d+)\s*(?:pc|pcs|piece|pieces|ct|count)\)/i.exec(it.name);
					if (!cm || Number(cm[1]) !== qty) { return; }
					var s = score(line + ' ' + qty + ' pc', it.name);
					if (s > bestScore) { bestScore = s; best = it; }
				});
				if (best && bestScore >= 0.5) { qty = 1; } else { best = null; bestScore = 0; }
			}
			// "8 piece tenders" when only single pieces are sold: 8 x "Tender (1 piece)".
			var pcs = /\b(\d{1,2})\s*-?\s*(?:pc|pcs|piece|pieces|ct|count)\b/i.exec(line);
			if (!best && qty === 1 && pcs && Number(pcs[1]) > 1) {
				var n = Number(pcs[1]);
				var exactCount = items.some(function (it) { return new RegExp('\\(' + n + '\\s*(pc|pcs|piece|pieces|ct|count)\\)', 'i').test(it.name); });
				if (!exactCount) {
					var rest = line.replace(pcs[0], ' ');
					items.forEach(function (it) {
						var single = /^(.*?)\s*\(1\s*(?:pc|piece|ct)\)/i.exec(it.name);
						// The product itself must be typed: "3 piece original recipe" is not 3 tenders.
						if (!single || tokens(rest).indexOf(tokens(single[1]).slice(-1)[0]) < 0) { return; }
						var s = score(rest + ' 1 pc', it.name);
						if (s > bestScore) { bestScore = s; best = it; }
					});
					if (best && bestScore >= 0.5) { qty = n; } else { best = null; bestScore = 0; }
				}
			}
			if (!best) {
				items.forEach(function (it) {
					var s = score(line, it.name);
					if (s > bestScore) { bestScore = s; best = it; }
				});
				// "3 piece original recipe" is not one drumstick.
				if (best && pcs && Number(pcs[1]) > 1 && !/\d/.test(best.name)) { return null; }
			}
			return best && bestScore >= 0.5 ? { item: best, qty: qty * times, score: round1(bestScore), value: bestScore - 0.5 } : null;
		}

		/** Put typed changes on a match: a known add-on is applied, the rest is reported. */
		function applyChanges(r, changes) {
			changes.forEach(function (c) {
				var a = findAddon(r.item, c.remove, c.words);
				if (!a) { r.ignored.push(c.text); r.value -= 0.2; } else if (r.addons.indexOf(a) < 0) { r.addons.push(a); }
			});
		}

		function matchPiece(raw) {
			var line = stripBullet(raw.replace(/\$\s*\d+(\.\d+)?/g, ' ')).trim();
			if (!line || line.length < 3) { return { skip: true }; }
			if (NEGATIVE.test(line)) {
				var known = bestItem(line.replace(NEGATIVE, ' ').trim(), 1, 1);
				return { invalid: raw.trim(), score: known ? known.score : 0, value: known ? known.value : 0 };
			}
			var miss = /[a-z]{3}/i.test(line) ? { miss: raw.trim(), value: -0.25 } : { skip: true };
			// An item's exact name always wins ("Chili Cheese Dogs (2)").
			var r = bestItem(line, 1, 1);
			if (r && r.value === 1.5) { return finish(r); }

			// "no cheeseburgers" = none of them.
			var none = /^(?:no|without)\s+(.+)$/i.exec(line);
			if (none) {
				r = bestItem(none[1], 1, 1);
				if (r && !leftovers(none[1], r.item).length) { return { zero: { item: r.item, line: raw.trim() }, value: 0 }; }
				// "no cheese big mac": the change comes first.
				var ws = none[1].split(/\s+/);
				for (var k = 1; k < ws.length; k++) {
					var after = matchPiece(ws.slice(k).join(' '));
					if (after.item && !after.ignored.length && after.score >= 0.85) {
						applyChanges(after, [{ remove: true, words: ws.slice(0, k).join(' '), text: 'no ' + ws.slice(0, k).join(' ') }]);
						after.line = raw.trim();
						return after;
					}
				}
				return miss;
			}

			var qty = 1;
			var typedQty = '';
			var lead = leadQty(line);
			if (lead) {
				qty = lead.qty;
				typedQty = lead.typed;
				line = lead.rest;
				r = qty >= 1 && qty === Math.floor(qty) ? bestItem(line, 1, qty) : null;
				if (r && r.value === 1.5) { return capped(finish(r)); }
				// "Three Cheese Lasagna Soup" reaches here as "3 Cheese ...": the number is its name.
				Object.keys(NUMBER_WORDS).some(function (w) {
					var full = qty > 1 && NUMBER_WORDS[w] === qty ? bestItem(w + ' ' + line, 1, 1) : null;
					if (!full || normalizeName(full.item.name).indexOf(w + ' ') !== 0 || normalizeName(line).indexOf(w + ' ') === 0) { return false; }
					qty = 1;
					line = w + ' ' + line;
					return true;
				});
			}
			var half = !lead && /^half (?:an? |of an? )(.+)$/i.exec(line);
			if (half && !items.some(function (it) { return /\bhalf\b/i.test(it.name); })) { qty = 0.5; typedQty = 'half'; line = half[1]; }
			var times = 1;
			var m2 = /\s*(?:x|×)\s*(\d{1,3})\s*$/i.exec(line) || /\bqty:?\s*(\d{1,3})\b/i.exec(line) || /\((\d{1,2})\)\s*$/.exec(line);
			if (m2) { times = Number(m2[1]); line = line.replace(m2[0], ' '); }

			r = finish(bestItem(line, qty, times));
			var extraWords = r ? leftovers(line, r.item) : [];
			if (!r || extraWords.length) {
				var core = line;
				var tail = '';
				var meal = null;
				var mm = /^(.*?\S)\s+(?:(?:extra )?value )?(?:meals?|combos?)\b(.*)$/i.exec(line);
				if (mm && !(r && /\b(meal|combo)\b/i.test(r.item.name))) {
					var size = /\b(small|medium|large)\b/i.exec(mm[1]);
					core = size ? mm[1].replace(size[0], ' ') : mm[1];
					meal = { size: size ? size[1].toLowerCase() : '' };
					tail = mm[2].replace(/^[\s,]*(?:with|w\/|and)?\s+(?!(?:no|extra)\b)/i, ' ');
				}
				var mod = MOD_WORD.exec(core);
				var changes = [];
				if (mod && mod.index > 0) {
					changes = readChanges(core.slice(mod.index));
					core = core.slice(0, mod.index);
				}
				// "big mac with large fries", "hamburger with cheese", "sandwich with sauce".
				var withWhat = /^(.*?\S)\s+(?:with|w\/|&)\s+(?!(?:no|extra)\b)(.+)$/i.exec(core);
				if (withWhat && extraWords.length && !tail.trim()) { core = withWhat[1]; tail = ' ' + withWhat[2]; }
				var side = null;
				if (MOD_WORD.test(tail)) {
					changes = changes.concat(readChanges(tail));
				} else if (tail.trim()) {
					var own = finish(bestItem(core.trim(), qty, times));
					var asAddon = own && findAddon(own.item, false, tail);
					if (asAddon) {
						changes.push({ remove: false, words: tail, text: 'with ' + tail.trim() });
					} else {
						side = matchPiece(tail);
						if (side.item && side.ignored.length) { side = { miss: tail.trim() }; }
						if (side.miss && !suggest(tail).length) { changes.push({ remove: false, words: tail, text: 'with ' + tail.trim() }); side = null; }
					}
				}
				if (meal || changes.length || side) {
					var c = finish(bestItem(core.trim(), qty, times));
					if (c) {
						r = c;
						r.meal = meal;
						applyChanges(r, changes);
						if (side && !side.skip) { r.side = side; }
						extraWords = leftovers(core, r.item);
					} else {
						return miss;
					}
				}
			}
			if (!r) { return miss; }
			if (extraWords.length) {
				// "no cheese big mac", "hamburger with cheese": still a change if the item has it.
				var asChange = /^(no|without|hold|extra|add)$/i.exec(extraWords[0]);
				var words = extraWords.slice(asChange ? 1 : 0).join(' ');
				var addon = asChange || /\b(with|w\/)/i.test(line) ? findAddon(r.item, !!asChange && isRemoveWord(asChange[0]), words) : null;
				if (addon) { r.addons.push(addon); } else { r.ignored.push(extraWords.join(' ')); r.value -= 0.15; }
			}
			r.line = raw.trim();
			if (r.qty === 0) { return { zero: { item: r.item, line: r.line }, value: r.value }; }
			if (r.qty !== Math.floor(r.qty)) {
				var low = Math.floor(r.qty);
				return { choice: { item: r.item, addons: r.addons, ignored: r.ignored, line: r.line, typed: typedQty, options: [low, low + 1].filter(function (n) { return n > 0 && n <= MAX_QTY; }) }, value: r.value };
			}
			return capped(r);

			function capped(b) {
				b.capped = b.qty > MAX_QTY;
				b.qty = clampQty(b.qty);
				return b;
			}

			function finish(b) {
				if (!b) { return null; }
				b.addons = [];
				b.ignored = [];
				b.meal = null;
				b.capped = false;
				b.line = raw.trim();
				return b;
			}
		}

		/** Sizes and counts of the product a missed line names ("large coke"). */
		function suggest(line) {
			var what = line.replace(/^\s*\d+\s*(?:x|×)?\s+/i, '').replace(/\s*(?:x|×)\s*\d+\s*$/i, '').replace(/(\S)\s+(?:with|without|no|w\/o|extra|hold)\s.*$/i, '$1');
			var typed = tokens(dropBrand(what)).filter(function (t) { return !/^\d+$/.test(t) && t !== 'pc' && SIZE_WORDS.indexOf(t) < 0; });
			if (!typed.length) { return []; }
			var best = [];
			var bestShare = 0;
			allItems(data).forEach(function (x) {
				var v = variantOf(x.item.name);
				if (!v) { return; }
				var base = tokens(v.base);
				if (differentProduct(typed, base) || !typed.every(function (t) { return base.indexOf(t) >= 0; })) { return; }
				var share = typed.length / base.length;
				if (share > bestShare) { best = []; bestShare = share; }
				if (share === bestShare) { best.push(x.item); }
			});
			return best.slice(0, 6);
		}

		function addMiss(line) {
			if (!line) { return; }
			out.unmatched.push(line);
			var near = suggest(line);
			if (!near.length) { return; }
			// "2 fries" asks for two; the number in "12 nuggets" is a piece count.
			var counted = near.some(function (it) { return /^\d/.test(variantOf(it.name).label); });
			var lead = counted ? null : leadQty(stripBullet(line));
			out.suggestions.push({ line: line, items: near, qty: clampQty(lead ? Math.max(1, Math.floor(lead.qty)) : 1) });
		}

		// Thousands separators ("1,000") are not item separators.
		String(text || '').replace(/(\d),(?=\d{3}(?!\d))/g, '$1').split(/\r?\n|;/).forEach(function (raw) {
			// A receipt prints changes on their own line under the item.
			var last = out.matched[out.matched.length - 1];
			if (last && MOD_START.test(raw) && raw.indexOf('\u00a6') < 0) {
				var own = matchPiece(raw);
				if (!own.item || own.ignored.length) {
					var changes = readChanges(raw.replace(/^[\s\-\u2022*+]+/, ''));
					if (changes.length && (!own.zero || changes.every(function (c) { return findAddon(last.item, c.remove, c.words); }))) {
						applyChanges(last, changes);
						return;
					}
				}
			}
			// "\u00a6" marks an "and" that questionToOrder turned into a break;
			// pieces joined across it must match an item name very closely.
			var bits = raw.split(/(,|\u00a6)/);
			var parts = [];
			var seps = [];
			bits.forEach(function (b, i) { if (i % 2) { seps.push(b); } else { parts.push(b); } });
			// best[i] = best way to read parts[0..i): groups of adjacent parts,
			// scored by how well each matches (a miss costs a little).
			var best = [{ value: 0, groups: [] }];
			for (var i = 1; i <= parts.length; i++) {
				best[i] = null;
				for (var j = Math.max(0, i - 6); j < i; j++) { // An item name has at most a few commas.
					var joined = parts[j];
					var crossesAnd = false;
					for (var q = j + 1; q < i; q++) {
						if (seps[q - 1] === '\u00a6') { crossesAnd = true; joined += ' and ' + parts[q]; } else { joined += ',' + parts[q]; }
					}
					var r = matchPiece(joined);
					// Report unknown items one by one, not as one long phrase.
					if ((r.miss || (r.invalid && r.score < 0.85)) && i - j > 1) { continue; }
					if (crossesAnd && r.item && (r.score < 0.85 || r.side)) { continue; }
					// An exact name counts for every part it covers ("Hotcakes and Sausage").
					var v = best[j].value + (r.skip ? 0 : (r.value === 1.5 ? r.value * (i - j) : r.value));
					if (!best[i] || v > best[i].value) { best[i] = { value: v, groups: best[j].groups.concat([r]) }; }
				}
			}
			best[parts.length].groups.forEach(function (r) {
				if (r.item) {
					[r, r.side].forEach(function (x) {
						if (!x) { return; }
						if (!x.item) { addMiss(x.miss || x.line || ''); return; }
						out.matched.push({ item: x.item, qty: x === r ? r.qty : clampQty(x.qty * r.qty), addons: x.addons, line: x.line, score: x.score, ignored: x.ignored, meal: x.meal, capped: x.capped });
					});
				} else if (r.zero) {
					out.zero.push(r.zero);
				} else if (r.invalid) {
					out.invalid.push(r.invalid);
				} else if (r.choice) {
					out.choices.push(r.choice);
				} else if (r.miss) {
					addMiss(r.miss);
				}
			});
		});
		return out;
	}

	/** { side: 2, drink: 1 } -> "2 sides and 1 drink". */
	function missingParts(need) {
		return ['side', 'drink'].filter(function (role) { return need[role]; }).map(function (role) {
			return need[role] + ' ' + role + (need[role] > 1 ? 's' : '');
		}).join(' and ');
	}

	/** 'side', 'drink' or '' for an item that comes with a meal. */
	function mealRole(item, data) {
		var found = allItems(data).filter(function (x) { return x.item === item; })[0];
		var type = found ? itemType(item, found.catName) : '';
		return { fries: 'side', side: 'side', drink: 'drink', coffee: 'drink' }[type] || '';
	}

	/**
	 * What each typed meal still misses: one side and one drink per meal,
	 * less the sides and drinks in the same order. Returns one entry per
	 * matched line: null, or { side: n, drink: n } for a meal. A match's
	 * `meal.side` / `meal.drink` are already chosen or skipped for it, and
	 * `forMeal` marks items a choice added (they belong to that meal only).
	 */
	function mealNeeds(matched, data) {
		var have = { side: 0, drink: 0 };
		matched.forEach(function (m) {
			var role = m.meal || m.forMeal ? '' : mealRole(m.item, data);
			if (role) { have[role] += m.qty; }
		});
		return matched.map(function (m) {
			if (!m.meal) { return null; }
			var need = {};
			['side', 'drink'].forEach(function (role) {
				var left = Math.max(0, m.qty - num(m.meal[role]));
				var used = Math.min(left, have[role]);
				have[role] -= used;
				need[role] = left - used;
			});
			return need;
		});
	}

	/**
	 * Standard meals for a main item, from the dataset's `meals` (added by the
	 * calculator shortcode from inc/page-catalog.json): [{ label, items }].
	 * Meals in the typed size come first.
	 */
	function mealOptions(item, data, size) {
		var m = data && data.meals;
		if (!m || (m.mains || []).indexOf(item.id) < 0) { return []; }
		var sets = (m.sets || []).map(function (s) {
			return { label: s.label, items: s.items.map(function (id) { return itemById(data, id); }) };
		}).filter(function (s) { return s.items.every(Boolean); });
		if (!size) { return sets; }
		var first = sets.filter(function (s) { return s.label.toLowerCase().indexOf(size + ' ') === 0; });
		return first.concat(sets.filter(function (s) { return first.indexOf(s) < 0; }));
	}

	/**
	 * Read a typed question or order ("2 cheeseburgers and a large fries").
	 * "and" splits items unless the joined words are clearly one item's
	 * name ("Egg and Cheese Biscuit").
	 */
	function parseQuestion(text, data) {
		return parseCart(questionToOrder(text), data);
	}

	/* Rough food type from item + category name, for cross-chain matching. */
	var TYPES = [
		['breakfast', /^6 .*\begg and cheese\b/],
		['mexican', /\b(double protein|queso|keto|fajita vegan|hot and sweet chicken) bowl\b|\bstreet style .*tacos\b/],
		['salad', /\bprotein bowl\b/],
		['sub', /^6 |footlong|protein pocket|italiano/],
		['dessert', /\b(cake|cookie|loaf)\b.*\bslice\b/],
		['pizza', /\b(pizza|slice)\b/],
		['dessert', /\b(banana split|buster parfait|cupfection)\b/],
		['chicken-sandwich', /\bsalad sandwich\b/],
		['salad', /\bsalad\b/],
		// Bakery items whose names would otherwise read as coffee, nuggets or other.
		['dessert', /\b(coffee roll|coffee cake|cruller|fritter|e?clair|(blueberry|chocolate chip|corn) muffin|macaroon|scone|muffie|pastry|chocolate croissant)\b/],
		['breakfast', /\bbagels?\b/],
		['drink', /\b(coke|coca|sprite|pepsi|tea|lemonade|soda|drink|coolatta|water|freeze|juice|mtn dew|mountain dew|dr pepper|fruit punch|fanta|mello yello|root beer|powerade|jarritos|baja blast|chocolate milk|low ?fat milk|^milk|organic white milk|beverages?|refresher|fresca|hot chocolate|smoothies?)\b/],
		['coffee', /\b(coffee|frozen java|latte|cappuccino|espresso|macchiato)\b/],
		['shake', /\b((milk)?shake|icedream|frosty|blizzard|mcflurry|sundae|cone|ice cream)\b/],
		// Steak tacos and burritos are Mexican, steak breakfast items breakfast.
		['breakfast', /\bbreakfast\b.*\bsteak\b|\bsteak and wake\b/],
		['mexican', /\b(taco|burrito|quesadilla|crunchwrap|chalupa|nachos)\b.*\bsteak\b|\bsteak (taco|burrito|quesadilla)\b/],
		['entree', /\b(orange chicken|beijing|kung pao|broccoli beef|shrimp|teriyaki|steak|mushroom chicken|string bean|honey sesame|pot pie|famous bowl|black pepper chicken|sweetfire|eggplant tofu|super greens entree)\b/],
		['dessert', /\b(cookie|pie|cake|brownie|cinnamon|churro|twists|turnover|donut|munchkin|cinnabon|empanada)\b/],
		['breakfast', /\b(mcmuffin|biscuit|croissant|wake up wrap|hash browns?|scramble|egg and cheese|egg cheese|sausage|breakfast|pancake|avocado toast)\b/],
		['chicken-sandwich', /\bstrip sandwich\b/],
		['nuggets', /\b(nugget|nuggets|mcnuggets|tenders?|strips?|minis|popcorn chicken|snacker|chicken fries)\b/],
		['fries', /\b(fries|fry|tots|onion rings)\b/],
		['wings', /\bwings?\b/],
		['chicken-piece', /\b(breast|thigh|drumstick)\b|^chicken leg\b/],
		// Pizza Hut Melts are folded pizza, not burgers.
		['other', /\b(lovers|parmesan|burger) melt\b/],
		['burger', /\b(burger|whopper|big mac|quarter pounder|mcdouble|baconator|daves|cheeseburger|hamburger|stackburger|bacon king|double stack|daily double)\b/],
		['chicken-sandwich', /\b(sandwich|mcchicken|mccrispy|snack wrap|royal crispy|cool wrap|twister|filet o fish)\b/],
		['mexican', /\b(taco|burrito|quesadilla|crunchwrap|gordita|nachos|chalupa)\b/],
		['other', /\b(chili )?(cheese )?dogs?\b/],
		['soup', /\b(soup|chili)\b/],
		// Panera's bowl and bread-bowl mac is a meal, the cup a side.
		['soup', /\bmac and cheese (bowl|bread bowl)$/],
		['side', /\b(peanuts|snackin|cheese curds|cheese stick|apple slices|apple crisps|chow fun|potstickers?|kale crunch|fruit cup|apple ?sauce|applesauce|rice|chow mein|greens|mashed|coleslaw|mac|beans|pintos|corn|potato|potatoes|bread|breadsticks?|spring rolls?|egg roll|rangoon|cornbread|baguette|chips|pretzel sticks|^banana|cajun gravy)\b/]
	];
	/* Chipotle is sold by ingredient, so its lines never stand in for a dish. */
	// Starbucks categories already say what an item is; names alone mislead
	// ("Iced Banana Bread Chai", "Ham & Swiss on Baguette").
	function starbucksType(n, cat) {
		if (/\b(coffee|espresso|tea|chai|matcha|refreshers|frappuccino|protein drinks|hot chocolate)\b/.test(cat)) {
			return /\b(chai|chaider|matcha|london fog|tea|refresher|drink|dream|lemonade|frappuccino|chocolate|milk|cr e?me)\b/.test(n) && !/\b(cold brew|espresso|mocha|coffee|latte|macchiato)\b/.test(n.replace(/\b(chai|matcha|london fog) latte\b/, '')) ? 'drink' : 'coffee';
		}
		if (/\b(spread|icing)\b/.test(n)) { return 'side'; }
		if (/^breakfast\b/.test(cat)) { return /\b(pull apart)\b/.test(n) ? 'dessert' : 'breakfast'; }
		if (/\bbakery\b/.test(cat)) { return 'dessert'; }
		return 'other';
	}

	function itemType(item, catName, brandSlug) {
		if (brandSlug === 'chipotle') { return 'ingredient'; }
		// QDOBA-style menus list build-your-own parts in their own categories.
		if (/^build your own\b/.test(normalizeName(catName))) { return 'ingredient'; }
		if (brandSlug === 'starbucks') { return starbucksType(normalizeName(item.name), normalizeName(catName)); }
		var n = normalizeName(item.name);
		var s = normalizeName(item.name + ' ' + (catName || ''));
		for (var i = 0; i < TYPES.length; i++) {
			if (TYPES[i][1].test(n)) { return TYPES[i][0]; }
		}
		for (var j = 0; j < TYPES.length; j++) {
			if (TYPES[j][1].test(s)) { return TYPES[j][0]; }
		}
		return 'other';
	}

	/**
	 * Best orders from one menu for a calorie budget: combinations of up to
	 * `maxItems` different items (no drinks unless allowed) within the
	 * budget that meet the protein floor and any carb / sodium caps, sorted
	 * by protein (then by fewer calories), or by protein per calorie with
	 * sort: 'density'. Returns up to `limit` orders whose main item differs.
	 */
	function bestOrders(data, opts) {
		opts = opts || {};
		var budget = num(opts.calories) || 600;
		var minProtein = num(opts.protein);
		var maxCarbs = isKnown(opts.maxCarbs) && opts.maxCarbs !== '' ? num(opts.maxCarbs) : Infinity;
		var maxSodium = isKnown(opts.maxSodium) && opts.maxSodium !== '' ? num(opts.maxSodium) : Infinity;
		var maxItems = Math.max(1, Math.min(3, num(opts.maxItems) || 3));
		var limit = num(opts.limit) || 3;
		var typeOf = {};
		var pool = allItems(data).filter(function (x) {
			var t = itemType(x.item, x.catName);
			if (t === 'ingredient' || (!opts.allowDrinks && (t === 'drink' || t === 'coffee'))) { return false; }
			if (/family|bucket/i.test(x.item.name)) { return false; }
			return isKnown(x.item.calories) && x.item.calories >= 60 && x.item.calories <= budget;
		}).map(function (x) { var it = x.item; typeOf[it.id] = itemType(it, x.catName); return it; });
		var results = [];
		function consider(combo) {
			// A burger + fries, not two sizes of nuggets: one item of each kind,
			// except kinds people do order several of (tacos, slices, pieces),
			// and never two sizes of the same product.
			var seen = {};
			var bases = {};
			for (var k = 0; k < combo.length; k++) {
				var ty = typeOf[combo[k].id];
				var base = tokens(combo[k].name).filter(function (t) { return SIZE_WORDS.indexOf(t) < 0 && !/^\d+$/.test(t) && t !== 'pc' && t !== 'ct'; }).join(' ');
				var repeat = k > 0 && combo[k] === combo[k - 1];
				if (!repeat && ((seen[ty] && MULTI_TYPES.indexOf(ty) < 0) || bases[base])) { return; }
				seen[ty] = true;
				bases[base] = true;
			}
			// Breakfast is a different menu (morning only): don't mix it with lunch mains.
			if (seen.breakfast && Object.keys(seen).some(function (t) { return t !== 'breakfast' && MAIN_TYPES.indexOf(t) >= 0; })) { return; }
			var t = computeTotals(combo.map(function (i) { return { item: i, addons: [], qty: 1 }; }));
			if (t.calories > budget || t.protein < minProtein || t.carbs > maxCarbs || t.sodium > maxSodium) { return; }
			results.push({ items: combo, totals: t });
		}
		// Kinds people order several of (tacos, slices) may repeat the same item.
		var again = function (i) { return MULTI_TYPES.indexOf(typeOf[pool[i].id]) >= 0 ? i : i + 1; };
		for (var a = 0; a < pool.length; a++) {
			consider([pool[a]]);
			if (maxItems < 2) { continue; }
			for (var b = again(a); b < pool.length; b++) {
				if (pool[a].calories + pool[b].calories > budget) { continue; }
				consider([pool[a], pool[b]]);
				if (maxItems < 3) { continue; }
				for (var c = again(b); c < pool.length; c++) {
					if (pool[a].calories + pool[b].calories + pool[c].calories > budget) { continue; }
					consider([pool[a], pool[b], pool[c]]);
				}
			}
		}
		var density = function (o) { return o.totals.calories > 0 ? o.totals.protein / o.totals.calories : 0; };
		results.sort(function (x, y) {
			if (opts.sort === 'density') {
				return (density(y) - density(x)) || (y.totals.protein - x.totals.protein);
			}
			return (y.totals.protein - x.totals.protein) || (x.totals.calories - y.totals.calories) || (x.items.length - y.items.length);
		});
		var picked = [];
		var mains = {};
		for (var r = 0; r < results.length && picked.length < limit; r++) {
			var main = results[r].items.reduce(function (p, q) { return q.calories > p.calories ? q : p; });
			if (mains[main.id]) { continue; }
			mains[main.id] = true;
			picked.push(results[r]);
		}
		return picked;
	}

	var api = {
		NUTRIENTS: NUTRIENTS,
		EXTRAS: EXTRAS,
		extraTotals: extraTotals,
		hasExtras: hasExtras,
		MAX_QTY: MAX_QTY,
		unitTotals: unitTotals,
		lineTotals: lineTotals,
		computeTotals: computeTotals,
		clampQty: clampQty,
		splitCount: splitCount,
		hasCaloriesOnlyAddons: hasCaloriesOnlyAddons,
		unavailableNutrients: unavailableNutrients,
		hasUnavailableValues: hasUnavailableValues,
		isKnown: isKnown,
		lineKey: lineKey,
		dealLines: dealLines,
		groupLines: groupLines,
		allItems: allItems,
		itemById: itemById,
		encodeOrder: encodeOrder,
		decodeOrder: decodeOrder,
		findSwap: findSwap,
		exerciseMinutes: exerciseMinutes,
		normalizeName: normalizeName,
		nameScore: nameScore,
		parseCart: parseCart,
		mealOptions: mealOptions,
		mealNeeds: mealNeeds,
		missingParts: missingParts,
		questionToOrder: questionToOrder,
		parseQuestion: parseQuestion,
		isRemoval: isRemoval,
		variantOf: variantOf,
		groupVariants: groupVariants,
		itemType: itemType,
		bestOrders: bestOrders
	};

	if (typeof module !== 'undefined' && module.exports) {
		module.exports = api;
	}
	if (typeof window !== 'undefined') {
		window.FFNCCalc = api;
	}
	if (typeof document === 'undefined') {
		return;
	}

	/* ------------------------------------------------------------------
	 * DOM helpers
	 * ---------------------------------------------------------------- */
	function escapeHtml(str) {
		return String(str === undefined || str === null ? '' : str)
			.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
	}
	/* A short example order from this menu for the placeholder text. */
	function orderExample(data) {
		var groups = [];
		(data.categories || []).forEach(function (c) { groups = groups.concat(groupVariants(c.items).map(function (g) { return { g: g, cat: c }; })); });
		var main = groups.filter(function (x) { return x.g.items.length === 1; })[0];
		var sized = groups.filter(function (x) { return x.g.items.length > 1; })[0];
		var parts = [];
		if (main) { parts.push('2 ' + main.g.items[0].name); }
		if (sized) {
			var i = Math.min(sized.g.items.length - 1, Math.max(0, sized.g.labels.map(function (l) { return l.toLowerCase(); }).indexOf('large')));
			var lab = sized.g.labels[i];
			parts.push(/^\d/.test(lab) ? lab.replace(/\s*(pc|ct|count|pieces?)$/i, '') + ' ' + sized.g.base : lab.toLowerCase() + ' ' + sized.g.base);
		}
		return parts.join(' and ') || 'Type the items you ordered';
	}
	function slugify(str) {
		return String(str).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
	}
	function fmt(n) {
		n = round1(num(n));
		return n.toLocaleString('en-US', { maximumFractionDigits: 1 });
	}
	/** "2026-09-25" -> "Sep 25, 2026" (falls back to the raw string). */
	function humanDate(ymd) {
		var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
		if (!m) { return String(ymd || ''); }
		var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
		return months[Number(m[2]) - 1] + ' ' + Number(m[3]) + ', ' + m[1];
	}
	/** Formatted value + unit, or an em dash when the value is not published. */
	function fmtU(v, unit) {
		return isKnown(v) ? fmt(v) + unit : '\u2014';
	}
	var LABELS = { calories: 'calories', protein: 'protein', carbs: 'carbohydrates', fat: 'fat', sodium: 'sodium' };
	var UNITS = { calories: '', protein: 'g', carbs: 'g', fat: 'g', sodium: 'mg' };
	var EXTRA_LABELS = { sat_fat: 'Sat. fat', sugar: 'Sugar', fiber: 'Fiber' };
	/** Extra-nutrient total as text: "12g", "12g+" (minimum) or an em dash. */
	function fmtExtra(o) {
		if (!o.known) { return '\u2014'; }
		return fmt(o.total) + 'g' + (o.missing.length ? '+' : '');
	}
	/** One plain-language sentence naming what each incomplete total excludes. */
	function describeUnavailable(u) {
		var parts = [];
		NUTRIENTS.forEach(function (k) {
			if (u[k].length) { parts.push(LABELS[k] + ' for ' + u[k].join(', ')); }
		});
		if (!parts.length) { return ''; }
		return 'Totals marked + are minimums: the official source does not publish ' + parts.join('; ') + ', so those values are not counted (they are not assumed to be zero).';
	}

	// Page helpers for the homepage meal builder (home-calc.js).
	api.ui = {
		askPanel: askPanel,
		orderExample: orderExample,
		fmt: fmt,
		humanDate: humanDate,
		describeUnavailable: describeUnavailable,
		addonSources: addonSources
	};

	/* ------------------------------------------------------------------
	 * Boot
	 * ---------------------------------------------------------------- */
	function init() {
		var mounts = document.querySelectorAll('.ffnc-calculator[data-brand]');
		Array.prototype.forEach.call(mounts, function (mount) {
			if (mount.getAttribute('data-ffnc-booted')) { return; }
			mount.setAttribute('data-ffnc-booted', '1');
			var brand = mount.getAttribute('data-brand');
			var inline = mount.querySelector('script.ffnc-calc-data');
			if (inline) {
				try {
					renderCalculator(mount, JSON.parse(inline.textContent));
					return;
				} catch (e) {
					if (window.console) { console.error(e); }
				}
			}
			var base = (window.ffncCalcConfig && window.ffncCalcConfig.dataUrl) || '/wp-content/themes/fastfood-nutrition/assets/data/';
			fetch(base + encodeURIComponent(brand) + '.json', { credentials: 'omit' })
				.then(function (res) {
					if (!res.ok) { throw new Error('Nutrition data not found for ' + brand); }
					return res.json();
				})
				.then(function (data) { renderCalculator(mount, data); })
				.catch(function (err) {
					mount.innerHTML = '<p class="ffnc-calc-error" role="alert">Sorry — this calculator could not load its menu data right now. Please refresh the page. The full nutrition table further down this page still works.</p>';
					mount.classList.add('ffnc-calc-ready');
					if (window.console) { console.error(err); }
				});
		});
	}

	/**
	 * "Type your order": reads the text in o.input, shows what was counted, what
	 * still needs a choice and what was not found in o.result, and hands the
	 * lines to o.onAdd(matched). Shared by the brand calculators and the
	 * homepage meal builder (home-calc.js), so both read an order the same way.
	 *
	 * o: { data, brandName, example, input, result, button, addLabel, menuHint,
	 *      autoAdd (skip the "Add" step when nothing is left to ask), onAdd }
	 */
	function askPanel(o) {
		var data = o.data;
		var brandName = o.brandName;
		var menuHint = o.menuHint;
		var askInput = o.input;
		var askResult = o.result;
		function runAsk() {
			askResult.innerHTML = '';
			if (!askInput.value.trim()) { return; }
			var res = parseQuestion(askInput.value, data);
			if (!addIfDone(res)) { showAsk(res); }
		}
		/** Opt-in: an order read in full, with nothing left to ask or report, is added straight away. */
		function addIfDone(res) {
			if (!o.autoAdd || !res.matched.length || res.choices.length || res.zero.length || res.invalid.length ||
				res.unmatched.length || res.suggestions.length) { return false; }
			if (res.matched.some(function (m) { return m.ignored.length || m.capped; })) { return false; }
			if (mealNeeds(res.matched, data).some(function (n) { return n && n.side + n.drink > 0; })) { return false; }
			finish(res);
			return true;
		}
		function finish(res) {
			askResult.innerHTML = '';
			askInput.value = '';
			o.onAdd(res.matched);
		}
		function askButton(text, onClick) {
			var b = document.createElement('button');
			b.type = 'button';
			b.className = 'ffnc-btn ffnc-share ffnc-ask-choice';
			b.textContent = text;
			b.addEventListener('click', onClick);
			return b;
		}
		/** Show what was read, what still needs a choice and what was not counted. */
		function showAsk(res) {
			askResult.innerHTML = '';
			function para(cls, text) {
				var p = document.createElement('p');
				p.className = cls;
				p.textContent = text;
				askResult.appendChild(p);
				return p;
			}
			function choices(title, buttons) {
				var box = document.createElement('div');
				box.className = 'ffnc-ask-choices';
				box.setAttribute('role', 'group');
				box.setAttribute('aria-label', title);
				var t = document.createElement('p');
				t.className = 'ffnc-ask-question';
				t.textContent = title;
				box.appendChild(t);
				buttons.forEach(function (b) { box.appendChild(b); });
				askResult.appendChild(box);
			}
			function again() {
				if (addIfDone(res)) { return; }
				showAsk(res);
				var next = askResult.querySelector('.ffnc-ask-choice, .ffnc-ask-add');
				if (next) { next.focus({ preventScroll: true }); }
			}
			function pushItem(item, qty, addons, ignored, forMeal) {
				res.matched.push({ forMeal: !!forMeal, item: item, qty: qty, addons: addons || [], line: item.name, score: 1, ignored: ignored || [], meal: null, capped: false });
			}

			// A typed meal is complete only with a side and a drink for each one.
			var needs = mealNeeds(res.matched, data);
			// "fries" without a size is asked for below, so do not ask for that side twice.
			var asked = { side: 0, drink: 0 };
			res.suggestions.forEach(function (s) {
				var role = mealRole(s.items[0], data);
				if (role) { asked[role] += s.qty; }
			});

			if (!res.matched.length && !res.choices.length && !res.zero.length && !res.invalid.length && !res.suggestions.length) {
				para('ffnc-ask-none', 'Not on this ' + brandName + ' menu: ' + (res.unmatched.join(', ') || askInput.value.trim()) + '. Try item names ' + menuHint + ', e.g. "' + o.example + '".');
				return;
			}
			var lines = res.matched.map(function (m) { return { item: m.item, addons: m.addons, qty: m.qty }; });
			var open = needs.some(function (n) { return n && n.side + n.drink > 0; }) || res.choices.length > 0 || res.invalid.length > 0;
			var changed = res.matched.some(function (m) { return m.ignored.length; });
			if (lines.length) {
				var t = computeTotals(lines);
				var sum = document.createElement('p');
				sum.className = 'ffnc-ask-total';
				sum.innerHTML = (open || res.unmatched.length ? 'Partial total: ' : (changed ? 'Standard recipe total: ' : '')) +
					'<strong>' + fmt(t.calories) + ' calories</strong> \u00b7 ' + fmt(t.protein) + 'g protein \u00b7 ' +
					fmt(t.carbs) + 'g carbs \u00b7 ' + fmt(t.fat) + 'g fat \u00b7 ' + fmt(t.sodium) + 'mg sodium' +
					(hasUnavailableValues(lines) ? ' <span class="ffnc-ask-min">(some values not published, totals are a minimum)</span>' : '');
				askResult.appendChild(sum);
				var ul = document.createElement('ul');
				ul.className = 'ffnc-paste-list';
				res.matched.forEach(function (m, i) {
					var li = document.createElement('li');
					li.textContent = (m.qty > 1 ? m.qty + ' \u00d7 ' : '') + m.item.name + (m.addons.length ? ' (' + m.addons.map(function (a) { return a.name; }).join(', ') + ')' : '') +
						': ' + fmt(lineTotals(lines[i]).calories) + ' cal';
					var notes = [];
					if (m.ignored.length) { notes.push('Not applied: ' + m.ignored.join(', ') + '.'); }
					if (m.capped) { notes.push('Limited to ' + MAX_QTY + ', the most one line can hold.'); }
					if (notes.length) {
						var n = document.createElement('span');
						n.className = 'ffnc-ask-note';
						n.textContent = ' ' + notes.join(' ');
						li.appendChild(n);
					}
					ul.appendChild(li);
				});
				askResult.appendChild(ul);
				var how = addonSources(lines);
				if (how) { para('ffnc-paste-miss', how); }
			}

			res.matched.forEach(function (m, i) {
				var need = needs[i];
				if (!need || need.side + need.drink === 0) { return; }
				var many = (m.qty > 1 ? m.qty + ' \u00d7 ' : '') + m.item.name;
				var base = lineTotals(lines[i]).calories;
				var opts = mealOptions(m.item, data, m.meal.size);
				var ask = {};
				['side', 'drink'].forEach(function (role) {
					var pending = Math.min(need[role], asked[role]);
					asked[role] -= pending;
					ask[role] = need[role] - pending;
				});
				var skip = function (role) { m.meal[role] = num(m.meal[role]) + ask[role]; };
				if (!opts.length) {
					if (ask.side + ask.drink === 0) { return; }
					choices(m.item.name + ' meal: still missing ' + missingParts(ask) + '. Add what you ordered ' + menuHint + '.', [
						askButton('Leave it out', function () { skip('side'); skip('drink'); again(); })
					]);
					return;
				}
				if (ask.side === m.qty && ask.drink === m.qty) {
					choices('Which meal? Only the ' + m.item.name + ' is counted so far.', opts.map(function (o) {
						var cal = o.items.reduce(function (c, it) { return c + num(it.calories) * m.qty; }, base);
						return askButton('With ' + o.label + ': ' + fmt(cal) + ' cal', function () {
							m.meal = null;
							o.items.forEach(function (it) { pushItem(it, m.qty, [], [], true); });
							again();
						});
					}).concat([askButton('Just ' + many + ': ' + fmt(base) + ' cal', function () { m.meal = null; again(); })]));
					return;
				}
				// Part of the meal was typed: ask only for the rest.
				['side', 'drink'].forEach(function (role) {
					var n = ask[role];
					if (!n) { return; }
					var items = [];
					opts.forEach(function (o) {
						o.items.forEach(function (it) { if (items.indexOf(it) < 0 && mealRole(it, data) === role) { items.push(it); } });
					});
					choices(m.item.name + ' meal: which ' + role + '? ' + n + ' still missing.', items.map(function (it) {
						return askButton((n > 1 ? n + ' \u00d7 ' : '') + it.name + ': +' + fmt(num(it.calories) * n) + ' cal', function () {
							skip(role);
							pushItem(it, n, [], [], true);
							again();
						});
					}).concat([askButton(role === 'side' ? 'No side' : 'Water, a zero-calorie drink or no drink', function () { skip(role); again(); })]));
				});
			});
			res.choices.forEach(function (c) {
				choices('You typed ' + c.typed + ' \u00d7 ' + c.item.name + '. Menu items are counted whole. How many?', c.options.map(function (n) {
					return askButton(n + ' \u00d7 ' + c.item.name + ': ' + fmt(lineTotals({ item: c.item, addons: c.addons, qty: n }).calories) + ' cal', function () {
						res.choices.splice(res.choices.indexOf(c), 1);
						pushItem(c.item, n, c.addons, c.ignored);
						again();
					});
				}));
			});
			if (res.zero.length) {
				para('ffnc-paste-miss', 'Not added (quantity 0): ' + res.zero.map(function (z) { return z.item.name; }).join(', ') + '.');
			}
			if (res.invalid.length) {
				para('ffnc-ask-question', 'Invalid quantity, not added: ' + res.invalid.join(', ') + '. Type 1 or more.');
			}
			if (res.unmatched.length) {
				para('ffnc-paste-miss', 'Not counted (not found on this menu): ' + res.unmatched.join(', ') + '.');
			}
			res.suggestions.forEach(function (s) {
				choices('For "' + s.line + '", this menu has:', s.items.map(function (it) {
					return askButton((s.qty > 1 ? s.qty + ' \u00d7 ' : '') + it.name + ': ' + fmt(num(it.calories) * s.qty) + ' cal', function () {
						res.suggestions.splice(res.suggestions.indexOf(s), 1);
						res.unmatched.splice(res.unmatched.indexOf(s.line), 1);
						pushItem(it, s.qty);
						again();
					});
				}));
			});
			if (!lines.length) { return; }
			var add = document.createElement('button');
			add.type = 'button';
			add.className = 'ffnc-btn ffnc-share ffnc-ask-add';
			add.textContent = open || res.unmatched.length ? 'Add the counted items to my order' : o.addLabel;
			add.addEventListener('click', function () { finish(res); });
			askResult.appendChild(add);
		}
		o.button.addEventListener('click', runAsk);
		askInput.addEventListener('keydown', function (ev) {
			if (ev.key === 'Enter' && !ev.shiftKey && !ev.defaultPrevented) { ev.preventDefault(); runAsk(); }
		});
	}

	function renderCalculator(mount, data) {
		var state = { order: [], activeCategory: data.categories[0] ? data.categories[0].id : null };
		var meta = data.meta || {};
		var DEALS_TAB = '__deals';
		var dealsMeta = data.deals_meta || {};
		var showExtras = hasExtras(data);
		var deals = (data.deals || []).map(function (d) {
			return { deal: d, lines: dealLines(d, data) };
		}).filter(function (d) { return d.lines; });

		var brandSlug      = mount.getAttribute('data-brand') || data.slug || 'brand';
		var brandName      = mount.getAttribute('data-brand-name') || data.brand || '';
		var brandColor     = mount.getAttribute('data-brand-color') || '#1d5fd6';
		var brandColorDark = mount.getAttribute('data-brand-color-dark') || brandColor;
		var brandAbbr      = mount.getAttribute('data-brand-abbr') || (brandName ? brandName.charAt(0) : '?');
		var hubUrl         = mount.getAttribute('data-hub-url') || '/calculators/';
		var siteName       = mount.getAttribute('data-site-name') || 'Fast Food Nutrition Calculators';

		mount.innerHTML = '';
		mount.classList.add('ffnc-calc-ready');

		/* ---- Toolbar ---- */
		var toolbar = document.createElement('div');
		toolbar.className = 'ffnc-calc-toolbar';
		toolbar.innerHTML =
			'<a class="ffnc-calc-back" href="' + escapeHtml(hubUrl) + '">' +
			'  <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12.7 4.3a1 1 0 0 1 0 1.4L8.4 10l4.3 4.3a1 1 0 1 1-1.4 1.4l-5-5a1 1 0 0 1 0-1.4l5-5a1 1 0 0 1 1.4 0z"/></svg>' +
			'  <span>All calculators</span>' +
			'</a>' +
			'<div class="ffnc-calc-toolbar-title">' +
			'  <span class="ffnc-brand-badge ffnc-brand-badge-sm" style="--ffnc-brand-color:' + escapeHtml(brandColor) + ';--ffnc-brand-color-dark:' + escapeHtml(brandColorDark) + '" aria-hidden="true"><span class="ffnc-brand-badge-text">' + escapeHtml(brandAbbr) + '</span></span>' +
			'  <span class="ffnc-calc-toolbar-name">' + escapeHtml(brandName) + ' Calculator</span>' +
			'</div>' +
			'<div class="ffnc-calc-toolbar-actions">' +
			'  <button type="button" class="ffnc-theme-toggle" data-ffnc-theme-toggle aria-label="Toggle dark mode">' +
			'    <svg class="ffnc-icon-sun" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12 4.5a1 1 0 0 1-1-1v-1a1 1 0 1 1 2 0v1a1 1 0 0 1-1 1zm0 15a1 1 0 0 1 1 1v1a1 1 0 1 1-2 0v-1a1 1 0 0 1 1-1zm9-8.5a1 1 0 0 1-1 1h-1a1 1 0 1 1 0-2h1a1 1 0 0 1 1 1zM5 12a1 1 0 0 1-1 1H3a1 1 0 1 1 0-2h1a1 1 0 0 1 1 1zm12.36-6.36a1 1 0 0 1 0 1.41l-.71.71a1 1 0 1 1-1.41-1.41l.71-.71a1 1 0 0 1 1.41 0zM8.76 17.66a1 1 0 0 1 0 1.41l-.71.71a1 1 0 1 1-1.41-1.41l.71-.71a1 1 0 0 1 1.41 0zm9.19 1.41a1 1 0 0 1-1.41 0l-.71-.71a1 1 0 1 1 1.41-1.41l.71.71a1 1 0 0 1 0 1.41zM7.34 6.76a1 1 0 0 1-1.41 0l-.71-.71a1 1 0 0 1 1.41-1.41l.71.71a1 1 0 0 1 0 1.41zM12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10z"/></svg>' +
			'    <svg class="ffnc-icon-moon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M20.7 14.9A8.8 8.8 0 0 1 9.1 3.3a.9.9 0 0 0-1.1-1.2A10.5 10.5 0 1 0 21.9 16a.9.9 0 0 0-1.2-1.1z"/></svg>' +
			'  </button>' +
			'  <span class="ffnc-calc-total-pill"><strong data-toolbar-total>0</strong> cal</span>' +
			'</div>';
		mount.appendChild(toolbar);

		/* Market / data-status line — visible, honest, links to the source box. */
		if (meta.market_label || meta.status) {
			var metaLine = document.createElement('p');
			metaLine.className = 'ffnc-calc-meta';
			var statusText = (meta.status === 'verified' && meta.last_reviewed)
				? 'Verified against official data \u00b7 ' + escapeHtml(humanDate(meta.last_reviewed))
				: 'Pending \u00b7 reference values, not yet verified against official data';
			metaLine.innerHTML =
				(meta.market_label ? '<span>' + escapeHtml(meta.market_label) + ' menu</span>' : '') +
				'<span>' + statusText + '</span>' +
				'<a href="#ffnc-data-source">Data source &amp; review status</a>';
			mount.appendChild(metaLine);
		}

		/* "Type your order": one box, plain words, instant total. */
		var exampleOrder = orderExample(data);
		var askBox = document.createElement('div');
		askBox.className = 'ffnc-ask';
		askBox.innerHTML =
			'<label class="ffnc-ask-label" for="ffnc-ask-' + escapeHtml(brandSlug) + '">Type your ' + escapeHtml(brandName) + ' order</label>' +
			'<p class="ffnc-ask-hint">Write it the way you would say it, or paste a cart or receipt. Sizes and counts work: "large", "10 pc", "3 slices".</p>' +
			'<div class="ffnc-ask-row">' +
			'  <textarea id="ffnc-ask-' + escapeHtml(brandSlug) + '" rows="2" placeholder="' + escapeHtml(exampleOrder) + '"></textarea>' +
			'  <button type="button" class="ffnc-btn ffnc-btn-solid ffnc-ask-go">Calculate</button>' +
			'</div>' +
			'<div class="ffnc-ask-result" aria-live="polite"></div>';
		mount.appendChild(askBox);

		var layout = document.createElement('div');
		layout.className = 'ffnc-calc-layout';

		/* ---- Left: category buttons ---- */
		var catSidebar = document.createElement('nav');
		catSidebar.className = 'ffnc-calc-categories';
		catSidebar.setAttribute('aria-label', brandName + ' menu categories');
		var catHeading = document.createElement('p');
		catHeading.className = 'ffnc-calc-categories-heading';
		catHeading.textContent = 'Categories';
		catSidebar.appendChild(catHeading);

		var catList = document.createElement('div');
		catList.className = 'ffnc-calc-category-list';
		var tabs = data.categories.slice();
		if (deals.length) {
			tabs.unshift({ id: DEALS_TAB, name: 'Deals & Combos' });
		}
		tabs.forEach(function (cat) {
			var tab = document.createElement('button');
			tab.type = 'button';
			tab.className = 'ffnc-calc-tab';
			tab.textContent = cat.name;
			tab.dataset.cat = cat.id;
			tab.setAttribute('aria-controls', 'ffnc-items-' + brandSlug);
			tab.addEventListener('click', function () {
				state.activeCategory = cat.id;
				renderItems();
				updateTabs();
			});
			catList.appendChild(tab);
		});
		catSidebar.appendChild(catList);

		/* ---- Middle: items ---- */
		var main = document.createElement('div');
		main.className = 'ffnc-calc-main';
		var itemsWrap = document.createElement('div');
		itemsWrap.className = 'ffnc-calc-items';
		itemsWrap.id = 'ffnc-items-' + brandSlug;
		itemsWrap.setAttribute('aria-live', 'off');
		main.appendChild(itemsWrap);

		/* ---- Right: order summary ---- */
		var sidebar = document.createElement('aside');
		sidebar.className = 'ffnc-calc-sidebar';
		sidebar.id = 'ffnc-order-' + brandSlug;
		sidebar.setAttribute('aria-label', 'Your order');
		sidebar.tabIndex = -1;
		sidebar.innerHTML =
			'<p class="ffnc-calc-sidebar-title"><span>Your Order</span><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M7 4h-2a1 1 0 1 0 0 2h1.22l1.7 8.53A2 2 0 0 0 9.87 16h7.26a2 2 0 0 0 1.95-1.55l1.34-6A1 1 0 0 0 19.46 7H7.42l-.2-1A2 2 0 0 0 7 4zM9 20a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm8 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z"/></svg></p>' +
			'<ul class="ffnc-order-list"></ul>' +
			'<p class="ffnc-order-empty">No items selected. Tap <strong>Add</strong> on any menu item.</p>' +
			'<div class="ffnc-order-totals" hidden>' +
			'  <p class="ffnc-order-totals-label">Calculated total for this order</p>' +
			'  <div class="ffnc-total-row ffnc-total-cal"><span>Calories</span><strong data-total="calories">0</strong></div>' +
			'  <div class="ffnc-total-row"><span>Protein</span><strong data-total="protein">0g</strong></div>' +
			'  <div class="ffnc-total-row"><span>Carbs</span><strong data-total="carbs">0g</strong></div>' +
			'  <div class="ffnc-total-row"><span>Fat</span><strong data-total="fat">0g</strong></div>' +
			'  <div class="ffnc-total-row"><span>Sodium</span><strong data-total="sodium">0mg</strong></div>' +
			(showExtras ? EXTRAS.map(function (k) {
				return '  <div class="ffnc-total-row ffnc-total-extra"><span>' + EXTRA_LABELS[k] + '</span><strong data-extra="' + k + '">0g</strong></div>';
			}).join('') : '') +
			'  <p class="ffnc-order-addon-note" hidden></p>' +
			'</div>' +
			'<div class="ffnc-order-tools" hidden>' +
			'  <div class="ffnc-tool-row"><label>Sharing? Split between <input type="number" class="ffnc-split" min="1" max="20" value="1" inputmode="numeric"> people</label><p class="ffnc-split-out" hidden></p></div>' +
			'  <div class="ffnc-tool-row"><label>Paid $<input type="number" class="ffnc-price" min="0" step="0.01" inputmode="decimal" placeholder="0.00"></label><p class="ffnc-price-out" hidden></p></div>' +
			'  <div class="ffnc-tool-row"><label>Burn it off at <select class="ffnc-weight"><option value="125">125 lb</option><option value="155" selected>155 lb</option><option value="185">185 lb</option></select></label><p class="ffnc-burn-out"></p></div>' +
			'  <button type="button" class="ffnc-btn ffnc-share">Copy link to this order</button>' +
			'</div>' +
			'<div class="ffnc-order-actions">' +
			'  <button type="button" class="ffnc-btn ffnc-btn-ghost ffnc-order-clear" hidden>Clear order</button>' +
			'  <button type="button" class="ffnc-btn ffnc-btn-ghost ffnc-order-export" hidden>' +
			'    <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M10 3a1 1 0 0 1 1 1v7.59l2.3-2.3a1 1 0 1 1 1.4 1.42l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 1 1 1.4-1.42l2.3 2.3V4a1 1 0 0 1 1-1zM4 15a1 1 0 0 1 1 1v1h10v-1a1 1 0 1 1 2 0v1a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-1a1 1 0 0 1 1-1z"/></svg>' +
			'    <span>Export Report</span>' +
			'  </button>' +
			'</div>';

		layout.appendChild(catSidebar);
		layout.appendChild(main);
		layout.appendChild(sidebar);
		mount.appendChild(layout);

		/* Screen-reader status for add/remove/quantity changes. */
		var live = document.createElement('p');
		live.className = 'screen-reader-text';
		live.setAttribute('role', 'status');
		live.setAttribute('aria-live', 'polite');
		mount.appendChild(live);

		/* Mobile bottom bar: on small screens the order summary sits below
		   the menu, so show the running total + a jump link. */
		var mobileBar = document.createElement('div');
		mobileBar.className = 'ffnc-calc-mobilebar';
		mobileBar.hidden = true;
		mobileBar.innerHTML = '<span><strong data-mobile-total>0</strong> cal · <span data-mobile-count>0</span> item(s)</span>' +
			'<button type="button" class="ffnc-btn ffnc-btn-primary ffnc-calc-mobilebar-btn">View order</button>';
		mount.appendChild(mobileBar);
		/* Hide the bar while the order summary itself is on screen, so it
		   never covers the summary's own buttons. */
		var sidebarVisible = false;
		if ('IntersectionObserver' in window) {
			new IntersectionObserver(function (entries) {
				sidebarVisible = entries[0].isIntersecting;
				mobileBar.classList.toggle('is-covered', sidebarVisible);
			}, { threshold: 0.05 }).observe(sidebar);
		}
		mobileBar.querySelector('button').addEventListener('click', function () {
			sidebar.scrollIntoView({ behavior: 'smooth', block: 'start' });
			sidebar.focus({ preventScroll: true });
		});

		if (data.note) {
			var note = document.createElement('p');
			note.className = 'ffnc-calc-note';
			note.textContent = data.note;
			mount.appendChild(note);
		}

		var toolbarTotalEl = toolbar.querySelector('[data-toolbar-total]');
		var orderListEl = sidebar.querySelector('.ffnc-order-list');
		var orderEmptyEl = sidebar.querySelector('.ffnc-order-empty');
		var orderTotalsEl = sidebar.querySelector('.ffnc-order-totals');
		var addonNoteEl = sidebar.querySelector('.ffnc-order-addon-note');
		var clearBtn = sidebar.querySelector('.ffnc-order-clear');
		var exportBtn = sidebar.querySelector('.ffnc-order-export');

		var toolsEl = sidebar.querySelector('.ffnc-order-tools');
		var splitIn = sidebar.querySelector('.ffnc-split');
		var splitOut = sidebar.querySelector('.ffnc-split-out');
		var priceIn = sidebar.querySelector('.ffnc-price');
		var priceOut = sidebar.querySelector('.ffnc-price-out');
		var weightIn = sidebar.querySelector('.ffnc-weight');
		var burnOut = sidebar.querySelector('.ffnc-burn-out');
		var shareBtn = sidebar.querySelector('.ffnc-share');
		var askInput = askBox.querySelector('textarea');
		var askResult = askBox.querySelector('.ffnc-ask-result');
		[splitIn, priceIn, weightIn].forEach(function (el) {
			el.addEventListener('input', renderTools);
			el.addEventListener('change', renderTools);
		});
		shareBtn.addEventListener('click', function () {
			var url = window.location.href.split('#')[0].split('?')[0] + '?o=' + encodeURIComponent(encodeOrder(state.order));
			var done = function () { shareBtn.textContent = 'Link copied'; announce('Link to this order copied.'); setTimeout(function () { shareBtn.textContent = 'Copy link to this order'; }, 2500); };
			if (navigator.clipboard && navigator.clipboard.writeText) {
				navigator.clipboard.writeText(url).then(done, function () { window.prompt('Copy this link:', url); });
			} else {
				window.prompt('Copy this link:', url);
			}
		});
		askPanel({
			data: data,
			brandName: brandName,
			example: exampleOrder,
			input: askInput,
			result: askResult,
			button: askBox.querySelector('.ffnc-ask-go'),
			addLabel: 'Add to my order (change sizes, remove cheese)',
			menuHint: 'from the menu below',
			onAdd: function (matched) {
				matched.forEach(function (m) { addLine(m.item, m.addons, m.qty); });
				renderOrder();
				announce('Added ' + matched.length + ' item(s). Order total ' + fmt(computeTotals(state.order).calories) + ' calories.');
			}
		});

		function addLine(item, addons, qty) {
			var key = lineKey(item, addons);
			var existing = null;
			state.order.forEach(function (e) { if (e.key === key) { existing = e; } });
			if (existing) {
				existing.qty = clampQty(existing.qty + qty);
			} else {
				state.order.push({ key: key, item: item, addons: addons, qty: clampQty(qty) });
			}
		}

		function renderTools() {
			var empty = !state.order.length;
			toolsEl.hidden = empty;
			if (empty) { return; }
			var t = computeTotals(state.order);
			var n = splitCount(splitIn.value);
			// Show the number the maths uses (the box allows 1 to 20 people).
			if (splitIn.value !== '' && splitIn.value !== String(n)) { splitIn.value = n; }
			splitOut.hidden = n < 2;
			if (n > 1) {
				splitOut.textContent = 'Each person: ' + fmt(t.calories / n) + ' cal, ' + fmt(t.protein / n) + 'g protein, ' +
					fmt(t.carbs / n) + 'g carbs, ' + fmt(t.fat / n) + 'g fat, ' + fmt(t.sodium / n) + 'mg sodium.';
			}
			var price = num(priceIn.value);
			priceOut.hidden = !(price > 0);
			if (price > 0) {
				priceOut.textContent = fmt(t.protein / price) + 'g protein and ' + fmt(t.calories / price) + ' calories per $1.';
			}
			var mins = exerciseMinutes(t.calories, weightIn.value);
			burnOut.textContent = 'About ' + fmt(mins.walk) + ' min walking (3.5 mph), ' + fmt(mins.run) + ' min running (5 mph) or ' +
				fmt(mins.bike) + ' min cycling (12\u201314 mph). Source: Harvard Health.';
		}

		clearBtn.addEventListener('click', function () {
			state.order = [];
			// A preset link (?o=… or ?deal=…) would load the old order again on
			// reload, so drop it once the order is cleared.
			try {
				var u = new URL(window.location.href);
				if (u.searchParams.has('o') || u.searchParams.has('deal')) {
					u.searchParams.delete('o');
					u.searchParams.delete('deal');
					window.history.replaceState(null, '', u.pathname + (u.search || '') + u.hash);
				}
			} catch (e) { /* old browser: leave the URL */ }
			renderOrder();
			announce('Order cleared.');
		});
		exportBtn.addEventListener('click', exportReport);

		function announce(msg) {
			live.textContent = '';
			window.setTimeout(function () { live.textContent = msg; }, 30);
		}

		function updateTabs() {
			Array.prototype.forEach.call(catList.querySelectorAll('.ffnc-calc-tab'), function (t) {
				var active = t.dataset.cat === state.activeCategory;
				t.classList.toggle('is-active', active);
				t.setAttribute('aria-pressed', active ? 'true' : 'false');
			});
		}

		function findCategory(id) {
			for (var i = 0; i < data.categories.length; i++) {
				if (data.categories[i].id === id) { return data.categories[i]; }
			}
			return data.categories[0];
		}

		function renderDeals() {
			itemsWrap.innerHTML = '';
			var heading = document.createElement('p');
			heading.className = 'ffnc-calc-category-heading';
			heading.textContent = brandName + ' Deals & Combos';
			itemsWrap.appendChild(heading);

			var intro = document.createElement('p');
			intro.className = 'ffnc-deals-note';
			intro.innerHTML = escapeHtml(dealsMeta.note || '') +
				(dealsMeta.checked ? ' Deal contents checked ' + escapeHtml(humanDate(dealsMeta.checked)) + '.' : '') +
				(dealsMeta.source_url ? ' <a href="' + escapeHtml(dealsMeta.source_url) + '" target="_blank" rel="noopener nofollow">' + escapeHtml(dealsMeta.source_name || 'Source') + '</a>' : '');
			itemsWrap.appendChild(intro);

			deals.forEach(function (d) {
				var t = computeTotals(d.lines);
				var card = document.createElement('div');
				card.className = 'ffnc-item-card ffnc-deal-card';
				card.id = 'ffnc-deal-' + brandSlug + '-' + slugify(d.deal.id);

				var info = document.createElement('div');
				info.className = 'ffnc-item-info';
				info.innerHTML =
					'<p class="ffnc-item-name">' + escapeHtml(d.deal.name) + '</p>' +
					'<p class="ffnc-deal-includes">' + escapeHtml(d.deal.includes || d.lines.map(function (l) { return (l.qty > 1 ? l.qty + ' \u00d7 ' : '') + l.item.name; }).join(', ')) + '</p>' +
					'<div class="ffnc-item-pills">' +
					'  <span class="ffnc-pill ffnc-pill-cal">' + fmt(t.calories) + ' cal</span>' +
					'  <span class="ffnc-pill"><abbr title="Protein">P</abbr> ' + fmt(t.protein) + 'g</span>' +
					'  <span class="ffnc-pill"><abbr title="Carbohydrates">C</abbr> ' + fmt(t.carbs) + 'g</span>' +
					'  <span class="ffnc-pill"><abbr title="Fat">F</abbr> ' + fmt(t.fat) + 'g</span>' +
					'  <span class="ffnc-pill">' + fmt(t.sodium) + 'mg sodium</span>' +
					'</div>';

				var addBtn = document.createElement('button');
				addBtn.type = 'button';
				addBtn.className = 'ffnc-btn ffnc-btn-add';
				addBtn.setAttribute('aria-label', 'Add ' + d.deal.name + ' to order');
				addBtn.innerHTML = '<svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M10 4a1 1 0 0 1 1 1v4h4a1 1 0 1 1 0 2h-4v4a1 1 0 1 1-2 0v-4H5a1 1 0 1 1 0-2h4V5a1 1 0 0 1 1-1z"/></svg><span>Add deal</span>';
				addBtn.addEventListener('click', function () { addDeal(d); });

				var top = document.createElement('div');
				top.className = 'ffnc-item-top';
				top.appendChild(info);
				top.appendChild(addBtn);
				card.appendChild(top);
				itemsWrap.appendChild(card);
			});
		}

		/* Adds every item of a deal as normal order lines, so each one can
		   still be removed or changed in the order summary. */
		function addDeal(d) {
			d.lines.forEach(function (l) { addLine(l.item, [], l.qty); });
			renderOrder();
			announce('Added ' + d.deal.name + '. Order total ' + fmt(computeTotals(state.order).calories) + ' calories.');
		}

		function renderItems() {
			if (state.activeCategory === DEALS_TAB) {
				renderDeals();
				return;
			}
			var cat = findCategory(state.activeCategory);
			itemsWrap.innerHTML = '';
			var heading = document.createElement('p');
			heading.className = 'ffnc-calc-category-heading';
			heading.textContent = cat.name;
			itemsWrap.appendChild(heading);

			groupVariants(cat.items).forEach(function (group) {
				var card = document.createElement('div');
				card.className = 'ffnc-item-card';
				var pick = 0;
				if (group.items.length > 1) {
					var mid = group.labels.map(function (l) { return l.toLowerCase(); }).indexOf('medium');
					pick = mid >= 0 ? mid : 0;
				}
				fillCard(card, group, pick);
				itemsWrap.appendChild(card);
			});
		}

		function fillCard(card, group, pick) {
				var item = group.items[pick];
				card.innerHTML = '';

				var info = document.createElement('div');
				info.className = 'ffnc-item-info';
				info.innerHTML =
					'<p class="ffnc-item-name">' + escapeHtml(group.items.length > 1 ? group.base : item.name) + '</p>' +
					'<div class="ffnc-item-pills">' +
					'  <span class="ffnc-pill ffnc-pill-cal">' + fmtU(item.calories, ' cal') + '</span>' +
					'  <span class="ffnc-pill"><abbr title="Protein">P</abbr> ' + fmtU(item.protein, 'g') + '</span>' +
					'  <span class="ffnc-pill"><abbr title="Carbohydrates">C</abbr> ' + fmtU(item.carbs, 'g') + '</span>' +
					'  <span class="ffnc-pill"><abbr title="Fat">F</abbr> ' + fmtU(item.fat, 'g') + '</span>' +
					'  <span class="ffnc-pill">' + fmtU(item.sodium, 'mg') + ' sodium</span>' +
					(isKnown(item.sugar) ? '  <span class="ffnc-pill">' + fmt(item.sugar) + 'g sugar</span>' : '') +
					(isKnown(item.fiber) ? '  <span class="ffnc-pill">' + fmt(item.fiber) + 'g fiber</span>' : '') +
					'</div>';

				var addBtn = document.createElement('button');
				addBtn.type = 'button';
				addBtn.className = 'ffnc-btn ffnc-btn-add';
				addBtn.setAttribute('aria-label', 'Add ' + item.name + ' to order');
				addBtn.innerHTML = '<svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M10 4a1 1 0 0 1 1 1v4h4a1 1 0 1 1 0 2h-4v4a1 1 0 1 1-2 0v-4H5a1 1 0 1 1 0-2h4V5a1 1 0 0 1 1-1z"/></svg><span>Add</span>';

				var checkedAddons = [];
				addBtn.addEventListener('click', function () {
					addToOrder(item, checkedAddons.slice());
				});

				var top = document.createElement('div');
				top.className = 'ffnc-item-top';
				top.appendChild(info);
				top.appendChild(addBtn);
				card.appendChild(top);

				if (group.items.length > 1) {
					var sizeId = 'ffnc-size-' + brandSlug + '-' + slugify(group.items[0].id);
					var sizeRow = document.createElement('div');
					sizeRow.className = 'ffnc-size-row';
					var sizeLabel = document.createElement('label');
					sizeLabel.setAttribute('for', sizeId);
					sizeLabel.textContent = /\d/.test(group.labels.join('')) && !/oz|inch/i.test(group.labels.join('')) ? 'Count' : 'Size';
					var sizeSel = document.createElement('select');
					sizeSel.id = sizeId;
					sizeSel.className = 'ffnc-size-select';
					group.items.forEach(function (v, i) {
						var o = document.createElement('option');
						o.value = String(i);
						o.textContent = group.labels[i] + ' \u00b7 ' + fmtU(v.calories, ' cal');
						if (i === pick) { o.selected = true; }
						sizeSel.appendChild(o);
					});
					sizeSel.addEventListener('change', function () {
						fillCard(card, group, Number(sizeSel.value));
						var again = card.querySelector('.ffnc-size-select');
						if (again) { again.focus(); }
					});
					sizeRow.appendChild(sizeLabel);
					sizeRow.appendChild(sizeSel);
					card.appendChild(sizeRow);
				}

				if (item.addons && item.addons.length) {
					var addonsWrap = document.createElement('fieldset');
					addonsWrap.className = 'ffnc-item-addons';
					var label = document.createElement('legend');
					label.className = 'ffnc-addons-label';
					label.textContent = item.addons.some(isRemoval) ? 'Customize:' : 'Optional add-ons:';
					addonsWrap.appendChild(label);

					var chipRow = document.createElement('div');
					chipRow.className = 'ffnc-addon-chip-row';
					// How "No Cheese" was worked out, once it is ticked (a tooltip never shows on phones).
					var sourceNote = document.createElement('p');
					sourceNote.className = 'ffnc-addon-source';
					sourceNote.hidden = true;
					item.addons.forEach(function (addon) {
						var chipId = 'ffnc-addon-' + brandSlug + '-' + slugify(item.id) + '-' + slugify(addon.name);
						var chipLabel = document.createElement('label');
						chipLabel.className = 'ffnc-addon-chip';
						chipLabel.setAttribute('for', chipId);
						var chipInput = document.createElement('input');
						chipInput.type = 'checkbox';
						chipInput.id = chipId;
						chipInput.addEventListener('change', function () {
							if (chipInput.checked) {
								checkedAddons.push(addon);
							} else {
								checkedAddons = checkedAddons.filter(function (a) { return a !== addon; });
							}
						});
						chipLabel.appendChild(chipInput);
						var cal = num(addon.calories);
						chipLabel.appendChild(document.createTextNode(' ' + addon.name + (cal ? ' (' + (cal > 0 ? '+' : '\u2212') + fmt(Math.abs(cal)) + ' cal)' : '')));
						if (isRemoval(addon)) {
							chipLabel.classList.add('ffnc-addon-remove');
							chipLabel.title = 'Takes away ' + fmt(Math.abs(cal)) + ' cal, ' + fmt(Math.abs(num(addon.protein))) + 'g protein, ' +
								fmt(Math.abs(num(addon.carbs))) + 'g carbs, ' + fmt(Math.abs(num(addon.fat))) + 'g fat, ' + fmt(Math.abs(num(addon.sodium))) + 'mg sodium' +
								(addon.source ? '. ' + addon.source : '');
							if (addon.source) {
								chipInput.addEventListener('change', function () {
									sourceNote.textContent = addonSources([{ addons: checkedAddons }]);
									sourceNote.hidden = !sourceNote.textContent;
								});
							}
						} else if (!isNoChangeAddon(addon)) {
							chipLabel.title = 'Adds ' + fmtU(addon.calories, ' cal') + ', ' + fmtU(addon.protein, 'g') + ' protein, ' +
								fmtU(addon.carbs, 'g') + ' carbs, ' + fmtU(addon.fat, 'g') + ' fat, ' + fmtU(addon.sodium, 'mg') + ' sodium' +
								(hasCaloriesOnlyAddons([{ addons: [addon] }]) ? ' (\u2014 = not published by the restaurant)' : '');
						}
						chipRow.appendChild(chipLabel);
					});
					addonsWrap.appendChild(chipRow);
					addonsWrap.appendChild(sourceNote);
					card.appendChild(addonsWrap);
				}

		}

		function addToOrder(item, addons) {
			var key = lineKey(item, addons);
			var existing = null;
			state.order.forEach(function (e) { if (e.key === key) { existing = e; } });
			if (existing) {
				if (existing.qty >= MAX_QTY) {
					announce('Maximum quantity of ' + MAX_QTY + ' reached for ' + item.name + '.');
					return;
				}
				existing.qty += 1;
			} else {
				state.order.push({ key: key, item: item, addons: addons, qty: 1 });
			}
			renderOrder();
			announce('Added ' + item.name + '. Order total ' + fmt(computeTotals(state.order).calories) + ' calories.');
		}

		function setQty(key, qty) {
			qty = clampQty(qty);
			state.order = state.order.filter(function (e) {
				if (e.key !== key) { return true; }
				e.qty = qty;
				return qty > 0;
			});
			renderOrder();
			announce('Order total ' + fmt(computeTotals(state.order).calories) + ' calories.');
		}

		function renderOrder() {
			orderListEl.innerHTML = '';
			var empty = !state.order.length;
			orderEmptyEl.hidden = !empty;
			orderTotalsEl.hidden = empty;
			clearBtn.hidden = empty;
			exportBtn.hidden = empty;
			mobileBar.hidden = empty;

			var totals = computeTotals(state.order);
			var count = 0;

			state.order.forEach(function (entry) {
				count += entry.qty;
				var lt = lineTotals(entry);
				var addonText = entry.addons.length ? (' (' + entry.addons.map(function (a) { return (isRemoval(a) || /^no /i.test(a.name) ? '' : '+ ') + a.name; }).join(', ') + ')') : '';

				var li = document.createElement('li');
				li.className = 'ffnc-order-line';
				li.innerHTML =
					'<span class="ffnc-order-line-name">' + escapeHtml(entry.item.name) + escapeHtml(addonText) + '</span>' +
					'<span class="ffnc-order-line-cal">' + fmt(lt.calories) + ' cal</span>';

				var qtyWrap = document.createElement('span');
				qtyWrap.className = 'ffnc-qty';
				var minus = document.createElement('button');
				minus.type = 'button';
				minus.className = 'ffnc-qty-btn';
				minus.textContent = '−';
				minus.setAttribute('aria-label', 'Decrease quantity of ' + entry.item.name);
				minus.addEventListener('click', function () { setQty(entry.key, entry.qty - 1); });
				var qtyVal = document.createElement('span');
				qtyVal.className = 'ffnc-qty-val';
				qtyVal.textContent = entry.qty;
				qtyVal.setAttribute('aria-label', 'Quantity ' + entry.qty);
				var plus = document.createElement('button');
				plus.type = 'button';
				plus.className = 'ffnc-qty-btn';
				plus.textContent = '+';
				plus.disabled = entry.qty >= MAX_QTY;
				plus.setAttribute('aria-label', 'Increase quantity of ' + entry.item.name);
				plus.addEventListener('click', function () { setQty(entry.key, entry.qty + 1); });
				qtyWrap.appendChild(minus);
				qtyWrap.appendChild(qtyVal);
				qtyWrap.appendChild(plus);
				li.appendChild(qtyWrap);

				var removeBtn = document.createElement('button');
				removeBtn.type = 'button';
				removeBtn.className = 'ffnc-order-remove';
				removeBtn.setAttribute('aria-label', 'Remove ' + entry.item.name);
				removeBtn.textContent = '×';
				removeBtn.addEventListener('click', function () { setQty(entry.key, 0); });
				li.appendChild(removeBtn);

				var swap = entry.addons.length ? null : findSwap(entry.item, data);
				if (swap && swap.saving > 0) {
					var sw = document.createElement('p');
					sw.className = 'ffnc-swap';
					sw.appendChild(document.createTextNode('Lighter swap: ' + swap.item.name + ' (\u2212' + fmt(swap.saving) + ' cal) '));
					var swBtn = document.createElement('button');
					swBtn.type = 'button';
					swBtn.className = 'ffnc-swap-btn';
					swBtn.textContent = 'Swap';
					swBtn.setAttribute('aria-label', 'Swap ' + entry.item.name + ' for ' + swap.item.name);
					swBtn.addEventListener('click', function () {
						var at = state.order.indexOf(entry);
						var key = lineKey(swap.item, []);
						var merged = false;
						state.order.forEach(function (e) {
							if (e.key === key) { e.qty = clampQty(e.qty + entry.qty); merged = true; }
						});
						if (merged) {
							state.order.splice(at, 1);
						} else {
							state.order[at] = { key: key, item: swap.item, addons: [], qty: entry.qty };
						}
						renderOrder();
						announce('Swapped to ' + swap.item.name + '. Order total ' + fmt(computeTotals(state.order).calories) + ' calories.');
					});
					sw.appendChild(swBtn);
					li.appendChild(sw);
				}
				orderListEl.appendChild(li);
			});

			var unavailable = unavailableNutrients(state.order);
			NUTRIENTS.forEach(function (k) {
				var el = orderTotalsEl.querySelector('[data-total="' + k + '"]');
				var partial = unavailable[k].length > 0;
				el.textContent = fmt(totals[k]) + UNITS[k] + (partial ? '+' : '');
				if (partial) {
					el.setAttribute('title', 'At least ' + fmt(totals[k]) + UNITS[k] + ' \u2014 excludes ' + unavailable[k].join(', '));
				} else {
					el.removeAttribute('title');
				}
			});
			if (showExtras) {
				var ex = extraTotals(state.order);
				EXTRAS.forEach(function (k) {
					var el = orderTotalsEl.querySelector('[data-extra="' + k + '"]');
					el.textContent = fmtExtra(ex[k]);
					if (ex[k].missing.length) {
						el.setAttribute('title', (ex[k].known ? 'At least ' + fmt(ex[k].total) + 'g \u2014 ' : '') + 'not published for ' + ex[k].missing.join(', '));
					} else {
						el.removeAttribute('title');
					}
				});
			}
			var unavailableNote = [describeUnavailable(unavailable), addonSources(state.order)].filter(Boolean).join(' ');
			addonNoteEl.textContent = unavailableNote;
			addonNoteEl.hidden = !unavailableNote;
			toolbarTotalEl.textContent = fmt(totals.calories);
			mobileBar.querySelector('[data-mobile-total]').textContent = fmt(totals.calories);
			mobileBar.querySelector('[data-mobile-count]').textContent = count;
			renderTools();
		}

		/**
		 * "Export Report" — opens a standalone printable HTML page with the
		 * order, per-line nutrition and totals.
		 */
		function buildReportHtml() {
			var totals = computeTotals(state.order);
			var unavailable = unavailableNutrients(state.order);
			var rows = state.order.map(function (entry) {
				var lt = lineTotals(entry);
				var addonText = entry.addons.length ? entry.addons.map(function (a) { return a.name; }).join(', ') : '—';
				return '<tr>' +
					'<td>' + escapeHtml(entry.item.name) + '</td>' +
					'<td>' + escapeHtml(addonText) + '</td>' +
					'<td>' + entry.qty + '</td>' +
					'<td>' + fmt(lt.calories) + '</td>' +
					'<td>' + fmt(lt.protein) + 'g</td>' +
					'<td>' + fmt(lt.carbs) + 'g</td>' +
					'<td>' + fmt(lt.fat) + 'g</td>' +
					'<td>' + fmt(lt.sodium) + 'mg</td>' +
					(showExtras ? EXTRAS.map(function (k) { return '<td>' + fmtExtra(extraTotals([entry])[k]) + '</td>'; }).join('') : '') +
					'</tr>';
			}).join('');

			var dateStr = new Date().toLocaleString();
			var title = brandName + ' Order Report';
			var provenance = (meta.market_label ? meta.market_label + ' menu. ' : '') +
				(meta.status === 'verified' && meta.last_reviewed ? 'Verified against official information on ' + humanDate(meta.last_reviewed) + '. ' : 'Pending: reference values not yet verified against official information. ') +
				(meta.source_url ? 'Official source: ' + meta.source_url : '');

			return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' +
				'<meta name="viewport" content="width=device-width, initial-scale=1">' +
				'<meta name="robots" content="noindex">' +
				'<title>' + escapeHtml(title) + '</title>' +
				'<style>' +
				'body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;max-width:720px;margin:24px auto;padding:0 16px 40px;color:#1a1f2b;}' +
				'h1{font-size:1.35rem;margin:0 0 2px;}' +
				'.m{color:#667085;font-size:0.85rem;margin-bottom:18px;}' +
				'.t{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:0.85rem;}' +
				'th,td{text-align:left;padding:8px 6px;border-bottom:1px solid #e2e5ec;}' +
				'th{color:#667085;font-weight:700;font-size:0.72rem;text-transform:uppercase;letter-spacing:0.02em;}' +
				'tfoot td{font-weight:800;border-top:2px solid #1a1f2b;border-bottom:none;}' +
				'.d{margin-top:24px;font-size:0.8rem;color:#667085;line-height:1.5;}' +
				'.p{margin:18px 0;padding:10px 20px;border-radius:8px;border:none;background:#1d5fd6;color:#fff;font-weight:700;font-size:0.9rem;cursor:pointer;}' +
				'@media print{.p{display:none;}}' +
				'</style></head><body>' +
				'<h1>' + escapeHtml(title) + '</h1>' +
				'<p class="m">Generated ' + escapeHtml(dateStr) + '</p>' +
				'<button type="button" class="p" onclick="window.print()">Print / Save as PDF</button>' +
				'<div class="t"><table><thead><tr><th>Item</th><th>Add-ons</th><th>Qty</th><th>Cal</th><th>Protein</th><th>Carbs</th><th>Fat</th><th>Sodium</th>' +
				(showExtras ? EXTRAS.map(function (k) { return '<th>' + EXTRA_LABELS[k] + '</th>'; }).join('') : '') + '</tr></thead>' +
				'<tbody>' + rows + '</tbody>' +
				'<tfoot><tr><td colspan="3">Calculated total</td>' + NUTRIENTS.map(function (k) {
					return '<td>' + fmt(totals[k]) + UNITS[k] + (unavailable[k].length ? '+' : '') + '</td>';
				}).join('') + (showExtras ? EXTRAS.map(function (k) { return '<td>' + fmtExtra(extraTotals(state.order)[k]) + '</td>'; }).join('') : '') + '</tr></tfoot>' +
				'</table></div>' +
				(hasUnavailableValues(state.order) ? '<p class="d">' + escapeHtml(describeUnavailable(unavailable)) + '</p>' : '') +
				'<p class="d">' + escapeHtml(provenance) + '</p>' +
				'<p class="d">Generated by ' + escapeHtml(siteName) + ', an independent resource not affiliated with, endorsed by, or sponsored by ' + escapeHtml(brandName) + '. Figures are for general information only and are not medical or dietary advice.</p>' +
				'</body></html>';
		}

		function exportReport() {
			if (!state.order.length) { return; }
			var html = buildReportHtml();
			try {
				var blob = new Blob([html], { type: 'text/html' });
				var url = URL.createObjectURL(blob);
				var win = window.open(url, '_blank');
				if (!win) { throw new Error('popup blocked'); }
				setTimeout(function () { URL.revokeObjectURL(url); }, 20000);
			} catch (e) {
				var win2 = window.open('', '_blank');
				if (win2) {
					win2.document.open();
					win2.document.write(html);
					win2.document.close();
				} else {
					announce('Please allow pop-ups to view your order report.');
				}
			}
		}

		/* ?deal=<id> (from the deals table on the page) opens the Deals tab
		   with that deal already in the order. */
		var wantedDeal = null;
		try {
			wantedDeal = new URLSearchParams(window.location.search).get('deal');
		} catch (e) { /* old browser: ignore */ }
		var sharedOrder = null;
		try {
			sharedOrder = new URLSearchParams(window.location.search).get('o');
		} catch (e2) { /* ignore */ }
		if (sharedOrder) {
			state.order = decodeOrder(sharedOrder, data);
		}
		if (wantedDeal) {
			deals.forEach(function (d) {
				if (d.deal.id === wantedDeal) {
					state.activeCategory = DEALS_TAB;
					addDeal(d);
				}
			});
		}

		renderItems();
		updateTabs();
		renderOrder();
	}

	/* The shortcode calls this from an inline script right after the
	   calculator's markup (the engine loads in <head> on calculator pages),
	   so the calculator is built before the first paint instead of popping
	   in after the rest of the page and pushing it down. */
	window.FFNCCalcBoot = init;
	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', init);
	} else {
		init();
	}
})();
