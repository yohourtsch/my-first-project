const welcomeText = document.getElementById("welcomeText");
const logoutBtn = document.getElementById("logoutBtn");
const adminNotice = document.getElementById("adminNotice");

const productForm = document.getElementById("productForm");
const productFormTitle = document.getElementById("productFormTitle");
const saveProductBtn = document.getElementById("saveProductBtn");
const cancelEditBtn = document.getElementById("cancelEditBtn");
const productRows = document.getElementById("productRows");
const refreshBtn = document.getElementById("refreshBtn");
const searchInput = document.getElementById("searchInput");

const passwordForm = document.getElementById("passwordForm");

const state = {
  products: [],
  editingId: null,
  search: ""
};

function toChineseError(message) {
  const msg = String(message || "");
  const mapping = {
    "Unauthorized": "未登录或登录已过期，请重新登录。",
    "Invalid credentials": "账号或密码错误。",
    "Username and password are required": "请输入账号和密码。",
    "Current password and new password are required": "请填写当前密码和新密码。",
    "New password must be at least 8 characters": "新密码至少需要 8 位。",
    "Current password is incorrect": "当前密码不正确。",
    "Product name is required": "请填写产品名称。",
    "Regular price is required": "请填写常规价格。",
    "Product not found": "未找到该产品。",
    "Only image files are allowed: jpg, jpeg, png, webp, gif": "仅支持图片格式：jpg、jpeg、png、webp、gif。"
  };
  return mapping[msg] || (msg ? `操作失败：${msg}` : "操作失败，请稍后重试。");
}

function statusLabel(status) {
  return status === "publish" ? "已发布" : "草稿";
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function showNotice(message, isError) {
  if (!adminNotice) {
    return;
  }
  adminNotice.textContent = message || "";
  adminNotice.style.color = isError ? "#b3261e" : "#0f3f88";
}

function formatPrice(product) {
  const currency = (product.currency || "USD").toUpperCase();
  const regular = Number(product.regularPrice);
  const sale = product.salePrice != null ? Number(product.salePrice) : null;
  const usePrice = Number.isFinite(sale) ? sale : regular;
  if (!Number.isFinite(usePrice)) {
    return "-";
  }
  return `${currency} ${usePrice}`;
}

function formatDate(iso) {
  if (!iso) {
    return "-";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }
  return date.toLocaleString("zh-CN");
}

async function apiRequest(url, options) {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(result.error || `Request failed (${response.status})`);
  }
  return result;
}

async function ensureAuthenticated() {
  try {
    const user = await apiRequest("/api/auth/me");
    welcomeText.textContent = `当前账号：${user.username}`;
  } catch (error) {
    window.location.href = "admin-login.html";
  }
}

function getFilteredProducts() {
  if (!state.search) {
    return state.products.slice();
  }
  const keyword = state.search.toLowerCase();
  return state.products.filter((product) => {
    const text = `${product.name || ""} ${product.category || ""} ${product.sku || ""}`.toLowerCase();
    return text.includes(keyword);
  });
}

function renderProductsTable() {
  if (!productRows) {
    return;
  }

  const rows = getFilteredProducts();
  if (rows.length === 0) {
    productRows.innerHTML = "<tr><td colspan=\"7\">暂无产品数据。</td></tr>";
    return;
  }

  productRows.innerHTML = rows.map((product) => {
    const imageHtml = product.imageUrl
      ? `<img class="product-thumb" src="${escapeHtml(product.imageUrl)}" alt="产品图片">`
      : "<div class=\"product-thumb\"></div>";
    return `
      <tr>
        <td>${imageHtml}</td>
        <td>
          <strong>${escapeHtml(product.name)}</strong><br>
          <small>SKU：${escapeHtml(product.sku || "-")}</small>
        </td>
        <td>${escapeHtml(formatPrice(product))}</td>
        <td>${escapeHtml(product.category || "-")}</td>
        <td>${escapeHtml(statusLabel(product.status || "draft"))}</td>
        <td>${escapeHtml(formatDate(product.updatedAt))}</td>
        <td>
          <div class="cell-actions">
            <button type="button" data-action="edit" data-id="${escapeHtml(product.id)}" class="secondary-btn">编辑</button>
            <button type="button" data-action="delete" data-id="${escapeHtml(product.id)}" class="danger-btn">删除</button>
          </div>
        </td>
      </tr>
    `;
  }).join("");
}

async function loadProducts() {
  const data = await apiRequest("/api/admin/products");
  state.products = Array.isArray(data.items) ? data.items : [];
  renderProductsTable();
}

function resetProductForm() {
  state.editingId = null;
  productForm.reset();
  productFormTitle.textContent = "新增产品";
  saveProductBtn.textContent = "保存产品";
  cancelEditBtn.classList.add("hidden");
}

function fillProductForm(product) {
  state.editingId = product.id;
  productFormTitle.textContent = `编辑产品：${product.name}`;
  saveProductBtn.textContent = "更新产品";
  cancelEditBtn.classList.remove("hidden");

  productForm.elements.name.value = product.name || "";
  productForm.elements.sku.value = product.sku || "";
  productForm.elements.category.value = product.category || "";
  productForm.elements.currency.value = product.currency || "USD";
  productForm.elements.regularPrice.value = product.regularPrice != null ? product.regularPrice : "";
  productForm.elements.salePrice.value = product.salePrice != null ? product.salePrice : "";
  productForm.elements.status.value = product.status || "draft";
  productForm.elements.stockStatus.value = product.stockStatus || "instock";
  productForm.elements.stockQuantity.value = product.stockQuantity != null ? product.stockQuantity : "";
  productForm.elements.featured.checked = Boolean(product.featured);
  productForm.elements.hot.checked = Boolean(product.hot);
  productForm.elements.shortDescription.value = product.shortDescription || "";
  productForm.elements.description.value = product.description || "";
}

function buildProductFormData() {
  const formData = new FormData(productForm);

  formData.set("featured", productForm.elements.featured.checked ? "true" : "false");
  formData.set("hot", productForm.elements.hot.checked ? "true" : "false");

  const imageInput = productForm.elements.image;
  const galleryInput = productForm.elements.gallery;

  if (!imageInput.files || imageInput.files.length === 0) {
    formData.delete("image");
  }
  if (!galleryInput.files || galleryInput.files.length === 0) {
    formData.delete("gallery");
  }

  return formData;
}

async function onSubmitProduct(event) {
  event.preventDefault();
  showNotice("");
  saveProductBtn.disabled = true;

  try {
    const formData = buildProductFormData();
    const isEdit = Boolean(state.editingId);
    const url = isEdit ? `/api/admin/products/${encodeURIComponent(state.editingId)}` : "/api/admin/products";
    const method = isEdit ? "PUT" : "POST";

    await apiRequest(url, {
      method,
      body: formData
    });

    showNotice(isEdit ? "产品更新成功。" : "产品创建成功。", false);
    resetProductForm();
    await loadProducts();
  } catch (error) {
    showNotice(toChineseError(error.message), true);
  } finally {
    saveProductBtn.disabled = false;
  }
}

async function onDeleteProduct(productId) {
  const confirmed = window.confirm("确定删除这个产品吗？");
  if (!confirmed) {
    return;
  }

  try {
    await apiRequest(`/api/admin/products/${encodeURIComponent(productId)}`, {
      method: "DELETE"
    });
    showNotice("产品已删除。", false);
    if (state.editingId === productId) {
      resetProductForm();
    }
    await loadProducts();
  } catch (error) {
    showNotice(toChineseError(error.message), true);
  }
}

async function onLogout() {
  try {
    await apiRequest("/api/auth/logout", { method: "POST" });
  } finally {
    window.location.href = "admin-login.html";
  }
}

async function onSubmitPassword(event) {
  event.preventDefault();
  const formData = new FormData(passwordForm);
  const payload = {
    currentPassword: String(formData.get("currentPassword") || ""),
    newPassword: String(formData.get("newPassword") || "")
  };

  try {
    await apiRequest("/api/auth/password", {
      method: "PUT",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });
    passwordForm.reset();
    showNotice("密码更新成功。", false);
  } catch (error) {
    showNotice(toChineseError(error.message), true);
  }
}

if (logoutBtn) {
  logoutBtn.addEventListener("click", onLogout);
}

if (productForm) {
  productForm.addEventListener("submit", onSubmitProduct);
}

if (cancelEditBtn) {
  cancelEditBtn.addEventListener("click", resetProductForm);
}

if (refreshBtn) {
  refreshBtn.addEventListener("click", () => {
    loadProducts().catch((error) => showNotice(toChineseError(error.message), true));
  });
}

if (searchInput) {
  searchInput.addEventListener("input", () => {
    state.search = String(searchInput.value || "").trim();
    renderProductsTable();
  });
}

if (productRows) {
  productRows.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) {
      return;
    }
    const action = button.getAttribute("data-action");
    const productId = button.getAttribute("data-id");
    if (!productId) {
      return;
    }

    if (action === "edit") {
      const product = state.products.find((item) => item.id === productId);
      if (product) {
        fillProductForm(product);
        window.location.hash = "#productFormPanel";
      }
      return;
    }

    if (action === "delete") {
      onDeleteProduct(productId);
    }
  });
}

if (passwordForm) {
  passwordForm.addEventListener("submit", onSubmitPassword);
}

(async () => {
  await ensureAuthenticated();
  resetProductForm();
  try {
    await loadProducts();
  } catch (error) {
    showNotice(toChineseError(error.message), true);
  }
})();
