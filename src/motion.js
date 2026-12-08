// ---- Page motion ----
// Reveals, count-ups, the active nav link, the card spotlight and the copy button.
// Reveals change only opacity, blur and clip, never an element's box, so the
// presenter's surfaces stay where the layout puts them.
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// What fades in as it scrolls into view. Items in one group come in one after another.
const GROUPS = [
  ".kicker",
  "main h2",
  ".section-lede",
  ".split p",
  ".strengths .card",
  ".checks li",
  ".flow .node",
  ".tool-group",
  "#work-grid .card",
  ".timeline .card",
  ".fine",
  ".contact > p:not(.kicker):not(.fine), .contact-actions",
  ".footer",
];

function setupReveals() {
  const items = [];
  for (const selector of GROUPS) {
    // Stagger within each section, not across the page.
    const bySection = new Map();
    for (const el of document.querySelectorAll(selector)) {
      const key = el.closest("section");
      const list = bySection.get(key) || [];
      list.push(el);
      bySection.set(key, list);
    }
    for (const list of bySection.values()) {
      list.forEach((el, i) => {
        el.classList.add("rv");
        el.style.setProperty("--d", `${Math.min(i, 12) * 55}ms`);
        items.push(el);
      });
    }
  }
  if (reduce || !("IntersectionObserver" in window)) {
    for (const el of items) el.classList.add("in");
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add("in");
        io.unobserve(e.target);
      }
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0.12 }
  );
  for (const el of items) io.observe(el);
  // The timeline's line draws when its section shows up.
  const tl = document.querySelector(".timeline");
  if (tl) {
    const lio = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) {
        tl.classList.add("drawn");
        lio.disconnect();
      }
    }, { threshold: 0.2 });
    lio.observe(tl);
  }
}

// Hero numbers count up from zero once, keeping their suffix ("yrs", "+", "%").
function countUp() {
  const els = [...document.querySelectorAll("[data-count]")];
  for (const el of els) {
    const m = el.textContent.match(/^([\d.]+)(.*)$/);
    if (!m) continue;
    const end = parseFloat(m[1]);
    const decimals = (m[1].split(".")[1] || "").length;
    const suffix = m[2];
    if (reduce) continue;
    el.style.minWidth = `${el.getBoundingClientRect().width}px`; // no jitter while it counts
    el.textContent = (0).toFixed(decimals) + suffix;
    const start = performance.now() + 700; // after the hero has come in
    const dur = 1400;
    const tick = (now) => {
      const t = Math.min(1, Math.max(0, (now - start) / dur));
      const k = 1 - Math.pow(1 - t, 3);
      el.textContent = (end * k).toFixed(decimals) + suffix;
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}

// The nav link of the section on screen stays underlined.
function activeNav() {
  const links = [...document.querySelectorAll(".sidenav a")];
  const byId = new Map();
  for (const a of links) {
    const id = a.getAttribute("href").slice(1);
    byId.set(id, [...(byId.get(id) || []), a]);
  }
  const sections = [...byId.keys()]
    .map((id) => document.getElementById(id))
    .filter(Boolean)
    .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  let current = null;
  const update = () => {
    const mid = window.innerHeight * 0.4;
    let best = sections[0];
    for (const s of sections) if (s.getBoundingClientRect().top <= mid) best = s;
    if (best === current) return;
    current = best;
    for (const a of links) a.classList.toggle("active", a.getAttribute("href") === `#${best.id}`);
  };
  window.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", update);
  window.addEventListener("load", update); // after the browser restores the scroll position
  update();
  placeLinkFlight();
  window.addEventListener("load", placeLinkFlight);
  window.addEventListener("resize", placeLinkFlight);
}

// Each top link flies to its icon in the side bar: measure the offset to that icon.
// Measured with the page at the top, when the links sit where they are drawn.
function placeLinkFlight() {
  const body = document.body;
  const wasScrolled = body.classList.contains("scrolled");
  body.classList.remove("scrolled");
  const icons = [...document.querySelectorAll(".sidenav a")];
  for (const link of document.querySelectorAll(".nav-links a")) {
    const icon = icons.find((i) => i.getAttribute("href") === link.getAttribute("href"));
    if (!icon) continue;
    const from = link.getBoundingClientRect();
    const to = icon.getBoundingClientRect();
    link.style.setProperty("--fx", `${to.left + to.width / 2 - (from.left + from.width / 2)}px`);
    link.style.setProperty("--fy", `${to.top + to.height / 2 - (from.top + from.height / 2)}px`);
  }
  if (wasScrolled) body.classList.add("scrolled");
}

// A soft light follows the pointer across a project card.
function spotlight() {
  document.addEventListener("pointermove", (e) => {
    const card = e.target.closest?.("a.card");
    if (!card) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty("--mx", `${e.clientX - r.left}px`);
    card.style.setProperty("--my", `${e.clientY - r.top}px`);
  });
}

function copyButtons() {
  for (const btn of document.querySelectorAll("[data-copy]")) {
    const label = btn.textContent;
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.copy);
        btn.textContent = "Copied ✓";
      } catch {
        btn.textContent = "Press Ctrl+C";
      }
      btn.classList.add("done");
      clearTimeout(btn._t);
      btn._t = setTimeout(() => {
        btn.textContent = label;
        btn.classList.remove("done");
      }, 1800);
    });
  }
}

// The statement lights up word by word as it scrolls through the screen.
function wordLight() {
  for (const el of document.querySelectorAll(".statement")) {
    const words = el.textContent.split(/\s+/).filter(Boolean);
    el.textContent = "";
    const spans = words.map((w, i) => {
      const s = document.createElement("span");
      s.className = "word";
      s.textContent = w;
      el.append(s, i < words.length - 1 ? " " : "");
      return s;
    });
    if (reduce) {
      for (const s of spans) s.classList.add("lit");
      continue;
    }
    const update = () => {
      const r = el.getBoundingClientRect();
      const H = window.innerHeight;
      // 0 when the top enters at 85% of the screen, 1 when the bottom reaches 45%.
      const t = Math.min(1, Math.max(0, (H * 0.85 - r.top) / (H * 0.4 + r.height)));
      const n = Math.round(t * spans.length);
      spans.forEach((s, i) => s.classList.toggle("lit", i < n));
    };
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    update();
  }
}

export function startMotion() {
  document.documentElement.classList.add("motion");
  setupReveals();
  wordLight();
  countUp();
  activeNav();
  spotlight();
  copyButtons();
}
