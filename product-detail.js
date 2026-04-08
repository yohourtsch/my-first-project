(function productDetailPage() {
  const titleNode = document.getElementById("productTitle");
  if (!titleNode) {
    return;
  }

  const mainImageNode = document.getElementById("productMainImage");
  const galleryNode = document.getElementById("productGalleryThumbs");
  const categoryLineNode = document.getElementById("productCategoryLine");
  const shortDescNode = document.getElementById("productShortDesc");
  const priceNode = document.getElementById("productPrice");
  const moqNode = document.getElementById("productMoq");
  const statusNode = document.getElementById("productStatus");
  const descriptionNode = document.getElementById("productDescription");
  const crumbsNode = document.getElementById("productCrumbs");
  const productRefInput = document.getElementById("productRefInput");
  const relatedProductsNode = document.getElementById("relatedProducts");

  function escapeHtml(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatPrice(product) {
    const currency = (product.currency || "USD").toUpperCase();
    const regular = Number(product.regularPrice);
    const sale = product.salePrice != null ? Number(product.salePrice) : null;
    const value = Number.isFinite(sale) ? sale : regular;
    if (!Number.isFinite(value)) {
      return "Please Contact";
    }
    return `${currency} ${value} / Piece`;
  }

  function getProductKey() {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get("id") || params.get("slug");
    if (fromQuery) {
      return fromQuery;
    }

    const pathMatch = window.location.pathname.match(/^\/product\/([^/]+)$/);
    if (pathMatch && pathMatch[1]) {
      try {
        return decodeURIComponent(pathMatch[1]);
      } catch (error) {
        return pathMatch[1];
      }
    }

    return "";
  }

  function getProductImages(product) {
    const list = [];
    if (product.imageUrl) {
      list.push(product.imageUrl);
    }
    if (Array.isArray(product.galleryUrls)) {
      product.galleryUrls.forEach((url) => {
        if (url && !list.includes(url)) {
          list.push(url);
        }
      });
    }
    if (list.length === 0) {
      list.push("assets/hero/hero-4.png");
    }
    return list;
  }

  function renderGallery(images) {
    if (!mainImageNode || !galleryNode) {
      return;
    }

    mainImageNode.src = images[0];
    mainImageNode.alt = "Product image";

    galleryNode.innerHTML = images.map((url, index) => {
      const active = index === 0 ? "active" : "";
      return `<button type="button" class="product-thumb-btn ${active}" data-img="${escapeHtml(url)}"><img src="${escapeHtml(url)}" alt="Gallery image"></button>`;
    }).join("");

    galleryNode.querySelectorAll(".product-thumb-btn").forEach((button) => {
      button.addEventListener("click", () => {
        const next = button.getAttribute("data-img");
        if (!next) {
          return;
        }
        mainImageNode.src = next;
        galleryNode.querySelectorAll(".product-thumb-btn").forEach((node) => node.classList.remove("active"));
        button.classList.add("active");
      });
    });
  }

  function renderProduct(product) {
    const name = product.name || "Product";
    document.title = `${name} - Cixi Linglong Metal Products Co., Ltd.`;
    titleNode.textContent = name;

    if (categoryLineNode) {
      categoryLineNode.textContent = `Category: ${product.category || "-"}`;
    }
    if (shortDescNode) {
      shortDescNode.textContent = product.shortDescription || "Custom die casting product for industrial applications.";
    }
    if (priceNode) {
      priceNode.textContent = formatPrice(product);
    }
    if (moqNode) {
      moqNode.textContent = product.stockQuantity != null ? `${product.stockQuantity} Pieces` : "10 Pieces";
    }
    if (statusNode) {
      statusNode.textContent = product.status === "publish" ? "Published" : "Draft";
    }
    if (descriptionNode) {
      descriptionNode.innerHTML = `<p>${escapeHtml(product.description || "Please contact us for full specifications and customized options.")}</p>`;
    }
    if (crumbsNode) {
      crumbsNode.textContent = `Home / Products / ${name}`;
    }
    if (productRefInput) {
      productRefInput.value = name;
    }

    renderGallery(getProductImages(product));
  }

  function renderRelatedProducts(currentProductId, products) {
    if (!relatedProductsNode) {
      return;
    }

    const list = products.filter((item) => item.id !== currentProductId).slice(0, 4);
    if (list.length === 0) {
      relatedProductsNode.innerHTML = "<p>No related products.</p>";
      return;
    }

    relatedProductsNode.innerHTML = list.map((item, index) => {
      const name = escapeHtml(item.name || "Product");
      const price = escapeHtml(formatPrice(item));
      const image = item.imageUrl
        ? `<img class="product-image" src="${escapeHtml(item.imageUrl)}" alt="${name}">`
        : `<div class="thumb thumb-${(index % 8) + 1}"><span>Product Image</span></div>`;

      return `
        <article class="product-card">
          ${image}
          <h3>${name}</h3>
          <p class="price">${price}</p>
          <a href="/product/${encodeURIComponent(item.slug || item.id)}" class="card-link">View Details</a>
        </article>
      `;
    }).join("");
  }

  async function loadProductDetail() {
    const key = getProductKey();

    let product = null;
    if (key) {
      const response = await fetch(`/api/products/${encodeURIComponent(key)}`);
      if (response.ok) {
        product = await response.json();
      }
    }

    if (!product) {
      const fallbackResponse = await fetch("/api/products?pageSize=1");
      if (fallbackResponse.ok) {
        const data = await fallbackResponse.json();
        if (Array.isArray(data.items) && data.items.length > 0) {
          product = data.items[0];
        }
      }
    }

    if (!product) {
      titleNode.textContent = "Product Not Found";
      if (descriptionNode) {
        descriptionNode.textContent = "This product does not exist or has been removed.";
      }
      return;
    }

    renderProduct(product);

    const relatedResponse = await fetch("/api/products?pageSize=12");
    if (relatedResponse.ok) {
      const data = await relatedResponse.json();
      if (Array.isArray(data.items)) {
        renderRelatedProducts(product.id, data.items);
      }
    }
  }

  loadProductDetail().catch(() => {
    titleNode.textContent = "Product Load Failed";
    if (descriptionNode) {
      descriptionNode.textContent = "Unable to load product details at this moment.";
    }
  });
})();
