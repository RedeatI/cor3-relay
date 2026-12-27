// ice-wall-solver.js
// Auto-solver for "ICE Wall Break" hacking minigame on cor3.gg
// Injected into MAIN world. Controllable via window.__iceWallSolverAbort flag.
// The ICE Wall Break game shows a large composite target (9 small triangles forming
// a big triangle) and a board of ~100 triangles. The player must find where the
// target pattern appears on the board and click the anchor cell. The game has
// multiple rounds (counter shows e.g. "0/3").
//
// Algorithm: fingerprint each triangle by its inner SVG shapes. Parse the target
// preview to extract anchor fingerprint + 8 offset fingerprints. Scan the board
// grid for positions where the pattern matches. Observe reveals until there is
// a reliable match, then wait for the game's round counter to confirm it.

(function () {
  const lifecycleTicket = document.currentScript?.dataset?.cor3LifecycleTicket;
  const lifecycleRun = window.__cor3SolverLifecycle?.begin('ice', lifecycleTicket);
  function masterAllowed() { return !!lifecycleRun && lifecycleRun.valid() && !window.__iceWallSolverAbort; }
  if (!lifecycleRun) return;
  if (window.__iceWallSolverActive) { lifecycleRun.finish(); return; }
  window.__iceWallSolverAbort = false;
  if (!masterAllowed()) { lifecycleRun.finish(); return; }
	window.__iceWallSolverActive = true;
	window.__iceWallSolverAbort = false;
	window.__iceWallGameEnded = false;
	var gameGeneration = 0;

	// --- Utilities ------------------------------------------------------------
	const sleep = (ms) => lifecycleRun.sleep(ms);

	const COL_STEP = 31.5;
	const ROW_STEP = 54;

	// Post a status message visible in the popup UI
	function postStatus(msg, level, state) {
		if (!masterAllowed()) return;
		window.postMessage({ type: 'COR3_ICE_WALL_STATUS', lifecycleTicket, message: msg, level: level || 'info', state: state || (level === 'error' ? 'error' : 'progress') }, location.origin);
	}

	// --- DOM Detection --------------------------------------------------------

	function findIceWallApp() {
		const nodes=document.querySelectorAll('[data-component-name="IceWallBreakApplication"],[data-sentry-component="IceWallBreakApplication"]');
		const visible = Array.from(nodes).filter(node=>node.getClientRects().length && getComputedStyle(node).visibility==='visible');
		return visible.length === 1 ? visible[0] : null;
	}
	let wakeWindow = null;

	// --- Glyph Fingerprinting -------------------------------------------------

	// Build a fingerprint string from a glyph <g> element's visible SVG children.
	// Skips the bounding triangle hit-area, opacity-0 elements, and the outer
	// outline. Uses raw path "d" attributes for precision.
	function normalizeCoords(s) {
		return s.replace(/-?\d+(\.\d+)?/g, function (m) { return Math.round(parseFloat(m)).toString(); });
	}

	function getCellFingerprint(g) {
		if (g.querySelector('path[fill="#00121D"]')) return null;

		const parts = [];
		for (const el of g.children) {
			if (el.getAttribute('fill-opacity') === '0.2') continue;
			if (el.getAttribute('data-sentry-component') === 'GlyphBoundingTriangle') continue;
			if (el.style && el.style.opacity === '0') continue;

			if (el.tagName === 'path') {
				const d = el.getAttribute('d');
				if (d) parts.push('p:' + normalizeCoords(d));
			} else if (el.tagName === 'rect') {
				parts.push('r:' + normalizeCoords([
					el.getAttribute('x'),
					el.getAttribute('y'),
					el.getAttribute('width'),
					el.getAttribute('height'),
					el.getAttribute('transform') || ''
				].join(',')));
			}
		}
		return parts.length === 0 ? null : parts.join('|');
	}

	// --- Grid Coordinate Parsing ----------------------------------------------

	// Parse a glyph <g> transform into grid col/row + orientation.
	function parseCellTransform(g) {
		const t = g.getAttribute('transform') || '';
		const m = t.match(/translate\(\s*([^,]+),\s*([^)]+)\)/);
		if (!m) return null;
		return {
			col: Math.round(parseFloat(m[1]) / COL_STEP),
			row: Math.round(parseFloat(m[2]) / ROW_STEP),
			orientation: (t.includes('scale(1, -1)') || t.includes('scale(1,-1)')) ? 'down' : 'up'
		};
	}

	// --- Board Map ------------------------------------------------------------

	// Build a Map of "col,row,orient" → { el, fingerprint, col, row, orientation }
	// from the WallBoard SVG.
	function buildCellMap(board) {
		const map = new Map();
		const cells = board.querySelectorAll(':scope > g > g > g');
		for (const g of cells) {
			const pos = parseCellTransform(g);
			if (!pos) continue;
			const key = pos.col + ',' + pos.row + ',' + pos.orientation;
			map.set(key, {
				el: g,
				fingerprint: getCellFingerprint(g),
				col: pos.col,
				row: pos.row,
				orientation: pos.orientation
			});
		}
		return map;
	}

	// --- Target Pattern Extraction --------------------------------------------

	var BOTTOM_LEFT_TARGET_LAYOUT = [
		'1,1,up', '2,0,up', '2,2,down', '3,1,down',
		'3,1,up', '4,0,up', '4,2,down', '5,1,down'
	].join('|');

	function getTargetLayout(cells) {
		return cells
			.map(function (c) { return c.pos.col + ',' + c.pos.row + ',' + c.pos.orientation; })
			.sort()
			.join('|');
	}

	// Extract the target pattern from the TargetPreview SVG.
	// Picks the bottommost "up" cell as anchor (highest row), breaking ties
	// by proximity to the horizontal center. For the known 9-triangle
	// bottom-left layout, the anchor is forced to (1,1,up).
	function extractTargetPattern(preview) {
		if (!preview) return null;
		var children = Array.from(preview.querySelectorAll(':scope > g'));
		if (children.length === 0) return null;

		var cells = [];
		for (var ci = 0; ci < children.length; ci++) {
			var pos = parseCellTransform(children[ci]);
			const fingerprint = getCellFingerprint(children[ci]);
			if (!pos || !Number.isFinite(pos.col) || !Number.isFinite(pos.row) || !fingerprint) return null;
			cells.push({ pos: pos, fingerprint });
		}
		if (cells.length === 0) return null;

		var upCells = cells.filter(function (c) { return c.pos.orientation === 'up'; });
		if (upCells.length === 0) return null;

		var viewBoxAttr = (preview.getAttribute('viewBox') || '').trim();
		var viewBox = viewBoxAttr.split(/[\s,]+/).map(Number);
		var hasValidViewBox = viewBox.length === 4 &&
			viewBox.every(function (v) { return isFinite(v); }) && viewBox[2] > 0;
		var centerCol;
		if (hasValidViewBox) {
			centerCol = (viewBox[0] + viewBox[2] / 2 - COL_STEP) / COL_STEP;
		} else {
			var cols = cells.map(function (c) { return c.pos.col; });
			centerCol = (Math.min.apply(null, cols) + Math.max.apply(null, cols)) / 2;
		}

		var targetLayout = getTargetLayout(cells);
		var anchor;
		if (targetLayout === BOTTOM_LEFT_TARGET_LAYOUT) {
			anchor = upCells.find(function (c) { return c.pos.col === 1 && c.pos.row === 1; });
		}
		if (!anchor) {
			anchor = upCells[0];
			for (var i = 1; i < upCells.length; i++) {
				var cell = upCells[i];
				var isLower = cell.pos.row > anchor.pos.row;
				var isSameRowCloser = cell.pos.row === anchor.pos.row &&
					Math.abs(cell.pos.col - centerCol) < Math.abs(anchor.pos.col - centerCol);
				if (isLower || isSameRowCloser) anchor = cell;
			}
		}

		var anchorCol = anchor.pos.col;
		var anchorRow = anchor.pos.row;
		var offsets = [];
		for (var j = 0; j < cells.length; j++) {
			if (cells[j] === anchor) continue;
			var c = cells[j];
			offsets.push({
				dc: c.pos.col - anchorCol,
				dr: c.pos.row - anchorRow,
				orient: c.pos.orientation,
				fingerprint: c.fingerprint
			});
		}

		var pattern = { anchorFingerprint: anchor.fingerprint, anchorCol: anchorCol, anchorRow: anchorRow, offsets: offsets };
		return pattern;
	}

	// --- Candidate Finding ----------------------------------------------------

	// Find board positions where the target pattern matches (positive matching).
	// Uses dynamic minMatches: ceil((1+offsets.length) / 2.4)
	function findCandidates(cellMap, targetPattern, invalidPositions) {
		const { anchorFingerprint, offsets } = targetPattern;
		const totalCells = 1 + offsets.length;
		const minMatches = Math.max(2, Math.ceil(totalCells / 2.4));
		const candidates = [];

		for (const [, cell] of cellMap) {
			if (cell.orientation !== 'up') continue;
			if (invalidPositions && invalidPositions.has(cell.col + ',' + cell.row)) continue;

			let matches = 0;
			let mismatches = 0;

			// Check anchor fingerprint
			if (cell.fingerprint !== null && anchorFingerprint !== null) {
				if (cell.fingerprint === anchorFingerprint) matches++;
				else mismatches++;
			}

			// Check each offset
			for (const { dc, dr, orient, fingerprint } of offsets) {
				const offsetCell = cellMap.get(
					(cell.col + dc) + ',' + (cell.row + dr) + ',' + orient
				);
				if (!offsetCell) {
					mismatches++;
					continue;
				}
				if (offsetCell.fingerprint === null) continue;
				if (fingerprint === null) continue;

				if (offsetCell.fingerprint === fingerprint) matches++;
				else mismatches++;
			}

			if (mismatches === 0 && matches >= minMatches) {
				candidates.push({
					col: cell.col, row: cell.row, matches: matches, mismatches: mismatches,
					isCompleteMatch: matches === totalCells
				});
			}
		}

		return candidates.sort(function (a, b) { return b.matches - a.matches; });
	}

	// Elimination-based candidate finding.
	// Returns positions where NO offset has a definite mismatch or missing neighbor.
	function findPossiblePositions(cellMap, targetPattern, invalidPositions) {
		const { anchorFingerprint, offsets } = targetPattern;
		const possible = [];

		for (const [, cell] of cellMap) {
			if (cell.orientation !== 'up') continue;
			if (invalidPositions && invalidPositions.has(cell.col + ',' + cell.row)) continue;

			let impossible = false;

			// Check anchor
			if (cell.fingerprint !== null && anchorFingerprint !== null) {
				if (cell.fingerprint !== anchorFingerprint) impossible = true;
			}

			if (!impossible) {
				for (const { dc, dr, orient, fingerprint } of offsets) {
					const offsetCell = cellMap.get(
						(cell.col + dc) + ',' + (cell.row + dr) + ',' + orient
					);
					if (!offsetCell) {
						impossible = true;
						break;
					}
					if (offsetCell.fingerprint === null || fingerprint === null) continue;
					if (offsetCell.fingerprint !== fingerprint) {
						impossible = true;
						break;
					}
				}
			}

			if (!impossible) possible.push({ col: cell.col, row: cell.row });
		}

		return possible;
	}

	function confidentCandidate(cellMap, targetPattern, invalidPositions) {
		const candidates = findCandidates(cellMap, targetPattern, invalidPositions);
		// Short targets can have several visually identical, complete matches.
		const exact = candidates.filter(candidate => candidate.isCompleteMatch);
		if (exact.length) return exact.sort((a, b) => a.row - b.row || a.col - b.col)[0];
		if (invalidPositions?.size || candidates.length !== 1) return null;
		return findPossiblePositions(cellMap, targetPattern, invalidPositions).length === 1 ? candidates[0] : null;
	}

	// --- Click Simulation -----------------------------------------------------

	function clickAnchor(anchorCell) {
		if (!masterAllowed() || !anchorCell.el.isConnected) return;
		const target = anchorCell.el.querySelector(
			'[data-sentry-component="GlyphBoundingTriangle"]'
		) || anchorCell.el;
		target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
	}

	// --- Round Tracking -------------------------------------------------------
	let wakeRound = null;
	let completedWall = null;

	function getRoundCounts(app = findIceWallApp()) {
		const counter = app?.querySelector('[data-sentry-element="SidebarCounterStyled"]');
		if (!counter) return null;
		const match = (counter.textContent || '').match(/^\s*(\d+)\s*\/\s*(\d+)\s*$/);
		if (!match) return null;
		const completed = Number(match[1]);
		const total = Number(match[2]);
		return total > 0 && completed <= total ? { completed, total } : null;
	}

	function readRound(app) {
		const counts = getRoundCounts(app);
		if (!counts || counts.completed >= counts.total) return null;
		const preview = app.querySelector('[data-component-name="TargetPreview"]');
		const board = app.querySelector('[data-component-name="WallBoard"]');
		const pattern = extractTargetPattern(preview);
		if (!board || !pattern) return null;
		const offsets = pattern.offsets.map(offset =>
			JSON.stringify([offset.dc, offset.dr, offset.orient, offset.fingerprint])
		).sort();
		const targetKey = JSON.stringify([pattern.anchorFingerprint, offsets]);
		return { ...counts, board, preview, pattern, targetKey };
	}

	function gameActive(app) {
		return masterAllowed() && !window.__iceWallGameEnded && findIceWallApp() === app;
	}

	// A minimized window can lose its layout without losing its pending move.
	// Keep observing that node, but only interact once it is visible again.
	function temporarilyHidden(app) {
		return app.isConnected === true && !findIceWallApp();
	}

	function isNewRound(previous, current, cells) {
		if (!previous) return true;
		if (current.completed <= previous.completed) return false;
		if (current.board !== previous.board &&
			(current.targetKey !== previous.targetKey || current.preview !== previous.preview)) return true;
		if (current.targetKey !== previous.targetKey && cells.size && previous.cells.size) {
			// Short targets can advance after just two revealed cells. A fully
			// replaced set of tiles also proves a redeal inside a reused SVG.
			const oldTiles = new Set(Array.from(previous.cells.values(), cell=>cell.el));
			if (Array.from(cells.values()).every(cell=>!oldTiles.has(cell.el))) return true;
		}

		// The game can reuse both SVGs for a repeated target. Revealing more
		// cells in the old board is not evidence of a new board. Require changed
		// glyphs at previously revealed positions outside the submitted anchor.
		let changed = 0;
		for (const [key, cell] of previous.cells) {
			if (cell.el === previous.submittedAnchor || !cell.fingerprint) continue;
			const next = cells.get(key)?.fingerprint;
			if (next && next !== cell.fingerprint && ++changed === 2) return true;
		}
		return false;
	}

	function matchRound(round, cells, rejected) {
		const match = confidentCandidate(cells, round.pattern, rejected);
		return match ? cells.get(match.col + ',' + match.row + ',up') : null;
	}

	function gameDeadline(app) {
		let lastClock, deadline;
		return fallback => {
			const clock = app.querySelector('[data-sentry-element="TimerBoxesStyled"]')?.textContent;
			if (clock !== lastClock) {
				lastClock = clock;
				const match = clock?.match(/^\s*(\d{1,2})\s*M\s*(\d{1,2})\s*S\s*$/i);
				if (match && Number(match[2]) < 60) {
					const remaining = (Number(match[1]) * 60 + Number(match[2])) * 1000;
					// The loading view can show zero before the clock starts.
					if (remaining > 0 || deadline !== undefined) deadline = Math.min(deadline ?? Infinity, Date.now() + remaining);
				}
			}
			return deadline ?? fallback;
		};
	}

	// No-match and temporarily empty views are ordinary during a reveal or
	// round transition. Keep watching within the displayed game time.
	function waitForUniqueCandidate(app, previous, rejected, deadline) {
		return new Promise(resolve => {
			let lastRound = null;
			let settled = false;
			// Observer callbacks already batch DOM writes. A hidden Chrome tab can
			// postpone even a 60 ms debounce until the next minute.
			const observer = new MutationObserver(sample);

			function finish(result) {
				settled = true;
				if (wakeRound === sample) wakeRound = null;
				observer.disconnect();
				clearInterval(poll);
				document.removeEventListener('visibilitychange', sample);
				resolve(result);
			}

			function sample() {
				if (settled) return;
				if (!gameActive(app)) {
					if (masterAllowed() && !window.__iceWallGameEnded && temporarilyHidden(app) && Date.now() < deadline()) return;
					return finish({ phase: 'stopped' });
				}
				const counts = getRoundCounts(app);
				if (counts && counts.completed === counts.total) return finish({ phase: 'complete' });

				if (Date.now() >= deadline()) return finish({ phase: lastRound ? 'no-match' : 'target-unready' });
				const round = readRound(app);
				if (round && lastRound && round.completed > lastRound.completed) {
					previous = lastRound; // A player may advance the round while we wait.
					lastRound = null;
				}
				if (!round || (previous && round.completed <= previous.completed)) return;
				const cells = buildCellMap(round.board);
				if (!isNewRound(previous, round, cells)) return;
				lastRound = { ...round, cells };
				const anchor = matchRound(round, cells, rejected);
				if (anchor) finish({ phase: 'match', round: lastRound, anchor });
			}

			const poll = setInterval(sample, 150);
			wakeRound = sample;
			observer.observe(app, {subtree:true,childList:true,characterData:true,attributes:true,
				attributeFilter:['transform','d','x','y','width','height','fill','fill-opacity','style','viewBox']});
			document.addEventListener('visibilitychange', sample);
			sample();
		});
	}

	function mismatchNotices(app) {
		const notices = new Map();
		const rendered = app.innerText;
		if (typeof rendered !== 'string') return notices;
		for (const line of rendered.split(/\r?\n/)) {
			const text = line.trim();
			const message = text.replace(/^\d{1,2}:\d{2}(?::\d{2})?\s+/, '');
			if (!/^(?:(?:glyph(?: sequence)?|sequence|pattern) mismatch|mismatch|incorrect glyph|符文(?:序列)?不匹配|图案不匹配)(?:[.!。！]|\s*[-–—:]|$)/i.test(message)) continue;
			notices.set(text, (notices.get(text) || 0) + 1);
		}
		return notices;
	}

	function waitForRoundResult(app, round, priorNotices, gameEndsAt) {
		// A response can arrive after a background tab is throttled. Keep the
		// submission pending for the current game and never retransmit on silence.
		const fallback = Date.now() + 15000;
		return new Promise(resolve => {
			let settled = false;
			const observer = new MutationObserver(sample);
			const poll = setInterval(sample, 100);
			function finish(result) {
				settled = true;
				if (wakeRound === sample) wakeRound = null;
				observer.disconnect();
				clearInterval(poll);
				document.removeEventListener('visibilitychange',sample);
				resolve(result);
			}
			function sample() {
				if (settled) return;
				if (!masterAllowed()) return finish('stopped');
				const deadline = gameEndsAt(fallback);
				if (findIceWallApp() !== app) {
					if (!window.__iceWallGameEnded && temporarilyHidden(app) && Date.now() < deadline) return;
					return finish('stopped');
				}
				const counts = getRoundCounts(app);
				if (counts && counts.completed > round.completed &&
					(!window.__iceWallGameEnded || counts.completed === counts.total)) return finish('advanced');
				if (window.__iceWallGameEnded) return finish('stopped');
				if (counts?.completed === round.completed &&
					[...mismatchNotices(app)].some(([line,count]) => count > (priorNotices.get(line) || 0))) return finish('rejected');
				if (Date.now() >= deadline) finish('advance-unconfirmed');
			}
			wakeRound = sample;
			observer.observe(app,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['style','hidden','class']});
			document.addEventListener('visibilitychange',sample);
			sample();
		});
	}

	// --- Solve one round and confirm the game's counter -----------------------

	async function runIceWallRound(app, previous, gameEndsAt) {
		// Allow the game's connection view its full recovery interval. Once
		// the game timer starts it governs all rounds, including feedback.
		const fallback = Date.now() + 180000;
		let retryEndsAt = Infinity;
		const deadline = () => Math.min(gameEndsAt(fallback), retryEndsAt);
		const rejected = new Set();
		let retryRound = null;
		while (gameActive(app) && Date.now() < deadline()) {
			const result = await waitForUniqueCandidate(app, previous, rejected, deadline);
			if (result.phase !== 'match')
				return retryRound && result.phase === 'no-match' ? { phase: 'rejected' } : result;
			if (!gameActive(app)) return { phase: 'stopped' };

			const { round, anchor } = result;
			if (retryRound) {
				if (round.completed > retryRound.completed) return { phase: 'advanced', round: retryRound };
				if (round.completed !== retryRound.completed || round.targetKey !== retryRound.targetKey ||
					round.board !== retryRound.board) return { phase: 'rejected' };
			}
			const current = readRound(app);
			if (!current || current.completed !== round.completed || current.targetKey !== round.targetKey) {
				if (getRoundCounts(app)?.completed > round.completed) previous = round;
				continue;
			}
			if (current.board !== round.board || Date.now() >= deadline()) continue;
			const cells = buildCellMap(current.board);
			const currentAnchor = matchRound(current, cells, rejected);
			if (currentAnchor?.el !== anchor.el || !anchor.el.isConnected) continue;

			const notices = mismatchNotices(app);
			const submitted = { ...current, cells, submittedAnchor: anchor.el };
			clickAnchor(anchor);
			const phase = await waitForRoundResult(app, submitted, notices, gameEndsAt);
			// A missing reply does not prove the click was rejected.
			if (phase !== 'rejected' || retryRound) return { phase, round: submitted };
			rejected.add(anchor.col + ',' + anchor.row);
			retryRound = submitted;
			retryEndsAt = Date.now() + 4000;
		}
		return { phase: !gameActive(app) ? 'stopped' : retryRound ? 'rejected' : 'no-match' };
	}

	async function runIceWallSolver() {
		const app = findIceWallApp();
		if (!app) return;
		postStatus('ICE Wall solver started', 'info', 'started');
		const gameEndsAt = gameDeadline(app);
		let previous = null;

		while (masterAllowed() && findIceWallApp() === app) {
			const counts = getRoundCounts(app);
			if (counts && counts.completed === counts.total) {
				const board = app.querySelector('[data-component-name="WallBoard"]');
				completedWall = {app, board, preview:app.querySelector('[data-component-name="TargetPreview"]'),
					tiles:new Set(board?.querySelectorAll(':scope > g > g > g') || [])};
				postStatus('Finished (' + counts.completed + '/' + counts.total + ' round(s) completed)', 'success', 'complete');
				return;
			}
			if (window.__iceWallGameEnded) return;
			postStatus('Scanning the current ICE Wall round', 'info');
			const result = await runIceWallRound(app, previous, gameEndsAt);
			if (result.phase === 'advanced') {
				previous = result.round;
				continue;
			}
			if (result.phase === 'complete' && gameActive(app)) continue;
			if (gameActive(app)) {
				const messages = {
					'target-unready': 'Next round target did not become ready',
					'no-match': 'No reliable glyph match before the deadline',
					'advance-unconfirmed': 'Round did not advance; stopping this attempt',
					'rejected': 'The game rejected the matching glyph'
				};
				if (messages[result.phase]) postStatus(messages[result.phase], 'error');
			}
			return;
		}
	}

	// --- Watcher & External API -----------------------------------------------

	// The existing wait API refers to the next round-end notification.
	let roundWait = null;
	let completeRoundWait = null;
	function awaitCompletion() {
		if (!masterAllowed()) return Promise.resolve();
		roundWait ??= new Promise(resolve => { completeRoundWait = resolve; });
		return roundWait;
	}
	function finishWaitingForRound() {
		const finish = completeRoundWait;
		roundWait = completeRoundWait = null;
		finish?.();
	}
	window.awaitIceWallSolver = awaitCompletion;

	function observeGame(event) {
		if (event.source !== window || event.origin !== location.origin) return;
		if (!masterAllowed()) {
			wakeRound?.();
			wakeWindow?.();
			return;
		}
		if (event.data?.type === 'COR3_ICE_WALL_MINIGAME_START') {
			// START can trail the visible board. It is not by itself an END
			// for a still-live submission on that same window.
			if (window.__iceWallGameEnded || completedWall) gameGeneration++;
			// Static parameters are advisory. Diagnostics only use known numeric fields.
			const params = event.data.data?.meta?.staticParams;
			const logParts = ['Difficulty:', Number.isFinite(params?.difficulty) ? params.difficulty : '?',
				'Max Attempts:', Number.isFinite(params?.maxAttempts) ? params.maxAttempts : '?'];
			if (Number.isFinite(params?.timerDurationMs)) logParts.push('Timer:', params.timerDurationMs + 'ms');
			console.log('[COR3 Helper] ICE Wall minigame started', ...logParts);
		} else if (event.data?.type === 'COR3_ICE_WALL_GAME_ENDED') {
			window.__iceWallGameEnded = true;
			finishWaitingForRound();
		} else return;
		wakeRound?.();
		wakeWindow?.();
	}
	window.addEventListener('message', observeGame);

	async function watchForIceWall() {
		let handledApp = null, handledGeneration = -1, lastBoard = null;
		const selector = '[data-component-name="IceWallBreakApplication"],[data-sentry-component="IceWallBreakApplication"]';
		const isWindow = node => node === handledApp || node.getAttribute?.('data-component-name') === 'IceWallBreakApplication' ||
			node.getAttribute?.('data-sentry-component') === 'IceWallBreakApplication' ||
			(node.childElementCount !== 0 && node.querySelector?.(selector));
		function hasNewBoard(app) {
			if (gameGeneration === handledGeneration || getRoundCounts(app)?.completed !== 0) return false;
			const board = app.querySelector('[data-component-name="WallBoard"]');
			if (!board) return false;
			if (board !== lastBoard) return true;
			// Some clients recycle the outer SVG. Require an explicitly finished
			// game, a reset counter, a fresh preview and a full replacement of tiles.
			if (completedWall?.app !== app || completedWall.board !== board || !completedWall.tiles.size) return false;
			const preview = app.querySelector('[data-component-name="TargetPreview"]');
			if (!preview || preview === completedWall.preview) return false;
			const tiles = Array.from(board.querySelectorAll(':scope > g > g > g'));
			return tiles.length > 0 && tiles.every(node=>!completedWall.tiles.has(node));
		}
		function waitForChange() {
			if (!document.documentElement || typeof MutationObserver !== 'function') return sleep(250);
			return new Promise(resolve => {
				const timer = setTimeout(done, 1000);
				// Keep style observations off the game desktop while no wall exists.
				const visibility = new MutationObserver(done);
				for (const node of document.querySelectorAll(selector)) {
					for (let host=node; host; host=host.parentElement)
						visibility.observe(host,{attributes:true,attributeFilter:['style','hidden','class']});
					if (node === handledApp && gameGeneration !== handledGeneration)
						visibility.observe(node,{subtree:true,characterData:true,childList:true,attributes:true,
							attributeFilter:['style','hidden','class']});
				}
				function done() {
					visibility.disconnect();
					clearTimeout(timer);
					document.removeEventListener('visibilitychange', done);
					wakeWindow = null;
					resolve();
				}
				wakeWindow = done;
				document.addEventListener('visibilitychange', done);
			});
		}
		// The app-level observer cannot see its own replacement. Listen for
		// mounts and removals even while a hidden tab's timers are suspended.
		let mounts;
		if (document.documentElement && typeof MutationObserver === 'function') {
			mounts = new MutationObserver(changes => {
				if (!changes.some(change => Array.from(change.addedNodes).some(isWindow) ||
					Array.from(change.removedNodes).some(isWindow))) return;
				wakeRound?.();
				wakeWindow?.();
			});
			mounts.observe(document.documentElement,{subtree:true,childList:true});
		}
		try {
			while (masterAllowed()) {
				const app = findIceWallApp();
				if (!app && handledApp?.isConnected === false) {
					finishWaitingForRound();
					handledApp = null;
					lastBoard = null;
					completedWall = null;
				}
				const replaced = app && app !== handledApp;
				// A new START may arrive while the preceding 3/3 view is still mounted.
				if (app && (replaced || hasNewBoard(app))) {
					if (handledApp) finishWaitingForRound();
					handledApp = app;
					handledGeneration = gameGeneration;
					completedWall = null;
					window.__iceWallGameEnded = false;
					await runIceWallSolver();
					lastBoard = app.querySelector?.('[data-component-name="WallBoard"]') || null;
					if (window.__iceWallGameEnded || findIceWallApp() !== app) finishWaitingForRound();
					// Catch a new app mounted during the previous round's last await.
					continue;
				}
				await waitForChange();
			}
		} finally {
			mounts?.disconnect();
			wakeWindow?.();
		}
	}

    watchForIceWall().catch(() => {
      if (masterAllowed()) window.postMessage({type:'COR3_OBSERVABLE_ERROR',source:'ice',code:'SOLVER_FAILED',phase:'run'}, location.origin);
    }).finally(() => {
      window.removeEventListener('message', observeGame);
      if (window.awaitIceWallSolver === awaitCompletion) delete window.awaitIceWallSolver;
      finishWaitingForRound();
      window.__iceWallSolverActive = false;
      lifecycleRun.finish();
    });
})();


