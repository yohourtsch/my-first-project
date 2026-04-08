const loginForm = document.getElementById("loginForm");
const loginError = document.getElementById("loginError");

function toChineseError(message) {
  const msg = String(message || "");
  if (!msg) {
    return "登录失败，请重试。";
  }
  if (msg === "Invalid credentials") {
    return "账号或密码错误。";
  }
  if (msg === "Username and password are required") {
    return "请输入账号和密码。";
  }
  return msg;
}

async function checkExistingLogin() {
  try {
    const response = await fetch("/api/auth/me", { credentials: "same-origin" });
    if (response.ok) {
      window.location.href = "admin.html";
    }
  } catch (error) {
    // Ignore and stay on login page.
  }
}

checkExistingLogin();

if (loginForm) {
  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    loginError.textContent = "";

    const formData = new FormData(loginForm);
    const payload = {
      username: String(formData.get("username") || "").trim(),
      password: String(formData.get("password") || "")
    };

    if (!payload.username || !payload.password) {
      loginError.textContent = "请输入账号和密码。";
      return;
    }

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        credentials: "same-origin",
        body: JSON.stringify(payload)
      });

      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        loginError.textContent = toChineseError(result.error);
        return;
      }

      window.location.href = "admin.html";
    } catch (error) {
      loginError.textContent = "无法连接服务器，请确认服务已启动。";
    }
  });
}
