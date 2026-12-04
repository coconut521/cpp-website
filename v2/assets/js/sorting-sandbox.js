/* ============================================================
 * sorting-sandbox.js — Manual sorting demo board (drag & drop)
 * A classroom tool: the teacher arranges cards by hand to walk
 * through a sorting algorithm on the projector.
 *
 * Host markup:
 *   <div class="widget-sortsandbox">
 *     <script type="application/json" class="sandbox-data">
 *       { "values": [5, 2, 8, 1, 9, 3] }
 *     </script>
 *   </div>
 *   (the JSON block is optional; defaults are used when absent)
 *
 * Behaviour:
 *   - N cards (2..8, default 6) sit in fixed slots labelled a[0..N-1].
 *   - Drag a card onto the middle of another card = swap the two.
 *     Drop it near the left/right edge of a card = insert there and
 *     shift the rest (models insertion sort's shifting).
 *   - Double-click / Enter on a card edits its value in place.
 *   - "提示框" (boxes) are draggable, resizable overlays; a box
 *     highlights every card it geometrically covers.
 *   - "指示箭头" (arrows) live on a ruler above the board, snap to a
 *     free slot on drop and point down at that slot (the index), so
 *     they keep pointing at a[i] while values move. Labels editable.
 *   - 打乱 shuffles values; 重置 restores the initial board and
 *     clears all annotations.
 *
 * Constraints: pure static site, must run over file:// — IIFE +
 * window global, no modules, no fetch, no localStorage. All board
 * geometry is stored in rem units so the panel scales with the
 * root font size (presentation mode / font-size controls).
 * Exposes: window.SortSandbox
 * ============================================================ */
(function () {
  "use strict";

  var MAX_BOXES = 5;
  var MIN_VAL = -999, MAX_VAL = 999;
  var DEFAULT_VALUES = [5, 2, 8, 1, 9, 3];
  var ARROW_LABELS = ["i", "j", "min", "key", "p", "q", "t"];

  function rem() {
    return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  }
  function px(remUnits) { return (remUnits * rem()) + "px"; }
  function toRem(pxUnits) { return pxUnits / rem(); }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  /* ------------------------------------------------------------------
   * One board per .widget-sortsandbox host.
   * ------------------------------------------------------------------ */
  function initHost(host) {
    if (host.getAttribute("data-rendered") === "1") return;
    host.setAttribute("data-rendered", "1");

    /* ---------- config ---------- */
    var startValues = DEFAULT_VALUES.slice();
    var dataEl = host.querySelector("script.sandbox-data");
    if (dataEl) {
      try {
        var d = JSON.parse(dataEl.textContent);
        if (Array.isArray(d.values) && d.values.length >= 2 && d.values.length <= 8) {
          startValues = d.values.map(function (x) { return clamp(Math.round(Number(x) || 0), MIN_VAL, MAX_VAL); });
        }
      } catch (e) { /* malformed config: fall back to defaults */ }
    }
    var n = startValues.length;

    /* ---------- mutable state ----------
     * cards: ordered array of { uid, value } — uid survives swaps so
     * keyboard focus can follow the card after a re-render.
     * boxes: { x, y, w, h, label } in rem units (auto-scales).
     * arrows: { slot, label } — slot-bound (the index, not the value). */
    var cards = startValues.map(function (v, i) { return { uid: i, value: v }; });
    var boxes = [];
    var arrows = [];
    var nextArrowLabel = 0;

    /* ---------- build DOM ---------- */
    var root = document.createElement("div");
    root.className = "ssb-root";
    root.innerHTML =
      '<div class="ssb-toolbar">' +
      '<button type="button" class="btn btn-small" data-op="box">＋ 提示框</button>' +
      '<button type="button" class="btn btn-small" data-op="arrow">＋ 指示箭头</button>' +
      '<button type="button" class="btn btn-small" data-op="shuffle">打乱</button>' +
      '<button type="button" class="btn btn-small" data-op="reset">重置</button>' +
      '<span class="ssb-tip" role="status"></span>' +
      "</div>" +
      '<div class="ssb-board">' +
      '<div class="ssb-ruler"></div>' +
      '<div class="ssb-slots"></div>' +
      "</div>" +
      '<div class="ssb-hint">拖卡片到另一张卡中间＝交换；拖到卡片左右边缘＝插入平移；' +
      "双击卡片可改数值；框和箭头均可拖动，点 ✕ 删除。目标：从小到大。</div>";
    host.appendChild(root);

    var board = root.querySelector(".ssb-board");
    var ruler = root.querySelector(".ssb-ruler");
    var slotsEl = root.querySelector(".ssb-slots");
    var tipEl = root.querySelector(".ssb-tip");

    /* ---------- helpers ---------- */
    var tipTimer = null;
    function flashTip(msg) {
      tipEl.textContent = msg;
      tipEl.classList.add("ssb-show");
      if (tipTimer) clearTimeout(tipTimer);
      tipTimer = setTimeout(function () { tipEl.classList.remove("ssb-show"); }, 2800);
    }

    function boardRect() { return board.getBoundingClientRect(); }

    /* Slot rects/centers in board-relative px, measured live. */
    function slotRects() {
      var b = boardRect();
      var out = [];
      Array.prototype.forEach.call(slotsEl.children, function (s) {
        var r = s.getBoundingClientRect();
        out.push({ left: r.left - b.left, top: r.top - b.top, width: r.width, height: r.height });
      });
      return out;
    }
    function slotCenters() {
      return slotRects().map(function (r) { return r.left + r.width / 2; });
    }

    /* ---------- card rendering ---------- */
    function renderCards() {
      slotsEl.textContent = "";
      for (var i = 0; i < n; i++) {
        var slot = document.createElement("div");
        slot.className = "ssb-slot";

        var card = document.createElement("div");
        card.className = "ssb-card";
        card.setAttribute("data-pos", String(i));
        card.setAttribute("data-uid", String(cards[i].uid));
        card.setAttribute("role", "button");
        card.setAttribute("tabindex", "0");
        card.setAttribute("aria-label", "a[" + i + "]，值 " + cards[i].value + "，左右方向键与相邻卡片交换，回车改数值");

        var val = document.createElement("span");
        val.className = "ssb-card-val";
        val.textContent = String(cards[i].value);
        card.appendChild(val);

        var cap = document.createElement("span");
        cap.className = "ssb-slot-cap";
        cap.textContent = "a[" + i + "]";

        slot.appendChild(card);
        slot.appendChild(cap);
        slotsEl.appendChild(slot);
      }
    }

    /* ---------- box rendering ---------- */
    function renderBoxes() {
      Array.prototype.forEach.call(board.querySelectorAll(".ssb-box"), function (el) { el.remove(); });
      boxes.forEach(function (b, idx) {
        var el = document.createElement("div");
        el.className = "ssb-box";
        el.style.left = px(b.x);
        el.style.top = px(b.y);
        el.style.width = px(b.w);
        el.style.height = px(b.h);

        var lab = document.createElement("input");
        lab.type = "text";
        lab.className = "ssb-box-label";
        lab.maxLength = 8;
        lab.value = b.label;
        lab.setAttribute("aria-label", "提示框文字");
        lab.addEventListener("input", function () { b.label = lab.value; });

        var x = document.createElement("button");
        x.type = "button";
        x.className = "ssb-x";
        x.textContent = "✕";
        x.setAttribute("aria-label", "删除提示框");
        x.addEventListener("click", function () {
          boxes.splice(idx, 1);
          renderBoxes(); reframe();
        });

        var grip = document.createElement("div");
        grip.className = "ssb-grip";
        grip.title = "拖动右下角调整大小";

        el.appendChild(lab);
        el.appendChild(x);
        el.appendChild(grip);
        board.appendChild(el);

        el.addEventListener("pointerdown", function (ev) {
          if (ev.button !== 0 || ev.target === lab || ev.target === x || ev.target === grip) return;
          startBoxDrag(ev, el, b);
        });
        grip.addEventListener("pointerdown", function (ev) {
          if (ev.button !== 0) return;
          startBoxResize(ev, el, b);
        });
      });
    }

    /* A box "frames" every card it geometrically covers. */
    function reframe() {
      var bRect = boardRect();
      var rm = rem();
      var cardNodes = [];
      Array.prototype.forEach.call(slotsEl.querySelectorAll(".ssb-card"), function (c) {
        var r = c.getBoundingClientRect();
        cardNodes.push({
          node: c,
          left: r.left - bRect.left, top: r.top - bRect.top,
          right: r.right - bRect.left, bottom: r.bottom - bRect.top
        });
      });
      Array.prototype.forEach.call(cardNodes.map(function (c) { return c.node; }), function (node) {
        node.classList.remove("ssb-framed");
      });
      boxes.forEach(function (b) {
        var bl = b.x * rm, bt = b.y * rm, br = bl + b.w * rm, bb = bt + b.h * rm;
        cardNodes.forEach(function (c) {
          if (Math.min(c.right, br) - Math.max(c.left, bl) > 4 &&
              Math.min(c.bottom, bb) - Math.max(c.top, bt) > 4) {
            c.node.classList.add("ssb-framed");
          }
        });
      });
    }

    function startBoxDrag(ev, el, b) {
      var startX = ev.clientX, startY = ev.clientY;
      var bx = b.x, by = b.y;
      var raf = null;
      el.setPointerCapture(ev.pointerId);
      el.classList.add("ssb-active");
      function bounds() {
        var r = boardRect();
        return {
          minX: 0, minY: 0,
          maxX: toRem(r.width) - b.w, maxY: toRem(r.height) - b.h
        };
      }
      function onMove(e) {
        b.x = clamp(bx + toRem(e.clientX - startX), bounds().minX, bounds().maxX);
        b.y = clamp(by + toRem(e.clientY - startY), bounds().minY, bounds().maxY);
        el.style.left = px(b.x);
        el.style.top = px(b.y);
        if (!raf) raf = requestAnimationFrame(function () { raf = null; reframe(); });
      }
      function onEnd() {
        el.classList.remove("ssb-active");
        el.removeEventListener("pointermove", onMove);
        el.removeEventListener("pointerup", onEnd);
        el.removeEventListener("pointercancel", onEnd);
        reframe();
      }
      el.addEventListener("pointermove", onMove);
      el.addEventListener("pointerup", onEnd);
      el.addEventListener("pointercancel", onEnd);
      ev.preventDefault();
    }

    function startBoxResize(ev, el, b) {
      var startX = ev.clientX, startY = ev.clientY;
      var bw = b.w, bh = b.h;
      el.setPointerCapture(ev.pointerId);
      el.classList.add("ssb-active");
      function onMove(e) {
        b.w = clamp(bw + toRem(e.clientX - startX), 3, toRem(boardRect().width) - b.x);
        b.h = clamp(bh + toRem(e.clientY - startY), 2.4, toRem(boardRect().height) - b.y);
        el.style.width = px(b.w);
        el.style.height = px(b.h);
      }
      function onEnd() {
        el.classList.remove("ssb-active");
        el.removeEventListener("pointermove", onMove);
        el.removeEventListener("pointerup", onEnd);
        el.removeEventListener("pointercancel", onEnd);
        reframe();
      }
      el.addEventListener("pointermove", onMove);
      el.addEventListener("pointerup", onEnd);
      el.addEventListener("pointercancel", onEnd);
      ev.preventDefault();
    }

    /* ---------- arrow rendering ---------- */
    function renderArrows() {
      ruler.textContent = "";
      var centers = slotCenters();
      arrows.forEach(function (a, idx) {
        var el = document.createElement("div");
        el.className = "ssb-arrow";
        if (centers[a.slot] !== undefined) {
          el.style.left = px(toRem(centers[a.slot]) - 1.1);
        }

        var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 20 30");
        svg.setAttribute("aria-hidden", "true");
        svg.innerHTML = '<line x1="10" y1="2" x2="10" y2="19"></line>' +
                        '<polygon points="4,17 16,17 10,28"></polygon>';
        el.appendChild(svg);

        var lab = document.createElement("input");
        lab.type = "text";
        lab.className = "ssb-arrow-label";
        lab.maxLength = 4;
        lab.value = a.label;
        lab.setAttribute("aria-label", "箭头标签");
        lab.addEventListener("input", function () { a.label = lab.value; });

        var x = document.createElement("button");
        x.type = "button";
        x.className = "ssb-x";
        x.textContent = "✕";
        x.setAttribute("aria-label", "删除箭头");
        x.addEventListener("click", function () {
          arrows.splice(idx, 1);
          renderArrows();
        });

        el.appendChild(lab);
        el.appendChild(x);
        ruler.appendChild(el);

        el.addEventListener("pointerdown", function (ev) {
          if (ev.button !== 0 || ev.target === lab || ev.target === x) return;
          startArrowDrag(ev, el, a);
        });
      });
    }

    /* Drag horizontally; on release snap to the nearest free slot so
     * two arrows never cover the same index. */
    function startArrowDrag(ev, el, a) {
      var startX = ev.clientX;
      var baseLeft = parseFloat(el.style.left) || 0;
      el.setPointerCapture(ev.pointerId);
      el.classList.add("ssb-active");
      function onMove(e) {
        el.style.left = (baseLeft + (e.clientX - startX)) + "px";
      }
      function onEnd(e) {
        el.classList.remove("ssb-active");
        el.removeEventListener("pointermove", onMove);
        el.removeEventListener("pointerup", onEnd);
        el.removeEventListener("pointercancel", onEnd);
        var centers = slotCenters();
        var r = boardRect();
        var mid = e.clientX - r.left;
        var ideal = 0, best = 1e9;
        centers.forEach(function (c, i) {
          var d = Math.abs(c - mid);
          if (d < best) { best = d; ideal = i; }
        });
        var taken = {};
        arrows.forEach(function (o) { taken[o.slot] = true; });
        if (taken[ideal] !== undefined) {
          for (var k = 1; k < n; k++) {
            if (ideal + k < n && taken[ideal + k] === undefined) { ideal = ideal + k; break; }
            if (ideal - k >= 0 && taken[ideal - k] === undefined) { ideal = ideal - k; break; }
          }
        }
        a.slot = ideal;
        renderArrows();
      }
      el.addEventListener("pointermove", onMove);
      el.addEventListener("pointerup", onEnd);
      el.addEventListener("pointercancel", onEnd);
      ev.preventDefault();
    }

    /* ---------- toolbar actions ---------- */
    function firstFreeSlot() {
      var taken = {};
      arrows.forEach(function (o) { taken[o.slot] = true; });
      for (var i = 0; i < n; i++) if (taken[i] === undefined) return i;
      return -1;
    }

    root.querySelector(".ssb-toolbar").addEventListener("click", function (ev) {
      var b = ev.target.closest ? ev.target.closest("[data-op]") : null;
      if (!b) return;
      var op = b.getAttribute("data-op");
      if (op === "box") {
        if (boxes.length >= MAX_BOXES) { flashTip("提示框最多 " + MAX_BOXES + " 个，先删掉一个再试。"); return; }
        var r = slotRects()[0];
        var pad = 0.45;
        boxes.push({
          x: toRem(r.left) - pad, y: toRem(r.top) - pad,
          w: toRem(r.width) + pad * 2, h: toRem(r.height) + pad * 2,
          label: "提示"
        });
        renderBoxes(); reframe();
        flashTip("已添加提示框：拖动移动、右下角拖动调大小，可以框住多张卡片。");
      } else if (op === "arrow") {
        if (arrows.length >= n) { flashTip("每个下标上方只能有一个箭头，" + n + " 个已放满，先删掉一个再试。"); return; }
        var slot = firstFreeSlot();
        if (slot < 0) { flashTip("箭头已放满，先删掉一个再试。"); return; }
        arrows.push({ slot: slot, label: ARROW_LABELS[nextArrowLabel++ % ARROW_LABELS.length] });
        renderArrows();
        flashTip("已添加箭头：沿横条左右拖动，箭头会吸附到最近空闲的下标上。");
      } else if (op === "shuffle") {
        for (var i = n - 1; i > 0; i--) {
          var j = Math.floor(Math.random() * (i + 1));
          var t = cards[i]; cards[i] = cards[j]; cards[j] = t;
        }
        renderCards(); reframe();
        flashTip("已打乱，开始演示吧。");
      } else if (op === "reset") {
        cards = startValues.map(function (v, i) { return { uid: i, value: v }; });
        boxes = [];
        arrows = [];
        nextArrowLabel = 0;
        renderCards(); renderBoxes(); renderArrows(); reframe();
        flashTip("已重置为初始数组，标注已清空。");
      }
    });

    /* ---------- card interaction (delegated) ---------- */
    var drag = null;

    function markDrop(target, zone) {
      Array.prototype.forEach.call(slotsEl.children, function (s, i) {
        s.classList.remove("ssb-drop-swap", "ssb-drop-ins-l", "ssb-drop-ins-r");
        if (i === target && zone) s.classList.add(zone === "swap" ? "ssb-drop-swap" : zone);
      });
    }

    function applyDrop() {
      var from = drag.pos, t = drag.target, zone = drag.zone;
      if (t === undefined || zone === null || t === from) return false;
      if (zone === "swap") {
        var tmp = cards[from]; cards[from] = cards[t]; cards[t] = tmp;
        return true;
      }
      var to = zone === "ssb-drop-ins-l" ? t : t + 1;
      if (to === from || to === from + 1) return false;
      var moved = cards.splice(from, 1)[0];
      if (to > from) to--;
      cards.splice(to, 0, moved);
      return true;
    }

    function onCardDown(ev, card) {
      if (ev.button !== 0 || ev.target.tagName === "INPUT") return;
      drag = {
        node: card,
        pos: Number(card.getAttribute("data-pos")),
        startX: ev.clientX, startY: ev.clientY,
        rects: slotRects(),
        zone: null, target: undefined
      };
      card.setPointerCapture(ev.pointerId);
      card.classList.add("ssb-lift");
      ev.preventDefault();
    }

    function onCardMove(ev) {
      if (!drag) return;
      var dx = ev.clientX - drag.startX, dy = ev.clientY - drag.startY;
      if (Math.hypot(dx, dy) < 3) return;
      drag.node.style.transform = "translate(" + dx + "px," + dy + "px)";
      var bRect = boardRect();
      var pxx = ev.clientX - bRect.left, pyy = ev.clientY - bRect.top;
      var t = 0, best = 1e9;
      drag.rects.forEach(function (r, i) {
        var cx = clamp(pxx, r.left, r.left + r.width);
        var cy = clamp(pyy, r.top, r.top + r.height);
        var d = Math.hypot(pxx - cx, pyy - cy);
        if (d < best) { best = d; t = i; }
      });
      var r = drag.rects[t];
      var rel = (pxx - r.left) / r.width;
      var zone = rel < 0.3 ? "ssb-drop-ins-l" : (rel > 0.7 ? "ssb-drop-ins-r" : "swap");
      if (t === drag.pos) zone = null;
      drag.target = t;
      drag.zone = zone;
      markDrop(t, zone);
    }

    function onCardUp() {
      if (!drag) return;
      var changed = applyDrop();
      drag.node.style.transform = "";
      drag.node.classList.remove("ssb-lift");
      markDrop(-1, null);
      var uid = drag.node.getAttribute("data-uid");
      drag = null;
      if (changed) {
        renderCards(); reframe();
        /* keep keyboard focus on the same card after re-render */
        var again = slotsEl.querySelector('.ssb-card[data-uid="' + uid + '"]');
        if (again) again.focus({ preventScroll: true });
      }
    }

    slotsEl.addEventListener("pointerdown", function (ev) {
      var card = ev.target.closest ? ev.target.closest(".ssb-card") : null;
      if (card) onCardDown(ev, card);
    });
    slotsEl.addEventListener("pointermove", onCardMove);
    slotsEl.addEventListener("pointerup", onCardUp);
    slotsEl.addEventListener("pointercancel", onCardUp);

    /* In-place value editing: double-click or Enter. */
    function editValue(card) {
      if (card.querySelector("input")) return;
      var pos = Number(card.getAttribute("data-pos"));
      var cur = cards[pos].value;
      var inp = document.createElement("input");
      inp.type = "number";
      inp.className = "ssb-edit";
      inp.value = String(cur);
      inp.setAttribute("aria-label", "修改 a[" + pos + "] 的值");
      card.textContent = "";
      card.appendChild(inp);
      inp.focus();
      inp.select();
      var done = false;
      function commit(save) {
        if (done) return;
        done = true;
        if (save) {
          var v = Math.round(Number(inp.value));
          if (!isNaN(v)) cards[pos].value = clamp(v, MIN_VAL, MAX_VAL);
        }
        renderCards(); reframe();
      }
      inp.addEventListener("keydown", function (e) {
        e.stopPropagation();
        if (e.key === "Enter") commit(true);
        else if (e.key === "Escape") commit(false);
      });
      inp.addEventListener("blur", function () { commit(true); });
    }

    slotsEl.addEventListener("dblclick", function (ev) {
      var card = ev.target.closest ? ev.target.closest(".ssb-card") : null;
      if (card) editValue(card);
    });

    /* Keyboard fallback: focus a card, ←/→ swaps with the neighbour. */
    slotsEl.addEventListener("keydown", function (ev) {
      var card = ev.target.closest ? ev.target.closest(".ssb-card") : null;
      if (!card) return;
      var pos = Number(card.getAttribute("data-pos"));
      if (ev.key === "ArrowLeft" && pos > 0) {
        var t = cards[pos - 1]; cards[pos - 1] = cards[pos]; cards[pos] = t;
        renderCards(); reframe();
        slotsEl.querySelector('.ssb-card[data-uid="' + card.getAttribute("data-uid") + '"]')
          .focus({ preventScroll: true });
        ev.preventDefault();
      } else if (ev.key === "ArrowRight" && pos < n - 1) {
        var t2 = cards[pos + 1]; cards[pos + 1] = cards[pos]; cards[pos] = t2;
        renderCards(); reframe();
        slotsEl.querySelector('.ssb-card[data-uid="' + card.getAttribute("data-uid") + '"]')
          .focus({ preventScroll: true });
        ev.preventDefault();
      } else if (ev.key === "Enter") {
        editValue(card);
        ev.preventDefault();
      }
    });

    /* ---------- relayout on size / font changes ----------
     * Box geometry is stored in rem units, so re-rendering with the
     * live rem() makes everything track root font-size changes
     * (presentation mode, font-size controls). */
    var rafPending = false;
    function relayout() {
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(function () {
        rafPending = false;
        renderBoxes();
        renderArrows();
        reframe();
      });
    }
    window.addEventListener("resize", relayout);
    new MutationObserver(relayout).observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
    new MutationObserver(relayout).observe(document.body, { attributes: true, attributeFilter: ["class"] });

    /* ---------- first paint ---------- */
    renderCards();
    renderBoxes();
    renderArrows();
    reframe();
  }

  function init() {
    Array.prototype.forEach.call(document.querySelectorAll(".widget-sortsandbox"), initHost);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

  window.SortSandbox = { init: init };
})();
