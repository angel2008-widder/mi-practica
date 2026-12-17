const syncConfig = window.PRACTICE_SUPABASE_CONFIG || {};
const ACCOUNT_STORAGE_KEY = "mi-jornada-cuenta";
const PENDING_DELETES_KEY = "mi-jornada-eliminadas";
const SYNCED_IDS_KEY = "mi-jornada-ids-sincronizados";
const savedLabel = document.querySelector("#saved-label");
const savedLabelText = savedLabel.lastChild;
const statusLabel = document.querySelector("#sync-status");
const loginForm = document.querySelector("#login-form");
const registerForm = document.querySelector("#register-form");
const loginEmailInput = document.querySelector("#login-email");
const loginPasswordInput = document.querySelector("#login-password");
const registerEmailInput = document.querySelector("#register-email");
const registerPasswordInput = document.querySelector("#register-password");
const loginSubmitButton = document.querySelector("#login-submit");
const registerSubmitButton = document.querySelector("#register-submit");
const showRegisterButton = document.querySelector("#show-register");
const showLoginButton = document.querySelector("#show-login");
const syncAccount = document.querySelector("#sync-account");
const syncAccountEmail = document.querySelector("#sync-account-email");
const signOutButton = document.querySelector("#sync-sign-out");

for (const toggle of document.querySelectorAll("[data-password-toggle]")) {
  const passwordInput = document.getElementById(toggle.getAttribute("aria-controls"));
  if (!passwordInput) {
    console.error("No se encontró el campo de contraseña asociado al botón.");
    continue;
  }
  toggle.addEventListener("click", () => {
    const showPassword = passwordInput.type === "password";
    passwordInput.type = showPassword ? "text" : "password";
    toggle.textContent = showPassword ? "Ocultar" : "Ver";
    toggle.setAttribute("aria-label", showPassword ? "Ocultar contraseña" : "Mostrar contraseña");
    toggle.setAttribute("aria-pressed", String(showPassword));
  });
}

let syncClient;
let currentUserId = null;
let syncQueue = Promise.resolve();

function setSyncStatus(message, isError = false) {
  savedLabelText.textContent = ` ${message}`;
  savedLabel.title = message;
  savedLabel.setAttribute("aria-label", message);
  savedLabel.classList.toggle("sync-error", isError);
  statusLabel.textContent = message;
  statusLabel.classList.toggle("sync-error", isError);
}

function setAuthBusy(isBusy) {
  loginSubmitButton.disabled = isBusy;
  registerSubmitButton.disabled = isBusy;
  showRegisterButton.disabled = isBusy;
  showLoginButton.disabled = isBusy;
}

function showLogin() {
  loginForm.hidden = false;
  registerForm.hidden = true;
  setSyncStatus("Inicia sesión o crea una cuenta para sincronizar tus jornadas.");
}

function showRegister() {
  loginForm.hidden = true;
  registerForm.hidden = false;
  setSyncStatus("Crea una cuenta para sincronizar tus jornadas entre dispositivos.");
}

function isConfigured() {
  return typeof syncConfig.url === "string"
    && /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(syncConfig.url)
    && typeof syncConfig.anonKey === "string"
    && syncConfig.anonKey.length > 0;
}

function toDatabaseRow(entry, userId) {
  return {
    user_id: userId,
    id: entry.id,
    work_date: entry.date,
    minutes: entry.minutes,
    note: entry.note,
    start_time: entry.startTime || null,
    end_time: entry.endTime || null,
    break_minutes: entry.breakMinutes || 0
  };
}

function fromDatabaseRow(row) {
  return {
    id: row.id,
    date: row.work_date,
    minutes: row.minutes,
    note: row.note,
    ...(row.start_time && row.end_time
      ? { startTime: row.start_time, endTime: row.end_time, breakMinutes: row.break_minutes }
      : {})
  };
}

function getAccountIds(storageKey, userId) {
  const saved = localStorage.getItem(storageKey);
  if (saved === null) return [];
  const accounts = JSON.parse(saved);
  if (!accounts || typeof accounts !== "object" || Array.isArray(accounts)) {
    throw new Error("Los datos de sincronización local tienen un formato no válido.");
  }
  const ids = accounts[userId];
  if (ids === undefined) return [];
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string")) {
    throw new Error("La lista local de sincronización tiene un formato no válido.");
  }
  return [...new Set(ids)];
}

function setAccountIds(storageKey, userId, ids) {
  const saved = localStorage.getItem(storageKey);
  const accounts = saved === null ? {} : JSON.parse(saved);
  if (!accounts || typeof accounts !== "object" || Array.isArray(accounts)) {
    throw new Error("Los datos de sincronización local tienen un formato no válido.");
  }
  accounts[userId] = [...new Set(ids)];
  localStorage.setItem(storageKey, JSON.stringify(accounts));
}

function queueSync(operation) {
  syncQueue = syncQueue.then(operation).catch((error) => {
    console.error("Error al sincronizar jornadas:", error);
    setSyncStatus("Error de sincronización; tus datos siguen guardados localmente.", true);
  });
  return syncQueue;
}

async function synchronizeAccount(userId) {
  setSyncStatus("Sincronizando jornadas…");
  const { data: rows, error } = await syncClient
    .from("practice_entries")
    .select("id, work_date, minutes, note, start_time, end_time, break_minutes")
    .eq("user_id", userId);
  if (error) throw error;

  const activeAccountId = localStorage.getItem(ACCOUNT_STORAGE_KEY);
  const pendingDeletes = getAccountIds(PENDING_DELETES_KEY, userId);
  if (pendingDeletes.length > 0) {
    const { error: deleteError } = await syncClient
      .from("practice_entries")
      .delete()
      .eq("user_id", userId)
      .in("id", pendingDeletes);
    if (deleteError) throw deleteError;
  }
  const deletedIds = new Set(pendingDeletes);
  const remoteRows = rows.filter((row) => !deletedIds.has(row.id));
  const remoteIds = new Set(remoteRows.map((row) => row.id));
  const previouslySyncedIds = new Set(getAccountIds(SYNCED_IDS_KEY, userId));
  const localEntries = activeAccountId && activeAccountId !== userId
    ? []
    : window.practiceApp.getEntries();
  const mergedEntries = new Map(localEntries
    .filter((entry) => !deletedIds.has(entry.id)
      && (!previouslySyncedIds.has(entry.id) || remoteIds.has(entry.id)))
    .map((entry) => [entry.id, entry]));
  for (const row of remoteRows) mergedEntries.set(row.id, fromDatabaseRow(row));
  const entries = [...mergedEntries.values()];

  if (entries.length > 0) {
    const { error: saveError } = await syncClient
      .from("practice_entries")
      .upsert(entries.map((entry) => toDatabaseRow(entry, userId)), { onConflict: "user_id,id" });
    if (saveError) throw saveError;
  }

  window.practiceApp.replaceEntries(entries);
  setAccountIds(PENDING_DELETES_KEY, userId, []);
  setAccountIds(SYNCED_IDS_KEY, userId, entries.map((entry) => entry.id));
  localStorage.setItem(ACCOUNT_STORAGE_KEY, userId);
  setSyncStatus("Sincronizado con Supabase.");
}

function runSync(operation) {
  if (!currentUserId) return;
  const userId = currentUserId;
  syncQueue = syncQueue.then(() => operation(userId)).catch((error) => {
    console.error("Error al sincronizar jornadas:", error);
    setSyncStatus("Error de sincronización; tus datos siguen guardados localmente.", true);
  });
  return syncQueue;
}

async function initializeSync() {
  try {
    const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
    syncClient = createClient(syncConfig.url, syncConfig.anonKey);
    window.practiceSync = {
      upsert(entry) {
        return runSync(async (userId) => {
          setSyncStatus("Sincronizando jornada…");
          const { error } = await syncClient
            .from("practice_entries")
            .upsert(toDatabaseRow(entry, userId), { onConflict: "user_id,id" });
          if (error) throw error;
          const syncedIds = getAccountIds(SYNCED_IDS_KEY, userId);
          setAccountIds(SYNCED_IDS_KEY, userId, [...syncedIds, entry.id]);
          setSyncStatus("Sincronizado con Supabase.");
        });
      },
      async remove(entryId) {
        const userId = currentUserId || localStorage.getItem(ACCOUNT_STORAGE_KEY);
        if (!userId) return;
        try {
          const pendingDeletes = getAccountIds(PENDING_DELETES_KEY, userId);
          setAccountIds(PENDING_DELETES_KEY, userId, [...pendingDeletes, entryId]);
        } catch (error) {
          console.error("No se pudo guardar la eliminación pendiente:", error);
          setSyncStatus("No se pudo preparar la sincronización de la eliminación.", true);
          return;
        }
        if (currentUserId !== userId) return;
        return queueSync(async () => {
          setSyncStatus("Sincronizando cambio…");
          const { error } = await syncClient
            .from("practice_entries")
            .delete()
            .eq("user_id", userId)
            .eq("id", entryId);
          if (error) throw error;
          const syncedIds = getAccountIds(SYNCED_IDS_KEY, userId);
          setAccountIds(SYNCED_IDS_KEY, userId, syncedIds.filter((id) => id !== entryId));
          const pendingIds = getAccountIds(PENDING_DELETES_KEY, userId);
          setAccountIds(PENDING_DELETES_KEY, userId, pendingIds.filter((id) => id !== entryId));
          setSyncStatus("Sincronizado con Supabase.");
        });
      }
    };

    showLogin();
    syncClient.auth.onAuthStateChange((event, session) => {
      currentUserId = session?.user?.id || null;
      loginForm.hidden = Boolean(currentUserId);
      registerForm.hidden = Boolean(currentUserId);
      syncAccount.hidden = !currentUserId;
      if (currentUserId) {
        syncAccountEmail.textContent = session.user.email || "Cuenta activa";
      } else {
        loginForm.hidden = false;
        registerForm.hidden = true;
      }
      if (currentUserId) {
        window.setTimeout(() => {
          runSync((userId) => synchronizeAccount(userId));
        }, 0);
      } else if (event === "SIGNED_OUT") {
        setSyncStatus("Sesión cerrada; guardado en este dispositivo.");
      }
    });

    showRegisterButton.addEventListener("click", showRegister);
    showLoginButton.addEventListener("click", showLogin);

    loginForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      setAuthBusy(true);
      try {
        const { error } = await syncClient.auth.signInWithPassword({
          email: loginEmailInput.value.trim(),
          password: loginPasswordInput.value
        });
        if (error) throw error;
      } catch (error) {
        console.error("Error al iniciar sesión:", error);
        setSyncStatus("No se pudo iniciar sesión. Revisa tu correo y contraseña.", true);
      } finally {
        setAuthBusy(false);
      }
    });

    registerForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      setAuthBusy(true);
      try {
        const { data, error } = await syncClient.auth.signUp({
          email: registerEmailInput.value.trim(),
          password: registerPasswordInput.value
        });
        if (error) throw error;
        if (!data.session) {
          loginEmailInput.value = registerEmailInput.value.trim();
          showLogin();
          setSyncStatus("Cuenta creada. Confirma tu correo para iniciar sesión.");
        }
      } catch (error) {
        console.error("Error al crear la cuenta:", error);
        setSyncStatus("No se pudo crear la cuenta. Revisa tu correo y contraseña.", true);
      } finally {
        setAuthBusy(false);
      }
    });

    signOutButton.addEventListener("click", async () => {
      const { error } = await syncClient.auth.signOut();
      if (error) setSyncStatus("No se pudo cerrar la sesión.", true);
    });

    window.addEventListener("online", () => {
      if (currentUserId) void runSync((userId) => synchronizeAccount(userId));
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && currentUserId) {
        void runSync((userId) => synchronizeAccount(userId));
      }
    });
  } catch (error) {
    console.error("No se pudo iniciar la sincronización:", error);
    setSyncStatus("No se pudo conectar; guardado en este dispositivo.", true);
    loginSubmitButton.disabled = true;
    registerSubmitButton.disabled = true;
  }
}

if (isConfigured()) {
  setSyncStatus("Conectando con Supabase…");
  void initializeSync();
} else {
  loginForm.hidden = true;
  registerForm.hidden = true;
  setSyncStatus("Supabase no está configurado; los registros se guardan en este dispositivo.", true);
}
