"use strict";
(() => {
  // src/core/login-resilience.js
  var pendingAccountEnrollment = null;
  function isAgMetricEnrollmentBuild() {
    return document.documentElement?.hasAttribute?.("data-agmetric-shadow") === true;
  }
  function readEnrollmentFragment() {
    if (!location.hash.startsWith("#enroll=")) return;
    const token = location.hash.slice("#enroll=".length);
    history.replaceState(null, "", location.pathname + location.search);
    pendingAccountEnrollment?.restore?.();
    pendingAccountEnrollment = { token, username: "" };
    if (document.readyState !== "loading") void openAccountEnrollment();
  }
  async function accountEnrollmentRpc(name, payload) {
    const response = await fetchWithTimeout(SUPABASE_URL + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
      referrerPolicy: "no-referrer",
      redirect: "error"
    }, name === "validate_account_enrollment_link_v1" ? 1200 : 8e3, "Account enrollment");
    if (!response.ok) throw new Error("Account enrollment request failed.");
    return response.json();
  }
  function showEnrollmentForm(enrollment, username) {
    const view = document.getElementById("view-change-password");
    const title = view.querySelector("h2");
    const description = view.querySelector("p");
    const original = [title.textContent, description.textContent];
    enrollment.restore = () => {
      title.textContent = original[0];
      description.textContent = original[1];
      for (const id of ["new-password", "confirm-password"]) document.getElementById(id).value = "";
    };
    enrollment.username = username;
    title.textContent = "Set Your New Password";
    description.textContent = "Choose at least 8 characters for @" + username + ".";
    document.getElementById("view-login").style.display = "none";
    view.style.display = "flex";
    document.getElementById("new-password").focus();
  }
  function leaveAccountEnrollment(message) {
    pendingAccountEnrollment?.restore?.();
    pendingAccountEnrollment = null;
    if (message) {
      resetLoginUiState();
      showToast("Account enrollment", message, true);
    }
  }
  async function openAccountEnrollment() {
    const enrollment = pendingAccountEnrollment;
    if (!enrollment) return;
    if (currentUser || window.hasAgDataRememberedSession?.()) {
      pendingAccountEnrollment = null;
      showToast("Account enrollment", "Sign out and reopen the link to choose a password.", true);
      return;
    }
    try {
      const receipt = /^[a-f0-9]{64}$/.test(enrollment.token) ? await accountEnrollmentRpc("validate_account_enrollment_link_v1", { p_token: enrollment.token }) : null;
      if (enrollment !== pendingAccountEnrollment) return;
      if (currentUser || window.hasAgDataRememberedSession?.()) {
        pendingAccountEnrollment = null;
        showToast("Account enrollment", "Sign out and reopen the link to choose a password.", true);
      } else if (receipt?.valid === true && /^[a-z0-9_]+$/.test(receipt.username || "")) {
        showEnrollmentForm(enrollment, receipt.username);
      } else leaveAccountEnrollment("This link is invalid, expired, or already used. Ask for a new link.");
    } catch {
      if (enrollment === pendingAccountEnrollment) {
        leaveAccountEnrollment("The link could not be verified. Reopen it to try again.");
      }
    }
  }
  async function signInAfterEnrollment(username, password) {
    try {
      const native = await tryNativeAuthPasswordLogin(username, password);
      if (native?.profile?.id && native.profile.username === username && native.mustChangePassword === false) {
        finishCredentialLogin(verifiedNativeLoginResult(native), {
          rawUser: username,
          inputUser: username,
          inputPass: password,
          isBiometricLogin: false,
          loginPushPermissionPromise: Promise.resolve(false)
        });
        return;
      }
    } catch {
    }
    resetLoginUiState();
    showToast("Password set", "Sign in with the new password you just chose.");
  }
  async function submitAccountEnrollment(enrollment) {
    if (currentUser || window.hasAgDataRememberedSession?.()) {
      pendingAccountEnrollment = null;
      showToast("Account enrollment", "Sign out and reopen the link to choose a password.", true);
      return;
    }
    const password = document.getElementById("new-password").value;
    const confirm = document.getElementById("confirm-password").value;
    if (password !== confirm || Array.from(password).length < 8 || new TextEncoder().encode(password).length > 72 || !password.trim() || password === enrollment.token || isForcedSetupCredential(password)) {
      await showAppAlert(
        "Use matching personal passwords with at least 8 characters and no more than 72 bytes.",
        { title: "Choose a password" }
      );
      return;
    }
    try {
      const result = await accountEnrollmentRpc("complete_account_enrollment_link_v1", {
        p_token: enrollment.token,
        p_new_password: password
      });
      if (enrollment !== pendingAccountEnrollment || currentUser) return;
      if (result?.valid !== true || result.username !== enrollment.username) {
        leaveAccountEnrollment("This link is invalid, expired, or already used. If you already submitted a password, try signing in.");
        return;
      }
      leaveAccountEnrollment();
      document.getElementById("view-change-password").style.display = "none";
      await signInAfterEnrollment(enrollment.username, password);
    } catch {
      showToast("Account enrollment", "Try again, or sign in with your new password if the change already finished.", true);
    }
  }
  if (typeof document !== "undefined" && isAgMetricEnrollmentBuild()) {
    window.GncAccountEnrollment = Object.freeze({
      pending: () => pendingAccountEnrollment !== null,
      ready: () => Boolean(pendingAccountEnrollment?.username),
      submit: () => submitAccountEnrollment(pendingAccountEnrollment)
    });
    readEnrollmentFragment();
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => void openAccountEnrollment(), { once: true });
    }
    window.addEventListener("hashchange", readEnrollmentFragment);
  }
})();
