const slider = document.getElementById("heroSlider");
const slides = slider ? slider.querySelectorAll(".slide") : [];
const dots = document.getElementById("sliderDots");
const dotButtons = dots ? dots.querySelectorAll("button") : [];

let currentSlide = 0;
let sliderTimer = null;

function showSlide(index) {
  slides.forEach((slide, i) => {
    slide.classList.toggle("active", i === index);
  });

  dotButtons.forEach((dot, i) => {
    dot.classList.toggle("active", i === index);
  });

  currentSlide = index;
}

function nextSlide() {
  if (!slides.length) {
    return;
  }
  const next = (currentSlide + 1) % slides.length;
  showSlide(next);
}

function startSlider() {
  if (sliderTimer || !slides.length) {
    return;
  }
  sliderTimer = setInterval(nextSlide, 5000);
}

function stopSlider() {
  if (!sliderTimer) {
    return;
  }
  clearInterval(sliderTimer);
  sliderTimer = null;
}

dotButtons.forEach((dot) => {
  dot.addEventListener("click", () => {
    const index = Number(dot.dataset.index || 0);
    showSlide(index);
  });
});

if (slider) {
  slider.addEventListener("mouseenter", stopSlider);
  slider.addEventListener("mouseleave", startSlider);
}

startSlider();

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getCurrentQueryParams() {
  return new URLSearchParams(window.location.search);
}

function buildProductUrl(product) {
  const key = product.slug || product.id || "";
  if (!key) {
    return "/product.html";
  }
  return `/product/${encodeURIComponent(key)}`;
}

function formatPrice(product) {
  const currency = (product.currency || "USD").toUpperCase();
  const regular = Number(product.regularPrice);
  const sale = product.salePrice != null ? Number(product.salePrice) : null;
  const value = Number.isFinite(sale) ? sale : regular;
  if (!Number.isFinite(value)) {
    return "";
  }
  return `${currency} ${value}`;
}

function buildCardGroup(product) {
  const groups = ["main"];
  if (product.featured) {
    groups.push("featured");
  }
  if (product.hot) {
    groups.push("hot");
  }
  return groups.join(" ");
}

function renderProductCard(product, index) {
  const name = escapeHtml(product.name || "Unnamed Product");
  const group = escapeHtml(buildCardGroup(product));
  const price = escapeHtml(formatPrice(product) || "Please Contact");
  const shortDescription = escapeHtml(product.shortDescription || "");
  const thumbClass = `thumb-${(index % 8) + 1}`;
  const link = buildProductUrl(product);

  const imageSection = product.imageUrl
    ? `<img class="product-image" src="${escapeHtml(product.imageUrl)}" alt="${name}">`
    : `<div class="thumb ${thumbClass}"><span>Product Image</span></div>`;

  const moqText = product.stockQuantity != null
    ? `MOQ: ${escapeHtml(product.stockQuantity)} Pieces`
    : "MOQ: 10 Pieces";

  return `
    <article class="product-card" data-group="${group}">
      ${imageSection}
      <h3>${name}</h3>
      ${shortDescription ? `<p class="card-summary">${shortDescription}</p>` : ""}
      <p class="price">${price} / Piece</p>
      <p class="moq">${moqText}</p>
      <a href="${link}" class="card-link">View Details</a>
    </article>
  `;
}

function buildCertificateCard(pdfUrl, item, index) {
  const page = Number(item.page || (index + 1));
  const imageUrl = String(item.imageUrl || "");
  const detailUrl = `${pdfUrl}#page=${page}`;

  if (!imageUrl) {
    return "";
  }

  return `
    <article class="cert-item">
      <img src="${escapeHtml(imageUrl)}" alt="Certificate page ${page}" loading="lazy">
      <a class="cert-link" href="${escapeHtml(detailUrl)}" target="_blank" rel="noopener">Certificate Page ${page}</a>
    </article>
  `;
}

function initCertificateAutoScroll(scroller) {
  let timer = null;
  const intervalMs = 3400;
  const getScrollStep = () => Math.max(260, Math.floor(scroller.clientWidth * 0.85));

  function tick() {
    if (scroller.scrollWidth <= scroller.clientWidth + 2) {
      return;
    }
    const atEnd = scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 4;
    if (atEnd) {
      scroller.scrollTo({ left: 0, behavior: "smooth" });
    } else {
      scroller.scrollBy({ left: getScrollStep(), behavior: "smooth" });
    }
  }

  function start() {
    if (timer) {
      return;
    }
    timer = setInterval(tick, intervalMs);
  }

  function stop() {
    if (!timer) {
      return;
    }
    clearInterval(timer);
    timer = null;
  }

  scroller.addEventListener("mouseenter", stop);
  scroller.addEventListener("mouseleave", start);
  scroller.addEventListener("touchstart", stop, { passive: true });
  scroller.addEventListener("touchend", start, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stop();
      return;
    }
    start();
  });

  start();
}

async function initCertificatesViewer() {
  const section = document.getElementById("certificates");
  if (!section) {
    return;
  }

  const scroller = section.querySelector("[data-cert-scroll]");
  if (!scroller) {
    return;
  }

  const pdfUrl = String(section.dataset.pdf || "assets/certs/certificate-report.pdf");
  const manifestUrl = "assets/certs/cert-manifest.json";
  const summaryNode = document.getElementById("certSummary");
  const prevButton = section.querySelector("[data-cert-nav='prev']");
  const nextButton = section.querySelector("[data-cert-nav='next']");
  const getScrollStep = () => Math.max(260, Math.floor(scroller.clientWidth * 0.85));

  if (prevButton && nextButton) {
    prevButton.addEventListener("click", () => {
      scroller.scrollBy({ left: -getScrollStep(), behavior: "smooth" });
    });
    nextButton.addEventListener("click", () => {
      scroller.scrollBy({ left: getScrollStep(), behavior: "smooth" });
    });
  }

  scroller.addEventListener("wheel", (event) => {
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) {
      return;
    }
    event.preventDefault();
    scroller.scrollBy({ left: event.deltaY });
  }, { passive: false });

  try {
    const response = await fetch(manifestUrl, { cache: "no-store" });
    if (!response.ok) {
      throw new Error("Manifest not found");
    }

    const data = await response.json();
    const items = Array.isArray(data.items) ? data.items.filter((item) => item && item.imageUrl) : [];

    if (items.length < 1) {
      throw new Error("No certificate images");
    }

    const cards = [];
    for (let index = 0; index < items.length; index += 1) {
      cards.push(buildCertificateCard(pdfUrl, items[index], index));
    }
    scroller.innerHTML = cards.filter(Boolean).join("");

    if (summaryNode) {
      summaryNode.textContent = `Total ${items.length} certificate pages. Auto-rotating carousel is enabled.`;
    }

    initCertificateAutoScroll(scroller);
  } catch (error) {
    scroller.innerHTML = `
      <article class="cert-item cert-empty">
        Failed to load certificate images.<br>
        <a href="${escapeHtml(pdfUrl)}" target="_blank" rel="noopener">Open Source PDF</a>
      </article>
    `;
    if (summaryNode) {
      summaryNode.textContent = "Certificate image manifest not available.";
    }
  }
}

function initSiteSearch() {
  const forms = document.querySelectorAll("form.site-search[data-site-search='true']");
  const query = getCurrentQueryParams().get("search") || "";

  forms.forEach((form) => {
    const input = form.querySelector("input[name='search']");
    const select = form.querySelector("select[name='scope']");

    if (input && query && !input.value.trim()) {
      input.value = query;
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const searchValue = input ? String(input.value || "").trim() : "";
      const scope = select ? String(select.value || "local") : "local";

      if (!searchValue) {
        window.location.href = "products.html";
        return;
      }

      if (scope === "global") {
        const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(`${searchValue} site:made-in-china.com`)}`;
        window.open(searchUrl, "_blank", "noopener");
        return;
      }

      const target = new URL("/products.html", window.location.origin);
      target.searchParams.set("search", searchValue);
      target.searchParams.set("page", "1");
      window.location.href = `${target.pathname}${target.search}`;
    });
  });
}

const tabs = document.getElementById("productTabs");
const productsGrid = document.getElementById("productsGrid");

function applyProductFilter(target) {
  if (!tabs || !productsGrid) {
    return;
  }
  productsGrid.querySelectorAll(".product-card").forEach((card) => {
    const groups = (card.dataset.group || "").split(" ");
    const show = target === "all" || groups.includes(target);
    card.classList.toggle("hidden", !show);
  });
}

function setupProductTabs() {
  if (!tabs || !productsGrid) {
    return;
  }
  tabs.querySelectorAll("button").forEach((button) => {
    button.addEventListener("click", () => {
      const target = button.dataset.tab || "all";

      tabs.querySelectorAll("button").forEach((btn) => {
        btn.classList.toggle("active", btn === button);
      });

      applyProductFilter(target);
    });
  });
}

function buildPaginationLink(page, searchKeyword) {
  const params = new URLSearchParams();
  params.set("page", String(page));
  if (searchKeyword) {
    params.set("search", searchKeyword);
  }
  return `products.html?${params.toString()}`;
}

function renderPagination(currentPage, totalPages, searchKeyword) {
  const paginationNode = document.querySelector(".pagination");
  if (!paginationNode) {
    return;
  }

  if (totalPages <= 1) {
    paginationNode.innerHTML = "";
    return;
  }

  const links = [];
  const start = Math.max(1, currentPage - 2);
  const end = Math.min(totalPages, start + 4);

  if (currentPage > 1) {
    links.push(`<a class="page-link prev" href="${buildPaginationLink(currentPage - 1, searchKeyword)}">Prev</a>`);
  }

  for (let page = start; page <= end; page += 1) {
    const currentClass = page === currentPage ? "current" : "";
    links.push(`<a class="page-link ${currentClass}" href="${buildPaginationLink(page, searchKeyword)}">${page}</a>`);
  }

  if (currentPage < totalPages) {
    links.push(`<a class="page-link next" href="${buildPaginationLink(currentPage + 1, searchKeyword)}">Next</a>`);
  }

  paginationNode.innerHTML = links.join("");
}

async function hydrateProductsFromApi() {
  if (!productsGrid || productsGrid.dataset.source !== "api") {
    return;
  }

  const query = getCurrentQueryParams();
  const pageSize = Number(productsGrid.dataset.pageSize || 12);
  const currentPage = Math.max(1, Number(query.get("page") || 1));
  const searchKeyword = String(query.get("search") || "").trim();

  const apiParams = new URLSearchParams();
  apiParams.set("page", String(currentPage));
  apiParams.set("pageSize", String(pageSize));
  if (searchKeyword) {
    apiParams.set("search", searchKeyword);
  }

  try {
    const response = await fetch(`/api/products?${apiParams.toString()}`);
    if (!response.ok) {
      return;
    }

    const data = await response.json();
    if (!Array.isArray(data.items) || data.items.length === 0) {
      productsGrid.innerHTML = `<p>No products found${searchKeyword ? ` for "${escapeHtml(searchKeyword)}"` : ""}.</p>`;
      const totalNodeEmpty = document.getElementById("productTotal");
      if (totalNodeEmpty) {
        totalNodeEmpty.textContent = "0 Products Found";
      }
      renderPagination(1, 1, searchKeyword);
      return;
    }

    productsGrid.innerHTML = data.items.map((item, index) => renderProductCard(item, index)).join("");

    const totalNode = document.getElementById("productTotal");
    if (totalNode && typeof data.total === "number") {
      if (searchKeyword) {
        totalNode.textContent = `${data.total} Products Found for "${searchKeyword}"`;
      } else {
        totalNode.textContent = `${data.total} Products Found`;
      }
    }

    renderPagination(Number(data.page || 1), Number(data.totalPages || 1), searchKeyword);
  } catch (error) {
    // Keep static fallback cards when API is unavailable.
  }
}

function mapContactError(message) {
  const msg = String(message || "");
  if (msg === "Valid email is required") {
    return "Please enter a valid email address.";
  }
  if (msg === "Message must be at least 8 characters") {
    return "Message must contain at least 8 characters.";
  }
  return msg || "Failed to submit inquiry. Please try again.";
}

function initContactForms() {
  const forms = document.querySelectorAll("form.js-contact-form");
  forms.forEach((form) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const feedback = form.querySelector("[data-feedback]");
      const submitButton = form.querySelector("button[type='submit']");

      if (feedback) {
        feedback.textContent = "";
        feedback.classList.remove("error");
      }
      if (submitButton) {
        submitButton.disabled = true;
      }

      const formData = new FormData(form);
      const payload = {
        name: String(formData.get("name") || "").trim(),
        email: String(formData.get("email") || "").trim(),
        company: String(formData.get("company") || "").trim(),
        phone: String(formData.get("phone") || "").trim(),
        message: String(formData.get("message") || "").trim(),
        sourcePage: `${window.location.pathname}${window.location.search}`
      };
      const productRef = String(formData.get("productRef") || "").trim();
      if (productRef && payload.message) {
        payload.message = `[Product: ${productRef}]\n${payload.message}`;
      }

      try {
        const response = await fetch("/api/contact", {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify(payload)
        });

        const result = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(mapContactError(result.error));
        }

        if (feedback) {
          if (result.mailSent) {
            feedback.textContent = "Inquiry submitted successfully. We have sent your message to our sales manager.";
          } else if (result.mailEnabled) {
            feedback.textContent = "Inquiry saved, but email delivery failed temporarily. Our team will follow up manually.";
          } else {
            feedback.textContent = "Inquiry saved successfully. Email delivery is not configured yet, but your message is recorded.";
          }
        }
        form.reset();
      } catch (error) {
        if (feedback) {
          feedback.textContent = error.message || "Failed to submit inquiry. Please try again.";
          feedback.classList.add("error");
        }
      } finally {
        if (submitButton) {
          submitButton.disabled = false;
        }
      }
    });
  });
}

initSiteSearch();
initCertificatesViewer();
setupProductTabs();
hydrateProductsFromApi().then(() => {
  const activeButton = tabs ? tabs.querySelector("button.active") : null;
  const target = activeButton ? activeButton.dataset.tab || "all" : "all";
  applyProductFilter(target);
});
initContactForms();

const navToggle = document.getElementById("navToggle");
const navList = document.getElementById("navList");

if (navToggle && navList) {
  navToggle.addEventListener("click", () => {
    const expanded = navToggle.getAttribute("aria-expanded") === "true";
    navToggle.setAttribute("aria-expanded", String(!expanded));
    navList.classList.toggle("open");
  });
}

const yearNode = document.getElementById("year");
if (yearNode) {
  yearNode.textContent = new Date().getFullYear();
}
