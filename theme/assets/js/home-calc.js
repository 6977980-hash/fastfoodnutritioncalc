/**
 * Homepage "Build your meal" tool (markup: inc/home-tool.php).
 *
 * The calculator engine (calculator.js) and a restaurant's dataset are loaded
 * only after that restaurant is picked. All maths, order reading and the
 * order link come from the engine, so totals match the brand calculators.
 * One restaurant per order: each restaurant keeps its own order while the
 * page is open, so switching back and forth loses nothing.
 */
(function () {
	'use strict';

	/**
	 * What an add really did, for the status line. A line holds at most `max`,
	 * so fewer units than asked for (or none) may have gone in.
	 *
	 * @param {Array} rows [{ name, asked, added }], one per item asked for.
	 * @param {number} max Most units one line can hold.
	 */
	function addedMessage(rows, max) {
		function names(list) {
			return list.map(function (r) { return r.name; }).filter(function (n, i, all) { return all.indexOf(n) === i; }).join(', ');
		}
		var added = rows.filter(function (r) { return r.added > 0; });
		var none = rows.filter(function (r) { return r.added === 0; });
		var short = rows.filter(function (r) { return r.added < r.asked; });
		var out = [];
		if (added.length) {
			out.push('Added ' + added.map(function (r) {
				return (r.added < r.asked ? r.added + ' of ' : '') + (r.asked > 1 ? r.asked + ' \u00d7 ' : '') + r.name;
			}).join(', ') + '.');
		}
		if (none.length) { out.push(names(none) + ' not added.'); }
		if (short.length) { out.push('Maximum of ' + max + ' reached' + (rows.length > 1 ? ' for ' + names(short) : '') + '.'); }
		return out.join(' ');
	}
	if (typeof module !== 'undefined' && module.exports) { module.exports = { addedMessage: addedMessage }; }
	if (typeof document === 'undefined') { return; }

	var root = document.getElementById('ffnc-home-tool');
	if (!root) { return; }
	var cfg;
	try {
		cfg = JSON.parse(root.querySelector('.ffnc-home-config').textContent);
	} catch (e) { return; }

	var UNITS = { calories: '', protein: 'g', carbs: 'g', fat: 'g', sodium: 'mg' };
	var MAX_HITS = 7;
	var MAX_SIZE_BUTTONS = 5;

	function $(sel) { return root.querySelector(sel); }
	var select = $('#ffnc-ht-brand');
	var chips = root.querySelectorAll('.ffnc-ht-chips button');
	var hits = $('#ffnc-ht-hits');
	var result = $('#ffnc-ht-result');
	var popular = $('.ffnc-ht-popular');
	var grid = $('.ffnc-ht-grid');
	var statusEl = $('.ffnc-ht-status');
	var orderEl = $('.ffnc-ht-order');
	var linesEl = $('.ffnc-ht-lines');
	var noteEl = orderEl.querySelector('.ffnc-order-addon-note');
	var fullLink = $('.ffnc-ht-full');
	var sourceEl = $('.ffnc-ht-source');
	var forEl = $('.ffnc-ht-for');
	var emptyStatus = statusEl.textContent;
	// The page arrives with an example meal in the total; it comes back when no restaurant is picked.
	var emptyFor = forEl.textContent;
	var emptyTotals = {};
	Object.keys(UNITS).forEach(function (k) { emptyTotals[k] = $('[data-total="' + k + '"]').textContent; });

	var C = null;        // window.FFNCCalc once loaded
	var loaded = {};     // slug -> { data, groups, byItem }
	var orders = {};     // slug -> order lines
	var wanted = '';     // the restaurant picked last (ignores slower, older loads)
	var slug = '';       // the restaurant on screen
	var enginePromise = null;

	function el(tag, cls, text) {
		var n = document.createElement(tag);
		if (cls) { n.className = cls; }
		if (text !== undefined) { n.textContent = text; }
		return n;
	}
	function button(cls, text, label, onClick) {
		var b = el('button', cls, text);
		b.type = 'button';
		if (label) { b.setAttribute('aria-label', label); }
		b.addEventListener('click', onClick);
		return b;
	}
	function signed(n) { return (n < 0 ? '\u2212' : '+') + C.ui.fmt(Math.abs(n)); }
	function calories(lines) { return C.computeTotals(lines).calories; }

	/* ---- Loading ---- */
	function loadEngine() {
		if (!enginePromise) {
			enginePromise = new Promise(function (resolve, reject) {
				if (window.FFNCCalc && window.FFNCCalc.ui) { resolve(); return; }
				var s = document.createElement('script');
				s.src = cfg.engine;
				s.onload = resolve;
				s.onerror = function () { enginePromise = null; s.remove(); reject(new Error('engine')); };
				document.head.appendChild(s);
			}).then(function () { C = window.FFNCCalc; });
		}
		return enginePromise;
	}
	function loadBrand(s) {
		if (loaded[s]) { return Promise.resolve(); }
		return Promise.all([
			fetch(cfg.brands[s].data, { credentials: 'omit' }).then(function (r) {
				if (!r.ok) { throw new Error('data ' + r.status); }
				return r.json();
			}),
			loadEngine()
		]).then(function (res) {
			var data = res[0];
			if (cfg.brands[s].meals) { data.meals = cfg.brands[s].meals; }
			var b = { data: data, groups: [], byItem: {} };
			data.categories.forEach(function (c) {
				C.groupVariants(c.items).forEach(function (g) {
					b.groups.push(g);
					g.items.forEach(function (it) { b.byItem[it.id] = g; });
				});
			});
			loaded[s] = b;
		});
	}

	function pick(s) {
		if (!cfg.brands[s]) { s = ''; }
		wanted = s;
		select.value = s;
		Array.prototype.forEach.call(chips, function (c) {
			c.setAttribute('aria-pressed', c.getAttribute('data-brand') === s ? 'true' : 'false');
		});
		// Nothing from the previous restaurant may stay usable while the next one loads.
		slug = '';
		resetSearch('', !s ? 'Choose a restaurant first' : 'Loading menu\u2026');
		popular.hidden = orderEl.hidden = sourceEl.hidden = true;
		showTotals(null, !s);
		forEl.textContent = s ? 'Your ' + cfg.brands[s].name + ' meal' : emptyFor;
		root.setAttribute('aria-busy', s ? 'true' : 'false');
		if (!s) { say(emptyStatus); return; }
		say('Loading the ' + cfg.brands[s].name + ' menu\u2026');
		loadBrand(s).then(function () {
			if (wanted === s) { show(s); }
		}).catch(function (err) {
			if (wanted !== s) { return; }
			if (window.console) { console.error(err); }
			root.setAttribute('aria-busy', 'false');
			resetSearch('', 'Menu not loaded');
			statusEl.textContent = 'The menu could not load. Pick the restaurant again, or ';
			var a = el('a', '', 'open the ' + cfg.brands[s].name + ' calculator');
			a.href = cfg.brands[s].url;
			statusEl.appendChild(a);
			statusEl.appendChild(document.createTextNode('.'));
			// Lets the same restaurant be picked again.
			select.value = '';
		});
	}

	function show(s) {
		slug = s;
		var brand = cfg.brands[s];
		var data = loaded[s].data;
		if (!orders[s]) { orders[s] = []; }
		root.setAttribute('aria-busy', 'false');
		var example = C.ui.orderExample(data);
		resetSearch(s, 'e.g. ' + example);
		C.ui.askPanel({
			data: data,
			brandName: brand.name,
			example: example,
			input: input(),
			result: result,
			button: go(),
			addLabel: 'Add to meal',
			menuHint: 'in the box above',
			autoAdd: true,
			onAdd: function (matched) {
				changed(addedMessage(matched.map(function (m) {
					return { name: m.item.name, asked: m.qty, added: addLine(m.item, m.addons, m.qty) };
				}), C.MAX_QTY));
				// The answer button that was just used is gone.
				if (document.activeElement === document.body) { orderEl.focus({ preventScroll: true }); }
			}
		});

		grid.innerHTML = '';
		brand.popular.forEach(function (id) {
			var it = C.itemById(data, id);
			if (it) { grid.appendChild(popularButton(it)); }
		});
		popular.hidden = !grid.children.length;

		var m = data.meta || {};
		sourceEl.textContent = (m.market_label ? m.market_label + ' menu. ' : '') +
			(m.status === 'verified' && m.last_reviewed ? 'Verified against official data, ' + C.ui.humanDate(m.last_reviewed) + '. ' : 'Reference values, not yet verified against official data. ');
		var src = el('a', '', 'Data source');
		src.href = brand.url + '#ffnc-data-source';
		sourceEl.appendChild(src);
		sourceEl.hidden = false;
		fullLink.textContent = 'Customize in the full ' + brand.name + ' calculator';
		render();
		say(orders[s].length ? 'Your ' + brand.name + ' meal is still here.' : 'Add ' + brand.name + ' items to see your total.');
	}

	function popularButton(it) {
		var b = button('ffnc-ht-item', undefined, 'Add ' + it.name + ' to meal, ' + C.ui.fmt(it.calories) + ' calories', function () { addOne(it, 1); });
		var text = el('span', 'ffnc-ht-item-text');
		text.appendChild(el('span', 'ffnc-ht-item-name', it.name));
		text.appendChild(el('span', 'ffnc-ht-item-cal', C.ui.fmt(it.calories) + ' cal'));
		b.appendChild(text);
		b.appendChild(el('span', 'ffnc-ht-plus', '+ Add'));
		return b;
	}

	/* ---- The order ---- */
	function order() { return orders[slug]; }

	/** Adds up to the line limit and returns how many units went in. */
	function addLine(item, addons, qty) {
		var key = C.lineKey(item, addons);
		var line = order().filter(function (e) { return e.key === key; })[0];
		if (!line) {
			line = { key: key, item: item, addons: addons, qty: 0 };
			order().push(line);
		}
		var before = line.qty;
		line.qty = C.clampQty(before + qty);
		return line.qty - before;
	}
	function addOne(item, qty) {
		changed(addedMessage([{ name: item.name, asked: qty, added: addLine(item, [], qty) }], C.MAX_QTY));
	}
	function setQty(entry, qty) {
		entry.qty = C.clampQty(qty);
		if (!entry.qty) { orders[slug] = order().filter(function (e) { return e !== entry; }); }
		changed(entry.qty ? entry.item.name + ': ' + entry.qty + '.' : 'Removed ' + entry.item.name + '.');
	}
	/** Same product, other size. Two lines that become the same are joined. */
	function setSize(entry, item, from, to) {
		var before = calories(order());
		var key = C.lineKey(item, []);
		var other = order().filter(function (e) { return e !== entry && e.key === key; })[0];
		if (other) {
			if (other.qty + entry.qty > C.MAX_QTY) {
				say('Maximum of ' + C.MAX_QTY + ' reached for ' + item.name + '.');
				render();
				return;
			}
			other.qty += entry.qty;
			orders[slug] = order().filter(function (e) { return e !== entry; });
		} else {
			entry.item = item;
			entry.key = key;
		}
		changed(from + ' to ' + to + ': ' + signed(calories(order()) - before) + ' calories.', true);
	}

	function changed(msg, isSwap) {
		render();
		say(msg, isSwap);
	}
	function say(msg, isSwap) {
		statusEl.textContent = msg;
		statusEl.classList.toggle('is-swap', !!isSwap);
	}

	function showTotals(lines, isExample) {
		var totals = lines && C.computeTotals(lines);
		var missing = lines && C.unavailableNutrients(lines);
		Object.keys(UNITS).forEach(function (k) {
			$('[data-total="' + k + '"]').textContent = isExample ? emptyTotals[k] : (totals ? C.ui.fmt(totals[k]) : '0') + UNITS[k] + (missing && missing[k].length ? '+' : '');
		});
		if (!lines) { return; }
		// What a "+" total leaves out, and how "No Cheese" was worked out.
		var note = [C.ui.describeUnavailable(missing), C.ui.addonSources(lines)].filter(Boolean).join(' ');
		noteEl.textContent = note;
		noteEl.hidden = !note;
	}

	function render() {
		// Rebuilding the list drops keyboard focus: remember which control had it.
		var active = document.activeElement;
		var focusId = orderEl.contains(active) ? active.getAttribute('data-ctl') : '';
		linesEl.innerHTML = '';
		order().forEach(function (entry, i) { linesEl.appendChild(renderLine(entry, i)); });
		orderEl.hidden = !order().length;
		showTotals(order());
		fullLink.href = cfg.brands[slug].url + (order().length ? '?o=' + encodeURIComponent(C.encodeOrder(order())) : '');
		if (focusId) {
			var next = orderEl.querySelector('[data-ctl="' + focusId + '"]:not(:disabled)');
			if (next) { next.focus({ preventScroll: true }); }
			else if (!orderEl.hidden) { orderEl.focus({ preventScroll: true }); }
			else { select.focus({ preventScroll: true }); }
		}
	}

	function renderLine(entry, i) {
		var li = el('li', 'ffnc-ht-line');
		var name = entry.item.name + (entry.addons.length ? ' (' + entry.addons.map(function (a) { return a.name; }).join(', ') + ')' : '');
		li.appendChild(el('span', 'ffnc-ht-line-name', name));
		li.appendChild(el('span', 'ffnc-ht-line-cal', C.ui.fmt(C.lineTotals(entry).calories) + ' cal'));

		var qty = el('span', 'ffnc-qty');
		var minus = button('ffnc-qty-btn', '\u2212', (entry.qty > 1 ? 'Decrease quantity of ' : 'Remove ') + name, function () { setQty(entry, entry.qty - 1); });
		var plus = button('ffnc-qty-btn', '+', 'Increase quantity of ' + name, function () { setQty(entry, entry.qty + 1); });
		plus.disabled = entry.qty >= C.MAX_QTY;
		minus.setAttribute('data-ctl', 'minus-' + i);
		plus.setAttribute('data-ctl', 'plus-' + i);
		qty.appendChild(minus);
		qty.appendChild(el('span', 'ffnc-qty-val', String(entry.qty)));
		qty.appendChild(plus);
		li.appendChild(qty);

		var sizes = renderSizes(entry, i);
		if (sizes) { li.appendChild(sizes); }
		return li;
	}

	/** Every other size of this product with the calories it would add or save. */
	function renderSizes(entry, i) {
		var g = loaded[slug].byItem[entry.item.id];
		// Add-ons belong to one exact item, so a customized line keeps its size.
		if (!g || g.items.length < 2 || entry.addons.length) { return null; }
		var at = g.items.indexOf(entry.item);
		function diff(item) { return signed(C.lineTotals({ item: item, addons: [], qty: entry.qty }).calories - C.lineTotals(entry).calories); }
		function change(n) { setSize(entry, g.items[n], g.base + ', ' + g.labels[at], g.labels[n]); }

		if (g.items.length > MAX_SIZE_BUTTONS) {
			var sel = el('select', 'ffnc-size-select');
			sel.setAttribute('aria-label', 'Size of ' + g.base);
			sel.setAttribute('data-ctl', 'size-' + i);
			g.items.forEach(function (it, n) {
				var o = el('option', '', g.labels[n] + (n === at ? '' : ' (' + diff(it) + ' cal)'));
				o.value = String(n);
				o.selected = n === at;
				sel.appendChild(o);
			});
			sel.addEventListener('change', function () { change(Number(sel.value)); });
			return sel;
		}
		var row = el('span', 'ffnc-ht-sizes');
		row.setAttribute('role', 'group');
		row.setAttribute('aria-label', 'Size of ' + g.base);
		g.items.forEach(function (it, n) {
			var b = button('', g.labels[n], '', function () { if (n !== at) { change(n); } });
			b.setAttribute('aria-pressed', n === at ? 'true' : 'false');
			b.setAttribute('data-ctl', 'size-' + i + '-' + n);
			if (n !== at) {
				b.appendChild(document.createTextNode(' '));
				b.appendChild(el('small', '', diff(it)));
				b.appendChild(el('span', 'screen-reader-text', ' calories'));
			}
			row.appendChild(b);
		});
		return row;
	}

	/* ---- Search box ---- */
	function input() { return $('#ffnc-ht-order'); }
	function go() { return $('#ffnc-ht-go'); }

	/** Fresh box and button, so the previous restaurant's listeners are gone. */
	function resetSearch(s, placeholder) {
		var box = input().cloneNode(true);
		box.value = '';
		box.disabled = !s;
		box.placeholder = placeholder;
		input().replaceWith(box);
		var btn = go().cloneNode(true);
		btn.disabled = !s;
		go().replaceWith(btn);
		result.innerHTML = '';
		closeHits();
		if (!s) { return; }
		// Registered before askPanel's own Enter handler, which skips handled events.
		box.addEventListener('keydown', onKey);
		box.addEventListener('input', function () { result.innerHTML = ''; showHits(); });
		box.addEventListener('blur', closeHits);
		box.addEventListener('paste', function (e) {
			// A one-line box drops line breaks: keep a pasted receipt's lines apart.
			var text = e.clipboardData && e.clipboardData.getData('text');
			if (!text || !/\n/.test(text.trim())) { return; }
			e.preventDefault();
			box.setRangeText(text.trim().split(/\s*\r?\n\s*/).join(', '), box.selectionStart, box.selectionEnd, 'end');
			result.innerHTML = '';
			showHits();
		});
		btn.addEventListener('click', closeHits);
	}

	var found = [];
	var activeHit = -1;

	function closeHits() {
		found = [];
		activeHit = -1;
		hits.hidden = true;
		hits.innerHTML = '';
		input().setAttribute('aria-expanded', 'false');
		input().removeAttribute('aria-activedescendant');
	}

	/** Menu items where every typed word starts a word of the name. */
	function search(text) {
		var words = C.normalizeName(text).split(' ').filter(Boolean);
		if (!words.length || words.join('').length < 2) { return []; }
		var out = [];
		loaded[slug].groups.forEach(function (g) {
			var match = g.items.filter(function (it) {
				var name = C.normalizeName(it.name).split(' ');
				return words.every(function (w) {
					return name.some(function (n) { return n.indexOf(w) === 0 || (w.length > 3 && n === w.replace(/s$/, '')); });
				});
			});
			if (!match.length) { return; }
			var medium = match.filter(function (it) { return /medium/i.test(it.name); })[0];
			out.push({ item: medium || match[0], starts: C.normalizeName(g.base).indexOf(words[0]) === 0 ? 0 : 1, len: g.base.length });
		});
		return out.sort(function (a, b) { return a.starts - b.starts || a.len - b.len; }).slice(0, MAX_HITS);
	}

	function showHits() {
		var text = input().value;
		var qty = 1;
		var list = search(text);
		var m = /^\s*(\d{1,2})\s*x?\s+(.+)$/i.exec(text);
		if (!list.length && m && Number(m[1]) > 0 && Number(m[1]) <= C.MAX_QTY) {
			qty = Number(m[1]);
			list = search(m[2]);
		}
		closeHits();
		if (!list.length) { return; }
		found = list.map(function (h) { return { item: h.item, qty: qty }; });
		found.forEach(function (h, i) {
			var row = el('div', 'ffnc-ht-hit');
			row.id = 'ffnc-ht-hit-' + i;
			row.setAttribute('role', 'option');
			row.setAttribute('aria-selected', 'false');
			var text2 = el('span', 'ffnc-ht-item-text');
			text2.appendChild(el('span', 'ffnc-ht-item-name', (h.qty > 1 ? h.qty + ' \u00d7 ' : '') + h.item.name));
			text2.appendChild(el('span', 'ffnc-ht-item-cal', C.ui.fmt(h.item.calories * h.qty) + ' cal'));
			row.appendChild(text2);
			row.appendChild(el('span', 'ffnc-ht-plus', '+ Add'));
			// Keep the focus (and the phone keyboard) in the box.
			row.addEventListener('mousedown', function (e) { e.preventDefault(); });
			row.addEventListener('click', function () { addHit(i); });
			hits.appendChild(row);
		});
		hits.hidden = false;
		input().setAttribute('aria-expanded', 'true');
	}

	function addHit(i) {
		var h = found[i];
		input().value = '';
		closeHits();
		addOne(h.item, h.qty);
	}

	function onKey(e) {
		if (e.key === 'Escape') { closeHits(); return; }
		if (e.key === 'Enter') {
			if (e.isComposing) { e.preventDefault(); return; }
			if (activeHit >= 0) { e.preventDefault(); addHit(activeHit); } else { closeHits(); }
			return;
		}
		if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || !found.length) { return; }
		e.preventDefault();
		activeHit = e.key === 'ArrowDown' ? (activeHit + 1) % found.length : (activeHit <= 0 ? found.length : activeHit) - 1;
		Array.prototype.forEach.call(hits.children, function (row, i) {
			row.setAttribute('aria-selected', i === activeHit ? 'true' : 'false');
		});
		hits.children[activeHit].scrollIntoView({ block: 'nearest' });
		input().setAttribute('aria-activedescendant', 'ffnc-ht-hit-' + activeHit);
	}

	/* ---- Start ---- */
	select.addEventListener('change', function () { pick(select.value); });
	Array.prototype.forEach.call(chips, function (c) {
		c.addEventListener('click', function () { if (slug !== c.getAttribute('data-brand')) { pick(c.getAttribute('data-brand')); } });
	});
	$('.ffnc-ht-clear').addEventListener('click', function () {
		orders[slug] = [];
		changed('Meal cleared.');
		select.focus({ preventScroll: true });
	});
	// A browser may restore the select after a reload.
	if (select.value) { pick(select.value); }
})();
