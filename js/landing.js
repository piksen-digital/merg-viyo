/*!
 * Mergi-vyo — landing page interactivity
 * Handles FAQ accordion, mobile menu, and smooth-scroll active states.
 */
(function () {
  'use strict';

  /* ---------- FAQ data + accordion ---------- */
  var FAQS = [
    {
      q: 'What is Mergi-vyo?',
      a: 'Mergi-vyo is a batch SVG generator built for laser cutters, CNC operators, and Etsy makers. You upload one SVG template containing <code>{{placeholders}}</code> and a CSV of order data (typically an Etsy or Shopify export). Mergi-vyo mail-merges them and outputs a ZIP of cut-ready SVG files — one per row — with all text automatically converted to outlined vector paths so there are zero font dependencies.'
    },
    {
      q: 'How does the free tier work, and when do I need to upgrade?',
      a: 'The free plan lets you generate up to <strong>20 rows per export</strong> and includes text-to-path font outlining. If your CSV has more than 20 rows, only the first 20 are processed and the rest are skipped with a clear warning. Upgrade to Pro ($12/mo) or Lifetime ($109 once) for unlimited rows, DXF export, and commercial batch runs.'
    },
    {
      q: 'Will my fonts render correctly in LightBurn and Glowforge?',
      a: 'Yes — that is the core problem Mergi-vyo solves. LightBurn, Glowforge, xTool, and similar software render SVG text using the fonts installed on the operator\'s machine. If your custom font is missing, you get a fallback font, a missing-font dialog, or a ruined cut. Mergi-vyo converts every <code>&lt;text&gt;</code> element to outlined <code>&lt;path&gt;</code> glyphs before zipping, so the output SVG opens identically on every machine with no font requirements at all.'
    },
    {
      q: 'What placeholders can I use in my SVG template?',
      a: 'Any <code>{{Placeholder}}</code> token works. Common examples: <code>{{Name}}</code>, <code>{{Date}}</code>, <code>{{OrderID}}</code>, <code>{{Year}}</code>, <code>{{Message}}</code>. Placeholder names match your CSV column headers and are case-insensitive, so <code>{{name}}</code>, <code>{{Name}}</code>, and <code>{{NAME}}</code> all match a CSV column called "Name". Unknown placeholders are left untouched in the output.'
    },
    {
      q: 'Do you support DXF export for CNC routers?',
      a: 'Yes. DXF export is included on the Pro and Lifetime plans. Each row can output both an .svg and a .dxf file. Curves are flattened to polylines (R12-compatible ASCII DXF) so they import cleanly into older CNC controllers, CAM software, and plasma tables that only accept DXF.'
    },
    {
      q: 'Is my customer data uploaded to a server?',
      a: 'No. All parsing, placeholder replacement, font outlining, and ZIP generation happen entirely in your browser using JavaScript. Your SVG templates and customer CSVs never leave your device. This matters for Etsy seller privacy, GDPR/CCPA compliance, and simply not having to trust a third party with your customer list.'
    },
    {
      q: 'What fonts are bundled, and can I use my own?',
      a: 'Mergi-vyo ships with 13 SIL Open Font License fonts chosen for laser and CNC work: Inter, Roboto, Montserrat, Oswald, Bebas Neue, Anton, Pacifico, Great Vibes, Lobster, Lora, Playfair Display, Ranchers, and Source Code Pro. If your SVG uses a font not on this list, Mergi-vyo falls back to Inter for the outlined version. Future Pro updates will add a custom-font uploader.'
    },
    {
      q: 'How big a CSV can I batch?',
      a: 'The engine processes rows sequentially with progress feedback, so memory stays flat regardless of batch size. Free is capped at 20 rows; Pro and Lifetime have no hard limit and comfortably handle 1,000+ row Etsy back-catalogs in a single run. Very large batches (10,000+) work but may take a few minutes depending on your machine.'
    },
    {
      q: 'How are output files named?',
      a: 'You choose. The default pattern auto-detects OrderID and Name columns and produces files like <code>1041_Aria.svg</code>. You can also specify a custom pattern using <code>{OrderID}_{Name}.svg</code> or any combination of CSV columns plus <code>{index}</code>. Filenames are sanitized to be filesystem-safe across macOS, Windows, and Linux.'
    },
    {
      q: 'Can I use Mergi-vyo for commercial work?',
      a: 'Yes. The Pro and Lifetime plans explicitly include commercial use. The free plan is fine for trying the tool and for small craft-fair runs. All output SVGs and DXFs are yours to sell, cut, and distribute — there is no watermark and no attribution requirement.'
    }
  ];

  function renderFaqs() {
    var list = document.getElementById('faqList');
    if (!list) return;
    var html = '';
    for (var i = 0; i < FAQS.length; i++) {
      html += '<div class="faq-item" id="faq-' + i + '">' +
        '<button class="faq-q" aria-expanded="false" aria-controls="faq-a-' + i + '">' +
        '<span>' + escapeHtml(FAQS[i].q) + '</span>' +
        '<svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>' +
        '</button>' +
        '<div class="faq-a" id="faq-a-' + i + '" role="region"><div class="faq-a-inner">' + FAQS[i].a + '</div></div>' +
        '</div>';
    }
    list.innerHTML = html;

    var items = list.querySelectorAll('.faq-item');
    items.forEach(function (item) {
      var btn = item.querySelector('.faq-q');
      btn.addEventListener('click', function () {
        var isOpen = item.classList.contains('open');
        // close all
        items.forEach(function (it) {
          it.classList.remove('open');
          it.querySelector('.faq-q').setAttribute('aria-expanded', 'false');
        });
        if (!isOpen) {
          item.classList.add('open');
          btn.setAttribute('aria-expanded', 'true');
        }
      });
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------- Mobile menu ---------- */
  function initMobileMenu() {
    var btn = document.getElementById('mobileMenuBtn');
    var menu = document.getElementById('mobileMenu');
    if (!btn || !menu) return;
    btn.addEventListener('click', function () {
      menu.classList.toggle('open');
    });
    menu.querySelectorAll('a').forEach(function (a) {
      a.addEventListener('click', function () { menu.classList.remove('open'); });
    });
  }

  /* ---------- Active nav link on scroll (lightweight) ---------- */
  function initScrollSpy() {
    var links = document.querySelectorAll('.nav-links a');
    var sections = [];
    links.forEach(function (l) {
      var href = l.getAttribute('href');
      if (href && href.indexOf('#') === 0 && href.length > 1) {
        var el = document.querySelector(href);
        if (el) sections.push({ link: l, el: el });
      }
    });
    if (!sections.length) return;
    var ticking = false;
    window.addEventListener('scroll', function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () {
        var y = window.scrollY + 100;
        var current = null;
        for (var i = 0; i < sections.length; i++) {
          if (sections[i].el.offsetTop <= y) current = sections[i];
        }
        links.forEach(function (l) { l.style.color = ''; });
        if (current) current.link.style.color = 'var(--text)';
        ticking = false;
      });
    }, { passive: true });
  }

  document.addEventListener('DOMContentLoaded', function () {
    renderFaqs();
    initMobileMenu();
    initScrollSpy();
  });
})();
